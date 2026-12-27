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
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.dto.StoreQuery;
import com.mftb.admin.dto.StoreRequest;
import com.mftb.admin.dto.StoreVO;
import com.mftb.admin.entity.BizMerchantGroup;
import com.mftb.admin.entity.BizStore;
import com.mftb.admin.entity.BizStoreBd;
import com.mftb.admin.mapper.BizMerchantGroupMapper;
import com.mftb.admin.mapper.BizStoreBdMapper;
import com.mftb.admin.mapper.BizStoreMapper;
import com.mftb.admin.mapper.GroupbuyDistrictMapper;
import com.mftb.admin.mapper.GroupbuyFacilityMapper;
import com.mftb.admin.mapper.GroupbuyStoreCategoryMapper;
import com.mftb.admin.mapper.SysUserMapper;
import com.mftb.admin.service.impl.StoreServiceImpl;
import com.mftb.admin.util.BizSeqService;
import com.mftb.admin.util.OperatorResolver;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowCallbackHandler;

import java.math.BigDecimal;
import java.sql.Date;
import java.sql.ResultSet;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * 门店业务视图字段单测（商家中台 外卖门店视图补齐的四列）
 * <p>覆盖：门店状态/营业状态白名单校验、不传时不得覆盖库中原值、
 * 合同与近7天客单价的批量回填（含「无数据保持 null」这条口径）。
 */
class StoreServiceTest {

    private BizStoreMapper storeMapper;
    private BizMerchantGroupMapper groupMapper;
    private BizStoreBdMapper bdMapper;
    private GroupbuyDistrictMapper gbDistrictMapper;
    private GroupbuyFacilityMapper gbFacilityMapper;
    private GroupbuyStoreCategoryMapper gbCategoryMapper;
    private SysUserMapper userMapper;
    private OperatorResolver operatorResolver;
    private JdbcTemplate jdbcTemplate;
    private BizSeqService bizSeqService;
    private StoreServiceImpl storeService;

    @BeforeEach
    void setUp() {
        // 纯单测没有 SqlSessionFactory，Lambda 条件构造器需要先注册表信息
        MapperBuilderAssistant assistant = new MapperBuilderAssistant(new MybatisConfiguration(), "");
        TableInfoHelper.initTableInfo(assistant, BizStore.class);
        TableInfoHelper.initTableInfo(assistant, BizStoreBd.class);
        storeMapper = mock(BizStoreMapper.class);
        groupMapper = mock(BizMerchantGroupMapper.class);
        bdMapper = mock(BizStoreBdMapper.class);
        gbDistrictMapper = mock(GroupbuyDistrictMapper.class);
        gbFacilityMapper = mock(GroupbuyFacilityMapper.class);
        gbCategoryMapper = mock(GroupbuyStoreCategoryMapper.class);
        userMapper = mock(SysUserMapper.class);
        operatorResolver = mock(OperatorResolver.class);
        jdbcTemplate = mock(JdbcTemplate.class);
        bizSeqService = mock(BizSeqService.class);
        storeService = new StoreServiceImpl(storeMapper, groupMapper, bdMapper,
                gbDistrictMapper, gbFacilityMapper, gbCategoryMapper,
                userMapper, operatorResolver, jdbcTemplate, bizSeqService);
        when(operatorResolver.currentOperatorName()).thenReturn("admin");
        when(groupMapper.selectList(null)).thenReturn(java.util.List.of(group()));
        when(groupMapper.selectById(9L)).thenReturn(group());
        when(bdMapper.selectList(any(Wrapper.class))).thenReturn(java.util.List.of());
    }

    private BizMerchantGroup group() {
        BizMerchantGroup group = new BizMerchantGroup();
        group.setId(9L);
        group.setGroupCode("JT000001");
        group.setGroupName("澳門美食集團");
        return group;
    }

    private BizStore store(Long id) {
        BizStore store = new BizStore();
        store.setId(id);
        store.setGroupId(9L);
        store.setStoreCode("MD000009");
        store.setStoreName("澳門總店");
        store.setBizChannel("1");
        store.setMainPeriod(2);
        store.setRegion(1);
        store.setStoreStatus(1);
        store.setBusinessStatus(1);
        store.setSettleStatus(1);
        return store;
    }

    private StoreRequest baseRequest() {
        StoreRequest request = new StoreRequest();
        request.setGroupId(9L);
        request.setStoreName("澳門總店");
        request.setBizChannel("1");
        request.setMainPeriod(2);
        request.setSecondaryPeriods(java.util.List.of(4));
        request.setSettleStatus(1);
        return request;
    }

    /** 门店状态只接受 1/2：写别的值会让「已关闭」这类语义变成任意整数 */
    @Test
    void shouldRejectIllegalStoreStatus() {
        StoreRequest request = baseRequest();
        request.setStoreStatus(9);

        when(storeMapper.selectById(1L)).thenReturn(store(1L));

        assertThatThrownBy(() -> storeService.update(1L, request))
                .isInstanceOf(BusinessException.class)
                .hasMessageContaining("非法的門店狀態");
    }

