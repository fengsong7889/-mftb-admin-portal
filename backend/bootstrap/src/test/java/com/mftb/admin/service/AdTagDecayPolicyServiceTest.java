/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
package com.mftb.admin.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.service.support.AdTagDecayPolicy;
import com.mftb.admin.util.OperatorResolver;
import org.h2.jdbcx.JdbcDataSource;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.aop.framework.ProxyFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.transaction.annotation.AnnotationTransactionAttributeSource;
import org.springframework.transaction.interceptor.TransactionInterceptor;

import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

/** 使用隔离内存库验证真实事务、并发与重载；MySQL DDL 由独立结构用例验证。 */
public class AdTagDecayPolicyServiceTest {
    private final ObjectMapper json = new ObjectMapper();
    private JdbcTemplate jdbc;
    private AdTagDecayPolicyService service;
    private OperatorResolver operator;

    public static LocalDateTime utc(int precision) { return LocalDateTime.now(ZoneOffset.UTC); }

    @BeforeEach
    void setup() {
        JdbcDataSource ds = new JdbcDataSource();
        ds.setURL("jdbc:h2:mem:decay_" + UUID.randomUUID() + ";MODE=MySQL;DB_CLOSE_DELAY=-1;LOCK_TIMEOUT=5000");
        jdbc = new JdbcTemplate(ds);
        jdbc.execute("CREATE ALIAS IF NOT EXISTS UTC_TIMESTAMP FOR 'com.mftb.admin.service.AdTagDecayPolicyServiceTest.utc'");
        jdbc.execute("CREATE TABLE biz_ad_tag_decay_policy (id TINYINT PRIMARY KEY, schema_version INT, revision INT, config_json VARCHAR(16000), updated_by VARCHAR(64), updated_at TIMESTAMP)");
        jdbc.execute("CREATE TABLE biz_ad_tag_decay_revision (policy_id TINYINT, revision INT, schema_version INT, config_json VARCHAR(16000), changed_scope TINYINT, created_by VARCHAR(64), created_at TIMESTAMP, PRIMARY KEY(policy_id, revision), FOREIGN KEY(policy_id) REFERENCES biz_ad_tag_decay_policy(id))");
        jdbc.update("INSERT INTO biz_ad_tag_decay_policy VALUES (1, 1, 1, ?, 'system', CURRENT_TIMESTAMP)", AdTagDecayPolicy.defaults().toString());
        jdbc.update("INSERT INTO biz_ad_tag_decay_revision SELECT id, revision, schema_version, config_json, 0, updated_by, updated_at FROM biz_ad_tag_decay_policy");
        operator = mock(OperatorResolver.class);
        when(operator.currentOperatorAccount()).thenReturn("test-operator");
        AdTagDecayPolicyService target = new AdTagDecayPolicyService(jdbc, operator);
        ReflectionTestUtils.setField(target, "v2Enabled", true);
        ReflectionTestUtils.setField(target, "v3Enabled", true);
        ProxyFactory factory = new ProxyFactory(target);
        factory.setProxyTargetClass(true);
        factory.addAdvice(new TransactionInterceptor(new DataSourceTransactionManager(ds), new AnnotationTransactionAttributeSource()));
        service = (AdTagDecayPolicyService) factory.getProxy();
    }

    @AfterEach
    void close() { jdbc.execute("SHUTDOWN"); }

    private ObjectNode request(int revision, ObjectNode values) {
        ObjectNode node = json.createObjectNode().put("expectedRevision", revision);
        node.set("values", values);
        return node;
    }

    @Test
    void savesAndReloadsAcrossServiceInstancesWithImmutableHistory() {
        var saved = service.update("3", request(1, json.createObjectNode().put("userDecayDays", 45).putNull("userTagIdleClearDays")));
        assertEquals(2, saved.revision());
        assertEquals("test-operator", saved.updatedBy());
        assertEquals(saved, new AdTagDecayPolicyService(jdbc, operator).current());
        var effective = service.effective(3);
        assertEquals(45, effective.values().get("userDecayDays").intValue());
        assertTrue(effective.values().get("userTagIdleClearDays").isNull());
        assertEquals("channel", effective.sources().get("userTagIdleClearDays").asText());
        assertEquals("global", effective.sources().get("merchantDecayDays").asText());
        assertEquals(14, service.effective(1).values().get("userDecayDays").intValue());
        assertEquals(2, service.revisions().size());
        assertTrue(service.revisions().get(1).channelOverrides().isEmpty());
        assertThrows(BusinessException.class, () -> service.update("1", request(1, json.createObjectNode().put("userDecayDays", 20))));
        assertEquals(2, service.current().revision());
    }

