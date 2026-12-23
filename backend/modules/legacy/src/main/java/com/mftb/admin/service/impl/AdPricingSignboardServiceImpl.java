package com.mftb.admin.service.impl;

import com.mftb.admin.service.support.AdPricingExampleImg;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.dto.AdPricingSignboardRequest;
import com.mftb.admin.dto.AdPricingSignboardVO;
import com.mftb.admin.dto.PageResult;
import com.mftb.admin.entity.AdPricingSignboard;
import com.mftb.admin.entity.AdPricingSignboardLabel;
import com.mftb.admin.entity.AdAlgorithm;
import com.mftb.admin.mapper.AdPricingSignboardLabelMapper;
import com.mftb.admin.mapper.AdPricingSignboardMapper;
import com.mftb.admin.mapper.AdAlgorithmMapper;
import com.mftb.admin.service.AdPricingSignboardService;
import com.mftb.admin.service.support.AdSalesLifecycleGuard;
import com.mftb.admin.util.BizSeqService;
import com.mftb.admin.util.JsonUtils;
import com.mftb.admin.util.OperatorResolver;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.math.BigDecimal;
import java.util.HashSet;
import java.util.List;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * 金字招牌计价服务实现
 */
@Service
public class AdPricingSignboardServiceImpl extends
        AbstractAdPricingService<AdPricingSignboard, AdPricingSignboardVO, AdPricingSignboardRequest, AdPricingSignboardMapper>
        implements AdPricingSignboardService {

    /** 预售天数缺省值（金字招牌默认 7 天） */
    private static final int DEFAULT_PRESALE_DAYS = 7;

    /** 编号生成规则 key */
    public static final String RULE_PRICING_SIGNBOARD = "config_pricing_signboard";

    private static final Set<String> COMPARISON_LABELS = Set.of(
            "hot", "popular", "sales", "rating", "repurchase");
    private static final Set<String> SCENARIO_API_VALUES = Set.of(
            "all_macau", "all_macau_category", "district", "district_category");

    private final AdPricingSignboardLabelMapper labelMapper;
    private final BizSeqService bizSeqService;
    private final AdSalesLifecycleGuard lifecycleGuard;
    private final AdAlgorithmMapper algorithmMapper;

    public AdPricingSignboardServiceImpl(AdPricingSignboardMapper pricingMapper, OperatorResolver operatorResolver,
                                         AdPricingSignboardLabelMapper labelMapper, BizSeqService bizSeqService,
                                         AdSalesLifecycleGuard lifecycleGuard, AdAlgorithmMapper algorithmMapper) {
        super(pricingMapper, operatorResolver);
        this.labelMapper = labelMapper;
        this.bizSeqService = bizSeqService;
        this.lifecycleGuard = lifecycleGuard;
        this.algorithmMapper = algorithmMapper;
    }

    /* ==================== 接口方法 — 签名各异不能提至基类 ==================== */

    @Override
    public PageResult<AdPricingSignboardVO> page(long page, long size, Long algoId, String brand, Integer status) {
        page = PageResult.normalizePage(page);
        size = PageResult.normalizeSize(size);
        LambdaQueryWrapper<AdPricingSignboard> wrapper = new LambdaQueryWrapper<>();
        if (algoId != null) wrapper.eq(AdPricingSignboard::getAlgoId, algoId);
        if (StringUtils.hasText(brand)) wrapper.eq(AdPricingSignboard::getBrand, brand);
        if (status != null) wrapper.eq(AdPricingSignboard::getStatus, status);
        wrapper.orderByDesc(AdPricingSignboard::getId);

        Page<AdPricingSignboard> result = pricingMapper.selectPage(new Page<>(page, size), wrapper);
        List<AdPricingSignboardVO> records = result.getRecords().stream()
                .map(this::toVO)
                .toList();
        return new PageResult<>(records, result.getTotal());
    }

    @Override
    public AdPricingSignboardVO activeByAlgo(Long algoId) {
        AdPricingSignboard pricing = pricingMapper.selectOne(
                new LambdaQueryWrapper<AdPricingSignboard>()
                        .eq(AdPricingSignboard::getAlgoId, algoId)
                        .eq(AdPricingSignboard::getStatus, 1)
                        .orderByDesc(AdPricingSignboard::getId)
                        .last("LIMIT 1"));
        return pricing == null ? null : toVO(pricing);
    }

    /** 按「算法 + 業務頻道」取价；頻道為 null 時退回舊口徑（仅兼容未升級調用方） */
    @Override
    public AdPricingSignboardVO activeByAlgoAndChannel(Long algoId, Integer channel) {
        if (channel == null) {
            return activeByAlgo(algoId);
        }
        AdPricingSignboard pricing = pricingMapper.selectOne(
                new LambdaQueryWrapper<AdPricingSignboard>()
                        .eq(AdPricingSignboard::getAlgoId, algoId)
                        .eq(AdPricingSignboard::getChannel, channel)
                        .eq(AdPricingSignboard::getStatus, 1)
                        .orderByDesc(AdPricingSignboard::getId)
                        .last("LIMIT 1"));
        return pricing == null ? null : toVO(pricing);
    }

    @Override
    public AdPricingSignboardVO detailOrNull(Long id) {
        if (id == null) {
            return null;
        }
        AdPricingSignboard entity = pricingMapper.selectById(id);
        return entity == null ? null : toVO(entity);
    }

    @Override
    public List<Integer> listActiveChannels(Integer algoType, String brand) {
        LambdaQueryWrapper<AdPricingSignboard> wrapper = new LambdaQueryWrapper<AdPricingSignboard>()
                .select(AdPricingSignboard::getChannel, AdPricingSignboard::getAlgoId)
                .eq(AdPricingSignboard::getStatus, 1)
                .orderByAsc(AdPricingSignboard::getChannel);
        if (StringUtils.hasText(brand)) {
            wrapper.eq(AdPricingSignboard::getBrand, brand);
        }
        // 与星星同口径：只按"绑定没坏"过滤频道，不按算法状态过滤
        List<AdPricingSignboard> rows = pricingMapper.selectList(wrapper);
        Set<Long> validAlgoIds = lifecycleGuard.validBindingAlgoIds(
                rows.stream().map(AdPricingSignboard::getAlgoId).filter(Objects::nonNull).collect(Collectors.toSet()), algoType);
        return rows.stream()
                .filter(row -> row.getAlgoId() != null && validAlgoIds.contains(row.getAlgoId()))
                .map(AdPricingSignboard::getChannel)
                .filter(Objects::nonNull)
                .distinct()
                .toList();
    }

    /* ==================== 创建/更新前校验钩子 ==================== */

    @Override
    protected void preCreate(AdPricingSignboardRequest request) {
        // 2026-12-14 起同一算法同一频道允许多条定价同时启用（购买页按 pricingId 选方案），创建不再降级
    }

    @Override
    protected void preUpdate(Long id, AdPricingSignboardRequest request) {
        // 绑定算法与频道允许不变（历史上有换绑限制），定价条数不再限制
    }

    @Override
    protected void preStatusUpdate(AdPricingSignboard entity, Integer status) {
        // 金字招牌购买按定价 ID 取配置，但定价表单仍绑定算法：
        // 已停用的定价恢复启用时，绑定算法必须未删除且启用中，否则恢复出来就是一个选不到的配置。
        if (!Integer.valueOf(1).equals(status)) {
            return;
        }
        lifecycleGuard.requireAlgorithmEnabledForReopen(
                entity.getAlgoId(), AdSalesLifecycleGuard.TYPE_SIGNBOARD);
        lifecycleGuard.requireBrandMatches(
                lifecycleGuard.requireExistingBinding(entity.getAlgoId(), AdSalesLifecycleGuard.TYPE_SIGNBOARD),
                entity.getBrand());
    }

    /* ==================== 抽象方法实现 ==================== */

    @Override
    protected AdPricingSignboardVO toVO(AdPricingSignboard entity) {
        AdPricingSignboardVO vo = AdPricingSignboardVO.from(entity);
        // 定价列表直接携带绑定算法编号，不再依赖前端算法库权限或分页候选是否恰好包含它。
        AdAlgorithm algorithm = entity.getAlgoId() == null ? null : algorithmMapper.selectByIdIncludeDeleted(entity.getAlgoId());
        if (algorithm != null) {
            vo.setAlgoCode(algorithm.getAlgoCode());
            if (StringUtils.hasText(algorithm.getAlgoName())) vo.setAlgoName(algorithm.getAlgoName());
        }
        // 只读失配原因码：算法停用/已删除都不算失配（不影响售卖），只报"绑定坏了"
        vo.setSaleBlockReason(lifecycleGuard.bindingMismatchReason(
                AdSalesLifecycleGuard.TYPE_SIGNBOARD, entity.getAlgoId(), entity.getBrand()));
        List<AdPricingSignboardLabel> labels = labelMapper.selectList(
                new LambdaQueryWrapper<AdPricingSignboardLabel>()
                        .eq(AdPricingSignboardLabel::getPricingId, entity.getId())
                        .orderByAsc(AdPricingSignboardLabel::getId));
        for (AdPricingSignboardLabel label : labels) {
            AdPricingSignboardVO.LabelPriceItem item = new AdPricingSignboardVO.LabelPriceItem();
            item.setId(label.getId());
            item.setLabelType(label.getLabelType());
            item.setScenario(normalizeStoredScenario(label.getLabelType(), label.getScenario()));
            item.setEnabled(label.getEnabled() != null && label.getEnabled() == 1);
            item.setPrice(label.getPrice());
            item.setDiscountTiers(label.getDiscountTiers());
            vo.getSignboardItems().add(item);
        }
        return vo;
    }

    @Override
    protected String nextPricingNo() {
        return bizSeqService.next(RULE_PRICING_SIGNBOARD);
    }

    @Override
    protected void applyRequest(AdPricingSignboard entity, AdPricingSignboardRequest request) {
        // 换绑才要求算法可用；沿用既有绑定时算法停用/删除不得拦住保存（2026-12-03 定版）
        boolean rebinding = entity == null || entity.getAlgoId() == null
                || !entity.getAlgoId().equals(request.getAlgoId());
        AdAlgorithm algorithm = rebinding
                ? lifecycleGuard.requireSelectableAlgorithm(request.getAlgoId(), AdSalesLifecycleGuard.TYPE_SIGNBOARD)
                : lifecycleGuard.requireExistingBinding(request.getAlgoId(), AdSalesLifecycleGuard.TYPE_SIGNBOARD);
        lifecycleGuard.requireBrandMatches(algorithm, request.getBrand());
        entity.setAlgoId(algorithm.getId());
        entity.setAlgoName(StringUtils.hasText(request.getAlgoName()) ? request.getAlgoName() : algorithm.getAlgoName());
        entity.setAdName(trimToNull(request.getAdName()));
        entity.setExampleImg(AdPricingExampleImg.normalize(request.getExampleImg()));
        entity.setBrand(request.getBrand());
        entity.setChannel(request.getChannel());
        entity.setPresaleDays(request.getPresaleDays() == null || request.getPresaleDays() < 1
                ? DEFAULT_PRESALE_DAYS : request.getPresaleDays());
        entity.setRefundEnabled(request.getRefundEnabled() == null ? 1 : request.getRefundEnabled());
        entity.setCancelFeeTiers(request.getCancelFeeTiers() == null ? null : JsonUtils.toJson(request.getCancelFeeTiers()));
        entity.setDiscountMode(request.getDiscountMode() != null ? request.getDiscountMode() : "local");
        entity.setGlobalDiscountTiers(request.getGlobalDiscountTiers() == null ? null : JsonUtils.toJson(request.getGlobalDiscountTiers()));
        if (request.getStatus() != null) {
            entity.setStatus(request.getStatus());
        }
        entity.setRemark(request.getRemark());
    }

    @Override
    protected void saveChildren(Long pricingId, AdPricingSignboardRequest request) {
        saveLabelPrices(pricingId, request);
    }

    @Override
    protected void deleteChildren(Long pricingId) {
        labelMapper.delete(new LambdaQueryWrapper<AdPricingSignboardLabel>()
                .eq(AdPricingSignboardLabel::getPricingId, pricingId));
    }

    /* ==================== 实体 Hook（一行实现） ==================== */

    @Override protected AdPricingSignboard newEntity() { return new AdPricingSignboard(); }
    @Override protected void setPricingNo(AdPricingSignboard e, String no) { e.setPricingNo(no); }
    @Override protected Integer getStatus(AdPricingSignboard e) { return e.getStatus(); }
    @Override protected void setStatus(AdPricingSignboard e, Integer s) { e.setStatus(s); }
    @Override protected void setUpdatedBy(AdPricingSignboard e, String u) { e.setUpdatedBy(u); }
    @Override protected void setDeleted(AdPricingSignboard e, int d) { e.setDeleted(d); }
    @Override protected Long getId(AdPricingSignboard e) { return e.getId(); }

    /* ==================== 内部方法 ==================== */

    private void saveLabelPrices(Long pricingId, AdPricingSignboardRequest request) {
        List<AdPricingSignboardRequest.LabelPrice> items = request.getSignboardItems();
        if (items == null || items.isEmpty()) {
            return;
        }
        Set<String> seen = new HashSet<>();
        for (AdPricingSignboardRequest.LabelPrice item : items) {
            if (!StringUtils.hasText(item.getLabelType())) {
                throw new BusinessException("標籤類型不能為空");
            }
            String scenario = normalizeScenario(item.getLabelType(), item.getScenario());
            // 按 labelType + scenario 联合唯一校验
            String compositeKey = item.getLabelType() + ":" + (scenario != null ? scenario : "");
            if (!seen.add(compositeKey)) {
                throw new BusinessException("標籤配置重複: " + item.getLabelType()
                        + (StringUtils.hasText(scenario) ? "[" + scenario + "]" : ""));
            }
            AdPricingSignboardLabel entity = new AdPricingSignboardLabel();
            entity.setPricingId(pricingId);
            entity.setLabelType(item.getLabelType());
            entity.setScenario(scenario);
            entity.setEnabled(Boolean.TRUE.equals(item.getEnabled()) ? 1 : 0);
            entity.setPrice(item.getPrice() == null ? BigDecimal.ZERO : item.getPrice());
            entity.setDiscountTiers(item.getDiscountTiers() == null ? null : JsonUtils.toJson(item.getDiscountTiers()));
            entity.setDeleted(0);
            labelMapper.insert(entity);
        }
    }

    /** 读取历史定价时兼容 NULL 对比类场景，避免旧记录在四场景界面消失。 */
    static String normalizeStoredScenario(String labelType, String scenario) {
        if (!COMPARISON_LABELS.contains(labelType)) {
            return null;
        }
        String normalized = scenario == null ? "" : scenario.trim();
        return normalized.isEmpty() ? "all_macau" : normalized;
    }

    /** 对比类标签统一落到四个显式场景；历史 NULL 兼容为全澳对比，统计类继续无场景。 */
    static String normalizeScenario(String labelType, String scenario) {
        if (!COMPARISON_LABELS.contains(labelType)) {
            return null;
        }
        String normalized = scenario == null ? "" : scenario.trim();
        if (normalized.isEmpty()) {
            return "all_macau";
        }
        if (!SCENARIO_API_VALUES.contains(normalized)) {
            throw new BusinessException("無效場景: " + scenario);
        }
        return normalized;
    }
}
