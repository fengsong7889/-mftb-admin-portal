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
import java.math.BigDecimal;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;

/** 资金 v2：不改变无新请求头的旧标量响应，金额字符串与真实交易币种成对提交。 */
@RestController
@RequestMapping("/api/fin")
@RequiredArgsConstructor
public class FinBillingController {
    private final ObjectMapper mapper;
    private final Validator validator;
    private final BillingTradeService billing;
    private final BillingMetadataService metadata;
    private final BillingIdempotencyService idempotency;
    private final FinApprovalService approvals;
    private final FinAccountService accounts;
    private final com.mftb.admin.util.ApiRateLimiter rateLimiter;
    private final org.springframework.jdbc.core.JdbcTemplate jdbc;
    private static final Set<String> MONEY_FIELDS=Set.of("virtualAmount","actualTotal","discountAmount","bankAmount","revenueAmount","transferAmount","deductAmount");
    public record Applied(String flowNo,String currencyCode,String territoryCode,BillingTypes.MoneyView money) {}

    @PostMapping(value={"/approvals/recharge","/approvals/transfer","/approvals/deduct","/approvals/merge"},headers="X-Billing-Contract=2")
    @RequirePermission(menu="approval-center",action="create")
    @Transactional(rollbackFor=Exception.class)
    public Result<Applied> apply(@RequestBody JsonNode body,HttpServletRequest http) {
        String type=http.getRequestURI().substring(http.getRequestURI().lastIndexOf('/')+1);
        BillingTradeRequest request=read(body,type);
        String source=source(request),target=target(request),brand=request.getBrand();
        Applied applied=idempotency.execute("FIN_"+type.toUpperCase(java.util.Locale.ROOT),request.getClientRequestId(),request.getExpectedCurrencyCode(),body,
            Applied.class,()->{
                billing.assertScope(source,brand,null);
                if (target!=null) billing.assertScope(target,brand,null);
            },()->{
                billing.resolveFinance(request,source,brand);
                if (target!=null) billing.resolveFinance(request,target,brand);
                if (request instanceof RechargeApplyDTO recharge && Boolean.TRUE.equals(recharge.getIsActual())) {
                    if (recharge.getBankAmount()!=null && recharge.getBankAmount().signum()>0 && !request.billingCurrency().equals(recharge.getReceiptCurrencyCode())) throw invalid("CURRENCY_MISMATCH","銀行憑證幣種與交易幣種不一致");
                    if (!"MOP".equals(request.billingCurrency())) throw invalid("FUNDING_SOURCE_NOT_VERIFIED","本幣實收通道尚未完成財務核驗，不能開啟實收充值");
                    if (recharge.getDeductStores()!=null) for (StoreAmountDTO row:recharge.getDeductStores()) {
                        billing.assertScope(source,brand,row.getStoreId());
                        var currencies=jdbc.queryForList("SELECT currency FROM biz_store WHERE store_code=? AND deleted=0",String.class,row.getStoreId());
                        if (currencies.size()!=1 || !request.billingCurrency().equals(currencies.get(0))) throw invalid("CURRENCY_MISMATCH","門店經營結算幣種與營業額支付幣種不一致");
                    }
                }
                String flow=switch(type) {
                    case "recharge"->approvals.submitRecharge((RechargeApplyDTO)request);
                    case "transfer"->approvals.submitTransfer((TransferApplyDTO)request);
                    case "deduct"->approvals.submitDeduct((DeductApplyDTO)request);
                    case "merge"->approvals.submitMerge((MergeApplyDTO)request);
                    default->throw invalid("BILLING_CONTEXT_REQUIRED","資金操作類型無效");
                };
                Map<String,String> amounts=new LinkedHashMap<>();
                for (String field:MONEY_FIELDS) if (body.hasNonNull(field)) amounts.put(field,new BigDecimal(body.get(field).asText()).setScale(2).toPlainString());
                return new Applied(flow,request.billingCurrency(),request.billingTerritory(),new BillingTypes.MoneyView(request.billingCurrency(),amounts));
            });
        return Result.success(applied);
    }

