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
import com.mftb.admin.dto.AdPricingStarVO;
import com.mftb.admin.dto.PageResult;
import com.mftb.admin.entity.AdPricingStar;
import com.mftb.admin.mapper.AdAlgorithmMapper;
import com.mftb.admin.mapper.AdPricingStarMapper;
import com.mftb.admin.mapper.AdPricingStarRegionMapper;
import com.mftb.admin.service.impl.AdPricingStarServiceImpl;
import com.mftb.admin.service.support.AdSalesLifecycleGuard;
import com.mftb.admin.util.BizSeqService;
import com.mftb.admin.util.OperatorResolver;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * 无敌星星定价列表的「頻道 + 推廣對象」切片口径。
 *
 * <p>定价维度是「算法 × 業務頻道 × 推廣對象」，团购到店列表因此按推广对象分子页签。
 * 本测试钉住三件事，防止以后改回「只在前端过滤」或把存量记录藏起来：
 * <ol>
 *   <li>筛选项在分页之前生效（进 wrapper，不是取回一页再过滤）；</li>
 *   <li>門店口径必须兼容 target_type 为 NULL 的改造前存量记录，否则用户切到门店页签会以为数据丢了；</li>
 *   <li>商品口径必须精确匹配，且不把 NULL 当成商品；非法取值直接拒绝，不静默返回全集。</li>
 * </ol>
 */
class AdPricingStarTargetTypeQueryTest {

    // LambdaQueryWrapper 依赖 MyBatis-Plus 的实体 lambda 缓存；单测无 Spring 容器，需手动初始化表信息。
    static {
        TableInfoHelper.initTableInfo(new MapperBuilderAssistant(new MybatisConfiguration(), ""), AdPricingStar.class);
    }

    private final AdPricingStarMapper pricingMapper = mock(AdPricingStarMapper.class);
    private final AdSalesLifecycleGuard lifecycleGuard = new AdSalesLifecycleGuard(mock(AdAlgorithmMapper.class));
    private final AdPricingStarServiceImpl service = new AdPricingStarServiceImpl(
            pricingMapper, mock(OperatorResolver.class), mock(AdPricingStarRegionMapper.class),
            mock(AdAlgorithmMapper.class), mock(BizSeqService.class), lifecycleGuard);

    /** 执行一次列表查询并返回本次 wrapper 的 SQL 片段 */
    private String captureSql(Integer channel, Integer targetType) {
        when(pricingMapper.selectPage(any(), any())).thenReturn(new Page<>(1, 10));
        PageResult<AdPricingStarVO> result = service.page(1, 10, null, null, null, channel, targetType);
        assertTrue(result.getRecords().isEmpty());
        ArgumentCaptor<LambdaQueryWrapper<AdPricingStar>> captor = ArgumentCaptor.forClass(LambdaQueryWrapper.class);
        verify(pricingMapper).selectPage(any(), captor.capture());
        return captor.getValue().getSqlSegment();
    }

    @Test
    void storeSliceKeepsLegacyRowsWithoutTargetTypeSnapshot() {
        String sql = captureSql(4, 1);
        assertTrue(sql.contains("target_type ="), "门店口径要按 target_type 过滤");
        assertTrue(sql.contains("target_type IS NULL"), "改造前存量记录未写快照，必须归门店而不是消失");
        assertTrue(sql.contains("channel ="), "頻道必须在分页前过滤，避免团购列表混入外卖定价");
    }

    @Test
    void productSliceMatchesExactlyAndNeverTreatsNullAsProduct() {
        String sql = captureSql(4, 2);
        assertTrue(sql.contains("target_type ="));
        assertTrue(sql.contains("channel ="));
        // 商品口径只允许精确匹配：出现 IS NULL 条件即等于把门店/存量记录算成商品
        assertTrue(!sql.contains("IS NULL"), "商品口径不得包含 NULL 兼容分支");
    }

    @Test
    void noSliceParamsKeepLegacyFullListBehaviour() {
        String sql = captureSql(null, null);
        assertTrue(!sql.contains("target_type"), "不传推广对象时不得追加过滤，保持旧消费者口径");
        assertTrue(!sql.contains("channel ="), "不传頻道时不得追加頻道过滤");
    }

    @Test
    void unknownTargetTypeIsRejectedInsteadOfSilentlyReturningEverything() {
        BusinessException error = assertThrows(BusinessException.class, () -> service.page(1, 10, null, null, null, 4, 3));
        assertEquals(422, error.getCode());
    }
}
