/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service.doc;

import com.mftb.admin.common.BusinessException;
import com.mftb.admin.entity.SysUser;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.stereotype.Repository;

import java.sql.Statement;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.List;

/**
 * 需求文档库（书架式 PRD）数据访问：固定 SQL + 绑定参数，不接受动态表名/排序表达式。
 * <p>版本定位一律走 {@code 产品线编码 + 版本号} 拼出的业务键（前端路由参数即此键），
 * 用 SQL 侧 CONCAT 比对而不是 Java 侧 split——自定义产品线编码本身可能含 {@code -}。
 */
@Repository
@RequiredArgsConstructor
public class DocPrdBookStore {
    /** 软删哨兵：未删除行恒为该值，因此唯一键里带上它既能去重又允许删除后重建同号。 */
    public static final String NOT_DELETED = "'1970-01-01 00:00:00'";
    public static final LocalDateTime NOT_DELETED_AT = LocalDateTime.of(1970, 1, 1, 0, 0, 0);

    private static final DateTimeFormatter TS = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm");

    private final JdbcTemplate jdbc;

    public JdbcTemplate jdbc() { return jdbc; }

    public static String formatTs(LocalDateTime value) {
        return value == null ? null : TS.format(value);
    }

    /** 追加式审计：本表只 INSERT，任何业务路径都不得 UPDATE/DELETE 它。 */
    public void audit(String entityType, long entityId, SysUser actor, String action, String detail) {
        jdbc.update("INSERT INTO doc_prd_audit_event(entity_type,entity_id,actor_user_id,actor_name,action,detail) "
                        + "VALUES(?,?,?,?,?,?)",
                entityType, entityId, actor == null ? 0L : actor.getId(), name(actor), action,
                detail == null ? "" : truncate(detail, 500));
    }

    public long insert(String sql, Object... args) {
        GeneratedKeyHolder keys = new GeneratedKeyHolder();
        jdbc.update(connection -> {
            var statement = connection.prepareStatement(sql, Statement.RETURN_GENERATED_KEYS);
            for (int i = 0; i < args.length; i++) statement.setObject(i + 1, args[i]);
            return statement;
        }, keys);
        if (keys.getKey() == null) throw new IllegalStateException("需求文檔庫寫入未取得主鍵");
        return keys.getKey().longValue();
    }

    /** 按业务键解析版本主行（含产品编码与状态），不存在即 404——与无权访问同文案，避免版本枚举。 */
    public VersionRow versionByKey(String key) {
        List<VersionRow> rows = jdbc.query(
                "SELECT v.id,v.product_id,p.code,LOWER(CONCAT(p.code,'-',v.version)) AS biz_key,v.version,v.title,v.summary,"
                        + "v.change_kind,v.status,v.author_name,v.published_at,v.created_at,v.updated_at,v.row_version,"
                        + "v.base_version_id,v.content_json "
                        + "FROM doc_prd_version v JOIN doc_prd_product p ON p.id=v.product_id "
                        + "WHERE v.deleted_at=" + NOT_DELETED + " AND p.deleted_at=" + NOT_DELETED
                        + " AND p.status=1 AND LOWER(CONCAT(p.code,'-',v.version))=?",
                (rs, i) -> new VersionRow(
                        rs.getLong("id"), rs.getLong("product_id"), rs.getString("code"), rs.getString("biz_key"),
                        rs.getString("version"), rs.getString("title"), rs.getString("summary"),
                        rs.getString("change_kind"), rs.getInt("status"), rs.getString("author_name"),
                        rs.getTimestamp("published_at") == null ? null : rs.getTimestamp("published_at").toLocalDateTime(),
                        rs.getTimestamp("created_at").toLocalDateTime(), rs.getTimestamp("updated_at").toLocalDateTime(),
                        rs.getInt("row_version"),
                        rs.getObject("base_version_id") == null ? null : rs.getLong("base_version_id"),
                        rs.getString("content_json")),
                key == null ? "" : key.trim().toLowerCase());
        if (rows.isEmpty()) throw new BusinessException(404, "版本不存在或已刪除");
        return rows.get(0);
    }

    public VersionRow versionById(long id) {
        List<VersionRow> rows = jdbc.query(
                "SELECT v.id,v.product_id,p.code,LOWER(CONCAT(p.code,'-',v.version)) AS biz_key,v.version,v.title,v.summary,"
                        + "v.change_kind,v.status,v.author_name,v.published_at,v.created_at,v.updated_at,v.row_version,"
                        + "v.base_version_id,v.content_json "
                        + "FROM doc_prd_version v JOIN doc_prd_product p ON p.id=v.product_id "
                        + "WHERE v.id=? AND v.deleted_at=" + NOT_DELETED + " AND p.deleted_at=" + NOT_DELETED
                        + " AND p.status=1",
                (rs, i) -> new VersionRow(
                        rs.getLong("id"), rs.getLong("product_id"), rs.getString("code"), rs.getString("biz_key"),
                        rs.getString("version"), rs.getString("title"), rs.getString("summary"),
                        rs.getString("change_kind"), rs.getInt("status"), rs.getString("author_name"),
                        rs.getTimestamp("published_at") == null ? null : rs.getTimestamp("published_at").toLocalDateTime(),
                        rs.getTimestamp("created_at").toLocalDateTime(), rs.getTimestamp("updated_at").toLocalDateTime(),
                        rs.getInt("row_version"),
                        rs.getObject("base_version_id") == null ? null : rs.getLong("base_version_id"),
                        rs.getString("content_json")),
                id);
        if (rows.isEmpty()) throw new BusinessException(404, "版本不存在或已刪除");
        return rows.get(0);
    }

    public long productIdByCode(String code) {
        List<Long> ids = jdbc.queryForList(
                "SELECT id FROM doc_prd_product WHERE code=? AND status=1 AND deleted_at=" + NOT_DELETED, Long.class,
                code == null ? "" : code.trim());
        if (ids.isEmpty()) throw new BusinessException(404, "產品線不存在或已下架");
        return ids.get(0);
    }

    public long categoryIdByCode(String code) {
        List<Long> ids = jdbc.queryForList(
                "SELECT id FROM doc_prd_category WHERE code=? AND deleted_at=" + NOT_DELETED, Long.class, code.trim());
        if (ids.isEmpty()) throw new BusinessException(404, "分類不存在");
        return ids.get(0);
    }

    public static String name(SysUser user) {
        if (user == null) return "system";
        return user.getName() != null && !user.getName().isBlank() ? user.getName() : user.getUsername();
    }

    private static String truncate(String value, int max) {
        return value.length() <= max ? value : value.substring(0, max);
    }

    /** 版本主行（内部结构，出参由 service 组装成 DTO）。 */
    public record VersionRow(
            long id, long productId, String productCode, String key, String version, String title, String summary,
            String changeKind, int status, String authorName, LocalDateTime publishedAt, LocalDateTime createdAt,
            LocalDateTime updatedAt, int rowVersion, Long baseVersionId, String contentJson) {}
}
