package com.mftb.admin.service.impl;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.common.ResultCode;
import com.mftb.admin.dto.DebtRepaymentDTO;
import com.mftb.admin.dto.FinDebtBillVO;
import com.mftb.admin.dto.FinDebtPageVO;
import com.mftb.admin.dto.FinDebtQuery;
import com.mftb.admin.dto.FinDebtRepaymentVO;
import com.mftb.admin.dto.PageResult;
import com.mftb.admin.entity.FinDebtBill;
import com.mftb.admin.entity.FinDebtRepayment;
import com.mftb.admin.mapper.FinDebtBillMapper;
import com.mftb.admin.mapper.FinDebtRepaymentMapper;
import com.mftb.admin.service.FinDebtService;
import com.mftb.admin.util.FinExtras;
import com.mftb.admin.util.OperatorResolver;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;

/**
 * 欠款对账服务实现
 */
@Service
@RequiredArgsConstructor
public class FinDebtServiceImpl implements FinDebtService {

    /** 账单状态 */
    public static final String STATUS_UNSETTLED = "unsettled";
    public static final String STATUS_SETTLED = "settled";
    public static final String STATUS_TRANSFERRED = "transferred";

    private final FinDebtBillMapper billMapper;
    private final FinDebtRepaymentMapper repaymentMapper;
    private final OperatorResolver operatorResolver;
    private final com.mftb.admin.service.DataScopeService dataScopeService;
    private final com.mftb.admin.service.PermissionService permissionService;

    @Override
    public FinDebtPageVO page(FinDebtQuery query) {
        long p = PageResult.normalizePage(query.getPage());
        long sz = PageResult.normalizeSize(query.getSize());
        Page<FinDebtBill> result = billMapper.selectPage(
                new Page<>(p, sz), buildWrapper(query, true));

        FinDebtPageVO vo = new FinDebtPageVO();
        vo.setRecords(result.getRecords().stream().map(FinDebtBillVO::from).toList());
        vo.setTotal(result.getTotal());
        vo.setCurrencyCode(query.billingCurrency());
        vo.setBrandStats(brandStats(query));
        return vo;
    }

