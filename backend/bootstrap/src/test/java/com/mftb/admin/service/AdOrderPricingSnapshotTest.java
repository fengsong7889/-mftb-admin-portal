/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service;

import com.mftb.admin.dto.AdPricingHotVO;
import com.mftb.admin.dto.AdPricingReviveVO;
import com.mftb.admin.dto.AdPricingSignboardVO;
import com.mftb.admin.dto.AdPricingStarVO;
import com.mftb.admin.dto.AdPricingTimeSlotVO;
import com.mftb.admin.entity.AdOrder;
import com.mftb.admin.entity.AdPricingTraffic;
import com.mftb.admin.service.support.AdOrderPricingSnapshot;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 订单成交定价快照的编解码与各类型字段映射。
 * <p>
 * 快照是退款/取消/金额重算的唯一依据，一旦落库就不能再靠定价表补齐，所以「哪类定价贡献哪些字段」
 * 必须逐类型钉住：漏一个字段等于退款时读不到规则，历史上这种缺失会退化成 0 手续费全额退。
 * <p>
 * 同时钉住解析侧的保守口径：缺必需键、非法 JSON、版本高于当前可读版本一律判为不可用，
 * 由调用方转人工，绝不回退成「按默认值解释」。
 */
class AdOrderPricingSnapshotTest {

    private static final String FEE_TIERS = "[{\"remainDays\":3,\"ratio\":20}]";

    private static AdPricingStarVO starPricing() {
        AdPricingStarVO pricing = new AdPricingStarVO();
        pricing.setId(11L);
        pricing.setPricingNo("DJWD20261201000");
        pricing.setAlgoId(101L);
        pricing.setChannel(4);
        pricing.setTargetType(2);
        pricing.setRefundEnabled(1);
        pricing.setCancelFeeTiers(FEE_TIERS);
        pricing.setDiscountTiers("[{\"minSlots\":3,\"discount\":90}]");
        pricing.setSlotDiscounts("[{\"region\":1,\"fullDay\":80}]");
        return pricing;
    }

    @Test
    @DisplayName("星星快照收录折扣档位与时段折扣：部分退款重算跌档要靠它们")
    void starSnapshotCarriesDiscountTiersAndSlotDiscounts() {
        AdOrderPricingSnapshot snapshot = AdOrderPricingSnapshot.ofStar(starPricing());

        assertEquals(AdOrderPricingSnapshot.PRICING_TYPE_STAR, snapshot.pricingType());
        assertEquals(11L, snapshot.pricingId());
        assertEquals("DJWD20261201000", snapshot.pricingNo());
        assertEquals(101L, snapshot.algoId());
        assertEquals(4, snapshot.channel());
        assertEquals(2, snapshot.targetType());
        assertEquals(1, snapshot.refundEnabled());
        assertEquals(FEE_TIERS, snapshot.cancelFeeTiers());
        assertEquals("[{\"minSlots\":3,\"discount\":90}]", snapshot.discountTiers());
        assertEquals("[{\"region\":1,\"fullDay\":80}]", snapshot.slotDiscounts());
    }

    @Test
    @DisplayName("六类定价的快照字段各自对齐：投流按 biz_channel 与手续费比例，其余不虚构不适用字段")
    void everyPricingTypeMapsItsOwnFields() {
        AdPricingReviveVO revive = new AdPricingReviveVO();
        revive.setId(21L);
        revive.setPricingNo("DJPH0001");
        revive.setAlgoId(3L);
        revive.setChannel(2);
        revive.setRefundEnabled(2);
        revive.setCancelFeeTiers(FEE_TIERS);
        revive.setDiscountTiers("[{\"minDays\":7,\"discount\":95}]");
        AdOrderPricingSnapshot reviveSnapshot = AdOrderPricingSnapshot.ofRevive(revive);
        assertEquals(AdOrderPricingSnapshot.PRICING_TYPE_REVIVE, reviveSnapshot.pricingType());
        assertEquals(2, reviveSnapshot.refundEnabled());
        // 盘活没有时段维度，slotDiscounts 必须为空而不是被星星口径污染
        assertNull(reviveSnapshot.slotDiscounts());
        assertNull(reviveSnapshot.targetType());

        AdPricingHotVO hot = new AdPricingHotVO();
        hot.setId(89L);
        hot.setPricingNo("DJRQ0001");
        hot.setChannel(3);
        hot.setRefundEnabled(1);
        hot.setCancelFeeTiers(FEE_TIERS);
        AdOrderPricingSnapshot hotSnapshot = AdOrderPricingSnapshot.ofHot(hot);
        assertEquals(AdOrderPricingSnapshot.PRICING_TYPE_HOT, hotSnapshot.pricingType());
        // 人气商家已解耦：algoId 可空，快照靠定价主键与编号追溯
        assertNull(hotSnapshot.algoId());
        assertEquals(89L, hotSnapshot.pricingId());

        AdPricingSignboardVO signboard = new AdPricingSignboardVO();
        signboard.setId(93L);
        signboard.setPricingNo("DJZP0001");
        signboard.setChannel(2);
        signboard.setRefundEnabled(1);
        signboard.setCancelFeeTiers(FEE_TIERS);
        AdOrderPricingSnapshot signboardSnapshot = AdOrderPricingSnapshot.ofSignboard(signboard);
        assertEquals(AdOrderPricingSnapshot.PRICING_TYPE_SIGNBOARD, signboardSnapshot.pricingType());
        // 金字招牌标签单价已固化进明细，快照不复制折扣档位
        assertNull(signboardSnapshot.discountTiers());

        AdPricingTraffic traffic = new AdPricingTraffic();
        traffic.setId(1L);
        traffic.setPricingNo("DJTL0001");
        traffic.setAlgoId(106L);
        // 投流的频道列是 biz_channel（1/2/3 语义），快照统一收进 channel 并保留原语义
        traffic.setBizChannel(2);
        traffic.setRefundEnabled(1);
        traffic.setRefundFeePercent(5);
        AdOrderPricingSnapshot trafficSnapshot = AdOrderPricingSnapshot.ofTraffic(traffic);
        assertEquals(AdOrderPricingSnapshot.PRICING_TYPE_TRAFFIC, trafficSnapshot.pricingType());
        assertEquals(2, trafficSnapshot.channel());
        assertEquals(5, trafficSnapshot.refundFeePercent());
        // 投流没有取消扣费梯度（按剩余曝光折算），不得凭空补一个
        assertNull(trafficSnapshot.cancelFeeTiers());

        AdPricingTimeSlotVO timeSlot = new AdPricingTimeSlotVO();
        timeSlot.setId(7L);
        timeSlot.setPricingNo("DJSD0001");
        timeSlot.setChannel(2);
        timeSlot.setRefundEnabled(1);
        timeSlot.setCancelFeeTiers(FEE_TIERS);
        AdOrderPricingSnapshot timeSlotSnapshot = AdOrderPricingSnapshot.ofTimeSlot(timeSlot);
        assertEquals(AdOrderPricingSnapshot.PRICING_TYPE_TIME_SLOT, timeSlotSnapshot.pricingType());
        assertNull(timeSlotSnapshot.algoId());
    }

