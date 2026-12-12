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
import com.mftb.admin.dto.MerchantContractQuery;
import com.mftb.admin.dto.MerchantContractRequest;
import com.mftb.admin.dto.MerchantContractStatsVO;
import com.mftb.admin.dto.MerchantContractVO;
import com.mftb.admin.dto.PageResult;
import com.mftb.admin.service.MerchantContractService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * 商家合同台账接口（商家中台 · 商戶集團管理）
 */
@RestController
@RequestMapping("/api/merchant-contracts")
@RequiredArgsConstructor
public class MerchantContractController {

    private final MerchantContractService merchantContractService;

    /** 分页查询合同（合同编号/集团名称/门店名称、状态） */
    @GetMapping
    @RequirePermission(menu = "contract-list")
    public Result<PageResult<MerchantContractVO>> list(MerchantContractQuery query) {
        return Result.success(merchantContractService.list(query));
    }

    /** 合同统计（口径跟随关键字条件，供列表页统计卡片使用） */
    @GetMapping("/stats")
    @RequirePermission(menu = "contract-list")
    public Result<MerchantContractStatsVO> stats(MerchantContractQuery query) {
        return Result.success(merchantContractService.stats(query));
    }

    /** 查询合同详情（含历史活动与审核记录） */
    @GetMapping("/{id}")
    @RequirePermission(menu = "contract-list")
    public Result<MerchantContractVO> get(@PathVariable Long id) {
        return Result.success(merchantContractService.get(id));
    }

    /** 新增合同 */
    @PostMapping
    @RequirePermission(menu = "contract-list", action = "create")
    public Result<MerchantContractVO> create(@Valid @RequestBody MerchantContractRequest request) {
        return Result.success("合同創建成功", merchantContractService.create(request));
    }

    /** 终止合同（仅生效中可终止） */
    @PostMapping("/{id}/terminate")
    @RequirePermission(menu = "contract-list", action = "terminate")
    public Result<MerchantContractVO> terminate(@PathVariable Long id) {
        return Result.success("合同已終止", merchantContractService.terminate(id));
    }
}
