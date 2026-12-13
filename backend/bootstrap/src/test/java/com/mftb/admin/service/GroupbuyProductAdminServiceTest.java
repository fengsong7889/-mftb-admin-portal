/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service;

import com.baomidou.mybatisplus.core.conditions.AbstractWrapper;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.dto.GroupbuyProductDTOs;
import com.mftb.admin.dto.GroupbuyProductVO;
import com.mftb.admin.entity.BizMerchantGroup;
import com.mftb.admin.entity.BizStore;
import com.mftb.admin.entity.GroupbuyCategory;
import com.mftb.admin.entity.GroupbuyProduct;
import com.mftb.admin.entity.GroupbuyProductStore;
import com.mftb.admin.mapper.BizMerchantGroupMapper;
import com.mftb.admin.mapper.BizStoreMapper;
import com.mftb.admin.mapper.GroupbuyCategoryMapper;
import com.mftb.admin.mapper.GroupbuyProductMapper;
import com.mftb.admin.mapper.GroupbuyProductStoreMapper;
import com.mftb.admin.service.impl.GroupbuyCatalogServiceImpl;
import com.mftb.admin.service.impl.GroupbuyProductAdminServiceImpl;
import com.mftb.admin.util.BizSeqService;
import com.mftb.admin.util.OperatorResolver;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.math.BigDecimal;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * 团购商品主数据服务契约（商品管理菜单后端第二阶段）：
 * 1) 商品ID只由服务端 BizSeqService 发号，创建走 TG 规则；
 * 2) 编辑不得改动 productCode；金额/枚举白名单在后端裁决；
 * 3) 可售门店绑定：跨集团可选，集团/品牌快照由门店主数据反推覆盖；
 * 4) 推广归属校验（requireOwned）：品牌列为逗号分隔多值时按包含匹配，未绑定归属的商品拒单；
 * 5) 商品推广目录（/groupbuy/catalog/products）：适用门店返回绑定全量（含其它集团），不按本次操作集团收窄。
 */
class GroupbuyProductAdminServiceTest {

    private GroupbuyProductMapper productMapper;
    private GroupbuyProductStoreMapper storeBindMapper;
    private BizStoreMapper storeMapper;
    private BizMerchantGroupMapper groupMapper;
    private GroupbuyCategoryMapper categoryMapper;
    private com.mftb.admin.mapper.GroupbuyTagMapper tagMapper;
    private com.mftb.admin.mapper.GroupbuyPointsTemplateMapper pointsTemplateMapper;
    private BizSeqService bizSeqService;
    private OperatorResolver operatorResolver;
    private GroupbuyProductAdminService service;

    @BeforeEach
    void setUp() {
        productMapper = mock(GroupbuyProductMapper.class);
        storeBindMapper = mock(GroupbuyProductStoreMapper.class);
        storeMapper = mock(BizStoreMapper.class);
        groupMapper = mock(BizMerchantGroupMapper.class);
        categoryMapper = mock(GroupbuyCategoryMapper.class);
        tagMapper = mock(com.mftb.admin.mapper.GroupbuyTagMapper.class);
        pointsTemplateMapper = mock(com.mftb.admin.mapper.GroupbuyPointsTemplateMapper.class);
        bizSeqService = mock(BizSeqService.class);
        operatorResolver = mock(OperatorResolver.class);
        when(operatorResolver.currentOperatorName()).thenReturn("測試員");
        service = new GroupbuyProductAdminServiceImpl(
                productMapper, storeBindMapper, storeMapper, groupMapper, categoryMapper,
                tagMapper, pointsTemplateMapper, bizSeqService, operatorResolver);
    }

    private GroupbuyProductDTOs.ProductRequest validRequest() {
        GroupbuyProductDTOs.ProductRequest request = new GroupbuyProductDTOs.ProductRequest();
        request.setProductName("雙人火鍋套餐");
        request.setPrice(new BigDecimal("88.00"));
        request.setProductType("meal");
        request.setSaleStatus("on");
        return request;
    }

