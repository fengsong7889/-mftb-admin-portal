/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service;

import com.mftb.admin.common.BusinessException;
import com.mftb.admin.dto.AdPricingStarRequest;
import com.mftb.admin.entity.AdAlgorithm;
import com.mftb.admin.entity.AdPricingStar;
import com.mftb.admin.mapper.AdAlgorithmMapper;
import com.mftb.admin.mapper.AdPricingStarMapper;
import com.mftb.admin.mapper.AdPricingStarRegionMapper;
import com.mftb.admin.service.impl.AdPricingStarServiceImpl;
import com.mftb.admin.service.support.AdSalesLifecycleGuard;
import com.mftb.admin.util.BizSeqService;
import com.mftb.admin.util.OperatorResolver;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/**
 * 商品无敌星星定价的屏蔽主体校验。
 *
 * <p>商品推广的订单归属「集团＋商品」且购买链路不选门店（只送 groupCode+productId），
 * 而销售端屏蔽校验是「名单里的 storeCode 命中订单门店 或 groupCode 命中订单集团」。
 * 两者合起来意味着：商品维度配一份门店名单是<b>静默失效</b>的配置——开关看起来开着，谁都拦不住。
 * 前端把该行改成「屏蔽集团」只是 UX，本测试钉住服务端才是边界。
 */
class AdPricingStarProductBlockTest {

    /** 商品星星算法协议 v1（推广对象=商品，适用范围=团购到店） */
    private static final String PRODUCT_PARAMS = """
            {"schemaVersion":1,"applicableBusinessTypes":[2],"targetType":2,"revision":1,
             "productRules":{"consistencyCheckInterval":5,"exposureStrategy":"roundRobin"}}
            """;
    /** 门店星星算法协议 v1 */
    private static final String STORE_PARAMS = """
            {"schemaVersion":1,"applicableBusinessTypes":[2],"targetType":1,"revision":1,
             "storeRules":{"consistencyCheckInterval":5,"merchantExposureStrategy":"random",
                           "statusOpen":true,"statusRest":false,"statusOverwhelmed":false,"statusClosed":false}}
            """;

    private final AdPricingStarMapper pricingMapper = mock(AdPricingStarMapper.class);
    private final AdAlgorithmMapper algorithmMapper = mock(AdAlgorithmMapper.class);
    /**
     * 守卫用真实实现 + 被测服务已有的 mapper 桩，而不是整块 mock：
     * 新选/换绑仍要过算法可用性与类型裁决，mock 掉守卫就等于把新边界从测试里掉。
     */
    private final AdSalesLifecycleGuard lifecycleGuard = new AdSalesLifecycleGuard(algorithmMapper);
    private final AdPricingStarServiceImpl service = new AdPricingStarServiceImpl(
            pricingMapper, mock(OperatorResolver.class), mock(AdPricingStarRegionMapper.class),
            algorithmMapper, mock(BizSeqService.class), lifecycleGuard);

    AdPricingStarProductBlockTest() {
        when(pricingMapper.selectCount(any())).thenReturn(0L);
        when(pricingMapper.insert(any(AdPricingStar.class))).thenReturn(1);
        // create 模板末尾会按 ID 回读详情，回读必须拿到实体才不会抛「計價配置不存在」
        when(pricingMapper.selectById(any())).thenReturn(new AdPricingStar());
        when(algorithmMapper.selectById(anyLong())).thenReturn(null);
    }

    private void stubAlgorithm(String params) {
        AdAlgorithm algorithm = new AdAlgorithm();
        algorithm.setId(101L);
        algorithm.setAlgoType(1);
        algorithm.setAlgoName("團購星星");
        algorithm.setChannel(4);
        // 定价保存后可售状态默认启用，守卫要求绑定算法也处于启用中；不置这个字段会先被生命周期守卫拦下
        algorithm.setStatus(1);
        algorithm.setParams(params);
        when(algorithmMapper.selectById(anyLong())).thenReturn(algorithm);
        // 守卫读的是"含逻辑删除"快照视图，两个入口都要桩到
        when(algorithmMapper.selectByIdIncludeDeleted(anyLong())).thenReturn(algorithm);
    }

    /** 团购到店频道的商品星星定价请求，名单只有一条给定形状的记录 */
    private static AdPricingStarRequest productRequest(List<Map<String, Object>> blockList) {
        AdPricingStarRequest request = new AdPricingStarRequest();
        request.setAlgoId(101L);
        request.setChannel(4);
        request.setBrand("flashBee");
        request.setPresaleDays(7);
        request.setBlockMerchant(1);
        request.setBlockList(blockList);
        request.setSellTimeSlots(List.of("fullDay"));
        return request;
    }

    @Test
    void productPricingRejectsStoreKeyedBlockListBecauseItCanNeverMatch() {
        stubAlgorithm(PRODUCT_PARAMS);
        List<Map<String, Object>> blockList = List.of(
                Map.of("storeCode", "MD0001", "storeName", "門店A", "groupCode", "JT0001", "groupName", "集團A"));

        BusinessException error = assertThrows(BusinessException.class,
                () -> service.create(productRequest(blockList)));

        assertEquals(422, error.getCode());
        assertTrue(error.getMessage().contains("不支持門店"), "报错要点明主体错了，而不是泛泛的格式无效");
    }

