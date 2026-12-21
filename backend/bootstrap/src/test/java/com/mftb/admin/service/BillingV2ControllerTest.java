/* Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属专有软件组成部分，完整许可见仓库根目录 LICENSE。 */
package com.mftb.admin.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.mftb.admin.annotation.RequirePermission;
import com.mftb.admin.controller.AdBillingController;
import com.mftb.admin.controller.AdBillingRefundController;
import com.mftb.admin.controller.AdOrderController;
import com.mftb.admin.controller.FinBillingController;
import com.mftb.admin.dto.AdBillingQuoteVO;
import com.mftb.admin.dto.AdHotOrderRequest;
import com.mftb.admin.dto.AdOrderDetailVO;
import com.mftb.admin.dto.AdOrderVO;
import com.mftb.admin.dto.AdReviveOrderRequest;
import com.mftb.admin.dto.AdSignboardOrderRequest;
import com.mftb.admin.dto.AdStarOrderRequest;
import com.mftb.admin.dto.AdTimeSlotOrderRequest;
import com.mftb.admin.dto.AdTrafficOrderRequest;
import com.mftb.admin.dto.ApproveResultVO;
import com.mftb.admin.dto.FinApprovalVO;
import com.mftb.admin.service.support.BillingException;
import com.mftb.admin.service.support.BillingMoney;
import com.mftb.admin.util.ApiRateLimiter;
import jakarta.validation.Validator;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.math.BigDecimal;
import java.util.Map;
import java.util.Set;
import java.util.function.Supplier;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** 控制器编排契约；真实销售计价和 MySQL 事务另有独立回归，不能由此替代。 */
class BillingV2ControllerTest {
    private final ObjectMapper json = new ObjectMapper().findAndRegisterModules();
    private final Validator validator = mock(Validator.class);
    private final BillingTradeService billing = mock(BillingTradeService.class);
    private final BillingIdempotencyService idempotency = mock(BillingIdempotencyService.class);
    private final AdSalesHotService hot = mock(AdSalesHotService.class);
    private final AdSalesReviveService revive = mock(AdSalesReviveService.class);
    private final AdSalesTimeSlotService timeslot = mock(AdSalesTimeSlotService.class);
    private final AdSalesStarService star = mock(AdSalesStarService.class);
    private final AdSalesSignboardService signboard = mock(AdSalesSignboardService.class);
    private final AdSalesTrafficService traffic = mock(AdSalesTrafficService.class);
    private final AdSalesNewStoreService newstore = mock(AdSalesNewStoreService.class);
    private final AdOrderService orders = mock(AdOrderService.class);
    private final FinApprovalService approvals = mock(FinApprovalService.class);
    private final ApiRateLimiter limiter = mock(ApiRateLimiter.class);
    private final AdBillingController ads = new AdBillingController(json, validator, billing, idempotency,
            hot, revive, timeslot, star, signboard, traffic, newstore);
    private final AdBillingRefundController refunds = new AdBillingRefundController(orders, idempotency, limiter);
    private final BillingMetadataService metadata = mock(BillingMetadataService.class);
    private final FinAccountService accounts = mock(FinAccountService.class);
    private final FinBillingController finance = new FinBillingController(json, validator, billing,
            metadata, idempotency, approvals, accounts, limiter, mock(JdbcTemplate.class));

    @BeforeEach
    void setUp() {
        when(validator.validate(any())).thenReturn(Set.of());
        when(limiter.tryAcquire(anyString(), anyInt(), anyLong())).thenReturn(true);
    }

    private void executeCallbacks() {
        doAnswer(call -> {
            call.getArgument(5, Runnable.class).run();
            return call.getArgument(6, Supplier.class).get();
        }).when(idempotency).execute(anyString(), anyString(), anyString(), any(), any(), any(), any());
    }

