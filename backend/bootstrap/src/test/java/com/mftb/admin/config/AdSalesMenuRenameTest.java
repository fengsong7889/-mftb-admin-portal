/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.config;

import com.mftb.admin.mapper.SysUserMapper;
import com.mftb.admin.service.PermissionService;
import com.mftb.admin.util.JsonUtils;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.util.ReflectionTestUtils;

import java.util.Map;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.mock;

/** 验证广告销售仅展示名改为广告代投、再改为广告投放，菜单 key 与运营自定义名称不受影响。 */
class AdSalesMenuRenameTest {

    private JdbcTemplate jdbc;
    private DataInitializer seeder;

    @BeforeEach
    void setUp() {
        jdbc = new JdbcTemplate(new DriverManagerDataSource(
                "jdbc:h2:mem:ad_sales_rename_" + UUID.randomUUID() + ";MODE=MySQL;DB_CLOSE_DELAY=-1", "sa", ""));
        jdbc.execute("CREATE TABLE sys_menu (id BIGINT AUTO_INCREMENT PRIMARY KEY, menu_key VARCHAR(100) UNIQUE, "
                + "name VARCHAR(100), name_en VARCHAR(100), deleted INT DEFAULT 0)");
        jdbc.execute("CREATE TABLE sys_translation (id BIGINT AUTO_INCREMENT PRIMARY KEY, field_key VARCHAR(100), "
                + "field_name VARCHAR(100), translations_json VARCHAR(1000), deleted INT DEFAULT 0, updated_by VARCHAR(64))");
        jdbc.update("INSERT INTO sys_menu (menu_key, name, name_en) VALUES ('ad-sales', '廣告銷售', 'Ad Sales')");
        jdbc.update("INSERT INTO sys_translation (field_key, field_name, translations_json) VALUES (?, ?, ?)",
                "menu.ad-sales", "廣告銷售", "{\"zh-TW\":\"廣告銷售\",\"en\":\"Ad Sales\",\"zh-CN\":\"广告销售\"}");
        seeder = new DataInitializer(mock(SysUserMapper.class), mock(PasswordEncoder.class), jdbc,
                mock(SchemaVersionTracker.class), mock(PermissionService.class));
    }

    @AfterEach
    void tearDown() {
        if (jdbc != null) jdbc.execute("SHUTDOWN");
    }

    @Test
    void renamesDefaultDisplayNameAndMenuTranslationOnly() {
        ReflectionTestUtils.invokeMethod(seeder, "renameAdSalesMenu");

        assertEquals("廣告代投", jdbc.queryForObject("SELECT name FROM sys_menu WHERE menu_key = 'ad-sales'", String.class));
        assertEquals("Ad Placement", jdbc.queryForObject("SELECT name_en FROM sys_menu WHERE menu_key = 'ad-sales'", String.class));
        Map<String, Object> translations = JsonUtils.parseMap(jdbc.queryForObject(
                "SELECT translations_json FROM sys_translation WHERE field_key = 'menu.ad-sales'", String.class));
        assertEquals("廣告代投", translations.get("zh-TW"));
        assertEquals("Ad Placement", translations.get("en"));
        assertFalse(translations.containsKey("zh-CN"));
    }

    @Test
    void preservesOperatorCustomizedName() {
        jdbc.update("UPDATE sys_menu SET name = '運營自定義廣告入口' WHERE menu_key = 'ad-sales'");
        ReflectionTestUtils.invokeMethod(seeder, "renameAdSalesMenu");
        assertEquals("運營自定義廣告入口", jdbc.queryForObject(
                "SELECT name FROM sys_menu WHERE menu_key = 'ad-sales'", String.class));
    }