    @Test
    void noOpDoesNotAppendHistoryAndRestoringInheritanceDoes() {
        assertEquals(1, service.update("global", request(1, (ObjectNode) AdTagDecayPolicy.defaults().get("values"))).revision());
        assertEquals(1, service.revisions().size());
        service.update("2", request(1, json.createObjectNode().put("userDecayDays", 40)));
        service.update("2", request(2, json.createObjectNode()));
        assertTrue(service.current().channelOverrides().isEmpty());
        assertEquals(14, service.effective(2).values().get("userDecayDays").intValue());
        assertEquals(3, service.revisions().size());
    }

    @Test
    void auditFailureRollsBackCurrentPolicy() {
        jdbc.execute("ALTER TABLE biz_ad_tag_decay_revision ADD CONSTRAINT test_reject_version CHECK (revision = 1)");
        assertThrows(RuntimeException.class, () -> service.update("1", request(1, json.createObjectNode().put("userDecayDays", 28))));
        assertEquals(1, service.current().revision());
        assertTrue(service.current().channelOverrides().isEmpty());
        assertEquals(1, service.revisions().size());
    }

    @Test
    void concurrentSavesHaveExactlyOneWinner() throws Exception {
        var executor = Executors.newFixedThreadPool(2);
        var start = new CountDownLatch(1);
        try {
            var task = (java.util.concurrent.Callable<Integer>) () -> {
                assertTrue(start.await(5, TimeUnit.SECONDS));
                try { service.update("1", request(1, json.createObjectNode().put("userDecayDays", 28))); return 200; }
                catch (BusinessException error) { return error.getCode(); }
            };
            var first = executor.submit(task);
            var second = executor.submit(task);
            start.countDown();
            var outcomes = java.util.List.of(first.get(10, TimeUnit.SECONDS), second.get(10, TimeUnit.SECONDS));
            assertEquals(1, outcomes.stream().filter(code -> code == 200).count());
            assertEquals(1, outcomes.stream().filter(code -> code == 409).count());
            assertEquals(2, service.current().revision());
            assertEquals(2, service.revisions().size());
        } finally { executor.shutdownNow(); }
    }

    private ObjectNode v2Request(int revision, ObjectNode values, ObjectNode scoring) {
        ObjectNode node = request(revision, values);
        node.set("scoringValues", scoring);
        return node;
    }

    @Test
    void migrationPreservesCustomValuesAndOldHistoryAndIsIdempotent() {
        service.update("3", request(1, json.createObjectNode().put("userDecayDays", 45).putNull("userTagIdleClearDays")));
        var before = service.current();
        var oldHistory = jdbc.queryForList("SELECT config_json FROM biz_ad_tag_decay_revision ORDER BY revision", String.class);
        service.upgradeStorageToV2();
        var current = service.currentV2();
        assertEquals(2, current.schemaVersion());
        assertEquals(3, current.revision());
        assertEquals(before.values(), current.values());
        assertEquals(before.channelOverrides(), current.channelOverrides());
        assertEquals(json.valueToTree(AdTagDecayPolicy.SCORING_DEFAULTS), current.scoringValues());
        assertTrue(current.channelScoringOverrides().isEmpty());
        assertEquals(oldHistory, jdbc.queryForList("SELECT config_json FROM biz_ad_tag_decay_revision WHERE schema_version = 1 ORDER BY revision", String.class));
        service.upgradeStorageToV2();
        assertEquals(3, service.currentV2().revision());
        assertEquals(3, service.revisionsV2().size());
        assertEquals(1, service.revisionsV2().get(2).scoringValues().get("merchantOrderItemPoints").asInt());
    }

