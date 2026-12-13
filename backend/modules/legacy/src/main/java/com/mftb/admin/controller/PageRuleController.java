/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.controller;

import com.fasterxml.jackson.databind.JsonNode;
import com.mftb.admin.common.Result;
import com.mftb.admin.service.pagerule.PageRuleAssetService;
import com.mftb.admin.service.pagerule.PageRuleCollabService;
import com.mftb.admin.service.pagerule.PageRuleService;
import io.swagger.v3.oas.annotations.Operation;
import jakarta.servlet.http.HttpServletRequest;
import lombok.RequiredArgsConstructor;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.io.IOException;
import java.util.List;
import java.util.Map;

/**
 * 页面级规则说明接口：主链路（读 / 保存）+ 协作（批注 / 进度 / 浏览）。
 *
 * <p>pageKey 一律走 query 参数：它可能是路由 pathname（含 {@code /}），
 * 也可能带界面变体（如 {@code ?type=15}），放进路径会被 Spring 截断。
 *
 * <p>权限在服务层显式裁决（读与批注=业务菜单 view，写=page-rule-note:edit），
 * 不依赖注解上的固定菜单 —— 归属菜单是按 pageKey 动态反查的。
 */
@RestController
@RequestMapping("/api/page-rules")
@RequiredArgsConstructor
public class PageRuleController {

    private final PageRuleService service;
    private final PageRuleCollabService collab;
    private final PageRuleAssetService assets;

    /* ── 主链路 ── */

    @GetMapping
    @Operation(summary = "讀取頁面規則說明（未編寫返回 404）")
    public Result<PageRuleService.NoteView> read(@RequestParam String pageKey) {
        return Result.success(service.read(pageKey));
    }

    @PutMapping
    @Operation(summary = "保存頁面規則說明（新建或樂觀鎖更新，併發衝突 409）")
    public Result<PageRuleService.NoteView> save(@RequestParam String pageKey,
                                                 @RequestBody PageRuleService.SaveRequest body) {
        return Result.success(service.save(pageKey, body));
    }

    /* ── 批注 ── */

    @GetMapping("/annotations")
    @Operation(summary = "批注列表（含點讚與回覆）")
    public Result<List<PageRuleCollabService.AnnotationView>> annotations(@RequestParam String pageKey) {
        return Result.success(collab.listAnnotations(pageKey));
    }

    @PostMapping("/annotations")
    @Operation(summary = "新增劃線批注")
    public Result<PageRuleCollabService.AnnotationView> createAnnotation(@RequestParam String pageKey,
                                                                         @RequestBody AnnotationCreate body) {
        return Result.success(collab.createAnnotation(pageKey, body.segments(), body.quote(), body.comment()));
    }

    @DeleteMapping("/annotations/{id}")
    @Operation(summary = "刪除批注（作者本人或持有編輯權限者）")
    public Result<Map<String, Object>> deleteAnnotation(@PathVariable long id) {
        collab.deleteAnnotation(id);
        return Result.success(Map.of("deleted", true));
    }

    @PostMapping("/annotations/{id}/like")
    @Operation(summary = "點讚 / 取消（服務端 toggle，重複提交冪等）")
    public Result<Map<String, Object>> toggleLike(@PathVariable long id) {
        return Result.success(Map.of("liked", collab.toggleLike(id)));
    }

    @PostMapping("/annotations/{id}/replies")
    @Operation(summary = "回覆批注（是否規則說明作者由服務端判定）")
    public Result<Void> reply(@PathVariable long id, @RequestBody ReplyCreate body) {
        collab.reply(id, body.text());
        return Result.success(null);
    }

    @PutMapping("/annotations/{id}/resolve")
    @Operation(summary = "解決 / 重開批注（作者或管理者，帶併發版本）")
    public Result<Void> resolve(@PathVariable long id, @RequestBody ResolveRequest body) {
        collab.resolve(id, body.resolved(), body.stateVersion());
        return Result.success(null);
    }

    /* ── 閱讀態 ── */

    @PutMapping("/progress")
    @Operation(summary = "上報閱讀進度（百分比由服務端按頁序推算）")
    public Result<Void> saveProgress(@RequestParam String pageKey, @RequestBody ProgressSave body) {
        collab.saveProgress(pageKey, body.pageIndex(), body.totalPages(), body.anchorJson(), body.contentRevision());
        return Result.success(null);
    }

    @PostMapping("/view")
    @Operation(summary = "記錄一次瀏覽（服務端 5 分鐘窗口去重）")
    public Result<Map<String, Object>> recordView(@RequestParam String pageKey) {
        return Result.success(Map.of("viewCount", collab.recordView(pageKey)));
    }

    @GetMapping("/views")
    @Operation(summary = "瀏覽人明細分頁（按瀏覽時間倒序）")
    public Result<PageRuleCollabService.ViewPage> views(@RequestParam String pageKey,
                                                        @RequestParam(defaultValue = "1") int page,
                                                        @RequestParam(defaultValue = "20") int pageSize) {
        return Result.success(collab.views(pageKey, page, pageSize));
    }

    /* ── 配图资产 ── */

    @PostMapping("/assets")
    @Operation(summary = "上傳配圖（原始位元組體，僅 PNG/JPG/WEBP，≤5MB）")
    public Result<PageRuleAssetService.Asset> upload(@RequestParam(required = false) String fileName,
                                                     @RequestParam(required = false, defaultValue = "2") int source,
                                                     HttpServletRequest request) throws IOException {
        return Result.success(assets.upload(fileName, request.getContentType(),
                request.getContentLengthLong(), request.getInputStream(), source));
    }

    @GetMapping("/assets/{id}/raw")
    @Operation(summary = "圖片位元組流（帶 JWT；前端轉 objectURL 渲染）")
    public ResponseEntity<byte[]> raw(@PathVariable long id) {
        return ResponseEntity.ok()
                .contentType(MediaType.parseMediaType(assets.mimeOf(id)))
                .body(assets.read(id));
    }

    /* ── 請求體 ── */

    public record AnnotationCreate(JsonNode segments, String quote, String comment) {}

    public record ReplyCreate(String text) {}

    public record ResolveRequest(boolean resolved, int stateVersion) {}

    public record ProgressSave(int pageIndex, Integer totalPages, String anchorJson, String contentRevision) {}
}
