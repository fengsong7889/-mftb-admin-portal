/* Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属专有软件组成部分，完整许可见仓库根目录 LICENSE。 */
package com.mftb.admin.dto;

import java.math.BigDecimal;

/** 报价金额保留旧数值字段并提供精确定点字符串；新客户端只消费 money。 */
public record AdBillingQuoteVO(Long pricingId, String currencyCode, String territoryCode, String contextVersion,
    String quotedPricingFingerprint, BigDecimal originalAmount, BigDecimal discountedAmount,
    BigDecimal giftAmount, BigDecimal actualAmount, BillingTypes.MoneyView money) {}
