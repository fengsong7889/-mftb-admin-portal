/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
package com.mftb.admin.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.service.support.AdTagDecayPolicy;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.*;

class AdTagDecayPolicyTest {
    private final ObjectMapper json = new ObjectMapper();

    @Test
    void defaultsAndChannelsHaveStableSemantics() {
        var root = AdTagDecayPolicy.defaults();
        assertEquals(8, root.get("values").size());
        assertEquals(7, root.at("/values/merchantDecayDays").asInt());
        assertEquals(14, root.at("/values/userDecayDays").asInt());
        assertEquals(50000, root.at("/values/merchantSaturationCap").asInt());
        for (int channel : new int[]{1, 2, 3}) assertEquals(root.get("values"), AdTagDecayPolicy.effective(root, channel));
        for (int channel : new int[]{0, -1, 4}) assertThrows(BusinessException.class, () -> AdTagDecayPolicy.effective(root, channel));
        for (String scope : new String[]{"", "01", "4", "home", "food"}) assertThrows(BusinessException.class, () -> AdTagDecayPolicy.scopeCode(scope));
    }

    @Test
    void partialOverrideAndExplicitNullDoNotLeakAcrossChannels() {
        var base = AdTagDecayPolicy.defaults();
        var patch = json.createObjectNode().put("userDecayDays", 40).putNull("userTagIdleClearDays");
        var changed = AdTagDecayPolicy.update(base, "3", patch);
        assertEquals(40, AdTagDecayPolicy.effective(changed, 3).get("userDecayDays").intValue());
        assertTrue(AdTagDecayPolicy.effective(changed, 3).get("userTagIdleClearDays").isNull());
        assertEquals(base.get("values"), AdTagDecayPolicy.effective(changed, 1));
        assertEquals(base.get("values"), AdTagDecayPolicy.effective(changed, 2));
        assertTrue(base.get("channelOverrides").isEmpty());
        var defaults = ((ObjectNode) base.get("values")).deepCopy().put("userDecayDays", 20);
        changed = AdTagDecayPolicy.update(changed, "global", defaults);
        assertEquals(40, AdTagDecayPolicy.effective(changed, 3).get("userDecayDays").intValue());
        assertEquals(20, AdTagDecayPolicy.effective(changed, 1).get("userDecayDays").intValue());
        var restored = AdTagDecayPolicy.update(changed, "3", json.createObjectNode());
        assertFalse(restored.get("channelOverrides").has("3"));
        assertEquals(defaults, AdTagDecayPolicy.effective(restored, 3));
    }

    @Test
    void everyFieldRejectsWrongTypesAndBoundaryViolations() {
        for (String key : AdTagDecayPolicy.DEFAULTS.keySet()) {
            for (var value : new com.fasterxml.jackson.databind.JsonNode[]{json.valueToTree(-1), json.valueToTree(0),
                    json.valueToTree(100001), json.valueToTree(1.5), json.valueToTree("14"), json.valueToTree(true), json.createArrayNode()}) {
                var patch = json.createObjectNode().set(key, value);
                assertThrows(BusinessException.class, () -> AdTagDecayPolicy.validateValues(patch, false), key);
            }
            if (!key.endsWith("IdleClearDays")) assertThrows(BusinessException.class,
                    () -> AdTagDecayPolicy.validateValues(json.createObjectNode().putNull(key), false));
        }
        assertThrows(BusinessException.class, () -> AdTagDecayPolicy.validateValues(json.createObjectNode().put("unknown", 1), false));
        assertThrows(BusinessException.class, () -> AdTagDecayPolicy.validateValues(json.createObjectNode(), true));
        assertThrows(BusinessException.class, () -> AdTagDecayPolicy.validateValues(null, false));
    }

    @Test
    void requestRequiresStrictRevisionAndOnlyExpectedKeys() {
        ObjectNode request = json.createObjectNode().put("expectedRevision", 1);
        request.set("values", json.createObjectNode());
        assertEquals(1, AdTagDecayPolicy.expectedRevision(request));
        request.put("expectedRevision", 1.5);
        assertThrows(BusinessException.class, () -> AdTagDecayPolicy.expectedRevision(request));
        request.put("expectedRevision", "1");
        assertThrows(BusinessException.class, () -> AdTagDecayPolicy.expectedRevision(request));
        request.put("expectedRevision", 1).put("updatedBy", "spoofed");
        assertThrows(BusinessException.class, () -> AdTagDecayPolicy.expectedRevision(request));
    }

