/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.controller;

import com.mftb.admin.annotation.RequirePermission;
import com.mftb.admin.dto.DocPrdBookDTO.Annotation;
import com.mftb.admin.dto.DocPrdBookDTO.AnnotationCreate;
import com.mftb.admin.dto.DocPrdBookDTO.Asset;
import com.mftb.admin.dto.DocPrdBookDTO.Category;
import com.mftb.admin.dto.DocPrdBookDTO.CategorySave;
import com.mftb.admin.dto.DocPrdBookDTO.DraftSave;
import com.mftb.admin.dto.DocPrdBookDTO.Product;
import com.mftb.admin.dto.DocPrdBookDTO.ProductSave;
import com.mftb.admin.dto.DocPrdBookDTO.Progress;
import com.mftb.admin.dto.DocPrdBookDTO.ProgressSave;
import com.mftb.admin.dto.DocPrdBookDTO.ReadingPrefs;
import com.mftb.admin.dto.DocPrdBookDTO.Reply;
import com.mftb.admin.dto.DocPrdBookDTO.ReplyCreate;
import com.mftb.admin.dto.DocPrdBookDTO.StatusChange;
import com.mftb.admin.dto.DocPrdBookDTO.VersionCreate;
import com.mftb.admin.dto.DocPrdBookDTO.VersionDetail;
import com.mftb.admin.dto.DocPrdBookDTO.VersionMeta;
import com.mftb.admin.dto.DocPrdBookDTO.ViewPage;
import com.mftb.admin.common.Result;
import com.mftb.admin.dto.DocPrdRevisionDTO;
import com.mftb.admin.service.doc.DocPrdRevisionService;
import org.springframework.format.annotation.DateTimeFormat;
import java.time.LocalDate;
import com.mftb.admin.service.doc.DocPrdAnnotationService;
import com.mftb.admin.service.doc.DocPrdAssetService;
import com.mftb.admin.service.doc.DocPrdBookService;
import com.mftb.admin.service.doc.DocPrdFavoriteService;
import com.mftb.admin.service.doc.DocPrdReadingService;
import com.mftb.admin.service.doc.DocPrdSearchService;
import com.mftb.admin.service.doc.DocPrdViewService;
import io.swagger.v3.oas.annotations.Operation;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.core.io.InputStreamResource;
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
 * 需求文档库（书架式 PRD）接口：分類字典 / 產品線 / 版本正文 / 批注 / 图片资产 / 阅读态。
 *
 * <p>注解门禁只是第一层，服务层仍然逐个校验资源归属（版本属于哪条产品线、批注属于谁）——
 * 持有菜单不等于可以改别人的文档。图片只读通道之一走免 JWT 的 HMAC 签名，
 * 已在 SecurityConfig 白名单登记，验签失败一律 403。
 */
@RestController
@RequestMapping("/api/doc/v3/prd")
@RequiredArgsConstructor
public class DocPrdBookController {

    private final DocPrdBookService book;
    private final DocPrdAnnotationService annotations;
    private final DocPrdAssetService assets;
    private final DocPrdReadingService reading;
    private final DocPrdFavoriteService favorites;
    private final DocPrdSearchService search;
    private final DocPrdViewService views;
    private final DocPrdRevisionService revisions;

    /* ── 分類頁簽字典（書架頁簽與空間管理共用同一字典） ── */

    @GetMapping("/categories")
    @RequirePermission(menu = "doc-prd-library", action = "view")
    @Operation(summary = "分類頁簽字典（含归入产品线数，供删除前占用提示）")
    public Result<List<Category>> categories() {
        return Result.success(book.categories());
    }

    @PostMapping("/categories")
    @RequirePermission(menu = "doc-prd-library", action = "edit")
    @Operation(summary = "新增分類頁簽")
    public Result<Category> createCategory(@Valid @RequestBody CategorySave body) {
        return Result.success(book.createCategory(body));
    }

    @PutMapping("/categories/{code}")
    @RequirePermission(menu = "doc-prd-library", action = "edit")
    @Operation(summary = "改名分類頁簽")
    public Result<Category> updateCategory(@PathVariable String code, @Valid @RequestBody CategorySave body) {
        return Result.success(book.updateCategory(code, body));
    }

