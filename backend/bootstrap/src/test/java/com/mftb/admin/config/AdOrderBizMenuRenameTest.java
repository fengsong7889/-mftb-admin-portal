/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.config;

import com.mftb.admin.util.BizSeqService;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.test.util.ReflectionTestUtils;

import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;

/**
 * 廣告訂單編號規則「所属菜单」文案对齐迁移（seq:init-v25）的隔离库验证。
 * <p>
 * 菜单定版名从「廣告銷售」改为「廣告投放」后，編號生成規則页的「所屬菜單」列仍取存量
 * sys_biz_seq_rule.biz_menu，与侧栏对不上。这里只在 H2 内存库验证改名口径，不连开发/生产库。
 */
class AdOrderBizMenuRenameTest {

    private JdbcTemplate jdbc;
    private BizSeqService bizSeqService;
    private BizSeqRuleInitializer initializer;

    @BeforeEach
    void setUp() {
        var dataSource = new DriverManagerDataSource("jdbc:h2:mem:ad_biz_menu_" + UUID.randomUUID()
                + ";MODE=MySQL;DB_CLOSE_DELAY=-1", "sa", "");
        jdbc = new JdbcTemplate(dataSource);
        jdbc.execute("CREATE TABLE sys_biz_seq_rule ("
                + "id BIGINT AUTO_INCREMENT PRIMARY KEY, "
                + "rule_key VARCHAR(64) NOT NULL, "
                + "rule_name VARCHAR(64) NOT NULL, "
                + "biz_menu VARCHAR(64) NULL, "
                + "prefix VARCHAR(16) NOT NULL, "
                + "date_format VARCHAR(16) NOT NULL DEFAULT '', "
                + "seq_length INT NOT NULL DEFAULT 4, "
                + "seq_start INT NOT NULL DEFAULT 0, "
                + "remark VARCHAR(255) NULL, "
                + "status TINYINT NOT NULL DEFAULT 1, "
                + "UNIQUE KEY uk_seq_rule_key (rule_key))");
        var tracker = new SchemaVersionTracker(jdbc);
        ReflectionTestUtils.setField(tracker, "buildTag", "ad-biz-menu-test");
        tracker.isApplied("warmup"); // 建出 sys_schema_version / 审计表
        bizSeqService = mock(BizSeqService.class);
        initializer = new BizSeqRuleInitializer(jdbc, tracker, bizSeqService);
    }

    @AfterEach
    void tearDown() {
        if (jdbc != null) jdbc.execute("SHUTDOWN");
    }

    private void insertRule(String ruleKey, String prefix, String bizMenu) {
        jdbc.update("INSERT INTO sys_biz_seq_rule (rule_key, rule_name, biz_menu, prefix, date_format, "
                + "seq_length, seq_start, status) VALUES (?, ?, ?, ?, 'YYYYMMDD', 4, 0, 1)",
                ruleKey, ruleKey, bizMenu, prefix);
    }

    @Test
    void renamesLegacyLabelOnlyAndRefreshesRuleCache() {
        insertRule("ad_order_star", "DDWD", "廣告銷售");
        insertRule("ad_order_signboard", "DDZP", "廣告銷售");
        // 运营在「編號生成規則」页自己归过类的行不能被定版文案顶掉
        insertRule("ad_order_manual", "DDZX", "運營自定義菜單");

        initializer.renameAdOrderRuleBizMenu();
        initializer.verifyAdOrderRuleBizMenu();

        assertEquals("廣告投放", jdbc.queryForObject(
                "SELECT biz_menu FROM sys_biz_seq_rule WHERE rule_key = 'ad_order_star'", String.class));
        assertEquals("廣告投放", jdbc.queryForObject(
                "SELECT biz_menu FROM sys_biz_seq_rule WHERE rule_key = 'ad_order_signboard'", String.class));
        assertEquals("運營自定義菜單", jdbc.queryForObject(
                "SELECT biz_menu FROM sys_biz_seq_rule WHERE rule_key = 'ad_order_manual'", String.class));
        // 规则缓存是启动期读的，不改缓存会出现页面已改名、取号仍按旧行
        verify(bizSeqService).refreshRules();
    }

    @Test
    void isIdempotentWhenNoLegacyRowLeft() {
        insertRule("ad_order_star", "DDWD", "廣告投放");

        initializer.renameAdOrderRuleBizMenu();
        initializer.renameAdOrderRuleBizMenu();
        initializer.verifyAdOrderRuleBizMenu();

        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM sys_biz_seq_rule", Integer.class));
    }

    @Test
    void verifyRejectsRemainingLegacyLabel() {
        insertRule("ad_order_star", "DDWD", "廣告銷售");

        assertThrows(IllegalStateException.class, initializer::verifyAdOrderRuleBizMenu);
    }
}
