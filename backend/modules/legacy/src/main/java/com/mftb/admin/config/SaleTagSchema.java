/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.config;

import com.mftb.admin.config.migration.ContractSpec;
import com.mftb.admin.config.migration.MigrationLock;
import com.mftb.admin.config.migration.SchemaContractProvider;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.CommandLineRunner;
import org.springframework.core.annotation.Order;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

import java.util.List;
import java.util.regex.Pattern;

/**
 * 商品售卖标签独立词库表结构、启动后置校验与每次启动自愈契约。
 * <p>与「瀑布流计分词库」prom_word_library、「门店身份标签」biz_store.store_group 完全分离，
 * 本类只建两张新表，不触碰计分策略 biz_ad_product_tag_policy，也不扩列旧商品标签字典。
 */
@Slf4j
@Component
@Order(62)
@RequiredArgsConstructor
public class SaleTagSchema implements CommandLineRunner, SchemaContractProvider {
    public static final String VERSION = "merchant:sale-tag-v1.0";
    public static final String SCRIPT = "416_product_sale_tag.sql";
    public static final String TAG_TABLE = "biz_sale_tag";
    public static final String REL_TABLE = "biz_sale_tag_rel";
    private static final Pattern CONSTRAINT = Pattern.compile("CONSTRAINT ([a-z_]+)");

    public static final String TAG_DDL = "CREATE TABLE IF NOT EXISTS biz_sale_tag ("
            + "id BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT '主键ID', "
            + "biz_channel TINYINT NOT NULL COMMENT '业务频道：1=美食外卖 2=超市百货 3=团购到店', "
            + "name_zh VARCHAR(64) NOT NULL COMMENT '標籤名稱（中文）', "
            + "name_en VARCHAR(64) NULL COMMENT '標籤名稱（英文）', "
            + "bg_color VARCHAR(16) NULL COMMENT '背景顏色（hex）', "
            + "text_color VARCHAR(16) NULL COMMENT '文字顏色（hex）', "
            + "sort_order INT NOT NULL DEFAULT 0 COMMENT '排序值', "
            + "status TINYINT NOT NULL DEFAULT 1 COMMENT '状态：1=启用 2=停用', "
            + "updated_by VARCHAR(64) NULL COMMENT '更新人', "
            + "deleted TINYINT NOT NULL DEFAULT 0 COMMENT '逻辑删除：0=未删除 1=已删除', "
            + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间', "
            + "updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间', "
            + "UNIQUE KEY uk_sale_tag_channel_name (biz_channel, name_zh), "
            + "KEY idx_sale_tag_channel_status (biz_channel, status, sort_order)"
            + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='商品售卖标签独立字典'";

    public static final String REL_DDL = "CREATE TABLE IF NOT EXISTS biz_sale_tag_rel ("
            + "id BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT '主键ID', "
            + "biz_channel TINYINT NOT NULL COMMENT '业务频道：1=美食外卖 2=超市百货 3=团购到店（决定商品来源表）', "
            + "product_id BIGINT NOT NULL COMMENT '商品ID：频道1/2→biz_delivery_product.id，频道3→biz_groupbuy_product.id', "
            + "tag_id BIGINT NOT NULL COMMENT '售卖标签ID（关联 biz_sale_tag.id）', "
            + "sort_order INT NOT NULL DEFAULT 0 COMMENT '展示排序值', "
            + "updated_by VARCHAR(64) NULL COMMENT '更新人', "
            + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间', "
            + "updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间', "
            + "UNIQUE KEY uk_sale_tag_rel (biz_channel, product_id, tag_id), "
            + "KEY idx_sale_tag_rel_product (biz_channel, product_id), "
            + "KEY idx_sale_tag_rel_tag (tag_id), "
            + "CONSTRAINT fk_sale_tag_rel_tag FOREIGN KEY (tag_id) REFERENCES biz_sale_tag (id)"
            + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='商品售卖标签赋值关系（单商品≤10，服务端裁决）'";

    private final JdbcTemplate jdbc;
    private final SchemaVersionTracker tracker;
    private final MigrationLock lock;

    @Override
    public List<ContractSpec> contracts() {
        return contractSpecs();
    }

    public static List<ContractSpec> contractSpecs() {
        return List.of(
                new ContractSpec("sale-tag", TAG_TABLE, TAG_DDL,
                        List.of(new ContractSpec.ColumnSpec("biz_channel", null),
                                new ContractSpec.ColumnSpec("name_zh", null),
                                new ContractSpec.ColumnSpec("status", null),
                                new ContractSpec.ColumnSpec("deleted", null)),
                        List.of(new ContractSpec.IndexSpec("PRIMARY", null))),
                new ContractSpec("sale-tag-rel", REL_TABLE, REL_DDL,
                        List.of(new ContractSpec.ColumnSpec("biz_channel", null),
                                new ContractSpec.ColumnSpec("product_id", null),
                                new ContractSpec.ColumnSpec("tag_id", null)),
                        List.of(new ContractSpec.IndexSpec("PRIMARY", null)))
        );
    }

    @Override
    public void run(String... args) {
        String database = jdbc.queryForObject("SELECT DATABASE()", String.class);
        lock.runExclusive("mftb:schema:" + database, 120, () -> {
            tracker.applyOnce(VERSION, this::migrate, this::verify);
            verify();
        });
    }

    /** 先建字典再建赋值（后者外键引用前者）；任何失败都抛出，绝不吞异常误记已迁移。 */
    void migrate() {
        contracts().forEach(contract -> jdbc.execute(contract.createTableIfMissing()));
    }

    void verify() {
        for (ContractSpec contract : contracts()) {
            List<String> columns = jdbc.queryForList("SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS "
                    + "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?", String.class, contract.table());
            for (ContractSpec.ColumnSpec column : contract.requiredColumns()) {
                if (!columns.contains(column.column())) throw new IllegalStateException("商品售卖标签结构未就绪: " + contract.table() + "." + column.column());
            }
            List<String> constraints = jdbc.queryForList("SELECT CONSTRAINT_NAME FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS "
                    + "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND ENFORCED = 'YES'", String.class, contract.table());
            var expected = CONSTRAINT.matcher(contract.createTableIfMissing());
            while (expected.find()) {
                if (!constraints.contains(expected.group(1))) throw new IllegalStateException("商品售卖标签约束未就绪: " + expected.group(1));
            }
            if (!constraints.contains("PRIMARY")) throw new IllegalStateException("商品售卖标签主键未就绪: " + contract.table());
        }
        log.info("商品售卖标签独立词库两表结构与约束已就绪");
    }
}
