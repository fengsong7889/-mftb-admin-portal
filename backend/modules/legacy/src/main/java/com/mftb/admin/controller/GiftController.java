package com.mftb.admin.controller;

import com.mftb.admin.annotation.RequirePermission;
import com.mftb.admin.common.Result;
import com.mftb.admin.dto.GiftApplyVO;
import com.mftb.admin.dto.GiftAvailableSummaryVO;
import com.mftb.admin.dto.GiftConsumeVO;
import com.mftb.admin.dto.GiftDeductRequest;
import com.mftb.admin.dto.GiftRecordRequest;
import com.mftb.admin.dto.GiftRecordVO;
import com.mftb.admin.dto.PageResult;
import com.mftb.admin.service.GiftService;
import com.mftb.admin.service.support.GiftBusiness;
import com.mftb.admin.security.MerchantDataScope;
import com.mftb.admin.security.StoreScopeGuard;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

/**
 * 赠送管理接口
 */
@RestController
@RequestMapping("/api/gifts")
@RequiredArgsConstructor
public class GiftController {

    private final GiftService giftService;
    private final StoreScopeGuard storeScopeGuard;

    /** 推广赠送列表（分页）；businessType 1=外卖到家 2=团购到店，不传为不限业务 */
    @GetMapping
    @RequirePermission(menu = "gift-detail")
    public Result<PageResult<GiftRecordVO>> listRecords(
            @RequestParam(defaultValue = "1") long page,
            @RequestParam(defaultValue = "10") long size,
            @RequestParam(required = false) Long groupId,
            @RequestParam(required = false) Long storeId,
            @RequestParam(required = false) String brand,
            @RequestParam(required = false) String adType,
            @RequestParam(required = false) Integer businessType) {
        return Result.success(giftService.listRecords(page, size, groupId, storeId, brand, adType, businessType));
    }

    /**
     * 提交赠送申请（需审批时只建流程，额度在末节点通过后自动入账）。
     * <p>这是「新增赠送」界面的唯一提交入口；历史上的审批记录只写提交人浏览器
     * localStorage，其他审批人在生产环境永远看不到那条流程。
     */
    @PostMapping("/approvals")
    @RequirePermission(menu = "gift-detail", action = "create")
    public Result<GiftApplyVO> apply(@Valid @RequestBody GiftRecordRequest request) {
        GiftApplyVO result = giftService.apply(request);
        String message = result.isNeedApproval()
                ? "贈送申請已提交，流程編號：" + result.getFlowNo()
                : "贈送額度已入賬";
        return Result.success(message, result);
    }

    /** 直接入账赠送额度（仅审批停用；审批启用中的广告类型会被拒绝） */
    @PostMapping
    @RequirePermission(menu = "gift-detail", action = "create")
    public Result<GiftRecordVO> createRecord(@Valid @RequestBody GiftRecordRequest request) {
        return Result.success("贈送額度已入賬", giftService.createRecord(request));
    }

    /** 指定门店+广告类型的逐笔赠送记录（赠送明细页）；businessType 不传为不限业务 */
    @GetMapping("/records")
    @RequirePermission(menu = "gift-detail")
    public Result<List<GiftRecordVO>> listRecordsByStore(
            @RequestParam Long storeId,
            @RequestParam String adType,
            @RequestParam(required = false) Integer businessType) {
        return Result.success(giftService.listRecordsByStore(storeId, adType, businessType));
    }

    /** 赠送明细详情 */
    @GetMapping("/{id}")
    @RequirePermission(menu = "gift-detail")
    public Result<GiftRecordVO> getRecordDetail(@PathVariable Long id) {
        return Result.success(giftService.getRecordDetail(id));
    }

    /** 扣除赠送天数 */
    @PostMapping("/{id}/deduct")
    @RequirePermission(menu = "gift-detail", action = "edit")
    public Result<Void> deductDays(@PathVariable Long id, @Valid @RequestBody GiftDeductRequest request) {
        giftService.deductDays(id, request);
        return Result.success();
    }

