/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属专有软件组成部分，完整许可见仓库根目录 LICENSE。
 */
package com.mftb.admin.controller;

import com.mftb.admin.common.Result;
import com.mftb.admin.service.support.BillingException;
import org.springframework.core.annotation.Order;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import java.util.Map;

/** 仅接管明确的币种异常，保留其他 Controller 现有错误和 401 会话处理。 */
@Order(-10)
@RestControllerAdvice
public class BillingErrorHandler {
    @ExceptionHandler(BillingException.class)
    public ResponseEntity<Result<Map<String,String>>> handle(BillingException ex) {
        return ResponseEntity.status(ex.status()).body(new Result<>(ex.status(),ex.getMessage(),Map.of("reason",ex.reason())));
    }
}
