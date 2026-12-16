/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service.impl;

import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.constant.RoleScopes;
import com.mftb.admin.dto.MerchantChangePasswordRequest;
import com.mftb.admin.dto.MerchantLoginVO;
import com.mftb.admin.entity.BizMerchantAccount;
import com.mftb.admin.entity.BizMerchantAccountStore;
import com.mftb.admin.mapper.BizMerchantAccountMapper;
import com.mftb.admin.mapper.BizMerchantAccountStoreMapper;
import com.mftb.admin.security.MerchantPrincipal;
import com.mftb.admin.service.MerchantAuthService;
import com.mftb.admin.util.JwtUtil;
import com.mftb.admin.util.PasswordPolicy;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.stream.Collectors;

/**
 * 商家员工登录实现（批次6 第二步 S3b）。
 * <p>三条边界：
 * <ol>
 *   <li>账号不存在与口令错误返回同一句话，避免被用来探测账号是否存在；</li>
 *   <li>冻结登录立即生效——过滤器每请求复核账号状态，不等令牌过期；</li>
 *   <li>角色被停用或不再是集團側角色时拒绝登录，避免拿着已失效的授权面进来。</li>
 * </ol>
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class MerchantAuthServiceImpl implements MerchantAuthService {

    private static final int STATUS_FROZEN = 2;

    /** 改密旧口令防爆破：同一账号连续错这么多次就锁定（与平台同口径） */
    private static final int MAX_PASSWORD_FAILURES = 5;
    /** 锁定时长：15 分钟 */
    private static final long PASSWORD_FAILURE_LOCK_MS = 15 * 60 * 1000L;

    /** 改密失败计数（按账号）：与平台一样先只做进程内限流，商家请求量小，不值得为此加表 */
    private final ConcurrentHashMap<Long, PasswordFailure> passwordFailures = new ConcurrentHashMap<>();

    private static final class PasswordFailure {
        final AtomicInteger count = new AtomicInteger(0);
        volatile long firstFailAt;
    }

    private final BizMerchantAccountMapper accountMapper;
    private final BizMerchantAccountStoreMapper accountStoreMapper;
    private final JdbcTemplate jdbcTemplate;
    private final PasswordEncoder passwordEncoder;
    private final JwtUtil jwtUtil;

    @Value("${merchant.auth.enabled:false}")
    private boolean enabled;

    @Override
    public MerchantLoginVO login(String loginAccount, String password) {
        if (!enabled) {
            throw new BusinessException(403, "商家登錄尚未開放");
        }
        if (!StringUtils.hasText(loginAccount) || !StringUtils.hasText(password)) {
            throw new BusinessException(422, "請輸入登錄帳號與口令");
        }
        BizMerchantAccount account = accountMapper.selectOne(new QueryWrapper<BizMerchantAccount>()
                .eq("login_account", loginAccount.trim()));
        if (account == null || account.getPasswordHash() == null
                || !passwordEncoder.matches(password, account.getPasswordHash())) {
            throw new BusinessException(401, "帳號或口令錯誤");
        }
        if (account.getStatus() != null && account.getStatus() == STATUS_FROZEN) {
            throw new BusinessException(403, "該帳號已被凍結登錄");
        }
        Integer scope = jdbcTemplate.queryForObject(
                "SELECT role_scope FROM sys_role WHERE id = ? AND deleted = 0 AND status = 1",
                Integer.class, account.getRoleId());
        if (scope == null || scope != RoleScopes.MERCHANT_GROUP) {
            throw new BusinessException(403, "員工角色已失效，請聯繫管理員");
        }

        account.setLastLoginAt(LocalDateTime.now());
        accountMapper.updateById(account);

        MerchantLoginVO vo = new MerchantLoginVO();
        vo.setToken(jwtUtil.generateMerchantToken(account.getId(), account.getLoginAccount(),
                account.getRoleId(), account.getGroupId(), account.getTokenVersion()));
        vo.setAccountId(account.getId());
        vo.setName(account.getName());
        vo.setLoginAccount(account.getLoginAccount());
        vo.setGroupId(account.getGroupId());
        vo.setRoleId(account.getRoleId());
        vo.setStoreIds(applyRoleDataAuth(account.getRoleId(), loadStoreIds(account.getId())));
        log.info("商家員工登錄成功：{}（集團 {}）", account.getLoginAccount(), account.getGroupId());
        return vo;
    }

    @Override
    public MerchantPrincipal loadPrincipal(Long accountId, Integer tokenVersion) {
        if (accountId == null) {
            return null;
        }
        BizMerchantAccount account = accountMapper.selectById(accountId);
        if (account == null || (account.getStatus() != null && account.getStatus() == STATUS_FROZEN)) {
            return null;
        }
        // 令牌版本不一致 = 改密前签发的令牌：必须拒掉，否则改密对被盗会话无效。
        // 两侧缺省都按 0：加列之前的令牌没有 tv 声明，不能因此把在线商家踢下线。
        int current = account.getTokenVersion() == null ? 0 : account.getTokenVersion();
        int presented = tokenVersion == null ? 0 : tokenVersion;
        if (current != presented) {
            log.info("商家令牌版本不匹配，按已失效处理: accountId={}, 令牌版本={}, 当前版本={}",
                    accountId, presented, current);
            return null;
        }
        List<Long> storeIds = applyRoleDataAuth(account.getRoleId(), loadStoreIds(accountId));
        StoreScope scope = loadStoreScope(account.getGroupId(), storeIds);
        return new MerchantPrincipal(account.getId(), account.getLoginAccount(), account.getName(),
                account.getGroupId(), scope.groupCode(), account.getRoleId(), storeIds,
                scope.storeCodes(), scope.brands());
    }

    /**
     * 商家员工自助改密（与平台 AuthServiceImpl.changePassword 同口径）。
     * <p>顺序不能改：先查锁定→取账号→验旧口令→两次一致→与旧口令不同→强度策略，
     * 把「不能相同」放在强度之前，是为了让存量弱口令账号把新密码填成旧值时
     * 得到最直接的提示，而不是被自己的旧密码强度反咬一口。
     */
    @Override
    public void changePassword(Long accountId, MerchantChangePasswordRequest request) {
        if (!enabled) {
            throw new BusinessException(403, "商家登錄尚未開放");
        }
        if (accountId == null) {
            throw new BusinessException(401, "未登錄或登錄已失效");
        }
        assertPasswordChangeNotLocked(accountId);
        BizMerchantAccount account = accountMapper.selectById(accountId);
        if (account == null || account.getPasswordHash() == null
                || (account.getStatus() != null && account.getStatus() == STATUS_FROZEN)) {
            throw new BusinessException(401, "登錄已失效或帳號已被凍結");
        }
        if (!passwordEncoder.matches(request.getOldPassword(), account.getPasswordHash())) {
            recordPasswordFailure(accountId);
            throw new BusinessException("當前密碼不正確，請重試或聯繫集團管理員重置密碼");
        }
        if (!request.getNewPassword().equals(request.getConfirmPassword())) {
            throw new BusinessException("兩次輸入的新密碼不一致");
        }
        if (passwordEncoder.matches(request.getNewPassword(), account.getPasswordHash())) {
            throw new BusinessException("新密碼不能與當前密碼相同");
        }
        // 强度策略与前端清单同源：绕过前端的提交同样拒收，违规项一次性全部返回。
        // 商家账号没有工号/证件号，传 null 即可，规则本身不变。
        List<String> violations = PasswordPolicy.violations(request.getNewPassword(),
                new PasswordPolicy.Identity(account.getLoginAccount(), null, account.getName(), null));
        if (!violations.isEmpty()) {
            throw new BusinessException(PasswordPolicy.describe(violations));
        }
        int nextVersion = (account.getTokenVersion() == null ? 0 : account.getTokenVersion()) + 1;
        int updated = accountMapper.update(null, new LambdaUpdateWrapper<BizMerchantAccount>()
                .eq(BizMerchantAccount::getId, account.getId())
                .set(BizMerchantAccount::getPasswordHash, passwordEncoder.encode(request.getNewPassword()))
                // 改密即翻版本：让改密前签发的令牌在下一个请求就失效，不靠前端“记得清缓存”
                .set(BizMerchantAccount::getTokenVersion, nextVersion)
                .set(BizMerchantAccount::getUpdatedBy, account.getLoginAccount())
                .set(BizMerchantAccount::getUpdatedAt, LocalDateTime.now()));
        if (updated <= 0) {
            // 不静默成功：更新没命中说明账号已被删/改，让用户以为改成了比报错更糟
            throw new BusinessException("密碼修改失敗，請稍後重試");
        }
        passwordFailures.remove(accountId);
        log.info("商家員工自助改密成功，已撤销改密前签发的令牌: accountId={}, loginAccount={}",
                accountId, account.getLoginAccount());
    }

    /** 改密频率限制校验：旧口令连续错满上限就锁定剩余时间 */
    private void assertPasswordChangeNotLocked(Long accountId) {
        PasswordFailure failure = passwordFailures.get(accountId);
        if (failure == null) {
            return;
        }
        long elapsed = System.currentTimeMillis() - failure.firstFailAt;
        if (elapsed > PASSWORD_FAILURE_LOCK_MS) {
            passwordFailures.remove(accountId);
            return;
        }
        if (failure.count.get() >= MAX_PASSWORD_FAILURES) {
            long remainMinutes = (PASSWORD_FAILURE_LOCK_MS - elapsed) / 60000 + 1;
            throw new BusinessException("當前密碼連續輸錯次數過多，請 " + remainMinutes + " 分鐘後再試，或聯繫集團管理員重置密碼");
        }
    }

    /** 记录一次旧口令错误（只计旧口令，其它校验失败不计，避免自己把自己锁在门外） */
    private void recordPasswordFailure(Long accountId) {
        PasswordFailure failure = passwordFailures.computeIfAbsent(accountId, key -> {
            PasswordFailure created = new PasswordFailure();
            created.firstFailAt = System.currentTimeMillis();
            return created;
        });
        failure.count.incrementAndGet();
    }

    private List<Long> loadStoreIds(Long accountId) {
        return accountStoreMapper.selectList(new QueryWrapper<BizMerchantAccountStore>()
                        .eq("account_id", accountId))
                .stream().map(BizMerchantAccountStore::getStoreId).toList();
    }

    /**
     * 角色数据授权收敛（商家数据授权）：账号关联门店 ∩ 角色被授范围。
     * <p>口径：
     * <ul>
     *   <li>角色未配置任何数据授权 → 沿用现状（账号关联门店），存量行为不变；</li>
     *   <li>角色配了门店授权 → 只认这些门店（与平台侧 392 口径一致，收窄）；</li>
     *   <li>角色只配了集团授权 → 账号门店中属于这些集团的门店；</li>
     *   <li>交集为空 → 无任何门店，范围校验一律拒绝，绝不退化成「全部可见」。</li>
     * </ul>
     * <p>账号的集团/门店归属只能来自本账号绑定与角色数据授权的交集，不得由前端传参决定。
     */
    private List<Long> applyRoleDataAuth(Long roleId, List<Long> storeIds) {
        if (roleId == null || storeIds.isEmpty()) {
            return storeIds;
        }
        List<String> roleStoreCodes = jdbcTemplate.queryForList(
                "SELECT store_code FROM sys_data_authorization_store "
                        + "WHERE target_type = 'role' AND target_id = ? AND status = 1 AND deleted = 0",
                String.class, roleId);
        List<String> roleGroupCodes = jdbcTemplate.queryForList(
                "SELECT group_code FROM sys_data_authorization "
                        + "WHERE target_type = 'role' AND target_id = ? AND status = 1 AND deleted = 0",
                String.class, roleId);
        if (roleStoreCodes.isEmpty() && roleGroupCodes.isEmpty()) {
            return storeIds;
        }
        String idMarks = storeIds.stream().map(id -> "?").collect(Collectors.joining(","));
        List<Object> args = new ArrayList<>(storeIds);
        String sql;
        if (!roleStoreCodes.isEmpty()) {
            String codeMarks = roleStoreCodes.stream().map(code -> "?").collect(Collectors.joining(","));
            sql = "SELECT id FROM biz_store WHERE deleted = 0 AND id IN (" + idMarks + ") "
                    + "AND store_code IN (" + codeMarks + ")";
            args.addAll(roleStoreCodes);
        } else {
            String groupMarks = roleGroupCodes.stream().map(code -> "?").collect(Collectors.joining(","));
            sql = "SELECT s.id FROM biz_store s JOIN biz_merchant_group g ON g.id = s.group_id AND g.deleted = 0 "
                    + "WHERE s.deleted = 0 AND s.id IN (" + idMarks + ") AND g.group_code IN (" + groupMarks + ")";
            args.addAll(roleGroupCodes);
        }
        List<Long> allowed = jdbcTemplate.queryForList(sql, Long.class, args.toArray());
        log.debug("商家帳號門店範圍按角色數據授權收斂：role={}，帳號門店 {} → 生效 {}", roleId, storeIds.size(), allowed.size());
        return allowed;
    }

    /** 数据范围维度：集团编码 + 关联门店的编码与品牌（去重、保持顺序） */
    private record StoreScope(String groupCode, List<String> storeCodes, List<String> brands) {
    }

    /**
     * 载入数据范围维度。关联门店为空时两个列表都为空——范围校验按「无任何门店」拒绝，
     * 绝不能退化成「全部可见」。
     */
    private StoreScope loadStoreScope(Long groupId, List<Long> storeIds) {
        String groupCode = null;
        try {
            groupCode = jdbcTemplate.queryForObject(
                    "SELECT group_code FROM biz_merchant_group WHERE id = ? AND deleted = 0", String.class, groupId);
        } catch (org.springframework.dao.EmptyResultDataAccessException ex) {
            log.warn("商家帳號所屬集團不存在: groupId={}", groupId);
        }
        List<String> codes = new ArrayList<>();
        List<String> brands = new ArrayList<>();
        if (!storeIds.isEmpty()) {
            String marks = storeIds.stream().map(id -> "?").collect(Collectors.joining(","));
            jdbcTemplate.query("SELECT store_code, brand FROM biz_store WHERE deleted = 0 AND id IN (" + marks + ")",
                    rs -> {
                        String code = rs.getString("store_code");
                        if (code != null && !code.isBlank() && !codes.contains(code)) {
                            codes.add(code);
                        }
                        // 门店品牌列可能是逗号分隔的多个品牌（一家店挂多品牌），拆开逐个登记，
                        // 否则商家按单个品牌查询时会被误判成「非本店品牌」
                        String brand = rs.getString("brand");
                        if (brand != null) {
                            for (String one : brand.split(",")) {
                                String trimmed = one.trim();
                                if (!trimmed.isEmpty() && !brands.contains(trimmed)) {
                                    brands.add(trimmed);
                                }
                            }
                        }
                    }, storeIds.toArray());
        }
        return new StoreScope(groupCode, List.copyOf(codes), List.copyOf(brands));
    }
}