    @Test
    void v2HasOnlyThreeScoringFieldsAndLegacyUpdatesPreserveThem() {
        var root = AdTagDecayPolicy.upgrade(AdTagDecayPolicy.defaults());
        assertEquals(3, root.get("scoringValues").size());
        var changed = AdTagDecayPolicy.updateV2(root, "3", json.createObjectNode(),
                json.createObjectNode().put("userFavoriteMerchantTagPoints", 4));
        var legacy = AdTagDecayPolicy.update(changed, "3", json.createObjectNode().put("userDecayDays", 21));
        assertEquals(changed.get("scoringValues"), legacy.get("scoringValues"));
        assertEquals(changed.get("channelScoringOverrides"), legacy.get("channelScoringOverrides"));
        assertEquals(4, AdTagDecayPolicy.effectiveScoring(legacy, 3).get("userFavoriteMerchantTagPoints").asInt());
        assertEquals(1, AdTagDecayPolicy.effectiveScoring(legacy, 1).get("userFavoriteMerchantTagPoints").asInt());
        assertEquals(root.get("scoringValues"), AdTagDecayPolicy.effectiveScoring(
                AdTagDecayPolicy.updateV2(legacy, "3", json.createObjectNode(), json.createObjectNode()), 3));
    }

    @Test
    void v2RejectsUnknownBehaviorsPartialDefaultsNullAndInvalidNumbers() {
        for (String name : AdTagDecayPolicy.SCORING_DEFAULTS.keySet()) {
            for (var value : new com.fasterxml.jackson.databind.JsonNode[]{json.valueToTree(0), json.valueToTree(-1),
                    json.valueToTree(101), json.valueToTree(1.5), json.valueToTree("1"), json.nullNode(), json.valueToTree(true)}) {
                assertThrows(BusinessException.class, () -> AdTagDecayPolicy.validateScoringValues(json.createObjectNode().set(name, value), false));
            }
            assertDoesNotThrow(() -> AdTagDecayPolicy.validateScoringValues(json.createObjectNode().put(name, 100), false));
        }
        assertThrows(BusinessException.class, () -> AdTagDecayPolicy.validateScoringValues(json.createObjectNode().put("clickPoints", 1), false));
        assertThrows(BusinessException.class, () -> AdTagDecayPolicy.validateScoringValues(json.createObjectNode(), true));
        var incomplete = AdTagDecayPolicy.upgrade(AdTagDecayPolicy.defaults());
        incomplete.remove("scoringValues");
        assertThrows(BusinessException.class, () -> AdTagDecayPolicy.validate(incomplete));
        assertThrows(BusinessException.class, () -> AdTagDecayPolicy.parseStored(AdTagDecayPolicy.defaults().toString(), 2));
        assertThrows(BusinessException.class, () -> AdTagDecayPolicy.parseStored(AdTagDecayPolicy.upgrade(AdTagDecayPolicy.defaults()).toString(), 1));
        var request = json.createObjectNode().put("expectedRevision", 1);
        request.set("values", json.createObjectNode());
        assertThrows(BusinessException.class, () -> AdTagDecayPolicy.expectedRevision(request, true));
        request.set("scoringValues", json.createObjectNode());
        assertEquals(1, AdTagDecayPolicy.expectedRevision(request, true));
        request.put("updatedBy", "spoofed");
        assertThrows(BusinessException.class, () -> AdTagDecayPolicy.expectedRevision(request, true));
    }

    @Test
    void persistedJsonRejectsDuplicatesTrailingDataAndUnknownChannels() {
        assertThrows(BusinessException.class, () -> AdTagDecayPolicy.parse("{\"values\":{},\"values\":{},\"channelOverrides\":{}}"));
        assertThrows(BusinessException.class, () -> AdTagDecayPolicy.parse(AdTagDecayPolicy.defaults() + " {}"));
        var root = AdTagDecayPolicy.defaults();
        ((ObjectNode) root.get("channelOverrides")).set("4", json.createObjectNode());
        assertThrows(BusinessException.class, () -> AdTagDecayPolicy.validate(root));
    }

    @Test
    void v3GivesEveryBusinessACompleteIndependentSetAndRejectsGlobalScope() {
        var root = AdTagDecayPolicy.v3Defaults();
        assertEquals(3, root.get("channelValues").size());
        assertEquals(8, root.get("channelValues").get("1").size());
        assertEquals(4, root.get("channelScoring").get("1").size());
        assertTrue(root.at("/channelScoring/2/" + AdTagDecayPolicy.ORDER_TAG_CAP_KEY).isNull());
        assertEquals(7, AdTagDecayPolicy.channelValues(root, 3).get("merchantDecayDays").asInt());
        for (int channel : new int[]{0, 4}) assertThrows(BusinessException.class, () -> AdTagDecayPolicy.channelValues(root, channel));
        for (String scope : new String[]{"global", "", "01", "4", "home"}) assertThrows(BusinessException.class, () -> AdTagDecayPolicy.channelCode(scope));
    }

