/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.config;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.test.util.ReflectionTestUtils;

import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** 隔离内存库验证店铺随心推 IA v4 的层级、授权复制与启动自愈。 */
class SellerPromotionIaInitializerTest {

    private JdbcTemplate jdbc;
    private SchemaVersionTracker tracker;
    private SystemPortalSchemaInitializer initializer;

    @BeforeEach
    void setUp() {
        jdbc = new JdbcTemplate(new DriverManagerDataSource(
                "jdbc:h2:mem:seller_promotion_ia_" + UUID.randomUUID() + ";MODE=MySQL;DB_CLOSE_DELAY=-1", "sa", ""));
        jdbc.execute("CREATE TABLE sys_menu (id BIGINT AUTO_INCREMENT PRIMARY KEY, parent_id BIGINT, "
                + "menu_key VARCHAR(100) UNIQUE, name VARCHAR(100), name_en VARCHAR(100), path VARCHAR(200), "
                + "icon VARCHAR(100), type INT DEFAULT 2, sort_order INT DEFAULT 1, actions VARCHAR(255), "
                + "status INT DEFAULT 1, deleted INT DEFAULT 0, system_code VARCHAR(32), updated_by VARCHAR(64))");
        jdbc.execute("INSERT INTO sys_menu (id, parent_id, menu_key, name, type, system_code) VALUES "
                + "(1, NULL, 'promotion-sales-config', '店鋪隨心推', 2, 'seller'), "
                + "(2, NULL, 'promotion-report-group', '報表分析', 1, 'seller')");
        jdbc.execute("CREATE TABLE sys_role (id BIGINT PRIMARY KEY, code VARCHAR(64), deleted INT DEFAULT 0, status INT DEFAULT 1)");
        jdbc.execute("INSERT INTO sys_role VALUES (1, 'admin', 0, 1), (2, 'ops', 0, 1)");
        jdbc.execute("CREATE TABLE sys_role_menu (role_id BIGINT, menu_id BIGINT, actions VARCHAR(255), "
                + "PRIMARY KEY (role_id, menu_id))");
        jdbc.execute("INSERT INTO sys_role_menu VALUES (2, 1, '[\"view\",\"create\"]')");
        jdbc.execute("CREATE TABLE sys_department_menu (dept_id BIGINT, menu_id BIGINT, actions VARCHAR(255), "
                + "PRIMARY KEY (dept_id, menu_id))");
        jdbc.execute("INSERT INTO sys_department_menu VALUES (7, 1, '[\"view\",\"export\"]')");
        jdbc.execute("CREATE TABLE sys_role_system (role_id BIGINT, system_code VARCHAR(32), "
                + "PRIMARY KEY (role_id, system_code))");
        jdbc.execute("CREATE TABLE sys_department_system (dept_id BIGINT, system_code VARCHAR(32), "
                + "PRIMARY KEY (dept_id, system_code))");
        tracker = new SchemaVersionTracker(jdbc);
        ReflectionTestUtils.setField(tracker, "buildTag", "seller-promotion-ia-test");
        tracker.isApplied(SystemPortalSchemaInitializer.V_SELLER_PROMOTION_IA);
        initializer = new SystemPortalSchemaInitializer(jdbc, tracker);
    }

    @AfterEach
    void tearDown() {
        if (jdbc != null) jdbc.execute("SHUTDOWN");
    }

