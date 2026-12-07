/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.dto;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

import java.util.List;

/**
 * 需求文档库（书架式 PRD）契约 DTO。
 *
 * <p>字段命名与前端 {@code prdReader/data.ts} 的类型逐字对齐（productKey / changeKind /
 * figureImage / segments / comment / replies / isAuthor），前端适配层因此无需字段改名映射；
 * 差异只集中在两处枚举：状态与配色以整型入库（见 {@code DocConstants} 口径），
 * 在出参里还原成前端的字符串口径。
 */
public final class DocPrdBookDTO {

    private DocPrdBookDTO() {}

    /* ── 分類頁簽字典 ── */

    public record Category(
            String code, String name, int sortOrder, boolean builtin, int productCount) {}

    public record CategorySave(
            @NotBlank @Size(max = 32) String name,
            Integer sortOrder) {}

    /* ── 產品線 ── */

    public record Product(
            String code, String name, String enName, String desc,
            String accent, String customColor, String category,
            boolean builtin, int versionCount, String latestVersion, String updatedAt) {}

    public record ProductSave(
            @NotBlank @Size(max = 64) String name,
            @Size(max = 500) String desc,
            @Size(max = 32) String category,
            @Size(max = 16) String accent,
            @Size(max = 7) String colorHex) {}

    /* ── 版本 ── */

    /** 列表项：刻意不带 sections——正文含整章结构与资产引用，列表整表回传会拖垮书架。 */
    public record VersionMeta(
            String id, long dbId, String productKey, String version, String title, String summary,
            String changeKind, String status, String author, String createdAt, String publishedAt,
            int sectionCount, int rowVersion) {}

    /** 详情：sections 为服务端规范化后的章节树（图片以 asset:{id} 形式回给前端）。 */
    public record VersionDetail(
            String id, long dbId, String productKey, String version, String title, String summary,
            String changeKind, String status, String author, String createdAt, String publishedAt,
            String baseId, int rowVersion, JsonNode sections) {}

    public record VersionCreate(
            @NotBlank @Size(max = 32) String productKey,
            @NotBlank @Size(max = 16) String version,
            @NotBlank @Size(max = 200) String title,
            @Size(max = 500) String summary,
            @NotBlank @Size(max = 16) String changeKind,
            @Size(max = 64) String baseId,
            /** 首版（无基线）时的初始章节树：版式真源在前端，服务端只做校验与存储，不另存一份骨架。 */
            JsonNode sections,
            @Min(0) Integer baseRevisionNo) {
        public VersionCreate(String productKey, String version, String title, String summary,
                             String changeKind, String baseId, JsonNode sections) {
            this(productKey, version, title, summary, changeKind, baseId, sections, null);
        }
    }

    /** 草稿不生成修订，但仍必须校验并发起点并持久化成功操作回执。 */
    public record DraftSave(
            @NotBlank @Size(max = 200) String title,
            @NotNull JsonNode sections,
            @NotNull @Min(0) Integer rowVersion,
            @NotBlank @Pattern(regexp="[A-Za-z0-9_-]{16,64}") String operationId,
            @Size(max=500) String summary) {
        public DraftSave(String title, JsonNode sections, Integer rowVersion) {
            this(title, sections, rowVersion, java.util.UUID.randomUUID().toString(), null);
        }
    }

    public record StatusChange(@NotBlank @Size(max = 16) String status,
                               @NotNull @Min(0) Integer rowVersion,
                               @NotBlank @Pattern(regexp="[A-Za-z0-9_-]{16,64}") String operationId) {}

    /* ── 批注 ── */

    /** 划线锚点：偏移按 block.text 纯文本字符计算，与前端 inlineFormat 的口径一致。 */
    public record Segment(String blockId, int start, int end) {}

    public record Reply(long id, String author, String text, String createdAt, boolean isAuthor) {}

    public record Annotation(
            long id, String versionId, List<Segment> segments, String quote, String comment,
            String author, String createdAt, List<String> likes, boolean liked, int likeCount,
            List<Reply> replies, boolean resolved, int stateVersion) {}

    public record AnnotationCreate(
            List<Segment> segments,
            @Size(max = 1000) String quote,
            @NotBlank @Size(max = 4000) String comment) {}

    public record ReplyCreate(@NotBlank @Size(max = 2000) String text) {}

    /* ── 快照資產 ── */

    public record Asset(long id, String url, String mime, long sizeBytes,
                        Integer width, Integer height, int source) {}

    /* ── 閱讀態 ── */

    public record Progress(String versionId, int pageIndex, Integer totalPages, double percent, String updatedAt,
                           String anchorJson, String contentRevision) {}

    public record ProgressSave(Integer pageIndex, Integer totalPages, String anchorJson, String contentRevision) {}

    public record ReadingPrefs(String viewMode) {}

    /* ── 瀏覽記錄 ── */

    /** 单条浏览流水：姓名 / 工号 / 浏览时间（viewedAt 为 yyyy-MM-dd HH:mm:ss，服务端格式化）。 */
    public record ViewRecord(String name, String empId, String viewedAt) {}

    /** 分页结果：total 为累计浏览次数（PV），records 按浏览时间倒序。 */
    public record ViewPage(long total, List<ViewRecord> records) {}
}