    @Test
    void productPricingRejectsBlockEntryWithoutGroupCode() {
        stubAlgorithm(PRODUCT_PARAMS);
        BusinessException error = assertThrows(BusinessException.class,
                () -> service.create(productRequest(List.of(Map.of("groupName", "集團A")))));
        assertEquals(422, error.getCode());
    }

    @Test
    void productPricingAcceptsGroupOnlyBlockListAndSnapshotsTargetType() {
        stubAlgorithm(PRODUCT_PARAMS);
        AdPricingStarRequest request = productRequest(List.of(Map.of("groupCode", "JT0001", "groupName", "集團A")));
        // 商品维度已开放分时段售卖：可售时段/梯度折扣/餐段折扣与门店同口径落库，不再强制全天
        request.setSellTimeSlots(List.of("breakfast", "dinner"));
        request.setDiscountTiers(List.of(Map.of("minSlots", 3, "discount", 95)));
        AdPricingStarRequest.RegionSlotDiscount discount = new AdPricingStarRequest.RegionSlotDiscount();
        discount.setRegion(1);
        discount.setBreakfast(90);
        request.setSlotDiscounts(List.of(discount));
        service.create(request);

        ArgumentCaptor<AdPricingStar> saved = ArgumentCaptor.forClass(AdPricingStar.class);
        org.mockito.Mockito.verify(pricingMapper).insert(saved.capture());
        assertEquals(2, saved.getValue().getTargetType());
        assertTrue(saved.getValue().getBlockList().contains("JT0001"));
        // 商品维度名单不得被塞进门店键
        assertTrue(!saved.getValue().getBlockList().contains("storeCode"));
        // 餐段配置原样落库，不得被改写成 fullDay；不在可售时段内的折扣字段被清理
        assertTrue(saved.getValue().getSellTimeSlots().contains("breakfast"));
        assertTrue(!saved.getValue().getSellTimeSlots().contains("fullDay"));
        assertTrue(saved.getValue().getDiscountTiers().contains("minSlots"));
        assertTrue(saved.getValue().getSlotDiscounts().contains("breakfast"));
    }

    @Test
    void productPricingStillAcceptsAllDaySellSlots() {
        stubAlgorithm(PRODUCT_PARAMS);
        // fullDay 仍是合法配置（全部餐段可售），存量全天口径不拒绝
        service.create(productRequest(List.of(Map.of("groupCode", "JT0001", "groupName", "集團A"))));

        ArgumentCaptor<AdPricingStar> saved = ArgumentCaptor.forClass(AdPricingStar.class);
        org.mockito.Mockito.verify(pricingMapper).insert(saved.capture());
        assertTrue(saved.getValue().getSellTimeSlots().contains("fullDay"));
    }

    @Test
    void productPricingRejectsUnknownSellSlotIdentifier() {
        stubAlgorithm(PRODUCT_PARAMS);
        AdPricingStarRequest request = productRequest(null);
        request.setBlockMerchant(2);
        request.setSellTimeSlots(List.of("brunch"));

        BusinessException error = assertThrows(BusinessException.class, () -> service.create(request));
        assertEquals(422, error.getCode());
    }

    @Test
    void storePricingStillAcceptsStoreKeyedBlockList() {
        stubAlgorithm(STORE_PARAMS);
        List<Map<String, Object>> blockList = List.of(
                Map.of("storeCode", "MD0001", "storeName", "門店A", "groupCode", "JT0001", "groupName", "集團A"));

        assertDoesNotThrow(() -> service.create(productRequest(blockList)));

        ArgumentCaptor<AdPricingStar> saved = ArgumentCaptor.forClass(AdPricingStar.class);
        org.mockito.Mockito.verify(pricingMapper).insert(saved.capture());
        assertEquals(1, saved.getValue().getTargetType());
        assertTrue(saved.getValue().getBlockList().contains("MD0001"), "门店维度按门店屏蔽仍然有效，不得一起收紧");
    }

    @Test
    void disabledBlockSwitchWithNullListStaysValidForProduct() {
        stubAlgorithm(PRODUCT_PARAMS);
        AdPricingStarRequest request = productRequest(null);
        request.setBlockMerchant(2);
        // 名单为空/未传时不追加键形状校验：允许「先关着，之后再补名单」的既有配置节奏
        assertDoesNotThrow(() -> service.create(request));
        verifyNoBlockRows();
    }

    private void verifyNoBlockRows() {
        // 屏蔽关闭时名单落 null，避免残留名单被销售端误读为仍在屏蔽
        ArgumentCaptor<AdPricingStar> saved = ArgumentCaptor.forClass(AdPricingStar.class);
        org.mockito.Mockito.verify(pricingMapper).insert(saved.capture());
        assertEquals(2, saved.getValue().getBlockMerchant());
        assertTrue(saved.getValue().getBlockList() == null || saved.getValue().getBlockList().isEmpty());
    }
}
