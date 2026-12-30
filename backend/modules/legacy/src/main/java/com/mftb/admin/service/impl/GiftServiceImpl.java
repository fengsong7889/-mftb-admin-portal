package com.mftb.admin.service.impl;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.dto.GiftApplyVO;
import com.mftb.admin.dto.GiftAvailableSummaryVO;
import com.mftb.admin.dto.GiftConsumeVO;
import com.mftb.admin.dto.GiftDeductRequest;
import com.mftb.admin.dto.GiftRecordRequest;
import com.mftb.admin.dto.GiftRecordVO;
import com.mftb.admin.dto.PageResult;
import com.mftb.admin.entity.BizGiftConsume;
import com.mftb.admin.entity.BizGiftRecord;
import com.mftb.admin.entity.BizMerchantGroup;
import com.mftb.admin.entity.BizStore;
import com.mftb.admin.mapper.BizGiftConsumeMapper;
import com.mftb.admin.mapper.BizGiftRecordMapper;
import com.mftb.admin.mapper.BizMerchantGroupMapper;
import com.mftb.admin.mapper.BizStoreMapper;
import com.mftb.admin.security.StoreScopeGuard;
import com.mftb.admin.service.FinApprovalService;
import com.mftb.admin.service.GiftService;
import com.mftb.admin.service.SysConfigService;
import com.mftb.admin.service.WorkflowConfigService;
import com.mftb.admin.service.support.GiftApprovalSupport;
import com.mftb.admin.service.support.GiftBusiness;
import com.mftb.admin.util.BizSeqService;
import com.mftb.admin.util.OperatorResolver;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.util.Comparator;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * 赠送管理服务实现
 */
@Service
@RequiredArgsConstructor
public class GiftServiceImpl implements GiftService {

    /** 流程配置中的赠送审批全局开关标识（biz_workflow_config.flow_type） */
    private static final String FLOW_TYPE_GIFT = "gift";
    /** 审批类型（biz_fin_approval.approval_type），前端据此路由赠送详情与通过后入账 */
    private static final String APPROVAL_TYPE_GIFT = "gift";
    /** 规则配置 key 前缀：按广告类型决定是否审批（gift_approval_new_store 等） */
    private static final String APPROVAL_RULE_PREFIX = "gift_approval_";
    /** 规则配置 key 前缀：按广告类型限制单次赠送上限，0=不限 */
    private static final String LIMIT_RULE_PREFIX = "gift_limit_";
    /** 记录状态：1=可用 2=已用完 3=已过期（与 biz_gift_record.status 注释一致） */
    private static final int STATUS_USABLE = 1;
    /** 多类型筛选上限，避免逗号串被滥用为超大批量条件 */
    private static final int MAX_TRADE_TYPE_FILTERS = 10;
    private static final int MAX_TRADE_TYPE_LENGTH = 32;

    private final BizGiftRecordMapper giftRecordMapper;
    private final BizGiftConsumeMapper giftConsumeMapper;
    private final BizMerchantGroupMapper groupMapper;
    private final BizStoreMapper storeMapper;
    private final OperatorResolver operatorResolver;
    private final WorkflowConfigService workflowConfigService;
    private final SysConfigService sysConfigService;
    private final StoreScopeGuard storeScopeGuard;
    private final GiftApprovalSupport giftApprovalSupport;
    private final FinApprovalService finApprovalService;

    @Override
    public PageResult<GiftRecordVO> listRecords(long page, long size, Long groupId, Long storeId, String brand,
                                                String adType, Integer businessType) {
        page = PageResult.normalizePage(page);
        size = PageResult.normalizeSize(size);

        // 同一门店+同一广告类型+同一业务的几笔赠送聚合为一行，逐笔记录在明细页查看
        List<GiftRecordVO> grouped = groupByStoreAdType(
                queryRecords(groupId, storeId, brand, adType, GiftBusiness.normalizeOrNull(businessType)));

        int total = grouped.size();
        int from = (int) Math.min((page - 1) * size, total);
        int to = (int) Math.min(from + size, total);
        List<GiftRecordVO> records = grouped.subList(from, to);
        enrichRecordGroupStore(records);
        return new PageResult<>(records, (long) total);
    }

    @Override
    public List<GiftRecordVO> listRecordsByStore(Long storeId, String adType, Integer businessType) {
        List<BizGiftRecord> records = giftRecordMapper.selectList(
                new LambdaQueryWrapper<BizGiftRecord>()
                        .eq(BizGiftRecord::getStoreId, storeId)
                        .eq(BizGiftRecord::getAdType, adType)
                        .eq(businessType != null, BizGiftRecord::getBusinessType, businessType)
                        .orderByDesc(BizGiftRecord::getId));
        List<GiftRecordVO> vos = records.stream().map(GiftRecordVO::from).toList();
        enrichRecordGroupStore(vos);
        return vos;
    }

