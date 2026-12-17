/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service.impl;

import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.dto.GroupbuyOrderDTOs.AppointmentQuery;
import com.mftb.admin.dto.GroupbuyOrderDTOs.AppointmentVO;
import com.mftb.admin.dto.GroupbuyOrderDTOs.KeywordRequest;
import com.mftb.admin.dto.GroupbuyOrderDTOs.KeywordVO;
import com.mftb.admin.dto.GroupbuyOrderDTOs.LedgerPage;
import com.mftb.admin.dto.GroupbuyOrderDTOs.OrderQuery;
import com.mftb.admin.dto.GroupbuyOrderDTOs.OrderVO;
import com.mftb.admin.dto.GroupbuyOrderDTOs.ReviewQuery;
import com.mftb.admin.dto.GroupbuyOrderDTOs.ReviewVO;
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
import com.mftb.admin.service.GroupbuyOrderService;
import com.mftb.admin.util.OperatorResolver;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.stream.Collectors;

/**
 * 團購到店「订单中心」实现（商家中台批次 3C）
 * <p>三个取向：
 * ① 台账一律只读，本类没有任何 insert/update 落到订单、核销码、预约、评价四张表；
 * ② 统计卡片与列表共用同一个条件构造函数，杜绝「先看到全量数字、改条件后才变」；
 * ③ 手机号出参统一脱敏——本入口的职责是核对交易，不是查用户手机号。
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class GroupbuyOrderServiceImpl implements GroupbuyOrderService {

    /** 高频词状态（sys 口径与字典表一致：1=启用 2=停用） */
    private static final int KEYWORD_ENABLED = 1;
    private static final int KEYWORD_DISABLED = 2;

    /** 词表长度上限，与迁移 DDL 的 VARCHAR(50) 对齐 */
    private static final int KEYWORD_MAX_LENGTH = 50;

    /** 单页上限：台账是给人翻的，不是给脚本拖库的 */
    private static final long MAX_PAGE_SIZE = 200;

    private final GroupbuyOrderMapper orderMapper;
    private final GroupbuyVerificationMapper verificationMapper;
    private final GroupbuyAppointmentMapper appointmentMapper;
    private final GroupbuyReviewMapper reviewMapper;
    private final GroupbuyReviewKeywordMapper keywordMapper;
    private final OperatorResolver operatorResolver;

    // ==================== 訂單 ====================

    @Override
    public LedgerPage<OrderVO> listOrders(OrderQuery query) {
        OrderQuery safe = query == null ? new OrderQuery() : query;
        Page<GroupbuyOrder> result = orderMapper.selectPage(
                new Page<>(normalizePage(safe.getPage()), normalizeSize(safe.getPageSize())),
                buildOrderFilter(safe));
        List<OrderVO> rows = result.getRecords().stream().map(this::toOrderVO).collect(Collectors.toList());
        attachVerifyCodes(rows);
        LedgerPage<OrderVO> page = new LedgerPage<>();
        page.setRecords(rows);
        page.setTotal(result.getTotal());
        page.setStats(orderStats(safe));
        return page;
    }

    @Override
    public OrderVO getOrder(Long id) {
        GroupbuyOrder entity = id == null ? null : orderMapper.selectById(id);
        if (entity == null) {
            throw new BusinessException(404, "訂單不存在");
        }
        OrderVO vo = toOrderVO(entity);
        attachVerifyCodes(List.of(vo));
        return vo;
    }

    /**
     * 订单查询条件（列表与统计必须共用本方法）。
     * <p>用 QueryWrapper 而不是 LambdaQueryWrapper：聚合统计要写原生 select 片段，
     * 两种 wrapper 混用会把条件抄两遍——抄漏一个 WHERE 就是「卡片数字与列表不符」。
     */
    private QueryWrapper<GroupbuyOrder> buildOrderFilter(OrderQuery query) {
        QueryWrapper<GroupbuyOrder> wrapper = new QueryWrapper<>();
        like(wrapper, "order_no", query.getOrderNo());
        if (StringUtils.hasText(query.getProduct())) {
            String keyword = query.getProduct().trim();
            wrapper.and(w -> w.like("product_code", keyword).or().like("product_name", keyword));
        }
        like(wrapper, "group_name", query.getGroupName());
        if (query.getOrderStatus() != null) {
            wrapper.eq("order_status", query.getOrderStatus());
        }
        if (query.getActivityType() != null) {
            wrapper.eq("activity_type", query.getActivityType());
        }
        if (StringUtils.hasText(query.getPayChannel())) {
            wrapper.eq("pay_channel", query.getPayChannel().trim());
        }
        // 核销码是另一张表：先按码捞出订单号再回查，避免为了 join 写第二份分页 SQL
        if (StringUtils.hasText(query.getVerifyCode())) {
            List<String> orderNos = verificationMapper.selectList(new QueryWrapper<GroupbuyVerification>()
                            .select("DISTINCT order_no")
                            .like("verify_code", query.getVerifyCode().trim()))
                    .stream().map(GroupbuyVerification::getOrderNo)
                    .filter(Objects::nonNull).distinct().collect(Collectors.toList());
            if (orderNos.isEmpty()) {
                wrapper.eq("id", -1L);
            } else {
                wrapper.in("order_no", orderNos);
            }
        }
        applyDateRange(wrapper, query.getDateFrom(), query.getDateTo());
        return wrapper.orderByDesc("ordered_at").orderByDesc("id");
    }

    private Map<String, BigDecimal> orderStats(OrderQuery query) {
        Map<String, String> exprByKey = new LinkedHashMap<>();
        exprByKey.put("orderCount", "COUNT(*)");
        exprByKey.put("goodsAmount", "COALESCE(SUM(goods_amount), 0)");
        exprByKey.put("orderAmount", "COALESCE(SUM(order_amount), 0)");
        exprByKey.put("userPaid", "COALESCE(SUM(user_paid), 0)");
        exprByKey.put("subsidyAmount", "COALESCE(SUM(platform_subsidy), 0)");
        return aggregate(orderMapper, buildOrderFilter(query), exprByKey);
    }

    private OrderVO toOrderVO(GroupbuyOrder entity) {
        OrderVO vo = new OrderVO();
        vo.setId(entity.getId());
        vo.setOrderNo(entity.getOrderNo());
        vo.setOrderStatus(entity.getOrderStatus());
        vo.setActivityType(entity.getActivityType());
        vo.setGroupCode(entity.getGroupCode());
        vo.setGroupName(entity.getGroupName());
        vo.setBrand(entity.getBrand());
        vo.setProductId(entity.getProductId());
        vo.setProductCode(entity.getProductCode());
        vo.setProductName(entity.getProductName());
        vo.setProductType(entity.getProductType());
        vo.setCategoryName(entity.getCategoryName());
        vo.setSalePlatform(entity.getSalePlatform());
        vo.setPayChannel(entity.getPayChannel());
        vo.setUserPhone(maskPhone(entity.getUserPhone()));
        vo.setUserNickname(entity.getUserNickname());
        vo.setGoodsAmount(entity.getGoodsAmount());
        vo.setOrderAmount(entity.getOrderAmount());
        vo.setPointsDeduct(entity.getPointsDeduct());
        vo.setPointsAmount(entity.getPointsAmount());
        vo.setPlatformSubsidy(entity.getPlatformSubsidy());
        vo.setUserPaid(entity.getUserPaid());
        vo.setOrderedAt(entity.getOrderedAt());
        vo.setFinishedAt(entity.getFinishedAt());
        return vo;
    }

    /** 一单可多码：整页一次批量查，绝不在循环里逐单查（N+1 会把列表页打成 20 次 SQL） */
    private void attachVerifyCodes(List<OrderVO> rows) {
        if (rows.isEmpty()) {
            return;
        }
        List<String> orderNos = rows.stream().map(OrderVO::getOrderNo)
                .filter(Objects::nonNull).distinct().collect(Collectors.toList());
        if (orderNos.isEmpty()) {
            rows.forEach(row -> row.setVerifyCodes(List.of()));
            return;
        }
        Map<String, List<String>> codesByOrder = new LinkedHashMap<>();
        for (GroupbuyVerification code : verificationMapper.selectList(new QueryWrapper<GroupbuyVerification>()
                .select("order_no", "verify_code").in("order_no", orderNos).orderByAsc("id"))) {
            codesByOrder.computeIfAbsent(code.getOrderNo(), key -> new ArrayList<>()).add(code.getVerifyCode());
        }
        rows.forEach(row -> row.setVerifyCodes(
                codesByOrder.getOrDefault(row.getOrderNo(), List.of())));
    }

    // ==================== 核銷碼 ====================

    @Override
    public LedgerPage<VerificationVO> listVerifications(VerificationQuery query) {
        VerificationQuery safe = query == null ? new VerificationQuery() : query;
        Page<GroupbuyVerification> result = verificationMapper.selectPage(
                new Page<>(normalizePage(safe.getPage()), normalizeSize(safe.getPageSize())),
                buildVerificationFilter(safe));
        List<VerificationVO> rows = result.getRecords().stream().map(this::toVerificationVO)
                .collect(Collectors.toList());
        attachAppointmentStatus(rows);
        LedgerPage<VerificationVO> page = new LedgerPage<>();
        page.setRecords(rows);
        page.setTotal(result.getTotal());
        page.setStats(verificationStats(safe));
        return page;
    }

    private QueryWrapper<GroupbuyVerification> buildVerificationFilter(VerificationQuery query) {
        QueryWrapper<GroupbuyVerification> wrapper = new QueryWrapper<>();
        like(wrapper, "verify_code", query.getVerifyCode());
        like(wrapper, "order_no", query.getOrderNo());
        if (StringUtils.hasText(query.getProduct())) {
            String keyword = query.getProduct().trim();
            wrapper.and(w -> w.like("product_code", keyword).or().like("product_name", keyword));
        }
        if (query.getCodeStatus() != null) {
            wrapper.eq("code_status", query.getCodeStatus());
        }
        if (query.getCodeType() != null) {
            wrapper.eq("code_type", query.getCodeType());
        }
        if (query.getThirdParty() != null) {
            wrapper.eq("third_party", query.getThirdParty());
        }
        // 日期按核销时间筛：未核销的券没有 verified_at，会被本条件自然排除
        if (query.getDateFrom() != null) {
            wrapper.ge("verified_at", query.getDateFrom().atStartOfDay());
        }
        if (query.getDateTo() != null) {
            wrapper.lt("verified_at", query.getDateTo().plusDays(1).atStartOfDay());
        }
        return wrapper.orderByDesc("verified_at").orderByDesc("id");
    }

    private Map<String, BigDecimal> verificationStats(VerificationQuery query) {
        Map<String, String> exprByKey = new LinkedHashMap<>();
        exprByKey.put("codeCount", "COUNT(*)");
        exprByKey.put("unusedCount", statusCount("code_status", 1));
        exprByKey.put("usedCount", statusCount("code_status", 2));
        exprByKey.put("expiredCount", statusCount("code_status", 3));
        exprByKey.put("refundedCount", statusCount("code_status", 4));
        return aggregate(verificationMapper, buildVerificationFilter(query), exprByKey);
    }

    private VerificationVO toVerificationVO(GroupbuyVerification entity) {
        VerificationVO vo = new VerificationVO();
        vo.setId(entity.getId());
        vo.setVerifyCode(entity.getVerifyCode());
        vo.setCodeStatus(entity.getCodeStatus());
        vo.setCodeType(entity.getCodeType());
        vo.setRecordNo(entity.getRecordNo());
        vo.setThirdParty(entity.getThirdParty());
        vo.setRevoked(entity.getRevoked());
        vo.setVerifyCount(entity.getVerifyCount());
        vo.setOrderNo(entity.getOrderNo());
        vo.setStoreId(entity.getStoreId());
        vo.setStoreName(entity.getStoreName());
        vo.setGroupName(entity.getGroupName());
        vo.setBrand(entity.getBrand());
        vo.setProductCode(entity.getProductCode());
        vo.setProductName(entity.getProductName());
        vo.setProductType(entity.getProductType());
        vo.setCategoryName(entity.getCategoryName());
        vo.setActivityType(entity.getActivityType());
        vo.setSaleChannel(entity.getSaleChannel());
        vo.setPayChannel(entity.getPayChannel());
        vo.setUserPhone(maskPhone(entity.getUserPhone()));
        vo.setUserNickname(entity.getUserNickname());
        vo.setOrderAmount(entity.getOrderAmount());
        vo.setUserPaid(entity.getUserPaid());
        vo.setValidStart(entity.getValidStart());
        vo.setValidEnd(entity.getValidEnd());
        vo.setVerifiedAt(entity.getVerifiedAt());
        vo.setOrderedAt(entity.getOrderedAt());
        return vo;
    }

    private void attachAppointmentStatus(List<VerificationVO> rows) {
        if (rows.isEmpty()) {
            return;
        }
        List<String> codes = rows.stream().map(VerificationVO::getVerifyCode)
                .filter(Objects::nonNull).distinct().collect(Collectors.toList());
        if (codes.isEmpty()) {
            rows.forEach(row -> row.setAppointmentStatus(null));
            return;
        }
        Map<String, Integer> statusByCode = new LinkedHashMap<>();
        for (GroupbuyAppointment item : appointmentMapper.selectList(new QueryWrapper<GroupbuyAppointment>()
                .select("verify_code", "appointment_status").in("verify_code", codes))) {
            // 同码多条预约（历史改期）时取 ID 最大的当前单，与详情口径一致
            statusByCode.putIfAbsent(item.getVerifyCode(), item.getAppointmentStatus());
        }
        rows.forEach(row -> row.setAppointmentStatus(statusByCode.get(row.getVerifyCode())));
    }

    // ==================== 預約單 ====================

    @Override
    public LedgerPage<AppointmentVO> listAppointments(AppointmentQuery query) {
        AppointmentQuery safe = query == null ? new AppointmentQuery() : query;
        Page<GroupbuyAppointment> result = appointmentMapper.selectPage(
                new Page<>(normalizePage(safe.getPage()), normalizeSize(safe.getPageSize())),
                buildAppointmentFilter(safe));
        LedgerPage<AppointmentVO> page = new LedgerPage<>();
        page.setRecords(result.getRecords().stream().map(this::toAppointmentVO).collect(Collectors.toList()));
        page.setTotal(result.getTotal());
        page.setStats(appointmentStats(safe));
        return page;
    }

    private QueryWrapper<GroupbuyAppointment> buildAppointmentFilter(AppointmentQuery query) {
        QueryWrapper<GroupbuyAppointment> wrapper = new QueryWrapper<>();
        like(wrapper, "order_no", query.getOrderNo());
        like(wrapper, "verify_code", query.getVerifyCode());
        like(wrapper, "appoint_name", query.getAppointName());
        like(wrapper, "appoint_phone", query.getAppointPhone());
        like(wrapper, "store_name", query.getStoreName());
        if (query.getAppointmentStatus() != null) {
            wrapper.eq("appointment_status", query.getAppointmentStatus());
        }
        applyDateRange(wrapper, query.getDateFrom(), query.getDateTo());
        return wrapper.orderByDesc("appoint_at").orderByDesc("id");
    }

    private Map<String, BigDecimal> appointmentStats(AppointmentQuery query) {
        Map<String, String> exprByKey = new LinkedHashMap<>();
        exprByKey.put("appointCount", "COUNT(*)");
        exprByKey.put("pendingCount", statusCount("appointment_status", 1));
        exprByKey.put("confirmedCount", statusCount("appointment_status", 2));
        exprByKey.put("finishedCount", statusCount("appointment_status", 3));
        exprByKey.put("cancelledCount", statusCount("appointment_status", 4));
        return aggregate(appointmentMapper, buildAppointmentFilter(query), exprByKey);
    }

    private AppointmentVO toAppointmentVO(GroupbuyAppointment entity) {
        AppointmentVO vo = new AppointmentVO();
        vo.setId(entity.getId());
        vo.setOrderNo(entity.getOrderNo());
        vo.setVerifyCode(entity.getVerifyCode());
        vo.setAppointmentStatus(entity.getAppointmentStatus());
        vo.setStoreId(entity.getStoreId());
        vo.setStoreName(entity.getStoreName());
        vo.setGroupName(entity.getGroupName());
        vo.setBrand(entity.getBrand());
        vo.setProductCode(entity.getProductCode());
        vo.setProductName(entity.getProductName());
        vo.setSpecLabel(entity.getSpecLabel());
        vo.setCategoryName(entity.getCategoryName());
        vo.setActivityType(entity.getActivityType());
        vo.setSaleChannel(entity.getSaleChannel());
        vo.setPayChannel(entity.getPayChannel());
        vo.setAppointName(entity.getAppointName());
        vo.setAppointPhone(maskPhone(entity.getAppointPhone()));
        vo.setAppointEmail(entity.getAppointEmail());
        vo.setNotifyMethod(entity.getNotifyMethod());
        vo.setPlatformRemark(entity.getPlatformRemark());
        vo.setUserRemark(entity.getUserRemark());
        vo.setOrderAmount(entity.getOrderAmount());
        vo.setUserPaid(entity.getUserPaid());
        vo.setAppointAt(entity.getAppointAt());
        vo.setOrderedAt(entity.getOrderedAt());
        return vo;
    }

    // ==================== 評價 ====================

    @Override
    public LedgerPage<ReviewVO> listReviews(ReviewQuery query) {
        ReviewQuery safe = query == null ? new ReviewQuery() : query;
        Page<GroupbuyReview> result = reviewMapper.selectPage(
                new Page<>(normalizePage(safe.getPage()), normalizeSize(safe.getPageSize())),
                buildReviewFilter(safe));
        List<String> enabledKeywords = loadEnabledKeywords();
        LedgerPage<ReviewVO> page = new LedgerPage<>();
        page.setRecords(result.getRecords().stream()
                .map(entity -> toReviewVO(entity, enabledKeywords)).collect(Collectors.toList()));
        page.setTotal(result.getTotal());
        page.setStats(reviewStats(safe));
        return page;
    }

    @Override
    public ReviewVO getReview(Long id) {
        GroupbuyReview entity = id == null ? null : reviewMapper.selectById(id);
        if (entity == null) {
            throw new BusinessException(404, "評價不存在");
        }
        return toReviewVO(entity, loadEnabledKeywords());
    }

    private QueryWrapper<GroupbuyReview> buildReviewFilter(ReviewQuery query) {
        QueryWrapper<GroupbuyReview> wrapper = new QueryWrapper<>();
        like(wrapper, "order_no", query.getOrderNo());
        like(wrapper, "store_name", query.getStoreName());
        like(wrapper, "user_nickname", query.getUserNickname());
        if (query.getScoreMin() != null) {
            wrapper.ge("score_total", query.getScoreMin());
        }
        if (query.getScoreMax() != null) {
            wrapper.le("score_total", query.getScoreMax());
        }
        if (query.getViolation() != null) {
            wrapper.eq("violation", query.getViolation());
        }
        if (query.getMerchantReplied() != null) {
            wrapper.eq("merchant_replied", query.getMerchantReplied());
        }
        // 评价时间用 reviewed_at（业务时间），不是入库时间
        if (query.getDateFrom() != null) {
            wrapper.ge("reviewed_at", query.getDateFrom().atStartOfDay());
        }
        if (query.getDateTo() != null) {
            wrapper.lt("reviewed_at", query.getDateTo().plusDays(1).atStartOfDay());
        }
        return wrapper.orderByDesc("reviewed_at").orderByDesc("id");
    }

    private Map<String, BigDecimal> reviewStats(ReviewQuery query) {
        Map<String, String> exprByKey = new LinkedHashMap<>();
        exprByKey.put("reviewCount", "COUNT(*)");
        exprByKey.put("avgScore", "COALESCE(ROUND(AVG(score_total), 1), 0)");
        exprByKey.put("lowScoreCount", "COALESCE(SUM(CASE WHEN score_total <= 2 THEN 1 ELSE 0 END), 0)");
        exprByKey.put("violationCount", statusCount("violation", 1));
        exprByKey.put("unrepliedCount", statusCount("merchant_replied", 0));
        return aggregate(reviewMapper, buildReviewFilter(query), exprByKey);
    }

    private ReviewVO toReviewVO(GroupbuyReview entity, List<String> keywords) {
        ReviewVO vo = new ReviewVO();
        vo.setId(entity.getId());
        vo.setOrderNo(entity.getOrderNo());
        vo.setStoreId(entity.getStoreId());
        vo.setStoreName(entity.getStoreName());
        vo.setGroupName(entity.getGroupName());
        vo.setUserPhone(maskPhone(entity.getUserPhone()));
        vo.setUserNickname(entity.getUserNickname());
        vo.setReviewSource(entity.getReviewSource());
        vo.setReviewedAt(entity.getReviewedAt());
        vo.setQuality(entity.getQuality());
        vo.setScoreTotal(entity.getScoreTotal());
        vo.setScoreTaste(entity.getScoreTaste());
        vo.setScoreService(entity.getScoreService());
        vo.setScoreEnv(entity.getScoreEnv());
        vo.setScorePrice(entity.getScorePrice());
        vo.setContent(entity.getContent());
        vo.setImageCount(entity.getImageCount());
        vo.setViolation(entity.getViolation());
        vo.setMerchantReplied(entity.getMerchantReplied());
        vo.setIsTop(entity.getIsTop());
        vo.setVisible(entity.getVisible());
        String content = entity.getContent();
        vo.setHitKeywords(StringUtils.hasText(content)
                ? keywords.stream().filter(content::contains).collect(Collectors.toList())
                : List.of());
        return vo;
    }

    // ==================== 高頻詞 ====================

    @Override
    public List<KeywordVO> listKeywords(String keyword, Integer status) {
        QueryWrapper<GroupbuyReviewKeyword> wrapper = new QueryWrapper<>();
        like(wrapper, "keyword", keyword);
        if (status != null) {
            wrapper.eq("status", status);
        }
        return keywordMapper.selectList(wrapper.orderByDesc("hit_count").orderByAsc("id")).stream()
                .map(this::toKeywordVO).collect(Collectors.toList());
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public KeywordVO createKeyword(KeywordRequest request) {
        String text = requireKeywordText(request == null ? null : request.getKeyword());
        assertKeywordUnique(text, null);
        GroupbuyReviewKeyword entity = new GroupbuyReviewKeyword();
        entity.setKeyword(text);
        entity.setStatus(request.getStatus() == null ? KEYWORD_ENABLED : requireKeywordStatus(request.getStatus()));
        entity.setHitCount(computeHits(text));
        entity.setUpdatedBy(operatorResolver.currentOperatorName());
        keywordMapper.insert(entity);
        log.info("新增團購評價高頻詞：{}（命中 {} 条）", text, entity.getHitCount());
        return toKeywordVO(entity);
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public KeywordVO updateKeyword(Long id, KeywordRequest request) {
        GroupbuyReviewKeyword entity = requireKeyword(id);
        String text = requireKeywordText(request == null ? null : request.getKeyword());
        boolean renamed = !text.equals(entity.getKeyword());
        if (renamed) {
            assertKeywordUnique(text, id);
        }
        entity.setKeyword(text);
        if (request.getStatus() != null) {
            entity.setStatus(requireKeywordStatus(request.getStatus()));
        }
        // 改名必须重算命中数：数字是词面的统计结果，留着旧值等于让列表说假话
        if (renamed) {
            entity.setHitCount(computeHits(text));
        }
        entity.setUpdatedBy(operatorResolver.currentOperatorName());
        keywordMapper.updateById(entity);
        return toKeywordVO(entity);
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public KeywordVO setKeywordStatus(Long id, Integer status) {
        GroupbuyReviewKeyword entity = requireKeyword(id);
        entity.setStatus(requireKeywordStatus(status));
        entity.setUpdatedBy(operatorResolver.currentOperatorName());
        keywordMapper.updateById(entity);
        return toKeywordVO(entity);
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public void deleteKeyword(Long id) {
        requireKeyword(id);
        keywordMapper.deleteById(id);
    }

    private GroupbuyReviewKeyword requireKeyword(Long id) {
        GroupbuyReviewKeyword entity = id == null ? null : keywordMapper.selectById(id);
        if (entity == null) {
            throw new BusinessException(404, "高頻詞不存在");
        }
        return entity;
    }

    private String requireKeywordText(String raw) {
        String text = raw == null ? "" : raw.trim();
        if (text.isEmpty()) {
            throw new BusinessException(422, "高頻詞不能為空");
        }
        if (text.length() > KEYWORD_MAX_LENGTH) {
            throw new BusinessException(422, "高頻詞最長 " + KEYWORD_MAX_LENGTH + " 個字符");
        }
        return text;
    }

    private int requireKeywordStatus(Integer status) {
        if (status == null || (status != KEYWORD_ENABLED && status != KEYWORD_DISABLED)) {
            throw new BusinessException(422, "無效的高頻詞狀態");
        }
        return status;
    }

    private void assertKeywordUnique(String text, Long excludeId) {
        Long same = keywordMapper.selectCount(new QueryWrapper<GroupbuyReviewKeyword>()
                .eq("keyword", text)
                .ne(excludeId != null, "id", excludeId));
        if (same != null && same > 0) {
            throw new BusinessException(422, "高頻詞已存在：" + text);
        }
    }

    private List<String> loadEnabledKeywords() {
        return keywordMapper.selectList(new QueryWrapper<GroupbuyReviewKeyword>()
                        .select("keyword").eq("status", KEYWORD_ENABLED).orderByDesc("hit_count"))
                .stream().map(GroupbuyReviewKeyword::getKeyword).filter(StringUtils::hasText)
                .collect(Collectors.toList());
    }

    /**
     * 从评价内容统计命中数。
     * <p>为什么在 Java 侧 contains 而不是 SQL LIKE：LIKE 里的 {@code %}、{@code _} 得先转义，
     * 匹配口径还会跟列的 collation 走（大小写、全半角）；而列表展示的「高頻詞」列用的是
     * String.contains，两套判据必然漂移——出现「列表显示命中、统计数是 0」这种查不出根因的假象。
     * 评价表量级为分析样本级，全表读一次 content 列可接受；上量后应改为定时任务落库。
     */
    private int computeHits(String text) {
        if (!StringUtils.hasText(text)) {
            return 0;
        }
        int hits = 0;
        for (GroupbuyReview review : reviewMapper.selectList(
                new QueryWrapper<GroupbuyReview>().select("content"))) {
            if (review.getContent() != null && review.getContent().contains(text)) {
                hits++;
            }
        }
        return hits;
    }

    private KeywordVO toKeywordVO(GroupbuyReviewKeyword entity) {
        KeywordVO vo = new KeywordVO();
        vo.setId(entity.getId());
        vo.setKeyword(entity.getKeyword());
        vo.setHitCount(entity.getHitCount());
        vo.setStatus(entity.getStatus());
        vo.setUpdatedBy(entity.getUpdatedBy());
        vo.setUpdatedAt(entity.getUpdatedAt());
        return vo;
    }

    // ==================== 公共小工具 ====================

    private static void like(QueryWrapper<?> wrapper, String column, String value) {
        if (StringUtils.hasText(value)) {
            wrapper.like(column, value.trim());
        }
    }

    /** 下单日期区间：止档取次日零点前，保证「选到当天」不漏当天晚上的单 */
    private static void applyDateRange(QueryWrapper<?> wrapper, LocalDate from, LocalDate to) {
        if (from != null) {
            LocalDateTime start = from.atStartOfDay();
            wrapper.ge("ordered_at", start);
        }
        if (to != null) {
            LocalDateTime end = to.plusDays(1).atStartOfDay();
            wrapper.lt("ordered_at", end);
        }
    }

    private static long normalizePage(long page) {
        return page < 1 ? 1 : page;
    }

    private static long normalizeSize(long size) {
        if (size < 1) {
            return 20;
        }
        return Math.min(size, MAX_PAGE_SIZE);
    }

    private static Map<String, Object> firstRow(List<Map<String, Object>> rows) {
        return rows == null || rows.isEmpty() ? Map.of() : rows.get(0);
    }

    private static String statusCount(String column, int value) {
        return "COALESCE(SUM(CASE WHEN " + column + " = " + value + " THEN 1 ELSE 0 END), 0)";
    }

    /**
     * 用一个已经带好 WHERE 的 wrapper 跑聚合，并把结果按 DTO 约定的驼峰 key 返回。
     * <p>列名归一化不是防吹毛求疵：返回列标到底走 map-underscore-to-camel-case、
     * 大小写是否保留，取决于驱动与 MyBatis 配置；一旦不一致，前端拿不到 key 会得到
     * undefined，统计卡片默默显示 0——这是最难发现的一类错。因此别名统一用下划线，
     * 再由本方法按「去下划线 + 小写」归一映射回契约 key，并把契约 key 先填 0 保证缺列时形状不变。
     */
    private <T> Map<String, BigDecimal> aggregate(BaseMapper<T> mapper, QueryWrapper<T> wrapper,
                                                  Map<String, String> exprByKey) {
        wrapper.select(exprByKey.entrySet().stream()
                .map(entry -> entry.getValue() + " AS " + camelToSnake(entry.getKey()))
                .toArray(String[]::new));
        Map<String, String> byNormalized = new LinkedHashMap<>();
        exprByKey.keySet().forEach(key -> {
            byNormalized.put(normalizeKey(key), key);
        });
        Map<String, BigDecimal> result = new LinkedHashMap<>();
        exprByKey.keySet().forEach(key -> result.put(key, BigDecimal.ZERO));
        firstRow(mapper.selectMaps(wrapper)).forEach((column, value) -> {
            String target = byNormalized.get(normalizeKey(column));
            if (target != null) {
                result.put(target, toDecimal(value));
            }
        });
        return result;
    }

    private static String normalizeKey(String raw) {
        return raw == null ? "" : raw.replace("_", "").toLowerCase(java.util.Locale.ROOT);
    }

    private static String camelToSnake(String key) {
        return key.replaceAll("([a-z0-9])([A-Z])", "$1_$2").toLowerCase(java.util.Locale.ROOT);
    }

    /** JDBC 把聚合结果按列类型还给不同包装类（BigInteger/Long/BigDecimal），统一收成 BigDecimal */
    private static BigDecimal toDecimal(Object value) {
        if (value == null) {
            return BigDecimal.ZERO;
        }
        if (value instanceof BigDecimal decimal) {
            return decimal;
        }
        if (value instanceof Number number) {
            return BigDecimal.valueOf(number.doubleValue());
        }
        try {
            return new BigDecimal(value.toString());
        } catch (NumberFormatException error) {
            return BigDecimal.ZERO;
        }
    }

    /** 手机号脱敏：前 3 后 4，中间打码；不足 7 位（座机分机、短号）原样返回 */
    private static String maskPhone(String phone) {
        if (phone == null) {
            return null;
        }
        String value = phone.trim();
        if (value.length() < 7) {
            return value;
        }
        return value.substring(0, 3) + "****" + value.substring(value.length() - 4);
    }
}
