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
import com.mftb.admin.service.support.ProductTagScoringPolicy;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.CommandLineRunner;
import org.springframework.core.annotation.Order;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

import java.util.List;
import java.util.regex.Pattern;

/** 商品标签计分策略独立表结构、种子与启动后置校验。 */
@Slf4j
@Component
@Order(61)
@RequiredArgsConstructor
public class ProductTagScoringPolicySchema implements CommandLineRunner, SchemaContractProvider {
    public static final String VERSION = "adpromo:product-tag-policy-v1.0";
    public static final String SCRIPT = "412_product_tag_scoring_policy.sql";
    private static final Pattern CONSTRAINT = Pattern.compile("CONSTRAINT ([a-z_]+)");

    public static final String POLICY_DDL = "CREATE TABLE IF NOT EXISTS biz_ad_product_tag_policy ("
            + "id TINYINT NOT NULL, "
            + "schema_version INT NOT NULL, "
            + "revision INT NOT NULL, "
            + "config_json JSON NOT NULL, "
            + "created_at DATETIME(3) NOT NULL, "
            + "updated_at DATETIME(3) NOT NULL, "
            + "updated_by VARCHAR(64) NOT NULL, "
            + "PRIMARY KEY (id), "
            + "CONSTRAINT ck_ad_product_tag_policy_singleton CHECK (id = 1), "
            + "CONSTRAINT ck_ad_product_tag_policy_version CHECK (schema_version = 1 AND revision >= 1), "
            + "CONSTRAINT ck_ad_product_tag_policy_object CHECK (JSON_TYPE(config_json) = 'OBJECT')"
            + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='商品标签计分策略当前版本'";

    public static final String REVISION_DDL = "CREATE TABLE IF NOT EXISTS biz_ad_product_tag_revision ("
            + "policy_id TINYINT NOT NULL, "
            + "revision INT NOT NULL, "
            + "schema_version INT NOT NULL, "
            + "config_json JSON NOT NULL, "
            + "created_at DATETIME(3) NOT NULL, "
            + "created_by VARCHAR(64) NOT NULL, "
            + "PRIMARY KEY (policy_id, revision), "
            + "CONSTRAINT fk_ad_product_tag_policy FOREIGN KEY (policy_id) REFERENCES biz_ad_product_tag_policy (id), "
            + "CONSTRAINT ck_ad_product_tag_revision_version CHECK (schema_version = 1 AND revision >= 1), "
            + "CONSTRAINT ck_ad_product_tag_revision_object CHECK (JSON_TYPE(config_json) = 'OBJECT')"
            + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='商品标签计分策略不可变版本'";

    private final JdbcTemplate jdbc;
    private final SchemaVersionTracker tracker;
    private final MigrationLock lock;

    @Override
    public List<ContractSpec> contracts() {
        return contractSpecs();
    }

    public static List<ContractSpec> contractSpecs() {
        return List.of(
                new ContractSpec("product-tag-policy", ProductTagScoringPolicy.POLICY_TABLE, POLICY_DDL,
                        List.of(new ContractSpec.ColumnSpec("id", null),
                                new ContractSpec.ColumnSpec("schema_version", null),
                                new ContractSpec.ColumnSpec("revision", null),
                                new ContractSpec.ColumnSpec("config_json", null),
                                new ContractSpec.ColumnSpec("created_at", null),
                                new ContractSpec.ColumnSpec("updated_at", null),
                                new ContractSpec.ColumnSpec("updated_by", null)),
                        List.of(new ContractSpec.IndexSpec("PRIMARY", null))),
                new ContractSpec("product-tag-policy-revision", ProductTagScoringPolicy.REVISION_TABLE, REVISION_DDL,
                        List.of(new ContractSpec.ColumnSpec("policy_id", null),
                                new ContractSpec.ColumnSpec("revision", null),
                                new ContractSpec.ColumnSpec("schema_version", null),
                                new ContractSpec.ColumnSpec("config_json", null),
                                new ContractSpec.ColumnSpec("created_at", null),
                                new ContractSpec.ColumnSpec("created_by", null)),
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

    void migrate() {
        contracts().forEach(contract -> jdbc.execute(contract.createTableIfMissing()));
        jdbc.update("INSERT INTO biz_ad_product_tag_policy (id, schema_version, revision, config_json, created_at, updated_at, updated_by) "
                        + "SELECT 1, 1, 1, ?, UTC_TIMESTAMP(3), UTC_TIMESTAMP(3), 'system' WHERE NOT EXISTS "
                        + "(SELECT 1 FROM biz_ad_product_tag_policy WHERE id = 1)",
                ProductTagScoringPolicy.defaults().toString());
        jdbc.update("INSERT INTO biz_ad_product_tag_revision (policy_id, revision, schema_version, config_json, created_at, created_by) "
                + "SELECT id, revision, schema_version, config_json, updated_at, updated_by FROM biz_ad_product_tag_policy p "
                + "WHERE p.id = 1 AND p.revision = 1 AND NOT EXISTS "
                + "(SELECT 1 FROM biz_ad_product_tag_revision r WHERE r.policy_id = p.id AND r.revision = p.revision)");
    }

    void verify() {
        for (ContractSpec contract : contracts()) {
            List<String> columns = jdbc.queryForList("SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS "
                    + "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?", String.class, contract.table());
            for (ContractSpec.ColumnSpec column : contract.requiredColumns()) {
                if (!columns.contains(column.column())) throw new IllegalStateException("商品标签计分策略结构未就绪: " + contract.table() + "." + column.column());
            }
            List<String> constraints = jdbc.queryForList("SELECT CONSTRAINT_NAME FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS "
                    + "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND ENFORCED = 'YES'", String.class, contract.table());
            var expected = CONSTRAINT.matcher(contract.createTableIfMissing());
            while (expected.find()) {
                if (!constraints.contains(expected.group(1))) throw new IllegalStateException("商品标签计分策略约束未就绪: " + expected.group(1));
            }
            if (!constraints.contains("PRIMARY")) throw new IllegalStateException("商品标签计分策略主键未就绪: " + contract.table());
        }
        List<String> current = jdbc.queryForList("SELECT config_json FROM biz_ad_product_tag_policy WHERE id = 1", String.class);
        if (current.size() != 1) throw new IllegalStateException("商品标签计分策略默认记录未就绪");
        Integer schemaVersion = jdbc.queryForObject("SELECT schema_version FROM biz_ad_product_tag_policy WHERE id = 1", Integer.class);
        ProductTagScoringPolicy.parseStored(current.get(0), schemaVersion == null ? 0 : schemaVersion);
        Long matched = jdbc.queryForObject("SELECT COUNT(*) FROM biz_ad_product_tag_policy p JOIN biz_ad_product_tag_revision r "
                + "ON r.policy_id = p.id AND r.revision = p.revision WHERE p.id = 1 AND p.schema_version = r.schema_version "
                + "AND p.config_json = r.config_json", Long.class);
        if (matched == null || matched != 1L) throw new IllegalStateException("商品标签计分策略当前版本与历史快照不一致");
        log.info("商品标签计分策略结构、约束及版本快照已就绪");
    }
}
