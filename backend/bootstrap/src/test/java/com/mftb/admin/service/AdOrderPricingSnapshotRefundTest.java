/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service;

import com.mftb.admin.common.BusinessException;
import com.mftb.admin.entity.AdOrder;
import com.mftb.admin.entity.AdOrderItemStar;
import com.mftb.admin.entity.FinAccount;
import com.mftb.admin.mapper.AdAlgorithmMapper;
import com.mftb.admin.mapper.AdOrderItemHotMapper;
import com.mftb.admin.mapper.AdOrderItemNewStoreMapper;
import com.mftb.admin.mapper.AdOrderItemReviveMapper;
import com.mftb.admin.mapper.AdOrderItemSignboardMapper;
import com.mftb.admin.mapper.AdOrderItemStarMapper;
import com.mftb.admin.mapper.AdOrderItemTimeSlotMapper;
import com.mftb.admin.mapper.AdOrderItemTrafficMapper;
import com.mftb.admin.mapper.AdOrderMapper;
import com.mftb.admin.mapper.AdPricingHotMapper;
import com.mftb.admin.mapper.AdPricingHotSkinMapper;
import com.mftb.admin.mapper.AdPricingSignboardMapper;
import com.mftb.admin.mapper.AdPricingTrafficMapper;
import com.mftb.admin.mapper.BizStoreMapper;
import com.mftb.admin.mapper.FinDetailMapper;
import com.mftb.admin.service.SysConfigService;
import com.mftb.admin.service.impl.AdOrderServiceImpl;
import com.mftb.admin.service.support.AdOrderPricingSnapshot;
import com.mftb.admin.util.BizSeqService;
import com.mftb.admin.util.OperatorResolver;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * 退款/取消只读订单成交定价快照，绝不回查定价表当前配置。
 * <p>
 * 缺陷口径：原先 {@code resolveRefundConfig} 的取消扣费梯度始终读当前定价，
 * 管理员改一次扣费梯度就会连带改写所有历史订单的应退金额；定价被逻辑删除后更查不到梯度，
 * {@code matchCancelFeeRate} 返回 0，等于按 0 手续费全额退款。
 * <p>
 * 本测试钉住三件事：
 * <ol>
 *   <li>应退金额只由快照推导，定价 mapper/service 全程零交互；</li>
 *   <li>快照标为待核验或缺失时拒绝自动退款/取消并转人工，不静默按 0 手续费放行；</li>
 *   <li>退款开关在主表为空时以快照为准。</li>
 * </ol>
 */
class AdOrderPricingSnapshotRefundTest {

    private static final String ORDER_NO = "DDWD202612030001";

    private final AdOrderMapper orderMapper = mock(AdOrderMapper.class);
    private final AdOrderItemStarMapper itemMapper = mock(AdOrderItemStarMapper.class);
    private final AdCellQuotaService cellQuotaService = mock(AdCellQuotaService.class);
    private final AdPricingHotMapper hotPricingMapper = mock(AdPricingHotMapper.class);
    private final AdPricingSignboardMapper signboardPricingMapper = mock(AdPricingSignboardMapper.class);
    private final AdPricingTrafficMapper trafficPricingMapper = mock(AdPricingTrafficMapper.class);
    private final AdOrderItemTrafficMapper trafficItemMapper = mock(AdOrderItemTrafficMapper.class);
    private final FinAccountService accountService = mock(FinAccountService.class);
    private final FinWriteChainService finWriteChainService = mock(FinWriteChainService.class);
    private final OperatorResolver operatorResolver = mock(OperatorResolver.class);
    /** 餐段時間窗配置源：未 stub 时返回 null，MealSlotWindow 按内置默認值處理 */
    private final SysConfigService sysConfigService = mock(SysConfigService.class);

    private final DataScopeService dataScopeService = mock(DataScopeService.class);
    {
        // 退款链路会走订单归属校验；本类只验证成交快照退款，数据范围按超管（null=不限制）stub。
        // 不 stub 时 Mockito 对集合返回空值，会被当成「无任何授权」而抛 403。
        when(dataScopeService.resolveAuthorizedGroupCodes()).thenReturn(null);
        when(dataScopeService.resolveAuthorizedStoreIds()).thenReturn(null);
    }

