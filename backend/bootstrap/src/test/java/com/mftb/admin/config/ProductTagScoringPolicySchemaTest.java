/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
package com.mftb.admin.config;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.*;

class ProductTagScoringPolicySchemaTest {
    @Test
    void registersIndependentPolicyAndRevisionContracts() {
        var contracts = ProductTagScoringPolicySchema.contractSpecs();
        assertEquals(2, contracts.size());
        assertEquals("product-tag-policy", contracts.get(0).name());
        assertEquals("biz_ad_product_tag_policy", contracts.get(0).table());
        assertEquals("product-tag-policy-revision", contracts.get(1).name());
        assertEquals("biz_ad_product_tag_revision", contracts.get(1).table());
        assertTrue(contracts.get(0).createTableIfMissing().contains("ck_ad_product_tag_policy_singleton"));
        assertTrue(contracts.get(1).createTableIfMissing().contains("fk_ad_product_tag_policy"));
        assertTrue(contracts.get(0).requiredColumns().stream().anyMatch(column -> column.column().equals("config_json")));
    }
}
