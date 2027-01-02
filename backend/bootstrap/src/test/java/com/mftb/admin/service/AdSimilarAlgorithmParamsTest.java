/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service;

import com.mftb.admin.common.BusinessException;
import com.mftb.admin.service.support.AdSimilarAlgorithmParams;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** type17 参数协议校验矩阵：非法结构/取值一律拒绝，不做默认值静默覆盖。 */
class AdSimilarAlgorithmParamsTest {

    static Map<String, Object> rules() {
        Map<String, Object> rules = new java.util.LinkedHashMap<>();
        rules.put("metric", "cosine");
        rules.put("merchantSimilarityThreshold", 60);
        rules.put("modes", List.of("merchantSimilar"));
        rules.put("resultCount", 1);
        rules.put("slot1Source", "merchantSimilar");
        rules.put("slot2Source", "merchantSimilar");
        rules.put("triggerMode", "instant");
        rules.put("dailyLimitMode", "unlimited");
        rules.put("merchantFreqHours", 2);
        rules.put("merchantFreqTimes", 1);
        rules.put("rankPreset", "matchFirst");
        rules.put("rankTieBreak", "storeId");
        return rules;
    }

    static Map<String, Object> valid() {
        Map<String, Object> params = new java.util.LinkedHashMap<>();
        params.put("schemaVersion", 1);
        params.put("targetType", 1);
        params.put("applicableBusinessTypes", List.of(1, 2));
        params.put("supportedScenes", List.of(1));
        params.put("tagPolicy", Map.of("merchantMinimum", 50, "userMinimum", 10));
        params.put("similarRules", rules());
        return params;
    }

    static Map<String, Object> v2() {
        Map<String, Object> deliveryRules = rules();
        deliveryRules.put("statusOpen", true);
        Map<String, Object> params = new java.util.LinkedHashMap<>();
        params.put("schemaVersion", 2);
        params.put("applicableBusinessTypes", List.of(1));
        params.put("supportedScenes", List.of(1));
        params.put("businessConfigs", Map.of("1", Map.of("targetType", 1, "bizChannel", "food",
                "eligibilityPolicy", "deliveryStatusV1", "tagPolicy", Map.of("merchantMinimum", 50, "userMinimum", 10),
                "similarRules", deliveryRules)));
        return params;
    }

    static Map<String, Object> v2GroupBuy() {
        Map<String, Object> groupBuyRules = rules();
        groupBuyRules.put("groupBuyRegionAreas", List.of("macau", "taipa"));
        groupBuyRules.put("statusOpen", true);
        groupBuyRules.put("statusRest", false);
        groupBuyRules.put("statusOverwhelmed", false);
        groupBuyRules.put("statusClosedReservation", false);
        groupBuyRules.put("soldOutFilterEnabled", true);
        Map<String, Object> params = new java.util.LinkedHashMap<>();
        params.put("schemaVersion", 2);
        params.put("applicableBusinessTypes", List.of(2));
        params.put("supportedScenes", List.of(1));
        params.put("businessConfigs", Map.of("2", Map.of("targetType", 2, "eligibilityPolicy", "groupBuyStrictV1",
                "tagPolicy", Map.of("merchantMinimum", 60, "userMinimum", 12), "similarRules", groupBuyRules)));
        return params;
    }

    /** 超市百货（外卖 businessType=1＋bizChannel=supermarket）套用团购式模型。 */
    static Map<String, Object> v2Supermarket(int target) {
        Map<String, Object> smRules = rules();
        smRules.put("groupBuyRegionAreas", List.of("macau", "taipa"));
        smRules.put("statusOpen", true);
        smRules.put("statusRest", false);
        smRules.put("statusOverwhelmed", false);
        smRules.put("statusClosedReservation", false);
        smRules.put("soldOutFilterEnabled", true);
        Map<String, Object> params = new java.util.LinkedHashMap<>();
        params.put("schemaVersion", 2);
        params.put("applicableBusinessTypes", List.of(1));
        params.put("supportedScenes", List.of(1));
        params.put("businessConfigs", Map.of("1", Map.of("targetType", target, "bizChannel", "supermarket",
                "eligibilityPolicy", "groupBuyStrictV1", "tagPolicy", Map.of("merchantMinimum", 50, "userMinimum", 10),
                "similarRules", smRules)));
        return params;
    }

