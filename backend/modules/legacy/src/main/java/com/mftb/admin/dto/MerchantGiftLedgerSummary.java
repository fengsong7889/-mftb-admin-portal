/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.dto;

import lombok.Data;

/**
 * 商家赠送账本的「当前筛选口径」汇总。
 * <p>天数与曝光次数是两种不可相加的单位，必须分列累计（与首页可用赠送汇总同口径）；
 * 汇总取自已合并、已按筛选条件过滤的全量行，不是当前页求和，因此翻页不会改变卡片数字。
 */
@Data
public class MerchantGiftLedgerSummary {

    /** 命中筛选的流水笔数（到账 + 消费合并计数） */
    private long count;

    /** 天数类到账合计 */
    private long dayIn;

    /** 天数类消耗合计（绝对值：消費／扣減／過期） */
    private long dayOut;

    /** 曝光类到账合计 */
    private long exposureIn;

    /** 曝光类消耗合计（绝对值） */
    private long exposureOut;
}