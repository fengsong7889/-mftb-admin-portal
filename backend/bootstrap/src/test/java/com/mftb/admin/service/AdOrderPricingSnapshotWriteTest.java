/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service;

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
import com.mftb.admin.service.impl.AdSalesHotServiceImpl;
import com.mftb.admin.service.impl.AdSalesReviveServiceImpl;
import com.mftb.admin.service.impl.AdSalesSignboardServiceImpl;
import com.mftb.admin.service.impl.AdSalesStarServiceImpl;
import com.mftb.admin.service.impl.AdSalesTimeSlotServiceImpl;
import com.mftb.admin.service.impl.AdSalesTrafficServiceImpl;
import com.mftb.admin.service.GroupbuyCatalogService;
import com.mftb.admin.service.support.AdOrderPricingSnapshot;
import com.mftb.admin.util.BizSeqService;
import com.mftb.admin.util.OperatorResolver;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.core.io.ClassPathResource;

import java.io.IOException;
import java.io.InputStream;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertAll;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * 下单链路写成交定价快照：六条链路口径必须一致，漏一条就等于把该类型的旧单退回「读当前定价」。
 * <p>
 * 两道检查：
 * <ol>
 *   <li>结构口径——每个 {@code AdSales*ServiceImpl} 的字节码常量池都引用了自己的快照工厂与
 *       {@code applyTo}。按类型分工厂，所以「引用了别人的工厂」也算漏写；这条断言只依赖实际
 *       会被部署的 class 文件，不依赖源码是否在测试路径上。</li>
 *   <li>行为口径——投流链路走一次真实 {@code placeOrder}，钉住引用列、来源标记与快照内容
 *       确实按成交时的定价落库（含投流特有的 biz_channel 与手续费比例）。</li>
 * </ol>
 */
@DisplayName("广告投放: 六条下单链路写成交定价快照")
class AdOrderPricingSnapshotWriteTest {

    /** 六类广告的下单服务与各自的快照工厂（工厂名即类型口径，不可互换） */
    private static final Object[][] LINKS = {
            {AdSalesStarServiceImpl.class, "ofStar"},
            {AdSalesReviveServiceImpl.class, "ofRevive"},
            {AdSalesHotServiceImpl.class, "ofHot"},
            {AdSalesSignboardServiceImpl.class, "ofSignboard"},
            {AdSalesTrafficServiceImpl.class, "ofTraffic"},
            {AdSalesTimeSlotServiceImpl.class, "ofTimeSlot"},
    };

    private final AdOrderMapper orderMapper = mock(AdOrderMapper.class);
    private final AdOrderItemTrafficMapper itemMapper = mock(AdOrderItemTrafficMapper.class);
    private final AdPricingTrafficMapper pricingMapper = mock(AdPricingTrafficMapper.class);
    private final AdPricingTrafficTierMapper tierMapper = mock(AdPricingTrafficTierMapper.class);
    private final AdOrderSupport orderSupport = mock(AdOrderSupport.class);

    private final AdSalesTrafficServiceImpl trafficService = new AdSalesTrafficServiceImpl(
            orderMapper, itemMapper, pricingMapper, tierMapper, mock(AdPricingTrafficLadderMapper.class),
            orderSupport, mock(BizSeqService.class),
            mock(OperatorResolver.class), mock(GiftService.class), mock(GroupbuyCatalogService.class));

    @Test
    @DisplayName("六条链路各自引用本类型快照工厂并落库，没有一条漏写")
    void everySalesLinkWritesItsOwnSnapshot() throws IOException {
        for (Object[] link : LINKS) {
            Class<?> service = (Class<?>) link[0];
            String constantPool = readClassText(service);
            assertAll(
                    () -> assertTrue(constantPool.contains("AdOrderPricingSnapshot"),
                            service.getSimpleName() + " 未写成交定价快照"),
                    () -> assertTrue(constantPool.contains((String) link[1]),
                            service.getSimpleName() + " 未使用 " + link[1] + " 工厂，快照类型口径可能错配"),
                    () -> assertTrue(constantPool.contains("applyTo"),
                            service.getSimpleName() + " 未把快照应用到订单"));
        }
    }

