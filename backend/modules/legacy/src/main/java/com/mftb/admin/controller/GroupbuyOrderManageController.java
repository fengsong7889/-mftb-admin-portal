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
import com.mftb.admin.dto.GroupbuyOrderDTOs.AppointmentQuery;
import com.mftb.admin.dto.GroupbuyOrderDTOs.AppointmentVO;
import com.mftb.admin.dto.GroupbuyOrderDTOs.KeywordRequest;
import com.mftb.admin.dto.GroupbuyOrderDTOs.KeywordVO;
import com.mftb.admin.dto.GroupbuyOrderDTOs.LedgerPage;
import com.mftb.admin.dto.GroupbuyOrderDTOs.OrderQuery;
import com.mftb.admin.dto.GroupbuyOrderDTOs.OrderVO;
import com.mftb.admin.dto.GroupbuyOrderDTOs.ReviewQuery;
import com.mftb.admin.dto.GroupbuyOrderDTOs.ReviewVO;
import com.mftb.admin.dto.GroupbuyOrderDTOs.VerificationQuery;
import com.mftb.admin.dto.GroupbuyOrderDTOs.VerificationVO;
import com.mftb.admin.service.GroupbuyOrderService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.ModelAttribute;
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
 * 團購到店「订单中心」接口：訂單 / 核銷碼 / 預約單 / 訂單評價 / 評價高頻詞
 * <p>五个菜单各自一个权限锚点：台账查询与高频词配置的受众不同（前者人人要看，
 * 后者只有配口径的人能改），合成一个锚点会让「看订单」顺带拿到改分析口径的能力。
 * <p>四个台账只有 GET——写方法根本不存在，比在 Service 里抛异常更难被绕过。
 */
@RestController
@RequestMapping("/api/groupbuy")
@RequiredArgsConstructor
public class GroupbuyOrderManageController {

    private final GroupbuyOrderService groupbuyOrderService;

    // ---------------- 訂單 ----------------

    @GetMapping("/orders")
    @RequirePermission(menu = "groupbuy-order-list")
    public Result<LedgerPage<OrderVO>> listOrders(@ModelAttribute OrderQuery query) {
        return Result.success(groupbuyOrderService.listOrders(query));
    }

    @GetMapping("/orders/{id}")
    @RequirePermission(menu = "groupbuy-order-list")
    public Result<OrderVO> getOrder(@PathVariable Long id) {
        return Result.success(groupbuyOrderService.getOrder(id));
    }

    // ---------------- 核銷碼 ----------------

    @GetMapping("/verifications")
    @RequirePermission(menu = "groupbuy-verification")
    public Result<LedgerPage<VerificationVO>> listVerifications(@ModelAttribute VerificationQuery query) {
        return Result.success(groupbuyOrderService.listVerifications(query));
    }

    // ---------------- 預約單 ----------------

    @GetMapping("/appointments")
    @RequirePermission(menu = "groupbuy-appointment")
    public Result<LedgerPage<AppointmentVO>> listAppointments(@ModelAttribute AppointmentQuery query) {
        return Result.success(groupbuyOrderService.listAppointments(query));
    }

    // ---------------- 訂單評價 ----------------

    @GetMapping("/reviews")
    @RequirePermission(menu = "groupbuy-review")
    public Result<LedgerPage<ReviewVO>> listReviews(@ModelAttribute ReviewQuery query) {
        return Result.success(groupbuyOrderService.listReviews(query));
    }

    @GetMapping("/reviews/{id}")
    @RequirePermission(menu = "groupbuy-review")
    public Result<ReviewVO> getReview(@PathVariable Long id) {
        return Result.success(groupbuyOrderService.getReview(id));
    }

    // ---------------- 評價高頻詞 ----------------

    @GetMapping("/review-keywords")
    @RequirePermission(menu = "groupbuy-review-keyword")
    public Result<List<KeywordVO>> listKeywords(@RequestParam(required = false) String keyword,
                                                @RequestParam(required = false) Integer status) {
        return Result.success(groupbuyOrderService.listKeywords(keyword, status));
    }

    @PostMapping("/review-keywords")
    @RequirePermission(menu = "groupbuy-review-keyword", action = "create")
    public Result<KeywordVO> createKeyword(@Valid @RequestBody KeywordRequest request) {
        return Result.success("高頻詞已新增", groupbuyOrderService.createKeyword(request));
    }

    @PutMapping("/review-keywords/{id}")
    @RequirePermission(menu = "groupbuy-review-keyword", action = "edit")
    public Result<KeywordVO> updateKeyword(@PathVariable Long id, @Valid @RequestBody KeywordRequest request) {
        return Result.success("高頻詞已更新", groupbuyOrderService.updateKeyword(id, request));
    }

    /** 停用/启用：源系统列表就叫「失效」，语义是停止参与统计，不是删掉历史 */
    @PatchMapping("/review-keywords/{id}/status")
    @RequirePermission(menu = "groupbuy-review-keyword", action = "disable")
    public Result<KeywordVO> setKeywordStatus(@PathVariable Long id, @RequestParam Integer status) {
        return Result.success(status != null && status == 2 ? "高頻詞已失效" : "高頻詞已啟用",
                groupbuyOrderService.setKeywordStatus(id, status));
    }

    @DeleteMapping("/review-keywords/{id}")
    @RequirePermission(menu = "groupbuy-review-keyword", action = "delete")
    public Result<Void> deleteKeyword(@PathVariable Long id) {
        groupbuyOrderService.deleteKeyword(id);
        return Result.success("高頻詞已刪除", null);
    }
}
