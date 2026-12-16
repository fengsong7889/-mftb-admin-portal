/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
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

import java.util.Map;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 隔离内存库验证 organic:popular-skin-v1（商業維度新增内置项 COM_POPULAR「人氣商家」）：
 * 1) 新库首启（popular_skin_config 列还不存在，契约尚未自愈）时迁移自带补列，再补种内置行；
 * 2) 补种字段口径与前端模板一致：商業維度、规则加分、score 置 0、格子清单默认留空（未配置不计分）、builtin=1；
 * 3) 重跑幂等，且不覆盖运营改过的名称、配置与启停；
 * 4) 逻辑删除的行不擅自复活，后置校验必须让启动暴露（不记版本、下次启动重试）。
 */
class OrganicPopularSkinSeedMigrationTest {

    private JdbcTemplate jdbc;
    private OrganicScoreDataInitializer initializer;

    @BeforeEach
    void setUp() {
        jdbc = new JdbcTemplate(new DriverManagerDataSource(
                "jdbc:h2:mem:organic_popular_" + UUID.randomUUID() + ";MODE=MySQL;DB_CLOSE_DELAY=-1", "sa", ""));
        // 建表故意不带 popular_skin_config：复现「本 Runner 跑在 SchemaContractValidator 之前」的新库首启窗口，
        // 用来证明 seedPopularSkinRule 会先 ensure 列再写，不会因 Unknown column 失败
        jdbc.execute("CREATE TABLE biz_organic_score_rule (id BIGINT AUTO_INCREMENT PRIMARY KEY, "
                + "rule_code VARCHAR(50) NOT NULL, dimension INT, name VARCHAR(100), description VARCHAR(500), "
                + "mode INT, score INT, status INT DEFAULT 1, builtin INT DEFAULT 1, "
                + "sort_order INT DEFAULT 0, updated_by VARCHAR(50), deleted INT DEFAULT 0)");
        jdbc.execute("INSERT INTO biz_organic_score_rule (rule_code, dimension, name, mode, score, sort_order) VALUES "
                + "('COM_SLOT', 1, '時段推薦', 1, 50, 10)");
        initializer = new OrganicScoreDataInitializer(jdbc, new SchemaVersionTracker(jdbc));
    }

    private void seed() {
        ReflectionTestUtils.invokeMethod(initializer, "seedPopularSkinRule");
    }

    private void verify() {
        ReflectionTestUtils.invokeMethod(initializer, "verifyPopularSkinSeeded");
    }

    /** 显式列出列名：Spring 的 ColumnMapRowMapper 会把列标签转小写，键统一按小写取 */
    private Map<String, Object> row() {
        return jdbc.queryForMap("SELECT rule_code, dimension, name, description, mode, score, popular_skin_config, "
                + "status, builtin, sort_order, deleted FROM biz_organic_score_rule WHERE rule_code = 'COM_POPULAR'");
    }

    private int count() {
        return jdbc.queryForObject("SELECT COUNT(*) FROM biz_organic_score_rule WHERE rule_code = 'COM_POPULAR'",
                Integer.class);
    }

    @Test
    @DisplayName("未播种时先补列再补种一行，字段口径与前端模板一致")
    void seedsRuleAndColumnWhenAbsent() {
        // 列未就绪且无行：后置校验必须失败，迁移不算生效
        assertThrows(IllegalStateException.class, this::verify);

        seed();

        Map<String, Object> popular = row();
        assertEquals(1, popular.get("dimension"), "人氣商家属商業維度");
        assertEquals(OrganicScoreDataInitializer.COM_POPULAR_NAME, popular.get("name"));
        assertEquals(OrganicScoreDataInitializer.COM_POPULAR_DESCRIPTION, popular.get("description"));
        assertEquals(OrganicScoreDataInitializer.MODE_RULE_BONUS, popular.get("mode"));
        assertEquals(0, popular.get("score"), "本项得分只由 popular_skin_config 决定，固定分置 0 避免引擎重复累加");
        assertEquals(1, popular.get("status"));
        assertEquals(1, popular.get("builtin"));
        assertEquals(OrganicScoreDataInitializer.COM_POPULAR_SORT_ORDER, popular.get("sort_order"));
        assertNull(popular.get("popular_skin_config"), "格子清单默认留空：未配置的格子不计分，不设兜底分");

        // 同表在用规则零改动
        assertEquals(1, jdbc.queryForObject(
                "SELECT COUNT(*) FROM biz_organic_score_rule WHERE rule_code = 'COM_SLOT'", Integer.class));

        verify();
    }

    @Test
    @DisplayName("重跑幂等，且不覆盖运营改过的名称/配置/启停")
    void rerunKeepsOperatorEdits() {
        seed();
        jdbc.update("UPDATE biz_organic_score_rule SET name = ?, status = 2, popular_skin_config = ? "
                        + "WHERE rule_code = 'COM_POPULAR'",
                "人氣商家（運營改名）", "{\"items\":[{\"displayMode\":\"large\",\"tier\":\"ultimate\",\"score\":80}]}");

        seed();

        assertEquals(1, count(), "重跑不得插入第二行");
        Map<String, Object> popular = row();
        assertEquals("人氣商家（運營改名）", popular.get("name"));
        assertEquals(2, popular.get("status"), "运营停用的状态不被补种顶回");
        assertTrue(((String) popular.get("popular_skin_config")).contains("\"score\":80"),
                (String) popular.get("popular_skin_config"));
    }

    @Test
    @DisplayName("逻辑删除的行不复活，后置校验报错暴露")
    void logicallyDeletedRowIsNotResurrected() {
        seed();
        jdbc.update("UPDATE biz_organic_score_rule SET deleted = 1 WHERE rule_code = 'COM_POPULAR'");

        seed();

        assertEquals(1, count(), "不擅自复活管理员删掉的行");
        assertEquals(1, row().get("deleted"));
        // 剩一个 deleted=1 的行等于「界面看不到但库里占着编码」，必须让启动暴露而不是静默记成功
        assertThrows(IllegalStateException.class, this::verify);
    }
}