    @DeleteMapping("/categories/{code}")
    @RequirePermission(menu = "doc-prd-library", action = "edit")
    @Operation(summary = "刪除分類頁簽（仍有產品線歸屬時 409）")
    public Result<Map<String, Object>> deleteCategory(@PathVariable String code) {
        book.deleteCategory(code);
        return Result.success(Map.of("deleted", true));
    }

    /* ── 產品線 ── */

    @GetMapping("/products")
    @RequirePermission(menu = "doc-prd-library", action = "view")
    @Operation(summary = "產品線列表（含版本数与最新版的元数据）")
    public Result<List<Product>> products(@RequestParam(required = false, defaultValue = "false") boolean includeRemoved) {
        return Result.success(book.products(includeRemoved));
    }

    @PostMapping("/products")
    @RequirePermission(menu = "doc-prd-library", action = "edit")
    @Operation(summary = "上架產品線")
    public Result<Product> createProduct(@Valid @RequestBody ProductSave body) {
        return Result.success(book.createProduct(body));
    }

    @PutMapping("/products/{code}")
    @RequirePermission(menu = "doc-prd-library", action = "edit")
    @Operation(summary = "編輯產品線（名稱/描述/歸類/封面色）")
    public Result<Product> updateProduct(@PathVariable String code, @Valid @RequestBody ProductSave body) {
        return Result.success(book.updateProduct(code, body));
    }

    @DeleteMapping("/products/{code}")
    @RequirePermission(menu = "doc-prd-library", action = "edit")
    @Operation(summary = "下架產品線（內置可恢復，連帶版本退場）")
    public Result<Map<String, Object>> deleteProduct(@PathVariable String code) {
        book.deleteProduct(code);
        return Result.success(Map.of("removed", true));
    }

    @PostMapping("/products/{code}/restore")
    @RequirePermission(menu = "doc-prd-library", action = "edit")
    @Operation(summary = "恢復內置產品線")
    public Result<Product> restoreProduct(@PathVariable String code) {
        return Result.success(book.restoreProduct(code));
    }

    /* ── 版本 ── */

    @GetMapping("/versions")
    @RequirePermission(menu = "doc-prd-library", action = "view")
    @Operation(summary = "版本列表（只回元数据，不含正文）")
    public Result<List<VersionMeta>> versions(@RequestParam String product) {
        return Result.success(book.versions(product));
    }

    @GetMapping("/versions/{key}")
    @RequirePermission(menu = "doc-prd-library", action = "view")
    @Operation(summary = "版本詳情（章節樹 + 資產引用還原）")
    public Result<VersionDetail> version(@PathVariable String key) {
        return Result.success(book.version(key));
    }

    @PostMapping("/versions")
    @RequirePermission(menu = "doc-prd-library", action = "edit")
    @Operation(summary = "新建版本：有基線則繼承章節樹，無基線則採用前端提供的初始骨架")
    public Result<VersionDetail> createVersion(@Valid @RequestBody VersionCreate body) {
        return Result.success(book.createVersion(body));
    }

    @PutMapping("/versions/{key}/draft")
    @RequirePermission(menu = "doc-prd-library", action = "edit")
    @Operation(summary = "草稿保存：僅草稿可改，rowVersion 不一致 409")
    public Result<VersionDetail> saveDraft(@PathVariable String key, @Valid @RequestBody DraftSave body) {
        return Result.success(book.saveDraft(key, body));
    }

    @PostMapping("/versions/{key}/status")
    @RequirePermission(menu = "doc-prd-library", action = "edit")
    @Operation(summary = "狀態流轉：發布時同產品線其餘已發布版本自動歸檔")
    public Result<VersionDetail> changeStatus(@PathVariable String key, @Valid @RequestBody StatusChange body) {
        return Result.success(book.changeStatus(key, body));
    }

    @DeleteMapping("/versions/{key}")
    @RequirePermission(menu = "doc-prd-library", action = "edit")
    @Operation(summary = "刪除版本（連帶批注與閱讀態）")
    public Result<Map<String, Object>> deleteVersion(@PathVariable String key) {
        book.deleteVersion(key);
        return Result.success(Map.of("deleted", true));
    }

