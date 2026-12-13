/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service;

import com.mftb.admin.dto.DeliveryOrderDTOs.OrderQuery;
import com.mftb.admin.dto.DeliveryOrderDTOs.OrderVO;
import com.mftb.admin.dto.DeliveryOrderDTOs.RefundQuery;
import com.mftb.admin.dto.DeliveryOrderDTOs.RefundReasonRequest;
import com.mftb.admin.dto.DeliveryOrderDTOs.RefundReasonVO;
import com.mftb.admin.dto.DeliveryOrderDTOs.RefundVO;
import com.mftb.admin.dto.PageResult;

import java.util.List;

/**
 * 外卖到家订单服务（訂單列表 / 退款訂單 只读台账 + 退款理由配置）
 * <p>台账侧不提供状态写方法：订单与退款的状态流转属于商家端与客服域，
 * 在后台开写入口等于允许运营改历史事实。
 */
public interface DeliveryOrderService {

    /** 分页查询订单 */
    PageResult<OrderVO> listOrders(OrderQuery query);

    /** 订单详情 */
    OrderVO getOrder(Long id);

    /** 按订单编号查详情（列表页跳转用） */
    OrderVO getByOrderNo(String orderNo);

    /** 分页查询退款单 */
    PageResult<RefundVO> listRefunds(RefundQuery query);

    /** 退款单详情（含处理经过） */
    RefundVO getRefund(Long id);

    /** 退款理由列表（按排序编号） */
    List<RefundReasonVO> listRefundReasons(String keyword);

    RefundReasonVO createRefundReason(RefundReasonRequest request);

    RefundReasonVO updateRefundReason(Long id, RefundReasonRequest request);

    /** 启用/停用：1=启用 2=停用 */
    RefundReasonVO updateRefundReasonStatus(Long id, Integer status);

    void deleteRefundReason(Long id);
}
