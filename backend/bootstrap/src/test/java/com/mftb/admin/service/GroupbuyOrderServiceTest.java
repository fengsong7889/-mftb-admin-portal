/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service;

import com.baomidou.mybatisplus.core.conditions.Wrapper;
import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.dto.GroupbuyOrderDTOs.AppointmentQuery;
import com.mftb.admin.dto.GroupbuyOrderDTOs.KeywordRequest;
import com.mftb.admin.dto.GroupbuyOrderDTOs.KeywordVO;
import com.mftb.admin.dto.GroupbuyOrderDTOs.OrderQuery;
import com.mftb.admin.dto.GroupbuyOrderDTOs.OrderVO;
import com.mftb.admin.dto.GroupbuyOrderDTOs.ReviewQuery;
import com.mftb.admin.dto.GroupbuyOrderDTOs.VerificationQuery;
import com.mftb.admin.dto.GroupbuyOrderDTOs.VerificationVO;
import com.mftb.admin.entity.GroupbuyAppointment;
import com.mftb.admin.entity.GroupbuyOrder;
import com.mftb.admin.entity.GroupbuyReview;
import com.mftb.admin.entity.GroupbuyReviewKeyword;
import com.mftb.admin.entity.GroupbuyVerification;
import com.mftb.admin.mapper.GroupbuyAppointmentMapper;
import com.mftb.admin.mapper.GroupbuyOrderMapper;
import com.mftb.admin.mapper.GroupbuyReviewKeywordMapper;
import com.mftb.admin.mapper.GroupbuyReviewMapper;
import com.mftb.admin.mapper.GroupbuyVerificationMapper;
import com.mftb.admin.service.impl.GroupbuyOrderServiceImpl;
import com.mftb.admin.util.OperatorResolver;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.math.BigDecimal;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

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
 * 團購到店订单中心（批次 3C）的台账与配置边界。
 * <p>这些错法全是静默的：统计列名归一化失败会让卡片永远显示 0；核销码筛选没命中却忘了收窄条件
 * 会把全量订单当成筛选结果；命中数用 SQL LIKE 会让词面带 % 时统计出天文数字。
 * 所以钉住：条件与统计同源、空命中必须收窄、命中判定走 String.contains、手机号必须脱敏。
 */
class GroupbuyOrderServiceTest {

    private GroupbuyOrderMapper orderMapper;
    private GroupbuyVerificationMapper verificationMapper;
    private GroupbuyAppointmentMapper appointmentMapper;
    private GroupbuyReviewMapper reviewMapper;
    private GroupbuyReviewKeywordMapper keywordMapper;
    private GroupbuyOrderServiceImpl service;

    @BeforeEach
    void setUp() {
        orderMapper = mock(GroupbuyOrderMapper.class);
        verificationMapper = mock(GroupbuyVerificationMapper.class);
        appointmentMapper = mock(GroupbuyAppointmentMapper.class);
        reviewMapper = mock(GroupbuyReviewMapper.class);
        keywordMapper = mock(GroupbuyReviewKeywordMapper.class);
        OperatorResolver operatorResolver = mock(OperatorResolver.class);
        when(operatorResolver.currentOperatorName()).thenReturn("運營主管");
        service = new GroupbuyOrderServiceImpl(orderMapper, verificationMapper, appointmentMapper,
                reviewMapper, keywordMapper, operatorResolver);
    }

    private static GroupbuyOrder order(long id, String no) {
        GroupbuyOrder entity = new GroupbuyOrder();
        entity.setId(id);
        entity.setOrderNo(no);
        entity.setOrderStatus(2);
        entity.setProductName("雙人套餐");
        entity.setUserPhone("13800008000");
        entity.setOrderAmount(new BigDecimal("199.00"));
        entity.setUserPaid(new BigDecimal("188.00"));
        return entity;
    }

    private void stubOrderPage(GroupbuyOrder... records) {
        Page<GroupbuyOrder> page = new Page<>(1, 20);
        page.setRecords(List.of(records));
        page.setTotal(records.length);
        when(orderMapper.selectPage(any(), any())).thenReturn(page);
    }

