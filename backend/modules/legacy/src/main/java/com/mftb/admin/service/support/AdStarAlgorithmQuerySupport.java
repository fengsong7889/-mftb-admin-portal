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
            // 商品维度必须显式声明业务线；type17 团购商品与超市百货商品（团购式）可进入，美食外卖仅门店不参与商品查询。
            if (business == null || StringUtils.hasText(query.getStoreCode())) throw invalid();
            if (Objects.equals(algoType, AdSimilarAlgorithmParams.ALGORITHM_TYPE)) {
                boolean supermarketProduct = business == AdSimilarAlgorithmParams.DELIVERY_BUSINESS
                        && "supermarket".equals(query.getBizChannel());
                if (business != AdSimilarAlgorithmParams.GROUP_BUY_BUSINESS && !supermarketProduct) throw invalid();
                wrapper.apply("JSON_EXTRACT(" + SAFE_PARAMS +", '$.schemaVersion') = 2")
                        .apply("JSON_CONTAINS(JSON_EXTRACT(" + SAFE_PARAMS +", '$.businessConfigs.*.targetType'), {0}) = 1", "2");
            } else {
                if (algoType != null && algoType != AdStarAlgorithmParams.ALGORITHM_TYPE
                        && algoType != AdOrganicAlgorithmParams.ALGORITHM_TYPE
                        && algoType != AdTrafficAlgorithmParams.ALGORITHM_TYPE) throw invalid();
                wrapper.apply(TARGET + " = {0}", "2");
            }
        } else {
            // 门店/未声明维度：排除商品目标。type17 v2 按业务配置块判断，不能因根级没有 targetType 而漏过商品-only 算法。
            wrapper.and(w -> w.notIn(AdAlgorithm::getAlgoType,
                                    AdStarAlgorithmParams.ALGORITHM_TYPE, AdOrganicAlgorithmParams.ALGORITHM_TYPE,
                                    AdTrafficAlgorithmParams.ALGORITHM_TYPE)
                            .or().apply(HAS_SCOPE + " = 0")
                            .or().apply(TARGET + " = {0}", "1")
                            .or().and(sim -> sim.eq(AdAlgorithm::getAlgoType, AdSimilarAlgorithmParams.ALGORITHM_TYPE)
                                    .apply("((JSON_EXTRACT(" + SAFE_PARAMS + ", '$.schemaVersion') = 1 AND " + TARGET + " = '1')"
                                            + " OR (JSON_EXTRACT(" + SAFE_PARAMS + ", '$.schemaVersion') = 2 AND "
                                            + "JSON_CONTAINS(JSON_EXTRACT(" + SAFE_PARAMS + ", '$.businessConfigs.*.targetType'), {0}) = 1))", "1")));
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
        String bizChannel = query.getBizChannel();
        if (StringUtils.hasText(bizChannel)) {
            if (!Objects.equals(algoType, AdSimilarAlgorithmParams.ALGORITHM_TYPE)
                    || !Objects.equals(business, AdSimilarAlgorithmParams.DELIVERY_BUSINESS)
                    || !("food".equals(bizChannel) || "supermarket".equals(bizChannel))) throw invalid();
            // 存量 v1 没有子频道字段，按美食外卖兼容；v2 必须精确匹配 businessConfigs.1.bizChannel。
            String channel = "COALESCE(JSON_UNQUOTE(JSON_EXTRACT(" + SAFE_PARAMS
                    + ", '$.\"businessConfigs\".\"1\".\"bizChannel\"')), 'food')";
            wrapper.apply(channel + " = {0}", bizChannel);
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
