/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service.support;

import com.fasterxml.jackson.core.JsonParser;
import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.mftb.admin.common.BusinessException;

import java.util.HashSet;
import java.util.Map;
import java.util.Set;

/**
 * 商品标签计分策略独立协议。
 *
 * <p>与门店/用户标签策略刻意分离：商品投流候选实体是商品，不能复用门店聚合标签分。
 * 本协议只描述配置契约，不宣称订单累计、衰减或推荐执行已经接入。</p>
 */
public final class ProductTagScoringPolicy {
    public static final int SCHEMA_VERSION = 1;
    public static final String POLICY_TABLE = "biz_ad_product_tag_policy";
    public static final String REVISION_TABLE = "biz_ad_product_tag_revision";

    public static final Map<String, Integer> DEFAULTS = Map.of(
            "productOrderItemPoints", 1,
            "productDecayDays", 7,
            "productDecayPoints", 1,
            "productTagIdleClearDays", 30,
            "productSaturationCap", 50000
    );
    public static final Set<String> KEYS = DEFAULTS.keySet();
    /** 商品计分窗口可选键：缺席或 null＝不启用＝现行为；非 null 须 1–365 整数。写入时 null 一律省略键。 */
    public static final String WINDOW_KEY = "productScoreWindowDays";
    private static final ObjectMapper JSON = new ObjectMapper()
            .enable(JsonParser.Feature.STRICT_DUPLICATE_DETECTION)
            .enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS);

    private ProductTagScoringPolicy() { }

    public static ObjectNode defaults() {
        ObjectNode root = JSON.createObjectNode();
        root.set("values", JSON.valueToTree(DEFAULTS));
        return root;
    }

    public static ObjectNode parseStored(String text, int schemaVersion) {
        if (schemaVersion != SCHEMA_VERSION) throw invalid();
        try {
            if (text == null || text.length() > 16384) throw invalid();
            ObjectNode root = validate(JSON.readTree(text));
            JsonNode values = root.get("values");
            if (values == null) throw invalid();
            return values.deepCopy();
        } catch (BusinessException ex) {
            throw ex;
        } catch (Exception ex) {
            throw invalid();
        }
    }

    public static ObjectNode parse(String text) {
        try {
            if (text == null || text.length() > 16384) throw invalid();
            return validate(JSON.readTree(text));
        } catch (BusinessException ex) {
            throw ex;
        } catch (Exception ex) {
            throw invalid();
        }
    }

    public static ObjectNode validate(JsonNode root) {
        exactKeys(root, Set.of("values"), true);
        validateValues(root.get("values"));
        return ((ObjectNode) root).deepCopy();
    }

    public static void validateValues(JsonNode values) {
        if (values == null || !values.isObject()) throw invalid();
        // 必填五项＋可选窗口键；未知键拒绝，窗口键缺席合法（tolerant-read）。
        Set<String> allowed = new HashSet<>(KEYS);
        allowed.add(WINDOW_KEY);
        values.fieldNames().forEachRemaining(key -> { if (!allowed.contains(key)) throw invalid(); });
        for (String required : KEYS) if (!values.has(required)) throw invalid();
        values.fields().forEachRemaining(entry -> {
            String key = entry.getKey();
            JsonNode value = entry.getValue();
            if ((key.equals("productTagIdleClearDays") || key.equals(WINDOW_KEY)) && value.isNull()) return;
            int min = key.equals("productSaturationCap") ? 10 : 1;
            int max = key.equals("productSaturationCap") ? 100000 : key.endsWith("Points") ? 100 : 365;
            if (!value.isIntegralNumber() || !value.canConvertToInt()
                    || value.intValue() < min || value.intValue() > max) throw invalid();
        });
    }

    public static int expectedRevision(JsonNode request) {
        exactKeys(request, Set.of("expectedRevision", "values"), true);
        JsonNode revision = request.get("expectedRevision");
        if (!revision.isIntegralNumber() || !revision.canConvertToInt()
                || revision.intValue() < 1 || revision.intValue() == Integer.MAX_VALUE) throw invalid();
        return revision.intValue();
    }

    public static ObjectNode update(ObjectNode currentValues, JsonNode nextValues) {
        validateValues(nextValues);
        ObjectNode stored = nextValues.deepCopy();
        // 写入规则：窗口 null＝键缺席，存储文档形状可回退。
        if (stored.has(WINDOW_KEY) && stored.get(WINDOW_KEY).isNull()) stored.remove(WINDOW_KEY);
        return stored;
    }

    private static void exactKeys(JsonNode node, Set<String> allowed, boolean complete) {
        if (node == null || !node.isObject() || (complete && node.size() != allowed.size())) throw invalid();
        node.fieldNames().forEachRemaining(key -> { if (!allowed.contains(key)) throw invalid(); });
    }

    public static BusinessException invalid() {
        return new BusinessException(422, "商品標籤計分策略格式或取值無效");
    }
}
