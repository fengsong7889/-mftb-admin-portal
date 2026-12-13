/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.dto.DeliveryProductDTOs.ProductQuery;
import com.mftb.admin.dto.DeliveryProductDTOs.ProductRequest;
import com.mftb.admin.dto.DeliveryProductDTOs.ProductVO;
import com.mftb.admin.dto.DeliveryProductDTOs.SpecItem;
import com.mftb.admin.dto.PageResult;
import com.mftb.admin.entity.BizMerchantGroup;
import com.mftb.admin.entity.BizStore;
import com.mftb.admin.entity.DeliveryCategory;
import com.mftb.admin.entity.DeliveryProduct;
import com.mftb.admin.entity.DeliveryTag;
import com.mftb.admin.mapper.BizMerchantGroupMapper;
import com.mftb.admin.mapper.BizStoreMapper;
import com.mftb.admin.mapper.DeliveryCategoryMapper;
import com.mftb.admin.mapper.DeliveryProductMapper;
import com.mftb.admin.mapper.DeliveryTagMapper;
import com.mftb.admin.service.impl.DeliveryProductServiceImpl;
import com.mftb.admin.util.OperatorResolver;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.math.BigDecimal;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * 外卖到家商品（门店级 SKU）的特征回归（批次2）。
 * <p>这里每条都是「不报错但数据会脏」的形态：
 * 集团反推、频道开通校验、分类跨域引用、审核状态机、派生状态列。
 * 一旦放宽，商品就会挂到错误集团或出现在未开通频道的门店里。
 */
class DeliveryProductServiceTest {

    private DeliveryProductMapper productMapper;
    private DeliveryCategoryMapper categoryMapper;
    private DeliveryTagMapper tagMapper;
    private BizStoreMapper storeMapper;
    private BizMerchantGroupMapper groupMapper;
    private DeliveryProductServiceImpl service;

    @BeforeAll
    static void initTableInfo() {
        MapperBuilderAssistant assistant = new MapperBuilderAssistant(new MybatisConfiguration(), "");
        TableInfoHelper.initTableInfo(assistant, DeliveryProduct.class);
        TableInfoHelper.initTableInfo(assistant, BizStore.class);
        TableInfoHelper.initTableInfo(assistant, BizMerchantGroup.class);
        TableInfoHelper.initTableInfo(assistant, DeliveryCategory.class);
        TableInfoHelper.initTableInfo(assistant, DeliveryTag.class);
    }

    @BeforeEach
    void setUp() {
        productMapper = mock(DeliveryProductMapper.class);
        categoryMapper = mock(DeliveryCategoryMapper.class);
        tagMapper = mock(DeliveryTagMapper.class);
        storeMapper = mock(BizStoreMapper.class);
        groupMapper = mock(BizMerchantGroupMapper.class);
        OperatorResolver operatorResolver = mock(OperatorResolver.class);
        when(operatorResolver.currentOperatorName()).thenReturn("運營");
        service = new DeliveryProductServiceImpl(productMapper, categoryMapper, tagMapper,
                storeMapper, groupMapper, operatorResolver);
    }

    private static BizStore store(long id) {
        BizStore store = new BizStore();
        store.setId(id);
        store.setGroupId(7L);
        store.setStoreCode("MD000009");
        store.setStoreName("澳門總店");
        store.setBrand("mFood");
        store.setBizChannel("1");
        return store;
    }

    private static ProductRequest request(long storeId) {
        ProductRequest request = new ProductRequest();
        request.setStoreId(storeId);
        request.setChannel(1);
        request.setProductName("招牌滑蛋飯");
        request.setProductType(1);
        request.setPrice(new BigDecimal("48.00"));
        request.setMealFee(new BigDecimal("3.00"));
        request.setStock(20);
        return request;
    }

    /** 让 selectById(storeId) 与后续详情回查都拿到同一份门店/集团，模拟真实归属 */
    private void stubStoreAndGroup() {
        when(storeMapper.selectById(3L)).thenReturn(store(3L));
        BizMerchantGroup group = new BizMerchantGroup();
        group.setId(7L);
        group.setGroupCode("JT000001");
        group.setGroupName("美味餐廳集團");
        when(groupMapper.selectBatchIds(any())).thenReturn(List.of(group));
        when(storeMapper.selectBatchIds(any())).thenReturn(List.of(store(3L)));
    }

