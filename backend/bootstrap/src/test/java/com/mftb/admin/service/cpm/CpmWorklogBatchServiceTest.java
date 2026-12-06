/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service.cpm;

import com.mftb.admin.common.BusinessException;
import com.mftb.admin.dto.CpmWorklogDto;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** 批量操作编排：白名单/上限/逐项成功失败明细/意外异常不外泄原文。单条业务口径由各自服务测试覆盖。 */
class CpmWorklogBatchServiceTest {

    private CpmWorklogService worklogService;
    private CpmWorklogBatchService batch;

    @BeforeEach
    void setUp() {
        worklogService = mock(CpmWorklogService.class);
        batch = new CpmWorklogBatchService(worklogService);
    }

    private static CpmWorklogDto.BatchItemForm item(long id) {
        CpmWorklogDto.BatchItemForm it = new CpmWorklogDto.BatchItemForm();
        it.setId(id);
        return it;
    }

    private static CpmWorklogDto.BatchForm form(String action, long... ids) {
        CpmWorklogDto.BatchForm f = new CpmWorklogDto.BatchForm();
        f.setAction(action);
        List<CpmWorklogDto.BatchItemForm> items = new ArrayList<>();
        for (long id : ids) {
            items.add(item(id));
        }
        f.setItems(items);
        return f;
    }

    @Test
    @DisplayName("动作白名单：不在表里的动作直接拒绝，不触达任何单条入口")
    void unknownActionRejected() {
        assertThrows(BusinessException.class, () -> batch.batch(form("archiveNow", 1L)));
        verify(worklogService, never()).updateTask(anyLong(), any());
        verify(worklogService, never()).deleteTask(anyLong());
        verify(worklogService, never()).restoreState(anyLong());
    }

    @Test
    @DisplayName("空选与超上限都拒绝（空集合不下放到逐项调用）")
    void emptyAndOversizeRejected() {
        assertThrows(BusinessException.class, () -> batch.batch(form("complete")));
        long[] many = new long[CpmWorklogBatchService.MAX_ITEMS + 1];
        for (int i = 0; i < many.length; i++) {
            many[i] = i + 1;
        }
        assertThrows(BusinessException.class, () -> batch.batch(form("complete", many)));
        verify(worklogService, never()).updateTask(anyLong(), any());
    }

    @Test
    @DisplayName("批量完成：逐项 updateTask 且进度置 100，全部计成功")
    void completeSetsProgress100() {
        CpmWorklogDto.BatchResultVO out = batch.batch(form("complete", 5L, 6L));

        assertEquals(2, out.getSuccess());
        assertEquals(0, out.getFailed());
        verify(worklogService, times(2)).updateTask(anyLong(),
                argThat(f -> Integer.valueOf(100).equals(f.getProgress())));
    }

    @Test
    @DisplayName("逐项成功失败明细：一条被业务规则拒绝不影响其它项，失败项带回原因")
    void partialFailureIsReportedPerItem() {
        when(worklogService.updateTask(eq(6L), any()))
                .thenThrow(new BusinessException("已取消任務不可編輯，請先恢復"));

        CpmWorklogDto.BatchResultVO out = batch.batch(form("complete", 5L, 6L, 7L));

        assertEquals(2, out.getSuccess());
        assertEquals(1, out.getFailed());
        assertEquals(3, out.getResults().size());
        CpmWorklogDto.BatchItemResultVO failed = out.getResults().stream()
                .filter(r -> !r.isOk()).findFirst().orElseThrow();
        assertEquals(6L, failed.getId());
        assertTrue(failed.getError().contains("已取消"));
    }

    @Test
    @DisplayName("意外异常只回人话，不外泄异常原文（可能含 SQL/内部路径）")
    void unexpectedErrorIsMasked() {
        when(worklogService.updateTask(eq(6L), any()))
                .thenThrow(new RuntimeException("SELECT * FROM biz_cpm_item WHERE id=?"));

        CpmWorklogDto.BatchResultVO out = batch.batch(form("complete", 6L));

        assertEquals(1, out.getFailed());
        String error = out.getResults().get(0).getError();
        assertFalse(error.contains("SELECT"));
        assertFalse(error.contains("biz_cpm_item"));
    }

    @Test
    @DisplayName("恢复走 restoreState、删除走 deleteTask（与软删恢复是两个语义）")
    void restoreAndDeleteUseDedicatedEntries() {
        batch.batch(form("restore", 1L));
        verify(worklogService).restoreState(1L);

        batch.batch(form("delete", 2L));
        verify(worklogService).deleteTask(2L);
        // delete 无返回体
        assertNull(batch.batch(form("delete", 3L)).getResults().get(0).getTask());
    }

    @Test
    @DisplayName("跟进/临时标记按 value 取值（缺省 true，显式 false=取消标记）")
    void marksHonorValue() {
        CpmWorklogDto.BatchForm off = form("followUp", 1L);
        off.setValue(false);
        batch.batch(off);
        verify(worklogService).updateTask(eq(1L), argThat(f -> Boolean.FALSE.equals(f.getFollowUp())));

        batch.batch(form("inserted", 2L)); // 缺省 true
        verify(worklogService).updateTask(eq(2L), argThat(f -> "inserted".equals(f.getPlanType())));
    }
}
