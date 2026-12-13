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
import com.mftb.admin.dto.GroupbuyStoreDTOs.CategoryNode;
import com.mftb.admin.dto.GroupbuyStoreDTOs.CategoryRequest;
import com.mftb.admin.dto.GroupbuyStoreDTOs.DistrictRequest;
import com.mftb.admin.dto.GroupbuyStoreDTOs.FacilityRequest;
import com.mftb.admin.dto.GroupbuyStoreDTOs.RefundReasonRequest;
import com.mftb.admin.entity.BizStore;
import com.mftb.admin.entity.GroupbuyDistrict;
import com.mftb.admin.entity.GroupbuyFacility;
import com.mftb.admin.entity.GroupbuyRefundReason;
import com.mftb.admin.entity.GroupbuyStoreCategory;
import com.mftb.admin.mapper.BizStoreMapper;
import com.mftb.admin.mapper.GroupbuyDistrictMapper;
import com.mftb.admin.mapper.GroupbuyFacilityMapper;
import com.mftb.admin.mapper.GroupbuyRefundReasonMapper;
import com.mftb.admin.mapper.GroupbuyStoreCategoryMapper;
import com.mftb.admin.service.impl.GroupbuyStoreServiceImpl;
import com.mftb.admin.util.OperatorResolver;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * 團購到店「門店管理域」字典服务单测（商家中台批次3）
 * <p>重点盯三件事：层级上限、跨级移动后的深度、删除前的占用判定——
 * 这三处都是源系统真值口径，放开了就会造出前端渲染不了的脏数据。
 */
class GroupbuyStoreServiceTest {

    private GroupbuyStoreCategoryMapper categoryMapper;
    private GroupbuyDistrictMapper districtMapper;
    private GroupbuyFacilityMapper facilityMapper;
    private GroupbuyRefundReasonMapper refundReasonMapper;
    private BizStoreMapper storeMapper;
    private OperatorResolver operatorResolver;
    private GroupbuyStoreServiceImpl service;

    @BeforeEach
    void setUp() {
        MapperBuilderAssistant assistant = new MapperBuilderAssistant(new MybatisConfiguration(), "");
        TableInfoHelper.initTableInfo(assistant, GroupbuyStoreCategory.class);
        TableInfoHelper.initTableInfo(assistant, GroupbuyDistrict.class);
        TableInfoHelper.initTableInfo(assistant, GroupbuyFacility.class);
        TableInfoHelper.initTableInfo(assistant, GroupbuyRefundReason.class);
        TableInfoHelper.initTableInfo(assistant, BizStore.class);
        categoryMapper = mock(GroupbuyStoreCategoryMapper.class);
        districtMapper = mock(GroupbuyDistrictMapper.class);
        facilityMapper = mock(GroupbuyFacilityMapper.class);
        refundReasonMapper = mock(GroupbuyRefundReasonMapper.class);
        storeMapper = mock(BizStoreMapper.class);
        operatorResolver = mock(OperatorResolver.class);
        service = new GroupbuyStoreServiceImpl(categoryMapper, districtMapper, facilityMapper,
                refundReasonMapper, storeMapper, operatorResolver);
        when(operatorResolver.currentOperatorName()).thenReturn("admin");
    }

    private GroupbuyStoreCategory category(Long id, Long parentId, int level, String name) {
        GroupbuyStoreCategory row = new GroupbuyStoreCategory();
        row.setId(id);
        row.setParentId(parentId);
        row.setLevel(level);
        row.setNameZh(name);
        row.setStatus(1);
        row.setSortOrder(1);
        return row;
    }

    private CategoryRequest categoryRequest(String nameZh, Long parentId) {
        CategoryRequest request = new CategoryRequest();
        request.setNameZh(nameZh);
        request.setParentId(parentId);
        return request;
    }

    /** 子级层级由父级反查推导，前端传的 level 不作数 */
    @Test
    void shouldDeriveLevelFromParent() {
        when(categoryMapper.selectById(10L)).thenReturn(category(10L, null, 1, "美食"));
        when(categoryMapper.selectCount(any(Wrapper.class))).thenReturn(0L);
        when(categoryMapper.selectList(any(Wrapper.class))).thenReturn(List.of());

        CategoryNode node = service.createCategory(categoryRequest("火鍋", 10L));

        assertThat(node.getLevel()).isEqualTo(2);
        assertThat(node.getNameZh()).isEqualTo("火鍋");
    }

    @Test
    void shouldRejectFourthLevel() {
        when(categoryMapper.selectById(30L)).thenReturn(category(30L, 20L, 3, "廣東打邊爐"));

        assertThatThrownBy(() -> service.createCategory(categoryRequest("第四級", 30L)))
                .isInstanceOf(BusinessException.class)
                .hasMessageContaining("最多支援 3 級");
    }

    @Test
    void shouldRejectDuplicateNameUnderSameParent() {
        when(categoryMapper.selectById(10L)).thenReturn(category(10L, null, 1, "美食"));
        when(categoryMapper.selectCount(any(Wrapper.class))).thenReturn(1L);

        assertThatThrownBy(() -> service.createCategory(categoryRequest("火鍋", 10L)))
                .isInstanceOf(BusinessException.class)
                .hasMessageContaining("已存在同名分類");
    }

    @Test
    void shouldRejectCategoryAsOwnParent() {
        when(categoryMapper.selectById(11L)).thenReturn(category(11L, null, 1, "美食"));

        CategoryRequest request = categoryRequest("美食", 11L);
        assertThatThrownBy(() -> service.updateCategory(11L, request))
                .isInstanceOf(BusinessException.class)
                .hasMessageContaining("不能把分類設為自己的子級");
    }

