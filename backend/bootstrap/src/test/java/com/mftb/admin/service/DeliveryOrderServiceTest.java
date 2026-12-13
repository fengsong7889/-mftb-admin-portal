/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.dto.DeliveryOrderDTOs.OrderQuery;
import com.mftb.admin.dto.DeliveryOrderDTOs.OrderVO;
import com.mftb.admin.dto.DeliveryOrderDTOs.RefundQuery;
import com.mftb.admin.dto.DeliveryOrderDTOs.RefundReasonRequest;
import com.mftb.admin.dto.DeliveryOrderDTOs.RefundReasonVO;
import com.mftb.admin.dto.PageResult;
import com.mftb.admin.entity.DeliveryOrder;
import com.mftb.admin.entity.DeliveryRefundOrder;
import com.mftb.admin.entity.DeliveryRefundReason;
import com.mftb.admin.mapper.DeliveryOrderMapper;
import com.mftb.admin.mapper.DeliveryRefundOrderMapper;
import com.mftb.admin.mapper.DeliveryRefundReasonMapper;
import com.mftb.admin.service.impl.DeliveryOrderServiceImpl;
import com.mftb.admin.util.OperatorResolver;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.math.BigDecimal;
import java.sql.ResultSet;
import java.time.LocalDateTime;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * 外卖到家订单域的特征回归（批次2）。
 * <p>台账最怕「查不到」被静默当成「没有」：
 * ① 非法筛选必须报错而不是丢掉条件；② 起止倒置要拒绝；③ 状态机取值要收窄；
 * ④ 关联退款单要一次批量取，不能每行一次查询；⑤ 配置项判重按中文原文。
 */
class DeliveryOrderServiceTest {

    private DeliveryOrderMapper orderMapper;
    private DeliveryRefundOrderMapper refundMapper;
    private DeliveryRefundReasonMapper reasonMapper;
    private DeliveryOrderServiceImpl service;

    @BeforeAll
    static void initTableInfo() {
        MapperBuilderAssistant assistant = new MapperBuilderAssistant(new MybatisConfiguration(), "");
        TableInfoHelper.initTableInfo(assistant, DeliveryOrder.class);
        TableInfoHelper.initTableInfo(assistant, DeliveryRefundOrder.class);
        TableInfoHelper.initTableInfo(assistant, DeliveryRefundReason.class);
    }

    @BeforeEach
    void setUp() {
        orderMapper = mock(DeliveryOrderMapper.class);
        refundMapper = mock(DeliveryRefundOrderMapper.class);
        reasonMapper = mock(DeliveryRefundReasonMapper.class);
        OperatorResolver operatorResolver = mock(OperatorResolver.class);
        when(operatorResolver.currentOperatorName()).thenReturn("客服");
        service = new DeliveryOrderServiceImpl(orderMapper, refundMapper, reasonMapper, operatorResolver);
    }

    private static DeliveryOrder order(long id, String orderNo) {
        DeliveryOrder order = new DeliveryOrder();
        order.setId(id);
        order.setOrderNo(orderNo);
        order.setGroupCode("JT000001");
        order.setGroupName("美味餐廳集團");
        order.setStoreCode("MD000009");
        order.setStoreName("澳門總店");
        order.setChannel(1);
        order.setAmount(new BigDecimal("48.00"));
        order.setOrderStatus(3);
        order.setAfterSaleStatus(2);
        order.setOrderedAt(LocalDateTime.of(2026, 12, 8, 12, 10, 0));
        return order;
    }

    @Test
    @DisplayName("日期格式非法与起止倒置都报 422，不静默忽略筛选")
    void rejectsBadDateRange() {
        OrderQuery badFormat = new OrderQuery();
        badFormat.setOrderedFrom("08/12/2026");
        assertEquals(422, assertThrows(BusinessException.class, () -> service.listOrders(badFormat)).getCode());

        OrderQuery inverted = new OrderQuery();
        inverted.setOrderedFrom("2026-12-20");
        inverted.setOrderedTo("2026-12-01");
        assertEquals(422, assertThrows(BusinessException.class, () -> service.listOrders(inverted)).getCode());

        verify(orderMapper, never()).selectPage(any(), any());
    }

    @Test
    @DisplayName("列表一次批量取关联退款单号，避免每行一次查询")
    void listAttachesRefundNoInOneQuery() {
        when(orderMapper.selectPage(any(), any())).thenAnswer(invocation -> {
            Page<DeliveryOrder> page = invocation.getArgument(0);
            page.setRecords(List.of(order(1L, "DO202612080001"), order(2L, "DO202612080002")));
            page.setTotal(2L);
            return page;
        });
        DeliveryRefundOrder refund = new DeliveryRefundOrder();
        refund.setId(9L);
        refund.setOrderId(1L);
        refund.setRefundNo("RF202612080001");
        when(refundMapper.selectList(any(LambdaQueryWrapper.class))).thenReturn(List.of(refund));

        PageResult<OrderVO> result = service.listOrders(new OrderQuery());

        assertEquals(2L, result.getTotal());
        assertEquals("RF202612080001", result.getRecords().get(0).getRefundNo());
        assertEquals("2026-12-08 12:10:00", result.getRecords().get(0).getOrderedAt());
        verify(refundMapper).selectList(any(LambdaQueryWrapper.class));
    }

