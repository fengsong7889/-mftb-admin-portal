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
import com.mftb.admin.service.AdTagDecayPolicyService.SnapshotV2;
import com.mftb.admin.service.AdTagDecayPolicyService.EffectiveV2;
import com.mftb.admin.service.AdTagDecayPolicyService.EffectiveV3;
import com.mftb.admin.service.AdTagDecayPolicyService.SnapshotV3;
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

    @GetMapping("/v2")
    @RequirePermission(menu = "promotion-algorithm")
    @Operation(summary = "读取标签策略 v2", description = "schemaVersion=2；包含原八项 values/channelOverrides 和三项 scoringValues/channelScoringOverrides。共用 revision；v2 未启用或迁移未完成返回 503，不以默认值替代失败。")
    public Result<SnapshotV2> currentV2() {
        return Result.success(service.currentV2());
    }

    @PutMapping("/v2/{scope}")
    @RequirePermission(menu = "promotion-algorithm", action = "edit")
    @Operation(summary = "原子保存加分及衰变配置", description = "严格接收 expectedRevision、values、scoringValues。global 两组分别完整8/3项；频道1/2/3分别提交差量对象，空对象恢复该组继承。三项加分仅1–100整数；事务保存两组和历史，409冲突不覆盖。v1保存仅更新原八项，保留全部加分配置。保存不触发画像计算。")
    @ApiResponse(responseCode = "200", description = "Result.code：200成功；409冲突；422非法参数；401/403拒绝；503未就绪。")
    public Result<SnapshotV2> updateV2(@PathVariable String scope, @RequestBody JsonNode request) {
        return Result.success(service.updateV2(scope, request));
    }

    @GetMapping("/v2/effective")
    @RequirePermission(menu = "promotion-algorithm")
    @Operation(summary = "解析频道标签策略 v2", description = "bizChannel必填1/2/3；返回两组生效值及各自来源，均属于同一revision。")
    public Result<EffectiveV2> effectiveV2(@RequestParam int bizChannel) {
        return Result.success(service.effectiveV2(bizChannel));
    }

    @GetMapping("/v2/revisions")
    @RequirePermission(menu = "promotion-algorithm")
    @Operation(summary = "最近二十个标签策略完整版本", description = "v1历史在响应中映射三个+1默认值，历史原记录不修改；不存在修改或删除历史接口。")
    public Result<List<SnapshotV2>> revisionsV2() {
        return Result.success(service.revisionsV2());
    }

    @GetMapping("/v3")
    @RequirePermission(menu = "promotion-algorithm")
    @Operation(summary = "读取标签策略 v3", description = "schemaVersion=3；channelValues 与 channelScoring 的键为业务频道 1/2/3，每个频道各自完整（八项衰变 + 三项加分 + 可空上限）。已无全局默认层；v3 未启用或迁移未完成返回 503，不以默认值替代失败。")
    public Result<SnapshotV3> currentV3() {
        return Result.success(service.currentV3());
    }

    @PutMapping("/v3/{scope}")
    @RequirePermission(menu = "promotion-algorithm", action = "edit")
    @Operation(summary = "保存单个业务的完整策略", description = "scope 只接受 1/2/3（全局作用域已废弃）。严格接收 expectedRevision、values（完整八项）、scoringValues（完整四项，userOrderTagCapLimit 可为 null）。同事务写当前版本与不可变历史，409 冲突不覆盖；保存不触发画像计算。")
    @ApiResponse(responseCode = "200", description = "Result.code：200成功；409冲突；422非法参数；401/403拒绝；503未就绪。")
    public Result<SnapshotV3> updateV3(@Parameter(description = "1=美食外卖、2=超市百货、3=团购到店") @PathVariable String scope, @RequestBody JsonNode request) {
        return Result.success(service.updateV3(scope, request));
    }

    @GetMapping("/v3/effective")
    @RequirePermission(menu = "promotion-algorithm")
    @Operation(summary = "读取指定业务的完整策略 v3", description = "bizChannel 必填且只能为 1/2/3；返回该业务自己的 values 与 scoringValues，不再逐字段区分来源。")
    public Result<EffectiveV3> effectiveV3(@RequestParam int bizChannel) {
        return Result.success(service.effectiveV3(bizChannel));
    }

    @GetMapping("/v3/revisions")
    @RequirePermission(menu = "promotion-algorithm")
    @Operation(summary = "最近二十个标签策略 v3 快照", description = "v1/v2 历史按展平后的 v3 视图返回，历史原记录不修改；无修改或删除历史接口。")
    public Result<List<SnapshotV3>> revisionsV3() {
        return Result.success(service.revisionsV3());
    }

    @GetMapping("/revisions")
    @RequirePermission(menu = "promotion-algorithm")
    @Operation(summary = "最近二十个不可变配置版本", description = "只读留痕，按版本倒序；无修改或删除历史接口。")
    public Result<List<Snapshot>> revisions() {
        return Result.success(service.revisions());
    }
}
