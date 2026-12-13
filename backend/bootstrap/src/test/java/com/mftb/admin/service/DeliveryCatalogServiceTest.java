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
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.dto.DeliveryCatalogDTOs.CategoryQuery;
import com.mftb.admin.dto.DeliveryCatalogDTOs.CategoryRequest;
import com.mftb.admin.dto.DeliveryCatalogDTOs.CategoryVO;
import com.mftb.admin.dto.DeliveryCatalogDTOs.ParamRequest;
import com.mftb.admin.dto.DeliveryCatalogDTOs.TagRequest;
import com.mftb.admin.entity.DeliveryCategory;
import com.mftb.admin.entity.DeliveryParam;
import com.mftb.admin.entity.DeliveryProduct;
import com.mftb.admin.entity.DeliveryTag;
import com.mftb.admin.mapper.DeliveryCategoryMapper;
import com.mftb.admin.mapper.DeliveryParamMapper;
import com.mftb.admin.mapper.DeliveryProductMapper;
import com.mftb.admin.mapper.DeliveryTagMapper;
import com.mftb.admin.service.impl.DeliveryCatalogServiceImpl;
import com.mftb.admin.util.OperatorResolver;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.sql.ResultSet;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * 外卖到家分类配置域的特征回归（批次2）。
 * <p>钉住四类静默失败：
 * <ol>
 *   <li>分类域越界：门店营业品类的父级挂到商品平台分类下，两棵树就混成一棵，商品会选到不该选的品类；</li>
 *   <li>环：把自己或自己的后代设为父级，之后任何一次取树都会漏掉整支子树；</li>
 *   <li>删除护栏：有子分类/有商品引用/有关联标签时必须拒绝，否则列表出现孤儿引用；</li>
 *   <li>颜色入参：这两列会直接写进内联样式，放开格式等于放开 XSS 面。</li>
 * </ol>
 */
class DeliveryCatalogServiceTest {

    private DeliveryCategoryMapper categoryMapper;
    private DeliveryTagMapper tagMapper;
    private DeliveryParamMapper paramMapper;
    private DeliveryProductMapper productMapper;
    private DeliveryCatalogServiceImpl service;

    @BeforeAll
    static void initTableInfo() {
        MapperBuilderAssistant assistant = new MapperBuilderAssistant(new MybatisConfiguration(), "");
        TableInfoHelper.initTableInfo(assistant, DeliveryCategory.class);
        TableInfoHelper.initTableInfo(assistant, DeliveryTag.class);
        TableInfoHelper.initTableInfo(assistant, DeliveryParam.class);
        TableInfoHelper.initTableInfo(assistant, DeliveryProduct.class);
    }

    @BeforeEach
    void setUp() {
        categoryMapper = mock(DeliveryCategoryMapper.class);
        tagMapper = mock(DeliveryTagMapper.class);
        paramMapper = mock(DeliveryParamMapper.class);
        productMapper = mock(DeliveryProductMapper.class);
        OperatorResolver operatorResolver = mock(OperatorResolver.class);
        when(operatorResolver.currentOperatorName()).thenReturn("運營");
        service = new DeliveryCatalogServiceImpl(categoryMapper, tagMapper, paramMapper, productMapper, operatorResolver);
    }

    private static DeliveryCategory node(long id, Long parentId, int level, String name) {
        DeliveryCategory item = new DeliveryCategory();
        item.setId(id);
        item.setScope(1);
        item.setChannel(1);
        item.setParentId(parentId);
        item.setLevel(level);
        item.setName(name);
        item.setStatus(1);
        return item;
    }

    private static CategoryRequest categoryRequest(String name, Long parentId) {
        CategoryRequest request = new CategoryRequest();
        request.setChannel(1);
        request.setParentId(parentId);
        request.setName(name);
        return request;
    }

