/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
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
import jakarta.servlet.http.HttpServletRequest;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * 免登申请入口的防刷回归。
 * <p>锁住两道边界的先后与代价：限流先跑（被限流时连一次性 Token 都不消费），
 * 安全 Token 验不过就不进业务——任何一道松动，这个免登写入口就变成灌数据通道。
 */
class MerchantApplyControllerTest {

    private MerchantApplyService applyService;
    private ApiRateLimiter rateLimiter;
    private CaptchaService captchaService;
    private MerchantApplyController controller;
    private HttpServletRequest httpRequest;

    @BeforeEach
    void setUp() {
        applyService = mock(MerchantApplyService.class);
        rateLimiter = mock(ApiRateLimiter.class);
        captchaService = mock(CaptchaService.class);
        httpRequest = mock(HttpServletRequest.class);
        when(httpRequest.getRemoteAddr()).thenReturn("203.0.113.9");
        controller = new MerchantApplyController(applyService, rateLimiter, captchaService);
    }

    private static MerchantApplyRequest request() {
        MerchantApplyRequest request = new MerchantApplyRequest();
        request.setContact("陳志明");
        request.setPhone("66123388");
        request.setStoreName("海灣茶餐廳");
        request.setAddress("氹仔舊城區地堡街 88 號");
        request.setBizChannel("1");
        request.setCaptchaToken("token");
        return request;
    }

    @Test
    @DisplayName("超限直接 429：不消费一次性 Token，也不进业务")
    void throttleBlocksBeforeCaptcha() {
        when(rateLimiter.tryAcquireByKey(anyString(), anyInt(), anyLong())).thenReturn(false);

        BusinessException error = assertThrows(BusinessException.class,
                () -> controller.apply(request(), httpRequest));

        assertEquals(429, error.getCode());
        verify(captchaService, never()).verifyAndConsume(anyString());
        verify(applyService, never()).apply(any(MerchantApplyRequest.class));
    }

    @Test
    @DisplayName("安全 Token 无效 422：不落库")
    void invalidCaptchaBlocksApply() {
        when(rateLimiter.tryAcquireByKey(anyString(), anyInt(), anyLong())).thenReturn(true);
        when(captchaService.verifyAndConsume("token")).thenReturn(false);

        BusinessException error = assertThrows(BusinessException.class,
                () -> controller.apply(request(), httpRequest));

        assertEquals(422, error.getCode());
        verify(applyService, never()).apply(any(MerchantApplyRequest.class));
    }

    @Test
    @DisplayName("两道都过才落库，并回「已提交，平台會盡快聯繫您」")
    void applySucceeds() {
        when(rateLimiter.tryAcquireByKey(anyString(), anyInt(), anyLong())).thenReturn(true);
        when(captchaService.verifyAndConsume("token")).thenReturn(true);

        Result<Void> result = controller.apply(request(), httpRequest);

        verify(applyService).apply(any(MerchantApplyRequest.class));
        assertEquals(200, result.getCode());
        assertEquals("已提交，平台會盡快聯繫您", result.getMessage());
    }
}
