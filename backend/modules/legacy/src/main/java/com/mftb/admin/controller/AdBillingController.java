/* Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属专有软件组成部分，完整许可见仓库根目录 LICENSE。 */
package com.mftb.admin.controller;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.mftb.admin.annotation.RequirePermission;
import com.mftb.admin.common.Result;
import com.mftb.admin.dto.*;
import com.mftb.admin.service.*;
import com.mftb.admin.service.support.BillingException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Validator;
import lombok.RequiredArgsConstructor;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import java.util.Map;

/** v2 明确请求头才切换对象响应与交易断言；旧接口保持原路径、权限和响应。 */
@RestController
@RequestMapping("/api/ad/sales")
@RequiredArgsConstructor
public class AdBillingController {
    private final ObjectMapper mapper;
    private final Validator validator;
    private final BillingTradeService billing;
    private final BillingIdempotencyService idempotency;
    private final AdSalesHotService hot;
    private final AdSalesReviveService revive;
    private final AdSalesTimeSlotService timeslot;
    private final AdSalesStarService star;
    private final AdSalesSignboardService signboard;
    private final AdSalesTrafficService traffic;
    private final AdSalesNewStoreService newstore;

    @PostMapping(value={"/star/quote","/hot/quote","/revive/quote","/signboard/quote","/traffic/quote","/timeslot/quote"},headers="X-Billing-Contract=2")
    @RequirePermission(menu="ad-sales",action="create",anyOf="promotion-sales-config")
    @Transactional(readOnly=true)
    public Result<AdBillingQuoteVO> quote(@RequestBody JsonNode body,HttpServletRequest http) {
        String type=type(http);
        BillingTradeRequest request=read(body,type,false);
        String group=group(request),store=store(request);
        billing.assertScope(group,request.getBrand(),store);
        Long id=pricingId(request);
        String brand=billing.pricingBrand(type,id,request.getBrand(),group);
        billing.resolveQuote(request,group,brand,store,type,id);
        return Result.success(quote(type,request));
    }

    @PostMapping(value={"/star/order","/hot/order","/revive/order","/signboard/order","/traffic/order","/timeslot/order"},headers="X-Billing-Contract=2")
    @RequirePermission(menu="ad-sales",action="create",anyOf="promotion-sales-config")
    @Transactional(rollbackFor=Exception.class)
    public Result<AdOrderVO> order(@RequestBody JsonNode body,HttpServletRequest http) {
        String type=type(http);
        BillingTradeRequest request=read(body,type,true);
        String group=group(request),store=store(request);
        // 成功重放只复核权限和原请求资源范围，不因定价或配置后来变更而第二次扣款。
        AdOrderVO response=idempotency.execute(operation(type),request.getClientRequestId(),request.getExpectedCurrencyCode(),body,
            AdOrderVO.class,()->billing.assertScope(group,request.getBrand(),store),()->{
                Long id=pricingId(request);
                String brand=billing.pricingBrand(type,id,request.getBrand(),group);
                billing.resolveOrder(request,group,brand,store,type,id);
                AdBillingQuoteVO quote=quote(type,request);
                if (!quote.quotedPricingFingerprint().equals(request.getQuotedPricingFingerprint())
                    || quote.actualAmount().compareTo(request.getExpectedAmount())!=0)
                    throw new BillingException(409,"QUOTE_CHANGED","報價或付款金額已變更，請重新確認");
                return switch(type) {
                    case "hot"->hot.placeOrder((AdHotOrderRequest)request);
                    case "revive"->revive.placeOrder((AdReviveOrderRequest)request);
                    case "timeslot"->timeslot.placeOrder((AdTimeSlotOrderRequest)request);
                    case "star"->star.placeOrder((AdStarOrderRequest)request);
                    case "signboard"->signboard.placeOrder((AdSignboardOrderRequest)request);
                    case "traffic"->traffic.placeOrder((AdTrafficOrderRequest)request);
                    default->throw invalid("交易類型不受支持");
                };
            });
        return Result.success("下單成功",response);
    }
    @PostMapping(value="/newstore/order",headers="X-Billing-Contract=2")
    @RequirePermission(menu="ad-sales",action="create",anyOf="promotion-sales-config")
    @Transactional(rollbackFor=Exception.class)
    public Result<AdOrderVO> newstore(@RequestBody JsonNode body) {
        for (String field:new String[]{"territoryCode","expectedCurrencyCode","expectedContextVersion","clientRequestId","brand"})
            if (!body.hasNonNull(field) || !body.get(field).isTextual() || body.get(field).asText().isBlank()) throw invalid("新店交易上下文不完整");
        if (!body.hasNonNull("expectedAmount") || !body.get("expectedAmount").isTextual()
            || !("0".equals(body.get("expectedAmount").asText()) || "0.00".equals(body.get("expectedAmount").asText()))) throw invalid("新店零元訂單必須明確確認 0.00");
        AdNewStoreOrderRequest request;
        try { request=mapper.treeToValue(body,AdNewStoreOrderRequest.class); }
        catch(com.fasterxml.jackson.core.JsonProcessingException ex) { throw invalid("新店交易字段格式無效"); }
        if (!validator.validate(request).isEmpty()) throw invalid("新店交易字段校驗失敗");
        return Result.success(idempotency.execute("AD_NEWSTORE_ORDER",request.getClientRequestId(),request.getExpectedCurrencyCode(),body,AdOrderVO.class,
            ()->billing.assertScope(request.getGroupCode(),request.getBrand(),request.getStoreCode()),()->{
                billing.resolveFinance(request,request.getGroupCode(),request.getBrand());
                billing.requireAlgorithmBrand(request.getAlgoId(),request.getBrand());
                return newstore.placeOrder(request);
            }));
    }

