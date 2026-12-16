/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service.impl;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.constant.RoleScopes;
import com.mftb.admin.dto.DateTimeFormats;
import com.mftb.admin.dto.MerchantDataAuthRequest;
import com.mftb.admin.dto.MerchantDataAuthVO;
import com.mftb.admin.entity.SysRole;
import com.mftb.admin.mapper.SysRoleMapper;
import com.mftb.admin.service.DataScopeService;
import com.mftb.admin.service.MerchantDataAuthService;
import com.mftb.admin.util.OperatorResolver;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.sql.Timestamp;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * 商家数据授权实现。
 * <p>三条边界：
 * <ol>
 *   <li>角色必须是 {@code role_scope=2}，否则一律 404（不暴露平台角色 ID 是否存在）；</li>
 *   <li>门店必须属于所选集团——商家员工账号绑定集团，跨集团门店等于把别家门店授权出去；</li>
 *   <li>保存是整集合替换：先撤掉该角色下其它集团与全部旧门店，再按所选重建，
 *       避免「界面只显示一个集团、库里却留着旧集团」这类半保存状态。</li>
 * </ol>
 * <p>生效口径在 {@code MerchantAuthServiceImpl.loadPrincipal}：账号关联门店 ∩ 角色数据授权，
 * 未配置角色数据授权时沿用现状（账号关联门店），交集为空即「无任何门店」，绝不退化成全部可见。
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class MerchantDataAuthServiceImpl implements MerchantDataAuthService {

    private static final String TARGET_TYPE = "role";

    /** 角色状态：1=启用（与 sys_role.status 同口径） */
    private static final int STATUS_ENABLED = 1;

    /** 内置超级管理员角色编码，任何入口都不得经本服务改写 */
    private static final String BUILTIN_ADMIN_ROLE_CODE = "admin";

    private final SysRoleMapper sysRoleMapper;
    private final JdbcTemplate jdbcTemplate;
    private final OperatorResolver operatorResolver;
    private final DataScopeService dataScopeService;

    @Override
    public List<MerchantDataAuthVO> list() {
        List<SysRole> roles = sysRoleMapper.selectList(new LambdaQueryWrapper<SysRole>()
                .eq(SysRole::getRoleScope, RoleScopes.MERCHANT_GROUP)
                .eq(SysRole::getStatus, STATUS_ENABLED)
                .orderByAsc(SysRole::getId));
        return buildVOs(roles);
    }

    @Override
    public MerchantDataAuthVO get(Long roleId) {
        return buildVOs(List.of(requireMerchantRole(roleId))).get(0);
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public MerchantDataAuthVO save(Long roleId, MerchantDataAuthRequest request) {
        SysRole role = requireMerchantRole(roleId);
        String groupCode = request.getGroupCode().trim();
        assertGroupExists(groupCode);
        List<String> storeCodes = normalizeStoreCodes(request.getStoreCodes());
        assertStoresBelongToGroup(storeCodes, groupCode);

        String operator = operatorResolver.currentOperatorName();
        // 整集合替换：先撤掉该角色下其它集团与全部旧门店，再按所选重建
        jdbcTemplate.update("UPDATE sys_data_authorization SET deleted = 1, updated_by = ?, updated_at = NOW() "
                        + "WHERE target_type = ? AND target_id = ? AND deleted = 0 AND group_code <> ?",
                operator, TARGET_TYPE, roleId, groupCode);
        upsertGroup(roleId, groupCode, operator);

        jdbcTemplate.update("UPDATE sys_data_authorization_store SET deleted = 1, updated_by = ?, updated_at = NOW() "
                        + "WHERE target_type = ? AND target_id = ? AND deleted = 0",
                operator, TARGET_TYPE, roleId);
        for (String storeCode : storeCodes) {
            upsertStore(roleId, storeCode, operator);
        }

        dataScopeService.evictAll();
        log.info("商家数据授权已保存: role#{} → 集团 {}，门店 {} 家", roleId, groupCode, storeCodes.size());
        return buildVOs(List.of(role)).get(0);
    }

    @Override
    public List<Map<String, Object>> groupOptions() {
        List<Map<String, Object>> result = new ArrayList<>();
        jdbcTemplate.query(
                "SELECT group_code, group_name FROM biz_merchant_group WHERE deleted = 0 ORDER BY group_code",
                rs -> {
                    Map<String, Object> map = new HashMap<>();
                    map.put("groupCode", rs.getString("group_code"));
                    map.put("groupName", rs.getString("group_name"));
                    result.add(map);
                });
        return result;
    }

    @Override
    public List<Map<String, Object>> storeOptions(String groupCode) {
        if (!StringUtils.hasText(groupCode)) {
            return List.of();
        }
        List<Map<String, Object>> result = new ArrayList<>();
        jdbcTemplate.query(
                "SELECT s.store_code, s.store_name FROM biz_store s "
                        + "JOIN biz_merchant_group g ON g.id = s.group_id AND g.deleted = 0 "
                        + "WHERE s.deleted = 0 AND g.group_code = ? ORDER BY s.id",
                rs -> {
                    Map<String, Object> map = new HashMap<>();
                    map.put("storeCode", rs.getString("store_code"));
                    map.put("storeName", rs.getString("store_name"));
                    result.add(map);
                },
                groupCode.trim());
        return result;
    }

    /* ==================== 内部方法 ==================== */

    /**
     * 批量组装列表行：集团授权、门店授权、绑定账号数与最后更新信息一次取回，
     * 避免前端按角色逐个请求（列表页 N+1）。
     */
    private List<MerchantDataAuthVO> buildVOs(List<SysRole> roles) {
        if (roles.isEmpty()) {
            return List.of();
        }
        List<Long> roleIds = roles.stream().map(SysRole::getId).toList();
        String marks = roleIds.stream().map(id -> "?").collect(Collectors.joining(","));

        Map<Long, List<String>> groupCodes = new HashMap<>();
        Map<Long, List<String>> groupNames = new HashMap<>();
        Map<Long, List<String>> storeCodes = new HashMap<>();
        Map<Long, List<String>> storeNames = new HashMap<>();
        Map<Long, String> latestBy = new HashMap<>();
        Map<Long, LocalDateTime> latestAt = new HashMap<>();

        List<Object> groupArgs = new ArrayList<>();
        groupArgs.add(TARGET_TYPE);
        groupArgs.addAll(roleIds);
        for (Map<String, Object> row : jdbcTemplate.queryForList(
                "SELECT a.target_id, a.group_code, g.group_name, a.updated_by, a.updated_at "
                        + "FROM sys_data_authorization a "
                        + "LEFT JOIN biz_merchant_group g ON g.group_code = a.group_code AND g.deleted = 0 "
                        + "WHERE a.target_type = ? AND a.target_id IN (" + marks + ") "
                        + "AND a.status = 1 AND a.deleted = 0 ORDER BY a.group_code",
                groupArgs.toArray())) {
            long roleId = toLong(row.get("target_id"));
            String code = (String) row.get("group_code");
            String name = (String) row.get("group_name");
            groupCodes.computeIfAbsent(roleId, key -> new ArrayList<>()).add(code);
            groupNames.computeIfAbsent(roleId, key -> new ArrayList<>()).add(name == null ? code : name);
            trackLatest(roleId, (String) row.get("updated_by"), row.get("updated_at"), latestBy, latestAt);
        }

        List<Object> storeArgs = new ArrayList<>();
        storeArgs.add(TARGET_TYPE);
        storeArgs.addAll(roleIds);
        for (Map<String, Object> row : jdbcTemplate.queryForList(
                "SELECT s.target_id, s.store_code, st.store_name, s.updated_by, s.updated_at "
                        + "FROM sys_data_authorization_store s "
                        + "LEFT JOIN biz_store st ON st.store_code = s.store_code AND st.deleted = 0 "
                        + "WHERE s.target_type = ? AND s.target_id IN (" + marks + ") "
                        + "AND s.status = 1 AND s.deleted = 0 ORDER BY s.store_code",
                storeArgs.toArray())) {
            long roleId = toLong(row.get("target_id"));
            String code = (String) row.get("store_code");
            String name = (String) row.get("store_name");
            storeCodes.computeIfAbsent(roleId, key -> new ArrayList<>()).add(code);
            storeNames.computeIfAbsent(roleId, key -> new ArrayList<>()).add(name == null ? code : name);
            trackLatest(roleId, (String) row.get("updated_by"), row.get("updated_at"), latestBy, latestAt);
        }

        // 员工人数 = 绑定该角色的商家员工账号数（商家账号独立表，不复用 sys_user）
        Map<Long, Integer> accountCounts = new HashMap<>();
        for (Map<String, Object> row : jdbcTemplate.queryForList(
                "SELECT role_id, COUNT(*) AS cnt FROM biz_merchant_account "
                        + "WHERE deleted = 0 AND role_id IN (" + marks + ") GROUP BY role_id",
                roleIds.toArray())) {
            accountCounts.put(toLong(row.get("role_id")), (int) toLong(row.get("cnt")));
        }

        return roles.stream().map(role -> {
            MerchantDataAuthVO vo = new MerchantDataAuthVO();
            vo.setRoleId(role.getId());
            vo.setRoleName(role.getName());
            vo.setDescription(role.getDescription());
            vo.setGroupCodes(groupCodes.getOrDefault(role.getId(), List.of()));
            vo.setGroupNames(groupNames.getOrDefault(role.getId(), List.of()));
            vo.setStoreCodes(storeCodes.getOrDefault(role.getId(), List.of()));
            vo.setStoreNames(storeNames.getOrDefault(role.getId(), List.of()));
            vo.setUserCount(accountCounts.getOrDefault(role.getId(), 0));
            vo.setUpdatedBy(latestBy.get(role.getId()));
            vo.setUpdatedAt(DateTimeFormats.of(latestAt.get(role.getId())));
            return vo;
        }).toList();
    }

    private static long toLong(Object value) {
        return value instanceof Number number ? number.longValue() : 0L;
    }

    /** 记录该角色最近一次授权变更（取集团行与门店行里 updated_at 最大者） */
    private static void trackLatest(long roleId, String updatedBy, Object updatedAt,
                                    Map<Long, String> latestBy, Map<Long, LocalDateTime> latestAt) {
        LocalDateTime candidate = toLocalDateTime(updatedAt);
        if (candidate == null) {
            return;
        }
        LocalDateTime current = latestAt.get(roleId);
        if (current == null || candidate.isAfter(current)) {
            latestAt.put(roleId, candidate);
            latestBy.put(roleId, updatedBy);
        }
    }

    private static LocalDateTime toLocalDateTime(Object value) {
        if (value instanceof Timestamp timestamp) {
            return timestamp.toLocalDateTime();
        }
        if (value instanceof LocalDateTime dateTime) {
            return dateTime;
        }
        return null;
    }

    /** 作用域校验：不是集團側角色就当不存在，避免用 403/404 差异探测平台角色 ID */
    private SysRole requireMerchantRole(Long roleId) {
        if (roleId == null) {
            throw new BusinessException(404, "角色不存在");
        }
        SysRole role = sysRoleMapper.selectById(roleId);
        if (role == null || role.getRoleScope() == null || role.getRoleScope() != RoleScopes.MERCHANT_GROUP) {
            throw new BusinessException(404, "角色不存在");
        }
        if (BUILTIN_ADMIN_ROLE_CODE.equalsIgnoreCase(role.getCode())) {
            throw new BusinessException(422, "內置超級管理員角色不可在此入口操作");
        }
        return role;
    }

    private void assertGroupExists(String groupCode) {
        Integer count = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM biz_merchant_group WHERE deleted = 0 AND group_code = ?",
                Integer.class, groupCode);
        if (count == null || count == 0) {
            throw new BusinessException(422, "集團不存在或已刪除：" + groupCode);
        }
    }

    private List<String> normalizeStoreCodes(List<String> storeCodes) {
        if (storeCodes == null) {
            return List.of();
        }
        return storeCodes.stream()
                .filter(StringUtils::hasText)
                .map(String::trim)
                .distinct()
                .toList();
    }

    /** 门店必须全部属于所选集团，否则 422 */
    private void assertStoresBelongToGroup(List<String> storeCodes, String groupCode) {
        if (storeCodes.isEmpty()) {
            return;
        }
        String marks = storeCodes.stream().map(code -> "?").collect(Collectors.joining(","));
        Object[] args = new Object[storeCodes.size() + 1];
        args[0] = groupCode;
        for (int i = 0; i < storeCodes.size(); i++) {
            args[i + 1] = storeCodes.get(i);
        }
        List<String> found = jdbcTemplate.queryForList(
                "SELECT s.store_code FROM biz_store s "
                        + "JOIN biz_merchant_group g ON g.id = s.group_id AND g.deleted = 0 "
                        + "WHERE s.deleted = 0 AND g.group_code = ? AND s.store_code IN (" + marks + ")",
                String.class, args);
        Set<String> ok = new HashSet<>(found);
        List<String> bad = storeCodes.stream().filter(code -> !ok.contains(code)).toList();
        if (!bad.isEmpty()) {
            throw new BusinessException(422, "門店不屬於所選集團：" + String.join("、", bad));
        }
    }

    /**
     * 集团行落库（唯一键 target_type+target_id+group_code 含逻辑删除行，故只能「恢复或插入」，
     * 不能直接 INSERT IGNORE 之外的新行）。
     */
    private void upsertGroup(Long roleId, String groupCode, String operator) {
        List<Long> ids = jdbcTemplate.queryForList(
                "SELECT id FROM sys_data_authorization "
                        + "WHERE target_type = ? AND target_id = ? AND group_code = ? LIMIT 1",
                Long.class, TARGET_TYPE, roleId, groupCode);
        if (ids.isEmpty()) {
            jdbcTemplate.update("INSERT INTO sys_data_authorization "
                            + "(target_type, target_id, group_code, status, created_by, updated_by, deleted) "
                            + "VALUES (?, ?, ?, 1, ?, ?, 0)",
                    TARGET_TYPE, roleId, groupCode, operator, operator);
            return;
        }
        jdbcTemplate.update("UPDATE sys_data_authorization SET deleted = 0, status = 1, updated_by = ?, "
                + "updated_at = NOW() WHERE id = ?", operator, ids.get(0));
    }

    /** 门店行落库（唯一键 target_type+target_id+store_code，同样只能「恢复或插入」） */
    private void upsertStore(Long roleId, String storeCode, String operator) {
        List<Long> ids = jdbcTemplate.queryForList(
                "SELECT id FROM sys_data_authorization_store "
                        + "WHERE target_type = ? AND target_id = ? AND store_code = ? LIMIT 1",
                Long.class, TARGET_TYPE, roleId, storeCode);
        if (ids.isEmpty()) {
            jdbcTemplate.update("INSERT INTO sys_data_authorization_store "
                            + "(target_type, target_id, store_code, status, created_by, updated_by, deleted) "
                            + "VALUES (?, ?, ?, 1, ?, ?, 0)",
                    TARGET_TYPE, roleId, storeCode, operator, operator);
            return;
        }
        jdbcTemplate.update("UPDATE sys_data_authorization_store SET deleted = 0, status = 1, updated_by = ?, "
                + "updated_at = NOW() WHERE id = ?", operator, ids.get(0));
    }
}
