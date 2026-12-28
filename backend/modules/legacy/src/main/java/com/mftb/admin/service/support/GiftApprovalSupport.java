/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service.support;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.dto.GiftRecordRequest;
import com.mftb.admin.entity.BizGiftRecord;
import com.mftb.admin.entity.BizMerchantGroup;
import com.mftb.admin.entity.BizStore;
import com.mftb.admin.entity.FinApproval;
import com.mftb.admin.mapper.BizGiftRecordMapper;
import com.mftb.admin.mapper.BizMerchantGroupMapper;
import com.mftb.admin.mapper.BizStoreMapper;
import com.mftb.admin.util.BizSeqService;
import com.mftb.admin.util.JsonUtils;
import com.mftb.admin.util.OperatorResolver;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.Arrays;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 赠送申请的「快照装配」与「额度入账」原语。
 * <p>为什么单独成类而不是放在 GiftServiceImpl 里：赠送链路有两个写入点——提交申请
 * （{@code GiftServiceImpl}）与末节点通过后入账（{@code FinApprovalServiceImpl}）。
 * 前者要复用财务链路的流程创建（含动态节点解析与 OA 双写）因而依赖 {@code FinApprovalService}，
 * 若后者再反向注入 {@code GiftService} 就构成构造器循环依赖，Spring 启动直接失败。
 * 把「extra 字段名」与「赠送记录装配」下沉到这个只依赖 mapper 的叶子组件，两边共用同一份口径。
 * <p>额度必须在流程终态通过后才落地：{@code usableRecords} 只按 status/remaining/expire 取数，
 * 不看审批状态，所以「先写记录再补审批」会让未通过的赠送立刻被下单扣掉。
 */
@Component
@RequiredArgsConstructor
public class GiftApprovalSupport {

    /* ==================== extra 字段名（单一契约点） ==================== */
    /* 前端 src/pages/ApprovalDetail/approvalDetailUtils.ts 的 gift 分支按同一批 key 渲染审批详情，
       改这里的任何 key 都必须同步那边，否则审批中心能看到流程但详情是空的。 */

    /** 集团主键（biz_merchant_group.id，入账时定位集团） */
    public static final String KEY_GROUP_ID = "groupId";
    /** 集团业务编号（JTxxxxxx，审批详情「集團ID」列取它，缺失才回落流程 group_code） */
    public static final String KEY_GROUP_CODE = "groupCode";
    public static final String KEY_GROUP_NAME = "groupName";
    /** 门店主键（biz_store.id，入账与扣减额度都按它取数） */
    public static final String KEY_STORE_ID = "storeId";
    public static final String KEY_STORE_CODE = "storeCode";
    public static final String KEY_STORE_NAME = "storeName";
    public static final String KEY_BRAND = "brand";
    public static final String KEY_AD_TYPE = "adType";
    /** 业务分类（1=外卖到家 2=团购到店）：额度按业务入账，审批人必须看得出发往哪一侧 */
    public static final String KEY_BUSINESS_TYPE = "businessType";
    public static final String KEY_GIFT_DAYS = "giftDays";
    public static final String KEY_VALID_DAYS = "validDays";
    public static final String KEY_REASON = "reason";
    /** 与 reason 同值：财务类流程详情的「備註」读 remark，赠送沿用同一展示位 */
    public static final String KEY_REMARK = "remark";
    public static final String KEY_CREDENTIALS = "credentials";

    /** 赠送记录审批状态：1=未审批 2=已审批 3=驳回 */
    public static final int APPROVAL_STATUS_PENDING = 1;
    public static final int APPROVAL_STATUS_APPROVED = 2;

    /** 记录状态：1=可用 2=已用完 3=已过期 */
    private static final int STATUS_USABLE = 1;

    private final BizGiftRecordMapper giftRecordMapper;
    private final BizMerchantGroupMapper groupMapper;
    private final BizStoreMapper storeMapper;
    private final BizSeqService bizSeqService;
    private final OperatorResolver operatorResolver;

