/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
package com.mftb.admin.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.service.support.ProductTagScoringPolicy;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.*;

class ProductTagScoringPolicyTest {
    private final ObjectMapper json = new ObjectMapper();

    @Test
    void defaultsAreCompleteAndStoredShapeRoundTrips() {
        ObjectNode defaults = ProductTagScoringPolicy.defaults();
        assertEquals(5, defaults.get("values").size());
        assertEquals(1, defaults.get("values").get("productOrderItemPoints").intValue());
        assertEquals(50000, defaults.get("values").get("productSaturationCap").intValue());
        ObjectNode restored = ProductTagScoringPolicy.parseStored(defaults.toString(), ProductTagScoringPolicy.SCHEMA_VERSION);
        assertEquals(defaults.get("values"), restored);
    }

    @Test
    void rejectsMissingUnknownAndOutOfRangeValues() {
        ObjectNode values = (ObjectNode) ProductTagScoringPolicy.defaults().get("values");
        assertDoesNotThrow(() -> ProductTagScoringPolicy.validateValues(values));
        assertThrows(BusinessException.class, () -> ProductTagScoringPolicy.validateValues(json.createObjectNode()));
        ObjectNode unknown = values.deepCopy();
        unknown.put("merchantOrderItemPoints", 1);
        assertThrows(BusinessException.class, () -> ProductTagScoringPolicy.validateValues(unknown));
        ObjectNode zero = values.deepCopy();
        zero.put("productOrderItemPoints", 0);
        assertThrows(BusinessException.class, () -> ProductTagScoringPolicy.validateValues(zero));
        ObjectNode tooLarge = values.deepCopy();
        tooLarge.put("productSaturationCap", 100001);
        assertThrows(BusinessException.class, () -> ProductTagScoringPolicy.validateValues(tooLarge));
        ObjectNode noCleanup = values.deepCopy();
        noCleanup.putNull("productTagIdleClearDays");
        assertDoesNotThrow(() -> ProductTagScoringPolicy.validateValues(noCleanup));
    }

    @Test
    void requestRequiresExpectedRevisionAndCompleteValues() {
        ObjectNode values = (ObjectNode) ProductTagScoringPolicy.defaults().get("values");
        ObjectNode request = json.createObjectNode();
        request.put("expectedRevision", 1);
        request.set("values", values);
        assertEquals(1, ProductTagScoringPolicy.expectedRevision(request));
        ObjectNode extra = request.deepCopy();
        extra.put("scope", 3);
        assertThrows(BusinessException.class, () -> ProductTagScoringPolicy.expectedRevision(extra));
        ObjectNode badRevision = request.deepCopy();
        badRevision.put("expectedRevision", 0);
        assertThrows(BusinessException.class, () -> ProductTagScoringPolicy.expectedRevision(badRevision));
    }

    @Test
    void windowKeyIsOptionalTolerantAndNullOmittedOnWrite() {
        ObjectNode values = (ObjectNode) ProductTagScoringPolicy.defaults().get("values");
        // 缺席合法（tolerant-read）
        assertDoesNotThrow(() -> ProductTagScoringPolicy.validateValues(values));
        assertFalse(values.has("productScoreWindowDays"));
        // null 合法（不启用）
        ObjectNode nullWindow = values.deepCopy().putNull("productScoreWindowDays");
        assertDoesNotThrow(() -> ProductTagScoringPolicy.validateValues(nullWindow));
        // 1–365 整数合法
        ObjectNode enabled = values.deepCopy().put("productScoreWindowDays", 30);
        assertDoesNotThrow(() -> ProductTagScoringPolicy.validateValues(enabled));
        // 越界/非整数拒绝
        for (var bad : new com.fasterxml.jackson.databind.JsonNode[]{json.valueToTree(0), json.valueToTree(366),
                json.valueToTree(1.5), json.valueToTree("30"), json.valueToTree(true)}) {
            ObjectNode patch = values.deepCopy().set("productScoreWindowDays", bad);
            assertThrows(BusinessException.class, () -> ProductTagScoringPolicy.validateValues(patch));
        }
        // 写入：非 null 保留；null 省略键，形状回到改造前（5 键）
        ObjectNode kept = ProductTagScoringPolicy.update(values, enabled);
        assertEquals(30, kept.get("productScoreWindowDays").asInt());
        ObjectNode reverted = ProductTagScoringPolicy.update(kept, nullWindow);
        assertFalse(reverted.has("productScoreWindowDays"));
        assertEquals(5, reverted.size());
        // parseStored 兼容旧文档（5 键）与新文档（6 键）
        assertDoesNotThrow(() -> ProductTagScoringPolicy.parseStored(ProductTagScoringPolicy.defaults().toString(), ProductTagScoringPolicy.SCHEMA_VERSION));
        ObjectNode wrapped = ProductTagScoringPolicy.defaults();
        wrapped.set("values", enabled);
        assertDoesNotThrow(() -> ProductTagScoringPolicy.parseStored(wrapped.toString(), ProductTagScoringPolicy.SCHEMA_VERSION));
    }
}
