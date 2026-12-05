/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service.impl;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.dto.GroupbuyProductVO;
import com.mftb.admin.dto.PageResult;
import com.mftb.admin.entity.BizMerchantGroup;
import com.mftb.admin.entity.BizStore;
import com.mftb.admin.entity.GroupbuyProduct;
import com.mftb.admin.entity.GroupbuyProductStore;
import com.mftb.admin.mapper.BizMerchantGroupMapper;
import com.mftb.admin.mapper.BizStoreMapper;
import com.mftb.admin.mapper.GroupbuyProductMapper;
import com.mftb.admin.mapper.GroupbuyProductStoreMapper;
import com.mftb.admin.service.GroupbuyCatalogService;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * 团购商品目录服务实现。
 * <p>
 * 目录表 biz_groupbuy_product 是商品推广售卖资格与归属校验的真源：
 * 下单/加购必须经 requireOwned 裁决商品存在、属于该集团+品牌且在售，
 * 商品名称快照一律以目录为准覆盖前端传值（前端不可信）。
 */
@Service
@RequiredArgsConstructor
public class GroupbuyCatalogServiceImpl implements GroupbuyCatalogService {

    private static final String DEFAULT_CHANNEL = "groupBuy";

    private final GroupbuyProductMapper productMapper;
    private final BizMerchantGroupMapper groupMapper;
    private final BizStoreMapper storeMapper;
    private final GroupbuyProductStoreMapper storeBindMapper;

    /**
     * 集团候选对接真实数据：候选来自集团管理（biz_merchant_group，逻辑删除自动过滤），
     * 不再聚合目录表占位 group_name（样例数据会掩盖真实集团）。
     * 传品牌时按门店表 biz_store.brand（逗号分隔多品牌）筛出有该品牌门店的集团，与门店推广按品牌过滤门店口径一致。
     */
    @Override
    public List<Map<String, String>> groups(String brand, String channel) {
        Set<Long> groupIds = null;
        if (StringUtils.hasText(brand)) {
            // 参数占位绑定，不拼接用户输入；brand 列形如 "flashBee,mFood"
            groupIds = storeMapper.selectList(new LambdaQueryWrapper<BizStore>()
                            .select(BizStore::getGroupId)
                            .apply("FIND_IN_SET({0}, brand)", brand.trim()))
                    .stream().map(BizStore::getGroupId).filter(Objects::nonNull).collect(Collectors.toSet());
            if (groupIds.isEmpty()) {
                return List.of();
            }
        }
        LambdaQueryWrapper<BizMerchantGroup> wrapper = new LambdaQueryWrapper<BizMerchantGroup>()
                .orderByAsc(BizMerchantGroup::getGroupCode);
        if (groupIds != null) {
            wrapper.in(BizMerchantGroup::getId, groupIds);
        }
        List<Map<String, String>> groups = new ArrayList<>();
        for (BizMerchantGroup group : groupMapper.selectList(wrapper)) {
            if (StringUtils.hasText(group.getGroupCode())) {
                groups.add(Map.of("groupCode", group.getGroupCode(),
                        "groupName", StringUtils.hasText(group.getGroupName()) ? group.getGroupName() : group.getGroupCode()));
            }
        }
        return groups;
    }

