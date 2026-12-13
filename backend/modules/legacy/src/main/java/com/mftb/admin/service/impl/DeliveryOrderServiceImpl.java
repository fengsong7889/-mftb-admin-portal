/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service.impl;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.dto.DateTimeFormats;
import com.mftb.admin.dto.DeliveryOrderDTOs.OrderQuery;
import com.mftb.admin.dto.DeliveryOrderDTOs.OrderVO;
import com.mftb.admin.dto.DeliveryOrderDTOs.ProcessStep;
import com.mftb.admin.dto.DeliveryOrderDTOs.RefundQuery;
import com.mftb.admin.dto.DeliveryOrderDTOs.RefundReasonRequest;
import com.mftb.admin.dto.DeliveryOrderDTOs.RefundReasonVO;
import com.mftb.admin.dto.DeliveryOrderDTOs.RefundVO;
import com.mftb.admin.dto.PageResult;
import com.mftb.admin.entity.DeliveryOrder;
import com.mftb.admin.entity.DeliveryRefundOrder;
import com.mftb.admin.entity.DeliveryRefundReason;
import com.mftb.admin.mapper.DeliveryOrderMapper;
import com.mftb.admin.mapper.DeliveryRefundOrderMapper;
import com.mftb.admin.mapper.DeliveryRefundReasonMapper;
import com.mftb.admin.service.DeliveryOrderService;
import com.mftb.admin.util.JsonUtils;
import com.mftb.admin.util.OperatorResolver;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.format.DateTimeParseException;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * 外卖到家订单服务实现（订单/退款单只读台账 + 退款理由配置）
 * <p>筛选一律落在下单快照列上（group_code/store_code 等），不回查门店表：
 * 台账要的是「当时事实」，用当前门店名过滤会让改名后的门店查不到历史订单。
 */
@Service
@RequiredArgsConstructor
public class DeliveryOrderServiceImpl implements DeliveryOrderService {

    /** 状态：1=启用 2=停用（退款理由配置） */
    private static final Set<Integer> REASON_STATUSES = Set.of(1, 2);

    private final DeliveryOrderMapper orderMapper;
    private final DeliveryRefundOrderMapper refundMapper;
    private final DeliveryRefundReasonMapper reasonMapper;
    private final OperatorResolver operatorResolver;

    @Override
    public PageResult<OrderVO> listOrders(OrderQuery query) {
        LocalDateTime from = parseDay(query.getOrderedFrom(), "下單時間起始", true);
        LocalDateTime to = parseDay(query.getOrderedTo(), "下單時間迄止", false);
        if (from != null && to != null && from.isAfter(to)) {
            throw new BusinessException(422, "下單時間起始不得晚於迄止日期");
        }
        LambdaQueryWrapper<DeliveryOrder> wrapper = new LambdaQueryWrapper<>();
        wrapper.eq(query.getChannel() != null, DeliveryOrder::getChannel, query.getChannel());
        wrapper.eq(query.getOrderStatus() != null, DeliveryOrder::getOrderStatus, query.getOrderStatus());
        wrapper.eq(query.getAfterSaleStatus() != null, DeliveryOrder::getAfterSaleStatus, query.getAfterSaleStatus());
        likeIfPresent(wrapper, DeliveryOrder::getOrderNo, query.getOrderNo());
        likeIfPresent(wrapper, DeliveryOrder::getOrderSeq, query.getOrderSeq());
        likeIfPresent(wrapper, DeliveryOrder::getGroupCode, query.getGroupKeyword());
        likeIfPresent(wrapper, DeliveryOrder::getGroupName, query.getGroupKeyword());
        if (StringUtils.hasText(query.getStoreKeyword())) {
            String kw = query.getStoreKeyword().trim();
            wrapper.and(w -> w.like(DeliveryOrder::getStoreName, kw).or().like(DeliveryOrder::getStoreCode, kw));
        }
        if (StringUtils.hasText(query.getUserPhone())) {
            // 只记后几位也能查到：按尾号匹配，不做前缀匹配
            wrapper.like(DeliveryOrder::getUserPhone, query.getUserPhone().trim());
        }
        if (from != null) {
            wrapper.ge(DeliveryOrder::getOrderedAt, from);
        }
        if (to != null) {
            wrapper.le(DeliveryOrder::getOrderedAt, to);
        }
        wrapper.orderByDesc(DeliveryOrder::getOrderedAt).orderByDesc(DeliveryOrder::getId);
        Page<DeliveryOrder> page = new Page<>(PageResult.normalizePage(query.getPage()),
                PageResult.normalizeSize(query.getSize()));
        Page<DeliveryOrder> result = orderMapper.selectPage(page, wrapper);
        List<DeliveryOrder> records = result.getRecords();
        if (records.isEmpty()) {
            return new PageResult<>(List.of(), result.getTotal());
        }
        Map<Long, String> refundNoByOrder = refundNosByOrders(records.stream().map(DeliveryOrder::getId).toList());
        return new PageResult<>(records.stream().map(order -> toOrderVO(order, refundNoByOrder.get(order.getId()))).toList(),
                result.getTotal());
    }