    @Test
    void legacyWritesPreserveAllScoringAndBothApisShareOneRevision() {
        service.upgradeStorageToV2();
        service.updateV2("3", v2Request(2, json.createObjectNode().put("userDecayDays", 21),
                json.createObjectNode().put("userFavoriteMerchantTagPoints", 5)));
        var changed = service.currentV2();
        service.update("global", request(3, ((ObjectNode) changed.values()).deepCopy().put("merchantDecayDays", 10)));
        service.update("3", request(4, json.createObjectNode()));
        assertEquals(changed.scoringValues(), service.currentV2().scoringValues());
        assertEquals(changed.channelScoringOverrides(), service.currentV2().channelScoringOverrides());
        assertEquals(5, service.effectiveV2(3).scoringValues().get("userFavoriteMerchantTagPoints").asInt());
        assertEquals(1, service.effectiveV2(1).scoringValues().get("userFavoriteMerchantTagPoints").asInt());
        assertEquals("channel", service.effectiveV2(3).scoringSources().get("userFavoriteMerchantTagPoints").asText());
        assertEquals(1, service.current().schemaVersion());
        assertTrue(service.revisions().stream().allMatch(snapshot -> snapshot.schemaVersion() == 1));
        service.updateV2("3", v2Request(5, json.createObjectNode(), json.createObjectNode()));
        assertTrue(service.currentV2().channelScoringOverrides().isEmpty());
        assertEquals(6, service.currentV2().revision());
        service.updateV2("3", v2Request(6, json.createObjectNode(), json.createObjectNode()));
        assertEquals(6, service.currentV2().revision());
        assertEquals(6, service.revisionsV2().size());
    }

    @Test
    void v2AuditFailureRollsBackBothGroupsAndInvalidScoringNeverWrites() {
        service.upgradeStorageToV2();
        var before = service.currentV2();
        var values = json.createObjectNode().put("userDecayDays", 21);
        assertEquals(422, assertThrows(BusinessException.class, () -> service.updateV2("1",
                v2Request(2, values, json.createObjectNode().put("userOrderProductPoints", 0)))).getCode());
        jdbc.execute("ALTER TABLE biz_ad_tag_decay_revision ADD CONSTRAINT reject_new_version CHECK (revision <= 2)");
        assertThrows(RuntimeException.class, () -> service.updateV2("1",
                v2Request(2, values, json.createObjectNode().put("userOrderProductPoints", 5))));
        assertEquals(before, service.currentV2());
        assertEquals(2, service.revisionsV2().size());
    }

    @Test
    void migrationHistoryFailureLeavesTheOriginalV1Row() {
        jdbc.execute("ALTER TABLE biz_ad_tag_decay_revision ADD CONSTRAINT reject_migration CHECK (revision = 1)");
        assertThrows(RuntimeException.class, service::upgradeStorageToV2);
        assertEquals(1, jdbc.queryForObject("SELECT schema_version FROM biz_ad_tag_decay_policy", Integer.class));
        assertEquals(1, service.current().revision());
    }

    @Test
    void v1AndV2ConcurrentWritesHaveOneWinner() throws Exception {
        service.upgradeStorageToV2();
        var executor = Executors.newFixedThreadPool(2);
        var start = new CountDownLatch(1);
        try {
            var legacy = executor.submit(() -> {
                assertTrue(start.await(5, TimeUnit.SECONDS));
                try { service.update("1", request(2, json.createObjectNode().put("userDecayDays", 28))); return 200; }
                catch (BusinessException ex) { return ex.getCode(); }
            });
            var modern = executor.submit(() -> {
                assertTrue(start.await(5, TimeUnit.SECONDS));
                try { service.updateV2("1", v2Request(2, json.createObjectNode(), json.createObjectNode().put("userOrderProductPoints", 3))); return 200; }
                catch (BusinessException ex) { return ex.getCode(); }
            });
            start.countDown();
            var outcomes = java.util.List.of(legacy.get(10, TimeUnit.SECONDS), modern.get(10, TimeUnit.SECONDS));
            assertEquals(1, outcomes.stream().filter(code -> code == 200).count());
            assertEquals(1, outcomes.stream().filter(code -> code == 409).count());
            assertEquals(3, service.currentV2().revision());
            assertEquals(3, service.revisionsV2().size());
        } finally { executor.shutdownNow(); }
    }