    @Test
    @DisplayName("新增商品：集团由门店反推，后台创建即视为已审核通过")
    void createDerivesGroupFromStore() {
        stubStoreAndGroup();
        doAnswer(invocation -> {
            DeliveryProduct entity = invocation.getArgument(0);
            entity.setId(50L);
            return 1;
        }).when(productMapper).insert(any(DeliveryProduct.class));
        when(productMapper.selectById(50L)).thenAnswer(invocation -> {
            DeliveryProduct saved = new DeliveryProduct();
            saved.setId(50L);
            saved.setStoreId(3L);
            saved.setGroupId(7L);
            saved.setChannel(1);
            saved.setProductName("招牌滑蛋飯");
            saved.setPrice(new BigDecimal("48.00"));
            saved.setStock(20);
            saved.setShelfStatus(1);
            saved.setAuditStatus(2);
            return saved;
        });

        ProductVO vo = service.create(request(3L));

        ArgumentCaptor<DeliveryProduct> captor = ArgumentCaptor.forClass(DeliveryProduct.class);
        verify(productMapper).insert(captor.capture());
        assertEquals(7L, captor.getValue().getGroupId());
        assertEquals(2, captor.getValue().getAuditStatus());
        assertEquals(50L, vo.getId());
        assertEquals("JT000001", vo.getGroupCode());
    }

    @Test
    @DisplayName("门店未开通该频道时拒绝，避免造出进不了菜单的商品")
    void createRejectsChannelNotOpenedByStore() {
        BizStore onlyGroupBuy = store(3L);
        onlyGroupBuy.setBizChannel("3");
        when(storeMapper.selectById(3L)).thenReturn(onlyGroupBuy);

        ProductRequest request = request(3L);
        request.setChannel(2);

        BusinessException error = assertThrows(BusinessException.class, () -> service.create(request));

        assertEquals(422, error.getCode());
        verify(productMapper, never()).insert(any(DeliveryProduct.class));
    }

    @Test
    @DisplayName("商品不能绑定门店营业品类（scope 必须为 1）")
    void createRejectsStoreCategoryAsProductCategory() {
        stubStoreAndGroup();
        DeliveryCategory storeCategory = new DeliveryCategory();
        storeCategory.setId(11L);
        storeCategory.setScope(2);
        storeCategory.setChannel(1);
        when(categoryMapper.selectById(11L)).thenReturn(storeCategory);

        ProductRequest request = request(3L);
        request.setCategoryId(11L);

        BusinessException error = assertThrows(BusinessException.class, () -> service.create(request));

        assertEquals(422, error.getCode());
        assertTrue(error.getMessage().contains("商品平台分類") || error.getMessage().contains("門店營業品類"),
                error.getMessage());
    }

    @Test
    @DisplayName("销售时段起点不早于终点时拒绝；非 HH:mm 格式也拒绝")
    void createValidatesSaleWindow() {
        stubStoreAndGroup();
        ProductRequest badOrder = request(3L);
        badOrder.setSaleStartTime("20:00");
        badOrder.setSaleEndTime("10:00");
        assertEquals(422, assertThrows(BusinessException.class, () -> service.create(badOrder)).getCode());

        ProductRequest badFormat = request(3L);
        badFormat.setSaleStartTime("24:01");
        assertEquals(422, assertThrows(BusinessException.class, () -> service.create(badFormat)).getCode());
        verify(productMapper, never()).insert(any(DeliveryProduct.class));
    }

    @Test
    @DisplayName("标签必须是已存在的：允许半选会导致商品挂到失效标签")
    void createRejectsUnknownTag() {
        stubStoreAndGroup();
        when(tagMapper.selectBatchIds(any())).thenReturn(List.of());

        ProductRequest request = request(3L);
        request.setTagIds(List.of(88L));

        BusinessException error = assertThrows(BusinessException.class, () -> service.create(request));

        assertEquals(422, error.getCode());
    }

