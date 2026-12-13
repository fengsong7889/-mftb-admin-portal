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
import com.mftb.admin.dto.GroupbuyCatalogDTOs.CategoryNode;
import com.mftb.admin.dto.GroupbuyCatalogDTOs.CategoryRequest;
import com.mftb.admin.dto.GroupbuyCatalogDTOs.PointsTemplateRequest;
import com.mftb.admin.dto.GroupbuyCatalogDTOs.PointsTemplateVO;
import com.mftb.admin.dto.GroupbuyCatalogDTOs.ProductRow;
import com.mftb.admin.dto.GroupbuyCatalogDTOs.TagRequest;
import com.mftb.admin.dto.GroupbuyCatalogDTOs.TagVO;
import com.mftb.admin.dto.GroupbuyProductDTOs.ProductRequest;
import com.mftb.admin.dto.PageResult;
import com.mftb.admin.service.GroupbuyProductService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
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
 * 團購到店「商品管理域」接口：商品列表 / 商品分類 / 商品標籤 / 積分抵扣模板
 * <p>路径挂在 /api/groupbuy/manage 下，与廣告推薦系統的 /api/groupbuy/products（锚 flash-sale-register）
 * 分开：同一张商品表、两套权限锚点。合用一个入口会让团购运营改价时顺带拿到秒殺报名的读写权。
 */
@RestController
@RequestMapping("/api/groupbuy/manage")
@RequiredArgsConstructor
public class GroupbuyProductManageController {

    private final GroupbuyProductService groupbuyProductService;

    @GetMapping("/products")
    @RequirePermission(menu = "groupbuy-product-list")
    public Result<PageResult<ProductRow>> list(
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
        return Result.success(groupbuyProductService.listProducts(brand, groupCode, storeCode, keyword,
                categoryCode, listed, saleStatus, saleDateFrom, saleDateTo, page, size));
    }

    /** 编辑回显（与列表同锚点，不另开菜单） */
    @GetMapping("/products/{id}")
    @RequirePermission(menu = "groupbuy-product-list")
    public Result<ProductRow> getProduct(@PathVariable Long id) {
        return Result.success(groupbuyProductService.getProduct(id));
    }

    @PostMapping("/products")
    @RequirePermission(menu = "groupbuy-product-list", action = "create")
    public Result<ProductRow> createProduct(@Valid @RequestBody ProductRequest request) {
        return Result.success(groupbuyProductService.createProduct(request));
    }

    @PutMapping("/products/{id}")
    @RequirePermission(menu = "groupbuy-product-list", action = "edit")
    public Result<ProductRow> updateProduct(@PathVariable Long id, @Valid @RequestBody ProductRequest request) {
        return Result.success(groupbuyProductService.updateProduct(id, request));
    }

    /** 上架/下架：只动上下架位，不要求前端回传整份商品体 */
    @PatchMapping("/products/{id}/listed")
    @RequirePermission(menu = "groupbuy-product-list", action = "shelf")
    public Result<ProductRow> setListed(@PathVariable Long id, @RequestParam Integer enabled) {
        return Result.success(groupbuyProductService.setListed(id, enabled));
    }

    /** 複製：重发商品ID 且默认下架 */
    @PostMapping("/products/{id}/copy")
    @RequirePermission(menu = "groupbuy-product-list", action = "create")
    public Result<ProductRow> copyProduct(@PathVariable Long id) {
        return Result.success(groupbuyProductService.copyProduct(id));
    }

    @DeleteMapping("/products/{id}")
    @RequirePermission(menu = "groupbuy-product-list", action = "delete")
    public Result<Void> deleteProduct(@PathVariable Long id) {
        groupbuyProductService.deleteProduct(id);
        return Result.success();
    }

    /** 可售门店整批替换（集团/品牌快照由门店主数据反推，不接受前端传值） */
    @PutMapping("/products/{id}/stores")
    @RequirePermission(menu = "groupbuy-product-list", action = "edit")
    public Result<ProductRow> bindStores(@PathVariable Long id, @RequestBody List<Long> storeIds) {
        return Result.success(groupbuyProductService.bindStores(id, storeIds));
    }

