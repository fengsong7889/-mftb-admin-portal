/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属专有软件组成部分，完整许可见仓库根目录 LICENSE。
 */
package com.mftb.admin.config;

import com.mftb.admin.config.migration.MigrationLock;
import com.mftb.admin.service.BillingMetadataService;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.jdbc.core.JdbcTemplate;
import com.zaxxer.hikari.HikariConfig;
import com.zaxxer.hikari.HikariDataSource;
import org.junit.jupiter.api.AfterEach;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.test.util.ReflectionTestUtils;
import com.mftb.admin.util.BizSeqService;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static org.mockito.ArgumentMatchers.anyString;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import static org.junit.jupiter.api.Assertions.*;

/** 真实 MySQL 结构验收，仅在显式提供专用测试库时运行；不启动完整应用。 */
@EnabledIfEnvironmentVariable(named = "BILLING_TEST_DB_URL", matches = ".+")
class BillingCurrencyMySqlTest {
    private final List<HikariDataSource> pools = new java.util.ArrayList<>();
    @AfterEach
    void closePools() { pools.forEach(HikariDataSource::close); }

    private HikariDataSource dataSource(String url, String user, String password) {
        assertTrue(url.startsWith("jdbc:mysql://mysql6.sqlpub.com:3311/fengsong_test?"),"只允许指定专用测试库");
        assertTrue(url.contains("sslMode=REQUIRED") || url.contains("sslMode=VERIFY_CA") || url.contains("sslMode=VERIFY_IDENTITY"),"测试连接必须加密");
        HikariConfig config = new HikariConfig();
        config.setJdbcUrl(url);
        config.setUsername(user);
        config.setPassword(password);
        config.setMaximumPoolSize(3);
        config.setMinimumIdle(0);
        config.setConnectionTimeout(15000);
        config.setPoolName("billing-isolated-mysql-test");
        HikariDataSource pool = new HikariDataSource(config);
        pools.add(pool);
        return pool;
    }

    private static final List<String> MONEY_TABLES = List.of("biz_fin_account", "biz_fin_approval",
            "biz_fin_batch", "biz_fin_detail", "biz_fin_debt_bill", "biz_fin_debt_repayment",
            "biz_fin_risk_config", "biz_ad_order", "biz_ad_pricing_star", "biz_ad_pricing_revive",
            "biz_ad_pricing_hot", "biz_ad_pricing_signboard", "biz_ad_pricing_traffic",
            "biz_ad_pricing_timeslot", "biz_gift_record", "biz_gift_consume");

    @Test
    void p1MigrationReentryPreservesEveryExistingAmountAndIndependentPermission() throws Exception {
        String url = System.getenv("BILLING_TEST_DB_URL");
        assertTrue(url.startsWith("jdbc:mysql://mysql6.sqlpub.com:3311/fengsong_test?"), "只允许指定专用测试库");
        assertTrue(url.contains("sslMode=REQUIRED") || url.contains("sslMode=VERIFY_CA")
                || url.contains("sslMode=VERIFY_IDENTITY"), "测试连接必须使用 TLS");
        String user = System.getenv("BILLING_TEST_DB_USERNAME");
        String password = System.getenv("BILLING_TEST_DB_PASSWORD");
        assertNotNull(user, "缺少测试库账号配置");
        assertNotNull(password, "缺少测试库密码配置");
        assertFalse(password.isBlank(), "测试库密码为空");
        HikariDataSource dataSource = dataSource(url, user, password);
        JdbcTemplate jdbc = new JdbcTemplate(dataSource);
        assertEquals("fengsong_test", jdbc.queryForObject("SELECT DATABASE()", String.class));
        assertTrue(jdbc.queryForObject("SELECT VERSION()", String.class).startsWith("8."));
        Map<String, String> baseline = fingerprints(jdbc);
        Integer grantsBefore = jdbc.queryForObject("SELECT COUNT(*) FROM sys_role_menu r JOIN sys_menu m ON r.menu_id=m.id WHERE m.menu_key='billing-territory-config'", Integer.class);
        SchemaVersionTracker tracker = new SchemaVersionTracker(jdbc);
        ReflectionTestUtils.setField(tracker, "buildTag", "billing-p1-mysql-verification");
        var schema = new BillingCurrencySchemaInitializer(jdbc, tracker, new MigrationLock(dataSource));
        schema.run();
        schema.run();
        assertTrue(tracker.isApplied(BillingCurrencySchemaInitializer.VERSION));
        assertTrue(tracker.isApplied(BillingCurrencySchemaInitializer.MENU_VERSION));
        assertEquals(BillingCurrencySchemaInitializer.MENU_PATH, jdbc.queryForObject("SELECT path FROM sys_menu WHERE menu_key='billing-territory-config' AND deleted=0", String.class));
        assertEquals(BillingCurrencySchemaInitializer.MENU_ACTIONS, jdbc.queryForObject("SELECT actions FROM sys_menu WHERE menu_key='billing-territory-config' AND deleted=0", String.class));
        assertEquals(baseline, fingerprints(jdbc), "P1 不得改写现有账本、定价、订单及权益金额");
        var metadata = new BillingMetadataService(jdbc).metadata();
        assertEquals("MO", metadata.defaultTerritoryCode());
        assertEquals("legacy_mop", metadata.moneyMode());
        assertEquals("MOP", metadata.territories().stream().filter(t -> t.territoryCode().equals("MO")).findFirst().orElseThrow().currencyCode());
        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM sys_menu WHERE menu_key='billing-territory-config' AND system_code='platform' AND type=2 AND parent_id IS NULL AND deleted=0", Integer.class));
        assertEquals(grantsBefore, jdbc.queryForObject("SELECT COUNT(*) FROM sys_role_menu r JOIN sys_menu m ON r.menu_id=m.id WHERE m.menu_key='billing-territory-config'", Integer.class), "本次迁移不能复制翻译或规则编辑权限");
        System.out.println("BILLING_P1_MYSQL_VERIFIED: schema/reentry/money-preservation/permission-isolation");
    }

