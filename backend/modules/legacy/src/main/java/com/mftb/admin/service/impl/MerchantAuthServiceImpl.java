/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service.impl;

import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.constant.RoleScopes;
import com.mftb.admin.dto.MerchantLoginVO;
import com.mftb.admin.entity.BizMerchantAccount;
import com.mftb.admin.entity.BizMerchantAccountStore;
import com.mftb.admin.mapper.BizMerchantAccountMapper;
import com.mftb.admin.mapper.BizMerchantAccountStoreMapper;
import com.mftb.admin.security.MerchantPrincipal;
import com.mftb.admin.service.MerchantAuthService;
import com.mftb.admin.util.JwtUtil;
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
                account.getRoleId(), account.getGroupId()));
        vo.setAccountId(account.getId());
        vo.setName(account.getName());
        vo.setLoginAccount(account.getLoginAccount());
        vo.setGroupId(account.getGroupId());
        vo.setRoleId(account.getRoleId());
        vo.setStoreIds(loadStoreIds(account.getId()));
        log.info("商家員工登錄成功：{}（集團 {}）", account.getLoginAccount(), account.getGroupId());
        return vo;
    }

    @Override
    public MerchantPrincipal loadPrincipal(Long accountId) {
        if (accountId == null) {
            return null;
        }
        BizMerchantAccount account = accountMapper.selectById(accountId);
        if (account == null || (account.getStatus() != null && account.getStatus() == STATUS_FROZEN)) {
            return null;
        }
        List<Long> storeIds = loadStoreIds(accountId);
        StoreScope scope = loadStoreScope(account.getGroupId(), storeIds);
        return new MerchantPrincipal(account.getId(), account.getLoginAccount(), account.getName(),
                account.getGroupId(), scope.groupCode(), account.getRoleId(), storeIds,
                scope.storeCodes(), scope.brands());
    }

    private List<Long> loadStoreIds(Long accountId) {
        return accountStoreMapper.selectList(new QueryWrapper<BizMerchantAccountStore>()
                        .eq("account_id", accountId))
                .stream().map(BizMerchantAccountStore::getStoreId).toList();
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
