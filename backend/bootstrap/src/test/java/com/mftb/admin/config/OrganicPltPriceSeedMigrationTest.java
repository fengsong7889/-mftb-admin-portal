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
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 隔离内存库验证 organic:plt-price-v1（平台維度新增内置项 PLT_PRICE「全澳格價」）：
 * 1) 新库首启（price_level_config 列还不存在，契约尚未自愈）时迁移自带补列，再补种内置行；
 * 2) 补种字段口径与前端模板一致：平台維度、规则加分、score 置 0、档位预填至低/持平、builtin=1；
 * 3) 重跑幂等，且不覆盖运营改过的名称/档位/启停；
 * 4) 逻辑删除的行不擅自复活，后置校验必须让启动暴露（不记版本、下次启动重试）。
 */
class OrganicPltPriceSeedMigrationTest {

    private JdbcTemplate jdbc;
    private OrganicScoreDataInitializer initializer;

    @BeforeEach
    void setUp() {
        jdbc = new JdbcTemplate(new DriverManagerDataSource(
                "jdbc:h2:mem:organic_plt_price_" + UUID.randomUUID() + ";MODE=MySQL;DB_CLOSE_DELAY=-1", "sa", ""));
        // 建表故意不带 price_level_config：复现「本 Runner 跑在 SchemaContractValidator 之前」的新库首启窗口，
        // 用来证明 seedPriceLevelRule 会先 ensure 列再写，不会因 Unknown column 失败
        jdbc.execute("CREATE TABLE biz_organic_score_rule (id BIGINT AUTO_INCREMENT PRIMARY KEY, "
                + "rule_code VARCHAR(50) NOT NULL, dimension INT, name VARCHAR(100), description VARCHAR(500), "
                + "mode INT, score INT, prerequisites VARCHAR(500), status INT DEFAULT 1, builtin INT DEFAULT 1, "
                + "sort_order INT DEFAULT 0, updated_by VARCHAR(50), deleted INT DEFAULT 0)");
        jdbc.execute("INSERT INTO biz_organic_score_rule (rule_code, dimension, name, mode, score, sort_order) VALUES "
                + "('PLT_01', 4, '距離衰減', 2, 100, 1)");
        initializer = new OrganicScoreDataInitializer(jdbc, new SchemaVersionTracker(jdbc));
    }

    private void seed() {
        ReflectionTestUtils.invokeMethod(initializer, "seedPriceLevelRule");
    }

    private void verify() {
        ReflectionTestUtils.invokeMethod(initializer, "verifyPriceLevelSeeded");
    }

    /** 显式列出列名：Spring 的 ColumnMapRowMapper 会把列标签转小写，键统一按小写取 */
    private Map<String, Object> row() {
        return jdbc.queryForMap("SELECT rule_code, dimension, name, description, mode, score, price_level_config, "
                + "status, builtin, sort_order, deleted FROM biz_organic_score_rule WHERE rule_code = 'PLT_PRICE'");
    }

    private int count() {
        return jdbc.queryForObject("SELECT COUNT(*) FROM biz_organic_score_rule WHERE rule_code = 'PLT_PRICE'",
                Integer.class);
    }

    @Test
    @DisplayName("列缺失时先补列再补种：平台維度内置行、档位预填至低/持平、score 置 0")
    void addsColumnThenSeedsPriceLevelRule() {
        assertThrows(Exception.class, this::verify, "未补种时后置校验不应通过");

        seed();

        Map<String, Object> price = row();
        assertEquals(4, price.get("dimension"), "全澳格價属平台維度");
        assertEquals(OrganicScoreDataInitializer.PLT_PRICE_NAME, price.get("name"));
        assertEquals(OrganicScoreDataInitializer.PLT_PRICE_DESCRIPTION, price.get("description"));
        assertEquals(OrganicScoreDataInitializer.MODE_RULE_BONUS, price.get("mode"));
        assertEquals(0, price.get("score"), "本项得分只由 price_level_config 决定，固定分置 0 避免引擎重复累加");
        assertEquals(1, price.get("status"));
        assertEquals(1, price.get("builtin"));
        assertEquals(OrganicScoreDataInitializer.PLT_PRICE_SORT_ORDER, price.get("sort_order"));

        String config = (String) price.get("price_level_config");
        assertTrue(config.contains("\"levelValue\":\"lowest\""), config);
        assertTrue(config.contains("\"levelValue\":\"parity\""), config);
        assertTrue(config.contains("\"score\":30") && config.contains("\"score\":10"), config);

        // 同表其它规则零改动
        assertEquals(100, jdbc.queryForObject(
                "SELECT score FROM biz_organic_score_rule WHERE rule_code = 'PLT_01'", Integer.class));

        verify();
    }

    @Test
    @DisplayName("重跑幂等，且不覆盖运营改过的名称/档位/启停")
    void rerunKeepsOperatorEdits() {
        seed();
        jdbc.update("UPDATE biz_organic_score_rule SET name = ?, price_level_config = ?, status = 2 WHERE rule_code = 'PLT_PRICE'",
                "全澳格價（運營改名）", "{\"items\":[{\"levelValue\":\"lowest\",\"levelName\":\"至低\",\"score\":50}]}");

        seed();
        seed();

        assertEquals(1, count(), "重跑不得插入第二行");
        Map<String, Object> price = row();
        assertEquals("全澳格價（運營改名）", price.get("name"));
        assertTrue(((String) price.get("price_level_config")).contains("\"score\":50"),
                (String) price.get("price_level_config"));
        assertEquals(2, price.get("status"), "运营停用的状态不被补种顶回");
    }

    @Test
    @DisplayName("逻辑删除的行不复活，后置校验报错暴露")
    void logicallyDeletedRowIsNotResurrected() {
        seed();
        jdbc.update("UPDATE biz_organic_score_rule SET deleted = 1 WHERE rule_code = 'PLT_PRICE'");

        seed();

        assertEquals(1, count(), "不擅自复活管理员删掉的行");
        assertEquals(1, row().get("deleted"));
        // 库里只剩一个 deleted=1 的行等于「界面看不到但占着编码」，必须让启动暴露而不是静默记成功
        assertThrows(IllegalStateException.class, this::verify);
    }
}
