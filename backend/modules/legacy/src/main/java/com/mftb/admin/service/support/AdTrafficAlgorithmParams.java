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
import com.mftb.admin.dto.AdAlgorithmRequest;
import com.mftb.admin.entity.AdAlgorithm;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Objects;
import java.util.Set;

/**
 * 投流算法（algo_type=15）协议校验。
 * <p>与星星/自然协议同源但独立：团购投流按「门店投流 / 商品投流」拆分，一条算法只对应一个
 * 推广对象（targetType）与一条业务线（applicableBusinessTypes 单值），并声明所采用的资格
 * 策略（eligibilityPolicy）。外卖旧投流记录无版本协议，按原样透传，不被本校验器改写，
 * 避免误伤扁平 v4 参数与已投产的门店投流链路。
 *
 * <p>与 {@link AdStarAlgorithmParams}/{@link AdOrganicAlgorithmParams} 的关键差异：
 * <ul>
 *   <li>版本化投流记录允许协议键与 v4 扁平字段共存（{@link #PROTOCOL_KEYS} 之外的字段原样保留），
 *       避免把整套 trafficConfigVersion=4 参数搬进 storeRules/productRules 造成回归；</li>
 *   <li>协议字段本身严格校验：trafficConfigVersion 只接受 {@link #TRAFFIC_CONFIG_VERSION_V5}、
 *       protocol 只接受 {@link #PROTOCOL_NAME}、applicableBusinessTypes 单一业务、targetType 只 1/2、
 *       eligibilityPolicy 只登记过的枚举值；未知/混填/多余协议键 → 422。</li>
 * </ul>
 */
