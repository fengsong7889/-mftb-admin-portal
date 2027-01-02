package com.mftb.admin.service.impl;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.dto.OrganicScoreConfigVO;
import com.mftb.admin.dto.OrganicScoreDimensionRequest;
import com.mftb.admin.dto.OrganicScoreDimensionVO;
import com.mftb.admin.dto.OrganicScoreRuleRequest;
import com.mftb.admin.dto.OrganicScoreRuleVO;
import com.mftb.admin.entity.OrganicScoreDimension;
import com.mftb.admin.entity.OrganicScoreRule;
import com.mftb.admin.mapper.OrganicScoreDimensionMapper;
import com.mftb.admin.mapper.OrganicScoreRuleMapper;
import com.mftb.admin.service.OrganicScoreService;
import com.mftb.admin.util.OperatorResolver;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 自然流量评分配置管理服务实现
 */
@Service
@RequiredArgsConstructor
public class OrganicScoreServiceImpl implements OrganicScoreService {

    private static final DateTimeFormatter DISPLAY_FMT = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss");
    private static final Set<Integer> VALID_DIMENSIONS = Set.of(1, 2, 4);
    private static final Set<Integer> VALID_MODES = Set.of(1, 2, 3, 4, 5, 6, 7);
    private static final Set<Integer> VALID_STATUS = Set.of(1, 2);

    /** 服务状态存储编码：2=停用（与前端 ServiceStatus.DISABLED 一致），用于受保护计分项的停用守卫 */
    private static final int STATUS_DISABLED = 2;

    /**
     * 系统级不变量计分项编码：不可停用、时段档不可整体清空（与前端 PROTECTED_ORGANIC_RULE_IDS 对齐）。
     * PLT_01 距離衰減是瀑布流排序的基础因子，一旦被停用或时段档清空，距离分静默归零、排序照常跑却最难排查，
     * 故服务端硬拦（前端闸门只是 UX，绕过界面直接调 API 仍会破坏，必须在此裁决）。
     */
    private static final Set<String> PROTECTED_RULE_CODES = Set.of("PLT_01");

    /** 计分方式存储编码：1=规则加分（与前端 ScoreMode.RULE_BONUS 一致），用于加分规则的分值符号校验 */
    private static final int MODE_RULE_BONUS = 1;

    /** 计分方式存储编码：2=衰减函数（与前端 ScoreMode.DECAY 一致），用于满分/衰减系数的符号边界校验 */
    private static final int MODE_DECAY = 2;

    /** 维度 → 编码前缀映射 */
    private static final String PREFIX_COM = "COM";
    private static final String PREFIX_STB = "STB";
    private static final String PREFIX_PLT = "PLT";

    /** 匹配规范编码的正则：PREFIX_数字（如 COM_01, STB_12, PLT_06） */
    private static final Pattern CODE_PATTERN = Pattern.compile("^([A-Z]+)_(\\d+)$");

    private final OrganicScoreDimensionMapper dimensionMapper;
    private final OrganicScoreRuleMapper ruleMapper;
    private final OperatorResolver operatorResolver;

    @Override
    public OrganicScoreConfigVO getConfig() {
        OrganicScoreConfigVO config = new OrganicScoreConfigVO();

        // 查询维度权重（按排序号升序）
        List<OrganicScoreDimension> dimensions = dimensionMapper.selectList(
                new LambdaQueryWrapper<OrganicScoreDimension>()
                        .orderByAsc(OrganicScoreDimension::getSortOrder));
        config.setDimensions(dimensions.stream().map(this::toDimensionVO).toList());

        // 查询全部评分规则（按维度 + 排序号升序）
        List<OrganicScoreRule> rules = ruleMapper.selectList(
                new LambdaQueryWrapper<OrganicScoreRule>()
                        .orderByAsc(OrganicScoreRule::getDimension)
                        .orderByAsc(OrganicScoreRule::getSortOrder));
        config.setRules(rules.stream().map(this::toRuleVO).toList());

        return config;
    }

