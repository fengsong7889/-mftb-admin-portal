/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.config;

import com.mftb.admin.config.migration.ContractSpec;
import com.mftb.admin.config.migration.MigrationLock;
import com.mftb.admin.config.migration.SchemaContractProvider;
import com.mftb.admin.service.support.AdTagDecayPolicy;
import com.mftb.admin.service.AdTagDecayPolicyService;
import org.springframework.beans.factory.annotation.Value;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.CommandLineRunner;
import org.springframework.core.annotation.Order;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.regex.Pattern;

/** 广告标签策略迁移与结构契约共用 classpath DDL；任何失败均阻止迁移记为成功。 */
@Slf4j
@Component
@Order(60)
@RequiredArgsConstructor
public class AdTagDecaySchema implements CommandLineRunner, SchemaContractProvider {
    public static final String VERSION = "adpromo:tag-decay-policy-v1.0";
    public static final String SCRIPT = "366_ad_tag_decay_policy.sql";
    public static final String V2_VERSION = "adpromo:tag-policy-v2.0";
    public static final String V2_SCRIPT = "367_ad_tag_policy_v2.sql";
    public static final String V3_VERSION = "adpromo:tag-policy-v3.0";
    public static final String V3_SCRIPT = "370_ad_tag_policy_v3.sql";
    private static final String V1_CHECK = "schema_version=1andrevision>=1";
    private static final String V2_CHECK = "schema_versionin1,2andrevision>=1";
    private static final String V3_CHECK = "schema_versionin1,2,3andrevision>=1";
    private static final Pattern TABLE = Pattern.compile("CREATE TABLE IF NOT EXISTS ([a-z_]+)");
    private static final Pattern COLUMN = Pattern.compile("(?m)^    ([a-z_]+)\\s+(?:TINYINT|INT|JSON|DATETIME|VARCHAR)");
    private static final Pattern CONSTRAINT = Pattern.compile("CONSTRAINT ([a-z_]+)");
    private final JdbcTemplate jdbc;
    private final SchemaVersionTracker tracker;
    private final MigrationLock lock;
    private final AdTagDecayPolicyService policyService;
    @Value("${ad.tag-decay.v2-enabled:${AD_TAG_DECAY_V2_ENABLED:false}}")
    private boolean v2Enabled;
    @Value("${ad.tag-decay.v3-enabled:${AD_TAG_DECAY_V3_ENABLED:false}}")
    private boolean v3Enabled;

    @Override
    public List<ContractSpec> contracts() {
        List<ContractSpec> result = new ArrayList<>();
        for (String sql : MeetingMinutesSchema.statements(SCRIPT)) {
            var table = TABLE.matcher(sql);
            if (!table.find() || !Set.of("biz_ad_tag_decay_policy", "biz_ad_tag_decay_revision").contains(table.group(1))) {
                throw new IllegalStateException("标签策略 DDL 包含非预期语句");
            }
            var columns = new ArrayList<ContractSpec.ColumnSpec>();
            var column = COLUMN.matcher(sql);
            while (column.find()) columns.add(new ContractSpec.ColumnSpec(column.group(1), null));
            result.add(new ContractSpec("ad-tag-decay:" + table.group(1), table.group(1), sql, columns,
                    List.of(new ContractSpec.IndexSpec("PRIMARY", null))));
        }
        if (result.size() != 2) throw new IllegalStateException("标签策略 DDL 不完整");
        return result;
    }

    @Override
    public void run(String... args) {
        String database = jdbc.queryForObject("SELECT DATABASE()", String.class);
        lock.runExclusive("mftb:schema:" + database, 120, () -> {
            tracker.applyOnce(VERSION, this::migrate, this::verify);
            // 历史留痕和约束也属于就绪条件，不能只在首次迁移时检查。
            verify();
            // v3 从 v1 或 v2 都能直接展平，启用时不再叠加跑 v2 校验，避免升级后恒 503。
            if (v3Enabled) {
                tracker.applyOnce(V3_VERSION, this::migrateV3, this::verifyV3);
                verifyV3();
            } else if (v2Enabled) {
                tracker.applyOnce(V2_VERSION, this::migrateV2, this::verifyV2);
                verifyV2();
            }
        });
    }

