/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service.doc;

import com.mftb.admin.dto.DocPrdBookDTO.ViewPage;
import com.mftb.admin.dto.DocPrdBookDTO.ViewRecord;
import com.mftb.admin.entity.SysUser;
import com.mftb.admin.service.doc.DocPrdBookStore.VersionRow;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.sql.Timestamp;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.List;

/**
 * 需求文档库·版本浏览记录：累计次数（PV）与浏览人明细。
 *
 * <p>追加式流水（{@code doc_prd_version_view}）：{@link #record} 只在 {@code INSERT}，
 * 从不 UPDATE/DELETE。同 user×version 在窗口内只计一次，屏蔽 React StrictMode 双调用、
 * 路由来回抖动与手滑刷新造成的计数虚高（去重判定全部走 DB 的 {@code NOW()}，
 * 不让应用时钟与数据库时钟混用）。
 *
 * <p>身份一律取自 JWT（{@link DocNativeAccess#user()}），姓名与工号在写入时快照落库，
 * 既保证历史可追溯，也避免明细列表逐行 join sys_user。查看记录不授予任何权限，
 * 打开仍需通过 {@code doc-prd-library:view} 菜单准入。
 */
@Service
@RequiredArgsConstructor
public class DocPrdViewService {

    /** 明细展示口径：精确到秒，区别于 {@code DocPrdBookStore} 只到分的列表时间。 */
    private static final DateTimeFormatter TS_SECONDS = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss");
    private static final int DEDUP_WINDOW_MINUTES = 5;
    private static final int DEFAULT_PAGE_SIZE = 20;
    private static final int MAX_PAGE_SIZE = 100;

    private final DocPrdBookStore store;
    private final DocNativeAccess access;

    /** 记录一次浏览并返回该版本的累计浏览次数。 */
    @Transactional
    public long record(String versionKey) {
        access.menu("doc-prd-library", "view");
        access.human();
        VersionRow version = store.versionByKey(versionKey);
        SysUser actor = access.user();
        Integer recent = store.jdbc().queryForObject(
                "SELECT COUNT(*) FROM doc_prd_version_view WHERE version_id=? AND user_id=? "
                        + "AND viewed_at >= DATE_SUB(NOW(), INTERVAL ? MINUTE)",
                Integer.class, version.id(), actor.getId(), DEDUP_WINDOW_MINUTES);
        if (recent != null && recent > 0) {
            return count(version.id());
        }
        store.jdbc().update("INSERT INTO doc_prd_version_view(version_id,user_id,user_name,emp_id) VALUES(?,?,?,?)",
                version.id(), actor.getId(), truncate(DocPrdBookStore.name(actor), 64),
                truncate(actor.getEmpId() == null ? "" : actor.getEmpId(), 32));
        return count(version.id());
    }

    /** 浏览人明细分页：按浏览时间倒序（同一秒内按 id 倒序保证稳定）。 */
    public ViewPage page(String versionKey, int page, int pageSize) {
        access.menu("doc-prd-library", "view");
        VersionRow version = store.versionByKey(versionKey);
        long total = count(version.id());
        int size = pageSize <= 0 ? DEFAULT_PAGE_SIZE : Math.min(pageSize, MAX_PAGE_SIZE);
        long offset = (long) (Math.max(1, page) - 1) * size;
        List<ViewRecord> records = store.jdbc().query(
                "SELECT user_name, emp_id, viewed_at FROM doc_prd_version_view WHERE version_id=? "
                        + "ORDER BY viewed_at DESC, id DESC LIMIT ? OFFSET ?",
                (rs, i) -> new ViewRecord(rs.getString("user_name"), rs.getString("emp_id"),
                        formatSeconds(rs.getTimestamp("viewed_at"))),
                version.id(), size, offset);
        return new ViewPage(total, records);
    }

    private long count(long versionId) {
        Long value = store.jdbc().queryForObject(
                "SELECT COUNT(*) FROM doc_prd_version_view WHERE version_id=?", Long.class, versionId);
        return value == null ? 0L : value;
    }

    private static String formatSeconds(Timestamp ts) {
        if (ts == null) return "";
        LocalDateTime moment = ts.toLocalDateTime();
        return TS_SECONDS.format(moment);
    }

    private static String truncate(String value, int max) {
        if (value == null) return "";
        return value.length() <= max ? value : value.substring(0, max);
    }
}
