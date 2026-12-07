/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属专有软件组成部分，完整许可条款见仓库根目录 LICENSE。
 */
package com.mftb.admin.config;

import com.mftb.admin.config.migration.ContractSpec;
import com.mftb.admin.config.migration.MigrationCatalog;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.regex.Pattern;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class DocPrdRevisionSchemaTest {
    @Test void schemaIsPackagedRegisteredAndReferenceMatches() throws Exception {
        assertEquals(Files.readString(Path.of("sql",DocPrdRevisionSchema.SCRIPT)),MeetingMinutesSchema.raw(DocPrdRevisionSchema.SCRIPT));
        assertEquals(5,DocPrdRevisionSchema.contracts().size());
        assertTrue(MigrationCatalog.validate(MigrationCatalog.readAll()).isEmpty());
        assertTrue(MigrationCatalog.readAll().stream().anyMatch(item -> item.getVersionKey().equals("doc:prd-revision-v1.0")));
        assertTrue(MigrationCatalog.readAll().stream().anyMatch(item -> item.getVersionKey().equals("doc:prd-revision-baseline-v1.0")));
        String sql=MeetingMinutesSchema.raw(DocPrdRevisionSchema.SCRIPT);
        assertTrue(sql.contains("UNIQUE KEY uk_prd_revision_no (version_id, revision_no)"));
        assertTrue(sql.contains("UNIQUE KEY uk_prd_write_operation (version_id, operation_id)"));
        assertTrue(sql.contains("fk_prd_revision_asset_asset"));
        assertFalse(sql.contains("ON DELETE CASCADE"),"删除版本不能级联清掉不可变历史");
        assertFalse(sql.contains("DROP TABLE"));
    }
    @Test void missingColumnsConstraintsOrIndexesBlockReadiness() {
        JdbcTemplate ready=ready();
        assertDoesNotThrow(() -> DocPrdRevisionSchema.verify(ready));
        when(ready.queryForList(contains("COLUMN_NAME"),eq(String.class),eq("doc_prd_revision"))).thenReturn(List.of());
        assertThrows(IllegalStateException.class,() -> DocPrdRevisionSchema.verify(ready));
        JdbcTemplate missingConstraint=ready();
        when(missingConstraint.queryForList(contains("CONSTRAINT_NAME"),eq(String.class),eq("doc_prd_revision_asset"))).thenReturn(List.of());
        assertThrows(IllegalStateException.class,() -> DocPrdRevisionSchema.verify(missingConstraint));
        JdbcTemplate missingIndex=ready();
        when(missingIndex.queryForList(contains("INDEX_NAME"),eq(String.class),eq("doc_prd_write_receipt"))).thenReturn(List.of("PRIMARY"));
        assertThrows(IllegalStateException.class,() -> DocPrdRevisionSchema.verify(missingIndex));
    }
    @Test void migrationPropagatesFailureAndBaselineCannotBeSilentlySkipped() {
        JdbcTemplate jdbc=mock(JdbcTemplate.class);
        doThrow(new IllegalStateException("DDL拒绝")).when(jdbc).execute(anyString());
        assertThrows(IllegalStateException.class,() -> DocPrdRevisionSchema.migrate(jdbc));
        when(jdbc.queryForObject(contains("COUNT(*)"),eq(Long.class))).thenReturn(1L);
        assertThrows(IllegalStateException.class,() -> DocPrdRevisionSchema.verifyBaseline(jdbc));
        when(jdbc.queryForObject(contains("COUNT(*)"),eq(Long.class))).thenReturn(0L);
        assertDoesNotThrow(() -> DocPrdRevisionSchema.verifyBaseline(jdbc));
    }
    private JdbcTemplate ready() {
        JdbcTemplate jdbc=mock(JdbcTemplate.class);
        for (ContractSpec contract : DocPrdRevisionSchema.contracts()) {
            when(jdbc.queryForList(contains("COLUMN_NAME"),eq(String.class),eq(contract.table())))
                    .thenReturn(contract.requiredColumns().stream().map(ContractSpec.ColumnSpec::column).toList());
            when(jdbc.queryForList(contains("CONSTRAINT_NAME"),eq(String.class),eq(contract.table())))
                    .thenReturn(Pattern.compile("CONSTRAINT ([a-z_]+)").matcher(contract.createTableIfMissing()).results().map(m -> m.group(1)).toList());
            java.util.ArrayList<String> indexes=new java.util.ArrayList<>(List.of("PRIMARY"));
            Pattern.compile("(?:UNIQUE KEY|KEY) ([a-z_]+)").matcher(contract.createTableIfMissing()).results().forEach(m -> indexes.add(m.group(1)));
            when(jdbc.queryForList(contains("INDEX_NAME"),eq(String.class),eq(contract.table()))).thenReturn(indexes);
        }
        return jdbc;
    }
}
