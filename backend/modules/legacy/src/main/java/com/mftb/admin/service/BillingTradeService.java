/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属专有软件组成部分，完整许可见仓库根目录 LICENSE。
 */
package com.mftb.admin.service;

import com.mftb.admin.dto.BillingTradeRequest;
import com.mftb.admin.dto.BillingTradeRequest.ResolvedContext;
import com.mftb.admin.security.MerchantDataScope;
import com.mftb.admin.security.StoreScopeGuard;
import com.mftb.admin.service.support.BillingException;
import com.mftb.admin.service.support.BillingMoney;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;
import java.util.List;
import java.util.Map;

/** 新交易解析与绑定：前端币种、品牌、版本仅作断言，真实值从数据库和资源范围得出。 */
@Service
@RequiredArgsConstructor
public class BillingTradeService {
    private final JdbcTemplate jdbc;
    private final BillingMetadataService metadata;
    private final BillingContextService context;
    private final StoreScopeGuard scope;
    private static final Map<String,String> PRICING_TABLES = Map.of("star","biz_ad_pricing_star",
        "revive","biz_ad_pricing_revive","hot","biz_ad_pricing_hot","signboard","biz_ad_pricing_signboard",
        "traffic","biz_ad_pricing_traffic","timeslot","biz_ad_pricing_timeslot");

    public String pricingBrand(String type, Long pricingId, String assertedBrand, String groupCode) {
        scope.assertGroupAllowed(groupCode);
        Map<String,Object> price = pricing(type,pricingId);
        String brand = (String)price.get("brand");
        Number algorithm = (Number)price.get("algo_id");
        if (!StringUtils.hasText(brand) && algorithm!=null) {
            var brands = jdbc.queryForList("SELECT brand FROM biz_ad_algorithm WHERE id=?",String.class,algorithm.longValue());
            if (brands.size()==1) brand=brands.get(0);
        }
        if (!StringUtils.hasText(brand)) {
            if (StringUtils.hasText(assertedBrand)) brand=assertedBrand;
            else {
                var brands=context.group(groupCode).brands();
                if (brands.size()!=1) throw invalid("BILLING_CONTEXT_REQUIRED","全品牌定價必須指定本集團的交易品牌");
                brand=brands.get(0);
            }
        }
        if (StringUtils.hasText(assertedBrand) && !brand.equals(assertedBrand)) throw invalid("BRAND_MISMATCH","品牌斷言與定價不一致");
        return brand;
    }
    private Map<String,Object> pricing(String type,Long id) {
        String table=PRICING_TABLES.get(type);
        if (table==null || id==null) throw invalid("PRICING_NOT_CONFIGURED","必須明確指定本市場定價");
        // 表名只来自固定类型名单，不接受动态表名或 SQL。
        var rows=jdbc.queryForList("SELECT id,brand,algo_id,currency_code,billing_territory_code FROM " + table + " WHERE id=? AND deleted=0 AND status=1",id);
        if (rows.size()!=1) throw invalid("PRICING_NOT_CONFIGURED","定價不存在或未啟用");
        return rows.get(0);
    }
    public void requireAlgorithmBrand(Long algorithmId,String brand) {
        var brands=jdbc.queryForList("SELECT brand FROM biz_ad_algorithm WHERE id=? AND deleted=0 AND status=1",String.class,algorithmId);
        if (brands.size()!=1 || !java.util.Objects.equals(brands.get(0),brand)) throw invalid("BRAND_MISMATCH","算法不存在、未啟用或品牌不匹配");
    }

    @Transactional(propagation=Propagation.MANDATORY,rollbackFor=Exception.class)
    public void lockPricing(String type,Long id) {
        String table=PRICING_TABLES.get(type);
        if (table==null || id==null) throw invalid("PRICING_NOT_CONFIGURED","必須指定有效定價");
        var rows=jdbc.queryForList("SELECT id FROM " + table + " WHERE id=? AND deleted=0 AND status=1 FOR UPDATE",Long.class,id);
        if (rows.size()!=1) throw invalid("PRICING_NOT_CONFIGURED","定價不存在或未啟用");
    }

