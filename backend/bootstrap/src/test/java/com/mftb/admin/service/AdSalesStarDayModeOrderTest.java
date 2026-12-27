/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service;

import com.mftb.admin.dto.AdPricingStarVO;
import com.mftb.admin.dto.AdStarOrderRequest;
import com.mftb.admin.entity.AdAlgorithm;
import com.mftb.admin.entity.AdOrder;
import com.mftb.admin.entity.AdOrderItemStar;
import com.mftb.admin.entity.FinAccount;
import com.mftb.admin.entity.GroupbuyProduct;
import com.mftb.admin.mapper.AdAlgorithmMapper;
import com.mftb.admin.mapper.AdCellLockMapper;
import com.mftb.admin.mapper.AdOrderItemStarMapper;
import com.mftb.admin.mapper.AdOrderMapper;
import com.mftb.admin.service.impl.AdSalesStarServiceImpl;
import com.mftb.admin.util.BizSeqService;
import com.mftb.admin.util.OperatorResolver;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * 团购到店无敌星星「按天售卖」下单契约测试（2026-12 改造）。
 *
 * <p>前端把「一天×商圈」聚合成 mealSlot=fullDay 的单格提交，服务端必须在归一时展开成
 * 当日该商圈的 5 个真实餐段格（整天占位/明细/状态推导复用外卖已验证链路），
 * 且全天折扣按覆盖 5 段自动命中；梯度折扣是唯一例外——按「天数」而非展开后的格子数命中。
 * 同时钉住：外卖链路（真实餐段提交）不受展开影响。
 */
class AdSalesStarDayModeOrderTest {

    private static final String PRODUCT_PARAMS = """
            {"schemaVersion":1,"applicableBusinessTypes":[2],"targetType":2,"revision":1,
             "productRules":{"consistencyCheckInterval":5,"exposureStrategy":"roundRobin"}}
            """;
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

    private final LocalDate day1 = LocalDate.now().plusDays(1);
    private final LocalDate day2 = LocalDate.now().plusDays(2);

    private void stubAlgorithm(String params) {
        AdAlgorithm algorithm = new AdAlgorithm();
        algorithm.setId(108L);
        algorithm.setAlgoType(1);
        algorithm.setAlgoName("團購星星");
        algorithm.setBrand("flashBee");
        algorithm.setStatus(1);
        algorithm.setParams(params);
        when(algorithmMapper.selectById(anyLong())).thenReturn(algorithm);
    }

    /** 商圈1日单价100（格价20）；sellTimeSlots 配 ['fullDay'] 验证可售时段解析口径 */
    private void stubPricing(String slotDiscounts, String discountTiers) {
        AdPricingStarVO pricing = new AdPricingStarVO();
        pricing.setId(4L);
        pricing.setChannel(4);
        pricing.setPresaleDays(7);
        pricing.setRefundEnabled(1);
        pricing.setBlockMerchant(2);
        pricing.setSellTimeSlots("[\"fullDay\"]");
        pricing.setSlotDiscounts(slotDiscounts);
        pricing.setDiscountTiers(discountTiers);
        AdPricingStarVO.RegionPriceItem r1 = new AdPricingStarVO.RegionPriceItem();
        r1.setRegion(1);
        r1.setDailyPrice(new BigDecimal("100"));
        r1.setDailySalesLimit(5);
        pricing.setRegionPrices(List.of(r1));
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
        when(bizSeqService.next(any())).thenReturn("DD20261226001");
        when(orderSupport.resolveGroupName(anyString())).thenReturn("騰訊技術餐廳集團");
        when(orderMapper.insert(any(AdOrder.class))).thenAnswer(inv -> {
            inv.getArgument(0, AdOrder.class).setId(31L);
            return 1;
        });
        when(itemMapper.insert(any(AdOrderItemStar.class))).thenReturn(1);
        when(finWriteChainService.writeAdConsume(any(), any(), any(), any(), any(), any(),
                any(), any(), any(), any(), any(), any())).thenReturn("FD1");
    }

