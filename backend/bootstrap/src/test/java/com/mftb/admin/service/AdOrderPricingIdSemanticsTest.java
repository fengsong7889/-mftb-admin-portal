/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service;

import com.mftb.admin.dto.AdPricingHotVO;
import com.mftb.admin.dto.AdPricingSignboardVO;
import com.mftb.admin.entity.AdOrder;
import com.mftb.admin.entity.AdOrderItemHot;
import com.mftb.admin.entity.AdOrderItemSignboard;
import com.mftb.admin.entity.AdPricingHot;
import com.mftb.admin.entity.AdPricingSignboard;
import com.mftb.admin.entity.FinAccount;
import com.mftb.admin.mapper.AdAlgorithmMapper;
import com.mftb.admin.mapper.AdOrderItemHotMapper;
import com.mftb.admin.mapper.AdOrderItemNewStoreMapper;
import com.mftb.admin.mapper.AdOrderItemReviveMapper;
import com.mftb.admin.mapper.AdOrderItemSignboardMapper;
import com.mftb.admin.mapper.AdOrderItemTimeSlotMapper;
import com.mftb.admin.mapper.AdOrderItemStarMapper;
import com.mftb.admin.mapper.AdOrderItemTrafficMapper;
import com.mftb.admin.mapper.AdOrderMapper;
import com.mftb.admin.mapper.AdPricingHotMapper;
import com.mftb.admin.mapper.AdPricingHotSkinMapper;
import com.mftb.admin.mapper.AdPricingSignboardLabelMapper;
import com.mftb.admin.mapper.AdPricingSignboardMapper;
import com.mftb.admin.mapper.AdPricingTrafficMapper;
import com.mftb.admin.mapper.BizStoreMapper;
import com.mftb.admin.mapper.FinDetailMapper;
import com.mftb.admin.service.SysConfigService;
import com.mftb.admin.service.impl.AdOrderServiceImpl;
import com.mftb.admin.service.GiftService;
import com.mftb.admin.service.impl.AdPricingHotServiceImpl;
import com.mftb.admin.service.impl.AdPricingSignboardServiceImpl;
import com.mftb.admin.service.support.AdOrderPricingSnapshot;
import com.mftb.admin.service.support.AdSalesLifecycleGuard;
import com.mftb.admin.util.BizSeqService;
import com.mftb.admin.util.OperatorResolver;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * 订单退款与 {@code algo_id} 历史多义语义解耦（人气商家 / 金字招牌）。
 * <p>
 * 背景：这两类订单的 {@code biz_ad_order.algo_id} 存的是**定价配置主键**（解耦后口径，与投流广告一致），
 * 不是算法表主键，且两表 ID 区间重叠（algorithm 3..106 / pricing_hot 89..95）。历史上退款配置解析
 * 把它们当算法ID去查 {@code algo_id} 维度，永远查不到配置，导致「取消扣费梯度」静默丢失
 * （按 0% 手续费全额退款）。
 * <p>
 * 快照口径下这条歧义不再影响资金：应退金额只由成交快照推导，
 * 因此本测试用 89（最容易踩坑的重叠值）下单，断言退额稳定且零回查定价表。
 */
@DisplayName("广告订单: 人气商家/金字招牌退款只认成交快照")
class AdOrderPricingIdSemanticsTest {

    /** 定价表与算法表主键区间重叠（algorithm 3..106 / pricing_hot 89..95），89 是最典型的踩坑值 */
    private static final long PRICING_ID = 89L;

    private static final String ORDER_NO = "DDRQ202608180000";

    private final AdOrderMapper orderMapper = mock(AdOrderMapper.class);
    private final AdOrderItemHotMapper hotItemMapper = mock(AdOrderItemHotMapper.class);
    private final AdOrderItemSignboardMapper signboardItemMapper = mock(AdOrderItemSignboardMapper.class);
    private final AdAlgorithmMapper algorithmMapper = mock(AdAlgorithmMapper.class);
    private final AdPricingHotMapper hotPricingMapper = mock(AdPricingHotMapper.class);
    private final AdPricingSignboardMapper signboardPricingMapper = mock(AdPricingSignboardMapper.class);
    private final AdPricingTrafficMapper trafficPricingMapper = mock(AdPricingTrafficMapper.class);
    private final FinAccountService accountService = mock(FinAccountService.class);
    private final FinWriteChainService finWriteChainService = mock(FinWriteChainService.class);