    @Override
    @Transactional
    public void updateDimensionWeights(List<OrganicScoreDimensionRequest> requests) {
        if (requests == null || requests.isEmpty()) {
            throw new BusinessException("權重配置不能為空");
        }
        String operator = operatorResolver.currentOperatorName();
        int totalWeight = 0;

        for (OrganicScoreDimensionRequest req : requests) {
            if (!VALID_DIMENSIONS.contains(req.getDimension())) {
                throw new BusinessException("無效的維度值: " + req.getDimension());
            }
            if (req.getWeight() == null || req.getWeight() < 0 || req.getWeight() > 100) {
                throw new BusinessException("權重必須在 0~100 之間");
            }
            totalWeight += req.getWeight();

            // 查找已有记录
            OrganicScoreDimension entity = dimensionMapper.selectOne(
                    new LambdaQueryWrapper<OrganicScoreDimension>()
                            .eq(OrganicScoreDimension::getDimension, req.getDimension()));
            if (entity == null) {
                entity = new OrganicScoreDimension();
                entity.setDimension(req.getDimension());
                entity.setWeight(req.getWeight());
                entity.setSortOrder(req.getDimension());
                entity.setUpdatedBy(operator);
                dimensionMapper.insert(entity);
            } else {
                entity.setWeight(req.getWeight());
                entity.setUpdatedBy(operator);
                dimensionMapper.updateById(entity);
            }
        }

        if (totalWeight != 100) {
            throw new BusinessException("維度權重總和必須等於 100%，當前為 " + totalWeight + "%");
        }
    }

    @Override
    @Transactional
    public OrganicScoreRuleVO createRule(OrganicScoreRuleRequest request) {
        validateRuleRequest(request);
        String operator = operatorResolver.currentOperatorName();

        // 生成规范编码：根据维度取前缀，查询该维度已有最大序号自增
        String ruleCode = generateNextRuleCode(request.getDimension());

        OrganicScoreRule entity = new OrganicScoreRule();
        entity.setRuleCode(ruleCode);
        entity.setDimension(request.getDimension());
        entity.setName(request.getName());
        entity.setDescription(request.getDescription());
        entity.setMode(request.getMode());
        entity.setScore(request.getScore() != null ? request.getScore() : 0);
        entity.setStatDays(request.getStatDays());
        entity.setStatDaysTotal(request.getStatDaysTotal());
        entity.setStatDaysRecent(request.getStatDaysRecent());
        entity.setRangeScores(request.getRangeScores());
        entity.setTimeRangeScores(request.getTimeRangeScores());
        entity.setTiers(request.getTiers());
        entity.setConditionItems(request.getConditionItems());
        entity.setCalcCycle(request.getCalcCycle());
        entity.setCalcIntervalHours(request.getCalcIntervalHours());
        entity.setPeakTimeRanges(request.getPeakTimeRanges());
        entity.setDeductionPerOrder(request.getDeductionPerOrder());
        entity.setDecayCoefficient(request.getDecayCoefficient());
        entity.setBlockedMerchants(request.getBlockedMerchants());
        entity.setActivityItems(request.getActivityItems());
        entity.setMultiplierTiers(request.getMultiplierTiers());
        entity.setThresholdScore(request.getThresholdScore());
        entity.setRegionConfigs(request.getRegionConfigs());
        entity.setFreeShippingConfig(request.getFreeShippingConfig());
        entity.setMemberBonusConfig(request.getMemberBonusConfig());
        entity.setTrafficBalanceConfig(request.getTrafficBalanceConfig());
        entity.setStoreLabelConfig(request.getStoreLabelConfig());
        entity.setTimePeriodConfig(request.getTimePeriodConfig());
        entity.setDecayPeriodConfig(request.getDecayPeriodConfig());
        entity.setPriceLevelConfig(request.getPriceLevelConfig());
        entity.setPopularSkinConfig(request.getPopularSkinConfig());
        entity.setMealTimeQuickBand(request.getMealTimeQuickBand());
        entity.setPrerequisites(request.getPrerequisites());
        entity.setStatus(request.getStatus());
        entity.setBuiltin(0);
        entity.setSortOrder(999);
        entity.setUpdatedBy(operator);
        ruleMapper.insert(entity);
        return toRuleVO(entity);
    }

