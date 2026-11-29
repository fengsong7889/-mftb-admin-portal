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
 * 自然流量算法（algo_type=7）参数协议校验。
 * <p>与星星/相似协议互不相通：团购自然流量按「门店计分 / 商品计分」拆分，一条算法只对应一个
 * 推广对象（targetType），并携带本算法独立的 scoring 配置；外卖旧自然记录无版本协议，按原样透传，
 * 不被本校验器改写，避免误伤存量全局计分链路。
 */
public final class AdOrganicAlgorithmParams {
    public static final int ALGORITHM_TYPE = 7;
    public static final int SCHEMA_VERSION = 1;
    public static final int STORE = 1;
    public static final int PRODUCT = 2;
    public static final int GROUP_BUY_BUSINESS = 2;
    /** 外卖到家业务范围：超市百货商品维度同样需要「商品计分」型自然算法。 */
    public static final int DELIVERY_BUSINESS = 1;
    private static final int MAX_REVISION = Integer.MAX_VALUE - 1;
    private static final ObjectMapper JSON = new ObjectMapper()
            .enable(JsonParser.Feature.STRICT_DUPLICATE_DETECTION)
            .enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS);
    private static final Set<String> PROTOCOL_KEYS = Set.of("schemaVersion", "applicableBusinessTypes",
            "targetType", "revision", "scoring");

    private AdOrganicAlgorithmParams() { }

    public record Metadata(boolean versioned, int targetType, int revision) { }

    public static boolean isOrganicType(Integer algoType) {
        return Objects.equals(algoType, ALGORITHM_TYPE);
    }

    /** 只有出现协议键才视为版本化团购自然；外卖旧自然（无这些键）保持透传。 */
    public static boolean hasProtocol(Map<String, Object> params) {
        return params != null && params.keySet().stream().anyMatch(PROTOCOL_KEYS::contains);
    }

    public static Map<String, Object> read(String value) {
        if (value == null || value.isBlank()) return new LinkedHashMap<>();
        try {
            if (value.length() > 262144) throw invalid();
            JsonNode node = JSON.readTree(value);
            if (!node.isObject()) throw invalid();
            return JSON.convertValue(node, JSON.getTypeFactory().constructMapType(LinkedHashMap.class, String.class, Object.class));
        } catch (BusinessException ex) {
            throw ex;
        } catch (Exception ex) {
            throw invalid();
        }
    }

    public static Metadata metadata(Map<String, Object> params) {
        if (!hasProtocol(params)) return new Metadata(false, STORE, 0);
        JsonNode node = JSON.valueToTree(params);
        if (node.size() > PROTOCOL_KEYS.size()) throw invalid();
        node.fieldNames().forEachRemaining(key -> { if (!PROTOCOL_KEYS.contains(key)) throw invalid(); });
        if (integer(node.get("schemaVersion"), SCHEMA_VERSION, SCHEMA_VERSION) != SCHEMA_VERSION) throw invalid();
        int target = integer(node.get("targetType"), STORE, PRODUCT);
        int revision = integer(node.get("revision"), 0, MAX_REVISION);
        JsonNode businesses = node.get("applicableBusinessTypes");
        // 单一业务范围，取值限两条业务线之一；混填会让「一条算法只对应一个业务+对象」失效。
        if (businesses == null || !businesses.isArray() || businesses.size() != 1
                || integer(businesses.get(0), DELIVERY_BUSINESS, GROUP_BUY_BUSINESS) < DELIVERY_BUSINESS) throw invalid();
        JsonNode scoring = node.get("scoring");
        if (scoring != null && !scoring.isObject()) throw invalid();
        return new Metadata(true, target, revision);
    }

    /** 版本化自然不能被旧客户端降级、改对象或改品牌；无版本记录原样透传（外卖旧自然链路）。 */
    public static Map<String, Object> prepare(AdAlgorithm current, AdAlgorithmRequest request) {
        boolean organic = isOrganicType(request.getAlgoType());
        boolean oldOrganic = current != null && isOrganicType(current.getAlgoType());
        Map<String, Object> incoming = request.getParams() == null ? new LinkedHashMap<>() : new LinkedHashMap<>(request.getParams());
        if (!organic && !oldOrganic && !hasProtocol(incoming)) return request.getParams();
        Metadata next = metadata(incoming);
        Metadata old = current == null ? null : metadata(read(current.getParams()));
        if ((next.versioned() || (old != null && old.versioned())) && !organic) throw invalid();
        if (current != null && oldOrganic && !Objects.equals(current.getAlgoType(), request.getAlgoType())) throw invalid();
        if (old != null && old.versioned() && !next.versioned()) throw invalid();
        if (!next.versioned()) return request.getParams();
        if (request.getAlgoName() == null || request.getAlgoName().isBlank() || request.getAlgoName().length() > 100
                || !Set.of("flashBee", "mFood").contains(Objects.toString(request.getBrand(), ""))) throw invalid();
        if (request.getStatus() != null && request.getStatus() != 1 && request.getStatus() != 2) throw invalid();
        if (request.getChannel() != null || request.getPlacementInterface() != null || request.getSlotCount() != null) throw invalid();
        if (current == null) {
            if (next.revision() != 0) throw conflict();
        } else {
            if (!Objects.equals(current.getAlgoType(), ALGORITHM_TYPE)
                    || !Objects.equals(current.getBrand(), request.getBrand()) || old.targetType() != next.targetType()) throw invalid();
            if (old.revision() != next.revision()) throw conflict();
        }
        incoming.put("revision", next.revision() + 1);
        if (encode(incoming).length() > 262144) throw invalid();
        return incoming;
    }

    /** 是否团购版本化自然算法（algo_type=7 且带协议）。 */
    public static boolean isVersionedOrganic(AdAlgorithm algorithm) {
        return algorithm != null && isOrganicType(algorithm.getAlgoType()) && hasProtocol(read(algorithm.getParams()));
    }

    /** 版本化自然的推广对象；无协议旧记录按门店读。 */
    public static int organicTargetType(AdAlgorithm algorithm) {
        return metadata(read(algorithm == null ? null : algorithm.getParams())).targetType();
    }

    /** 瀑布流自然兜底维度裁决：门店维度只能绑门店自然，商品维度只能绑商品自然。 */
    public static void requireWaterfallDimension(AdAlgorithm algorithm, int contentType) {
        if (!isVersionedOrganic(algorithm)) return;
        int target = organicTargetType(algorithm);
        if (target != contentType) {
            throw new BusinessException(422, contentType == PRODUCT
                    ? "商品維度只能綁定商品計分的自然流量算法"
                    : "門店維度只能綁定門店計分的自然流量算法");
        }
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
    private static BusinessException invalid() { return new BusinessException(422, "自然流量配置格式、版本或推廣對象無效"); }
}