    @Test
    @DisplayName("订单不存在时 404；按编号查同样走 404 而不是空对象")
    void missingOrderIsNotFound() {
        when(orderMapper.selectById(404L)).thenReturn(null);
        when(orderMapper.selectOne(any(LambdaQueryWrapper.class))).thenReturn(null);

        assertEquals(404, assertThrows(BusinessException.class, () -> service.getOrder(404L)).getCode());
        assertEquals(404, assertThrows(BusinessException.class, () -> service.getByOrderNo("NOPE")).getCode());
    }

    @Test
    @DisplayName("退款列表关键字覆盖单号/订单号/门店/集团/原因五列，命中即回快照字段")
    void refundListUsesKeywordAcrossColumns() {
        DeliveryRefundOrder refund = new DeliveryRefundOrder();
        refund.setId(9L);
        refund.setRefundNo("RF202612080001");
        refund.setOrderNo("DO202612080001");
        refund.setStoreName("澳門總店");
        refund.setRefundAmount(new BigDecimal("20.00"));
        refund.setArrivalStatus(2);
        refund.setProcessLog("[{\"actor\":\"客服\",\"action\":\"退款到賬\",\"at\":\"2026-12-08 18:32:00\"}]");
        when(refundMapper.selectPage(any(), any())).thenAnswer(invocation -> {
            Page<DeliveryRefundOrder> page = invocation.getArgument(0);
            page.setRecords(List.of(refund));
            page.setTotal(1L);
            return page;
        });

        RefundQuery query = new RefundQuery();
        query.setKeyword("澳門");

        var result = service.listRefunds(query);

        assertEquals(1L, result.getTotal());
        assertEquals(1, result.getRecords().get(0).getProcessLog().size());
        assertEquals("退款到賬", result.getRecords().get(0).getProcessLog().get(0).getAction());
    }

    @Test
    @DisplayName("退款理由中文重复时拒绝")
    void refundReasonRejectsDuplicate() {
        when(reasonMapper.selectCount(any())).thenReturn(1L);

        RefundReasonRequest request = new RefundReasonRequest();
        request.setReasonZh("送錯商品");

        BusinessException error = assertThrows(BusinessException.class, () -> service.createRefundReason(request));

        assertEquals(422, error.getCode());
        assertTrue(error.getMessage().contains("送錯商品"), error.getMessage());
        verify(reasonMapper, never()).insert(any(DeliveryRefundReason.class));
    }

    @Test
    @DisplayName("停用退款理由写状态与操作人；已是停用态再停不落库")
    void refundReasonStatusIsIdempotent() {
        DeliveryRefundReason enabled = new DeliveryRefundReason();
        enabled.setId(4L);
        enabled.setReasonZh("未按時送達");
        enabled.setStatus(1);
        when(reasonMapper.selectById(4L)).thenReturn(enabled);

        RefundReasonVO vo = service.updateRefundReasonStatus(4L, 2);

        ArgumentCaptor<DeliveryRefundReason> captor = ArgumentCaptor.forClass(DeliveryRefundReason.class);
        verify(reasonMapper).updateById(captor.capture());
        assertEquals(2, captor.getValue().getStatus());
        assertEquals("客服", captor.getValue().getUpdatedBy());
        assertEquals(2, vo.getStatus());

        DeliveryRefundReason disabled = new DeliveryRefundReason();
        disabled.setId(4L);
        disabled.setStatus(2);
        when(reasonMapper.selectById(4L)).thenReturn(disabled);
        service.updateRefundReasonStatus(4L, 2);
        verify(reasonMapper, times(1)).updateById(any(DeliveryRefundReason.class));
    }

    @Test
    @DisplayName("非法状态值被拒绝，不会把 3 写进 sys 配置表")
    void refundReasonRejectsUnknownStatus() {
        DeliveryRefundReason reason = new DeliveryRefundReason();
        reason.setId(4L);
        reason.setStatus(1);
        when(reasonMapper.selectById(4L)).thenReturn(reason);

        assertEquals(422, assertThrows(BusinessException.class, () -> service.updateRefundReasonStatus(4L, 3)).getCode());
        verify(reasonMapper, never()).updateById(any(DeliveryRefundReason.class));
    }
}