    @Override
    @Transactional
    public OrganicScoreRuleVO updateRule(Long id, OrganicScoreRuleRequest request) {
        validateRuleRequest(request);
        OrganicScoreRule entity = ruleMapper.selectById(id);
        if (entity == null) {
            throw new BusinessException("評分規則不存在");
        }
        // 系统不变量守卫：距離衰減不可停用、时段档不可整体清空（前端已锁，此处为真正的安全边界）
        assertProtectedRuleEditable(entity, request);

        entity.setDimension(request.getDimension());
        entity.setName(request.getName());
        entity.setDescription(request.getDescription());
        entity.setMode(request.getMode());
        entity.setScore(request.getScore() != null ? request.getScore() : 0);
        entity.setStatDays(request.getStatDays());
        entity.setStatDaysTotal(request.getStatDaysTotal());
        entity.setStatDaysRecent(request.getStatDaysRecent());
        entity.setRangeScores(request.getRangeScores());
        entity.setTimeRangeScores(request.getTimeRangeScores());
        entity.setTiers(request.getTiers());
        entity.setConditionItems(request.getConditionItems());
        entity.setCalcCycle(request.getCalcCycle());
        entity.setCalcIntervalHours(request.getCalcIntervalHours());
        entity.setPeakTimeRanges(request.getPeakTimeRanges());
        entity.setDeductionPerOrder(request.getDeductionPerOrder());
        entity.setDecayCoefficient(request.getDecayCoefficient());
        entity.setBlockedMerchants(request.getBlockedMerchants());
        entity.setActivityItems(request.getActivityItems());
        entity.setMultiplierTiers(request.getMultiplierTiers());
        entity.setThresholdScore(request.getThresholdScore());
        entity.setRegionConfigs(request.getRegionConfigs());
        entity.setFreeShippingConfig(request.getFreeShippingConfig());
        entity.setMemberBonusConfig(request.getMemberBonusConfig());
        entity.setTrafficBalanceConfig(request.getTrafficBalanceConfig());
        entity.setStoreLabelConfig(request.getStoreLabelConfig());
        entity.setTimePeriodConfig(request.getTimePeriodConfig());
        entity.setDecayPeriodConfig(request.getDecayPeriodConfig());
        entity.setPriceLevelConfig(request.getPriceLevelConfig());
        entity.setPopularSkinConfig(request.getPopularSkinConfig());
        entity.setMealTimeQuickBand(request.getMealTimeQuickBand());
        entity.setPrerequisites(request.getPrerequisites());
        entity.setStatus(request.getStatus());
        entity.setUpdatedBy(operatorResolver.currentOperatorName());
        ruleMapper.updateById(entity);
        return toRuleVO(entity);
    }

    @Override
    @Transactional
    public void toggleRuleStatus(Long id) {
        OrganicScoreRule entity = ruleMapper.selectById(id);
        if (entity == null) {
            throw new BusinessException("評分規則不存在");
        }
        // 系统不变量：距離衰減等受保护项禁止通过状态开关停用（前端已隐藏开关入口，此处为服务端边界）
        if (PROTECTED_RULE_CODES.contains(entity.getRuleCode())) {
            throw new BusinessException("距離衰減為瀑布流排序基礎計分项，不可停用");
        }
        entity.setStatus(entity.getStatus() == 1 ? 2 : 1);
        entity.setUpdatedBy(operatorResolver.currentOperatorName());
        ruleMapper.updateById(entity);
    }

    @Override
    @Transactional
    public void deleteRule(Long id) {
        OrganicScoreRule entity = ruleMapper.selectById(id);
        if (entity == null) {
            throw new BusinessException("評分規則不存在");
        }
        if (entity.getBuiltin() != null && entity.getBuiltin() == 1) {
            throw new BusinessException("系統內置規則不可刪除");
        }
        ruleMapper.deleteById(id);
    }

    @Override
    @Transactional
    public void updateRuleScore(Long id, Integer score) {
        OrganicScoreRule entity = ruleMapper.selectById(id);
        if (entity == null) {
            throw new BusinessException("評分規則不存在");
        }
        if (score == null) {
            throw new BusinessException("分值不能為空");
        }
        entity.setScore(score);
        entity.setUpdatedBy(operatorResolver.currentOperatorName());
        ruleMapper.updateById(entity);
    }

    /* ──────── 支持规则编码（如 COM_07）或数字ID 的便捷方法 ──────── */

    @Override
    @Transactional
    public OrganicScoreRuleVO updateRuleByIdentifier(String identifier, OrganicScoreRuleRequest request) {
        return updateRule(resolveRuleId(identifier), request);
    }

    @Override
    @Transactional
    public void toggleRuleStatusByIdentifier(String identifier) {
        toggleRuleStatus(resolveRuleId(identifier));
    }

    @Override
    @Transactional
    public void deleteRuleByIdentifier(String identifier) {
        deleteRule(resolveRuleId(identifier));
    }

    @Override
    @Transactional
    public void updateRuleScoreByIdentifier(String identifier, Integer score) {
        updateRuleScore(resolveRuleId(identifier), score);
    }

