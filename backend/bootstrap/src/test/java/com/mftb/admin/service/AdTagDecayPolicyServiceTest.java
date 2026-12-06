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
        ProxyFactory factory = new ProxyFactory(new AdTagDecayPolicyService(jdbc, operator));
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

    @Test
    void missingCorruptConfigurationAndUnauthenticatedWritesFailClosed() {
        when(operator.currentOperatorAccount()).thenReturn(null);
        assertEquals(401, assertThrows(BusinessException.class,
                () -> service.update("1", request(1, json.createObjectNode()))).getCode());
        jdbc.update("UPDATE biz_ad_tag_decay_policy SET config_json = '{}' WHERE id = 1");
        assertEquals(503, assertThrows(BusinessException.class, () -> service.current()).getCode());
        assertThrows(BusinessException.class, () -> service.effective(4));
    }
}