    /** 聚合行按「下划线 + 小写」返回，模拟驱动不带驼峰转换时的情形 */
    private void stubOrderAggregation() {
        Map<String, Object> row = new LinkedHashMap<>();
        row.put("order_count", 7L);
        row.put("order_amount", new BigDecimal("1393.00"));
        row.put("user_paid", new BigDecimal("1316.00"));
        row.put("subsidy_amount", new BigDecimal("77.00"));
        row.put("goods_amount", new BigDecimal("1500.00"));
        when(orderMapper.selectMaps(any())).thenReturn(List.of(row));
    }

    @Test
    @DisplayName("订单列表：统计列名归一到驼峰契约键，手机号脱敏，核销码批量挂载")
    void listOrdersNormalizesStatsAndMasksPhone() {
        stubOrderPage(order(1L, "GB20261201001"), order(2L, "GB20261201002"));
        stubOrderAggregation();
        GroupbuyVerification first = new GroupbuyVerification();
        first.setOrderNo("GB20261201001");
        first.setVerifyCode("VC001");
        GroupbuyVerification second = new GroupbuyVerification();
        second.setOrderNo("GB20261201001");
        second.setVerifyCode("VC002");
        when(verificationMapper.selectList(any())).thenReturn(List.of(first, second));

        var result = service.listOrders(new OrderQuery());

        assertEquals(7, result.getStats().get("orderCount").intValue());
        assertEquals(new BigDecimal("1393.00"), result.getStats().get("orderAmount"));
        assertEquals(2, result.getRecords().size());
        OrderVO head = result.getRecords().get(0);
        assertEquals("138****8000", head.getUserPhone());
        assertEquals(List.of("VC001", "VC002"), head.getVerifyCodes());
        assertEquals(List.of(), result.getRecords().get(1).getVerifyCodes());
        // 整页只问一次核销码表：逐行查会把列表打成 1 + N 次 SQL
        verify(verificationMapper, times(1)).selectList(any());
    }

    @Test
    @DisplayName("订单列表：统计与列表共用一份条件，核销码无命中时收窄成空结果而不是全量")
    void listOrdersSharesFilterWithStatsAndNarrowsOnEmptyCodeHit() {
        stubOrderPage();
        stubOrderAggregation();
        when(verificationMapper.selectList(any())).thenReturn(List.of());

        service.listOrders(codeQuery("VC999"));

        ArgumentCaptor<Wrapper<GroupbuyOrder>> pageCaptor = ArgumentCaptor.forClass(Wrapper.class);
        ArgumentCaptor<Wrapper<GroupbuyOrder>> statsCaptor = ArgumentCaptor.forClass(Wrapper.class);
        verify(orderMapper).selectPage(any(), pageCaptor.capture());
        verify(orderMapper).selectMaps(statsCaptor.capture());
        // 卡片与表格必须同一份 WHERE：分开搭条件就是「改完筛选卡片数字不变」的根因
        assertEquals(pageCaptor.getValue().getSqlSegment(), statsCaptor.getValue().getSqlSegment());
        // 核销码查不到任何订单时必须收窄（id = -1）而不是回落成全量
        assertTrue(pageCaptor.getValue().getSqlSegment().contains("id ="),
                "核销码无命中必须收窄：" + pageCaptor.getValue().getSqlSegment());
    }

    private static OrderQuery codeQuery(String code) {
        OrderQuery query = new OrderQuery();
        query.setVerifyCode(code);
        return query;
    }

    @Test
    @DisplayName("订单详情：取不到记录返回 404，不返回空壳")
    void getOrderRejectsMissingRecord() {
        when(orderMapper.selectById(99L)).thenReturn(null);

        BusinessException error = assertThrows(BusinessException.class, () -> service.getOrder(99L));
        assertEquals(404, error.getCode());
    }