    /**
     * 将路径参数解析为数字ID：
     * - 纯数字 → 直接作为 ID
     * - 非数字（如 COM_07） → 按 rule_code 查询对应 ID
     * 注意：@TableLogic 已自动过滤 deleted=1 的记录，无需显式添加 deleted 条件
     */
    private Long resolveRuleId(String identifier) {
        if (identifier == null || identifier.isBlank()) {
            throw new BusinessException("規則標識不能為空");
        }
        try {
            return Long.parseLong(identifier);
        } catch (NumberFormatException ignored) {
            // 非纯数字，按 rule_code 查找
        }
        OrganicScoreRule rule = ruleMapper.selectOne(
                new LambdaQueryWrapper<OrganicScoreRule>()
                        .eq(OrganicScoreRule::getRuleCode, identifier)
                        .last("LIMIT 1"));
        if (rule == null) {
            throw new BusinessException("評分規則不存在: " + identifier);
        }
        return rule.getId();
    }

    /** 校验规则请求参数 */
    private void validateRuleRequest(OrganicScoreRuleRequest request) {
        if (!VALID_DIMENSIONS.contains(request.getDimension())) {
            throw new BusinessException("無效的維度值: " + request.getDimension());
        }
        if (!VALID_MODES.contains(request.getMode())) {
            throw new BusinessException("無效的計分方式: " + request.getMode());
        }
        if (!VALID_STATUS.contains(request.getStatus())) {
            throw new BusinessException("無效的狀態值: " + request.getStatus());
        }
        // 加分規則分值不得為負：mode=1 的語義是「命中即加分」，負值會讓同一份配置在計分側被讀成扣分，
        // 與界面的「固定加分」標籤互相矛盾；前端的 0~200 只是 UX，符號邊界必須在後端裁決。
        // score 為 null 時不拦（新增/編輯路径均按未配置處理，createRule 會補 0）。
        if (Integer.valueOf(MODE_RULE_BONUS).equals(request.getMode())
                && request.getScore() != null && request.getScore() < 0) {
            throw new BusinessException("規則加分計分方式的分值不得為負: " + request.getScore());
        }
        // 衰減函數（mode=2）通用語義：滿分（score）不得為負、衰減係數配置時必須為正——
        // 負滿分或零/負係數會讓「距離越遠得分越低」的口徑在計分側反轉。按 mode 裁決，不按 rule_code 特判；
        // 兩者為 null 時不拦（可選字段，沿用 createRule 補默認的既有語義）。
        if (Integer.valueOf(MODE_DECAY).equals(request.getMode())) {
            if (request.getScore() != null && request.getScore() < 0) {
                throw new BusinessException("衰減函數計分方式的滿分不得為負: " + request.getScore());
            }
            if (request.getDecayCoefficient() != null && request.getDecayCoefficient().signum() <= 0) {
                throw new BusinessException("衰減函數計分方式的衰減係數必須為正: " + request.getDecayCoefficient());
            }
        }
    }

    /**
     * 受保护计分项（PLT_01 距離衰減）的编辑守卫：
     * 1) 禁止置为停用（status=2）——停用会让瀑布流距离维度静默失效；
     * 2) 禁止把 decay_period_config 整体清空（null/空白/空 items 数组）——清空后所有时段无满分，距离分归零。
     * 非受保护项直接放行。前端已锁死这些入口，此处是绕过前端直调 API 的真正边界。
     */
    private void assertProtectedRuleEditable(OrganicScoreRule entity, OrganicScoreRuleRequest request) {
        if (!PROTECTED_RULE_CODES.contains(entity.getRuleCode())) {
            return;
        }
        if (Integer.valueOf(STATUS_DISABLED).equals(request.getStatus())) {
            throw new BusinessException("距離衰減為瀑布流排序基礎計分项，不可停用");
        }
        if (isBlankOrEmptyDecayConfig(request.getDecayPeriodConfig())) {
            throw new BusinessException("距離衰減時段檔不可清空，否則距離排序會靜默失效");
        }
    }

    /** 判断距离衰减时段档配置是否被清空：null/空白/空 items 数组都算清空（轻量字符串判定，不引入 JSON 解析依赖） */
    private boolean isBlankOrEmptyDecayConfig(String json) {
        if (json == null || json.isBlank()) {
            return true;
        }
        String compact = json.replaceAll("\\s", "");
        return compact.equals("{\"items\":[]}");
    }

