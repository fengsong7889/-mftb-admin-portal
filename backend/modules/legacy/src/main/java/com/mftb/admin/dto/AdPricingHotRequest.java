package com.mftb.admin.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import lombok.Data;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;

/**
 * 人气商家计价配置新增/编辑请求
 */
@Data
public class AdPricingHotRequest {

    /** 关联算法ID（解耦后不再必填） */
    private Long algoId;

    /** 人气名称（历史字段，保留兼容存量行；名称口径已统一到「广告名称」，前端不再传本字段） */
    private String algoName;

    /** 广告名称（运营自拟，供购买页选择；人气商家的唯一名称口径，必填） */
    @NotBlank(message = "廣告名稱不能為空")
    @Size(max = 128, message = "廣告名稱不能超過 128 個字符")
    private String adName;

    /** 活动示例图 object_key */
    @Size(max = 128, message = "圖片標識不能超過 128 個字符")
    private String exampleImg;

    /** 所属品牌: flashBee / mFood */
    private String brand;

    /**
     * 业务频道（1=首页 2=外卖 3=超市 4=团购到店）。
     * <p>必填：人气商家定价与外卖/团购两侧购买入口全靠本字段切片，NULL 行会同时被
     * 两侧列表过滤掉（广告投放侧按 channel 白名单筛选），表现为「后台已配置、APP 无入口」
     * 的静默不一致，故在服务端口径上直接拦下。
     */
    @NotNull(message = "業務頻道不能為空")
    private Integer channel;

    /** 预售天数（今天起 N 天可售），缺省 30 */
    @NotNull(message = "預售天數不能為空")
    private Integer presaleDays;

    /** 赠送天数每日现金价值（MOP） */
    private Integer giftCashValue;

    /** 退款开关: 1=允许退款 2=不允许 */
    private Integer refundEnabled;
    /** 退款範圍:1=僅推廣前可退 2=推廣前與推廣中均可退;NULL=舊語義(全程逐日梯度) */
    private Integer refundScope;
    /** 推廣中退款剩餘量門檻(天/時段/曝光);NULL=1 */
    private Integer minRemainUnits;
    /** 推廣中未消耗付費本金扣費比例0-100;NULL=0 */
    private Integer inProgressFeePercent;

    /** 多格梯度折扣: [{"minDays":3,"discount":95},{"minDays":7,"discount":90}]（按购买格子数匹配） */
    private List<AdDiscountTier> discountTiers;
    /** 总开关为空时兼容历史共享规则。 */
    private Boolean discountEnabled;
    private String discountMode;
    private List<AdDiscountTier> smallDiscountTiers;
    private List<AdDiscountTier> largeDiscountTiers;

    /** 取消扣费梯度: [{"remainDays":0,"ratio":100},{"remainDays":3,"ratio":80}] */
    private List<Map<String, Object>> cancelFeeTiers;

    /** 屏蔽商家开关: 1=启用 2=关闭 */
    private Integer blockMerchant;

    /** 屏蔽商家列表 */
    private List<Map<String, Object>> blockList;

    /** 服务状态: 1=启用 2=停用 */
    private Integer status;

    /** 备注 */
    private String remark;

    /** 皮肤计价配置（整体替换, 定价界面自定义皮肤） */
    @NotEmpty(message = "請至少配置一個皮膚")
    private List<SkinPrice> skins;

    /** 皮肤计价条目 */
    @Data
    public static class SkinPrice {
        /** 皮肤名称 */
        private String skinName;
        private String templateKey;
        private String displayMode;
        /** 皮肤日单价（MOP） */
        private BigDecimal price;
        /** 边框方式: none=无边框 color=选择配色 image=上传边框图 */
        private String borderType;
        /** 边框颜色(HEX, borderType=color时生效) */
        private String borderColor;
        /** 菜品展示布局: grid=大图拼列 carousel=阶梯轮播（单选） */
        private String dishLayout;
        /** 皮肤段位: classic=经典 premium=精选 flagship=旗舰 ultimate=至尊 */
        private String tier;
    }
}
