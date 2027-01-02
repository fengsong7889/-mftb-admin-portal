/**
 * Copyright (c) 2027 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.config;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.test.util.ReflectionTestUtils;

import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

/**
 * 隔离内存库验证 organic:stb07-meal-time-quick-band-v1：
 * 1) 先 ensure meal_time_quick_band 列（H2 无该列时自愈补列），再对 IS NULL 行预填 {15,20}；
 * 2) 运营已保存过的非 NULL 值不顶（守卫 meal_time_quick_band IS NULL）；
 * 3) 重跑幂等；未播种（无 STB_07 行）不算失败；残留 NULL 行会被后置校验暴露。
 */
class OrganicStb07MealTimeQuickBandMigrationTest {

    private JdbcTemplate jdbc;
    private OrganicScoreDataInitializer initializer;

    @BeforeEach
    void setUp() {
        jdbc = new JdbcTemplate(new DriverManagerDataSource(
                "jdbc:h2:mem:organic_stb07q_" + UUID.randomUUID() + ";MODE=MySQL;DB_CLOSE_DELAY=-1", "sa", ""));
        // 表建好但暂无 meal_time_quick_band 列，验证 ensure 列自愈
        jdbc.execute("CREATE TABLE biz_organic_score_rule (id BIGINT PRIMARY KEY, rule_code VARCHAR(50), "
                + "name VARCHAR(100), prerequisites VARCHAR(100), score INT, updated_by VARCHAR(50), deleted INT DEFAULT 0)");
        initializer = new OrganicScoreDataInitializer(jdbc, new SchemaVersionTracker(jdbc));
    }

    private void seed() {
        ReflectionTestUtils.invokeMethod(initializer, "seedStb07MealTimeQuickBand");
    }

    private void verify() {
        ReflectionTestUtils.invokeMethod(initializer, "verifyStb07MealTimeQuickBand");
    }

    private String bandOf(String ruleCode) {
        return jdbc.queryForObject("SELECT meal_time_quick_band FROM biz_organic_score_rule WHERE rule_code = ?",
                String.class, ruleCode);
    }

    @Test
    @DisplayName("先补列再播种默认 {15,20}，同表其它规则不被写入")
    void seedsDefaultOnlyForStb07() {
        jdbc.execute("INSERT INTO biz_organic_score_rule (id, rule_code, name, score, deleted) VALUES "
                + "(7, 'STB_07', '出餐時長', 50, 0), (6, 'STB_06', '自動接單', 30, 0)");

        seed();

        assertEquals("{\"maxMinutes\":15,\"score\":20}", bandOf("STB_07"));
        // 其它规则行不该被本迁移写值
        jdbc.execute("ALTER TABLE biz_organic_score_rule ADD COLUMN IF NOT EXISTS probe INT");
        assertEquals(null, bandOf("STB_06"));
        verify();
    }

    @Test
    @DisplayName("运营已保存过的值不被顶掉；重跑幂等")
    void doesNotOverrideSavedValueAndIsIdempotent() {
        jdbc.execute("INSERT INTO biz_organic_score_rule (id, rule_code, name, score, deleted) VALUES "
                + "(7, 'STB_07', '出餐時長', 50, 0)");
        seed();
        // 运营改成 10 分 / 35 分
        jdbc.update("UPDATE biz_organic_score_rule SET meal_time_quick_band = '{\"maxMinutes\":10,\"score\":35}' WHERE rule_code = 'STB_07'");

        seed();
        seed();

        assertEquals("{\"maxMinutes\":10,\"score\":35}", bandOf("STB_07"));
        verify();
    }

    @Test
    @DisplayName("未播种不算失败；残留 NULL 行会被后置校验暴露")
    void missingIsOkButResidueIsDetected() {
        // 无 STB_07 行，seed 命中 0 行、verify 不算失败
        seed();
        verify();

        // 手工插入一条仍为 NULL 的 STB_07 行（模拟迁移未打中），verify 必须让启动暴露
        jdbc.execute("INSERT INTO biz_organic_score_rule (id, rule_code, name, score, deleted) VALUES "
                + "(107, 'STB_07', '出餐時長', 50, 0)");
        assertThrows(IllegalStateException.class, this::verify);
    }
}