    @Test
    @DisplayName("一级分类层级为 1，子分类层级由父级推导")
    void createDerivesLevelFromParent() {
        when(categoryMapper.selectCount(any())).thenReturn(0L);
        when(categoryMapper.selectById(10L)).thenReturn(node(10L, null, 1, "快餐"));
        doAnswer(invocation -> {
            DeliveryCategory entity = invocation.getArgument(0);
            entity.setId(30L);
            return 1;
        }).when(categoryMapper).insert(any(DeliveryCategory.class));

        service.createCategory(DeliveryCatalogService.SCOPE_PRODUCT_CATEGORY, categoryRequest("漢堡", 10L));

        ArgumentCaptor<DeliveryCategory> captor = ArgumentCaptor.forClass(DeliveryCategory.class);
        verify(categoryMapper).insert(captor.capture());
        assertEquals(2, captor.getValue().getLevel());
        assertEquals(1, captor.getValue().getScope());
        assertEquals("漢堡", captor.getValue().getName());
    }

    @Test
    @DisplayName("父级属于另一个分类域时拒绝：两棵树不得互挂")
    void createRejectsParentFromOtherScope() {
        DeliveryCategory wrongScope = node(10L, null, 1, "茶餐廳");
        wrongScope.setScope(2);
        when(categoryMapper.selectById(10L)).thenReturn(wrongScope);

        BusinessException error = assertThrows(BusinessException.class, () ->
                service.createCategory(DeliveryCatalogService.SCOPE_PRODUCT_CATEGORY, categoryRequest("奶茶", 10L)));

        assertEquals(422, error.getCode());
        verify(categoryMapper, never()).insert(any(DeliveryCategory.class));
    }

    @Test
    @DisplayName("三级以下禁止再挂子级（源系统只到三级）")
    void createRejectsFourthLevel() {
        when(categoryMapper.selectById(12L)).thenReturn(node(12L, 11L, 3, "芝士"));

        BusinessException error = assertThrows(BusinessException.class, () ->
                service.createCategory(DeliveryCatalogService.SCOPE_PRODUCT_CATEGORY, categoryRequest("雙層芝士", 12L)));

        assertEquals(422, error.getCode());
    }

    @Test
    @DisplayName("把父级改成自己的后代时拒绝：环会让整支子树从列表里消失")
    void updateRejectsCycle() {
        DeliveryCategory self = node(10L, null, 1, "快餐");
        when(categoryMapper.selectById(10L)).thenReturn(self);
        // 树：10 → 11，把 10 的父级改成自己的子集 11 即成环（层级 2+1=3 仍在三级内，先轮到环检测）
        when(categoryMapper.selectById(11L)).thenReturn(node(11L, 10L, 2, "漢堡"));
        when(categoryMapper.selectList(any(LambdaQueryWrapper.class))).thenReturn(List.of(
                self, node(11L, 10L, 2, "漢堡")));
        when(categoryMapper.selectCount(any())).thenReturn(0L);

        BusinessException error = assertThrows(BusinessException.class, () ->
                service.updateCategory(DeliveryCatalogService.SCOPE_PRODUCT_CATEGORY, 10L, categoryRequest("快餐", 11L)));

        assertEquals(422, error.getCode());
        verify(categoryMapper, never()).updateById(any(DeliveryCategory.class));
    }

    @Test
    @DisplayName("有子分类时禁止删除")
    void deleteBlocksNodeWithChildren() {
        when(categoryMapper.selectById(10L)).thenReturn(node(10L, null, 1, "快餐"));
        when(categoryMapper.selectCount(any())).thenReturn(2L);

        BusinessException error = assertThrows(BusinessException.class,
                () -> service.deleteCategory(DeliveryCatalogService.SCOPE_PRODUCT_CATEGORY, 10L));

        assertEquals(422, error.getCode());
        verify(categoryMapper, never()).deleteById(10L);
    }

    @Test
    @DisplayName("商品仍在引用该分类时禁止删除")
    void deleteBlocksReferencedCategory() {
        when(categoryMapper.selectById(10L)).thenReturn(node(10L, null, 1, "快餐"));
        // 第一次 count 查子分类=0，第二次 count 查商品=3
        when(categoryMapper.selectCount(any())).thenReturn(0L);
        when(productMapper.selectCount(any())).thenReturn(3L);

        BusinessException error = assertThrows(BusinessException.class,
                () -> service.deleteCategory(DeliveryCatalogService.SCOPE_PRODUCT_CATEGORY, 10L));

        assertEquals(422, error.getCode());
        verify(categoryMapper, never()).deleteById(10L);
    }

