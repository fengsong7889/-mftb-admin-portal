/* Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属专有软件组成部分，完整许可见仓库根目录 LICENSE。 */
package com.mftb.admin.service;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.dto.FinDetailQuery;
import com.mftb.admin.entity.FinDetail;
import com.mftb.admin.entity.SysUser;
import com.mftb.admin.mapper.FinDetailMapper;
import com.mftb.admin.service.impl.FinDetailServiceImpl;
import com.mftb.admin.util.OperatorResolver;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.util.Set;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** 推广金明细扣款方式只读筛选契约。 */
class FinDetailDeductMethodQueryTest {

    private final FinDetailMapper details = mock(FinDetailMapper.class);
    private final DataScopeService scope = mock(DataScopeService.class);
    private final PermissionService permission = mock(PermissionService.class);
    private final OperatorResolver operator = mock(OperatorResolver.class);

    @BeforeEach
    void setUp() {
        var builder = new MapperBuilderAssistant(new MybatisConfiguration(), "");
        TableInfoHelper.initTableInfo(builder, FinDetail.class);
        var user = new SysUser();
        user.setId(42L);
        user.setStatus(1);
        when(operator.currentUser()).thenReturn(user);
        when(permission.resolveSystemCodeOfMenu(anyString())).thenReturn("merchant");
        when(permission.hasSystemAccess(user, "merchant")).thenReturn(true);
        when(permission.hasPermission(eq(user), anyString(), eq("view"))).thenReturn(true);
        when(scope.resolveAuthorizedGroupCodes()).thenReturn(Set.of("G1"));
        when(details.selectPage(any(Page.class), any())).thenAnswer(call -> new Page<FinDetail>());
    }

    @Test
    void consumeDeductionExcludesOtherDeductionMethodsAndDebtRepayment() {
        queryDetails("consume");

        var wrapper = capturedWrapper();
        assertTrue(wrapper.getSqlSegment().contains("trade_type"));
        assertTrue(wrapper.getSqlSegment().contains("change_type NOT IN"));
        assertTrue(wrapper.getParamNameValuePairs().containsValue("扣款"));
        assertTrue(wrapper.getParamNameValuePairs().containsValue("充值批次扣款"));
        assertTrue(wrapper.getParamNameValuePairs().containsValue("欠款償還"));
    }

    @Test
    void batchDeductionMatchesRechargeBatchChangeType() {
        queryDetails("batch");

        var wrapper = capturedWrapper();
        assertTrue(wrapper.getSqlSegment().contains("trade_type"));
        assertTrue(wrapper.getSqlSegment().contains("change_type"));
        assertTrue(wrapper.getParamNameValuePairs().containsValue("扣款"));
        assertTrue(wrapper.getParamNameValuePairs().containsValue("充值批次扣款"));
    }

    @Test
    void accountDeductionAcceptsTraditionalAndSimplifiedHistory() {
        queryDetails("account");

        var wrapper = capturedWrapper();
        assertTrue(wrapper.getSqlSegment().contains("trade_type"));
        assertTrue(wrapper.getSqlSegment().contains("change_type IN"));
        assertTrue(wrapper.getParamNameValuePairs().containsValue("扣款"));
        assertTrue(wrapper.getParamNameValuePairs().containsValue("賬戶扣款"));
        assertTrue(wrapper.getParamNameValuePairs().containsValue("账户扣款"));
    }

    @Test
    void invalidDeductionMethodFailsClosed() {
        var service = new FinDetailServiceImpl(details, scope, permission, operator);
        var query = new FinDetailQuery();
        query.setDeductMethod("unknown");

        var error = assertThrows(BusinessException.class, () -> service.page(query));
        assertEquals(422, error.getCode());
    }

    private void queryDetails(String method) {
        var query = new FinDetailQuery();
        query.setDeductMethod(method);
        new FinDetailServiceImpl(details, scope, permission, operator).page(query);
    }

    private LambdaQueryWrapper<FinDetail> capturedWrapper() {
        var captor = org.mockito.ArgumentCaptor.<LambdaQueryWrapper<FinDetail>>captor();
        verify(details).selectPage(any(Page.class), captor.capture());
        return captor.getValue();
    }
}
