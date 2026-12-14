/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service.support;

import com.mftb.admin.common.BusinessException;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;

/**
 * 联盟商家（type4）与品牌商家 KA（type11）的保障阈值校验。
 *
 * <p>这两类算法的 params 长期是整体透传，前端可写入任意 JSON；而保障阈值（保单量 / 保曝光）
 * 一旦落库就是后续履约与停止曝光的真源，必须由服务端裁决：只接受已登记的店铺等级键、
 * 值为正整数，且阈值键只允许出现在对应类型上。未携带阈值键的存量记录原样透传。
 */
public final class AdExclusiveAlgorithmParams {

    /** 联盟商家：按店铺等级保障订单量 */
    public static final int ALLIANCE_TYPE = 4;
    /** 品牌商家(KA)：按店铺等级保障曝光次数 */
    public static final int BRAND_KA_TYPE = 11;
    public static final String LEVEL_BLOCK_ORDERS = "levelBlockOrders";
    public static final String BRAND_LEVEL_TRAFFIC = "brandLevelTraffic";
    public static final Set<String> STORE_LEVELS = Set.of("KA", "RECHARGE", "A", "B", "C", "D", "E");
    /** 单个等级阈值上限：远超任何真实保量配置，防止脏值把额度放到不可控 */
    private static final double MAX_QUOTA = 100_000_000D;

    private AdExclusiveAlgorithmParams() { }

    public static boolean isExclusiveType(Integer algoType) {
        return Integer.valueOf(ALLIANCE_TYPE).equals(algoType) || Integer.valueOf(BRAND_KA_TYPE).equals(algoType);
    }

    /**
     * 校验并规整 params 中的保障阈值。
     *
     * @param algoType 请求的算法类型；阈值键只允许出现在对应类型上
     * @param params   原始 params（可为 null）
     * @return 阈值已规整为 long 的 params；无阈值键时原样返回
     */
    public static Map<String, Object> validate(Integer algoType, Map<String, Object> params) {
        if (params == null) {
            return null;
        }
        boolean alliance = Integer.valueOf(ALLIANCE_TYPE).equals(algoType);
        boolean brandKa = Integer.valueOf(BRAND_KA_TYPE).equals(algoType);
        if (params.containsKey(LEVEL_BLOCK_ORDERS) && !alliance) {
            throw invalid();
        }
        if (params.containsKey(BRAND_LEVEL_TRAFFIC) && !brandKa) {
            throw invalid();
        }
        if (!params.containsKey(LEVEL_BLOCK_ORDERS) && !params.containsKey(BRAND_LEVEL_TRAFFIC)) {
            return params;
        }
        Map<String, Object> result = new LinkedHashMap<>(params);
        if (params.containsKey(LEVEL_BLOCK_ORDERS)) {
            result.put(LEVEL_BLOCK_ORDERS, normalizeLevels(params.get(LEVEL_BLOCK_ORDERS)));
        }
        if (params.containsKey(BRAND_LEVEL_TRAFFIC)) {
            result.put(BRAND_LEVEL_TRAFFIC, normalizeLevels(params.get(BRAND_LEVEL_TRAFFIC)));
        }
        return result;
    }

    private static Map<String, Object> normalizeLevels(Object raw) {
        if (!(raw instanceof Map<?, ?> levels)) {
            throw invalid();
        }
        Map<String, Object> normalized = new LinkedHashMap<>();
        for (Map.Entry<?, ?> entry : levels.entrySet()) {
            if (!(entry.getKey() instanceof String level) || !STORE_LEVELS.contains(level)) {
                throw invalid();
            }
            normalized.put(level, quota(entry.getValue()));
        }
        return normalized;
    }

    private static long quota(Object value) {
        if (!(value instanceof Number number)) {
            throw invalid();
        }
        double amount = number.doubleValue();
        if (Double.isNaN(amount) || Double.isInfinite(amount) || amount < 1 || amount > MAX_QUOTA
                || amount != Math.floor(amount)) {
            throw invalid();
        }
        return (long) amount;
    }

    private static BusinessException invalid() {
        return new BusinessException(422, "店鋪等級保障閾值格式無效");
    }
}
