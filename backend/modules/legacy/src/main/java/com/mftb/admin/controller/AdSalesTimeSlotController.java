/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.controller;

import com.mftb.admin.annotation.RequirePermission;
import com.mftb.admin.common.Result;
import com.mftb.admin.dto.AdOrderVO;
import com.mftb.admin.dto.AdTimeSlotOrderRequest;
import com.mftb.admin.service.AdSalesTimeSlotService;
import com.mftb.admin.security.StoreScopeGuard;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

/**
 * 時段推薦廣告銷售接口（下單扣款）
 */
@RestController
@RequestMapping("/api/ad/sales/timeslot")
@RequiredArgsConstructor
public class AdSalesTimeSlotController {

    private final AdSalesTimeSlotService salesService;
    private final StoreScopeGuard storeScopeGuard;

    /** 提交訂單並從推廣金賬戶扣款 */
    @PostMapping("/order")
    @RequirePermission(menu = "ad-sales", action = "create", anyOf = "promotion-sales-config")
    public Result<AdOrderVO> placeOrder(@Valid @RequestBody AdTimeSlotOrderRequest request) {
        // 下单是资金链路：门店与集团归属必须在入口重验，不采信前端传入值
        storeScopeGuard.assertStoreAllowed(request.getStoreCode());
        storeScopeGuard.assertGroupAllowed(request.getGroupCode());
        return Result.success("下單成功", salesService.placeOrder(request));
    }

    /** 查詢預售窗口內已購買的格子集合（「YYYY-MM-DD|slotKey」，選購頁加購物車前置攔截用） */
    @GetMapping("/purchased-cells")
    @RequirePermission(menu = "ad-sales", anyOf = "promotion-sales-config")
    public Result<List<String>> purchasedCells(@RequestParam Long pricingId, @RequestParam String groupCode) {
        // 本接口只带集团维度，按集团归属校验；门店级归属由下单接口强制
        storeScopeGuard.assertGroupAllowed(groupCode);
        return Result.success(salesService.purchasedCells(pricingId, groupCode));
    }
}
