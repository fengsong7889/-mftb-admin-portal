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
import com.mftb.admin.dto.MerchantFeedbackQuery;
import com.mftb.admin.dto.MerchantFeedbackVO;
import com.mftb.admin.dto.PageResult;
import com.mftb.admin.service.MerchantFeedbackService;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * 商家意見接口（商家中台 · 商戶集團管理）
 * <p>只读 + 标记已处理：反馈正文由商家端写入，后台不提供新增/编辑/删除入口。
 */
@RestController
@RequestMapping("/api/merchant-feedbacks")
@RequiredArgsConstructor
public class MerchantFeedbackController {

    private final MerchantFeedbackService merchantFeedbackService;

    /** 分页查询商家意見（反饋時間/門店ID/門店名稱/所屬集團/關鍵字/登錄端口） */
    @GetMapping
    @RequirePermission(menu = "merchant-feedback-list")
    public Result<PageResult<MerchantFeedbackVO>> list(MerchantFeedbackQuery query) {
        return Result.success(merchantFeedbackService.list(query));
    }

    /** 查询商家意見详情（含处理信息） */
    @GetMapping("/{id}")
    @RequirePermission(menu = "merchant-feedback-list")
    public Result<MerchantFeedbackVO> get(@PathVariable Long id) {
        return Result.success(merchantFeedbackService.get(id));
    }

    /** 标记已处理：处理人取服务端当前操作人 */
    @PostMapping("/{id}/handle")
    @RequirePermission(menu = "merchant-feedback-list", action = "handle")
    public Result<MerchantFeedbackVO> handle(@PathVariable Long id) {
        return Result.success("已標記為已處理", merchantFeedbackService.markHandled(id));
    }
}
