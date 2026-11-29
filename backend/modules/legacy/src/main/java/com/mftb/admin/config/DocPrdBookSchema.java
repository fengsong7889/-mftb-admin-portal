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
import java.util.regex.Pattern;

/**
 * 需求文档库（书架式 PRD）十表：分類字典 / 產品線 / 版本正文 / 批注 / 點讚 / 回覆 /
 * 快照資產 / 閱讀進度 / 閱讀偏好 / 追加式審計。
 * <p>与 {@link DocAdPrdSchema}、{@link DocSystemPlanSchema} 同构：契约从 classpath 脚本切片派生，
 * 不在 Java 里重抄 DDL——避免两处口径漂移。
 * <p>表间存在外键，建表顺序由脚本自上而下保证（category → product → version → 子表）；
 * 老环境若已存在前几张表，{@code CREATE TABLE IF NOT EXISTS} 逐句重放同样安全。
 */
public final class DocPrdBookSchema {
    public static final String SCRIPT = "353_doc_prd_book.sql";
    /** 期望表数：脚本被误增删表时立即失败，而不是让契约校验静默漏掉新表。 */
    private static final int EXPECTED_TABLES = 10;
    private static final Pattern TABLE = Pattern.compile("CREATE TABLE IF NOT EXISTS ([a-z_]+)");
    private static final Pattern COLUMN = Pattern.compile(
            "(?m)^    ([a-z_]+)\\s+(?:BIGINT|INT|SMALLINT|TINYINT|VARCHAR|CHAR|MEDIUMTEXT|LONGTEXT|JSON|DATE|DATETIME|DECIMAL)");
    private static final Pattern CONSTRAINT = Pattern.compile("CONSTRAINT ([a-z_]+)");

    private DocPrdBookSchema() {}

    public static List<ContractSpec> contracts() {
        List<ContractSpec> result = new ArrayList<>();
        for (String sql : MeetingMinutesSchema.statements(SCRIPT)) {
            var table = TABLE.matcher(sql);
            if (!table.find()) throw new IllegalStateException("需求文檔庫 DDL 只能声明预期建表语句");
            List<ContractSpec.ColumnSpec> columns = new ArrayList<>();
            var column = COLUMN.matcher(sql);
            while (column.find()) columns.add(new ContractSpec.ColumnSpec(column.group(1), null));
            result.add(new ContractSpec("doc-prd-book:" + table.group(1), table.group(1), sql, columns));
        }
        if (result.size() != EXPECTED_TABLES) {
            throw new IllegalStateException("需求文檔庫腳本應恰好声明 " + EXPECTED_TABLES + " 張表，實際 " + result.size());
        }
        return result;
    }

    public static void migrate(JdbcTemplate jdbc) {
        for (var contract : contracts()) jdbc.execute(contract.createTableIfMissing());
    }

    public static void verify(JdbcTemplate jdbc) {
        for (var contract : contracts()) {
            Long count = jdbc.queryForObject(
                    "SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=?",
                    Long.class, contract.table());
            if (count == null || count == 0) throw new IllegalStateException("需求文檔庫表未就绪: " + contract.table());
            var columns = jdbc.queryForList(
                    "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=?",
                    String.class, contract.table());
            for (var column : contract.requiredColumns()) {
                if (!columns.contains(column.column())) {
                    throw new IllegalStateException("需求文檔庫結構缺列: " + contract.table() + "." + column.column());
                }
            }
            var constraints = jdbc.queryForList(
                    "SELECT CONSTRAINT_NAME FROM information_schema.TABLE_CONSTRAINTS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND ENFORCED='YES'",
                    String.class, contract.table());
            var expected = CONSTRAINT.matcher(contract.createTableIfMissing());
            while (expected.find()) {
                if (!constraints.contains(expected.group(1))) {
                    throw new IllegalStateException("需求文檔庫約束未就绪: " + expected.group(1));
                }
            }
        }
    }
}
