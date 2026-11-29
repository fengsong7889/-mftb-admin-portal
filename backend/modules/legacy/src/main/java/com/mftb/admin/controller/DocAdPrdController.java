/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.controller;

import com.mftb.admin.annotation.RequirePermission;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.common.Result;
import com.mftb.admin.dto.DocAdPrdDTO.Doc;
import com.mftb.admin.dto.DocAdPrdDTO.GenerateResult;
import com.mftb.admin.dto.DocAdPrdDTO.Page;
import com.mftb.admin.dto.DocAdPrdDTO.RuleChange;
import com.mftb.admin.dto.DocAdPrdDTO.SeedItem;
import com.mftb.admin.dto.DocAdPrdQuery;
import com.mftb.admin.service.doc.DocAdPrdService;
import io.swagger.v3.oas.annotations.Operation;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.ModelAttribute;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.Map;

/**
 * 需求文档库（广告 PRD）接口。注解门禁不替代服务层的菜单准入校验（DocNativeAccess）。
 */
@RestController
@RequestMapping("/api/doc/v3/prd-library")
@RequiredArgsConstructor
public class DocAdPrdController {
    private final DocAdPrdService service;

    @GetMapping
    @RequirePermission(menu = "doc-prd-library", action = "view")
    @Operation(summary = "需求文档库列表（不含正文，防大字段拖垮列表）")
    public Result<Page> list(@ModelAttribute DocAdPrdQuery query) {
        return Result.success(service.list(query));
    }

    @GetMapping("/{id}")
    @RequirePermission(menu = "doc-prd-library", action = "view")
    @Operation(summary = "文档详情（正文 + 变更记录元数据）")
    public Result<Doc> detail(@PathVariable long id) {
        return Result.success(service.detail(id));
    }

    @GetMapping("/{id}/versions/{version}")
    @RequirePermission(menu = "doc-prd-library", action = "view")
    @Operation(summary = "历史版本正文（变更记录查看）")
    public Result<Map<String, Object>> version(@PathVariable long id, @PathVariable String version) {
        return Result.success(Map.of("version", version, "content", service.versionContent(id, version)));
    }

    @PostMapping("/{id}/save")
    @RequirePermission(menu = "doc-prd-library", action = "edit")
    @Operation(summary = "手动保存：生成新版本与变更记录；rowVersion 不一致拒绝覆盖")
    public Result<Doc> save(@PathVariable long id, @RequestBody Map<String, Object> body) {
        String content = body.get("content") instanceof String s ? s : null;
        String summary = body.get("summary") instanceof String s ? s : null;
        Integer rowVersion = body.get("rowVersion") instanceof Number n ? n.intValue() : null;
        return Result.success(service.save(id, content, summary, rowVersion));
    }

    @PostMapping("/{id}/status")
    @RequirePermission(menu = "doc-prd-library", action = "edit")
    @Operation(summary = "归档/启用（归档仅退出默认列表，历史保留）")
    public Result<Doc> updateStatus(@PathVariable long id, @RequestBody Map<String, Object> body) {
        Object status = body.get("status");
        if (!(status instanceof Number number)) throw new BusinessException(400, "缺少 status");
        return Result.success(service.updateStatus(id, number.intValue()));
    }

    @PostMapping("/detect")
    @RequirePermission(menu = "doc-prd-library", action = "edit")
    @Operation(summary = "检测规则变更：对比算法配置指纹，命中即标记待同步")
    public Result<List<RuleChange>> detect() {
        return Result.success(service.detect());
    }

    @PostMapping("/{id}/sync")
    @RequirePermission(menu = "doc-prd-library", action = "edit")
    @Operation(summary = "确认同步：对齐规则基线并留痕，手动编辑内容不覆盖")
    public Result<Doc> sync(@PathVariable long id) {
        return Result.success(service.sync(id));
    }

    @PostMapping("/{id}/rollback")
    @RequirePermission(menu = "doc-prd-library", action = "edit")
    @Operation(summary = "回滚到历史版本（生成新版本，不删历史）")
    public Result<Doc> rollback(@PathVariable long id, @RequestBody Map<String, Object> body) {
        String version = body.get("version") instanceof String s ? s : null;
        return Result.success(service.rollback(id, version));
    }

    @PostMapping("/generate")
    @RequirePermission(menu = "doc-prd-library", action = "edit")
    @Operation(summary = "一键生成：按前端种子为尚无文档的广告建档（幂等）")
    public Result<GenerateResult> generate(@RequestBody List<SeedItem> seeds) {
        return Result.success(service.generate(seeds));
    }
}