    /**
     * 提交侧：把申请内容组装成审批 extra。
     * <p>必须带集团/门店的业务编号与名称快照——流程一旦离开提交人的会话，别的审批人只能靠
     * 这份快照看懂「给谁赠、赠多少」，回查当时配置会把已改名的门店显示成新的名字。
     */
    public Map<String, Object> buildExtra(GiftRecordRequest request, BizMerchantGroup group, BizStore store) {
        Map<String, Object> extra = new LinkedHashMap<>();
        extra.put(KEY_GROUP_ID, request.getGroupId());
        extra.put(KEY_GROUP_CODE, group.getGroupCode());
        extra.put(KEY_GROUP_NAME, group.getGroupName());
        extra.put(KEY_STORE_ID, request.getStoreId());
        extra.put(KEY_STORE_CODE, store.getStoreCode());
        extra.put(KEY_STORE_NAME, store.getStoreName());
        extra.put(KEY_BRAND, request.getBrand());
        extra.put(KEY_AD_TYPE, request.getAdType());
        extra.put(KEY_BUSINESS_TYPE, GiftBusiness.normalize(request.getBusinessType()));
        extra.put(KEY_GIFT_DAYS, request.getGiftDays());
        extra.put(KEY_VALID_DAYS, request.getValidDays());
        extra.put(KEY_REASON, request.getReason());
        extra.put(KEY_REMARK, request.getReason());
        extra.put(KEY_CREDENTIALS, request.getCredentials() == null ? List.of() : request.getCredentials());
        return extra;
    }

    /** 审批停用（直接入账）路径：申请内容 → 入账命令，申请人/申请时间取当前操作人与当下时刻 */
    public Command commandFromRequest(GiftRecordRequest request, String approvalNo) {
        return new Command(request.getGroupId(), request.getStoreId(), request.getBrand(), request.getAdType(),
                GiftBusiness.normalize(request.getBusinessType()),
                request.getGiftDays(), request.getValidDays(), request.getReason(), request.getCredentials(),
                approvalNo, operatorResolver.currentOperatorName(), LocalDateTime.now());
    }

    /**
     * 入账侧：按审批流程的 extra 快照还原入账命令。
     * <p>快照缺字段一律抛错而不是补默认值——静默按 0 天入账会让「审批通过但额度没加」变成
     * 比审批失败更难排查的事故。
     */
    public Command commandFromApproval(FinApproval approval) {
        Map<String, Object> extra = JsonUtils.parseMap(approval.getExtra());
        return new Command(nullableLong(extra.get(KEY_GROUP_ID)), nullableLong(extra.get(KEY_STORE_ID)),
                text(extra.get(KEY_BRAND)), text(extra.get(KEY_AD_TYPE)),
                // 改造上线前已提交的流程 extra 里没有业务分类，回落外卖到家与存量列同义；
                // 不能抛错，否则在途的赠送流程全部入不了账。
                intOf(extra.get(KEY_BUSINESS_TYPE)),
                intOf(extra.get(KEY_GIFT_DAYS)), intOf(extra.get(KEY_VALID_DAYS)),
                text(extra.get(KEY_REASON)), stringList(extra.get(KEY_CREDENTIALS)),
                approval.getFlowNo(), approval.getApplicant(), approval.getApplyTime());
    }

    /**
     * 写入赠送记录并返回（已审批状态）。
     * <p>集团/门店在审批期间被删除时抛业务异常：调用方（审批事务）整体回滚，流程留在 pending，
     * 让审批人看见「入不了账」而不是静默生成一条挂在不存在门店上的额度。
     */
    public BizGiftRecord insertApproved(Command cmd) {
        cmd.requireValid();
        String ruleKey = BizSeqService.giftRuleKey(cmd.adType());
        if (ruleKey == null) {
            throw new BusinessException("未知廣告類型，無法生成贈送ID: " + cmd.adType());
        }
        BizMerchantGroup group = groupMapper.selectById(cmd.groupId());
        if (group == null) {
            throw new BusinessException("集團不存在或已被刪除，無法入賬贈送額度");
        }
        BizStore store = storeMapper.selectById(cmd.storeId());
        if (store == null) {
            throw new BusinessException("門店不存在或已被刪除，無法入賬贈送額度");
        }
        if (!brandAllowed(store.getBrand(), cmd.brand())) {
            throw new BusinessException("門店「" + store.getStoreName() + "」已不再屬於品牌「" + cmd.brand() + "」，無法入賬贈送額度");
        }
        BizGiftRecord record = new BizGiftRecord();
        record.setGiftId(bizSeqService.next(ruleKey));
        record.setGroupId(group.getId());
        record.setGroupName(group.getGroupName());
        record.setStoreId(store.getId());
        record.setStoreName(store.getStoreName());
        record.setBrand(cmd.brand());
        record.setAdType(cmd.adType());
        record.setBusinessType(cmd.requireBusinessType());
        record.setTotalDays(cmd.giftDays());
        record.setValidDays(cmd.validDays());
        record.setUsedDays(0);
        record.setRemainingDays(cmd.giftDays());
        record.setGiftDate(LocalDate.now());
        record.setExpireDate(LocalDate.now().plusDays(cmd.validDays()));
        record.setStatus(STATUS_USABLE);
        record.setReason(cmd.reason());
        record.setCredentials(cmd.credentials() == null ? null : JsonUtils.toJson(cmd.credentials()));
        record.setApprovalNo(cmd.approvalNo());
        record.setApplicant(cmd.applicant());
        record.setApplyTime(cmd.applyTime() == null ? LocalDateTime.now() : cmd.applyTime());
        record.setApprovalStatus(APPROVAL_STATUS_APPROVED);
        record.setUpdatedBy(operatorResolver.currentOperatorName());
        record.setDeleted(0);
        giftRecordMapper.insert(record);
        return record;
    }