    private ObjectNode trade() {
        return json.createObjectNode().put("territoryCode", "MO").put("expectedCurrencyCode", "MOP")
                .put("expectedContextVersion", "18").put("brand", "flashBee")
                .put("groupCode", "G1").put("algoId", 25).put("pricingId", 25);
    }

    private ObjectNode trade(String type) {
        ObjectNode body = trade();
        // 这两类仅接受定价 ID，不带其它广告类型的算法字段。
        if ("traffic".equals(type) || "timeslot".equals(type)) body.remove("algoId");
        return body;
    }

    private MockHttpServletRequest request(String type, String action) {
        return new MockHttpServletRequest("POST", "/api/ad/sales/" + type + "/" + action);
    }

    private void quote(String type, String fingerprint) {
        AdBillingQuoteVO quote = new AdBillingQuoteVO(25L, "MOP", "MO", "18", fingerprint,
                new BigDecimal("100.00"), new BigDecimal("100.00"), BigDecimal.ZERO, new BigDecimal("100.00"),
                BillingMoney.view("MOP", Map.of("actualAmount", new BigDecimal("100.00"))));
        when(billing.pricingBrand(type, 25L, "flashBee", "G1")).thenReturn("flashBee");
        switch (type) {
            case "hot" -> when(hot.billingQuote(any(AdHotOrderRequest.class))).thenReturn(quote);
            case "revive" -> when(revive.quote(any(AdReviveOrderRequest.class))).thenReturn(quote);
            case "timeslot" -> when(timeslot.quote(any(AdTimeSlotOrderRequest.class))).thenReturn(quote);
            case "star" -> when(star.quote(any(AdStarOrderRequest.class))).thenReturn(quote);
            case "signboard" -> when(signboard.quote(any(AdSignboardOrderRequest.class))).thenReturn(quote);
            case "traffic" -> when(traffic.quote(any(AdTrafficOrderRequest.class))).thenReturn(quote);
            default -> fail("未知广告类型");
        }
    }

    @ParameterizedTest
    @ValueSource(strings = {"star", "revive", "hot", "signboard", "traffic", "timeslot"})
    void sixQuotesUseExplicitPricingAndReadOnlyResolutionWithoutIdempotency(String type) {
        quote(type, "a".repeat(64));
        var result = ads.quote(trade(type), request(type, "quote")).getData();
        assertEquals("MOP", result.currencyCode());
        assertEquals("100.00", result.money().amounts().get("actualAmount"));
        verify(billing).assertScope("G1", "flashBee", null);
        verify(billing).resolveQuote(any(), eq("G1"), eq("flashBee"), isNull(), eq(type), eq(25L));
        verify(billing, never()).resolveOrder(any(), any(), any(), any(), any(), any());
        verifyNoInteractions(idempotency, newstore);
    }

    @ParameterizedTest
    @ValueSource(strings = {"star", "revive", "hot", "signboard", "traffic", "timeslot"})
    void changedQuotePreventsEverySalesServiceFromPlacingOrder(String type) {
        executeCallbacks();
        quote(type, "b".repeat(64));
        var body = trade(type).put("clientRequestId", "order-1").put("quotedPricingFingerprint", "a".repeat(64))
                .put("expectedAmount", "100.00");
        var error = assertThrows(BillingException.class, () -> ads.order(body, request(type, "order")));
        assertEquals(409, error.status());
        assertEquals("QUOTE_CHANGED", error.reason());
        verify(hot, never()).placeOrder(any());
        verify(revive, never()).placeOrder(any());
        verify(timeslot, never()).placeOrder(any());
        verify(star, never()).placeOrder(any());
        verify(signboard, never()).placeOrder(any());
        verify(traffic, never()).placeOrder(any());
    }

    @Test
    void hotPricingIdMismatchAndNumericAmountAreRejectedBeforeBusiness() {
        var badId = trade().put("pricingId", 26);
        assertThrows(BillingException.class, () -> ads.quote(badId, request("hot", "quote")));
        var body = trade().put("clientRequestId", "order-1").put("quotedPricingFingerprint", "a".repeat(64))
                .put("expectedAmount", 100);
        assertEquals("AMOUNT_SCALE_INVALID", assertThrows(BillingException.class,
                () -> ads.order(body, request("hot", "order"))).reason());
        verifyNoInteractions(billing, idempotency, hot);
    }

