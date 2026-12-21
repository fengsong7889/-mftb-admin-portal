/* Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属专有软件组成部分，完整许可见仓库根目录 LICENSE。 */
package com.mftb.admin.service;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.mftb.admin.dto.FinBatchVO;
import com.mftb.admin.dto.FinDebtQuery;
import com.mftb.admin.dto.FinDetailQuery;
import com.mftb.admin.dto.FinDetailVO;
import com.mftb.admin.dto.FinReconcileQuery;
import com.mftb.admin.entity.FinBatch;
import com.mftb.admin.entity.FinDebtBill;
import com.mftb.admin.entity.FinDebtRepayment;
import com.mftb.admin.entity.FinDetail;
import com.mftb.admin.entity.SysUser;
import com.mftb.admin.mapper.FinDebtBillMapper;
import com.mftb.admin.mapper.FinDebtRepaymentMapper;
import com.mftb.admin.mapper.FinDetailMapper;
import com.mftb.admin.service.impl.FinDebtServiceImpl;
import com.mftb.admin.service.impl.FinDetailServiceImpl;
import com.mftb.admin.service.impl.FinReconcileServiceImpl;
import com.mftb.admin.service.support.BillingException;
import com.mftb.admin.dto.DebtRepaymentDTO;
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

class FinReadCurrencyTest {
    private final DataScopeService scope = mock(DataScopeService.class);
    private final PermissionService permission = mock(PermissionService.class);
    private final OperatorResolver operator = mock(OperatorResolver.class);
    private final FinDetailMapper details = mock(FinDetailMapper.class);
    private final FinDebtBillMapper bills = mock(FinDebtBillMapper.class);
    private final FinDebtRepaymentMapper repayments = mock(FinDebtRepaymentMapper.class);

    @BeforeEach
    void setUp() {
        var builder = new MapperBuilderAssistant(new MybatisConfiguration(), "");
        TableInfoHelper.initTableInfo(builder, FinDetail.class);
        TableInfoHelper.initTableInfo(builder, FinDebtBill.class);
        TableInfoHelper.initTableInfo(builder, FinDebtRepayment.class);
        var user = new SysUser();
        user.setId(42L);
        user.setStatus(1);
        when(operator.currentUser()).thenReturn(user);
        when(permission.resolveSystemCodeOfMenu(anyString())).thenReturn("merchant");
        when(permission.hasSystemAccess(user, "merchant")).thenReturn(true);
        when(permission.hasPermission(eq(user), anyString(), eq("view"))).thenReturn(true);
        when(scope.resolveAuthorizedGroupCodes()).thenReturn(Set.of("G1"));
    }

    @Test
    void oldDetailQueryIsExplicitMopAndNeverLeavesAuthorizedGroups() {
        when(details.selectPage(any(Page.class), any())).thenAnswer(call -> new Page<FinDetail>());
        var query = new FinDetailQuery();
        var service = new FinDetailServiceImpl(details, scope, permission, operator);
        service.page(query);
        ArgumentCaptor<LambdaQueryWrapper<FinDetail>> capture = ArgumentCaptor.captor();
        verify(details).selectPage(any(Page.class), capture.capture());
        var wrapper = capture.getValue();
        assertTrue(wrapper.getSqlSegment().contains("currency_code"));
        assertTrue(wrapper.getSqlSegment().contains("group_code"));
        assertTrue(wrapper.getParamNameValuePairs().containsValue("MOP"));
        assertTrue(wrapper.getParamNameValuePairs().containsValue("G1"));
        clearInvocations(details);
        query.setCurrencyCode("USD");
        service.page(query);
        verify(details).selectPage(any(Page.class), capture.capture());
        assertTrue(capture.getValue().getSqlSegment().contains("currency_code"));
        assertTrue(capture.getValue().getParamNameValuePairs().containsValue("USD"));
    }

    @Test
    void emptyScopeStopsReadingAndUnknownCurrencyFailsClosed() {
        var service = new FinDetailServiceImpl(details, scope, permission, operator);
        when(scope.resolveAuthorizedGroupCodes()).thenReturn(Set.of());
        assertEquals(0, service.page(new FinDetailQuery()).getTotal());
        verifyNoInteractions(details);
        when(scope.resolveAuthorizedGroupCodes()).thenReturn(Set.of("G1"));
        var query = new FinDetailQuery();
        query.setCurrencyCode("ZZZ");
        assertThrows(BillingException.class, () -> service.page(query));
        verifyNoInteractions(details);
    }

    @Test
    void debtRowsAndSummaryUseTheSameCurrencyAndScope() {
        when(bills.selectPage(any(Page.class), any())).thenAnswer(call -> new Page<FinDebtBill>());
        when(bills.selectList(any())).thenReturn(List.of());
        var query = new FinDebtQuery();
        query.setCurrencyCode("CNY");
        var service = new FinDebtServiceImpl(bills, repayments, operator, scope, permission);
        var result = service.page(query);
        assertEquals("CNY", result.getCurrencyCode());
        ArgumentCaptor<LambdaQueryWrapper<FinDebtBill>> rows = ArgumentCaptor.captor();
        ArgumentCaptor<LambdaQueryWrapper<FinDebtBill>> summary = ArgumentCaptor.captor();
        verify(bills).selectPage(any(Page.class), rows.capture());
        verify(bills).selectList(summary.capture());
        for (var wrapper : List.of(rows.getValue(), summary.getValue())) {
            assertTrue(wrapper.getSqlSegment().contains("currency_code"));
            assertTrue(wrapper.getParamNameValuePairs().containsValue("CNY"));
            assertTrue(wrapper.getParamNameValuePairs().containsValue("G1"));
        }
    }

