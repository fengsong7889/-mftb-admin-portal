/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.controller;

import com.mftb.admin.common.Result;
import com.mftb.admin.dto.MerchantLoginVO;
import com.mftb.admin.security.MerchantPrincipal;
import com.mftb.admin.service.MerchantAuthService;
import lombok.RequiredArgsConstructor;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

/**
 * 商家员工登录（批次6 第二步 S3b）。
 * <p>与平台登录端点分开：账号表、令牌域、权限判定都是另一套。
 * <p>登录接口在 SecurityConfig 白名单里（登录前没有令牌）；{@code /me} 走商家令牌，
 * 由 {@code MerchantAuthenticationFilter} 写入的主体直接返回，不挂 {@code @RequirePermission}
 * ——那个注解只认平台员工。
 */
@RestController
@RequestMapping("/api/merchant-auth")
@RequiredArgsConstructor
public class MerchantAuthController {

    private final MerchantAuthService merchantAuthService;

    /** 账号口令登录 */
    @PostMapping("/login")
    public Result<MerchantLoginVO> login(@RequestBody Map<String, String> body) {
        String loginAccount = body == null ? null : body.get("loginAccount");
        String password = body == null ? null : body.get("password");
        return Result.success("登錄成功", merchantAuthService.login(loginAccount, password));
    }

    /** 当前登录的商家员工（前端据此判断是否商家会话） */
    @GetMapping("/me")
    public Result<MerchantPrincipal> me() {
        Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
        Object details = authentication == null ? null : authentication.getDetails();
        if (!(details instanceof MerchantPrincipal principal)) {
            return Result.error(401, "未登錄或登錄已失效");
        }
        return Result.success(principal);
    }
}
