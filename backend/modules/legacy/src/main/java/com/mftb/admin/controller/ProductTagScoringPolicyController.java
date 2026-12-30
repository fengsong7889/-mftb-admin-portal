/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.controller;

import com.fasterxml.jackson.databind.JsonNode;
import com.mftb.admin.annotation.RequirePermission;
import com.mftb.admin.common.Result;
import com.mftb.admin.service.ProductTagScoringPolicyService;
import com.mftb.admin.service.ProductTagScoringPolicyService.Snapshot;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

/** 商品标签计分策略配置：独立于门店/用户策略，沿用算法库权限。 */
@RestController
@RequestMapping("/api/ad/product-tag-policy")
@RequiredArgsConstructor
public class ProductTagScoringPolicyController {
    private final ProductTagScoringPolicyService service;

    @GetMapping
    @RequirePermission(menu = "promotion-algorithm")
    @Operation(summary = "读取商品标签计分策略", description = "独立单例策略；只表示配置契约，不宣称商品标签分已累计或推荐执行已接入。")
    public Result<Snapshot> current() {
        return Result.success(service.current());
    }

    @PutMapping
    @RequirePermission(menu = "promotion-algorithm", action = "edit")
    @Operation(summary = "保存商品标签计分策略", description = "严格接收 expectedRevision 与完整 values；行锁校验版本并同事务追加不可变历史。")
    @ApiResponse(responseCode = "200", description = "Result.code：200成功；409版本冲突；422参数无效；401/403无权限；503未就绪。")
    public Result<Snapshot> update(@RequestBody JsonNode request) {
        return Result.success(service.update(request));
    }

    @GetMapping("/revisions")
    @RequirePermission(menu = "promotion-algorithm")
    @Operation(summary = "读取商品标签计分策略历史", description = "最近二十个不可变版本；无修改或删除历史接口。")
    public Result<List<Snapshot>> revisions() {
        return Result.success(service.revisions());
    }
}
