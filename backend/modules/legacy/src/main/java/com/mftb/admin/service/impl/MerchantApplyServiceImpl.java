/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service.impl;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.constant.MerchantGroupCodes;
import com.mftb.admin.constant.SettleStatus;
import com.mftb.admin.dto.MerchantApplyRequest;
import com.mftb.admin.entity.BizMerchantGroup;
import com.mftb.admin.entity.BizStore;
import com.mftb.admin.mapper.BizMerchantGroupMapper;
import com.mftb.admin.mapper.BizStoreMapper;
import com.mftb.admin.service.MerchantApplyService;
import com.mftb.admin.util.BizSeqService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.time.LocalDateTime;
import java.util.Set;

/**
 * 商家端 APP 免登入驻申请服务实现。
 * <p>建模口径沿用「入驻由门店派生」：不建独立申请表，申请落成一条
 * {@link SettleStatus#APPLYING} 的门店记录，由运营在「商家入驻」菜单跟进。
 * <p>申请人**不能**决定集团、门店编码、品牌、入驻状态与操作人：
 * 集团固定挂「待分配集團」，门店编码由序号服务生成，状态固定申請中，
 * 操作人留空（等真正跟进的人来写，见 MerchantSettlementServiceImpl）。
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class MerchantApplyServiceImpl implements MerchantApplyService {

    /** 业务频道码值白名单：1=美食外賣 2=超市百貨 3=團購到店（与门店管理同一口径） */
    private static final Set<String> BIZ_CHANNEL_CODES = Set.of("1", "2", "3");

    /** 澳门国家码：表单只收号码本体，落库时由服务端拼上，保证同一号码只有一种写法 */
    private static final String PHONE_PREFIX = "+853";

    /** 门店编码唯一键冲突时最多重试次数（序号表与实际表不一致时自动修复） */
    private static final int MAX_CODE_RETRIES = 3;

    private final BizStoreMapper storeMapper;
    private final BizMerchantGroupMapper groupMapper;
    private final BizSeqService bizSeqService;

    @Override
    public Long apply(MerchantApplyRequest request) {
        String bizChannel = requireChannel(request.getBizChannel());
        String phone = PHONE_PREFIX + request.getPhone().trim();
        String storeName = request.getStoreName().trim();

        // 幂等：同一电话 + 同一门店名已提交过就不再落第二条。
        // 免登入口没有登录态可依赖，重复提交只能靠业务键自己挡。
        Long duplicated = storeMapper.selectCount(new LambdaQueryWrapper<BizStore>()
                .eq(BizStore::getBossPhone, phone)
                .eq(BizStore::getStoreName, storeName));
        if (duplicated != null && duplicated > 0) {
            throw new BusinessException(409, "該門店已提交過申請，請勿重複提交");
        }

        Long groupId = requirePendingGroupId();
        for (int attempt = 0; attempt <= MAX_CODE_RETRIES; attempt++) {
            BizStore store = new BizStore();
            store.setGroupId(groupId);
            store.setStoreCode(bizSeqService.nextStoreCode());
            store.setStoreName(storeName);
            store.setBizChannel(bizChannel);
            store.setAddress(request.getAddress().trim());
            store.setBossPhone(phone);
            store.setSettleContact(request.getContact().trim());
            store.setSettleStatus(SettleStatus.APPLYING);
            // 只记申请提交时间；操作人留空，等运营跟进时写「姓名(工号)」
            store.setSettleAt(LocalDateTime.now());
            store.setDeleted(0);
            try {
                storeMapper.insert(store);
                // 不打印电话与联系人：免登入口的原始输入不该整条进日志
                log.info("商家入駐申請已落庫：storeId={}, storeCode={}, channel={}",
                        store.getId(), store.getStoreCode(), bizChannel);
                return store.getId();
            } catch (DuplicateKeyException e) {
                if (attempt == MAX_CODE_RETRIES) {
                    log.error("门店编码生成连续 {} 次冲突，store_code 序列可能严重偏移", MAX_CODE_RETRIES + 1);
                    throw new BusinessException("門店編碼生成失敗，請稍後重試");
                }
                log.warn("门店编码冲突（第{}次），将重新生成: {}", attempt + 1, e.getMessage());
            }
        }
        // unreachable
        throw new BusinessException("申請提交失敗，請稍後重試");
    }

    /** 业务频道必须是白名单内的单个码值：前端选项改了口径这里照样拦得住 */
    private String requireChannel(String bizChannel) {
        String code = bizChannel == null ? null : bizChannel.trim();
        if (!StringUtils.hasText(code) || !BIZ_CHANNEL_CODES.contains(code)) {
            throw new BusinessException(422, "非法的業務頻道: " + bizChannel);
        }
        return code;
    }

    /**
     * 取「待分配集團」主键。
     * <p>该集团由启动期迁移种子（biz:merchant-pending-group-v1.0）写入；
     * 查不到说明迁移没跑或数据被误删，此时宁可 500 也不凭空造集团——
     * 静默建一个集团只会让运营在集团列表里看到一条来历不明的记录。
     */
    private Long requirePendingGroupId() {
        BizMerchantGroup group = groupMapper.selectOne(new LambdaQueryWrapper<BizMerchantGroup>()
                .eq(BizMerchantGroup::getGroupCode, MerchantGroupCodes.PENDING_ASSIGN));
        if (group == null) {
            log.error("待分配集團 {} 不存在，入驻申请无法落库（请检查启动期迁移是否执行）",
                    MerchantGroupCodes.PENDING_ASSIGN);
            throw new BusinessException(500, "系統繁忙，請稍後重試");
        }
        return group.getId();
    }
}