    private void catalogOf(String code, String name) {
        Map<String, GroupbuyProduct> map = new LinkedHashMap<>();
        GroupbuyProduct product = new GroupbuyProduct();
        product.setProductCode(code);
        product.setProductName(name);
        product.setGroupCode("JT000001");
        product.setBrand("flashBee");
        product.setEnabled(1);
        map.put(code, product);
        when(catalogService.requireOwned(anyString(), anyString(), anyList())).thenReturn(map);
    }

    private static AdStarOrderRequest.CellSelection cell(LocalDate date, int region, String slot) {
        AdStarOrderRequest.CellSelection cell = new AdStarOrderRequest.CellSelection();
        cell.setBizDate(date);
        cell.setRegion(region);
        cell.setMealSlot(slot);
        return cell;
    }

    private static AdStarOrderRequest.ItemSelection item(String pid, List<AdStarOrderRequest.CellSelection> cells) {
        AdStarOrderRequest.ItemSelection item = new AdStarOrderRequest.ItemSelection();
        item.setProductId(pid);
        item.setProductName("前端假名");
        item.setCells(cells);
        return item;
    }

    private AdStarOrderRequest productRequest(List<AdStarOrderRequest.ItemSelection> items) {
        AdStarOrderRequest request = new AdStarOrderRequest();
        request.setAlgoId(108L);
        request.setGroupCode("JT000001");
        request.setChannel(4);
        request.setItems(items);
        request.setCells(items.stream().flatMap(i -> i.getCells().stream()).toList());
        return request;
    }

    @Test
    void productFullDayCellExpandsIntoFiveRealSlotsAndTakesFullDayDiscount() {
        stubAlgorithm(PRODUCT_PARAMS);
        // 商圈1全天折扣 80（8折）；无梯度
        stubPricing("[{\"region\":1,\"fullDay\":80}]", null);
        catalogOf("GD9001", "目錄名A");
        stubHappyWrite();

        service.placeOrder(
                productRequest(List.of(item("GD9001", List.of(cell(day1, 1, "fullDay"))))));

        ArgumentCaptor<AdOrder> orderCaptor = ArgumentCaptor.forClass(AdOrder.class);
        verify(orderMapper).insert(orderCaptor.capture());
        AdOrder order = orderCaptor.getValue();
        assertEquals(5, order.getItemCount(), "一个整天格必须展开为当日 5 个真实餐段占位");
        assertEquals(new BigDecimal("100.00"), order.getOriginalAmount());
        // 5 段全覆盖 → containsAll(MEAL_SLOTS) → 自动命中商圈 fullDay 折扣 80%
        assertEquals(new BigDecimal("80.00"), order.getActualAmount());

        ArgumentCaptor<AdOrderItemStar> itemCaptor = ArgumentCaptor.forClass(AdOrderItemStar.class);
        verify(itemMapper, times(5)).insert(itemCaptor.capture());
        List<String> slots = itemCaptor.getAllValues().stream().map(AdOrderItemStar::getMealSlot).toList();
        assertEquals(List.of("breakfast", "lunch", "afternoon", "dinner", "supper"), slots);
        for (AdOrderItemStar row : itemCaptor.getAllValues()) {
            assertEquals(day1, row.getBizDate());
            assertEquals("GD9001", row.getProductId(), "展开后的每一段仍归属原商品");
            assertEquals(new BigDecimal("16.00"), row.getSalePrice(), "20 格价 × 80% 全天折扣");
        }
    }

