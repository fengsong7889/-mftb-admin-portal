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
import com.mftb.admin.service.support.GiftBusiness;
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
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * 人气商家赠送天数抵扣口径回归测试。
 * <p>2026-12-28 停用「赠送天数现金价值」折算：即便 DB 里 {@code biz_ad_pricing_hot.gift_cash_value}
 * 仍存非零值, 报价与下单也必须统一走 {@link AdOrderSupport#calcGiftDeduction} 的等比折算路径,
 * 即「1 天赠送额度抵 1 天购买天数」。字段、DTO/VO 契约、快照序列化都保留, 便于后续一键恢复。
 */
class AdSalesHotGiftDeductionTest {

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
        // 人气商家按定价频道取赠送业务（channel=2 美食外卖 → 业务 1），测试里必须同步该口径
        when(orderSupport.availableGiftDays(store, AdSalesHotServiceImpl.GIFT_AD_TYPE, GiftBusiness.DELIVERY))
                .thenReturn(30);
    }

    /**
     * 场景 A（等价低单价高价值）：定价 giftCashValue=10 但已停用, 报价仍走等比折算。
     * 皮肤日价 1、买 2 天、抵扣 1 天 → discounted=2.00, calcGiftDeduction 返回 2.00 × 1/2 = 1.00。
     */
    @Test
    void configuredCashValueFallsBackToProportionalDeduction() {
        skin("1");
        pricing.setGiftCashValue(10);
        when(orderSupport.calcGiftDeduction(AdSalesHotServiceImpl.GIFT_AD_TYPE, GiftBusiness.DELIVERY,
                store, 1, 2, new BigDecimal("2.00"))).thenReturn(new BigDecimal("1.00"));

        AdHotQuoteVO quote = service.quote(request(2, 1));

        assertEquals(new BigDecimal("2.00"), quote.originalAmount());
        assertEquals(new BigDecimal("1.00"), quote.giftAmount());
        assertEquals(new BigDecimal("1.00"), quote.actualAmount());
        // 显式断言: 报价路径必须走 calcGiftDeduction, 不再读取 pricing.getGiftCashValue() 上限
        verify(orderSupport).calcGiftDeduction(AdSalesHotServiceImpl.GIFT_AD_TYPE, GiftBusiness.DELIVERY,
                store, 1, 2, new BigDecimal("2.00"));
    }

    /**
     * 场景 B（旧口径下会命中现金价值上限）：皮肤日价 20、买 2 天、抵扣 1 天, 旧上限 = 10×1=10;
     * 停用后走等比: 40 × 1/2 = 20。
     */
    @Test
    void giftDeductionUsesDiscountedTotalRatioInsteadOfCashValueCap() {
        skin("20");
        pricing.setGiftCashValue(10);
        when(orderSupport.calcGiftDeduction(AdSalesHotServiceImpl.GIFT_AD_TYPE, GiftBusiness.DELIVERY,
                store, 1, 2, new BigDecimal("40.00"))).thenReturn(new BigDecimal("20.00"));

        AdHotQuoteVO quote = service.quote(request(2, 1));

        assertEquals(new BigDecimal("40.00"), quote.originalAmount());
        assertEquals(new BigDecimal("20.00"), quote.giftAmount());
        assertEquals(new BigDecimal("20.00"), quote.actualAmount());
    }

    /** 边界：抵扣天数 = 购买天数时, 全额赠送覆盖订单, 实付 0。 */
    @Test
    void fullGiftDaysCoverEntireOrderUnderProportionalModel() {
        skin("1");
        pricing.setGiftCashValue(10);
        when(orderSupport.calcGiftDeduction(AdSalesHotServiceImpl.GIFT_AD_TYPE, GiftBusiness.DELIVERY,
                store, 5, 5, new BigDecimal("5.00"))).thenReturn(new BigDecimal("5.00"));

        AdHotQuoteVO quote = service.quote(request(5, 5));

        assertEquals(new BigDecimal("5.00"), quote.giftAmount());
        assertEquals(new BigDecimal("0.00"), quote.actualAmount());
    }

    /** 未配置现金价值 (0) 时同样走等比, 保证恢复前/后行为一致。 */
    @Test
    void unconfiguredCashValueKeepsLegacyProportionalDeduction() {
        skin("20");
        pricing.setGiftCashValue(0);
        when(orderSupport.calcGiftDeduction(AdSalesHotServiceImpl.GIFT_AD_TYPE, GiftBusiness.DELIVERY,
                store, 1, 2, new BigDecimal("40.00"))).thenReturn(new BigDecimal("20.00"));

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
