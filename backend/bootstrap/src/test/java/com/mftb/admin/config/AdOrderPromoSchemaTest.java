/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属作者个人所有的专有软件，完整许可见仓库根目录 LICENSE。
 */
package com.mftb.admin.config;

import org.h2.jdbcx.JdbcDataSource;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import static org.junit.jupiter.api.Assertions.*;

class AdOrderPromoSchemaTest {
    @Test
    void originalDdlIsIdempotentAndEnforcesOwnedUniqueSnapshots() {
        JdbcDataSource ds = new JdbcDataSource();
        ds.setURL("jdbc:h2:mem:promo_schema;MODE=MySQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1;"
                + "INIT=CREATE SCHEMA IF NOT EXISTS promo_schema\\;SET SCHEMA promo_schema");
        JdbcTemplate jdbc = new JdbcTemplate(ds);
        jdbc.execute("CREATE TABLE biz_ad_order (id BIGINT PRIMARY KEY)");
        jdbc.update("INSERT INTO biz_ad_order VALUES (1)");
        assertThrows(IllegalStateException.class, () -> AdOrderPromoSchema.verify(jdbc));
        jdbc.execute(AdOrderPromoSchema.DDL); jdbc.execute(AdOrderPromoSchema.DDL);
        AdOrderPromoSchema.verify(jdbc);
        String sql = "INSERT INTO biz_ad_order_promo_snapshot (order_id, source, eligibility_key, payload, generated_at, updated_at) "
                + "VALUES (?, ?, 'key', '{}', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)";
        jdbc.update(sql, 1, "MOCK");
        assertThrows(org.springframework.dao.DataAccessException.class, () -> jdbc.update(sql, 1, "MOCK"));
        assertThrows(org.springframework.dao.DataAccessException.class, () -> jdbc.update(sql, 2, "MOCK"));
        assertThrows(org.springframework.dao.DataAccessException.class, () -> jdbc.update(sql, 1, "UNKNOWN"));
        assertThrows(org.springframework.dao.DataAccessException.class,
                () -> jdbc.update("UPDATE biz_ad_order_promo_snapshot SET data_version=0"));
        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM biz_ad_order", Integer.class));
        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM biz_ad_order_promo_snapshot", Integer.class));
    }
}