    private AdBillingQuoteVO quote(String type,BillingTradeRequest request) {
        return switch(type) {
            case "hot"->hot.billingQuote((AdHotOrderRequest)request);
            case "revive"->revive.quote((AdReviveOrderRequest)request);
            case "timeslot"->timeslot.quote((AdTimeSlotOrderRequest)request);
            case "star"->star.quote((AdStarOrderRequest)request);
            case "signboard"->signboard.quote((AdSignboardOrderRequest)request);
            case "traffic"->traffic.quote((AdTrafficOrderRequest)request);
            default->throw invalid("交易類型不受支持");
        };
    }
    private BillingTradeRequest read(JsonNode body,String type,boolean writing) {
        if (!body.isObject()) throw invalid("交易內容格式無效");
        for (String field:new String[]{"territoryCode","expectedCurrencyCode","expectedContextVersion","brand"})
            if (!body.hasNonNull(field) || !body.get(field).isTextual() || body.get(field).asText().isBlank()) throw invalid("交易上下文不完整");
        if (writing) {
            if (!body.hasNonNull("clientRequestId") || !body.get("clientRequestId").isTextual()) throw invalid("缺少交易請求編號");
            if (!body.hasNonNull("quotedPricingFingerprint") || !body.get("quotedPricingFingerprint").isTextual()
                || !body.get("quotedPricingFingerprint").asText().matches("[0-9a-f]{64}")) throw invalid("缺少有效報價指紋");
            if (!body.hasNonNull("expectedAmount") || !body.get("expectedAmount").isTextual()
                || !body.get("expectedAmount").asText().matches("(?:0|[1-9][0-9]{0,15})(?:\\.[0-9]{1,2})?"))
                throw new BillingException(422,"AMOUNT_SCALE_INVALID","付款金額必須使用最多兩位小數的十進制字符串");
        }
        try {
            BillingTradeRequest request=switch(type) {
                case "hot"->mapper.treeToValue(body,AdHotOrderRequest.class);
                case "revive"->mapper.treeToValue(body,AdReviveOrderRequest.class);
                case "timeslot"->mapper.treeToValue(body,AdTimeSlotOrderRequest.class);
                case "star"->mapper.treeToValue(body,AdStarOrderRequest.class);
                case "signboard"->mapper.treeToValue(body,AdSignboardOrderRequest.class);
                case "traffic"->mapper.treeToValue(body,AdTrafficOrderRequest.class);
                default->throw invalid("交易類型不受支持");
            };
            if (!validator.validate(request).isEmpty()) throw invalid("交易字段校驗失敗");
            if (pricingId(request)==null) throw invalid("必須明確指定定價 ID");
            return request;
        } catch(com.fasterxml.jackson.core.JsonProcessingException ex) { throw invalid("交易字段格式無效"); }
    }
    private static Long pricingId(BillingTradeRequest request) {
        if (request instanceof AdHotOrderRequest r) {
            if (r.getPricingId()==null || !r.getPricingId().equals(r.getAlgoId())) throw invalid("人气商家 pricingId 必須與 algoId 一致");
            return r.getPricingId();
        }
        if (request instanceof AdReviveOrderRequest r) return r.getPricingId();
        if (request instanceof AdTimeSlotOrderRequest r) return r.getPricingId();
        if (request instanceof AdStarOrderRequest r) return r.getPricingId();
        if (request instanceof AdSignboardOrderRequest r) return r.getPricingId();
        if (request instanceof AdTrafficOrderRequest r) return r.getPricingId();
        throw invalid("交易類型不受支持");
    }
    private static String group(BillingTradeRequest request) {
        if (request instanceof AdHotOrderRequest r) return r.getGroupCode();
        if (request instanceof AdReviveOrderRequest r) return r.getGroupCode();
        if (request instanceof AdTimeSlotOrderRequest r) return r.getGroupCode();
        if (request instanceof AdStarOrderRequest r) return r.getGroupCode();
        if (request instanceof AdSignboardOrderRequest r) return r.getGroupCode();
        if (request instanceof AdTrafficOrderRequest r) return r.getGroupCode();
        throw invalid("交易類型不受支持");
    }
    private static String store(BillingTradeRequest request) {
        if (request instanceof AdHotOrderRequest r) return r.getStoreCode();
        if (request instanceof AdReviveOrderRequest r) return r.getStoreCode();
        if (request instanceof AdTimeSlotOrderRequest r) return r.getStoreCode();
        if (request instanceof AdStarOrderRequest r) return r.getStoreCode();
        if (request instanceof AdSignboardOrderRequest r) return r.getStoreCode();
        if (request instanceof AdTrafficOrderRequest r) return r.getStoreCode();
        throw invalid("交易類型不受支持");
    }
    private static String type(HttpServletRequest http) {
        String path=http.getRequestURI();
        if (path.endsWith("/hot/order") || path.endsWith("/hot/quote")) return "hot";
        if (path.endsWith("/revive/order") || path.endsWith("/revive/quote")) return "revive";
        if (path.endsWith("/timeslot/order") || path.endsWith("/timeslot/quote")) return "timeslot";
        if (path.endsWith("/star/order") || path.endsWith("/star/quote")) return "star";
        if (path.endsWith("/signboard/order") || path.endsWith("/signboard/quote")) return "signboard";
        if (path.endsWith("/traffic/order") || path.endsWith("/traffic/quote")) return "traffic";
        throw invalid("交易類型不受支持");
    }
    private static String operation(String type) { return Map.of("hot","AD_HOT_ORDER","revive","AD_REVIVE_ORDER","timeslot","AD_TIMESLOT_ORDER","star","AD_STAR_ORDER","signboard","AD_SIGNBOARD_ORDER","traffic","AD_TRAFFIC_ORDER").get(type); }
    private static BillingException invalid(String message) { return new BillingException(422,"BILLING_CONTEXT_REQUIRED",message); }
}