    @Override
    public FinDebtBillVO detail(String billNo) {
        FinDebtBill bill = requireBill(billNo);
        FinDebtBillVO vo = FinDebtBillVO.from(bill);
        vo.setRepayments(loadRepayments(bill.getId()));
        return vo;
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public void addRepayment(String billNo, DebtRepaymentDTO request) {
        FinDebtBill bill = requireBill(billNo, true);
        if (STATUS_TRANSFERRED.equals(bill.getStatus())) {
            throw new BusinessException("該賬單已轉結至存續集團，不可再新增扣款");
        }
        if (!StringUtils.hasText(request.getChannel())) {
            throw new BusinessException("請選擇扣款渠道");
        }
        BigDecimal amount = FinExtras.nonNull(request.getAmount());
        if (amount.scale() > 2) throw new com.mftb.admin.service.support.BillingException(422,"AMOUNT_SCALE_INVALID","還款金額精度超過兩位小數");
        if (bill.getCurrencyCode() == null || bill.getBillingTerritoryCode() == null)
            throw new com.mftb.admin.service.support.BillingException(503,"CURRENCY_SNAPSHOT_REQUIRED","原欠款單幣種快照缺失");
        if (amount.compareTo(BigDecimal.ZERO) <= 0) {
            throw new BusinessException("扣款金額必須大於 0");
        }
        BigDecimal remain = FinExtras.nonNull(bill.getRemainAmount());
        if (amount.compareTo(remain) > 0) {
            throw new BusinessException("扣款金額不能超過剩餘待還 " + remain.toPlainString());
        }

        FinDebtRepayment repayment = new FinDebtRepayment();
        repayment.setBillId(bill.getId());
        repayment.setBillNo(bill.getBillNo());
        repayment.setCurrencyCode(bill.getCurrencyCode());
        repayment.setBillingTerritoryCode(bill.getBillingTerritoryCode());
        repayment.setRepayDate(request.getDate() == null ? LocalDate.now() : request.getDate());
        repayment.setChannel(request.getChannel());
        repayment.setAmount(amount);
        repayment.setRemark(request.getRemark());
        repayment.setOperator(operatorResolver.currentOperatorName());
        repayment.setOperateTime(LocalDateTime.now());
        repayment.setCanDelete(1);
        repaymentMapper.insert(repayment);

        applyPaid(bill, FinExtras.nonNull(bill.getPaidAmount()).add(amount));
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public void deleteRepayment(Long id) {
        FinDebtRepayment repayment = repaymentMapper.selectById(id);
        if (repayment == null) {
            throw new BusinessException(ResultCode.NOT_FOUND.getCode(), "还款记录不存在");
        }
        if (repayment.getCanDelete() != null && repayment.getCanDelete() == 0) {
            throw new BusinessException("系統生成的轉移結算記錄不可刪除");
        }
        FinDebtBill bill = requireBill(repayment.getBillNo(), true);
        // 与新增还款统一先锁父单，再读子行，避免重复删除或与并发新增互相覆盖余额。
        repayment = repaymentMapper.selectOne(new LambdaQueryWrapper<FinDebtRepayment>()
            .eq(FinDebtRepayment::getId,id).eq(FinDebtRepayment::getBillId,bill.getId()).last("FOR UPDATE"));
        if (repayment == null) throw new BusinessException(404,"還款記錄不存在或已刪除");
        if (!java.util.Objects.equals(bill.getCurrencyCode(),repayment.getCurrencyCode())
            || !java.util.Objects.equals(bill.getBillingTerritoryCode(),repayment.getBillingTerritoryCode()))
            throw new com.mftb.admin.service.support.BillingException(422,"CURRENCY_MISMATCH","還款幣種與原欠款單不一致");
        if (repaymentMapper.deleteById(id) != 1) throw new BusinessException(409,"還款記錄已更新，請重新載入");
        applyPaid(bill, FinExtras.nonNull(bill.getPaidAmount()).subtract(FinExtras.nonNull(repayment.getAmount())));
    }

    /** 按已还金额回写账单待还金额与状态 */
    private void applyPaid(FinDebtBill bill, BigDecimal paidAmount) {
        BigDecimal paid = paidAmount.compareTo(BigDecimal.ZERO) > 0 ? paidAmount : BigDecimal.ZERO;
        BigDecimal remain = FinExtras.nonNull(bill.getDebtTotal()).subtract(paid);
        if (remain.compareTo(BigDecimal.ZERO) < 0) {
            remain = BigDecimal.ZERO;
        }
        bill.setPaidAmount(FinExtras.round2(paid));
        bill.setRemainAmount(FinExtras.round2(remain));
        // 已转结账单不因还款记录变动改变状态
        if (!STATUS_TRANSFERRED.equals(bill.getStatus())) {
            bill.setStatus(remain.compareTo(BigDecimal.ZERO) <= 0 ? STATUS_SETTLED : STATUS_UNSETTLED);
        }
        billMapper.updateById(bill);
    }

    private List<FinDebtRepaymentVO> loadRepayments(Long billId) {
        List<FinDebtRepayment> repayments = repaymentMapper.selectList(
                new LambdaQueryWrapper<FinDebtRepayment>()
                        .eq(FinDebtRepayment::getBillId, billId)
                        .orderByAsc(FinDebtRepayment::getRepayDate)
                        .orderByAsc(FinDebtRepayment::getId));
        return repayments.stream().map(FinDebtRepaymentVO::from).toList();
    }

    /** 品牌待还统计（口径与前端一致：仅统计筛选结果中未结清账单的剩余待还） */
    private FinDebtPageVO.BrandStats brandStats(FinDebtQuery query) {
        LambdaQueryWrapper<FinDebtBill> wrapper = buildWrapper(query, false);
        wrapper.eq(FinDebtBill::getStatus, STATUS_UNSETTLED);
        FinDebtPageVO.BrandStats stats = new FinDebtPageVO.BrandStats();
        for (FinDebtBill bill : billMapper.selectList(wrapper)) {
            FinDebtPageVO.Stat target = isShanfeng(bill.getBrand()) ? stats.getShanfeng() : stats.getMfood();
            target.setAmount(FinExtras.round2(target.getAmount().add(FinExtras.nonNull(bill.getRemainAmount()))));
            target.setCount(target.getCount() + 1);
        }
        return stats;
    }

    /** 品牌判定（兼容 flashBee / shanfeng / 1 等写法，与前端 isShanfeng 一致） */
    private static boolean isShanfeng(String brand) {
        if (brand == null) {
            return false;
        }
        String value = brand.toLowerCase();
        return "1".equals(value) || "shanfeng".equals(value) || "flashbee".equals(value) || "閃蜂".equals(brand);
    }

    private LambdaQueryWrapper<FinDebtBill> buildWrapper(FinDebtQuery query, boolean withOrder) {
        java.util.Set<String> groups = com.mftb.admin.service.FinReadAccess.require(
            "debt-reconcile",operatorResolver,permissionService,dataScopeService);
        LambdaQueryWrapper<FinDebtBill> wrapper = new LambdaQueryWrapper<>();
        wrapper.eq(FinDebtBill::getCurrencyCode,query.billingCurrency());
        if (groups != null && groups.isEmpty()) wrapper.apply("1=0");
        else if (groups != null) wrapper.in(FinDebtBill::getGroupCode,groups);
        if (StringUtils.hasText(query.getGroupId())) {
            wrapper.like(FinDebtBill::getGroupCode, query.getGroupId());
        }
        if (StringUtils.hasText(query.getGroupName())) {
            wrapper.like(FinDebtBill::getGroupName, query.getGroupName());
        }
        if (StringUtils.hasText(query.getStoreName())) {
            wrapper.like(FinDebtBill::getStoreName, query.getStoreName());
        }
        if (StringUtils.hasText(query.getBrand())) {
            wrapper.eq(FinDebtBill::getBrand, query.getBrand());
        }
        if (StringUtils.hasText(query.getBillNo())) {
            wrapper.like(FinDebtBill::getBillNo, query.getBillNo());
        }
        if (StringUtils.hasText(query.getBatchNo())) {
            wrapper.like(FinDebtBill::getBatchNo, query.getBatchNo());
        }
        if (StringUtils.hasText(query.getFlowNo())) {
            wrapper.like(FinDebtBill::getFlowNo, query.getFlowNo());
        }
        if (StringUtils.hasText(query.getStatus())) {
            wrapper.eq(FinDebtBill::getStatus, query.getStatus());
        }
        if (StringUtils.hasText(query.getSource())) {
            wrapper.eq(FinDebtBill::getSource, query.getSource());
        }
        if (StringUtils.hasText(query.getChannel())) {
            wrapper.eq(FinDebtBill::getChannel, query.getChannel());
        }
        if (query.getLoanFrom() != null) {
            wrapper.ge(FinDebtBill::getLoanDate, query.getLoanFrom());
        }
        if (query.getLoanTo() != null) {
            wrapper.le(FinDebtBill::getLoanDate, query.getLoanTo());
        }
        if (withOrder) {
            wrapper.orderByDesc(FinDebtBill::getLoanDate).orderByDesc(FinDebtBill::getId);
        }
        return wrapper;
    }

    private FinDebtBill requireBill(String billNo) {
        return requireBill(billNo, false);
    }

    private FinDebtBill requireBill(String billNo, boolean lock) {
        java.util.Set<String> groups = com.mftb.admin.service.FinReadAccess.require(
            "debt-reconcile",operatorResolver,permissionService,dataScopeService);
        if (groups != null && groups.isEmpty()) throw new BusinessException(404,"欠款單不存在或無權查看");
        LambdaQueryWrapper<FinDebtBill> wrapper = new LambdaQueryWrapper<FinDebtBill>().eq(FinDebtBill::getBillNo,billNo);
        if (groups != null) wrapper.in(FinDebtBill::getGroupCode,groups);
        if (lock) wrapper.last("FOR UPDATE");
        FinDebtBill bill = billMapper.selectOne(wrapper);
        if (bill == null) throw new BusinessException(404,"欠款單不存在或無權查看");
        return bill;
    }
}