    /** 420：存量库已停在「廣告代投」，本版只接管这一默认名。 */
    @Test
    void renamesAgencyNameToPlacement() {
        jdbc.update("UPDATE sys_menu SET name = '廣告代投', name_en = 'Ad Placement' WHERE menu_key = 'ad-sales'");
        jdbc.update("UPDATE sys_translation SET field_name = '廣告代投', translations_json = ? WHERE field_key = 'menu.ad-sales'",
                "{\"zh-TW\":\"廣告代投\",\"en\":\"Ad Placement\",\"zh-CN\":\"广告代投\",\"ja\":\"広告代行\"}");

        ReflectionTestUtils.invokeMethod(seeder, "renameAdSalesMenuV2");

        assertEquals("廣告投放", jdbc.queryForObject("SELECT name FROM sys_menu WHERE menu_key = 'ad-sales'", String.class));
        assertEquals("Ad Placement", jdbc.queryForObject("SELECT name_en FROM sys_menu WHERE menu_key = 'ad-sales'", String.class));
        Map<String, Object> translations = JsonUtils.parseMap(jdbc.queryForObject(
                "SELECT translations_json FROM sys_translation WHERE field_key = 'menu.ad-sales'", String.class));
        assertEquals("廣告投放", translations.get("zh-TW"));
        assertEquals("Ad Placement", translations.get("en"));
        // 简中/日文旧值必须删除，否则启动期回填与新名并存
        assertFalse(translations.containsKey("zh-CN"));
        assertFalse(translations.containsKey("ja"));
    }

    /** 新库路径：种子写入「廣告銷售」后 v1、v2 依次重放，最终收敛到定版名。 */
    @Test
    void chainsBothRenamesFromSeedDefaultName() {
        ReflectionTestUtils.invokeMethod(seeder, "renameAdSalesMenu");
        ReflectionTestUtils.invokeMethod(seeder, "renameAdSalesMenuV2");

        assertEquals("廣告投放", jdbc.queryForObject("SELECT name FROM sys_menu WHERE menu_key = 'ad-sales'", String.class));
        Map<String, Object> translations = JsonUtils.parseMap(jdbc.queryForObject(
                "SELECT translations_json FROM sys_translation WHERE field_key = 'menu.ad-sales'", String.class));
        assertEquals("廣告投放", translations.get("zh-TW"));
    }

    @Test
    void preservesOperatorCustomizedNameAfterSecondRename() {
        jdbc.update("UPDATE sys_menu SET name = '運營自定義廣告入口' WHERE menu_key = 'ad-sales'");
        ReflectionTestUtils.invokeMethod(seeder, "renameAdSalesMenuV2");
        assertEquals("運營自定義廣告入口", jdbc.queryForObject(
                "SELECT name FROM sys_menu WHERE menu_key = 'ad-sales'", String.class));
    }

    /** 421：广告页标题词条删掉旧名机翻值、门户系统说明词条只在仍是旧默认文案时改写。 */
    @Test
    void alignsStaleTranslationsAfterPlacementRename() {
        jdbc.update("INSERT INTO sys_translation (field_key, field_name, translations_json) VALUES (?, ?, ?)",
                "adSales.adSalesTitle", "廣告代投",
                "{\"zh-TW\":\"廣告投放\",\"en\":\"Ad Placement\",\"ja\":\"広告販売\",\"ko\":\"광고 매출\",\"ru\":\"Продажи рекламы\"}");
        jdbc.update("INSERT INTO sys_translation (field_key, field_name, translations_json) VALUES (?, ?, ?)",
                "system.ads.description", "廣告銷售、商家推廣、推廣通與團購秒殺",
                "{\"zh-TW\":\"廣告銷售、商家推廣、推廣通與團購秒殺\",\"en\":\"Ad sales\",\"ja\":\"広告販売\"}");

        ReflectionTestUtils.invokeMethod(seeder, "alignAdSalesPlacementTranslations");
        ReflectionTestUtils.invokeMethod(seeder, "verifyAdSalesPlacementTranslations");

        Map<String, Object> title = JsonUtils.parseMap(jdbc.queryForObject(
                "SELECT translations_json FROM sys_translation WHERE field_key = 'adSales.adSalesTitle'", String.class));
        assertFalse(title.containsKey("ja"), "旧名机翻值必须删除，否则日/韩/俄界面一直显示「广告销售」旧译");
        assertFalse(title.containsKey("ko"));
        assertFalse(title.containsKey("ru"));
        assertEquals("廣告投放", title.get("zh-TW"));

        Map<String, Object> description = JsonUtils.parseMap(jdbc.queryForObject(
                "SELECT translations_json FROM sys_translation WHERE field_key = 'system.ads.description'", String.class));
        assertEquals("廣告投放、商家推廣、推廣通與團購秒殺", description.get("zh-TW"));
        assertEquals("广告投放、商家推广、推广通与团购秒杀", description.get("zh-CN"));
        assertFalse(description.containsKey("ja"));
    }

