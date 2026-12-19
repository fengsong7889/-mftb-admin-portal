/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
package com.mftb.admin.config;

import com.mftb.admin.config.migration.LegacyCoreContracts;
import org.h2.jdbcx.JdbcDataSource;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.util.ReflectionTestUtils;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;

class AdTrafficStartAtMigrationTest {
    @Test
    void addsNullableStartAtIdempotentlyWithoutChangingLegacyRows() {
        JdbcDataSource ds = new JdbcDataSource();
        // H2 的 DATABASE() 返回库名；让测试 schema 与库名一致，以复用真实 MySQL 元数据探测。
        ds.setURL("jdbc:h2:mem:traffic_start_at;MODE=MySQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1;"
                + "INIT=CREATE SCHEMA IF NOT EXISTS traffic_start_at\\;SET SCHEMA traffic_start_at");
        JdbcTemplate jdbc = new JdbcTemplate(ds);
        jdbc.execute("CREATE TABLE biz_ad_order_item_traffic (id BIGINT PRIMARY KEY, start_date DATE)");
        jdbc.update("INSERT INTO biz_ad_order_item_traffic VALUES (1, '2026-12-19')");
        AdPromotionDataInitializer initializer = new AdPromotionDataInitializer(jdbc, null, null, null);
        assertThrows(IllegalStateException.class, () -> ReflectionTestUtils.invokeMethod(initializer, "verifyTrafficStartAtColumn"));
        ReflectionTestUtils.invokeMethod(initializer, "ensureTrafficStartAtColumn");
        ReflectionTestUtils.invokeMethod(initializer, "verifyTrafficStartAtColumn");
        ReflectionTestUtils.invokeMethod(initializer, "ensureTrafficStartAtColumn");
        assertNull(jdbc.queryForObject("SELECT start_at FROM biz_ad_order_item_traffic WHERE id=1", java.sql.Timestamp.class));
        assertEquals("2026-12-19", jdbc.queryForObject("SELECT start_date FROM biz_ad_order_item_traffic WHERE id=1", String.class));
        assertEquals("start_at", LegacyCoreContracts.trafficStartAtContract().requiredColumns().get(0).column());
    }
}
