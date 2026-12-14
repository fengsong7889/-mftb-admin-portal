/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service.support;

import com.mftb.admin.common.BusinessException;
import org.junit.jupiter.api.Test;

import java.util.LinkedHashMap;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertThrows;

/**
 * 保障阈值必须由服务端裁决：联盟商家只收 levelBlockOrders、品牌商家(KA) 只收 brandLevelTraffic，
 * 等级键与数值范围都要校验；存量无阈值记录保持透传，不得被改写。
 */
class AdExclusiveAlgorithmParamsTest {

    private static Map<String, Object> levels(Object... pairs) {
        Map<String, Object> map = new LinkedHashMap<>();
        for (int i = 0; i < pairs.length; i += 2) {
            map.put((String) pairs[i], pairs[i + 1]);
        }
        return map;
    }

    @Test
    void allianceLevelsAreAcceptedAndNormalized() {
        Map<String, Object> params = Map.of(AdExclusiveAlgorithmParams.LEVEL_BLOCK_ORDERS,
                levels("KA", 30, "RECHARGE", 25, "A", 20, "B", 15, "C", 10, "D", 8, "E", 5));
        Map<String, Object> result = AdExclusiveAlgorithmParams.validate(AdExclusiveAlgorithmParams.ALLIANCE_TYPE, params);
        Map<?, ?> normalized = (Map<?, ?>) result.get(AdExclusiveAlgorithmParams.LEVEL_BLOCK_ORDERS);
        assertEquals(30L, normalized.get("KA"));
        assertEquals(5L, normalized.get("E"));
    }

    @Test
    void brandKaLevelsAreAccepted() {
        Map<String, Object> params = Map.of(AdExclusiveAlgorithmParams.BRAND_LEVEL_TRAFFIC, levels("KA", 8800));
        Map<String, Object> result = AdExclusiveAlgorithmParams.validate(AdExclusiveAlgorithmParams.BRAND_KA_TYPE, params);
        Map<?, ?> normalized = (Map<?, ?>) result.get(AdExclusiveAlgorithmParams.BRAND_LEVEL_TRAFFIC);
        assertEquals(8800L, normalized.get("KA"));
    }

    @Test
    void unknownLevelKeyIsRejected() {
        Map<String, Object> params = Map.of(AdExclusiveAlgorithmParams.LEVEL_BLOCK_ORDERS, levels("KA", 30, "X", 5));
        BusinessException ex = assertThrows(BusinessException.class,
                () -> AdExclusiveAlgorithmParams.validate(AdExclusiveAlgorithmParams.ALLIANCE_TYPE, params));
        assertEquals(Integer.valueOf(422), ex.getCode());
    }

    @Test
    void nonPositiveFractionalOrNonNumericQuotaIsRejected() {
        for (Object bad : new Object[]{0, -1, 12.7, "30", null, true}) {
            Map<String, Object> params = Map.of(AdExclusiveAlgorithmParams.LEVEL_BLOCK_ORDERS, levels("KA", bad));
            assertThrows(BusinessException.class,
                    () -> AdExclusiveAlgorithmParams.validate(AdExclusiveAlgorithmParams.ALLIANCE_TYPE, params));
        }
    }

    @Test
    void thresholdKeyMustBelongToItsType() {
        Map<String, Object> allianceOnKa = Map.of(AdExclusiveAlgorithmParams.LEVEL_BLOCK_ORDERS, levels("KA", 30));
        assertThrows(BusinessException.class,
                () -> AdExclusiveAlgorithmParams.validate(AdExclusiveAlgorithmParams.BRAND_KA_TYPE, allianceOnKa));
        Map<String, Object> kaOnAlliance = Map.of(AdExclusiveAlgorithmParams.BRAND_LEVEL_TRAFFIC, levels("KA", 3000));
        assertThrows(BusinessException.class,
                () -> AdExclusiveAlgorithmParams.validate(AdExclusiveAlgorithmParams.ALLIANCE_TYPE, kaOnAlliance));
        // 阈值键不得借类型变更跑到其它算法上（无敌星星 type1）
        assertThrows(BusinessException.class, () -> AdExclusiveAlgorithmParams.validate(1, allianceOnKa));
    }

    @Test
    void legacyParamsWithoutThresholdsPassThroughUntouched() {
        Map<String, Object> params = Map.of("consistencyCheckInterval", 11, "statusOpen", true);
        assertSame(params, AdExclusiveAlgorithmParams.validate(AdExclusiveAlgorithmParams.ALLIANCE_TYPE, params));
        assertNull(AdExclusiveAlgorithmParams.validate(AdExclusiveAlgorithmParams.ALLIANCE_TYPE, null));
    }

    @Test
    void otherKeysArePreserved() {
        Map<String, Object> params = new LinkedHashMap<>();
        params.put("merchantLimit", false);
        params.put(AdExclusiveAlgorithmParams.LEVEL_BLOCK_ORDERS, levels("KA", 30));
        Map<String, Object> result = AdExclusiveAlgorithmParams.validate(AdExclusiveAlgorithmParams.ALLIANCE_TYPE, params);
        assertEquals(false, result.get("merchantLimit"));
        assertEquals(30L, ((Map<?, ?>) result.get(AdExclusiveAlgorithmParams.LEVEL_BLOCK_ORDERS)).get("KA"));
    }
}
