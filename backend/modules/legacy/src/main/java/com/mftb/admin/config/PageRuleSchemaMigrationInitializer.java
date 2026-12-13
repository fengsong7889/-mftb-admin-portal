/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.config;

import com.mftb.admin.service.PermissionService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.CommandLineRunner;
import org.springframework.core.annotation.Order;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

import java.util.List;

/**
 * 页面级规则说明（page-rule）结构迁移：八张表。
 *
 * <p>DDL 只在 classpath 脚本 {@code 384_page_rule_note.sql} 存一份
 * （{@code backend/sql/} 下同名文件为参考副本），避免 Java 与 SQL 双份漂移。
 *
 * <p><b>启动顺序</b>：取 28，晚于 {@code DocSchemaMigrationInitializer(@Order 27)}
 * （本功能与文档中心解耦，但同属「内容类」结构，排在它后面便于排查），
 * 早于 {@code PermissionAnnotationValidator(@Order 30)}。
 *
 * <p><b>自愈</b>：applyOnce 之外每次启动再 verify 一次——结构漂移在就绪探针前暴露，
 * 而不是等某个页面读规则说明时才报 bad SQL grammar。
 */
@Slf4j
@Component
@Order(28)
@RequiredArgsConstructor
public class PageRuleSchemaMigrationInitializer implements CommandLineRunner {

    static final String VERSION_SCHEMA = "pagerule:schema-v1.0";
    /** 写权限点菜单：与结构分开一个版本键，菜单口径调整不影响已落库的结构迁移 */
    static final String VERSION_MENU = "pagerule:menu-v1.0";

    private static final String MENU_KEY = "page-rule-note";
    private static final String MENU_ACTIONS = "[\"view\",\"edit\"]";
    private static final String MENU_SYSTEM = "platform";
    private static final String ADMIN_ROLE_CODE = "admin";

    private final JdbcTemplate jdbcTemplate;
    private final SchemaVersionTracker versionTracker;
    private final PermissionService permissionService;

    @Override
    public void run(String... args) {
        log.info("页面级规则说明结构迁移开始");
        versionTracker.applyOnce(VERSION_SCHEMA,
                () -> PageRuleSchema.migrate(jdbcTemplate),
                () -> PageRuleSchema.verify(jdbcTemplate));
        // 每次启动复验：只靠 applyOnce 的一次性执行无法发现结构被手工改坏
        PageRuleSchema.verify(jdbcTemplate);

        versionTracker.applyOnce(VERSION_MENU, this::doMenu, this::verifyMenu);
        // 菜单对齐是幂等活逻辑：每次启动重放，避免存量库被手工改乱后永远不恢复
        doMenu();
        log.info("页面级规则说明结构迁移完成");
    }

    /**
     * 登记写权限点菜单（type=3 按钮项，无 path）。
     *
     * <p>为什么不复用业务菜单的 edit：业务运营持有业务菜单编辑权是常态，
     * 把规则说明写权限挂在业务菜单上会让他们顺带获得改规则的能力。
     * 独立权限点由授权中心按角色授予研发/测试。
     */
    private void doMenu() {
        Long menuId = queryMenuId();
        if (menuId == null) {
            jdbcTemplate.update("DELETE FROM sys_menu WHERE menu_key = ? AND deleted = 1", MENU_KEY);
            jdbcTemplate.update(
                    "INSERT INTO sys_menu (parent_id, menu_key, name, name_en, icon, type, sort_order, status, system_code, updated_by, deleted) "
                            + "VALUES (NULL, ?, ?, ?, ?, 3, 99, 1, ?, 'system', 0)",
                    MENU_KEY, "頁面規則說明", "Page Rule Note", "FileTextOutlined", MENU_SYSTEM);
            menuId = queryMenuId();
        } else {
            jdbcTemplate.update(
                    "UPDATE sys_menu SET type = 3, status = 1, deleted = 0, system_code = ?, updated_by = 'system' WHERE id = ?",
                    MENU_SYSTEM, menuId);
        }
        if (menuId == null) throw new IllegalStateException("頁面規則說明權限點落地後仍查不到 menu_key=" + MENU_KEY);
        Long admin = jdbcTemplate.queryForObject(
                "SELECT id FROM sys_role WHERE code = ? AND deleted = 0 LIMIT 1", Long.class, ADMIN_ROLE_CODE);
        if (admin != null) {
            jdbcTemplate.update("INSERT IGNORE INTO sys_role_menu (role_id, menu_id, actions) VALUES (?, ?, ?)",
                    admin, menuId, MENU_ACTIONS);
            jdbcTemplate.update(
                    "UPDATE sys_role_menu SET actions = ? WHERE role_id = ? AND menu_id = ? "
                            + "AND (actions IS NULL OR actions = '' OR actions = '[]')",
                    MENU_ACTIONS, admin, menuId);
        }
        // 权限缓存必须清：否则已登录会话在缓存有效期内仍按旧权限判定
        permissionService.evictAll();
    }

    private void verifyMenu() {
        Integer count = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM sys_menu WHERE menu_key = ? AND deleted = 0 AND status = 1 AND type = 3",
                Integer.class, MENU_KEY);
        if (count == null || count == 0) throw new IllegalStateException("頁面規則說明權限點未就緒");
    }

    private Long queryMenuId() {
        List<Long> ids = jdbcTemplate.queryForList(
                "SELECT id FROM sys_menu WHERE menu_key = ? AND deleted = 0 LIMIT 1", Long.class, MENU_KEY);
        return ids.isEmpty() ? null : ids.get(0);
    }
}
