/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.config.migration;

import com.mftb.admin.entity.SysDataAuthorizationStore;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.lang.reflect.Field;
import java.lang.reflect.Modifier;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 商家权限配置与门店级数据授权的结构契约回归测试。
 * <p>生产事故根因（2026-12-16）：{@code SysUser} 已带 active_app_token 字段，但补列只走
 * {@code applyOnce("core:app-token-v1")}，版本记账与 DDL 落地一旦脱节，MyBatis-Plus 的显式
 * 列清单会让包括登录在内的全部 sys_user 查询报 Unknown column；门店授权表同理缺表即 500。
 * <p>本测试把「实体字段」与「契约列」强绑定：以后加字段忘记登记契约，CI 直接失败。
 */
@DisplayName("ContractRegistry: 商家权限配置两处关键结构必须可启动自愈")
class MerchantPermDataAuthContractTest {

    private ContractSpec byName(String name) {
        return LegacyCoreContracts.merchantPermDataAuthContracts().stream()
                .filter(spec -> spec.name().equals(name))
                .findFirst()
                .orElseThrow(() -> new AssertionError("契约未登记: " + name));
    }

    @Test
    @DisplayName("两处契约已接入 legacy 聚合列表（漏接入等于永远不会自愈）")
    void contractsAreRegisteredInAggregate() {
        List<String> names = new LegacyCoreContracts().contracts().stream()
                .map(ContractSpec::name).toList();
        assertTrue(names.contains("sys-user-active-app-token"), "sys_user.active_app_token 契约未接入聚合");
        assertTrue(names.contains("sys-data-authorization-store"), "sys_data_authorization_store 契约未接入聚合");
    }

    @Test
    @DisplayName("active_app_token 必须声明可自愈补列，且列形与迁移一致")
    void appTokenColumnIsHealable() {
        ContractSpec spec = byName("sys-user-active-app-token");
        assertEquals("sys_user", spec.table());
        ContractSpec.ColumnSpec column = spec.requiredColumns().stream()
                .filter(c -> "active_app_token".equals(c.column()))
                .findFirst()
                .orElseThrow(() -> new AssertionError("active_app_token 未登记为契约列"));
        assertTrue(column.healable(), "必须带 ADD COLUMN 自愈 DDL");
        String ddl = column.addColumnDdl();
        assertTrue(ddl.contains("VARCHAR(512)"), "列形须与 core:app-token-v1 迁移逐字一致: " + ddl);
        assertTrue(ddl.contains("AFTER active_token"), "补列位置须与迁移一致: " + ddl);
    }

    @Test
    @DisplayName("门店授权表必须带自愈建表 DDL，且覆盖实体全部字段")
    void storeTableCreateDdlCoversEveryEntityField() {
        ContractSpec spec = byName("sys-data-authorization-store");
        assertEquals("sys_data_authorization_store", spec.table());
        String createDdl = spec.createTableIfMissing();
        assertNotNull(createDdl, "该表可能在全新环境首次创建，契约必须带自愈建表 DDL");
        assertTrue(createDdl.toUpperCase(Locale.ROOT).contains("IF NOT EXISTS"),
                "自愈建表必须幂等: " + createDdl);
        String lower = createDdl.toLowerCase(Locale.ROOT);
        assertTrue(lower.contains("uk_target_store"), "唯一键必须随建表落地，否则重复授权行拦不住");

        List<String> missing = new ArrayList<>();
        for (Field field : SysDataAuthorizationStore.class.getDeclaredFields()) {
            if (field.isSynthetic() || Modifier.isStatic(field.getModifiers())) {
                continue;
            }
            String column = toSnakeCase(field.getName());
            boolean inCreate = lower.contains(column + " ");
            boolean healable = spec.requiredColumns().stream()
                    .anyMatch(c -> c.column().equals(column) && c.healable());
            if (!inCreate && !healable) {
                missing.add(field.getName() + "→" + column);
            }
        }
        assertTrue(missing.isEmpty(), "以下实体列未在结构契约中登记: " + missing);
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
