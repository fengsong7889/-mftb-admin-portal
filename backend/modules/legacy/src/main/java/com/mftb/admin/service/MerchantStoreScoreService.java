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
import com.mftb.admin.dto.OrganicScoreConfigVO;
import com.mftb.admin.dto.OrganicScoreRuleVO;
import com.mftb.admin.dto.PageResult;
import com.mftb.admin.entity.BizMerchantGroup;
import com.mftb.admin.entity.BizStore;
import com.mftb.admin.mapper.BizMerchantGroupMapper;
import com.mftb.admin.mapper.BizStoreMapper;
import com.mftb.admin.security.MerchantDataScope;
import com.mftb.admin.security.StoreScopeGuard;
import com.mftb.admin.service.support.AdOrganicAlgorithmParams;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * 商家端门店权重分数据源：外卖到家读取全局计分项，团购到店读取门店自然算法的独立计分项。
 * 只返回授权范围内的最小门店字段，不返回联系人、证照、成本等无关经营资料。
 */
@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class MerchantStoreScoreService {

    private static final int DELIVERY = 1;
    private static final int GROUP_BUY = 2;
    private static final int ENABLED = 1;
    private static final int PAGE_SIZE = 200;
    private static final int MAX_PAGES = 100;
    private static final Set<String> BRANDS = Set.of("flashBee", "mFood");

    private final StoreScopeGuard scopeGuard;
    private final BizStoreMapper storeMapper;
    private final BizMerchantGroupMapper groupMapper;
    private final OrganicScoreService organicScoreService;
    private final AdAlgorithmService algorithmService;

    public record Dimension(int dimension, int weight, int sortOrder) { }
    public record Rule(String id, String name, int dimension, int mode, int status,
                       Integer score, String description, int builtin) { }
    public record Config(List<Dimension> dimensions, List<Rule> rules) { }
    public record Algorithm(String code, String name, String brand, Integer revision,
                            LocalDateTime updatedAt, Map<String, Object> scoring) { }
    public record Store(long id, long groupId, String groupCode, String groupName,
                        String storeCode, String storeName, String brand, Integer region,
                        Integer businessStatus, Integer mainPeriod) { }
    public record Source(int businessType, String brand, String storeCode, boolean businessEnabled,
                         String message, Config config, Algorithm algorithm, List<Store> stores) { }

    public Source source(Integer businessType, String brand, String storeCode) {
        if (businessType == null || (businessType != DELIVERY && businessType != GROUP_BUY)) {
            throw new BusinessException(422, "無效的權重分業務類型");
        }
        if (brand == null || !BRANDS.contains(brand) || storeCode == null || storeCode.isBlank() || storeCode.length() > 100) {
            throw new BusinessException(422, "請選擇有效的品牌與門店");
        }
        scopeGuard.assertStoreAllowed(storeCode.trim());
        MerchantDataScope.assertBrandAllowed(brand);
        List<Long> scope = scopeGuard.allowedStoreIds();
        if (scope != null && scope.isEmpty()) {
            throw new BusinessException(403, "無權查看非本帳號授權的門店");
        }

        BizStore current = loadCurrentStore(brand, storeCode.trim(), scope);
        if (!supportsBusiness(current.getBizChannel(), businessType)) {
            String businessName = businessType == GROUP_BUY ? "團購到店" : "外賣到家";
            return new Source(businessType, brand, current.getStoreCode(), false,
                    "當前門店尚未開通" + businessName + "業務，因此暫無" + businessName + "權重分。開通後即可查看綜合得分、區域排名及計分項。",
                    null, null, List.of());
        }

        List<BizStore> scopedStores = loadStores(businessType, brand, scope);
        if (scopedStores.stream().noneMatch(store -> current.getId().equals(store.getId()))) {
            throw new BusinessException(409, "門店業務資料已變更，請重新載入");
        }
        Map<Long, BizMerchantGroup> groups = loadGroups(scopedStores);
        List<Store> stores = scopedStores.stream().map(store -> toStore(store, groups)).toList();
        if (businessType == DELIVERY) {
            return new Source(DELIVERY, brand, current.getStoreCode(), true, null,
                    toConfig(organicScoreService.getConfig()), null, stores);
        }
        return new Source(GROUP_BUY, brand, current.getStoreCode(), true, null,
                null, groupBuyAlgorithm(brand, current.getStoreCode()), stores);
    }

    private BizStore loadCurrentStore(String brand, String storeCode, List<Long> scope) {
        BizStore current = storeMapper.selectOne(new LambdaQueryWrapper<BizStore>()
                .select(BizStore::getId, BizStore::getStoreCode, BizStore::getBrand, BizStore::getBizChannel)
                .eq(BizStore::getStoreCode, storeCode)
                .apply("FIND_IN_SET({0}, brand) > 0", brand)
                .in(scope != null, BizStore::getId, scope)
                .orderByAsc(BizStore::getId)
                .last("LIMIT 1"));
        if (current == null) {
            throw new BusinessException(403, "門店不在當前品牌或授權範圍內");
        }
        return current;
    }

    private static boolean supportsBusiness(String bizChannel, int businessType) {
        if (bizChannel == null || bizChannel.isBlank()) return false;
        for (String raw : bizChannel.split(",")) {
            String channel = raw.trim();
            if (businessType == GROUP_BUY && "3".equals(channel)) return true;
            if (businessType == DELIVERY && ("1".equals(channel) || "2".equals(channel))) return true;
        }
        return false;
    }

    private List<BizStore> loadStores(int businessType, String brand, List<Long> scope) {
        LambdaQueryWrapper<BizStore> query = new LambdaQueryWrapper<BizStore>()
                .select(BizStore::getId, BizStore::getGroupId, BizStore::getStoreCode, BizStore::getStoreName,
                        BizStore::getBrand, BizStore::getRegion, BizStore::getBusinessStatus, BizStore::getMainPeriod)
                .apply("FIND_IN_SET({0}, brand) > 0", brand)
                .in(scope != null, BizStore::getId, scope)
                .orderByAsc(BizStore::getId);
        if (businessType == DELIVERY) {
            query.and(wrapper -> wrapper.apply("FIND_IN_SET({0}, biz_channel) > 0", "1")
                    .or().apply("FIND_IN_SET({0}, biz_channel) > 0", "2"));
        } else {
            query.apply("FIND_IN_SET({0}, biz_channel) > 0", "3");
        }

        List<BizStore> rows = new ArrayList<>();
        Long total = null;
        for (int page = 1; page <= MAX_PAGES; page++) {
            Page<BizStore> result = storeMapper.selectPage(new Page<>(page, PAGE_SIZE), query);
            if (total != null && !total.equals(result.getTotal())) {
                throw new BusinessException(409, "授權門店已變更，請重新載入");
            }
            total = result.getTotal();
            if (total > (long) MAX_PAGES * PAGE_SIZE) {
                throw new BusinessException(422, "授權門店數量超出權重分查詢上限");
            }
            rows.addAll(result.getRecords());
            if (rows.size() == total) return rows;
            if (result.getRecords().isEmpty() || rows.size() > total) {
                throw new BusinessException(409, "授權門店已變更，請重新載入");
            }
        }
        throw new BusinessException(409, "授權門店資料不完整，請重新載入");
    }

    private Map<Long, BizMerchantGroup> loadGroups(List<BizStore> stores) {
        Set<Long> ids = stores.stream().map(BizStore::getGroupId).filter(java.util.Objects::nonNull)
                .collect(Collectors.toSet());
        if (ids.isEmpty()) return Map.of();
        return groupMapper.selectBatchIds(ids).stream()
                .collect(Collectors.toMap(BizMerchantGroup::getId, Function.identity()));
    }

    private static Store toStore(BizStore store, Map<Long, BizMerchantGroup> groups) {
        BizMerchantGroup group = store.getGroupId() == null ? null : groups.get(store.getGroupId());
        return new Store(store.getId(), store.getGroupId() == null ? 0 : store.getGroupId(),
                group == null || group.getGroupCode() == null ? "" : group.getGroupCode(),
                group == null || group.getGroupName() == null ? "" : group.getGroupName(),
                store.getStoreCode(), store.getStoreName(), store.getBrand(), store.getRegion(),
                store.getBusinessStatus(), store.getMainPeriod());
    }

    private static Config toConfig(OrganicScoreConfigVO value) {
        List<Dimension> dimensions = value.getDimensions() == null ? List.of() : value.getDimensions().stream()
                .filter(row -> row.getDimension() != null && row.getWeight() != null && row.getSortOrder() != null)
                .map(row -> new Dimension(row.getDimension(), row.getWeight().intValue(), row.getSortOrder()))
                .toList();
        List<Rule> rules = value.getRules() == null ? List.of() : value.getRules().stream()
                .filter(MerchantStoreScoreService::validRule)
                .map(row -> new Rule(row.getRuleCode(), row.getName(), row.getDimension(), row.getMode(),
                        row.getStatus(), row.getScore(), row.getDescription() == null ? "" : row.getDescription(),
                        row.getBuiltin() == null ? 0 : row.getBuiltin()))
                .toList();
        return new Config(dimensions, rules);
    }

    private static boolean validRule(OrganicScoreRuleVO rule) {
        return rule.getRuleCode() != null && !rule.getRuleCode().isBlank() && rule.getName() != null
                && !rule.getName().isBlank() && rule.getDimension() != null && rule.getMode() != null
                && rule.getStatus() != null;
    }

    private Algorithm groupBuyAlgorithm(String brand, String storeCode) {
        AdAlgorithmQuery query = new AdAlgorithmQuery();
        query.setPage(1);
        query.setSize(PAGE_SIZE);
        query.setAlgoType(AdOrganicAlgorithmParams.ALGORITHM_TYPE);
        query.setBusinessType(AdOrganicAlgorithmParams.GROUP_BUY_BUSINESS);
        query.setTargetType(AdOrganicAlgorithmParams.STORE);
        query.setBrand(brand);
        query.setStoreCode(storeCode);
        query.setStatus(ENABLED);
        query.setUsage("sales");
        PageResult<AdAlgorithmVO> result = algorithmService.query(query);
        if (result.getTotal() == null || result.getTotal() > result.getRecords().size()) {
            throw new BusinessException(409, "團購自然流量算法數量異常，請重新載入");
        }
        List<AdAlgorithmVO> candidates = result.getRecords().stream()
                .filter(algo -> algo.getAlgoCode() != null && !algo.getAlgoCode().isBlank())
                .filter(algo -> algo.getAlgoType() != null && algo.getAlgoType() == AdOrganicAlgorithmParams.ALGORITHM_TYPE)
                .filter(algo -> algo.getStatus() != null && algo.getStatus() == ENABLED)
                .filter(algo -> brand.equals(algo.getBrand()))
                .filter(algo -> {
                    try {
                        Map<String, Object> params = AdOrganicAlgorithmParams.read(algo.getParams());
                        AdOrganicAlgorithmParams.Metadata metadata = AdOrganicAlgorithmParams.metadata(params);
                        return metadata.versioned() && metadata.targetType() == AdOrganicAlgorithmParams.STORE
                                && List.of(AdOrganicAlgorithmParams.GROUP_BUY_BUSINESS).equals(params.get("applicableBusinessTypes"))
                                && params.get("scoring") instanceof Map<?, ?>;
                    } catch (BusinessException invalid) {
                        return false;
                    }
                }).toList();
        // 多个可用算法时没有唯一门店口径，保持为空并由前端回退到计分目录，不任意选第一条。
        if (candidates.size() != 1) return null;
        AdAlgorithmVO algo = candidates.get(0);
        Map<String, Object> params = AdOrganicAlgorithmParams.read(algo.getParams());
        AdOrganicAlgorithmParams.Metadata metadata = AdOrganicAlgorithmParams.metadata(params);
        @SuppressWarnings("unchecked")
        Map<String, Object> scoring = (Map<String, Object>) params.get("scoring");
        return new Algorithm(algo.getAlgoCode(), algo.getAlgoName(), algo.getBrand(), metadata.revision(), algo.getUpdatedAt(), scoring);
    }
}