    @Test
    void validParamsPassAndRoundTrip() {
        Map<String, Object> params = valid();
        assertEquals(params, assertDoesNotThrow(() -> AdSimilarAlgorithmParams.validate(params)));
        assertEquals(params, AdSimilarAlgorithmParams.read(AdSimilarAlgorithmParams.encode(params)));
    }

    @Test
    void unknownOrMissingRootKeysRejected() {
        Map<String, Object> extra = new java.util.HashMap<>(valid());
        extra.put("decayDays", 7);
        assertThrows(BusinessException.class, () -> AdSimilarAlgorithmParams.validate(extra));
        Map<String, Object> missing = new java.util.HashMap<>(valid());
        missing.remove("tagPolicy");
        assertThrows(BusinessException.class, () -> AdSimilarAlgorithmParams.validate(missing));
    }

    @Test
    void decayFieldsAreNotAcceptedInsideAlgorithmParams() {
        Map<String, Object> params = new java.util.HashMap<>(valid());
        params.put("tagPolicy", Map.of("merchantMinimum", 50, "userMinimum", 10, "merchantDecayDays", 7));
        assertThrows(BusinessException.class, () -> AdSimilarAlgorithmParams.validate(params));
    }

    @Test
    void slotSourcesMustBeEnabledModes() {
        Map<String, Object> params = new java.util.HashMap<>(valid());
        Map<String, Object> rules = rules();
        rules.put("resultCount", 2);
        rules.put("slot2Source", "userSimilar");
        params.put("similarRules", rules);
        assertThrows(BusinessException.class, () -> AdSimilarAlgorithmParams.validate(params));
    }

    @Test
    void dwellAndLimitedRequireThresholds() {
        Map<String, Object> params = new java.util.HashMap<>(valid());
        Map<String, Object> rules = rules();
        rules.put("triggerMode", "dwell");
        rules.put("dailyLimitMode", "limited");
        params.put("similarRules", rules);
        assertThrows(BusinessException.class, () -> AdSimilarAlgorithmParams.validate(params));
    }

    @Test
    void rangesAndEnumsEnforced() {
        for (Map<String, Object> rules : List.<Map<String, Object>>of(
                Map.of("metric", (Object) "overlap"),
                Map.of("resultCount", (Object) 3),
                Map.of("merchantFreqHours", (Object) 0.25),
                Map.of("rankPreset", (Object) "custom"),
                Map.of("rankTieBreak", (Object) "popularity"),
                Map.of("rankTieBreak", (Object) "similar"))) {
            Map<String, Object> params = new java.util.HashMap<>(valid());
            Map<String, Object> merged = rules();
            merged.putAll(rules);
            params.put("similarRules", merged);
            assertThrows(BusinessException.class, () -> AdSimilarAlgorithmParams.validate(params));
        }
    }

    /** 因子/决胜词表与前端投流单一真源对齐：tagHeat 可勾、新决胜值可用，storeId 仅作存量兜底。 */
    @Test
    void trafficSharedVocabularyIsAccepted() {
        for (String tie : List.of("trafficDirection", "quality", "distance", "random", "tagHeat", "storeId")) {
            Map<String, Object> params = new java.util.HashMap<>(valid());
            Map<String, Object> merged = rules();
            merged.put("rankTieBreak", tie);
            params.put("similarRules", merged);
            assertDoesNotThrow(() -> AdSimilarAlgorithmParams.validate(params));
        }
        Map<String, Object> params = new java.util.HashMap<>(valid());
        Map<String, Object> merged = rules();
        merged.put("rankPreset", "custom");
        merged.put("rankFactors", List.of("match", "quality", "distance", "traffic", "tagHeat"));
        merged.put("rankTieBreak", "tagHeat");
        params.put("similarRules", merged);
        assertDoesNotThrow(() -> AdSimilarAlgorithmParams.validate(params));
        merged.put("rankFactors", List.of("popularity"));
        assertThrows(BusinessException.class, () -> AdSimilarAlgorithmParams.validate(params));
    }

