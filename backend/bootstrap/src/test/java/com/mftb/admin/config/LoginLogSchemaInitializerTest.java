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

import java.util.ArrayList;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/**
 * core:login-log-channel-v1.0 迁移：建表幂等、补列与补检查约束分两条执行、后置校验 fail-closed。
 */
class LoginLogSchemaInitializerTest {

    private SchemaVersionTracker tracker;

    @BeforeEach
    void runTaskAndVerifyInline() {
        // 版本记账由 SchemaVersionTracker 负责（已有独立测试），这里只关心任务与后置校验本身
        tracker = mock(SchemaVersionTracker.class);
        when(tracker.applyOnce(eq(LoginLogSchemaInitializer.VERSION_KEY), any(Runnable.class), any(Runnable.class)))
                .thenAnswer(inv -> {
                    inv.<Runnable>getArgument(1).run();
                    inv.<Runnable>getArgument(2).run();
                    return true;
                });
    }

    @Test
    @DisplayName("存量表：先幂等建表，再分两条补列与补检查约束，校验通过")
    void migratesExistingTable() {
        FakeJdbc jdbc = new FakeJdbc(false, false, true);

        new LoginLogSchemaInitializer(jdbc, tracker).run();

        assertEquals(3, jdbc.executed.size(), String.valueOf(jdbc.executed));
        assertTrue(jdbc.executed.get(0).startsWith("CREATE TABLE IF NOT EXISTS sys_login_log"));
        assertEquals(LoginLogSchemaInitializer.ADD_CHANNEL_COLUMN_DDL, jdbc.executed.get(1));
        assertEquals(LoginLogSchemaInitializer.ADD_CHANNEL_CHECK_DDL, jdbc.executed.get(2));
    }

    @Test
    @DisplayName("列与约束已在（契约先自愈过 / 重复执行）：只跑幂等建表，不重复 ALTER")
    void skipsAlterWhenAlreadyMigrated() {
        FakeJdbc jdbc = new FakeJdbc(true, true, true);

        new LoginLogSchemaInitializer(jdbc, tracker).run();

        assertEquals(1, jdbc.executed.size(), String.valueOf(jdbc.executed));
    }

    @Test
    @DisplayName("检查约束没有真正生效（数据库忽略 CHECK）：后置校验失败，不记成功版本")
    void failsClosedWhenCheckIsNotEnforced() {
        FakeJdbc jdbc = new FakeJdbc(true, false, false);

        IllegalStateException ex = assertThrows(IllegalStateException.class,
                () -> new LoginLogSchemaInitializer(jdbc, tracker).run());
        assertTrue(ex.getMessage().contains(LoginLogSchemaInitializer.CHANNEL_CHECK), ex.getMessage());
    }

    /** 只模拟本迁移用到的两类 SQL：DDL 执行与 information_schema 计数 */
    private static final class FakeJdbc extends JdbcTemplate {
        private boolean column;
        private boolean check;
        private final boolean checkTakesEffect;
        private final List<String> executed = new ArrayList<>();

        FakeJdbc(boolean column, boolean check, boolean checkTakesEffect) {
            this.column = column;
            this.check = check;
            this.checkTakesEffect = checkTakesEffect;
        }

        @Override
        public void execute(String sql) {
            executed.add(sql);
            if (sql.equals(LoginLogSchemaInitializer.ADD_CHANNEL_COLUMN_DDL)) {
                column = true;
            }
            if (sql.equals(LoginLogSchemaInitializer.ADD_CHANNEL_CHECK_DDL) && checkTakesEffect) {
                check = true;
            }
        }

        @Override
        @SuppressWarnings("unchecked")
        public <T> T queryForObject(String sql, Class<T> requiredType, Object... args) {
            boolean exists = sql.contains("TABLE_CONSTRAINTS") ? check : column;
            return (T) Integer.valueOf(exists ? 1 : 0);
        }
    }
}
