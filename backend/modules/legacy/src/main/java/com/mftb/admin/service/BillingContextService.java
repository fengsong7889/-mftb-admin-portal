/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属专有软件组成部分，完整许可见仓库根目录 LICENSE。
 */
package com.mftb.admin.service;

import com.mftb.admin.dto.BillingTypes.*;
import com.mftb.admin.security.MerchantDataScope;
import com.mftb.admin.security.StoreScopeGuard;
import com.mftb.admin.service.support.BillingException;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/** 市场授权只收敛原有资源范围，不能替代集团、品牌及门店安全校验。 */
@Service
@RequiredArgsConstructor
public class BillingContextService {
    private final JdbcTemplate jdbc;
    private final BillingMetadataService metadata;
    private final StoreScopeGuard scope;

    @Transactional(readOnly=true)
    public Context resolve(String territoryCode,String groupCode,String brand) {
        Long groupId = null;
        if (groupCode!=null && !groupCode.isBlank()) groupId = requireScope(groupCode,brand);
        TerritoryView territory = metadata.requireEnabledTerritory(territoryCode);
        String version = metadata.currentVersion();
        if (groupId==null) return new Context(territoryCode,territory.currencyCode(),version,
            new Availability(false,false,false,false,"GROUP_REQUIRED"));
        Integer markets = jdbc.queryForObject("SELECT COUNT(*) FROM biz_group_billing_market WHERE group_id=? AND brand=? AND territory_code=? AND enabled=1",Integer.class,groupId,brand,territoryCode);
        boolean enabled = markets!=null && markets==1;
        if (!enabled) return new Context(territoryCode,territory.currencyCode(),version,
            new Availability(false,false,false,false,"MARKET_NOT_ENABLED"));
        // 这里只报告已授权市场的准备状态；实际交易仍逐笔重验定价、库存、余额与权限。
        boolean priced = pricingConfigured(territoryCode,territory.currencyCode(),brand);
        List<String> wallets = jdbc.queryForList("SELECT status FROM biz_fin_account WHERE group_code=? AND brand=? AND currency_code=? AND deleted=0",
            String.class,groupCode,brand,territory.currencyCode());
        boolean exists = wallets.size()==1;
        boolean usable = exists && "normal".equals(wallets.get(0));
        boolean modeAllows = "MOP".equals(territory.currencyCode()) || "multi_currency".equals(metadata.config(BillingMetadataService.MODE));
        String reason = !modeAllows ? "MONEY_MODE_RESTRICTED" : !priced ? "PRICING_NOT_CONFIGURED"
            : !exists ? "ACCOUNT_REQUIRED" : !usable ? "ACCOUNT_UNAVAILABLE" : null;
        return new Context(territoryCode,territory.currencyCode(),version,
            new Availability(true,priced,exists,modeAllows && priced && usable,reason));
    }
    private boolean pricingConfigured(String territoryCode,String currencyCode,String brand) {
        // 固定六张父表，保留 NULL/空 brand 的全品牌定价语义，不复制或改标其他市场价格。
        for (String table : List.of("biz_ad_pricing_star","biz_ad_pricing_revive","biz_ad_pricing_hot",
                "biz_ad_pricing_signboard","biz_ad_pricing_traffic","biz_ad_pricing_timeslot")) {
            Integer count = jdbc.queryForObject("SELECT COUNT(*) FROM " + table
                + " WHERE billing_territory_code=? AND currency_code=? AND status=1 AND deleted=0 AND (brand=? OR brand IS NULL OR TRIM(brand)='')",
                Integer.class,territoryCode,currencyCode,brand);
            if (count!=null && count>0) return true;
        }
        return false;
    }
    public Long requireScope(String groupCode,String brand) {
        if (groupCode==null || groupCode.isBlank() || brand==null || brand.isBlank())
            throw BillingMetadataService.invalid("BILLING_CONTEXT_REQUIRED","必須指定集團與品牌");
        scope.assertGroupAllowed(groupCode);
        MerchantDataScope.assertBrandAllowed(brand);
        List<Long> groups = jdbc.queryForList("SELECT id FROM biz_merchant_group WHERE group_code=? AND deleted=0",Long.class,groupCode);
        if (groups.size()!=1) throw new BillingException(403,"BILLING_SCOPE_FORBIDDEN","集團不存在或無權訪問");
        if (!brands(groups.get(0)).contains(brand)) throw new BillingException(403,"BILLING_SCOPE_FORBIDDEN","品牌不屬於該集團");
        return groups.get(0);
    }
    private Set<String> brands(Long groupId) {
        Set<String> result = new HashSet<>();
        for (String value : jdbc.queryForList("SELECT DISTINCT brand FROM biz_store WHERE group_id=? AND deleted=0 AND brand IS NOT NULL",String.class,groupId))
            Arrays.stream(value.split(",")).map(String::trim).filter(v->!v.isEmpty()).forEach(result::add);
        return result;
    }
    @Transactional(readOnly=true)
    public GroupView group(String groupCode) {
        scope.assertGroupAllowed(groupCode);
        List<Long> ids = jdbc.queryForList("SELECT id FROM biz_merchant_group WHERE group_code=? AND deleted=0",Long.class,groupCode);
        if (ids.size()!=1) throw new BillingException(403,"BILLING_SCOPE_FORBIDDEN","集團不存在或無權訪問");
        Long id = ids.get(0);
        String defaultCode = jdbc.queryForObject("SELECT default_billing_territory_code FROM biz_merchant_group WHERE id=?",String.class,id);
        List<MarketView> markets = jdbc.query("SELECT brand,territory_code,enabled,version FROM biz_group_billing_market WHERE group_id=? ORDER BY brand,territory_code",
            (rs,n)->new MarketView(rs.getString(1),rs.getString(2),rs.getInt(3)==1,rs.getLong(4)),id);
        return new GroupView(defaultCode,markets,metadata.currentVersion(),brands(id).stream().sorted().toList());
    }
    @Transactional(rollbackFor=Exception.class)
    public void saveGroup(String groupCode,GroupEdit input) {
        // 编辑集团是平台管理动作，商家主体不能凭读配置权限自行扩展可交易市场。
        if (MerchantDataScope.current()!=null) throw new BillingException(403,"BILLING_SCOPE_FORBIDDEN","無權修改集團交易配置");
        scope.assertGroupAllowed(groupCode);
        String revision = metadata.lockRevision(input.expectedContextVersion());
        GroupView old = group(groupCode);
        Long groupId = jdbc.queryForObject("SELECT id FROM biz_merchant_group WHERE group_code=? AND deleted=0",Long.class,groupCode);
        Set<String> allowedBrands = brands(groupId);
        Set<String> keys = new HashSet<>();
        boolean defaultEnabled = false;
        for (MarketEdit market : input.markets()) {
            if (!keys.add(market.brand()+":"+market.territoryCode())) throw BillingMetadataService.invalid("MARKET_DUPLICATE","交易市場不能重複");
            if (!allowedBrands.contains(market.brand())) throw BillingMetadataService.invalid("BRAND_INVALID","品牌不屬於該集團");
            if (market.enabled()) metadata.requireEnabledTerritory(market.territoryCode());
            else metadata.territory(market.territoryCode());
            if (market.enabled() && market.territoryCode().equals(input.defaultBillingTerritoryCode())) defaultEnabled=true;
        }
        if (!defaultEnabled) throw BillingMetadataService.invalid("DEFAULT_MARKET_REQUIRED","默認地區必須在有效市場範圍內");
        for (MarketView market : old.markets()) if (!keys.contains(market.brand()+":"+market.territoryCode()))
            throw BillingMetadataService.invalid("MARKET_LIST_INCOMPLETE","必須保留已有市場項，停用請顯式關閉");
        for (MarketEdit market : input.markets()) {
            MarketView previous = old.markets().stream().filter(m->m.brand().equals(market.brand()) && m.territoryCode().equals(market.territoryCode())).findFirst().orElse(null);
            if (previous==null) {
                if (market.expectedVersion()!=0) throw stale();
                jdbc.update("INSERT INTO biz_group_billing_market (group_id,brand,territory_code,enabled) VALUES (?,?,?,?)",groupId,market.brand(),market.territoryCode(),market.enabled()?1:0);
            } else if (jdbc.update("UPDATE biz_group_billing_market SET enabled=?,version=version+1 WHERE group_id=? AND brand=? AND territory_code=? AND version=?",
                market.enabled()?1:0,groupId,market.brand(),market.territoryCode(),market.expectedVersion())!=1) throw stale();
        }
        jdbc.update("UPDATE biz_merchant_group SET default_billing_territory_code=? WHERE id=?",input.defaultBillingTerritoryCode(),groupId);
        metadata.advance(revision);
    }
    private static BillingException stale() { return new BillingException(409,"CONTEXT_STALE","集團市場配置已更新，請重新載入"); }
}
