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
import com.mftb.admin.dto.PageResult;
import com.mftb.admin.service.AdMerchantScoreReadService;
import com.mftb.admin.service.AdMerchantScoreReadService.Algorithm;
import com.mftb.admin.service.AdMerchantScoreReadService.ScoreObject;
import com.mftb.admin.service.AdMerchantScoreReadService.Waterfall;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** 商家权重分：仅向本菜单开放团购榜单必需的只读数据。 */
@RestController
@RequestMapping("/api/ad/merchant-score/group-buy")
@RequiredArgsConstructor
public class AdMerchantScoreController {
    private final AdMerchantScoreReadService scoreService;

    /**
     * 品牌与计分对象按可选参数绑定：缺失时由服务层给出业务码 422，
     * 不让 Spring 的缺参异常落到通用异常处理（否则客户端参数错误会被记成 5xx）。
     */
    private static int resolveTarget(Integer targetType) { return targetType == null ? 0 : targetType; }

    @GetMapping("/algorithms")
    @RequirePermission(menu = "merchant-score-insight")
    public Result<PageResult<Algorithm>> algorithms(@RequestParam(required = false) String brand,
            @RequestParam(required = false) Integer targetType,
            @RequestParam(defaultValue = "1") long page, @RequestParam(defaultValue = "20") long size) {
        return Result.success(scoreService.algorithms(brand, resolveTarget(targetType), page, size));
    }

    @GetMapping("/waterfalls")
    @RequirePermission(menu = "merchant-score-insight")
    public Result<PageResult<Waterfall>> waterfalls(@RequestParam(required = false) String brand,
            @RequestParam(required = false) Integer targetType,
            @RequestParam(defaultValue = "1") long page, @RequestParam(defaultValue = "20") long size) {
        return Result.success(scoreService.waterfalls(brand, resolveTarget(targetType), page, size));
    }

    @GetMapping("/objects")
    @RequirePermission(menu = "merchant-score-insight")
    public Result<PageResult<ScoreObject>> objects(@RequestParam(required = false) String brand,
            @RequestParam(required = false) Integer targetType,
            @RequestParam(defaultValue = "1") long page, @RequestParam(defaultValue = "20") long size) {
        return Result.success(scoreService.objects(brand, resolveTarget(targetType), page, size));
    }
}