    /** 死选项服务端镜像：决胜轴≡主排序单一轴时永远打不平同分，不得保存。 */
    @Test
    void deadTieBreaksRejectedOnEveryPreset() {
        Map<String, Object> params = new java.util.HashMap<>(valid());
        Map<String, Object> merged = rules();
        merged.put("rankPreset", "matchFirst");
        merged.put("rankTieBreak", "match");
        params.put("similarRules", merged);
        assertThrows(BusinessException.class, () -> AdSimilarAlgorithmParams.validate(params));

        merged = rules();
        merged.put("rankPreset", "consumeFirst");
        merged.put("rankTieBreak", "trafficDirection");
        params.put("similarRules", merged);
        assertThrows(BusinessException.class, () -> AdSimilarAlgorithmParams.validate(params));

        merged = rules();
        merged.put("rankPreset", "custom");
        merged.put("rankFactors", List.of("quality"));
        merged.put("rankTieBreak", "quality");
        params.put("similarRules", merged);
        assertThrows(BusinessException.class, () -> AdSimilarAlgorithmParams.validate(params));
    }

    /** 自定义模式决胜只能取已勾因子映射（热度/随机除外）；多因子时同轴决胜仍有效。 */
    @Test
    void customTieBreakMustMapToCheckedFactor() {
        Map<String, Object> params = new java.util.HashMap<>(valid());
        Map<String, Object> merged = rules();
        merged.put("rankPreset", "custom");
        merged.put("rankFactors", List.of("distance", "match"));
        merged.put("rankTieBreak", "quality");
        params.put("similarRules", merged);
        assertThrows(BusinessException.class, () -> AdSimilarAlgorithmParams.validate(params));
        merged.put("rankTieBreak", "match");
        assertDoesNotThrow(() -> AdSimilarAlgorithmParams.validate(params));
        merged.put("rankTieBreak", "tagHeat");
        assertDoesNotThrow(() -> AdSimilarAlgorithmParams.validate(params));
    }

    @Test
    void customRankRequiresFactorsAndTrafficFactorAllowedOnlyHere() {
        Map<String, Object> params = new java.util.HashMap<>(valid());
        Map<String, Object> rules = rules();
        rules.put("rankPreset", "custom");
        rules.put("rankFactors", List.of("match", "traffic"));
        params.put("similarRules", rules);
        assertDoesNotThrow(() -> AdSimilarAlgorithmParams.validate(params));
        rules.put("rankFactors", List.of());
        assertThrows(BusinessException.class, () -> AdSimilarAlgorithmParams.validate(params));
    }

    @SuppressWarnings("unchecked")
    static Map<String, Object> castRules(Map<String, Object> params) {
        return (Map<String, Object>) params.get("similarRules");
    }

    @Test
    void presentationExtensionKeysAreOptionalThenValidated() {
        // 存量 v1 参数（无扩展键）仍合法：新键一律可选，不因协议扩展打断存量保存。
        assertDoesNotThrow(() -> AdSimilarAlgorithmParams.validate(valid()));
        Map<String, Object> withExtras = valid();
        Map<String, Object> rules = castRules(withExtras);
        rules.put("regionScope", "delivery");
        rules.put("timeSlotPriority", true);
        rules.put("timeSlotFill", "adjacent");
        rules.put("insertStyle", "slide");
        rules.put("insertAnimMs", 1000);
        assertDoesNotThrow(() -> AdSimilarAlgorithmParams.validate(withExtras));
        assertThrows(BusinessException.class, () -> {
            Map<String, Object> bad = valid();
            castRules(bad).put("regionScope", "global");
            AdSimilarAlgorithmParams.validate(bad);
        });
        assertThrows(BusinessException.class, () -> {
            Map<String, Object> bad = valid();
            castRules(bad).put("timeSlotPriority", 1);
            AdSimilarAlgorithmParams.validate(bad);
        });
        assertThrows(BusinessException.class, () -> {
            Map<String, Object> bad = valid();
            castRules(bad).put("insertAnimMs", 100);
            AdSimilarAlgorithmParams.validate(bad);
        });
        assertThrows(BusinessException.class, () -> {
            Map<String, Object> bad = valid();
            castRules(bad).put("insertStyle", "zoom");
            AdSimilarAlgorithmParams.validate(bad);
        });
    }

    @Test
    void sameCategoryModeRequiresCategoryMatchLevel() {
        Map<String, Object> params = valid();
        Map<String, Object> rules = castRules(params);
        rules.put("modes", List.of("merchantSimilar", "sameCategory"));
        rules.put("slot2Source", "sameCategory");
        // 勾了同類目來源但缺類目層級 → 拒；非法枚举同样拒。
        assertThrows(BusinessException.class, () -> AdSimilarAlgorithmParams.validate(params));
        rules.put("categoryMatchLevel", "tertiary");
        assertDoesNotThrow(() -> AdSimilarAlgorithmParams.validate(params));
        rules.put("categoryMatchLevel", "quaternary");
        assertThrows(BusinessException.class, () -> AdSimilarAlgorithmParams.validate(params));
    }

