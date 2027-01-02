/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.dto.AdAlgorithmBusinessConfigRequest;
import com.mftb.admin.dto.AdAlgorithmQuery;
import com.mftb.admin.dto.AdAlgorithmRequest;
import com.mftb.admin.entity.AdAlgorithm;
import com.mftb.admin.mapper.AdAlgorithmMapper;
import com.mftb.admin.mapper.AdWaterfallMapper;
import com.mftb.admin.mapper.AdWaterfallRecommendationMapper;
import com.mftb.admin.mapper.AdWaterfallSlotMapper;
import com.mftb.admin.mapper.BizMerchantGroupMapper;
import com.mftb.admin.mapper.BizStoreMapper;
import com.mftb.admin.service.impl.AdAlgorithmServiceImpl;
import com.mftb.admin.service.support.AdOrganicAlgorithmParams;
import com.mftb.admin.service.support.AdSimilarAlgorithmParams;
import com.mftb.admin.service.support.AdStarAlgorithmParams;
import com.mftb.admin.service.support.AdTrafficAlgorithmParams;
import com.mftb.admin.util.BizSeqService;
import com.mftb.admin.util.OperatorResolver;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.time.LocalDateTime;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/**
 * type17 的查询隔离：未声明用途的旧消费者与坑位/销售场景不得拿到交互式相似推荐；
 * 业务范围筛选对 type17 只认参数内 applicableBusinessTypes，不走旧频道推断。
 */
class AdAlgorithmQueryScopeTest {

    // LambdaQueryWrapper 依赖 MyBatis-Plus 的实体 lambda 缓存；单测无 Spring 容器，需手动初始化表信息。
    static {
        TableInfoHelper.initTableInfo(new MapperBuilderAssistant(new MybatisConfiguration(), ""), AdAlgorithm.class);
    }

    private final AdAlgorithmMapper algorithmMapper = mock(AdAlgorithmMapper.class);
    private final AdWaterfallRecommendationMapper recommendationMapper = mock(AdWaterfallRecommendationMapper.class);
    private final AdAlgorithmServiceImpl service = new AdAlgorithmServiceImpl(
            algorithmMapper, mock(AdWaterfallSlotMapper.class), mock(AdWaterfallMapper.class),
            recommendationMapper,
            mock(AdPricingStarService.class), mock(AdPricingReviveService.class), mock(AdPricingHotService.class),
            mock(AdPricingSignboardService.class), mock(AdPricingTrafficService.class),
            mock(BizStoreMapper.class), mock(BizMerchantGroupMapper.class),
            mock(OperatorResolver.class), mock(BizSeqService.class));

    /** 返回本次查询 wrapper 的 SQL 片段（type17 排除体现为 algo_type <> ?，绑定值 17 在参数表里） */
    private LambdaQueryWrapper<AdAlgorithm> captureWrapper(AdAlgorithmQuery query) {
        when(algorithmMapper.selectPage(any(), any())).thenReturn(new Page<>(1, 10));
        service.query(query);
        ArgumentCaptor<LambdaQueryWrapper<AdAlgorithm>> captor = ArgumentCaptor.forClass(LambdaQueryWrapper.class);
        org.mockito.Mockito.verify(algorithmMapper, org.mockito.Mockito.atLeastOnce()).selectPage(any(), captor.capture());
        return captor.getValue();
    }

    private String segmentOf(AdAlgorithmQuery query) {
        return captureWrapper(query).getSqlSegment();
    }

    /**
     * type17 是否被排除，只看「有没有把 17 绑定进 algo_type 的排除条件」，
     * 不再数 algo_type &lt;&gt; 出现次数——星星商品排除同样渲染成 algo_type &lt;&gt;，
     * 数次数会把两条语义不同的守卫混成一个数字。
     */
    private boolean excludesType17(AdAlgorithmQuery query) {
        LambdaQueryWrapper<AdAlgorithm> wrapper = captureWrapper(query);
        return wrapper.getSqlSegment().contains("algo_type <>")
                && wrapper.getParamNameValuePairs().containsValue(AdSimilarAlgorithmParams.ALGORITHM_TYPE);
    }

