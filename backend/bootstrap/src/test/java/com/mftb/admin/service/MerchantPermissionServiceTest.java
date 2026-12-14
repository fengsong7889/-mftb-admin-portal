/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service;

import com.mftb.admin.security.MerchantPrincipal;
import com.mftb.admin.service.impl.MerchantPermissionServiceImpl;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.jdbc.core.JdbcTemplate;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.when;

/**
 * 商家侧权限判定的四道边界（S3b）：白名单菜单（2026-12-14 起只有店鋪經營）、集團側角色、菜单动作、系统准入。
 * <p>每道边界单独有一个「缺了就拒」的用例——判定写宽一格，商家就能碰到平台菜单。
 */
@ExtendWith(MockitoExtension.class)
class MerchantPermissionServiceTest {

    @Mock
    private JdbcTemplate jdbcTemplate;

    @InjectMocks
    private MerchantPermissionServiceImpl service;

    private MerchantPrincipal principal;

    @BeforeEach
    void setUp() {
        principal = new MerchantPrincipal(7L, "mg_user", "張三", 3L, "G001", 9L, List.of(11L),
                List.of("MD000001"), List.of("品牌A"));
    }

    private void menuBelongsTo(String systemCode) {
        when(jdbcTemplate.queryForList(contains("system_code FROM sys_menu"), eq(String.class), any(Object[].class)))
                .thenReturn(systemCode == null ? List.of() : List.of(systemCode));
    }

    private void systemAdmission(int count) {
        when(jdbcTemplate.queryForObject(contains("sys_role_system"), eq(Integer.class), any(Object[].class)))
                .thenReturn(count);
    }

    private void roleIsMerchantScope(int count) {
        when(jdbcTemplate.queryForObject(contains("FROM sys_role WHERE"), eq(Integer.class), any(Object[].class)))
                .thenReturn(count);
    }

    private void roleMenuActions(String actions) {
        when(jdbcTemplate.queryForList(contains("FROM sys_role_menu"), eq(String.class), any(Object[].class)))
                .thenReturn(actions == null ? List.of() : List.of(actions));
    }

    @Test
    @DisplayName("四道边界都满足才放行")
    void grantsWhenAllBoundariesHold() {
        menuBelongsTo("seller");
        systemAdmission(1);
        roleIsMerchantScope(1);
        roleMenuActions("[\"view\",\"create\",\"export\"]");

        assertTrue(service.hasPermission(principal, "promotion-sales-config", "view"));
        assertTrue(service.hasPermission(principal, "promotion-sales-config", "create"));
    }

    @Test
    @DisplayName("动作没授到就拒绝：有菜单不等于放行")
    void deniesWhenActionMissing() {
        menuBelongsTo("seller");
        systemAdmission(1);
        roleIsMerchantScope(1);
        roleMenuActions("[\"view\"]");

        assertFalse(service.hasPermission(principal, "promotion-sales-config", "create"));
    }

    @Test
    @DisplayName("菜单不在商家可授系统白名单内就拒绝（平台菜单、目录、已删菜单都查不到）")
    void deniesWhenMenuOutsideWhitelist() {
        menuBelongsTo(null);

        assertFalse(service.hasPermission(principal, "role-management", "view"));
        // 外賣/團購/超市已移出可授面：菜单即使被查询带出也必须拒
        assertFalse(service.hasPermission(principal, "delivery-order-list", "view"));
    }

    @Test
    @DisplayName("没有该系统准入就拒绝：授权面与准入面必须一致")
    void deniesWithoutSystemAdmission() {
        menuBelongsTo("seller");
        systemAdmission(0);

        assertFalse(service.hasPermission(principal, "promotion-sales-config", "view"));
    }

    @Test
    @DisplayName("角色不是启用中的集團側角色就拒绝：平台角色与内置 admin 一律不算")
    void deniesWhenRoleIsNotMerchantScope() {
        menuBelongsTo("seller");
        systemAdmission(1);
        roleIsMerchantScope(0);

        assertFalse(service.hasPermission(principal, "promotion-sales-config", "view"));
    }

    @Test
    @DisplayName("授权动作串解析失败按无授权处理，绝不当成放行")
    void malformedActionsTreatedAsDenied() {
        menuBelongsTo("seller");
        systemAdmission(1);
        roleIsMerchantScope(1);
        roleMenuActions("not-json");

        assertFalse(service.hasPermission(principal, "promotion-sales-config", "view"));
    }

    @Test
    @DisplayName("系统准入只认白名单内的系统：平台系统直接拒绝，连库都不用查")
    void systemAccessRejectsPlatformSystems() {
        assertFalse(service.hasSystemAccess(principal, "iam"));
        assertFalse(service.hasSystemAccess(principal, "merchant"));
        assertFalse(service.hasSystemAccess(principal, "delivery"));
        assertFalse(service.hasSystemAccess(principal, "groupbuy"));
        assertFalse(service.hasSystemAccess(principal, "supermarket"));
        assertFalse(service.hasSystemAccess(null, "delivery"));
    }

    @Test
    @DisplayName("没有动作时按查看判定")
    void blankActionFallsBackToView() {
        menuBelongsTo("seller");
        systemAdmission(1);
        roleIsMerchantScope(1);
        roleMenuActions("[\"view\"]");

        assertTrue(service.hasPermission(principal, "promotion-sales-config", null));
        assertTrue(service.hasPermission(principal, "promotion-sales-config", ""));
    }

    @Test
    @DisplayName("主体缺角色或菜单键为空时一律拒绝")
    void nullPrincipalOrMenuDenied() {
        assertFalse(service.hasPermission(null, "promotion-sales-config", "view"));
        assertFalse(service.hasPermission(principal, null, "view"));
    }
}
