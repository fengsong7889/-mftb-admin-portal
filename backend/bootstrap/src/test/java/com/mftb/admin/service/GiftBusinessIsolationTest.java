/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.conditions.AbstractWrapper;
import com.baomidou.mybatisplus.core.conditions.Wrapper;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.dto.GiftRecordRequest;
import com.mftb.admin.entity.BizGiftConsume;
import com.mftb.admin.entity.BizGiftRecord;
import com.mftb.admin.entity.BizMerchantGroup;
import com.mftb.admin.entity.BizStore;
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
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.time.LocalDate;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * 赠送额度按业务分类隔离（外卖到家 / 团购到店）。
 *
 * <p>为什么必须单独成测：两侧额度同表共存后，最危险的失效不是「列表看错行」，而是
 * 团购订单扣掉商家拿到的外卖天数/曝光次数——钱已折进订单，账却记在另一侧，事后无法自洽。
 * 因此余额查询、下单扣减、消费流水三条路径都要有「按业务切片」的自动断言，
 * 而不是靠 review 时人眼盯 wrapper。
 */
class GiftBusinessIsolationTest {

    private static final long STORE_ID = 7L;
    private static final long GROUP_ID = 3L;
    private static final String GROUP_CODE = "JT000003";

    private BizGiftRecordMapper giftRecordMapper;
    private BizGiftConsumeMapper giftConsumeMapper;
    private BizStoreMapper storeMapper;
    private SysConfigService sysConfigService;
    private GiftApprovalSupport giftApprovalSupport;
    private GiftServiceImpl giftService;

    /** LambdaQueryWrapper 依赖实体 lambda 缓存；单测无 Spring 容器，需手动初始化表信息 */
    @BeforeAll
    static void initTableInfo() {
        MapperBuilderAssistant assistant = new MapperBuilderAssistant(new MybatisConfiguration(), "");
        TableInfoHelper.initTableInfo(assistant, BizGiftRecord.class);
        TableInfoHelper.initTableInfo(assistant, BizGiftConsume.class);
    }

    @BeforeEach
    void setUp() {
        giftRecordMapper = mock(BizGiftRecordMapper.class);
        giftConsumeMapper = mock(BizGiftConsumeMapper.class);
        storeMapper = mock(BizStoreMapper.class);
        sysConfigService = mock(SysConfigService.class);
        giftApprovalSupport = mock(GiftApprovalSupport.class);
        BizMerchantGroupMapper groupMapper = mock(BizMerchantGroupMapper.class);
        BizMerchantGroup group = new BizMerchantGroup();
        group.setId(GROUP_ID);
        group.setGroupCode(GROUP_CODE);
        group.setGroupName("亞述集團");
        when(groupMapper.selectById(GROUP_ID)).thenReturn(group);
        giftService = new GiftServiceImpl(giftRecordMapper, giftConsumeMapper, groupMapper, storeMapper,
                mock(OperatorResolver.class), mock(WorkflowConfigService.class), sysConfigService,
                mock(StoreScopeGuard.class), giftApprovalSupport, mock(FinApprovalService.class));
    }

    private BizStore store(String bizChannel) {
        BizStore store = new BizStore();
        store.setId(STORE_ID);
        store.setGroupId(GROUP_ID);
        store.setStoreCode("MD000007");
        store.setStoreName("澳門總店");
        store.setBrand("mFood");
        store.setBizChannel(bizChannel);
        when(storeMapper.selectById(STORE_ID)).thenReturn(store);
        return store;
    }

    private BizGiftRecord batch(String adType, int remaining, int businessType) {
        BizGiftRecord record = new BizGiftRecord();
        record.setId((long) remaining);
        record.setStoreId(STORE_ID);
        record.setAdType(adType);
        record.setBusinessType(businessType);
        record.setBrand("mFood");
        record.setCurrencyCode("MOP");
        record.setStatus(1);
        record.setTotalDays(remaining);
        record.setUsedDays(0);
        record.setValidDays(90);
        record.setRemainingDays(remaining);
        record.setExpireDate(LocalDate.now().plusDays(30));
        return record;
    }

