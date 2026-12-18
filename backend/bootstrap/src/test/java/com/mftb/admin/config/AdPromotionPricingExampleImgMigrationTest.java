/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
package com.mftb.admin.config;

import org.h2.jdbcx.JdbcDataSource;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;

import java.lang.reflect.Method;

import static org.junit.jupiter.api.Assertions.assertEquals;

class AdPromotionPricingExampleImgMigrationTest {

    @Test
    void addsColumnsAndBackfillsBrandSpecificBeforeGlobal() throws Exception {
        JdbcDataSource dataSource = new JdbcDataSource();
        dataSource.setURL("jdbc:h2:mem:pricing-example-img;MODE=MySQL;DB_CLOSE_DELAY=-1");
        JdbcTemplate jdbcTemplate = new JdbcTemplate(dataSource);
        jdbcTemplate.execute("CREATE TABLE biz_ad_display_config ("
                + "algo_type INT, channel INT, brand VARCHAR(32), example_img VARCHAR(128))");
        jdbcTemplate.update("INSERT INTO biz_ad_display_config (algo_type, channel, brand, example_img) VALUES (1, 2, 'flashBee', 'brand.png')");
        jdbcTemplate.update("INSERT INTO biz_ad_display_config (algo_type, channel, brand, example_img) VALUES (1, 2, NULL, 'global.png')");

        jdbcTemplate.execute("CREATE TABLE biz_ad_pricing_star (id BIGINT PRIMARY KEY, brand VARCHAR(32), channel INT)");
        jdbcTemplate.execute("CREATE TABLE biz_ad_pricing_revive (id BIGINT PRIMARY KEY, brand VARCHAR(32), channel INT, example_img VARCHAR(128))");
        jdbcTemplate.execute("CREATE TABLE biz_ad_pricing_hot (id BIGINT PRIMARY KEY, brand VARCHAR(32), channel INT)");
        jdbcTemplate.execute("CREATE TABLE biz_ad_pricing_signboard (id BIGINT PRIMARY KEY, brand VARCHAR(32), channel INT)");
        jdbcTemplate.execute("CREATE TABLE biz_ad_pricing_traffic (id BIGINT PRIMARY KEY, brand VARCHAR(32), biz_channel INT)");
        jdbcTemplate.execute("CREATE TABLE biz_ad_pricing_timeslot (id BIGINT PRIMARY KEY, brand VARCHAR(32), channel INT)");

        jdbcTemplate.update("INSERT INTO biz_ad_pricing_star (id, brand, channel) VALUES (1, 'flashBee', 2)");
        jdbcTemplate.update("INSERT INTO biz_ad_pricing_star (id, brand, channel) VALUES (2, 'mFood', 2)");
        jdbcTemplate.update("INSERT INTO biz_ad_pricing_revive (id, brand, channel, example_img) VALUES (3, 'flashBee', 2, 'custom.png')");

        AdPromotionDataInitializer initializer = new AdPromotionDataInitializer(jdbcTemplate, null, null, null);
        Method migrate = AdPromotionDataInitializer.class.getDeclaredMethod("ensurePricingExampleImgColumns");
        migrate.setAccessible(true);
        migrate.invoke(initializer);

        assertEquals("brand.png", jdbcTemplate.queryForObject(
                "SELECT example_img FROM biz_ad_pricing_star WHERE id = 1", String.class));
        assertEquals("global.png", jdbcTemplate.queryForObject(
                "SELECT example_img FROM biz_ad_pricing_star WHERE id = 2", String.class));
        assertEquals("custom.png", jdbcTemplate.queryForObject(
                "SELECT example_img FROM biz_ad_pricing_revive WHERE id = 3", String.class));
    }
}
