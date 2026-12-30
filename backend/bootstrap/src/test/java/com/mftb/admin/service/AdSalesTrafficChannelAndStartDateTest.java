/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.mftb.admin.common.BusinessException;
import com.mftb.admin.dto.AdTrafficOrderRequest;
import com.mftb.admin.entity.AdOrder;
import com.mftb.admin.entity.AdOrderItemTraffic;
import com.mftb.admin.entity.AdPricingTraffic;
import com.mftb.admin.entity.AdPricingTrafficTier;
import com.mftb.admin.entity.BizStore;
import com.mftb.admin.mapper.AdOrderItemTrafficMapper;
import com.mftb.admin.mapper.AdOrderMapper;
import com.mftb.admin.mapper.AdPricingTrafficLadderMapper;
import com.mftb.admin.mapper.AdPricingTrafficMapper;
import com.mftb.admin.mapper.AdPricingTrafficTierMapper;
import com.mftb.admin.service.impl.AdSalesTrafficServiceImpl;
import com.mftb.admin.service.GroupbuyCatalogService;
import com.mftb.admin.util.BizSeqService;
import com.mftb.admin.util.OperatorResolver;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import com.mftb.admin.dto.AdOrderDetailVO;
import com.mftb.admin.service.impl.AdOrderServiceImpl;
import org.springframework.test.util.ReflectionTestUtils;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

/**
 * 投流下单的频道归属与起投日校验。
 *
 * <p>为什么必须有服务端校验：前端按入口 Tab 收窄频道只是体验，接口一旦被直接调用就能跨业务场景售卖
 * （外卖到家入口卖出团购到店的投流广告）。这里的断言钉住「以门店实际开通的业务频道为真值」这条边界。
 */
@DisplayName("投流下单：频道归属与起投日")
class AdSalesTrafficChannelAndStartDateTest {

    private final AdOrderMapper orderMapper = mock(AdOrderMapper.class);
    private final AdOrderItemTrafficMapper itemMapper = mock(AdOrderItemTrafficMapper.class);
    private final AdPricingTrafficMapper pricingMapper = mock(AdPricingTrafficMapper.class);
    private final AdPricingTrafficTierMapper tierMapper = mock(AdPricingTrafficTierMapper.class);
    private final AdOrderSupport orderSupport = mock(AdOrderSupport.class);

    private final AdSalesTrafficServiceImpl service = new AdSalesTrafficServiceImpl(
            orderMapper, itemMapper, pricingMapper, tierMapper, mock(AdPricingTrafficLadderMapper.class),
            orderSupport, mock(BizSeqService.class),
            mock(OperatorResolver.class), mock(GiftService.class), mock(GroupbuyCatalogService.class));

    private void stubPricing(int bizChannel) {
        AdPricingTraffic pricing = new AdPricingTraffic();
        pricing.setId(1L);
        pricing.setPricingNo("DJTL20261201000");
        pricing.setAlgoId(106L);
        pricing.setAlgoName("投流");
        pricing.setBrand("flashBee");
        pricing.setBizChannel(bizChannel);
        pricing.setStatus(1);
        pricing.setRefundEnabled(1);
        pricing.setRefundFeePercent(5);
        when(pricingMapper.selectById(1L)).thenReturn(pricing);

        AdPricingTrafficTier tier = new AdPricingTrafficTier();
        tier.setId(5L);
        tier.setPricingId(1L);
        tier.setTierName("基礎流量包");
        tier.setImpressions(1000);
        tier.setPrice(new BigDecimal("200.00"));
        tier.setOnSale(1);
        when(tierMapper.selectOne(any())).thenReturn(tier);
        when(orderMapper.insert(any(AdOrder.class))).thenReturn(1);
        when(itemMapper.insert(any(AdOrderItemTraffic.class))).thenReturn(1);
    }

    private static BizStore store(String bizChannel) {
        BizStore store = new BizStore();
        store.setStoreCode("S001");
        store.setStoreName("測試門店");
        store.setBizChannel(bizChannel);
        return store;
    }

    private static AdTrafficOrderRequest request() {
        AdTrafficOrderRequest request = new AdTrafficOrderRequest();
        request.setPricingId(1L);
        request.setMode("tier");
        request.setTierId(5L);
        request.setGroupCode("GRP0001");
        request.setStoreCode("S001");
        return request;
    }