    @Test
    @DisplayName("核销码列表：批量回带预约状态，无预约的留空而不是 0")
    void listVerificationsCarriesAppointmentStatus() {
        GroupbuyVerification code = new GroupbuyVerification();
        code.setId(5L);
        code.setVerifyCode("VC001");
        code.setUserPhone("13800008000");
        Page<GroupbuyVerification> page = new Page<>(1, 20);
        page.setRecords(List.of(code));
        page.setTotal(1);
        when(verificationMapper.selectPage(any(), any())).thenReturn(page);
        Map<String, Object> agg = new LinkedHashMap<>();
        agg.put("code_count", 1L);
        agg.put("unused_count", 1L);
        when(verificationMapper.selectMaps(any())).thenReturn(List.of(agg));
        GroupbuyAppointment hit = new GroupbuyAppointment();
        hit.setVerifyCode("VC001");
        hit.setAppointmentStatus(2);
        when(appointmentMapper.selectList(any())).thenReturn(List.of(hit));

        var result = service.listVerifications(new VerificationQuery());

        assertEquals(2, result.getRecords().stream().map(VerificationVO::getAppointmentStatus).toList().get(0));
        assertEquals(1, result.getStats().get("unusedCount").intValue());
        // 未提供的统计键必须补 0，前端拿 undefined 会让卡片显示 NaN
        assertTrue(result.getStats().containsKey("refundedCount"));
        assertEquals(BigDecimal.ZERO, result.getStats().get("refundedCount"));
    }

    @Test
    @DisplayName("预约单列表：页大小超过上限被夹到 200，避免台账入口变成拖库口")
    void listAppointmentsClampsPageSize() {
        Page<GroupbuyAppointment> page = new Page<>(1, 200);
        page.setRecords(List.of());
        page.setTotal(0);
        when(appointmentMapper.selectPage(any(), any())).thenReturn(page);
        when(appointmentMapper.selectMaps(any())).thenReturn(List.of());
        AppointmentQuery query = new AppointmentQuery();
        query.setPage(3);
        query.setPageSize(5000);

        service.listAppointments(query);

        ArgumentCaptor<Page<GroupbuyAppointment>> captor = ArgumentCaptor.forClass(Page.class);
        verify(appointmentMapper).selectPage(captor.capture(), any());
        assertEquals(200, captor.getValue().getSize());
        assertEquals(3, captor.getValue().getCurrent());
    }

    @Test
    @DisplayName("评价列表：命中词只算启用中的高频词，停用词不再出现")
    void listReviewsOnlyCountsEnabledKeywords() {
        GroupbuyReview review = new GroupbuyReview();
        review.setId(7L);
        review.setOrderNo("GB20261201001");
        review.setContent("份量很足，服務太差了");
        review.setScoreTotal(2);
        Page<GroupbuyReview> page = new Page<>(1, 20);
        page.setRecords(List.of(review));
        page.setTotal(1);
        when(reviewMapper.selectPage(any(), any())).thenReturn(page);
        when(reviewMapper.selectMaps(any())).thenReturn(List.of());
        GroupbuyReviewKeyword active = keyword(1L, "服務太差", 1, 1);
        GroupbuyReviewKeyword absent = keyword(3L, "環境安靜", 5, 1);
        // 停用词「份量」其实命中正文，但它不会被启用词查询返回——用 thenAnswer 把这条 SQL 条件钉住
        GroupbuyReviewKeyword off = keyword(2L, "份量", 9, 2);
        when(keywordMapper.selectList(any())).thenAnswer(invocation -> {
            QueryWrapper<GroupbuyReviewKeyword> wrapper = invocation.getArgument(0);
            assertTrue(wrapper.getSqlSegment().contains("status ="),
                    "高频词必须只取启用中的，否则停用词会重新污染命中列：" + wrapper.getSqlSegment());
            return List.of(active, absent, off).stream()
                    .filter(item -> Integer.valueOf(1).equals(item.getStatus()))
                    .toList();
        });

        var result = service.listReviews(new ReviewQuery());

        // 只留真命中的词：启用但未命中的不给，停用即使命中也不给
        assertEquals(List.of("服務太差"), result.getRecords().get(0).getHitKeywords());
    }

