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

/**
 * 商家推广金流水的「当前筛选口径」汇总。
 * <p>与分页查询共用同一组过滤条件（同一 applier 生成 wrapper），因此统计卡片数字与表格内容严格同源；
 * 金额一律 BigDecimal，入賬/支出分开累计，不做净额相抵以免把充值与消费混成一个数。
 */
@Data
public class FinMerchantDetailSummary {

    /** 命中筛选的流水笔数 */
    private long count;

    /** 正向变动合计（充值／轉入／退款回補） */
    private BigDecimal virtualIn = BigDecimal.ZERO;

    /** 负向变动合计的绝对值（消費／扣款／轉出） */
    private BigDecimal virtualOut = BigDecimal.ZERO;
}