/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service;

import com.mftb.admin.common.BusinessException;
import com.mftb.admin.dto.AdInventoryVO;
import com.mftb.admin.dto.AdPricingStarVO;
import com.mftb.admin.dto.AdStarOrderRequest;
import com.mftb.admin.entity.AdAlgorithm;
import com.mftb.admin.entity.AdOrder;
import com.mftb.admin.entity.AdOrderItemStar;
import com.mftb.admin.entity.FinAccount;
import com.mftb.admin.mapper.AdAlgorithmMapper;
import com.mftb.admin.mapper.AdCellLockMapper;
import com.mftb.admin.mapper.AdOrderItemStarMapper;
import com.mftb.admin.mapper.AdOrderMapper;
import com.mftb.admin.service.impl.AdSalesStarServiceImpl;
import com.mftb.admin.service.support.AdOrderPricingSnapshot;
import com.mftb.admin.util.BizSeqService;
import com.mftb.admin.util.OperatorResolver;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * 算法生命周期与星星购买链路的关系（2026-12-03 定版）。
 *
 * <p>定版口径：<b>算法停用/删除不影响已启用定价的售卖能力</b>。
 * 早先购买链路在 {@code requireActiveAlgorithm} 里硬拦"算法已停用，無法購買"，
 * 等于把"下线一个投放入口"放大成"停掉一批在卖的商品"，与业务预期不符。
 * 本测试钉住：可售性只由定价自己的 status + 屏蔽名单裁决，
 * 同时算法快照仍要写进订单（含逻辑删除的行也要读得回来），从未存在过的算法仍然拒绝。
 */
class AdSalesStarAlgorithmLifecycleTest {

    /** 门店星星协议 v1（推广对象=门店，适用范围=团购到店） */
    private static final String STORE_PARAMS = """
            {"schemaVersion":1,"applicableBusinessTypes":[2],"targetType":1,"revision":1,
             "storeRules":{"consistencyCheckInterval":5,"merchantExposureStrategy":"random",
                           "statusOpen":true,"statusRest":false,"statusOverwhelmed":false,"statusClosed":false}}
            """;

    private final AdAlgorithmMapper algorithmMapper = mock(AdAlgorithmMapper.class);
    private final AdCellLockMapper lockMapper = mock(AdCellLockMapper.class);
    private final AdOrderMapper orderMapper = mock(AdOrderMapper.class);
    private final AdOrderItemStarMapper itemMapper = mock(AdOrderItemStarMapper.class);
    private final AdPricingStarService pricingService = mock(AdPricingStarService.class);
    private final AdCellQuotaService cellQuotaService = mock(AdCellQuotaService.class);
    private final AdOrderSupport orderSupport = mock(AdOrderSupport.class);
    private final FinAccountService accountService = mock(FinAccountService.class);
    private final SysConfigService sysConfigService = mock(SysConfigService.class);
    private final FinWriteChainService finWriteChainService = mock(FinWriteChainService.class);
    private final BizSeqService bizSeqService = mock(BizSeqService.class);
    private final OperatorResolver operatorResolver = mock(OperatorResolver.class);
    private final GroupbuyCatalogService catalogService = mock(GroupbuyCatalogService.class);

    private final AdSalesStarServiceImpl service = new AdSalesStarServiceImpl(
            algorithmMapper, lockMapper, orderMapper, itemMapper, pricingService, cellQuotaService,
            orderSupport, accountService, sysConfigService, finWriteChainService, bizSeqService,
            operatorResolver, catalogService);

    private final LocalDate future = LocalDate.now().plusDays(1);

    private static AdAlgorithm algorithm(Integer status, Integer deleted) {
        AdAlgorithm entity = new AdAlgorithm();
        entity.setId(101L);
        entity.setAlgoType(1);
        entity.setAlgoCode("SFWD20261130001");
        entity.setAlgoName("團購星星門店");
        entity.setBrand("flashBee");
        entity.setChannel(4);
        entity.setStatus(status);
        entity.setDeleted(deleted);
        entity.setParams(STORE_PARAMS);
        return entity;
    }

    /** 定价启用中：商圈1日单价100（格价20） */
    private void stubActivePricing() {
        AdPricingStarVO pricing = new AdPricingStarVO();
        pricing.setId(11L);
        pricing.setPricingNo("DJWD20261201000");
        pricing.setAlgoId(101L);
        pricing.setChannel(4);
        pricing.setPresaleDays(7);
        pricing.setRefundEnabled(1);
        pricing.setCancelFeeTiers("[{\"remainDays\":3,\"ratio\":20}]");
        pricing.setBlockMerchant(2);
        pricing.setDiscountTiers(null);
        pricing.setSlotDiscounts(null);
        AdPricingStarVO.RegionPriceItem region = new AdPricingStarVO.RegionPriceItem();
        region.setRegion(1);
        region.setDailyPrice(new BigDecimal("100"));
        region.setDailySalesLimit(5);
        pricing.setRegionPrices(List.of(region));
        when(pricingService.activeByAlgoAndChannel(anyLong(), any())).thenReturn(pricing);
    }

    private void stubHappyWrite() {
        when(orderMapper.selectList(any())).thenReturn(List.of());
        when(itemMapper.selectList(any())).thenReturn(List.of());
        when(itemMapper.selectCount(any())).thenReturn(0L);
        when(lockMapper.selectList(any())).thenReturn(List.of());
        FinAccount account = new FinAccount();
        account.setVirtualBalance(new BigDecimal("100000"));
        when(accountService.requireUsable(anyString(), anyString())).thenReturn(account);
        when(bizSeqService.next(any())).thenReturn("DD20261203001");
        when(orderSupport.resolveGroupName(anyString())).thenReturn("閃蜂餐飲集團");
        when(orderMapper.insert(any(AdOrder.class))).thenAnswer(inv -> {
            inv.getArgument(0, AdOrder.class).setId(9L);
            return 1;
        });
        when(itemMapper.insert(any(AdOrderItemStar.class))).thenReturn(1);
        when(finWriteChainService.writeAdConsume(any(), any(), any(), any(), any(), any(),
                any(), any(), any(), any(), any(), any())).thenReturn("FD1");
    }

