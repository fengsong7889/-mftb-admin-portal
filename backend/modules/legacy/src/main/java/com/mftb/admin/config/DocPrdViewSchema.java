/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.config;

import org.springframework.jdbc.core.JdbcTemplate;

import java.util.List;

/**
 * 需求文档库·版本浏览记录表（368）：DDL 与结构契约均从受版本控制的 classpath 脚本派生，
 * 不在 Java 里重抄建表语句——与 {@link DocPrdBookSchema}、{@link DocPrdReaderSchema} 同构。
 *
 * <p><b>为何单独一个 Schema 而不并进 {@link DocPrdReaderSchema}</b>：阅读工具三表的结构
 * 已被 {@code DocPrdReaderSchemaTest} 逐字锁死（表数、各表列数 {@code [3,6,7]}、migrate 执行次数）。
 * 把新表塞进去会连带动那批冻结断言；独立成键 {@code doc:prd-view-v1.0} 后各自演进互不干扰。
 *
 * <p><b>自愈</b>：不登记进 {@code LegacyCoreContracts}（那会改动 reader 测试的聚合计数），
 * 而是照 {@code DocSchemaMigrationInitializer#migratePrdReader()} 的做法——{@code applyOnce} 记账后
 * 仍每启动幂等重跑 {@link #migrate}（{@code CREATE TABLE IF NOT EXISTS}）与 {@link #verify}，
 * 表/列/外键/索引任一缺失即抛错阻断启动，等价于关键写入路径的启动自愈。
 */
public final class DocPrdViewSchema {

    /** classpath 建表脚本（真值），{@code backend/sql/} 下同名文件为参考副本。 */
    public static final String SCRIPT = "368_prd_version_view.sql";
    public static final String TABLE = "doc_prd_version_view";
    private static final List<String> REQUIRED_COLUMNS =
            List.of("id", "version_id", "user_id", "user_name", "emp_id", "viewed_at");
    private static final List<String> REQUIRED_INDEXES =
            List.of("PRIMARY", "idx_prd_view_version_time", "idx_prd_view_user");
    private static final List<String> REQUIRED_FOREIGN_KEYS =
            List.of("fk_prd_view_version", "fk_prd_view_user");

    private DocPrdViewSchema() {}

    /** 脚本原文（含注释）：结构锁用例比对参考副本用。 */
    static String raw() {
        return MeetingMinutesSchema.raw(SCRIPT);
    }

    /** 剥掉 {@code --} 与 {@code #} 行注释后按分号切片；仅解析本模块受控资源。 */
    static List<String> statements() {
        return MeetingMinutesSchema.statements(SCRIPT).stream()
                .map(sql -> sql.replaceAll("(?m)^[ \t]*#.*$", "").trim())
                .filter(sql -> !sql.isEmpty())
                .toList();
    }

    /** 建表（幂等）：脚本仅一句 CREATE TABLE IF NOT EXISTS，重放安全。 */
    public static void migrate(JdbcTemplate jdbc) {
        for (String ddl : statements()) jdbc.execute(ddl);
    }

    /** 缺表、缺列、缺外键或缺索引一律抛错，失败不得记为已就绪。 */
    public static void verify(JdbcTemplate jdbc) {
        Long table = jdbc.queryForObject(
                "SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=?",
                Long.class, TABLE);
        if (table == null || table == 0) throw new IllegalStateException("需求文檔庫瀏覽記錄表未就緒: " + TABLE);
        List<String> columns = jdbc.queryForList(
                "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=?",
                String.class, TABLE);
        for (String column : REQUIRED_COLUMNS) {
            if (!columns.contains(column)) throw new IllegalStateException("瀏覽記錄表缺列: " + TABLE + "." + column);
        }
        List<String> foreignKeys = jdbc.queryForList(
                "SELECT CONSTRAINT_NAME FROM information_schema.TABLE_CONSTRAINTS "
                        + "WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND CONSTRAINT_TYPE='FOREIGN KEY' AND ENFORCED='YES'",
                String.class, TABLE);
        for (String fk : REQUIRED_FOREIGN_KEYS) {
            if (!foreignKeys.contains(fk)) throw new IllegalStateException("瀏覽記錄表外键未就绪: " + fk);
        }
        List<String> indexes = jdbc.queryForList(
                "SELECT DISTINCT INDEX_NAME FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=?",
                String.class, TABLE);
        for (String index : REQUIRED_INDEXES) {
            if (!indexes.contains(index)) throw new IllegalStateException("瀏覽記錄表索引未就绪: " + index);
        }
    }
}
