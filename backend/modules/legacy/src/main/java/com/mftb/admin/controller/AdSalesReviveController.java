package com.mftb.admin.controller;

import com.mftb.admin.annotation.RequirePermission;
import com.mftb.admin.common.Result;
import com.mftb.admin.dto.AdOrderVO;
import com.mftb.admin.dto.AdReviveInventoryVO;
import com.mftb.admin.dto.AdReviveOrderRequest;
import com.mftb.admin.service.AdSalesReviveService;
import com.mftb.admin.security.StoreScopeGuard;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * 盘活复苏广告销售接口（库存查询 + 加购锁 + 下单）
 */
@RestController
@RequestMapping("/api/ad/sales/revive")
@RequiredArgsConstructor
public class AdSalesReviveController {

    private final AdSalesReviveService salesService;
    private final StoreScopeGuard storeScopeGuard;

    /** 查询可购买格子（商圈 x 日期；storeCode/groupCode 用于屏蔽商家拦截） */
    @GetMapping("/inventory")
    @RequirePermission(menu = "ad-sales", anyOf = "promotion-sales-config")
    public Result<AdReviveInventoryVO> inventory(@RequestParam Long algoId,
                                                 @RequestParam(required = false) String storeCode,
                                                 @RequestParam(required = false) String groupCode,
                                                 @RequestParam(required = false) Integer channel,
                                                 @RequestParam(required = false) Long pricingId) {
        // 门店与集团归属在入口重验：商家会话只允许关联门店，平台会话按数据授权收敛
        storeScopeGuard.assertStoreAllowed(storeCode);
        storeScopeGuard.assertGroupAllowed(groupCode);
        return Result.success(salesService.inventory(algoId, storeCode, groupCode, channel, pricingId));
    }

    /** 加购锁定格子 60 秒（占用库存额度，到期自动释放） */
    @PostMapping("/lock")
    @RequirePermission(menu = "ad-sales", action = "create", anyOf = "promotion-sales-config")
    public Result<Void> lockCells(@Valid @RequestBody AdReviveOrderRequest request) {
        storeScopeGuard.assertStoreAllowed(request.getStoreCode());
        storeScopeGuard.assertGroupAllowed(request.getGroupCode());
        salesService.lockCells(request);
        return Result.success();
    }

    /** 释放加购锁（移除购物车/取消时调用） */
    @PostMapping("/unlock")
    @RequirePermission(menu = "ad-sales", action = "create", anyOf = "promotion-sales-config")
    public Result<Void> unlockCells(@Valid @RequestBody AdReviveOrderRequest request) {
        storeScopeGuard.assertStoreAllowed(request.getStoreCode());
        storeScopeGuard.assertGroupAllowed(request.getGroupCode());
        salesService.unlockCells(request);
        return Result.success();
    }

    /** 提交订单并从推广金账户扣款（支持赠送天数抵扣） */
    @PostMapping("/order")
    @RequirePermission(menu = "ad-sales", action = "create", anyOf = "promotion-sales-config")
    public Result<AdOrderVO> placeOrder(@Valid @RequestBody AdReviveOrderRequest request) {
        // 下单是资金链路：门店与集团归属必须在入口重验，不采信前端传入值
        storeScopeGuard.assertStoreAllowed(request.getStoreCode());
        storeScopeGuard.assertGroupAllowed(request.getGroupCode());
        return Result.success("下單成功", salesService.placeOrder(request));
    }
}