    @Test
    void tierMatchesDayCountNotExpandedSlotCount() {
        stubAlgorithm(PRODUCT_PARAMS);
        // 梯度：≥2 天 90 折（阈值键沿用 minSlots 承载天数，与 APP 前端 parseDiscountTiers 同口径）
        stubPricing(null, "[{\"minSlots\":2,\"discount\":90}]");
        catalogOf("GD9001", "目錄名A");
        stubHappyWrite();

        // 2 个整天格：dayCount=2 命中 90 折；若误按展开后格子数(10)同样命中，靠下一例的反向断言钉死口径
        AdOrder twoDays = captureOrder(productRequest(List.of(
                item("GD9001", List.of(cell(day1, 1, "fullDay"), cell(day2, 1, "fullDay"))))));
        assertEquals(10, twoDays.getItemCount());
        assertEquals(new BigDecimal("200.00"), twoDays.getOriginalAmount());
        assertEquals(new BigDecimal("180.00"), twoDays.getActualAmount(), "按天数 2≥2 命中梯度 90 折");
    }

    @Test
    void singleFullDayCellDoesNotTriggerTierOfTwoDays() {
        stubAlgorithm(PRODUCT_PARAMS);
        stubPricing(null, "[{\"minSlots\":2,\"discount\":90}]");
        catalogOf("GD9001", "目錄名A");
        stubHappyWrite();

        // 1 个整天格展开后 5 段：若按格子数匹配会 5≥2 误命中 90 折；按天数必须 1<2 不命中
        AdOrder oneDay = captureOrder(productRequest(List.of(
                item("GD9001", List.of(cell(day1, 1, "fullDay"))))));
        assertEquals(5, oneDay.getItemCount());
        assertEquals(new BigDecimal("100.00"), oneDay.getActualAmount(), "1 天 < 阈值 2 天，不得命中梯度");
    }

    @Test
    void storeModeFullDayExpandsWithoutProductFields() {
        stubAlgorithm(STORE_PARAMS);
        stubPricing(null, null);
        stubHappyWrite();

        AdStarOrderRequest request = new AdStarOrderRequest();
        request.setAlgoId(108L);
        request.setGroupCode("JT000001");
        request.setStoreCode("MD000009");
        request.setChannel(4);
        request.setCells(List.of(cell(day1, 1, "fullDay")));

        service.placeOrder(request);

        ArgumentCaptor<AdOrder> orderCaptor = ArgumentCaptor.forClass(AdOrder.class);
        verify(orderMapper).insert(orderCaptor.capture());
        assertEquals(1, orderCaptor.getValue().getTargetType());
        assertEquals(5, orderCaptor.getValue().getItemCount());

        ArgumentCaptor<AdOrderItemStar> itemCaptor = ArgumentCaptor.forClass(AdOrderItemStar.class);
        verify(itemMapper, times(5)).insert(itemCaptor.capture());
        for (AdOrderItemStar row : itemCaptor.getAllValues()) {
            assertNull(row.getProductId(), "门店订单明细不带商品字段");
        }
    }

    @Test
    void realSlotRequestsAreUntouchedByIdentityExpansion() {
        stubAlgorithm(PRODUCT_PARAMS);
        stubPricing(null, "[{\"minSlots\":2,\"discount\":90}]");
        catalogOf("GD9001", "目錄名A");
        stubHappyWrite();

        // 外卖式真实餐段提交（非 fullDay）：展开恒等映射，梯度仍按格子数 2≥2 命中
        AdOrder order = captureOrder(productRequest(List.of(
                item("GD9001", List.of(cell(day1, 1, "breakfast"), cell(day1, 1, "lunch"))))));
        assertEquals(2, order.getItemCount());
        assertEquals(new BigDecimal("40.00"), order.getOriginalAmount());
        assertEquals(new BigDecimal("36.00"), order.getActualAmount());
    }

    private AdOrder captureOrder(AdStarOrderRequest request) {
        service.placeOrder(request);
        ArgumentCaptor<AdOrder> captor = ArgumentCaptor.forClass(AdOrder.class);
        verify(orderMapper).insert(captor.capture());
        return captor.getValue();
    }
}