    @Test
    void trafficTruncationBooleanRoundTripsThroughBothWritePaths() {
        AdAlgorithm existing = new AdAlgorithm();
        existing.setId(15L);
        existing.setAlgoType(15);
        existing.setParams("{}");
        when(algorithmMapper.selectOne(any())).thenReturn(existing);
        for (boolean enabled : new boolean[]{true, false}) {
            Map<String, Object> params = Map.of("matchingIncludeSubthresholdTags", enabled, "extraRule", "keep");
            AdAlgorithmRequest request = trafficRequest(params);
            assertEquals(params, AdStarAlgorithmParams.read(service.create(request).getParams()));
            assertEquals(params, AdStarAlgorithmParams.read(service.update(15L, request).getParams()));
            assertEquals(enabled, request.getParams().get("matchingIncludeSubthresholdTags"));
        }
        // 缺省键继续兼容旧协议，不强制写回默认值或丢弃其他参数。
        Map<String, Object> legacy = Map.of("matchThreshold", 30);
        assertEquals(legacy, AdStarAlgorithmParams.read(service.update(15L, trafficRequest(legacy)).getParams()));
        assertEquals(legacy, AdStarAlgorithmParams.read(service.create(trafficRequest(legacy)).getParams()));
    }

    @Test
    void trafficTruncationRejectsInvalidTypesBeforeInsertOrUpdate() {
        AdAlgorithm existing = new AdAlgorithm();
        existing.setId(15L);
        existing.setAlgoType(15);
        existing.setParams("{}");
        when(algorithmMapper.selectOne(any())).thenReturn(existing);
        for (Object invalid : java.util.Arrays.asList(null, "true", "false", 1, 0, Map.of(), java.util.List.of())) {
            Map<String, Object> params = new java.util.HashMap<>();
            params.put("matchingIncludeSubthresholdTags", invalid);
            AdAlgorithmRequest request = trafficRequest(params);
            assertEquals(422, assertThrows(BusinessException.class, () -> service.create(request)).getCode());
            assertEquals(422, assertThrows(BusinessException.class, () -> service.update(15L, request)).getCode());
        }
        org.mockito.Mockito.verify(algorithmMapper, org.mockito.Mockito.never()).insert(any(AdAlgorithm.class));
        org.mockito.Mockito.verify(algorithmMapper, org.mockito.Mockito.never()).updateById(any(AdAlgorithm.class));
        assertEquals("{}", existing.getParams());
    }

    private AdAlgorithmRequest trafficRequest(Map<String, Object> params) {
        AdAlgorithmRequest request = new AdAlgorithmRequest();
        request.setAlgoName("截断豁免测试");
        request.setAlgoType(15);
        request.setBrand("flashBee");
        request.setParams(params);
        return request;
    }

    @Test
    void oldConsumersNeverSeeType17() {
        assertTrue(excludesType17(new AdAlgorithmQuery()));
        AdAlgorithmQuery slot = new AdAlgorithmQuery();
        slot.setUsage("slot");
        assertTrue(excludesType17(slot));
        AdAlgorithmQuery sales = new AdAlgorithmQuery();
        sales.setUsage("sales");
        assertTrue(excludesType17(sales));
    }

    @Test
    void libraryAndScenarioUsageKeepType17AndRejectUnknownUsage() {
        AdAlgorithmQuery library = new AdAlgorithmQuery();
        library.setUsage("library");
        assertFalse(excludesType17(library));
        AdAlgorithmQuery scenario = new AdAlgorithmQuery();
        scenario.setUsage("scenario");
        assertFalse(excludesType17(scenario));
        AdAlgorithmQuery bogus = new AdAlgorithmQuery();
        bogus.setUsage("whatever");
        assertEquals(422, assertThrows(BusinessException.class, () -> service.query(bogus)).getCode());
    }

