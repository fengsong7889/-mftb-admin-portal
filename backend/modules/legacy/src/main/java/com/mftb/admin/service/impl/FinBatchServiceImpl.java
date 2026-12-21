package com.mftb.admin.service.impl;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.common.ResultCode;
import com.mftb.admin.dto.FinBatchQuery;
import com.mftb.admin.dto.FinBatchVO;
import com.mftb.admin.dto.PageResult;
import com.mftb.admin.entity.FinBatch;
import com.mftb.admin.mapper.FinBatchMapper;
import com.mftb.admin.service.FinBatchService;
import com.mftb.admin.service.FinReadAccess;
import com.mftb.admin.service.DataScopeService;
import com.mftb.admin.service.PermissionService;
import com.mftb.admin.util.OperatorResolver;
import java.util.Set;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.util.List;

/**
 * 批次查询服务实现
 */
@Service
@RequiredArgsConstructor
public class FinBatchServiceImpl implements FinBatchService {

    private final FinBatchMapper batchMapper;
    private final DataScopeService dataScopeService;
    private final PermissionService permissionService;
    private final OperatorResolver operatorResolver;

    @Override
    public PageResult<FinBatchVO> page(FinBatchQuery query) {
        Set<String> groups = FinReadAccess.require("batch-query", operatorResolver, permissionService, dataScopeService);
        if (groups != null && groups.isEmpty()) return new PageResult<>(List.of(), 0L);
        LambdaQueryWrapper<FinBatch> wrapper = new LambdaQueryWrapper<>();
        wrapper.eq(FinBatch::getCurrencyCode, query.billingCurrency());
        FinReadAccess.constrain(wrapper, groups, FinBatch::getGroupCode, FinBatch::getBatchType);
        if (StringUtils.hasText(query.getGroupId())) {
            wrapper.like(FinBatch::getGroupCode, query.getGroupId());
        }
        if (StringUtils.hasText(query.getGroupName())) {
            wrapper.like(FinBatch::getGroupName, query.getGroupName());
        }
        if (StringUtils.hasText(query.getBrand())) {
            wrapper.eq(FinBatch::getBrand, query.getBrand());
        }
        if (StringUtils.hasText(query.getBatchType())) {
            wrapper.eq(FinBatch::getBatchType, query.getBatchType());
        }
        if (StringUtils.hasText(query.getBatchNo())) {
            wrapper.like(FinBatch::getBatchNo, query.getBatchNo());
        }
        if (StringUtils.hasText(query.getFlowNo())) {
            wrapper.like(FinBatch::getFlowNo, query.getFlowNo());
        }
        if (StringUtils.hasText(query.getIsActual())) {
            wrapper.eq(FinBatch::getIsActual, query.getIsActual());
        }
        if (StringUtils.hasText(query.getApplicant())) {
            wrapper.like(FinBatch::getApplicant, query.getApplicant());
        }
        if (StringUtils.hasText(query.getBd())) {
            wrapper.like(FinBatch::getBd, query.getBd());
        }
        if (query.getAmountMin() != null) {
            wrapper.ge(FinBatch::getVirtualAmount, query.getAmountMin());
        }
        if (query.getAmountMax() != null) {
            wrapper.le(FinBatch::getVirtualAmount, query.getAmountMax());
        }
        if (query.tradeFromTime() != null) {
            wrapper.ge(FinBatch::getTradeTime, query.tradeFromTime());
        }
        if (query.tradeToTime() != null) {
            wrapper.lt(FinBatch::getTradeTime, query.tradeToTime());
        }
        wrapper.orderByDesc(FinBatch::getTradeTime).orderByDesc(FinBatch::getId);

        long p = PageResult.normalizePage(query.getPage());
        long sz = PageResult.normalizeSize(query.getSize());
        Page<FinBatch> result = batchMapper.selectPage(new Page<>(p, sz), wrapper);
        List<FinBatchVO> records = result.getRecords().stream().map(FinBatchVO::from).toList();
        return new PageResult<>(records, result.getTotal());
    }

    @Override
    public FinBatchVO detail(String batchNo, String groupId) {
        Set<String> groups = FinReadAccess.require("batch-query", operatorResolver, permissionService, dataScopeService);
        if (groups != null && groups.isEmpty()) throw new BusinessException(404, "批次不存在或無權查看");
        LambdaQueryWrapper<FinBatch> wrapper = new LambdaQueryWrapper<FinBatch>()
                .eq(FinBatch::getBatchNo, batchNo);
        FinReadAccess.constrain(wrapper, groups, FinBatch::getGroupCode, FinBatch::getBatchType);
        if (StringUtils.hasText(groupId)) {
            wrapper.eq(FinBatch::getGroupCode, groupId);
        }
        wrapper.orderByAsc(FinBatch::getId).last("LIMIT 1");
        FinBatch batch = batchMapper.selectOne(wrapper);
        if (batch == null) {
            throw new BusinessException(ResultCode.NOT_FOUND.getCode(), "批次不存在或無權查看");
        }
        return FinBatchVO.from(batch);
    }
}