    /** 营业状态同理独立校验：它与门店状态语义不同，不能共用白名单常量 */
    @Test
    void shouldRejectIllegalBusinessStatus() {
        StoreRequest request = baseRequest();
        request.setBusinessStatus(0);

        when(storeMapper.selectById(1L)).thenReturn(store(1L));

        assertThatThrownBy(() -> storeService.update(1L, request))
                .isInstanceOf(BusinessException.class)
                .hasMessageContaining("非法的營業狀態");
    }

    @Test
    void shouldPersistStatusesWhenValid() {
        StoreRequest request = baseRequest();
        request.setStoreStatus(2);
        request.setBusinessStatus(2);
        when(storeMapper.selectById(1L)).thenReturn(store(1L));

        StoreVO vo = storeService.update(1L, request);

        assertThat(vo.getStoreStatus()).isEqualTo(2);
        assertThat(vo.getBusinessStatus()).isEqualTo(2);
        ArgumentCaptor<BizStore> captor = ArgumentCaptor.forClass(BizStore.class);
        verify(storeMapper).updateById(captor.capture());
        assertThat(captor.getValue().getStoreStatus()).isEqualTo(2);
        assertThat(captor.getValue().getBusinessStatus()).isEqualTo(2);
    }

    /**
     * 表单未提交状态时必须传 null：MyBatis-Plus 的 NOT_NULL 策略会跳过 null 列，
     * 从而保留库中原值。若改成回填默认值，编辑门店其它字段就会把「已关闭」洗回「正常」。
     */
    @Test
    void shouldLeaveStatusColumnsUntouchedWhenRequestOmitsThem() {
        when(storeMapper.selectById(1L)).thenReturn(store(1L));

        storeService.update(1L, baseRequest());

        ArgumentCaptor<BizStore> captor = ArgumentCaptor.forClass(BizStore.class);
        verify(storeMapper).updateById(captor.capture());
        assertThat(captor.getValue().getStoreStatus()).isNull();
        assertThat(captor.getValue().getBusinessStatus()).isNull();
    }

    /** 自定義商圈必须是存在的字典项，不能拿任意长整数写库 */
    @Test
    void shouldRejectUnknownCustomDistrict() {
        StoreRequest request = baseRequest();
        request.setCustomDistrictId(999L);
        when(storeMapper.selectById(1L)).thenReturn(store(1L));
        when(gbDistrictMapper.selectById(999L)).thenReturn(null);

        assertThatThrownBy(() -> storeService.update(1L, request))
                .isInstanceOf(BusinessException.class)
                .hasMessageContaining("所選自定義商圈不存在");
    }

    /** 团购门店分类只能挂末级：挂到有子级的节点上，列表路径就不是商户真正的分类 */
    @Test
    void shouldRejectNonLeafGroupbuyCategory() throws Exception {
        StoreRequest request = baseRequest();
        request.setGroupbuyCategoryId(5L);
        when(storeMapper.selectById(1L)).thenReturn(store(1L));
        com.mftb.admin.entity.GroupbuyStoreCategory category = new com.mftb.admin.entity.GroupbuyStoreCategory();
        category.setId(5L);
        category.setLevel(2);
        category.setNameZh("火鍋");
        when(gbCategoryMapper.selectById(5L)).thenReturn(category);
        when(gbCategoryMapper.selectCount(any(Wrapper.class))).thenReturn(3L);

        assertThatThrownBy(() -> storeService.update(1L, request))
                .isInstanceOf(BusinessException.class)
                .hasMessageContaining("只能選擇末級門店分類");
    }

    /** 设施 CSV 写入前必须逐个存在且去重，否则列表反填会出现丢项 */
    @Test
    void shouldRejectUnknownFacilityIds() {
        StoreRequest request = baseRequest();
        request.setFacilityIds(java.util.List.of(1L, 2L));
        when(storeMapper.selectById(1L)).thenReturn(store(1L));
        when(gbFacilityMapper.selectCount(any(Wrapper.class))).thenReturn(1L);

        assertThatThrownBy(() -> storeService.update(1L, request))
                .isInstanceOf(BusinessException.class)
                .hasMessageContaining("服務設施選項無效或重複");
    }

    /** 合法设施 ID 按提交顺序拼成 CSV 存储 */
    @Test
    void shouldJoinFacilityIdsIntoCsv() {
        StoreRequest request = baseRequest();
        request.setFacilityIds(java.util.List.of(3L, 1L));
        when(storeMapper.selectById(1L)).thenReturn(store(1L));
        when(gbFacilityMapper.selectCount(any(Wrapper.class))).thenReturn(2L);

        storeService.update(1L, request);

        ArgumentCaptor<BizStore> captor = ArgumentCaptor.forClass(BizStore.class);
        verify(storeMapper).updateById(captor.capture());
        assertThat(captor.getValue().getFacilityIds()).isEqualTo("3,1");
    }

