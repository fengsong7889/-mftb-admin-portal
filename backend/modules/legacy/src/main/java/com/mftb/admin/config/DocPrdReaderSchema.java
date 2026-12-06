/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.config;

import com.mftb.admin.config.migration.ContractSpec;
import org.springframework.jdbc.core.JdbcTemplate;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;

/** 阅读工具结构：DDL、补列与契约均从受版本控制的 classpath 脚本派生。 */
public final class DocPrdReaderSchema {
    public static final List<String> SCRIPTS = List.of("362_prd_favorite_bookmark.sql",
            "363_prd_search_index.sql", "364_prd_annotation_resolved.sql", "365_prd_progress_anchor.sql");
    private static final List<String> NEW_TABLES = List.of(
            "doc_prd_favorite", "doc_prd_bookmark", "doc_prd_search_index");
    private static final Map<String, List<String>> NEW_COLUMNS = Map.of(
            "doc_prd_annotation", List.of("resolved", "resolved_by", "resolved_at", "state_version"),
            "doc_prd_reading_progress", List.of("anchor_json", "content_revision"));
    private static final Pattern TABLE = Pattern.compile("^CREATE TABLE IF NOT EXISTS (doc_prd_[a-z_]+) ");
    private static final Pattern COLUMN = Pattern.compile(
            "(?m)^\\h+([a-z_]+)\\h+(?:BIGINT|INT|TINYINT|VARCHAR|MEDIUMTEXT|DATETIME)\\b");
    private static final Pattern INDEX = Pattern.compile("(?m)^\\h+(?:FULLTEXT |UNIQUE )?KEY ([a-z_]+) ");
    private static final Pattern CONSTRAINT = Pattern.compile("CONSTRAINT ([a-z_]+)");
    private static final Pattern ADD_COLUMN = Pattern.compile(
            "^ALTER TABLE (doc_prd_[a-z_]+) ADD COLUMN ([a-z_]+) .+$", Pattern.DOTALL);

    private DocPrdReaderSchema() {}

    record Addition(String table, String column, String ddl) {}

    /** 仅解析固定资源，不接受来自请求的脚本、表名或列名。 */
    static List<String> statements(String script) {
        if (!SCRIPTS.contains(script)) throw new IllegalArgumentException("未登记的阅读器脚本");
        return MeetingMinutesSchema.statements(script).stream()
                .map(sql -> sql.replaceAll("(?m)^\\h*#.*$", "").trim())
                .filter(sql -> !sql.isEmpty()).toList();
    }

    static List<ContractSpec> newTableContracts() {
        List<ContractSpec> result = new ArrayList<>();
        for (String script : SCRIPTS.subList(0, 2)) {
            for (String ddl : statements(script)) {
                var table = TABLE.matcher(ddl);
                if (!table.find() || !NEW_TABLES.contains(table.group(1))) {
                    throw new IllegalStateException("阅读器脚本包含非预期建表语句");
                }
                List<ContractSpec.ColumnSpec> columns = new ArrayList<>();
                var column = COLUMN.matcher(ddl);
                while (column.find()) columns.add(new ContractSpec.ColumnSpec(column.group(1), null));
                if (columns.isEmpty()) throw new IllegalStateException("阅读器契约未解析到列");
                List<ContractSpec.IndexSpec> indexes = new ArrayList<>();
                indexes.add(new ContractSpec.IndexSpec("PRIMARY", null));
                var index = INDEX.matcher(ddl);
                while (index.find()) indexes.add(new ContractSpec.IndexSpec(index.group(1), null));
                result.add(new ContractSpec("doc-prd-reader:" + table.group(1), table.group(1), ddl, columns, indexes));
            }
        }
        if (!result.stream().map(ContractSpec::table).toList().equals(NEW_TABLES)) {
            throw new IllegalStateException("阅读器必须按顺序声明收藏、书签、搜索索引三表");
        }
        return result;
    }

