/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属专有软件组成部分，完整许可见仓库根目录 LICENSE。
 */
package com.mftb.admin.config;

import com.mftb.admin.config.migration.ContractSpec;
import com.mftb.admin.config.migration.MigrationLock;
import com.mftb.admin.config.migration.SchemaContractProvider;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.core.annotation.Order;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

/** P2 expand/backfill：在广告基础表初始化之后执行，最终 enforce 不在本阶段自动开启。 */
@Slf4j
@Component
@Order(80)
@RequiredArgsConstructor
public class BillingCurrencySnapshots implements SchemaContractProvider {
    public static final String VERSION = "billing:currency-snapshots-v1";
    public static final String SCRIPT = "406_billing_currency_snapshots.sql";
    public static final List<String> TABLES = List.of("biz_fin_account", "biz_fin_risk_config",
        "biz_fin_approval", "biz_fin_batch", "biz_fin_detail", "biz_fin_debt_bill", "biz_fin_debt_repayment",
        "biz_ad_order", "biz_ad_pricing_star", "biz_ad_pricing_revive", "biz_ad_pricing_hot",
        "biz_ad_pricing_signboard", "biz_ad_pricing_traffic", "biz_ad_pricing_timeslot", "biz_gift_record", "biz_gift_consume");
    private static final Set<String> CURRENCY_ONLY = Set.of("biz_fin_account", "biz_fin_risk_config");
    private static final Pattern ADDITION = Pattern.compile("^ALTER TABLE ([a-z_]+) ADD COLUMN ([a-z_]+) .+$", Pattern.DOTALL);
    private final JdbcTemplate jdbc;

