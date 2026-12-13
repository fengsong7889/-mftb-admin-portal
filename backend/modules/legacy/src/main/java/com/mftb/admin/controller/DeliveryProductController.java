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
import com.mftb.admin.dto.DeliveryProductDTOs.ProductQuery;
import com.mftb.admin.dto.DeliveryProductDTOs.ProductRequest;
import com.mftb.admin.dto.DeliveryProductDTOs.ProductVO;
import com.mftb.admin.dto.PageResult;
import com.mftb.admin.service.DeliveryProductService;
import jakarta.validation.Valid;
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
 * 外卖到家商品接口（商家中台批次2 · 商品列表菜单）
 */
@RestController
@RequestMapping("/api/delivery/products")
@RequiredArgsConstructor
public class DeliveryProductController {

    private final DeliveryProductService deliveryProductService;

    /** 分页查询商品 */
    @GetMapping
    @RequirePermission(menu = "delivery-product-list")
    public Result<PageResult<ProductVO>> list(ProductQuery query) {
        return Result.success(deliveryProductService.list(query));
    }

    /** 商品详情 */
    @GetMapping("/{id}")
    @RequirePermission(menu = "delivery-product-list")
    public Result<ProductVO> get(@PathVariable Long id) {
        return Result.success(deliveryProductService.get(id));
    }

    /** 新增商品 */
    @PostMapping
    @RequirePermission(menu = "delivery-product-list", action = "create")
    public Result<ProductVO> create(@Valid @RequestBody ProductRequest request) {
        return Result.success("商品已創建", deliveryProductService.create(request));
    }

    /** 编辑商品 */
    @PutMapping("/{id}")
    @RequirePermission(menu = "delivery-product-list", action = "edit")
    public Result<ProductVO> update(@PathVariable Long id, @Valid @RequestBody ProductRequest request) {
        return Result.success("商品已更新", deliveryProductService.update(id, request));
    }

    /** 上架/下架：1=上架 2=下架 */
    @PutMapping("/{id}/shelf")
    @RequirePermission(menu = "delivery-product-list", action = "shelf")
    public Result<ProductVO> shelf(@PathVariable Long id, @RequestParam Integer shelfStatus) {
        return Result.success(shelfStatus != null && shelfStatus == 2 ? "商品已下架" : "商品已上架",
                deliveryProductService.updateShelf(id, shelfStatus));
    }

    /** 审核：2=通過 3=駁回 */
    @PutMapping("/{id}/audit")
    @RequirePermission(menu = "delivery-product-list", action = "audit")
    public Result<ProductVO> audit(@PathVariable Long id, @RequestParam Integer auditStatus) {
        return Result.success(auditStatus != null && auditStatus == 3 ? "商品已駁回" : "商品已審核通過",
                deliveryProductService.audit(id, auditStatus));
    }

    /** 删除商品 */
    @DeleteMapping("/{id}")
    @RequirePermission(menu = "delivery-product-list", action = "delete")
    public Result<Void> delete(@PathVariable Long id) {
        deliveryProductService.delete(id);
        return Result.success();
    }
}
