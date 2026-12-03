/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service.support;

import com.mftb.admin.common.BusinessException;
import com.mftb.admin.entity.AdAlgorithm;
import com.mftb.admin.mapper.AdAlgorithmMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;

import java.util.Collection;
import java.util.HashSet;
import java.util.List;
import java.util.Objects;
import java.util.Set;

/**
 * 算法库 ↔ 销售定价的生命周期守卫（服务端边界）。
 * <p>
 * 口径（2026-12-03 定版，替换同日早先的"双向阻断"方案）：<b>算法状态只管两件事</b>——
 * <ol>
 *   <li>能不能被<b>新选</b>来配置（新建定价、编辑时换绑）：只允许启用中且未删除的算法；</li>
 *   <li>已停用的定价能不能<b>重新启用</b>：绑定算法若已停用/已删除则阻止，并提示先恢复或换绑。</li>
 * </ol>
 * 算法停用或删除<b>不</b>影响已启用定价的售卖能力，也<b>不</b>级联修改任何定价状态：
 * 一条定价能不能卖，完全由它自己的 {@code status} 决定。
 * <p>
 * 为什么早先的双向阻断要回退：一套算法常跨频道/品牌绑 N 条定价，停用算法就要求先停售全部定价，
 * 等于把"下线一个投放入口"放大成"停掉一批在售商品"，与业务预期不符。真正需要防的是
 * <b>错误绑定</b>（类型不符、品牌不符、指向不存在的算法），那才是"定价启用却选不到算法"的根因。
 * <p>
 * 人气商家(5)、时段推荐(16) 是已解耦的独立定价，不因遗留 algo_id 被强行联动。
 */
@Component
@RequiredArgsConstructor
public class AdSalesLifecycleGuard {

    /** 真实绑定算法库销售定价的算法类型；其余类型没有销售定价链路 */
    public static final int TYPE_STAR = AdStarAlgorithmParams.ALGORITHM_TYPE;
    public static final int TYPE_REVIVE = 3;
    public static final int TYPE_SIGNBOARD = 13;
    public static final int TYPE_TRAFFIC = 15;

    /**
     * 绑定失配原因码（前端按码翻译，后端不返回本地化文本；null 表示绑定正常）。
     * 只描述"绑定本身坏了"，不描述算法停用/删除——那两种状态按定版口径不影响售卖。
     */
    public static final String REASON_BINDING_MISSING = "ALGORITHM_BINDING_MISSING";
    public static final String REASON_TYPE_MISMATCH = "ALGORITHM_TYPE_MISMATCH";
    public static final String REASON_BRAND_MISMATCH = "ALGORITHM_BRAND_MISMATCH";

    private final AdAlgorithmMapper algorithmMapper;

    /** 该算法类型是否有真实绑定的销售定价链路（人气商家/时段推荐返回 false） */
    public static boolean hasBoundPricing(Integer algoType) {
        return algoType != null && (algoType == TYPE_STAR || algoType == TYPE_REVIVE
                || algoType == TYPE_SIGNBOARD || algoType == TYPE_TRAFFIC);
    }

    /**
     * 新建定价 / 编辑时换绑：候选必须是存在、未删除、类型匹配且<b>启用中</b>的算法。
     * <p>下拉里出现的停用算法等于给了一个"选了也配不出可售配置"的选项，服务端要拦住，
     * 不能只靠前端过滤（前端过滤只是 UX）。
     */
    public AdAlgorithm requireSelectableAlgorithm(Long algoId, int expectedAlgoType) {
        AdAlgorithm algorithm = requireExistingBinding(algoId, expectedAlgoType);
        if (isDeleted(algorithm)) {
            throw new BusinessException(422, "關聯算法「" + algorithm.getAlgoName() + "」已刪除，請重新選擇算法");
        }
        if (!Integer.valueOf(1).equals(algorithm.getStatus())) {
            throw new BusinessException(422, "關聯算法「" + algorithm.getAlgoName() + "」已停用，不能用於新配置");
        }
        return algorithm;
    }

