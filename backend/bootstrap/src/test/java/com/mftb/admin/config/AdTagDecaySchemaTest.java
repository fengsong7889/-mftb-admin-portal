/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
package com.mftb.admin.config;

import com.mftb.admin.config.migration.MigrationLock;
import com.mftb.admin.service.support.AdTagDecayPolicy;
import com.mftb.admin.service.AdTagDecayPolicyService;
import org.springframework.test.util.ReflectionTestUtils;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Pattern;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class AdTagDecaySchemaTest {
    private final JdbcTemplate jdbc = mock(JdbcTemplate.class);
    private final SchemaVersionTracker tracker = mock(SchemaVersionTracker.class);
    private final MigrationLock lock = mock(MigrationLock.class);
    private final AdTagDecayPolicyService service = mock(AdTagDecayPolicyService.class);
    private final AdTagDecaySchema schema = new AdTagDecaySchema(jdbc, tracker, lock, service);

    @Test
    void resourceReferenceAndContractsShareTheSameDdl() throws Exception {
        assertEquals(Files.readString(Path.of("sql", AdTagDecaySchema.SCRIPT)), MeetingMinutesSchema.raw(AdTagDecaySchema.SCRIPT));
        var contracts = schema.contracts();
        assertEquals(2, contracts.size());
        assertEquals(List.of("biz_ad_tag_decay_policy", "biz_ad_tag_decay_revision"), contracts.stream().map(c -> c.table()).toList());
        contracts.forEach(contract -> {
            assertEquals(7, contract.requiredColumns().size());
            assertTrue(contract.createTableIfMissing().contains("CHECK"));
            assertEquals("PRIMARY", contract.requiredIndexes().get(0).index());
        });
        assertTrue(contracts.get(1).createTableIfMissing().contains("PRIMARY KEY (policy_id, revision)"));
        assertTrue(contracts.get(1).createTableIfMissing().contains("FOREIGN KEY (policy_id)"));
    }

    @Test
    void seedOnlyFillsAbsentRowsAndDdlErrorsPropagate() {
        schema.migrate();
        verify(jdbc, times(2)).execute(startsWith("CREATE TABLE IF NOT EXISTS"));
        verify(jdbc).update(contains("WHERE NOT EXISTS (SELECT 1 FROM biz_ad_tag_decay_policy"), eq(AdTagDecayPolicy.defaults().toString()));
        verify(jdbc).update(contains("revision = 1 AND NOT EXISTS"));
        doThrow(new IllegalStateException("ddl failure")).when(jdbc).execute(anyString());
        assertThrows(IllegalStateException.class, schema::migrate);
    }

    private void ready() {
        for (var contract : schema.contracts()) {
            when(jdbc.queryForList(contains("information_schema.COLUMNS"), eq(String.class), eq(contract.table())))
                    .thenReturn(contract.requiredColumns().stream().map(c -> c.column()).toList());
            var constraints = new ArrayList<String>();
            constraints.add("PRIMARY");
            var matcher = Pattern.compile("CONSTRAINT ([a-z_]+)").matcher(contract.createTableIfMissing());
            while (matcher.find()) constraints.add(matcher.group(1));
            when(jdbc.queryForList(contains("information_schema.TABLE_CONSTRAINTS"), eq(String.class), eq(contract.table()))).thenReturn(constraints);
        }
        when(jdbc.queryForList("SELECT config_json FROM biz_ad_tag_decay_policy WHERE id = 1", String.class))
                .thenReturn(List.of(AdTagDecayPolicy.defaults().toString()));
        when(jdbc.queryForObject(startsWith("SELECT COUNT(*) FROM biz_ad_tag_decay_policy"), eq(Long.class))).thenReturn(1L);
        when(jdbc.queryForObject("SELECT schema_version FROM biz_ad_tag_decay_policy WHERE id = 1", Integer.class)).thenReturn(1);
    }

    @Test
    void verifyChecksColumnsConstraintsAndMatchingHistory() {
        ready();
        assertDoesNotThrow(schema::verify);
        when(jdbc.queryForObject(startsWith("SELECT COUNT(*) FROM biz_ad_tag_decay_policy"), eq(Long.class))).thenReturn(0L);
        assertThrows(IllegalStateException.class, schema::verify);
        ready();
        when(jdbc.queryForList(contains("information_schema.TABLE_CONSTRAINTS"), eq(String.class), eq("biz_ad_tag_decay_revision")))
                .thenReturn(List.of("PRIMARY"));
        assertThrows(IllegalStateException.class, schema::verify);
    }

    private void checks(String first, String after) {
        when(jdbc.queryForList(contains("CHECK_CLAUSE"), eq(String.class), eq("biz_ad_tag_decay_policy"), eq("ck_ad_decay_version")))
                .thenReturn(List.of(first), List.of(after));
        when(jdbc.queryForList(contains("CHECK_CLAUSE"), eq(String.class), eq("biz_ad_tag_decay_revision"), eq("ck_ad_decay_revision")))
                .thenReturn(List.of(first), List.of(after));
    }

    @Test
    void v2DdlIsMirroredAndConstraintReplacementIsAtomicAndRepeatable() throws Exception {
        assertEquals(Files.readString(Path.of("sql", AdTagDecaySchema.V2_SCRIPT)), MeetingMinutesSchema.raw(AdTagDecaySchema.V2_SCRIPT));
        checks("((`schema_version` = 1) and (`revision` >= 1))", "((`schema_version` in (1,2)) and (`revision` >= 1))");
        schema.migrateV2();
        verify(jdbc, times(2)).execute(argThat((String sql) -> sql.startsWith("ALTER TABLE") && sql.contains("DROP CHECK") && sql.contains("ADD CONSTRAINT")));
        verify(service).upgradeStorageToV2();
        clearInvocations(jdbc, service);
        schema.migrateV2();
        verify(jdbc, never()).execute(anyString());
        verify(service).upgradeStorageToV2();
    }

    @Test
    void v2DdlFailurePreventsDataUpgradeAndUnknownCheckFailsClosed() {
        checks("schema_version = 1 AND revision >= 1", "schema_version IN (1,2) AND revision >= 1");
        doThrow(new IllegalStateException("ddl failure")).when(jdbc).execute(anyString());
        assertThrows(IllegalStateException.class, schema::migrateV2);
        verifyNoInteractions(service);
        reset(jdbc);
        checks("revision >= 0", "revision >= 0");
        assertThrows(IllegalStateException.class, schema::migrateV2);
        verify(jdbc, never()).execute(anyString());
    }

    @Test
    void v2ReadinessChecksSchemaJsonAndHistoryTogether() {
        ready();
        checks("schema_version IN (1, 2) AND revision >= 1", "schema_version IN (1,2) AND revision >= 1");
        when(jdbc.queryForObject("SELECT schema_version FROM biz_ad_tag_decay_policy WHERE id = 1", Integer.class)).thenReturn(2);
        assertThrows(RuntimeException.class, schema::verifyV2);
        when(jdbc.queryForList("SELECT config_json FROM biz_ad_tag_decay_policy WHERE id = 1", String.class))
                .thenReturn(List.of(AdTagDecayPolicy.upgrade(AdTagDecayPolicy.defaults()).toString()));
        assertDoesNotThrow(schema::verifyV2);
        when(jdbc.queryForObject(startsWith("SELECT COUNT(*) FROM biz_ad_tag_decay_policy"), eq(Long.class))).thenReturn(0L);
        assertThrows(IllegalStateException.class, schema::verifyV2);
    }

    @Test
    void enabledMigrationUsesRegisteredVersionAndPostVerification() {
        ready();
        checks("schema_version IN (1,2) AND revision >= 1", "schema_version IN (1,2) AND revision >= 1");
        when(jdbc.queryForObject("SELECT schema_version FROM biz_ad_tag_decay_policy WHERE id = 1", Integer.class)).thenReturn(2);
        when(jdbc.queryForList("SELECT config_json FROM biz_ad_tag_decay_policy WHERE id = 1", String.class))
                .thenReturn(List.of(AdTagDecayPolicy.upgrade(AdTagDecayPolicy.defaults()).toString()));
        when(jdbc.queryForObject("SELECT DATABASE()", String.class)).thenReturn("test_db");
        doAnswer(invocation -> { ((Runnable) invocation.getArgument(2)).run(); return null; })
                .when(lock).runExclusive(anyString(), anyInt(), any(Runnable.class));
        ReflectionTestUtils.setField(schema, "v2Enabled", true);
        schema.run();
        verify(tracker).applyOnce(eq(AdTagDecaySchema.V2_VERSION), any(Runnable.class), any(Runnable.class));
        verify(jdbc, atLeastOnce()).queryForList(contains("CHECK_CLAUSE"), eq(String.class), eq("biz_ad_tag_decay_policy"), eq("ck_ad_decay_version"));
    }

    @Test
    void v3DdlIsMirroredAndAcceptsBothLegacyChecks() throws Exception {
        assertEquals(Files.readString(Path.of("sql", AdTagDecaySchema.V3_SCRIPT)), MeetingMinutesSchema.raw(AdTagDecaySchema.V3_SCRIPT));
        checks("((`schema_version` = 1) and (`revision` >= 1))", "((`schema_version` in (1,2,3)) and (`revision` >= 1))");
        schema.migrateV3();
        verify(jdbc, times(2)).execute(argThat((String sql) -> sql.startsWith("ALTER TABLE") && sql.contains("DROP CHECK") && sql.contains("ADD CONSTRAINT")));
        verify(service).upgradeStorageToV3();
        // v3 不要求先跑 v2：从 v2 约束态也能直接放宽
        clearInvocations(jdbc, service);
        checks("((`schema_version` in (1,2)) and (`revision` >= 1))", "((`schema_version` in (1,2,3)) and (`revision` >= 1))");
        schema.migrateV3();
        verify(jdbc, times(2)).execute(anyString());
        verify(service).upgradeStorageToV3();
    }

    @Test
    void v3DdlFailurePreventsDataUpgradeAndUnknownCheckFailsClosed() {
        checks("schema_version = 1 AND revision >= 1", "schema_version IN (1,2,3) AND revision >= 1");
        doThrow(new IllegalStateException("ddl failure")).when(jdbc).execute(anyString());
        assertThrows(IllegalStateException.class, schema::migrateV3);
        verifyNoInteractions(service);
        reset(jdbc);
        checks("revision >= 0", "revision >= 0");
        assertThrows(IllegalStateException.class, schema::migrateV3);
        verify(jdbc, never()).execute(anyString());
    }

    @Test
    void v3ReadinessChecksConstraintFlattenedJsonAndHistoryTogether() {
        ready();
        checks("schema_version IN (1,2,3) AND revision >= 1", "schema_version IN (1,2,3) AND revision >= 1");
        when(jdbc.queryForObject("SELECT schema_version FROM biz_ad_tag_decay_policy WHERE id = 1", Integer.class)).thenReturn(3);
        assertThrows(RuntimeException.class, schema::verifyV3);
        when(jdbc.queryForList("SELECT config_json FROM biz_ad_tag_decay_policy WHERE id = 1", String.class))
                .thenReturn(List.of(AdTagDecayPolicy.v3Defaults().toString()));
        assertDoesNotThrow(schema::verifyV3);
        when(jdbc.queryForObject(startsWith("SELECT COUNT(*) FROM biz_ad_tag_decay_policy"), eq(Long.class))).thenReturn(0L);
        assertThrows(IllegalStateException.class, schema::verifyV3);
    }

    @Test
    void v3EnabledRunsV3InsteadOfV2() {
        ready();
        checks("schema_version IN (1,2,3) AND revision >= 1", "schema_version IN (1,2,3) AND revision >= 1");
        when(jdbc.queryForObject("SELECT schema_version FROM biz_ad_tag_decay_policy WHERE id = 1", Integer.class)).thenReturn(3);
        when(jdbc.queryForList("SELECT config_json FROM biz_ad_tag_decay_policy WHERE id = 1", String.class))
                .thenReturn(List.of(AdTagDecayPolicy.v3Defaults().toString()));
        when(jdbc.queryForObject("SELECT DATABASE()", String.class)).thenReturn("test_db");
        doAnswer(invocation -> { ((Runnable) invocation.getArgument(2)).run(); return null; })
                .when(lock).runExclusive(anyString(), anyInt(), any(Runnable.class));
        ReflectionTestUtils.setField(schema, "v2Enabled", true);
        ReflectionTestUtils.setField(schema, "v3Enabled", true);
        schema.run();
        verify(tracker).applyOnce(eq(AdTagDecaySchema.V3_VERSION), any(Runnable.class), any(Runnable.class));
        verify(tracker, never()).applyOnce(eq(AdTagDecaySchema.V2_VERSION), any(Runnable.class), any(Runnable.class));
    }

    @Test
    void verifyStillRunsWhenMigrationVersionWasAlreadyRecorded() {
        ready();
        when(jdbc.queryForObject("SELECT DATABASE()", String.class)).thenReturn("test_db");
        doAnswer(invocation -> { ((Runnable) invocation.getArgument(2)).run(); return null; })
                .when(lock).runExclusive(anyString(), anyInt(), any(Runnable.class));
        when(tracker.applyOnce(eq(AdTagDecaySchema.VERSION), any(Runnable.class), any(Runnable.class))).thenReturn(false);
        schema.run();
        verify(jdbc).queryForList("SELECT config_json FROM biz_ad_tag_decay_policy WHERE id = 1", String.class);
        verify(tracker, never()).applyOnce(eq(AdTagDecaySchema.V2_VERSION), any(Runnable.class), any(Runnable.class));
        verifyNoInteractions(service);
    }
}
