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
import com.mftb.admin.dto.MerchantFeedbackQuery;
import com.mftb.admin.dto.MerchantFeedbackVO;
import com.mftb.admin.dto.PageResult;
import com.mftb.admin.entity.BizMerchantFeedback;
import com.mftb.admin.entity.BizMerchantGroup;
import com.mftb.admin.entity.BizStore;
import com.mftb.admin.mapper.BizMerchantFeedbackMapper;
import com.mftb.admin.mapper.BizMerchantGroupMapper;
import com.mftb.admin.mapper.BizStoreMapper;
import com.mftb.admin.service.impl.MerchantFeedbackServiceImpl;
import com.mftb.admin.util.OperatorResolver;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.time.LocalDateTime;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * 商家意見服务的特征回归（批次 1 切片 E）。
 * <p>钉四类静默失败：
 * <ol>
 *   <li>门店/集团条件命不中时必须返回空页——退化成「不过滤」会让用户以为全库只有这些反馈；</li>
 *   <li>非法筛选（端口、日期、起止倒置）必须报错而不是被忽略；</li>
 *   <li>面向人的时间要输出 yyyy-MM-dd HH:mm:ss，品牌与业务类型输出码值；</li>
 *   <li>标记已处理的处理人取服务端操作人，重复标记要拒绝（否则首次处理链被覆盖）。</li>
 * </ol>
 */
class MerchantFeedbackServiceTest {

    private BizMerchantFeedbackMapper feedbackMapper;
    private BizMerchantGroupMapper groupMapper;
    private BizStoreMapper storeMapper;
    private OperatorResolver operatorResolver;
    private MerchantFeedbackServiceImpl service;

    /** LambdaQueryWrapper.select() 会立即解析列名，没有 TableInfo 缓存会直接报错 */
    @BeforeAll
    static void initTableInfo() {
        MapperBuilderAssistant assistant = new MapperBuilderAssistant(new MybatisConfiguration(), "");
        TableInfoHelper.initTableInfo(assistant, BizMerchantFeedback.class);
        TableInfoHelper.initTableInfo(assistant, BizMerchantGroup.class);
        TableInfoHelper.initTableInfo(assistant, BizStore.class);
    }

    @BeforeEach
    void setUp() {
        feedbackMapper = mock(BizMerchantFeedbackMapper.class);
        groupMapper = mock(BizMerchantGroupMapper.class);
        storeMapper = mock(BizStoreMapper.class);
        operatorResolver = mock(OperatorResolver.class);
        when(operatorResolver.currentOperatorName()).thenReturn("運營專員");
        service = new MerchantFeedbackServiceImpl(feedbackMapper, groupMapper, storeMapper, operatorResolver);
    }

    private static BizMerchantFeedback feedback(long id, int status) {
        BizMerchantFeedback item = new BizMerchantFeedback();
        item.setId(id);
        item.setGroupId(7L);
        item.setStoreId(3L);
        item.setBrand("mFood");
        item.setBizType("1");
        item.setIssueType("結算對賬");
        item.setDescription("半月結賬單金額與訂單明細不一致");
        item.setLoginPort(1);
        item.setAppVersion("3.4.2");
        item.setContactName("陳志明");
        item.setUserPhone("853-6612 3388");
        item.setStatus(status);
        item.setFeedbackAt(LocalDateTime.of(2026, 11, 28, 9, 12, 0));
        return item;
    }

    private void stubPage(List<BizMerchantFeedback> records) {
        when(feedbackMapper.selectPage(any(), any())).thenAnswer(invocation -> {
            Page<BizMerchantFeedback> page = invocation.getArgument(0);
            page.setRecords(records);
            page.setTotal(records.size());
            return page;
        });
    }

    private static MerchantFeedbackQuery query() {
        return new MerchantFeedbackQuery();
    }

