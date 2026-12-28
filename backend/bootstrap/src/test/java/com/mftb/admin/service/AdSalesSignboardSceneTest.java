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
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.dto.AdPricingSignboardVO;
import com.mftb.admin.dto.AdSignboardInventoryVO;
import com.mftb.admin.dto.AdSignboardOrderRequest;
import com.mftb.admin.entity.AdAlgorithm;
import com.mftb.admin.entity.AdOrder;
import com.mftb.admin.entity.AdOrderItemSignboard;
import com.mftb.admin.entity.BizStore;
import com.mftb.admin.entity.BizStoreDataConfig;
import com.mftb.admin.mapper.AdAlgorithmMapper;
import com.mftb.admin.mapper.AdOrderItemSignboardMapper;
import com.mftb.admin.mapper.AdOrderMapper;
import com.mftb.admin.mapper.BizStoreDataConfigMapper;
import com.mftb.admin.mapper.BizStoreMapper;
import com.mftb.admin.service.impl.AdSalesSignboardServiceImpl;
import com.mftb.admin.util.BizSeqService;
import com.mftb.admin.util.OperatorResolver;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.apache.ibatis.builder.MapperBuilderAssistant;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class AdSalesSignboardSceneTest {

    private final AdOrderMapper orderMapper = mock(AdOrderMapper.class);
    private final AdOrderItemSignboardMapper itemMapper = mock(AdOrderItemSignboardMapper.class);
    private final AdAlgorithmMapper algorithmMapper = mock(AdAlgorithmMapper.class);
    private final BizStoreMapper storeMapper = mock(BizStoreMapper.class);
    private final BizStoreDataConfigMapper dataConfigMapper = mock(BizStoreDataConfigMapper.class);
    private final AdPricingSignboardService pricingService = mock(AdPricingSignboardService.class);
    private final AdOrderSupport orderSupport = mock(AdOrderSupport.class);
    private final StoreDataConfigService storeDataConfigService = mock(StoreDataConfigService.class);
    private final AdSalesSignboardServiceImpl service = new AdSalesSignboardServiceImpl(
            orderMapper, itemMapper, algorithmMapper, storeMapper, dataConfigMapper,
            pricingService, orderSupport, storeDataConfigService,
            mock(BizSeqService.class), mock(OperatorResolver.class));

    private BizStore currentStore;

    @BeforeEach
    void setUp() {
        MapperBuilderAssistant assistant = new MapperBuilderAssistant(new MybatisConfiguration(), "");
        TableInfoHelper.initTableInfo(assistant, AdOrder.class);
        TableInfoHelper.initTableInfo(assistant, AdOrderItemSignboard.class);
        currentStore = store(1L, "S1", "hotpot", 1);
        BizStore sameCategory = store(2L, "S2", "hotpot", 1);
        BizStore otherCategory = store(3L, "S3", "noodles", 1);

        when(storeMapper.selectOne(any())).thenReturn(currentStore);
        when(storeMapper.selectList(null)).thenReturn(List.of(currentStore, sameCategory, otherCategory));
        when(dataConfigMapper.selectOne(any())).thenReturn(config(1L, 100));
        when(dataConfigMapper.selectList(null)).thenReturn(List.of(
                config(1L, 100), config(2L, 50), config(3L, 200)));
        when(orderSupport.findStore("S1")).thenReturn(currentStore);

        AdAlgorithm algorithm = new AdAlgorithm();
        algorithm.setId(10L);
        algorithm.setAlgoType(13);
        algorithm.setParams("""
                {
                  "signboardItems": [
                    {
                      "labelType": "hot",
                      "enabled": true,
                      "scenarios": {
                        "allMacau": {"enabled": true, "conditions": [%s]},
                        "allMacauCategory": {"enabled": true, "conditions": [%s]},
                        "district": {"enabled": true, "conditions": [%s]},
                        "districtCategory": {"enabled": true, "conditions": [%s]}
                      }
                    }
                  ]
                }
                """.formatted(
                        condition("allMerchants"), condition("macauCategoryMerchants"),
                        condition("districtMerchants"), condition("districtCategoryMerchants")));
        when(algorithmMapper.selectById(10L)).thenReturn(algorithm);

        AdPricingSignboardVO pricing = new AdPricingSignboardVO();
        pricing.setId(99L);
        pricing.setPricingNo("DJZP0099");
        pricing.setAlgoId(10L);
        pricing.setAlgoName("金字招牌");
        pricing.setBrand("flashBee");
        pricing.setChannel(2);
        pricing.setPresaleDays(7);
        pricing.setRefundEnabled(1);
        pricing.setStatus(1);
        pricing.setSignboardItems(List.of(
                label("all_macau"), label("all_macau_category"),
                label("district"), label("district_category")));
        when(pricingService.detail(99L)).thenReturn(pricing);
    }

    @Test
    void inventoryEvaluatesFourIndependentScenarioGroups() {
        AdSignboardInventoryVO inventory = service.inventory(10L, "S1", "G1", 2, 99L);
        Map<String, Boolean> qualifiedByScenario = inventory.getLabels().stream()
                .collect(Collectors.toMap(AdSignboardInventoryVO.LabelPrice::getScenario,
                        AdSignboardInventoryVO.LabelPrice::getQualified));

        assertEquals(4, qualifiedByScenario.size());
        assertFalse(qualifiedByScenario.get("all_macau"), "全澳组包含高订单的其它品类门店，当前门店应不达标");
        assertTrue(qualifiedByScenario.get("all_macau_category"), "全澳同品类组当前门店应达标");
        assertFalse(qualifiedByScenario.get("district"), "商圈组包含高订单的其它品类门店，当前门店应不达标");
        assertTrue(qualifiedByScenario.get("district_category"), "商圈同品类组当前门店应达标");
    }

    @Test
    void legacyMixedScopeConfigurationSplitsIntoCategoryScenario() {
        AdAlgorithm legacy = new AdAlgorithm();
        legacy.setId(10L);
        legacy.setAlgoType(13);
        legacy.setParams("""
                {
                  "signboardItems": [
                    {
                      "labelType": "hot",
                      "enabled": true,
                      "scenarios": {
                        "allMacau": {"enabled": true, "conditions": [%s, %s]}
                      }
                    }
                  ]
                }
                """.formatted(condition("allMerchants"), condition("macauCategoryMerchants")));
        when(algorithmMapper.selectById(10L)).thenReturn(legacy);

        AdSignboardInventoryVO inventory = service.inventory(10L, "S1", "G1", 2, 99L);
        Map<String, Boolean> qualifiedByScenario = inventory.getLabels().stream()
                .collect(Collectors.toMap(AdSignboardInventoryVO.LabelPrice::getScenario,
                        AdSignboardInventoryVO.LabelPrice::getQualified));

        assertFalse(qualifiedByScenario.get("all_macau"));
        assertTrue(qualifiedByScenario.get("all_macau_category"));
    }

    @Test
    void legacyNullComparisonPricingFallsBackToAllMacau() {
        AdPricingSignboardVO pricing = new AdPricingSignboardVO();
        pricing.setId(99L);
        pricing.setPricingNo("DJZP0099");
        pricing.setAlgoId(10L);
        pricing.setAlgoName("金字招牌");
        pricing.setBrand("flashBee");
        pricing.setChannel(2);
        pricing.setPresaleDays(7);
        pricing.setRefundEnabled(1);
        pricing.setStatus(1);
        pricing.setSignboardItems(List.of(label(null)));
        AdAlgorithm legacyAlgo = new AdAlgorithm();
        legacyAlgo.setId(10L);
        legacyAlgo.setAlgoType(13);
        legacyAlgo.setParams("""
                {
                  "signboardItems": [
                    {
                      "labelType": "hot",
                      "enabled": true,
                      "scenarios": {
                        "allMacau": {"enabled": true, "conditions": [
                          {"qualificationMetric":"monthlyOrders","qualificationScope":"allMerchants","qualificationComparison":"ranking","qualificationValue":2,"nextOperator":"and"}
                        ]}
                      }
                    }
                  ]
                }
                """);
        when(algorithmMapper.selectById(10L)).thenReturn(legacyAlgo);
        when(pricingService.detail(99L)).thenReturn(pricing);
        when(orderSupport.calcGiftDeduction(anyString(), anyInt(), any(), anyInt(), anyInt(), any())).thenReturn(BigDecimal.ZERO);

        AdSignboardInventoryVO inventory = service.inventory(10L, "S1", "G1", 2, 99L);
        assertEquals("all_macau", inventory.getLabels().get(0).getScenario());

        AdSignboardOrderRequest request = new AdSignboardOrderRequest();
        request.setAlgoId(10L);
        request.setPricingId(99L);
        request.setGroupCode("G1");
        request.setStoreCode("S1");
        request.setChannel(2);
        request.setCells(List.of(cell(LocalDate.now().plusDays(1), null)));

        var quote = service.quote(request);
        assertEquals(new BigDecimal("100.00"), quote.actualAmount());
    }

    @Test
    void orderRejectsTwoScenariosForSameLabel() {
        AdSignboardOrderRequest request = new AdSignboardOrderRequest();
        request.setAlgoId(10L);
        request.setPricingId(99L);
        request.setGroupCode("G1");
        request.setStoreCode("S1");
        request.setChannel(2);
        request.setCells(List.of(
                cell(LocalDate.now().plusDays(1), "all_macau_category"),
                cell(LocalDate.now().plusDays(2), "district_category")));

        BusinessException error = assertThrows(BusinessException.class, () -> service.quote(request));
        assertTrue(error.getMessage().contains("一次購買僅可選擇一種展示場景"));
    }

    @Test
    void orderRejectsHistoricalPurchaseOfSameLabelOnAnotherScenarioSameDate() {
        LocalDate date = LocalDate.now().plusDays(1);
        AdOrder existingOrder = new AdOrder();
        existingOrder.setId(1L);
        when(orderMapper.selectList(any())).thenReturn(List.of(existingOrder));

        AdOrderItemSignboard existingItem = new AdOrderItemSignboard();
        existingItem.setOrderId(1L);
        existingItem.setBizDate(date);
        existingItem.setLabelType("hot");
        existingItem.setScenario("all_macau");
        existingItem.setDeliveryStatus(1);
        when(itemMapper.selectList(any())).thenReturn(List.of(existingItem));

        AdSignboardOrderRequest request = new AdSignboardOrderRequest();
        request.setAlgoId(10L);
        request.setPricingId(99L);
        request.setGroupCode("G1");
        request.setStoreCode("S1");
        request.setChannel(2);
        request.setCells(List.of(cell(date, "district_category")));

        BusinessException error = assertThrows(BusinessException.class, () -> service.quote(request));
        assertTrue(error.getMessage().contains("同一天同一標籤只能展示一種場景"));
    }

    private static String condition(String scope) {
        return """
                {"qualificationMetric":"monthlyOrders","qualificationScope":"%s","qualificationComparison":"ranking","qualificationValue":1,"nextOperator":"and"}
                """.formatted(scope);
    }

    private static AdPricingSignboardVO.LabelPriceItem label(String scenario) {
        AdPricingSignboardVO.LabelPriceItem label = new AdPricingSignboardVO.LabelPriceItem();
        label.setLabelType("hot");
        label.setScenario(scenario);
        label.setEnabled(true);
        label.setPrice(new BigDecimal("100.00"));
        return label;
    }

    private static AdSignboardOrderRequest.CellSelection cell(LocalDate date, String scenario) {
        AdSignboardOrderRequest.CellSelection cell = new AdSignboardOrderRequest.CellSelection();
        cell.setBizDate(date);
        cell.setLabelType("hot");
        cell.setScenario(scenario);
        return cell;
    }

    private static BizStore store(long id, String code, String category, int region) {
        BizStore store = new BizStore();
        store.setId(id);
        store.setStoreCode(code);
        store.setStoreName(code);
        store.setBrand("flashBee");
        store.setBizChannel("2");
        store.setCategory(category);
        store.setRegion(region);
        return store;
    }

    private static BizStoreDataConfig config(long storeId, int orders) {
        BizStoreDataConfig config = new BizStoreDataConfig();
        config.setStoreId(storeId);
        config.setMonthlyOrders(orders);
        return config;
    }
}
