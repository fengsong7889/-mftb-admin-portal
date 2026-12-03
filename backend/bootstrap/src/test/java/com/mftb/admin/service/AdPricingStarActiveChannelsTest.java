/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import com.mftb.admin.entity.AdAlgorithm;
import com.mftb.admin.entity.AdPricingStar;
import com.mftb.admin.mapper.AdAlgorithmMapper;
import com.mftb.admin.mapper.AdPricingStarMapper;
import com.mftb.admin.mapper.AdPricingStarRegionMapper;
import com.mftb.admin.service.impl.AdPricingStarServiceImpl;
import com.mftb.admin.service.support.AdSalesLifecycleGuard;
import com.mftb.admin.util.BizSeqService;
import com.mftb.admin.util.OperatorResolver;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * 购买页「品牌 → 頻道 → 算法」级联里頻道候选的口径（2026-12-03 定版）。
 *
 * <p>两道边界同时钉住，防止来回摆：
 * <ol>
 *   <li><b>该排除的排除</b>：把人氣商家(type5)算法挂进星星定价表制造出的"假頻道"必须剔除，
 *       否则用户选中后算法列表恒空；</li>
 *   <li><b>该保留的保留</b>：算法停用、甚至已逻辑删除，都不影响已启用定价的售卖，
 *       对应頻道必须继续出现在下拉里，不能把在卖的频道抽掉。</li>
 * </ol>
 */
class AdPricingStarActiveChannelsTest {

    // LambdaQueryWrapper 依赖 MyBatis-Plus 的实体 lambda 缓存；单测无 Spring 容器，需手动初始化表信息。
    static {
        TableInfoHelper.initTableInfo(new MapperBuilderAssistant(new MybatisConfiguration(), ""), AdPricingStar.class);
        TableInfoHelper.initTableInfo(new MapperBuilderAssistant(new MybatisConfiguration(), ""), AdAlgorithm.class);
    }

    private final AdPricingStarMapper pricingMapper = mock(AdPricingStarMapper.class);
    private final AdAlgorithmMapper algorithmMapper = mock(AdAlgorithmMapper.class);
    private final AdSalesLifecycleGuard lifecycleGuard = new AdSalesLifecycleGuard(algorithmMapper);
    private final AdPricingStarServiceImpl service = new AdPricingStarServiceImpl(
            pricingMapper, mock(OperatorResolver.class), mock(AdPricingStarRegionMapper.class),
            algorithmMapper, mock(BizSeqService.class), lifecycleGuard);

    private static AdPricingStar pricingRow(Long id, Integer channel, Long algoId) {
        AdPricingStar row = new AdPricingStar();
        row.setId(id);
        row.setChannel(channel);
        row.setAlgoId(algoId);
        row.setStatus(1);
        return row;
    }

    private static AdAlgorithm algorithm(Long id, int algoType, Integer status, Integer deleted) {
        AdAlgorithm algo = new AdAlgorithm();
        algo.setId(id);
        algo.setAlgoType(algoType);
        algo.setStatus(status);
        algo.setDeleted(deleted);
        return algo;
    }

    @Test
    @DisplayName("挂错类型的定价不制造假頻道；算法停用/已删除的在卖頻道继续保留")
    void channelsDropWrongTypeButKeepDisabledAndDeletedAlgorithmChannels() {
        // 2=外賣頻道的定价背后是人氣商家(type5)算法 → 假頻道，必须剔除
        // 4=团购到店两条星星定价：一条算法已停用、一条已逻辑删除，但定价都在启用中 → 频道保留
        when(pricingMapper.selectList(any())).thenReturn(List.of(
                pricingRow(2L, 2, 13L), pricingRow(4L, 4, 108L), pricingRow(5L, 4, 109L)));
        when(algorithmMapper.selectByIdsIncludeDeleted(any())).thenReturn(List.of(
                algorithm(13L, 5, 1, 0),
                algorithm(108L, 1, 2, 0),
                algorithm(109L, 1, 1, 1)));

        assertEquals(List.of(4), service.listActiveChannels(1, "flashBee"));
    }

    @Test
    @DisplayName("频道候选按含逻辑删除的快照回查，不能因为 @TableLogic 视图看不见就误删频道")
    void channelsQueryUsesIncludeDeletedView() {
        when(pricingMapper.selectList(any())).thenReturn(List.of(pricingRow(5L, 4, 109L)));
        when(algorithmMapper.selectByIdsIncludeDeleted(any())).thenReturn(List.of());

        assertTrue(service.listActiveChannels(1, "flashBee").isEmpty());
        // 必须是含删除的批量视图，而不是会被 @TableLogic 过滤掉的 selectList
        verify(algorithmMapper).selectByIdsIncludeDeleted(any());
        verify(algorithmMapper, never()).selectList(any());
    }

    @Test
    @DisplayName("定价行缺算法ID时不发起批量查询，也不贡献频道")
    void channelsSkipAlgorithmQueryWhenPricingHasNoAlgorithm() {
        when(pricingMapper.selectList(any())).thenReturn(List.of(pricingRow(9L, 2, null)));

        assertTrue(service.listActiveChannels(1, "mFood").isEmpty());
        verify(algorithmMapper, never()).selectByIdsIncludeDeleted(any());
    }
}