    /** 词条管理里的运营自定义值不得被定版文案顶掉 */
    @Test
    void preservesOperatorCustomizedSystemDescription() {
        jdbc.update("INSERT INTO sys_translation (field_key, field_name, translations_json) VALUES (?, ?, ?)",
                "system.ads.description", "自定義廣告入口",
                "{\"zh-TW\":\"自定義廣告入口\",\"ja\":\"広告販売\"}");

        ReflectionTestUtils.invokeMethod(seeder, "alignAdSalesPlacementTranslations");
        ReflectionTestUtils.invokeMethod(seeder, "verifyAdSalesPlacementTranslations");

        Map<String, Object> description = JsonUtils.parseMap(jdbc.queryForObject(
                "SELECT translations_json FROM sys_translation WHERE field_key = 'system.ads.description'", String.class));
        assertEquals("自定義廣告入口", description.get("zh-TW"));
        assertEquals("広告販売", description.get("ja"));
    }

    /** 422：規則中心「廣告銷售規則」随广告菜单同步更名，只改展示名与菜单译文。 */
    @Test
    void renamesRuleCenterAdSalesMenuAlongsidePlacementName() {
        jdbc.update("INSERT INTO sys_menu (menu_key, name, name_en) VALUES ('rule-ad-sales', '廣告銷售規則', 'Ad Sales Rules')");
        jdbc.update("INSERT INTO sys_translation (field_key, field_name, translations_json) VALUES (?, ?, ?)",
                "menu.rule-ad-sales", "廣告銷售規則",
                "{\"zh-TW\":\"廣告銷售規則\",\"en\":\"Ad Sales Rules\",\"zh-CN\":\"广告销售规则\",\"ja\":\"広告販売規則\"}");

        ReflectionTestUtils.invokeMethod(seeder, "renameRuleAdSalesMenu");
        ReflectionTestUtils.invokeMethod(seeder, "verifyRuleAdSalesMenuRename");

        assertEquals("廣告投放規則", jdbc.queryForObject(
                "SELECT name FROM sys_menu WHERE menu_key = 'rule-ad-sales'", String.class));
        assertEquals("Ad Placement Rules", jdbc.queryForObject(
                "SELECT name_en FROM sys_menu WHERE menu_key = 'rule-ad-sales'", String.class));
        Map<String, Object> translations = JsonUtils.parseMap(jdbc.queryForObject(
                "SELECT translations_json FROM sys_translation WHERE field_key = 'menu.rule-ad-sales'", String.class));
        assertEquals("廣告投放規則", translations.get("zh-TW"));
        assertEquals("Ad Placement Rules", translations.get("en"));
        assertFalse(translations.containsKey("zh-CN"));
        assertFalse(translations.containsKey("ja"));
    }

    /** 后置校验必须挡住“改了常量但迁移未生效”的环境，否则不记版本、下次启动重试 */
    @Test
    void verifyRejectsRuleCenterMenuStillOnLegacyName() {
        jdbc.update("INSERT INTO sys_menu (menu_key, name, name_en) VALUES ('rule-ad-sales', '廣告銷售規則', 'Ad Sales Rules')");

        assertThrows(IllegalStateException.class, () -> ReflectionTestUtils.invokeMethod(seeder, "verifyRuleAdSalesMenuRename"));
    }
}