    @Test
    @DisplayName("快照落库写全引用列与来源标记，六条链路共用同一入口不漏字段")
    void applyToWritesEveryReferenceColumn() {
        AdOrder order = new AdOrder();
        AdOrderPricingSnapshot.ofStar(starPricing()).applyTo(order);

        assertEquals(AdOrderPricingSnapshot.PRICING_TYPE_STAR, order.getPricingType());
        assertEquals(11L, order.getPricingId());
        assertEquals("DJWD20261201000", order.getPricingNo());
        assertEquals(101L, order.getAlgorithmRefId());
        assertEquals(AdOrderPricingSnapshot.SOURCE_ORDER, order.getSnapshotSource());
        assertNotNull(order.getPricingSnapshot());
    }

    @Test
    @DisplayName("编解码往返一致：退款读到的规则必须与成交时写入的完全相同")
    void encodeParseRoundTripIsLossless() {
        AdOrderPricingSnapshot written = AdOrderPricingSnapshot.ofStar(starPricing());

        AdOrderPricingSnapshot read = AdOrderPricingSnapshot.parse(written.encode()).orElseThrow();

        assertEquals(written, read);
    }

    @Test
    @DisplayName("cancelFeeTiers 显式为 null 仍算合法快照：成交时确实没配梯度")
    void nullCancelFeeTierIsStillUsable() {
        AdPricingStarVO pricing = starPricing();
        pricing.setCancelFeeTiers(null);

        Optional<AdOrderPricingSnapshot> parsed = AdOrderPricingSnapshot.parse(
                AdOrderPricingSnapshot.ofStar(pricing).encode());

        assertTrue(parsed.isPresent());
        assertNull(parsed.get().cancelFeeTiers());
    }

    @Test
    @DisplayName("空文本、非法 JSON、缺必需键、未来版本一律判不可用，不回退默认值")
    void unusableSnapshotsAreRejectedNotGuessed() {
        assertTrue(AdOrderPricingSnapshot.parse(null).isEmpty());
        assertTrue(AdOrderPricingSnapshot.parse("  ").isEmpty());
        assertTrue(AdOrderPricingSnapshot.parse("{not-json").isEmpty());
        assertTrue(AdOrderPricingSnapshot.parse("{}").isEmpty());
        // 缺 cancelFeeTiers 键：不能当作"没有梯度"放行，否则又是 0 手续费全额退
        assertTrue(AdOrderPricingSnapshot.parse("{\"schemaVersion\":1,\"refundEnabled\":1}").isEmpty());
        // 版本高于当前可读版本：未来语义不能被按现在解释
        assertTrue(AdOrderPricingSnapshot.parse(
                "{\"schemaVersion\":99,\"refundEnabled\":1,\"cancelFeeTiers\":null}").isEmpty());
        assertTrue(AdOrderPricingSnapshot.parse(
                "{\"schemaVersion\":0,\"refundEnabled\":1,\"cancelFeeTiers\":null}").isEmpty());
        assertFalse(AdOrderPricingSnapshot.parse(
                "{\"schemaVersion\":1,\"refundEnabled\":1,\"cancelFeeTiers\":null}").isEmpty());
    }

    @Test
    @DisplayName("快照不复制销售门槛配置：预售天数与屏蔽名单不进成交依据")
    void snapshotDoesNotCarrySaleGatingConfig() {
        String json = AdOrderPricingSnapshot.ofStar(starPricing()).encode();

        assertFalse(json.contains("blockList"), json);
        assertFalse(json.contains("presaleDays"), json);
        assertFalse(json.contains("sellTimeSlots"), json);
    }
}
