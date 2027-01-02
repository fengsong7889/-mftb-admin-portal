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
import com.mftb.admin.common.BusinessException;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * 交互式相似推荐（algo_type=17）参数协议校验。
 * <p>与星星协议互不相通：type17 不复用 {@link AdStarAlgorithmParams} 的键语义，
 * 由服务层按 algoType 分派进入本校验器，避免版本化参数被星星校验误拒或误收。
 * <p>标签衰变不在参数内定义：算法只引用全局衰变规则，参数保存匹配门槛与策略。
 */
public final class AdSimilarAlgorithmParams {
    public static final int ALGORITHM_TYPE = 17;
    public static final int SCHEMA_VERSION = 2;
    public static final int LEGACY_SCHEMA_VERSION = 1;
    public static final int STORE_TARGET = 1;
    public static final int PRODUCT_TARGET = 2;
    public static final int DELIVERY_BUSINESS = 1;
    public static final int GROUP_BUY_BUSINESS = 2;
    public static final int SCENE_DETAIL_RETURN = 1;
    public static final String POLICY_DELIVERY_STATUS_V1 = "deliveryStatusV1";
    public static final String POLICY_GROUP_BUY_STRICT_V1 = "groupBuyStrictV1";

    private static final ObjectMapper JSON = new ObjectMapper()
            .enable(JsonParser.Feature.STRICT_DUPLICATE_DETECTION)
            .enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS);
    private static final Set<String> ROOT_KEYS_V1 = Set.of("schemaVersion", "targetType", "applicableBusinessTypes",
            "supportedScenes", "tagPolicy", "similarRules");
    private static final Set<String> ROOT_KEYS_V2 = Set.of("schemaVersion", "applicableBusinessTypes",
            "supportedScenes", "businessConfigs");
    private static final Set<String> BUSINESS_CONFIG_KEYS = Set.of("targetType", "eligibilityPolicy", "bizChannel", "tagPolicy", "similarRules");
    private static final Set<String> TAG_POLICY_KEYS = Set.of("merchantMinimum", "userMinimum");
    private static final Set<String> RULE_KEYS = Set.of("metric", "merchantSimilarityThreshold", "userSimilarityThreshold",
            "modes", "resultCount", "slot1Source", "slot2Source", "triggerMode", "dwellSeconds",
            "dailyLimitMode", "dailyLimit", "merchantFreqHours", "merchantFreqTimes",
            "rankPreset", "rankFactors", "rankTieBreak",
            // 2026-11-25 协议扩展：召回区域/时段优先、类目层级、插入动效进入白名单；
            // 均为可选键（存量 v1 参数无这些键仍合法），出现则必须取值合法。
            "categoryMatchLevel", "categoryAnchor", "regionScope", "timeSlotPriority", "timeSlotFill", "insertStyle", "insertAnimMs",
            // 售罄与下架过滤开关：与投流 soldOutFilterEnabled 同一语义（候选来自召回内商家，执行侧即时校验，
            // 故不配商品检查周期）；可选键，存量 v1 参数无键仍合法。
            "soldOutFilterEnabled",
            // 商家资格与展示状态：与投流同一组键（营业中恒 true 由前端锁定）。本算法候选池不限于投流商家
            // （瀑布流绑定可选自然模式），资格必须自行裁决，不能依赖投流算法配置。
            "statusOpen", "statusRest", "statusOverwhelmed", "statusClosedReservation",
            // 时段补齐层：可配层有序数组（secondary 辅营 / adjacent 相邻）；全时段与瀑布流兜底为固定层不入数组。
            "mealPeriodFallbackLayers",
            // 团购专属召回区域：仅 macau/taipa，空数组非法。
            "groupBuyRegionAreas",
            // 候补链：某位优先来源取不到时的回补顺序（有序数组，元素须为已启用来源）；空数组＝不回补、缺口保留。
            "slotFallbackOrder");
    private static final Set<String> METRICS = Set.of("cosine", "weightedJaccard");
    private static final Set<String> MODES = Set.of("merchantSimilar", "userSimilar", "sameCategory");
    private static final Set<String> CATEGORY_LEVELS = Set.of("primary", "secondary", "tertiary");
    private static final Set<String> REGION_SCOPES = Set.of("delivery", "tradeArea");
    private static final Set<String> TIME_SLOT_FILLS = Set.of("adjacent", "any");
    private static final Set<String> INSERT_STYLES = Set.of("fade", "slide", "none");
    /** 可配补齐层词表（与前端 MEAL_PERIOD_LAYER_OPTIONS 镜像）：全时段 any 与瀑布流兜底为固定层，不入数组。 */
    private static final Set<String> MEAL_PERIOD_LAYERS = Set.of("secondary", "adjacent");
    private static final Set<String> RANK_PRESETS = Set.of("matchFirst", "consumeFirst", "custom");
    /** 因子词表与前端投流 RANK_FACTOR_OPTIONS 同一词表（含匹配标签热度），相似引擎插入排序直接复用。 */
    private static final Set<String> RANK_FACTORS = Set.of("match", "quality", "distance", "traffic", "tagHeat");
    /** 决胜词表与前端 RANK_TIE_BREAK_OPTIONS 一致；storeId 不再出现在界面，但作为存量参数与轴无关的确定性兜底继续受理。 */
    private static final Set<String> TIE_BREAKS = Set.of(
            "storeId", "trafficDirection", "quality", "distance", "random", "tagHeat", "match");
    /** 决胜项→主排序因子映射（单一真源在前端，服务端镜像一份以不信任前端过滤结果）。 */
    private static final Map<String, String> TIE_TO_FACTOR = Map.of(
            "trafficDirection", "traffic", "quality", "quality", "distance", "distance",
            "tagHeat", "tagHeat", "match", "match");

    private AdSimilarAlgorithmParams() { }

    public static boolean isSimilarType(Integer algoType) {
        return algoType != null && algoType == ALGORITHM_TYPE;
    }

    /** 校验并返回规范化参数；任何非法结构/取值一律 422，不做默认值静默覆盖。 */
    public static Map<String, Object> validate(Map<String, Object> params) {
        if (params == null) throw invalid();
        Map<String, Object> copy = new LinkedHashMap<>(params);
        JsonNode node = JSON.valueToTree(copy);
        if (!node.isObject()) throw invalid();
        int version = integer(node.get("schemaVersion"), LEGACY_SCHEMA_VERSION, SCHEMA_VERSION);
        if (version == LEGACY_SCHEMA_VERSION) validateV1(node);
        else validateV2(node);
        return copy;
    }

    private static void validateV1(JsonNode node) {
        node.fieldNames().forEachRemaining(key -> {
            if (!ROOT_KEYS_V1.contains(key)) throw invalid();
        });
        if (integer(node.get("targetType"), STORE_TARGET, STORE_TARGET) != STORE_TARGET) throw invalid();
        validateBusinesses(node.get("applicableBusinessTypes"));
        validateScenes(node.get("supportedScenes"));
        validateTagPolicy(node.get("tagPolicy"));
        validateRules(node.get("similarRules"), null, STORE_TARGET, false, false);
    }

    private static void validateV2(JsonNode node) {
        node.fieldNames().forEachRemaining(key -> {
            if (!ROOT_KEYS_V2.contains(key)) throw invalid();
        });
        Set<Integer> businesses = validateBusinesses(node.get("applicableBusinessTypes"));
        if (businesses.size() != 1) throw invalid();
        validateScenes(node.get("supportedScenes"));
        JsonNode configs = node.get("businessConfigs");
        if (configs == null || !configs.isObject() || configs.size() != businesses.size()) throw invalid();
        configs.fieldNames().forEachRemaining(key -> {
            if (!key.equals("1") && !key.equals("2")) throw invalid();
            if (!businesses.contains(Integer.valueOf(key))) throw invalid();
        });
        for (Integer business : businesses) {
            JsonNode config = configs.get(String.valueOf(business));
            if (config == null || !config.isObject()) throw invalid();
            config.fieldNames().forEachRemaining(key -> {
                if (!BUSINESS_CONFIG_KEYS.contains(key)) throw invalid();
            });
            int target = integer(config.get("targetType"), STORE_TARGET, PRODUCT_TARGET);
            String bizChannel = null;
            if (business == DELIVERY_BUSINESS) {
                bizChannel = text(config.get("bizChannel"), Set.of("food", "supermarket"));
            } else if (config.has("bizChannel")) {
                throw invalid();
            }
            // 团购式配置模型：团购到店，或外卖到家下的超市百货（门店／商品双对象＋严格资格＋澳门／氹仔区域＋无时段）；
            // 美食外卖 food 仍仅门店＋配送范围＋时段＋deliveryStatusV1。
            boolean groupBuyStyle = business == GROUP_BUY_BUSINESS
                    || (business == DELIVERY_BUSINESS && "supermarket".equals(bizChannel));
            if (!groupBuyStyle && target != STORE_TARGET) throw invalid();
            String policy = text(config.get("eligibilityPolicy"),
                    groupBuyStyle ? Set.of(POLICY_GROUP_BUY_STRICT_V1) : Set.of(POLICY_DELIVERY_STATUS_V1));
            if (policy == null) throw invalid();
            validateTagPolicy(config.get("tagPolicy"));
            validateRules(config.get("similarRules"), business, target, true, groupBuyStyle);
        }
    }

    private static Set<Integer> validateBusinesses(JsonNode businesses) {
        if (businesses == null || !businesses.isArray() || businesses.isEmpty()) throw invalid();
        Set<Integer> result = new java.util.LinkedHashSet<>();
        businesses.forEach(b -> {
            int value = integer(b, DELIVERY_BUSINESS, GROUP_BUY_BUSINESS);
            if (!result.add(value)) throw invalid();
        });
        return result;
    }

    private static void validateScenes(JsonNode scenes) {
        if (scenes == null || !scenes.isArray() || scenes.size() != 1
                || integer(scenes.get(0), SCENE_DETAIL_RETURN, SCENE_DETAIL_RETURN) != SCENE_DETAIL_RETURN) throw invalid();
    }

    private static void validateTagPolicy(JsonNode tagPolicy) {
        if (tagPolicy == null || !tagPolicy.isObject()) throw invalid();
        tagPolicy.fieldNames().forEachRemaining(key -> {
            if (!TAG_POLICY_KEYS.contains(key)) throw invalid();
        });
        integer(tagPolicy.get("merchantMinimum"), 1, 1000);
        integer(tagPolicy.get("userMinimum"), 1, 100);
    }

    private static void validateRules(JsonNode rules, Integer business, int target, boolean strictBusiness, boolean groupBuyStyle) {
        if (rules == null || !rules.isObject()) throw invalid();
        rules.fieldNames().forEachRemaining(key -> {
            if (!RULE_KEYS.contains(key)) throw invalid();
        });
        String metric = text(rules.get("metric"), METRICS);
        JsonNode modes = rules.get("modes");
        if (modes == null || !modes.isArray() || modes.isEmpty()) throw invalid();
        List<String> modeList = new java.util.ArrayList<>();
        modes.forEach(m -> {
            String value = m == null || !m.isTextual() ? null : m.asText();
            if (value == null || !MODES.contains(value)) throw invalid();
            modeList.add(value);
        });
        int resultCount = integer(rules.get("resultCount"), 1, 2);
        String slot1 = text(rules.get("slot1Source"), MODES);
        String slot2 = text(rules.get("slot2Source"), MODES);
        if (!modeList.contains(slot1)) throw invalid();
        if (resultCount == 2 && !modeList.contains(slot2)) throw invalid();
        if (!modeList.contains("merchantSimilar") && rules.has("merchantSimilarityThreshold")) throw invalid();
        if (modeList.contains("merchantSimilar")) integer(rules.get("merchantSimilarityThreshold"), 1, 100);
        if (!modeList.contains("userSimilar") && rules.has("userSimilarityThreshold")) throw invalid();
        if (modeList.contains("userSimilar")) integer(rules.get("userSimilarityThreshold"), 1, 100);
        if (rules.has("slotFallbackOrder")) {
            JsonNode order = rules.get("slotFallbackOrder");
            if (order == null || !order.isArray()) throw invalid();
            Set<String> seen = new java.util.HashSet<>();
            order.forEach(item -> {
                String value = item == null || !item.isTextual() ? null : item.asText();
                if (value == null || !MODES.contains(value) || !modeList.contains(value) || !seen.add(value)) throw invalid();
            });
        }
        String trigger = text(rules.get("triggerMode"), Set.of("instant", "dwell"));
        if ("dwell".equals(trigger)) integer(rules.get("dwellSeconds"), 3, 120);
        String dailyMode = text(rules.get("dailyLimitMode"), Set.of("unlimited", "limited"));
        if ("limited".equals(dailyMode)) integer(rules.get("dailyLimit"), 1, 50);
        decimal(rules.get("merchantFreqHours"), 0.5, 24);
        integer(rules.get("merchantFreqTimes"), 1, 20);
        String preset = text(rules.get("rankPreset"), RANK_PRESETS);
        JsonNode factors = rules.get("rankFactors");
        List<String> factorList = new java.util.ArrayList<>();
        if ("custom".equals(preset)) {
            if (factors == null || !factors.isArray() || factors.isEmpty()) throw invalid();
            factors.forEach(f -> {
                String value = f == null || !f.isTextual() ? null : f.asText();
                if (value == null || !RANK_FACTORS.contains(value)) throw invalid();
                factorList.add(value);
            });
        } else if (factors != null && factors.isArray() && factors.size() != 0) throw invalid();
        String tieBreak = text(rules.get("rankTieBreak"), TIE_BREAKS);
        requireLiveTieBreak(preset, factorList, tieBreak);
        if (modeList.contains("sameCategory")) {
            text(rules.get("categoryMatchLevel"), CATEGORY_LEVELS);
            if (strictBusiness) {
                String anchor = text(rules.get("categoryAnchor"), Set.of("merchant", "product"));
                if (!anchor.equals(target == PRODUCT_TARGET ? "product" : "merchant")) throw invalid();
            } else {
                optionalText(rules.get("categoryAnchor"), Set.of("merchant", "product"));
            }
        } else {
            optionalText(rules.get("categoryMatchLevel"), CATEGORY_LEVELS);
            optionalText(rules.get("categoryAnchor"), Set.of("merchant", "product"));
        }
        optionalText(rules.get("regionScope"), REGION_SCOPES);
        optionalBoolean(rules.get("timeSlotPriority"));
        optionalText(rules.get("timeSlotFill"), TIME_SLOT_FILLS);
        optionalText(rules.get("insertStyle"), INSERT_STYLES);
        if (rules.has("insertAnimMs")) integer(rules.get("insertAnimMs"), 120, 1200);
        optionalBoolean(rules.get("soldOutFilterEnabled"));
        optionalBoolean(rules.get("statusOpen"));
        optionalBoolean(rules.get("statusRest"));
        optionalBoolean(rules.get("statusOverwhelmed"));
        optionalBoolean(rules.get("statusClosedReservation"));
        if (rules.has("mealPeriodFallbackLayers")) {
            JsonNode layers = rules.get("mealPeriodFallbackLayers");
            if (layers == null || !layers.isArray()) throw invalid();
            Set<String> seen = new java.util.HashSet<>();
            layers.forEach(layer -> {
                String value = layer == null || !layer.isTextual() ? null : layer.asText();
                if (value == null || !MEAL_PERIOD_LAYERS.contains(value) || !seen.add(value)) throw invalid();
            });
        }
        if (groupBuyStyle) {
            if (rules.has("regionScope") || rules.has("timeSlotPriority")
                    || rules.has("timeSlotFill") || rules.has("mealPeriodFallbackLayers")) throw invalid();
            JsonNode areas = rules.get("groupBuyRegionAreas");
            if (areas == null || !areas.isArray() || areas.isEmpty()) throw invalid();
            Set<String> seen = new java.util.HashSet<>();
            areas.forEach(area -> {
                String value = area == null || !area.isTextual() ? null : area.asText();
                if (value == null || !(value.equals("macau") || value.equals("taipa")) || !seen.add(value)) throw invalid();
            });
        } else if (rules.has("groupBuyRegionAreas")) {
            throw invalid();
        }
        if (strictBusiness) {
            if (!rules.has("statusOpen") || !rules.get("statusOpen").isBoolean() || !rules.get("statusOpen").booleanValue()) throw invalid();
            if (groupBuyStyle) {
                requireFalse(rules, "statusRest");
                requireFalse(rules, "statusOverwhelmed");
                requireFalse(rules, "statusClosedReservation");
                if (target == PRODUCT_TARGET && (!rules.has("soldOutFilterEnabled")
                        || !rules.get("soldOutFilterEnabled").isBoolean() || !rules.get("soldOutFilterEnabled").booleanValue())) throw invalid();
            }
        }
        if (metric == null) throw invalid();
    }

    private static void requireFalse(JsonNode rules, String key) {
        if (!rules.has(key) || !rules.get(key).isBoolean() || rules.get(key).booleanValue()) throw invalid();
    }

    public static int schemaVersion(Map<String, Object> params) {
        if (params == null) throw invalid();
        return integer(JSON.valueToTree(params).get("schemaVersion"), LEGACY_SCHEMA_VERSION, SCHEMA_VERSION);
    }

    public static boolean supportsBusinessTarget(Map<String, Object> params, int businessType, int targetType) {
        Map<String, Object> validated = validate(params);
        JsonNode node = JSON.valueToTree(validated);
        JsonNode businesses = node.get("applicableBusinessTypes");
        if (businesses == null || !businesses.isArray()) return false;
        boolean supportedBusiness = false;
        for (JsonNode business : businesses) {
            if (business.isIntegralNumber() && business.intValue() == businessType) supportedBusiness = true;
        }
        if (!supportedBusiness) return false;
        if (schemaVersion(validated) == LEGACY_SCHEMA_VERSION) {
            return node.path("targetType").asInt() == targetType;
        }
        JsonNode config = node.path("businessConfigs").path(String.valueOf(businessType));
        return config.path("targetType").isIntegralNumber() && config.path("targetType").intValue() == targetType;
    }

    /** 外卖子频道匹配；v1 存量未声明子频道时按美食外卖兼容，v2 必须精确匹配。 */
    public static boolean supportsBusinessChannel(Map<String, Object> params, int businessType, String bizChannel) {
        Map<String, Object> validated = validate(params);
        if (businessType != DELIVERY_BUSINESS) return false;
        if (schemaVersion(validated) == LEGACY_SCHEMA_VERSION) return "food".equals(bizChannel);
        JsonNode config = JSON.valueToTree(validated).path("businessConfigs").path(String.valueOf(DELIVERY_BUSINESS));
        return config.path("bizChannel").asText().equals(bizChannel);
    }

    /** 已保存业务的目标类型不可修改；v1 存量根级目标按门店锁定，升级 v2 时也不能静默变商品。 */
    public static void requireTargetUnchanged(Map<String, Object> current, Map<String, Object> next) {
        if (current == null) return;
        Map<String, Object> oldParams = validate(current);
        Map<String, Object> newParams = validate(next);
        JsonNode oldNode = JSON.valueToTree(oldParams);
        JsonNode newNode = JSON.valueToTree(newParams);
        if (schemaVersion(oldParams) == LEGACY_SCHEMA_VERSION) {
            int oldTarget = oldNode.path("targetType").asInt();
            JsonNode businesses = newNode.get("applicableBusinessTypes");
            if (businesses != null && businesses.isArray()) {
                for (JsonNode business : businesses) {
                    if (!supportsBusinessTarget(newParams, business.intValue(), oldTarget)) throw invalid();
                }
            }
            return;
        }
        JsonNode oldBusinesses = oldNode.get("applicableBusinessTypes");
        if (oldBusinesses == null || !oldBusinesses.isArray()) throw invalid();
        for (JsonNode business : oldBusinesses) {
            int code = business.intValue();
            JsonNode nextConfig = newNode.path("businessConfigs").path(String.valueOf(code));
            if (!nextConfig.isMissingNode() && !nextConfig.isNull()) {
                int oldTarget = oldNode.path("businessConfigs").path(String.valueOf(code)).path("targetType").asInt();
                if (nextConfig.path("targetType").asInt() != oldTarget) throw invalid();
            }
        }
    }

    /**
     * 死选项与自定义决胜范围的服务端镜像（与前端 tieOptions 过滤逐条对齐）：
     * <ul>
     *   <li>决胜维度≡主排序单一轴时永远打不平同分：匹配优先×匹配分、消耗优先×余量方向、自定义仅勾单因子×该因子映射；</li>
     *   <li>自定义模式只接受已勾因子映射的决胜，随机探索与匹配标签热度作为探索轴不受勾选限制（同前端口径）；</li>
     *   <li>storeId 与轴无关，全模式受理，仅作为存量参数的确定性兜底。</li>
     * </ul>
     */
    private static void requireLiveTieBreak(String preset, List<String> factors, String tieBreak) {
        if ("storeId".equals(tieBreak) || "random".equals(tieBreak)) return;
        if ("matchFirst".equals(preset)) {
            if ("match".equals(tieBreak)) throw invalid();
            return;
        }
        if ("consumeFirst".equals(preset)) {
            if ("trafficDirection".equals(tieBreak)) throw invalid();
            return;
        }
        String axis = TIE_TO_FACTOR.get(tieBreak);
        if (axis == null) throw invalid();
        // 热度作为探索轴可未勾就选（前端同口径）；其余决胜必须对应已勾因子，否则「没勾质量却能按质量决胜」。
        if (!"tagHeat".equals(axis) && !factors.contains(axis)) throw invalid();
        if (factors.size() == 1 && factors.contains(axis)) throw invalid();
    }

    public static String encode(Map<String, Object> params) {
        try {
            return JSON.writeValueAsString(params);
        } catch (Exception ex) {
            throw invalid();
        }
    }

    public static Map<String, Object> read(String value) {
        if (value == null || value.isBlank()) return new LinkedHashMap<>();
        try {
            if (value.length() > 131072) throw invalid();
            JsonNode node = JSON.readTree(value);
            if (!node.isObject()) throw invalid();
            return JSON.convertValue(node, JSON.getTypeFactory().constructMapType(LinkedHashMap.class, String.class, Object.class));
        } catch (BusinessException ex) {
            throw ex;
        } catch (Exception ex) {
            throw invalid();
        }
    }

    /** 规范化摘要：键排序后序列化再 SHA-256，供排查与一致性比对。 */
    public static String contentHash(Map<String, Object> params) {
        try {
            JsonNode node = JSON.valueToTree(params);
            String canonical = JSON.writeValueAsString(sorted(node));
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] hash = digest.digest(canonical.getBytes(StandardCharsets.UTF_8));
            StringBuilder builder = new StringBuilder(hash.length * 2);
            for (byte b : hash) builder.append(Character.forDigit((b >> 4) & 0xF, 16)).append(Character.forDigit(b & 0xF, 16));
            return builder.toString();
        } catch (Exception ex) {
            throw invalid();
        }
    }

    private static JsonNode sorted(JsonNode node) {
        if (!node.isObject()) return node;
        var sortedMap = new java.util.TreeMap<String, JsonNode>();
        node.fields().forEachRemaining(entry -> sortedMap.put(entry.getKey(), sorted(entry.getValue())));
        return JSON.valueToTree(sortedMap);
    }

    private static int integer(JsonNode value, int min, int max) {
        if (value == null || !value.isIntegralNumber() || !value.canConvertToInt()) throw invalid();
        int number = value.intValue();
        if (number < min || number > max) throw invalid();
        return number;
    }

    private static void decimal(JsonNode value, double min, double max) {
        if (value == null || !value.isNumber()) throw invalid();
        double number = value.doubleValue();
        if (!Double.isFinite(number) || number < min || number > max) throw invalid();
        if (Math.round(number * 10) != number * 10) throw invalid();
    }

    private static String text(JsonNode value, Set<String> allowed) {
        if (value == null || !value.isTextual() || !allowed.contains(value.asText())) throw invalid();
        return value.asText();
    }

    /** 可选文本键：缺省合法（存量 v1 参数无键），出现则必须取合法值。 */
    private static String optionalText(JsonNode value, Set<String> allowed) {
        return value == null ? null : text(value, allowed);
    }

    private static void optionalBoolean(JsonNode value) {
        if (value != null && !value.isBoolean()) throw invalid();
    }

    public static BusinessException invalid() {
        return new BusinessException(422, "交互式相似推薦配置格式或取值無效");
    }
}
