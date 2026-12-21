/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属作者个人所有的专有软件，完整许可见仓库根目录 LICENSE。
 */
package com.mftb.admin.service;

import com.mftb.admin.entity.AdAlgorithm;
import com.mftb.admin.entity.AdPricingSignboard;
import com.mftb.admin.mapper.AdAlgorithmMapper;
import com.mftb.admin.mapper.AdPricingSignboardMapper;
import com.mftb.admin.mapper.AdPricingSignboardLabelMapper;
import com.mftb.admin.service.impl.AdPricingSignboardServiceImpl;
import com.mftb.admin.service.support.AdSalesLifecycleGuard;
import com.mftb.admin.util.BizSeqService;
import com.mftb.admin.util.OperatorResolver;
import org.junit.jupiter.api.Test;
import java.util.List;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class AdPricingSignboardMetadataTest {
    @Test
    void pricingResponseCarriesAlgorithmBusinessCodeAndNameIncludingDisabledBindings() {
        AdPricingSignboardMapper pricing = mock(AdPricingSignboardMapper.class);
        AdPricingSignboardLabelMapper labels = mock(AdPricingSignboardLabelMapper.class);
        AdAlgorithmMapper algorithms = mock(AdAlgorithmMapper.class);
        AdPricingSignboard row = new AdPricingSignboard();
        row.setId(20L); row.setPricingNo("DJZP20"); row.setAlgoId(676L); row.setAlgoName("676");
        row.setBrand("flashBee");
        when(pricing.selectById(20L)).thenReturn(row);
        when(labels.selectList(any())).thenReturn(List.of());
        AdAlgorithm algorithm = new AdAlgorithm();
        algorithm.setId(676L); algorithm.setAlgoType(13); algorithm.setAlgoCode("SFJZ20261220000");
        algorithm.setAlgoName("珠海金字招牌"); algorithm.setStatus(2); algorithm.setDeleted(1);
        when(algorithms.selectByIdIncludeDeleted(676L)).thenReturn(algorithm);
        var service = new AdPricingSignboardServiceImpl(pricing, mock(OperatorResolver.class), labels,
                mock(BizSeqService.class), new AdSalesLifecycleGuard(algorithms), algorithms);
        var vo = service.detailOrNull(20L);
        assertEquals(676L, vo.getAlgoId());
        assertEquals("SFJZ20261220000", vo.getAlgoCode());
        assertEquals("珠海金字招牌", vo.getAlgoName());
        assertEquals("DJZP20", vo.getPricingNo());
        assertNull(vo.getSaleBlockReason(), "停用/删除不应影响已启用定价的既有绑定");
    }
}
