/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.aspect;

import com.mftb.admin.annotation.RequirePermission;
import com.mftb.admin.common.PermissionDeniedException;
import com.mftb.admin.security.MerchantPrincipal;
import com.mftb.admin.service.MerchantPermissionService;
import com.mftb.admin.service.PermissionService;
import org.aspectj.lang.ProceedingJoinPoint;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * 权限切面的商家分支（S3b/S4）。
 * <p>商家主体的判定必须完全走 {@code MerchantPermissionService}：平台侧的 {@code PermissionService}
 * 在商家会话下没有意义（商家没有 sys_user），一旦误用就会把平台口径带给商家。
 */
@ExtendWith(MockitoExtension.class)
class PermissionAspectMerchantTest {

    @Mock
    private PermissionService permissionService;
    @Mock
    private MerchantPermissionService merchantPermissionService;
    @Mock
    private ProceedingJoinPoint joinPoint;
    @Mock
    private RequirePermission annotation;

    private PermissionAspect aspect;
    private MerchantPrincipal merchant;

    @BeforeEach
    void setUp() {
        aspect = new PermissionAspect(permissionService);
        // 商家判定服务是可选项注入的字段（切片测试里没有它），这里显式塞入 mock
        org.springframework.test.util.ReflectionTestUtils.setField(aspect, "merchantPermissionService", merchantPermissionService);
        merchant = new MerchantPrincipal(7L, "mg_user", "張三", 3L, "G001", 9L,
                List.of(11L), List.of("MD000001"), List.of("品牌A"));
        UsernamePasswordAuthenticationToken authentication =
                new UsernamePasswordAuthenticationToken("mg_user", null, List.of());
        authentication.setDetails(merchant);
        SecurityContextHolder.getContext().setAuthentication(authentication);
    }

    @AfterEach
    void clearContext() {
        SecurityContextHolder.clearContext();
    }

    @Test
    @DisplayName("主锚点无权限、anyOf 命中商家菜单时放行，且不碰平台判定")
    void grantsViaAnyOfWithoutTouchingPlatformService() throws Throwable {
        when(annotation.menu()).thenReturn("ad-sales");
        when(annotation.action()).thenReturn("view");
        when(annotation.anyOf()).thenReturn(new String[]{"promotion-sales-config"});
        when(merchantPermissionService.hasPermission(merchant, "ad-sales", "view")).thenReturn(false);
        when(merchantPermissionService.hasPermission(merchant, "promotion-sales-config", "view")).thenReturn(true);
        when(joinPoint.proceed()).thenReturn("ok");

        assertEquals("ok", aspect.check(joinPoint, annotation));
        verify(permissionService, never()).hasPermission(org.mockito.ArgumentMatchers.any(),
                org.mockito.ArgumentMatchers.anyString(), org.mockito.ArgumentMatchers.anyString());
    }

    @Test
    @DisplayName("三层都未命中时拒绝，默认拒绝不能被绕过")
    void deniesWhenNothingMatches() throws Throwable {
        when(annotation.menu()).thenReturn("ad-sales");
        when(annotation.action()).thenReturn("create");
        when(annotation.anyOf()).thenReturn(new String[]{"promotion-sales-config"});
        when(annotation.anyPermissions()).thenReturn(new String[]{"promotion-report-overview:view"});
        when(merchantPermissionService.hasPermission(merchant, "ad-sales", "create")).thenReturn(false);
        when(merchantPermissionService.hasPermission(merchant, "promotion-sales-config", "create")).thenReturn(false);
        when(merchantPermissionService.hasPermission(merchant, "promotion-report-overview", "view")).thenReturn(false);

        assertThrows(PermissionDeniedException.class, () -> aspect.check(joinPoint, annotation));
        verify(joinPoint, never()).proceed();
    }

    @Test
    @DisplayName("anyPermissions 成对回退按「菜单+动作」判定")
    void grantsViaAnyPermissionsPair() throws Throwable {
        when(annotation.menu()).thenReturn("ad-sales");
        when(annotation.action()).thenReturn("create");
        when(annotation.anyOf()).thenReturn(new String[0]);
        when(annotation.anyPermissions()).thenReturn(new String[]{"promotion-sales-config:create"});
        when(merchantPermissionService.hasPermission(merchant, "ad-sales", "create")).thenReturn(false);
        when(merchantPermissionService.hasPermission(merchant, "promotion-sales-config", "create")).thenReturn(true);
        when(joinPoint.proceed()).thenReturn("ok");

        assertEquals("ok", aspect.check(joinPoint, annotation));
    }

    @Test
    @DisplayName("商家会话下平台分支的权限服务不会被调用")
    void platformPermissionServiceIsNotConsulted() throws Throwable {
        when(annotation.menu()).thenReturn("promotion-sales-config");
        when(annotation.action()).thenReturn("view");
        when(merchantPermissionService.hasPermission(merchant, "promotion-sales-config", "view")).thenReturn(true);
        when(joinPoint.proceed()).thenReturn("ok");

        aspect.check(joinPoint, annotation);

        verify(permissionService, never()).navigationSnapshot(org.mockito.ArgumentMatchers.any());
        verify(permissionService, never()).hasSystemAccess(org.mockito.ArgumentMatchers.any(),
                org.mockito.ArgumentMatchers.anyString());
    }
}