    @Test
    @DisplayName("投流下单：引用列、来源标记与手续费比例按成交时定价落库")
    void trafficPlaceOrderFreezesPricing() {
        when(pricingMapper.selectById(1L)).thenReturn(trafficPricing());
        AdPricingTrafficTier tier = new AdPricingTrafficTier();
        tier.setId(5L);
        tier.setPricingId(1L);
        tier.setTierName("基礎流量包");
        tier.setImpressions(1000);
        tier.setPrice(new BigDecimal("200.00"));
        tier.setOnSale(1);
        when(tierMapper.selectOne(any())).thenReturn(tier);
        when(orderMapper.insert(any(AdOrder.class))).thenAnswer(inv -> {
            inv.getArgument(0, AdOrder.class).setId(701L);
            return 1;
        });
        when(itemMapper.insert(any(AdOrderItemTraffic.class))).thenReturn(1);
        // 下单要求必须选门店，且定价频道必须属于门店实际开通的业务频道（跨业务场景售卖由服务端拦）
        when(orderSupport.findStore("S001")).thenReturn(storeWithChannels("2"));

        trafficService.placeOrder(trafficRequest());

        ArgumentCaptor<AdOrder> saved = ArgumentCaptor.forClass(AdOrder.class);
        verify(orderMapper).insert(saved.capture());
        AdOrder order = saved.getValue();
        assertEquals(AdOrderPricingSnapshot.SOURCE_ORDER, order.getSnapshotSource());
        assertEquals(AdOrderPricingSnapshot.PRICING_TYPE_TRAFFIC, order.getPricingType());
        // algo_id 保留历史语义（定价主键），明确引用列同时写全，两者不再靠猜
        assertEquals(1L, order.getPricingId());
        assertEquals(1L, order.getAlgoId());
        assertEquals("DJTL20261201000", order.getPricingNo());
        assertEquals(106L, order.getAlgorithmRefId());
        AdOrderPricingSnapshot snapshot = AdOrderPricingSnapshot.parse(order.getPricingSnapshot()).orElseThrow();
        assertEquals(5, snapshot.refundFeePercent());
        // 频道取成交时的 biz_channel 原语义（1/2/3），不是订单主表映射后的 2/3/4
        assertEquals(2, snapshot.channel());
        assertNull(snapshot.cancelFeeTiers(), "投流没有取消扣费梯度，快照不得凭空补一个");
        assertNotNull(order.getRefundEnabled());
    }

    private AdTrafficOrderRequest trafficRequest() {
        AdTrafficOrderRequest request = new AdTrafficOrderRequest();
        request.setPricingId(1L);
        request.setMode("tier");
        request.setTierId(5L);
        request.setGroupCode("GRP0001");
        request.setStoreCode("S001");
        return request;
    }

    /** 门店业务频道（逗号分隔码值：1=美食外卖 2=超市百货 3=团购到店） */
    private static BizStore storeWithChannels(String bizChannel) {
        BizStore store = new BizStore();
        store.setStoreCode("S001");
        store.setStoreName("測試門店");
        store.setBizChannel(bizChannel);
        return store;
    }

    private static AdPricingTraffic trafficPricing() {
        AdPricingTraffic pricing = new AdPricingTraffic();
        pricing.setId(1L);
        pricing.setPricingNo("DJTL20261201000");
        pricing.setAlgoId(106L);
        pricing.setAlgoName("外賣投流");
        pricing.setBrand("flashBee");
        pricing.setBizChannel(2);
        pricing.setStatus(1);
        pricing.setRefundEnabled(1);
        pricing.setRefundFeePercent(5);
        return pricing;
    }

    /** 读取 class 文件文本形式的常量池（含类型名与方法名 UTF8 条目） */
    private static String readClassText(Class<?> type) throws IOException {
        String path = "/" + type.getName().replace('.', '/') + ".class";
        try (InputStream in = new ClassPathResource(path).getInputStream()) {
            return new String(in.readAllBytes(), StandardCharsets.ISO_8859_1);
        }
    }
}
