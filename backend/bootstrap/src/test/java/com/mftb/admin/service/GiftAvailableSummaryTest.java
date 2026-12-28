/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.conditions.Wrapper;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.dto.GiftAvailableSummaryVO;
import com.mftb.admin.entity.BizGiftRecord;
import com.mftb.admin.mapper.BizGiftConsumeMapper;
import com.mftb.admin.mapper.BizGiftRecordMapper;
import com.mftb.admin.mapper.BizMerchantGroupMapper;
import com.mftb.admin.mapper.BizStoreMapper;
import com.mftb.admin.security.StoreScopeGuard;
import com.mftb.admin.service.impl.GiftServiceImpl;
import com.mftb.admin.service.support.GiftBusiness;
import com.mftb.admin.service.support.GiftApprovalSupport;
import com.mftb.admin.util.OperatorResolver;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.time.LocalDate;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class GiftAvailableSummaryTest {

    private BizGiftRecordMapper giftRecordMapper;
    private GiftServiceImpl giftService;

    @BeforeAll
    static void initTableInfo() {
        MapperBuilderAssistant assistant = new MapperBuilderAssistant(new MybatisConfiguration(), "");
        TableInfoHelper.initTableInfo(assistant, BizGiftRecord.class);
    }

    @BeforeEach
    void setUp() {
        giftRecordMapper = mock(BizGiftRecordMapper.class);
        giftService = new GiftServiceImpl(giftRecordMapper, mock(BizGiftConsumeMapper.class),
                mock(BizMerchantGroupMapper.class), mock(BizStoreMapper.class),
                mock(OperatorResolver.class), mock(WorkflowConfigService.class), mock(SysConfigService.class),
                mock(StoreScopeGuard.class), mock(GiftApprovalSupport.class), mock(FinApprovalService.class));
    }

    @Test
    void aggregatesDaysAndExposuresSeparatelyByAdType() {
        when(giftRecordMapper.selectList(any(Wrapper.class))).thenReturn(List.of(
                record("popular_merchant", 3),
                record("popular_merchant", 2),
                record("new_store", 5),
                record("traffic_ad", 100)));

        GiftAvailableSummaryVO summary = giftService.availableSummary(1L, GiftBusiness.DELIVERY);

        assertEquals(10, summary.getTotalDays());
        assertEquals(100, summary.getTotalExposures());
        assertEquals(3, summary.getItems().size());
        GiftAvailableSummaryVO.Item popular = summary.getItems().stream()
                .filter(item -> "popular_merchant".equals(item.getAdType())).findFirst().orElseThrow();
        assertEquals(5, popular.getAvailable());
        assertEquals("day", popular.getUnit());
        GiftAvailableSummaryVO.Item traffic = summary.getItems().stream()
                .filter(item -> "traffic_ad".equals(item.getAdType())).findFirst().orElseThrow();
        assertEquals(100, traffic.getAvailable());
        assertEquals("exposure", traffic.getUnit());
    }

    @Test
    void reusesOrderDeductionAvailabilityPredicate() {
        when(giftRecordMapper.selectList(any(Wrapper.class))).thenReturn(List.of());

        // 商家端「到店商户通」取团购额度：可用性谓词必须多一道业务等条件，否则两侧余额会互相耗用
        giftService.availableSummary(1L, GiftBusiness.GROUP_BUY);

        @SuppressWarnings("unchecked")
        ArgumentCaptor<Wrapper<BizGiftRecord>> captor = ArgumentCaptor.forClass(Wrapper.class);
        verify(giftRecordMapper).selectList(captor.capture());
        String sql = captor.getValue().getSqlSegment();
        assertTrue(sql.contains("store_id"), "必须限定门店");
        assertTrue(sql.contains("status"), "必须排除已用完/过期/冻结状态");
        assertTrue(sql.contains("remaining_days"), "必须排除零余额");
        assertTrue(sql.contains("expire_date"), "必须排除过期与空有效期");
        assertTrue(sql.contains("currency_code"), "必须与下单 legacy_mop 口径一致");
        assertTrue(sql.contains("business_type"), "必须按业务切片，团购入口不得读到外卖额度");
    }

    @Test
    void nullBusinessAggregatesAcrossBothSides() {
        when(giftRecordMapper.selectList(any(Wrapper.class))).thenReturn(List.of());

        giftService.availableSummary(1L, null);

        @SuppressWarnings("unchecked")
        ArgumentCaptor<Wrapper<BizGiftRecord>> captor = ArgumentCaptor.forClass(Wrapper.class);
        verify(giftRecordMapper).selectList(captor.capture());
        // 不传业务是给后台「跨业务合计」留的口径：不得默然回落成外卖，否则两边数字永远对不上
        assertFalse(captor.getValue().getSqlSegment().contains("business_type"));
    }

    @Test
    void illegalBusinessIsRejectedNotGuessed() {
        assertThrows(BusinessException.class, () -> giftService.availableSummary(1L, 9));
    }

    @Test
    void nullStoreReturnsEmptySummaryWithoutQuery() {
        GiftAvailableSummaryVO summary = giftService.availableSummary(null, GiftBusiness.DELIVERY);
        assertEquals(0, summary.getTotalDays());
        assertEquals(0, summary.getTotalExposures());
        assertTrue(summary.getItems().isEmpty());
    }

    private BizGiftRecord record(String adType, int remaining) {
        BizGiftRecord record = new BizGiftRecord();
        record.setStoreId(1L);
        record.setAdType(adType);
        record.setRemainingDays(remaining);
        record.setStatus(1);
        record.setExpireDate(LocalDate.now().plusDays(30));
        record.setCurrencyCode("MOP");
        return record;
    }
}
