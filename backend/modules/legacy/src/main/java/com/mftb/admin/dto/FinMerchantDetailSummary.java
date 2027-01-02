/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.dto;

import lombok.Data;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;

/**
 * 商家推广金流水的「当前筛选口径」汇总。
 * <p>与分页查询共用同一组过滤条件（同一 applier 生成 wrapper），因此统计卡片数字与表格内容严格同源；
 * 金额一律 BigDecimal，入賬/支出分开累计，不做净额相抵以免把充值与消费混成一个数。
 * <p>总额字段由 {@link #byBrand} 各品牌行累加而来（同一条聚合 SQL），两张统计卡的
 * 「总额 = 各品牌相加」因此在服务端就成立，不会因两次查询条件漂移而对不上。
 */
@Data
public class FinMerchantDetailSummary {

    /** 命中筛选的流水笔数 */
    private long count;

    /** 正向变动合计（充值／轉入／退款回補） */
    private BigDecimal virtualIn = BigDecimal.ZERO;

    /**
     * 正向变动中的实收合计（同批行的 actual_change 累加，NULL 按 0 计）。
     * <p>商家界面「筛选区间入账」按品牌拆实收／赠送时用它，赠送入账 = 入账 − 实收入账；
     * 纯赠送充值、轉入等不产生实收的流水 actual_change 为 NULL，自然落到赠送侧。
     */
    private BigDecimal actualIn = BigDecimal.ZERO;

    /** 负向变动合计的绝对值（消費／扣款／轉出） */
    private BigDecimal virtualOut = BigDecimal.ZERO;

    /**
     * 负向变动中的实收合计（同批行 -actual_change 累加，NULL 按 0 计）。
     * <p>赠送支出 = 支出 − 实收支出，与账户余额的「虚拟 − 实收 = 赠送」同一口径。
     */
    private BigDecimal actualOut = BigDecimal.ZERO;

    /** 分品牌明细（閃蜂 / mFood 各自的入賬与支出实收/赠送）；无流水的品牌不会出现，前端按已选品牌补 0 */
    private List<BrandAmount> byBrand = new ArrayList<>();

    /** 单个品牌在当前筛选口径下的入账/支出与其中的实收部分 */
    @Data
    public static class BrandAmount {

        /** 品牌代码（flashBee / mFood）；历史脏数据可能为空串，前端按原值展示不丢数字 */
        private String brand = "";

        private BigDecimal virtualIn = BigDecimal.ZERO;
        private BigDecimal actualIn = BigDecimal.ZERO;
        private BigDecimal virtualOut = BigDecimal.ZERO;
        private BigDecimal actualOut = BigDecimal.ZERO;
    }
}