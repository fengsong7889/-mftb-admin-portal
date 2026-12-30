/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
package com.mftb.admin.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.service.support.ProductTagScoringPolicy;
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

import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class ProductTagScoringPolicyServiceTest {
    private final ObjectMapper json = new ObjectMapper();
    private JdbcTemplate jdbc;
    private ProductTagScoringPolicyService service;
    private OperatorResolver operator;

    @BeforeEach
    void setup() {
        JdbcDataSource ds = new JdbcDataSource();
        ds.setURL("jdbc:h2:mem:product_tag_" + UUID.randomUUID() + ";MODE=MySQL;DB_CLOSE_DELAY=-1;LOCK_TIMEOUT=5000");
        jdbc = new JdbcTemplate(ds);
        jdbc.execute("CREATE ALIAS IF NOT EXISTS UTC_TIMESTAMP FOR 'com.mftb.admin.service.AdTagDecayPolicyServiceTest.utc'");
        jdbc.execute("CREATE TABLE biz_ad_product_tag_policy (id TINYINT PRIMARY KEY, schema_version INT, revision INT, config_json VARCHAR(16000), created_at TIMESTAMP, updated_at TIMESTAMP, updated_by VARCHAR(64))");
        jdbc.execute("CREATE TABLE biz_ad_product_tag_revision (policy_id TINYINT, revision INT, schema_version INT, config_json VARCHAR(16000), created_at TIMESTAMP, created_by VARCHAR(64), PRIMARY KEY(policy_id, revision), FOREIGN KEY(policy_id) REFERENCES biz_ad_product_tag_policy(id))");
        jdbc.update("INSERT INTO biz_ad_product_tag_policy VALUES (1, 1, 1, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 'system')", ProductTagScoringPolicy.defaults().toString());
        jdbc.update("INSERT INTO biz_ad_product_tag_revision SELECT id, revision, schema_version, config_json, updated_at, updated_by FROM biz_ad_product_tag_policy");
        operator = mock(OperatorResolver.class);
        when(operator.currentOperatorAccount()).thenReturn("test-operator");
        ProductTagScoringPolicyService target = new ProductTagScoringPolicyService(jdbc, operator);
        ProxyFactory factory = new ProxyFactory(target);
        factory.setProxyTargetClass(true);
        factory.addAdvice(new TransactionInterceptor(new DataSourceTransactionManager(ds), new AnnotationTransactionAttributeSource()));
        service = (ProductTagScoringPolicyService) factory.getProxy();
    }

    @AfterEach
    void close() { jdbc.execute("SHUTDOWN"); }

    private ObjectNode request(int revision, ObjectNode values) {
        ObjectNode node = json.createObjectNode().put("expectedRevision", revision);
        node.set("values", values);
        return node;
    }

    @Test
    void savesAndReloadsWithImmutableHistory() {
        ObjectNode values = (ObjectNode) ProductTagScoringPolicy.defaults().get("values");
        values.put("productOrderItemPoints", 3);
        values.putNull("productTagIdleClearDays");
        var saved = service.update(request(1, values));
        assertEquals(2, saved.revision());
        assertEquals("test-operator", saved.updatedBy());
        assertEquals(3, saved.values().get("productOrderItemPoints").intValue());
        assertTrue(saved.values().get("productTagIdleClearDays").isNull());
        assertEquals(saved, new ProductTagScoringPolicyService(jdbc, operator).current());
        assertEquals(2, service.revisions().size());
        assertEquals(1, service.revisions().get(1).values().get("productOrderItemPoints").intValue());
        assertThrows(BusinessException.class, () -> service.update(request(1, values)));
        assertEquals(2, service.current().revision());
    }

    @Test
    void rejectsInvalidValuesWithoutWritingHistory() {
        ObjectNode values = (ObjectNode) ProductTagScoringPolicy.defaults().get("values");
        values.put("productDecayDays", 0);
        assertThrows(BusinessException.class, () -> service.update(request(1, values)));
        assertEquals(1, service.current().revision());
        assertEquals(1, service.revisions().size());
    }
}
