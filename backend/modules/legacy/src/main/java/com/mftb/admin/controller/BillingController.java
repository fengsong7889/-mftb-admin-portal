/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属专有软件组成部分，完整许可见仓库根目录 LICENSE。
 */
package com.mftb.admin.controller;

import com.mftb.admin.annotation.RequirePermission;
import com.mftb.admin.common.Result;
import com.mftb.admin.dto.BillingTypes.*;
import com.mftb.admin.entity.SysUser;
import com.mftb.admin.security.MerchantPrincipal;
import com.mftb.admin.service.BillingContextService;
import com.mftb.admin.service.BillingMetadataService;
import com.mftb.admin.service.support.BillingException;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.bind.annotation.*;

/** 全局配置使用独立 platform 权限；运行时元数据仅要求真实认证主体。 */
@RestController
@RequestMapping("/api/billing")
@RequiredArgsConstructor
public class BillingController {
    private final BillingMetadataService metadata;
    private final BillingContextService context;
    @GetMapping("/metadata")
    public Result<Metadata> metadata() { authenticated(); return Result.success(metadata.metadata()); }
    @GetMapping("/context")
    public Result<Context> context(@RequestParam String territoryCode,@RequestParam(required=false) String groupCode,@RequestParam(required=false) String brand) {
        authenticated(); return Result.success(context.resolve(territoryCode,groupCode,brand));
    }
    @PostMapping("/currencies")
    @RequirePermission(menu="billing-territory-config",action="edit")
    public Result<Void> addCurrency(@Valid @RequestBody CurrencyEdit input) { metadata.saveCurrency(input,true); return Result.success(); }
    @PutMapping("/currencies/{code}")
    @RequirePermission(menu="billing-territory-config",action="edit")
    public Result<Void> updateCurrency(@PathVariable String code,@Valid @RequestBody CurrencyEdit input) {
        sameCode(code,input.currencyCode()); metadata.saveCurrency(input,false); return Result.success();
    }
    @PostMapping("/territories")
    @RequirePermission(menu="billing-territory-config",action="edit")
    public Result<Void> addTerritory(@Valid @RequestBody TerritoryEdit input) { metadata.saveTerritory(input,true); return Result.success(); }
    @PutMapping("/territories/{code}")
    @RequirePermission(menu="billing-territory-config",action="edit")
    public Result<Void> updateTerritory(@PathVariable String code,@Valid @RequestBody TerritoryEdit input) {
        sameCode(code,input.territoryCode()); metadata.saveTerritory(input,false); return Result.success();
    }
    @PutMapping("/default-territory")
    @RequirePermission(menu="billing-territory-config",action="edit")
    public Result<Void> updateDefault(@Valid @RequestBody DefaultEdit input) { metadata.saveDefault(input); return Result.success(); }
    @GetMapping("/groups/{groupCode}/markets")
    @RequirePermission(menu="merchant-group-list")
    public Result<GroupView> group(@PathVariable String groupCode) { return Result.success(context.group(groupCode)); }
    @PutMapping("/groups/{groupCode}/markets")
    @RequirePermission(menu="merchant-group-list",action="edit")
    public Result<Void> updateGroup(@PathVariable String groupCode,@Valid @RequestBody GroupEdit input) { context.saveGroup(groupCode,input); return Result.success(); }
    private static void authenticated() {
        var auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth==null || !auth.isAuthenticated() || !(auth.getDetails() instanceof SysUser || auth.getDetails() instanceof MerchantPrincipal))
            throw new BillingException(401,"AUTHENTICATION_REQUIRED","請先登入");
    }
    private static void sameCode(String path,String body) {
        if (!path.equals(body)) throw BillingMetadataService.invalid("CODE_IMMUTABLE","路徑與請求代碼不一致");
    }
}