    /**
     * 沿用既有绑定（编辑时算法 ID 未变）：只校验"指向的算法还在、类型没串"，
     * <b>不</b>校验算法是否启用——停用/删除算法都不该让一条已存在的定价配不上。
     */
    public AdAlgorithm requireExistingBinding(Long algoId, int expectedAlgoType) {
        if (algoId == null) {
            throw new BusinessException(422, "必須選擇關聯算法");
        }
        // 含逻辑删除视图：删除的算法仍要能读出来，才能区分"已删除"与"从来没存在过"
        AdAlgorithm algorithm = algorithmMapper.selectByIdIncludeDeleted(algoId);
        if (algorithm == null) {
            throw new BusinessException(422, "關聯算法不存在");
        }
        if (!Objects.equals(algorithm.getAlgoType(), expectedAlgoType)) {
            throw new BusinessException(422, "關聯算法類型與當前定價不符，請重新選擇算法");
        }
        return algorithm;
    }

    /**
     * 已停用定价重新启用：绑定算法必须未删除且启用中。
     * <p>这是唯一需要算法状态的售卖侧路径——否则"恢复销售"会静默恢复成一个算法侧已下线的配置。
     */
    public void requireAlgorithmEnabledForReopen(Long algoId, int expectedAlgoType) {
        AdAlgorithm algorithm = requireExistingBinding(algoId, expectedAlgoType);
        if (isDeleted(algorithm) || !Integer.valueOf(1).equals(algorithm.getStatus())) {
            throw new BusinessException(422, "關聯算法「" + algorithm.getAlgoName()
                    + "」已" + (isDeleted(algorithm) ? "刪除" : "停用") + "，請先恢復算法或更換綁定後再啟用定價");
        }
    }

    /** 定价品牌必须与算法品牌一致，否则购买页按「品牌→頻道→算法」级联永远查不到该配置 */
    public void requireBrandMatches(AdAlgorithm algorithm, String pricingBrand) {
        if (algorithm == null || !StringUtils.hasText(pricingBrand) || !StringUtils.hasText(algorithm.getBrand())) {
            return;
        }
        if (!pricingBrand.equals(algorithm.getBrand())) {
            throw new BusinessException(422, "定價品牌與關聯算法品牌不一致，請重新選擇算法或品牌");
        }
    }

    /**
     * 定价列表的绑定失配原因码（只读，不抛错）：让没有算法库权限的销售人员也能看懂
     * "定价显示启用、购买页却选不到"到底卡在哪一步。
     *
     * @return null 表示绑定正常可售；否则为 REASON_* 常量
     */
    public String bindingMismatchReason(Integer expectedAlgoType, Long algoId, String pricingBrand) {
        if (!hasBoundPricing(expectedAlgoType)) {
            return null;
        }
        if (algoId == null) {
            return REASON_BINDING_MISSING;
        }
        AdAlgorithm algorithm = algorithmMapper.selectByIdIncludeDeleted(algoId);
        if (algorithm == null) {
            return REASON_BINDING_MISSING;
        }
        if (!Objects.equals(algorithm.getAlgoType(), expectedAlgoType)) {
            return REASON_TYPE_MISMATCH;
        }
        if (StringUtils.hasText(pricingBrand) && StringUtils.hasText(algorithm.getBrand())
                && !pricingBrand.equals(algorithm.getBrand())) {
            return REASON_BRAND_MISMATCH;
        }
        return null;
    }

    /**
     * 频道候选的绑定有效性：保留"算法存在且类型匹配"的定价行，<b>不</b>按算法状态过滤。
     * <p>类型过滤是本次缺陷的关键补丁——历史上把人氣商家(type5)算法挂进星星定价表，
     * 于是频道候选里多出一个"选了必空"的假頻道。
     *
     * @return 绑定有效的算法 ID 集合
     */
    public Set<Long> validBindingAlgoIds(Collection<Long> algoIds, Integer expectedAlgoType) {
        if (algoIds == null || algoIds.isEmpty()) {
            return Set.of();
        }
        if (expectedAlgoType == null) {
            // 调用方未声明类型时不猜：保留全部候选，由定价表自己的 status 负责过滤
            return new HashSet<>(algoIds);
        }
        Set<Long> distinct = new HashSet<>(algoIds);
        List<AdAlgorithm> algorithms = algorithmMapper.selectByIdsIncludeDeleted(distinct);
        Set<Long> valid = new HashSet<>();
        for (AdAlgorithm algorithm : algorithms) {
            if (Objects.equals(algorithm.getAlgoType(), expectedAlgoType)) {
                valid.add(algorithm.getId());
            }
        }
        return valid;
    }

    private static boolean isDeleted(AdAlgorithm algorithm) {
        return algorithm.getDeleted() != null && algorithm.getDeleted() == 1;
    }
}
