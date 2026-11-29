/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service;

import com.mftb.admin.common.BusinessException;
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
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/**
 * 商品无敌星星多商品批量下单（items 子行）契约测试。
 *
 * <p>钉住服务端边界：商品归属由目录表裁决（不信任前端）、一格一商品跨行互斥、
 * items 与顶层商品字段二选一、门店算法禁带商品、名称快照以目录覆盖；
 * 全天折扣按「商品×商圈×日」判定（D3），多商品订单主表商品列置空并记子行数（D2）。
 */
class AdSalesStarMultiProductOrderTest {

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

    private final LocalDate future = LocalDate.now().plusDays(1);

    private void stubAlgorithm(String params) {
        AdAlgorithm algorithm = new AdAlgorithm();
        algorithm.setId(101L);
        algorithm.setAlgoType(1);
        algorithm.setAlgoName("團購星星商品");
        algorithm.setBrand("flashBee");
        algorithm.setStatus(1);
        algorithm.setParams(params);
        when(algorithmMapper.selectById(anyLong())).thenReturn(algorithm);
    }

    /** 商圈1日单价100（格价20）、商圈2日单价50（格价10）；默认无时段/梯度折扣 */
    private AdPricingStarVO stubPricing(String slotDiscounts, String discountTiers) {
        AdPricingStarVO pricing = new AdPricingStarVO();
        pricing.setChannel(4);
        pricing.setPresaleDays(7);
        pricing.setRefundEnabled(1);
        pricing.setBlockMerchant(2);
        pricing.setSellTimeSlots(null);
        pricing.setSlotDiscounts(slotDiscounts);
        pricing.setDiscountTiers(discountTiers);
        AdPricingStarVO.RegionPriceItem r1 = new AdPricingStarVO.RegionPriceItem();
        r1.setRegion(1);
        r1.setDailyPrice(new BigDecimal("100"));
        r1.setDailySalesLimit(5);
        AdPricingStarVO.RegionPriceItem r2 = new AdPricingStarVO.RegionPriceItem();
        r2.setRegion(2);
        r2.setDailyPrice(new BigDecimal("50"));
        r2.setDailySalesLimit(5);
        pricing.setRegionPrices(List.of(r1, r2));
        when(pricingService.activeByAlgoAndChannel(anyLong(), any())).thenReturn(pricing);
        return pricing;
    }

    private void stubHappyWrite() {
        when(orderMapper.selectList(any())).thenReturn(List.of());
        when(itemMapper.selectList(any())).thenReturn(List.of());
        when(itemMapper.selectCount(any())).thenReturn(0L);
        when(lockMapper.selectList(any())).thenReturn(List.of());
        FinAccount account = new FinAccount();
        account.setVirtualBalance(new BigDecimal("100000"));
        when(accountService.requireUsable(anyString(), anyString())).thenReturn(account);
        when(bizSeqService.next(any())).thenReturn("DD20261129001");
        when(orderSupport.resolveGroupName(anyString())).thenReturn("閃蜂餐飲集團");
        when(orderMapper.insert(any(AdOrder.class))).thenAnswer(inv -> {
            inv.getArgument(0, AdOrder.class).setId(9L);
            return 1;
        });
        when(itemMapper.insert(any(AdOrderItemStar.class))).thenReturn(1);
        when(finWriteChainService.writeAdConsume(any(), any(), any(), any(), any(), any(),
                any(), any(), any(), any(), any(), any())).thenReturn("FD1");
    }

    private Map<String, GroupbuyProduct> catalogOf(String... codeNames) {
        Map<String, GroupbuyProduct> map = new LinkedHashMap<>();
        for (String pair : codeNames) {
            String[] parts = pair.split("\\|");
            GroupbuyProduct product = new GroupbuyProduct();
            product.setProductCode(parts[0]);
            product.setProductName(parts[1]);
            product.setGroupCode("GRP0001");
            product.setBrand("flashBee");
            product.setEnabled(1);
            map.put(parts[0], product);
        }
        when(catalogService.requireOwned(anyString(), anyString(), anyList())).thenReturn(map);
        return map;
    }

    private static AdStarOrderRequest.CellSelection cell(LocalDate date, int region, String slot) {
        AdStarOrderRequest.CellSelection cell = new AdStarOrderRequest.CellSelection();
        cell.setBizDate(date);
        cell.setRegion(region);
        cell.setMealSlot(slot);
        return cell;
    }