    @Override
    public OrderVO getOrder(Long id) {
        DeliveryOrder order = id == null ? null : orderMapper.selectById(id);
        if (order == null) {
            throw new BusinessException(404, "訂單不存在");
        }
        return toOrderVO(order, refundNosByOrders(List.of(order.getId())).get(order.getId()));
    }

    @Override
    public OrderVO getByOrderNo(String orderNo) {
        if (!StringUtils.hasText(orderNo)) {
            throw new BusinessException(422, "訂單編號不能為空");
        }
        DeliveryOrder order = orderMapper.selectOne(new LambdaQueryWrapper<DeliveryOrder>()
                .eq(DeliveryOrder::getOrderNo, orderNo.trim()).last("LIMIT 1"));
        if (order == null) {
            throw new BusinessException(404, "訂單不存在");
        }
        return getOrder(order.getId());
    }

    @Override
    public PageResult<RefundVO> listRefunds(RefundQuery query) {
        LocalDateTime from = parseDay(query.getAppliedFrom(), "申請時間起始", true);
        LocalDateTime to = parseDay(query.getAppliedTo(), "申請時間迄止", false);
        if (from != null && to != null && from.isAfter(to)) {
            throw new BusinessException(422, "申請時間起始不得晚於迄止日期");
        }
        LambdaQueryWrapper<DeliveryRefundOrder> wrapper = new LambdaQueryWrapper<>();
        wrapper.eq(query.getChannel() != null, DeliveryRefundOrder::getChannel, query.getChannel());
        if (StringUtils.hasText(query.getKeyword())) {
            String kw = query.getKeyword().trim();
            wrapper.and(w -> w.like(DeliveryRefundOrder::getRefundNo, kw)
                    .or().like(DeliveryRefundOrder::getOrderNo, kw)
                    .or().like(DeliveryRefundOrder::getStoreName, kw)
                    .or().like(DeliveryRefundOrder::getGroupName, kw)
                    .or().like(DeliveryRefundOrder::getRefundReason, kw));
        }
        if (from != null) {
            wrapper.ge(DeliveryRefundOrder::getAppliedAt, from);
        }
        if (to != null) {
            wrapper.le(DeliveryRefundOrder::getAppliedAt, to);
        }
        wrapper.orderByDesc(DeliveryRefundOrder::getAppliedAt).orderByDesc(DeliveryRefundOrder::getId);
        Page<DeliveryRefundOrder> page = new Page<>(PageResult.normalizePage(query.getPage()),
                PageResult.normalizeSize(query.getSize()));
        Page<DeliveryRefundOrder> result = refundMapper.selectPage(page, wrapper);
        return new PageResult<>(result.getRecords().stream().map(DeliveryOrderServiceImpl::toRefundVO).toList(),
                result.getTotal());
    }

    @Override
    public RefundVO getRefund(Long id) {
        DeliveryRefundOrder refund = id == null ? null : refundMapper.selectById(id);
        if (refund == null) {
            throw new BusinessException(404, "退款單不存在");
        }
        return toRefundVO(refund);
    }

    @Override
    public List<RefundReasonVO> listRefundReasons(String keyword) {
        LambdaQueryWrapper<DeliveryRefundReason> wrapper = new LambdaQueryWrapper<DeliveryRefundReason>()
                .orderByAsc(DeliveryRefundReason::getSortOrder)
                .orderByDesc(DeliveryRefundReason::getId);
        if (StringUtils.hasText(keyword)) {
            String kw = keyword.trim();
            wrapper.and(w -> w.like(DeliveryRefundReason::getReasonZh, kw)
                    .or().like(DeliveryRefundReason::getReasonEn, kw));
        }
        return reasonMapper.selectList(wrapper).stream().map(DeliveryOrderServiceImpl::toReasonVO).toList();
    }

