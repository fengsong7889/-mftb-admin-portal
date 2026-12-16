/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.controller;

import com.mftb.admin.common.BusinessException;
import com.mftb.admin.common.Result;
import com.mftb.admin.dto.MerchantApplyRequest;
import com.mftb.admin.service.CaptchaService;
import com.mftb.admin.service.MerchantApplyService;
import com.mftb.admin.util.ApiRateLimiter;
import com.mftb.admin.util.NetworkUtils;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.time.Duration;

/**
 * 商家端 APP 免登入驻申请接口（安全白名单内）。
 *
 * <p>这是**没有登录态**的写入口，防护只靠三件事，且按"便宜的先跑"排序：
 * <ol>
 *   <li><b>按客户端 IP 限流</b>：见 {@link ApiRateLimiter#tryAcquireByKey}。
 *       不用既有的 {@code tryAcquire}：它在未认证时直接放行，用在这里等于没限流。</li>
 *   <li><b>一次性安全验证 Token</b>：{@link CaptchaService#verifyAndConsume} 校验通过即失效。</li>
 *   <li><b>业务幂等</b>：同一电话 + 门店名不重复落库（见 MerchantApplyServiceImpl）。</li>
 * </ol>
 *
 * <p>关于第 2 条的边界必须说清：滑块本身是纯前端实现，{@code /api/auth/captcha}
 * 也是免登可调，脚本完全可以直接取 Token。因此它挡的是"随手刷"，**不是**防刷的
 * 真正边界——真正拦得住的是 IP 限流与业务幂等这两条。不要因为有验证码就放宽限流。
 */
@Slf4j
@RestController
@RequestMapping("/api/merchant-apply")
@RequiredArgsConstructor
public class MerchantApplyController {

    /** 同一 IP 在窗口内的最大申请次数：够真人反复改几次，不够批量灌数据 */
    private static final int MAX_PER_WINDOW = 5;
    private static final long WINDOW_MS = Duration.ofMinutes(1).toMillis();
    private static final String TOO_FREQUENT = "提交過於頻繁，請稍後再試";

    private final MerchantApplyService merchantApplyService;
    private final ApiRateLimiter rateLimiter;
    private final CaptchaService captchaService;

    /** 提交入驻申请 */
    @PostMapping
    public Result<Void> apply(@Valid @RequestBody MerchantApplyRequest request, HttpServletRequest httpRequest) {
        String clientIp = NetworkUtils.getClientIp(httpRequest);
        if (!rateLimiter.tryAcquireByKey("merchant:apply:" + clientIp, MAX_PER_WINDOW, WINDOW_MS)) {
            log.warn("商家入駐申請觸發限流: ip={}", clientIp);
            throw new BusinessException(429, TOO_FREQUENT);
        }
        // 先验安全 Token 再进业务：Token 一次性消费，验不过就不给后面任何一次查库
        if (!captchaService.verifyAndConsume(request.getCaptchaToken())) {
            throw new BusinessException(422, "安全驗證已失效，請重新完成驗證後再提交");
        }
        merchantApplyService.apply(request);
        return Result.success("已提交，平台會盡快聯繫您", null);
    }
}