    @Override
    public PageResult<GroupbuyProductVO> products(String brand, String groupCode, String keyword, long page, long size) {
        page = PageResult.normalizePage(page);
        size = PageResult.normalizeSize(size);
        LambdaQueryWrapper<GroupbuyProduct> wrapper = new LambdaQueryWrapper<GroupbuyProduct>()
                .eq(GroupbuyProduct::getChannel, DEFAULT_CHANNEL);
        // 商品主数据的品牌/集团列都是逗号分隔多值（可售门店反推），等值比较会漏掉多归属商品
        if (StringUtils.hasText(brand)) wrapper.apply("FIND_IN_SET({0}, brand)", brand.trim());
        if (StringUtils.hasText(groupCode)) wrapper.apply("FIND_IN_SET({0}, group_code)", groupCode.trim());
        if (StringUtils.hasText(keyword)) wrapper.like(GroupbuyProduct::getProductName, keyword.trim());
        wrapper.orderByDesc(GroupbuyProduct::getEnabled).orderByAsc(GroupbuyProduct::getId);
        Page<GroupbuyProduct> result = productMapper.selectPage(new Page<>(page, size), wrapper);
        List<GroupbuyProduct> records = result.getRecords();
        // 适用门店按商品绑定全量返回（含其它集团），不按本次 groupCode 过滤：跨集团商品的核销范围不能少给用户
        Map<Long, List<GroupbuyProductVO.StoreRef>> storeMap = loadStoresMap(records, groupCode);
        return new PageResult<>(records.stream()
                .map(record -> toVO(record, storeMap.getOrDefault(record.getId(), List.of())))
                .toList(),
                result.getTotal());
    }

    @Override
    public Map<String, GroupbuyProduct> requireOwned(String groupCode, String brand, List<String> productCodes) {
        if (productCodes.isEmpty()) {
            return Map.of();
        }
        Map<String, GroupbuyProduct> byCode = new LinkedHashMap<>();
        for (GroupbuyProduct product : productMapper.selectList(new LambdaQueryWrapper<GroupbuyProduct>()
                .in(GroupbuyProduct::getProductCode, productCodes))) {
            byCode.put(product.getProductCode(), product);
        }
        for (String code : productCodes) {
            GroupbuyProduct product = byCode.get(code);
            if (product == null) {
                throw new BusinessException(422, "商品不存在於团购目录: " + code);
            }
            // 未绑定可售门店的新商品没有集团/品牌归属，不得进入推广下单
            if (product.getGroupCode() == null || product.getBrand() == null) {
                throw new BusinessException(422, "商品尚未綁定可售門店，無集團/品牌歸屬: " + code);
            }
            if (!multiValueMatches(product.getGroupCode(), groupCode) || !multiValueMatches(product.getBrand(), brand)) {
                throw new BusinessException(422, "商品不屬於所選集團/品牌: " + code);
            }
            if (product.getEnabled() == null || product.getEnabled() != 1) {
                throw new BusinessException(422, "商品已下架，無法投放: " + code);
            }
        }
        return byCode;
    }

    @Override
    public Map<String, List<GroupbuyProductVO.StoreRef>> storesByProductCodes(List<String> productCodes) {
        if (productCodes == null || productCodes.isEmpty()) {
            return Map.of();
        }
        List<GroupbuyProduct> products = productMapper.selectList(new LambdaQueryWrapper<GroupbuyProduct>()
                .in(GroupbuyProduct::getProductCode, productCodes));
        if (products.isEmpty()) {
            return Map.of();
        }
        // 传 null 集团：订单侧要的是当前全量核销范围（绑定关系，非成交时快照），
        // 跨集团商品不能按查看者集团少展示门店
        Map<Long, List<GroupbuyProductVO.StoreRef>> storesByProduct = loadStoresMap(products, null);
        Map<String, List<GroupbuyProductVO.StoreRef>> byCode = new LinkedHashMap<>();
        for (GroupbuyProduct product : products) {
            byCode.put(product.getProductCode(), storesByProduct.getOrDefault(product.getId(), List.of()));
        }
        return byCode;
    }

    /** 多值列匹配：集团/品牌列均为逗号分隔多值（可售门店反推），请求值为单值 */
    private static boolean multiValueMatches(String multiValueColumn, String requested) {
        return Arrays.stream(multiValueColumn.split(",")).map(String::trim).anyMatch(b -> b.equals(requested));
    }