    @Test
    @DisplayName("定价频道不在门店已开通频道内 → 拒绝（跨业务场景售卖由服务端拦）")
    void rejectsChannelNotOpenedByStore() {
        stubPricing(3); // 团购到店定价
        when(orderSupport.findStore("S001")).thenReturn(store("1,2")); // 门店只做外卖/超市
        BusinessException ex = assertThrows(BusinessException.class, () -> service.placeOrder(request()));
        assertEquals(true, ex.getMessage().contains("未開通對應業務頻道"));
    }

    @Test
    @DisplayName("入口业务线与定价频道不匹配 → 拒绝（外卖到家入口不得售卖团购到店）")
    void rejectsEntryLineMismatch() {
        stubPricing(3);
        when(orderSupport.findStore("S001")).thenReturn(store("1,2,3")); // 门店三种都开
        AdTrafficOrderRequest req = request();
        req.setEntryLine("delivery");
        assertThrows(BusinessException.class, () -> service.placeOrder(req));
    }

    @Test
    @DisplayName("门店未开通任何业务频道 → 拒绝，不猜归属")
    void rejectsStoreWithoutChannels() {
        stubPricing(1);
        when(orderSupport.findStore("S001")).thenReturn(store(""));
        assertThrows(BusinessException.class, () -> service.placeOrder(request()));
    }

    @Test
    @DisplayName("起投日早于今天或超过 7 天 → 拒绝")
    void rejectsStartDateOutOfRange() {
        stubPricing(1);
        when(orderSupport.findStore("S001")).thenReturn(store("1"));

        AdTrafficOrderRequest yesterday = request();
        yesterday.setPromoStartDate(LocalDate.now(ZoneId.of("Asia/Macau")).minusDays(1));
        assertThrows(BusinessException.class, () -> service.placeOrder(yesterday));

        AdTrafficOrderRequest tooFar = request();
        tooFar.setPromoStartDate(LocalDate.now(ZoneId.of("Asia/Macau")).plusDays(8));
        assertThrows(BusinessException.class, () -> service.placeOrder(tooFar));
    }

    @Test
    @DisplayName("预约起投日落库到明细，未传则默认今天")
    void persistsStartDate() {
        stubPricing(1);
        when(orderSupport.findStore("S001")).thenReturn(store("1"));

        AdTrafficOrderRequest scheduled = request();
        LocalDate target = LocalDate.now(ZoneId.of("Asia/Macau")).plusDays(7);
        scheduled.setPromoStartDate(target);
        service.placeOrder(scheduled);

        ArgumentCaptor<AdOrderItemTraffic> saved = ArgumentCaptor.forClass(AdOrderItemTraffic.class);
        org.mockito.Mockito.verify(itemMapper).insert(saved.capture());
        assertEquals(target, saved.getValue().getStartDate());
    }

    @Test
    void persistsExactStartAndReturnsItInDetail() {
        stubPricing(1);
        when(orderSupport.findStore("S001")).thenReturn(store("1"));
        AdTrafficOrderRequest req = request();
        LocalDateTime target = LocalDateTime.now(ZoneId.of("Asia/Macau")).plusDays(2).withNano(0);
        req.setDeliverySlot("allday");
        req.setPromoStartDate(target.toLocalDate());
        req.setPromoStartAt(target);
        service.placeOrder(req);
        ArgumentCaptor<AdOrderItemTraffic> saved = ArgumentCaptor.forClass(AdOrderItemTraffic.class);
        org.mockito.Mockito.verify(itemMapper).insert(saved.capture());
        assertEquals(target, saved.getValue().getStartAt());
        assertEquals(target.toLocalDate(), saved.getValue().getStartDate());
        assertEquals(target, AdOrderDetailVO.Item.from(saved.getValue()).getTrafficStartAt());
    }

    @Test
    void rejectsDateMismatchAndBusinessTimeBeforeAnyWrite() {
        stubPricing(1);
        when(orderSupport.findStore("S001")).thenReturn(store("1"));
        LocalDateTime target = LocalDateTime.now(ZoneId.of("Asia/Macau")).plusDays(2);
        AdTrafficOrderRequest mismatch = request();
        mismatch.setDeliverySlot("allday");
        mismatch.setPromoStartDate(target.toLocalDate().plusDays(1));
        mismatch.setPromoStartAt(target);
        assertThrows(BusinessException.class, () -> service.placeOrder(mismatch));
        mismatch.setDeliverySlot("business");
        mismatch.setPromoStartDate(target.toLocalDate());
        assertThrows(BusinessException.class, () -> service.placeOrder(mismatch));
        mismatch.setDeliverySlot("invalid");
        assertThrows(BusinessException.class, () -> service.placeOrder(mismatch));
        org.mockito.Mockito.verifyNoInteractions(orderMapper, itemMapper);
    }

