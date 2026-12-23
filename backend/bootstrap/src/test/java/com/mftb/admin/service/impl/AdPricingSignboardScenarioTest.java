/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属作者个人所有的专有软件，完整许可见仓库根目录 LICENSE。
 */
package com.mftb.admin.service.impl;

import com.mftb.admin.common.BusinessException;
import com.mftb.admin.dto.AdPricingSignboardRequest;
import com.mftb.admin.entity.AdPricingSignboardLabel;
import com.mftb.admin.mapper.AdAlgorithmMapper;
import com.mftb.admin.mapper.AdPricingSignboardLabelMapper;
import com.mftb.admin.mapper.AdPricingSignboardMapper;
import com.mftb.admin.service.support.AdSalesLifecycleGuard;
import com.mftb.admin.util.BizSeqService;
import com.mftb.admin.util.OperatorResolver;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;

class AdPricingSignboardScenarioTest {

    @Test
    void legacyNullComparisonScenarioNormalizesToAllMacau() {
        AdPricingSignboardLabelMapper labelMapper = mock(AdPricingSignboardLabelMapper.class);
        AdPricingSignboardServiceImpl service = service(labelMapper);

        AdPricingSignboardRequest request = new AdPricingSignboardRequest();
        request.setSignboardItems(List.of(
                item("hot", null),
                item("favorites", "district")));

        service.saveChildren(1L, request);

        ArgumentCaptor<AdPricingSignboardLabel> captor = ArgumentCaptor.forClass(AdPricingSignboardLabel.class);
        verify(labelMapper, times(2)).insert(captor.capture());
        assertEquals("all_macau", captor.getAllValues().get(0).getScenario());
        assertNull(captor.getAllValues().get(1).getScenario());
    }

    @Test
    void invalidScenarioIsRejectedBeforePersistence() {
        AdPricingSignboardLabelMapper labelMapper = mock(AdPricingSignboardLabelMapper.class);
        AdPricingSignboardServiceImpl service = service(labelMapper);

        AdPricingSignboardRequest request = new AdPricingSignboardRequest();
        request.setSignboardItems(List.of(item("hot", "unknown")));

        assertThrows(BusinessException.class, () -> service.saveChildren(1L, request));
        verify(labelMapper, times(0)).insert(org.mockito.ArgumentMatchers.any(AdPricingSignboardLabel.class));
    }

    private static AdPricingSignboardServiceImpl service(AdPricingSignboardLabelMapper labelMapper) {
        AdAlgorithmMapper algorithmMapper = mock(AdAlgorithmMapper.class);
        return new AdPricingSignboardServiceImpl(
                mock(AdPricingSignboardMapper.class),
                mock(OperatorResolver.class),
                labelMapper,
                mock(BizSeqService.class),
                new AdSalesLifecycleGuard(algorithmMapper),
                algorithmMapper);
    }

    private static AdPricingSignboardRequest.LabelPrice item(String labelType, String scenario) {
        AdPricingSignboardRequest.LabelPrice item = new AdPricingSignboardRequest.LabelPrice();
        item.setLabelType(labelType);
        item.setScenario(scenario);
        item.setEnabled(true);
        return item;
    }
}
