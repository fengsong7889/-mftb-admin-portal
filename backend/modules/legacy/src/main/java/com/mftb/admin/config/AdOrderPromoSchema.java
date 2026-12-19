/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属作者个人所有的专有软件，完整许可见仓库根目录 LICENSE。
 */
package com.mftb.admin.config;

import com.mftb.admin.config.migration.ContractSpec;
import org.springframework.jdbc.core.JdbcTemplate;
import java.util.List;

/** DDL 真源，初始化器与每次启动的结构契约复用。 */
public final class AdOrderPromoSchema {
    private AdOrderPromoSchema() {}
    public static final String TABLE = "biz_ad_order_promo_snapshot";
    public static final String DDL = """
        CREATE TABLE IF NOT EXISTS biz_ad_order_promo_snapshot (
          id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
          order_id BIGINT NOT NULL,
          source VARCHAR(8) NOT NULL,
          schema_version INT NOT NULL DEFAULT 1,
          data_version BIGINT NOT NULL DEFAULT 1,
          generator_version VARCHAR(32) NULL,
          eligibility_key VARCHAR(64) NOT NULL,
          payload JSON NOT NULL,
          generated_at DATETIME NOT NULL,
          updated_at DATETIME NOT NULL,
          UNIQUE KEY uk_ad_promo_order (order_id),
          CONSTRAINT fk_ad_promo_order FOREIGN KEY (order_id) REFERENCES biz_ad_order(id),
          CONSTRAINT ck_ad_promo_source CHECK (source IN ('MOCK', 'REAL')),
          CONSTRAINT ck_ad_promo_version CHECK (schema_version > 0 AND data_version > 0)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='订单推广效果共享快照（不参与资金计算）'
        """;

    public static ContractSpec contract() {
        return new ContractSpec("ad-order-promo-snapshot", TABLE, DDL,
                List.of("id", "order_id", "source", "schema_version", "data_version", "generator_version",
                        "eligibility_key", "payload", "generated_at", "updated_at").stream()
                        .map(name -> new ContractSpec.ColumnSpec(name, null)).toList(),
                List.of(new ContractSpec.IndexSpec("uk_ad_promo_order", null)));
    }

    /** 验证真实表、必需列和约束；漂移不得记录为迁移成功。 */
    public static void verify(JdbcTemplate jdbc) {
        for (ContractSpec.ColumnSpec column : contract().requiredColumns()) {
            Integer count = jdbc.queryForObject("SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS "
                    + "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?",
                    Integer.class, TABLE, column.column());
            if (count == null || count != 1) throw new IllegalStateException("推广快照结构未就绪");
        }
        for (String constraint : List.of("uk_ad_promo_order", "fk_ad_promo_order", "ck_ad_promo_source", "ck_ad_promo_version")) {
            Integer count = jdbc.queryForObject("SELECT COUNT(*) FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS "
                    + "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND CONSTRAINT_NAME = ?",
                    Integer.class, TABLE, constraint);
            if (count == null || count != 1) throw new IllegalStateException("推广快照约束未就绪");
        }
    }
}
