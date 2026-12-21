/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属专有软件组成部分，完整许可见仓库根目录 LICENSE。
 */
package com.mftb.admin.config;

import com.mftb.admin.config.migration.ContractSpec;
import com.mftb.admin.config.migration.MigrationLock;
import com.mftb.admin.config.migration.MigrationCatalog;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import java.util.List;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.mockito.ArgumentMatchers.*;

/** 这里只测试资源/契约及失败传播；不能冒充 MySQL 外键/行锁集成验收。 */
class BillingCurrencySchemaTest {
    @Test
    void metadataContractHasFourOrderedTablesAndGroupDefault() {
        var schema = new BillingCurrencySchemaInitializer(mock(JdbcTemplate.class),mock(SchemaVersionTracker.class),mock(MigrationLock.class));
        var contracts = schema.contracts();
        assertEquals(List.of("sys_currency","sys_billing_territory","biz_group_billing_market","biz_billing_idempotency","biz_merchant_group"),contracts.stream().map(ContractSpec::table).toList());
        assertEquals(4,contracts.stream().filter(c->c.createTableIfMissing()!=null).count());
        assertTrue(contracts.get(1).createTableIfMissing().contains("UNIQUE KEY uk_billing_territory_currency"));
        assertTrue(contracts.get(2).createTableIfMissing().contains("FOREIGN KEY (group_id)"));
        assertTrue(contracts.get(3).createTableIfMissing().contains("PRIMARY KEY (principal_key,operation_type,request_key)"));
    }
    @Test
    void scriptHasExplicitMoDefaultAndDoesNotOverwriteBalancesOrStoreCurrency() {
        var statements = MeetingMinutesSchema.statements(BillingCurrencySchemaInitializer.SCRIPT);
        assertEquals(13,statements.size());
        assertTrue(statements.stream().anyMatch(sql->sql.contains("'MO','CN','MOP'")));
        assertTrue(statements.stream().anyMatch(sql->sql.contains("'commerce.money_mode','legacy_mop'")));
        assertFalse(statements.stream().anyMatch(sql->sql.contains("UPDATE biz_fin") || sql.contains("UPDATE biz_ad_order") || sql.contains("UPDATE biz_store")));
    }
    @Test
    void menuMigrationIsRegisteredAndKeepsMetadataVersion() throws Exception {
        var entries = MigrationCatalog.readAll();
        assertTrue(MigrationCatalog.validate(entries).isEmpty());
        var entry = entries.stream().filter(e -> BillingCurrencySchemaInitializer.MENU_VERSION.equals(e.getVersionKey())).findFirst().orElseThrow();
        assertEquals("billingCurrencySchemaInitializer", entry.getExecutor());
        assertEquals(List.of(BillingCurrencySchemaInitializer.VERSION), entry.getDependencies());
        assertEquals("billing:currency-metadata-v1", BillingCurrencySchemaInitializer.VERSION);
    }

    @Test
    void freshMenuUsesIndependentActionsAndDoesNotTouchExistingGrants() {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        var schema = new BillingCurrencySchemaInitializer(jdbc, mock(SchemaVersionTracker.class), mock(MigrationLock.class));
        schema.seedMenu();
        var sql = org.mockito.ArgumentCaptor.forClass(String.class);
        var arguments = org.mockito.ArgumentCaptor.forClass(Object[].class);
        verify(jdbc, times(2)).update(sql.capture(), arguments.capture());
        assertTrue(sql.getAllValues().get(0).contains("WHERE NOT EXISTS"));
        assertEquals(List.of("billing-territory-config", "/territory-currency-config", "[\"view\",\"edit\"]", "billing-territory-config"), List.of(arguments.getAllValues().get(0)));
        String update = sql.getAllValues().get(1);
        assertTrue(update.contains("WHERE menu_key=? AND deleted=0"));
        String changedFields = update.substring(0, update.indexOf(" WHERE "));
        assertFalse(changedFields.contains("status="));
        assertFalse(changedFields.contains("deleted="));
        assertFalse(changedFields.contains("name="));
        assertFalse(changedFields.contains("sort_order="));
        assertTrue(sql.getAllValues().stream().noneMatch(s -> s.contains("sys_role_menu") || s.contains("sys_department_menu") || s.contains("sys_role_system")));
        verifyNoMoreInteractions(jdbc);
    }

    @Test
    void newMenuMigrationExecutesAndVerifiesOnce() {
        var tracker = mock(SchemaVersionTracker.class);
        var schema = spy(new BillingCurrencySchemaInitializer(mock(JdbcTemplate.class), tracker, mock(MigrationLock.class)));
        doNothing().when(schema).seedMenu();
        doNothing().when(schema).verifyMenu();
        when(tracker.applyOnce(eq(BillingCurrencySchemaInitializer.MENU_VERSION), any(Runnable.class), any(Runnable.class))).thenAnswer(call -> {
            ((Runnable) call.getArgument(1)).run();
            ((Runnable) call.getArgument(2)).run();
            return true;
        });
        schema.reconcileMenu();
        verify(schema, times(1)).seedMenu();
        verify(schema, times(1)).verifyMenu();
    }

    @Test
    void appliedMetadataAndMenuStillReconcileUnderMigrationLockEveryStartup() {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        var tracker = mock(SchemaVersionTracker.class);
        var lock = mock(MigrationLock.class);
        var schema = spy(new BillingCurrencySchemaInitializer(jdbc, tracker, lock));
        doNothing().when(schema).verify();
        doNothing().when(schema).seedMenu();
        doNothing().when(schema).verifyMenu();
        when(jdbc.queryForObject("SELECT DATABASE()", String.class)).thenReturn("billing_test");
        doAnswer(call -> { ((Runnable) call.getArgument(2)).run(); return null; })
                .when(lock).runExclusive(eq("mftb:schema:billing_test"), eq(120), any(Runnable.class));
        schema.run();
        schema.run();
        verify(schema, never()).migrate();
        verify(schema, times(2)).seedMenu();
        verify(schema, times(2)).verifyMenu();
        verify(lock, times(2)).runExclusive(eq("mftb:schema:billing_test"), eq(120), any(Runnable.class));
    }

    @Test
    void menuWriteAndMissingContractFailuresPropagate() {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        var schema = new BillingCurrencySchemaInitializer(jdbc, mock(SchemaVersionTracker.class), mock(MigrationLock.class));
        assertThrows(IllegalStateException.class, schema::verifyMenu);
        when(jdbc.queryForObject(contains("SELECT COUNT(*) FROM sys_menu"), eq(Integer.class), any(Object[].class))).thenReturn(1);
        assertDoesNotThrow(schema::verifyMenu);
        doThrow(new IllegalStateException("菜单写入失败")).when(jdbc).update(anyString(), any(Object[].class));
        assertThrows(IllegalStateException.class, schema::reconcileMenu);
    }

    @Test
    void missingStructureFailsAndDdlFailureIsNotSwallowed() {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        var schema = new BillingCurrencySchemaInitializer(jdbc,mock(SchemaVersionTracker.class),mock(MigrationLock.class));
        assertThrows(IllegalStateException.class,schema::verify);
        doThrow(new IllegalStateException("DDL failed")).when(jdbc).execute(anyString());
        assertThrows(IllegalStateException.class,schema::migrate);
        verify(jdbc,never()).update(contains("INSERT INTO biz_group_billing_market"),any(Object[].class));
    }
}