    @Test
    @DisplayName("创建：商品ID由服务端发号（TG规则），不接收前端传值")
    void createGeneratesProductCodeOnServer() {
        when(bizSeqService.next(BizSeqService.RULE_GROUPBUY_PRODUCT)).thenReturn("TG2026120100000001");

        GroupbuyProductDTOs.ProductVO vo = service.create(validRequest());

        assertEquals("TG2026120100000001", vo.getProductCode());
        ArgumentCaptor<GroupbuyProduct> captor = ArgumentCaptor.forClass(GroupbuyProduct.class);
        verify(productMapper).insert(captor.capture());
        assertEquals("TG2026120100000001", captor.getValue().getProductCode());
        assertEquals("groupBuy", captor.getValue().getChannel());
        assertEquals(1, captor.getValue().getSpecCount());
        assertEquals("on", captor.getValue().getSaleStatus());
    }

    @Test
    @DisplayName("创建：销售价必填且非负，枚举白名单在后端裁决")
    void createRejectsInvalidFields() {
        GroupbuyProductDTOs.ProductRequest noPrice = new GroupbuyProductDTOs.ProductRequest();
        noPrice.setProductName("雙人火鍋套餐");
        BusinessException e1 = assertThrows(BusinessException.class, () -> service.create(noPrice));
        assertTrue(e1.getMessage().contains("銷售價"));

        GroupbuyProductDTOs.ProductRequest negative = validRequest();
        negative.setPrice(new BigDecimal("-1"));
        assertThrows(BusinessException.class, () -> service.create(negative));

        GroupbuyProductDTOs.ProductRequest badType = validRequest();
        badType.setProductType("unknown_type");
        assertThrows(BusinessException.class, () -> service.create(badType));

        verify(productMapper, never()).insert(any(GroupbuyProduct.class));
    }

    @Test
    @DisplayName("编辑：productCode 保持不变，其余字段覆盖")
    void updateKeepsProductCodeImmutable() {
        GroupbuyProduct existing = new GroupbuyProduct();
        existing.setId(9L);
        existing.setProductCode("TG2026120100000001");
        existing.setProductName("舊名稱");
        existing.setPrice(new BigDecimal("10.00"));
        existing.setChannel("groupBuy");
        when(productMapper.selectById(9L)).thenReturn(existing);

        GroupbuyProductDTOs.ProductRequest request = validRequest();
        request.setProductName("新名稱");
        GroupbuyProductDTOs.ProductVO vo = service.update(9L, request);

        assertEquals("TG2026120100000001", vo.getProductCode());
        assertEquals("新名稱", vo.getProductName());
        verify(productMapper).updateById(existing);
    }

    @Test
    @DisplayName("可售门店绑定：允许跨集团多选，集团/品牌快照按并集反推（2026-12-02 裁定）")
    void updateStoresDerivesMultiGroupUnionAndBrandUnion() {
        GroupbuyProduct existing = new GroupbuyProduct();
        existing.setId(9L);
        existing.setProductCode("TG2026120100000001");
        when(productMapper.selectById(9L)).thenReturn(existing);

        BizStore storeA = new BizStore();
        storeA.setId(101L);
        storeA.setStoreCode("MD00001");
        storeA.setStoreName("黑沙環店");
        storeA.setGroupId(1L);
        storeA.setBrand("flashBee,mFood");
        BizStore storeB = new BizStore();
        storeB.setId(102L);
        storeB.setStoreCode("MD00002");
        storeB.setStoreName("新馬路店");
        storeB.setGroupId(2L);
        storeB.setBrand("mFood");
        when(storeMapper.selectBatchIds(any())).thenReturn(List.of(storeA, storeB));

        BizMerchantGroup group1 = new BizMerchantGroup();
        group1.setId(1L);
        group1.setGroupCode("JT000002");
        group1.setGroupName("測試集團B");
        BizMerchantGroup group2 = new BizMerchantGroup();
        group2.setId(2L);
        group2.setGroupCode("JT000001");
        group2.setGroupName("測試集團A");
        // 故意乱序返回：验证快照按集团编码排序而不是依赖查询顺序
        when(groupMapper.selectBatchIds(any())).thenReturn(List.of(group1, group2));

        GroupbuyProductDTOs.ProductVO vo = service.updateStores(9L, List.of(101L, 102L));

        assertEquals("JT000001,JT000002", vo.getGroupCode());
        assertEquals("測試集團A,測試集團B", vo.getGroupName());
        assertEquals("flashBee,mFood", vo.getBrand());
        assertEquals(2, vo.getStores().size());
        verify(storeBindMapper).delete(any());
        verify(storeBindMapper, times(2)).insert(any(GroupbuyProductStore.class));
    }

