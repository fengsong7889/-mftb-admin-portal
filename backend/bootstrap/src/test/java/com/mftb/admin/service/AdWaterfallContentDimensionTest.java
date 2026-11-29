/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.dto.AdWaterfallRequest;
import com.mftb.admin.entity.AdAlgorithm;
import com.mftb.admin.entity.AdWaterfall;
import com.mftb.admin.mapper.AdAlgorithmMapper;
import com.mftb.admin.mapper.AdWaterfallMapper;
import com.mftb.admin.mapper.AdWaterfallSlotMapper;
import com.mftb.admin.service.impl.AdWaterfallServiceImpl;
import com.mftb.admin.util.BizSeqService;
import com.mftb.admin.util.OperatorResolver;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/**
 * 瀑布流策略的内容维度与坑位口径。
 *
 * <p>钉住两条容易在"顺手放宽/顺手收紧"时被改错的规则：
 * <ol>
 *   <li>商品维度适用于两条内容型频道（团购到店、外卖到家下的超市百货），
 *       美食外卖仍只允许门店维度——它没有可独立推广的商品目录；</li>
 *   <li>类目模式可以配置广告坑位（坑位与排序解耦：坑位给已购广告的商家/商品，
 *       其余位置才按展示分类过滤后的排序补齐）。放开的是"能不能配坑位"，
 *       不是"坑位可以绑错维度的算法"。</li>
 * </ol>
 */
class AdWaterfallContentDimensionTest {

    private final AdWaterfallMapper waterfallMapper = mock(AdWaterfallMapper.class);
    private final AdWaterfallSlotMapper slotMapper = mock(AdWaterfallSlotMapper.class);
    private final AdAlgorithmMapper algorithmMapper = mock(AdAlgorithmMapper.class);
    private final AdWaterfallServiceImpl service = new AdWaterfallServiceImpl(
            waterfallMapper, slotMapper, algorithmMapper,
            mock(AdWaterfallRecommendationService.class), mock(OperatorResolver.class), mock(BizSeqService.class));

    /** 星星（type1）协议 v1 记录：指定业务范围与推广对象 */
    private static AdAlgorithm star(String code, int business, int target) {
        AdAlgorithm algorithm = new AdAlgorithm();
        algorithm.setId(1L);
        algorithm.setAlgoCode(code);
        algorithm.setAlgoName(code);
        algorithm.setAlgoType(1);
        algorithm.setBrand("flashBee");
        algorithm.setChannel(business == 2 ? 4 : 3);
        algorithm.setParams("{\"schemaVersion\":1,\"applicableBusinessTypes\":[" + business + "],"
                + "\"targetType\":" + target + ",\"revision\":1,"
                + "\"storeRules\":{\"consistencyCheckInterval\":5,\"merchantExposureStrategy\":\"random\","
                + "\"statusOpen\":true,\"statusRest\":false,\"statusOverwhelmed\":false,\"statusClosed\":false}}");
        if (target == 2) {
            algorithm.setParams("{\"schemaVersion\":1,\"applicableBusinessTypes\":[" + business + "],"
                    + "\"targetType\":2,\"revision\":1,"
                    + "\"productRules\":{\"consistencyCheckInterval\":5,\"exposureStrategy\":\"roundRobin\"}}");
        }
        return algorithm;
    }

    /** 自然流量（type7）协议 v1 记录 */
    private static AdAlgorithm organic(String code, int business, int target) {
        AdAlgorithm algorithm = new AdAlgorithm();
        algorithm.setId(2L);
        algorithm.setAlgoCode(code);
        algorithm.setAlgoName(code);
        algorithm.setAlgoType(7);
        algorithm.setBrand("flashBee");
        algorithm.setParams("{\"schemaVersion\":1,\"applicableBusinessTypes\":[" + business + "],"
                + "\"targetType\":" + target + ",\"revision\":1}");
        return algorithm;
    }

    private void stubAlgorithms(AdAlgorithm... records) {
        when(algorithmMapper.selectList(any())).thenReturn(List.of(records));
    }

    AdWaterfallContentDimensionTest() {
        when(waterfallMapper.selectCount(any())).thenReturn(0L);
        when(waterfallMapper.selectById(any())).thenReturn(new AdWaterfall());
        when(waterfallMapper.insert(any(AdWaterfall.class))).thenReturn(1);
        when(slotMapper.selectList(any(LambdaQueryWrapper.class))).thenReturn(List.of());
    }

    private static AdWaterfallRequest request(int business, String channel, int content, String mode) {
        AdWaterfallRequest request = new AdWaterfallRequest();
        request.setStrategyName("驗證策略");
        request.setBrand("flashBee");
        request.setBusinessType(business);
        request.setBizChannel(channel);
        request.setContentType(content);
        request.setDisplayCategoryMode(mode);
        return request;
    }

    private static AdWaterfallRequest.SlotItem slot(int position, String algoCode) {
        AdWaterfallRequest.SlotItem item = new AdWaterfallRequest.SlotItem();
        item.setSlotPosition(position);
        item.setAlgoId(algoCode);
        item.setStatus(1);
        return item;
    }

    @Test
    void supermarketUnderDeliveryBusinessAcceptsProductDimension() {
        stubAlgorithms(organic("MFSO0001", 1, 2));
        AdWaterfallRequest request = request(1, "supermarket", 2, "algorithm");
        request.setNaturalAlgoId("MFSO0001");

        assertDoesNotThrow(() -> service.create(request));
    }

    @Test
    void foodDeliveryStillRejectsProductDimension() {
        AdWaterfallRequest request = request(1, "food", 2, "category");
        request.setFallbackCategoryIds(List.of("cat-1"));

        BusinessException error = assertThrows(BusinessException.class, () -> service.create(request));
        assertEquals(422, error.getCode());
        assertEquals("美食外卖不支持商品展示維度", error.getMessage());
    }

    @Test
    void categoryModeAcceptsAdSlotsBecauseSlotsAndRankingAreDecoupled() {
        stubAlgorithms(star("MFSS0001", 2, 1));
        AdWaterfallRequest request = request(2, "groupBuy", 1, "category");
        request.setFallbackCategoryIds(List.of("cat-1"));
        request.setSlots(List.of(slot(1, "MFSS0001")));

        assertDoesNotThrow(() -> service.create(request));
    }

    /** 放开坑位不等于放开维度：门店维度绑商品型星星仍然必须被拒。 */
    @Test
    void categoryModeSlotsStillBoundByDimension() {
        stubAlgorithms(star("MFSP0001", 2, 2));
        AdWaterfallRequest request = request(2, "groupBuy", 1, "category");
        request.setFallbackCategoryIds(List.of("cat-1"));
        request.setSlots(List.of(slot(1, "MFSP0001")));

        BusinessException error = assertThrows(BusinessException.class, () -> service.create(request));
        assertEquals(422, error.getCode());
    }

    @Test
    void categoryModeStillRequiresAtLeastOneDisplayCategory() {
        AdWaterfallRequest request = request(2, "groupBuy", 1, "category");
        assertThrows(BusinessException.class, () -> service.create(request));
    }
}
