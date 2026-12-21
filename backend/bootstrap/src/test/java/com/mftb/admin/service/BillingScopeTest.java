/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属专有软件组成部分，完整许可见仓库根目录 LICENSE。
 */
package com.mftb.admin.service;

import com.mftb.admin.annotation.RequirePermission;
import com.mftb.admin.controller.BillingController;
import com.mftb.admin.dto.BillingTypes;
import com.mftb.admin.security.StoreScopeGuard;
import com.mftb.admin.service.support.BillingException;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class BillingScopeTest {
    @Test
    void configurationWritesRequireDedicatedEditPermissionNotTranslationPermission() throws Exception {
        for (var method : BillingController.class.getDeclaredMethods()) {
            if (!method.getName().startsWith("add") && !method.getName().startsWith("update")) continue;
            var permission = method.getAnnotation(RequirePermission.class);
            assertNotNull(permission);
            assertEquals(method.getName().equals("updateGroup")?"merchant-group-list":"billing-territory-config",permission.menu());
            assertEquals("edit",permission.action());
            assertEquals(0,permission.anyOf().length);
        }
    }
    @Test
    void runtimeMetadataNeedsAuthenticationButDoesNotRequireConfigurationMenu() {
        var controller = new BillingController(mock(BillingMetadataService.class),mock(BillingContextService.class));
        try {
            org.springframework.security.core.context.SecurityContextHolder.clearContext();
            assertEquals(401,assertThrows(BillingException.class,controller::metadata).status());
        } finally { org.springframework.security.core.context.SecurityContextHolder.clearContext(); }
    }
    @Test
    void missingGroupBrandRejectsBeforeQueryingAnyWalletOrMetadata() {
        var jdbc = mock(JdbcTemplate.class);
        var metadata = mock(BillingMetadataService.class);
        var scope = mock(StoreScopeGuard.class);
        var service = new BillingContextService(jdbc,metadata,scope);
        assertEquals("BILLING_CONTEXT_REQUIRED",assertThrows(BillingException.class,()->service.requireScope("G001",null)).reason());
        verifyNoInteractions(jdbc,metadata,scope);
    }
    @Test
    void globalSelectionDoesNotEnumerateOtherGroupsOrCreateAccounts() {
        var jdbc = mock(JdbcTemplate.class);
        var metadata = mock(BillingMetadataService.class);
        var scope = mock(StoreScopeGuard.class);
        when(metadata.requireEnabledTerritory("CN")).thenReturn(new BillingTypes.TerritoryView("CN","CN","CNY","中國（大陸）","China","billing.territories.CN",true,0));
        when(metadata.currentVersion()).thenReturn("1");
        var response = new BillingContextService(jdbc,metadata,scope).resolve("CN",null,null);
        assertEquals("GROUP_REQUIRED",response.availability().reason());
        assertFalse(response.availability().transactionAllowed());
        verifyNoInteractions(jdbc,scope);
    }

    @Test
    void authorizedMopMarketRequiresRealLocalPricingAndUsableWallet() {
        var jdbc = mock(JdbcTemplate.class);
        var metadata = mock(BillingMetadataService.class);
        when(metadata.requireEnabledTerritory("MO")).thenReturn(new BillingTypes.TerritoryView("MO","CN","MOP","中國-澳門","Macao","billing.territories.MO",true,0));
        when(metadata.currentVersion()).thenReturn("18");
        var service = spy(new BillingContextService(jdbc,metadata,mock(StoreScopeGuard.class)));
        doReturn(1L).when(service).requireScope("G1","mFood");
        when(jdbc.queryForObject(org.mockito.ArgumentMatchers.contains("biz_group_billing_market"),org.mockito.ArgumentMatchers.eq(Integer.class),org.mockito.ArgumentMatchers.eq(1L),org.mockito.ArgumentMatchers.eq("mFood"),org.mockito.ArgumentMatchers.eq("MO"))).thenReturn(1);
        when(jdbc.queryForObject(org.mockito.ArgumentMatchers.contains("biz_ad_pricing_star"),org.mockito.ArgumentMatchers.eq(Integer.class),org.mockito.ArgumentMatchers.eq("MO"),org.mockito.ArgumentMatchers.eq("MOP"),org.mockito.ArgumentMatchers.eq("mFood"))).thenReturn(1);
        String walletSql="SELECT status FROM biz_fin_account WHERE group_code=? AND brand=? AND currency_code=? AND deleted=0";
        when(jdbc.queryForList(walletSql,String.class,"G1","mFood","MOP")).thenReturn(java.util.List.of("normal"));
        assertTrue(service.resolve("MO","G1","mFood").availability().transactionAllowed());
        when(jdbc.queryForList(walletSql,String.class,"G1","mFood","MOP")).thenReturn(java.util.List.of("frozen"));
        var frozen=service.resolve("MO","G1","mFood").availability();
        assertFalse(frozen.transactionAllowed());
        assertEquals("ACCOUNT_UNAVAILABLE",frozen.reason());
        verify(jdbc,never()).update(org.mockito.ArgumentMatchers.anyString(),org.mockito.ArgumentMatchers.<Object[]>any());
    }

    @Test
    void metadataAvailabilityNeverEnablesUsdWritesInLegacyMode() {
        var jdbc=mock(JdbcTemplate.class);
        var metadata=mock(BillingMetadataService.class);
        when(metadata.requireEnabledTerritory("US")).thenReturn(new BillingTypes.TerritoryView("US","US","USD","美國","United States","billing.territories.US",true,0));
        when(metadata.currentVersion()).thenReturn("18");
        when(metadata.config(BillingMetadataService.MODE)).thenReturn("legacy_mop");
        var service=spy(new BillingContextService(jdbc,metadata,mock(StoreScopeGuard.class)));
        doReturn(1L).when(service).requireScope("G1","mFood");
        when(jdbc.queryForObject(org.mockito.ArgumentMatchers.contains("biz_group_billing_market"),org.mockito.ArgumentMatchers.eq(Integer.class),org.mockito.ArgumentMatchers.eq(1L),org.mockito.ArgumentMatchers.eq("mFood"),org.mockito.ArgumentMatchers.eq("US"))).thenReturn(1);
        assertEquals("MONEY_MODE_RESTRICTED",service.resolve("US","G1","mFood").availability().reason());
        assertFalse(service.resolve("US","G1","mFood").availability().transactionAllowed());
    }
}