    /** 按筛选条件查询全部赠送记录（最新在前） */
    private List<BizGiftRecord> queryRecords(Long groupId, Long storeId, String brand, String adType,
                                             Integer businessType) {
        LambdaQueryWrapper<BizGiftRecord> wrapper = new LambdaQueryWrapper<>();
        if (groupId != null) wrapper.eq(BizGiftRecord::getGroupId, groupId);
        if (storeId != null) wrapper.eq(BizGiftRecord::getStoreId, storeId);
        if (StringUtils.hasText(brand)) wrapper.eq(BizGiftRecord::getBrand, brand);
        if (StringUtils.hasText(adType)) wrapper.eq(BizGiftRecord::getAdType, adType);
        // 业务分类在分页前过滤：两侧额度同表共存，不切片会把团购行挤进外卖 Tab
        if (businessType != null) wrapper.eq(BizGiftRecord::getBusinessType, businessType);
        wrapper.orderByDesc(BizGiftRecord::getId);
        return giftRecordMapper.selectList(wrapper);
    }

    /**
     * 按门店+广告类型聚合：总/已用天数为历史累计，剩余天数只累计「当前可抵扣」的批次，组间按最新记录排序。
     * <p>剩余天数必须与下单抵扣的 {@link #availableDays} 同一口径（status=1 且 remaining&gt;0 且未过期）：
     * 之前这里无条件求和，过期批次照样计进去（生产事件 MD000009／盤活復蘇：expire_date=2026-08-05
     * 仍显示「1 天」），用户点进明细才发现这 1 天早已过期、根本抵扣不到。
     * <p>总/已用两列保留历史口径（它们是账本累计，不是可用额度），列表页只展示剩余天数。
     */
    private List<GiftRecordVO> groupByStoreAdType(List<BizGiftRecord> records) {
        Map<String, List<BizGiftRecord>> groups = new LinkedHashMap<>();
        for (BizGiftRecord record : records) {
            groups.computeIfAbsent(record.getStoreId() + "|" + record.getAdType() + "|" + record.getBusinessType()
                    + "|" + record.getBrand() + "|" + record.getCurrencyCode(), k -> new ArrayList<>())
                    .add(record);
        }
        LocalDate today = LocalDate.now();
        return groups.values().stream().map(list -> {
            GiftRecordVO vo = GiftRecordVO.from(list.get(0)); // 最新一笔作为行基础信息
            int totalDays = 0;
            int usedDays = 0;
            int remainingDays = 0;
            for (BizGiftRecord r : list) {
                totalDays += r.getTotalDays() == null ? 0 : r.getTotalDays();
                usedDays += r.getUsedDays() == null ? 0 : r.getUsedDays();
                if (isUsableOn(r, today)) {
                    remainingDays += r.getRemainingDays() == null ? 0 : r.getRemainingDays();
                }
            }
            vo.setTotalDays(totalDays);
            vo.setUsedDays(usedDays);
            vo.setRemainingDays(remainingDays);
            vo.setRecordCount(list.size());
            return vo;
        }).toList();
    }

    /**
     * 批次今天是否还能抵扣：与 {@link #usableRecords} 的 SQL 条件一一对应
     * （status=1、remaining_days&gt;0、expire_date &gt;= 今天）。
     * <p>expire_date 为 NULL 也算不可用：SQL 里 {@code >= ?} 对 NULL 恒为假，
     * 两边口径必须一致，否则会出现「列表有余额、下单说额度不足」。
     */
    private boolean isUsableOn(BizGiftRecord record, LocalDate today) {
        return record.getStatus() != null && record.getStatus() == STATUS_USABLE
                && record.getRemainingDays() != null && record.getRemainingDays() > 0
                && record.getExpireDate() != null && !record.getExpireDate().isBefore(today);
    }

