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
import com.mftb.admin.entity.AdPricingHot;
import com.mftb.admin.mapper.AdPricingHotMapper;
import com.mftb.admin.mapper.AdPricingHotSkinMapper;
import com.mftb.admin.service.impl.AdPricingHotServiceImpl;
import com.mftb.admin.util.BizSeqService;
import com.mftb.admin.util.OperatorResolver;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.apache.ibatis.builder.MapperBuilderAssistant;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * 人氣商家定價分頁的業務頻道隔离：團購到店與外賣到店同表共存（按 channel 区分），
 * 傳 channel 时必须按頻道过滤，否则分页上限会把另一侧记录挤掉；
 * 不傳时保持旧口径（外賣 tab 需同时看美食外賣与超市百货两个頻道）。
 */
class AdPricingHotChannelFilterTest {

    // LambdaQueryWrapper 依赖实体 lambda 缓存；单测无 Spring 容器，需手动初始化表信息。
    static {
        TableInfoHelper.initTableInfo(new MapperBuilderAssistant(new MybatisConfiguration(), ""), AdPricingHot.class);
    }

    private AdPricingHotService newService(AdPricingHotMapper mapper) {
        return new AdPricingHotServiceImpl(mapper, mock(OperatorResolver.class),
                mock(AdPricingHotSkinMapper.class), mock(BizSeqService.class));
    }

    @SuppressWarnings("unchecked")
    private LambdaQueryWrapper<AdPricingHot> capturedWrapper(AdPricingHotMapper mapper) {
        ArgumentCaptor<LambdaQueryWrapper<AdPricingHot>> captor = ArgumentCaptor.forClass(LambdaQueryWrapper.class);
        verify(mapper).selectPage(any(), captor.capture());
        return captor.getValue();
    }

    @Test
    @DisplayName("傳 channel 时按業務頻道过滤")
    void filtersByChannelWhenProvided() {
        AdPricingHotMapper mapper = mock(AdPricingHotMapper.class);
        when(mapper.selectPage(any(), any())).thenAnswer(inv -> new Page<AdPricingHot>(1, 10));

        newService(mapper).page(1, 10, null, null, null, 4);

        LambdaQueryWrapper<AdPricingHot> wrapper = capturedWrapper(mapper);
        assertTrue(wrapper.getSqlSegment().contains("channel"), wrapper.getSqlSegment());
        assertTrue(wrapper.getParamNameValuePairs().containsValue(4),
                String.valueOf(wrapper.getParamNameValuePairs()));
    }

    @Test
    @DisplayName("不傳 channel 时不附加頻道条件（外賣 tab 要同时看两个頻道）")
    void keepsAllChannelsWhenNotProvided() {
        AdPricingHotMapper mapper = mock(AdPricingHotMapper.class);
        when(mapper.selectPage(any(), any())).thenAnswer(inv -> new Page<AdPricingHot>(1, 10));

        newService(mapper).page(1, 10, null, null, null, null);

        assertFalse(capturedWrapper(mapper).getSqlSegment().contains("channel"));
    }
}
