/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.dto;

import lombok.Data;

import java.util.List;

/** 商家赠送账本分页结果：表格行 + 当前筛选口径汇总（统计卡片真源）。 */
@Data
public class MerchantGiftLedgerPage {

    private List<MerchantGiftLedgerItem> records;

    private long total;

    private MerchantGiftLedgerSummary summary;
}