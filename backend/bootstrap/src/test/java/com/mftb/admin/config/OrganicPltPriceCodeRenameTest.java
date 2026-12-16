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

import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

/**
 * 隔离内存库验证 organic:plt-price-code-numeric-v1（全澳格價編碼 PLT_PRICE → PLT_02）：
 * 1) 旧編碼行改為新編碼並記錄系統更新人，其它計分項零改動；
 * 2) 未播種（查無旧編碼行）不算失敗；
 * 3) 重跑冪等，且不會把新編碼改回旧編碼；
 * 4) 新編碼已被運營自建項佔用時中止（不覆蓋他人數據），後置校驗仍會暴露舊編碼殘留。
 */
class OrganicPltPriceCodeRenameTest {

    private JdbcTemplate jdbc;
    private OrganicScoreDataInitializer initializer;

    @BeforeEach
    void setUp() {
        jdbc = new JdbcTemplate(new DriverManagerDataSource(
                "jdbc:h2:mem:organic_plt_price_code_" + UUID.randomUUID() + ";MODE=MySQL;DB_CLOSE_DELAY=-1", "sa", ""));
        jdbc.execute("CREATE TABLE biz_organic_score_rule (id BIGINT PRIMARY KEY, rule_code VARCHAR(50), "
                + "name VARCHAR(100), updated_by VARCHAR(50), deleted INT DEFAULT 0)");
        jdbc.execute("INSERT INTO biz_organic_score_rule (id, rule_code, name) VALUES "
                + "(6, 'PLT_PRICE', '全澳格價'), "
                + "(1, 'PLT_01', '距離衰減')");
        initializer = new OrganicScoreDataInitializer(jdbc, new SchemaVersionTracker(jdbc));
    }

    private void rename() {
        ReflectionTestUtils.invokeMethod(initializer, "renamePltPriceCode");
    }

    private void verify() {
        ReflectionTestUtils.invokeMethod(initializer, "verifyPltPriceCodeRenamed");
    }

    private String codeOf(long id) {
        return jdbc.queryForObject("SELECT rule_code FROM biz_organic_score_rule WHERE id = ?", String.class, id);
    }

    @Test
    @DisplayName("舊編碼行改為 PLT_02 並記錄系統更新人，其它計分項零改動")
    void renamesOnlyPltPriceAndAuditsUpdater() {
        assertThrows(IllegalStateException.class, this::verify);

        rename();

        assertEquals("PLT_02", codeOf(6));
        assertEquals("system", jdbc.queryForObject(
                "SELECT updated_by FROM biz_organic_score_rule WHERE id = 6", String.class));
        assertEquals("PLT_01", codeOf(1));
        verify();
    }

    @Test
    @DisplayName("未播種（查無舊編碼行）不算失敗")
    void notSeededIsNotAFailure() {
        jdbc.update("DELETE FROM biz_organic_score_rule WHERE rule_code = 'PLT_PRICE'");

        rename();
        verify();
    }

    @Test
    @DisplayName("重跑冪等，且不會把新編碼改回舊編碼")
    void rerunIsIdempotentAndNeverReverts() {
        rename();
        rename();

        assertEquals("PLT_02", codeOf(6));
        verify();
    }

    @Test
    @DisplayName("新編碼已被佔用時中止，不覆蓋運營自建項")
    void occupiedNumericCodeAborts() {
        jdbc.update("INSERT INTO biz_organic_score_rule (id, rule_code, name) VALUES (9, 'PLT_02', '運營自建項')");

        assertThrows(IllegalStateException.class, this::rename);

        assertEquals("PLT_PRICE", codeOf(6), "舊編碼行不得被改動");
        assertEquals("運營自建項", jdbc.queryForObject(
                "SELECT name FROM biz_organic_score_rule WHERE id = 9", String.class));
        // 舊編碼仍在：後置校驗必須讓啟動暴露，而不是靜默記成功
        assertThrows(IllegalStateException.class, this::verify);
    }

    @Test
    @DisplayName("舊編碼重現時後置校驗失敗")
    void verifyFailsWhenLegacyCodeReappears() {
        rename();
        jdbc.update("UPDATE biz_organic_score_rule SET rule_code = 'PLT_PRICE' WHERE id = 6");

        assertThrows(IllegalStateException.class, this::verify);
    }
}