    @Test
    void successfulOrderReplayDoesNotResolveCurrentMarketOrRequote() {
        var archived = new AdOrderVO();
        archived.setOrderNo("DD1001");
        archived.setCurrencyCode("MOP");
        doAnswer(call -> {
            call.getArgument(5, Runnable.class).run();
            return archived;
        }).when(idempotency).execute(anyString(), anyString(), anyString(), any(), eq(AdOrderVO.class), any(), any());
        var body = trade().put("clientRequestId", "order-1").put("quotedPricingFingerprint", "a".repeat(64))
                .put("expectedAmount", "100.00");
        assertSame(archived, ads.order(body, request("hot", "order")).getData());
        verify(billing).assertScope("G1", "flashBee", null);
        verifyNoMoreInteractions(billing);
        verifyNoInteractions(hot, revive, star, signboard, traffic, timeslot);
    }

    private AdOrderDetailVO original() {
        var original = new AdOrderDetailVO();
        original.setOrderNo("DD1001");
        original.setCurrencyCode("MOP");
        original.setTerritoryCode("MO");
        when(orders.detail("DD1001")).thenReturn(original);
        when(orders.refund("DD1001")).thenReturn(original);
        when(orders.refundProduct("DD1001", "P1")).thenReturn(original);
        return original;
    }

    private ObjectNode refundBody() {
        return json.createObjectNode().put("clientRequestId", "refund-1").put("expectedCurrencyCode", "MOP");
    }

    @Test
    void refundUsesOriginalSnapshotAndRejectsCurrencyMismatchOrClientAmount() {
        executeCallbacks();
        assertSame(original(), refunds.refund("DD1001", refundBody()).getData());
        verify(orders, times(2)).detail("DD1001");
        verifyNoInteractions(billing);
        assertEquals("CURRENCY_MISMATCH", assertThrows(BillingException.class,
                () -> refunds.refund("DD1001", refundBody().put("expectedCurrencyCode", "USD"))).reason());
        assertEquals("REFUND_PAYLOAD_INVALID", assertThrows(BillingException.class,
                () -> refunds.refund("DD1001", refundBody().put("refundAmount", "999.00"))).reason());
        verify(orders, times(1)).refund("DD1001");
    }

    @Test
    void refundReplayRechecksOriginalOrderButDoesNotRefundAgain() {
        var original = original();
        doAnswer(call -> {
            call.getArgument(5, Runnable.class).run();
            return original;
        }).when(idempotency).execute(anyString(), anyString(), anyString(), any(), eq(AdOrderDetailVO.class), any(), any());
        assertSame(original, refunds.product("DD1001", "P1", refundBody()).getData());
        verify(orders, times(2)).detail("DD1001");
        verify(orders, never()).refundProduct(anyString(), anyString());
    }

    @Test
    void v2HeaderSelectsRefundControllerAndNoHeaderPreservesLegacyEndpoint() throws Exception {
        executeCallbacks();
        original();
        var legacy = new AdOrderController(orders, limiter, mock(AdOrderPromotionReportService.class));
        var mvc = MockMvcBuilders.standaloneSetup(legacy, refunds).build();
        mvc.perform(post("/api/ad/orders/DD1001/refund")).andExpect(status().isOk());
        verifyNoInteractions(idempotency);
        mvc.perform(post("/api/ad/orders/DD1001/refund").header("X-Billing-Contract", "2")
                .contentType("application/json").content(refundBody().toString())).andExpect(status().isOk());
        verify(idempotency).execute(eq("AD_REFUND"), eq("refund-1"), eq("MOP"), any(), eq(AdOrderDetailVO.class), any(), any());
        var permission = AdBillingRefundController.class.getMethod("refund", String.class,
                com.fasterxml.jackson.databind.JsonNode.class).getAnnotation(RequirePermission.class);
        assertEquals("promotion-sales-config", permission.menu());
        assertEquals("edit", permission.action());
    }