    private final DataScopeService dataScopeService = mock(DataScopeService.class);
    {
        // 退款链路会走订单归属校验；本类只验证成交快照计价，数据范围按超管（null=不限制）stub。
        // 不 stub 时 Mockito 对集合返回空值，会被当成「无任何授权」而抛 403。
        when(dataScopeService.resolveAuthorizedGroupCodes()).thenReturn(null);
        when(dataScopeService.resolveAuthorizedStoreIds()).thenReturn(null);
    }

    private final AdOrderServiceImpl service = new AdOrderServiceImpl(
            orderMapper, mock(AdOrderItemStarMapper.class), mock(AdCellQuotaService.class),
            mock(AdOrderItemReviveMapper.class), mock(AdOrderItemNewStoreMapper.class), hotItemMapper,
            signboardItemMapper, mock(AdOrderItemTimeSlotMapper.class), mock(AdOrderItemTrafficMapper.class),
            algorithmMapper, hotPricingMapper, mock(AdPricingHotSkinMapper.class),
            signboardPricingMapper, trafficPricingMapper, mock(FinDetailMapper.class),
            accountService, finWriteChainService, mock(GiftService.class), mock(BizSeqService.class), mock(OperatorResolver.class),
            dataScopeService, mock(BizStoreMapper.class), mock(GroupbuyCatalogService.class),
            mock(SysConfigService.class));

    @Test
    @DisplayName("人气商家按成交快照扣费梯度退款，不再按 algo_id 回查定价配置")
    void hotRefundComesFromSnapshotNotCurrentPricing() {
        stubAccount();
        AdOrder order = order(5, "[{\"remainDays\":3,\"ratio\":20}]");
        when(orderMapper.selectOne(any())).thenReturn(order);
        when(hotItemMapper.selectList(any())).thenReturn(List.of(hotItem()));

        service.refund(ORDER_NO);

        // 剩余 2 天命中 remainDays<=3 档，扣 20% → 100 实付退 80
        assertEquals(new BigDecimal("80.00"), capturedRefundTotal());
        // 无论 algo_id 落在算法表还是定价表区间，资金路径都不碰定价与算法
        verifyNoInteractions(hotPricingMapper, signboardPricingMapper, trafficPricingMapper, algorithmMapper);
    }

    @Test
    @DisplayName("金字招牌按成交快照扣费梯度退款，不再按 algo_id 回查定价配置")
    void signboardRefundComesFromSnapshotNotCurrentPricing() {
        stubAccount();
        when(orderMapper.selectOne(any())).thenReturn(order(13, "[{\"remainDays\":1,\"ratio\":50},{\"remainDays\":5,\"ratio\":30}]"));
        when(signboardItemMapper.selectList(any())).thenReturn(List.of(signboardItem()));

        service.refund(ORDER_NO);

        // 剩余 2 天命中 remainDays<=5 档，扣 30% → 退 70：档位语义完全由快照里那两条梯度决定
        assertEquals(new BigDecimal("70.00"), capturedRefundTotal());
        verifyNoInteractions(hotPricingMapper, signboardPricingMapper, trafficPricingMapper, algorithmMapper);
    }