    /**
     * 推广对象筛选不得波及 type17：交互式相似推荐协议里没有 targetType，
     * 若按裸 JSON 路径判定「非门店对象」就把它们一起滤掉，场景引用与旧下拉会静默变空列表。
     * 因此排除名单只能含星星(1)、自然流量(7)、投流(15) 三类真正在协议里写 targetType 的类型；
     * 其中 type15 在批次 1 引入版本化协议后才进入名单，旧扁平 v4 记录仍靠 channel 兼容。
     */
    @Test
    void targetFilterScopesExclusionToTypesThatActuallyCarryTargetType() {
        AdAlgorithmQuery store = new AdAlgorithmQuery();
        store.setTargetType(AdStarAlgorithmParams.STORE);
        LambdaQueryWrapper<AdAlgorithm> wrapper = captureWrapper(store);
    
        // 排除子句必须是「按类型限定的三元名单」：星星(1) / 自然流量(7) / 投流(15)。
        // 名单里混进 type17（或干脆没有名单）都会让交互式相似推荐被推广对象筛选静默吞掉。
        Matcher clause = Pattern.compile("algo_type NOT IN \\(([^)]*)\\)").matcher(wrapper.getSqlSegment());
        assertTrue(clause.find(), "推广对象排除必须按类型限定，不能对所有类型生效");
        String[] slots = clause.group(1).split(",");
        assertEquals(3, slots.length, "排除名单只能含三类真正带 targetType 的版本化协议类型（星星/自然/投流）");
        Map<String, Object> params = wrapper.getParamNameValuePairs();
        java.util.Set<Object> excluded = new java.util.HashSet<>();
        for (String slot : slots) {
            Matcher token = Pattern.compile("MPGENVAL\\d+").matcher(slot);
            assertTrue(token.find(), "排除名单必须是绑定参数，不得拼接字面量: " + slot);
            excluded.add(params.get(token.group()));
        }
        assertTrue(excluded.contains(AdStarAlgorithmParams.ALGORITHM_TYPE)
                && excluded.contains(AdOrganicAlgorithmParams.ALGORITHM_TYPE)
                && excluded.contains(AdTrafficAlgorithmParams.ALGORITHM_TYPE),
                "排除名单应为星星(1)/自然流量(7)/投流(15)，实际为 " + excluded);
        assertFalse(excluded.contains(AdSimilarAlgorithmParams.ALGORITHM_TYPE),
                "type17 没有 targetType，不得进入推广对象排除名单，实际为 " + excluded);
    }

    @Test
    void similarProductQueryUsesV2BusinessConfigTarget() {
        AdAlgorithmQuery query = new AdAlgorithmQuery();
        query.setUsage("scenario");
        query.setAlgoType(AdSimilarAlgorithmParams.ALGORITHM_TYPE);
        query.setBusinessType(2);
        query.setTargetType(2);
        String sql = segmentOf(query);
        assertTrue(sql.contains("businessConfigs.*.targetType"));
        assertTrue(sql.contains("applicableBusinessTypes"));

        query.setBusinessType(1);
        assertEquals(422, assertThrows(BusinessException.class, () -> service.query(query)).getCode());
    }

    @Test
    void supermarketProductQueryAllowedButFoodProductRejected() {
        // 超市百货商品（businessType=1＋bizChannel=supermarket＋targetType=2）可查询（团购式）。
        AdAlgorithmQuery supermarket = new AdAlgorithmQuery();
        supermarket.setUsage("scenario");
        supermarket.setAlgoType(AdSimilarAlgorithmParams.ALGORITHM_TYPE);
        supermarket.setBusinessType(1);
        supermarket.setBizChannel("supermarket");
        supermarket.setTargetType(2);
        String sql = segmentOf(supermarket);
        assertTrue(sql.contains("businessConfigs.*.targetType"));
        assertTrue(sql.contains("bizChannel"));
        // 美食外卖商品（bizChannel=food）仍被拒（仅门店）。
        AdAlgorithmQuery food = new AdAlgorithmQuery();
        food.setUsage("scenario");
        food.setAlgoType(AdSimilarAlgorithmParams.ALGORITHM_TYPE);
        food.setBusinessType(1);
        food.setBizChannel("food");
        food.setTargetType(2);
        assertEquals(422, assertThrows(BusinessException.class, () -> service.query(food)).getCode());
    }

    @Test
    void businessFilterReadsType17ScopeFromParamsNotLegacyChannel() {
        AdAlgorithmQuery query = new AdAlgorithmQuery();
        query.setUsage("library");
        query.setBusinessType(2);
        String sql = segmentOf(query);
        assertTrue(sql.contains("applicableBusinessTypes"));
        assertTrue(sql.contains("algo_type ="));
    }

    @Test
    void deliveryBizChannelFilterUsesType17BusinessConfig() {
        AdAlgorithmQuery query = new AdAlgorithmQuery();
        query.setUsage("library");
        query.setAlgoType(AdSimilarAlgorithmParams.ALGORITHM_TYPE);
        query.setBusinessType(1);
        query.setBizChannel("supermarket");
        LambdaQueryWrapper<AdAlgorithm> wrapper = captureWrapper(query);
        assertTrue(wrapper.getSqlSegment().contains("businessConfigs"));
        assertTrue(wrapper.getSqlSegment().contains("bizChannel"));
        assertTrue(wrapper.getParamNameValuePairs().containsValue("supermarket"));

        query.setBizChannel("groupBuy");
        assertEquals(422, assertThrows(BusinessException.class, () -> service.query(query)).getCode());
        query.setBizChannel("food");
        query.setBusinessType(2);
        assertEquals(422, assertThrows(BusinessException.class, () -> service.query(query)).getCode());
    }

