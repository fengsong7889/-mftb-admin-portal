package com.mftb.admin.controller;

import com.mftb.admin.annotation.RequirePermission;
import com.mftb.admin.common.Result;
import com.mftb.admin.dto.AdPricingStarRequest;
import com.mftb.admin.dto.AdPricingStarVO;
import com.mftb.admin.dto.PageResult;
import com.mftb.admin.dto.StatusUpdateDTO;
import com.mftb.admin.service.AdPricingStarService;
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
 * 无敌星星销售定价接口
 */
@RestController
@RequestMapping("/api/ad/pricing/star")
@RequiredArgsConstructor
public class AdPricingStarController {

    private final AdPricingStarService pricingService;

    /** 计价配置分页查询（channel/targetType 非空时在分页前过滤，团购到店按推广对象分栏时不会跨对象混排；店铺随心推以 promotion-sales-config 放行只读） */
    @GetMapping
    @RequirePermission(menu = "ad-sales", anyOf = "promotion-sales-config")
    public Result<PageResult<AdPricingStarVO>> page(
            @RequestParam(defaultValue = "1") long page,
            @RequestParam(defaultValue = "10") long size,
            @RequestParam(required = false) Long algoId,
            @RequestParam(required = false) String brand,
            @RequestParam(required = false) Integer status,
            @RequestParam(required = false) Integer channel,
            @RequestParam(required = false) Integer targetType,
            @RequestParam(defaultValue = "false") boolean forSale,
            @RequestParam(required = false) Integer salesChannel) {
        // 广告销售侧取价：卡片级销售总开关停售时该广告整体不可选（销售定价侧不传 forSale，仍看全量）
        if (forSale && !com.mftb.admin.service.impl.AdDisplayConfigHolder.isSalesEnabled(1, salesChannel, brand)) {
            return Result.success(new PageResult<>(java.util.List.of(), 0L));
        }
        return Result.success(pricingService.page(page, size, algoId, brand, status, channel, targetType));
    }

    /** 计价配置详情 */
    @GetMapping("/{id}")
    @RequirePermission(menu = "ad-sales")
    public Result<AdPricingStarVO> detail(@PathVariable Long id) {
        return Result.success(pricingService.detail(id));
    }

    /** 按算法查询启用中的计价配置 */
    @GetMapping("/active")
    @RequirePermission(menu = "ad-sales", anyOf = "promotion-sales-config")
    public Result<AdPricingStarVO> activeByAlgo(@RequestParam Long algoId) {
        return Result.success(pricingService.activeByAlgo(algoId));
    }

    /** 新增计价配置 */
    @PostMapping
    @RequirePermission(menu = "ad-sales", action = "edit")
    public Result<AdPricingStarVO> create(@Valid @RequestBody AdPricingStarRequest request) {
        return Result.success("計價配置已保存", pricingService.create(request));
    }

    /** 编辑计价配置 */
    @PutMapping("/{id}")
    @RequirePermission(menu = "ad-sales", action = "edit")
    public Result<AdPricingStarVO> update(@PathVariable Long id, @Valid @RequestBody AdPricingStarRequest request) {
        return Result.success("計價配置已更新", pricingService.update(id, request));
    }

    /** 启用/停用 */
    @PutMapping("/{id}/status")
    @RequirePermission(menu = "ad-sales", action = "edit")
    public Result<Void> updateStatus(@PathVariable Long id, @RequestBody StatusUpdateDTO dto) {
        pricingService.updateStatus(id, dto.getStatus());
        return Result.success();
    }

    /** 删除计价配置 */
    @DeleteMapping("/{id}")
    @RequirePermission(menu = "ad-sales", action = "edit")
    public Result<Void> delete(@PathVariable Long id) {
        pricingService.delete(id);
        return Result.success();
    }
}