    /* ── 发布后同版本修订：所有读写均需要编辑权限，不能把历史正文开放给普通读者 ── */

    @PutMapping("/versions/{key}/content")
    @RequirePermission(menu = "doc-prd-library", action = "edit")
    @Operation(summary = "已发布正文保存：实际变化与不可变修订同事务追加，必填并发令牌及幂等键")
    public Result<DocPrdRevisionDTO.WriteResult> saveContent(@PathVariable String key, @Valid @RequestBody DocPrdRevisionDTO.ContentSave body) {
        return Result.success(revisions.savePublished(key, body));
    }

    @GetMapping("/versions/{key}/revisions")
    @RequirePermission(menu = "doc-prd-library", action = "edit")
    @Operation(summary = "修订时间线：UTC日期筛选，固定查询上界，pageSize最大100")
    public Result<DocPrdRevisionDTO.Page> revisions(@PathVariable String key,
            @RequestParam(defaultValue="1") int page, @RequestParam(defaultValue="20") int pageSize,
            @RequestParam(required=false) Integer upperRevisionNo, @RequestParam(required=false) String keyword,
            @RequestParam(required=false) Integer action,
            @RequestParam(required=false) @DateTimeFormat(iso=DateTimeFormat.ISO.DATE) LocalDate start,
            @RequestParam(required=false) @DateTimeFormat(iso=DateTimeFormat.ISO.DATE) LocalDate end) {
        return Result.success(revisions.page(key,page,pageSize,upperRevisionNo,keyword,action,start,end));
    }

    @GetMapping("/versions/{key}/revisions/compare")
    @RequirePermission(menu = "doc-prd-library", action = "edit")
    @Operation(summary = "同一业务版本任选两次修订对比：按修订号定位，较早在前")
    public Result<DocPrdRevisionDTO.Comparison> compare(@PathVariable String key, @RequestParam int from, @RequestParam int to) {
        return Result.success(revisions.compare(key,from,to));
    }

    @GetMapping("/versions/{key}/revisions/{revisionNo}")
    @RequirePermission(menu = "doc-prd-library", action = "edit")
    @Operation(summary = "读取完整不可变修订快照；校验版本与修订归属")
    public Result<DocPrdRevisionDTO.Detail> revision(@PathVariable String key, @PathVariable int revisionNo) {
        return Result.success(revisions.detail(key,revisionNo));
    }

    @GetMapping("/versions/{key}/revisions/{revisionNo}/restore-preview")
    @RequirePermission(menu = "doc-prd-library", action = "edit")
    @Operation(summary = "还原影响预览：当前内容到所选修订")
    public Result<DocPrdRevisionDTO.Comparison> previewRestore(@PathVariable String key, @PathVariable int revisionNo) {
        return Result.success(revisions.previewRestore(key,revisionNo));
    }

    @PostMapping("/versions/{key}/revisions/{revisionNo}/restore")
    @RequirePermission(menu = "doc-prd-library", action = "edit")
    @Operation(summary = "整份还原：已发布且真人编辑权限，追加新修订，不删除后续历史")
    public Result<DocPrdRevisionDTO.WriteResult> restoreRevision(@PathVariable String key, @PathVariable int revisionNo,
            @Valid @RequestBody DocPrdRevisionDTO.Restore body) {
        return Result.success(revisions.restore(key,revisionNo,body));
    }

    /* ── 批注 ── */

    @GetMapping("/versions/{key}/annotations")
    @RequirePermission(menu = "doc-prd-library", action = "view")
    @Operation(summary = "版本批注列表（含點讚與回覆）")
    public Result<List<Annotation>> annotations(@PathVariable String key) {
        return Result.success(annotations.list(key));
    }

    @PostMapping("/versions/{key}/annotations")
    @RequirePermission(menu = "doc-prd-library", action = "edit")
    @Operation(summary = "新增劃線批注：偏移逐段核對到該版本真實段落")
    public Result<Annotation> createAnnotation(@PathVariable String key, @Valid @RequestBody AnnotationCreate body) {
        return Result.success(annotations.create(key, body));
    }