    void migrate() {
        log.info("开始迁移标签衰变策略中心");
        contracts().forEach(contract -> jdbc.execute(contract.createTableIfMissing()));
        jdbc.update("INSERT INTO biz_ad_tag_decay_policy (id, schema_version, revision, config_json, created_at, updated_at, updated_by) "
                        + "SELECT 1, 1, 1, ?, UTC_TIMESTAMP(3), UTC_TIMESTAMP(3), 'system' "
                        + "WHERE NOT EXISTS (SELECT 1 FROM biz_ad_tag_decay_policy WHERE id = 1)",
                AdTagDecayPolicy.defaults().toString());
        jdbc.update("INSERT INTO biz_ad_tag_decay_revision (policy_id, revision, schema_version, config_json, changed_scope, created_at, created_by) "
                + "SELECT id, revision, schema_version, config_json, 0, updated_at, updated_by FROM biz_ad_tag_decay_policy p "
                + "WHERE id = 1 AND revision = 1 AND NOT EXISTS (SELECT 1 FROM biz_ad_tag_decay_revision r WHERE r.policy_id = p.id AND r.revision = p.revision)");
    }

    /** 显式启用才升级，避免兼容发布的首个实例让仍在运行的旧实例读不了数据。 */
    void migrateV2() {
        log.info("开始升级标签策略 v2");
        List<String> ddl = MeetingMinutesSchema.statements(V2_SCRIPT);
        if (ddl.size() != 2) throw new IllegalStateException("标签策略 v2 DDL 不完整");
        replaceVersionCheck("biz_ad_tag_decay_policy", "ck_ad_decay_version", ddl.get(0), Set.of(V1_CHECK), V2_CHECK);
        replaceVersionCheck("biz_ad_tag_decay_revision", "ck_ad_decay_revision", ddl.get(1), Set.of(V1_CHECK), V2_CHECK);
        policyService.upgradeStorageToV2();
    }

    /** v3 不要求先跑 v2：只接受 v1/v2 两种约前态，其余漂移一律拒绝。 */
    void migrateV3() {
        log.info("开始升级标签策略 v3");
        List<String> ddl = MeetingMinutesSchema.statements(V3_SCRIPT);
        if (ddl.size() != 2) throw new IllegalStateException("标签策略 v3 DDL 不完整");
        replaceVersionCheck("biz_ad_tag_decay_policy", "ck_ad_decay_version", ddl.get(0), Set.of(V1_CHECK, V2_CHECK), V3_CHECK);
        replaceVersionCheck("biz_ad_tag_decay_revision", "ck_ad_decay_revision", ddl.get(1), Set.of(V1_CHECK, V2_CHECK), V3_CHECK);
        policyService.upgradeStorageToV3();
    }

    /** DDL 只能来自已登记的 classpath 脚本；一个 ALTER 同时移除旧 CHECK 并加回新 CHECK。 */
    private void replaceVersionCheck(String table, String constraint, String ddl, Set<String> acceptedBefore, String target) {
        String current = versionCheck(table, constraint);
        if (target.equals(current)) return;
        if (!acceptedBefore.contains(current)) throw new IllegalStateException("标签策略版本约束存在非预期漂移");
        jdbc.execute(ddl);
        if (!target.equals(versionCheck(table, constraint))) throw new IllegalStateException("标签策略版本约束升级失败");
    }

