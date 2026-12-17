/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.config;

import com.mftb.admin.config.migration.MigrationLock;
import com.mftb.admin.util.BizSeqService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.test.util.ReflectionTestUtils;

import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.mock;

/**
 * 隔离内存库验证 biz:groupbuy-verification-store-v1（核銷碼台账補門店歸屬列）。
 * <p>表里刻意不建 store_id / store_name：列存在性探測若寫成 INFORMATION_SCHEMA + DATABASE()，
 * 在 H2 下會恆判缺列，本用例即失效——所以探測必須用「SELECT 該列 WHERE 1=0」。
 */
class GroupbuyVerificationStoreColumnTest {

    private JdbcTemplate jdbc;
    private BizDataInitializer initializer;

    @BeforeEach
    void setUp() {
        jdbc = new JdbcTemplate(new DriverManagerDataSource(
                "jdbc:h2:mem:gb_verify_store_" + UUID.randomUUID() + ";MODE=MySQL;DB_CLOSE_DELAY=-1", "sa", ""));
        initializer = new BizDataInitializer(jdbc, new SchemaVersionTracker(jdbc),
                mock(MigrationLock.class), mock(BizSeqService.class));
    }

    private void createTableWithoutStoreColumns() {
        jdbc.execute("CREATE TABLE biz_groupbuy_verification (id BIGINT PRIMARY KEY, verify_code VARCHAR(64))");
    }

    private void migrate() {
        ReflectionTestUtils.invokeMethod(initializer, "addGroupbuyVerificationStoreColumns");
    }

    private void verify() {
        ReflectionTestUtils.invokeMethod(initializer, "verifyGroupbuyVerificationStoreColumns");
    }

    @Test
    @DisplayName("缺列時補上兩列，補後可寫入並讀出門店歸屬")
    void addsMissingColumns() {
        createTableWithoutStoreColumns();
        assertThrows(IllegalStateException.class, this::verify);

        migrate();

        jdbc.update("INSERT INTO biz_groupbuy_verification (id, verify_code, store_id, store_name) VALUES (1, 'VC001', 9, '測試門店')");
        assertDoesNotThrow(() -> jdbc.queryForObject(
                "SELECT store_name FROM biz_groupbuy_verification WHERE store_id = 9", String.class));
        verify();
    }

    @Test
    @DisplayName("重跑冪等：已存在的列不再 ALTER")
    void rerunIsIdempotent() {
        createTableWithoutStoreColumns();
        migrate();
        migrate();
        verify();
    }

    @Test
    @DisplayName("表未建（未播種）時跳過，遷移與校驗都不算失敗")
    void tableMissingIsSkipped() {
        migrate();
        verify();
    }

    @Test
    @DisplayName("遷移未執行時後置校驗失敗，不會靜默記成功")
    void verifyFailsWhenColumnsMissing() {
        createTableWithoutStoreColumns();

        assertThrows(IllegalStateException.class, this::verify);
    }
}