    @DeleteMapping("/annotations/{id}")
    @RequirePermission(menu = "doc-prd-library", action = "view")
    @Operation(summary = "刪除批注（作者本人或持有編輯權限者）")
    public Result<Map<String, Object>> deleteAnnotation(@PathVariable long id) {
        annotations.delete(id);
        return Result.success(Map.of("deleted", true));
    }

    @PostMapping("/annotations/{id}/like")
    @RequirePermission(menu = "doc-prd-library", action = "view")
    @Operation(summary = "點讚/取消（服務端 toggle，重複提交冪等）")
    public Result<Map<String, Object>> toggleLike(@PathVariable long id) {
        return Result.success(Map.of("liked", annotations.toggleLike(id)));
    }

    @PostMapping("/annotations/{id}/replies")
    @RequirePermission(menu = "doc-prd-library", action = "view")
    @Operation(summary = "回覆批注（是否文檔作者由服務端判定）")
    public Result<Reply> reply(@PathVariable long id, @Valid @RequestBody ReplyCreate body) {
        return Result.success(annotations.reply(id, body));
    }

    @PutMapping("/annotations/{id}/resolve")
    @RequirePermission(menu = "doc-prd-library", action = "view")
    @Operation(summary = "解決/重開批注（作者或edit權限者，并發版本控制）")
    public Result<Void> resolveAnnotation(@PathVariable long id, @RequestBody Map<String, Object> body) {
        boolean resolved = Boolean.TRUE.equals(body.get("resolved"));
        int version = body.get("stateVersion") instanceof Number n ? n.intValue() : 0;
        annotations.resolve(id, resolved, version);
        return Result.success(null);
    }

    /* ── 圖片資產 ── */

    @PostMapping("/assets")
    @RequirePermission(menu = "doc-prd-library", action = "edit")
    @Operation(summary = "上傳快照/配圖（原始位元組體，僅 PNG/JPG/WEBP）")
    public Result<Asset> upload(@RequestParam(required = false) String fileName,
                               @RequestParam(required = false, defaultValue = "2") int source,
                               HttpServletRequest request) throws IOException {
        return Result.success(assets.upload(fileName, request.getContentType(),
                request.getContentLengthLong(), request.getInputStream(), source));
    }

    @GetMapping("/assets/{id}/grant")
    @RequirePermission(menu = "doc-prd-library", action = "view")
    @Operation(summary = "簽發短期唯讀 URL（供 img src 直接引用）")
    public Result<Map<String, Object>> grant(@PathVariable long id) {
        return Result.success(Map.of("url", assets.grant(id), "ttl", assets.grantTtlSeconds()));
    }

    @GetMapping("/assets/{id}/raw")
    @RequirePermission(menu = "doc-prd-library", action = "view")
    @Operation(summary = "圖片位元組流（带 JWT，供前端转 objectURL 与导出场景）")
    public ResponseEntity<InputStreamResource> raw(@PathVariable long id) {
        return assets.openAuthenticated(id);
    }

    /**
     * 免 JWT 的签名只读通道（{@code <img src>} 无法带 Authorization 头）。
     * <p>它在 SecurityConfig 白名单里，所以上面没有 {@code @RequirePermission}：
     * 身分由 HMAC 签名承载，验签不过一律 403，并且签名只绑定「资产 id + 到期时间」。
     * 与会议免登页、日报开放页同一口径：白名单只解决「没有 JWT 也能到得了」，不等于放行。
     */
    @GetMapping("/assets/{id}/signed")
    @Operation(summary = "圖片位元組流（HMAC 签名验证，免 JWT）")
    public ResponseEntity<InputStreamResource> signed(@PathVariable long id,
                                                     @RequestParam long exp,
                                                     @RequestParam String sig) {
        return assets.openSigned(id, exp, sig);
    }

    /* ── 閱讀態 ── */

    @GetMapping("/reading/progress")
    @RequirePermission(menu = "doc-prd-library", action = "view")
    @Operation(summary = "最近閱讀（書架「繼續閱讀」）")
    public Result<List<Progress>> progress(@RequestParam(required = false, defaultValue = "6") int limit) {
        return Result.success(reading.recent(limit));
    }