    @Test
    @DisplayName("列表解析集团/门店名称，时间格式化，品牌与业务类型保留码值")
    void listResolvesNamesAndFormatsTime() {
        stubPage(List.of(feedback(1L, 1)));
        BizMerchantGroup group = new BizMerchantGroup();
        group.setId(7L);
        group.setGroupCode("JT000001");
        group.setGroupName("美味餐廳集團");
        when(groupMapper.selectBatchIds(any())).thenReturn(List.of(group));
        BizStore store = new BizStore();
        store.setId(3L);
        store.setStoreCode("MD000001");
        store.setStoreName("澳門總店");
        when(storeMapper.selectBatchIds(any())).thenReturn(List.of(store));

        PageResult<MerchantFeedbackVO> result = service.list(query());

        assertEquals(1L, result.getTotal());
        MerchantFeedbackVO vo = result.getRecords().get(0);
        assertEquals("JT000001", vo.getGroupCode());
        assertEquals("美味餐廳集團", vo.getGroupName());
        assertEquals("MD000001", vo.getStoreCode());
        assertEquals("mFood", vo.getBrand());
        assertEquals("1", vo.getBizType());
        assertEquals("2026-11-28 09:12:00", vo.getFeedbackAt());
    }

    @Test
    @DisplayName("门店条件命不中时返回空页，不再查反馈表")
    void storeFilterWithoutMatchReturnsEmptyPage() {
        MerchantFeedbackQuery query = query();
        query.setStoreName("不存在的门店");
        when(storeMapper.selectList(any(LambdaQueryWrapper.class))).thenReturn(List.of());

        PageResult<MerchantFeedbackVO> result = service.list(query);

        assertEquals(0L, result.getTotal());
        assertTrue(result.getRecords().isEmpty());
        verify(feedbackMapper, never()).selectPage(any(), any());
    }

    @Test
    @DisplayName("集团条件命不中同样返回空页（不能退化为不过滤）")
    void groupFilterWithoutMatchReturnsEmptyPage() {
        MerchantFeedbackQuery query = query();
        query.setGroupKeyword("没有这个集团");
        when(groupMapper.selectList(any(LambdaQueryWrapper.class))).thenReturn(List.of());

        PageResult<MerchantFeedbackVO> result = service.list(query);

        assertEquals(0L, result.getTotal());
        verify(feedbackMapper, never()).selectPage(any(), any());
    }

    @Test
    @DisplayName("非法端口/日期格式/起止倒置一律 422，不静默忽略筛选条件")
    void invalidFiltersAreRejected() {
        MerchantFeedbackQuery badPort = query();
        badPort.setLoginPort(9);
        assertEquals(422, assertThrows(BusinessException.class, () -> service.list(badPort)).getCode());

        MerchantFeedbackQuery badDate = query();
        badDate.setFeedbackFrom("28/11/2026");
        assertEquals(422, assertThrows(BusinessException.class, () -> service.list(badDate)).getCode());

        MerchantFeedbackQuery inverted = query();
        inverted.setFeedbackFrom("2026-11-30");
        inverted.setFeedbackTo("2026-11-01");
        assertEquals(422, assertThrows(BusinessException.class, () -> service.list(inverted)).getCode());

        verify(feedbackMapper, never()).selectPage(any(), any());
    }

    @Test
    @DisplayName("详情不存在时 404")
    void missingDetailIsNotFound() {
        when(feedbackMapper.selectById(99L)).thenReturn(null);

        BusinessException error = assertThrows(BusinessException.class, () -> service.get(99L));
        assertEquals(404, error.getCode());
    }

    @Test
    @DisplayName("标记已处理：写状态、服务端操作人与处理时间")
    void markHandledRecordsServerOperator() {
        BizMerchantFeedback pending = feedback(1L, 1);
        when(feedbackMapper.selectById(1L)).thenReturn(pending);
        when(groupMapper.selectById(7L)).thenReturn(null);
        when(storeMapper.selectById(3L)).thenReturn(null);

        MerchantFeedbackVO vo = service.markHandled(1L);

        ArgumentCaptor<BizMerchantFeedback> captor = ArgumentCaptor.forClass(BizMerchantFeedback.class);
        verify(feedbackMapper).updateById(captor.capture());
        assertEquals(2, captor.getValue().getStatus());
        assertEquals("運營專員", captor.getValue().getHandledBy());
        assertNotNull(captor.getValue().getHandledAt());
        assertEquals(2, vo.getStatus());
    }

    @Test
    @DisplayName("重复标记已处理被拒绝，避免覆盖首次处理人与处理时间")
    void markHandledRejectsDuplicate() {
        when(feedbackMapper.selectById(2L)).thenReturn(feedback(2L, 2));

        BusinessException error = assertThrows(BusinessException.class, () -> service.markHandled(2L));
        assertEquals(422, error.getCode());
        verify(feedbackMapper, never()).updateById(any(BizMerchantFeedback.class));
    }
}