    @Test
    void p2SnapshotBackfillPreservesLegacyMopFixtureAndRejectsMissingCurrency() {
        String url = System.getenv("BILLING_TEST_DB_URL");
        assertTrue(url.startsWith("jdbc:mysql://mysql6.sqlpub.com:3311/fengsong_test?") && url.contains("sslMode=REQUIRED"));
        var ds = dataSource(url, System.getenv("BILLING_TEST_DB_USERNAME"), System.getenv("BILLING_TEST_DB_PASSWORD"));
        var jdbc = new JdbcTemplate(ds);
        assertEquals("fengsong_test", jdbc.queryForObject("SELECT DATABASE()", String.class));
        var tracker = new SchemaVersionTracker(jdbc);
        ReflectionTestUtils.setField(tracker, "buildTag", "billing-p2-mysql-verification");
        var lock = new MigrationLock(ds);
        new BillingCurrencySchemaInitializer(jdbc, tracker, lock).run();
        // 只初始化广告域基座，避免完整应用启动触发其它系统或读取开发库配置。
        var sequence = mock(BizSeqService.class);
        var counter = new java.util.concurrent.atomic.AtomicInteger();
        when(sequence.next(anyString())).thenAnswer(call -> "BILLTEST" + counter.incrementAndGet());
        new AdPromotionDataInitializer(jdbc, tracker, lock, sequence).run();
        assertTrue(tracker.isApplied(BillingCurrencySnapshots.VERSION));
        var schema = new BillingCurrencySnapshots(jdbc);
        schema.verify();
        Map<String, String> original = schema.moneyFingerprints();
        var transaction = new TransactionTemplate(new DataSourceTransactionManager(ds));
        transaction.executeWithoutResult(status -> {
            String group = "BILLTEST" + java.util.UUID.randomUUID().toString().replace("-", "").substring(0, 12);
            jdbc.update("INSERT INTO biz_fin_account (group_code,group_name,brand,virtual_balance,actual_balance,status,currency_code) VALUES (?,?,'mFood',123.45,100.00,'normal',NULL)", group, group);
            assertThrows(IllegalStateException.class, schema::verify);
            Map<String, String> before = schema.moneyFingerprints();
            lock.runExclusive("mftb:schema:fengsong_test", 120, schema::migrate);
            schema.verify();
            assertEquals(before, schema.moneyFingerprints());
            assertEquals("MOP", jdbc.queryForObject("SELECT currency_code FROM biz_fin_account WHERE group_code=? AND brand='mFood'", String.class, group));
            assertEquals(new java.math.BigDecimal("123.45"), jdbc.queryForObject("SELECT virtual_balance FROM biz_fin_account WHERE group_code=? AND brand='mFood'", java.math.BigDecimal.class, group));
            lock.runExclusive("mftb:schema:fengsong_test", 120, schema::migrate);
            assertEquals(before, schema.moneyFingerprints());
            status.setRollbackOnly();
        });
        assertEquals(original, schema.moneyFingerprints(), "测试记录须完整回滚，不改变测试库既有账本");
        System.out.println("BILLING_P2_SNAPSHOTS_VERIFIED: metadata/backfill/reentry/mop-fixture/rollback");
    }

