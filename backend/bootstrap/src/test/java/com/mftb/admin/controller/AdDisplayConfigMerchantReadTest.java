/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.controller;

import com.mftb.admin.annotation.RequirePermission;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.lang.reflect.Method;
import java.util.Arrays;
import java.util.Map;
import java.util.stream.Collectors;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 广告展示配置的商家可读边界。
 * <p>背景（2026-12-16 用户实测）：销售定价里改好的封面图，商家端「店鋪隨心推」看不到。
 * 根因不是图片链路，而是这三个只读端点只锚了 ads 系统的菜单（ad-sales / promotion-waterfall），
 * 商家员工只持有 seller 系统的 promotion-sales-config——{@code RoleScopes.MERCHANT_GRANTABLE_SYSTEMS}
 * 决定了商家永远命不中前者，配置与资产一律 403，卡片自然回落成纯渐变。
 * <p>注解值没有编译期与运行期校验，改错一个字符串就静默把商家挡在门外，
 * 因此用反射把「读要能命中商家菜单、写绝不能命中」钉成用例。
 */
class AdDisplayConfigMerchantReadTest {

    private static final String MERCHANT_MENU = "promotion-sales-config";

    private static final Map<String, RequirePermission> BY_NAME = Arrays.stream(
                    AdDisplayConfigController.class.getDeclaredMethods())
            .filter(m -> m.isAnnotationPresent(RequirePermission.class))
            .collect(Collectors.toMap(Method::getName, m -> m.getAnnotation(RequirePermission.class), (a, b) -> a));

    private static RequirePermission permissionOf(String methodName) {
        RequirePermission permission = BY_NAME.get(methodName);
        assertNotNull(permission, "方法 " + methodName + " 必须带 @RequirePermission，缺锚点等于对所有人放行");
        return permission;
    }

    @Test
    @DisplayName("只读端点（单条/列表/资产字节）必须能被商家菜单命中")
    void readEndpointsAreReachableWithMerchantMenu() {
        for (String name : new String[]{"get", "list", "asset"}) {
            RequirePermission permission = permissionOf(name);
            assertEquals("view", permission.action(), name + " 应按查看动作判定");
            assertTrue(Arrays.asList(permission.anyOf()).contains(MERCHANT_MENU),
                    name + " 的 anyOf 缺 " + MERCHANT_MENU + "，商家端卡片会拿不到展示配置/封面图");
        }
    }

    @Test
    @DisplayName("写端点（保存/上传）不得对商家菜单开放")
    void writeEndpointsStayClosedToMerchant() {
        for (String name : new String[]{"save", "upload"}) {
            RequirePermission permission = permissionOf(name);
            assertEquals("edit", permission.action(), name + " 必须是编辑动作");
            assertFalse(Arrays.asList(permission.anyOf()).contains(MERCHANT_MENU),
                    name + " 不得把商家菜单放进 anyOf：商家只能看平台运营维护的展示配置");
        }
    }
}
