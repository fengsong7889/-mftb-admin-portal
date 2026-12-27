/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import com.mftb.admin.dto.AdHotOrderRequest;
import com.mftb.admin.dto.AdHotQuoteVO;
import com.mftb.admin.dto.AdPricingHotVO;
import com.mftb.admin.entity.BizMerchantGroup;
import com.mftb.admin.entity.AdOrder;
import com.mftb.admin.entity.AdOrderItemHot;
import com.mftb.admin.entity.BizStore;
import com.mftb.admin.mapper.AdOrderItemHotMapper;
import com.mftb.admin.mapper.AdOrderMapper;
import com.mftb.admin.mapper.BizMerchantGroupMapper;
import com.mftb.admin.service.impl.AdSalesHotServiceImpl;
import com.mftb.admin.util.BizSeqService;
import com.mftb.admin.util.OperatorResolver;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.apache.ibatis.builder.MapperBuilderAssistant;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class AdSalesHotGiftCapTest {

    private final AdOrderMapper orderMapper = mock(AdOrderMapper.class);
    private final AdOrderItemHotMapper itemMapper = mock(AdOrderItemHotMapper.class);
    private final AdPricingHotService pricingService = mock(AdPricingHotService.class);
    private final AdOrderSupport orderSupport = mock(AdOrderSupport.class);
    private final BizMerchantGroupMapper groupMapper = mock(BizMerchantGroupMapper.class);
    private final DataScopeService dataScopeService = mock(DataScopeService.class);
    private final AdSalesHotServiceImpl service = new AdSalesHotServiceImpl(
            orderMapper, itemMapper, pricingService, orderSupport,
            mock(BizSeqService.class), mock(OperatorResolver.class), groupMapper, dataScopeService);

    private BizStore store;
    private AdPricingHotVO pricing;

    @BeforeEach
    void setUp() {
        MapperBuilderAssistant assistant = new MapperBuilderAssistant(new MybatisConfiguration(), "");
        TableInfoHelper.initTableInfo(assistant, AdOrder.class);
        TableInfoHelper.initTableInfo(assistant, AdOrderItemHot.class);
        store = new BizStore();
        store.setId(1L);
        store.setGroupId(1L);
        store.setStoreCode("S1");
        store.setBrand("flashBee");

        BizMerchantGroup group = new BizMerchantGroup();
        group.setId(1L);
        group.setGroupCode("G1");

        pricing = new AdPricingHotVO();
        pricing.setId(99L);
        pricing.setAlgoId(99L);
        pricing.setAlgoName("人气商家");
        pricing.setBrand("flashBee");
        pricing.setChannel(2);
        pricing.setPresaleDays(30);
        pricing.setStatus(1);
        pricing.setDiscountEnabled(false);
        pricing.setDiscountMode("shared");

        when(pricingService.detail(99L)).thenReturn(pricing);
        when(groupMapper.selectOne(any())).thenReturn(group);
        when(orderSupport.findStore("S1")).thenReturn(store);
        when(dataScopeService.resolveAuthorizedGroupCodes()).thenReturn(Set.of("G1"));
        when(orderMapper.selectList(any())).thenReturn(List.of());
        when(orderSupport.availableGiftDays(store, AdSalesHotServiceImpl.GIFT_AD_TYPE)).thenReturn(30);
    }

    @Test
    void cashValueUsesOrderLevelCapInsteadOfDailyMinimum() {
        skin("1");
        pricing.setGiftCashValue(10);

        AdHotQuoteVO quote = service.quote(request(2, 1));

        assertEquals(new BigDecimal("2.00"), quote.originalAmount());
        // 1 份赠送现金价值 10，订单总额仅 2：按方案 B 应整单抵扣，而不是只抵 1 天日价。
        assertEquals(new BigDecimal("2.00"), quote.giftAmount());
        assertEquals(new BigDecimal("0.00"), quote.actualAmount());
    }

    @Test
    void cashValueCapCoversHighPriceOrderAndPromoFundsPayDifference() {
        skin("20");
        pricing.setGiftCashValue(10);

        AdHotQuoteVO quote = service.quote(request(2, 1));

        assertEquals(new BigDecimal("40.00"), quote.originalAmount());
        assertEquals(new BigDecimal("10.00"), quote.giftAmount());
        assertEquals(new BigDecimal("30.00"), quote.actualAmount());
    }

    @Test
    void giftAmountNeverExceedsDiscountedOrderTotal() {
        skin("1");
        pricing.setGiftCashValue(10);

        AdHotQuoteVO quote = service.quote(request(5, 5));

        assertEquals(new BigDecimal("5.00"), quote.giftAmount());
        assertEquals(new BigDecimal("0.00"), quote.actualAmount());
    }

    @Test
    void unconfiguredCashValueKeepsLegacyProportionalDeduction() {
        skin("20");
        pricing.setGiftCashValue(0);
        when(orderSupport.calcGiftDeduction(AdSalesHotServiceImpl.GIFT_AD_TYPE, store, 1, 2,
                new BigDecimal("40.00"))).thenReturn(new BigDecimal("20.00"));

        AdHotQuoteVO quote = service.quote(request(2, 1));

        assertEquals(new BigDecimal("20.00"), quote.giftAmount());
        assertEquals(new BigDecimal("20.00"), quote.actualAmount());
    }

    private void skin(String price) {
        AdPricingHotVO.SkinPriceItem skin = new AdPricingHotVO.SkinPriceItem();
        skin.setSkinName("活力紅");
        skin.setTemplateKey("small_red");
        skin.setDisplayMode("small");
        skin.setPrice(new BigDecimal(price));
        pricing.setSkins(List.of(skin));
    }

    private AdHotOrderRequest request(int days, int giftDays) {
        LocalDate today = LocalDate.now();
        AdHotOrderRequest request = new AdHotOrderRequest();
        request.setAlgoId(99L);
        request.setGroupCode("G1");
        request.setStoreCode("S1");
        request.setGiftDays(giftDays);
        request.setCells(java.util.stream.IntStream.range(0, days).mapToObj(index -> {
            AdHotOrderRequest.CellSelection cell = new AdHotOrderRequest.CellSelection();
            cell.setBizDate(today.plusDays(index));
            cell.setSkinName("活力紅");
            return cell;
        }).toList());
        return request;
    }
}
