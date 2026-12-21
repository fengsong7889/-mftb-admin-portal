/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属专有软件组成部分，完整许可见仓库根目录 LICENSE。
 */
package com.mftb.admin.service.support;

/** 只影响本域 v2 错误，不改旧业务的 HTTP/Result 约定。 */
public final class BillingException extends RuntimeException {
    private final int status;
    private final String reason;
    public BillingException(int status, String reason, String message) {
        super(message);
        this.status = status;
        this.reason = reason;
    }
    public int status() { return status; }
    public String reason() { return reason; }
}