    /** 该门店+广告类型是否已有一笔由本流程产生的记录（幂等前置查，正常路径由流程状态机兜底） */
    public boolean existsByApprovalNo(String approvalNo) {
        if (!StringUtils.hasText(approvalNo)) {
            return false;
        }
        Long count = giftRecordMapper.selectCount(new LambdaQueryWrapper<BizGiftRecord>()
                .eq(BizGiftRecord::getApprovalNo, approvalNo));
        return count != null && count > 0;
    }

    /** 门店品牌支持逗号多值（biz_store.brand 形如 flashBee,mFood） */
    private static boolean brandAllowed(String storeBrands, String brand) {
        if (!StringUtils.hasText(brand)) {
            return false;
        }
        if (!StringUtils.hasText(storeBrands)) {
            // 门店未配品牌时不拦：存量种子大量为空，卡在这里会把老流程全部打停
            return true;
        }
        return Arrays.stream(storeBrands.split(",")).map(String::trim).anyMatch(brand::equals);
    }

    private static String text(Object value) {
        return value == null ? null : String.valueOf(value);
    }

    private static Integer intOf(Object value) {
        Long parsed = nullableLong(value);
        return parsed == null ? null : parsed.intValue();
    }

    /** JSON 数字会被解析成 Integer/Long/BigDecimal，统一走 String 再收口，避免 ClassCastException */
    private static Long nullableLong(Object value) {
        if (value == null) {
            return null;
        }
        try {
            return Long.valueOf(String.valueOf(value).trim());
        } catch (NumberFormatException e) {
            return null;
        }
    }

    @SuppressWarnings("unchecked")
    private static List<String> stringList(Object value) {
        if (!(value instanceof Collection<?> collection)) {
            return List.of();
        }
        return ((Collection<Object>) collection).stream().map(String::valueOf).toList();
    }

    /**
     * 赠送入账命令：提交与审批两条链路共用的中间结构。
     *
     * @param businessType 业务分类（1=外卖到家 2=团购到店），旧流程快照为 null 时按外卖回落
     * @param applicant 申请人签名（姓名(工号)），审批入账时取流程申请人而非审批人
     * @param applyTime 申请时间，入账记录的有效期从「入账日」起算，但台账时间仍按申请日可追溯
     */
    public record Command(Long groupId, Long storeId, String brand, String adType, Integer businessType,
                          Integer giftDays, Integer validDays, String reason, List<String> credentials,
                          String approvalNo, String applicant, LocalDateTime applyTime) {

        /** 入账使用的业务分类：缺省一律按外卖到家（与存量列的 DEFAULT 1 同义） */
        public int requireBusinessType() {
            return GiftBusiness.normalize(businessType);
        }

        /** 入账前的硬校验：天数与有效期必须为正，否则 expireDate 会算出过去日期、额度永久不可用 */
        void requireValid() {
            if (groupId == null || storeId == null) {
                throw new BusinessException("贈送申請缺少集團或門店資訊");
            }
            if (!StringUtils.hasText(adType)) {
                throw new BusinessException("贈送申請缺少廣告類型");
            }
            if (giftDays == null || giftDays <= 0) {
                throw new BusinessException("贈送數量必須大於 0");
            }
            if (validDays == null || validDays <= 0) {
                throw new BusinessException("贈送有效期必須大於 0");
            }
            if (!StringUtils.hasText(reason)) {
                throw new BusinessException("贈送申請缺少原因");
            }
        }
    }
}