    @Test
    void transferApprovalRechecksBothGroupsAndUsesVersionedNode() {
        executeCallbacks();
        var original = new FinApprovalVO();
        original.setCurrencyCode("MOP");
        original.setGroupId("G1");
        original.setBrand("flashBee");
        original.setApprovalType("transfer");
        original.setExtra(Map.of("toGroupId", "G2"));
        when(approvals.detail("F1")).thenReturn(original);
        var result = ApproveResultVO.of("業務主管審批", false, "運營主管審批");
        when(approvals.approve("F1", 0L, "biz")).thenReturn(result);
        var body = json.createObjectNode().put("clientRequestId", "approve-1").put("expectedCurrencyCode", "MOP")
                .put("expectedApprovalVersion", 0).put("expectedNodeKey", "biz");
        assertSame(result, finance.approve("F1", body).getData());
        verify(billing).assertScope("G1", "flashBee", null);
        verify(billing).assertScope("G2", "flashBee", null);
        assertEquals("BILLING_CONTEXT_REQUIRED", assertThrows(BillingException.class,
                () -> finance.approve("F1", body.put("expectedApprovalVersion", new BigDecimal("18446744073709551616")))).reason());
        verify(approvals, times(1)).approve("F1", 0L, "biz");
    }

    @Test
    void freezeAndUnfreezeUseOriginalCurrencyAfterScopeValidation() {
        finance.freeze("G1","flashBee","CNY");
        finance.unfreeze("G1","flashBee","USD");
        var sequence = inOrder(billing,metadata,accounts);
        sequence.verify(billing).assertScope("G1","flashBee",null);
        sequence.verify(metadata).currency("CNY");
        sequence.verify(accounts).freeze("G1","flashBee","CNY");
        sequence.verify(billing).assertScope("G1","flashBee",null);
        sequence.verify(metadata).currency("USD");
        sequence.verify(accounts).unfreeze("G1","flashBee","USD");
        verify(accounts,never()).freeze(anyString(),anyString());
        verify(accounts,never()).unfreeze(anyString(),anyString());
    }

    @Test
    void foreignWalletCannotBeFrozenOrInspected() {
        doThrow(new BillingException(403,"BILLING_SCOPE_FORBIDDEN","無權訪問"))
            .when(billing).assertScope("G2","flashBee",null);
        assertEquals(403,assertThrows(BillingException.class,()->finance.freeze("G2","flashBee","CNY")).status());
        verifyNoInteractions(metadata,accounts);
    }

    @Test
    void unknownCurrencyDoesNotFallBackToMopWallet() {
        doThrow(new BillingException(422,"CURRENCY_UNKNOWN","未知幣種")).when(metadata).currency("ZZZ");
        assertThrows(BillingException.class,()->finance.unfreeze("G1","flashBee","ZZZ"));
        verifyNoInteractions(accounts);
    }

    @Test
    void detailCopyPreservesMoneyAndEndedApprovalHasNoPendingNode() {
        var order = new AdOrderVO();
        order.setCurrencyCode("USD");
        order.setTerritoryCode("US");
        order.setCurrencySnapshotSource(1);
        order.setActualAmount(new BigDecimal("12.34"));
        var detail = AdOrderDetailVO.from(order);
        assertEquals("USD", detail.getMoney().currencyCode());
        assertEquals("12.34", detail.getMoney().amounts().get("actualAmount"));
        assertEquals("US", detail.getTerritoryCode());
        var approval = new FinApprovalVO();
        approval.setFlowStatus("cancelled");
        approval.setBizApproveStatus("pending");
        assertEquals(3, approval.getApprovalVersion());
        assertNull(approval.getExpectedNodeKey());
    }
}
