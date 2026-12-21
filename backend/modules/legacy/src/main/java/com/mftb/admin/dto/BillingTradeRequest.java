/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属专有软件组成部分，完整许可见仓库根目录 LICENSE。
 */
package com.mftb.admin.dto;

import com.fasterxml.jackson.annotation.JsonIgnore;
import com.mftb.admin.service.support.BillingException;
import com.mftb.admin.service.support.BillingMoney;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import lombok.Data;
import java.math.BigDecimal;

/** v2 新交易断言字段；resolvedContext 只由服务端构造，JSON 不能注入。 */
@Data
public class BillingTradeRequest {
    @Pattern(regexp="[A-Z]{2}")
    private String territoryCode;
    @Pattern(regexp="[A-Z]{3}")
    private String expectedCurrencyCode;
    @Size(max=64)
    private String expectedContextVersion;
    @Size(max=128)
    private String clientRequestId;
    @Size(max=64)
    private String quotedPricingFingerprint;
    @Size(max=64)
    private String brand;
    @DecimalMin(value="0", message="確認金額不能為負數")
    @Digits(integer=16, fraction=2, message="確認金額最多兩位小數")
    private BigDecimal expectedAmount;
    @JsonIgnore
    private ResolvedContext resolvedContext;
    public record ResolvedContext(String territoryCode, String currencyCode, String contextVersion, String brand) {}
    @JsonIgnore
    public String billingCurrency() {
        if (resolvedContext != null) return resolvedContext.currencyCode();
        if (territoryCode != null || expectedCurrencyCode != null) throw new BillingException(422,"BILLING_CONTEXT_REQUIRED","交易上下文未經服務端解析");
        return BillingMoney.LEGACY_MOP;
    }
    @JsonIgnore
    public String billingTerritory() {
        if (resolvedContext != null) return resolvedContext.territoryCode();
        if (territoryCode != null || expectedCurrencyCode != null) throw new BillingException(422,"BILLING_CONTEXT_REQUIRED","交易上下文未經服務端解析");
        return "MO";
    }
}