    @Override
    public RefundReasonVO createRefundReason(RefundReasonRequest request) {
        assertReasonUnique(request.getReasonZh(), null);
        DeliveryRefundReason reason = new DeliveryRefundReason();
        applyReason(reason, request);
        reason.setUpdatedBy(operatorResolver.currentOperatorName());
        reasonMapper.insert(reason);
        return toReasonVO(reason);
    }

    @Override
    public RefundReasonVO updateRefundReason(Long id, RefundReasonRequest request) {
        DeliveryRefundReason reason = requireReason(id);
        assertReasonUnique(request.getReasonZh(), id);
        applyReason(reason, request);
        reason.setUpdatedBy(operatorResolver.currentOperatorName());
        reasonMapper.updateById(reason);
        return toReasonVO(reason);
    }

    @Override
    public RefundReasonVO updateRefundReasonStatus(Long id, Integer status) {
        DeliveryRefundReason reason = requireReason(id);
        if (status == null || !REASON_STATUSES.contains(status)) {
            throw new BusinessException(422, "狀態僅支持 1=啟用、2=停用");
        }
        // 已经是目标状态时不落库：避免只点一次「启用」就在审计里多出一条变更
        if (status.equals(reason.getStatus())) {
            return toReasonVO(reason);
        }
        reason.setStatus(status);
        reason.setUpdatedBy(operatorResolver.currentOperatorName());
        reasonMapper.updateById(reason);
        return toReasonVO(reason);
    }

    @Override
    public void deleteRefundReason(Long id) {
        requireReason(id);
        reasonMapper.deleteById(id);
    }

    private void applyReason(DeliveryRefundReason reason, RefundReasonRequest request) {
        reason.setReasonZh(request.getReasonZh().trim());
        reason.setReasonEn(StringUtils.hasText(request.getReasonEn()) ? request.getReasonEn().trim() : null);
        reason.setLiability(request.getLiability() == null ? 1 : request.getLiability());
        reason.setRefundType(request.getRefundType() == null ? 1 : request.getRefundType());
        reason.setSortOrder(request.getSortOrder() == null ? 0 : request.getSortOrder());
        reason.setStatus(request.getStatus() == null ? 1 : (REASON_STATUSES.contains(request.getStatus())
                ? request.getStatus() : 1));
    }

    private DeliveryRefundReason requireReason(Long id) {
        DeliveryRefundReason reason = id == null ? null : reasonMapper.selectById(id);
        if (reason == null) {
            throw new BusinessException(404, "退款理由不存在");
        }
        return reason;
    }

    private void assertReasonUnique(String reasonZh, Long excludeId) {
        LambdaQueryWrapper<DeliveryRefundReason> wrapper = new LambdaQueryWrapper<DeliveryRefundReason>()
                .eq(DeliveryRefundReason::getReasonZh, reasonZh.trim());
        if (excludeId != null) {
            wrapper.ne(DeliveryRefundReason::getId, excludeId);
        }
        if (reasonMapper.selectCount(wrapper) > 0) {
            throw new BusinessException(422, "退款理由已存在：" + reasonZh.trim());
        }
    }

    /** 一次取回本页订单对应的退款单号，避免每行一次查询 */
    private Map<Long, String> refundNosByOrders(List<Long> orderIds) {
        if (orderIds.isEmpty()) {
            return Map.of();
        }
        List<DeliveryRefundOrder> refunds = refundMapper.selectList(new LambdaQueryWrapper<DeliveryRefundOrder>()
                .select(DeliveryRefundOrder::getId, DeliveryRefundOrder::getOrderId, DeliveryRefundOrder::getRefundNo)
                .in(DeliveryRefundOrder::getOrderId, orderIds)
                .orderByAsc(DeliveryRefundOrder::getId));
        Map<Long, String> result = new HashMap<>();
        for (DeliveryRefundOrder refund : refunds) {
            // 同一订单可能有多次退款，列表只回最新一条，详情页可继续下钻
            result.put(refund.getOrderId(), refund.getRefundNo());
        }
        return result;
    }

    private static void likeIfPresent(LambdaQueryWrapper<DeliveryOrder> wrapper,
                                      com.baomidou.mybatisplus.core.toolkit.support.SFunction<DeliveryOrder, ?> column,
                                      String value) {
        if (StringUtils.hasText(value)) {
            wrapper.like(column, value.trim());
        }
    }

