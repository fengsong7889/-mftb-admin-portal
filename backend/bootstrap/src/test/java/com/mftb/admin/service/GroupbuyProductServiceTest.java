/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.conditions.Wrapper;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.dto.GroupbuyCatalogDTOs.CategoryNode;
import com.mftb.admin.dto.GroupbuyCatalogDTOs.CategoryRequest;
import com.mftb.admin.dto.GroupbuyCatalogDTOs.PointsTemplateRequest;
import com.mftb.admin.dto.GroupbuyCatalogDTOs.TagRequest;
import com.mftb.admin.entity.GroupbuyCategory;
import com.mftb.admin.entity.GroupbuyPointsTemplate;
import com.mftb.admin.entity.GroupbuyProduct;
import com.mftb.admin.entity.GroupbuyTag;
import com.mftb.admin.mapper.GroupbuyCategoryMapper;
import com.mftb.admin.mapper.GroupbuyPointsTemplateMapper;
import com.mftb.admin.mapper.GroupbuyProductMapper;
import com.mftb.admin.mapper.GroupbuyTagMapper;
import com.mftb.admin.service.impl.GroupbuyProductServiceImpl;
import com.mftb.admin.util.OperatorResolver;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.math.BigDecimal;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * 團購到店「商品管理域」服务单测（商家中台批次3 第二段）
 * <p>盯四条真实风险：类目层级与编码发号、状态语义沿用存量 1/0、
 * 字典删除前的引用判定、模板改值后商品展示快照必须同步。
 */
class GroupbuyProductServiceTest {

    private GroupbuyProductAdminService productAdminService;
    private GroupbuyProductMapper productMapper;
    private GroupbuyCategoryMapper categoryMapper;
    private GroupbuyTagMapper tagMapper;
    private GroupbuyPointsTemplateMapper templateMapper;
    private GroupbuyProductServiceImpl service;

    @BeforeEach
    void setUp() {
        MapperBuilderAssistant assistant = new MapperBuilderAssistant(new MybatisConfiguration(), "");
        TableInfoHelper.initTableInfo(assistant, GroupbuyCategory.class);
        TableInfoHelper.initTableInfo(assistant, GroupbuyTag.class);
        TableInfoHelper.initTableInfo(assistant, GroupbuyPointsTemplate.class);
        TableInfoHelper.initTableInfo(assistant, GroupbuyProduct.class);
        productAdminService = mock(GroupbuyProductAdminService.class);
        productMapper = mock(GroupbuyProductMapper.class);
        categoryMapper = mock(GroupbuyCategoryMapper.class);
        tagMapper = mock(GroupbuyTagMapper.class);
        templateMapper = mock(GroupbuyPointsTemplateMapper.class);
        OperatorResolver operatorResolver = mock(OperatorResolver.class);
        when(operatorResolver.currentOperatorName()).thenReturn("admin");
        service = new GroupbuyProductServiceImpl(productAdminService, productMapper, categoryMapper,
                tagMapper, templateMapper, operatorResolver);
    }

    private GroupbuyCategory category(Long id, Long parentId, int level, String code, String name) {
        GroupbuyCategory row = new GroupbuyCategory();
        row.setId(id);
        row.setParentId(parentId);
        row.setLevel(level);
        row.setCategoryCode(code);
        row.setCategoryName(name);
        row.setSortOrder(1);
        row.setStatus(1);
        return row;
    }

    private CategoryRequest categoryRequest(String name, Long parentId) {
        CategoryRequest request = new CategoryRequest();
        request.setCategoryName(name);
        request.setParentId(parentId);
        return request;
    }

    private void stubInsertAssignId(long id) {
        when(categoryMapper.insert(any(GroupbuyCategory.class))).thenAnswer(invocation -> {
            GroupbuyCategory row = invocation.getArgument(0);
            row.setId(id);
            return 1;
        });
    }

    /** 顶级父级写 0（沿用存量约定），且空表时首个顶级编码落在 gc01 */
    @Test
    void shouldCreateTopLevelCategoryWithZeroParent() {
        when(categoryMapper.selectCount(any(Wrapper.class))).thenReturn(0L);
        stubInsertAssignId(101L);

        CategoryNode node = service.createCategory(categoryRequest("美食", null));

        assertThat(node.getLevel()).isEqualTo(1);
        ArgumentCaptor<GroupbuyCategory> captor = ArgumentCaptor.forClass(GroupbuyCategory.class);
        verify(categoryMapper).insert(captor.capture());
        assertThat(captor.getValue().getParentId()).isEqualTo(0L);
        assertThat(captor.getValue().getCategoryCode()).isEqualTo("gc01");
    }