    @Test
    void v2IsFailClosedUntilEnabledAndMigrated() {
        var disabled = new AdTagDecayPolicyService(jdbc, operator);
        assertEquals(503, assertThrows(BusinessException.class, disabled::currentV2).getCode());
        assertEquals(503, assertThrows(BusinessException.class, disabled::upgradeStorageToV2).getCode());
        assertEquals(503, assertThrows(BusinessException.class, service::currentV2).getCode());
        assertEquals(1, disabled.current().schemaVersion());
        service.upgradeStorageToV2();
        jdbc.update("UPDATE biz_ad_tag_decay_policy SET config_json = ?", AdTagDecayPolicy.defaults().toString());
        assertEquals(503, assertThrows(BusinessException.class, service::currentV2).getCode());
    }

    @Test
    void missingCorruptConfigurationAndUnauthenticatedWritesFailClosed() {
        when(operator.currentOperatorAccount()).thenReturn(null);
        assertEquals(401, assertThrows(BusinessException.class,
                () -> service.update("1", request(1, json.createObjectNode()))).getCode());
        jdbc.update("UPDATE biz_ad_tag_decay_policy SET config_json = '{}' WHERE id = 1");
        assertEquals(503, assertThrows(BusinessException.class, () -> service.current()).getCode());
        assertThrows(BusinessException.class, () -> service.effective(4));
    }

    private ObjectNode v3Values(int channel) {
        return ((ObjectNode) AdTagDecayPolicy.v3Defaults().get("channelValues").get(Integer.toString(channel))).deepCopy();
    }

    private ObjectNode v3Scoring(int channel) {
        return ((ObjectNode) AdTagDecayPolicy.v3Defaults().get("channelScoring").get(Integer.toString(channel))).deepCopy();
    }

    private ObjectNode v3Request(int revision, ObjectNode values, ObjectNode scoring) {
        ObjectNode node = request(revision, values);
        node.set("scoringValues", scoring);
        return node;
    }

    @Test
    void v3FlattensLegacyStorageAndClosesOldEndpointsButKeepsHistoryReadable() {
        service.upgradeStorageToV2();
        service.updateV2("3", v2Request(2, json.createObjectNode().put("userDecayDays", 45).putNull("userTagIdleClearDays"),
                json.createObjectNode().put("userFavoriteMerchantTagPoints", 7)));
        service.upgradeStorageToV3();
        var current = service.currentV3();
        assertEquals(3, current.schemaVersion());
        assertEquals(4, current.revision());
        assertEquals(45, current.channelValues().get("3").get("userDecayDays").asInt());
        assertTrue(current.channelValues().get("3").get("userTagIdleClearDays").isNull());
        assertEquals(14, current.channelValues().get("1").get("userDecayDays").asInt());
        assertEquals(7, current.channelScoring().get("3").get("userFavoriteMerchantTagPoints").asInt());
        assertTrue(current.channelScoring().get("1").get(AdTagDecayPolicy.ORDER_TAG_CAP_KEY).isNull());
        // 存储升到 v3 后，依赖全局层的旧接口一律关闭；历史仍保留原始 v1/v2 快照
        assertEquals(503, assertThrows(BusinessException.class, service::current).getCode());
        assertEquals(503, assertThrows(BusinessException.class, service::currentV2).getCode());
        assertEquals(503, assertThrows(BusinessException.class, () -> service.effective(3)).getCode());
        assertEquals(503, assertThrows(BusinessException.class, service::revisions).getCode());
        assertEquals(4, service.revisionsV3().size());
        assertEquals(1, service.revisionsV3().get(3).revision());
        assertEquals(14, service.revisionsV3().get(3).channelValues().get("3").get("userDecayDays").asInt());
        service.upgradeStorageToV3();
        assertEquals(4, service.currentV3().revision());
    }

