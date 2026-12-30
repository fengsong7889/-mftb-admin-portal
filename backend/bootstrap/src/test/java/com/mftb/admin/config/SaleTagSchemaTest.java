/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
package com.mftb.admin.config;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** 商品售卖标签独立词库两表契约结构断言（不依赖数据库）。 */
class SaleTagSchemaTest {
    @Test
    void registersDictAndRelContracts() {
        var contracts = SaleTagSchema.contractSpecs();
        assertEquals(2, contracts.size());
        assertEquals("sale-tag", contracts.get(0).name());
        assertEquals("biz_sale_tag", contracts.get(0).table());
        assertEquals("sale-tag-rel", contracts.get(1).name());
        assertEquals("biz_sale_tag_rel", contracts.get(1).table());
        // 字典按频道唯一，赋值外键引用字典——频道隔离与引用完整性都靠这两条兜底
        assertTrue(contracts.get(0).createTableIfMissing().contains("uk_sale_tag_channel_name"));
        assertTrue(contracts.get(1).createTableIfMissing().contains("fk_sale_tag_rel_tag"));
        assertTrue(contracts.get(0).requiredColumns().stream().anyMatch(c -> c.column().equals("biz_channel")));
        assertTrue(contracts.get(1).requiredColumns().stream().anyMatch(c -> c.column().equals("product_id")));
    }
}