    @Test
    void validatesStrictOneHourAndSevenDayBoundary() {
        LocalDateTime now = LocalDateTime.of(2026, 12, 19, 10, 0);
        for (LocalDateTime rejected : java.util.List.of(now.minusMinutes(1), now.plusMinutes(59), now.plusHours(1), now.plusDays(8))) {
            assertThrows(BusinessException.class, () -> ReflectionTestUtils.invokeMethod(AdSalesTrafficServiceImpl.class,
                    "validatePromoStartAt", rejected, rejected.toLocalDate(), "allday", now));
        }
        ReflectionTestUtils.invokeMethod(AdSalesTrafficServiceImpl.class, "validatePromoStartAt",
                now.plusHours(1).plusSeconds(1), now.toLocalDate(), "allday", now);
        ReflectionTestUtils.invokeMethod(AdSalesTrafficServiceImpl.class, "validatePromoStartAt",
                now.plusDays(7), now.toLocalDate().plusDays(7), "allday", now);
    }

    @Test
    void exactStartKeepsPendingUntilInstantAndPreservesTerminalState() {
        LocalDateTime start = LocalDateTime.of(2026, 12, 21, 13, 0);
        AdOrderItemTraffic item = new AdOrderItemTraffic();
        item.setStartAt(start);
        item.setStartDate(start.toLocalDate());
        item.setDeliveryStatus(1);
        assertEquals(1, trafficStatus(item, start.minusSeconds(1)));
        assertEquals(2, trafficStatus(item, start));
        item.setDeliveryStatus(3);
        assertEquals(3, trafficStatus(item, start.minusSeconds(1)));
        item.setDeliveryStatus(1);
        item.setStartAt(null);
        assertEquals(1, trafficStatus(item, start.minusDays(1)));
        assertEquals(2, trafficStatus(item, start.toLocalDate().atStartOfDay()));
    }

    @Test
    void exactStartBeforeDeliveryDoesNotChargeRefundFee() {
        AdOrderItemTraffic item = new AdOrderItemTraffic();
        item.setStartAt(LocalDateTime.now(ZoneId.of("Asia/Macau")).plusHours(2));
        item.setStartDate(item.getStartAt().toLocalDate());
        item.setImpressions(1000);
        item.setConsumedImpressions(100);
        item.setUnitPrice(new BigDecimal("0.20"));
        item.setRefundFeePercent(5);
        // 旧语义回归护栏：无成交快照（null）时回退明细 refundFeePercent；v3 快照优先级由 AdOrderPricingSnapshotRefundTest 覆盖
        BigDecimal refund = ReflectionTestUtils.invokeMethod(AdOrderServiceImpl.class, "calcTrafficRefundPrice", item, null);
        assertEquals(new BigDecimal("180.00"), refund);
    }

    @Test
    void wireContractAcceptsIsoRequestAndReturnsTimestamp() throws Exception {
        var builder = new org.springframework.http.converter.json.Jackson2ObjectMapperBuilder();
        new com.mftb.admin.config.JacksonConfig().jacksonCustomizer().customize(builder);
        com.fasterxml.jackson.databind.ObjectMapper mapper = builder.build();
        AdTrafficOrderRequest req = mapper.readValue("{\"pricingId\":1,\"mode\":\"tier\",\"groupCode\":\"G1\","
                + "\"deliverySlot\":\"allday\",\"promoStartDate\":\"2026-12-21\",\"promoStartAt\":\"2026-12-21T13:00:00\"}", AdTrafficOrderRequest.class);
        LocalDateTime expected = LocalDateTime.of(2026, 12, 21, 13, 0);
        assertEquals(expected, req.getPromoStartAt());
        AdOrderItemTraffic item = new AdOrderItemTraffic();
        item.setStartAt(expected);
        long timestamp = mapper.valueToTree(AdOrderDetailVO.Item.from(item)).get("trafficStartAt").asLong();
        assertEquals(expected.atZone(ZoneId.of("Asia/Macau")).toInstant().toEpochMilli(), timestamp);
    }

    private int trafficStatus(AdOrderItemTraffic item, LocalDateTime now) {
        Integer status = ReflectionTestUtils.invokeMethod(AdOrderServiceImpl.class, "computeTrafficEffectiveStatus", java.util.List.of(item), now);
        return status;
    }
}
