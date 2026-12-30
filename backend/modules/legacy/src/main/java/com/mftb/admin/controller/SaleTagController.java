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
import com.mftb.admin.dto.SaleTagDTOs.AssignRequest;
import com.mftb.admin.dto.SaleTagDTOs.AssignVO;
import com.mftb.admin.dto.SaleTagDTOs.OptionVO;
import com.mftb.admin.dto.SaleTagDTOs.TagRequest;
import com.mftb.admin.dto.SaleTagDTOs.TagVO;
import com.mftb.admin.service.SaleTagService;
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
 * 商品售卖标签（独立词库）接口：字典维护 + 按频道取词 + 商品赋值读写。
 * <p>频道隔离用「粗门禁（任一商品线菜单）+ 服务层按频道→业务线菜单精确裁决」两道：
 * 控制器只保证调用方能管理某条商品线，具体能否操作该频道由 {@code SaleTagService#assertLine} 定夺。
 */
@RestController
@RequestMapping("/api/product-sale-tags")
@RequiredArgsConstructor
public class SaleTagController {

    private final SaleTagService saleTagService;

    /* ==================== 字典 ==================== */

    @GetMapping("/{channel}/tags")
    @RequirePermission(menu = "groupbuy-product-list", anyOf = {"supermarket-product-list", "delivery-product-list"})
    public Result<List<TagVO>> listTags(@PathVariable int channel,
                                        @RequestParam(required = false) String keyword) {
        return Result.success(saleTagService.listTags(channel, keyword));
    }

    /** 选标下拉项（仅启用词条）；includeDisabled=true 供字典管理页回看停用项。 */
    @GetMapping("/{channel}/options")
    @RequirePermission(menu = "groupbuy-product-list", anyOf = {"supermarket-product-list", "delivery-product-list"})
    public Result<List<OptionVO>> listOptions(@PathVariable int channel,
                                              @RequestParam(defaultValue = "false") boolean includeDisabled,
                                              @RequestParam(required = false) String keyword) {
        return Result.success(saleTagService.listOptions(channel, includeDisabled, keyword));
    }

    @PostMapping("/{channel}/tags")
    @RequirePermission(menu = "groupbuy-product-list", action = "create",
            anyOf = {"supermarket-product-list", "delivery-product-list"})
    public Result<TagVO> createTag(@PathVariable int channel, @Valid @RequestBody TagRequest request) {
        return Result.success(saleTagService.createTag(channel, request));
    }

    /** 标签 id 自带频道，路径不再传 channel；服务按标签真实频道裁决权限。 */
    @PutMapping("/tags/{id}")
    @RequirePermission(menu = "groupbuy-product-list", action = "edit",
            anyOf = {"supermarket-product-list", "delivery-product-list"})
    public Result<TagVO> updateTag(@PathVariable Long id, @Valid @RequestBody TagRequest request) {
        return Result.success(saleTagService.updateTag(id, request));
    }

    @DeleteMapping("/tags/{id}")
    @RequirePermission(menu = "groupbuy-product-list", action = "delete",
            anyOf = {"supermarket-product-list", "delivery-product-list"})
    public Result<Void> deleteTag(@PathVariable Long id) {
        saleTagService.deleteTag(id);
        return Result.success();
    }

    /* ==================== 商品赋值 ==================== */

    @GetMapping("/{channel}/products/{productId}/tags")
    @RequirePermission(menu = "groupbuy-product-list", anyOf = {"supermarket-product-list", "delivery-product-list"})
    public Result<AssignVO> getAssignment(@PathVariable int channel, @PathVariable Long productId) {
        return Result.success(saleTagService.getAssignment(channel, productId));
    }

    @PutMapping("/{channel}/products/{productId}/tags")
    @RequirePermission(menu = "groupbuy-product-list", action = "edit",
            anyOf = {"supermarket-product-list", "delivery-product-list"})
    public Result<AssignVO> replaceAssignment(@PathVariable int channel, @PathVariable Long productId,
                                              @RequestBody AssignRequest request) {
        return Result.success(saleTagService.replaceAssignment(
                channel, productId, request == null ? List.of() : request.getTagIds()));
    }
}
