/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service.doc;

import com.mftb.admin.common.BusinessException;
import com.mftb.admin.dto.DocPrdBookDTO.Progress;
import com.mftb.admin.dto.DocPrdBookDTO.ProgressSave;
import com.mftb.admin.dto.DocPrdBookDTO.ReadingPrefs;
import com.mftb.admin.service.doc.DocPrdBookStore.VersionRow;
import lombok.RequiredArgsConstructor;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

/**
 * 阅读态：按人×版本的翻页进度，以及单页/双页视图偏好。
 *
 * <p>进度以「逻辑页序」为准而不是章节序号：阅读页在双页模式下一次跨两页，且分页结果随
 * 容器宽度、面板开合变化，章节号已经不能稳定表达“读到哪”。页序由前端分页模型产出，
 * 服务端只存不解释（{@code percent} 由服务端按 pageIndex/totalPages 计算，不接受前端传值）。
 */
@Service
@RequiredArgsConstructor
public class DocPrdReadingService {

    private static final List<String> VIEW_MODES = List.of("single", "spread");

    private final DocPrdBookStore store;
    private final DocNativeAccess access;

    public ReadingPrefs prefs() {
        access.menu("doc-prd-library", "view");
        List<String> rows = store.jdbc().queryForList(
                "SELECT view_mode FROM doc_prd_user_pref WHERE user_id=?", String.class, access.actor());
        return new ReadingPrefs(rows.isEmpty() ? "single" : rows.get(0));
    }

    @Transactional
    public ReadingPrefs savePrefs(String viewMode) {
        access.menu("doc-prd-library", "view");
        access.human();
        if (viewMode == null || !VIEW_MODES.contains(viewMode)) throw new BusinessException(400, "閱讀視圖只能是 single 或 spread");
        store.jdbc().update("INSERT INTO doc_prd_user_pref(user_id,view_mode) VALUES(?,?) "
                        + "ON DUPLICATE KEY UPDATE view_mode=VALUES(view_mode)",
                access.actor(), viewMode);
        return new ReadingPrefs(viewMode);
    }

    /** 书架「最近阅读 / 继续阅读」：只回仍然可读的版本（下架产品线与删除版本自动出局）。 */
    public List<Progress> recent(int limit) {
        access.menu("doc-prd-library", "view");
        int size = Math.max(1, Math.min(limit, 20));
        return store.jdbc().query(
                "SELECT LOWER(CONCAT(p.code,'-',v.version)) AS biz_key,r.page_index,r.total_pages,r.percent,r.updated_at,r.anchor_json,r.content_revision "
                        + "FROM doc_prd_reading_progress r "
                        + "JOIN doc_prd_version v ON v.id=r.version_id AND v.deleted_at=" + DocPrdBookStore.NOT_DELETED
                        + " JOIN doc_prd_product p ON p.id=v.product_id AND p.deleted_at=" + DocPrdBookStore.NOT_DELETED
                        + " AND p.status=1 WHERE r.user_id=? ORDER BY r.updated_at DESC LIMIT " + size,
                (rs, i) -> new Progress(rs.getString("biz_key"), rs.getInt("page_index"),
                        rs.getObject("total_pages") == null ? null : rs.getInt("total_pages"),
                        rs.getBigDecimal("percent").doubleValue(),
                        DocPrdBookStore.formatTs(rs.getTimestamp("updated_at").toLocalDateTime()),
                        rs.getString("anchor_json"), rs.getString("content_revision")),
                access.actor());
    }

    @Transactional
    public Progress saveProgress(String versionKey, ProgressSave body) {
        access.menu("doc-prd-library", "view");
        access.human();
        VersionRow version = store.versionByKey(versionKey);
        int pageIndex = body.pageIndex() == null ? 0 : Math.max(0, body.pageIndex());
        Integer total = body.totalPages() == null || body.totalPages() <= 0 ? null : Math.min(body.totalPages(), 100_000);
        if (total != null && pageIndex >= total) pageIndex = total - 1;
        double percent = total == null || total <= 1 ? 0 : Math.min(100, Math.round((double) pageIndex / (total - 1) * 10000) / 100);
        // 可选锚点与修订标识：旧客户端不传则为 null，不影响现有逻辑。
        String anchorJson = body.anchorJson() == null || body.anchorJson().length() > 2000 ? null : body.anchorJson();
        String revision = body.contentRevision() == null || body.contentRevision().length() > 64 ? null : body.contentRevision();
        try {
            store.jdbc().update("INSERT INTO doc_prd_reading_progress(user_id,version_id,page_index,total_pages,percent,anchor_json,content_revision) "
                            + "VALUES(?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE page_index=VALUES(page_index),"
                            + "total_pages=VALUES(total_pages),percent=VALUES(percent),anchor_json=VALUES(anchor_json),"
                            + "content_revision=VALUES(content_revision),updated_at=CURRENT_TIMESTAMP",
                    access.actor(), version.id(), pageIndex, total, percent, anchorJson, revision);
        } catch (DataIntegrityViolationException e) {
            throw new BusinessException(409, "版本已變更，請重新載入後再試");
        }
        return new Progress(version.key(), pageIndex, total, percent,
                DocPrdBookStore.formatTs(java.time.LocalDateTime.now()), anchorJson, revision);
    }
}
