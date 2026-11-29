/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.dto;

import java.util.List;

/** 需求文档库（广告 PRD）出参/入参契约。时间字段统一格式化为字符串，前端直接展示。 */
public final class DocAdPrdDTO {
    private DocAdPrdDTO() {}

    /** 版本快照元数据（变更记录行）。列表/详情不带 content，历史正文按版本单独取。 */
    public record VersionMeta(String version, String changeType, String summary,
                              String changedBy, String changedAt) {}

    /** 文档全量出参：列表 rows 不含 content/versions（为 null），详情全带。 */
    public record Doc(Long id, Integer adType, String adName, String title, String docNo,
                      List<String> bizChannels, Boolean purchasable, String currentVersion,
                      Integer syncStatus, String syncHint, Integer status, String content,
                      Integer rowVersion, String author, String createdAt,
                      String updatedBy, String updatedAt, List<VersionMeta> versions) {}

    public record Page(List<Doc> records, long total, int page, int size) {}

    /** 规则变更检测结果：命中差异的广告与变化项。 */
    public record RuleChange(Integer adType, String adName, List<String> changes) {}

    /** 一键生成结果。expected=本次提交的种子数，existing=生成前已建档数，inserted=实际新建数。 */
    public record GenerateResult(int expected, int existing, int inserted) {}

    /** 一键生成入参：文档正文由前端种子提供（版式真源在前端），后端负责存储/权限/审计。 */
    public record SeedItem(Integer adType, String adName, String title, String docNo,
                           List<String> bizChannels, Boolean purchasable, String content) {}
}