    @PostMapping(value="/approvals/{flowNo}/approve",headers="X-Billing-Contract=2")
    @RequirePermission(menu="approval-center",action="edit")
    @Transactional(rollbackFor=Exception.class)
    public Result<ApproveResultVO> approve(@PathVariable String flowNo,@RequestBody JsonNode body) {
        if (body == null || !body.isObject()
            || !body.hasNonNull("clientRequestId") || !body.get("clientRequestId").isTextual()
            || !body.hasNonNull("expectedCurrencyCode") || !body.get("expectedCurrencyCode").isTextual()
            || !body.hasNonNull("expectedApprovalVersion") || !body.get("expectedApprovalVersion").isIntegralNumber()
            || !body.get("expectedApprovalVersion").canConvertToInt()
            || body.get("expectedApprovalVersion").intValue() < 0 || body.get("expectedApprovalVersion").intValue() > 2
            || !body.hasNonNull("expectedNodeKey") || !body.get("expectedNodeKey").isTextual()
            || !Set.of("biz","ops","fin").contains(body.get("expectedNodeKey").asText()))
            throw invalid("BILLING_CONTEXT_REQUIRED","審批版本與節點斷言不完整");
        if (!rateLimiter.tryAcquire("fin:approve",10,60000L)) throw invalid("APPROVAL_RATE_LIMIT","審批操作過於頻繁，請稍後再試");
        FinApprovalVO original=approvals.detail(flowNo);
        if (!Set.of("recharge","transfer","deduct","merge").contains(original.getApprovalType()))
            throw invalid("APPROVAL_TYPE_INVALID","此幣種契約只處理資金審批");
        if (original.getCurrencyCode() == null)
            throw new BillingException(503,"CURRENCY_SNAPSHOT_REQUIRED","原申請幣種快照缺失");
        if (!original.getCurrencyCode().equals(body.get("expectedCurrencyCode").asText())) throw invalid("CURRENCY_MISMATCH","審批幣種與原申請不一致");
        Map<String,Object> payload=Map.of("flowNo",flowNo,"request",body);
        return Result.success(idempotency.execute("FIN_APPROVE",body.get("clientRequestId").asText(),original.getCurrencyCode(),payload,
            ApproveResultVO.class,()->{
                billing.assertScope(original.getGroupId(),original.getBrand(),null);
                if ("transfer".equals(original.getApprovalType()) || "merge".equals(original.getApprovalType())) {
                    Object target = original.getExtra() == null ? null : original.getExtra().get(
                        "transfer".equals(original.getApprovalType()) ? "toGroupId" : "targetGroupId");
                    if (!(target instanceof String targetGroup) || targetGroup.isBlank())
                        throw invalid("BILLING_CONTEXT_REQUIRED","原申請缺少目標集團");
                    billing.assertScope(targetGroup,original.getBrand(),null);
                }
            },()->approvals.approve(flowNo,body.get("expectedApprovalVersion").asLong(),body.get("expectedNodeKey").asText())));
    }

    @GetMapping(value="/accounts/balance",headers="X-Billing-Contract=2")
    @RequirePermission(menu="account-balance",anyOf={"ad-sales","promotion-sales-config"})
    public Result<FinAccountBalanceVO> balance(@RequestParam String groupId,@RequestParam String brand,
        @RequestParam String territoryCode,@RequestParam String expectedCurrencyCode) {
        billing.assertScope(groupId,brand,null);
        var territory=metadata.territory(territoryCode);
        if (!territory.currencyCode().equals(expectedCurrencyCode)) throw invalid("CURRENCY_MISMATCH","交易地區與錢包幣種不一致");
        FinAccountBalanceVO balance=accounts.getBalance(groupId,brand,territory.currencyCode());
        balance.setTerritoryCode(territoryCode);
        return Result.success(balance);
    }
    /** 操作原钱包，不受当前市场开关影响；绝不以缺失币种回退冻结 MOP。 */
    @PutMapping(value="/accounts/{groupId}/freeze",headers="X-Billing-Contract=2")
    @RequirePermission(menu="account-balance",action="edit")
    public Result<Void> freeze(@PathVariable String groupId,@RequestParam String brand,@RequestParam String currencyCode) {
        billing.assertScope(groupId,brand,null);
        metadata.currency(currencyCode);
        accounts.freeze(groupId,brand,currencyCode);
        return Result.success("賬戶已凍結",null);
    }
    @PutMapping(value="/accounts/{groupId}/unfreeze",headers="X-Billing-Contract=2")
    @RequirePermission(menu="account-balance",action="edit")
    public Result<Void> unfreeze(@PathVariable String groupId,@RequestParam String brand,@RequestParam String currencyCode) {
        billing.assertScope(groupId,brand,null);
        metadata.currency(currencyCode);
        accounts.unfreeze(groupId,brand,currencyCode);
        return Result.success("賬戶已解凍",null);
    }