    private String versionCheck(String table, String constraint) {
        List<String> clauses = jdbc.queryForList("SELECT cc.CHECK_CLAUSE FROM information_schema.CHECK_CONSTRAINTS cc "
                + "JOIN information_schema.TABLE_CONSTRAINTS tc ON tc.CONSTRAINT_SCHEMA = cc.CONSTRAINT_SCHEMA AND tc.CONSTRAINT_NAME = cc.CONSTRAINT_NAME "
                + "WHERE tc.TABLE_SCHEMA = DATABASE() AND tc.TABLE_NAME = ? AND tc.CONSTRAINT_NAME = ? AND tc.ENFORCED = 'YES'",
                String.class, table, constraint);
        if (clauses.size() != 1) throw new IllegalStateException("标签策略版本约束未就绪");
        return clauses.get(0).replaceAll("[`\\s()]", "").toLowerCase(java.util.Locale.ROOT);
    }

    void verifyV2() {
        if (!V2_CHECK.equals(versionCheck("biz_ad_tag_decay_policy", "ck_ad_decay_version"))
                || !V2_CHECK.equals(versionCheck("biz_ad_tag_decay_revision", "ck_ad_decay_revision")))
            throw new IllegalStateException("标签策略 v2 版本约束未就绪");
        Integer version = jdbc.queryForObject("SELECT schema_version FROM biz_ad_tag_decay_policy WHERE id = 1", Integer.class);
        if (version == null || version != AdTagDecayPolicy.SCHEMA_VERSION_V2) throw new IllegalStateException("标签策略 v2 数据未就绪");
        verify();
    }

    void verifyV3() {
        if (!V3_CHECK.equals(versionCheck("biz_ad_tag_decay_policy", "ck_ad_decay_version"))
                || !V3_CHECK.equals(versionCheck("biz_ad_tag_decay_revision", "ck_ad_decay_revision")))
            throw new IllegalStateException("标签策略 v3 版本约束未就绪");
        Integer version = jdbc.queryForObject("SELECT schema_version FROM biz_ad_tag_decay_policy WHERE id = 1", Integer.class);
        if (version == null || version != AdTagDecayPolicy.SCHEMA_VERSION_V3) throw new IllegalStateException("标签策略 v3 数据未就绪");
        verify();
    }

    void verify() {
        for (var contract : contracts()) {
            var columns = jdbc.queryForList("SELECT COLUMN_NAME FROM information_schema.COLUMNS "
                    + "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?", String.class, contract.table());
            for (var column : contract.requiredColumns()) {
                if (!columns.contains(column.column())) throw new IllegalStateException("标签策略结构未就绪");
            }
            var constraints = jdbc.queryForList("SELECT CONSTRAINT_NAME FROM information_schema.TABLE_CONSTRAINTS "
                    + "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND ENFORCED = 'YES'", String.class, contract.table());
            var expected = CONSTRAINT.matcher(contract.createTableIfMissing());
            while (expected.find()) {
                if (!constraints.contains(expected.group(1))) throw new IllegalStateException("标签策略约束未就绪");
            }
            if (!constraints.contains("PRIMARY")) throw new IllegalStateException("标签策略主键未就绪");
        }
        var current = jdbc.queryForList("SELECT config_json FROM biz_ad_tag_decay_policy WHERE id = 1", String.class);
        if (current.size() != 1) throw new IllegalStateException("标签策略默认记录未就绪");
        Integer schemaVersion = jdbc.queryForObject("SELECT schema_version FROM biz_ad_tag_decay_policy WHERE id = 1", Integer.class);
        AdTagDecayPolicy.parseStored(current.get(0), schemaVersion == null ? 0 : schemaVersion);
        Long matched = jdbc.queryForObject("SELECT COUNT(*) FROM biz_ad_tag_decay_policy p JOIN biz_ad_tag_decay_revision r "
                + "ON r.policy_id = p.id AND r.revision = p.revision WHERE p.id = 1 AND p.schema_version = r.schema_version "
                + "AND p.config_json = r.config_json", Long.class);
        if (matched == null || matched != 1L) throw new IllegalStateException("标签策略当前版本与历史快照不一致");
        log.info("标签衰变策略中心结构、约束及版本快照已就绪");
    }
}
