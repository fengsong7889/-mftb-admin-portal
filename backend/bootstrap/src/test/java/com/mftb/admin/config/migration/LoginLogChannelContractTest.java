/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.config.migration;

import com.mftb.admin.config.LoginLogSchemaInitializer;
import com.mftb.admin.entity.SysLoginLog;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.lang.reflect.Field;
import java.lang.reflect.Modifier;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 登录日志通道列的结构契约与迁移登记回归。
 * <p>与 active_app_token 同一教训（2026-12-16 生产事故）：实体加字段只走 applyOnce，版本记账与 DDL 脱节时
 * MyBatis-Plus 的显式列清单会让登录日志列表 / 超时巡检定时任务 / 登出记账一起报 Unknown column。
 * 这里把「实体字段 ↔ 契约 ↔ 迁移登记」三者绑死，漏任何一环 CI 直接失败。
 */
@DisplayName("ContractRegistry: 登录日志通道列必须可启动自愈")
class LoginLogChannelContractTest {

    @Test
    @DisplayName("契约已接入 legacy 聚合列表（漏接入等于永远不会自愈）")
    void contractIsRegisteredInAggregate() {
        List<String> names = new LegacyCoreContracts().contracts().stream().map(ContractSpec::name).toList();
        assertTrue(names.contains("sys-login-log-channel"), "sys_login_log.login_channel 契约未接入聚合");
    }

    @Test
    @DisplayName("通道列可自愈，且列形与迁移逐字一致（同一常量，不会同列两形）")
    void channelColumnIsHealable() {
        ContractSpec spec = LegacyCoreContracts.loginLogChannelContract();
        assertEquals("sys_login_log", spec.table());
        ContractSpec.ColumnSpec column = spec.requiredColumns().stream()
                .filter(c -> "login_channel".equals(c.column()))
                .findFirst()
                .orElseThrow(() -> new AssertionError("login_channel 未登记为契约列"));
        assertTrue(column.healable(), "必须带 ADD COLUMN 自愈 DDL");
        assertEquals(LoginLogSchemaInitializer.ADD_CHANNEL_COLUMN_DDL, column.addColumnDdl());
        assertTrue(column.addColumnDdl().contains("NOT NULL DEFAULT 'web'"),
                "存量行必须直接落 web，不能留 NULL 让按通道的条件全部落空: " + column.addColumnDdl());
    }

    @Test
    @DisplayName("自愈建表幂等、带通道检查约束，且覆盖实体全部字段")
    void createDdlCoversEveryEntityField() {
        String createDdl = LegacyCoreContracts.loginLogChannelContract().createTableIfMissing();
        String lower = createDdl.toLowerCase(Locale.ROOT);
        assertTrue(lower.contains("if not exists"), "自愈建表必须幂等: " + createDdl);
        assertTrue(lower.contains("check (login_channel in ('web', 'app'))"), "通道值域必须由数据库兜底: " + createDdl);

        List<String> missing = new ArrayList<>();
        for (Field field : SysLoginLog.class.getDeclaredFields()) {
            if (field.isSynthetic() || Modifier.isStatic(field.getModifiers())) {
                continue;
            }
            String column = toSnakeCase(field.getName());
            if (!lower.contains(column + " ")) {
                missing.add(field.getName() + "→" + column);
            }
        }
        assertTrue(missing.isEmpty(), "以下实体列未在建表 DDL 中声明: " + missing);
    }

    @Test
    @DisplayName("迁移已登记进 catalog.json：ACTIVE、执行器与版本键和初始化器一致")
    void migrationIsCataloged() throws Exception {
        MigrationEntry entry = MigrationCatalog.readAll().stream()
                .filter(e -> LoginLogSchemaInitializer.VERSION_KEY.equals(e.getVersionKey()))
                .findFirst()
                .orElseThrow(() -> new AssertionError(LoginLogSchemaInitializer.VERSION_KEY + " 未登记进 catalog.json"));
        assertEquals(MigrationStatus.ACTIVE, entry.getStatus());
        assertEquals("loginLogSchemaInitializer", entry.getExecutor());
        assertEquals("sys-login-log-channel", entry.getSelfHealContract());
    }

    private static String toSnakeCase(String camel) {
        StringBuilder sb = new StringBuilder();
        for (char c : camel.toCharArray()) {
            if (Character.isUpperCase(c)) {
                sb.append('_').append(Character.toLowerCase(c));
            } else {
                sb.append(c);
            }
        }
        return sb.toString();
    }
}
