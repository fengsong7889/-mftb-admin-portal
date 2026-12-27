/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.controller;

import com.mftb.admin.annotation.RequirePermission;
import com.mftb.admin.dto.StoreVO;
import com.mftb.admin.security.StoreScopeGuard;
import com.mftb.admin.service.StoreDataConfigService;
import com.mftb.admin.service.StoreService;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.lang.reflect.Method;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * 门店下拉接口的权限锚点与数据范围边界。
 * <p>背景（2026-12-26 用户实测）：工号 MF00002 属「业务主管审批」角色，已拿到推廣贈送
 * （gift-detail）与数据授权（JT000001/JT000002 集团 + 5 家门店），进「新增赠送」选完集团
 * 却弹「没有 [store-info-list] 的[查看]权限」。根因是 {@code /api/stores/by-group/{groupId}}
 * 只锚了商家中台的菜单，而它的消费方还包括赠送管理三个页。
 * <p>注解值没有编译期校验，改错一个字符串就静默把合法业务挡在门外，因此把
 * 「读要能命中赠送菜单、写绝不能命中、读必须按数据授权收敛」钉成用例。
 */
class StoreLookupPermissionTest {

    /** 赠送管理三个页的菜单键：都靠集团→门店级联选门店 */
    private static final List<String> GIFT_MENUS = List.of("gift-detail", "gift-exclusive", "gift-consume-detail");

    private static final Map<String, RequirePermission> BY_NAME = Arrays.stream(
                    StoreController.class.getDeclaredMethods())
            .filter(m -> m.isAnnotationPresent(RequirePermission.class))
            .collect(Collectors.toMap(Method::getName, m -> m.getAnnotation(RequirePermission.class), (a, b) -> a));

    private static RequirePermission permissionOf(String methodName) {
        RequirePermission permission = BY_NAME.get(methodName);
        assertNotNull(permission, "方法 " + methodName + " 必须带 @RequirePermission，缺锚点等于对所有人放行");
        return permission;
    }

    @Test
    @DisplayName("门店下拉必须能被赠送管理菜单命中（只读回退锚点）")
    void storeDropdownIsReachableWithGiftMenus() {
        RequirePermission permission = permissionOf("listByGroup");
        assertEquals("store-info-list", permission.menu(), "主锚点仍是門店列表");
        assertEquals("view", permission.action(), "下拉只读，应按查看动作判定");
        List<String> anyOf = Arrays.asList(permission.anyOf());
        assertTrue(anyOf.contains("merchant-employee-account"),
                "anyOf 缺 merchant-employee-account，员工账号表单的门店下拉会 403");
        for (String giftMenu : GIFT_MENUS) {
            assertTrue(anyOf.contains(giftMenu),
                    "anyOf 缺 " + giftMenu + "，只持有赠送管理菜单的审批人选完集团就查不出门店");
        }
    }

    @Test
    @DisplayName("门店下拉必须按当前账号数据授权收敛，不得下发全量门店")
    void storeDropdownAppliesDataScope() {
        StoreService storeService = mock(StoreService.class);
        StoreScopeGuard scopeGuard = mock(StoreScopeGuard.class);
        StoreController controller = new StoreController(storeService, mock(StoreDataConfigService.class), scopeGuard);
        List<Long> allowed = List.of(1L, 13L, 14L);
        when(scopeGuard.allowedStoreIds()).thenReturn(allowed);
        when(storeService.listByGroupId(eq(9L), eq(allowed))).thenReturn(List.of(new StoreVO()));

        assertEquals(1, controller.listByGroup(9L).getData().size());

        verify(storeService).listByGroupId(9L, allowed);
    }

    /** 超管返回 null=不限制，必须原样透传，不能被当成「无门店」洗成空集合 */
    @Test
    @DisplayName("超管（数据范围为 null）不得被洗成空集合")
    void storeDropdownKeepsUnrestrictedScope() {
        StoreService storeService = mock(StoreService.class);
        StoreScopeGuard scopeGuard = mock(StoreScopeGuard.class);
        StoreController controller = new StoreController(storeService, mock(StoreDataConfigService.class), scopeGuard);
        when(scopeGuard.allowedStoreIds()).thenReturn(null);

        controller.listByGroup(9L);

        verify(storeService).listByGroupId(9L, null);
    }

    @Test
    @DisplayName("写端点（新增/编辑/删除门店）不得对赠送菜单开放")
    void writeEndpointsStayClosedToGiftMenus() {
        for (String name : new String[]{"create", "update", "delete"}) {
            RequirePermission permission = permissionOf(name);
            assertEquals("store-info-list", permission.menu(), name + " 只能锚門店列表");
            assertFalse(Arrays.asList(permission.anyOf()).contains("gift-detail"),
                    name + " 不得把赠送菜单放进 anyOf：赠送管理只能读门店下拉，不能改门店主数据");
        }
    }
}
