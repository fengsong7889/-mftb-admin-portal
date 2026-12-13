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
import com.mftb.admin.dto.DeliveryCatalogDTOs.CategoryQuery;
import com.mftb.admin.dto.DeliveryCatalogDTOs.CategoryRequest;
import com.mftb.admin.dto.DeliveryCatalogDTOs.CategoryVO;
import com.mftb.admin.dto.DeliveryCatalogDTOs.ParamRequest;
import com.mftb.admin.dto.DeliveryCatalogDTOs.ParamVO;
import com.mftb.admin.dto.DeliveryCatalogDTOs.TagRequest;
import com.mftb.admin.dto.DeliveryCatalogDTOs.TagVO;
import com.mftb.admin.service.DeliveryCatalogService;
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

import java.util.List;

/**
 * 外卖到家分类配置接口（商家中台批次2）
 * <p>两棵分类树共用同一个 Service，但权限锚点必须分开：商品平台分类与门店营业品类
 * 由不同的人维护，共用一个端点等于「能看到品类的人也能改平台分类」。
 * scope 在方法里写死并覆盖请求体同名字段，不接受前端指定。
 */
@RestController
@RequestMapping("/api/delivery")
@RequiredArgsConstructor
public class DeliveryCatalogController {

    private final DeliveryCatalogService deliveryCatalogService;

    // ── 商品平台分類（锚点 delivery-product-category）──

    /** 商品平台分类列表 */
    @GetMapping("/product-categories")
    @RequirePermission(menu = "delivery-product-category")
    public Result<List<CategoryVO>> listProductCategories(CategoryQuery query) {
        return Result.success(deliveryCatalogService.listCategories(DeliveryCatalogService.SCOPE_PRODUCT_CATEGORY, query));
    }

    /** 新增商品平台分类 */
    @PostMapping("/product-categories")
    @RequirePermission(menu = "delivery-product-category", action = "create")
    public Result<CategoryVO> createProductCategory(@Valid @RequestBody CategoryRequest request) {
        return Result.success("分類已創建", deliveryCatalogService.createCategory(DeliveryCatalogService.SCOPE_PRODUCT_CATEGORY, request));
    }

    /** 编辑商品平台分类 */
    @PutMapping("/product-categories/{id}")
    @RequirePermission(menu = "delivery-product-category", action = "edit")
    public Result<CategoryVO> updateProductCategory(@PathVariable Long id, @Valid @RequestBody CategoryRequest request) {
        return Result.success("分類已更新", deliveryCatalogService.updateCategory(DeliveryCatalogService.SCOPE_PRODUCT_CATEGORY, id, request));
    }

    /** 删除商品平台分类 */
    @DeleteMapping("/product-categories/{id}")
    @RequirePermission(menu = "delivery-product-category", action = "delete")
    public Result<Void> deleteProductCategory(@PathVariable Long id) {
        deliveryCatalogService.deleteCategory(DeliveryCatalogService.SCOPE_PRODUCT_CATEGORY, id);
        return Result.success();
    }

    // ── 門店營業品類（锚点 delivery-store-category）──

    /** 门店营业品类列表 */
    @GetMapping("/store-categories")
    @RequirePermission(menu = "delivery-store-category")
    public Result<List<CategoryVO>> listStoreCategories(CategoryQuery query) {
        return Result.success(deliveryCatalogService.listCategories(DeliveryCatalogService.SCOPE_STORE_CATEGORY, query));
    }

    /** 新增门店营业品类 */
    @PostMapping("/store-categories")
    @RequirePermission(menu = "delivery-store-category", action = "create")
    public Result<CategoryVO> createStoreCategory(@Valid @RequestBody CategoryRequest request) {
        return Result.success("分類已創建", deliveryCatalogService.createCategory(DeliveryCatalogService.SCOPE_STORE_CATEGORY, request));
    }

    /** 编辑门店营业品类 */
    @PutMapping("/store-categories/{id}")
    @RequirePermission(menu = "delivery-store-category", action = "edit")
    public Result<CategoryVO> updateStoreCategory(@PathVariable Long id, @Valid @RequestBody CategoryRequest request) {
        return Result.success("分類已更新", deliveryCatalogService.updateCategory(DeliveryCatalogService.SCOPE_STORE_CATEGORY, id, request));
    }

    /** 删除门店营业品类 */
    @DeleteMapping("/store-categories/{id}")
    @RequirePermission(menu = "delivery-store-category", action = "delete")
    public Result<Void> deleteStoreCategory(@PathVariable Long id) {
        deliveryCatalogService.deleteCategory(DeliveryCatalogService.SCOPE_STORE_CATEGORY, id);
        return Result.success();
    }

    // ── 商品標籤 / 商品參數（锚点 delivery-product-tag / delivery-product-param）──

    /** 商品标签列表 */
    @GetMapping("/product-tags")
    @RequirePermission(menu = "delivery-product-tag")
    public Result<List<TagVO>> listTags(@RequestParam(required = false) String keyword) {
        return Result.success(deliveryCatalogService.listTags(keyword));
    }

    /** 新增商品标签 */
    @PostMapping("/product-tags")
    @RequirePermission(menu = "delivery-product-tag", action = "create")
    public Result<TagVO> createTag(@Valid @RequestBody TagRequest request) {
        return Result.success("標籤已創建", deliveryCatalogService.createTag(request));
    }

    /** 编辑商品标签 */
    @PutMapping("/product-tags/{id}")
    @RequirePermission(menu = "delivery-product-tag", action = "edit")
    public Result<TagVO> updateTag(@PathVariable Long id, @Valid @RequestBody TagRequest request) {
        return Result.success("標籤已更新", deliveryCatalogService.updateTag(id, request));
    }

    /** 删除商品标签 */
    @DeleteMapping("/product-tags/{id}")
    @RequirePermission(menu = "delivery-product-tag", action = "delete")
    public Result<Void> deleteTag(@PathVariable Long id) {
        deliveryCatalogService.deleteTag(id);
        return Result.success();
    }

    /** 商品参数列表 */
    @GetMapping("/product-params")
    @RequirePermission(menu = "delivery-product-param")
    public Result<List<ParamVO>> listParams(@RequestParam(required = false) String keyword) {
        return Result.success(deliveryCatalogService.listParams(keyword));
    }

    /** 新增商品参数 */
    @PostMapping("/product-params")
    @RequirePermission(menu = "delivery-product-param", action = "create")
    public Result<ParamVO> createParam(@Valid @RequestBody ParamRequest request) {
        return Result.success("參數已創建", deliveryCatalogService.createParam(request));
    }

    /** 编辑商品参数 */
    @PutMapping("/product-params/{id}")
    @RequirePermission(menu = "delivery-product-param", action = "edit")
    public Result<ParamVO> updateParam(@PathVariable Long id, @Valid @RequestBody ParamRequest request) {
        return Result.success("參數已更新", deliveryCatalogService.updateParam(id, request));
    }

    /** 删除商品参数 */
    @DeleteMapping("/product-params/{id}")
    @RequirePermission(menu = "delivery-product-param", action = "delete")
    public Result<Void> deleteParam(@PathVariable Long id) {
        deliveryCatalogService.deleteParam(id);
        return Result.success();
    }
}
