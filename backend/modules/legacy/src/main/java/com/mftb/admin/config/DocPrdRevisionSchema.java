/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属专有软件组成部分，完整许可条款见仓库根目录 LICENSE。
 */
package com.mftb.admin.config;

import com.mftb.admin.config.migration.ContractSpec;
import org.springframework.jdbc.core.JdbcTemplate;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Pattern;

/** 修订关键写入结构：从唯一 SQL 真源派生契约，每启动校验列、约束和索引。 */
public final class DocPrdRevisionSchema {
    public static final String SCRIPT = "369_prd_revision_history.sql";
    private static final Pattern TABLE = Pattern.compile("CREATE TABLE IF NOT EXISTS ([a-z_]+)");
    private static final Pattern COLUMN = Pattern.compile("(?m)^    ([a-z_]+)\\s+(?:BIGINT|INT|TINYINT|VARCHAR|CHAR|JSON|DATETIME)");
    private static final Pattern CONSTRAINT = Pattern.compile("CONSTRAINT ([a-z_]+)");
    private static final Pattern INDEX = Pattern.compile("(?:UNIQUE KEY|KEY) ([a-z_]+)");
    private DocPrdRevisionSchema() {}

    public static List<ContractSpec> contracts() {
        List<ContractSpec> result = new ArrayList<>();
        for (String sql : MeetingMinutesSchema.statements(SCRIPT)) {
            var table = TABLE.matcher(sql);
            if (!table.find()) throw new IllegalStateException("修订迁移只允许受控建表语句");
            List<ContractSpec.ColumnSpec> columns = new ArrayList<>();
            var column = COLUMN.matcher(sql);
            while (column.find()) columns.add(new ContractSpec.ColumnSpec(column.group(1),null));
            result.add(new ContractSpec("doc-prd-revision:"+table.group(1),table.group(1),sql,columns));
        }
        if (result.size()!=5) throw new IllegalStateException("修订迁移应包含5张表");
        return result;
    }

    public static void migrate(JdbcTemplate jdbc) {
        contracts().forEach(contract -> jdbc.execute(contract.createTableIfMissing()));
    }
    public static void verify(JdbcTemplate jdbc) {
        for (ContractSpec contract : contracts()) {
            var columns = jdbc.queryForList("SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=?",String.class,contract.table());
            for (var column : contract.requiredColumns()) if (!columns.contains(column.column()))
                throw new IllegalStateException("修订结构缺列: "+contract.table()+"."+column.column());
            var constraints = jdbc.queryForList("SELECT CONSTRAINT_NAME FROM information_schema.TABLE_CONSTRAINTS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND ENFORCED='YES'",String.class,contract.table());
            var expected = CONSTRAINT.matcher(contract.createTableIfMissing());
            while (expected.find()) if (!constraints.contains(expected.group(1)))
                throw new IllegalStateException("修订约束缺失: "+expected.group(1));
            var indexes = jdbc.queryForList("SELECT DISTINCT INDEX_NAME FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=?",String.class,contract.table());
            if (!indexes.contains("PRIMARY")) throw new IllegalStateException("修订主键缺失: "+contract.table());
            var index = INDEX.matcher(contract.createTableIfMissing());
            while (index.find()) if (!indexes.contains(index.group(1))) throw new IllegalStateException("修订索引缺失: "+index.group(1));
        }
    }

    public static void verifyBaseline(JdbcTemplate jdbc) {
        Long missing = jdbc.queryForObject("SELECT COUNT(*) FROM doc_prd_version v WHERE v.deleted_at='1970-01-01 00:00:00' "
                + "AND (v.status=2 OR (v.status=3 AND v.published_at IS NOT NULL)) "
                + "AND NOT EXISTS (SELECT 1 FROM doc_prd_revision_head h WHERE h.version_id=v.id)",Long.class);
        if (missing==null || missing>0) throw new IllegalStateException("已发布文档修订基线未接入完成");
    }
}
