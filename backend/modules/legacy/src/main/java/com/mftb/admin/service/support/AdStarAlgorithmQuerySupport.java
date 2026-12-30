/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service.support;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.dto.AdAlgorithmQuery;
import com.mftb.admin.entity.AdAlgorithm;
import org.springframework.util.StringUtils;

import java.util.Objects;

/**
 * 算法库「业务适用范围 + 推广对象」筛选：只使用固定 JSON 路径与绑定参数，筛选先于分页。
 * <p>版本化协议记录（星星 type1 / 自然流量 type7 / 投流 type15）按 {@code params.targetType} 与
 * {@code params.applicableBusinessTypes} 精确判定；交互式相似推荐 type17 按自身 applicableBusinessTypes；
 * 其余无协议旧记录按历史 channel 兼容，避免误伤存量数据。
 * <p>投流 type15 只在新 UI 写入 {@code schemaVersion/targetType/applicableBusinessTypes} 后才进入
 * 版本化分支；扁平 v4 旧记录继续走 channel 兼容，不强制升级。
 */
public final class AdStarAlgorithmQuerySupport {
    private static final String SAFE_PARAMS = "(CASE WHEN JSON_VALID(params) THEN params ELSE JSON_OBJECT() END)";
    private static final String HAS_SCOPE = "JSON_CONTAINS_PATH(" + SAFE_PARAMS + ", 'one', '$.schemaVersion', '$.targetType')";
    private static final String TARGET = "JSON_UNQUOTE(JSON_EXTRACT(" + SAFE_PARAMS + ", '$.targetType'))";
    private static final String BUSINESSES = "JSON_EXTRACT(" + SAFE_PARAMS + ", '$.applicableBusinessTypes')";
    private static final int LEGACY_GROUP_BUY_CHANNEL = 4;
    private AdStarAlgorithmQuerySupport() { }