    /**
     * 提交赠送申请（唯一正当入口）。
     * <p>审批启用时只建流程、不写额度记录：usableRecords 只看 status/remaining/expire 而不看
     * 审批状态，所以下单能扣到的额度必须已经是「通过」的。
     * <p>流程的 group_code 写集团业务编码而非主键：审批中心按数据范围过滤 group_code，
     * 写数字主键会让除超管以外的节点审批人永远看不到这条流程（生产事故 ZS202612250000 根因之一）。
     */
    @Override
    @Transactional(rollbackFor = Exception.class)
    public GiftApplyVO apply(GiftRecordRequest request) {
        BizMerchantGroup group = requireGroup(request.getGroupId());
        BizStore store = requireStore(request.getStoreId(), group);
        // 业务开通校验：不能给未开通团购的门店发团购额度（否则发得出、用不了，还会干扰两侧余额口径）
        requireBusinessEnabled(store, GiftBusiness.normalize(request.getBusinessType()));
        // 编号规则与上限先校验：不能等流程建好、审批走完了才发现生成不了赠送ID或额度超限
        requireGiftRule(request);
        requireWithinLimit(request);
        if (!requireGiftApproval(request.getAdType())) {
            BizGiftRecord record = giftApprovalSupport.insertApproved(
                    giftApprovalSupport.commandFromRequest(request, null));
            return GiftApplyVO.ofDirect(record.getId(), record.getGiftId());
        }
        String flowNo = finApprovalService.submitApprovalFlow(APPROVAL_TYPE_GIFT, group.getGroupCode(),
                group.getGroupName(), request.getBrand(), giftApprovalSupport.buildExtra(request, group, store));
        return GiftApplyVO.ofFlow(flowNo);
    }

    /**
     * 直接入账赠送额度（审批停用时的写入点）。
     * <p>审批启用中的广告类型一律拒绝：历史上这个端点在审批开启时也会自己建一条流程装饰一下，
     * 但记录当场就以可用状态落库，绕开审批拿额度并不需要突破任何校验。
     */
    @Override
    @Transactional(rollbackFor = Exception.class)
    public GiftRecordVO createRecord(GiftRecordRequest request) {
        if (requireGiftApproval(request.getAdType())) {
            throw new BusinessException("該廣告類型的贈送需經審批，請從「新增贈送」提交申請");
        }
        BizMerchantGroup group = requireGroup(request.getGroupId());
        BizStore store = requireStore(request.getStoreId(), group);
        requireBusinessEnabled(store, GiftBusiness.normalize(request.getBusinessType()));
        requireGiftRule(request);
        requireWithinLimit(request);
        BizGiftRecord record = giftApprovalSupport.insertApproved(
                giftApprovalSupport.commandFromRequest(request, request.getApprovalNo()));
        GiftRecordVO vo = GiftRecordVO.from(record);
        enrichRecordGroupStore(List.of(vo));
        return vo;
    }

    /** 集团存在 + 在当前账号数据范围内；返回实体供取集团业务编码 */
    private BizMerchantGroup requireGroup(Long groupId) {
        BizMerchantGroup group = groupId == null ? null : groupMapper.selectById(groupId);
        if (group == null) throw new BusinessException("集團不存在");
        storeScopeGuard.assertGroupAllowed(group.getGroupCode());
        return group;
    }

    /** 门店存在 + 归属所选集团 + 门店级数据范围（防跨集团/跨门店赠送） */
    private BizStore requireStore(Long storeId, BizMerchantGroup group) {
        BizStore store = storeId == null ? null : storeMapper.selectById(storeId);
        if (store == null) throw new BusinessException("門店不存在");
        if (!group.getId().equals(store.getGroupId())) throw new BusinessException("門店不屬於所選集團");
        storeScopeGuard.assertStoreIdAllowed(store.getId());
        return store;
    }

    /** 广告类型必须有赠送ID编号规则，否则入账阶段必然失败 */
    private void requireGiftRule(GiftRecordRequest request) {
        if (BizSeqService.giftRuleKey(request.getAdType()) == null) {
            throw new BusinessException("未知廣告類型，無法生成贈送ID: " + request.getAdType());
        }
    }

    /**
     * 发放侧的业务开通校验（真值取 biz_store.biz_channel：1=美食外卖 2=超市百货 3=团购到店）。
     * <p>只拦团购一侧：外卖到家是存量默认业务，大量种子门店的 biz_channel 为空，
     * 对它做强校验会把现有发放链路全部打断；而「未开通团购却能领团购额度」是新增能力
     * 独有的越权面，必须在服务端拦住（前端 Tab 收窄只是体验，不是边界）。
     * <p>口径与商家端权重分一致（{@code MerchantStoreScoreService.supportsBusiness}）。
     */
    private void requireBusinessEnabled(BizStore store, int businessType) {
        if (businessType != GiftBusiness.GROUP_BUY) {
            return;
        }
        String raw = store.getBizChannel();
        boolean opened = raw != null && java.util.Arrays.stream(raw.split(","))
                .map(String::trim).anyMatch("3"::equals);
        if (!opened) {
            throw new BusinessException("門店「" + store.getStoreName() + "」未開通團購到店業務，無法發放團購額度");
        }
    }

