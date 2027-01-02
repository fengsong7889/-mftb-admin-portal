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
                "BRANDKEY", "flashBee", "CNT", 7L,
                "AMOUNTIN", new BigDecimal("120.50"), "ACTUALIN", new BigDecimal("40.50"),
                "AMOUNTOUT", new BigDecimal("80.25"), "ACTUALOUT", new BigDecimal("50.25"))));
        FinDetailQuery query = new FinDetailQuery();
        query.setGroupId("G1");
        query.setBrand("flashBee");
        query.setCurrencyCode("MOP");
        query.setStoreId("MD000009");
        query.setTradeType("消費");

        var result = service.page(query);

        assertEquals(7L, result.getSummary().getCount());
        assertEquals(new BigDecimal("120.50"), result.getSummary().getVirtualIn());
        // 实收入账必须同聚合输出：商家侧「入账拆实收/赠送」靠它，赠送入账 = 120.50 − 40.50
        assertEquals(new BigDecimal("40.50"), result.getSummary().getActualIn());
        assertEquals(new BigDecimal("80.25"), result.getSummary().getVirtualOut());
        // 支出侧同样可拆：赠送支出 = 80.25 − 50.25
        assertEquals(new BigDecimal("50.25"), result.getSummary().getActualOut());
        assertEquals(1, result.getSummary().getByBrand().size());
        assertEquals("flashBee", result.getSummary().getByBrand().get(0).getBrand());
        assertEquals(new BigDecimal("40.50"), result.getSummary().getByBrand().get(0).getActualIn());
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
        // 一条 GROUP BY brand 同时出总额与分品牌：两张卡「总额 = 各品牌相加」不会两次查询漂移
        assertTrue(captor.getValue().getSqlSegment().contains("GROUP BY brand"), "聚合必须按品牌分组");
        // 实收聚合与虚拟取同一个正/负向窗口，否则两数相加回到不了总额
        assertTrue(captor.getValue().getSqlSelect().contains(
                        "COALESCE(SUM(CASE WHEN virtual_change > 0 THEN COALESCE(actual_change, 0) ELSE 0 END), 0) AS actualIn"),
                "实收入账必须限定在 virtual_change > 0 的正向窗口内累加");
        assertTrue(captor.getValue().getSqlSelect().contains(
                        "COALESCE(SUM(CASE WHEN virtual_change < 0 THEN -COALESCE(actual_change, 0) ELSE 0 END), 0) AS actualOut"),
                "实收支出必须与 virtualOut 取同一个负向窗口");
    }

    /** 分品牌行累加成总额：两张卡的合计行与卡片大数字必须同源 */
    @Test
    void summaryAccumulatesTotalsFromBrandRows() {
        when(mapper.selectMaps(any())).thenReturn(List.of(
                Map.of("BRANDKEY", "mFood", "CNT", 2L,
                        "AMOUNTIN", new BigDecimal("1000.00"), "ACTUALIN", new BigDecimal("600.00"),
                        "AMOUNTOUT", new BigDecimal("200.00"), "ACTUALOUT", new BigDecimal("120.00")),
                Map.of("BRANDKEY", "flashBee", "CNT", 5L,
                        "AMOUNTIN", new BigDecimal("49041.93"), "ACTUALIN", new BigDecimal("30000.00"),
                        "AMOUNTOUT", new BigDecimal("4657.21"), "ACTUALOUT", new BigDecimal("2000.00"))));
        FinDetailQuery query = new FinDetailQuery();
        query.setGroupId("G1");
        query.setCurrencyCode("MOP");

        var summary = service.page(query).getSummary();

        assertEquals(7L, summary.getCount());
        assertEquals(new BigDecimal("50041.93"), summary.getVirtualIn());
        assertEquals(new BigDecimal("30600.00"), summary.getActualIn());
        assertEquals(new BigDecimal("4857.21"), summary.getVirtualOut());
        assertEquals(new BigDecimal("2120.00"), summary.getActualOut());
        assertEquals(2, summary.getByBrand().size());
        assertEquals("mFood", summary.getByBrand().get(0).getBrand());
        assertEquals(new BigDecimal("49041.93"), summary.getByBrand().get(1).getVirtualIn());
    }

    /** 聚合行没回 actualIn（旧 SQL / 旧驱动列名差异）：保持默认 0，不抛错也不让界面崩 */
    @Test
    void summaryKeepsZeroActualInWhenAliasAbsent() {
        when(mapper.selectMaps(any())).thenReturn(List.of(Map.<String, Object>of(
                "BRANDKEY", "mFood", "CNT", 3L, "AMOUNTIN", new BigDecimal("600"), "AMOUNTOUT", new BigDecimal("0"))));
        FinDetailQuery query = new FinDetailQuery();
        query.setGroupId("G1");
        query.setBrand("mFood");
        query.setCurrencyCode("MOP");

        var summary = service.page(query).getSummary();
        assertEquals(0, new BigDecimal("0").compareTo(summary.getActualIn()));
        assertEquals(0, new BigDecimal("0").compareTo(summary.getByBrand().get(0).getActualIn()));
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
            assertEquals(0, BigDecimal.ZERO.compareTo(result.getSummary().getActualIn()));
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
