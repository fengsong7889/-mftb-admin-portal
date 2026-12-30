/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.controller;

import com.mftb.admin.annotation.RequirePermission;
import com.mftb.admin.common.Result;
import com.mftb.admin.dto.MerchantGiftLedgerPage;
import com.mftb.admin.dto.MerchantGiftLedgerQuery;
import com.mftb.admin.service.MerchantGiftLedgerService;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** 商家 PC 赠送账本只读入口；汇总与表格同筛选口径。 */
@RestController
@RequestMapping("/api/gifts/merchant-ledger")
@RequiredArgsConstructor
public class MerchantGiftLedgerController {

    private final MerchantGiftLedgerService ledgerService;

    @GetMapping
    @RequirePermission(menu = "promotion-sales-config", action = "view", anyOf = {"promotion-sales-insights", "promotion-sales-gift"})
    public Result<MerchantGiftLedgerPage> page(MerchantGiftLedgerQuery query) {
        return Result.success(ledgerService.page(query));
    }
}