    private static AdStarOrderRequest.ItemSelection item(String pid, String pname, List<AdStarOrderRequest.CellSelection> cells) {
        AdStarOrderRequest.ItemSelection item = new AdStarOrderRequest.ItemSelection();
        item.setProductId(pid);
        item.setProductName(pname);
        item.setCells(cells);
        return item;
    }

    private AdStarOrderRequest multiRequest() {
        AdStarOrderRequest request = new AdStarOrderRequest();
        request.setAlgoId(101L);
        request.setGroupCode("GRP0001");
        request.setChannel(4);
        List<AdStarOrderRequest.ItemSelection> items = List.of(
                item("GD9001", "前端假名A", List.of(cell(future, 1, "breakfast"), cell(future, 1, "lunch"))),
                item("GD9002", "前端假名B", List.of(cell(future, 1, "dinner"))));
        request.setItems(items);
        request.setCells(items.stream().flatMap(i -> i.getCells().stream()).toList());
        return request;
    }

    @Test
    void multiProductOrderWritesItemLevelProductAndMasterCount() {
        stubAlgorithm(PRODUCT_PARAMS);
        stubPricing(null, null);
        catalogOf("GD9001|目錄名A", "GD9002|目錄名B");
        stubHappyWrite();

        service.placeOrder(multiRequest());

        ArgumentCaptor<AdOrder> orderCaptor = ArgumentCaptor.forClass(AdOrder.class);
        org.mockito.Mockito.verify(orderMapper).insert(orderCaptor.capture());
        AdOrder order = orderCaptor.getValue();
        assertEquals(2, order.getTargetType());
        assertNull(order.getProductId(), "多商品订单主表商品列必须置空，归属下沉明细");
        assertEquals(2, order.getProductCount());
        assertEquals(3, order.getItemCount());
        assertEquals(new BigDecimal("60.00"), order.getOriginalAmount());

        ArgumentCaptor<AdOrderItemStar> itemCaptor = ArgumentCaptor.forClass(AdOrderItemStar.class);
        org.mockito.Mockito.verify(itemMapper, org.mockito.Mockito.times(3)).insert(itemCaptor.capture());
        List<AdOrderItemStar> rows = itemCaptor.getAllValues();
        assertEquals(List.of("GD9001", "GD9001", "GD9002"), rows.stream().map(AdOrderItemStar::getProductId).toList());
        assertEquals("目錄名A", rows.get(0).getProductName(), "名称快照必须以目录表覆盖，不信任前端");
    }

    @Test
    void crossItemSameCellIsRejectedBecauseOneCellOneProduct() {
        stubAlgorithm(PRODUCT_PARAMS);
        stubPricing(null, null);
        catalogOf("GD9001|目錄名A", "GD9002|目錄名B");
        AdStarOrderRequest request = multiRequest();
        request.getItems().get(1).setCells(List.of(cell(future, 1, "breakfast")));
        request.setCells(List.of(cell(future, 1, "breakfast"), cell(future, 1, "lunch"), cell(future, 1, "breakfast")));

        BusinessException error = assertThrows(BusinessException.class, () -> service.placeOrder(request));
        assertTrue(error.getMessage().contains("同一格子"), error.getMessage());
    }

    @Test
    void duplicateProductRowsAndItemsWithTopLevelProductAreRejected() {
        stubAlgorithm(PRODUCT_PARAMS);
        stubPricing(null, null);
        catalogOf("GD9001|目錄名A");
        AdStarOrderRequest dup = multiRequest();
        dup.setItems(List.of(
                item("GD9001", "A", List.of(cell(future, 1, "breakfast"))),
                item("GD9001", "A2", List.of(cell(future, 1, "lunch")))));
        dup.setCells(List.of(cell(future, 1, "breakfast"), cell(future, 1, "lunch")));
        assertTrue(assertThrows(BusinessException.class, () -> service.placeOrder(dup)).getMessage().contains("重複商品子行"));

        AdStarOrderRequest mixed = multiRequest();
        mixed.setProductId("GD9001");
        assertTrue(assertThrows(BusinessException.class, () -> service.placeOrder(mixed)).getMessage().contains("二選一"));
    }