    private final AdOrderServiceImpl service = new AdOrderServiceImpl(
            orderMapper, itemMapper, cellQuotaService,
            mock(AdOrderItemReviveMapper.class), mock(AdOrderItemNewStoreMapper.class),
            mock(AdOrderItemHotMapper.class), mock(AdOrderItemSignboardMapper.class),
            mock(AdOrderItemTimeSlotMapper.class), trafficItemMapper,
            mock(AdAlgorithmMapper.class), hotPricingMapper, mock(AdPricingHotSkinMapper.class),
            signboardPricingMapper, trafficPricingMapper, mock(FinDetailMapper.class),
            accountService, finWriteChainService, mock(BizSeqService.class), operatorResolver,
            dataScopeService, mock(BizStoreMapper.class), mock(GroupbuyCatalogService.class),
            sysConfigService);

    /** 构造一笔星星门店订单：明细实付 100，投放日在 2 天后 */
    private AdOrder starOrder(String cancelFeeTiers, Integer refundEnabled, Integer snapshotSource) {
        AdOrder order = new AdOrder();
        order.setId(501L);
        order.setOrderNo(ORDER_NO);
        order.setAlgoType(1);
        order.setAlgoId(101L);
        order.setAlgoName("團購星星門店");
        order.setBrand("flashBee");
        order.setChannel(4);
        order.setGroupCode("GRP0001");
        order.setGroupName("閃蜂餐飲集團");
        order.setStatus(2);
        order.setActualAmount(new BigDecimal("100.00"));
        order.setRefundAmount(BigDecimal.ZERO);
        order.setRefundEnabled(refundEnabled);
        AdOrderPricingSnapshot snapshot = new AdOrderPricingSnapshot(
                AdOrderPricingSnapshot.SCHEMA_VERSION, AdOrderPricingSnapshot.PRICING_TYPE_STAR,
                11L, "DJWD20261201000", 101L, 4, 1, 1, cancelFeeTiers, null, null, null, null);
        snapshot.applyTo(order);
        // applyTo 固定写 source=1，回填/待核验场景按被测语义覆盖
        order.setSnapshotSource(snapshotSource);
        return order;
    }

    private AdOrderItemStar item(BigDecimal salePrice) {
        AdOrderItemStar item = new AdOrderItemStar();
        item.setOrderId(501L);
        item.setOrderNo(ORDER_NO);
        item.setBizDate(LocalDate.now().plusDays(2));
        item.setRegion(1);
        item.setMealSlot("breakfast");
        item.setOriginalPrice(new BigDecimal("20.00"));
        item.setSalePrice(salePrice);
        item.setDeliveryStatus(2);
        return item;
    }

    private void stubHappyRefund(AdOrder order) {
        when(orderMapper.selectOne(any())).thenReturn(order);
        when(itemMapper.selectList(any())).thenReturn(List.of(item(new BigDecimal("100.00"))));
        FinAccount account = new FinAccount();
        account.setVirtualBalance(new BigDecimal("1000.00"));
        when(accountService.find(anyString(), anyString())).thenReturn(account);
    }

    /** 捕获真正写进财务链的退款金额 */
    private BigDecimal capturedRefundTotal() {
        ArgumentCaptor<BigDecimal> amount = ArgumentCaptor.forClass(BigDecimal.class);
        verify(finWriteChainService).writeAdRefund(any(), any(), any(), any(), any(), any(),
                amount.capture(), any(), any(), any(), any(), any());
        return amount.getValue();
    }

    @Test
    @DisplayName("退款按快照扣费梯度计算，全程零回查定价表")
    void refundUsesSnapshotCancelFeeTiersOnly() {
        // 剩余 2 天命中 remainDays<=3 档，扣 20% → 应退 80
        stubHappyRefund(starOrder("[{\"remainDays\":3,\"ratio\":20}]", 1,
                AdOrderPricingSnapshot.SOURCE_ORDER));

        service.refund(ORDER_NO);

        assertEquals(new BigDecimal("80.00"), capturedRefundTotal());
        // 定价表一行都不许碰：这是"改定价不得改写历史订单金额"的可执行边界
        verifyNoInteractions(hotPricingMapper, signboardPricingMapper, trafficPricingMapper);
        verify(itemMapper).updateById(any(AdOrderItemStar.class));
    }

    @Test
    @DisplayName("同一笔订单在两种快照下退额不同：应退金额由成交时规则决定")
    void differentSnapshotsYieldDifferentRefunds() {
        stubHappyRefund(starOrder("[{\"remainDays\":3,\"ratio\":50}]", 1,
                AdOrderPricingSnapshot.SOURCE_ORDER));

        service.refund(ORDER_NO);

        assertEquals(new BigDecimal("50.00"), capturedRefundTotal());
    }

