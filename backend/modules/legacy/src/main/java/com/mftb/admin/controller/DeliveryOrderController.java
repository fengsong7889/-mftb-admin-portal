/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.controller;

import com.mftb.admin.annotation.RequirePermission;
import com.mftb.admin.common.Result;
import com.mftb.admin.dto.DeliveryOrderDTOs.OrderQuery;
import com.mftb.admin.dto.DeliveryOrderDTOs.OrderVO;
import com.mftb.admin.dto.DeliveryOrderDTOs.RefundQuery;
import com.mftb.admin.dto.DeliveryOrderDTOs.RefundReasonRequest;
import com.mftb.admin.dto.DeliveryOrderDTOs.RefundReasonVO;
import com.mftb.admin.dto.DeliveryOrderDTOs.RefundVO;
import com.mftb.admin.dto.PageResult;
import com.mftb.admin.service.DeliveryOrderService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

/**
 * 外卖到家订单接口（商家中台批次2）
 * <p>订单与退款单只提供读接口（台账口径）；退款理由是配置项，另有 CRUD。
 */
@RestController
@RequestMapping("/api/delivery")
@RequiredArgsConstructor
public class DeliveryOrderController {

    private final DeliveryOrderService deliveryOrderService;

    /** 订单分页列表 */
    @GetMapping("/orders")
    @RequirePermission(menu = "delivery-order-list")
    public Result<PageResult<OrderVO>> listOrders(OrderQuery query) {
        return Result.success(deliveryOrderService.listOrders(query));
    }

    /** 订单详情 */
    @GetMapping("/orders/{id}")
    @RequirePermission(menu = "delivery-order-list")
    public Result<OrderVO> getOrder(@PathVariable Long id) {
        return Result.success(deliveryOrderService.getOrder(id));
    }

    /** 退款单分页列表 */
    @GetMapping("/refunds")
    @RequirePermission(menu = "delivery-refund-order")
    public Result<PageResult<RefundVO>> listRefunds(RefundQuery query) {
        return Result.success(deliveryOrderService.listRefunds(query));
    }

    /** 退款单详情（含处理经过） */
    @GetMapping("/refunds/{id}")
    @RequirePermission(menu = "delivery-refund-order")
    public Result<RefundVO> getRefund(@PathVariable Long id) {
        return Result.success(deliveryOrderService.getRefund(id));
    }

    /** 退款理由列表 */
    @GetMapping("/refund-reasons")
    @RequirePermission(menu = "delivery-refund-reason")
    public Result<List<RefundReasonVO>> listReasons(@RequestParam(required = false) String keyword) {
        return Result.success(deliveryOrderService.listRefundReasons(keyword));
    }

    /** 新增退款理由 */
    @PostMapping("/refund-reasons")
    @RequirePermission(menu = "delivery-refund-reason", action = "create")
    public Result<RefundReasonVO> createReason(@Valid @RequestBody RefundReasonRequest request) {
        return Result.success("退款理由已創建", deliveryOrderService.createRefundReason(request));
    }

    /** 编辑退款理由 */
    @PutMapping("/refund-reasons/{id}")
    @RequirePermission(menu = "delivery-refund-reason", action = "edit")
    public Result<RefundReasonVO> updateReason(@PathVariable Long id, @Valid @RequestBody RefundReasonRequest request) {
        return Result.success("退款理由已更新", deliveryOrderService.updateRefundReason(id, request));
    }

    /** 启用/停用退款理由：1=啟用 2=停用 */
    @PutMapping("/refund-reasons/{id}/status")
    @RequirePermission(menu = "delivery-refund-reason", action = "disable")
    public Result<RefundReasonVO> updateReasonStatus(@PathVariable Long id, @RequestParam Integer status) {
        return Result.success(status != null && status == 2 ? "退款理由已停用" : "退款理由已啟用",
                deliveryOrderService.updateRefundReasonStatus(id, status));
    }

    /** 删除退款理由 */
    @DeleteMapping("/refund-reasons/{id}")
    @RequirePermission(menu = "delivery-refund-reason", action = "delete")
    public Result<Void> deleteReason(@PathVariable Long id) {
        deliveryOrderService.deleteRefundReason(id);
        return Result.success();
    }
}