    private BillingTradeRequest read(JsonNode body,String type) {
        if (!body.isObject()) throw invalid("BILLING_CONTEXT_REQUIRED","交易內容格式無效");
        for (String field:new String[]{"territoryCode","expectedCurrencyCode","expectedContextVersion","clientRequestId","brand"})
            if (!body.hasNonNull(field) || !body.get(field).isTextual() || body.get(field).asText().isBlank()) throw invalid("BILLING_CONTEXT_REQUIRED","資金交易上下文不完整");
        for (String field:MONEY_FIELDS) if (body.hasNonNull(field)) money(body.get(field));
        for (String rows:new String[]{"deductStores","repayStores"}) if (body.hasNonNull(rows)) {
            if (!body.get(rows).isArray()) throw invalid("BILLING_CONTEXT_REQUIRED","門店金額明細格式無效");
            for (JsonNode row:body.get(rows)) if (!row.hasNonNull("amount")) throw invalid("AMOUNT_INVALID","門店金額缺失"); else money(row.get("amount"));
        }
        if ("recharge".equals(type) && body.hasNonNull("payMethod") && !Set.of("bank","mixed","revenue").contains(body.get("payMethod").asText()))
            throw invalid("PAY_METHOD_INVALID","新充值接口僅支持 bank、mixed 或 revenue");
        try {
            BillingTradeRequest request=switch(type) {
                case "recharge"->mapper.treeToValue(body,RechargeApplyDTO.class);
                case "transfer"->mapper.treeToValue(body,TransferApplyDTO.class);
                case "deduct"->mapper.treeToValue(body,DeductApplyDTO.class);
                case "merge"->mapper.treeToValue(body,MergeApplyDTO.class);
                default->throw invalid("BILLING_CONTEXT_REQUIRED","資金操作類型無效");
            };
            if (!validator.validate(request).isEmpty()) throw invalid("BILLING_CONTEXT_REQUIRED","資金字段校驗失敗");
            return request;
        } catch(com.fasterxml.jackson.core.JsonProcessingException ex) { throw invalid("BILLING_CONTEXT_REQUIRED","資金字段格式無效"); }
    }
    private static void money(JsonNode value) {
        if (!value.isTextual() || !value.asText().matches("(?:0|[1-9][0-9]{0,15})(?:\\.[0-9]{1,2})?"))
            throw invalid("AMOUNT_SCALE_INVALID","交易金額必須使用最多兩位小數的十進制字符串");
    }
    private static String source(BillingTradeRequest request) {
        if (request instanceof RechargeApplyDTO r) return r.getGroupId();
        if (request instanceof TransferApplyDTO r) return r.getFromGroupId();
        if (request instanceof DeductApplyDTO r) return r.getGroupId();
        if (request instanceof MergeApplyDTO r) return r.getSourceGroupId();
        throw invalid("BILLING_CONTEXT_REQUIRED","資金操作類型無效");
    }
    private static String target(BillingTradeRequest request) {
        if (request instanceof TransferApplyDTO r) return r.getToGroupId();
        if (request instanceof MergeApplyDTO r) return r.getTargetGroupId();
        return null;
    }
    private static BillingException invalid(String reason,String message) { return new BillingException(422,reason,message); }
}
