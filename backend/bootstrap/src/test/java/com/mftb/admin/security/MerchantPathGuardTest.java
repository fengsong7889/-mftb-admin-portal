/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.security;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 商家令牌可达面（S3b，2026-12-14 用户定版：员工账号只登录店鋪經營）。
 * <p>白名单是「商家与平台双向隔离」里商家这一侧的硬边界：漏一条前缀，商家能碰到只要求已登录的平台接口；
 * 多一条前缀，等于把不该开放的接口交给商家。所以两侧都要有用例钉住。
 */
class MerchantPathGuardTest {

    @Test
    @DisplayName("店鋪經營（买广告）链路实际用到的接口对商家令牌开放")
    void sellerFlowApisAreAllowed() {
        assertTrue(MerchantPathGuard.isAllowed("/api/ad/sales/star/order"));
        assertTrue(MerchantPathGuard.isAllowed("/api/ad/pricing/star/active"));
        assertTrue(MerchantPathGuard.isAllowed("/api/ad/algorithms/channels"));
        assertTrue(MerchantPathGuard.isAllowed("/api/stores"));
        assertTrue(MerchantPathGuard.isAllowed("/api/stores/bd-options"));
        assertTrue(MerchantPathGuard.isAllowed("/api/gifts/available-days"));
        assertTrue(MerchantPathGuard.isAllowed("/api/fin/accounts/balance"));
        assertTrue(MerchantPathGuard.isAllowed("/api/groupbuy/catalog/groups"));
        assertTrue(MerchantPathGuard.isAllowed("/api/menus/my-tree"));
        assertTrue(MerchantPathGuard.isAllowed("/api/merchant-auth/me"));
        // 商家端顶栏也要能切国家/语言：只读的语言清单与语言包必须放行，
        // 否则 PortalLocaleControls 拿到 403，语言下拉整片空白。
        assertTrue(MerchantPathGuard.isAllowed("/api/translations/languages"));
        assertTrue(MerchantPathGuard.isAllowed("/api/translations/bundle"));
    }

    @Test
    @DisplayName("外賣/團購/超市业务接口与平台运营接口一律拒绝")
    void businessAndPlatformApisAreRejected() {
        // 员工账号只登录店鋪經營：三个业务系统的接口不再对商家令牌开放
        assertFalse(MerchantPathGuard.isAllowed("/api/delivery/products"));
        assertFalse(MerchantPathGuard.isAllowed("/api/groupbuy/orders"));
        assertFalse(MerchantPathGuard.isAllowed("/api/supermarket/products"));
        // 商家中台的账号/角色/集团管理是给平台运营用的
        assertFalse(MerchantPathGuard.isAllowed("/api/merchant-accounts"));
        assertFalse(MerchantPathGuard.isAllowed("/api/merchant-roles/1/grants"));
        assertFalse(MerchantPathGuard.isAllowed("/api/merchant-groups"));
        assertFalse(MerchantPathGuard.isAllowed("/api/users"));
        assertFalse(MerchantPathGuard.isAllowed("/api/ai/overview"));
        // 翻译运营面只开了两条只读路径，整段前缀与写接口仍然不可达
        assertFalse(MerchantPathGuard.isAllowed("/api/translations"));
        assertFalse(MerchantPathGuard.isAllowed("/api/translations/coverage"));
        assertFalse(MerchantPathGuard.isAllowed("/api/translations/machine-translate"));
    }

    @Test
    @DisplayName("空路径与前缀相近但不匹配的路径不放行")
    void nearMissesAreRejected() {
        assertFalse(MerchantPathGuard.isAllowed(null));
        assertFalse(MerchantPathGuard.isAllowed("/api/ad"));
        assertFalse(MerchantPathGuard.isAllowed("/api/groupbuy"));
        assertFalse(MerchantPathGuard.isAllowed("/api/storesx"));
        assertFalse(MerchantPathGuard.isAllowed("/api/menus"));
    }
}