    /** 无合同、无订单时：签约状态判为未签约，客单价保持 null 而不是 0 */
    @Test
    void shouldReportUnsignedAndNullTicketWhenNoAggregates() {
        when(storeMapper.selectPage(any(), any(Wrapper.class)))
                .thenReturn(new Page<>(1, 10, 1).setRecords(java.util.List.of(store(1L))));

        StoreVO vo = storeService.list(new StoreQuery()).getRecords().get(0);

        assertThat(vo.getSignStatus()).isEqualTo(2);
        assertThat(vo.getAvgTicket7d()).isNull();
        assertThat(vo.getContractNo()).isNull();
    }

    /** 合同与订单聚合按列名回填：写错列名会在这里先红，而不是等页面显示为空 */
    @Test
    void shouldFillContractAndAverageTicketFromAggregates() throws Exception {
        when(storeMapper.selectPage(any(), any(Wrapper.class)))
                .thenReturn(new Page<>(1, 10, 1).setRecords(java.util.List.of(store(1L))));
        ResultSet contractRow = mock(ResultSet.class);
        when(contractRow.getLong("store_id")).thenReturn(1L);
        when(contractRow.getString("contract_no")).thenReturn("HT2026001");
        when(contractRow.getDate("period_start")).thenReturn(Date.valueOf("2026-01-01"));
        when(contractRow.getDate("period_end")).thenReturn(Date.valueOf("2026-12-31"));
        when(contractRow.getInt("status")).thenReturn(1);
        ResultSet ticketRow = mock(ResultSet.class);
        when(ticketRow.getLong("store_id")).thenReturn(1L);
        when(ticketRow.getBigDecimal("avg_amount")).thenReturn(new BigDecimal("48.50"));
        feedRows(java.util.Map.of(
                "FROM biz_merchant_contract", contractRow,
                "FROM biz_delivery_order", ticketRow));

        StoreVO vo = storeService.list(new StoreQuery()).getRecords().get(0);

        assertThat(vo.getSignStatus()).isEqualTo(1);
        assertThat(vo.getContractNo()).isEqualTo("HT2026001");
        assertThat(vo.getContractPeriod()).isEqualTo("2026-01-01 ~ 2026-12-31");
        assertThat(vo.getAvgTicket7d()).isEqualByComparingTo("48.50");
    }

    /**
     * 集团→门店下拉的数据范围口径（2026-12-26 修复赠送管理 403 时一并收敛）。
     * <p>空集合必须「直接空返回」：MyBatis-Plus 的 in() 遇到空集合会被忽略，
     * 不拦就是「未授权 = 全量可见」；null 才是不限制（超管）。
     */
    @Test
    void shouldReturnEmptyWithoutQueryWhenStoreScopeIsEmpty() {
        java.util.List<StoreVO> stores = storeService.listByGroupId(9L, java.util.List.of());

        assertThat(stores).isEmpty();
        verify(storeMapper, never()).selectList(any(Wrapper.class));
    }

    @Test
    void shouldRestrictDropdownToAuthorizedStoreIds() {
        when(storeMapper.selectList(any(Wrapper.class))).thenReturn(java.util.List.of(store(1L)));

        storeService.listByGroupId(9L, java.util.List.of(1L, 13L));

        com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper<BizStore> wrapper = captureDropdown();
        assertThat(wrapper.getSqlSegment()).contains("id IN");
        assertThat(wrapper.getParamNameValuePairs().values()).contains(1L, 13L);
    }

    /** null=不限制（超管）：拼上 id IN () 会让超管的下拉直接空掉 */
    @Test
    void shouldNotRestrictWhenStoreScopeIsNull() {
        when(storeMapper.selectList(any(Wrapper.class))).thenReturn(java.util.List.of(store(1L)));

        java.util.List<StoreVO> stores = storeService.listByGroupId(9L, null);

        assertThat(captureDropdown().getSqlSegment()).doesNotContain("id IN");
        assertThat(stores).hasSize(1);
    }

    /** 捕获下拉查询的条件构造器，断言拼进去的范围 */
    @SuppressWarnings("unchecked")
    private com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper<BizStore> captureDropdown() {
        ArgumentCaptor<Wrapper<BizStore>> captor = ArgumentCaptor.forClass(Wrapper.class);
        verify(storeMapper).selectList(captor.capture());
        return (com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper<BizStore>) captor.getValue();
    }

    /**
     * 按 SQL 片段把造好的行喂给对应的聚合查询。
     * <p>两条查询必须一次注册：同样的 matcher 再 stub 一次会顶掉前一次，
     * 表现为合同永远回填不上（而不是报错），很难看出来。
     */
    private void feedRows(java.util.Map<String, ResultSet> rowsBySqlMarker) throws Exception {
        doAnswer(invocation -> {
            String sql = invocation.getArgument(0);
            RowCallbackHandler handler = invocation.getArgument(1);
            rowsBySqlMarker.forEach((marker, row) -> {
                if (sql.contains(marker)) {
                    try {
                        handler.processRow(row);
                    } catch (Exception e) {
                        throw new IllegalStateException(e);
                    }
                }
            });
            return null;
        }).when(jdbcTemplate).query(anyString(), any(RowCallbackHandler.class), any(Object[].class));
    }
}
