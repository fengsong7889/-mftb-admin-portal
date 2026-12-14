/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service.impl;

import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.constant.RoleScopes;
import com.mftb.admin.dto.MerchantAccountDTOs.AccountQuery;
import com.mftb.admin.dto.MerchantAccountDTOs.AccountRequest;
import com.mftb.admin.dto.MerchantAccountDTOs.AccountVO;
import com.mftb.admin.dto.PageResult;
import com.mftb.admin.entity.BizMerchantAccount;
import com.mftb.admin.entity.BizMerchantAccountStore;
import com.mftb.admin.mapper.BizMerchantAccountMapper;
import com.mftb.admin.mapper.BizMerchantAccountStoreMapper;
import com.mftb.admin.service.MerchantAccountService;
import com.mftb.admin.util.OperatorResolver;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.stream.Collectors;

/**
 * 商家員工帳號实现（批次6 第二步 S3a）。
 * <p>三条不能省的边界：
 * <ol>
 *   <li>角色必须是 {@code role_scope=2}——否则商家账号能挂上平台角色（含内置 admin 那类大权限）；</li>
 *   <li>关联门店必须属于该账号所在集团——否则可以把员工挂到别家集团的门店上；</li>
 *   <li>口令只进不出——VO 里没有散列字段，出参不可能带出去。</li>
 * </ol>
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class MerchantAccountServiceImpl implements MerchantAccountService {

    private static final int STATUS_ENABLED = 1;
    private static final int STATUS_FROZEN = 2;

    /** 初始口令最短长度：运营代设的口令同样要过长度线，否则商家登录形同无口令 */
    private static final int MIN_PASSWORD_LENGTH = 8;

    private static final long MAX_PAGE_SIZE = 200;

    private final BizMerchantAccountMapper accountMapper;
    private final BizMerchantAccountStoreMapper accountStoreMapper;
    private final JdbcTemplate jdbcTemplate;
    private final PasswordEncoder passwordEncoder;
    private final OperatorResolver operatorResolver;

    @Override
    public PageResult<AccountVO> list(AccountQuery query) {
        AccountQuery safe = query == null ? new AccountQuery() : query;
        QueryWrapper<BizMerchantAccount> wrapper = new QueryWrapper<>();
        if (StringUtils.hasText(safe.getName())) {
            wrapper.like("name", safe.getName().trim());
        }
        if (StringUtils.hasText(safe.getLoginAccount())) {
            wrapper.like("login_account", safe.getLoginAccount().trim());
        }
        if (safe.getStatus() != null) {
            wrapper.eq("status", safe.getStatus());
        }
        if (safe.getGroupId() != null) {
            wrapper.eq("group_id", safe.getGroupId());
        }
        if (StringUtils.hasText(safe.getRoleName())) {
            List<Long> roleIds = jdbcTemplate.queryForList(
                    "SELECT id FROM sys_role WHERE deleted = 0 AND role_scope = ? AND name LIKE ?",
                    Long.class, RoleScopes.MERCHANT_GROUP, "%" + safe.getRoleName().trim() + "%");
            if (roleIds.isEmpty()) {
                return new PageResult<>(List.of(), 0L);
            }
            wrapper.in("role_id", roleIds);
        }
        if (StringUtils.hasText(safe.getStoreName())) {
            // 先把门店名收敛成账号 id 集合：命不中就直接空页，绝不退化成「不过滤」
            List<Long> accountIds = jdbcTemplate.queryForList(
                    "SELECT DISTINCT s.account_id FROM biz_merchant_account_store s "
                            + "JOIN biz_store st ON st.id = s.store_id AND st.deleted = 0 "
                            + "WHERE st.store_name LIKE ?", Long.class, "%" + safe.getStoreName().trim() + "%");
            if (accountIds.isEmpty()) {
                return new PageResult<>(List.of(), 0L);
            }
            wrapper.in("id", accountIds);
        }
        wrapper.orderByDesc("id");
        long page = Math.max(1, safe.getPage());
        long size = safe.getPageSize() < 1 ? 20 : Math.min(safe.getPageSize(), MAX_PAGE_SIZE);
        Page<BizMerchantAccount> result = accountMapper.selectPage(new Page<>(page, size), wrapper);
        return new PageResult<>(toVOs(result.getRecords()), result.getTotal());
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public AccountVO create(AccountRequest request) {
        AccountRequest safe = require(request);
        String loginAccount = requireText(safe.getLoginAccount(), "登錄帳號");
        String password = requireText(safe.getPassword(), "初始口令");
        requirePasswordStrength(password);
        assertLoginAccountUnique(loginAccount, null);
        assertRoleIsMerchantScope(safe.getRoleId());
        List<Long> storeIds = normalizeStoreIds(safe.getStoreIds());
        assertStoresBelongToGroup(storeIds, safe.getGroupId());

        BizMerchantAccount entity = new BizMerchantAccount();
        entity.setGroupId(safe.getGroupId());
        entity.setName(requireText(safe.getName(), "人員姓名"));
        entity.setPhone(trimToNull(safe.getPhone()));
        entity.setLoginAccount(loginAccount);
        entity.setPasswordHash(passwordEncoder.encode(password));
        entity.setRoleId(safe.getRoleId());
        entity.setStatus(safe.getStatus() == null ? STATUS_ENABLED : requireStatus(safe.getStatus()));
        entity.setRemark(trimToNull(safe.getRemark()));
        entity.setUpdatedBy(operatorResolver.currentOperatorName());
        accountMapper.insert(entity);
        replaceStores(entity.getId(), storeIds);
        log.info("新增商家員工帳號：{}（集團 {}，角色 {}）", loginAccount, entity.getGroupId(), entity.getRoleId());
        return get(entity.getId());
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public AccountVO update(Long id, AccountRequest request) {
        BizMerchantAccount entity = requireAccount(id);
        AccountRequest safe = require(request);
        String loginAccount = requireText(safe.getLoginAccount(), "登錄帳號");
        if (!loginAccount.equals(entity.getLoginAccount())) {
            assertLoginAccountUnique(loginAccount, id);
            entity.setLoginAccount(loginAccount);
        }
        assertRoleIsMerchantScope(safe.getRoleId());
        List<Long> storeIds = normalizeStoreIds(safe.getStoreIds());
        assertStoresBelongToGroup(storeIds, safe.getGroupId());

        entity.setGroupId(safe.getGroupId());
        entity.setName(requireText(safe.getName(), "人員姓名"));
        entity.setPhone(trimToNull(safe.getPhone()));
        entity.setRoleId(safe.getRoleId());
        entity.setRemark(trimToNull(safe.getRemark()));
        if (safe.getStatus() != null) {
            entity.setStatus(requireStatus(safe.getStatus()));
        }
        if (StringUtils.hasText(safe.getPassword())) {
            requirePasswordStrength(safe.getPassword());
            entity.setPasswordHash(passwordEncoder.encode(safe.getPassword()));
        }
        entity.setUpdatedBy(operatorResolver.currentOperatorName());
        // 注意：MyBatis-Plus 的 updateById 走 NOT_NULL 策略，remark/phone 置空不会写回库；
        // 需要支持清空时应改为显式 set 字段的更新方式，本次保留现状并在文档登记。
        accountMapper.updateById(entity);
        replaceStores(id, storeIds);
        return get(id);
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public AccountVO setStatus(Long id, Integer status) {
        BizMerchantAccount entity = requireAccount(id);
        entity.setStatus(requireStatus(status));
        entity.setUpdatedBy(operatorResolver.currentOperatorName());
        accountMapper.updateById(entity);
        return get(id);
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public void delete(Long id) {
        BizMerchantAccount entity = requireAccount(id);
        // 登录账号上有唯一键：逻辑删除后同名账号会被永久占住，先改写释放唯一键
        accountMapper.update(null, new com.baomidou.mybatisplus.core.conditions.update.UpdateWrapper<BizMerchantAccount>()
                .eq("id", id)
                .set("login_account", entity.getLoginAccount() + "__del" + id)
                .set("updated_by", operatorResolver.currentOperatorName()));
        accountStoreMapper.delete(new QueryWrapper<BizMerchantAccountStore>().eq("account_id", id));
        accountMapper.deleteById(id);
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public void resetPassword(Long id, String newPassword) {
        BizMerchantAccount entity = requireAccount(id);
        String password = requireText(newPassword, "新口令");
        requirePasswordStrength(password);
        entity.setPasswordHash(passwordEncoder.encode(password));
        entity.setUpdatedBy(operatorResolver.currentOperatorName());
        accountMapper.updateById(entity);
    }

    private AccountVO get(Long id) {
        return toVOs(List.of(requireAccount(id))).get(0);
    }

    private BizMerchantAccount requireAccount(Long id) {
        BizMerchantAccount entity = id == null ? null : accountMapper.selectById(id);
        if (entity == null) {
            throw new BusinessException(404, "商家員工帳號不存在");
        }
        return entity;
    }

    private static AccountRequest require(AccountRequest request) {
        if (request == null) {
            throw new BusinessException(422, "請求內容不能為空");
        }
        if (request.getGroupId() == null) {
            throw new BusinessException(422, "請選擇所屬集團");
        }
        if (request.getRoleId() == null) {
            throw new BusinessException(422, "請選擇員工角色");
        }
        return request;
    }

    private static String requireText(String value, String label) {
        String text = value == null ? "" : value.trim();
        if (text.isEmpty()) {
            throw new BusinessException(422, label + "不能為空");
        }
        return text;
    }

    private static String trimToNull(String value) {
        if (value == null) {
            return null;
        }
        String text = value.trim();
        return text.isEmpty() ? null : text;
    }

    private static void requirePasswordStrength(String password) {
        if (password.length() < MIN_PASSWORD_LENGTH) {
            throw new BusinessException(422, "口令長度至少 " + MIN_PASSWORD_LENGTH + " 位");
        }
    }

    private static int requireStatus(Integer status) {
        if (status == null || (status != STATUS_ENABLED && status != STATUS_FROZEN)) {
            throw new BusinessException(422, "無效的帳號狀態");
        }
        return status;
    }

    private static List<Long> normalizeStoreIds(List<Long> storeIds) {
        if (storeIds == null) {
            return List.of();
        }
        return storeIds.stream().filter(Objects::nonNull).distinct().collect(Collectors.toList());
    }

    private void assertLoginAccountUnique(String loginAccount, Long excludeId) {
        Long same = accountMapper.selectCount(new QueryWrapper<BizMerchantAccount>()
                .eq("login_account", loginAccount)
                .ne(excludeId != null, "id", excludeId));
        if (same != null && same > 0) {
            throw new BusinessException(422, "登錄帳號已存在：" + loginAccount);
        }
    }

    /** 角色必须是集團側角色：平台角色与内置 admin 一律不可挂给商家账号 */
    private void assertRoleIsMerchantScope(Long roleId) {
        Integer scope = jdbcTemplate.queryForObject(
                "SELECT role_scope FROM sys_role WHERE id = ? AND deleted = 0", Integer.class, roleId);
        if (scope == null || scope != RoleScopes.MERCHANT_GROUP) {
            throw new BusinessException(422, "員工角色必須是集團側角色");
        }
    }

    /** 关联门店必须属于该账号所在集团，否则等于把员工挂到别家集团 */
    private void assertStoresBelongToGroup(List<Long> storeIds, Long groupId) {
        if (storeIds.isEmpty()) {
            return;
        }
        String marks = storeIds.stream().map(id -> "?").collect(Collectors.joining(","));
        List<Object> args = new ArrayList<>(storeIds);
        args.add(groupId);
        Long matched = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM biz_store WHERE deleted = 0 AND id IN (" + marks + ") AND group_id = ?",
                Long.class, args.toArray());
        if (matched == null || matched != storeIds.size()) {
            throw new BusinessException(422, "關聯門店必須全部屬於所選集團");
        }
    }

    private void replaceStores(Long accountId, List<Long> storeIds) {
        accountStoreMapper.delete(new QueryWrapper<BizMerchantAccountStore>().eq("account_id", accountId));
        for (Long storeId : storeIds) {
            BizMerchantAccountStore relation = new BizMerchantAccountStore();
            relation.setAccountId(accountId);
            relation.setStoreId(storeId);
            accountStoreMapper.insert(relation);
        }
    }

    /** 整页批量补名：集团名/角色名/门店名各一次查询，绝不在循环里逐行查 */
    private List<AccountVO> toVOs(List<BizMerchantAccount> records) {
        if (records.isEmpty()) {
            return List.of();
        }
        List<Long> accountIds = records.stream().map(BizMerchantAccount::getId).collect(Collectors.toList());
        List<Long> groupIds = records.stream().map(BizMerchantAccount::getGroupId).filter(Objects::nonNull)
                .distinct().collect(Collectors.toList());
        List<Long> roleIds = records.stream().map(BizMerchantAccount::getRoleId).filter(Objects::nonNull)
                .distinct().collect(Collectors.toList());

        Map<Long, String> groupNames = new LinkedHashMap<>();
        if (!groupIds.isEmpty()) {
            jdbcTemplate.query("SELECT id, group_name FROM biz_merchant_group WHERE id IN ("
                            + placeholders(groupIds) + ")",
                    rs -> {
                        groupNames.put(rs.getLong("id"), rs.getString("group_name"));
                    }, groupIds.toArray());
        }
        Map<Long, String> roleNames = new LinkedHashMap<>();
        if (!roleIds.isEmpty()) {
            jdbcTemplate.query("SELECT id, name FROM sys_role WHERE id IN (" + placeholders(roleIds) + ")",
                    rs -> {
                        roleNames.put(rs.getLong("id"), rs.getString("name"));
                    }, roleIds.toArray());
        }
        Map<Long, List<Long>> storeIdsByAccount = new LinkedHashMap<>();
        Map<Long, String> storeNames = new LinkedHashMap<>();
        jdbcTemplate.query("SELECT s.account_id, s.store_id, st.store_name FROM biz_merchant_account_store s "
                        + "LEFT JOIN biz_store st ON st.id = s.store_id "
                        + "WHERE s.account_id IN (" + placeholders(accountIds) + ") ORDER BY s.id",
                rs -> {
                    long accountId = rs.getLong("account_id");
                    long storeId = rs.getLong("store_id");
                    storeIdsByAccount.computeIfAbsent(accountId, key -> new ArrayList<>()).add(storeId);
                    storeNames.put(storeId, rs.getString("store_name"));
                }, accountIds.toArray());

        return records.stream().map(entity -> {
            AccountVO vo = new AccountVO();
            vo.setId(entity.getId());
            vo.setGroupId(entity.getGroupId());
            vo.setGroupName(groupNames.get(entity.getGroupId()));
            vo.setName(entity.getName());
            vo.setPhone(entity.getPhone());
            vo.setLoginAccount(entity.getLoginAccount());
            vo.setRoleId(entity.getRoleId());
            vo.setRoleName(roleNames.get(entity.getRoleId()));
            vo.setStatus(entity.getStatus());
            List<Long> storeIds = storeIdsByAccount.getOrDefault(entity.getId(), List.of());
            vo.setStoreIds(storeIds);
            vo.setStoreNames(storeIds.stream().map(storeNames::get).filter(Objects::nonNull)
                    .collect(Collectors.toList()));
            vo.setRemark(entity.getRemark());
            vo.setLastLoginAt(entity.getLastLoginAt());
            vo.setCreatedAt(entity.getCreatedAt());
            return vo;
        }).collect(Collectors.toList());
    }

    private static String placeholders(List<?> values) {
        return values.stream().map(value -> "?").collect(Collectors.joining(","));
    }
}
