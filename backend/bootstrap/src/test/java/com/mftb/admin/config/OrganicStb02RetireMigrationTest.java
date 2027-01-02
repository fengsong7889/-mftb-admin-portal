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
 * 隔离内存库验证 organic:retire-stb02-v1：
 * 1) 下架的店鋪維度 STB_02「營業狀態」只做逻辑删除、只动目标编码，同表在用规则零改动；
 * 2) 重跑幂等；未播种（无 STB_02 行）不算失败；
 * 3) 后置校验与 migrate 同口径（只看未删除残留行数），残留必须让启动暴露，
 *    且管理员改过名称不影响校验结论。与 PLT_02A/STB_09 下架迁移同形。
 */
class OrganicStb02RetireMigrationTest {

    private JdbcTemplate jdbc;
    private OrganicScoreDataInitializer initializer;

    @BeforeEach
    void setUp() {
        jdbc = new JdbcTemplate(new DriverManagerDataSource(
                "jdbc:h2:mem:organic_stb02_" + UUID.randomUUID() + ";MODE=MySQL;DB_CLOSE_DELAY=-1", "sa", ""));
        jdbc.execute("CREATE TABLE biz_organic_score_rule (id BIGINT PRIMARY KEY, rule_code VARCHAR(50), "
                + "name VARCHAR(100), updated_by VARCHAR(50), deleted INT DEFAULT 0)");
        jdbc.execute("INSERT INTO biz_organic_score_rule (id, rule_code, name) VALUES "
                + "(22, 'STB_02', '營業狀態'), "
                + "(21, 'STB_01', '主營時段加分'), "
                + "(23, 'STB_03', '店鋪綜合分')");
        initializer = new OrganicScoreDataInitializer(jdbc, new SchemaVersionTracker(jdbc));
    }

    private void retire() {
        ReflectionTestUtils.invokeMethod(initializer, "retireStb02Rule");
    }

    private void verify() {
        ReflectionTestUtils.invokeMethod(initializer, "verifyStb02Retired");
    }

    private int deletedFlag(String ruleCode) {
        return jdbc.queryForObject("SELECT deleted FROM biz_organic_score_rule WHERE rule_code = ?",
                Integer.class, ruleCode);
    }

    @Test
    @DisplayName("只逻辑删除 STB_02，在用计分项零改动")
    void retiresOnlyStb02() {
        assertThrows(IllegalStateException.class, this::verify);

        retire();

        assertEquals(1, deletedFlag("STB_02"));
        assertEquals(0, deletedFlag("STB_01"));
        assertEquals(0, deletedFlag("STB_03"));
        assertEquals("system", jdbc.queryForObject(
                "SELECT updated_by FROM biz_organic_score_rule WHERE rule_code = 'STB_02'", String.class));
        verify();
    }

    @Test
    @DisplayName("重跑幂等；未播种不算失败；残留会被校验暴露")
    void rerunIsIdempotentAndResidueIsDetected() {
        retire();
        retire();

        assertEquals(1, deletedFlag("STB_02"));
        verify();

        jdbc.update("DELETE FROM biz_organic_score_rule WHERE rule_code = 'STB_02'");
        verify();

        // 种子被手工重跑会让残留复现，校验必须让启动暴露它（不记版本、下次启动重试）
        jdbc.execute("INSERT INTO biz_organic_score_rule (id, rule_code, name, deleted) VALUES "
                + "(122, 'STB_02', '營業狀態', 0)");
        assertThrows(IllegalStateException.class, this::verify);
    }

    @Test
    @DisplayName("运营改过名称不影响下架校验结论")
    void renamedRowStillCountsAsRetired() {
        jdbc.update("UPDATE biz_organic_score_rule SET name = '營業狀態（自定义）' WHERE rule_code = 'STB_02'");

        retire();

        assertEquals(1, deletedFlag("STB_02"));
        verify();
    }
}