    /** 相似门槛只在对应来源启用时必填：不含商家相似的配置必须能保存（修正前该键既必填又禁现，永远 422）。 */
    @Test
    void similarityThresholdOnlyRequiredForEnabledSource() {
        Map<String, Object> params = valid();
        Map<String, Object> rules = castRules(params);
        rules.remove("merchantSimilarityThreshold");
        rules.put("modes", List.of("sameCategory"));
        rules.put("slot1Source", "sameCategory");
        rules.put("slot2Source", "sameCategory");
        rules.put("categoryMatchLevel", "secondary");
        assertDoesNotThrow(() -> AdSimilarAlgorithmParams.validate(params));
        // 未启用该来源却出现门槛键仍拒绝：服务端不信任前端的条件下发。
        rules.put("merchantSimilarityThreshold", 60);
        assertThrows(BusinessException.class, () -> AdSimilarAlgorithmParams.validate(params));
        // 启用该来源却缺键仍拒绝。
        rules.put("modes", List.of("merchantSimilar"));
        rules.put("slot1Source", "merchantSimilar");
        rules.put("slot2Source", "merchantSimilar");
        rules.remove("merchantSimilarityThreshold");
        assertThrows(BusinessException.class, () -> AdSimilarAlgorithmParams.validate(params));
    }

    /** 候补链：元素须为已启用来源且不得重复；空数组＝不回补；缺键＝存量合法。 */
    @Test
    void slotFallbackOrderMustBeEnabledUniqueSources() {
        Map<String, Object> params = valid();
        Map<String, Object> rules = castRules(params);
        // 存量 v1 参数无该键仍合法。
        assertDoesNotThrow(() -> AdSimilarAlgorithmParams.validate(params));
        rules.put("slotFallbackOrder", List.of());
        assertDoesNotThrow(() -> AdSimilarAlgorithmParams.validate(params));
        rules.put("modes", List.of("merchantSimilar", "userSimilar", "sameCategory"));
        rules.put("slot2Source", "userSimilar");
        rules.put("categoryMatchLevel", "secondary");
        // 启用用户协同后其门槛同为必填（与商家门槛同构），补上以免被门槛校验先拦下。
        rules.put("userSimilarityThreshold", 60);
        rules.put("slotFallbackOrder", List.of("userSimilar", "sameCategory"));
        assertDoesNotThrow(() -> AdSimilarAlgorithmParams.validate(params));
        rules.put("slotFallbackOrder", List.of("userSimilar", "userSimilar"));
        assertThrows(BusinessException.class, () -> AdSimilarAlgorithmParams.validate(params));
        rules.put("slotFallbackOrder", List.of("popularity"));
        assertThrows(BusinessException.class, () -> AdSimilarAlgorithmParams.validate(params));
        rules.put("slotFallbackOrder", "userSimilar");
        assertThrows(BusinessException.class, () -> AdSimilarAlgorithmParams.validate(params));
        // 元素不在已启用来源内同样拒绝（同时移除已停用来源的门槛键，保持与前端的条件下发一致）。
        rules.put("modes", List.of("merchantSimilar"));
        rules.put("slot2Source", "merchantSimilar");
        rules.remove("categoryMatchLevel");
        rules.remove("userSimilarityThreshold");
        rules.put("slotFallbackOrder", List.of("userSimilar"));
        assertThrows(BusinessException.class, () -> AdSimilarAlgorithmParams.validate(params));
    }

    @Test
    void v2SingleBusinessConfigsPassAndDualBusinessRejected() {
        Map<String, Object> params = assertDoesNotThrow(() -> AdSimilarAlgorithmParams.validate(v2()));
        assertEquals(2, AdSimilarAlgorithmParams.schemaVersion(params));
        assertDoesNotThrow(() -> AdSimilarAlgorithmParams.supportsBusinessTarget(params, 1, 1));
        assertEquals(false, AdSimilarAlgorithmParams.supportsBusinessTarget(params, 1, 2));
        assertDoesNotThrow(() -> AdSimilarAlgorithmParams.supportsBusinessChannel(params, 1, "food"));
        assertEquals(false, AdSimilarAlgorithmParams.supportsBusinessChannel(params, 1, "supermarket"));
        Map<String, Object> groupBuy = assertDoesNotThrow(() -> AdSimilarAlgorithmParams.validate(v2GroupBuy()));
        assertDoesNotThrow(() -> AdSimilarAlgorithmParams.supportsBusinessTarget(groupBuy, 2, 2));
        Map<String, Object> dual = v2();
        dual.put("applicableBusinessTypes", List.of(1, 2));
        dual.put("businessConfigs", Map.of("1", ((Map<?, ?>) v2().get("businessConfigs")).get("1"),
                "2", ((Map<?, ?>) v2GroupBuy().get("businessConfigs")).get("2")));
        assertThrows(BusinessException.class, () -> AdSimilarAlgorithmParams.validate(dual));
    }

