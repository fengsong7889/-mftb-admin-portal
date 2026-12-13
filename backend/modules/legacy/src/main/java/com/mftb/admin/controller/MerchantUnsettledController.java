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
import com.mftb.admin.dto.MerchantSettlementVO;
import com.mftb.admin.dto.PageResult;
import com.mftb.admin.service.MerchantSettlementService;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * 未入駐商家接口（商家中台 · 商戶集團管理）
 * <p>数据由门店派生：只返回 settle_status=2 的门店。
 */
@RestController
@RequestMapping("/api/merchant-unsettled")
@RequiredArgsConstructor
public class MerchantUnsettledController {

    private final MerchantSettlementService merchantSettlementService;

    /** 分页查询未入驻门店（所屬集團名稱、門店名稱、門店ID） */
    @GetMapping
    @RequirePermission(menu = "merchant-unsettled-list")
    public Result<PageResult<MerchantSettlementVO>> list(@RequestParam(required = false) String groupKeyword,
                                                         @RequestParam(required = false) String keyword,
                                                         @RequestParam(defaultValue = "1") long page,
                                                         @RequestParam(defaultValue = "10") long size) {
        return Result.success(merchantSettlementService.listUnsettled(groupKeyword, keyword, page, size));
    }

    /** 标记已入驻（源系统未提供该入口，但状态需要能闭环流转） */
    @PostMapping("/{storeId}/settle")
    @RequirePermission(menu = "merchant-unsettled-list", action = "edit")
    public Result<MerchantSettlementVO> settle(@PathVariable Long storeId) {
        return Result.success("已標記為已入駐", merchantSettlementService.settle(storeId));
    }

    /** 删除未入驻门店（已入驻门店禁止在本页删除） */
    @DeleteMapping("/{storeId}")
    @RequirePermission(menu = "merchant-unsettled-list", action = "delete")
    public Result<Void> delete(@PathVariable Long storeId) {
        merchantSettlementService.deleteUnsettled(storeId);
        return Result.success("未入駐商家已刪除", null);
    }
}
