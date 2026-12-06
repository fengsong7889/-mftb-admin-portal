/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.controller;

import com.fasterxml.jackson.databind.JsonNode;
import com.mftb.admin.annotation.RequirePermission;
import com.mftb.admin.common.Result;
import com.mftb.admin.service.AdTagDecayPolicyService;
import com.mftb.admin.service.AdTagDecayPolicyService.Effective;
import com.mftb.admin.service.AdTagDecayPolicyService.Snapshot;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

/** 配置域接口：沿用算法库权限，不开放匿名画像写入或跨品牌消费者信息。 */
@RestController
@RequestMapping("/api/ad/tag-decay-policy")
@RequiredArgsConstructor
public class AdTagDecayPolicyController {
    private final AdTagDecayPolicyService service;

    @GetMapping
    @RequirePermission(menu = "promotion-algorithm")
    @Operation(summary = "读取标签衰变策略及共享版本", description = "schemaVersion=1；values 为完整默认值，channelOverrides 的键为业务频道 1/2/3，值为差量覆盖。")
    public Result<Snapshot> current() {
        return Result.success(service.current());
    }

    @PutMapping("/{scope}")
    @RequirePermission(menu = "promotion-algorithm", action = "edit")
    @Operation(summary = "保存一个作用域的策略", description = "请求严格包含 expectedRevision（正整数）及 values（对象）。global 须包含全部八项；频道仅含覆写项，空对象恢复继承；闲置清理显式 null 表示关闭。服务端原子保存并追加历史，不直接触发外部画像重算。")
    @ApiResponse(responseCode = "200", description = "统一 Result：code=200 成功；409 版本冲突；422 参数无效；401/403 无权限；503 配置未就绪。")
    public Result<Snapshot> update(@Parameter(description = "global、1=美食外卖、2=超市百货、3=团购到店") @PathVariable String scope,
                                   @RequestBody JsonNode request) {
        return Result.success(service.update(scope, request));
    }

    @GetMapping("/effective")
    @RequirePermission(menu = "promotion-algorithm")
    @Operation(summary = "解析指定频道的完整策略", description = "bizChannel 必填且只能为 1/2/3；返回 revision、完整 values 和逐字段 sources。调用方应固定版本读取，不得将管理配置可读等同真实画像已接入。")
    public Result<Effective> effective(@RequestParam int bizChannel) {
        return Result.success(service.effective(bizChannel));
    }

    @GetMapping("/revisions")
    @RequirePermission(menu = "promotion-algorithm")
    @Operation(summary = "最近二十个不可变配置版本", description = "只读留痕，按版本倒序；无修改或删除历史接口。")
    public Result<List<Snapshot>> revisions() {
        return Result.success(service.revisions());
    }
}
