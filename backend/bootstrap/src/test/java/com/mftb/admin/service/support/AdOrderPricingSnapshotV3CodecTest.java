/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service.support;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * v3 成交快照编解码与旧版本兼容：新字段必须随 encode 落库、parse 还原；
 * v2 及更早 JSON 缺 v3 键属正常（解析为 null 走旧语义），但缺必需键仍判不可用。
 */
class AdOrderPricingSnapshotV3CodecTest {

    @Test
    @DisplayName("v3 新字段 encode/parse 往返一致")
    void v3FieldsRoundTrip() {
        AdOrderPricingSnapshot snapshot = new AdOrderPricingSnapshot(
                AdOrderPricingSnapshot.SCHEMA_VERSION, AdOrderPricingSnapshot.PRICING_TYPE_HOT,
                12L, "DJRQ20261225001", 102L, 1, null, 1, "[{\"remainDays\":1,\"ratio\":30}]",
                null, null, null, "人氣商家定價", 2, 3, 15, 10);
        Optional<AdOrderPricingSnapshot> parsed = AdOrderPricingSnapshot.parse(snapshot.encode());
        assertTrue(parsed.isPresent());
        assertEquals(Integer.valueOf(3), parsed.get().schemaVersion());
        assertEquals(Integer.valueOf(2), parsed.get().refundScope());
        assertEquals(Integer.valueOf(3), parsed.get().minRemainUnits());
        assertEquals(Integer.valueOf(15), parsed.get().inProgressFeePercent());
        assertEquals(Integer.valueOf(10), parsed.get().giftCashValue());
    }

    @Test
    @DisplayName("v2 旧 JSON 缺 v3 键仍可解析，新字段为 null")
    void legacyJsonParsesWithNullPolicy() {
        String legacy = "{\"schemaVersion\":2,\"refundEnabled\":1,\"cancelFeeTiers\":null,"
                + "\"discountTiers\":null,\"adName\":\"舊單\"}";
        Optional<AdOrderPricingSnapshot> parsed = AdOrderPricingSnapshot.parse(legacy);
        assertTrue(parsed.isPresent());
        assertEquals(Integer.valueOf(2), parsed.get().schemaVersion());
        assertEquals(null, parsed.get().refundScope());
        assertEquals(null, parsed.get().inProgressFeePercent());
    }

    @Test
    @DisplayName("缺必需键(cancelFeeTiers)的快照仍判不可用，不得按默认放行")
    void missingRequiredKeyStillRejected() {
        assertTrue(AdOrderPricingSnapshot.parse("{\"schemaVersion\":3,\"refundEnabled\":1}").isEmpty());
    }

    @Test
    @DisplayName("v3 投流费率：inProgressFeePercent 优先，缺失回退旧 refundFeePercent")
    void trafficFeePrefersV3Field() {
        AdOrderPricingSnapshot v3 = new AdOrderPricingSnapshot(3, 15, 1L, "DJTL1", 1L, 1,
                null, 1, null, null, null, 5, null, 2, 100, 20, null);
        assertEquals(20, v3.effectiveTrafficFeePercent());
        AdOrderPricingSnapshot v3NoFee = new AdOrderPricingSnapshot(3, 15, 1L, "DJTL1", 1L, 1,
                null, 1, null, null, null, 5, null, 2, 100, null, null);
        assertEquals(5, v3NoFee.effectiveTrafficFeePercent());
        AdOrderPricingSnapshot legacy = new AdOrderPricingSnapshot(2, 15, 1L, "DJTL1", 1L, 1,
                null, 1, null, null, null, 5, null);
        assertEquals(5, legacy.effectiveTrafficFeePercent());
    }
}