    private static GroupbuyProductVO toVO(GroupbuyProduct entity, List<GroupbuyProductVO.StoreRef> stores) {
        GroupbuyProductVO vo = new GroupbuyProductVO();
        vo.setProductCode(entity.getProductCode());
        vo.setProductName(entity.getProductName());
        vo.setBrand(entity.getBrand());
        vo.setGroupCode(entity.getGroupCode());
        vo.setGroupName(entity.getGroupName());
        vo.setCategoryCode(entity.getCategoryCode());
        vo.setCategoryName(entity.getCategoryName());
        vo.setPrice(entity.getPrice());
        vo.setOriginPrice(entity.getOriginPrice());
        vo.setMonthlySales(entity.getMonthlySales());
        vo.setStock(entity.getStock());
        vo.setImage(entity.getImage());
        vo.setEnabled(entity.getEnabled());
        vo.setStores(stores);
        return vo;
    }

    /**
     * 批量装配商品→可售门店（真源 biz_groupbuy_product_store，避免逐行查询的 N+1）。
     * <p>
     * 口径：返回该商品绑定的**全部**门店，不按本次操作的集团收窄——跨集团商品在任一归属集团下购买，
     * 核销范围都是全量门店，只展示本集团门店会误导用户。门店已逻辑删除时不展示失效绑定。
     * 排序：当前操作集团的门店在前（用户最关心本集团核销），其余按集团编码、门店编码稳定排序。
     */
    private Map<Long, List<GroupbuyProductVO.StoreRef>> loadStoresMap(List<GroupbuyProduct> records, String requestedGroupCode) {
        if (records.isEmpty()) {
            return Map.of();
        }
        List<Long> productIds = records.stream().map(GroupbuyProduct::getId).filter(Objects::nonNull).toList();
        if (productIds.isEmpty()) {
            return Map.of();
        }
        List<GroupbuyProductStore> binds = storeBindMapper.selectList(
                new LambdaQueryWrapper<GroupbuyProductStore>().in(GroupbuyProductStore::getProductId, productIds));
        if (binds.isEmpty()) {
            return Map.of();
        }
        Set<Long> storeIds = binds.stream().map(GroupbuyProductStore::getStoreId).collect(Collectors.toSet());
        Map<Long, BizStore> storeById = storeMapper.selectBatchIds(storeIds).stream()
                .collect(Collectors.toMap(BizStore::getId, Function.identity()));
        Set<Long> groupIds = storeById.values().stream().map(BizStore::getGroupId)
                .filter(Objects::nonNull).collect(Collectors.toSet());
        Map<Long, BizMerchantGroup> groupById = groupIds.isEmpty() ? Map.of()
                : groupMapper.selectBatchIds(groupIds).stream()
                        .collect(Collectors.toMap(BizMerchantGroup::getId, Function.identity()));
        Map<Long, List<GroupbuyProductVO.StoreRef>> byProduct = new LinkedHashMap<>();
        for (GroupbuyProductStore bind : binds) {
            BizStore store = storeById.get(bind.getStoreId());
            if (store == null) {
                continue;
            }
            BizMerchantGroup group = store.getGroupId() == null ? null : groupById.get(store.getGroupId());
            GroupbuyProductVO.StoreRef ref = new GroupbuyProductVO.StoreRef();
            ref.setStoreCode(store.getStoreCode());
            ref.setStoreName(store.getStoreName());
            ref.setGroupCode(group == null ? null : group.getGroupCode());
            ref.setGroupName(group == null ? null : group.getGroupName());
            byProduct.computeIfAbsent(bind.getProductId(), key -> new ArrayList<>()).add(ref);
        }
        byProduct.values().forEach(refs -> refs.sort(storeOrder(requestedGroupCode)));
        return byProduct;
    }

    /** 当前集团优先，其余按集团编码 + 门店编码稳定排序（不依赖绑定表返回顺序） */
    private static Comparator<GroupbuyProductVO.StoreRef> storeOrder(String requestedGroupCode) {
        String anchor = requestedGroupCode == null ? "" : requestedGroupCode.trim();
        return Comparator
                .comparing((GroupbuyProductVO.StoreRef ref) -> anchor.isEmpty() || !anchor.equals(ref.getGroupCode()) ? 1 : 0)
                .thenComparing(ref -> ref.getGroupCode() == null ? "" : ref.getGroupCode())
                .thenComparing(ref -> ref.getStoreCode() == null ? "" : ref.getStoreCode());
    }
}
