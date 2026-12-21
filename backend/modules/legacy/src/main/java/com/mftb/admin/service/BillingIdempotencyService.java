/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属专有软件组成部分，完整许可见仓库根目录 LICENSE。
 */
package com.mftb.admin.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.mftb.admin.entity.SysUser;
import com.mftb.admin.security.MerchantPrincipal;
import com.mftb.admin.service.support.BillingException;
import lombok.RequiredArgsConstructor;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Supplier;

/** 与业务写入共用事务的持久幂等档案；成功重放先复核权限，不要求当前报价版本仍相同。 */
@Service
@RequiredArgsConstructor
public class BillingIdempotencyService {
    private final JdbcTemplate jdbc;
    private final ObjectMapper mapper;
    private final BillingMetadataService metadata;
    private static final Set<String> OPERATIONS = Set.of("AD_STAR_ORDER", "AD_REVIVE_ORDER", "AD_HOT_ORDER",
        "AD_SIGNBOARD_ORDER", "AD_TRAFFIC_ORDER", "AD_TIMESLOT_ORDER", "AD_NEWSTORE_ORDER",
        "AD_REFUND", "AD_REFUND_PRODUCT", "FIN_RECHARGE", "FIN_TRANSFER", "FIN_DEDUCT", "FIN_MERGE", "FIN_APPROVE", "FIN_REPAY");

    @Transactional(propagation = Propagation.MANDATORY, rollbackFor = Exception.class)
    public <T> T execute(String operation, String key, String currencyCode, Object request,
                         Class<T> responseType, Runnable recheckScope, Supplier<T> action) {
        if (!OPERATIONS.contains(operation) || key == null || !key.matches("[A-Za-z0-9._:-]{1,128}"))
            throw new BillingException(422, "CLIENT_REQUEST_ID_INVALID", "請提供有效且可重用的交易請求編號");
        String principal = principalKey();
        recheckScope.run();
        String hash = fingerprint(request);
        var completed = jdbc.queryForList("SELECT request_hash,currency_code,status,response_json FROM biz_billing_idempotency WHERE principal_key=? AND operation_type=? AND request_key=?", principal, operation, key);
        if (!completed.isEmpty()) return replay(completed, hash, currencyCode, responseType);
        if (metadata.currency(currencyCode).minorUnit() != 2) throw new BillingException(422,"CURRENCY_UNKNOWN","交易幣種精度不受支持");
        try {
            jdbc.update("INSERT INTO biz_billing_idempotency (principal_key,operation_type,request_key,request_hash,currency_code,status) VALUES (?,?,?,?,?,'PROCESSING')",
                    principal, operation, key, hash, currencyCode);
        } catch (DuplicateKeyException conflict) {
            var rows = jdbc.queryForList("SELECT request_hash,currency_code,status,response_json FROM biz_billing_idempotency WHERE principal_key=? AND operation_type=? AND request_key=? FOR UPDATE", principal, operation, key);
            return replay(rows, hash, currencyCode, responseType);
        }
        T response = action.get();
        String json;
        try { json = mapper.writeValueAsString(response); }
        catch (com.fasterxml.jackson.core.JsonProcessingException ex) { throw new BillingException(503, "IDEMPOTENCY_RESULT_UNWRITABLE", "交易結果無法持久化，本次交易已回滾"); }
        JsonNode node = mapper.valueToTree(response);
        String businessNo = node.isTextual() ? node.textValue()
                : node.hasNonNull("orderNo") ? node.get("orderNo").asText()
                : node.hasNonNull("flowNo") ? node.get("flowNo").asText() : null;
        if (jdbc.update("UPDATE biz_billing_idempotency SET status='SUCCEEDED',business_no=?,response_json=?,updated_at=UTC_TIMESTAMP(3) WHERE principal_key=? AND operation_type=? AND request_key=? AND status='PROCESSING'",
                businessNo, json, principal, operation, key) != 1)
            throw new BillingException(409, "IDEMPOTENCY_STATE_CONFLICT", "交易檔案狀態衝突，本次交易已回滾");
        return response;
    }

    private <T> T replay(List<Map<String,Object>> rows, String hash, String currencyCode, Class<T> type) {
        if (rows.size()!=1) throw new BillingException(409,"IDEMPOTENCY_RESULT_PENDING","交易結果尚未確認，請繼續使用原請求編號");
        var row=rows.get(0);
        if (!hash.equals(row.get("request_hash")) || currencyCode==null || !currencyCode.equals(row.get("currency_code")))
            throw new BillingException(409,"IDEMPOTENCY_PAYLOAD_CONFLICT","同一請求編號不能用於不同交易內容");
        if (!"SUCCEEDED".equals(row.get("status"))) throw new BillingException(409,"IDEMPOTENCY_RESULT_PENDING","交易結果尚未確認，不能另建請求重複提交");
        try {
            // 服务端成功档案允许新增只读响应字段；不更改全局 Jackson 或输入校验。
            return mapper.readerFor(type).without(com.fasterxml.jackson.databind.DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES)
                .readValue(String.valueOf(row.get("response_json")));
        } catch (com.fasterxml.jackson.core.JsonProcessingException ex) {
            throw new BillingException(503,"IDEMPOTENCY_RESULT_UNREADABLE","交易成功檔案暫時無法讀取，請勿重新提交");
        }
    }

    static String principalKey() {
        var auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth == null || !auth.isAuthenticated()) throw new BillingException(401, "AUTHENTICATION_REQUIRED", "請先登入");
        if (auth.getDetails() instanceof SysUser user && user.getId() != null) return "staff:" + user.getId();
        if (auth.getDetails() instanceof MerchantPrincipal merchant && merchant.accountId() != null) return "merchant:" + merchant.accountId();
        throw new BillingException(401, "AUTHENTICATION_REQUIRED", "交易主體未就緒");
    }

    String fingerprint(Object request) {
        try {
            byte[] bytes = mapper.writeValueAsBytes(canonical(mapper.valueToTree(request)));
            return java.util.HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
        } catch (com.fasterxml.jackson.core.JsonProcessingException | java.security.NoSuchAlgorithmException ex) {
            throw new BillingException(422, "IDEMPOTENCY_PAYLOAD_INVALID", "交易內容無法生成一致性指紋");
        }
    }
    private JsonNode canonical(JsonNode value) {
        if (value.isObject()) {
            ObjectNode sorted = mapper.createObjectNode();
            List<String> keys = new ArrayList<>();
            value.fieldNames().forEachRemaining(keys::add);
            keys.sort(String::compareTo);
            for (String key : keys) sorted.set(key, canonical(value.get(key)));
            return sorted;
        }
        if (value.isArray()) {
            ArrayNode array = mapper.createArrayNode();
            value.forEach(child -> array.add(canonical(child)));
            return array;
        }
        if (value.isNumber()) return mapper.getNodeFactory().numberNode(value.decimalValue().stripTrailingZeros());
        return value;
    }
}
