/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service;

import com.mftb.admin.dto.AdDisplayConfigSaveRequest;
import com.mftb.admin.dto.AdDisplayConfigVO;

import java.util.List;

/**
 * 广告展示配置服务（卡片级：广告类型 × 业务频道）
 */
public interface AdDisplayConfigService {

    /** 读取配置；无记录时返回默认（可售、无图、无宣传语） */
    default AdDisplayConfigVO get(Integer algoType, Integer channel) {
        return get(algoType, channel, null);
    }

    /** 读取品牌配置；品牌记录不存在时回退全品牌配置 */
    AdDisplayConfigVO get(Integer algoType, Integer channel, String brand);

    /** 按频道列出已登记配置（广告销售卡片按停售置灰用；未登记即视为可售） */
    default List<AdDisplayConfigVO> listByChannel(Integer channel) {
        return listByChannel(channel, null);
    }

    /** 按频道列出配置；传品牌时品牌覆盖记录优先于全品牌记录 */
    List<AdDisplayConfigVO> listByChannel(Integer channel, String brand);

    /** 保存配置（不存在则新建） */
    default AdDisplayConfigVO save(Integer algoType, Integer channel, AdDisplayConfigSaveRequest request) {
        return save(algoType, channel, null, request);
    }

    /** 保存品牌配置；brand 为空时保存全品牌兜底配置 */
    AdDisplayConfigVO save(Integer algoType, Integer channel, String brand, AdDisplayConfigSaveRequest request);

    /** 该广告卡片当前是否可售；无记录视为可售 */
    default boolean isSalesEnabled(Integer algoType, Integer channel) {
        return isSalesEnabled(algoType, channel, null);
    }

    /** 品牌维度可售裁决；品牌记录缺失时回退全品牌记录 */
    boolean isSalesEnabled(Integer algoType, Integer channel, String brand);

    /** 下单/取价前的服务端裁决：停售即抛业务异常 */
    default void assertSalesEnabled(Integer algoType, Integer channel) {
        assertSalesEnabled(algoType, channel, null);
    }

    /** 品牌维度下单/取价裁决 */
    void assertSalesEnabled(Integer algoType, Integer channel, String brand);

    /**
     * 定价或下单侧频道 → 展示配置频道（1=外卖到家 2=团购到店）。
     * recommendChannel 为 RecommendChannel 口径（4=团购到店），bizChannel 为投流业务频道码（3=团购到店）。
     */
    static int toDisplayChannel(Integer recommendChannel, Integer bizChannel) {
        if (bizChannel != null && bizChannel == 3) {
            return 2;
        }
        if (recommendChannel != null && recommendChannel == 4) {
            return 2;
        }
        return 1;
    }
}