    @Test
    void createsThreeSecondLevelMenusAndCopiesExistingGrants() {
        initializer.reconcileSellerPromotionIa();

        Long groupId = jdbc.queryForObject(
                "SELECT id FROM sys_menu WHERE menu_key = 'promotion-sales-group'", Long.class);
        assertEquals(1, jdbc.queryForObject("SELECT type FROM sys_menu WHERE id = ?", Integer.class, groupId));
        assertNull(jdbc.queryForObject("SELECT parent_id FROM sys_menu WHERE id = ?", Long.class, groupId));
        assertEquals(groupId, jdbc.queryForObject(
                "SELECT parent_id FROM sys_menu WHERE id = 1", Long.class));
        assertEquals("門店推廣", jdbc.queryForObject("SELECT name FROM sys_menu WHERE id = 1", String.class));
        Long insightsId = jdbc.queryForObject(
                "SELECT id FROM sys_menu WHERE menu_key = 'promotion-sales-insights'", Long.class);
        assertEquals(groupId, jdbc.queryForObject("SELECT parent_id FROM sys_menu WHERE id = ?", Long.class, insightsId));
        assertEquals(2, jdbc.queryForObject("SELECT type FROM sys_menu WHERE id = ?", Integer.class, insightsId));
        // v4: 合并明细拆两菜单——insights 仅更名，路由与授权不变
        assertEquals("推廣金明細", jdbc.queryForObject("SELECT name FROM sys_menu WHERE id = ?", String.class, insightsId));
        assertEquals("/promotion-sales-config/credits", jdbc.queryForObject(
                "SELECT path FROM sys_menu WHERE id = ?", String.class, insightsId));
        assertEquals("[\"view\",\"create\"]", jdbc.queryForObject(
                "SELECT actions FROM sys_role_menu WHERE role_id = 2 AND menu_id = ?", String.class, insightsId));
        assertEquals("[\"view\",\"export\"]", jdbc.queryForObject(
                "SELECT actions FROM sys_department_menu WHERE dept_id = 7 AND menu_id = ?", String.class, insightsId));
        Long giftId = jdbc.queryForObject(
                "SELECT id FROM sys_menu WHERE menu_key = 'promotion-sales-gift'", Long.class);
        assertEquals(groupId, jdbc.queryForObject("SELECT parent_id FROM sys_menu WHERE id = ?", Long.class, giftId));
        assertEquals(2, jdbc.queryForObject("SELECT type FROM sys_menu WHERE id = ?", Integer.class, giftId));
        assertEquals("贈送明細", jdbc.queryForObject("SELECT name FROM sys_menu WHERE id = ?", String.class, giftId));
        assertEquals("/promotion-sales-config/gift-ledger", jdbc.queryForObject(
                "SELECT path FROM sys_menu WHERE id = ?", String.class, giftId));
        assertEquals(3, jdbc.queryForObject("SELECT sort_order FROM sys_menu WHERE id = ?", Integer.class, giftId));
        assertEquals("[\"view\",\"export\"]", jdbc.queryForObject(
                "SELECT actions FROM sys_menu WHERE id = ?", String.class, giftId));
        // 赠送明细继承明细菜单的存量授权（角色与部门同时复制，拆菜单不断权）
        assertEquals("[\"view\",\"create\"]", jdbc.queryForObject(
                "SELECT actions FROM sys_role_menu WHERE role_id = 2 AND menu_id = ?", String.class, giftId));
        assertEquals("[\"view\",\"export\"]", jdbc.queryForObject(
                "SELECT actions FROM sys_department_menu WHERE dept_id = 7 AND menu_id = ?", String.class, giftId));
        assertEquals(1, jdbc.queryForObject(
                "SELECT COUNT(*) FROM sys_role_system WHERE role_id = 2 AND system_code = 'seller'", Integer.class));
        assertEquals(1, jdbc.queryForObject(
                "SELECT COUNT(*) FROM sys_department_system WHERE dept_id = 7 AND system_code = 'seller'", Integer.class));
        assertTrue(tracker.isApplied(SystemPortalSchemaInitializer.V_SELLER_PROMOTION_IA));
    }

    @Test
    void repeatedStartupIsIdempotentAndRepairsHierarchyDrift() {
        initializer.reconcileSellerPromotionIa();
        var first = jdbc.queryForList("SELECT * FROM sys_menu ORDER BY id");
        initializer.reconcileSellerPromotionIa();
        assertEquals(first, jdbc.queryForList("SELECT * FROM sys_menu ORDER BY id"));

        jdbc.update("UPDATE sys_menu SET parent_id = NULL, system_code = 'ads' WHERE id = 1");
        initializer.reconcileSellerPromotionIa();
        assertEquals(first, jdbc.queryForList("SELECT * FROM sys_menu ORDER BY id"));
        assertEquals(1, jdbc.queryForObject(
                "SELECT COUNT(*) FROM sys_role_menu WHERE role_id = 2 AND menu_id = "
                        + "(SELECT id FROM sys_menu WHERE menu_key = 'promotion-sales-insights')", Integer.class));
    }

    @Test
    void legacySellerSelfHealDoesNotFlattenNewStructure() {
        initializer.reconcileSellerPromotionIa();
        initializer.ensureSellerWorkbench();

        assertEquals(1, jdbc.queryForObject(
                "SELECT COUNT(*) FROM sys_menu c JOIN sys_menu p ON p.id = c.parent_id "
                        + "WHERE c.menu_key = 'promotion-sales-config' AND p.menu_key = 'promotion-sales-group'", Integer.class));
        assertEquals(0, jdbc.queryForObject(
                "SELECT COUNT(*) FROM sys_menu WHERE menu_key = 'promotion-sales-config' AND parent_id IS NULL", Integer.class));
    }
}
