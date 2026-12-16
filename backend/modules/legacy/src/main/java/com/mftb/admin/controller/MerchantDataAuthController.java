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
import com.mftb.admin.dto.MerchantDataAuthRequest;
import com.mftb.admin.dto.MerchantDataAuthVO;
import com.mftb.admin.dto.MerchantRoleVO;
import com.mftb.admin.service.MerchantDataAuthService;
import com.mftb.admin.service.MerchantRoleService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.Map;

/**
 * 商家数据授权接口（商家角色 → 集团 → 门店）。
 * <p>独立锚点 {@code merchant-data-auth}：与「商家角色管理」「商家授权中心」分开，
 * 只被授了数据授权的人拿不到角色 CRUD 与菜单授权面，反之亦然。
 * <p>商家令牌不可达：{@code MerchantPathGuard} 的路径白名单不含本前缀。
 */
@RestController
@RequestMapping("/api/merchant-data-authorizations")
@RequiredArgsConstructor
public class MerchantDataAuthController {

    private final MerchantDataAuthService merchantDataAuthService;
    private final MerchantRoleService merchantRoleService;

    /** 商家角色数据授权列表（含员工人数、最后更新人与最后更新时间） */
    @GetMapping
    @RequirePermission(menu = "merchant-data-auth")
    public Result<List<MerchantDataAuthVO>> list() {
        return Result.success(merchantDataAuthService.list());
    }

    /** 商家角色下拉（启用中的集團側角色） */
    @GetMapping("/roles")
    @RequirePermission(menu = "merchant-data-auth")
    public Result<List<MerchantRoleVO>> roleOptions() {
        return Result.success(merchantRoleService.options());
    }

    /** 集团下拉选项 */
    @GetMapping("/groups")
    @RequirePermission(menu = "merchant-data-auth")
    public Result<List<Map<String, Object>>> groupOptions() {
        return Result.success(merchantDataAuthService.groupOptions());
    }

    /** 门店下拉选项（只返回该集团下的门店） */
    @GetMapping("/store-options")
    @RequirePermission(menu = "merchant-data-auth")
    public Result<List<Map<String, Object>>> storeOptions(@RequestParam String groupCode) {
        return Result.success(merchantDataAuthService.storeOptions(groupCode));
    }

    /** 读取某商家角色当前的数据授权 */
    @GetMapping("/{roleId}")
    @RequirePermission(menu = "merchant-data-auth")
    public Result<MerchantDataAuthVO> get(@PathVariable Long roleId) {
        return Result.success(merchantDataAuthService.get(roleId));
    }

    /** 保存某商家角色的数据授权（整集合替换） */
    @PutMapping("/{roleId}")
    @RequirePermission(menu = "merchant-data-auth", action = "edit")
    public Result<MerchantDataAuthVO> save(@PathVariable Long roleId,
                                           @Valid @RequestBody MerchantDataAuthRequest request) {
        return Result.success("商家數據授權已保存", merchantDataAuthService.save(roleId, request));
    }
}
