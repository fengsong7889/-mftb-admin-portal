/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属专有软件组成部分，完整许可见仓库根目录 LICENSE。
 */
package com.mftb.admin.config;

import com.mftb.admin.config.migration.ContractSpec;
import com.mftb.admin.config.migration.MigrationLock;
import com.mftb.admin.config.migration.SchemaContractProvider;
import com.mftb.admin.service.BillingMetadataService;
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

/** P1 元数据和集团默认 expand；不修改现有金额，不开启新币种交易。 */
@Slf4j
@Component
@Order(70)
@RequiredArgsConstructor
public class BillingCurrencySchemaInitializer implements CommandLineRunner, SchemaContractProvider {
    public static final String VERSION = "billing:currency-metadata-v1";
    public static final String MENU_VERSION = "billing:currency-menu-v1.0";
    public static final String SCRIPT = "405_billing_currency_metadata.sql";
    static final String MENU_KEY = "billing-territory-config";
    static final String MENU_PATH = "/territory-currency-config";
    static final String MENU_ACTIONS = "[\"view\",\"edit\"]";
    private static final Pattern TABLE = Pattern.compile("CREATE TABLE IF NOT EXISTS ([a-z_]+)");
    private static final Pattern COLUMN = Pattern.compile("(?m)^  ([a-z_]+)\\s+(?:CHAR|VARCHAR|TINYINT|BIGINT|JSON|DATETIME)");
    private static final Pattern CONSTRAINT = Pattern.compile("CONSTRAINT ([a-z_]+)");
    private static final Pattern INDEX = Pattern.compile("(?:UNIQUE KEY|KEY) ([a-z_]+)");
    private final JdbcTemplate jdbc;
    private final SchemaVersionTracker tracker;
    private final MigrationLock lock;

