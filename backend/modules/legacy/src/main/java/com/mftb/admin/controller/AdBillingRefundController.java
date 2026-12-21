/* Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属专有软件组成部分，完整许可见仓库根目录 LICENSE。 */
package com.mftb.admin.controller;

import com.fasterxml.jackson.databind.JsonNode;
import com.mftb.admin.annotation.RequirePermission;
import com.mftb.admin.common.Result;
import com.mftb.admin.dto.AdOrderDetailVO;
import com.mftb.admin.service.AdOrderService;
import com.mftb.admin.service.BillingIdempotencyService;
import com.mftb.admin.service.support.BillingException;
import com.mftb.admin.util.ApiRateLimiter;
import lombok.RequiredArgsConstructor;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import java.util.Map;
import java.util.Set;

/** 历史退款只认原单币种，不携带当前国家/地区版本，也不接受客户端指定退款金额。 */
@RestController
@RequestMapping("/api/ad/orders")
@RequiredArgsConstructor
public class AdBillingRefundController {
    private final AdOrderService orders;
    private final BillingIdempotencyService idempotency;
    private final ApiRateLimiter rateLimiter;
    @PostMapping(value="/{orderNo}/refund",headers="X-Billing-Contract=2")
    @RequirePermission(menu="promotion-sales-config",action="edit")
    @Transactional(rollbackFor=Exception.class)
    public Result<AdOrderDetailVO> refund(@PathVariable String orderNo,@RequestBody JsonNode body) {
        return perform(orderNo,null,body);
    }
    @PostMapping(value="/{orderNo}/refund-product",headers="X-Billing-Contract=2")
    @RequirePermission(menu="promotion-sales-config",action="edit")
    @Transactional(rollbackFor=Exception.class)
    public Result<AdOrderDetailVO> product(@PathVariable String orderNo,@RequestParam String productId,@RequestBody JsonNode body) {
        return perform(orderNo,productId,body);
    }
    private Result<AdOrderDetailVO> perform(String orderNo,String productId,JsonNode body) {
        if (body == null || !body.isObject()
            || !body.hasNonNull("clientRequestId") || !body.get("clientRequestId").isTextual()
            || body.get("clientRequestId").asText().isBlank()
            || !body.hasNonNull("expectedCurrencyCode") || !body.get("expectedCurrencyCode").isTextual())
            throw new BillingException(422,"BILLING_CONTEXT_REQUIRED","退款請求缺少原單幣種和請求編號");
        Set<String> fields = Set.of("clientRequestId", "expectedCurrencyCode");
        body.fieldNames().forEachRemaining(field -> {
            if (!fields.contains(field)) throw new BillingException(422,"REFUND_PAYLOAD_INVALID","退款只接受原單幣種和請求編號，金額由服務端裁決");
        });
        if (productId != null && productId.isBlank())
            throw new BillingException(422,"REFUND_PAYLOAD_INVALID","請指定有效的退款商品");
        if (!rateLimiter.tryAcquire("ad:refund",5,60000L)) throw new BillingException(422,"REFUND_RATE_LIMIT","退款操作過於頻繁，請稍後再試");
        AdOrderDetailVO original=orders.detail(orderNo);
        if (original.getCurrencyCode() == null)
            throw new BillingException(503,"CURRENCY_SNAPSHOT_REQUIRED","原訂單幣種快照缺失，不能按當前地區推算退款");
        Map<String,Object> payload=new java.util.LinkedHashMap<>();
        payload.put("orderNo",orderNo);
        payload.put("productId",productId);
        payload.put("request",body);
        AdOrderDetailVO result=idempotency.execute(productId==null?"AD_REFUND":"AD_REFUND_PRODUCT",body.get("clientRequestId").asText(),original.getCurrencyCode(),payload,
            AdOrderDetailVO.class,()->orders.detail(orderNo),()->{
                if (!original.getCurrencyCode().equals(body.get("expectedCurrencyCode").asText())) throw new BillingException(422,"CURRENCY_MISMATCH","退款幣種必須與原訂單一致");
                return productId==null?orders.refund(orderNo):orders.refundProduct(orderNo,productId);
            });
        return Result.success("退款成功",result);
    }
}