    @Test
    @DisplayName("规格与属性按 kind 归位并去空值，落库为 JSON")
    void createPersistsCleanSpecs() {
        stubStoreAndGroup();
        doAnswer(invocation -> {
            DeliveryProduct entity = invocation.getArgument(0);
            entity.setId(51L);
            return 1;
        }).when(productMapper).insert(any(DeliveryProduct.class));
        when(productMapper.selectById(51L)).thenAnswer(invocation -> {
            DeliveryProduct saved = new DeliveryProduct();
            saved.setId(51L);
            saved.setStoreId(3L);
            saved.setGroupId(7L);
            saved.setChannel(1);
            saved.setProductName("招牌滑蛋飯");
            saved.setPrice(new BigDecimal("48.00"));
            saved.setStock(20);
            saved.setShelfStatus(1);
            saved.setAuditStatus(2);
            saved.setSpecs("[{\"kind\":1,\"name\":\"份量\",\"values\":[\"小份\"]}]");
            return saved;
        });

        ProductRequest request = request(3L);
        SpecItem spec = new SpecItem();
        spec.setKind(1);
        spec.setName("份量");
        spec.setValues(List.of("小份", "", "小份"));
        request.setSpecs(List.of(spec));

        service.create(request);

        ArgumentCaptor<DeliveryProduct> captor = ArgumentCaptor.forClass(DeliveryProduct.class);
        verify(productMapper).insert(captor.capture());
        String specs = captor.getValue().getSpecs();
        assertTrue(specs.contains("份量"), specs);
        assertFalse(specs.contains("\"\""), specs);
    }

    @Test
    @DisplayName("审核只允许对待审核商品进行，重复审核被拒")
    void auditOnlyAcceptsPending() {
        DeliveryProduct passed = new DeliveryProduct();
        passed.setId(50L);
        passed.setAuditStatus(2);
        passed.setChannel(1);
        passed.setStock(5);
        passed.setPrice(new BigDecimal("10.00"));
        when(productMapper.selectById(50L)).thenReturn(passed);

        BusinessException error = assertThrows(BusinessException.class, () -> service.audit(50L, 2));

        assertEquals(422, error.getCode());
        verify(productMapper, never()).updateById(any(DeliveryProduct.class));
    }

    @Test
    @DisplayName("审核驳回的商品不能直接上架")
    void shelfBlocksRejectedProduct() {
        DeliveryProduct rejected = new DeliveryProduct();
        rejected.setId(52L);
        rejected.setAuditStatus(3);
        rejected.setChannel(1);
        rejected.setStock(5);
        rejected.setPrice(new BigDecimal("10.00"));
        when(productMapper.selectById(52L)).thenReturn(rejected);

        BusinessException error = assertThrows(BusinessException.class, () -> service.updateShelf(52L, 1));

        assertEquals(422, error.getCode());
        verify(productMapper, never()).updateById(any(DeliveryProduct.class));
    }

    @Test
    @DisplayName("售罄与可售为派生值：库存 0 即售罄，未审核通过不可售")
    void listDerivesSoldOutAndSellable() {
        DeliveryProduct product = new DeliveryProduct();
        product.setId(53L);
        product.setStoreId(3L);
        product.setGroupId(7L);
        product.setChannel(1);
        product.setProductName("凍檸茶");
        product.setPrice(new BigDecimal("22.00"));
        product.setStock(0);
        product.setShelfStatus(1);
        product.setAuditStatus(2);
        when(productMapper.selectPage(any(), any())).thenAnswer(invocation -> {
            Page<DeliveryProduct> page = invocation.getArgument(0);
            page.setRecords(List.of(product));
            page.setTotal(1L);
            return page;
        });
        stubStoreAndGroup();

        PageResult<ProductVO> result = service.list(new ProductQuery());

        ProductVO vo = result.getRecords().get(0);
        assertTrue(vo.getSoldOut());
        assertFalse(vo.getSellable());
    }

    @Test
    @DisplayName("门店关键字命不中时返回空页，不退化成不过滤")
    void listWithUnmatchedStoreKeywordReturnsEmpty() {
        when(storeMapper.selectList(any(LambdaQueryWrapper.class))).thenReturn(List.of());

        ProductQuery query = new ProductQuery();
        query.setStoreKeyword("不存在的门店");

        PageResult<ProductVO> result = service.list(query);

        assertEquals(0L, result.getTotal());
        verify(productMapper, never()).selectPage(any(), any());
    }
}
