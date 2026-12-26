package com.mftb.admin.entity;

import com.baomidou.mybatisplus.annotation.FieldFill;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableLogic;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.time.LocalDateTime;

/**
 * 人气商家计价主实体（差异层，对应「销售定价」菜单）
 */
@Data
@TableName("biz_ad_pricing_hot")
public class AdPricingHot {

    @TableId
    private Long id;

    /** 定价编号（按编号生成规则 config_pricing_hot 生成，如 DJRQ20260812000） */
    private String pricingNo;

    /** 关联算法ID（biz_ad_algorithm.id） */
    private Long algoId;

    /** 算法名称快照 */
    private String algoName;

    /** 广告名称（运营自拟，供购买页选择；纯展示，不参与金额与唯一性判定） */
    private String adName;

    /** 活动示例图 object_key */
    private String exampleImg;

    /** 所属品牌 */
    private String brand;

    /** 业务频道 */
    private Integer channel;

    /** 预售天数（今天起 N 天可售，超出为待开售），默认 30 */
    private Integer presaleDays;

    /** 赠送天数每日现金价值（MOP），用于人气商家赠送天数抵扣计算 */
    @TableField(insertStrategy = com.baomidou.mybatisplus.annotation.FieldStrategy.NOT_NULL)
    private Integer giftCashValue;

    /** 退款开关: 1=允许退款 2=不允许 */
    private Integer refundEnabled;
    /** 退款範圍:1=僅推廣前可退 2=推廣前與推廣中均可退;NULL=舊語義(全程逐日梯度) */
    private Integer refundScope;
    /** 推廣中退款剩餘量門檻(天/時段/曝光);NULL=1 */
    private Integer minRemainUnits;
    /** 推廣中未消耗付費本金扣費比例0-100;NULL=0 */
    private Integer inProgressFeePercent;

    /** 多格梯度折扣（JSON 字符串，按购买格子数匹配，如 [{"minDays":3,"discount":95}]） */
    private String discountTiers;
    private Boolean discountEnabled;
    private String discountMode;
    private String smallDiscountTiers;
    private String largeDiscountTiers;

    /** 取消扣费梯度（JSON 字符串） */
    private String cancelFeeTiers;

    /** 屏蔽商家开关: 1=启用 2=关闭 */
    private Integer blockMerchant;

    /** 屏蔽商家列表（JSON 字符串） */
    private String blockList;

    /** 服务状态: 1=启用 2=停用 */
    private Integer status;

    /** 备注 */
    private String remark;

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
