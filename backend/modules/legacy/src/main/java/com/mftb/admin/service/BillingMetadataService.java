/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属专有软件组成部分，完整许可见仓库根目录 LICENSE。
 */
package com.mftb.admin.service;

import com.mftb.admin.dto.BillingTypes.*;
import com.mftb.admin.service.support.BillingException;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import java.util.Currency;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/** 数据库是配置真源；修订号由所有实例共用的行锁推进，不使用私有缓存。 */
@Service
@RequiredArgsConstructor
public class BillingMetadataService {
    private final JdbcTemplate jdbc;
    public static final String REVISION = "commerce.context_revision";
    public static final String DEFAULT = "commerce.default_territory";
    public static final String MODE = "commerce.money_mode";
    private static final Set<String> ISO_TERRITORIES = Set.of(Locale.getISOCountries());

    @Transactional(readOnly=true)
    public Metadata metadata() {
        // 先捕获修订号，客户端写入必须重新核验；任何读期间修改至多导致安全的 stale 拒绝。
        String version = currentVersion();
        return new Metadata(config(DEFAULT), config(MODE), version, territories(), currencies());
    }
    public String config(String key) {
        List<String> values = jdbc.queryForList("SELECT config_value FROM sys_config WHERE config_key=?", String.class, key);
        if (values.size()!=1 || values.get(0)==null) throw new BillingException(503,"BILLING_NOT_READY","交易配置尚未就緒");
        return values.get(0);
    }
    public String currentVersion() { return config(REVISION); }
    public String lockRevision(String expected) {
        String version = jdbc.queryForObject("SELECT config_value FROM sys_config WHERE config_key=? FOR UPDATE",String.class,REVISION);
        if (expected==null || !expected.equals(version)) throw new BillingException(409,"CONTEXT_STALE","交易配置已更新，請重新載入");
        return version;
    }
    void advance(String version) {
        String next = new java.math.BigInteger(version).add(java.math.BigInteger.ONE).toString();
        if (jdbc.update("UPDATE sys_config SET config_value=?,updated_at=UTC_TIMESTAMP(3) WHERE config_key=? AND config_value=?",next,REVISION,version)!=1)
            throw new BillingException(409,"CONTEXT_STALE","交易配置已更新");
    }
    public List<CurrencyView> currencies() {
        return jdbc.query("SELECT currency_code,name_zh,name_en,symbol,minor_unit,enabled,version FROM sys_currency ORDER BY currency_code",
            (rs,n)->new CurrencyView(rs.getString(1),rs.getString(2),rs.getString(3),rs.getString(4),rs.getInt(5),rs.getInt(6)==1,rs.getLong(7)));
    }
    public List<TerritoryView> territories() {
        return jdbc.query("SELECT territory_code,country_code,currency_code,name_zh,name_en,enabled,version FROM sys_billing_territory ORDER BY territory_code",
            (rs,n)->new TerritoryView(rs.getString(1),rs.getString(2),rs.getString(3),rs.getString(4),rs.getString(5),"billing.territories."+rs.getString(1),rs.getInt(6)==1,rs.getLong(7)));
    }
    public TerritoryView territory(String code) {
        if (code==null || !ISO_TERRITORIES.contains(code)) throw invalid("TERRITORY_INVALID","無效 ISO 交易地區");
        return territories().stream().filter(t->t.territoryCode().equals(code)).findFirst()
            .orElseThrow(()->invalid("TERRITORY_UNKNOWN","交易地區未配置"));
    }
    public CurrencyView currency(String code) {
        validateCurrencyCode(code);
        return currencies().stream().filter(c->c.currencyCode().equals(code)).findFirst()
            .orElseThrow(()->invalid("CURRENCY_UNKNOWN","幣種未配置"));
    }
    public TerritoryView requireEnabledTerritory(String code) {
        TerritoryView t = territory(code);
        CurrencyView c = currency(t.currencyCode());
        if (!t.enabled() || !c.enabled() || c.minorUnit()!=2) throw invalid("MARKET_NOT_ENABLED","交易地區或幣種未啟用");
        return t;
    }
    public static void validateCurrencyCode(String code) {
        try {
            if (code==null || !code.matches("[A-Z]{3}")) throw new IllegalArgumentException();
            Currency.getInstance(code);
        } catch (IllegalArgumentException ex) { throw invalid("CURRENCY_INVALID","無效 ISO 幣種"); }
    }
    public static void validateTerritoryMapping(String territory, String country, String currency) {
        if (territory==null || country==null || !ISO_TERRITORIES.contains(territory) || !ISO_TERRITORIES.contains(country)) throw invalid("TERRITORY_INVALID","無效 ISO 地區或主權歸屬");
        String sovereign = Map.of("MO","CN","HK","CN").getOrDefault(territory,territory);
        if (!sovereign.equals(country)) throw invalid("COUNTRY_MISMATCH","交易地區主權歸屬不符");
        validateCurrencyCode(currency);
        String expected = Map.of("CN","CNY","MO","MOP","US","USD").get(territory);
        if (expected!=null && !expected.equals(currency)) throw invalid("CURRENCY_MISMATCH","交易地區與法定幣種不符");
    }
    @Transactional(rollbackFor=Exception.class)
    public void saveCurrency(CurrencyEdit input, boolean create) {
        validateCurrencyCode(input.currencyCode());
        if (Currency.getInstance(input.currencyCode()).getDefaultFractionDigits()!=input.minorUnit())
            throw invalid("CURRENCY_PRECISION_INVALID","幣種精度必須符合 ISO 元數據");
        if (create && input.expectedVersion()!=0) throw conflict();
        if ("MOP".equals(input.currencyCode()) && !"MOP".equals(input.symbol()))
            throw invalid("CURRENCY_SYMBOL_INVALID","澳門幣顯示符號必須為 MOP");
        if (input.enabled() && input.minorUnit()!=2) throw invalid("AMOUNT_SCALE_INVALID","本版本僅允許啟用二位小數幣種");
        String revision = lockRevision(input.expectedContextVersion());
        if (create) {
            if (currencies().stream().anyMatch(c->c.currencyCode().equals(input.currencyCode()))) throw conflict();
            jdbc.update("INSERT INTO sys_currency (currency_code,name_zh,name_en,symbol,minor_unit,enabled) VALUES (?,?,?,?,?,?)",
                input.currencyCode(),input.nameZh(),input.nameEn(),input.symbol(),input.minorUnit(),input.enabled()?1:0);
        } else {
            CurrencyView old = currency(input.currencyCode());
            // 已登记精度永不原地改写，是比“已使用不可改”更严格的资金保护。
            if (old.minorUnit()!=input.minorUnit()) throw invalid("CURRENCY_IMMUTABLE","已登記幣種精度不可改寫");
            if (!input.enabled() && input.currencyCode().equals(territory(config(DEFAULT)).currencyCode()))
                throw invalid("DEFAULT_TERRITORY_DISABLED","不能停用系統默認地區的幣種");
            int changed = jdbc.update("UPDATE sys_currency SET name_zh=?,name_en=?,symbol=?,enabled=?,version=version+1 WHERE currency_code=? AND version=?",
                input.nameZh(),input.nameEn(),input.symbol(),input.enabled()?1:0,input.currencyCode(),input.expectedVersion());
            if (changed!=1) throw conflict();
        }
        advance(revision);
    }
    @Transactional(rollbackFor=Exception.class)
    public void saveTerritory(TerritoryEdit input, boolean create) {
        validateTerritoryMapping(input.territoryCode(),input.countryCode(),input.currencyCode());
        if (create && input.expectedVersion()!=0) throw conflict();
        CurrencyView c = currency(input.currencyCode());
        if (input.enabled() && (!c.enabled() || c.minorUnit()!=2)) throw invalid("MARKET_NOT_ENABLED","幣種未啟用");
        String revision = lockRevision(input.expectedContextVersion());
        if (create) {
            if (territories().stream().anyMatch(t->t.territoryCode().equals(input.territoryCode()))) throw conflict();
            jdbc.update("INSERT INTO sys_billing_territory (territory_code,country_code,currency_code,name_zh,name_en,enabled) VALUES (?,?,?,?,?,?)",
                input.territoryCode(),input.countryCode(),input.currencyCode(),input.nameZh(),input.nameEn(),input.enabled()?1:0);
        } else {
            TerritoryView old = territory(input.territoryCode());
            if (!old.currencyCode().equals(input.currencyCode()) || !old.countryCode().equals(input.countryCode()))
                throw invalid("TERRITORY_IMMUTABLE","已登記地區與幣種映射不可改寫");
            if (!input.enabled() && input.territoryCode().equals(config(DEFAULT))) throw invalid("DEFAULT_TERRITORY_DISABLED","不能停用系統默認地區");
            if (jdbc.update("UPDATE sys_billing_territory SET name_zh=?,name_en=?,enabled=?,version=version+1 WHERE territory_code=? AND version=?",
                input.nameZh(),input.nameEn(),input.enabled()?1:0,input.territoryCode(),input.expectedVersion())!=1) throw conflict();
        }
        advance(revision);
    }
    @Transactional(rollbackFor=Exception.class)
    public void saveDefault(DefaultEdit input) {
        String revision = lockRevision(input.expectedContextVersion());
        requireEnabledTerritory(input.territoryCode());
        jdbc.update("UPDATE sys_config SET config_value=?,updated_at=UTC_TIMESTAMP(3) WHERE config_key=?",input.territoryCode(),DEFAULT);
        advance(revision);
    }
    public static BillingException invalid(String reason,String message) { return new BillingException(422,reason,message); }
    private static BillingException conflict() { return new BillingException(409,"CONTEXT_STALE","配置已更新或代碼已存在，請重新載入"); }
}
