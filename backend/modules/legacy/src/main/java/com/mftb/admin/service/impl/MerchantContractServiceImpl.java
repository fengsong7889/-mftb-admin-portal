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
import com.mftb.admin.dto.MerchantContractQuery;
import com.mftb.admin.dto.MerchantContractRequest;
import com.mftb.admin.dto.MerchantContractStatsVO;
import com.mftb.admin.dto.MerchantContractVO;
import com.mftb.admin.dto.PageResult;
import com.mftb.admin.entity.BizMerchantContract;
import com.mftb.admin.entity.BizMerchantContractActivity;
import com.mftb.admin.entity.BizMerchantContractAudit;
import com.mftb.admin.entity.BizMerchantGroup;
import com.mftb.admin.entity.BizStore;
import com.mftb.admin.mapper.BizMerchantContractActivityMapper;
import com.mftb.admin.mapper.BizMerchantContractAuditMapper;
import com.mftb.admin.mapper.BizMerchantContractMapper;
import com.mftb.admin.mapper.BizMerchantGroupMapper;
import com.mftb.admin.mapper.BizStoreMapper;
import com.mftb.admin.service.MerchantContractService;
import com.mftb.admin.util.OperatorResolver;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.time.YearMonth;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * 商家合同台账服务实现
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class MerchantContractServiceImpl implements MerchantContractService {

    /** 合同状态：1=生效中 2=已过期 3=已终止 */
    private static final int STATUS_ACTIVE = 1;
    private static final int STATUS_EXPIRED = 2;
    private static final int STATUS_TERMINATED = 3;

    /** 货币白名单 */
    private static final Set<String> CURRENCIES = Set.of("MOP", "HKD", "CNY");
    /** 结算方式白名单 */
    private static final Set<String> SETTLEMENTS = Set.of("支票結算", "現金結算");
    /** 对账周期白名单 */
    private static final Set<String> RECONCILE_CYCLES = Set.of("半月結", "月結");

    /** 关键字反查集团/门店时最多取多少个 ID（防止全表 IN） */
    private static final int KEYWORD_MATCH_LIMIT = 200;

    private static final DateTimeFormatter CONTRACT_NO_MONTH = DateTimeFormatter.ofPattern("yyyyMM");

    private final BizMerchantContractMapper contractMapper;
    private final BizMerchantContractActivityMapper activityMapper;
    private final BizMerchantContractAuditMapper auditMapper;
    private final BizMerchantGroupMapper groupMapper;
    private final BizStoreMapper storeMapper;
    private final JdbcTemplate jdbcTemplate;
    private final OperatorResolver operatorResolver;

    @Override
    public PageResult<MerchantContractVO> list(MerchantContractQuery query) {
        LambdaQueryWrapper<BizMerchantContract> wrapper = keywordWrapper(query.getKeyword());
        wrapper.eq(query.getStatus() != null, BizMerchantContract::getStatus, query.getStatus());
        wrapper.orderByDesc(BizMerchantContract::getId);

        Page<BizMerchantContract> page = new Page<>(PageResult.normalizePage(query.getPage()),
                PageResult.normalizeSize(query.getSize()));
        Page<BizMerchantContract> result = contractMapper.selectPage(page, wrapper);
        return new PageResult<>(toVOs(result.getRecords()), result.getTotal());
    }

    @Override
    public MerchantContractStatsVO stats(MerchantContractQuery query) {
        // 口径：跟随关键字条件（数据集），不叠加状态筛选——否则选中某一状态后其余卡片恒为 0
        MerchantContractStatsVO stats = new MerchantContractStatsVO();
        stats.setTotal(contractMapper.selectCount(keywordWrapper(query.getKeyword())));
        stats.setActive(contractMapper.selectCount(
                keywordWrapper(query.getKeyword()).eq(BizMerchantContract::getStatus, STATUS_ACTIVE)));
        stats.setExpired(contractMapper.selectCount(
                keywordWrapper(query.getKeyword()).eq(BizMerchantContract::getStatus, STATUS_EXPIRED)));
        stats.setTerminated(contractMapper.selectCount(
                keywordWrapper(query.getKeyword()).eq(BizMerchantContract::getStatus, STATUS_TERMINATED)));
        return stats;
    }

    /** 关键字条件：合同编号模糊匹配，或集团/门店名称模糊匹配后反查 ID。 */
    private LambdaQueryWrapper<BizMerchantContract> keywordWrapper(String keyword) {
        LambdaQueryWrapper<BizMerchantContract> wrapper = new LambdaQueryWrapper<>();
        if (!StringUtils.hasText(keyword)) {
            return wrapper;
        }
        String kw = keyword.trim();
        List<Long> groupIds = groupMapper.selectList(new LambdaQueryWrapper<BizMerchantGroup>()
                        .select(BizMerchantGroup::getId)
                        .like(BizMerchantGroup::getGroupName, kw)
                        .last("LIMIT " + KEYWORD_MATCH_LIMIT))
                .stream().map(BizMerchantGroup::getId).toList();
        List<Long> storeIds = storeMapper.selectList(new LambdaQueryWrapper<BizStore>()
                        .select(BizStore::getId)
                        .like(BizStore::getStoreName, kw)
                        .last("LIMIT " + KEYWORD_MATCH_LIMIT))
                .stream().map(BizStore::getId).toList();
        wrapper.and(w -> {
            w.like(BizMerchantContract::getContractNo, kw);
            if (!groupIds.isEmpty()) {
                w.or().in(BizMerchantContract::getGroupId, groupIds);
            }
            if (!storeIds.isEmpty()) {
                w.or().in(BizMerchantContract::getStoreId, storeIds);
            }
        });
        return wrapper;
    }

    @Override
    public MerchantContractVO get(Long id) {
        BizMerchantContract contract = requireContract(id);
        MerchantContractVO vo = toVOs(List.of(contract)).get(0);
        vo.setHistory(activityMapper.selectList(new LambdaQueryWrapper<BizMerchantContractActivity>()
                        .eq(BizMerchantContractActivity::getContractId, id)
                        .orderByAsc(BizMerchantContractActivity::getId))
                .stream().map(activity -> {
                    MerchantContractVO.ActivityVO item = new MerchantContractVO.ActivityVO();
                    item.setId(activity.getId());
                    item.setActor(activity.getActor());
                    item.setAction(activity.getAction());
                    item.setNote(activity.getNote());
                    item.setCreatedAt(activity.getCreatedAt());
                    return item;
                }).toList());
        vo.setAuditRecords(auditMapper.selectList(new LambdaQueryWrapper<BizMerchantContractAudit>()
                        .eq(BizMerchantContractAudit::getContractId, id)
                        .orderByAsc(BizMerchantContractAudit::getId))
                .stream().map(audit -> {
                    MerchantContractVO.AuditVO item = new MerchantContractVO.AuditVO();
                    item.setId(audit.getId());
                    item.setNode(audit.getNode());
                    item.setAuditor(audit.getAuditor());
                    item.setResult(audit.getResult());
                    item.setCreatedAt(audit.getCreatedAt());
                    return item;
                }).toList());
        return vo;
    }

    @Override
    public MerchantContractVO create(MerchantContractRequest request) {
        BizMerchantGroup group = requireGroup(request.getGroupId());
        BizStore store = null;
        if (request.getStoreId() != null) {
            store = storeMapper.selectById(request.getStoreId());
            if (store == null) {
                throw new BusinessException(404, "門店不存在");
            }
            if (!Objects.equals(store.getGroupId(), group.getId())) {
                throw new BusinessException(422, "門店不屬於所選集團");
            }
        }
        validateWhitelist(request.getCurrency(), CURRENCIES, "貨幣");
        validateWhitelist(request.getSettlement(), SETTLEMENTS, "結算方式");
        validateWhitelist(request.getReconcileCycle(), RECONCILE_CYCLES, "對賬周期");
        if (request.getPeriodEnd().isBefore(request.getPeriodStart())) {
            throw new BusinessException(422, "合同期結束不能早於開始");
        }

        // 唯一键冲突时最多重试 3 次（编号取当前最大值+1，并发下可能撞号）
        int maxRetries = 3;
        for (int attempt = 0; attempt <= maxRetries; attempt++) {
            BizMerchantContract contract = new BizMerchantContract();
            contract.setContractNo(generateContractNo());
            contract.setGroupId(group.getId());
            contract.setStoreId(store != null ? store.getId() : null);
            contract.setBrand(trimToNull(request.getBrand()));
            contract.setBizType(trimToNull(request.getBizType()));
            contract.setSettlement(trimToNull(request.getSettlement()));
            contract.setCurrency(trimToNull(request.getCurrency()));
            contract.setReconcileCycle(trimToNull(request.getReconcileCycle()));
            contract.setCommissionPlan(trimToNull(request.getCommissionPlan()));
            contract.setUseTemplate(Boolean.TRUE.equals(request.getUseTemplate()) ? 1 : 0);
            contract.setAuditNode(trimToNull(request.getAuditNode()));
            contract.setStatus(STATUS_ACTIVE);
            contract.setPeriodStart(request.getPeriodStart());
            contract.setPeriodEnd(request.getPeriodEnd());
            contract.setUpdatedBy(operatorResolver.currentOperatorName());
            contract.setDeleted(0);
            try {
                contractMapper.insert(contract);
                insertActivity(contract.getId(), "創建合同", null);
                return toVOs(List.of(contract)).get(0);
            } catch (DuplicateKeyException e) {
                if (attempt == maxRetries) {
                    log.error("合同编号生成连续 {} 次冲突，编号序列可能严重偏移", maxRetries + 1);
                    throw new BusinessException("合同編號生成失敗，請聯繫管理員檢查編號序列");
                }
                log.warn("合同编号冲突（第{}次），将重新生成: {}", attempt + 1, e.getMessage());
            }
        }
        throw new BusinessException("合同創建失敗");
    }

    @Override
    public MerchantContractVO terminate(Long id) {
        BizMerchantContract contract = requireContract(id);
        if (contract.getStatus() == null || contract.getStatus() != STATUS_ACTIVE) {
            throw new BusinessException(422, "僅生效中的合同可終止");
        }
        String operator = operatorResolver.currentOperatorName();
        contract.setStatus(STATUS_TERMINATED);
        contract.setAuditNode("終止歸檔");
        contract.setUpdatedBy(operator);
        contractMapper.updateById(contract);

        insertActivity(id, "終止合同", null);
        BizMerchantContractAudit audit = new BizMerchantContractAudit();
        audit.setContractId(id);
        audit.setNode("終止審核");
        audit.setAuditor(operator);
        audit.setResult("通過");
        auditMapper.insert(audit);
        return get(id);
    }

    private BizMerchantContract requireContract(Long id) {
        BizMerchantContract contract = contractMapper.selectById(id);
        if (contract == null) {
            throw new BusinessException(404, "合同不存在");
        }
        return contract;
    }

    private BizMerchantGroup requireGroup(Long groupId) {
        BizMerchantGroup group = groupMapper.selectById(groupId);
        if (group == null) {
            throw new BusinessException(404, "集團不存在");
        }
        return group;
    }

    private void insertActivity(Long contractId, String action, String note) {
        BizMerchantContractActivity activity = new BizMerchantContractActivity();
        activity.setContractId(contractId);
        activity.setActor(operatorResolver.currentOperatorName());
        activity.setAction(action);
        activity.setNote(note);
        activityMapper.insert(activity);
    }

    /** 合同编号：HT + yyyyMM + 4 位序号；含逻辑删除记录，避免复用已删除合同编号。 */
    private String generateContractNo() {
        String prefix = "HT" + YearMonth.now().format(CONTRACT_NO_MONTH);
        String max = jdbcTemplate.queryForObject(
                "SELECT MAX(contract_no) FROM biz_merchant_contract WHERE contract_no LIKE ?",
                String.class, prefix + "%");
        int next = 1;
        if (max != null && max.length() > prefix.length()) {
            try {
                next = Integer.parseInt(max.substring(prefix.length())) + 1;
            } catch (NumberFormatException ignored) {
                next = 1;
            }
        }
        return prefix + String.format("%04d", next);
    }

    /** 列表批量装配 VO：集团/门店各一次批量查询，避免逐条查库。 */
    private List<MerchantContractVO> toVOs(List<BizMerchantContract> contracts) {
        if (contracts.isEmpty()) {
            return List.of();
        }
        Set<Long> groupIds = contracts.stream().map(BizMerchantContract::getGroupId)
                .filter(Objects::nonNull).collect(Collectors.toSet());
        Set<Long> storeIds = contracts.stream().map(BizMerchantContract::getStoreId)
                .filter(Objects::nonNull).collect(Collectors.toSet());
        Map<Long, BizMerchantGroup> groupMap = groupIds.isEmpty() ? java.util.Collections.emptyMap()
                : groupMapper.selectBatchIds(groupIds).stream()
                        .collect(Collectors.toMap(BizMerchantGroup::getId, Function.identity()));
        Map<Long, BizStore> storeMap = storeIds.isEmpty() ? java.util.Collections.emptyMap()
                : storeMapper.selectBatchIds(storeIds).stream()
                        .collect(Collectors.toMap(BizStore::getId, Function.identity()));

        return contracts.stream().map(contract -> {
            MerchantContractVO vo = new MerchantContractVO();
            vo.setId(contract.getId());
            vo.setContractNo(contract.getContractNo());
            vo.setGroupId(contract.getGroupId());
            BizMerchantGroup group = groupMap.get(contract.getGroupId());
            vo.setGroupCode(group != null ? group.getGroupCode() : null);
            vo.setGroupName(group != null ? group.getGroupName() : null);
            vo.setStoreId(contract.getStoreId());
            BizStore store = contract.getStoreId() != null ? storeMap.get(contract.getStoreId()) : null;
            vo.setStoreCode(store != null ? store.getStoreCode() : null);
            vo.setStoreName(store != null ? store.getStoreName() : null);
            vo.setBrand(contract.getBrand());
            vo.setBizType(contract.getBizType());
            vo.setSettlement(contract.getSettlement());
            vo.setCurrency(contract.getCurrency());
            vo.setReconcileCycle(contract.getReconcileCycle());
            vo.setCommissionPlan(contract.getCommissionPlan());
            vo.setUseTemplate(contract.getUseTemplate() != null && contract.getUseTemplate() == 1);
            vo.setAuditNode(contract.getAuditNode());
            vo.setStatus(contract.getStatus());
            vo.setPeriodStart(contract.getPeriodStart());
            vo.setPeriodEnd(contract.getPeriodEnd());
            vo.setUpdatedBy(contract.getUpdatedBy());
            vo.setCreatedAt(contract.getCreatedAt());
            vo.setUpdatedAt(contract.getUpdatedAt());
            return vo;
        }).toList();
    }

    /** 枚举白名单校验：可空；非空但不在白名单一律 422，不静默丢弃前端传值。 */
    private static void validateWhitelist(String value, Set<String> whitelist, String label) {
        if (!StringUtils.hasText(value)) {
            return;
        }
        if (!whitelist.contains(value.trim())) {
            throw new BusinessException(422, "非法的" + label + ": " + value);
        }
    }

    private static String trimToNull(String value) {
        if (!StringUtils.hasText(value)) {
            return null;
        }
        return value.trim();
    }
}