    @Test
    @DisplayName("detailOrNull 按主键取配置：命中返回详情，缺失返回 null 而非抛错")
    void detailOrNullUsesPrimaryKeyAndToleratesMissing() {
        AdPricingHotMapper hotMapper = mock(AdPricingHotMapper.class);
        AdPricingHot row = new AdPricingHot();
        row.setId(PRICING_ID);
        row.setPricingNo("DJRQ20260813000");
        when(hotMapper.selectById(PRICING_ID)).thenReturn(row);
        when(hotMapper.selectList(any())).thenReturn(List.of());
        AdPricingHotService hotService = new AdPricingHotServiceImpl(
                hotMapper, mock(OperatorResolver.class), mock(AdPricingHotSkinMapper.class), mock(BizSeqService.class));

        AdPricingHotVO found = hotService.detailOrNull(PRICING_ID);
        assertNotNull(found);
        assertEquals("DJRQ20260813000", found.getPricingNo());
        assertNull(hotService.detailOrNull(null));

        AdPricingSignboardMapper signMapper = mock(AdPricingSignboardMapper.class);
        AdPricingSignboard signRow = new AdPricingSignboard();
        signRow.setId(PRICING_ID);
        signRow.setPricingNo("DJZP20260909000");
        when(signMapper.selectById(PRICING_ID)).thenReturn(signRow);
        when(signMapper.selectList(any())).thenReturn(List.of());
        AdPricingSignboardService signService = new AdPricingSignboardServiceImpl(
                signMapper, mock(OperatorResolver.class), mock(AdPricingSignboardLabelMapper.class), mock(BizSeqService.class),
                new AdSalesLifecycleGuard(mock(AdAlgorithmMapper.class)), mock(AdAlgorithmMapper.class));

        AdPricingSignboardVO signFound = signService.detailOrNull(PRICING_ID);
        assertNotNull(signFound);
        assertEquals("DJZP20260909000", signFound.getPricingNo());
        assertNull(signService.detailOrNull(null));
    }

    private void stubAccount() {
        FinAccount account = new FinAccount();
        account.setVirtualBalance(new BigDecimal("1000.00"));
        when(accountService.find(anyString(), anyString())).thenReturn(account);
    }

    /** 捕获真正写进财务链的退款金额 */
    private BigDecimal capturedRefundTotal() {
        ArgumentCaptor<BigDecimal> amount = ArgumentCaptor.forClass(BigDecimal.class);
        verify(finWriteChainService).writeAdRefund(any(), any(), any(), eq("MOP"), eq("MO"), any(), any(), any(),
                amount.capture(), any(), any(), any(), any(), any());
        return amount.getValue();
    }

    /** 定价主键写进快照引用列，algo_id 的历史语义不再被资金路径解释 */
    private static AdOrder order(int algoType, String cancelFeeTiers) {
        AdOrder order = new AdOrder();
        order.setId(1L);
        order.setOrderNo(ORDER_NO);
        order.setAlgoType(algoType);
        order.setAlgoId(PRICING_ID);
        order.setAlgoName(algoType == 5 ? "人氣商家" : "金字招牌");
        // 订单已有 algo_code 快照 → 详情展示不会再回查定价表补编号，本例可断言“零回查”
        order.setAlgoCode(algoType == 5 ? "DJRQ20260813000" : "DJZP20260909000");
        order.setBrand("flashBee");
        order.setCurrencyCode("MOP");
        order.setBillingTerritoryCode("MO");
        order.setChannel(2);
        order.setGroupCode("GRP0001");
        order.setGroupName("閃蜂餐飲集團");
        order.setStatus(2);
        order.setActualAmount(new BigDecimal("100.00"));
        order.setRefundAmount(BigDecimal.ZERO);
        order.setRefundEnabled(1);
        AdOrderPricingSnapshot snapshot = new AdOrderPricingSnapshot(
                AdOrderPricingSnapshot.SCHEMA_VERSION, algoType, PRICING_ID,
                algoType == 5 ? "DJRQ20260813000" : "DJZP20260909000",
                null, 2, null, 1, cancelFeeTiers, null, null, null, null);
        snapshot.applyTo(order);
        return order;
    }

    private static AdOrderItemHot hotItem() {
        AdOrderItemHot item = new AdOrderItemHot();
        item.setOrderId(1L);
        item.setOrderNo(ORDER_NO);
        item.setBizDate(LocalDate.now().plusDays(2));
        item.setSkinName("黃金皮膚");
        item.setOriginalPrice(new BigDecimal("100.00"));
        item.setSalePrice(new BigDecimal("100.00"));
        item.setDeliveryStatus(2);
        return item;
    }

    private static AdOrderItemSignboard signboardItem() {
        AdOrderItemSignboard item = new AdOrderItemSignboard();
        item.setOrderId(1L);
        item.setOrderNo(ORDER_NO);
        item.setBizDate(LocalDate.now().plusDays(2));
        item.setLabelType("TOP");
        item.setOriginalPrice(new BigDecimal("100.00"));
        item.setSalePrice(new BigDecimal("100.00"));
        item.setDeliveryStatus(2);
        return item;
    }
}