    /* ==================== 余额查询 ==================== */

    @Test
    @DisplayName("可用余额查询带业务等条件并绑定正确取值")
    void availableDaysSlicesByBusiness() {
        when(giftRecordMapper.selectList(any(Wrapper.class)))
                .thenReturn(List.of(batch("popular_merchant", 5, GiftBusiness.GROUP_BUY)));

        int available = giftService.availableDays(STORE_ID, "popular_merchant", GiftBusiness.GROUP_BUY);

        assertEquals(5, available);
        // 谓词只能证「有这道条件」，证不了绑的是哪个值；取 paramNameValuePairs 必须面向 AbstractWrapper
        @SuppressWarnings("unchecked")
        ArgumentCaptor<AbstractWrapper<BizGiftRecord, ?, ?>> captor = ArgumentCaptor.forClass(AbstractWrapper.class);
        verify(giftRecordMapper).selectList(captor.capture());
        assertTrue(captor.getValue().getSqlSegment().contains("business_type"),
                "团购入口的余额必须只取团购批次");
        assertTrue(captor.getValue().getParamNameValuePairs().containsValue(GiftBusiness.GROUP_BUY),
                "业务条件必须绑定调用方传入的业务，而不是写死外卖");
    }

    @Test
    @DisplayName("下单扣减只取同业务批次（含 FOR UPDATE 行锁）")
    void deductForOrderOnlyTouchesSameBusiness() {
        when(giftRecordMapper.selectList(any(Wrapper.class)))
                .thenReturn(List.of(batch("traffic_ad", 100, GiftBusiness.DELIVERY)));
        when(giftRecordMapper.deductAtomic(anyLong(), anyInt(), any())).thenReturn(1);

        giftService.deductForOrder(STORE_ID, "traffic_ad", GiftBusiness.DELIVERY, 30, "DD20261228001",
                "SF15", "投流算法");

        @SuppressWarnings("unchecked")
        ArgumentCaptor<Wrapper<BizGiftRecord>> captor = ArgumentCaptor.forClass(Wrapper.class);
        verify(giftRecordMapper).selectList(captor.capture());
        assertTrue(captor.getValue().getSqlSegment().contains("business_type"));
        assertTrue(captor.getValue().getSqlSegment().contains("FOR UPDATE"), "扣减仍需行锁防超扣");

        ArgumentCaptor<BizGiftConsume> flow = ArgumentCaptor.forClass(BizGiftConsume.class);
        verify(giftConsumeMapper).insert(flow.capture());
        // 流水必须带上业务快照：原批次以后被清理时，「这笔消耗属于哪个业务」仍然可查
        assertEquals(Integer.valueOf(GiftBusiness.DELIVERY), flow.getValue().getBusinessType());
    }

    @Test
    @DisplayName("消费流水未传业务时不切片，供后台跨业务合计")
    void consumeWithoutBusinessDoesNotSlice() {
        when(giftConsumeMapper.selectPage(any(), any())).thenReturn(new com.baomidou.mybatisplus.extension.plugins.pagination.Page<>());

        giftService.listConsume(1, 20, null, STORE_ID, null, null, null, null, null, null, null,
                null, null, null);

        @SuppressWarnings("unchecked")
        ArgumentCaptor<Wrapper<BizGiftConsume>> captor = ArgumentCaptor.forClass(Wrapper.class);
        verify(giftConsumeMapper).selectPage(any(), captor.capture());
        assertFalse(captor.getValue().getSqlSegment().contains("business_type"));
    }

    /* ==================== 发放侧的业务开通校验 ==================== */

