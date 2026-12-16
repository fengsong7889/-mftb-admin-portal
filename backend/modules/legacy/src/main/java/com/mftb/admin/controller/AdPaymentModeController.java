/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.controller;

import com.mftb.admin.annotation.RequirePermission;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.common.Result;
import com.mftb.admin.service.SysConfigService;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.Set;

/**
 * 广告下单页支付方式模式只读接口。
 * <p>
 * 为什么单独开一个端点：支付模式真值在 {@code sys_config}（{@code payment_mode_*}），
 * 但 {@code /api/sys-config/**} 不在商家令牌可达面内（{@code MerchantPathGuard}），
 * 商家端下单页只能静默降级到 localStorage，支付方式可能与平台配置不一致。
 * <p>
 * 这里只放行「支付模式」这一类 key 的只读，不开放整个 sys-config——
 * 商家账号不应读到其它业务规则。路径位于 {@code /api/ad/} 下，商家令牌本就可达。
 */
@RestController
@RequestMapping("/api/ad/payment-mode")
@RequiredArgsConstructor
public class AdPaymentModeController {

    /** 允许读取支付模式的广告类型（与前端 PAYMENT_AD_TYPES 对齐） */
    private static final Set<String> SUPPORTED_AD_TYPES = Set.of(
            "revival", "popular_merchant", "golden_signboard", "traffic_ad");

    private final SysConfigService sysConfigService;

    /** 读取指定广告类型的支付方式模式（promo_only / gift_only / mixed / switchable） */
    @GetMapping("/{adType}")
    @RequirePermission(menu = "ad-sales", anyOf = "promotion-sales-config")
    public Result<String> paymentMode(@PathVariable String adType) {
        if (!SUPPORTED_AD_TYPES.contains(adType)) {
            throw new BusinessException(400, "不支援的廣告類型");
        }
        String value = sysConfigService.getConfigValue("payment_mode_" + adType);
        return Result.success(value == null ? "" : value);
    }
}