    @Test
    @DisplayName("可售门店绑定：无效门店ID/门店缺集团归属均拒绝，不碰绑定表")
    void updateStoresRejectsInvalidAndUnaffiliatedStores() {
        GroupbuyProduct existing = new GroupbuyProduct();
        existing.setId(9L);
        existing.setProductCode("TG2026120100000001");
        when(productMapper.selectById(9L)).thenReturn(existing);

        // 无效门店ID：查回行数少于请求数
        when(storeMapper.selectBatchIds(any())).thenReturn(List.of());
        assertThrows(BusinessException.class, () -> service.updateStores(9L, List.of(999L)));

        // 门店无集团归属：拒绝而不是写入 NULL 快照
        BizStore orphan = new BizStore();
        orphan.setId(103L);
        orphan.setStoreCode("MD00003");
        orphan.setBrand("mFood");
        when(storeMapper.selectBatchIds(any())).thenReturn(List.of(orphan));
        assertThrows(BusinessException.class, () -> service.updateStores(9L, List.of(103L)));

        verify(storeBindMapper, never()).insert(any(GroupbuyProductStore.class));
    }

    @Test
    @DisplayName("推广归属校验：集团/品牌多值列按包含匹配；未绑定归属的商品拒单")
    void requireOwnedMatchesMultiValueColumnsAndRejectsUnbound() {
        GroupbuyProductMapper catalogMapper = mock(GroupbuyProductMapper.class);
        GroupbuyCatalogServiceImpl catalog = new GroupbuyCatalogServiceImpl(
                catalogMapper, mock(BizMerchantGroupMapper.class), mock(BizStoreMapper.class),
                mock(GroupbuyProductStoreMapper.class));

        GroupbuyProduct product = new GroupbuyProduct();
        product.setProductCode("TG2026120100000001");
        product.setGroupCode("JT000001,JT000002");
        product.setBrand("flashBee,mFood");
        product.setEnabled(1);
        when(catalogMapper.selectList(any())).thenReturn(List.of(product));

        // 多集团/多品牌列的包含匹配
        assertEquals(1, catalog.requireOwned("JT000002", "mFood", List.of("TG2026120100000001")).size());
        // 不在并集内的集团/品牌拒绝
        assertThrows(BusinessException.class,
                () -> catalog.requireOwned("JT999999", "mFood", List.of("TG2026120100000001")));
        assertThrows(BusinessException.class,
                () -> catalog.requireOwned("JT000001", "otherBrand", List.of("TG2026120100000001")));

        // 未绑定可售门店（无集团/品牌归属）：拒单而不是 NPE
        GroupbuyProduct unbound = new GroupbuyProduct();
        unbound.setProductCode("TG2026120100000002");
        unbound.setEnabled(1);
        when(catalogMapper.selectList(any(AbstractWrapper.class))).thenReturn(List.of(unbound));
        BusinessException e = assertThrows(BusinessException.class,
                () -> catalog.requireOwned("JT000001", "mFood", List.of("TG2026120100000002")));
        assertTrue(e.getMessage().contains("可售門店"));
    }

    @Test
    @DisplayName("删除：商品不存在时拒绝，避免误删空转")
    void deleteRejectsMissingProduct() {
        when(productMapper.selectById(404L)).thenReturn(null);
        assertThrows(BusinessException.class, () -> service.delete(404L));
        verify(productMapper, never()).deleteById(404L);
        verify(storeBindMapper, never()).delete(any());
    }

    @Test
    @DisplayName("类目子树展开：选一级连带命中全部子孙；根码不在启用树内回落单码不静默清空")
    void expandCategorySubtreeCoversDescendantsAndFallsBackForUnknownCode() {
        GroupbuyCategory root = category(1L, "pc_food", 0L);
        GroupbuyCategory second = category(2L, "pc_hotpot", 1L);
        GroupbuyCategory third = category(3L, "pc_seafood", 2L);
        GroupbuyCategory otherBranch = category(4L, "pc_drink", 0L);
        var tree = List.of(root, second, third, otherBranch);

        assertEquals(List.of("pc_food", "pc_hotpot", "pc_seafood"),
                GroupbuyProductAdminServiceImpl.expandCategorySubtree(tree, "pc_food"));
        assertEquals(List.of("pc_hotpot", "pc_seafood"),
                GroupbuyProductAdminServiceImpl.expandCategorySubtree(tree, "pc_hotpot"));
        assertEquals(List.of("pc_seafood"),
                GroupbuyProductAdminServiceImpl.expandCategorySubtree(tree, "pc_seafood"));
        // 存量脏数据：编码不在启用树内 → 回落单码，保持可查而不是静默清空
        assertEquals(List.of("legacy_code"),
                GroupbuyProductAdminServiceImpl.expandCategorySubtree(tree, "legacy_code"));
    }

