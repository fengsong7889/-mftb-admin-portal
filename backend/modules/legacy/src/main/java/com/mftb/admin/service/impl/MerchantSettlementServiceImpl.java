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
import com.mftb.admin.constant.SettleStatus;
import com.mftb.admin.dto.MerchantSettlementVO;
import com.mftb.admin.dto.PageResult;
import com.mftb.admin.entity.BizMerchantGroup;
import com.mftb.admin.entity.BizStore;
import com.mftb.admin.mapper.BizMerchantGroupMapper;
import com.mftb.admin.mapper.BizStoreMapper;
import com.mftb.admin.service.MerchantSettlementService;
import com.mftb.admin.util.OperatorResolver;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * 商家入驻服务实现
 * <p>「入驻由门店派生」：两个菜单读同一张 biz_store，只按 settle_status 分流，
 * 因此门店ID 全局唯一、不会出现两份主数据。
 * <p>2026-12-16 起「商家入驻」收已入驻与申請中两档（{@link SettleStatus#APPLYING}），
 * 商家端 APP 免登提交的申请落在这里等运营跟进；「未入驻商家」仍只收未入驻。
 */
@Service
@RequiredArgsConstructor
public class MerchantSettlementServiceImpl implements MerchantSettlementService {

    /** 集团名反查时最多取多少个集团 ID（防止全表 IN） */
    private static final int GROUP_MATCH_LIMIT = 200;

    private final BizStoreMapper storeMapper;
    private final BizMerchantGroupMapper groupMapper;
    private final OperatorResolver operatorResolver;

    @Override
    public PageResult<MerchantSettlementVO> listSettled(String storeKeyword, String contactKeyword, long page, long size) {
        LambdaQueryWrapper<BizStore> wrapper = new LambdaQueryWrapper<>();
        // 商家入驻视图 = 已入驻 + 申請中（免登申请落这里等跟进）
        wrapper.in(BizStore::getSettleStatus, List.of(SettleStatus.SETTLED, SettleStatus.APPLYING));
        if (StringUtils.hasText(storeKeyword)) {
            String kw = storeKeyword.trim();
            wrapper.and(w -> w.like(BizStore::getStoreName, kw).or().like(BizStore::getStoreCode, kw));
        }
        // 源系统「聯繫人」筛选同时匹配联系人与联系电话，避免只记得电话时查不到
        if (StringUtils.hasText(contactKeyword)) {
            String kw = contactKeyword.trim();
            wrapper.and(w -> w.like(BizStore::getSettleContact, kw).or().like(BizStore::getBossPhone, kw));
        }
        wrapper.orderByDesc(BizStore::getId);
        return pageToVOs(wrapper, page, size);
    }

    @Override
    public PageResult<MerchantSettlementVO> listUnsettled(String groupKeyword, String storeKeyword, long page, long size) {
        LambdaQueryWrapper<BizStore> wrapper = new LambdaQueryWrapper<>();
        wrapper.eq(BizStore::getSettleStatus, SettleStatus.UNSETTLED);
        if (StringUtils.hasText(groupKeyword)) {
            String kw = groupKeyword.trim();
            Set<Long> groupIds = groupMapper.selectList(new LambdaQueryWrapper<BizMerchantGroup>()
                            .select(BizMerchantGroup::getId)
                            .and(w -> w.like(BizMerchantGroup::getGroupName, kw)
                                    .or().like(BizMerchantGroup::getGroupCode, kw))
                            .last("LIMIT " + GROUP_MATCH_LIMIT))
                    .stream().map(BizMerchantGroup::getId).collect(Collectors.toSet());
            if (groupIds.isEmpty()) {
                return new PageResult<>(List.of(), 0L);
            }
            wrapper.in(BizStore::getGroupId, groupIds);
        }
        if (StringUtils.hasText(storeKeyword)) {
            String kw = storeKeyword.trim();
            wrapper.and(w -> w.like(BizStore::getStoreName, kw).or().like(BizStore::getStoreCode, kw));
        }
        wrapper.orderByDesc(BizStore::getId);
        return pageToVOs(wrapper, page, size);
    }

    @Override
    public MerchantSettlementVO follow(Long storeId, String remark) {
        BizStore store = requireStore(storeId);
        if (!isFollowable(store)) {
            throw new BusinessException(422, "該門店尚未入駐，請先標記已入駐");
        }
        store.setSettleRemark(remark.trim());
        store.setSettleOperator(currentOperatorSignature());
        store.setSettleAt(LocalDateTime.now());
        storeMapper.updateById(store);
        return toVO(store);
    }

    @Override
    public MerchantSettlementVO settle(Long storeId) {
        BizStore store = requireStore(storeId);
        if (isSettled(store)) {
            throw new BusinessException(422, "該門店已標記為已入駐");
        }
        store.setSettleStatus(SettleStatus.SETTLED);
        store.setSettleOperator(currentOperatorSignature());
        store.setSettleAt(LocalDateTime.now());
        storeMapper.updateById(store);
        return toVO(store);
    }

    @Override
    public void deleteUnsettled(Long storeId) {
        BizStore store = requireStore(storeId);
        if (!isUnsettled(store)) {
            // 运营中门店的删除必须走门店管理（那里还有集团/订单等前置校验）；
            // 申請中的记录同理：它已在「商家入驻」等跟进，删掉等于把申请静默丢弃
            throw new BusinessException(422, "僅未入駐商家可在本頁刪除，已入駐或申請中的門店請到門店基礎信息管理處理");
        }
        storeMapper.deleteById(storeId);
    }

    private BizStore requireStore(Long storeId) {
        BizStore store = storeMapper.selectById(storeId);
        if (store == null) {
            throw new BusinessException(404, "門店不存在");
        }
        return store;
    }

    private static boolean isSettled(BizStore store) {
        return store.getSettleStatus() != null && store.getSettleStatus() == SettleStatus.SETTLED;
    }

    private static boolean isUnsettled(BizStore store) {
        return store.getSettleStatus() != null && store.getSettleStatus() == SettleStatus.UNSETTLED;
    }

    /** 可跟进：已入驻的运营门店，以及申请中待运营处理的记录 */
    private static boolean isFollowable(BizStore store) {
        return isSettled(store) || (store.getSettleStatus() != null
                && store.getSettleStatus() == SettleStatus.APPLYING);
    }

    /**
     * 跟进/入驻操作人写「姓名(工号)」，与审批中心同一口径（2026-12-16 用户定版）。
     * <p>取不到用户实体时回退显示名，避免把 null 写进列表的操作人列。
     */
    private String currentOperatorSignature() {
        String signature = operatorResolver.operatorSignature(operatorResolver.currentUser());
        return StringUtils.hasText(signature) ? signature : operatorResolver.currentOperatorName();
    }

    private PageResult<MerchantSettlementVO> pageToVOs(LambdaQueryWrapper<BizStore> wrapper, long page, long size) {
        Page<BizStore> result = storeMapper.selectPage(
                new Page<>(PageResult.normalizePage(page), PageResult.normalizeSize(size)), wrapper);
        List<BizStore> records = result.getRecords();
        if (records.isEmpty()) {
            return new PageResult<>(List.of(), result.getTotal());
        }
        Set<Long> groupIds = records.stream().map(BizStore::getGroupId)
                .filter(java.util.Objects::nonNull).collect(Collectors.toSet());
        Map<Long, BizMerchantGroup> groupMap = groupIds.isEmpty() ? java.util.Collections.emptyMap()
                : groupMapper.selectBatchIds(groupIds).stream()
                        .collect(Collectors.toMap(BizMerchantGroup::getId, Function.identity()));
        List<MerchantSettlementVO> vos = records.stream()
                .map(store -> toVO(store, groupMap.get(store.getGroupId())))
                .toList();
        return new PageResult<>(vos, result.getTotal());
    }

    private MerchantSettlementVO toVO(BizStore store) {
        return toVO(store, store.getGroupId() == null ? null : groupMapper.selectById(store.getGroupId()));
    }

    private static MerchantSettlementVO toVO(BizStore store, BizMerchantGroup group) {
        MerchantSettlementVO vo = new MerchantSettlementVO();
        vo.setStoreId(store.getId());
        vo.setStoreCode(store.getStoreCode());
        vo.setStoreName(store.getStoreName());
        vo.setGroupId(store.getGroupId());
        vo.setGroupCode(group != null ? group.getGroupCode() : null);
        vo.setGroupName(group != null ? group.getGroupName() : null);
        vo.setBrand(store.getBrand());
        vo.setBizChannel(store.getBizChannel());
        vo.setContact(store.getSettleContact());
        vo.setContactPhone(store.getBossPhone());
        vo.setAddress(store.getAddress());
        vo.setSettleStatus(store.getSettleStatus());
        vo.setRemark(store.getSettleRemark());
        vo.setOperator(store.getSettleOperator());
        vo.setOperatedAt(store.getSettleAt());
        return vo;
    }
}