    public record IdemResult(String orderNo,String currencyCode,String amount) {}

    private static void testPrincipal() {
        var user=new com.mftb.admin.entity.SysUser();
        user.setId(991122334L);
        user.setUsername("billing-isolated-test");
        var authentication=new org.springframework.security.authentication.UsernamePasswordAuthenticationToken(user.getUsername(),null,List.of());
        authentication.setDetails(user);
        org.springframework.security.core.context.SecurityContextHolder.getContext().setAuthentication(authentication);
    }

    @Test
    void persistentIdempotencyConcurrencyConflictAndRollback() throws Exception {
        var ds=dataSource(System.getenv("BILLING_TEST_DB_URL"),System.getenv("BILLING_TEST_DB_USERNAME"),System.getenv("BILLING_TEST_DB_PASSWORD"));
        var jdbc=new JdbcTemplate(ds);
        assertEquals("fengsong_test",jdbc.queryForObject("SELECT DATABASE()",String.class));
        String token=java.util.UUID.randomUUID().toString();
        String group="BIDEM"+token.replace("-", "").substring(0,12);
        String failureKey=token+"-rollback";
        var transaction=new TransactionTemplate(new DataSourceTransactionManager(ds));
        var metadata=org.mockito.Mockito.spy(new BillingMetadataService(jdbc));
        var service=new com.mftb.admin.service.BillingIdempotencyService(jdbc,new com.fasterxml.jackson.databind.ObjectMapper().findAndRegisterModules(),metadata);
        var actions=new java.util.concurrent.atomic.AtomicInteger();
        var scopeChecks=new java.util.concurrent.atomic.AtomicInteger();
        Map<String,Object> payload=Map.of("territoryCode","MO","currencyCode","MOP","brand","mFood","amount","7.25");
        jdbc.update("INSERT INTO biz_fin_account (group_code,group_name,brand,virtual_balance,actual_balance,status,currency_code) VALUES (?,?,'mFood',0,0,'normal','MOP')",group,group);
        var executor=java.util.concurrent.Executors.newFixedThreadPool(2);
        try {
            java.util.concurrent.Callable<IdemResult> call=()->{
                testPrincipal();
                try {
                    return transaction.execute(status->service.execute("FIN_RECHARGE",token,"MOP",payload,IdemResult.class,
                        scopeChecks::incrementAndGet,()->{
                            actions.incrementAndGet();
                            jdbc.update("UPDATE biz_fin_account SET virtual_balance=virtual_balance+7.25 WHERE group_code=? AND brand='mFood' AND currency_code='MOP'",group);
                            return new IdemResult(group,"MOP","7.25");
                        }));
                } finally { org.springframework.security.core.context.SecurityContextHolder.clearContext(); }
            };
            var first=executor.submit(call);
            var second=executor.submit(call);
            assertEquals(first.get(60,java.util.concurrent.TimeUnit.SECONDS),second.get(60,java.util.concurrent.TimeUnit.SECONDS));
            assertEquals(1,actions.get(),"并发同 key 只允许执行一次业务");
            assertEquals(2,scopeChecks.get(),"成功重放也必须复核权限");
            assertEquals(new java.math.BigDecimal("7.25"),jdbc.queryForObject("SELECT virtual_balance FROM biz_fin_account WHERE group_code=? AND currency_code='MOP'",java.math.BigDecimal.class,group));
            testPrincipal();
            org.mockito.Mockito.doThrow(new IllegalStateException("配置已变更")).when(metadata).currency("MOP");
            IdemResult replay=transaction.execute(status->service.execute("FIN_RECHARGE",token,"MOP",payload,IdemResult.class,
                scopeChecks::incrementAndGet,()->{throw new AssertionError("成功重放不得重新执行或重新计价");}));
            assertEquals(group,replay.orderNo());
            var conflict=assertThrows(com.mftb.admin.service.support.BillingException.class,()->transaction.execute(status->service.execute("FIN_RECHARGE",token,"MOP",Map.of("amount","8.25"),IdemResult.class,
                scopeChecks::incrementAndGet,()->{throw new AssertionError("不同 payload 不得重复业务");})));
            assertEquals("IDEMPOTENCY_PAYLOAD_CONFLICT",conflict.reason());
            assertEquals(409,conflict.status());
            var denied=assertThrows(com.mftb.admin.service.support.BillingException.class,()->transaction.execute(status->service.execute("FIN_RECHARGE",token,"MOP",payload,IdemResult.class,
                ()->{throw new com.mftb.admin.service.support.BillingException(403,"BILLING_SCOPE_FORBIDDEN","权限已撤销");},()->{throw new AssertionError("撤权后不得返回或执行业务");})));
            assertEquals(403,denied.status());
            org.mockito.Mockito.doCallRealMethod().when(metadata).currency("MOP");
            assertThrows(IllegalStateException.class,()->transaction.execute(status->service.execute("FIN_RECHARGE",failureKey,"MOP",payload,IdemResult.class,()->{},()->{
                jdbc.update("UPDATE biz_fin_account SET virtual_balance=virtual_balance+1 WHERE group_code=? AND currency_code='MOP'",group);
                throw new IllegalStateException("模拟业务失败");
            })));
            assertEquals(0,jdbc.queryForObject("SELECT COUNT(*) FROM biz_billing_idempotency WHERE principal_key='staff:991122334' AND operation_type='FIN_RECHARGE' AND request_key=?",Integer.class,failureKey));
            assertEquals(new java.math.BigDecimal("7.25"),jdbc.queryForObject("SELECT virtual_balance FROM biz_fin_account WHERE group_code=? AND currency_code='MOP'",java.math.BigDecimal.class,group));
            System.out.println("BILLING_IDEMPOTENCY_MYSQL_VERIFIED: concurrency/replay/permission/conflict/rollback");
        } finally {
            executor.shutdownNow();
            executor.awaitTermination(30,java.util.concurrent.TimeUnit.SECONDS);
            org.springframework.security.core.context.SecurityContextHolder.clearContext();
            // 仅清理本次 UUID 指定的测试记录，不清空任何原有账本或成功档案。
            jdbc.update("DELETE FROM biz_billing_idempotency WHERE principal_key='staff:991122334' AND operation_type='FIN_RECHARGE' AND request_key IN (?,?)",token,failureKey);
            jdbc.update("DELETE FROM biz_fin_account WHERE group_code=? AND brand='mFood' AND currency_code='MOP'",group);
        }
    }

