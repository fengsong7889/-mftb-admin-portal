/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service.support;

import com.fasterxml.jackson.core.JsonParser;
import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.mftb.admin.common.BusinessException;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;

/** 标签策略唯一协议：缺键继承、显式 null 关闭闲置清理；不读取算法私有衰变参数。 */
public final class AdTagDecayPolicy {
    public static final int SCHEMA_VERSION = 1;
    public static final Set<String> CHANNELS = Set.of("1", "2", "3");
    public static final Map<String, Integer> DEFAULTS;
    private static final ObjectMapper JSON = new ObjectMapper()
            .enable(JsonParser.Feature.STRICT_DUPLICATE_DETECTION)
            .enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS);

    static {
        Map<String, Integer> defaults = new LinkedHashMap<>();
        defaults.put("merchantDecayDays", 7);
        defaults.put("merchantDecayPoints", 1);
        defaults.put("merchantTagIdleClearDays", 30);
        defaults.put("userDecayDays", 14);
        defaults.put("userDecayPoints", 1);
        defaults.put("userTagIdleClearDays", 30);
        defaults.put("merchantSaturationCap", 50000);
        defaults.put("userSaturationCap", 1000);
        DEFAULTS = java.util.Collections.unmodifiableMap(defaults);
    }

    private AdTagDecayPolicy() { }

    public static ObjectNode defaults() {
        ObjectNode root = JSON.createObjectNode();
        root.set("values", JSON.valueToTree(DEFAULTS));
        root.set("channelOverrides", JSON.createObjectNode());
        return root;
    }

    /** 路由不接受大首页、空频道或旧 RecommendChannel 的团购编码 4。 */
    public static int scopeCode(String scope) {
        if ("global".equals(scope)) return 0;
        if (!CHANNELS.contains(scope == null ? "" : scope)) throw invalid();
        return Integer.parseInt(scope);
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
        exactKeys(root, Set.of("values", "channelOverrides"), true);
        validateValues(root.get("values"), true);
        JsonNode channels = root.get("channelOverrides");
        exactKeys(channels, CHANNELS, false);
        channels.fields().forEachRemaining(entry -> validateValues(entry.getValue(), false));
        return ((ObjectNode) root).deepCopy();
    }

    public static int expectedRevision(JsonNode request) {
        exactKeys(request, Set.of("expectedRevision", "values"), true);
        JsonNode revision = request.get("expectedRevision");
        if (!revision.isIntegralNumber() || !revision.canConvertToInt()
                || revision.intValue() < 1 || revision.intValue() == Integer.MAX_VALUE) throw invalid();
        return revision.intValue();
    }

    public static ObjectNode update(ObjectNode current, String scope, JsonNode values) {
        int code = scopeCode(scope);
        validateValues(values, code == 0);
        ObjectNode next = validate(current);
        if (code == 0) next.set("values", values.deepCopy());
        else {
            ObjectNode overrides = (ObjectNode) next.get("channelOverrides");
            if (values.isEmpty()) overrides.remove(scope);
            else overrides.set(scope, values.deepCopy());
        }
        return next;
    }

    public static ObjectNode effective(ObjectNode root, int channel) {
        String key = Integer.toString(channel);
        if (!CHANNELS.contains(key)) throw invalid();
        ObjectNode checked = validate(root);
        ObjectNode values = ((ObjectNode) checked.get("values")).deepCopy();
        JsonNode overrides = checked.get("channelOverrides").get(key);
        if (overrides != null) overrides.fields().forEachRemaining(entry -> values.set(entry.getKey(), entry.getValue()));
        return values;
    }

    public static void validateValues(JsonNode values, boolean complete) {
        exactKeys(values, DEFAULTS.keySet(), complete);
        values.fields().forEachRemaining(entry -> {
            String key = entry.getKey();
            JsonNode value = entry.getValue();
            if (key.endsWith("IdleClearDays") && value.isNull()) return;
            int min = key.endsWith("SaturationCap") ? 10 : 1;
            int max = key.endsWith("SaturationCap") ? 100000 : key.endsWith("Points") ? 100 : 365;
            if (!value.isIntegralNumber() || !value.canConvertToInt()
                    || value.intValue() < min || value.intValue() > max) throw invalid();
        });
    }

    private static void exactKeys(JsonNode node, Set<String> allowed, boolean complete) {
        if (node == null || !node.isObject() || (complete && node.size() != allowed.size())) throw invalid();
        node.fieldNames().forEachRemaining(key -> { if (!allowed.contains(key)) throw invalid(); });
    }

    public static BusinessException invalid() {
        return new BusinessException(422, "標籤衰變策略格式或取值無效");
    }
}
