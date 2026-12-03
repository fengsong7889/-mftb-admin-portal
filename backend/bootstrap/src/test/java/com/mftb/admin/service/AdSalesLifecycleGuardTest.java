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
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.entity.AdAlgorithm;
import com.mftb.admin.mapper.AdAlgorithmMapper;
import com.mftb.admin.service.support.AdSalesLifecycleGuard;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/**
 * 算法库 ↔ 销售定价生命周期守卫的口径（2026-12-03 定版）。
 *
 * <p>算法状态只管两件事：能不能被<b>新选</b>来配置、已停用的定价能不能<b>重新启用</b>；
 * 不管"已启用的定价能不能继续卖"。因此本测试同时钉住"该拦的拦住"和"不该拦的别拦"：
 * <ol>
 *   <li>新选/换绑停用或已删除的算法 → 拒绝；</li>
 *   <li>沿用既有绑定保存 → 算法停用/删除都不得拦住；</li>
 *   <li>已停用定价恢复启用 → 算法停用/删除时拒绝，并提示先恢复或换绑；</li>
 *   <li>算法停用/已删除不再是列表的不可售原因，只有"绑定坏了"才是；</li>
 *   <li>人气商家(5)、时段推荐(16) 是独立定价，不被强行联动。</li>
 * </ol>
 */
class AdSalesLifecycleGuardTest {

    // LambdaQueryWrapper 依赖 MyBatis-Plus 的实体 lambda 缓存；单测无 Spring 容器，需手动初始化表信息。
    static {
        TableInfoHelper.initTableInfo(new MapperBuilderAssistant(new MybatisConfiguration(), ""), AdAlgorithm.class);
    }

    private final AdAlgorithmMapper algorithmMapper = mock(AdAlgorithmMapper.class);
    private final AdSalesLifecycleGuard guard = new AdSalesLifecycleGuard(algorithmMapper);

    private static AdAlgorithm algorithm(Long id, int algoType, Integer status, Integer deleted, String brand) {
        AdAlgorithm entity = new AdAlgorithm();
        entity.setId(id);
        entity.setAlgoType(algoType);
        entity.setStatus(status);
        entity.setDeleted(deleted);
        entity.setBrand(brand);
        entity.setAlgoName("測試算法");
        return entity;
    }

    private void stubSingle(AdAlgorithm entity) {
        when(algorithmMapper.selectByIdIncludeDeleted(anyLong())).thenReturn(entity);
    }

    /* ==================== 新选 / 换绑 ==================== */

    @Test
    @DisplayName("新选/换绑只接受启用中且未删除的算法")
    void selectableRejectsDisabledAndDeleted() {
        stubSingle(algorithm(41L, AdSalesLifecycleGuard.TYPE_STAR, 2, 0, "flashBee"));
        BusinessException disabled = assertThrows(BusinessException.class,
                () -> guard.requireSelectableAlgorithm(41L, AdSalesLifecycleGuard.TYPE_STAR));
        assertTrue(disabled.getMessage().contains("已停用"), disabled.getMessage());

        stubSingle(algorithm(41L, AdSalesLifecycleGuard.TYPE_STAR, 1, 1, "flashBee"));
        BusinessException deleted = assertThrows(BusinessException.class,
                () -> guard.requireSelectableAlgorithm(41L, AdSalesLifecycleGuard.TYPE_STAR));
        assertTrue(deleted.getMessage().contains("已刪除"), deleted.getMessage());

        stubSingle(algorithm(41L, AdSalesLifecycleGuard.TYPE_STAR, 1, 0, "flashBee"));
        assertEquals(41L, guard.requireSelectableAlgorithm(41L, AdSalesLifecycleGuard.TYPE_STAR).getId());
    }

    @Test
    @DisplayName("算法类型不符一律拒绝：星星定价不能挂人氣商家算法（假頻道的根因）")
    void wrongAlgorithmTypeAlwaysRejected() {
        stubSingle(algorithm(13L, 5, 1, 0, "flashBee"));

        assertThrows(BusinessException.class,
                () -> guard.requireSelectableAlgorithm(13L, AdSalesLifecycleGuard.TYPE_STAR));
        assertThrows(BusinessException.class,
                () -> guard.requireExistingBinding(13L, AdSalesLifecycleGuard.TYPE_STAR));
    }

    /* ==================== 沿用既有绑定：不得拦住保存 ==================== */

    @Test
    @DisplayName("沿用既有绑定时算法停用/已删除都不拦保存（算法状态不影响已启用定价售卖）")
    void existingBindingIgnoresAlgorithmStatus() {
        stubSingle(algorithm(41L, AdSalesLifecycleGuard.TYPE_STAR, 2, 0, "flashBee"));
        assertEquals(41L, guard.requireExistingBinding(41L, AdSalesLifecycleGuard.TYPE_STAR).getId());

        stubSingle(algorithm(41L, AdSalesLifecycleGuard.TYPE_STAR, 1, 1, "flashBee"));
        assertEquals(41L, guard.requireExistingBinding(41L, AdSalesLifecycleGuard.TYPE_STAR).getId());
    }

    @Test
    @DisplayName("绑定指向从未存在的算法仍拒绝，不留下静默失效的配置")
    void missingAlgorithmStillRejected() {
        stubSingle(null);
        BusinessException error = assertThrows(BusinessException.class,
                () -> guard.requireExistingBinding(999L, AdSalesLifecycleGuard.TYPE_STAR));
        assertTrue(error.getMessage().contains("不存在"), error.getMessage());
    }

    /* ==================== 已停用定价重新启用 ==================== */