    /** 子级编码 = 父编码 + 两位序号，商品行是按编码关联的，编号体系不能另起一套 */
    @Test
    void shouldDeriveChildCodeFromParentCode() {
        when(categoryMapper.selectById(8L)).thenReturn(category(8L, 0L, 1, "gc01", "火鍋烤肉"));
        // selectCount 同时服务重名校验与发号计数，这里统一给 0：重名不存在，发号从 01 起
        when(categoryMapper.selectCount(any(Wrapper.class))).thenReturn(0L);
        stubInsertAssignId(108L);

        CategoryNode node = service.createCategory(categoryRequest("潮汕牛肉火鍋", 8L));

        assertThat(node.getLevel()).isEqualTo(2);
        ArgumentCaptor<GroupbuyCategory> captor = ArgumentCaptor.forClass(GroupbuyCategory.class);
        verify(categoryMapper).insert(captor.capture());
        assertThat(captor.getValue().getCategoryCode()).isEqualTo("gc0101");
    }

    @Test
    void shouldRejectFourthLevelCategory() {
        when(categoryMapper.selectById(31L)).thenReturn(category(31L, 21L, 3, "gc010101", "廣東打邊爐"));

        assertThatThrownBy(() -> service.createCategory(categoryRequest("第四級", 31L)))
                .isInstanceOf(BusinessException.class)
                .hasMessageContaining("最多支援 3 級");
    }

    @Test
    void shouldRejectDuplicateCategoryNameUnderSameParent() {
        when(categoryMapper.selectById(8L)).thenReturn(category(8L, 0L, 1, "gc01", "火鍋烤肉"));
        when(categoryMapper.selectCount(any(Wrapper.class))).thenReturn(1L);

        assertThatThrownBy(() -> service.createCategory(categoryRequest("火鍋烤肉", 8L)))
                .isInstanceOf(BusinessException.class)
                .hasMessageContaining("已存在同名分類");
    }

    /** 类目状态沿用存量 1=启用 0=停用：本批新建表用的 1/2 不适用于这张表 */
    @Test
    void shouldRejectCategoryStatusTwo() {
        when(categoryMapper.selectById(8L)).thenReturn(category(8L, 0L, 1, "gc01", "火鍋烤肉"));

        assertThatThrownBy(() -> service.toggleCategory(8L, 2))
                .isInstanceOf(BusinessException.class)
                .hasMessageContaining("非法的狀態");
    }

    /** 已是目标状态时不再写库：重复刷 updatedBy 会让操作记录出现噪声 */
    @Test
    void shouldSkipCategoryToggleWhenStatusUnchanged() {
        GroupbuyCategory row = category(8L, 0L, 1, "gc01", "火鍋烤肉");
        when(categoryMapper.selectById(8L)).thenReturn(row);
        when(categoryMapper.selectList(any(Wrapper.class))).thenReturn(List.of());

        CategoryNode node = service.toggleCategory(8L, 1);

        assertThat(node.getStatus()).isEqualTo(1);
        verify(categoryMapper, never()).updateById(any(GroupbuyCategory.class));
    }

    /** 树组装：0 视为顶级，子节点挂到父级 children 下 */
    @Test
    void shouldBuildCategoryTreeFromZeroParent() {
        when(categoryMapper.selectList(any(Wrapper.class))).thenReturn(List.of(
                category(8L, 0L, 1, "gc01", "火鍋烤肉"),
                category(9L, 8L, 2, "gc0101", "川渝火鍋")));

        List<CategoryNode> tree = service.listCategories(true, null);

        assertThat(tree).hasSize(1);
        assertThat(tree.get(0).getParentId()).isNull();
        assertThat(tree.get(0).getChildCount()).isEqualTo(1);
        assertThat(tree.get(0).getChildren()).hasSize(1);
    }

    @Test
    void shouldBlockDeleteTagUsedByProducts() {
        GroupbuyTag tag = new GroupbuyTag();
        tag.setId(2L);
        tag.setNameZh("限時特惠");
        tag.setStatus(1);
        when(tagMapper.selectById(2L)).thenReturn(tag);
        GroupbuyProduct product = new GroupbuyProduct();
        product.setId(7L);
        product.setTagIds("1,2");
        when(productMapper.selectList(any(Wrapper.class))).thenReturn(List.of(product));

        assertThatThrownBy(() -> service.deleteTag(2L))
                .isInstanceOf(BusinessException.class)
                .hasMessageContaining("仍被 1 个商品使用");
        verify(tagMapper, never()).deleteById(2L);
    }

