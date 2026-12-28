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
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.entity.BizGiftConsume;
import com.mftb.admin.mapper.BizGiftConsumeMapper;
import com.mftb.admin.mapper.BizGiftRecordMapper;
import com.mftb.admin.mapper.BizMerchantGroupMapper;
import com.mftb.admin.mapper.BizStoreMapper;
import com.mftb.admin.security.StoreScopeGuard;
import com.mftb.admin.service.impl.GiftServiceImpl;
import com.mftb.admin.service.support.GiftApprovalSupport;
import com.mftb.admin.util.OperatorResolver;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** 赠送消费流水多类型只读筛选契约。 */
class GiftConsumeTradeTypeFilterTest {

    private BizGiftConsumeMapper consumeMapper;
    private GiftServiceImpl giftService;

    @BeforeAll
    static void initTableInfo() {
        MapperBuilderAssistant assistant = new MapperBuilderAssistant(new MybatisConfiguration(), "");
        TableInfoHelper.initTableInfo(assistant, BizGiftConsume.class);
    }

    @BeforeEach
    void setUp() {
        consumeMapper = mock(BizGiftConsumeMapper.class);
        when(consumeMapper.selectPage(any(Page.class), any())).thenAnswer(call -> new Page<BizGiftConsume>());
        giftService = new GiftServiceImpl(mock(BizGiftRecordMapper.class), consumeMapper,
                mock(BizMerchantGroupMapper.class), mock(BizStoreMapper.class),
                mock(OperatorResolver.class), mock(WorkflowConfigService.class), mock(SysConfigService.class),
                mock(StoreScopeGuard.class), mock(GiftApprovalSupport.class), mock(FinApprovalService.class));
    }

    @Test
    void refundFilterMatchesBothCurrentAndLegacyTradeTypes() {
        query(null, "ad_refund_restore,ad_refund");

        var wrapper = capturedWrapper();
        assertTrue(wrapper.getSqlSegment().contains("trade_type IN"));
        assertTrue(wrapper.getParamNameValuePairs().containsValue("ad_refund_restore"));
        assertTrue(wrapper.getParamNameValuePairs().containsValue("ad_refund"));
    }

    @Test
    void singleTradeTypeKeepsExactMatchContract() {
        query("manual_deduct", null);

        var wrapper = capturedWrapper();
        assertTrue(wrapper.getSqlSegment().contains("trade_type"));
        assertFalse(wrapper.getSqlSegment().contains("trade_type IN"));
        assertTrue(wrapper.getParamNameValuePairs().containsValue("manual_deduct"));
    }

    @Test
    void blanksAreIgnoredAndDuplicatesAreRemoved() {
        query(null, " ad_refund_restore , ,ad_refund_restore, ad_refund ");

        var wrapper = capturedWrapper();
        assertTrue(wrapper.getSqlSegment().contains("trade_type IN"));
        var values = wrapper.getParamNameValuePairs().values();
        assertTrue(values.contains("ad_refund_restore"), "actual=" + values);
        assertTrue(values.contains("ad_refund"), "actual=" + values);
        assertEquals(2, values.stream().filter(value -> "ad_refund_restore".equals(value) || "ad_refund".equals(value)).count());
    }

    @Test
    void tooManyTradeTypesFailsClosed() {
        var error = assertThrows(BusinessException.class,
                () -> query(null, "a,b,c,d,e,f,g,h,i,j,k"));
        assertEquals(422, error.getCode());
    }

    @Test
    void overlongTradeTypeFailsClosed() {
        var error = assertThrows(BusinessException.class,
                () -> query(null, "x".repeat(33)));
        assertEquals(422, error.getCode());
    }

    private void query(String tradeType, String tradeTypes) {
        giftService.listConsume(1, 20, null, 1L, null, null,
                tradeType, tradeTypes, null, null, null, null, null, null);
    }

    @SuppressWarnings("unchecked")
    private LambdaQueryWrapper<BizGiftConsume> capturedWrapper() {
        ArgumentCaptor<LambdaQueryWrapper<BizGiftConsume>> captor = ArgumentCaptor.forClass(LambdaQueryWrapper.class);
        verify(consumeMapper).selectPage(any(Page.class), captor.capture());
        return captor.getValue();
    }
}
