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
import com.mftb.admin.dto.BrandQuery;
import com.mftb.admin.dto.BrandRequest;
import com.mftb.admin.dto.BrandVO;
import com.mftb.admin.dto.PageResult;
import com.mftb.admin.service.BrandService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * 集团门店品牌库接口（商家中台 · 商戶集團管理）
 */
@RestController
@RequestMapping("/api/brands")
@RequiredArgsConstructor
public class BrandController {

    private final BrandService brandService;

    /** 分页查询品牌（品牌名称/英文名/码值、状态） */
    @GetMapping
    @RequirePermission(menu = "brand-list")
    public Result<PageResult<BrandVO>> list(BrandQuery query) {
        return Result.success(brandService.list(query));
    }

    /** 新增品牌 */
    @PostMapping
    @RequirePermission(menu = "brand-list", action = "create")
    public Result<BrandVO> create(@Valid @RequestBody BrandRequest request) {
        return Result.success("品牌創建成功", brandService.create(request));
    }

    /** 编辑品牌（品牌码值不可修改） */
    @PutMapping("/{id}")
    @RequirePermission(menu = "brand-list", action = "edit")
    public Result<BrandVO> update(@PathVariable Long id, @Valid @RequestBody BrandRequest request) {
        return Result.success("品牌信息已更新", brandService.update(id, request));
    }

    /** 删除品牌（存在关联门店时禁止删除） */
    @DeleteMapping("/{id}")
    @RequirePermission(menu = "brand-list", action = "delete")
    public Result<Void> delete(@PathVariable Long id) {
        brandService.delete(id);
        return Result.success("品牌已刪除", null);
    }
}