    @Test
    @DisplayName("商品推广目录：适用门店返回绑定全量（含其它集团），当前操作集团排前面")
    void catalogProductsReturnAllBoundStoresAcrossGroups() {
        GroupbuyProductMapper catalogProductMapper = mock(GroupbuyProductMapper.class);
        GroupbuyProductStoreMapper catalogBindMapper = mock(GroupbuyProductStoreMapper.class);
        BizStoreMapper catalogStoreMapper = mock(BizStoreMapper.class);
        BizMerchantGroupMapper catalogGroupMapper = mock(BizMerchantGroupMapper.class);
        GroupbuyCatalogServiceImpl catalog = new GroupbuyCatalogServiceImpl(
                catalogProductMapper, catalogGroupMapper, catalogStoreMapper, catalogBindMapper);

        GroupbuyProduct product = new GroupbuyProduct();
        product.setId(9L);
        product.setProductCode("TG2026120100000001");
        product.setProductName("雙人海鮮火鍋套餐");
        product.setGroupCode("JT000001,JT000002");
        product.setEnabled(1);
        Page<GroupbuyProduct> paged = new Page<>(1, 20);
        paged.setRecords(List.of(product));
        paged.setTotal(1);
        when(catalogProductMapper.selectPage(any(), any())).thenReturn(paged);
        // 故意倒序返回：展示顺序必须由服务端排定，不能依赖绑定表返回顺序
        when(catalogBindMapper.selectList(any())).thenReturn(List.of(
                catalogBind(9L, 12L), catalogBind(9L, 11L)));
        when(catalogStoreMapper.selectBatchIds(any())).thenReturn(List.of(
                catalogStore(11L, "MD00011", "澳門總店", 101L),
                catalogStore(12L, "MD00012", "珠海前山分店", 102L)));
        when(catalogGroupMapper.selectBatchIds(any())).thenReturn(List.of(
                catalogGroup(101L, "JT000001", "澳門美食集團"),
                catalogGroup(102L, "JT000002", "珠海餐飲集團")));

        List<GroupbuyProductVO> records = catalog.products("mFood", "JT000001", null, 1, 20).getRecords();

        assertEquals(1, records.size());
        List<GroupbuyProductVO.StoreRef> stores = records.get(0).getStores();
        // 全量口径：不得把另一集团的核销门店按本次操作集团过滤掉
        assertEquals(2, stores.size());
        assertEquals("JT000001", stores.get(0).getGroupCode());
        assertEquals("澳門總店", stores.get(0).getStoreName());
        assertEquals("JT000002", stores.get(1).getGroupCode());
        assertEquals("珠海前山分店", stores.get(1).getStoreName());

        // 已清空可售门店但保留归属快照的商品：返回空列表，而不是伪造本集团门店
        when(catalogBindMapper.selectList(any())).thenReturn(List.of());
        assertTrue(catalog.products("mFood", "JT000001", null, 1, 20).getRecords().get(0).getStores().isEmpty());
    }

    private static GroupbuyProductStore catalogBind(Long productId, Long storeId) {
        GroupbuyProductStore bind = new GroupbuyProductStore();
        bind.setProductId(productId);
        bind.setStoreId(storeId);
        return bind;
    }

    private static BizStore catalogStore(Long id, String code, String name, Long groupId) {
        BizStore store = new BizStore();
        store.setId(id);
        store.setStoreCode(code);
        store.setStoreName(name);
        store.setGroupId(groupId);
        return store;
    }

    private static BizMerchantGroup catalogGroup(Long id, String code, String name) {
        BizMerchantGroup group = new BizMerchantGroup();
        group.setId(id);
        group.setGroupCode(code);
        group.setGroupName(name);
        return group;
    }

    private static GroupbuyCategory category(Long id, String code, Long parentId) {
        GroupbuyCategory c = new GroupbuyCategory();
        c.setId(id);
        c.setCategoryCode(code);
        c.setParentId(parentId);
        return c;
    }
}