    /** 把 yyyy-MM-dd 解释为当天起点或终点；格式非法直接 422，不静默丢弃筛选条件 */
    private static LocalDateTime parseDay(String text, String label, boolean startOfDay) {
        if (!StringUtils.hasText(text)) {
            return null;
        }
        LocalDate day;
        try {
            day = LocalDate.parse(text.trim());
        } catch (DateTimeParseException e) {
            throw new BusinessException(422, label + "格式應為 yyyy-MM-dd");
        }
        return startOfDay ? day.atStartOfDay() : day.atTime(23, 59, 59);
    }

    private static OrderVO toOrderVO(DeliveryOrder order, String refundNo) {
        OrderVO vo = new OrderVO();
        vo.setId(order.getId());
        vo.setOrderNo(order.getOrderNo());
        vo.setOrderSeq(order.getOrderSeq());
        vo.setGroupId(order.getGroupId());
        vo.setGroupCode(order.getGroupCode());
        vo.setGroupName(order.getGroupName());
        vo.setStoreId(order.getStoreId());
        vo.setStoreCode(order.getStoreCode());
        vo.setStoreName(order.getStoreName());
        vo.setChannel(order.getChannel());
        vo.setBrand(order.getBrand());
        vo.setPreOrder(order.getPreOrder());
        vo.setUserPhone(order.getUserPhone());
        vo.setOrderedAt(DateTimeFormats.of(order.getOrderedAt()));
        vo.setFinishedAt(DateTimeFormats.of(order.getFinishedAt()));
        vo.setAmount(order.getAmount());
        vo.setMerchantDiscount(order.getMerchantDiscount());
        vo.setPlatformDiscount(order.getPlatformDiscount());
        vo.setDeliveryFee(order.getDeliveryFee());
        vo.setFreeDeliveryFee(order.getFreeDeliveryFee());
        vo.setDeliveryMode(order.getDeliveryMode());
        vo.setDeliveryType(order.getDeliveryType());
        vo.setAcceptedAt(DateTimeFormats.of(order.getAcceptedAt()));
        vo.setReadyAt(DateTimeFormats.of(order.getReadyAt()));
        vo.setReadyOvertimeMinutes(order.getReadyOvertimeMinutes());
        vo.setFinishOvertimeMinutes(order.getFinishOvertimeMinutes());
        vo.setOrderStatus(order.getOrderStatus());
        vo.setAfterSaleStatus(order.getAfterSaleStatus());
        vo.setRefundNo(refundNo);
        return vo;
    }

    private static RefundVO toRefundVO(DeliveryRefundOrder refund) {
        RefundVO vo = new RefundVO();
        vo.setId(refund.getId());
        vo.setRefundNo(refund.getRefundNo());
        vo.setOrderId(refund.getOrderId());
        vo.setOrderNo(refund.getOrderNo());
        vo.setGroupId(refund.getGroupId());
        vo.setGroupCode(refund.getGroupCode());
        vo.setGroupName(refund.getGroupName());
        vo.setStoreId(refund.getStoreId());
        vo.setStoreCode(refund.getStoreCode());
        vo.setStoreName(refund.getStoreName());
        vo.setChannel(refund.getChannel());
        vo.setRefundType(refund.getRefundType());
        vo.setRefundReason(refund.getRefundReason());
        vo.setRefundAmount(refund.getRefundAmount());
        vo.setArrivalStatus(refund.getArrivalStatus());
        vo.setAppliedAt(DateTimeFormats.of(refund.getAppliedAt()));
        vo.setFinishedAt(DateTimeFormats.of(refund.getFinishedAt()));
        List<ProcessStep> steps = JsonUtils.parseList(refund.getProcessLog(), ProcessStep.class);
        vo.setProcessLog(steps == null ? List.of() : steps);
        return vo;
    }

    private static RefundReasonVO toReasonVO(DeliveryRefundReason reason) {
        RefundReasonVO vo = new RefundReasonVO();
        vo.setId(reason.getId());
        vo.setReasonZh(reason.getReasonZh());
        vo.setReasonEn(reason.getReasonEn());
        vo.setLiability(reason.getLiability());
        vo.setRefundType(reason.getRefundType());
        vo.setSortOrder(reason.getSortOrder());
        vo.setStatus(reason.getStatus());
        vo.setUpdatedBy(reason.getUpdatedBy());
        vo.setUpdatedAt(DateTimeFormats.of(reason.getUpdatedAt()));
        return vo;
    }
}
