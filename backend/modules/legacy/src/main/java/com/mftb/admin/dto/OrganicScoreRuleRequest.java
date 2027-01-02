package com.mftb.admin.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import lombok.Data;

import java.math.BigDecimal;

/**
 * 自然流量评分规则新增/编辑请求
 */
@Data
public class OrganicScoreRuleRequest {

    /** 所属维度: 1=商业 2=店铺 4=平台 */
    @NotNull(message = "維度不能為空")
    private Integer dimension;

    /** 规则名称 */
    @NotBlank(message = "規則名稱不能為空")
    private String name;

    /** 计分说明 */
    @NotBlank(message = "計分說明不能為空")
    private String description;

    /** 计分方式: 1=规则加分 2=衰减函数 3=规则减分 4=金额倍率 5=梯度计分 6=条件计分 */
    @NotNull(message = "計分方式不能為空")
    private Integer mode;

    /** 分值 */
    private Integer score;

    /** 前提条件 */
    private String prerequisites;

    /** 统计天数 */
    private Integer statDays;

    /** 历史基线天数 */
    private Integer statDaysTotal;

    /** 近期对比天数 */
    private Integer statDaysRecent;

    /** 配送范围分层分数 JSON 字符串 */
    private String rangeScores;

    /** 分时段配送范围分数 JSON 字符串 */
    private String timeRangeScores;

    /** 梯度档位 JSON 字符串 */
    private String tiers;

    /** 条件计分项 JSON 字符串 */
    private String conditionItems;

    /** 计算周期: NIGHTLY / DAILY / SCHEDULED */
    private String calcCycle;

    /** 定时监控间隔小时数 */
    private BigDecimal calcIntervalHours;

    /** 高峰时段定义 JSON */
    private String peakTimeRanges;

    /** 每单固定扣分 */
    private Integer deductionPerOrder;

    /** 衰减系数 */
    private BigDecimal decayCoefficient;

    /** 屏蔽商家列表 JSON 字符串 */
    private String blockedMerchants;

    /** 活动加分配置 JSON 字符串（STB_09 活动加分规则使用） */
    private String activityItems;

    /** 倍数梯度计分配置 JSON 字符串（COM_01 满额立减规则使用，以门店客单价为基准） */
    private String multiplierTiers;

    /** 门槛≤客单价时固定加分（仅 COM_01 使用） */
    private Integer thresholdScore;

    /** 区域扶持配置 JSON 字符串（仅 PLT_03 商家扶持使用，按区域独立配置） */
    private String regionConfigs;

    /** 减免运费计分配置 JSON 字符串（仅 COM_02 使用：门槛档位 + 报名分护栏） */
    private String freeShippingConfig;

    /** 平台会员红包计分配置 JSON 字符串（仅 COM_06 使用：报名分 + 商家加码梯度） */
    private String memberBonusConfig;

    /** 流量均衡合并配置 JSON 字符串（仅 PLT_03 使用：统计口径 + 区域梯度） */
    private String trafficBalanceConfig;

    /** 门店标签计分配置 JSON 字符串（仅 STB_04 使用：[{labelValue, labelName, score}]） */
    private String storeLabelConfig;

    /** 主營時段分時段计分配置 JSON 字符串（仅 STB_01 使用：[{periodValue, periodName, score}]） */
    private String timePeriodConfig;

    /** 距離衰減分時段满分配置 JSON 字符串（仅 PLT_01 使用：[{periodValue, periodName, score}]，score 为该时段满分） */
    private String decayPeriodConfig;

    /** 全澳格價分價格檔位計分配置 JSON 字符串（仅 PLT_PRICE 使用：[{levelValue, levelName, score}]） */
    private String priceLevelConfig;

    /** 人氣商家皮膚計分配置 JSON 字符串（仅 COM_POPULAR 使用：[{displayMode, tier, score}]） */
    private String popularSkinConfig;

    /** 出餐時長「快速出餐固定加分」第二档 JSON（仅 STB_07 使用：{maxMinutes, score}） */
    private String mealTimeQuickBand;

    /** 服务状态: 1=启用 2=停用 */
    @NotNull(message = "狀態不能為空")
    private Integer status;
}
