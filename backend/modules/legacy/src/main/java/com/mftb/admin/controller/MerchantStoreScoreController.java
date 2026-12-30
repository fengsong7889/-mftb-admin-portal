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
import com.mftb.admin.service.MerchantStoreScoreService;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** 商家端权重分：按业务类型返回自然流量计分参数与授权门店范围。 */
@RestController
@RequestMapping("/api/ad/merchant-score")
@RequiredArgsConstructor
public class MerchantStoreScoreController {

    private final MerchantStoreScoreService scoreService;

    @GetMapping("/store-source")
    @RequirePermission(menu = "ad-sales", anyOf = {"promotion-sales-config", "promotion-sales-insights"})
    public Result<MerchantStoreScoreService.Source> storeSource(@RequestParam(required = false) Integer businessType,
            @RequestParam(required = false) String brand, @RequestParam(required = false) String storeCode) {
        return Result.success(scoreService.source(businessType, brand, storeCode));
    }
}