public final class AdTrafficAlgorithmParams {
    public static final int ALGORITHM_TYPE = 15;
    public static final int SCHEMA_VERSION = 1;
    public static final int STORE = 1;
    public static final int PRODUCT = 2;
    public static final int GROUP_BUY_BUSINESS = 2;
    public static final int DELIVERY_BUSINESS = 1;
    /** 现行扁平参数版本；v5 起新协议键（schemaVersion/protocol/...）与扁平字段并存，旧 v4 记录读入后不强制升级。 */
    public static final int TRAFFIC_CONFIG_VERSION_V5 = 5;
    /** 协议名固定值，用于让 AdStarAlgorithmQuerySupport 与运维脚本按协议分流，不与星星/自然协议冲突。 */
    public static final String PROTOCOL_NAME = "traffic";
    /** 团购严格资格策略；本批次仅登记一个值，商品/门店共用，未来策略演进通过新枚举值并行下发。 */
    public static final String POLICY_GROUP_BUY_STRICT_V1 = "groupBuyStrictV1";
    private static final Set<String> ALLOWED_POLICIES = Set.of(POLICY_GROUP_BUY_STRICT_V1);
    private static final int MAX_REVISION = Integer.MAX_VALUE - 1;
    private static final ObjectMapper JSON = new ObjectMapper()
            .enable(JsonParser.Feature.STRICT_DUPLICATE_DETECTION)
            .enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS);
    /** 协议键集合：只这 7 项参与版本化判定；其它字段视作扁平参数（透传不校验）。 */
    private static final Set<String> PROTOCOL_KEYS = Set.of("schemaVersion", "protocol", "trafficConfigVersion",
            "applicableBusinessTypes", "targetType", "revision", "eligibilityPolicy");
    /** 参数 JSON 大小上限，与 AdStarAlgorithmParams/AdOrganicAlgorithmParams 同 128 KiB。 */
    private static final int MAX_PARAMS_BYTES = 131072;

    private AdTrafficAlgorithmParams() { }

    public record Metadata(boolean versioned, int targetType, String eligibilityPolicy, int revision) { }

    public static boolean isTrafficType(Integer algoType) {
        return Objects.equals(algoType, ALGORITHM_TYPE);
    }

    /** 只要出现任一协议键就视为版本化投流；扁平 v4 旧记录（不含 schemaVersion/protocol/targetType）保持原样透传。 */
    public static boolean hasProtocol(Map<String, Object> params) {
        return params != null && params.keySet().stream().anyMatch(PROTOCOL_KEYS::contains);
    }

    /** 无法解析的旧数据不得默默当空配置覆盖；错误不携带原始 JSON。 */
    public static Map<String, Object> read(String value) {
        if (value == null || value.isBlank()) return new LinkedHashMap<>();
        try {
            if (value.length() > MAX_PARAMS_BYTES) throw invalid();
            JsonNode node = JSON.readTree(value);
            if (!node.isObject()) throw invalid();
            return JSON.convertValue(node, JSON.getTypeFactory().constructMapType(LinkedHashMap.class, String.class, Object.class));
        } catch (BusinessException ex) {
            throw ex;
        } catch (Exception ex) {
            throw invalid();
        }
    }

    /**
     * 校验协议字段并返回元数据。协议外字段原样保留（扁平参数），因此不限制 node.size() 与 PROTOCOL_KEYS.size() 的关系。
     * <p>版本化记录必须携带全部 7 项协议键（除 eligibilityPolicy 可空）；缺任一必带键即 422，
     * 不能静默默认——静默默认会让旧客户端把商品算法当门店算法保存。
     */
    public static Metadata metadata(Map<String, Object> params) {
        if (!hasProtocol(params)) return new Metadata(false, STORE, null, 0);
        JsonNode node = JSON.valueToTree(params);
        JsonNode schemaVersion = node.get("schemaVersion");
        if (schemaVersion == null || !schemaVersion.isIntegralNumber()
                || schemaVersion.intValue() != SCHEMA_VERSION) throw invalid();
        JsonNode protocol = node.get("protocol");
        if (protocol == null || !protocol.isTextual() || !PROTOCOL_NAME.equals(protocol.asText())) throw invalid();
        int configVersion = integer(node.get("trafficConfigVersion"), TRAFFIC_CONFIG_VERSION_V5, TRAFFIC_CONFIG_VERSION_V5);
        if (configVersion != TRAFFIC_CONFIG_VERSION_V5) throw invalid();
        int target = integer(node.get("targetType"), STORE, PRODUCT);
        int revision = integer(node.get("revision"), 0, MAX_REVISION);
        JsonNode businesses = node.get("applicableBusinessTypes");
        // 单一业务范围，取值限两条业务线之一；混填会让「一条投流算法只对应一个业务+对象」的前提失效。
        if (businesses == null || !businesses.isArray() || businesses.size() != 1
                || integer(businesses.get(0), DELIVERY_BUSINESS, GROUP_BUY_BUSINESS) < DELIVERY_BUSINESS) throw invalid();
        JsonNode policyNode = node.get("eligibilityPolicy");
        String policy = null;
        if (policyNode != null && !policyNode.isNull()) {
            if (!policyNode.isTextual() || !ALLOWED_POLICIES.contains(policyNode.asText())) throw invalid();
            policy = policyNode.asText();
        }
        return new Metadata(true, target, policy, revision);
    }

    /**
     * 投流协议入口：非投流类型且无协议 → 原样透传；扁平 v4 旧记录 → 原样透传；
     * 版本化投流记录 → 严格校验、锁定 algoType/brand/targetType、递增 revision。
     * <p>本批次不强制旧记录补协议键（升级由下一批 AlgorithmAdd UI 落地后自然发生）；
     * 但一旦携带协议键就必须完整合规，不允许「只补 targetType 不补 schemaVersion」这类半升级状态。
     */
    public static Map<String, Object> prepare(AdAlgorithm current, AdAlgorithmRequest request) {
        boolean traffic = isTrafficType(request.getAlgoType());
        boolean oldTraffic = current != null && isTrafficType(current.getAlgoType());
        if (!traffic && !oldTraffic && !hasProtocol(request.getParams())) return request.getParams();
        Map<String, Object> incoming = request.getParams() == null ? new LinkedHashMap<>() : new LinkedHashMap<>(request.getParams());
        Metadata next = metadata(incoming);
        Metadata old = current == null ? null : metadata(read(current.getParams()));
        if ((next.versioned() || (old != null && old.versioned())) && !traffic) throw invalid();
        if (current != null && oldTraffic && !Objects.equals(current.getAlgoType(), request.getAlgoType())) throw invalid();
        if (!next.versioned()) {
            // 旧扁平记录：不允许在带 current 的情况下把已有协议键整体抹掉，避免"编辑一次就静默降级"。
            if (old != null && old.versioned()) throw invalid();
            return request.getParams();
        }
        if (request.getAlgoName() == null || request.getAlgoName().isBlank() || request.getAlgoName().length() > 100
                || !Set.of("flashBee", "mFood").contains(Objects.toString(request.getBrand(), ""))) throw invalid();
        if (request.getStatus() != null && request.getStatus() != 1 && request.getStatus() != 2) throw invalid();
        // 版本化投流不再接收前端提交的 channel/placementInterface/slotCount：
        // channel 由 resolveLegacyChannel 从 applicableBusinessTypes 反推镜像，界面/坑位由瀑布流侧决定。
        if (request.getChannel() != null || request.getPlacementInterface() != null || request.getSlotCount() != null) throw invalid();
        if (current == null) {
            if (next.revision() != 0) throw conflict();
        } else {
            if (!Objects.equals(current.getAlgoType(), ALGORITHM_TYPE)
                    || !Objects.equals(current.getBrand(), request.getBrand()) || old.targetType() != next.targetType()) throw invalid();
            if (!Objects.equals(old.eligibilityPolicy(), next.eligibilityPolicy())) throw invalid();
            if (old.revision() != next.revision()) throw conflict();
        }
        incoming.put("revision", next.revision() + 1);
        if (encode(incoming).length() > MAX_PARAMS_BYTES) throw invalid();
        return incoming;
    }

    /** 是否版本化投流算法（algo_type=15 且带协议键）。 */
    public static boolean isVersionedTraffic(AdAlgorithm algorithm) {
        return algorithm != null && isTrafficType(algorithm.getAlgoType()) && hasProtocol(read(algorithm.getParams()));
    }

    /** 投流算法的推广对象：无协议旧记录按门店读；非投流算法返回 null。 */
    public static Integer trafficTargetType(AdAlgorithm algorithm) {
        if (!isTrafficType(algorithm == null ? null : algorithm.getAlgoType())) return null;
        Map<String, Object> params = read(algorithm.getParams());
        return hasProtocol(params) ? metadata(params).targetType() : STORE;
    }

    /** 投流算法声明的资格策略；无协议旧记录返回 null（外卖旧链路沿用隐式规则，不假造枚举）。 */
    public static String trafficEligibilityPolicy(AdAlgorithm algorithm) {
        if (!isTrafficType(algorithm == null ? null : algorithm.getAlgoType())) return null;
        Map<String, Object> params = read(algorithm.getParams());
        return hasProtocol(params) ? metadata(params).eligibilityPolicy() : null;
    }

    public static String encode(Map<String, Object> params) {
        try { return JSON.writeValueAsString(params); }
        catch (Exception ex) { throw invalid(); }
    }

    private static int integer(JsonNode value, int min, int max) {
        if (value == null || !value.isIntegralNumber() || !value.canConvertToInt()) throw invalid();
        int number = value.intValue();
        if (number < min || number > max) throw invalid();
        return number;
    }

    public static BusinessException conflict() { return new BusinessException(409, "配置已被修改，請重新載入後再保存"); }
    private static BusinessException invalid() { return new BusinessException(422, "投流配置協議格式、版本或推廣對象無效"); }
}
