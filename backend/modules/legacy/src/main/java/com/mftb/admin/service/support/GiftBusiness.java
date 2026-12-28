/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service.support;

import com.mftb.admin.common.BusinessException;

/**
 * 赠送业务分类（外卖到家 / 团购到店）的统一口径。
 *
 * <p>为什么单独成类而不是各模块各写一份私有常量：同一个 1/2 语义此前已经散落三处
 * （{@code AdWaterfallServiceImpl.BUSINESS_*}、{@code MerchantStoreScoreService.DELIVERY/GROUP_BUY}、
 * 赠送链路新增的 {@code biz_gift_record.business_type}）。赠送额度必须按业务分别入账与扣减，
 * 而订单侧的频道字段有两套编号（定价/订单频道用 RecommendChannel 的 1..4，
 * 门店与投流定价用业务频道 1..3），一旦哪一侧自己写映射就会静默串业务——
 * 团购订单扣到外卖额度是账本错误，不是显示错误。
 * <p>类名刻意不带 {@code Ad} 前缀：域耦合棘轮（engineering/analyze-domain-coupling.py）把
 * {@code Ad*} 归入待拆的 ads 域，共享口径被 ads 与 biz 两侧引用会新增一条反向边，
 * 而本类的真值属于赠送账本，叫 GiftBusiness 更贴切也不拖累未来的域切分。
 *
 * <p>取值与前端 {@code @mftb/contracts/starAlgorithm} 的 {@code AdBusinessType} 一致：
 * 1=外卖到家 2=团购到店。
 */
public final class GiftBusiness {

    /** 外卖到家（含美食外卖与超市百货两个业务频道） */
    public static final int DELIVERY = 1;
    /** 团购到店 */
    public static final int GROUP_BUY = 2;

    /** 定价/订单频道（RecommendChannel）中的团购到店：1=大首页 2=外卖频道 3=超市百货 4=团购到店 */
    private static final int CHANNEL_GROUP_BUY = 4;

    private GiftBusiness() {
    }

    /**
     * 入参归一：null 一律按外卖到家回落（存量数据与未升级调用方的既有口径，与迁移默认值同义），
     * 非 1/2 的取值直接拒绝——猜一个业务会把额度记到另一侧的账上。
     */
    public static int normalize(Integer value) {
        if (value == null) {
            return DELIVERY;
        }
        if (value != DELIVERY && value != GROUP_BUY) {
            throw new BusinessException(422, "非法的業務分類: " + value);
        }
        return value;
    }

    /** 可选筛选值归一：null 表示「不限业务」，供列表筛选与跨业务汇总使用；非空值必须合法 */
    public static Integer normalizeOrNull(Integer value) {
        return value == null ? null : normalize(value);
    }

    /** 定价/订单频道（RecommendChannel）→ 业务分类；null 与未知频道按外卖到家（存量口径） */
    public static int fromChannel(Integer channel) {
        return channel != null && channel == CHANNEL_GROUP_BUY ? GROUP_BUY : DELIVERY;
    }

    /** 业务分类 → 展示名（审批快照与错误文案共用，不在各服务里各写一份繁中字符串） */
    public static String label(int businessType) {
        return businessType == GROUP_BUY ? "團購到店" : "外賣到家";
    }
}
