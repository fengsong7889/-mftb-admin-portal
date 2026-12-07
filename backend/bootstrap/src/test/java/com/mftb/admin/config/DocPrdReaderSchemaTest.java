/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属专有软件组成部分，未经著作权人书面许可不得使用、复制或再分发。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.config;

import com.mftb.admin.config.migration.ContractSpec;
import com.mftb.admin.config.migration.LegacyCoreContracts;
import com.mftb.admin.config.migration.MigrationCatalog;
import com.mftb.admin.config.migration.MigrationStatus;
import com.mftb.admin.service.PermissionService;
import org.junit.jupiter.api.Test;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.jdbc.core.JdbcTemplate;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.regex.Pattern;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

/** MySQL 方言结构锁与失败传播；真实建表、ngram 和重放由 MySQL 集成用例验证。 */
class DocPrdReaderSchemaTest {
    @Test void scriptsArePackagedRegisteredAndIdenticalToReferenceCopies() throws Exception {
        for (String script : DocPrdReaderSchema.SCRIPTS) {
            assertEquals(Files.readString(Path.of("sql", script)), MeetingMinutesSchema.raw(script));
            assertFalse(DocPrdReaderSchema.statements(script).isEmpty());
        }
        var entry = MigrationCatalog.readAll().stream()
                .filter(e -> DocSchemaMigrationInitializer.VERSION_PRD_READER.equals(e.getVersionKey()))
                .findFirst().orElseThrow();
        assertEquals(MigrationStatus.ACTIVE, entry.getStatus());
        assertEquals("docSchemaMigrationInitializer", entry.getExecutor());
        assertEquals(List.of("doc:prd-book-v1.0"), entry.getDependencies());
        // scriptFiles 是 catalog 的元数据，MigrationEntry 不映射它，直接锁定原始 JSON。
        try (var in = getClass().getResourceAsStream("/db/migrations/catalog.json")) {
            assertNotNull(in);
            var raw = new com.fasterxml.jackson.databind.ObjectMapper().readTree(in).path("migrations");
            var registered = java.util.stream.StreamSupport.stream(raw.spliterator(), false)
                    .filter(e -> e.path("versionKey").asText().equals(DocSchemaMigrationInitializer.VERSION_PRD_READER))
                    .findFirst().orElseThrow().path("scriptFiles");
            assertEquals(DocPrdReaderSchema.SCRIPTS, java.util.stream.StreamSupport.stream(registered.spliterator(), false)
                    .map(com.fasterxml.jackson.databind.JsonNode::asText).toList());
        }
        assertTrue(MigrationCatalog.validate(MigrationCatalog.readAll()).isEmpty());
    }

    @Test void contractsIncludeAllColumnsAndIndexesWithoutDuplicateTables() {
        var contracts = new LegacyCoreContracts().contracts();
        var prd = contracts.stream().filter(c -> c.table().startsWith("doc_prd_")).toList();
        assertEquals(18, prd.size());
        assertEquals(18, prd.stream().map(ContractSpec::table).distinct().count());
        assertEquals(5, prd.stream().filter(c -> c.name().startsWith("doc-prd-revision:")).count());
        assertEquals(List.of(3, 6, 7), DocPrdReaderSchema.newTableContracts().stream()
                .map(c -> c.requiredColumns().size()).toList());
        for (var addition : DocPrdReaderSchema.additions()) {
            var spec = prd.stream().filter(c -> c.table().equals(addition.table())).findFirst().orElseThrow();
            assertTrue(spec.requiredColumns().contains(new ContractSpec.ColumnSpec(addition.column(), addition.ddl())));
        }
        var search = prd.stream().filter(c -> c.table().equals("doc_prd_search_index")).findFirst().orElseThrow();
        assertTrue(search.requiredIndexes().stream().anyMatch(i -> i.index().equals("ft_prd_si_text")));
        assertTrue(search.createTableIfMissing().contains("WITH PARSER ngram"));
        assertThrows(IllegalArgumentException.class, () -> DocPrdReaderSchema.statements("unregistered.sql"));
    }

    @Test void addsMissingColumnsButDoesNotRepeatAlterOnExistingColumns() {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        when(jdbc.queryForObject(contains("information_schema.COLUMNS"), eq(Long.class), anyString(), anyString()))
                .thenReturn(0L);
        DocPrdReaderSchema.migrate(jdbc);
        for (var addition : DocPrdReaderSchema.additions()) verify(jdbc).execute(addition.ddl());
        verify(jdbc, times(9)).execute(anyString());
        clearInvocations(jdbc);
        when(jdbc.queryForObject(contains("information_schema.COLUMNS"), eq(Long.class), anyString(), anyString()))
                .thenReturn(1L);
        DocPrdReaderSchema.migrate(jdbc);
        verify(jdbc, never()).execute(startsWith("ALTER TABLE"));
        verify(jdbc, times(3)).execute(startsWith("CREATE TABLE IF NOT EXISTS"));
    }

