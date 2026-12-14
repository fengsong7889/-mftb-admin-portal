/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service.impl;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.mftb.admin.constant.RoleScopes;
import com.mftb.admin.security.MerchantPrincipal;
import com.mftb.admin.service.MerchantPermissionService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.util.List;
import java.util.stream.Collectors;

/**
 * 商家侧权限判定实现（批次6 第二步 S3b）。
 * <p>四道边界缺一不可：
 * <ol>
 *   <li>菜单必须属于商家可授系统白名单且是可进入的页面——否则商家账号能碰到平台菜单；</li>
 *   <li>角色必须是启用中的集團側角色——平台角色与内置 admin 一律不算；</li>
 *   <li>角色必须有该菜单的授权且动作命中——不写「有菜单就放行」；</li>
 *   <li>角色必须有该系统的准入（sys_role_system）——授权面与准入面必须一致。</li>
 * </ol>
 * <p>暂不做缓存：商家请求量远小于平台，先保证判定正确；后续需要时按 roleId 缓存并接入 evictAll。
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class MerchantPermissionServiceImpl implements MerchantPermissionService {

    private static final ObjectMapper MAPPER = new ObjectMapper();

    private final JdbcTemplate jdbcTemplate;

    @Override
    public boolean hasPermission(MerchantPrincipal principal, String menuKey, String action) {
        if (principal == null || principal.roleId() == null || !StringUtils.hasText(menuKey)) {
            return false;
        }
        String required = StringUtils.hasText(action) ? action : "view";
        List<String> systems = jdbcTemplate.queryForList(
                "SELECT system_code FROM sys_menu WHERE menu_key = ? AND deleted = 0 AND status = 1 AND type = 2 "
                        + "AND system_code IN (" + whitelistClause() + ")",
                String.class, menuKey);
        if (systems.isEmpty()) {
            return false;
        }
        if (!hasSystemAccess(principal, systems.get(0))) {
            return false;
        }
        Integer roleCount = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM sys_role WHERE id = ? AND deleted = 0 AND status = 1 AND role_scope = ?",
                Integer.class, principal.roleId(), RoleScopes.MERCHANT_GROUP);
        if (roleCount == null || roleCount == 0) {
            return false;
        }
        List<String> actionRows = jdbcTemplate.queryForList(
                "SELECT rm.actions FROM sys_role_menu rm JOIN sys_menu m ON m.id = rm.menu_id AND m.deleted = 0 "
                        + "WHERE rm.role_id = ? AND m.menu_key = ?",
                String.class, principal.roleId(), menuKey);
        return actionRows.stream().anyMatch(actions -> parseActions(actions).contains(required));
    }

    @Override
    public boolean hasSystemAccess(MerchantPrincipal principal, String systemCode) {
        if (principal == null || principal.roleId() == null || !StringUtils.hasText(systemCode)
                || !RoleScopes.MERCHANT_GRANTABLE_SYSTEMS.contains(systemCode)) {
            return false;
        }
        Integer count = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM sys_role_system WHERE role_id = ? AND system_code = ?",
                Integer.class, principal.roleId(), systemCode);
        return count != null && count > 0;
    }

    /**
     * 白名单来自代码常量（不是用户输入），直接拼成带引号的字面量列表：
     * 既避免占位符与参数个数对不上的错，也没有任何注入面。
     */
    private static String whitelistClause() {
        return RoleScopes.MERCHANT_GRANTABLE_SYSTEMS.stream()
                .map(code -> "'" + code + "'")
                .collect(Collectors.joining(","));
    }

    /** sys_role_menu.actions 是 JSON 数组字面量；解析失败按「无授权」处理，绝不当成放行 */
    private static List<String> parseActions(String actions) {
        if (!StringUtils.hasText(actions)) {
            return List.of();
        }
        try {
            return MAPPER.readValue(actions, new TypeReference<List<String>>() {
            });
        } catch (Exception ex) {
            log.warn("商家授權動作解析失敗，按無授權處理: {}", actions);
            return List.of();
        }
    }
}
