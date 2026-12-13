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
import com.mftb.admin.dto.MerchantSettlementFollowRequest;
import com.mftb.admin.dto.MerchantSettlementVO;
import com.mftb.admin.dto.PageResult;
import com.mftb.admin.service.MerchantSettlementService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * 商家入駐接口（商家中台 · 商戶集團管理）
 * <p>数据由门店派生：只返回 settle_status=1 的门店。
 */
@RestController
@RequestMapping("/api/merchant-settlements")
@RequiredArgsConstructor
public class MerchantSettlementController {

    private final MerchantSettlementService merchantSettlementService;

    /** 分页查询已入驻门店（店鋪名稱、聯繫人） */
    @GetMapping
    @RequirePermission(menu = "merchant-settle-list")
    public Result<PageResult<MerchantSettlementVO>> list(@RequestParam(required = false) String keyword,
                                                         @RequestParam(required = false) String contact,
                                                         @RequestParam(defaultValue = "1") long page,
                                                         @RequestParam(defaultValue = "10") long size) {
        return Result.success(merchantSettlementService.listSettled(keyword, contact, page, size));
    }

    /** 跟進：写入备注、操作人与时间 */
    @PostMapping("/{storeId}/follow")
    @RequirePermission(menu = "merchant-settle-list", action = "follow")
    public Result<MerchantSettlementVO> follow(@PathVariable Long storeId,
                                               @Valid @RequestBody MerchantSettlementFollowRequest request) {
        return Result.success("跟進已記錄", merchantSettlementService.follow(storeId, request.getRemark()));
    }
}
