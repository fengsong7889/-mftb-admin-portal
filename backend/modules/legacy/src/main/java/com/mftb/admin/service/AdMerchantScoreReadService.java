/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.dto.AdAlgorithmQuery;
import com.mftb.admin.dto.AdAlgorithmVO;
import com.mftb.admin.dto.PageResult;
import com.mftb.admin.entity.AdWaterfall;
import com.mftb.admin.entity.BizMerchantGroup;
import com.mftb.admin.entity.BizStore;
import com.mftb.admin.entity.GroupbuyDistrict;
import com.mftb.admin.entity.GroupbuyProduct;
import com.mftb.admin.entity.GroupbuyProductStore;
import com.mftb.admin.entity.GroupbuyStoreCategory;
import com.mftb.admin.mapper.AdWaterfallMapper;
import com.mftb.admin.mapper.BizMerchantGroupMapper;
import com.mftb.admin.mapper.BizStoreMapper;
import com.mftb.admin.mapper.GroupbuyDistrictMapper;
import com.mftb.admin.mapper.GroupbuyProductMapper;
import com.mftb.admin.mapper.GroupbuyProductStoreMapper;
import com.mftb.admin.mapper.GroupbuyStoreCategoryMapper;
import com.mftb.admin.security.StoreScopeGuard;
import com.mftb.admin.service.support.AdOrganicAlgorithmParams;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;