    public static void apply(LambdaQueryWrapper<AdAlgorithm> wrapper, AdAlgorithmQuery query) {
        Integer target = query.getTargetType();
        Integer business = query.getBusinessType();
        Integer algoType = query.getAlgoType();
        if (target != null && target != AdStarAlgorithmParams.STORE && target != AdStarAlgorithmParams.PRODUCT) throw invalid();
        if (business != null && business != 1 && business != AdStarAlgorithmParams.GROUP_BUY_BUSINESS) throw invalid();
        if (Objects.equals(target, AdStarAlgorithmParams.PRODUCT)) {
            // 商品维度：仅星星(type1) / 自然流量(type7) / 版本化投流(type15)，且必须显式声明业务线
            //（团购或外卖到家的超市百货）。不声明业务线就查商品会把两条业务线的商品算法混在一起。
            // 商品购买不选门店：storeCode 过滤仍拒绝；商品星星已开放「算法×頻道」定價（团购频道=4），
            // 购买页算法下拉需要 hasPricing+pricingChannel 定位可购配置，与门店侧语义一致（商品定价同样存于 biz_ad_pricing_star）；
            // 投流商品算法的定价位于 biz_ad_pricing_traffic，下一批次接入 target_type=2 切片后同口径适用。
            if (business == null || StringUtils.hasText(query.getStoreCode())) throw invalid();
            if (algoType != null && algoType != AdStarAlgorithmParams.ALGORITHM_TYPE
                    && algoType != AdOrganicAlgorithmParams.ALGORITHM_TYPE
                    && algoType != AdTrafficAlgorithmParams.ALGORITHM_TYPE) throw invalid();
            wrapper.apply(TARGET + " = {0}", "2");
        } else {
            // 门店/未声明维度：只排除「星星/自然流量/投流」的版本化商品记录（targetType=2）。
            // 排除范围必须按类型限定：type17 等协议里根本没有 targetType，用裸 HAS_SCOPE 判定会把它们
            // 一并当成「非门店对象」滤掉，导致场景引用与旧下拉静默变空列表。
            wrapper.and(w -> w.notIn(AdAlgorithm::getAlgoType,
                                    AdStarAlgorithmParams.ALGORITHM_TYPE, AdOrganicAlgorithmParams.ALGORITHM_TYPE,
                                    AdTrafficAlgorithmParams.ALGORITHM_TYPE)
                            .or().apply(HAS_SCOPE + " = 0")
                            .or().apply(TARGET + " = {0}", "1"));
        }
        if (business != null) {
            wrapper.and(w -> {
                w.or(sim -> sim.eq(AdAlgorithm::getAlgoType, AdSimilarAlgorithmParams.ALGORITHM_TYPE)
                        .apply("JSON_CONTAINS(JSON_EXTRACT(" + SAFE_PARAMS + ", '$.applicableBusinessTypes'), {0}) = 1",
                                String.valueOf(business)));
                w.or(versioned -> versioned.in(AdAlgorithm::getAlgoType,
                                AdStarAlgorithmParams.ALGORITHM_TYPE, AdOrganicAlgorithmParams.ALGORITHM_TYPE,
                                AdTrafficAlgorithmParams.ALGORITHM_TYPE)
                        .apply(HAS_SCOPE + " = 1")
                        .apply("JSON_CONTAINS(" + BUSINESSES + ", {0}) = 1", String.valueOf(business)));
                w.or(legacy -> {
                    legacy.and(noScope -> noScope.notIn(AdAlgorithm::getAlgoType,
                                    AdSimilarAlgorithmParams.ALGORITHM_TYPE, AdStarAlgorithmParams.ALGORITHM_TYPE,
                                    AdOrganicAlgorithmParams.ALGORITHM_TYPE, AdTrafficAlgorithmParams.ALGORITHM_TYPE)
                            .or().apply(HAS_SCOPE + " = 0"));
                    if (business == AdStarAlgorithmParams.GROUP_BUY_BUSINESS) legacy.eq(AdAlgorithm::getChannel, LEGACY_GROUP_BUY_CHANNEL);
                    else legacy.and(ch -> ch.ne(AdAlgorithm::getChannel, LEGACY_GROUP_BUY_CHANNEL).or().isNull(AdAlgorithm::getChannel));
                });
            });
        }
        Integer scene = query.getScene();
        if (scene != null) {
            if (!Objects.equals(algoType, AdSimilarAlgorithmParams.ALGORITHM_TYPE) || scene < 1 || scene > 6) throw invalid();
            // 场景过滤必须进入分页前 SQL；缺省 supportedScenes 的存量 type17 按场景 1 兼容。
            String scenes = "COALESCE(JSON_EXTRACT(" + SAFE_PARAMS + ", '$.supportedScenes'), JSON_ARRAY(1))";
            wrapper.apply("JSON_CONTAINS(" + scenes + ", {0}) = 1", String.valueOf(scene));
        }
        if (query.getUpdatedFrom() != null && query.getUpdatedTo() != null && query.getUpdatedFrom().isAfter(query.getUpdatedTo())) throw invalid();
        if (StringUtils.hasText(query.getCode())) wrapper.like(AdAlgorithm::getAlgoCode, query.getCode().trim());
        if (StringUtils.hasText(query.getName())) wrapper.like(AdAlgorithm::getAlgoName, query.getName().trim());
        if (StringUtils.hasText(query.getUpdatedBy())) wrapper.like(AdAlgorithm::getUpdatedBy, query.getUpdatedBy().trim());
        if (query.getUpdatedFrom() != null) wrapper.ge(AdAlgorithm::getUpdatedAt, query.getUpdatedFrom());
        if (query.getUpdatedTo() != null) wrapper.le(AdAlgorithm::getUpdatedAt, query.getUpdatedTo());
    }

    private static BusinessException invalid() { return new BusinessException(422, "算法查詢的業務範圍或推廣對象無效"); }
}
