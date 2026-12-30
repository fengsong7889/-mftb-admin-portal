/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.dto.MerchantGiftLedgerQuery;
import com.mftb.admin.entity.BizGiftConsume;
import com.mftb.admin.entity.BizGiftRecord;
import com.mftb.admin.mapper.BizGiftConsumeMapper;
import com.mftb.admin.mapper.BizGiftRecordMapper;
import com.mftb.admin.security.StoreScopeGuard;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.time.LocalDate;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class MerchantGiftLedgerServiceTest {

    private BizGiftRecordMapper recordMapper;
    private BizGiftConsumeMapper consumeMapper;
    private StoreScopeGuard scopeGuard;
    private com.mftb.admin.mapper.BizStoreMapper storeMapper;
    private com.mftb.admin.mapper.BizMerchantGroupMapper groupMapper;
    private MerchantGiftLedgerService service;

    @BeforeEach
    void setUp() {
        // LambdaQueryWrapper 解析列名依赖实体 TableInfo 缓存，纯 Mockito 环境需手动初始化
        TableInfoHelper.initTableInfo(new MapperBuilderAssistant(new MybatisConfiguration(), ""), BizGiftRecord.class);
        TableInfoHelper.initTableInfo(new MapperBuilderAssistant(new MybatisConfiguration(), ""), BizGiftConsume.class);
        recordMapper = mock(BizGiftRecordMapper.class);
        consumeMapper = mock(BizGiftConsumeMapper.class);
        scopeGuard = mock(StoreScopeGuard.class);
        storeMapper = mock(com.mftb.admin.mapper.BizStoreMapper.class);
        groupMapper = mock(com.mftb.admin.mapper.BizMerchantGroupMapper.class);
        // 展示上下文：门店→集團主数据，账本全行同值
        com.mftb.admin.entity.BizStore store = new com.mftb.admin.entity.BizStore();
        store.setId(9L);
        store.setGroupId(3L);
        store.setStoreCode("MD000009");
        when(storeMapper.selectById(10L)).thenReturn(store);
        com.mftb.admin.entity.BizMerchantGroup group = new com.mftb.admin.entity.BizMerchantGroup();
        group.setId(3L);
        group.setGroupCode("JT000001");
        when(groupMapper.selectById(3L)).thenReturn(group);
        service = new MerchantGiftLedgerService(recordMapper, consumeMapper, scopeGuard, storeMapper, groupMapper);
    }

    @Test
    void mergesIncomingAndConsumeBeforeServerPagination() {
        BizGiftRecord incoming = new BizGiftRecord();
        incoming.setId(1L);
        incoming.setAdType("popular_merchant");
        incoming.setBusinessType(1);
        incoming.setTotalDays(5);
        incoming.setRemainingDays(5);
        incoming.setGiftDate(LocalDate.of(2026, 12, 1));
        incoming.setGiftId("G1");
        incoming.setGroupName("閃蜂集團");
        incoming.setStoreName("澳門總店");
        incoming.setBrand("flashBee");
        BizGiftConsume consume = new BizGiftConsume();
        consume.setId(2L);
        consume.setAdType("popular_merchant");
        consume.setBusinessType(1);
        consume.setBalanceChange(-2);
        consume.setRemainingDays(3);
        consume.setChangeDate(LocalDate.of(2026, 12, 2));
        consume.setGiftId("G1");
        consume.setGroupName("閃蜂集團");
        consume.setStoreName("澳門總店");
        consume.setBrand("flashBee");
        consume.setTradeType("ad_purchase");
        when(recordMapper.selectList(any())).thenReturn(List.of(incoming));
        when(consumeMapper.selectList(any())).thenReturn(List.of(consume));

        MerchantGiftLedgerQuery query = new MerchantGiftLedgerQuery();
        query.setStoreId(10L);
        query.setBusinessType(1);
        query.setPage(1);
        query.setSize(1);
        var page = service.page(query);

        assertEquals(2, page.getTotal());
        assertEquals("consume", page.getRecords().get(0).getKind());
        assertEquals(-2, page.getRecords().get(0).getChange());
        // 商家端展示字段：集團/門店編碼取自主數據，名稱與品牌取自行内快照
        assertEquals("JT000001", page.getRecords().get(0).getGroupCode());
        assertEquals("MD000009", page.getRecords().get(0).getStoreCode());
        assertEquals("澳門總店", page.getRecords().get(0).getStoreName());
        assertEquals("flashBee", page.getRecords().get(0).getBrand());
        // 汇总取全量合并行（不是当前页）：size=1 只返一行，但笔数与到账／消耗仍按筛选全量计
        assertEquals(2L, page.getSummary().getCount());
        assertEquals(5L, page.getSummary().getDayIn());
        assertEquals(2L, page.getSummary().getDayOut());
        assertEquals(0L, page.getSummary().getExposureIn());
        verify(scopeGuard).assertStoreIdAllowed(10L);
    }

    /** 天数与曝光不可相加：投流广告走曝光单位，汇总必须分列；广告类型筛选要真的下到 wrapper。 */
    @Test
    void summarySplitsDayAndExposureUnitsAndPushesAdTypeFilterDown() {
        BizGiftRecord traffic = new BizGiftRecord();
        traffic.setId(3L);
        traffic.setAdType("traffic_ad");
        traffic.setBusinessType(1);
        traffic.setTotalDays(100);
        traffic.setRemainingDays(60);
        traffic.setGiftDate(LocalDate.of(2026, 12, 1));
        traffic.setGiftId("G2");
        BizGiftConsume trafficUse = new BizGiftConsume();
        trafficUse.setId(4L);
        trafficUse.setAdType("traffic_ad");
        trafficUse.setBusinessType(1);
        trafficUse.setBalanceChange(-40);
        trafficUse.setChangeDate(LocalDate.of(2026, 12, 3));
        trafficUse.setGiftId("G2");
        trafficUse.setTradeType("ad_purchase");
        when(recordMapper.selectList(any())).thenReturn(List.of(traffic));
        when(consumeMapper.selectList(any())).thenReturn(List.of(trafficUse));

        MerchantGiftLedgerQuery query = new MerchantGiftLedgerQuery();
        query.setStoreId(10L);
        query.setBusinessType(1);
        query.setAdType("traffic_ad");
        var page = service.page(query);

        assertEquals(100L, page.getSummary().getExposureIn());
        assertEquals(40L, page.getSummary().getExposureOut());
        assertEquals(0L, page.getSummary().getDayIn());
        assertEquals(0L, page.getSummary().getDayOut());
        assertEquals("exposure", page.getRecords().get(0).getUnit());
        ArgumentCaptor<LambdaQueryWrapper<BizGiftRecord>> captor = ArgumentCaptor.captor();
        verify(recordMapper).selectList(captor.capture());
        // MyBatis-Plus 的参数对是惰性填充：必须先触发 getSqlSegment() 才会写入 paramNameValuePairs
        captor.getValue().getSqlSegment();
        assertTrue(captor.getValue().getParamNameValuePairs().containsValue("traffic_ad"));
    }

    @Test
    void missingBusinessTypeFailsClosedBeforeQuerying() {
        MerchantGiftLedgerQuery query = new MerchantGiftLedgerQuery();
        query.setStoreId(10L);
        assertThrows(BusinessException.class, () -> service.page(query));
        verify(scopeGuard, never()).assertStoreIdAllowed(any());
        verify(recordMapper, never()).selectList(any());
        verify(consumeMapper, never()).selectList(any());
    }
}