    /** 标识符仅来自固定表名单及其元数据，指纹覆盖每行 ID、集团品牌和全部 DECIMAL 字段。 */
    private static Map<String, String> fingerprints(JdbcTemplate jdbc) throws Exception {
        Map<String, String> result = new LinkedHashMap<>();
        for (String table : MONEY_TABLES) {
            List<String> columns = jdbc.queryForList("SELECT COLUMN_NAME FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name=? AND (COLUMN_NAME IN ('id','group_code','brand') OR DATA_TYPE='decimal') ORDER BY ORDINAL_POSITION", String.class, table);
            if (columns.isEmpty()) { result.put(table, "missing"); continue; }
            for (String column : columns) assertTrue(column.matches("[a-z_]+"));
            MessageDigest hash = MessageDigest.getInstance("SHA-256");
            String projection = String.join(",", columns.stream().map(c -> "`" + c + "`").toList());
            jdbc.query("SELECT " + projection + " FROM `" + table + "` ORDER BY id", (org.springframework.jdbc.core.RowCallbackHandler) rs -> {
                for (int i = 1; i <= columns.size(); i++) {
                    Object value = rs.getObject(i);
                    String text = value == null ? "<NULL>" : value.toString();
                    hash.update((text.length() + ":" + text + "|").getBytes(StandardCharsets.UTF_8));
                }
                hash.update((byte) '\n');
            });
            result.put(table, java.util.HexFormat.of().formatHex(hash.digest()));
        }
        return result;
    }
}