    /** 换父级要按「最大后代深度」判超限：只看自己会把三级子树挂成四级 */
    @Test
    void shouldRejectMoveThatOverflowsDepth() {
        GroupbuyStoreCategory self = category(21L, 10L, 2, "火鍋");
        when(categoryMapper.selectById(21L)).thenReturn(self);
        when(categoryMapper.selectById(22L)).thenReturn(self);
        // 自身已有三级子孙
        when(categoryMapper.selectList(null)).thenReturn(List.of(
                category(21L, 10L, 2, "火鍋"),
                category(31L, 21L, 3, "廣東打邊爐")));

        assertThatThrownBy(() -> service.updateCategory(21L, categoryRequest("火鍋", 22L)))
                .isInstanceOf(BusinessException.class)
                .hasMessageContaining("將超過 3 級");
    }

    @Test
    void shouldRejectIllegalCategoryStatus() {
        when(categoryMapper.selectById(21L)).thenReturn(category(21L, 10L, 2, "火鍋"));

        assertThatThrownBy(() -> service.toggleCategory(21L, 7))
                .isInstanceOf(BusinessException.class)
                .hasMessageContaining("非法的狀態");
    }

    @Test
    void shouldBlockDeleteCategoryWithChildren() {
        when(categoryMapper.selectById(21L)).thenReturn(category(21L, 10L, 2, "火鍋"));
        when(categoryMapper.selectCount(any(Wrapper.class))).thenReturn(2L);

        assertThatThrownBy(() -> service.deleteCategory(21L))
                .isInstanceOf(BusinessException.class)
                .hasMessageContaining("仍有子分類");
        verify(categoryMapper, never()).deleteById(21L);
    }

    /** 整棵树组装：childCount 由分组统计得出，不逐节点查库 */
    @Test
    void shouldBuildTreeWithChildCount() {
        List<GroupbuyStoreCategory> rows = List.of(
                category(10L, null, 1, "美食"),
                category(21L, 10L, 2, "火鍋"),
                category(31L, 21L, 3, "廣東打邊爐"));
        // 服务层走的是带排序/投影的 wrapper，不是 selectList(null)
        when(categoryMapper.selectList(any())).thenReturn(rows);

        List<CategoryNode> tree = service.listCategories(null, null);

        assertThat(tree).hasSize(1);
        assertThat(tree.get(0).getChildCount()).isEqualTo(1);
        assertThat(tree.get(0).getChildren()).hasSize(1);
        assertThat(tree.get(0).getChildren().get(0).getChildren()).hasSize(1);
    }

    @Test
    void shouldRejectIllegalFloorFormat() {
        DistrictRequest request = new DistrictRequest();
        request.setCity("澳門");
        request.setNameZh("新馬路");
        request.setFloors("三樓, F1");

        assertThatThrownBy(() -> service.createDistrict(request))
                .isInstanceOf(BusinessException.class)
                .hasMessageContaining("樓層格式非法");
    }

    /** 楼层归一化：去空、大写、统一逗号分隔，避开全角逗号与小写混杂 */
    @Test
    void shouldNormalizeFloorsToUpperCaseCsv() {
        DistrictRequest request = new DistrictRequest();
        request.setCity("澳門");
        request.setNameZh("官也街");
        request.setFloors("b1， f2 ,, F3");
        org.mockito.ArgumentCaptor<GroupbuyDistrict> captor = org.mockito.ArgumentCaptor.forClass(GroupbuyDistrict.class);

        service.createDistrict(request);

        verify(districtMapper).insert(captor.capture());
        assertThat(captor.getValue().getFloors()).isEqualTo("B1,F2,F3");
    }

    @Test
    void shouldBlockDeleteDistrictBoundByStores() {
        GroupbuyDistrict district = new GroupbuyDistrict();
        district.setId(4L);
        district.setStatus(1);
        when(districtMapper.selectById(4L)).thenReturn(district);
        when(storeMapper.selectCount(any(Wrapper.class))).thenReturn(3L);

        assertThatThrownBy(() -> service.deleteDistrict(4L))
                .isInstanceOf(BusinessException.class)
                .hasMessageContaining("仍被 3 家門店使用");
    }

    @Test
    void shouldRejectDuplicateFacilityName() {
        when(facilityMapper.selectCount(any(Wrapper.class))).thenReturn(1L);
        FacilityRequest request = new FacilityRequest();
        request.setNameZh("無線上網");

        assertThatThrownBy(() -> service.createFacility(request))
                .isInstanceOf(BusinessException.class)
                .hasMessageContaining("已存在同名設施");
    }

    /** 批量删除：任一 ID 不存在就整批不删，避免半成功 */
    @Test
    void shouldRejectBatchDeleteWhenAnyReasonMissing() {
        when(refundReasonMapper.selectById(1L)).thenReturn(new GroupbuyRefundReason());
        when(refundReasonMapper.selectById(2L)).thenReturn(null);

        assertThatThrownBy(() -> service.deleteRefundReasons(List.of(1L, 2L)))
                .isInstanceOf(BusinessException.class)
                .hasMessageContaining("退款原因不存在");
        verify(refundReasonMapper, never()).deleteByIds(any());
    }

    @Test
    void shouldRejectBlankRefundReasonName() {
        RefundReasonRequest request = new RefundReasonRequest();
        request.setNameZh("   ");

        assertThatThrownBy(() -> service.createRefundReason(request))
                .isInstanceOf(BusinessException.class)
                .hasMessageContaining("退款原因不能為空");
    }
}