    @Test
    void v2RejectsMissingBusinessBlockAndCrossBusinessFields() {
        Map<String, Object> missing = new java.util.HashMap<>(v2());
        Map<String, Object> configs = new java.util.HashMap<>(castMap(missing.get("businessConfigs")));
        configs.remove("1");
        missing.put("businessConfigs", configs);
        assertThrows(BusinessException.class, () -> AdSimilarAlgorithmParams.validate(missing));

        Map<String, Object> deliveryProduct = new java.util.HashMap<>(v2());
        Map<String, Object> mutableConfigs = new java.util.HashMap<>(castMap(deliveryProduct.get("businessConfigs")));
        Map<String, Object> delivery = new java.util.HashMap<>(castMap(mutableConfigs.get("1")));
        delivery.put("targetType", 2);
        mutableConfigs.put("1", delivery);
        deliveryProduct.put("businessConfigs", mutableConfigs);
        assertThrows(BusinessException.class, () -> AdSimilarAlgorithmParams.validate(deliveryProduct));

        Map<String, Object> badChannel = new java.util.HashMap<>(v2());
        Map<String, Object> channelConfigs = new java.util.HashMap<>(castMap(badChannel.get("businessConfigs")));
        Map<String, Object> channelDelivery = new java.util.HashMap<>(castMap(channelConfigs.get("1")));
        channelDelivery.put("bizChannel", "groupBuy");
        channelConfigs.put("1", channelDelivery);
        badChannel.put("businessConfigs", channelConfigs);
        assertThrows(BusinessException.class, () -> AdSimilarAlgorithmParams.validate(badChannel));

        Map<String, Object> groupBuyTimeSlot = new java.util.HashMap<>(v2GroupBuy());
        Map<String, Object> groupBuyConfigs = new java.util.HashMap<>(castMap(groupBuyTimeSlot.get("businessConfigs")));
        Map<String, Object> groupBuy = new java.util.HashMap<>(castMap(groupBuyConfigs.get("2")));
        Map<String, Object> groupBuyRules = new java.util.HashMap<>(castMap(groupBuy.get("similarRules")));
        groupBuyRules.put("timeSlotPriority", true);
        groupBuy.put("similarRules", groupBuyRules);
        groupBuyConfigs.put("2", groupBuy);
        groupBuyTimeSlot.put("businessConfigs", groupBuyConfigs);
        assertThrows(BusinessException.class, () -> AdSimilarAlgorithmParams.validate(groupBuyTimeSlot));
    }

    @Test
    void v2GroupBuyRequiresNonEmptyRegionAndStrictStatus() {
        Map<String, Object> params = new java.util.HashMap<>(v2GroupBuy());
        Map<String, Object> configs = new java.util.HashMap<>(castMap(params.get("businessConfigs")));
        Map<String, Object> groupBuy = new java.util.HashMap<>(castMap(configs.get("2")));
        Map<String, Object> groupBuyRules = new java.util.HashMap<>(castMap(groupBuy.get("similarRules")));
        groupBuyRules.put("groupBuyRegionAreas", List.of());
        groupBuy.put("similarRules", groupBuyRules);
        configs.put("2", groupBuy);
        params.put("businessConfigs", configs);
        assertThrows(BusinessException.class, () -> AdSimilarAlgorithmParams.validate(params));

        groupBuyRules.put("groupBuyRegionAreas", List.of("macau"));
        groupBuyRules.put("statusRest", true);
        assertThrows(BusinessException.class, () -> AdSimilarAlgorithmParams.validate(params));
    }