    @Test
    void storeAlgorithmRejectsItemsAndProductIdentifier() {
        stubAlgorithm(STORE_PARAMS);
        stubPricing(null, null);
        AdStarOrderRequest request = multiRequest();
        assertTrue(assertThrows(BusinessException.class, () -> service.placeOrder(request)).getMessage().contains("僅商品算法"));

        AdStarOrderRequest legacyProduct = new AdStarOrderRequest();
        legacyProduct.setAlgoId(101L);
        legacyProduct.setGroupCode("GRP0001");
        legacyProduct.setChannel(4);
        legacyProduct.setProductId("GD9001");
        legacyProduct.setCells(List.of(cell(future, 1, "breakfast")));
        assertTrue(assertThrows(BusinessException.class, () -> service.placeOrder(legacyProduct)).getMessage().contains("僅商品算法"));
    }

    @Test
    void ownershipFailurePropagatesAsBusinessError() {
        stubAlgorithm(PRODUCT_PARAMS);
        stubPricing(null, null);
        when(catalogService.requireOwned(anyString(), anyString(), anyList()))
                .thenThrow(new BusinessException(422, "商品不屬於所選集團/品牌: GD9001"));
        assertTrue(assertThrows(BusinessException.class, () -> service.placeOrder(multiRequest()))
                .getMessage().contains("不屬於"));
    }

    @Test
    void legacySingleProductRequestStillWritesMasterSnapshot() {
        stubAlgorithm(PRODUCT_PARAMS);
        stubPricing(null, null);
        catalogOf("GD9001|目錄名A");
        stubHappyWrite();
        AdStarOrderRequest request = new AdStarOrderRequest();
        request.setAlgoId(101L);
        request.setGroupCode("GRP0001");
        request.setChannel(4);
        request.setProductId("GD9001");
        request.setProductName("前端假名A");
        request.setCells(List.of(cell(future, 1, "breakfast"), cell(future, 1, "lunch")));

        service.placeOrder(request);

        ArgumentCaptor<AdOrder> orderCaptor = ArgumentCaptor.forClass(AdOrder.class);
        org.mockito.Mockito.verify(orderMapper).insert(orderCaptor.capture());
        assertEquals("GD9001", orderCaptor.getValue().getProductId(), "单商品订单保持主表商品快照兼容存量列表/筛选");
        assertNull(orderCaptor.getValue().getProductCount());
        assertEquals("目錄名A", orderCaptor.getValue().getProductName());
    }

    @Test
    void fullDayDiscountIsScopedPerProductRegionAndDate() {
        stubAlgorithm(PRODUCT_PARAMS);
        // 商圈1全天折扣 80（8折）；梯度：≥3 格 95 折
        stubPricing("[{\"region\":1,\"fullDay\":80}]", "[{\"minSlots\":3,\"discount\":95}]");
        catalogOf("GD9001|目錄名A", "GD9002|目錄名B");
        stubHappyWrite();

        AdStarOrderRequest request = new AdStarOrderRequest();
        request.setAlgoId(101L);
        request.setGroupCode("GRP0001");
        request.setChannel(4);
        // A 占满商圈1全部 5 段（格价 20 → 全天 8 折）；B 商圈2 仅晚餐（格价 10，不享商圈1全天折扣）
        List<AdStarOrderRequest.ItemSelection> items = List.of(
                item("GD9001", "A", List.of(
                        cell(future, 1, "breakfast"), cell(future, 1, "lunch"), cell(future, 1, "afternoon"),
                        cell(future, 1, "dinner"), cell(future, 1, "supper"))),
                item("GD9002", "B", List.of(cell(future, 2, "dinner"))));
        request.setItems(items);
        request.setCells(items.stream().flatMap(i -> i.getCells().stream()).toList());

        service.placeOrder(request);

        ArgumentCaptor<AdOrder> orderCaptor = ArgumentCaptor.forClass(AdOrder.class);
        org.mockito.Mockito.verify(orderMapper).insert(orderCaptor.capture());
        AdOrder order = orderCaptor.getValue();
        // 原价 5×20+10=110；时段折扣后 80+10=90；梯度 6 格 ≥3 → 95 折 → 85.50
        assertEquals(new BigDecimal("110.00"), order.getOriginalAmount());
        assertEquals(new BigDecimal("85.50"), order.getActualAmount());
        assertEquals(new BigDecimal("24.50"), order.getDiscountAmount());
    }
}
