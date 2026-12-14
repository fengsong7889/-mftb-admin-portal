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
import com.mftb.admin.dto.MerchantRoleGrantDTO;
import com.mftb.admin.dto.MerchantRoleRequest;
import com.mftb.admin.dto.MerchantRoleVO;
import com.mftb.admin.service.MerchantRoleService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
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
 * 集團權限（運營主管）接口（商家中台 · 復用 sys_role，作用域 role_scope=2）
 * <p>本入口只管集團側角色的基础信息与商家中台侧授权；跨系统授权、数据范围、
 * 自助申请开关等治理项仍归权限管理系统，接口层不提供写入口。
 */
@RestController
@RequestMapping("/api/merchant-roles")
@RequiredArgsConstructor
public class MerchantRoleController {

    private final MerchantRoleService merchantRoleService;

    /** 按角色名称查询集團側角色列表（商家角色管理页） */
    @GetMapping
    @RequirePermission(menu = "merchant-role-manage")
    public Result<List<MerchantRoleVO>> list(@RequestParam(required = false) String keyword) {
        return Result.success(merchantRoleService.list(keyword));
    }

    /** 查询角色明细（含默认授权） */
    @GetMapping("/{id}")
    @RequirePermission(menu = "merchant-role-manage")
    public Result<MerchantRoleVO> get(@PathVariable Long id) {
        return Result.success(merchantRoleService.get(id));
    }

    /** 新增角色 */
    @PostMapping
    @RequirePermission(menu = "merchant-role-manage", action = "create")
    public Result<MerchantRoleVO> create(@Valid @RequestBody MerchantRoleRequest request) {
        return Result.success("角色創建成功", merchantRoleService.create(request));
    }

    /** 编辑角色基本信息（不含授权；授权走 /{id}/grants） */
    @PutMapping("/{id}")
    @RequirePermission(menu = "merchant-role-manage", action = "edit")
    public Result<MerchantRoleVO> update(@PathVariable Long id, @Valid @RequestBody MerchantRoleRequest request) {
        return Result.success("角色信息已更新", merchantRoleService.update(id, request));
    }

    /** 停用/启用（源系统行操作「停用」）；仅挂本菜单锚点，不借道 role-management 反向放权 */
    @PutMapping("/{id}/status")
    @RequirePermission(menu = "merchant-role-manage", action = "disable")
    public Result<MerchantRoleVO> updateStatus(@PathVariable Long id, @RequestParam Integer status) {
        return Result.success(status != null && status == 0 ? "角色已停用" : "角色已啓用",
                merchantRoleService.updateStatus(id, status));
    }

    // ---------------- 商家授权中心（独立锚点） ----------------

    /**
     * 角色下拉（授权中心用）。
     * <p>不复用 /merchant-roles：那个端点锚在商家角色管理上，只被授了授权中心的人拿不到它，
     * 两个页面各自有锚点才不会互相越权。
     */
    @GetMapping("/options")
    @RequirePermission(menu = "merchant-auth-center")
    public Result<List<MerchantRoleVO>> options() {
        return Result.success(merchantRoleService.options());
    }

    /** 读某个角色的现有授权（授权中心回显） */
    @GetMapping("/{id}/grants")
    @RequirePermission(menu = "merchant-auth-center")
    public Result<MerchantRoleVO> getGrants(@PathVariable Long id) {
        return Result.success(merchantRoleService.get(id));
    }

    /** 保存某个角色的菜单授权 */
    @PutMapping("/{id}/grants")
    @RequirePermission(menu = "merchant-auth-center", action = "edit")
    public Result<MerchantRoleVO> saveGrants(@PathVariable Long id,
                                             @RequestBody List<MerchantRoleGrantDTO> grants) {
        return Result.success("授权已保存", merchantRoleService.saveGrants(id, grants));
    }
}