    @Test
    void v3UpdateOnlyTouchesTheSavedBusinessAndRequiresCompleteGroups() {
        var base = AdTagDecayPolicy.v3Defaults();
        var values = ((ObjectNode) base.get("channelValues").get("3")).deepCopy().put("userDecayDays", 45).putNull("userTagIdleClearDays");
        var scoring = ((ObjectNode) base.get("channelScoring").get("3")).deepCopy().put("userOrderTagCapLimit", 5);
        var next = AdTagDecayPolicy.updateV3(base, "3", values, scoring);
        assertEquals(45, AdTagDecayPolicy.channelValues(next, 3).get("userDecayDays").asInt());
        assertTrue(AdTagDecayPolicy.channelValues(next, 3).get("userTagIdleClearDays").isNull());
        assertEquals(5, AdTagDecayPolicy.channelScoring(next, 3).get(AdTagDecayPolicy.ORDER_TAG_CAP_KEY).asInt());
        assertEquals(14, AdTagDecayPolicy.channelValues(next, 1).get("userDecayDays").asInt());
        assertTrue(AdTagDecayPolicy.channelScoring(next, 2).get(AdTagDecayPolicy.ORDER_TAG_CAP_KEY).isNull());
        assertThrows(BusinessException.class, () -> AdTagDecayPolicy.updateV3(base, "global", values, scoring));
        assertThrows(BusinessException.class, () -> AdTagDecayPolicy.updateV3(base, "3", json.createObjectNode().put("userDecayDays", 45), scoring));
        assertThrows(BusinessException.class, () -> AdTagDecayPolicy.updateV3(base, "3", values, json.createObjectNode().put("userOrderProductPoints", 1)));
    }

    @Test
    void v3CapIsNullableButNeverZeroFraudulentOrMissing() {
        AdTagDecayPolicy.validateScoringV3(AdTagDecayPolicy.scoringV3Defaults());
        for (var value : new com.fasterxml.jackson.databind.JsonNode[]{json.valueToTree(0), json.valueToTree(101),
                json.valueToTree(1.5), json.valueToTree("3"), json.valueToTree(true)}) {
            var scoring = AdTagDecayPolicy.scoringV3Defaults().set(AdTagDecayPolicy.ORDER_TAG_CAP_KEY, value);
            assertThrows(BusinessException.class, () -> AdTagDecayPolicy.validateScoringV3(scoring));
        }
        var missing = AdTagDecayPolicy.scoringV3Defaults();
        missing.remove(AdTagDecayPolicy.ORDER_TAG_CAP_KEY);
        assertThrows(BusinessException.class, () -> AdTagDecayPolicy.validateScoringV3(missing));
        var pointsNull = AdTagDecayPolicy.scoringV3Defaults();
        pointsNull.putNull("userOrderProductPoints");
        assertThrows(BusinessException.class, () -> AdTagDecayPolicy.validateScoringV3(pointsNull));
    }

    @Test
    void v3FlattensLegacyInheritanceWithoutLeakingAcrossBusinesses() {
        var legacy = AdTagDecayPolicy.updateV2(AdTagDecayPolicy.upgrade(AdTagDecayPolicy.defaults()), "3",
                json.createObjectNode().put("userDecayDays", 45).putNull("userTagIdleClearDays"),
                json.createObjectNode().put("userFavoriteMerchantTagPoints", 7));
        var flat = AdTagDecayPolicy.upgradeToV3(legacy);
        assertEquals(45, AdTagDecayPolicy.channelValues(flat, 3).get("userDecayDays").asInt());
        assertTrue(AdTagDecayPolicy.channelValues(flat, 3).get("userTagIdleClearDays").isNull());
        assertEquals(14, AdTagDecayPolicy.channelValues(flat, 1).get("userDecayDays").asInt());
        assertEquals(7, AdTagDecayPolicy.channelScoring(flat, 3).get("userFavoriteMerchantTagPoints").asInt());
        assertTrue(AdTagDecayPolicy.channelScoring(flat, 1).get(AdTagDecayPolicy.ORDER_TAG_CAP_KEY).isNull());
        assertEquals(flat, AdTagDecayPolicy.parseStored(flat.toString(), AdTagDecayPolicy.SCHEMA_VERSION_V3));
        assertThrows(BusinessException.class, () -> AdTagDecayPolicy.parseStored(flat.toString(), AdTagDecayPolicy.SCHEMA_VERSION_V2));
        assertThrows(BusinessException.class, () -> AdTagDecayPolicy.parseStored(AdTagDecayPolicy.defaults().toString(), AdTagDecayPolicy.SCHEMA_VERSION_V3));
        assertThrows(BusinessException.class, () -> AdTagDecayPolicy.validateV3(AdTagDecayPolicy.defaults()));
    }

