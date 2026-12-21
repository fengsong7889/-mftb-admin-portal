/* Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属专有软件组成部分，完整许可见仓库根目录 LICENSE。 */
package com.mftb.admin.service.support;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.JsonNode;
import com.mftb.admin.dto.AdBillingQuoteVO;
import com.mftb.admin.dto.BillingTradeRequest;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;

/** 只读报价元数据与指纹。任何选购项、规则、赠送和交易币种变化都会使旧报价失效。 */
public final class AdBillingQuoteSupport {
    private static final ObjectMapper MAPPER = new ObjectMapper().findAndRegisterModules();
    private static final Set<String> ASSERTIONS = Set.of("clientRequestId", "quotedPricingFingerprint", "expectedAmount", "expectedContextVersion", "resolvedContext");
    private AdBillingQuoteSupport() {}
    public static AdBillingQuoteVO build(Long id, Object pricing, BillingTradeRequest request,
        BigDecimal original, BigDecimal discounted, BigDecimal gift, BigDecimal actual) {
        String currency = request.billingCurrency();
        String territory = request.billingTerritory();
        Map<String,BigDecimal> amounts = new java.util.LinkedHashMap<>();
        amounts.put("originalAmount",original);
        amounts.put("discountedAmount",discounted);
        amounts.put("giftAmount",gift);
        amounts.put("actualAmount",actual);
        JsonNode selection = MAPPER.valueToTree(request);
        ASSERTIONS.forEach(key -> { if (selection.isObject()) ((com.fasterxml.jackson.databind.node.ObjectNode)selection).remove(key); });
        Map<String,Object> material = new TreeMap<>();
        material.put("currencyCode",currency);
        material.put("territoryCode",territory);
        material.put("pricing",MAPPER.valueToTree(pricing));
        material.put("selection",selection);
        material.put("amounts",amounts);
        try {
            String normalized = MAPPER.writeValueAsString(material);
            String hash = java.util.HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(normalized.getBytes(StandardCharsets.UTF_8)));
            return new AdBillingQuoteVO(id,currency,territory,request.getResolvedContext()==null?null:request.getResolvedContext().contextVersion(),hash,
                original,discounted,gift,actual,BillingMoney.view(currency,amounts));
        } catch (com.fasterxml.jackson.core.JsonProcessingException | java.security.NoSuchAlgorithmException ex) {
            throw new BillingException(422,"QUOTE_INVALID","無法生成一致性報價");
        }
    }
    public static void assertAmount(BillingTradeRequest request, BigDecimal amount) {
        if (request.getExpectedAmount()!=null && request.getExpectedAmount().compareTo(amount)!=0)
            throw new BillingException(409,"QUOTE_CHANGED","付款金額已變更，請重新確認報價");
    }
}