    @Test
    @DisplayName("恢复启用定价时算法已停用/已删除则拒绝，并提示先恢复算法或更换绑定")
    void reopenRequiresEnabledAlgorithm() {
        stubSingle(algorithm(41L, AdSalesLifecycleGuard.TYPE_STAR, 2, 0, "flashBee"));
        BusinessException disabled = assertThrows(BusinessException.class,
                () -> guard.requireAlgorithmEnabledForReopen(41L, AdSalesLifecycleGuard.TYPE_STAR));
        assertTrue(disabled.getMessage().contains("已停用"), disabled.getMessage());
        assertTrue(disabled.getMessage().contains("更換綁定"), disabled.getMessage());

        stubSingle(algorithm(41L, AdSalesLifecycleGuard.TYPE_STAR, 1, 1, "flashBee"));
        BusinessException deleted = assertThrows(BusinessException.class,
                () -> guard.requireAlgorithmEnabledForReopen(41L, AdSalesLifecycleGuard.TYPE_STAR));
        assertTrue(deleted.getMessage().contains("已刪除"), deleted.getMessage());

        stubSingle(algorithm(41L, AdSalesLifecycleGuard.TYPE_STAR, 1, 0, "flashBee"));
        guard.requireAlgorithmEnabledForReopen(41L, AdSalesLifecycleGuard.TYPE_STAR);
    }

    /* ==================== 列表失配原因码 ==================== */

    @Test
    @DisplayName("算法停用/已删除不再是不可售原因，只有绑定坏了才报")
    void bindingReasonIgnoresAlgorithmStatus() {
        stubSingle(algorithm(41L, AdSalesLifecycleGuard.TYPE_STAR, 2, 0, "flashBee"));
        assertNull(guard.bindingMismatchReason(AdSalesLifecycleGuard.TYPE_STAR, 41L, "flashBee"));

        stubSingle(algorithm(41L, AdSalesLifecycleGuard.TYPE_STAR, 1, 1, "flashBee"));
        assertNull(guard.bindingMismatchReason(AdSalesLifecycleGuard.TYPE_STAR, 41L, "flashBee"));

        stubSingle(algorithm(41L, 5, 1, 0, "flashBee"));
        assertEquals(AdSalesLifecycleGuard.REASON_TYPE_MISMATCH,
                guard.bindingMismatchReason(AdSalesLifecycleGuard.TYPE_STAR, 41L, "flashBee"));

        stubSingle(algorithm(41L, AdSalesLifecycleGuard.TYPE_STAR, 1, 0, "mFood"));
        assertEquals(AdSalesLifecycleGuard.REASON_BRAND_MISMATCH,
                guard.bindingMismatchReason(AdSalesLifecycleGuard.TYPE_STAR, 41L, "flashBee"));

        stubSingle(null);
        assertEquals(AdSalesLifecycleGuard.REASON_BINDING_MISSING,
                guard.bindingMismatchReason(AdSalesLifecycleGuard.TYPE_STAR, 41L, "flashBee"));
        assertEquals(AdSalesLifecycleGuard.REASON_BINDING_MISSING,
                guard.bindingMismatchReason(AdSalesLifecycleGuard.TYPE_STAR, null, "flashBee"));
    }

    @Test
    @DisplayName("已解耦的独立定价类型不被联动：人气商家/时段推荐没有算法绑定链路")
    void decoupledPricingTypesAreNotLinked() {
        assertTrue(AdSalesLifecycleGuard.hasBoundPricing(AdSalesLifecycleGuard.TYPE_STAR));
        assertTrue(AdSalesLifecycleGuard.hasBoundPricing(AdSalesLifecycleGuard.TYPE_REVIVE));
        assertTrue(AdSalesLifecycleGuard.hasBoundPricing(AdSalesLifecycleGuard.TYPE_SIGNBOARD));
        assertTrue(AdSalesLifecycleGuard.hasBoundPricing(AdSalesLifecycleGuard.TYPE_TRAFFIC));
        assertTrue(!AdSalesLifecycleGuard.hasBoundPricing(5));
        assertTrue(!AdSalesLifecycleGuard.hasBoundPricing(16));

        // 遗留 algo_id 指向已停用算法时，人气商家/时段推荐列表仍按可售处理
        stubSingle(algorithm(13L, 5, 2, 0, "flashBee"));
        assertNull(guard.bindingMismatchReason(5, 13L, "flashBee"));
    }

    /* ==================== 频道候选 ==================== */

    @Test
    @DisplayName("频道候选只按类型有效性过滤：算法停用/已删除的在卖频道不得被抽掉")
    void channelCandidatesIgnoreAlgorithmStatus() {
        List<AdAlgorithm> rows = List.of(
                algorithm(41L, AdSalesLifecycleGuard.TYPE_STAR, 2, 0, "flashBee"),   // 停用但仍在卖
                algorithm(108L, AdSalesLifecycleGuard.TYPE_STAR, 1, 1, "flashBee"),  // 已删除但仍在卖
                algorithm(13L, 5, 1, 0, "flashBee"));                               // 挂错类型 → 假頻道
        when(algorithmMapper.selectByIdsIncludeDeleted(any())).thenReturn(rows);

        Set<Long> valid = guard.validBindingAlgoIds(Set.of(41L, 108L, 13L), AdSalesLifecycleGuard.TYPE_STAR);

        assertEquals(Set.of(41L, 108L), valid);
    }

    @Test
    @DisplayName("调用方未声明算法类型时不猜：保留全部候选，由定价表自己的 status 负责过滤")
    void channelCandidatesKeepAllWhenTypeUnspecified() {
        assertEquals(Set.of(1L, 2L), guard.validBindingAlgoIds(Set.of(1L, 2L), null));
        assertEquals(Set.of(), guard.validBindingAlgoIds(List.of(), AdSalesLifecycleGuard.TYPE_STAR));
    }
}
