/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属作者个人所有的专有软件，完整许可见仓库根目录 LICENSE。
 */
package com.mftb.admin.config;

import com.mftb.admin.config.migration.ContractSpec;
import com.mftb.admin.config.migration.SchemaContractProvider;
import org.springframework.stereotype.Component;
import org.springframework.jdbc.core.JdbcTemplate;
import java.util.List;

/** 金字招牌订单明细的结构真源；迁移与每次启动自愈共用，保留既有订单。 */
@Component
public final class AdSignboardOrderSchema implements SchemaContractProvider {
    public AdSignboardOrderSchema() {}

    @Override
    public List<ContractSpec> contracts() { return List.of(contract()); }
    public static final String TABLE = "biz_ad_order_item_signboard";
    public static final String VERSION = "adpromo:signboard-order-item-v1.0";
    public static final String DDL = """
        CREATE TABLE IF NOT EXISTS biz_ad_order_item_signboard (
          id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
          order_id BIGINT NOT NULL,
          order_no VARCHAR(64) NOT NULL,
          biz_date DATE NOT NULL,
          label_type VARCHAR(32) NOT NULL,
          scenario VARCHAR(32) DEFAULT NULL COMMENT '场景：all_macau/all_macau_category/district/district_category，统计类为空',
          original_price DECIMAL(12,2) NOT NULL DEFAULT 0.00,
          sale_price DECIMAL(12,2) NOT NULL DEFAULT 0.00,
          refund_price DECIMAL(12,2) NOT NULL DEFAULT 0.00,
          delivery_status TINYINT NOT NULL DEFAULT 1,
          deleted TINYINT DEFAULT 0,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          KEY idx_ad_item_signboard_order (order_id),
          KEY idx_ad_item_signboard_cell (biz_date, label_type),
          KEY idx_ad_item_signboard_status (delivery_status),
          CONSTRAINT fk_ad_item_signboard_order FOREIGN KEY (order_id) REFERENCES biz_ad_order(id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='金字招牌订单明细表（标签x日期，金额MOP）'
        """;

    public static ContractSpec contract() {
        return new ContractSpec("ad-signboard-order-item", TABLE, DDL,
                List.of("id", "order_id", "order_no", "biz_date", "label_type", "scenario",
                        "original_price", "sale_price", "refund_price", "delivery_status",
                        "deleted", "created_at", "updated_at").stream()
                        .map(name -> new ContractSpec.ColumnSpec(name, name.equals("scenario")
                                ? "ALTER TABLE biz_ad_order_item_signboard ADD COLUMN scenario VARCHAR(32) DEFAULT NULL"
                                : null)).toList(),
                List.of(new ContractSpec.IndexSpec("idx_ad_item_signboard_order",
                                "ALTER TABLE biz_ad_order_item_signboard ADD KEY idx_ad_item_signboard_order (order_id)"),
                        new ContractSpec.IndexSpec("idx_ad_item_signboard_cell",
                                "ALTER TABLE biz_ad_order_item_signboard ADD KEY idx_ad_item_signboard_cell (biz_date, label_type)"),
                        new ContractSpec.IndexSpec("idx_ad_item_signboard_status",
                                "ALTER TABLE biz_ad_order_item_signboard ADD KEY idx_ad_item_signboard_status (delivery_status)")));
    }

    public static void ensure(JdbcTemplate jdbc) {
        jdbc.execute(DDL);
        for (ContractSpec.ColumnSpec column : contract().requiredColumns()) {
            if (column.healable() && columnCount(jdbc, column.column()) == 0) jdbc.execute(column.addColumnDdl());
        }
        for (ContractSpec.IndexSpec index : contract().requiredIndexes()) {
            if (indexCount(jdbc, index.index()) == 0) jdbc.execute(index.addIndexDdl());
        }
    }

    /** 后置校验失败必须抛出，不得把缺表/缺列记成迁移成功。 */
    public static void verify(JdbcTemplate jdbc) {
        for (ContractSpec.ColumnSpec column : contract().requiredColumns()) {
            if (columnCount(jdbc, column.column()) != 1) throw new IllegalStateException("金字招牌订单明细结构未就绪");
        }
        for (ContractSpec.IndexSpec index : contract().requiredIndexes()) {
            if (indexCount(jdbc, index.index()) == 0) throw new IllegalStateException("金字招牌订单明细索引未就绪");
        }
    }

    private static int columnCount(JdbcTemplate jdbc, String column) {
        Integer count = jdbc.queryForObject("SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS "
                + "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?", Integer.class, TABLE, column);
        return count == null ? 0 : count;
    }

    private static int indexCount(JdbcTemplate jdbc, String index) {
        Integer count = jdbc.queryForObject("SELECT COUNT(*) FROM INFORMATION_SCHEMA.STATISTICS "
                + "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ?", Integer.class, TABLE, index);
        return count == null ? 0 : count;
    }
}
