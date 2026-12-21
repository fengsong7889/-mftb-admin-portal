/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属专有软件组成部分，完整许可见仓库根目录 LICENSE。
 */
package com.mftb.admin.service;

import com.mftb.admin.dto.BillingTypes.CurrencyEdit;
import com.mftb.admin.dto.BillingTypes.DefaultEdit;
import com.mftb.admin.service.support.BillingException;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.mockito.ArgumentMatchers.*;

class BillingMetadataTest {
    @Test
    void isoMappingSeparatesMainlandMacaoAndUsAndRejectsForgedMappings() {
        assertDoesNotThrow(()->BillingMetadataService.validateTerritoryMapping("MO","CN","MOP"));
        assertDoesNotThrow(()->BillingMetadataService.validateTerritoryMapping("CN","CN","CNY"));
        assertDoesNotThrow(()->BillingMetadataService.validateTerritoryMapping("US","US","USD"));
        assertEquals("COUNTRY_MISMATCH",assertThrows(BillingException.class,()->BillingMetadataService.validateTerritoryMapping("MO","MO","MOP")).reason());
        assertEquals("CURRENCY_MISMATCH",assertThrows(BillingException.class,()->BillingMetadataService.validateTerritoryMapping("CN","CN","MOP")).reason());
        assertThrows(BillingException.class,()->BillingMetadataService.validateCurrencyCode("ZZZ"));
        assertThrows(BillingException.class,()->BillingMetadataService.validateTerritoryMapping(null,"CN","MOP"));
    }
    @Test
    void staleRevisionRejectsBeforeAnyWrite() {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        when(jdbc.queryForObject(contains("FOR UPDATE"),eq(String.class),eq(BillingMetadataService.REVISION))).thenReturn("2");
        var service = new BillingMetadataService(jdbc);
        BillingException error = assertThrows(BillingException.class,()->service.saveDefault(new DefaultEdit("MO","1")));
        assertEquals(409,error.status());
        assertEquals("CONTEXT_STALE",error.reason());
        verify(jdbc,never()).update(anyString(),any(Object[].class));
    }
    @Test
    void unsupportedPrecisionAndMopSymbolRejectBeforeOpeningTransactionLock() {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        var service = new BillingMetadataService(jdbc);
        assertEquals("AMOUNT_SCALE_INVALID",assertThrows(BillingException.class,()->service.saveCurrency(new CurrencyEdit("JPY","日圓","Yen","¥",0,true,0L,"1"),true)).reason());
        assertEquals("CURRENCY_PRECISION_INVALID",assertThrows(BillingException.class,()->service.saveCurrency(new CurrencyEdit("JPY","日圓","Yen","¥",2,true,0L,"1"),true)).reason());
        assertEquals("CURRENCY_SYMBOL_INVALID",assertThrows(BillingException.class,()->service.saveCurrency(new CurrencyEdit("MOP","澳門幣","Pataca","$",2,true,0L,"1"),true)).reason());
        verifyNoInteractions(jdbc);
    }
}