    public void assertScope(String groupCode,String brand,String storeCode) {
        context.requireScope(groupCode,brand);
        MerchantDataScope.assertBrandAllowed(brand);
        if (StringUtils.hasText(storeCode)) {
            scope.assertStoreAllowed(storeCode);
            Integer count=jdbc.queryForObject("SELECT COUNT(*) FROM biz_store s JOIN biz_merchant_group g ON g.id=s.group_id WHERE g.group_code=? AND s.store_code=? AND s.deleted=0 AND g.deleted=0 AND FIND_IN_SET(?,REPLACE(s.brand,' ',''))>0",Integer.class,groupCode,storeCode,brand);
            if (count==null || count!=1) throw new BillingException(403,"BILLING_SCOPE_FORBIDDEN","門店不屬於指定集團及品牌");
        }
    }
    @Transactional(readOnly=true)
    public ResolvedContext resolveQuote(BillingTradeRequest request,String groupCode,String brand,String storeCode,String type,Long pricingId) {
        assertScope(groupCode,brand,storeCode);
        ResolvedContext resolved=resolve(request,groupCode,brand,false);
        assertPricing(type,pricingId,resolved);
        request.setResolvedContext(resolved);
        return resolved;
    }
    @Transactional(propagation=Propagation.MANDATORY,rollbackFor=Exception.class)
    public ResolvedContext resolveOrder(BillingTradeRequest request,String groupCode,String brand,String storeCode,String type,Long pricingId) {
        assertScope(groupCode,brand,storeCode);
        metadata.lockRevision(request.getExpectedContextVersion());
        ResolvedContext resolved=resolve(request,groupCode,brand,true);
        // 定价断言在父记录行锁之后执行；运营更新与子规则替换不能穿过最终核验。
        lockPricing(type,pricingId);
        assertPricing(type,pricingId,resolved);
        request.setResolvedContext(resolved);
        return resolved;
    }
    @Transactional(propagation=Propagation.MANDATORY,rollbackFor=Exception.class)
    public ResolvedContext resolveFinance(BillingTradeRequest request,String groupCode,String brand) {
        assertScope(groupCode,brand,null);
        metadata.lockRevision(request.getExpectedContextVersion());
        ResolvedContext resolved=resolve(request,groupCode,brand,true);
        request.setResolvedContext(resolved);
        return resolved;
    }
    private ResolvedContext resolve(BillingTradeRequest request,String groupCode,String brand,boolean writing) {
        if (!StringUtils.hasText(request.getTerritoryCode()) || !StringUtils.hasText(request.getExpectedCurrencyCode())
            || !StringUtils.hasText(request.getExpectedContextVersion())) throw invalid("BILLING_CONTEXT_REQUIRED","必須提供交易地區、幣種及版本斷言");
        String version=metadata.currentVersion();
        if (!version.equals(request.getExpectedContextVersion())) throw new BillingException(409,"CONTEXT_STALE","交易配置已更新，請重新載入");
        var territory=metadata.requireEnabledTerritory(request.getTerritoryCode());
        if (!territory.currencyCode().equals(request.getExpectedCurrencyCode())) throw invalid("CURRENCY_MISMATCH","幣種斷言與交易地區不一致");
        Long groupId=context.requireScope(groupCode,brand);
        Integer markets=jdbc.queryForObject("SELECT COUNT(*) FROM biz_group_billing_market WHERE group_id=? AND brand=? AND territory_code=? AND enabled=1",Integer.class,groupId,brand,territory.territoryCode());
        if (markets==null || markets!=1) throw invalid("MARKET_NOT_ENABLED","集團品牌尚未開通此交易市場");
        if (writing && !BillingMoney.LEGACY_MOP.equals(territory.currencyCode()) && !"multi_currency".equals(metadata.config(BillingMetadataService.MODE)))
            throw invalid("MARKET_NOT_ENABLED","當前模式尚未開放新幣種交易");
        return new ResolvedContext(territory.territoryCode(),territory.currencyCode(),version,brand);
    }
    private void assertPricing(String type,Long pricingId,ResolvedContext resolved) {
        Map<String,Object> price=pricing(type,pricingId);
        if (!resolved.currencyCode().equals(price.get("currency_code")) || !resolved.territoryCode().equals(price.get("billing_territory_code")))
            throw invalid("CURRENCY_MISMATCH","定價不屬於當前交易地區與幣種，不能換標舊金額");
        String brand=(String)price.get("brand");
        if (StringUtils.hasText(brand) && !resolved.brand().equals(brand)) throw invalid("BRAND_MISMATCH","定價品牌不匹配");
    }
    private static BillingException invalid(String reason,String message) { return new BillingException(422,reason,message); }
}