    @Test
    @DisplayName("高频词：词面含 % 时按包含判定，不被当成 SQL 通配符统计出全表")
    void createKeywordTreatsPercentAsLiteral() {
        when(keywordMapper.selectCount(any())).thenReturn(0L);
        GroupbuyReview first = new GroupbuyReview();
        first.setContent("打 5 折 100% 推薦");
        GroupbuyReview second = new GroupbuyReview();
        second.setContent("不會再來了");
        when(reviewMapper.selectList(any())).thenReturn(List.of(first, second));

        KeywordVO created = service.createKeyword(keywordRequest("100%", 1));

        assertEquals(1, created.getHitCount());
        assertEquals("100%", created.getKeyword());
        assertEquals("運營主管", created.getUpdatedBy());
        ArgumentCaptor<GroupbuyReviewKeyword> captor = ArgumentCaptor.forClass(GroupbuyReviewKeyword.class);
        verify(keywordMapper).insert(captor.capture());
        assertEquals(1, captor.getValue().getHitCount());
    }

    @Test
    @DisplayName("高频词：空词、超长、非法状态、重名一律 422")
    void createKeywordRejectsInvalidInput() {
        assertBusiness(422, () -> service.createKeyword(keywordRequest("  ", 1)));
        assertBusiness(422, () -> service.createKeyword(keywordRequest("字".repeat(51), 1)));
        when(keywordMapper.selectCount(any())).thenReturn(0L);
        assertBusiness(422, () -> service.createKeyword(keywordRequest("服務差", 9)));
        when(keywordMapper.selectCount(any())).thenReturn(1L);
        assertBusiness(422, () -> service.createKeyword(keywordRequest("服務差", 1)));
        verify(keywordMapper, never()).insert(any(GroupbuyReviewKeyword.class));
    }

    @Test
    @DisplayName("高频词：改名必须重算命中数，未改名不重算")
    void updateKeywordRecomputesHitsOnlyOnRename() {
        GroupbuyReviewKeyword stored = keyword(3L, "舊詞", 4, 1);
        when(keywordMapper.selectById(3L)).thenReturn(stored);
        when(keywordMapper.selectCount(any())).thenReturn(0L);
        when(reviewMapper.selectList(any())).thenReturn(List.of(review("新詞命中測試")));

        service.updateKeyword(3L, keywordRequest("舊詞", 2));
        verify(reviewMapper, never()).selectList(any());

        service.updateKeyword(3L, keywordRequest("新詞", null));
        ArgumentCaptor<GroupbuyReviewKeyword> captor = ArgumentCaptor.forClass(GroupbuyReviewKeyword.class);
        verify(keywordMapper, times(2)).updateById(captor.capture());
        assertEquals(1, captor.getValue().getHitCount());
    }

    @Test
    @DisplayName("高频词：状态切换只接受 1/2，删除前必须存在")
    void keywordStatusAndDeleteAreGuarded() {
        when(keywordMapper.selectById(4L)).thenReturn(keyword(4L, "服務差", 2, 1));
        assertBusiness(422, () -> service.setKeywordStatus(4L, 7));
        assertEquals(2, service.setKeywordStatus(4L, 2).getStatus());

        when(keywordMapper.selectById(55L)).thenReturn(null);
        assertBusiness(404, () -> service.deleteKeyword(55L));
        verify(keywordMapper, never()).deleteById(55L);
    }

    // ---------------- 造数与断言小工具 ----------------

    private static GroupbuyReviewKeyword keyword(long id, String text, int hits, Integer status) {
        GroupbuyReviewKeyword entity = new GroupbuyReviewKeyword();
        entity.setId(id);
        entity.setKeyword(text);
        entity.setHitCount(hits);
        entity.setStatus(status);
        return entity;
    }

    private static GroupbuyReview review(String content) {
        GroupbuyReview review = new GroupbuyReview();
        review.setContent(content);
        return review;
    }

    private static KeywordRequest keywordRequest(String text, Integer status) {
        KeywordRequest request = new KeywordRequest();
        request.setKeyword(text);
        request.setStatus(status);
        return request;
    }

    private static void assertBusiness(int code, Runnable action) {
        BusinessException error = assertThrows(BusinessException.class, action::run);
        assertEquals(code, error.getCode());
    }
}
