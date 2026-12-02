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
import com.mftb.admin.dto.GroupbuyProductDTOs;
import com.mftb.admin.dto.PageResult;
import com.mftb.admin.service.GroupbuyProductAdminService;
import lombok.RequiredArgsConstructor;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.time.LocalDate;
import java.util.List;

/**
 * 团购商品主数据接口（团购到店「商品管理」菜单真源）。
 * <p>
 * 商品ID由服务端发号（TG+YYYYMMDD+8位），创建/编辑请求不接收编码与集团/品牌归属；
 * 权限沿用 flash-sale-register（商品管理）菜单，商品推广目录（/groupbuy/catalog）读同一张表。
 */
@RestController
@RequestMapping("/api/groupbuy/products")
@RequiredArgsConstructor
public class GroupbuyProductAdminController {

    private final GroupbuyProductAdminService productAdminService;

    /** 启用中的商品类目树（扁平返回，前端按 parentId 建树；最多三级） */
    @GetMapping("/categories")
    @RequirePermission(menu = "flash-sale-register")
    public Result<List<GroupbuyProductDTOs.GroupbuyCategoryVO>> categories() {
        return Result.success(productAdminService.listCategories());
    }

    /** 商品分页列表：品牌/集团/门店/关键词/类目/上架/销售状态/销售日期区间 */
    @GetMapping
    @RequirePermission(menu = "flash-sale-register")
    public Result<PageResult<GroupbuyProductDTOs.ProductVO>> list(
            @RequestParam(required = false) String brand,
            @RequestParam(required = false) String groupCode,
            @RequestParam(required = false) String storeCode,
            @RequestParam(required = false) String keyword,
            @RequestParam(required = false) String categoryCode,
            @RequestParam(required = false) Integer listed,
            @RequestParam(required = false) String saleStatus,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate saleDateFrom,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate saleDateTo,
            @RequestParam(defaultValue = "1") long page,
            @RequestParam(defaultValue = "10") long size) {
        return Result.success(productAdminService.list(brand, groupCode, storeCode, keyword,
                categoryCode, listed, saleStatus, saleDateFrom, saleDateTo, page, size));
    }

    /** 新增商品：服务端发号，前端传 productCode 一律忽略 */
    @PostMapping
    @RequirePermission(menu = "flash-sale-register", action = "create")
    public Result<GroupbuyProductDTOs.ProductVO> create(@RequestBody GroupbuyProductDTOs.ProductRequest request) {
        return Result.success("商品創建成功", productAdminService.create(request));
    }

    /** 编辑商品：productCode 不可变 */
    @PutMapping("/{id}")
    @RequirePermission(menu = "flash-sale-register", action = "edit")
    public Result<GroupbuyProductDTOs.ProductVO> update(@PathVariable Long id,
                                                        @RequestBody GroupbuyProductDTOs.ProductRequest request) {
        return Result.success("商品已更新", productAdminService.update(id, request));
    }

    /** 删除商品（逻辑删除，并清理可售门店绑定） */
    @DeleteMapping("/{id}")
    @RequirePermission(menu = "flash-sale-register", action = "delete")
    public Result<Void> delete(@PathVariable Long id) {
        productAdminService.delete(id);
        return Result.success("商品已刪除", null);
    }

    /** 整批替换可售门店：同批门店必须同属一个集团，集团/品牌快照由服务端反推 */
    @PutMapping("/{id}/stores")
    @RequirePermission(menu = "flash-sale-register", action = "edit")
    public Result<GroupbuyProductDTOs.ProductVO> updateStores(@PathVariable Long id,
                                                              @RequestBody GroupbuyProductDTOs.StoreBindRequest request) {
        return Result.success("可售門店已更新",
                productAdminService.updateStores(id, request == null ? null : request.getStoreIds()));
    }
}