    @Test
    void v3SavesOneBusinessCompletelyAndRejectsGlobalPartialAndStaleWrites() {
        service.upgradeStorageToV3();
        var values = v3Values(2).put("userDecayDays", 45).putNull("userTagIdleClearDays");
        var scoring = v3Scoring(2).put("userOrderTagCapLimit", 5);
        var saved = service.updateV3("2", v3Request(2, values, scoring));
        assertEquals(3, saved.revision());
        assertEquals(5, service.effectiveV3(2).scoringValues().get(AdTagDecayPolicy.ORDER_TAG_CAP_KEY).asInt());
        assertTrue(service.effectiveV3(1).scoringValues().get(AdTagDecayPolicy.ORDER_TAG_CAP_KEY).isNull());
        // 关闭上限＝写回 null，不是 0
        var cleared = service.updateV3("2", v3Request(3, v3Values(2), v3Scoring(2)));
        assertEquals(4, cleared.revision());
        assertTrue(cleared.channelScoring().get("2").get(AdTagDecayPolicy.ORDER_TAG_CAP_KEY).isNull());
        assertEquals(14, cleared.channelValues().get("2").get("userDecayDays").asInt());
        assertEquals(14, service.effectiveV3(2).values().get("userDecayDays").asInt());
        assertEquals(422, assertThrows(BusinessException.class, () -> service.updateV3("global", v3Request(4, v3Values(1), v3Scoring(1)))).getCode());
        assertEquals(422, assertThrows(BusinessException.class, () -> service.updateV3("1", v3Request(4, json.createObjectNode().put("userDecayDays", 21), v3Scoring(1)))).getCode());
        assertEquals(422, assertThrows(BusinessException.class, () -> service.updateV3("1", v3Request(4, v3Values(1), v3Scoring(1).put("userOrderTagCapLimit", 0)))).getCode());
        assertEquals(409, assertThrows(BusinessException.class, () -> service.updateV3("1", v3Request(1, v3Values(1), v3Scoring(1)))).getCode());
        assertEquals(4, service.currentV3().revision());
    }

    @Test
    void v3IsFailClosedUntilEnabledAndMigrated() {
        var disabled = new AdTagDecayPolicyService(jdbc, operator);
        assertEquals(503, assertThrows(BusinessException.class, disabled::currentV3).getCode());
        assertEquals(503, assertThrows(BusinessException.class, disabled::upgradeStorageToV3).getCode());
        assertEquals(503, assertThrows(BusinessException.class, service::currentV3).getCode());
        // 未跑过 v2 也能从 v1 直接展平
        service.upgradeStorageToV3();
        assertEquals(3, service.currentV3().schemaVersion());
        assertEquals(14, service.currentV3().channelValues().get("1").get("userDecayDays").asInt());
    }

    @Test
    void v3AuditFailureRollsBackBothGroupsAndKeepsLegacyRowIntact() {
        service.upgradeStorageToV3();
        var before = service.currentV3();
        jdbc.execute("ALTER TABLE biz_ad_tag_decay_revision ADD CONSTRAINT reject_v3 CHECK (revision <= 2)");
        assertThrows(RuntimeException.class, () -> service.updateV3("1",
                v3Request(2, v3Values(1).put("userDecayDays", 33), v3Scoring(1).put("userOrderTagCapLimit", 4))));
        assertEquals(before, service.currentV3());
        assertEquals(2, service.revisionsV3().size());
    }

    @Test
    void v3ConcurrentSavesHaveExactlyOneWinner() throws Exception {
        service.upgradeStorageToV3();
        var executor = Executors.newFixedThreadPool(2);
        var start = new CountDownLatch(1);
        try {
            var task = (java.util.concurrent.Callable<Integer>) () -> {
                assertTrue(start.await(5, TimeUnit.SECONDS));
                try { service.updateV3("1", v3Request(2, v3Values(1).put("userDecayDays", 30), v3Scoring(1))); return 200; }
                catch (BusinessException error) { return error.getCode(); }
            };
            var first = executor.submit(task);
            var second = executor.submit(task);
            start.countDown();
            var outcomes = java.util.List.of(first.get(10, TimeUnit.SECONDS), second.get(10, TimeUnit.SECONDS));
            assertEquals(1, outcomes.stream().filter(code -> code == 200).count());
            assertEquals(1, outcomes.stream().filter(code -> code == 409).count());
            assertEquals(3, service.currentV3().revision());
        } finally { executor.shutdownNow(); }
    }
}