    @Test
    void savedBusinessTargetCannotChange() {
        Map<String, Object> current = v2GroupBuy();
        Map<String, Object> next = new java.util.HashMap<>(v2GroupBuy());
        Map<String, Object> configs = new java.util.HashMap<>(castMap(next.get("businessConfigs")));
        Map<String, Object> groupBuy = new java.util.HashMap<>(castMap(configs.get("2")));
        groupBuy.put("targetType", 1);
        configs.put("2", groupBuy);
        next.put("businessConfigs", configs);
        assertThrows(BusinessException.class, () -> AdSimilarAlgorithmParams.requireTargetUnchanged(current, next));
        assertDoesNotThrow(() -> AdSimilarAlgorithmParams.requireTargetUnchanged(valid(), valid()));
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> castMap(Object value) {
        return (Map<String, Object>) value;
    }

    @Test
    void contentHashIsStableAcrossKeyOrder() {
        Map<String, Object> a = valid();
        Map<String, Object> b = new java.util.TreeMap<>(a);
        assertEquals(AdSimilarAlgorithmParams.contentHash(a), AdSimilarAlgorithmParams.contentHash(b));
        assertEquals(64, AdSimilarAlgorithmParams.contentHash(a).length());
    }

    @Test
    void supermarketUsesGroupBuyStyleModel() {
        // 超市门店与商品均合法（团购式：严格资格＋澳门／氹仔区域＋无时段），仍属外卖 businessType=1。
        assertDoesNotThrow(() -> AdSimilarAlgorithmParams.validate(v2Supermarket(1)));
        assertDoesNotThrow(() -> AdSimilarAlgorithmParams.validate(v2Supermarket(2)));
        assertTrue(AdSimilarAlgorithmParams.supportsBusinessTarget(v2Supermarket(2), 1, 2));
        assertTrue(AdSimilarAlgorithmParams.supportsBusinessChannel(v2Supermarket(2), 1, "supermarket"));
    }

    @Test
    void supermarketRejectsDeliveryRegionAndTimeSlot() {
        Map<String, Object> params = v2Supermarket(1);
        Map<String, Object> configs = new java.util.HashMap<>(castMap(params.get("businessConfigs")));
        Map<String, Object> sm = new java.util.HashMap<>(castMap(configs.get("1")));
        Map<String, Object> rules = new java.util.HashMap<>(castMap(sm.get("similarRules")));
        rules.put("regionScope", "delivery");
        rules.put("timeSlotPriority", true);
        sm.put("similarRules", rules);
        configs.put("1", sm);
        params.put("businessConfigs", configs);
        assertThrows(BusinessException.class, () -> AdSimilarAlgorithmParams.validate(params));
    }

    @Test
    void supermarketRequiresStrictEligibilityAndRegion() {
        // 超市误用外卖资格 → 拒。
        Map<String, Object> params = v2Supermarket(1);
        Map<String, Object> configs = new java.util.HashMap<>(castMap(params.get("businessConfigs")));
        Map<String, Object> sm = new java.util.HashMap<>(castMap(configs.get("1")));
        sm.put("eligibilityPolicy", "deliveryStatusV1");
        configs.put("1", sm);
        params.put("businessConfigs", configs);
        assertThrows(BusinessException.class, () -> AdSimilarAlgorithmParams.validate(params));
        // 超市缺召回区域 → 拒。
        Map<String, Object> noRegion = v2Supermarket(1);
        Map<String, Object> cfg2 = new java.util.HashMap<>(castMap(noRegion.get("businessConfigs")));
        Map<String, Object> sm2 = new java.util.HashMap<>(castMap(cfg2.get("1")));
        Map<String, Object> rules2 = new java.util.HashMap<>(castMap(sm2.get("similarRules")));
        rules2.remove("groupBuyRegionAreas");
        sm2.put("similarRules", rules2);
        cfg2.put("1", sm2);
        noRegion.put("businessConfigs", cfg2);
        assertThrows(BusinessException.class, () -> AdSimilarAlgorithmParams.validate(noRegion));
    }

    @Test
    void foodStillStoreOnlyWithDeliveryEligibility() {
        // 美食外卖商品 → 拒；food 门店＋外卖资格仍合法。
        Map<String, Object> product = v2();
        Map<String, Object> configs = new java.util.HashMap<>(castMap(product.get("businessConfigs")));
        Map<String, Object> food = new java.util.HashMap<>(castMap(configs.get("1")));
        food.put("targetType", 2);
        configs.put("1", food);
        product.put("businessConfigs", configs);
        assertThrows(BusinessException.class, () -> AdSimilarAlgorithmParams.validate(product));
        assertDoesNotThrow(() -> AdSimilarAlgorithmParams.validate(v2()));
    }
}