    private AdStarOrderRequest storeRequest() {
        AdStarOrderRequest request = new AdStarOrderRequest();
        request.setAlgoId(101L);
        request.setGroupCode("GRP0001");
        request.setChannel(4);
        AdStarOrderRequest.CellSelection cell = new AdStarOrderRequest.CellSelection();
        cell.setBizDate(future);
        cell.setRegion(1);
        cell.setMealSlot("breakfast");
        request.setCells(List.of(cell));
        return request;
    }

    @Test
    @DisplayName("算法已停用但定价启用：库存与下单继续可售，不再报「算法已停用，無法購買」")
    void disabledAlgorithmStillSellsWhenPricingIsActive() {
        when(algorithmMapper.selectById(anyLong())).thenReturn(algorithm(2, 0));
        stubActivePricing();
        stubHappyWrite();

        // pricingId 传 null：验证未改造调用方仍走「算法+频道取启用中定价」的旧口径
        AdInventoryVO inventory = service.inventory(101L, null, "GRP0001", 4, null);
        // 库存按 预售天数 × 5 餐段 × 已配商圈 展开（1 个商圈），不只看一行
        assertEquals(7 * 5, inventory.getCells().size());

        service.placeOrder(storeRequest());
        ArgumentCaptor<AdOrder> saved = ArgumentCaptor.forClass(AdOrder.class);
        verify(orderMapper).insert(saved.capture());
        // 订单快照仍按算法行写全，删除/停用不得让历史订单失去归属
        assertEquals("SFWD20261130001", saved.getValue().getAlgoCode());
        assertEquals("團購星星門店", saved.getValue().getAlgoName());
        assertEquals("flashBee", saved.getValue().getBrand());
    }

    @Test
    @DisplayName("算法已逻辑删除：回查含删除快照后继续可售，不能把「已删除」误报成「算法不存在」")
    void softDeletedAlgorithmStillSellsViaIncludeDeletedSnapshot() {
        when(algorithmMapper.selectById(anyLong())).thenReturn(null);
        when(algorithmMapper.selectByIdIncludeDeleted(anyLong())).thenReturn(algorithm(1, 1));
        stubActivePricing();
        stubHappyWrite();

        service.placeOrder(storeRequest());

        ArgumentCaptor<AdOrder> saved = ArgumentCaptor.forClass(AdOrder.class);
        verify(orderMapper).insert(saved.capture());
        assertEquals(101L, saved.getValue().getAlgoId());
        assertEquals("SFWD20261130001", saved.getValue().getAlgoCode());
    }

    @Test
    @DisplayName("下单即冻结成交定价：退款开关与扣费梯度以成交那一行为，不再回查当前定价")
    void placeOrderFreezesPricingSnapshot() {
        when(algorithmMapper.selectById(anyLong())).thenReturn(algorithm(1, 0));
        stubActivePricing();
        stubHappyWrite();

        service.placeOrder(storeRequest());

        ArgumentCaptor<AdOrder> saved = ArgumentCaptor.forClass(AdOrder.class);
        verify(orderMapper).insert(saved.capture());
        AdOrder order = saved.getValue();
        assertEquals(AdOrderPricingSnapshot.SOURCE_ORDER, order.getSnapshotSource());
        assertEquals(AdOrderPricingSnapshot.PRICING_TYPE_STAR, order.getPricingType());
        // 星星的 algo_id 存算法主键：定价主键与算法主键分列写入，不再共用一个字段
        assertEquals(11L, order.getPricingId());
        assertEquals(101L, order.getAlgorithmRefId());
        assertEquals("DJWD20261201000", order.getPricingNo());
        AdOrderPricingSnapshot snapshot = AdOrderPricingSnapshot.parse(order.getPricingSnapshot()).orElseThrow();
        assertEquals("[{\"remainDays\":3,\"ratio\":20}]", snapshot.cancelFeeTiers());
        assertEquals(1, snapshot.refundEnabled());
        assertEquals(4, snapshot.channel());
    }

    @Test
    @DisplayName("算法从未存在过仍然拒绝：解耦算法状态不等于放弃存在性校验")
    void missingAlgorithmIsStillRejected() {
        when(algorithmMapper.selectById(anyLong())).thenReturn(null);
        when(algorithmMapper.selectByIdIncludeDeleted(anyLong())).thenReturn(null);
        stubActivePricing();

        BusinessException error = assertThrows(BusinessException.class,
                () -> service.placeOrder(storeRequest()));
        assertTrue(error.getMessage().contains("不存在"), error.getMessage());
    }

    @Test
    @DisplayName("定价自己停用仍然不可售：可售性由定价 status 裁决")
    void disabledPricingIsStillNotPurchasable() {
        when(algorithmMapper.selectById(anyLong())).thenReturn(algorithm(1, 0));
        when(pricingService.activeByAlgoAndChannel(anyLong(), any())).thenReturn(null);

        BusinessException error = assertThrows(BusinessException.class,
                () -> service.placeOrder(storeRequest()));
        assertTrue(error.getMessage().contains("未配置銷售定價"), error.getMessage());
    }
}