    @Test void ddlAndMetadataFailuresPropagate() {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        doThrow(new DataAccessResourceFailureException("拒绝 DDL")).when(jdbc).execute(startsWith("ALTER TABLE"));
        assertThrows(DataAccessResourceFailureException.class, () -> DocPrdReaderSchema.migrate(jdbc));
        reset(jdbc);
        when(jdbc.queryForObject(contains("information_schema.COLUMNS"), eq(Long.class), anyString(), anyString()))
                .thenThrow(new DataAccessResourceFailureException("连接失败"));
        assertThrows(DataAccessResourceFailureException.class, () -> DocPrdReaderSchema.migrate(jdbc));
        verify(jdbc, never()).execute(startsWith("ALTER TABLE"));
    }

    @Test void verifierRejectsMissingColumnForeignKeyIndexAndWrongFulltextType() {
        JdbcTemplate jdbc = readyMetadata();
        assertDoesNotThrow(() -> DocPrdReaderSchema.verify(jdbc));
        when(jdbc.queryForList(contains("SELECT COLUMN_NAME"), eq(String.class), eq("doc_prd_bookmark")))
                .thenReturn(List.of());
        assertThrows(IllegalStateException.class, () -> DocPrdReaderSchema.verify(jdbc));
        JdbcTemplate missingFk = readyMetadata();
        when(missingFk.queryForList(contains("SELECT CONSTRAINT_NAME"), eq(String.class), eq("doc_prd_favorite")))
                .thenReturn(List.of());
        assertThrows(IllegalStateException.class, () -> DocPrdReaderSchema.verify(missingFk));
        JdbcTemplate missingIndex = readyMetadata();
        when(missingIndex.queryForList(contains("SELECT DISTINCT INDEX_NAME"), eq(String.class), eq("doc_prd_search_index")))
                .thenReturn(List.of("PRIMARY", "idx_prd_si_version"));
        assertThrows(IllegalStateException.class, () -> DocPrdReaderSchema.verify(missingIndex));
        JdbcTemplate wrongType = readyMetadata();
        when(wrongType.queryForObject(contains("INDEX_TYPE='FULLTEXT'"), eq(Long.class))).thenReturn(0L);
        assertThrows(IllegalStateException.class, () -> DocPrdReaderSchema.verify(wrongType));
        JdbcTemplate missingAddition = readyMetadata();
        when(missingAddition.queryForObject(contains("information_schema.COLUMNS"), eq(Long.class),
                eq("doc_prd_annotation"), eq("state_version"))).thenReturn(0L);
        assertThrows(IllegalStateException.class, () -> DocPrdReaderSchema.verify(missingAddition));
    }

    @Test void initializerPassesBothCallbacksAndRechecksPreviouslyAppliedMigration() {
        JdbcTemplate jdbc = readyMetadata();
        SchemaVersionTracker tracker = mock(SchemaVersionTracker.class);
        var initializer = new DocSchemaMigrationInitializer(jdbc, tracker, mock(PermissionService.class),
                mock(com.mftb.admin.service.doc.DocPrdRevisionService.class));
        when(tracker.applyOnce(eq(DocSchemaMigrationInitializer.VERSION_PRD_READER), any(Runnable.class), any(Runnable.class)))
                .thenAnswer(call -> {
                    call.<Runnable>getArgument(1).run();
                    call.<Runnable>getArgument(2).run();
                    return true;
                });
        initializer.migratePrdReader();
        verify(jdbc, times(3)).execute(startsWith("CREATE TABLE"));
        clearInvocations(jdbc);
        doReturn(false).when(tracker).applyOnce(eq(DocSchemaMigrationInitializer.VERSION_PRD_READER),
                any(Runnable.class), any(Runnable.class));
        initializer.migratePrdReader();
        verify(jdbc, times(3)).execute(startsWith("CREATE TABLE"));
        verify(jdbc).queryForObject(contains("INDEX_TYPE='FULLTEXT'"), eq(Long.class));
    }

    private JdbcTemplate readyMetadata() {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        for (var contract : DocPrdReaderSchema.newTableContracts()) {
            when(jdbc.queryForList(contains("SELECT COLUMN_NAME"), eq(String.class), eq(contract.table())))
                    .thenReturn(contract.requiredColumns().stream().map(ContractSpec.ColumnSpec::column).toList());
            var constraints = Pattern.compile("CONSTRAINT ([a-z_]+)").matcher(contract.createTableIfMissing())
                    .results().map(m -> m.group(1)).toList();
            when(jdbc.queryForList(contains("SELECT CONSTRAINT_NAME"), eq(String.class), eq(contract.table())))
                    .thenReturn(constraints);
            when(jdbc.queryForList(contains("SELECT DISTINCT INDEX_NAME"), eq(String.class), eq(contract.table())))
                    .thenReturn(contract.requiredIndexes().stream().map(ContractSpec.IndexSpec::index).toList());
        }
        when(jdbc.queryForObject(contains("information_schema.COLUMNS"), eq(Long.class), anyString(), anyString())).thenReturn(1L);
        when(jdbc.queryForObject(contains("INDEX_TYPE='FULLTEXT'"), eq(Long.class))).thenReturn(1L);
        return jdbc;
    }
}
