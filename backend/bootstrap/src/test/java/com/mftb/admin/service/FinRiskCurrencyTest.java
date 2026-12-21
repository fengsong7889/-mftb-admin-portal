/* Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属专有软件组成部分，完整许可见仓库根目录 LICENSE。 */
package com.mftb.admin.service;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import com.mftb.admin.dto.FinRiskConfigDTO;
import com.mftb.admin.dto.FinRiskPageRow;
import com.mftb.admin.dto.FinRiskQuery;
import com.mftb.admin.entity.FinAccount;
import com.mftb.admin.entity.FinBatch;
import com.mftb.admin.entity.FinDebtBill;
import com.mftb.admin.entity.FinRiskConfig;
import com.mftb.admin.entity.SysUser;
import com.mftb.admin.mapper.FinAccountMapper;
import com.mftb.admin.mapper.FinBatchMapper;
import com.mftb.admin.mapper.FinDebtBillMapper;
import com.mftb.admin.mapper.FinDetailMapper;
import com.mftb.admin.mapper.FinRiskConfigMapper;
import com.mftb.admin.service.impl.FinRiskServiceImpl;
import com.mftb.admin.service.support.BillingException;
import com.mftb.admin.util.OperatorResolver;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.math.BigDecimal;
import java.util.List;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class FinRiskCurrencyTest {
    private final FinRiskConfigMapper risks = mock(FinRiskConfigMapper.class);
    private final FinDebtBillMapper debts = mock(FinDebtBillMapper.class);
    private final FinBatchMapper batches = mock(FinBatchMapper.class);
    private final FinDetailMapper details = mock(FinDetailMapper.class);
    private final FinAccountMapper accounts = mock(FinAccountMapper.class);
    private final OperatorResolver operator = mock(OperatorResolver.class);
    private final DataScopeService scope = mock(DataScopeService.class);
    private final PermissionService permissions = mock(PermissionService.class);
    private final FinRiskServiceImpl service = new FinRiskServiceImpl(risks, debts, batches, details, accounts,
            operator, scope, permissions);

    @BeforeEach
    void setUp() {
        var builder = new MapperBuilderAssistant(new MybatisConfiguration(), "");
        for (Class<?> entity : List.of(FinAccount.class, FinRiskConfig.class, FinBatch.class, FinDebtBill.class))
            TableInfoHelper.initTableInfo(builder, entity);
        var user = new SysUser();
        user.setId(42L); user.setStatus(1);
        when(operator.currentUser()).thenReturn(user);
        when(permissions.resolveSystemCodeOfMenu("consume-risk")).thenReturn("merchant");
        when(permissions.hasSystemAccess(user, "merchant")).thenReturn(true);
        when(permissions.hasPermission(user, "consume-risk", "view")).thenReturn(true);
        when(scope.resolveAuthorizedGroupCodes()).thenReturn(Set.of("G1"));
        when(accounts.knownCurrency("CNY")).thenReturn(1);
    }

    @Test
    void emptyScopeDoesNotQueryOrCalculateOtherWallets() {
        when(scope.resolveAuthorizedGroupCodes()).thenReturn(Set.of());
        assertEquals(0, service.page(new FinRiskQuery()).getTotal());
        verifyNoInteractions(risks, debts, batches, details, accounts);
    }

    @Test
    void nonMopPageUsesCurrencyAndGroupIntersectionForRowsCountAndAmounts() {
        var row = new FinRiskPageRow();
        row.setGroupId("G1"); row.setBrand("mFood"); row.setCurrencyCode("CNY");
        when(risks.countRiskCurrency(any(), any(), any(), any(), any(), any(), any(), any(), eq(Set.of("G1")), eq("CNY"))).thenReturn(1L);
        when(risks.selectRiskCurrencyPage(any(), any(), any(), any(), any(), any(), any(), any(), eq(Set.of("G1")), eq("CNY"), eq(0L), eq(10L))).thenReturn(List.of(row));
        var query = new FinRiskQuery(); query.setCurrencyCode("CNY");
        var result = service.page(query);
        assertEquals(1, result.getTotal());
        assertEquals("CNY", result.getRecords().get(0).getMoney().currencyCode());
        assertEquals("0.00", result.getRecords().get(0).getMoney().amounts().get("totalConsumed"));
        assertNull(result.getRecords().get(0).getMoney().amounts().get("availableAmount"));
        verify(debts).sumUnsettledByCurrency("G1", "mFood", "CNY");
        verify(details).sumNetConsumeByCurrency("G1", "mFood", "CNY");
        verify(debts, never()).sumUnsettled(any(), any());
        verify(details, never()).sumNetConsume(any(), any());
    }

    @Test
    void scopedConfigRejectsForeignGroupBeforeReadingAccounts() {
        var denied = assertThrows(BillingException.class, () -> service.getConfig("G2", "mFood", "CNY"));
        assertEquals(403, denied.status());
        assertEquals("BILLING_SCOPE_FORBIDDEN", denied.reason());
        verifyNoInteractions(risks, debts, batches, details, accounts);
    }

    @Test
    void savingPolicyLocksOnlyTargetCurrencyAndReadsCurrentConfig() {
        var config = new FinRiskConfig();
        config.setId(2L); config.setGroupCode("G1"); config.setBrand("mFood"); config.setCurrencyCode("CNY");
        config.setStatus("enabled");
        when(risks.selectOne(any())).thenReturn(config);
        var input = new FinRiskConfigDTO();
        input.setGroupId("G1"); input.setGroupName("集團 G1"); input.setBrand("mFood"); input.setCurrencyCode("CNY");
        input.setReleaseMode("monthly"); input.setMonthlyReleaseRatio(new BigDecimal("0.20"));
        service.saveConfig(input);
        ArgumentCaptor<LambdaQueryWrapper<FinAccount>> wallet = ArgumentCaptor.captor();
        verify(accounts).selectOne(wallet.capture());
        assertTrue(wallet.getValue().getSqlSegment().contains("FOR UPDATE"));
        assertTrue(wallet.getValue().getParamNameValuePairs().containsValue("CNY"));
        ArgumentCaptor<LambdaQueryWrapper<FinRiskConfig>> policy = ArgumentCaptor.captor();
        verify(risks).selectOne(policy.capture());
        assertTrue(policy.getValue().getSqlSegment().contains("FOR SHARE"));
        assertTrue(policy.getValue().getParamNameValuePairs().containsValue("CNY"));
        assertFalse(policy.getValue().getParamNameValuePairs().containsValue("MOP"));
        verify(risks).updateById(same(config));
        assertEquals("CNY", config.getCurrencyCode());
        assertEquals(new BigDecimal("0.20"), config.getMonthlyReleaseRatio());
        verify(risks, never()).insert(any(FinRiskConfig.class));
    }
}