    @Test
    @DisplayName("快照没有梯度键视为不可用，拒绝自动退款而不是按 0 手续费全额退")
    void missingFeeTierKeyIsRefusedNotGuessed() {
        // cancelFeeTiers 键存在但为 null 是合法的"成交时没配梯度"；这里构造缺键的残缺快照
        AdOrder order = starOrder(null, 1, AdOrderPricingSnapshot.SOURCE_ORDER);
        order.setPricingSnapshot("{\"schemaVersion\":1,\"refundEnabled\":1}");
        when(orderMapper.selectOne(any())).thenReturn(order);

        BusinessException error = assertThrows(BusinessException.class, () -> service.refund(ORDER_NO));

        assertTrue(error.getMessage().contains("缺失或不可解析"), error.getMessage());
        verify(finWriteChainService, never()).writeAdRefund(any(), any(), any(), any(), any(), any(),
                any(), any(), any(), any(), any(), any());
    }

    @Test
    @DisplayName("待核验订单拒绝自动退款，提示人工复核成交定价")
    void unverifiedOrderIsRoutedToManualReview() {
        when(orderMapper.selectOne(any())).thenReturn(
                starOrder("[{\"remainDays\":3,\"ratio\":20}]", 1, AdOrderPricingSnapshot.SOURCE_UNVERIFIED));

        BusinessException error = assertThrows(BusinessException.class, () -> service.refund(ORDER_NO));

        assertTrue(error.getMessage().contains("待人工核驗"), error.getMessage());
        verify(finWriteChainService, never()).writeAdRefund(any(), any(), any(), any(), any(), any(),
                any(), any(), any(), any(), any(), any());
    }

    @Test
    @DisplayName("主表退款开关为空时以快照为准：快照说 2=不允许退款就拒绝")
    void refundSwitchFallsBackToSnapshotWhenOrderColumnIsEmpty() {
        // 主表 refundEnabled 为空（存量回填前旧单），快照说 2=不允许退款
        AdOrder order = starOrder("[{\"remainDays\":3,\"ratio\":20}]", null,
                AdOrderPricingSnapshot.SOURCE_ORDER);
        order.setPricingSnapshot(new AdOrderPricingSnapshot(
                AdOrderPricingSnapshot.SCHEMA_VERSION, AdOrderPricingSnapshot.PRICING_TYPE_STAR,
                11L, "DJWD20261201000", 101L, 4, 1, 2, "[{\"remainDays\":3,\"ratio\":20}]", null, null, null, null)
                .encode());
        when(orderMapper.selectOne(any())).thenReturn(order);

        BusinessException error = assertThrows(BusinessException.class, () -> service.refund(ORDER_NO));

        assertTrue(error.getMessage().contains("不允許退款"), error.getMessage());
        verifyNoInteractions(hotPricingMapper, signboardPricingMapper, trafficPricingMapper);
    }

    @Test
    @DisplayName("取消同样只认快照：待核验订单一律拒绝资金处理")
    void cancelRefusesOrderWithoutUsableSnapshot() {
        AdOrder order = starOrder("[{\"remainDays\":3,\"ratio\":20}]", 1, AdOrderPricingSnapshot.SOURCE_UNVERIFIED);
        when(orderMapper.selectOne(any())).thenReturn(order);

        BusinessException error = assertThrows(BusinessException.class, () -> service.cancel(ORDER_NO));

        assertTrue(error.getMessage().contains("待人工核驗"), error.getMessage());
        verify(finWriteChainService, never()).writeAdRefund(any(), any(), any(), any(), any(), any(),
                any(), any(), any(), any(), any(), any());
    }

