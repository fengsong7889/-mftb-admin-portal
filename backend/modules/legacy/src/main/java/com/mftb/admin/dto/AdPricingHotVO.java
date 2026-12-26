package com.mftb.admin.dto;

import com.mftb.admin.entity.AdPricingHot;
import lombok.Data;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;

/**
 * 人气商家计价配置展示 VO
 */
@Data
public class AdPricingHotVO {

    private Long id;
    /** 定价编号（按编号生成规则 config_pricing_hot 生成，如 DJRQ20260812000） */
    private String pricingNo;
    private Long algoId;
    private String algoName;
    /** 广告名称（运营自拟，供购买页选择；纯展示，不参与金额与唯一性判定） */
    private String adName;
    /** 活动示例图 object_key */
    private String exampleImg;
    private String brand;
    private Integer channel;
    private Integer presaleDays;
    /** 赠送天数每日现金价值（MOP） */
    private Integer giftCashValue;
    private Integer refundEnabled;
    /** 退款範圍:1=僅推廣前可退 2=推廣前與推廣中均可退;NULL=舊語義(全程逐日梯度) */
    private Integer refundScope;
    /** 推廣中退款剩餘量門檻(天/時段/曝光);NULL=1 */
    private Integer minRemainUnits;
    /** 推廣中未消耗付費本金扣費比例0-100;NULL=0 */
    private Integer inProgressFeePercent;
    /** 多格梯度折扣 JSON 字符串 */
    private String discountTiers;
    private Boolean discountEnabled;
    private String discountMode;
    private String smallDiscountTiers;
    private String largeDiscountTiers;
    /** 取消扣费梯度 JSON 字符串 */
    private String cancelFeeTiers;
    private Integer blockMerchant;
    /** 屏蔽商家列表 JSON 字符串 */
    private String blockList;
    private Integer status;
    private String remark;
    private String updatedBy;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;

    /** 皮肤计价（定价界面自定义皮肤） */
    private List<SkinPriceItem> skins = new ArrayList<>();

    public static AdPricingHotVO from(AdPricingHot entity) {
        AdPricingHotVO vo = new AdPricingHotVO();
        vo.setId(entity.getId());
        vo.setPricingNo(entity.getPricingNo());
        vo.setAlgoId(entity.getAlgoId());
        vo.setAlgoName(entity.getAlgoName());
        vo.setAdName(entity.getAdName());
        vo.setExampleImg(entity.getExampleImg());
        vo.setBrand(entity.getBrand());
        vo.setChannel(entity.getChannel());
        vo.setPresaleDays(entity.getPresaleDays());
        vo.setGiftCashValue(entity.getGiftCashValue());
        vo.setRefundEnabled(entity.getRefundEnabled());
        vo.setRefundScope(entity.getRefundScope());
        vo.setMinRemainUnits(entity.getMinRemainUnits());
        vo.setInProgressFeePercent(entity.getInProgressFeePercent());
        vo.setDiscountTiers(entity.getDiscountTiers());
        vo.setDiscountEnabled(com.mftb.admin.util.HotDiscountPolicy.enabled(entity.getDiscountEnabled(), entity.getDiscountTiers()));
        vo.setDiscountMode(com.mftb.admin.util.HotDiscountPolicy.mode(entity.getDiscountMode()));
        vo.setSmallDiscountTiers(entity.getSmallDiscountTiers());
        vo.setLargeDiscountTiers(entity.getLargeDiscountTiers());
        vo.setCancelFeeTiers(entity.getCancelFeeTiers());
        vo.setBlockMerchant(entity.getBlockMerchant());
        vo.setBlockList(entity.getBlockList());
        vo.setStatus(entity.getStatus());
        vo.setRemark(entity.getRemark());
        vo.setUpdatedBy(entity.getUpdatedBy());
        vo.setCreatedAt(entity.getCreatedAt());
        vo.setUpdatedAt(entity.getUpdatedAt());
        return vo;
    }

    /** 皮肤计价条目 */
    @Data
    public static class SkinPriceItem {
        private Long id;
        private String skinName;
        private String templateKey;
        private String displayMode;
        private BigDecimal price;
        /** 边框方式: none=无边框 color=选择配色 image=上传边框图 */
        private String borderType;
        /** 边框颜色(HEX, borderType=color时生效) */
        private String borderColor;
        /** 菜品展示布局: grid=大图拼列 carousel=阶梯轮播 */
        private String dishLayout;
        /** 皮肤段位: classic=经典 premium=精选 flagship=旗舰 ultimate=至尊 */
        private String tier;
    }
}