/** 团购权重榜的最小只读投影：不返回商品成本、策略坑位或完整算法参数。 */
@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class AdMerchantScoreReadService {
    private static final String GROUP_BUY_STORE_CHANNEL = "3";
    private static final int ENABLED = 1;
    private static final int DISABLED = 2;
    private static final int MAX_PAGE = 100;
    private static final Set<String> BRANDS = Set.of("flashBee", "mFood");

    private final StoreScopeGuard scopeGuard;
    private final AdAlgorithmService algorithmService;
    private final AdWaterfallMapper waterfallMapper;
    private final BizStoreMapper storeMapper;
    private final BizMerchantGroupMapper groupMapper;
    private final GroupbuyDistrictMapper districtMapper;
    private final GroupbuyStoreCategoryMapper storeCategoryMapper;
    private final GroupbuyProductMapper productMapper;
    private final GroupbuyProductStoreMapper bindingMapper;

    public record Rule(String id, String name, int status) { }
    public record Algorithm(String code, String name, String brand, Integer revision, LocalDateTime updatedAt,
                            List<Rule> rules) { }
    public record Waterfall(String code, String name, String brand, String algorithmCode, Integer status) { }
    public record StoreRef(String code, String name, String groupCode, String groupName, Integer region,
                           Long districtId, String districtName, Integer businessStatus) { }
    public record ScoreObject(String code, String name, String category, List<StoreRef> stores,
                              Integer listed, LocalDateTime updatedAt) { }

    public PageResult<Algorithm> algorithms(String brand, int target, long page, long size) {
        List<Long> scope = scope(brand, target, page, size);
        if (!hasBrandScope(brand, scope)) return empty();
        AdAlgorithmQuery query = new AdAlgorithmQuery();
        query.setAlgoType(AdOrganicAlgorithmParams.ALGORITHM_TYPE);
        query.setBusinessType(AdOrganicAlgorithmParams.GROUP_BUY_BUSINESS);
        query.setTargetType(target);
        query.setBrand(brand);
        query.setStatus(ENABLED);
        query.setPage(page);
        query.setSize(size);
        PageResult<AdAlgorithmVO> result = algorithmService.query(query);
        return new PageResult<>(result.getRecords().stream().map(value -> toAlgorithm(value, target)).toList(), result.getTotal());
    }

    public PageResult<Waterfall> waterfalls(String brand, int target, long page, long size) {
        List<Long> scope = scope(brand, target, page, size);
        if (!hasBrandScope(brand, scope)) return empty();
        LambdaQueryWrapper<AdWaterfall> query = new LambdaQueryWrapper<AdWaterfall>()
                .select(AdWaterfall::getStrategyCode, AdWaterfall::getStrategyName, AdWaterfall::getBrand,
                        AdWaterfall::getNaturalAlgoId, AdWaterfall::getStatus)
                .eq(AdWaterfall::getBrand, brand)
                .eq(AdWaterfall::getBusinessType, AdOrganicAlgorithmParams.GROUP_BUY_BUSINESS)
                .eq(AdWaterfall::getContentType, target)
                .orderByAsc(AdWaterfall::getId);
        Page<AdWaterfall> result = waterfallMapper.selectPage(new Page<>(page, size), query);
        return new PageResult<>(result.getRecords().stream().map(row -> new Waterfall(row.getStrategyCode(),
                row.getStrategyName(), row.getBrand(), row.getNaturalAlgoId(), row.getStatus())).toList(), result.getTotal());
    }

    public PageResult<ScoreObject> objects(String brand, int target, long page, long size) {
        List<Long> scope = scope(brand, target, page, size);
        if (scope != null && scope.isEmpty()) return empty();
        if (target == AdOrganicAlgorithmParams.STORE) {
            Page<BizStore> result = storeMapper.selectPage(new Page<>(page, size), storesInScope(brand, scope)
                    .select(BizStore::getId, BizStore::getStoreCode, BizStore::getStoreName, BizStore::getGroupId,
                            BizStore::getRegion, BizStore::getCustomDistrictId, BizStore::getBusinessStatus,
                            BizStore::getGroupbuyCategoryId, BizStore::getUpdatedAt)
                    .orderByAsc(BizStore::getId));
            Map<Long, StoreRef> refs = toStoreRefs(result.getRecords());
            Set<Long> categoryIds = result.getRecords().stream().map(BizStore::getGroupbuyCategoryId)
                    .filter(Objects::nonNull).collect(Collectors.toSet());
            Map<Long, String> categories = new HashMap<>();
            if (!categoryIds.isEmpty()) storeCategoryMapper.selectBatchIds(categoryIds)
                    .forEach(category -> categories.put(category.getId(), storeCategoryName(category)));
            return new PageResult<>(result.getRecords().stream().map(store -> new ScoreObject(store.getStoreCode(),
                    store.getStoreName(), categories.get(store.getGroupbuyCategoryId()), List.of(refs.get(store.getId())),
                    null, store.getUpdatedAt())).toList(), result.getTotal());
        }
        Page<GroupbuyProduct> result = productMapper.selectScorePage(new Page<>(page, size), brand, scope);
        List<GroupbuyProduct> records = result.getRecords();
        if (records.isEmpty()) return new PageResult<>(List.of(), result.getTotal());
        List<GroupbuyProductStore> binds = bindingMapper.selectList(new LambdaQueryWrapper<GroupbuyProductStore>()
                .in(GroupbuyProductStore::getProductId, records.stream().map(GroupbuyProduct::getId).toList())
                .in(scope != null, GroupbuyProductStore::getStoreId, scope)
                .orderByAsc(GroupbuyProductStore::getStoreId));
        Map<Long, StoreRef> refs = binds.isEmpty() ? Map.of() : toStoreRefs(storeMapper.selectList(storesInScope(brand, scope)
                .select(BizStore::getId, BizStore::getStoreCode, BizStore::getStoreName, BizStore::getGroupId,
                        BizStore::getRegion, BizStore::getCustomDistrictId, BizStore::getBusinessStatus)
                .in(BizStore::getId, binds.stream().map(GroupbuyProductStore::getStoreId).distinct().toList())));
        Map<Long, List<StoreRef>> byProduct = new HashMap<>();
        for (GroupbuyProductStore bind : binds) {
            StoreRef ref = refs.get(bind.getStoreId());
            if (ref != null) byProduct.computeIfAbsent(bind.getProductId(), ignored -> new ArrayList<>()).add(ref);
        }
        // 取数期间若绑定被改动，不能把已失去授权依据的商品或不完整总数返回给客户端。
        if (records.stream().anyMatch(product -> !byProduct.containsKey(product.getId()))) {
            throw new BusinessException(409, "核銷門店已變更，請重新載入");
        }
        return new PageResult<>(records.stream().map(product -> new ScoreObject(product.getProductCode(),
                product.getProductName(), product.getCategoryName(), byProduct.get(product.getId()), product.getEnabled(),
                product.getUpdatedAt())).toList(), result.getTotal());
    }

    private static Algorithm toAlgorithm(AdAlgorithmVO value, int target) {
        Integer revision = null;
        List<Rule> rules = new ArrayList<>();
        try {
            Map<String, Object> params = AdOrganicAlgorithmParams.read(value.getParams());
            AdOrganicAlgorithmParams.Metadata metadata = AdOrganicAlgorithmParams.metadata(params);
            if (metadata.versioned() && metadata.targetType() == target
                    && List.of(AdOrganicAlgorithmParams.GROUP_BUY_BUSINESS).equals(params.get("applicableBusinessTypes"))) {
                revision = metadata.revision();
                if (params.get("scoring") instanceof Map<?, ?> scoring && scoring.get("rules") instanceof List<?> saved) {
                    for (Object rule : saved) {
                        if (rule instanceof Map<?, ?> row && row.get("id") instanceof String id
                                && row.get("name") instanceof String name && row.get("status") instanceof Integer status
                                && (status == ENABLED || status == DISABLED)) {
                            rules.add(new Rule(id, name, status));
                        }
                    }
                }
            }
        } catch (BusinessException invalid) {
            // 旧损坏配置仍可辨认为真实算法，但没有可供展示计分的已保存规则。
        }
        return new Algorithm(value.getAlgoCode(), value.getAlgoName(), value.getBrand(), revision, value.getUpdatedAt(), rules);
    }

    private List<Long> scope(String brand, int target, long page, long size) {
        if (brand == null || !BRANDS.contains(brand) || (target != AdOrganicAlgorithmParams.STORE && target != AdOrganicAlgorithmParams.PRODUCT)
                || page < 1 || page > MAX_PAGE || size < 1 || size != PageResult.normalizeSize(size)) {
            throw new BusinessException(422, "無效的團購品牌、計分對象或分頁條件");
        }
        return scopeGuard.allowedStoreIds();
    }

    private boolean hasBrandScope(String brand, List<Long> scope) {
        return scope == null || (!scope.isEmpty() && storeMapper.exists(storesInScope(brand, scope)));
    }

    private static LambdaQueryWrapper<BizStore> storesInScope(String brand, List<Long> scope) {
        return new LambdaQueryWrapper<BizStore>()
                .apply("FIND_IN_SET({0}, brand) > 0", brand)
                .apply("FIND_IN_SET({0}, biz_channel) > 0", GROUP_BUY_STORE_CHANNEL)
                .in(scope != null, BizStore::getId, scope);
    }

    private Map<Long, StoreRef> toStoreRefs(List<BizStore> stores) {
        Set<Long> groupIds = stores.stream().map(BizStore::getGroupId).filter(Objects::nonNull).collect(Collectors.toSet());
        Set<Long> districtIds = stores.stream().map(BizStore::getCustomDistrictId).filter(Objects::nonNull).collect(Collectors.toSet());
        Map<Long, BizMerchantGroup> groups = groupIds.isEmpty() ? Map.of() : groupMapper.selectBatchIds(groupIds).stream()
                .collect(Collectors.toMap(BizMerchantGroup::getId, Function.identity()));
        Map<Long, String> districts = new HashMap<>();
        if (!districtIds.isEmpty()) {
            districtMapper.selectBatchIds(districtIds).forEach(district -> districts.put(district.getId(), districtName(district)));
        }
        Map<Long, StoreRef> refs = new HashMap<>();
        for (BizStore store : stores) {
            BizMerchantGroup group = store.getGroupId() == null ? null : groups.get(store.getGroupId());
            String district = districts.get(store.getCustomDistrictId());
            refs.put(store.getId(), new StoreRef(store.getStoreCode(), store.getStoreName(),
                    group == null ? null : group.getGroupCode(), group == null ? null : group.getGroupName(), store.getRegion(),
                    district == null ? null : store.getCustomDistrictId(), district, store.getBusinessStatus()));
        }
        return refs;
    }

    private static String districtName(GroupbuyDistrict district) {
        return district.getNameZh() == null || district.getNameZh().isBlank() ? district.getNameEn() : district.getNameZh();
    }

    private static String storeCategoryName(GroupbuyStoreCategory category) {
        return category.getNameZh() == null || category.getNameZh().isBlank() ? category.getNameEn() : category.getNameZh();
    }

    private static <T> PageResult<T> empty() { return new PageResult<>(List.of(), 0L); }
}
