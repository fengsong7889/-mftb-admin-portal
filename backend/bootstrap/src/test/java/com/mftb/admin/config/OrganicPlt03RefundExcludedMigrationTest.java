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
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 隔离内存库验证 organic:plt03-refund-excluded-v1（PLT_03 退款訂單固定不計入）：
 * 1) includeRefunded=true 收斂為 false、說明以舊內置值作條件收斂、記錄系統更新人；
 * 2) 未播種（查無 PLT_03 行）不算失敗；
 * 3) 重跑冪等；
 * 4) 管理員自定義說明不被覆蓋，但口徑仍收斂；
 * 5) 非法 JSON 不猜結構、不覆寫，遷移與校驗都跳過；
 * 6) 字段缺失時顯式寫入 false；
 * 7) 舊口徑標記重現（true / 舊內置說明）時後置校驗失敗。
 */
class OrganicPlt03RefundExcludedMigrationTest {

    private JdbcTemplate jdbc;
    private OrganicScoreDataInitializer initializer;

    @BeforeEach
    void setUp() {
        jdbc = new JdbcTemplate(new DriverManagerDataSource(
                "jdbc:h2:mem:organic_plt03_refund_" + UUID.randomUUID() + ";MODE=MySQL;DB_CLOSE_DELAY=-1", "sa", ""));
        jdbc.execute("CREATE TABLE biz_organic_score_rule (id BIGINT PRIMARY KEY, rule_code VARCHAR(50), "
                + "name VARCHAR(100), description VARCHAR(1000), traffic_balance_config VARCHAR(4000), "
                + "updated_by VARCHAR(50), deleted INT DEFAULT 0)");
        initializer = new OrganicScoreDataInitializer(jdbc, new SchemaVersionTracker(jdbc));
    }

    private void migrate() {
        ReflectionTestUtils.invokeMethod(initializer, "excludeRefundedFromTrafficBalance");
    }

    private void verify() {
        ReflectionTestUtils.invokeMethod(initializer, "verifyRefundedExcluded");
    }

    private void seedPlt03(String description, String config) {
        jdbc.update("INSERT INTO biz_organic_score_rule (id, rule_code, name, description, traffic_balance_config, deleted) "
                + "VALUES (1, 'PLT_03', '流量均衡', ?, ?, 0)", description, config);
    }

    private String config() {
        return jdbc.queryForObject("SELECT traffic_balance_config FROM biz_organic_score_rule WHERE id = 1", String.class);
    }

    private String description() {
        return jdbc.queryForObject("SELECT description FROM biz_organic_score_rule WHERE id = 1", String.class);
    }

    @Test
    @DisplayName("true 收斂為 false、說明以舊內置值作條件收斂，並記錄系統更新人")
    void convergesTrueToFalseAndDescription() {
        seedPlt03(OrganicScoreDataInitializer.TRAFFIC_BALANCE_DESCRIPTION, "{\"statDays\":7,\"includeRefunded\":true}");
        // 遷移前：舊口徑標記仍在，後置校驗必須失敗（不能靜默記成功）
        assertThrows(IllegalStateException.class, this::verify);

        migrate();

        assertTrue(config().contains("\"includeRefunded\":false"), config());
        assertEquals(OrganicScoreDataInitializer.TRAFFIC_BALANCE_REFUND_EXCLUDED_DESCRIPTION, description());
        assertEquals("system", jdbc.queryForObject(
                "SELECT updated_by FROM biz_organic_score_rule WHERE id = 1", String.class));
        verify();
    }

    @Test
    @DisplayName("未播種（查無 PLT_03 行）不算失敗")
    void notSeededIsNotAFailure() {
        migrate();
        verify();
    }

    @Test
    @DisplayName("重跑冪等：已是 false 的行不再改寫")
    void rerunIsIdempotent() {
        seedPlt03(OrganicScoreDataInitializer.TRAFFIC_BALANCE_DESCRIPTION, "{\"includeRefunded\":true}");
        migrate();
        String afterFirst = config();
        migrate();

        assertEquals(afterFirst, config());
        verify();
    }

    @Test
    @DisplayName("管理員自定義說明不被覆蓋，但退款口徑仍收斂")
    void customDescriptionIsPreserved() {
        seedPlt03("運營自定義說明", "{\"includeRefunded\":true}");

        migrate();

        assertEquals("運營自定義說明", description());
        assertTrue(config().contains("\"includeRefunded\":false"), config());
        verify();
    }

    @Test
    @DisplayName("非法 JSON 不猜結構、不覆寫；遷移與校驗都跳過")
    void invalidJsonIsSkippedNotOverwritten() {
        seedPlt03(OrganicScoreDataInitializer.TRAFFIC_BALANCE_DESCRIPTION, "not-json");

        migrate();

        assertEquals("not-json", config(), "非法 JSON 不得被覆寫");
        assertEquals(OrganicScoreDataInitializer.TRAFFIC_BALANCE_REFUND_EXCLUDED_DESCRIPTION, description());
        verify();
    }

    @Test
    @DisplayName("字段缺失時顯式寫入 false，不留歧義")
    void missingFieldIsWrittenExplicitly() {
        seedPlt03(OrganicScoreDataInitializer.TRAFFIC_BALANCE_DESCRIPTION, "{\"statDays\":7}");

        migrate();

        assertTrue(config().contains("\"includeRefunded\":false"), config());
        assertFalse(config().contains("\"includeRefunded\":true"), config());
        verify();
    }

    @Test
    @DisplayName("includeRefunded=true 重現時後置校驗失敗")
    void verifyFailsWhenTrueReappears() {
        seedPlt03(OrganicScoreDataInitializer.TRAFFIC_BALANCE_DESCRIPTION, "{\"includeRefunded\":true}");
        migrate();
        jdbc.update("UPDATE biz_organic_score_rule SET traffic_balance_config = '{\"includeRefunded\":true}' WHERE id = 1");

        assertThrows(IllegalStateException.class, this::verify);
    }

    @Test
    @DisplayName("舊內置說明重現時後置校驗失敗")
    void verifyFailsWhenLegacyDescriptionReappears() {
        seedPlt03(OrganicScoreDataInitializer.TRAFFIC_BALANCE_DESCRIPTION, "{\"includeRefunded\":true}");
        migrate();
        jdbc.update("UPDATE biz_organic_score_rule SET description = ? WHERE id = 1",
                OrganicScoreDataInitializer.TRAFFIC_BALANCE_DESCRIPTION);

        assertThrows(IllegalStateException.class, this::verify);
    }
}