    @Test
    void repaymentLocksParentAndCopiesItsCurrencyWithoutCurrentMarket() {
        var bill = new FinDebtBill();
        bill.setId(1L);
        bill.setBillNo("D1");
        bill.setGroupCode("G1");
        bill.setCurrencyCode("USD");
        bill.setBillingTerritoryCode("US");
        bill.setStatus("unsettled");
        bill.setDebtTotal(new BigDecimal("100.00"));
        bill.setPaidAmount(BigDecimal.ZERO);
        bill.setRemainAmount(new BigDecimal("100.00"));
        when(bills.selectOne(any())).thenReturn(bill);
        var input = new DebtRepaymentDTO();
        input.setAmount(new BigDecimal("12.34"));
        input.setChannel("對公轉賬");
        var service = new FinDebtServiceImpl(bills, repayments, operator, scope, permission);
        service.addRepayment("D1", input);
        ArgumentCaptor<LambdaQueryWrapper<FinDebtBill>> locked = ArgumentCaptor.captor();
        verify(bills).selectOne(locked.capture());
        assertTrue(locked.getValue().getSqlSegment().contains("FOR UPDATE"));
        assertTrue(locked.getValue().getParamNameValuePairs().containsValue("G1"));
        ArgumentCaptor<FinDebtRepayment> row = ArgumentCaptor.forClass(FinDebtRepayment.class);
        verify(repayments).insert(row.capture());
        assertEquals("USD", row.getValue().getCurrencyCode());
        assertEquals("US", row.getValue().getBillingTerritoryCode());
        assertEquals(new BigDecimal("87.66"), bill.getRemainAmount());
    }

    @Test
    void recordMoneyComesFromSnapshotAndKeepsNullValues() {
        var batch = new FinBatch();
        batch.setCurrencyCode("USD");
        batch.setBillingTerritoryCode("US");
        batch.setVirtualAmount(new BigDecimal("15.00"));
        var view = FinBatchVO.from(batch);
        assertEquals("USD", view.getMoney().currencyCode());
        assertNull(view.getMoney().amounts().get("actualAmount"));
        var detail = new FinDetail();
        detail.setCurrencyCode("MOP");
        detail.setBillingTerritoryCode("MO");
        detail.setVirtualChange(new BigDecimal("-2.50"));
        assertEquals("-2.50", FinDetailVO.from(detail).getMoney().amounts().get("virtualChange"));
    }

    @Test
    void reconciliationKeepsBrandWalletsSeparateAndSummarizesOnlySelectedCurrency() {
        var first = java.time.LocalDate.of(2026,12,1).atStartOfDay();
        when(details.selectList(any())).thenReturn(List.of(
            ledger("mFood","100.00",first), ledger("flashBee","50.00",first.plusHours(1)),
            ledger("mFood","-10.00",first.plusDays(1)), ledger("flashBee","-5.00",first.plusDays(1).plusHours(1))));
        var query = new FinReconcileQuery();
        query.setCurrencyCode("CNY");
        query.setStartDate(first.plusDays(1).toLocalDate());
        var result = new FinReconcileServiceImpl(details,scope,permission,operator).writeoff(query);
        assertEquals(2,result.getTotal());
        assertEquals("CNY",result.getCurrencyCode());
        var rows = result.getRecords().stream().collect(java.util.stream.Collectors.toMap(r -> r.getBrand(),r -> r));
        assertEquals(new BigDecimal("100.00"),rows.get("mFood").getInitVirtual());
        assertEquals(new BigDecimal("90.00"),rows.get("mFood").getEndVirtual());
        assertEquals(new BigDecimal("50.00"),rows.get("flashBee").getInitVirtual());
        assertEquals(new BigDecimal("45.00"),rows.get("flashBee").getEndVirtual());
        assertEquals("150.00",result.getMoney().amounts().get("initVirtual"));
        assertEquals("135.00",result.getMoney().amounts().get("endVirtual"));
        ArgumentCaptor<LambdaQueryWrapper<FinDetail>> capture = ArgumentCaptor.captor();
        verify(details).selectList(capture.capture());
        assertTrue(capture.getValue().getSqlSegment().contains("currency_code"));
        assertTrue(capture.getValue().getParamNameValuePairs().containsValue("CNY"));
        assertTrue(capture.getValue().getParamNameValuePairs().containsValue("G1"));
    }

    private static FinDetail ledger(String brand,String amount,java.time.LocalDateTime time) {
        var row = new FinDetail();
        row.setGroupCode("G1"); row.setBrand(brand); row.setCurrencyCode("CNY"); row.setBillingTerritoryCode("CN");
        row.setVirtualChange(new BigDecimal(amount)); row.setActualChange(BigDecimal.ZERO); row.setTradeTime(time);
        row.setTradeType(row.getVirtualChange().signum()>0?"充值":"消費");
        return row;
    }
}