    @Test
    void sceneFilterReadsType17SupportedScenesBeforePagination() {
        AdAlgorithmQuery query = new AdAlgorithmQuery();
        query.setUsage("library");
        query.setAlgoType(AdSimilarAlgorithmParams.ALGORITHM_TYPE);
        query.setScene(4);
        LambdaQueryWrapper<AdAlgorithm> wrapper = captureWrapper(query);
        assertTrue(wrapper.getSqlSegment().contains("supportedScenes"));
        assertTrue(wrapper.getParamNameValuePairs().containsValue("4"));
    }

    @Test
    void sceneFilterRejectsNonSimilarAlgorithmTypes() {
        AdAlgorithmQuery query = new AdAlgorithmQuery();
        query.setAlgoType(AdStarAlgorithmParams.ALGORITHM_TYPE);
        query.setScene(1);
        assertEquals(422, assertThrows(BusinessException.class, () -> service.query(query)).getCode());
    }

    @Test
    void businessConfigSaveKeepsSingleBusinessAndChecksTimestamp() {
        Map<String, Object> params = AdSimilarAlgorithmParamsTest.v2GroupBuy();
        AdAlgorithm existing = new AdAlgorithm();
        existing.setId(17L);
        existing.setAlgoType(17);
        existing.setParams(AdSimilarAlgorithmParams.encode(params));
        existing.setUpdatedAt(LocalDateTime.of(2026, 12, 31, 10, 0));
        when(algorithmMapper.selectOne(any())).thenReturn(existing);

        Map<String, Object> configs = (Map<String, Object>) params.get("businessConfigs");
        Map<String, Object> groupBuy = new java.util.HashMap<>((Map<String, Object>) configs.get("2"));
        Map<String, Object> rules = new java.util.HashMap<>((Map<String, Object>) groupBuy.get("similarRules"));
        rules.put("merchantSimilarityThreshold", 80);
        groupBuy.put("similarRules", rules);
        AdAlgorithmBusinessConfigRequest request = new AdAlgorithmBusinessConfigRequest();
        request.setBusinessType(2);
        request.setExpectedUpdatedAt(existing.getUpdatedAt());
        request.setConfig(groupBuy);
        service.updateBusinessConfig(17L, request);

        ArgumentCaptor<AdAlgorithm> captor = ArgumentCaptor.forClass(AdAlgorithm.class);
        org.mockito.Mockito.verify(algorithmMapper).updateById(captor.capture());
        Map<String, Object> saved = AdSimilarAlgorithmParams.read(captor.getValue().getParams());
        assertEquals(java.util.List.of(2), saved.get("applicableBusinessTypes"));
        Map<String, Object> savedConfigs = (Map<String, Object>) saved.get("businessConfigs");
        assertEquals(java.util.Set.of("2"), savedConfigs.keySet());
        Map<String, Object> savedGroupBuyRules = (Map<String, Object>) ((Map<String, Object>) savedConfigs.get("2")).get("similarRules");
        assertEquals(80, savedGroupBuyRules.get("merchantSimilarityThreshold"));

        request.setExpectedUpdatedAt(existing.getUpdatedAt().minusSeconds(1));
        assertEquals(409, assertThrows(BusinessException.class, () -> service.updateBusinessConfig(17L, request)).getCode());
    }

    @Test
    void deleteIsBlockedWhileSceneBindingReferencesAlgorithm() {
        when(recommendationMapper.selectCount(any())).thenReturn(1L);
        AdAlgorithm algorithm = new AdAlgorithm();
        algorithm.setId(17L);
        algorithm.setAlgoType(17);
        algorithm.setAlgoCode("SFJH0001");
        when(algorithmMapper.selectOne(any())).thenReturn(algorithm);
        BusinessException error = assertThrows(BusinessException.class, () -> service.delete(17L));
        assertTrue(error.getMessage().contains("相似推薦"));
        org.mockito.Mockito.verify(algorithmMapper, org.mockito.Mockito.never()).deleteById(any(Long.class));
    }
}
