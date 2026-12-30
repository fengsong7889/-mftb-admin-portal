/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.dto.FinDetailQuery;
import com.mftb.admin.entity.FinDetail;
import com.mftb.admin.mapper.FinDetailMapper;
import com.mftb.admin.security.StoreScopeGuard;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class MerchantFinDetailServiceTest {

    private FinDetailMapper mapper;
    private StoreScopeGuard scopeGuard;
    private FinMerchantDetailService service;

    @BeforeEach
    void setUp() {
        TableInfoHelper.initTableInfo(new MapperBuilderAssistant(new MybatisConfiguration(), ""), FinDetail.class);
        mapper = mock(FinDetailMapper.class);
        scopeGuard = mock(StoreScopeGuard.class);
        service = new FinMerchantDetailService(mapper, scopeGuard);
        when(mapper.selectPage(any(Page.class), any())).thenAnswer(call -> new Page<FinDetail>());
    }

    @Test
    void queryIsConstrainToGroupBrandAndCurrency() {
        FinDetailQuery query = new FinDetailQuery();
        query.setGroupId("G1");
        query.setBrand("flashBee");
        query.setCurrencyCode("MOP");
        service.page(query);

        verify(scopeGuard).assertGroupAllowed("G1");
        ArgumentCaptor<QueryWrapper<FinDetail>> captor = ArgumentCaptor.captor();
        verify(mapper).selectPage(any(Page.class), captor.capture());
        captor.getValue().getSqlSegment();
        var values = captor.getValue().getParamNameValuePairs().values();
        assertTrue(values.contains("G1"));
        assertTrue(values.contains("flashBee"));
        assertTrue(values.contains("MOP"));
    }

    /**
     * 统计卡片不得发「不带条件的统计请求」：汇总 wrapper 必须带上与表格同一组筛选值，
     * 且别名大小写不敏感（H2 回大写、MySQL 回小写）。
     */
    @Test
    void summaryReusesTheSameFiltersAndReadsAliasesCaseInsensitively() {
        when(mapper.selectMaps(any())).thenReturn(List.of(Map.<String, Object>of(
                "CNT", 7L, "AMOUNTIN", new BigDecimal("120.50"), "AMOUNTOUT", new BigDecimal("80.25"))));
        FinDetailQuery query = new FinDetailQuery();
        query.setGroupId("G1");
        query.setBrand("flashBee");
        query.setCurrencyCode("MOP");
        query.setStoreId("MD000009");
        query.setTradeType("消費");

        var result = service.page(query);

        assertEquals(7L, result.getSummary().getCount());
        assertEquals(new BigDecimal("120.50"), result.getSummary().getVirtualIn());
        assertEquals(new BigDecimal("80.25"), result.getSummary().getVirtualOut());
        ArgumentCaptor<QueryWrapper<FinDetail>> captor = ArgumentCaptor.captor();
        verify(mapper).selectMaps(captor.capture());
        // MyBatis-Plus 的参数对是惰性填充：必须先触发 getSqlSegment() 才会写入 paramNameValuePairs
        captor.getValue().getSqlSegment();
        var values = captor.getValue().getParamNameValuePairs().values();
        assertTrue(values.contains("G1"));
        assertTrue(values.contains("flashBee"));
        assertTrue(values.contains("MOP"));
        // storeId 走 like 模糊匹配：绑定值带 % 包裹，断言精确到包裹后的形态
        assertTrue(values.contains("%MD000009%"));
        assertTrue(values.contains("消費"));
        assertTrue(captor.getValue().getSqlSelect().contains("COUNT(*)"));
    }

    @Test
    void missingGroupFailsClosed() {
        FinDetailQuery query = new FinDetailQuery();
        query.setBrand("flashBee");
        assertThrows(BusinessException.class, () -> service.page(query));
    }

    /** 品牌「全部」：平台会话不限制品牌，过滤条件不得出现 brand _eq_ */
    @Test
    void emptyBrandPlatformSessionSkipsBrandFilter() {
        FinDetailQuery query = new FinDetailQuery();
        query.setGroupId("G1");
        query.setCurrencyCode("MOP");
        service.page(query);

        ArgumentCaptor<QueryWrapper<FinDetail>> captor = ArgumentCaptor.captor();
        verify(mapper).selectPage(any(Page.class), captor.capture());
        String sql = captor.getValue().getSqlSegment();
        assertTrue(!sql.contains("brand"), "平台会话品牌全部时不得加品牌过滤");
    }

    /** 品牌「全部」：商家会话收窄到本帐号关联品牌，不得退化为全可见 */
    @Test
    void emptyBrandMerchantSessionNarrowsToPrincipalBrands() {
        org.springframework.security.core.context.SecurityContextHolder.getContext().setAuthentication(
                new org.springframework.security.authentication.UsernamePasswordAuthenticationToken(
                        "mg_user", null, List.of()));
        org.springframework.security.core.Authentication auth =
                org.springframework.security.core.context.SecurityContextHolder.getContext().getAuthentication();
        ((org.springframework.security.authentication.UsernamePasswordAuthenticationToken) auth).setDetails(
                new com.mftb.admin.security.MerchantPrincipal(7L, "mg_user", "張三", 3L, "G1", 9L,
                        List.of(11L), List.of("MD000001"), List.of("mFood", "flashBee")));
        try {
            FinDetailQuery query = new FinDetailQuery();
            query.setGroupId("G1");
            query.setCurrencyCode("MOP");
            service.page(query);

            ArgumentCaptor<QueryWrapper<FinDetail>> captor = ArgumentCaptor.captor();
            verify(mapper).selectPage(any(Page.class), captor.capture());
            String sql = captor.getValue().getSqlSegment();
            assertTrue(sql.contains("brand IN"), "商家会话品牌全部时必须按关联品牌 IN 收敛");
            var values = captor.getValue().getParamNameValuePairs().values();
            assertTrue(values.contains("mFood"));
            assertTrue(values.contains("flashBee"));
        } finally {
            org.springframework.security.core.context.SecurityContextHolder.clearContext();
        }
    }

    /** 商家无任何关联品牌：空页归零，不查库不伪造 */
    @Test
    void merchantWithoutBrandsReturnsEmptyPageWithoutQuery() {
        org.springframework.security.core.context.SecurityContextHolder.getContext().setAuthentication(
                new org.springframework.security.authentication.UsernamePasswordAuthenticationToken(
                        "mg_user", null, List.of()));
        ((org.springframework.security.authentication.UsernamePasswordAuthenticationToken)
                org.springframework.security.core.context.SecurityContextHolder.getContext().getAuthentication()).setDetails(
                new com.mftb.admin.security.MerchantPrincipal(7L, "mg_user", "張三", 3L, "G1", 9L,
                        List.of(), List.of(), List.of()));
        try {
            FinDetailQuery query = new FinDetailQuery();
            query.setGroupId("G1");
            var result = service.page(query);
            assertEquals(0L, result.getTotal());
            assertEquals(0L, result.getSummary().getCount());
            verify(mapper, org.mockito.Mockito.never()).selectPage(any(Page.class), any());
        } finally {
            org.springframework.security.core.context.SecurityContextHolder.clearContext();
        }
    }

    /** 业务频道筛选：字典标签在分页前 eq 过滤，汇总同口径 */
    @Test
    void channelFilterAppliesBeforePagination() {
        FinDetailQuery query = new FinDetailQuery();
        query.setGroupId("G1");
        query.setBrand("flashBee");
        query.setChannel("團購到店");
        service.page(query);

        ArgumentCaptor<QueryWrapper<FinDetail>> captor = ArgumentCaptor.captor();
        verify(mapper).selectPage(any(Page.class), captor.capture());
        captor.getValue().getSqlSegment();
        assertTrue(captor.getValue().getParamNameValuePairs().containsValue("團購到店"));
    }
}