    @Override
    public List<ContractSpec> contracts() {
        List<ContractSpec> result = new ArrayList<>();
        for (String sql : MeetingMinutesSchema.statements(SCRIPT)) {
            var table = TABLE.matcher(sql);
            if (!table.find()) continue;
            if (!Set.of("sys_currency","sys_billing_territory","biz_group_billing_market","biz_billing_idempotency").contains(table.group(1)))
                throw new IllegalStateException("交易元数据 DDL 包含非预期表");
            List<ContractSpec.ColumnSpec> columns = new ArrayList<>();
            var column = COLUMN.matcher(sql);
            while (column.find()) columns.add(new ContractSpec.ColumnSpec(column.group(1),null));
            List<ContractSpec.IndexSpec> indexes = new ArrayList<>();
            indexes.add(new ContractSpec.IndexSpec("PRIMARY",null));
            var index = INDEX.matcher(sql);
            while (index.find()) indexes.add(new ContractSpec.IndexSpec(index.group(1),null));
            result.add(new ContractSpec("billing:"+table.group(1),table.group(1),sql,columns,indexes));
        }
        if (result.size()!=4) throw new IllegalStateException("交易元数据 DDL 不完整");
        result.add(new ContractSpec("billing:group-default","biz_merchant_group",null,
            List.of(new ContractSpec.ColumnSpec("default_billing_territory_code",null))));
        return result;
    }
    @Override
    public void run(String... args) {
        String database = jdbc.queryForObject("SELECT DATABASE()",String.class);
        lock.runExclusive("mftb:schema:"+database,120,()->{
            tracker.applyOnce(VERSION,this::migrate,this::verify);
            verify();
            reconcileMenu();
        });
    }
    void migrate() {
        log.info("开始迁移国家/地区与币种元数据，保持 legacy_mop");
        for (String sql : MeetingMinutesSchema.statements(SCRIPT)) jdbc.execute(sql);
        Integer count = jdbc.queryForObject("SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='biz_merchant_group' AND COLUMN_NAME='default_billing_territory_code'",Integer.class);
        if (count!=null && count==0) jdbc.execute("ALTER TABLE biz_merchant_group ADD COLUMN default_billing_territory_code CHAR(2) CHARACTER SET ascii COLLATE ascii_bin NULL DEFAULT 'MO'");
        jdbc.update("UPDATE biz_merchant_group SET default_billing_territory_code='MO' WHERE default_billing_territory_code IS NULL");
        Integer fk = jdbc.queryForObject("SELECT COUNT(*) FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='biz_merchant_group' AND CONSTRAINT_NAME='fk_group_billing_default'",Integer.class);
        if (fk!=null && fk==0) jdbc.execute("ALTER TABLE biz_merchant_group ADD CONSTRAINT fk_group_billing_default FOREIGN KEY (default_billing_territory_code) REFERENCES sys_billing_territory(territory_code)");
        jdbc.update("INSERT INTO sys_menu (menu_key,name,name_en,parent_id,icon,sort_order,type,status,deleted,system_code) SELECT 'billing-territory-config','國家/地區與幣種配置','Territory & Currency Configuration',NULL,'GlobalOutlined',6,2,1,0,'platform' WHERE NOT EXISTS (SELECT 1 FROM sys_menu WHERE menu_key='billing-territory-config')");
        jdbc.update("UPDATE sys_menu SET parent_id=NULL,type=2,system_code='platform',icon=CASE WHEN icon IS NULL OR icon='' THEN 'GlobalOutlined' ELSE icon END WHERE menu_key='billing-territory-config' AND deleted=0");
        // 不复制翻译/规则权限；新菜单必须独立显式授权。
        // 只为原合法集团下门店实际品牌补 MO 授权，不改变用户菜单权限或物理地址。
        jdbc.query("SELECT DISTINCT g.id,s.brand FROM biz_merchant_group g JOIN biz_store s ON s.group_id=g.id WHERE g.deleted=0 AND s.deleted=0 AND s.brand IS NOT NULL",(org.springframework.jdbc.core.RowCallbackHandler)rs->{
            for (String brand : rs.getString(2).split(",")) {
                String normalized = brand.trim();
                if (normalized.isEmpty()) continue;
                jdbc.update("INSERT INTO biz_group_billing_market (group_id,brand,territory_code) SELECT ?,?,'MO' WHERE NOT EXISTS (SELECT 1 FROM biz_group_billing_market WHERE group_id=? AND brand=? AND territory_code='MO')",rs.getLong(1),normalized,rs.getLong(1),normalized);
            }
        });
    }
    /** 菜单展示契约独立登记；已迁移库每次启动仍校正，不授予角色或部门任何权限。 */
    void reconcileMenu() {
        if (!tracker.applyOnce(MENU_VERSION, this::seedMenu, this::verifyMenu)) {
            seedMenu();
            verifyMenu();
        }
    }

    void seedMenu() {
        jdbc.update("INSERT INTO sys_menu (menu_key,name,name_en,parent_id,path,icon,sort_order,type,actions,status,deleted,system_code,updated_by) "
                + "SELECT ?,'國家/地區與幣種配置','Territory & Currency Configuration',NULL,?,'GlobalOutlined',6,2,?,1,0,'platform','system' "
                + "WHERE NOT EXISTS (SELECT 1 FROM sys_menu WHERE menu_key=?)",
                MENU_KEY, MENU_PATH, MENU_ACTIONS, MENU_KEY);
        // 保留人工停用/删除、显示名称和排序；可授权动作固定为方案的 view/edit，不沿用通用 CRUD。
        jdbc.update("UPDATE sys_menu SET parent_id=NULL,type=2,system_code='platform',path=?,icon='GlobalOutlined',actions=?,updated_by='system' "
                + "WHERE menu_key=? AND deleted=0 AND (parent_id IS NOT NULL OR type<>2 OR system_code IS NULL OR system_code<>'platform' "
                + "OR path IS NULL OR path<>? OR icon IS NULL OR icon<>'GlobalOutlined' OR actions IS NULL OR actions<>?)",
                MENU_PATH, MENU_ACTIONS, MENU_KEY, MENU_PATH, MENU_ACTIONS);
    }

