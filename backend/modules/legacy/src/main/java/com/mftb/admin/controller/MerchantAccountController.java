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
import com.mftb.admin.dto.MerchantAccountDTOs.AccountQuery;
import com.mftb.admin.dto.MerchantAccountDTOs.AccountRequest;
import com.mftb.admin.dto.MerchantAccountDTOs.AccountVO;
import com.mftb.admin.dto.PageResult;
import com.mftb.admin.service.MerchantAccountService;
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

/**
 * 商家員工帳號管理（平台运营侧维护商家账号）。
 * <p>锚点 {@code merchant-employee-account} 是商家中台下的独立菜单——它从集团列表行操作里拆出来了，
 * 因为「按集团逐行进入」与「全量检索某个员工账号」是两种使用方式，后者只有独立菜单能承载。
 */
@RestController
@RequestMapping("/api/merchant-accounts")
@RequiredArgsConstructor
public class MerchantAccountController {

    private final MerchantAccountService merchantAccountService;

    /** 分页查询 */
    @GetMapping
    @RequirePermission(menu = "merchant-employee-account")
    public Result<PageResult<AccountVO>> list(AccountQuery query) {
        return Result.success(merchantAccountService.list(query));
    }

    /** 創建帳號 */
    @PostMapping
    @RequirePermission(menu = "merchant-employee-account", action = "create")
    public Result<AccountVO> create(@RequestBody AccountRequest request) {
        return Result.success("帳號創建成功", merchantAccountService.create(request));
    }

    /** 编辑账号（口令留空表示不改） */
    @PutMapping("/{id}")
    @RequirePermission(menu = "merchant-employee-account", action = "edit")
    public Result<AccountVO> update(@PathVariable Long id, @RequestBody AccountRequest request) {
        return Result.success("帳號信息已更新", merchantAccountService.update(id, request));
    }

    /** 凍結登錄 / 啟用（源系统行操作「凍結登錄」） */
    @PutMapping("/{id}/status")
    @RequirePermission(menu = "merchant-employee-account", action = "disable")
    public Result<AccountVO> updateStatus(@PathVariable Long id, @RequestParam Integer status) {
        return Result.success(status != null && status == 2 ? "帳號已凍結登錄" : "帳號已啟用",
                merchantAccountService.setStatus(id, status));
    }

    /** 重置口令（运营代改，不回显旧口令） */
    @PutMapping("/{id}/password")
    @RequirePermission(menu = "merchant-employee-account", action = "edit")
    public Result<Void> resetPassword(@PathVariable Long id, @RequestBody java.util.Map<String, String> body) {
        merchantAccountService.resetPassword(id, body == null ? null : body.get("password"));
        return Result.success("口令已重置", null);
    }

    /** 删除账号 */
    @DeleteMapping("/{id}")
    @RequirePermission(menu = "merchant-employee-account", action = "delete")
    public Result<Void> delete(@PathVariable Long id) {
        merchantAccountService.delete(id);
        return Result.success("帳號已刪除", null);
    }
}