    @Test
    void shouldRejectDuplicateTagName() {
        when(tagMapper.selectCount(any(Wrapper.class))).thenReturn(1L);
        TagRequest request = new TagRequest();
        request.setNameZh("人氣推薦");

        assertThatThrownBy(() -> service.createTag(request))
                .isInstanceOf(BusinessException.class)
                .hasMessageContaining("已存在同名標籤");
    }

    /** 模板改名/改值必须把已挂商品的 pointsConfig 快照一起刷，否则广告侧读到旧值 */
    @Test
    void shouldRefreshProductPointsConfigOnTemplateEdit() {
        GroupbuyPointsTemplate template = new GroupbuyPointsTemplate();
        template.setId(3L);
        template.setTemplateName("舊模板");
        template.setDeductRatio(new BigDecimal("20.00"));
        template.setSubsidyCap(new BigDecimal("30.00"));
        template.setStatus(1);
        when(templateMapper.selectById(3L)).thenReturn(template);
        when(templateMapper.selectCount(any(Wrapper.class))).thenReturn(0L);
        GroupbuyProduct bound = new GroupbuyProduct();
        bound.setId(11L);
        bound.setPointsTemplateId(3L);
        bound.setPointsConfig("舊模板");
        when(productMapper.selectList(any(Wrapper.class))).thenReturn(List.of(bound));

        PointsTemplateRequest request = new PointsTemplateRequest();
        request.setTemplateName("新模板");
        request.setDeductRatio(new BigDecimal("50.00"));
        request.setSubsidyCap(new BigDecimal("120.00"));

        service.updateTemplate(3L, request);

        ArgumentCaptor<GroupbuyProduct> captor = ArgumentCaptor.forClass(GroupbuyProduct.class);
        verify(productMapper).updateById(captor.capture());
        assertThat(captor.getValue().getPointsConfig()).isEqualTo("新模板");
    }

    @Test
    void shouldBlockDeleteTemplateUsedByProducts() {
        GroupbuyPointsTemplate template = new GroupbuyPointsTemplate();
        template.setId(3L);
        when(templateMapper.selectById(3L)).thenReturn(template);
        GroupbuyProduct bound = new GroupbuyProduct();
        bound.setId(11L);
        bound.setPointsTemplateId(3L);
        when(productMapper.selectList(any(Wrapper.class))).thenReturn(List.of(bound));

        assertThatThrownBy(() -> service.deleteTemplate(3L))
                .isInstanceOf(BusinessException.class)
                .hasMessageContaining("該模板仍被 1 个商品使用");
    }

    /** 商品列表补名必须一次批量取数后映射，不能按行反查 */
    @Test
    void shouldDecorateProductRowsWithDictionaryNames() {
        com.mftb.admin.dto.GroupbuyProductDTOs.ProductVO product = new com.mftb.admin.dto.GroupbuyProductDTOs.ProductVO();
        product.setId(1L);
        product.setProductName("双人套餐");
        product.setTagIds(List.of(2L));
        product.setPointsTemplateId(3L);
        when(productAdminService.list(any(), any(), any(), any(), any(), any(), any(), any(), any(),
                org.mockito.ArgumentMatchers.anyLong(), org.mockito.ArgumentMatchers.anyLong()))
                .thenReturn(new com.mftb.admin.dto.PageResult<>(List.of(product), 1L));
        GroupbuyTag tag = new GroupbuyTag();
        tag.setId(2L);
        tag.setNameZh("人氣推薦");
        when(tagMapper.selectList(null)).thenReturn(List.of(tag));
        GroupbuyPointsTemplate template = new GroupbuyPointsTemplate();
        template.setId(3L);
        template.setTemplateName("30% 抵扣");
        when(templateMapper.selectList(null)).thenReturn(List.of(template));

        List<com.mftb.admin.dto.GroupbuyCatalogDTOs.ProductRow> rows = service.listProducts(
                null, null, null, null, null, null, null, null, null, 1, 10).getRecords();

        assertThat(rows).hasSize(1);
        assertThat(rows.get(0).getTagNames()).containsExactly("人氣推薦");
        assertThat(rows.get(0).getPointsTemplateName()).isEqualTo("30% 抵扣");
    }
}