    /** 规则配置「限制天數/次數」后端重验（0=不限）：前端 max 校验只是 UX，不能当安全边界 */
    private void requireWithinLimit(GiftRecordRequest request) {
        int limit = intRule(LIMIT_RULE_PREFIX + request.getAdType(), 0);
        Integer giftDays = request.getGiftDays();
        if (limit > 0 && giftDays != null && giftDays > limit) {
            throw new BusinessException("單次贈送數量超出限制：上限 " + limit + "，當前申請 " + giftDays);
        }
    }

    /** 是否必须审批：规则配置按广告类型覆盖全局开关；未落库或值非法时回落流程配置的 gift 开关 */
    private boolean requireGiftApproval(String adType) {
        Boolean rule = boolRule(sysConfigService.getConfigValueCached(APPROVAL_RULE_PREFIX + adType));
        return rule == null ? workflowConfigService.isApprovalEnabled(FLOW_TYPE_GIFT) : rule;
    }

    /** sys_config 布尔值解析：只认 true/false/1/0，其它值不猜 */
    private static Boolean boolRule(String raw) {
        if (raw == null) return null;
        String value = raw.trim();
        if ("true".equalsIgnoreCase(value) || "1".equals(value)) return Boolean.TRUE;
        if ("false".equalsIgnoreCase(value) || "0".equals(value)) return Boolean.FALSE;
        return null;
    }

    private int intRule(String key, int fallback) {
        String raw = sysConfigService.getConfigValueCached(key);
        if (raw == null) return fallback;
        try {
            return Integer.parseInt(raw.trim());
        } catch (NumberFormatException e) {
            return fallback;
        }
    }

