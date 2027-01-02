package com.mftb.admin.entity;

import com.baomidou.mybatisplus.annotation.FieldFill;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableLogic;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.math.BigDecimal;
import java.time.LocalDateTime;

/**
 * 自然流量评分规则实体
 */
@Data
@TableName("biz_organic_score_rule")
public class OrganicScoreRule {

    @TableId
    private Long id;

    /** 规则编码（COM_01 / STB_01 / PLT_01 等） */
    private String ruleCode;

    /** 所属维度: 1=商业 2=店铺 4=平台 */
    private Integer dimension;

    /** 规则名称 */
    private String name;

    /** 计分说明 */
    private String description;

    /** 计分方式: 1=规则加分 2=衰减函数 3=规则减分 4=金额倍率 5=梯度计分 6=条件计分 */
    private Integer mode;

    /** 分值（扣分为负值；金额倍率时填倍率） */
    private Integer score;

    /** 前提条件 */
    private String prerequisites;

    /** 统计天数 */
    private Integer statDays;

    /** 历史基线天数 */
    private Integer statDaysTotal;

    /** 近期对比天数 */
    private Integer statDaysRecent;

    /** 配送范围分层分数 JSON */
    private String rangeScores;

    /** 分时段配送范围分数 JSON */
    private String timeRangeScores;

    /** 梯度档位 JSON */
    private String tiers;

    /** 条件计分项 JSON */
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

    /** 屏蔽商家列表 JSON（店铺代码数组） */
    private String blockedMerchants;

    /** 活动加分配置 JSON（[{activityId, activityName, score}]，仅 STB_09 规则使用） */
    private String activityItems;

    /** 倍数梯度计分配置 JSON（[{multiplier, score}]，仅 COM_01 满额立减规则使用，以门店客单价为基准） */
    private String multiplierTiers;

    /** 门槛≤客单价时固定加分（仅 COM_01 使用） */
    private Integer thresholdScore;

    /** 区域配置 JSON（PLT_03 商家扶持 / PLT_04 订单过热调控，按区域独立配置） */
    private String regionConfigs;

    /** 减免运费计分配置 JSON（门槛档位 + 报名分护栏，仅 COM_02 规则使用） */
    private String freeShippingConfig;

    /** 平台会员红包计分配置 JSON（报名分 + 商家加码梯度，仅 COM_06 规则使用） */
    private String memberBonusConfig;

    /** 流量均衡合并配置 JSON（统一商家扶持与订单过热调控，统计口径 + 区域梯度，仅 PLT_03 使用） */
    private String trafficBalanceConfig;

    /** 门店标签计分配置 JSON（[{labelValue, labelName, score}]，仅 STB_04 使用） */
    private String storeLabelConfig;

    /**
     * 主營時段分時段计分配置 JSON（[{periodValue, periodName, score}]，仅 STB_01 使用）。
     * 本项改为按五餐段独立配分后，固定分 score 不再参与计算（由迁移置 0），
     * 避免外部计分引擎把固定分与时段分重复累加。
     */
    private String timePeriodConfig;

    /**
     * 距離衰減分時段满分配置 JSON（[{periodValue, periodName, score}]，score 语义为该时段「满分」，仅 PLT_01 使用）。
     * 满分改为按五餐段独立配置后，衰减系数仍全局单一（decay_coefficient）；
     * score 保留旧满分作 legacy 计分引擎兜底（DECAY 模式把 score 当满分，置 0 会立即让距离衰减归零），
     * 待引擎读新列后再收敛。
     */
    private String decayPeriodConfig;

    /**
     * 全澳格價分價格檔位計分配置 JSON（[{levelValue, levelName, score}]，僅 PLT_PRICE 使用）。
     * 商家外賣價格與全澳同類商家比價後的檔位（至低／持平），由業務系統傳入當前檔位，命中一檔即停不累加；
     * 本項得分只由本列決定，固定分 score 置 0，避免外部計分引擎重複累加。
     */
    private String priceLevelConfig;

    /**
     * 人氣商家皮膚計分配置 JSON（[{displayMode, tier, score}]，僅 COM_POPULAR 使用）。
     * 展示模式（small 小圖 / large 大圖）× 皮膚等級（classic/premium/flagship/ultimate）的二維格子分值；
     * 商家當前生效訂單所持皮膚命中已配置格子後只取最高一檔、不累加，未配置的格子不計分。
     * 本項得分只由本列決定，固定分 score 置 0，避免外部計分引擎重複累加。
     */
    private String popularSkinConfig;

    /**
     * 出餐時長「快速出餐固定加分」第二檔 JSON（{maxMinutes, score}，僅 STB_07 使用）。
     * 出餐時間 ≤ maxMinutes 分鐘時，在主檔「開啟自動校正 + 固定加分」之上再疊加一次固定加分；
     * null 或 maxMinutes/score 任一非正时本檔未启用，不參與計分。Phase 2 新列，
     * 舊行遷移 organic:stb07-meal-time-quick-band-v1 先注入預設 {15, 20}，运营可在界面修改或清空。
     */
    private String mealTimeQuickBand;

    /** 服务状态: 1=启用 2=停用 */
    private Integer status;

    /** 是否系统内置: 1=是 0=否 */
    private Integer builtin;

    /** 排序号 */
    private Integer sortOrder;

    /** 最后更新人 */
    private String updatedBy;

    /** 逻辑删除 */
    @TableLogic
    private Integer deleted;

    @TableField(fill = FieldFill.INSERT)
    private LocalDateTime createdAt;

    @TableField(fill = FieldFill.INSERT_UPDATE)
    private LocalDateTime updatedAt;
}