    void verifyMenu() {
        Integer count = jdbc.queryForObject("SELECT COUNT(*) FROM sys_menu WHERE menu_key=? AND (deleted=1 OR "
                + "(deleted=0 AND parent_id IS NULL AND type=2 AND system_code='platform' AND path=? AND actions=? AND icon='GlobalOutlined'))",
                Integer.class, MENU_KEY, MENU_PATH, MENU_ACTIONS);
        if (count == null || count != 1) throw new IllegalStateException("国家/地区与币种配置菜单未就绪");
    }

    void verify() {
        for (ContractSpec contract : contracts()) {
            List<String> columns = jdbc.queryForList("SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=?",String.class,contract.table());
            if (!columns.containsAll(contract.requiredColumns().stream().map(ContractSpec.ColumnSpec::column).toList())) throw new IllegalStateException("交易元数据字段未就绪");
            List<String> indexes = jdbc.queryForList("SELECT DISTINCT INDEX_NAME FROM INFORMATION_SCHEMA.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=?",String.class,contract.table());
            if (!indexes.containsAll(contract.requiredIndexes().stream().map(ContractSpec.IndexSpec::index).toList())) throw new IllegalStateException("交易元数据索引未就绪");
            if (contract.createTableIfMissing()==null) continue;
            List<String> constraints = jdbc.queryForList("SELECT CONSTRAINT_NAME FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND ENFORCED='YES'",String.class,contract.table());
            var matcher = CONSTRAINT.matcher(contract.createTableIfMissing());
            while (matcher.find()) if (!constraints.contains(matcher.group(1))) throw new IllegalStateException("交易元数据约束未就绪");
        }
        jdbc.query("SELECT territory_code,country_code,currency_code FROM sys_billing_territory",(org.springframework.jdbc.core.RowCallbackHandler)rs->BillingMetadataService.validateTerritoryMapping(rs.getString(1),rs.getString(2),rs.getString(3)));
        jdbc.query("SELECT currency_code,minor_unit FROM sys_currency",(org.springframework.jdbc.core.RowCallbackHandler)rs->{
            BillingMetadataService.validateCurrencyCode(rs.getString(1));
            if (java.util.Currency.getInstance(rs.getString(1)).getDefaultFractionDigits()!=rs.getInt(2)) throw new IllegalStateException("币种精度与 ISO 不符");
        });
        Integer defaults = jdbc.queryForObject("SELECT COUNT(*) FROM sys_billing_territory WHERE territory_code IN ('CN','MO','US')",Integer.class);
        if (defaults==null || defaults!=3) throw new IllegalStateException("首批交易地区元数据不齐备");
        Integer groupFk = jdbc.queryForObject("SELECT COUNT(*) FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='biz_merchant_group' AND CONSTRAINT_NAME='fk_group_billing_default'",Integer.class);
        if (groupFk==null || groupFk!=1) throw new IllegalStateException("集团交易地区关联约束未就绪");
        Integer invalid = jdbc.queryForObject("SELECT COUNT(*) FROM sys_currency WHERE enabled=1 AND minor_unit<>2",Integer.class);
        if (invalid==null || invalid!=0) throw new IllegalStateException("存在不受支持的启用币种");
        var metadata = new BillingMetadataService(jdbc).metadata();
        if (!Set.of("legacy_mop","snapshot_only","multi_currency").contains(metadata.moneyMode()) || !metadata.contextVersion().matches("[1-9][0-9]*"))
            throw new IllegalStateException("交易模式或修订号未就绪");
        new BillingMetadataService(jdbc).requireEnabledTerritory(metadata.defaultTerritoryCode());
    }
}
