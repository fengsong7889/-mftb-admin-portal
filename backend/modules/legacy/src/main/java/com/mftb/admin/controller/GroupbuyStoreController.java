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
import com.mftb.admin.dto.GroupbuyStoreDTOs.CategoryNode;
import com.mftb.admin.dto.GroupbuyStoreDTOs.CategoryRequest;
import com.mftb.admin.dto.GroupbuyStoreDTOs.DistrictRequest;
import com.mftb.admin.dto.GroupbuyStoreDTOs.DistrictVO;
import com.mftb.admin.dto.GroupbuyStoreDTOs.FacilityRequest;
import com.mftb.admin.dto.GroupbuyStoreDTOs.FacilityVO;
import com.mftb.admin.dto.GroupbuyStoreDTOs.RefundReasonRequest;
import com.mftb.admin.dto.GroupbuyStoreDTOs.RefundReasonVO;
import com.mftb.admin.service.GroupbuyStoreService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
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

import java.util.List;

/**
 * 團購到店「門店管理域」接口：門店分類 / 自定義商圈 / 服務設施 / 退款原因
 * <p>四套字典各锚自己的菜单权限点，不用一个 groupbuy-config 大锚点：
 * 源系统里商圈由主管级维护、设施可由门店运营维护，合在一起就没法分开授权。
 */
@RestController
@RequestMapping("/api/groupbuy")
@RequiredArgsConstructor
public class GroupbuyStoreController {

    private final GroupbuyStoreService groupbuyStoreService;

    /** 门店分类：parentId 为空返回整棵树 */
    @GetMapping("/store-categories")
    @RequirePermission(menu = "groupbuy-store-category")
    public Result<List<CategoryNode>> listCategories(@RequestParam(required = false) Long parentId,
                                                     @RequestParam(required = false) String keyword) {
        return Result.success(groupbuyStoreService.listCategories(parentId, keyword));
    }

    @PostMapping("/store-categories")
    @RequirePermission(menu = "groupbuy-store-category", action = "create")
    public Result<CategoryNode> createCategory(@Valid @RequestBody CategoryRequest request) {
        return Result.success(groupbuyStoreService.createCategory(request));
    }

    @PutMapping("/store-categories/{id}")
    @RequirePermission(menu = "groupbuy-store-category", action = "edit")
    public Result<CategoryNode> updateCategory(@PathVariable Long id, @Valid @RequestBody CategoryRequest request) {
        return Result.success(groupbuyStoreService.updateCategory(id, request));
    }

    /** 隱藏/顯示 */
    @PatchMapping("/store-categories/{id}/status")
    @RequirePermission(menu = "groupbuy-store-category", action = "edit")
    public Result<CategoryNode> toggleCategory(@PathVariable Long id, @RequestParam Integer status) {
        return Result.success(groupbuyStoreService.toggleCategory(id, status));
    }

    @DeleteMapping("/store-categories/{id}")
    @RequirePermission(menu = "groupbuy-store-category", action = "delete")
    public Result<Void> deleteCategory(@PathVariable Long id) {
        groupbuyStoreService.deleteCategory(id);
        return Result.success();
    }

    @GetMapping("/districts")
    @RequirePermission(menu = "groupbuy-store-district")
    public Result<List<DistrictVO>> listDistricts(@RequestParam(required = false) String keyword,
                                                 @RequestParam(required = false) Boolean status) {
        return Result.success(groupbuyStoreService.listDistricts(keyword, status));
    }

    @PostMapping("/districts")
    @RequirePermission(menu = "groupbuy-store-district", action = "create")
    public Result<DistrictVO> createDistrict(@Valid @RequestBody DistrictRequest request) {
        return Result.success(groupbuyStoreService.createDistrict(request));
    }

    @PutMapping("/districts/{id}")
    @RequirePermission(menu = "groupbuy-store-district", action = "edit")
    public Result<DistrictVO> updateDistrict(@PathVariable Long id, @Valid @RequestBody DistrictRequest request) {
        return Result.success(groupbuyStoreService.updateDistrict(id, request));
    }

    @PatchMapping("/districts/{id}/status")
    @RequirePermission(menu = "groupbuy-store-district", action = "edit")
    public Result<DistrictVO> toggleDistrict(@PathVariable Long id, @RequestParam Integer status) {
        return Result.success(groupbuyStoreService.toggleDistrict(id, status));
    }

    @DeleteMapping("/districts/{id}")
    @RequirePermission(menu = "groupbuy-store-district", action = "delete")
    public Result<Void> deleteDistrict(@PathVariable Long id) {
        groupbuyStoreService.deleteDistrict(id);
        return Result.success();
    }

    @GetMapping("/facilities")
    @RequirePermission(menu = "groupbuy-store-facility")
    public Result<List<FacilityVO>> listFacilities(@RequestParam(required = false) String keyword) {
        return Result.success(groupbuyStoreService.listFacilities(keyword));
    }

    @PostMapping("/facilities")
    @RequirePermission(menu = "groupbuy-store-facility", action = "create")
    public Result<FacilityVO> createFacility(@Valid @RequestBody FacilityRequest request) {
        return Result.success(groupbuyStoreService.createFacility(request));
    }

    @PutMapping("/facilities/{id}")
    @RequirePermission(menu = "groupbuy-store-facility", action = "edit")
    public Result<FacilityVO> updateFacility(@PathVariable Long id, @Valid @RequestBody FacilityRequest request) {
        return Result.success(groupbuyStoreService.updateFacility(id, request));
    }

    @DeleteMapping("/facilities/{id}")
    @RequirePermission(menu = "groupbuy-store-facility", action = "delete")
    public Result<Void> deleteFacility(@PathVariable Long id) {
        groupbuyStoreService.deleteFacility(id);
        return Result.success();
    }

    @GetMapping("/refund-reasons")
    @RequirePermission(menu = "groupbuy-refund-reason")
    public Result<List<RefundReasonVO>> listRefundReasons(@RequestParam(required = false) String keyword) {
        return Result.success(groupbuyStoreService.listRefundReasons(keyword));
    }

    @PostMapping("/refund-reasons")
    @RequirePermission(menu = "groupbuy-refund-reason", action = "create")
    public Result<RefundReasonVO> createRefundReason(@Valid @RequestBody RefundReasonRequest request) {
        return Result.success(groupbuyStoreService.createRefundReason(request));
    }

    @PutMapping("/refund-reasons/{id}")
    @RequirePermission(menu = "groupbuy-refund-reason", action = "edit")
    public Result<RefundReasonVO> updateRefundReason(@PathVariable Long id,
                                                     @Valid @RequestBody RefundReasonRequest request) {
        return Result.success(groupbuyStoreService.updateRefundReason(id, request));
    }

    @DeleteMapping("/refund-reasons/{id}")
    @RequirePermission(menu = "groupbuy-refund-reason", action = "delete")
    public Result<Void> deleteRefundReason(@PathVariable Long id) {
        groupbuyStoreService.deleteRefundReason(id);
        return Result.success();
    }

    /** 批量刪除（源系统页操作）：整批校验，任一不存在即整批不删 */
    @PostMapping("/refund-reasons/batch-delete")
    @RequirePermission(menu = "groupbuy-refund-reason", action = "delete")
    public Result<Void> deleteRefundReasons(@RequestBody List<Long> ids) {
        groupbuyStoreService.deleteRefundReasons(ids);
        return Result.success();
    }
}
