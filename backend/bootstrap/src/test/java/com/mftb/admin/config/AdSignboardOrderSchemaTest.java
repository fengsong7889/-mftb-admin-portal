/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属作者个人所有的专有软件，完整许可见仓库根目录 LICENSE。
 */
package com.mftb.admin.config;

import com.mftb.admin.config.migration.ContractRegistry;
import java.util.List;
import org.h2.jdbcx.JdbcDataSource;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class AdSignboardOrderSchemaTest {
    @Test
    void missingTableIsCreatedIdempotentlyAndPreservesMoneyAndScenario() {
        JdbcDataSource ds = new JdbcDataSource();
        ds.setURL("jdbc:h2:mem:signboard_schema;MODE=MySQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1");
        JdbcTemplate jdbc = new JdbcTemplate(ds);
        jdbc.execute("CREATE TABLE biz_ad_order (id BIGINT PRIMARY KEY)");
        jdbc.update("INSERT INTO biz_ad_order VALUES (1)");
        jdbc.execute(AdSignboardOrderSchema.DDL);
        jdbc.update("INSERT INTO biz_ad_order_item_signboard (order_id, order_no, biz_date, label_type, scenario, sale_price) "
                + "VALUES (1, 'DDZP1', CURRENT_DATE, 'hot', 'district', 187.50)");
        jdbc.execute(AdSignboardOrderSchema.DDL);
        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM biz_ad_order_item_signboard", Integer.class));
        assertEquals("district", jdbc.queryForObject("SELECT scenario FROM biz_ad_order_item_signboard", String.class));
        assertEquals(new java.math.BigDecimal("187.50"), jdbc.queryForObject(
                "SELECT sale_price FROM biz_ad_order_item_signboard", java.math.BigDecimal.class));
        assertThrows(org.springframework.dao.DataAccessException.class, () -> jdbc.update(
                "INSERT INTO biz_ad_order_item_signboard (order_id, order_no, biz_date, label_type) VALUES (2, 'bad', CURRENT_DATE, 'hot')"));
    }

    @Test
    void legacyTableAddsOnlyMissingScenarioAndChecksBeforeAltering() {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        when(jdbc.queryForObject(anyString(), eq(Integer.class), eq(AdSignboardOrderSchema.TABLE), anyString()))
                .thenReturn(1);
        when(jdbc.queryForObject(contains("INFORMATION_SCHEMA.COLUMNS"), eq(Integer.class),
                eq(AdSignboardOrderSchema.TABLE), eq("scenario"))).thenReturn(0, 1);
        AdSignboardOrderSchema.ensure(jdbc);
        AdSignboardOrderSchema.ensure(jdbc);
        verify(jdbc, times(1)).execute(contains("ADD COLUMN scenario"));
        AdSignboardOrderSchema.verify(jdbc);
    }

    @Test
    void missingStructureFailsVerificationAndContractIncludesAllMappedFields() {
        assertThrows(IllegalStateException.class, () -> AdSignboardOrderSchema.verify(mock(JdbcTemplate.class)));
        var contract = new ContractRegistry(List.of(new AdSignboardOrderSchema())).allContracts().stream()
                .filter(c -> c.table().equals(AdSignboardOrderSchema.TABLE)).toList();
        assertEquals(1, contract.size());
        assertEquals(13, contract.get(0).requiredColumns().size());
        assertEquals(AdSignboardOrderSchema.DDL, contract.get(0).createTableIfMissing());
        assertTrue(contract.get(0).requiredColumns().stream().anyMatch(c -> c.column().equals("scenario") && c.healable()));
    }
}
