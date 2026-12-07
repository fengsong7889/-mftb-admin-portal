/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属专有软件组成部分，未经著作权人书面许可不得使用、复制或再分发。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.config;

import org.junit.jupiter.api.Test;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.jdbc.core.JdbcTemplate;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

/** 浏览记录表（368）结构锁与失败传播；真实建表由 MySQL 集成用例覆盖。 */
class DocPrdViewSchemaTest {

    @Test void scriptIsPackagedAndIdenticalToReferenceCopy() throws Exception {
        assertEquals(Files.readString(Path.of("sql", DocPrdViewSchema.SCRIPT)), DocPrdViewSchema.raw());
        var statements = DocPrdViewSchema.statements();
        assertEquals(1, statements.size(), "368 脚本只应有一句 CREATE TABLE");
        var ddl = statements.get(0);
        assertTrue(ddl.startsWith("CREATE TABLE IF NOT EXISTS doc_prd_version_view"));
        // 注释（# 与 --）必须在切片时被剥净，否则 jdbc.execute 会带非法前导
        assertFalse(ddl.contains("#"), "派生 DDL 不应残留 # 注释");
        assertFalse(ddl.contains("--"), "派生 DDL 不应残留 -- 注释");
        for (String column : List.of("version_id", "user_id", "user_name", "emp_id", "viewed_at")) {
            assertTrue(ddl.contains(column), "缺列定义: " + column);
        }
        assertTrue(ddl.contains("REFERENCES doc_prd_version (id) ON DELETE CASCADE"));
        assertTrue(ddl.contains("REFERENCES sys_user (id) ON DELETE CASCADE"));
    }

    @Test void migrateExecutesCreateIdempotently() {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        DocPrdViewSchema.migrate(jdbc);
        String expected = DocPrdViewSchema.statements().get(0);
        assertTrue(expected.startsWith("CREATE TABLE IF NOT EXISTS"));
        verify(jdbc, times(1)).execute(expected);
    }

    @Test void migratePropagatesDdlFailure() {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        doThrow(new DataAccessResourceFailureException("拒绝 DDL")).when(jdbc).execute(anyString());
        assertThrows(DataAccessResourceFailureException.class, () -> DocPrdViewSchema.migrate(jdbc));
    }

    @Test void verifierRejectsMissingTableColumnForeignKeyIndex() {
        assertDoesNotThrow(() -> DocPrdViewSchema.verify(readyMetadata()));

        JdbcTemplate noTable = readyMetadata();
        when(noTable.queryForObject(contains("information_schema.TABLES"), eq(Long.class), anyString())).thenReturn(0L);
        assertThrows(IllegalStateException.class, () -> DocPrdViewSchema.verify(noTable));

        JdbcTemplate noColumn = readyMetadata();
        when(noColumn.queryForList(contains("SELECT COLUMN_NAME"), eq(String.class), anyString()))
                .thenReturn(List.of("id", "version_id", "user_id", "user_name", "viewed_at"));
        assertThrows(IllegalStateException.class, () -> DocPrdViewSchema.verify(noColumn));

        JdbcTemplate noFk = readyMetadata();
        when(noFk.queryForList(contains("SELECT CONSTRAINT_NAME"), eq(String.class), anyString()))
                .thenReturn(List.of("fk_prd_view_version"));
        assertThrows(IllegalStateException.class, () -> DocPrdViewSchema.verify(noFk));

        JdbcTemplate noIndex = readyMetadata();
        when(noIndex.queryForList(contains("SELECT DISTINCT INDEX_NAME"), eq(String.class), anyString()))
                .thenReturn(List.of("PRIMARY", "idx_prd_view_user"));
        assertThrows(IllegalStateException.class, () -> DocPrdViewSchema.verify(noIndex));
    }

    private JdbcTemplate readyMetadata() {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        when(jdbc.queryForObject(contains("information_schema.TABLES"), eq(Long.class), anyString())).thenReturn(1L);
        when(jdbc.queryForList(contains("SELECT COLUMN_NAME"), eq(String.class), anyString()))
                .thenReturn(List.of("id", "version_id", "user_id", "user_name", "emp_id", "viewed_at"));
        when(jdbc.queryForList(contains("SELECT CONSTRAINT_NAME"), eq(String.class), anyString()))
                .thenReturn(List.of("fk_prd_view_version", "fk_prd_view_user"));
        when(jdbc.queryForList(contains("SELECT DISTINCT INDEX_NAME"), eq(String.class), anyString()))
                .thenReturn(List.of("PRIMARY", "idx_prd_view_version_time", "idx_prd_view_user"));
        return jdbc;
    }
}
