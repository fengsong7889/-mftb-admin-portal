/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.config;

import com.mftb.admin.config.migration.MigrationLock;
import com.mftb.admin.util.BizSeqService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.util.ReflectionTestUtils;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * 合同到期自愈的谓词锁（批次 5 收口审计发现的缺陷修复）。
 * <p>这段逻辑错在库里是静默的：一条到期合同继续挂「生效中」，合同统计卡的「已過期」不涨，
 * 門店视图的「簽約狀態」也照旧显示在约——没有任何报错。而它一旦写反，损失的是合同历史：
 * 把人工「已終止」翻成「已過期」，或把已过期改回生效中，都无法从数据里复原是谁改的。
 * <p>所以钉住三件事：改判方向唯一（1→2）、终态不被覆盖、无止期不算过期；外加表未建时不抢跑。
 */
class ContractExpirySweepTest {

    private JdbcTemplate jdbcTemplate;
    private BizDataInitializer initializer;

    @BeforeEach
    void setUp() {
        jdbcTemplate = mock(JdbcTemplate.class);
        SchemaVersionTracker versionTracker = mock(SchemaVersionTracker.class);
        MigrationLock migrationLock = mock(MigrationLock.class);
        BizSeqService bizSeqService = mock(BizSeqService.class);
        initializer = new BizDataInitializer(jdbcTemplate, versionTracker, migrationLock, bizSeqService);
        // 默认视为表已存在（tableExists 走 information_schema 计数）
        when(jdbcTemplate.queryForObject(anyString(), eq(Integer.class), any())).thenReturn(1);
    }

    @Test
    @DisplayName("改判谓词：只把已过止期的生效合同翻成已過期，并标注 system 为操作人")
    void sweepOnlyFlipsActiveExpiredContracts() {
        when(jdbcTemplate.update(anyString())).thenReturn(3);

        ReflectionTestUtils.invokeMethod(initializer, "sweepExpiredContracts");

        ArgumentCaptor<String> sql = ArgumentCaptor.forClass(String.class);
        verify(jdbcTemplate).update(sql.capture());
        String statement = sql.getValue();
        assertTrue(statement.contains("SET status = 2"), "必须落到已過期态：" + statement);
        assertTrue(statement.contains("status = 1"), "只能从生效中改判：" + statement);
        assertTrue(statement.contains("period_end IS NOT NULL"), "无止期等于长期有效，不能当过期：" + statement);
        assertTrue(statement.contains("period_end < CURDATE()"), "必须按当天判定：" + statement);
        assertTrue(statement.contains("deleted = 0"), "不得改写逻辑删除行：" + statement);
        assertTrue(statement.contains("updated_by = 'system'"), "系统改判要留痕，不能伪装成运营操作：" + statement);
        // 反向与终态保护：既不能把已過期改回来，也不能覆盖人工终止
        assertFalse(statement.contains("SET status = 1"), "禁止反向改判：" + statement);
        assertFalse(statement.contains("status = 3"), "已終止是人的决定，不能被日期覆盖：" + statement);
    }

    @Test
    @DisplayName("合同表还没建时不抢跑，避免新库启动第一条 SQL 就报错")
    void sweepSkipsWhenTableMissing() {
        when(jdbcTemplate.queryForObject(anyString(), eq(Integer.class), any())).thenReturn(0);

        ReflectionTestUtils.invokeMethod(initializer, "sweepExpiredContracts");

        verify(jdbcTemplate, never()).update(anyString());
    }

    @Test
    @DisplayName("无到期合同时也能空跑（启动期幂等对齐不得因 0 行报错）")
    void sweepIsNoOpWhenNothingToFlip() {
        when(jdbcTemplate.update(anyString())).thenReturn(0);

        ReflectionTestUtils.invokeMethod(initializer, "sweepExpiredContracts");

        // 空跑仍要发出那一条 UPDATE（靠谓词本身筛空），而不是提前 return 进而不被发现谓词写错
        verify(jdbcTemplate).update(anyString());
    }
}
