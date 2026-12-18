/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service.impl;

import com.mftb.admin.service.AdDisplayConfigService;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

/**
 * 广告展示配置（卡片级销售总开关）的静态接入点。
 *
 * <p>为什么用静态持有而不是给每个定价/销售服务加构造参数：停售裁决要落在 7 个销售服务
 * 与 6 个定价控制器上，逐个改构造签名会把一批直接 new 服务的既有单测全部打红，
 * 而这些测试与停售无关。静态持有由 Spring 在启动时注入，运行期必然非空；
 * 代价是「直接 new 服务、不经 Spring」的纯单元测试不会经过停售裁决，
 * 停售链路的验证因此必须走接口级或重启后的端到端探测，不能只看单测绿灯。
 */
@Component
public class AdDisplayConfigHolder {

    private static volatile AdDisplayConfigService service;

    @Autowired
    public void init(AdDisplayConfigService configService) {
        service = configService;
    }

    /**
     * 下单前的停售裁决：按定价侧频道口径（RecommendChannel / 投流 bizChannel）换算成展示配置频道，
     * 停售即抛业务异常，由全局异常处理转成 422。
     */
    public static void assertSalesEnabled(int algoType, Integer recommendChannel, Integer bizChannel) {
        assertSalesEnabled(algoType, recommendChannel, bizChannel, null);
    }

    /** 带品牌覆盖的下单裁决；brand 为空时沿用全品牌兜底配置 */
    public static void assertSalesEnabled(int algoType, Integer recommendChannel, Integer bizChannel, String brand) {
        AdDisplayConfigService current = service;
        if (current == null) {
            return;
        }
        current.assertSalesEnabled(algoType, AdDisplayConfigService.toDisplayChannel(recommendChannel, bizChannel), brand);
    }

    /** 展示配置频道口径（1=外卖到家 2=团购到店）下该广告是否可售；未登记记录视为可售 */
    public static boolean isSalesEnabled(int algoType, Integer displayChannel) {
        return isSalesEnabled(algoType, displayChannel, null);
    }

    /** 品牌维度展示配置频道口径；未登记记录视为可售 */
    public static boolean isSalesEnabled(int algoType, Integer displayChannel, String brand) {
        AdDisplayConfigService current = service;
        return current == null || current.isSalesEnabled(algoType, displayChannel, brand);
    }
}