    @Override
    public GiftRecordVO getRecordDetail(Long id) {
        BizGiftRecord record = giftRecordMapper.selectById(id);
        if (record == null) throw new BusinessException("贈送記錄不存在");
        GiftRecordVO vo = GiftRecordVO.from(record);
        enrichRecordGroupStore(List.of(vo));
        return vo;
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public void deductDays(Long id, GiftDeductRequest request) {
        BizGiftRecord record = giftRecordMapper.selectById(id);
        if (record == null) throw new BusinessException("贈送記錄不存在");
        if (record.getRemainingDays() < request.getDeductDays()) {
            throw new BusinessException("扣除天數不能超過剩餘天數 " + record.getRemainingDays());
        }

        // 更新赠送记录
        record.setUsedDays(record.getUsedDays() + request.getDeductDays());
        record.setRemainingDays(record.getRemainingDays() - request.getDeductDays());
        if (record.getRemainingDays() == 0) {
            record.setStatus(2); // 已用完
        }
        record.setUpdatedBy(operatorResolver.currentOperatorName());
        giftRecordMapper.updateById(record);

        // 写入消费流水
        BizGiftConsume consume = new BizGiftConsume();
        consume.setGiftRecordId(id);
        consume.setGiftId(record.getGiftId());
        consume.setGroupId(record.getGroupId());
        consume.setGroupName(record.getGroupName());
        consume.setStoreId(record.getStoreId());
        consume.setStoreName(record.getStoreName());
        consume.setBrand(record.getBrand());
        consume.setAdType(record.getAdType());
        consume.setBusinessType(record.getBusinessType());
        consume.setTradeType("manual_deduct");
        consume.setBalanceChange(-request.getDeductDays());
        consume.setChangeDate(LocalDate.now());
        consume.setRemainingDays(record.getRemainingDays());
        consume.setRemark(request.getReason());
        giftConsumeMapper.insert(consume);
    }

    @Override
    public PageResult<GiftConsumeVO> listConsume(long page, long size, Long groupId, Long storeId,
                                                  String brand, String adType, String tradeType, String tradeTypes,
                                                  String giftId, String orderNo, String algorithmId,
                                                  String startDate, String endDate, Integer businessType) {
        page = PageResult.normalizePage(page);
        size = PageResult.normalizeSize(size);
        LambdaQueryWrapper<BizGiftConsume> wrapper = new LambdaQueryWrapper<>();
        if (groupId != null) wrapper.eq(BizGiftConsume::getGroupId, groupId);
        if (storeId != null) wrapper.eq(BizGiftConsume::getStoreId, storeId);
        if (StringUtils.hasText(brand)) wrapper.eq(BizGiftConsume::getBrand, brand);
        if (StringUtils.hasText(adType)) wrapper.eq(BizGiftConsume::getAdType, adType);
        // 流水按业务切片：分页页大且不可控，靠前端过滤会让某一侧 Tab 看起来缺行
        Integer normalizedBusiness = GiftBusiness.normalizeOrNull(businessType);
        if (normalizedBusiness != null) wrapper.eq(BizGiftConsume::getBusinessType, normalizedBusiness);
        if (StringUtils.hasText(tradeType)) wrapper.eq(BizGiftConsume::getTradeType, tradeType);
        List<String> normalizedTradeTypes = parseTradeTypes(tradeTypes);
        if (!normalizedTradeTypes.isEmpty()) wrapper.in(BizGiftConsume::getTradeType, normalizedTradeTypes);
        if (StringUtils.hasText(giftId)) wrapper.like(BizGiftConsume::getGiftId, giftId);
        if (StringUtils.hasText(orderNo)) wrapper.like(BizGiftConsume::getOrderNo, orderNo);
        if (StringUtils.hasText(algorithmId)) wrapper.like(BizGiftConsume::getAlgorithmId, algorithmId);
        if (StringUtils.hasText(startDate)) wrapper.ge(BizGiftConsume::getChangeDate, LocalDate.parse(startDate));
        if (StringUtils.hasText(endDate)) wrapper.le(BizGiftConsume::getChangeDate, LocalDate.parse(endDate));
        wrapper.orderByDesc(BizGiftConsume::getId);

        Page<BizGiftConsume> pageResult = giftConsumeMapper.selectPage(new Page<>(page, size), wrapper);
        List<GiftConsumeVO> records = pageResult.getRecords().stream()
                .map(GiftConsumeVO::from)
                .toList();
        enrichConsumeGroupStore(records);
        return new PageResult<>(records, pageResult.getTotal());
    }

    /** 解析逗号分隔的交易类型白名单输入；空项忽略，超量/超长 fail closed。 */
    private List<String> parseTradeTypes(String tradeTypes) {
        if (!StringUtils.hasText(tradeTypes)) return List.of();
        String[] parts = tradeTypes.split(",", -1);
        if (parts.length > MAX_TRADE_TYPE_FILTERS) {
            throw new BusinessException(422, "交易类型筛选数量过多");
        }
        List<String> types = new ArrayList<>();
        for (String part : parts) {
            String type = part.trim();
            if (type.isEmpty()) continue;
            if (type.length() > MAX_TRADE_TYPE_LENGTH) {
                throw new BusinessException(422, "交易类型筛选值过长");
            }
            if (!types.contains(type)) types.add(type);
        }
        return types;
    }

    @Override
    public int availableDays(Long storeId, String adType, int businessType) {
        return availableDays(storeId, adType, businessType, com.mftb.admin.service.support.BillingMoney.LEGACY_MOP, null);
    }

    @Override
    public int availableDays(Long storeId, String adType, int businessType, String currencyCode, String brand) {
        return usableRecords(storeId, adType, businessType, currencyCode, brand, false).stream()
                .mapToInt(r -> r.getRemainingDays() == null ? 0 : r.getRemainingDays())
                .sum();
    }

    @Override
    public GiftAvailableSummaryVO availableSummary(Long storeId, Integer businessType) {
        if (storeId == null) return new GiftAvailableSummaryVO();
        return aggregateSummary(usableRecordsByStore(storeId, businessType));
    }

    @Override
    public GiftAvailableSummaryVO availableSummaryByGroupBrand(String groupCode, String brand, Integer businessType, Long storeId) {
        GiftAvailableSummaryVO empty = new GiftAvailableSummaryVO();
        if (!StringUtils.hasText(groupCode) || !StringUtils.hasText(brand)) return empty;
        BizMerchantGroup group = groupMapper.selectOne(new LambdaQueryWrapper<BizMerchantGroup>()
                .eq(BizMerchantGroup::getGroupCode, groupCode.trim()).last("LIMIT 1"));
        if (group == null) return empty;
        // 门店数据权限收敛：商家账号只合计本帳號授权门店的赠送；平台会话 null 表示不限制
        List<Long> allowedStores = storeScopeGuard.allowedStoreIds();
        if (allowedStores != null && allowedStores.isEmpty()) return empty;
        // 指定门店时先验授权再收窄：越权门店一律空汇总，不泄露额度；集团归属由下方 group_id 条件兼验
        if (storeId != null && allowedStores != null && !allowedStores.contains(storeId)) return empty;
        var query = new LambdaQueryWrapper<BizGiftRecord>()
                .eq(BizGiftRecord::getGroupId, group.getId())
                .eq(BizGiftRecord::getBrand, brand.trim())
                .eq(BizGiftRecord::getCurrencyCode, com.mftb.admin.service.support.BillingMoney.LEGACY_MOP)
                .eq(BizGiftRecord::getStatus, STATUS_USABLE).gt(BizGiftRecord::getRemainingDays, 0)
                .ge(BizGiftRecord::getExpireDate, LocalDate.now());
        Integer normalized = GiftBusiness.normalizeOrNull(businessType);
        if (normalized != null) query.eq(BizGiftRecord::getBusinessType, normalized);
        if (storeId != null) query.eq(BizGiftRecord::getStoreId, storeId);
        else if (allowedStores != null) query.in(BizGiftRecord::getStoreId, allowedStores);
        return aggregateSummary(giftRecordMapper.selectList(query));
    }

    /** 门店级与品牌级汇总共用同一聚合口径：按广告类型合计余额，天数与曝光分列，不跨单位相加。 */
    private static GiftAvailableSummaryVO aggregateSummary(List<BizGiftRecord> records) {
        GiftAvailableSummaryVO summary = new GiftAvailableSummaryVO();
        Map<String, Integer> amounts = new LinkedHashMap<>();
        for (BizGiftRecord record : records) {
            int remaining = record.getRemainingDays() == null ? 0 : record.getRemainingDays();
            amounts.merge(record.getAdType(), remaining, Integer::sum);
        }
        amounts.forEach((adType, amount) -> {
            GiftAvailableSummaryVO.Item item = new GiftAvailableSummaryVO.Item();
            item.setAdType(adType);
            item.setAvailable(amount);
            item.setUnit("traffic_ad".equals(adType) ? "exposure" : "day");
            summary.getItems().add(item);
            if ("exposure".equals(item.getUnit())) {
                summary.setTotalExposures(summary.getTotalExposures() + amount);
            } else {
                summary.setTotalDays(summary.getTotalDays() + amount);
            }
        });
        return summary;
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public void deductForOrder(Long storeId, String adType, int businessType, int days, String orderNo,
                               String algorithmId, String algorithmName) {
        deductForOrder(storeId, adType, businessType, days, orderNo, algorithmId, algorithmName,
                com.mftb.admin.service.support.BillingMoney.LEGACY_MOP, null);
    }

    @Override
    @Transactional(rollbackFor=Exception.class)
    public void deductForOrder(Long storeId, String adType, int businessType, int days, String orderNo,
                               String algorithmId, String algorithmName, String currencyCode, String brand) {
        if (storeId == null || !StringUtils.hasText(adType) || days <= 0) {
            return;
        }
        List<BizGiftRecord> records = usableRecords(storeId, adType, businessType, currencyCode, brand, true);
        int total = records.stream().mapToInt(r -> r.getRemainingDays() == null ? 0 : r.getRemainingDays()).sum();
        if (total < days) {
            throw new BusinessException("贈送天數餘額不足，當前可用 " + total + " 天");
        }
        int remaining = days;
        for (BizGiftRecord record : records) {
            if (remaining <= 0) {
                break;
            }
            int balance = record.getRemainingDays() == null ? 0 : record.getRemainingDays();
            if (balance <= 0) {
                continue;
            }
            int deduct = Math.min(balance, remaining);
            // 原子扣减: WHERE remaining_days >= deduct 保证并发下不超扣; 影响行数 0 表示余额已被并发扣减
            if (giftRecordMapper.deductAtomic(record.getId(), deduct,
                    operatorResolver.currentOperatorName()) == 0) {
                throw new BusinessException("贈送天數餘額不足，請刷新後重試");
            }
            // 仅同步内存快照供消费流水使用, 不再整体回写记录(避免覆盖并发扣减结果)
            record.setUsedDays((record.getUsedDays() == null ? 0 : record.getUsedDays()) + deduct);
            record.setRemainingDays(balance - deduct);

            BizGiftConsume consume = new BizGiftConsume();
            consume.setGiftRecordId(record.getId());
            consume.setGiftId(record.getGiftId());
            consume.setGroupId(record.getGroupId());
            consume.setGroupName(record.getGroupName());
            consume.setStoreId(record.getStoreId());
            consume.setStoreName(record.getStoreName());
            consume.setBrand(record.getBrand());
            consume.setCurrencyCode(record.getCurrencyCode());
            consume.setBillingTerritoryCode(record.getBillingTerritoryCode());
            consume.setAdType(record.getAdType());
            consume.setBusinessType(record.getBusinessType());
            consume.setTradeType("ad_purchase");
            consume.setBalanceChange(-deduct);
            consume.setChangeDate(LocalDate.now());
            consume.setAlgorithmId(algorithmId);
            consume.setAlgorithmName(algorithmName);
            consume.setOrderNo(orderNo);
            consume.setRemainingDays(record.getRemainingDays());
            consume.setRemark("廣告購買抵扣 訂單" + (orderNo == null ? "" : orderNo));
            giftConsumeMapper.insert(consume);
            remaining -= deduct;
        }
    }

    /**
     * 广告退款回补赠送权益：按本单 ad_purchase 消费流水对应批次逆序（到期日晚的先回）回补，
     * 仅回补未过期批次且不触碰其效期；已回补流水（ad_refund_restore）计入防重，重复调用幂等。
     * <p>调用方须在同一事务内持有广告订单行锁；返回实际回补数量，过期部分由调用方在文案中披露。
     */
    @Override
    @Transactional(rollbackFor = Exception.class)
    public int restoreForOrder(Long storeId, String adType, int businessType, int days, String orderNo,
                               String algorithmId, String algorithmName) {
        if (storeId == null || !StringUtils.hasText(adType) || days <= 0 || !StringUtils.hasText(orderNo)) {
            return 0;
        }
        List<BizGiftConsume> purchases = giftConsumeMapper.selectList(new LambdaQueryWrapper<BizGiftConsume>()
                .eq(BizGiftConsume::getOrderNo, orderNo)
                .eq(BizGiftConsume::getTradeType, "ad_purchase")
                .orderByDesc(BizGiftConsume::getId));
        int alreadyRestored = giftConsumeMapper.selectList(new LambdaQueryWrapper<BizGiftConsume>()
                .eq(BizGiftConsume::getOrderNo, orderNo)
                .eq(BizGiftConsume::getTradeType, "ad_refund_restore")).stream()
                .mapToInt(c -> c.getBalanceChange() == null ? 0 : -c.getBalanceChange()).sum();
        int need = days - alreadyRestored;
        if (purchases.isEmpty() || need <= 0) {
            return 0;
        }
        java.util.Set<Long> recordIds = purchases.stream()
                .map(BizGiftConsume::getGiftRecordId).filter(java.util.Objects::nonNull)
                .collect(java.util.stream.Collectors.toCollection(java.util.LinkedHashSet::new));
        List<BizGiftRecord> records = giftRecordMapper.selectBatchIds(recordIds).stream()
                // 只回补本业务的批次：跨业务回补会把外卖额度充进团购余额
                .filter(record -> GiftBusiness.normalize(record.getBusinessType()) == businessType)
                .collect(java.util.stream.Collectors.toCollection(java.util.ArrayList::new));
        // 到期日降序=后扣先回；仅未过期批次，不顺延效期、不新建批次、不折现
        records.sort(Comparator.comparing(BizGiftRecord::getExpireDate,
                Comparator.nullsLast(Comparator.reverseOrder())));
        java.time.LocalDate today = java.time.LocalDate.now();
        String operator = operatorResolver.currentOperatorName();
        int restored = 0;
        for (BizGiftRecord record : records) {
            if (restored >= need) {
                break;
            }
            if (record.getExpireDate() != null && record.getExpireDate().isBefore(today)) {
                continue;
            }
            int used = record.getUsedDays() == null ? 0 : record.getUsedDays();
            if (used <= 0) {
                continue;
            }
            int restore = Math.min(used, need - restored);
            // 原子回补: WHERE used_days >= restore 防并发双回; 影响行 0 视为余额漂移，跳过不阻断退款
            if (giftRecordMapper.restoreAtomic(record.getId(), restore, operator) == 0) {
                continue;
            }
            BizGiftConsume consume = new BizGiftConsume();
            consume.setGiftRecordId(record.getId());
            consume.setGiftId(record.getGiftId());
            consume.setGroupId(record.getGroupId());
            consume.setGroupName(record.getGroupName());
            consume.setStoreId(record.getStoreId());
            consume.setStoreName(record.getStoreName());
            consume.setBrand(record.getBrand());
            consume.setCurrencyCode(record.getCurrencyCode());
            consume.setBillingTerritoryCode(record.getBillingTerritoryCode());
            consume.setAdType(record.getAdType());
            consume.setBusinessType(record.getBusinessType());
            consume.setTradeType("ad_refund_restore");
            consume.setBalanceChange(restore);
            consume.setChangeDate(today);
            consume.setAlgorithmId(algorithmId);
            consume.setAlgorithmName(algorithmName);
            consume.setOrderNo(orderNo);
            consume.setRemainingDays((record.getRemainingDays() == null ? 0 : record.getRemainingDays()) + restore);
            consume.setRemark("廣告退款回補 訂單" + orderNo);
            giftConsumeMapper.insert(consume);
            restored += restore;
        }
        return restored;
    }

    /** 门店在指定广告类型+业务下可用赠送记录（可用、未过期、有余额），按到期时间升序（FIFO） */
    private List<BizGiftRecord> usableRecords(Long storeId, String adType, int businessType,
                                              String currencyCode, String brand, boolean lock) {
        com.mftb.admin.service.BillingMetadataService.validateCurrencyCode(currencyCode);
        var query = new LambdaQueryWrapper<BizGiftRecord>().eq(BizGiftRecord::getStoreId, storeId)
                .eq(BizGiftRecord::getAdType, adType).eq(BizGiftRecord::getCurrencyCode, currencyCode)
                // 业务隔离：只有同业务的批次才能被本单抵扣，NULL（未迁移脏数据）按外卖回落
                .eq(BizGiftRecord::getBusinessType, GiftBusiness.normalize(businessType))
                .eq(BizGiftRecord::getStatus, 1).gt(BizGiftRecord::getRemainingDays, 0)
                .ge(BizGiftRecord::getExpireDate, LocalDate.now()).orderByAsc(BizGiftRecord::getExpireDate)
                .orderByAsc(BizGiftRecord::getId);
        if (StringUtils.hasText(brand)) query.eq(BizGiftRecord::getBrand, brand);
        if (lock) query.last("FOR UPDATE");
        return giftRecordMapper.selectList(query);
    }

    /** 门店全广告类型可用记录：与 availableDays/下单扣减共用 status/remaining/expire 谓词；businessType 为 null 时跨业务汇总 */
    private List<BizGiftRecord> usableRecordsByStore(Long storeId, Integer businessType) {
        var query = new LambdaQueryWrapper<BizGiftRecord>().eq(BizGiftRecord::getStoreId, storeId)
                .eq(BizGiftRecord::getCurrencyCode, com.mftb.admin.service.support.BillingMoney.LEGACY_MOP)
                .eq(BizGiftRecord::getStatus, STATUS_USABLE).gt(BizGiftRecord::getRemainingDays, 0)
                .ge(BizGiftRecord::getExpireDate, LocalDate.now()).orderByAsc(BizGiftRecord::getExpireDate)
                .orderByAsc(BizGiftRecord::getId);
        Integer normalized = GiftBusiness.normalizeOrNull(businessType);
        if (normalized != null) query.eq(BizGiftRecord::getBusinessType, normalized);
        return giftRecordMapper.selectList(query);
    }

    /** 列表补充真实集团/门店数据: 业务编号 + 最新名称 (已删除的保留快照名称) */
    private void enrichRecordGroupStore(List<GiftRecordVO> records) {
        Map<Long, BizMerchantGroup> groupMap = groupMapByIds(
                records.stream().map(GiftRecordVO::getGroupId).collect(Collectors.toSet()));
        Map<Long, BizStore> storeMap = storeMapByIds(
                records.stream().map(GiftRecordVO::getStoreId).collect(Collectors.toSet()));
        for (GiftRecordVO vo : records) {
            BizMerchantGroup group = groupMap.get(vo.getGroupId());
            if (group != null) {
                vo.setGroupCode(group.getGroupCode());
                vo.setGroupName(group.getGroupName());
            }
            BizStore store = storeMap.get(vo.getStoreId());
            if (store != null) {
                vo.setStoreCode(store.getStoreCode());
                vo.setStoreName(store.getStoreName());
            }
        }
    }

    /** 消费流水补充真实集团/门店数据 */
    private void enrichConsumeGroupStore(List<GiftConsumeVO> records) {
        Map<Long, BizMerchantGroup> groupMap = groupMapByIds(
                records.stream().map(GiftConsumeVO::getGroupId).collect(Collectors.toSet()));
        Map<Long, BizStore> storeMap = storeMapByIds(
                records.stream().map(GiftConsumeVO::getStoreId).collect(Collectors.toSet()));
        for (GiftConsumeVO vo : records) {
            BizMerchantGroup group = groupMap.get(vo.getGroupId());
            if (group != null) {
                vo.setGroupCode(group.getGroupCode());
                vo.setGroupName(group.getGroupName());
            }
            BizStore store = storeMap.get(vo.getStoreId());
            if (store != null) {
                vo.setStoreCode(store.getStoreCode());
                vo.setStoreName(store.getStoreName());
            }
        }
    }

    private Map<Long, BizMerchantGroup> groupMapByIds(Collection<Long> ids) {
        Set<Long> validIds = new HashSet<>();
        for (Long id : ids) {
            if (id != null) validIds.add(id);
        }
        if (validIds.isEmpty()) return Map.of();
        return groupMapper.selectBatchIds(validIds).stream()
                .collect(Collectors.toMap(BizMerchantGroup::getId, Function.identity()));
    }

    private Map<Long, BizStore> storeMapByIds(Collection<Long> ids) {
        Set<Long> validIds = new HashSet<>();
        for (Long id : ids) {
            if (id != null) validIds.add(id);
        }
        if (validIds.isEmpty()) return Map.of();
        return storeMapper.selectBatchIds(validIds).stream()
                .collect(Collectors.toMap(BizStore::getId, Function.identity()));
    }
}