    @Test
    void windowKeysAreOptionalTolerantAndNullOmittedOnWrite() {
        var base = AdTagDecayPolicy.v3Defaults();
        var values = ((ObjectNode) base.get("channelValues").get("1")).deepCopy();
        // 缺席合法（tolerant-read），旧文档无需回填
        assertDoesNotThrow(() -> AdTagDecayPolicy.validateValues(values, true));
        assertFalse(values.has("merchantScoreWindowDays"));
        // null 合法（不启用）
        var nullWindow = values.deepCopy().putNull("merchantScoreWindowDays");
        assertDoesNotThrow(() -> AdTagDecayPolicy.validateValues(nullWindow, true));
        // 1–365 整数合法
        var enabled = values.deepCopy().put("merchantScoreWindowDays", 30).put("userScoreWindowDays", 60);
        assertDoesNotThrow(() -> AdTagDecayPolicy.validateValues(enabled, true));
        // 越界/非整数拒绝
        for (var bad : new com.fasterxml.jackson.databind.JsonNode[]{json.valueToTree(0), json.valueToTree(366),
                json.valueToTree(1.5), json.valueToTree("30"), json.valueToTree(true)}) {
            var patch = values.deepCopy().set("merchantScoreWindowDays", bad);
            assertThrows(BusinessException.class, () -> AdTagDecayPolicy.validateValues(patch, true));
        }
        var scoring = ((ObjectNode) base.get("channelScoring").get("1")).deepCopy();
        // 写入：非 null 保留，且不泄露到其他频道
        var next = AdTagDecayPolicy.updateV3(base, "1", enabled, scoring);
        assertEquals(30, AdTagDecayPolicy.channelValues(next, 1).get("merchantScoreWindowDays").asInt());
        assertEquals(60, AdTagDecayPolicy.channelValues(next, 1).get("userScoreWindowDays").asInt());
        assertFalse(AdTagDecayPolicy.channelValues(next, 2).has("merchantScoreWindowDays"));
        assertDoesNotThrow(() -> AdTagDecayPolicy.parseStored(next.toString(), AdTagDecayPolicy.SCHEMA_VERSION_V3));
        // 写入：null 省略键，存储形状回到改造前（8 键）
        var off = values.deepCopy().putNull("merchantScoreWindowDays").putNull("userScoreWindowDays");
        var reverted = AdTagDecayPolicy.updateV3(next, "1", off, scoring);
        assertFalse(AdTagDecayPolicy.channelValues(reverted, 1).has("merchantScoreWindowDays"));
        assertFalse(AdTagDecayPolicy.channelValues(reverted, 1).has("userScoreWindowDays"));
        assertEquals(8, AdTagDecayPolicy.channelValues(reverted, 1).size());
    }

    @Test
    void contentProfileKeyIsOptionalNullableBooleanAndNullOmittedOnWrite() {
        var base = AdTagDecayPolicy.v3Defaults();
        var values = ((ObjectNode) base.get("channelValues").get("1")).deepCopy();
        // 缺席/null/false/true 均合法
        assertDoesNotThrow(() -> AdTagDecayPolicy.validateValues(values, true));
        assertDoesNotThrow(() -> AdTagDecayPolicy.validateValues(values.deepCopy().putNull("merchantContentProfileEnabled"), true));
        assertDoesNotThrow(() -> AdTagDecayPolicy.validateValues(values.deepCopy().put("merchantContentProfileEnabled", false), true));
        var enabled = values.deepCopy().put("merchantContentProfileEnabled", true);
        assertDoesNotThrow(() -> AdTagDecayPolicy.validateValues(enabled, true));
        // 非布尔拒绝
        assertThrows(BusinessException.class, () -> AdTagDecayPolicy.validateValues(values.deepCopy().put("merchantContentProfileEnabled", "true"), true));
        assertThrows(BusinessException.class, () -> AdTagDecayPolicy.validateValues(values.deepCopy().put("merchantContentProfileEnabled", 1), true));
        var scoring = ((ObjectNode) base.get("channelScoring").get("1")).deepCopy();
        var next = AdTagDecayPolicy.updateV3(base, "1", enabled, scoring);
        assertTrue(AdTagDecayPolicy.channelValues(next, 1).get("merchantContentProfileEnabled").asBoolean());
        // null 写入省略键，形状回退
        var off = values.deepCopy().putNull("merchantContentProfileEnabled");
        var reverted = AdTagDecayPolicy.updateV3(next, "1", off, scoring);
        assertFalse(AdTagDecayPolicy.channelValues(reverted, 1).has("merchantContentProfileEnabled"));
    }
}