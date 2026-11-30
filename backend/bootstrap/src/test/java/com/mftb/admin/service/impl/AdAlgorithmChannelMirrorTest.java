/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service.impl;

import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

/**
 * 版本化 params 的业务线声明必须镜像进遗留 channel 列：
 * 算法库团购/外卖 Tab 的存量列表按 channel 划分，镜像缺失会让新建记录在团购 Tab 静默消失。
 */
class AdAlgorithmChannelMirrorTest {

    @Test
    void versionedGroupBuyParamsMirrorChannelFour() {
        Map<String, Object> params = Map.of("schemaVersion", 1, "targetType", 1, "applicableBusinessTypes", List.of(2));
        assertEquals(4, AdAlgorithmServiceImpl.resolveLegacyChannel(null, params));
        // 前端误传外卖频道也以 params 真值为准
        assertEquals(4, AdAlgorithmServiceImpl.resolveLegacyChannel(1, params));
    }

    @Test
    void versionedDeliveryParamsMirrorChannelOne() {
        Map<String, Object> params = Map.of("applicableBusinessTypes", List.of(1));
        assertEquals(1, AdAlgorithmServiceImpl.resolveLegacyChannel(null, params));
    }

    @Test
    void flatLegacyParamsKeepRequestedChannel() {
        Map<String, Object> flat = Map.of("regions", List.of(), "statusOpen", true);
        assertEquals(4, AdAlgorithmServiceImpl.resolveLegacyChannel(4, flat));
        assertNull(AdAlgorithmServiceImpl.resolveLegacyChannel(null, flat));
        assertNull(AdAlgorithmServiceImpl.resolveLegacyChannel(null, null));
    }

    @Test
    void emptyBusinessListDoesNotOverride() {
        Map<String, Object> params = Map.of("applicableBusinessTypes", List.of());
        assertNull(AdAlgorithmServiceImpl.resolveLegacyChannel(null, params));
    }
}
