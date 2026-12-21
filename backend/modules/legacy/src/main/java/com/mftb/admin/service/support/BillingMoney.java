/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属专有软件组成部分，完整许可见仓库根目录 LICENSE。
 */
package com.mftb.admin.service.support;

import com.mftb.admin.dto.BillingTypes.MoneyView;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;

/** 只在旧接口兼容入口使用 LEGACY_MOP；新交易必须使用已解析的真实币种。 */
public final class BillingMoney {
    public static final String LEGACY_MOP = "MOP";
    private BillingMoney() {}
    public static MoneyView view(String currencyCode, Map<String, BigDecimal> amounts) {
        if (currencyCode == null) throw new BillingException(422,"CURRENCY_UNKNOWN","單據幣種快照缺失");
        Map<String, String> values = new LinkedHashMap<>();
        amounts.forEach((key, value) -> values.put(key, value == null ? null : value.setScale(2, RoundingMode.UNNECESSARY).toPlainString()));
        return new MoneyView(currencyCode, Collections.unmodifiableMap(values));
    }
}
