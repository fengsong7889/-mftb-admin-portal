/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.controller;

import com.mftb.admin.annotation.RequirePermission;
import com.mftb.admin.dto.FinDetailQuery;
import com.mftb.admin.dto.MerchantGiftLedgerQuery;
import com.mftb.admin.security.MerchantPathGuard;
import org.junit.jupiter.api.Test;

import java.util.Arrays;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

class MerchantPromotionReadContractTest {

    @Test
    void scoreSourceAllowsMerchantMenuWithoutChangingPlatformAnchor() throws Exception {
        RequirePermission permission = MerchantStoreScoreController.class
                .getMethod("storeSource", Integer.class, String.class, String.class)
                .getAnnotation(RequirePermission.class);
        assertNotNull(permission);
        assertEquals("ad-sales", permission.menu());
        assertTrue(Arrays.asList(permission.anyOf()).contains("promotion-sales-config"));
        assertTrue(Arrays.asList(permission.anyOf()).contains("promotion-sales-insights"));
    }

    @Test
    void merchantDetailEndpointsRequireOnlySellerView() throws Exception {
        RequirePermission fin = FinMerchantDetailController.class
                .getMethod("page", FinDetailQuery.class).getAnnotation(RequirePermission.class);
        RequirePermission gift = MerchantGiftLedgerController.class
                .getMethod("page", MerchantGiftLedgerQuery.class).getAnnotation(RequirePermission.class);
        assertEquals("promotion-sales-config", fin.menu());
        assertEquals("view", fin.action());
        assertTrue(Arrays.asList(fin.anyOf()).contains("promotion-sales-insights"));
        assertEquals("promotion-sales-config", gift.menu());
        assertEquals("view", gift.action());
        assertTrue(Arrays.asList(gift.anyOf()).contains("promotion-sales-insights"));
    }

    @Test
    void orderReadEndpointsAcceptInsightsButWritesStayPurchaseOnly() {
        List<String> readMethods = List.of("page", "promotionData", "detail", "summary", "productOptions");
        for (String methodName : readMethods) {
            RequirePermission permission = Arrays.stream(AdOrderController.class.getDeclaredMethods())
                    .filter(method -> method.getName().equals(methodName))
                    .findFirst().orElseThrow()
                    .getAnnotation(RequirePermission.class);
            assertNotNull(permission);
            assertTrue(Arrays.asList(permission.anyOf()).contains("promotion-sales-insights"), methodName);
        }
        for (String methodName : List.of("refund", "refundProduct", "cancel")) {
            RequirePermission permission = Arrays.stream(AdOrderController.class.getDeclaredMethods())
                    .filter(method -> method.getName().equals(methodName))
                    .findFirst().orElseThrow()
                    .getAnnotation(RequirePermission.class);
            assertNotNull(permission);
            assertEquals("edit", permission.action());
            assertTrue(Arrays.stream(permission.anyOf()).noneMatch("promotion-sales-insights"::equals), methodName);
        }
    }

    @Test
    void merchantTokenWhitelistCoversNewReadPaths() {
        assertTrue(MerchantPathGuard.isAllowed("/api/fin/merchant/details"));
        assertTrue(MerchantPathGuard.isAllowed("/api/gifts/merchant-ledger"));
        assertTrue(MerchantPathGuard.isAllowed("/api/ad/merchant-score/store-source"));
    }
}
