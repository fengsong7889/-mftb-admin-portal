/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service.impl;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.entity.BizStore;
import com.mftb.admin.entity.GroupbuyCategory;
import com.mftb.admin.entity.GroupbuyProduct;
import com.mftb.admin.entity.GroupbuyProductStore;
import com.mftb.admin.mapper.BizStoreMapper;
import com.mftb.admin.mapper.GroupbuyCategoryMapper;
import com.mftb.admin.mapper.GroupbuyProductMapper;
import com.mftb.admin.mapper.GroupbuyProductStoreMapper;
import com.mftb.admin.service.GroupbuyRecommendationCatalogService;
import com.mftb.admin.service.support.GroupbuyCategorySupport;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.time.LocalDate;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;

/** 团购同品类商品候选筛选实现。 */
@Service
@RequiredArgsConstructor
public class GroupbuyRecommendationCatalogServiceImpl implements GroupbuyRecommendationCatalogService {
    private static final String CHANNEL_GROUP_BUY = "groupBuy";
    private static final Map<String, Integer> CATEGORY_LEVELS = Map.of(
            "primary", 1, "secondary", 2, "tertiary", 3);

    private final GroupbuyProductMapper productMapper;
    private final GroupbuyCategoryMapper categoryMapper;
    private final GroupbuyProductStoreMapper storeBindMapper;
    private final BizStoreMapper storeMapper;

    @Override
    public List<GroupbuyProduct> sameCategoryProducts(String brand, String anchorProductCode,
                                                       String categoryMatchLevel, List<String> regionAreas,
                                                       LocalDate businessDate) {
        if (!StringUtils.hasText(brand) || !StringUtils.hasText(anchorProductCode)
                || !CATEGORY_LEVELS.containsKey(categoryMatchLevel) || businessDate == null
                || regionAreas == null || regionAreas.isEmpty()
                || regionAreas.stream().anyMatch(area -> !"macau".equals(area) && !"taipa".equals(area))) {
            throw new BusinessException(422, "團購同品類推薦參數無效");
        }
        Set<String> areas = new HashSet<>(regionAreas);
        GroupbuyProduct anchor = productMapper.selectOne(new LambdaQueryWrapper<GroupbuyProduct>()
                .eq(GroupbuyProduct::getChannel, CHANNEL_GROUP_BUY)
                .eq(GroupbuyProduct::getProductCode, anchorProductCode.trim())
                .apply("FIND_IN_SET({0}, brand)", brand.trim())
                .last("LIMIT 1"));
        if (anchor == null) throw new BusinessException(422, "錨點商品不存在或品牌不匹配");
        if (!StringUtils.hasText(anchor.getCategoryCode())) return List.of();

        List<GroupbuyCategory> activeCategories = categoryMapper.selectList(
                new LambdaQueryWrapper<GroupbuyCategory>().eq(GroupbuyCategory::getStatus, 1));
        String rootCode = GroupbuyCategorySupport.resolveCategoryAtLevel(activeCategories,
                anchor.getCategoryCode(), CATEGORY_LEVELS.get(categoryMatchLevel));
        List<String> categoryCodes = GroupbuyCategorySupport.expandSubtree(activeCategories, rootCode);
        List<GroupbuyProduct> candidates = productMapper.selectList(new LambdaQueryWrapper<GroupbuyProduct>()
                .eq(GroupbuyProduct::getChannel, CHANNEL_GROUP_BUY)
                .apply("FIND_IN_SET({0}, brand)", brand.trim())
                .in(GroupbuyProduct::getCategoryCode, categoryCodes)
                .ne(GroupbuyProduct::getProductCode, anchorProductCode.trim())
                .eq(GroupbuyProduct::getEnabled, 1)
                .eq(GroupbuyProduct::getSaleStatus, "on")
                .orderByAsc(GroupbuyProduct::getId));
        List<GroupbuyProduct> sellable = candidates.stream()
                .filter(product -> !Objects.equals(product.getProductCode(), anchorProductCode.trim()))
                .filter(product -> categoryCodes.contains(product.getCategoryCode()))
                .filter(product -> Objects.equals(product.getEnabled(), 1))
                .filter(product -> "on".equals(product.getSaleStatus()))
                .filter(product -> product.getUserSellable() == null || product.getUserSellable() == 1)
                .filter(product -> product.getStock() == null || product.getStock() > 0)
                .filter(product -> product.getSaleStartDate() == null || !businessDate.isBefore(product.getSaleStartDate()))
                .filter(product -> product.getSaleEndDate() == null || !businessDate.isAfter(product.getSaleEndDate()))
                .toList();
        if (sellable.isEmpty()) return List.of();

        List<Long> productIds = sellable.stream().map(GroupbuyProduct::getId).filter(Objects::nonNull).toList();
        List<GroupbuyProductStore> binds = storeBindMapper.selectList(
                new LambdaQueryWrapper<GroupbuyProductStore>().in(GroupbuyProductStore::getProductId, productIds));
        if (binds.isEmpty()) return List.of();
        Set<Long> storeIds = binds.stream().map(GroupbuyProductStore::getStoreId).filter(Objects::nonNull)
                .collect(Collectors.toSet());
        Map<Long, BizStore> storeById = storeMapper.selectBatchIds(storeIds).stream()
                .collect(Collectors.toMap(BizStore::getId, Function.identity(), (a, b) -> a));
        Set<Long> eligibleStoreIds = storeById.values().stream()
                .filter(store -> Objects.equals(store.getStoreStatus(), 1))
                .filter(store -> Objects.equals(store.getBusinessStatus(), 1))
                .filter(store -> regionMatches(store.getRegion(), areas))
                .map(BizStore::getId).collect(Collectors.toSet());
        Set<Long> eligibleProductIds = binds.stream()
                .filter(bind -> eligibleStoreIds.contains(bind.getStoreId()))
                .map(GroupbuyProductStore::getProductId)
                .collect(Collectors.toSet());
        return sellable.stream().filter(product -> eligibleProductIds.contains(product.getId())).toList();
    }

    private static boolean regionMatches(Integer region, Set<String> areas) {
        if (region == null) return false;
        boolean macau = region >= 1 && region <= 5;
        boolean taipa = region >= 6 && region <= 11;
        return (macau && areas.contains("macau")) || (taipa && areas.contains("taipa"));
    }
}