    record Addition(String table, String column, String ddl) {}
    static List<Addition> additions() {
        List<Addition> result = new ArrayList<>();
        for (String ddl : MeetingMinutesSchema.statements(SCRIPT)) {
            var match = ADDITION.matcher(ddl);
            if (!match.matches() || !TABLES.contains(match.group(1))
                || !Set.of("currency_code", "billing_territory_code", "currency_snapshot_source").contains(match.group(2)))
                throw new IllegalStateException("币种快照 DDL 包含非预期结构");
            result.add(new Addition(match.group(1), match.group(2), ddl));
        }
        if (result.size() != 31) throw new IllegalStateException("币种快照字段矩阵不完整");
        return result;
    }
    @Override
    public List<ContractSpec> contracts() {
        var additions = additions();
        return TABLES.stream().map(table -> new ContractSpec("billing:snapshot:" + table, table, null,
            additions.stream().filter(a -> a.table().equals(table)).map(a -> new ContractSpec.ColumnSpec(a.column(), null)).toList())).toList();
    }
    public static void ensureAfterAds(JdbcTemplate jdbc, SchemaVersionTracker tracker, MigrationLock lock) {
        String database = jdbc.queryForObject("SELECT DATABASE()", String.class);
        var schema = new BillingCurrencySnapshots(jdbc);
        lock.runExclusive("mftb:schema:" + database, 120, () -> {
            tracker.applyOnce(VERSION, schema::migrate, schema::verify);
            schema.verify();
        });
    }
    void migrate() {
        Map<String, String> before = moneyFingerprints();
        requireFinancialBrands();
        for (Addition a : additions()) {
            Integer count = jdbc.queryForObject("SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND COLUMN_NAME=?", Integer.class, a.table(), a.column());
            if (count == null) throw new IllegalStateException("无法确认币种字段结构");
            if (count == 0) jdbc.execute(a.ddl());
        }
        requireParentReferences();
        jdbc.update("UPDATE biz_fin_debt_repayment r JOIN biz_fin_debt_bill b ON b.id=r.bill_id SET r.currency_code=COALESCE(r.currency_code,b.currency_code),r.billing_territory_code=COALESCE(r.billing_territory_code,b.billing_territory_code) WHERE r.currency_code IS NULL OR r.billing_territory_code IS NULL");
        jdbc.update("UPDATE biz_gift_consume c JOIN biz_gift_record r ON r.id=c.gift_record_id SET c.currency_code=COALESCE(c.currency_code,r.currency_code),c.billing_territory_code=COALESCE(c.billing_territory_code,r.billing_territory_code) WHERE c.currency_code IS NULL OR c.billing_territory_code IS NULL");
        // 表名完全来自固定矩阵；不接收用户输入，不改写任何金额或商圈字段。
        for (String table : TABLES) {
            jdbc.update("UPDATE " + table + " SET currency_code='MOP' WHERE currency_code IS NULL");
            if (!CURRENCY_ONLY.contains(table)) jdbc.update("UPDATE " + table + " SET billing_territory_code='MO' WHERE billing_territory_code IS NULL");
        }
        jdbc.update("UPDATE biz_ad_order SET currency_snapshot_source=2 WHERE currency_snapshot_source IS NULL");
        jdbc.update("UPDATE biz_ad_order SET pricing_snapshot=JSON_SET(pricing_snapshot,'$.currencyCode',currency_code,'$.territoryCode',billing_territory_code) WHERE currency_snapshot_source=2 AND pricing_snapshot IS NOT NULL AND JSON_VALID(pricing_snapshot)=1");
        if (!before.equals(moneyFingerprints())) throw new IllegalStateException("币种快照迁移前后金额或权益数量校验和不一致");
        log.info("币种快照回填校验通过：{} 张表，未改写原金额或权益数量", before.size());
    }
    private void requireFinancialBrands() {
        for (String table : CURRENCY_ONLY) {
            List<Map<String, Object>> missing = jdbc.queryForList("SELECT id,group_code FROM " + table + " WHERE brand IS NULL OR TRIM(brand)=''");
            for (var row : missing) {
                Set<String> brands = new HashSet<>();
                for (String value : jdbc.queryForList("SELECT s.brand FROM biz_store s JOIN biz_merchant_group g ON g.id=s.group_id WHERE g.group_code=? AND g.deleted=0 AND s.deleted=0 AND s.brand IS NOT NULL", String.class, row.get("group_code"))) {
                    for (String brand : value.split(",")) if (!brand.trim().isEmpty()) brands.add(brand.trim());
                }
                if (brands.size() != 1) throw new IllegalStateException("财务账户或风控存在无法唯一证明的品牌归属，需权威映射输入");
                jdbc.update("UPDATE " + table + " SET brand=? WHERE id=? AND (brand IS NULL OR TRIM(brand)='')", brands.iterator().next(), row.get("id"));
            }
        }
    }
    private void requireParentReferences() {
        requireZero("SELECT COUNT(*) FROM biz_fin_debt_repayment r LEFT JOIN biz_fin_debt_bill b ON b.id=r.bill_id WHERE b.id IS NULL", "还款记录缺少原账单关联");
        requireZero("SELECT COUNT(*) FROM biz_gift_consume c LEFT JOIN biz_gift_record r ON r.id=c.gift_record_id WHERE r.id IS NULL", "赠送流水缺少原权益关联");
    }
    void verify() {
        for (ContractSpec contract : contracts()) {
            var columns = jdbc.queryForList("SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=?", String.class, contract.table());
            if (!columns.containsAll(contract.requiredColumns().stream().map(ContractSpec.ColumnSpec::column).toList())) throw new IllegalStateException("币种快照字段未就绪");
        }
        for (String table : TABLES) {
            if (CURRENCY_ONLY.contains(table)) {
                requireZero("SELECT COUNT(*) FROM " + table + " t LEFT JOIN sys_currency c ON c.currency_code=t.currency_code WHERE c.currency_code IS NULL OR t.brand IS NULL OR TRIM(t.brand)=''", "财务币种或品牌快照不完整");
            } else {
                requireZero("SELECT COUNT(*) FROM " + table + " t LEFT JOIN sys_billing_territory b ON b.territory_code=t.billing_territory_code AND b.currency_code=t.currency_code WHERE b.territory_code IS NULL", "交易地区币种快照不完整或不匹配");
            }
        }
        requireParentReferences();
        requireZero("SELECT COUNT(*) FROM biz_fin_debt_repayment r JOIN biz_fin_debt_bill b ON b.id=r.bill_id WHERE r.currency_code<>b.currency_code OR r.billing_territory_code<>b.billing_territory_code", "还款币种偏离原账单");
        requireZero("SELECT COUNT(*) FROM biz_gift_consume c JOIN biz_gift_record r ON r.id=c.gift_record_id WHERE c.currency_code<>r.currency_code OR c.billing_territory_code<>r.billing_territory_code", "赠送流水币种偏离原权益");
        requireZero("SELECT COUNT(*) FROM biz_ad_order WHERE currency_snapshot_source IS NULL OR currency_snapshot_source NOT IN (1,2)", "订单币种快照来源不完整");
    }
    private void requireZero(String sql, String message) {
        Integer count = jdbc.queryForObject(sql, Integer.class);
        if (count == null || count != 0) throw new IllegalStateException(message);
    }
    /** 校验和只包含原 ID、金额和权益数量，不包含本次新增的币种、合法品牌回填或时间字段。 */
    Map<String, String> moneyFingerprints() {
        Map<String, String> result = new LinkedHashMap<>();
        for (String table : TABLES) {
            var columns = jdbc.queryForList("SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND (COLUMN_NAME='id' OR DATA_TYPE='decimal' OR COLUMN_NAME IN ('total_days','valid_days','used_days','remaining_days','balance_change')) ORDER BY ORDINAL_POSITION", String.class, table);
            if (!columns.contains("id")) throw new IllegalStateException("币种快照依赖业务基础表未就绪");
            for (String column : columns) if (!column.matches("[a-z_]+")) throw new IllegalStateException("非预期业务字段");
            try {
                MessageDigest digest = MessageDigest.getInstance("SHA-256");
                jdbc.query("SELECT " + String.join(",", columns.stream().map(c -> "`" + c + "`").toList()) + " FROM " + table + " ORDER BY id", (org.springframework.jdbc.core.RowCallbackHandler) rs -> {
                    for (int i = 1; i <= columns.size(); i++) {
                        Object value = rs.getObject(i);
                        String text = value == null ? "<NULL>" : value.toString();
                        digest.update((text.length() + ":" + text + "|").getBytes(StandardCharsets.UTF_8));
                    }
                    digest.update((byte) '\n');
                });
                result.put(table, java.util.HexFormat.of().formatHex(digest.digest()));
            } catch (java.security.NoSuchAlgorithmException ex) { throw new IllegalStateException("金额校验和算法不可用", ex); }
        }
        return result;
    }
}