    /** 商品分类树；includeDisabled=false 时只返回启用中的（下拉选择用） */
    @GetMapping("/categories")
    @RequirePermission(menu = "groupbuy-product-category")
    public Result<List<CategoryNode>> listCategories(@RequestParam(defaultValue = "true") boolean includeDisabled,
                                                     @RequestParam(required = false) String keyword) {
        return Result.success(groupbuyProductService.listCategories(includeDisabled, keyword));
    }

    @PostMapping("/categories")
    @RequirePermission(menu = "groupbuy-product-category", action = "create")
    public Result<CategoryNode> createCategory(@Valid @RequestBody CategoryRequest request) {
        return Result.success(groupbuyProductService.createCategory(request));
    }

    @PutMapping("/categories/{id}")
    @RequirePermission(menu = "groupbuy-product-category", action = "edit")
    public Result<CategoryNode> updateCategory(@PathVariable Long id, @Valid @RequestBody CategoryRequest request) {
        return Result.success(groupbuyProductService.updateCategory(id, request));
    }

    /** 隱藏/顯示 */
    @PatchMapping("/categories/{id}/status")
    @RequirePermission(menu = "groupbuy-product-category", action = "disable")
    public Result<CategoryNode> toggleCategory(@PathVariable Long id, @RequestParam Integer status) {
        return Result.success(groupbuyProductService.toggleCategory(id, status));
    }

    @GetMapping("/tags")
    @RequirePermission(menu = "groupbuy-product-tag")
    public Result<List<TagVO>> listTags(@RequestParam(required = false) String keyword) {
        return Result.success(groupbuyProductService.listTags(keyword));
    }

    @PostMapping("/tags")
    @RequirePermission(menu = "groupbuy-product-tag", action = "create")
    public Result<TagVO> createTag(@Valid @RequestBody TagRequest request) {
        return Result.success(groupbuyProductService.createTag(request));
    }

    @PutMapping("/tags/{id}")
    @RequirePermission(menu = "groupbuy-product-tag", action = "edit")
    public Result<TagVO> updateTag(@PathVariable Long id, @Valid @RequestBody TagRequest request) {
        return Result.success(groupbuyProductService.updateTag(id, request));
    }

    @DeleteMapping("/tags/{id}")
    @RequirePermission(menu = "groupbuy-product-tag", action = "delete")
    public Result<Void> deleteTag(@PathVariable Long id) {
        groupbuyProductService.deleteTag(id);
        return Result.success();
    }

    @GetMapping("/points-templates")
    @RequirePermission(menu = "groupbuy-points-template")
    public Result<List<PointsTemplateVO>> listTemplates(@RequestParam(required = false) String keyword,
                                                        @RequestParam(required = false) Integer status) {
        return Result.success(groupbuyProductService.listTemplates(keyword, status));
    }

    @PostMapping("/points-templates")
    @RequirePermission(menu = "groupbuy-points-template", action = "create")
    public Result<PointsTemplateVO> createTemplate(@Valid @RequestBody PointsTemplateRequest request) {
        return Result.success(groupbuyProductService.createTemplate(request));
    }

    @PutMapping("/points-templates/{id}")
    @RequirePermission(menu = "groupbuy-points-template", action = "edit")
    public Result<PointsTemplateVO> updateTemplate(@PathVariable Long id,
                                                   @Valid @RequestBody PointsTemplateRequest request) {
        return Result.success(groupbuyProductService.updateTemplate(id, request));
    }

    @DeleteMapping("/points-templates/{id}")
    @RequirePermission(menu = "groupbuy-points-template", action = "delete")
    public Result<Void> deleteTemplate(@PathVariable Long id) {
        groupbuyProductService.deleteTemplate(id);
        return Result.success();
    }
}
