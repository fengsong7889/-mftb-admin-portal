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

import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;

/** 标签策略唯一协议：v3 起三个业务各自持有完整参数；v1/v2 的全局加继承结构仅供迁移与历史读取。 */
public final class AdTagDecayPolicy {
    public static final int SCHEMA_VERSION = 1;
    public static final int SCHEMA_VERSION_V2 = 2;
    public static final int SCHEMA_VERSION_V3 = 3;
    public static final Map<String, Integer> SCORING_DEFAULTS = Map.of(
            "merchantOrderItemPoints", 1, "userOrderProductPoints", 1, "userFavoriteMerchantTagPoints", 1);
    /** 用户侧「同订单商品同标签加分上限」键：null 表示不启用上限，沿用闲置清理的显式 null 口径。 */
    public static final String ORDER_TAG_CAP_KEY = "userOrderTagCapLimit";
    /** 计分窗口可选键：缺席或 null＝不启用＝现行为；非 null 须 1–365 整数。写入时 null 一律省略键（存储形状可回退）。 */
    public static final Set<String> WINDOW_KEYS = Set.of("merchantScoreWindowDays", "userScoreWindowDays");
    /** 内容化供给画像（商家冷启动）可选布尔键：缺席/null/false＝不启用；true 启用商品目录标签 TF×IDF 推导（仅无成交有效标签时生效）。 */
    public static final String CONTENT_PROFILE_KEY = "merchantContentProfileEnabled";
    public static final Set<String> SCORING_V3_KEYS = Set.of(
            "merchantOrderItemPoints", "userOrderProductPoints", "userFavoriteMerchantTagPoints", ORDER_TAG_CAP_KEY);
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
        boolean v2 = root != null && (root.has("scoringValues") || root.has("channelScoringOverrides"));
        exactKeys(root, v2 ? Set.of("values", "channelOverrides", "scoringValues", "channelScoringOverrides")
                : Set.of("values", "channelOverrides"), true);
        validateValues(root.get("values"), true);
        JsonNode channels = root.get("channelOverrides");
        exactKeys(channels, CHANNELS, false);
        channels.fields().forEachRemaining(entry -> validateValues(entry.getValue(), false));
        if (v2) {
            validateScoringValues(root.get("scoringValues"), true);
            JsonNode scoringChannels = root.get("channelScoringOverrides");
            exactKeys(scoringChannels, CHANNELS, false);
            scoringChannels.fields().forEachRemaining(entry -> validateScoringValues(entry.getValue(), false));
        }
        return ((ObjectNode) root).deepCopy();
    }

    /** 列版本与 JSON 结构必须一致，不能把损坏的 v2 当作旧版本补默认值。 */
    public static ObjectNode parseStored(String text, int schemaVersion) {
        if (schemaVersion == SCHEMA_VERSION_V3) {
            try {
                if (text == null || text.length() > 16384) throw invalid();
                return validateV3(JSON.readTree(text));
            } catch (BusinessException ex) {
                throw ex;
            } catch (Exception ex) {
                throw invalid();
            }
        }
        ObjectNode root = parse(text);
        if ((schemaVersion != SCHEMA_VERSION && schemaVersion != SCHEMA_VERSION_V2)
                || root.has("scoringValues") != (schemaVersion == SCHEMA_VERSION_V2)) throw invalid();
        return root;
    }

    /** 仅迁移或读取历史 v1 快照时补齐三个 +1；不会覆盖既有 v2 值。 */
    public static ObjectNode upgrade(JsonNode current) {
        ObjectNode next = validate(current);
        if (!next.has("scoringValues")) {
            next.set("scoringValues", JSON.valueToTree(SCORING_DEFAULTS));
            next.set("channelScoringOverrides", JSON.createObjectNode());
        }
        return next;
    }

    public static int expectedRevision(JsonNode request) {
        return expectedRevision(request, false);
    }

    public static int expectedRevision(JsonNode request, boolean v2) {
        exactKeys(request, v2 ? Set.of("expectedRevision", "values", "scoringValues") : Set.of("expectedRevision", "values"), true);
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

    public static ObjectNode updateV2(ObjectNode current, String scope, JsonNode values, JsonNode scoringValues) {
        int code = scopeCode(scope);
        validateScoringValues(scoringValues, code == 0);
        ObjectNode next = update(upgrade(current), scope, values);
        if (code == 0) next.set("scoringValues", scoringValues.deepCopy());
        else {
            ObjectNode overrides = (ObjectNode) next.get("channelScoringOverrides");
            if (scoringValues.isEmpty()) overrides.remove(scope);
            else overrides.set(scope, scoringValues.deepCopy());
        }
        return next;
    }

    public static ObjectNode effectiveScoring(ObjectNode root, int channel) {
        String key = Integer.toString(channel);
        if (!CHANNELS.contains(key)) throw invalid();
        ObjectNode checked = upgrade(root);
        ObjectNode values = ((ObjectNode) checked.get("scoringValues")).deepCopy();
        JsonNode overrides = checked.get("channelScoringOverrides").get(key);
        if (overrides != null) overrides.fields().forEachRemaining(entry -> values.set(entry.getKey(), entry.getValue()));
        return values;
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
        if (values == null || !values.isObject()) throw invalid();
        // 必填八项衰变键＋可选窗口键；未知键一律拒绝。complete 时必填键必须齐备，窗口键缺席合法（tolerant-read）。
        Set<String> allowed = new HashSet<>(DEFAULTS.keySet());
        allowed.addAll(WINDOW_KEYS);
        allowed.add(CONTENT_PROFILE_KEY);
        values.fieldNames().forEachRemaining(key -> { if (!allowed.contains(key)) throw invalid(); });
        if (complete) {
            for (String required : DEFAULTS.keySet()) if (!values.has(required)) throw invalid();
        }
        values.fields().forEachRemaining(entry -> {
            String key = entry.getKey();
            JsonNode value = entry.getValue();
            // 内容画像开关：可空布尔，不走数值区间校验。
            if (key.equals(CONTENT_PROFILE_KEY)) {
                if (!value.isNull() && !value.isBoolean()) throw invalid();
                return;
            }
            if ((key.endsWith("IdleClearDays") || WINDOW_KEYS.contains(key)) && value.isNull()) return;
            int min = key.endsWith("SaturationCap") ? 10 : 1;
            int max = key.endsWith("SaturationCap") ? 100000 : key.endsWith("Points") ? 100 : 365;
            if (!value.isIntegralNumber() || !value.canConvertToInt()
                    || value.intValue() < min || value.intValue() > max) throw invalid();
        });
    }

    public static void validateScoringValues(JsonNode values, boolean complete) {
        exactKeys(values, SCORING_DEFAULTS.keySet(), complete);
        values.elements().forEachRemaining(value -> {
            if (!value.isIntegralNumber() || !value.canConvertToInt() || value.intValue() < 1 || value.intValue() > 100) throw invalid();
        });
    }

    private static void exactKeys(JsonNode node, Set<String> allowed, boolean complete) {
        if (node == null || !node.isObject() || (complete && node.size() != allowed.size())) throw invalid();
        node.fieldNames().forEachRemaining(key -> { if (!allowed.contains(key)) throw invalid(); });
    }

    public static BusinessException invalid() {
        return new BusinessException(422, "標籤衰變策略格式或取值無效");
    }

    /** v3 默认文档：三个业务各一套完整参数，不再存在全局层。 */
    public static ObjectNode v3Defaults() {
        ObjectNode root = JSON.createObjectNode();
        ObjectNode values = JSON.createObjectNode();
        ObjectNode scoring = JSON.createObjectNode();
        for (String channel : CHANNELS) {
            values.set(channel, JSON.valueToTree(DEFAULTS));
            scoring.set(channel, scoringV3Defaults());
        }
        root.set("channelValues", values);
        root.set("channelScoring", scoring);
        return root;
    }

    /** 上限默认关闭（显式 null），保证迁移后行为与改造前一致。 */
    public static ObjectNode scoringV3Defaults() {
        ObjectNode scoring = JSON.valueToTree(SCORING_DEFAULTS);
        scoring.putNull(ORDER_TAG_CAP_KEY);
        return scoring;
    }

    /** v3 只接受业务频道 1/2/3；全局作用域已随去全局层废弃。 */
    public static int channelCode(String scope) {
        if (!CHANNELS.contains(scope == null ? "" : scope)) throw invalid();
        return Integer.parseInt(scope);
    }

    /** v3 要求三个业务齐备且各自完整，缺任何一频道都会拒绝，不提供隐式兜底。 */
    public static ObjectNode validateV3(JsonNode root) {
        exactKeys(root, Set.of("channelValues", "channelScoring"), true);
        JsonNode values = root.get("channelValues");
        exactKeys(values, CHANNELS, true);
        values.fields().forEachRemaining(entry -> validateValues(entry.getValue(), true));
        JsonNode scoring = root.get("channelScoring");
        exactKeys(scoring, CHANNELS, true);
        scoring.fields().forEachRemaining(entry -> validateScoringV3(entry.getValue()));
        return ((ObjectNode) root).deepCopy();
    }

    /** 四项必须齐全：三项加分 1–100；上限为 1–100 整数或显式 null（关闭）。 */
    public static void validateScoringV3(JsonNode values) {
        exactKeys(values, SCORING_V3_KEYS, true);
        values.fields().forEachRemaining(entry -> {
            JsonNode value = entry.getValue();
            if (value.isNull()) {
                if (!ORDER_TAG_CAP_KEY.equals(entry.getKey())) throw invalid();
                return;
            }
            if (!value.isIntegralNumber() || !value.canConvertToInt() || value.intValue() < 1 || value.intValue() > 100) throw invalid();
        });
    }

    /** 把 v1/v2 的「全局 + 频道差量」展平成 v3 的每频道完整值；历史原快照不被改写。 */
    public static ObjectNode upgradeToV3(JsonNode legacy) {
        ObjectNode checked = validate(legacy);
        ObjectNode values = JSON.createObjectNode();
        ObjectNode scoring = JSON.createObjectNode();
        for (String channel : CHANNELS) {
            int code = Integer.parseInt(channel);
            values.set(channel, effective(checked, code));
            ObjectNode merged = effectiveScoring(checked, code);
            merged.putNull(ORDER_TAG_CAP_KEY);
            scoring.set(channel, merged);
        }
        ObjectNode next = JSON.createObjectNode();
        next.set("channelValues", values);
        next.set("channelScoring", scoring);
        return next;
    }

    /** 单业务原子保存：一次提交本业务完整八项衰变与四项加分。窗口 null 写入时省略键，存储形状可回退。 */
    public static ObjectNode updateV3(ObjectNode current, String scope, JsonNode values, JsonNode scoring) {
        channelCode(scope);
        validateValues(values, true);
        validateScoringV3(scoring);
        ObjectNode next = validateV3(current);
        ObjectNode storedValues = values.deepCopy();
        for (String windowKey : WINDOW_KEYS) {
            if (storedValues.has(windowKey) && storedValues.get(windowKey).isNull()) storedValues.remove(windowKey);
        }
        if (storedValues.has(CONTENT_PROFILE_KEY) && storedValues.get(CONTENT_PROFILE_KEY).isNull()) storedValues.remove(CONTENT_PROFILE_KEY);
        ((ObjectNode) next.get("channelValues")).set(scope, storedValues);
        ((ObjectNode) next.get("channelScoring")).set(scope, scoring.deepCopy());
        return next;
    }

    public static JsonNode channelValues(ObjectNode root, int channel) {
        String key = Integer.toString(channel);
        if (!CHANNELS.contains(key)) throw invalid();
        return validateV3(root).get("channelValues").get(key).deepCopy();
    }

    public static JsonNode channelScoring(ObjectNode root, int channel) {
        String key = Integer.toString(channel);
        if (!CHANNELS.contains(key)) throw invalid();
        return validateV3(root).get("channelScoring").get(key).deepCopy();
    }
}