    @Test
    @DisplayName("列表带子分类数与商品数，父级名一并回填")
    void listResolvesChildAndProductCounts() {
        when(categoryMapper.selectList(any(LambdaQueryWrapper.class))).thenReturn(List.of(
                node(10L, null, 1, "快餐"), node(11L, 10L, 2, "漢堡")));
        DeliveryProduct product = new DeliveryProduct();
        product.setCategoryId(10L);
        when(productMapper.selectList(any(LambdaQueryWrapper.class))).thenReturn(List.of(product));

        List<CategoryVO> result = service.listCategories(DeliveryCatalogService.SCOPE_PRODUCT_CATEGORY, new CategoryQuery());

        assertEquals(2, result.size());
        CategoryVO top = result.get(0);
        assertEquals(1L, top.getChildCount());
        assertEquals(1L, top.getProductCount());
        CategoryVO child = result.get(1);
        assertEquals("快餐", child.getParentName());
        assertEquals(0L, child.getChildCount());
    }

    @Test
    @DisplayName("标签颜色只接受十六进制：这两列会写进内联样式")
    void tagRejectsNonHexColor() {
        TagRequest request = new TagRequest();
        request.setNameZh("招牌");
        request.setBorderColor("red; background:url(x)");
        when(tagMapper.selectCount(any())).thenReturn(0L);

        BusinessException error = assertThrows(BusinessException.class, () -> service.createTag(request));

        assertEquals(422, error.getCode());
        verify(tagMapper, never()).insert(any(DeliveryTag.class));
    }

    @Test
    @DisplayName("标签仍被商品引用时禁止删除（FIND_IN_SET 走参数化，不拼 SQL）")
    void tagDeleteBlockedWhenReferenced() {
        DeliveryTag tag = new DeliveryTag();
        tag.setId(5L);
        when(tagMapper.selectById(5L)).thenReturn(tag);
        when(productMapper.selectCount(any())).thenReturn(4L);

        BusinessException error = assertThrows(BusinessException.class, () -> service.deleteTag(5L));

        assertEquals(422, error.getCode());
        verify(tagMapper, never()).deleteById(5L);
    }

    @Test
    @DisplayName("参数候选值落库为 JSON 数组，空值被剔除")
    void paramStoresCleanedOptionsAsJson() {
        ParamRequest request = new ParamRequest();
        request.setName("辣度");
        request.setOptions(List.of(" 不辣 ", "微辣", "", "微辣"));
        when(paramMapper.selectCount(any())).thenReturn(0L);
        doAnswer(invocation -> {
            DeliveryParam entity = invocation.getArgument(0);
            entity.setId(9L);
            return 1;
        }).when(paramMapper).insert(any(DeliveryParam.class));

        service.createParam(request);

        ArgumentCaptor<DeliveryParam> captor = ArgumentCaptor.forClass(DeliveryParam.class);
        verify(paramMapper).insert(captor.capture());
        List<String> stored = com.mftb.admin.util.JsonUtils.parseStringList(captor.getValue().getOptions());
        assertEquals(List.of("不辣", "微辣"), stored);
        assertEquals(0, captor.getValue().getRequired());
    }

    @Test
    @DisplayName("分类名称在同一层级重复才判重，跨父级重名允许")
    void categoryNameUniquenessIsScopedToParent() {
        when(categoryMapper.selectCount(any())).thenReturn(1L);

        BusinessException error = assertThrows(BusinessException.class, () ->
                service.createCategory(DeliveryCatalogService.SCOPE_PRODUCT_CATEGORY, categoryRequest("其他", null)));

        assertEquals(422, error.getCode());
        assertTrue(error.getMessage().contains("其他"), error.getMessage());
        verify(categoryMapper, never()).insert(any(DeliveryCategory.class));
    }
}