    @Test
    @DisplayName("门店未开通团购时拒绝发放团购额度")
    void applyRejectsGroupBuyForStoreWithoutChannel() {
        store("1,2");

        BusinessException error = assertThrows(BusinessException.class,
                () -> giftService.apply(request(GiftBusiness.GROUP_BUY)));

        assertTrue(error.getMessage().contains("未開通團購到店業務"), error.getMessage());
        // 拦截必须发生在建流程/入账之前，否则会留下一条永远入不了账的赠送流程
        verify(giftApprovalSupport, never()).commandFromRequest(any(), any());
    }

    @Test
    @DisplayName("开通团购的门店按团购业务入账，业务随申请一起带到入账命令")
    void applyCarriesBusinessIntoCommand() {
        store("3");
        when(sysConfigService.getConfigValueCached("gift_approval_new_store")).thenReturn("false");
        BizGiftRecord inserted = batch("new_store", 10, GiftBusiness.GROUP_BUY);
        when(giftApprovalSupport.commandFromRequest(any(), any()))
                .thenReturn(new GiftApprovalSupport.Command(GROUP_ID, STORE_ID, "mFood", "new_store",
                        GiftBusiness.GROUP_BUY, 10, 90, "團購支持", List.of(), null, "張三(MF00002)", null));
        when(giftApprovalSupport.insertApproved(any())).thenReturn(inserted);

        giftService.apply(request(GiftBusiness.GROUP_BUY));

        ArgumentCaptor<GiftRecordRequest> captor = ArgumentCaptor.forClass(GiftRecordRequest.class);
        verify(giftApprovalSupport).commandFromRequest(captor.capture(), any());
        assertEquals(Integer.valueOf(GiftBusiness.GROUP_BUY), captor.getValue().getBusinessType());
    }

    @Test
    @DisplayName("外卖到家不受门店频道残留影响（存量门店 biz_channel 常为空）")
    void deliveryIssuanceDoesNotRequireChannel() {
        store(null);
        when(sysConfigService.getConfigValueCached("gift_approval_new_store")).thenReturn("true");
        when(giftApprovalSupport.commandFromRequest(any(), any()))
                .thenReturn(new GiftApprovalSupport.Command(GROUP_ID, STORE_ID, "mFood", "new_store",
                        GiftBusiness.DELIVERY, 10, 90, "新店支持", List.of(), null, "張三", null));
        when(giftApprovalSupport.buildExtra(any(), any(), any())).thenReturn(new java.util.LinkedHashMap<>());
        when(giftApprovalSupport.insertApproved(any())).thenReturn(batch("new_store", 10, GiftBusiness.DELIVERY));

        // 外卖侧沿用既有链路：不能因为新增业务校验把历史发放路径打断
        assertDoesNotThrowAnyGift(() -> giftService.apply(request(GiftBusiness.DELIVERY)));
    }

    @Test
    @DisplayName("非法业务取值直接拒绝，不猜一个业务入账")
    void illegalBusinessIsRejected() {
        store("1,2");

        assertThrows(BusinessException.class, () -> giftService.apply(request(9)));

        verify(giftApprovalSupport, never()).insertApproved(any());
    }

    /** 只用于把「不应抛业务异常」的调用包一层，报错信息仍然指向真实断言点 */
    private static void assertDoesNotThrowAnyGift(Runnable call) {
        try {
            call.run();
        } catch (BusinessException e) {
            throw new AssertionError("外卖到家发放被意外拒绝: " + e.getMessage(), e);
        }
    }

    private GiftRecordRequest request(int businessType) {
        GiftRecordRequest request = new GiftRecordRequest();
        request.setGroupId(GROUP_ID);
        request.setStoreId(STORE_ID);
        request.setBrand("mFood");
        request.setAdType("new_store");
        request.setBusinessType(businessType);
        request.setGiftDays(10);
        request.setValidDays(90);
        request.setReason("團購支持");
        request.setCredentials(List.of());
        return request;
    }
}