    @PutMapping("/versions/{key}/progress")
    @RequirePermission(menu = "doc-prd-library", action = "view")
    @Operation(summary = "上報翻頁進度（百分比由服務端按頁序推算）")
    public Result<Progress> saveProgress(@PathVariable String key, @RequestBody ProgressSave body) {
        return Result.success(reading.saveProgress(key, body));
    }

    @GetMapping("/prefs")
    @RequirePermission(menu = "doc-prd-library", action = "view")
    @Operation(summary = "閱讀視圖偏好")
    public Result<ReadingPrefs> prefs() {
        return Result.success(reading.prefs());
    }

    @PutMapping("/prefs")
    @RequirePermission(menu = "doc-prd-library", action = "view")
    @Operation(summary = "保存單頁/雙頁視圖偏好")
    public Result<ReadingPrefs> savePrefs(@RequestBody Map<String, String> body) {
        return Result.success(reading.savePrefs(body.get("viewMode")));
    }

    /* ── 瀏覽記錄 ── */

    @PostMapping("/versions/{key}/view")
    @RequirePermission(menu = "doc-prd-library", action = "view")
    @Operation(summary = "記錄一次瀏覽（服務端窗口去重，回傳累計次數）")
    public Result<Map<String, Object>> recordView(@PathVariable String key) {
        return Result.success(Map.of("viewCount", views.record(key)));
    }

    @GetMapping("/versions/{key}/views")
    @RequirePermission(menu = "doc-prd-library", action = "view")
    @Operation(summary = "瀏覽人明細分頁（按瀏覽時間倒序）")
    public Result<ViewPage> viewRecords(@PathVariable String key,
                                        @RequestParam(required = false, defaultValue = "1") int page,
                                        @RequestParam(required = false, defaultValue = "20") int pageSize) {
        return Result.success(views.page(key, page, pageSize));
    }

    /* ── 收藏與書籤 ── */

    @GetMapping("/favorites")
    @RequirePermission(menu = "doc-prd-library", action = "view")
    @Operation(summary = "使用者收藏清單")
    public Result<List<Map<String, Object>>> listFavorites() {
        return Result.success(favorites.listFavorites());
    }

    @PostMapping("/favorites/toggle")
    @RequirePermission(menu = "doc-prd-library", action = "view")
    @Operation(summary = "收藏/取消收藏產品線")
    public Result<Void> toggleFavorite(@RequestBody Map<String, String> body) {
        favorites.toggleFavorite(body.get("productKey"));
        return Result.success(null);
    }

    @GetMapping("/versions/{versionKey}/bookmarks")
    @RequirePermission(menu = "doc-prd-library", action = "view")
    @Operation(summary = "指定版本的書籤列表")
    public Result<List<Map<String, Object>>> listBookmarks(@PathVariable String versionKey) {
        return Result.success(favorites.listBookmarks(versionKey));
    }

    @PostMapping("/versions/{versionKey}/bookmarks")
    @RequirePermission(menu = "doc-prd-library", action = "view")
    @Operation(summary = "新增書籤")
    public Result<Map<String, Long>> addBookmark(@PathVariable String versionKey, @RequestBody Map<String, String> body) {
        long id = favorites.addBookmark(versionKey, body.get("anchorJson"), body.get("label"));
        return Result.success(Map.of("id", id));
    }

    @DeleteMapping("/bookmarks/{id}")
    @RequirePermission(menu = "doc-prd-library", action = "view")
    @Operation(summary = "刪除書籤")
    public Result<Void> deleteBookmark(@PathVariable long id) {
        favorites.deleteBookmark(id);
        return Result.success(null);
    }

    /* ── 跨文檔搜尋 ── */

    @PostMapping("/search")
    @RequirePermission(menu = "doc-prd-library", action = "view")
    @Operation(summary = "跨文檔 PRD 搜尋（权限先过滤再计数）")
    public Result<DocPrdSearchService.SearchResponse> crossSearch(@RequestBody DocPrdSearchService.SearchRequest body) {
        return Result.success(search.search(body));
    }
}