    @Test
    @DisplayName("星星商品部分退款按快照档位重算：两行退完恰好等于成交快照应付，不超退")
    void partialProductRefundFollowsSnapshotTiers() {
        // 成交快照：3 格及以上打 90 折（单格不打折），无取消扣费梯度
        AdOrder order = starOrder(null, 1, AdOrderPricingSnapshot.SOURCE_ORDER);
        order.setTargetType(2);
        order.setActualAmount(new BigDecimal("270.00"));
        order.setPricingSnapshot(new AdOrderPricingSnapshot(
                AdOrderPricingSnapshot.SCHEMA_VERSION, AdOrderPricingSnapshot.PRICING_TYPE_STAR,
                11L, "DJWD20261201000", 101L, 4, 2, 1, null,
                "[{\"minSlots\":3,\"discount\":90}]", null, null, null).encode());
        List<AdOrderItemStar> items = new ArrayList<>(List.of(
                productItem("GD9001", "breakfast"), productItem("GD9001", "lunch"), productItem("GD9002", "dinner")));
        when(orderMapper.selectOne(any())).thenReturn(order);
        when(itemMapper.selectList(any())).thenAnswer(inv -> items.stream()
                .filter(i -> i.getDeliveryStatus() != 3).toList());
        when(itemMapper.selectCount(any())).thenAnswer(inv -> items.stream()
                .filter(i -> i.getDeliveryStatus() != 3).count());
        FinAccount account = new FinAccount();
        account.setVirtualBalance(new BigDecimal("1000.00"));
        when(accountService.find(anyString(), anyString())).thenReturn(account);

        // 退 P1 两格：剩 1 格不满足 minSlots=3 → 跌回不打折，退款基数 = 270 − 100 = 170（跌档损失由退款方承担）
        service.refundProduct(ORDER_NO, "GD9001");
        // 再退 P2：剩余基数 100 全额退出，两行合计恰等于快照应付 270
        service.refundProduct(ORDER_NO, "GD9002");

        List<BigDecimal> totals = capturedRefundTotals(2);
        assertEquals(new BigDecimal("170.00"), totals.get(0), totals.toString());
        assertEquals(new BigDecimal("100.00"), totals.get(1), totals.toString());
        assertEquals(order.getActualAmount(), totals.get(0).add(totals.get(1)));
        verifyNoInteractions(hotPricingMapper, signboardPricingMapper, trafficPricingMapper);
    }

    /** 捕获多笔退款写入财务链的金额（按调用顺序） */
    private List<BigDecimal> capturedRefundTotals(int times) {
        ArgumentCaptor<BigDecimal> amount = ArgumentCaptor.forClass(BigDecimal.class);
        verify(finWriteChainService, times(times)).writeAdRefund(any(), any(), any(), any(), any(), any(),
                amount.capture(), any(), any(), any(), any(), any());
        return amount.getAllValues();
    }

    /** 商品星星明细行：原价 100，重算跌档只看格子数与原价，与实付分摊价无关 */
    private AdOrderItemStar productItem(String productId, String mealSlot) {
        AdOrderItemStar item = item(new BigDecimal("90.00"));
        item.setProductId(productId);
        item.setMealSlot(mealSlot);
        item.setOriginalPrice(new BigDecimal("100.00"));
        return item;
    }

    @Test
    @DisplayName("投流订单：快照里本来就没有扣费梯度仍算合法，手续费取明细快照且零回查定价表")
    void trafficRefundUsesItemSnapshotAndAcceptsNullFeeTiers() {
        AdOrder order = starOrder(null, 1, AdOrderPricingSnapshot.SOURCE_ORDER);
        order.setAlgoType(15);
        // 投流没有取消扣费梯度（cancelFeeTiers 键存在但为 null），属于合法快照而不是缺失
        order.setPricingSnapshot(new AdOrderPricingSnapshot(
                AdOrderPricingSnapshot.SCHEMA_VERSION, AdOrderPricingSnapshot.PRICING_TYPE_TRAFFIC,
                1L, "DJTL20261201000", 106L, 2, null, 1, null, null, null, 5, null).encode());
        var item = new com.mftb.admin.entity.AdOrderItemTraffic();
        item.setOrderId(501L);
        item.setImpressions(1000);
        item.setConsumedImpressions(400);
        item.setUnitPrice(new BigDecimal("0.10"));
        item.setRefundFeePercent(5);
        item.setDeliveryStatus(1);
        when(orderMapper.selectOne(any())).thenReturn(order);
        when(trafficItemMapper.selectList(any())).thenReturn(List.of(item));
        FinAccount account = new FinAccount();
        account.setVirtualBalance(new BigDecimal("1000.00"));
        when(accountService.find(anyString(), anyString())).thenReturn(account);
        when(orderMapper.updateById(any(AdOrder.class))).thenReturn(1);

        service.refund(ORDER_NO);

        // 剩余 600 次 × 0.10 × (100-5)% = 57.00：手续费取明细成交快照，不读当前定价配置
        assertEquals(new BigDecimal("57.00"), capturedRefundTotal());
        verifyNoInteractions(hotPricingMapper, signboardPricingMapper);
        // 订单详情会按定价ID回填业务频道（纯展示），但永远不得按定价配置重算手续费
        verify(trafficPricingMapper, never()).selectById(any());
        verify(trafficPricingMapper, never()).selectOne(any());
    }
}