    /**
     * 可用赠送天数合计（广告投放 / 店铺随心推下单前展示抵扣余额）。
     * <p>businessType 必传：商家端「到家商户通」传 1、「到店商户通」传 2，两侧余额互不相通。
     */
    @GetMapping("/available-days")
    @RequirePermission(menu = "gift-detail", anyOf = {"ad-sales", "promotion-sales-config", "promotion-sales-insights", "promotion-sales-gift"})
    public Result<Integer> availableDays(@RequestParam Long storeId, @RequestParam String adType,
            @RequestParam(required = false) Integer businessType) {
        // 赠送余额按门店归属收敛：非授权门店一律 403，避免跨门店探测他人赠送额度
        storeScopeGuard.assertStoreIdAllowed(storeId);
        return Result.success(giftService.availableDays(storeId, adType, GiftBusiness.normalize(businessType)));
    }

    /** 门店可用赠送汇总（APP 首页；与下单抵扣同口径）；businessType 不传为跨业务汇总 */
    @GetMapping("/available-summary")
    @RequirePermission(menu = "gift-detail", anyOf = {"ad-sales", "promotion-sales-config", "promotion-sales-insights", "promotion-sales-gift"})
    public Result<GiftAvailableSummaryVO> availableSummary(@RequestParam Long storeId,
            @RequestParam(required = false) Integer businessType) {
        storeScopeGuard.assertStoreIdAllowed(storeId);
        return Result.success(giftService.availableSummary(storeId, GiftBusiness.normalizeOrNull(businessType)));
    }

    /**
     * 集团+品牌可用赠送汇总（门店推广顶部指标模块与赠送明细）。
     * <p>赠送发放到门店、由门店消耗：storeId 传值时只合计该门店（服务层验授权），
     * 不传时按当前会话授权门店收敛后合计；businessType 必传时两侧余额各自独立。
     */
    @GetMapping("/available-summary-brand")
    @RequirePermission(menu = "gift-detail", anyOf = {"ad-sales", "promotion-sales-config", "promotion-sales-insights", "promotion-sales-gift"})
    public Result<GiftAvailableSummaryVO> availableSummaryBrand(@RequestParam String groupId,
            @RequestParam String brand, @RequestParam(required = false) Integer businessType,
            @RequestParam(required = false) Long storeId) {
        // 集团与品牌归属双校验：跨集团/非关联品牌一律 403；门店级收敛在服务层按授权门店过滤
        storeScopeGuard.assertGroupAllowed(groupId);
        MerchantDataScope.assertBrandAllowed(brand);
        return Result.success(giftService.availableSummaryByGroupBrand(groupId, brand, GiftBusiness.normalizeOrNull(businessType), storeId));
    }

    /** 消费明细列表（分页） */
    @GetMapping("/consume")
    @RequirePermission(menu = "gift-consume-detail")
    public Result<PageResult<GiftConsumeVO>> listConsume(
            @RequestParam(defaultValue = "1") long page,
            @RequestParam(defaultValue = "10") long size,
            @RequestParam(required = false) Long groupId,
            @RequestParam(required = false) Long storeId,
            @RequestParam(required = false) String brand,
            @RequestParam(required = false) String adType,
            @RequestParam(required = false) String tradeType,
            @RequestParam(required = false) String tradeTypes,
            @RequestParam(required = false) String giftId,
            @RequestParam(required = false) String orderNo,
            @RequestParam(required = false) String algorithmId,
            @RequestParam(required = false) String startDate,
            @RequestParam(required = false) String endDate,
            @RequestParam(required = false) Integer businessType) {
        return Result.success(giftService.listConsume(page, size, groupId, storeId, brand, adType,
                tradeType, tradeTypes, giftId, orderNo, algorithmId, startDate, endDate, businessType));
    }
}