    static List<Addition> additions() {
        List<Addition> result = new ArrayList<>();
        for (String script : SCRIPTS.subList(2, 4)) {
            for (String ddl : statements(script)) {
                var match = ADD_COLUMN.matcher(ddl);
                if (!match.matches() || !NEW_COLUMNS.getOrDefault(match.group(1), List.of()).contains(match.group(2))) {
                    throw new IllegalStateException("阅读器脚本包含非预期补列语句");
                }
                result.add(new Addition(match.group(1), match.group(2), ddl));
            }
        }
        for (var entry : NEW_COLUMNS.entrySet()) {
            if (!result.stream().filter(a -> a.table().equals(entry.getKey())).map(Addition::column).toList()
                    .equals(entry.getValue())) throw new IllegalStateException("阅读器补列清单不完整或顺序错误");
        }
        return result;
    }

    /** 原十表与新增列合并后只登记一次；被外键引用的产品、版本表始终排在新表前。 */
    public static List<ContractSpec> contracts() {
        List<ContractSpec> result = new ArrayList<>();
        List<Addition> additions = additions();
        for (var base : DocPrdBookSchema.contracts()) {
            List<ContractSpec.ColumnSpec> columns = new ArrayList<>(base.requiredColumns());
            additions.stream().filter(a -> a.table().equals(base.table()))
                    .forEach(a -> columns.add(new ContractSpec.ColumnSpec(a.column(), a.ddl())));
            result.add(new ContractSpec(base.name(), base.table(), base.createTableIfMissing(), columns, base.requiredIndexes()));
        }
        result.addAll(newTableContracts());
        return result;
    }

    public static void migrate(JdbcTemplate jdbc) {
        for (var contract : newTableContracts()) jdbc.execute(contract.createTableIfMissing());
        for (var addition : additions()) {
            if (!columnExists(jdbc, addition)) jdbc.execute(addition.ddl());
        }
    }

    private static boolean columnExists(JdbcTemplate jdbc, Addition addition) {
        Long count = jdbc.queryForObject("SELECT COUNT(*) FROM information_schema.COLUMNS "
                        + "WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND COLUMN_NAME=?",
                Long.class, addition.table(), addition.column());
        return count != null && count > 0;
    }

    /** 缺表、列、外键或全文索引即抛错；失败不得写入成功版本，也不得吞掉 DDL 异常。 */
    public static void verify(JdbcTemplate jdbc) {
        for (var contract : newTableContracts()) {
            List<String> columns = jdbc.queryForList("SELECT COLUMN_NAME FROM information_schema.COLUMNS "
                    + "WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=?", String.class, contract.table());
            for (var column : contract.requiredColumns()) {
                if (!columns.contains(column.column())) throw new IllegalStateException("阅读器结构缺列: " + contract.table() + "." + column.column());
            }
            List<String> constraints = jdbc.queryForList("SELECT CONSTRAINT_NAME FROM information_schema.TABLE_CONSTRAINTS "
                    + "WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND ENFORCED='YES'", String.class, contract.table());
            var expected = CONSTRAINT.matcher(contract.createTableIfMissing());
            while (expected.find()) {
                if (!constraints.contains(expected.group(1))) throw new IllegalStateException("阅读器外键未就绪: " + expected.group(1));
            }
            List<String> indexes = jdbc.queryForList("SELECT DISTINCT INDEX_NAME FROM information_schema.STATISTICS "
                    + "WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=?", String.class, contract.table());
            for (var index : contract.requiredIndexes()) {
                if (!indexes.contains(index.index())) throw new IllegalStateException("阅读器索引未就绪: " + index.index());
            }
        }
        Long fulltext = jdbc.queryForObject("SELECT COUNT(*) FROM information_schema.STATISTICS "
                + "WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='doc_prd_search_index' "
                + "AND INDEX_NAME='ft_prd_si_text' AND COLUMN_NAME='search_text' AND INDEX_TYPE='FULLTEXT'", Long.class);
        if (fulltext == null || fulltext == 0) throw new IllegalStateException("阅读器全文索引类型不正确");
        for (var addition : additions()) {
            if (!columnExists(jdbc, addition)) throw new IllegalStateException("阅读器补列未就绪: " + addition.column());
        }
    }
}
