/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service;

import com.mftb.admin.entity.BizStore;
import com.mftb.admin.entity.GroupbuyCategory;
import com.mftb.admin.entity.GroupbuyProduct;
import com.mftb.admin.entity.GroupbuyProductStore;
import com.mftb.admin.mapper.BizStoreMapper;
import com.mftb.admin.mapper.GroupbuyCategoryMapper;
import com.mftb.admin.mapper.GroupbuyProductMapper;
import com.mftb.admin.mapper.GroupbuyProductStoreMapper;
import com.mftb.admin.service.impl.GroupbuyRecommendationCatalogServiceImpl;
import org.junit.jupiter.api.Test;

import java.time.LocalDate;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class GroupbuyRecommendationCatalogServiceTest {
    private final GroupbuyProductMapper productMapper = mock(GroupbuyProductMapper.class);
    private final GroupbuyCategoryMapper categoryMapper = mock(GroupbuyCategoryMapper.class);
    private final GroupbuyProductStoreMapper bindMapper = mock(GroupbuyProductStoreMapper.class);
    private final BizStoreMapper storeMapper = mock(BizStoreMapper.class);
    private final GroupbuyRecommendationCatalogService service =
            new GroupbuyRecommendationCatalogServiceImpl(productMapper, categoryMapper, bindMapper, storeMapper);

    private static GroupbuyCategory category(long id, String code, Long parentId, int level) {
        GroupbuyCategory category = new GroupbuyCategory();
        category.setId(id);
        category.setCategoryCode(code);
        category.setParentId(parentId);
        category.setLevel(level);
        category.setStatus(1);
        return category;
    }

    private static GroupbuyProduct product(long id, String code, String categoryCode) {
        GroupbuyProduct product = new GroupbuyProduct();
        product.setId(id);
        product.setProductCode(code);
        product.setCategoryCode(categoryCode);
        product.setBrand("flashBee");
        product.setEnabled(1);
        product.setUserSellable(1);
        product.setSaleStatus("on");
        product.setStock(10);
        return product;
    }

    private static GroupbuyProductStore bind(long productId, long storeId) {
        GroupbuyProductStore bind = new GroupbuyProductStore();
        bind.setProductId(productId);
        bind.setStoreId(storeId);
        return bind;
    }

    private static BizStore store(long id, int region) {
        BizStore store = new BizStore();
        store.setId(id);
        store.setRegion(region);
        store.setStoreStatus(1);
        store.setBusinessStatus(1);
        return store;
    }

    @Test
    void sameCategoryProductsFilterEntityStatusStockStoreAndRegion() {
        GroupbuyProduct anchor = product(1L, "anchor", "hotpot-seafood");
        GroupbuyProduct sameSecondary = product(2L, "same-secondary", "hotpot-spicy");
        GroupbuyProduct otherSecondary = product(3L, "other-secondary", "bbq-set");
        GroupbuyProduct soldOut = product(4L, "sold-out", "hotpot-set");
        soldOut.setStock(0);
        GroupbuyProduct disabled = product(5L, "disabled", "hotpot-set");
        disabled.setEnabled(0);
        GroupbuyProduct noStore = product(6L, "no-store", "hotpot-set");
        GroupbuyProduct taipa = product(7L, "taipa", "hotpot-fish");
        when(productMapper.selectOne(any())).thenReturn(anchor);
        when(categoryMapper.selectList(any())).thenReturn(List.of(
                category(10L, "food", 0L, 1), category(11L, "hotpot", 10L, 2),
                category(12L, "hotpot-seafood", 11L, 3), category(13L, "hotpot-spicy", 11L, 3),
                category(14L, "hotpot-set", 11L, 3), category(15L, "hotpot-fish", 11L, 3),
                category(16L, "bbq", 10L, 2), category(17L, "bbq-set", 16L, 3)));
        when(productMapper.selectList(any())).thenReturn(List.of(sameSecondary, otherSecondary, soldOut, disabled, noStore, taipa));
        when(bindMapper.selectList(any())).thenReturn(List.of(
                bind(2L, 100L), bind(3L, 101L), bind(4L, 102L), bind(5L, 103L), bind(7L, 104L)));
        when(storeMapper.selectBatchIds(any())).thenReturn(List.of(store(100L, 1), store(101L, 1), store(102L, 1), store(103L, 1), store(104L, 6)));

        List<GroupbuyProduct> macau = service.sameCategoryProducts("flashBee", "anchor", "secondary", List.of("macau"), LocalDate.of(2026, 12, 31));
        assertEquals(List.of("same-secondary"), macau.stream().map(GroupbuyProduct::getProductCode).toList());

        List<GroupbuyProduct> taipaOnly = service.sameCategoryProducts("flashBee", "anchor", "secondary", List.of("taipa"), LocalDate.of(2026, 12, 31));
        assertEquals(List.of("taipa"), taipaOnly.stream().map(GroupbuyProduct::getProductCode).toList());
    }
}