    /**
     * 根据维度生成下一个规范编码
     * <p>
     * 编码规则：
     * - 商业维度(1): COM_01 → COM_99 → COM_100
     * - 店铺维度(2): STB_01 → STB_02 → ...
     * - 平台维度(4): PLT_01 → PLT_02 → ...
     */
    private String generateNextRuleCode(Integer dimension) {
        String prefix = switch (dimension) {
            case 1 -> PREFIX_COM;
            case 2 -> PREFIX_STB;
            case 4 -> PREFIX_PLT;
            default -> throw new BusinessException("無效的維度值: " + dimension);
        };

        // 查询该维度下所有未删除的规则（@TableLogic 自动过滤 deleted）
        List<OrganicScoreRule> existingRules = ruleMapper.selectList(
                new LambdaQueryWrapper<OrganicScoreRule>()
                        .eq(OrganicScoreRule::getDimension, dimension));

        // 找出该前缀下最大的序号
        int maxSeq = 0;
        for (OrganicScoreRule rule : existingRules) {
            Matcher matcher = CODE_PATTERN.matcher(rule.getRuleCode());
            if (matcher.matches() && matcher.group(1).equals(prefix)) {
                int seq = Integer.parseInt(matcher.group(2));
                maxSeq = Math.max(maxSeq, seq);
            }
        }

        int nextSeq = maxSeq + 1;

        // 编码格式：前缀 + _ + 两位数字（01~99）或更多位数字（100+）
        return String.format("%s_%02d", prefix, nextSeq);
    }

    /** 维度实体 → VO */
    private OrganicScoreDimensionVO toDimensionVO(OrganicScoreDimension entity) {
        OrganicScoreDimensionVO vo = new OrganicScoreDimensionVO();
        vo.setId(entity.getId());
        vo.setDimension(entity.getDimension());
        vo.setWeight(entity.getWeight());
        vo.setSortOrder(entity.getSortOrder());
        return vo;
    }

    /** 规则实体 → VO */
    private OrganicScoreRuleVO toRuleVO(OrganicScoreRule entity) {
        OrganicScoreRuleVO vo = new OrganicScoreRuleVO();
        vo.setId(entity.getId());
        vo.setRuleCode(entity.getRuleCode());
        vo.setDimension(entity.getDimension());
        vo.setName(entity.getName());
        vo.setDescription(entity.getDescription());
        vo.setMode(entity.getMode());
        vo.setScore(entity.getScore());
        vo.setPrerequisites(entity.getPrerequisites());
        vo.setStatDays(entity.getStatDays());
        vo.setStatDaysTotal(entity.getStatDaysTotal());
        vo.setStatDaysRecent(entity.getStatDaysRecent());
        vo.setRangeScores(entity.getRangeScores());
        vo.setTimeRangeScores(entity.getTimeRangeScores());
        vo.setTiers(entity.getTiers());
        vo.setConditionItems(entity.getConditionItems());
        vo.setCalcCycle(entity.getCalcCycle());
        vo.setCalcIntervalHours(entity.getCalcIntervalHours());
        vo.setPeakTimeRanges(entity.getPeakTimeRanges());
        vo.setDeductionPerOrder(entity.getDeductionPerOrder());
        vo.setDecayCoefficient(entity.getDecayCoefficient());
        vo.setBlockedMerchants(entity.getBlockedMerchants());
        vo.setActivityItems(entity.getActivityItems());
        vo.setMultiplierTiers(entity.getMultiplierTiers());
        vo.setThresholdScore(entity.getThresholdScore());
        vo.setRegionConfigs(entity.getRegionConfigs());
        vo.setFreeShippingConfig(entity.getFreeShippingConfig());
        vo.setMemberBonusConfig(entity.getMemberBonusConfig());
        vo.setTrafficBalanceConfig(entity.getTrafficBalanceConfig());
        vo.setStoreLabelConfig(entity.getStoreLabelConfig());
        vo.setTimePeriodConfig(entity.getTimePeriodConfig());
        vo.setDecayPeriodConfig(entity.getDecayPeriodConfig());
        vo.setPriceLevelConfig(entity.getPriceLevelConfig());
        vo.setPopularSkinConfig(entity.getPopularSkinConfig());
        vo.setMealTimeQuickBand(entity.getMealTimeQuickBand());
        vo.setStatus(entity.getStatus());
        vo.setBuiltin(entity.getBuiltin());
        vo.setSortOrder(entity.getSortOrder());
        vo.setUpdatedBy(entity.getUpdatedBy());
        vo.setUpdateTime(entity.getUpdatedAt() != null ? entity.getUpdatedAt().format(DISPLAY_FMT) : null);
        return vo;
    }
}
