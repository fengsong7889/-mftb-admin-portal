package com.mftb.admin.dto;

import com.mftb.admin.entity.AdPricingSignboard;
import lombok.Data;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;

/**
 * 金字招牌计价配置展示 VO
 */
@Data
public class AdPricingSignboardVO {

    private Long id;
    /** 定价编号 */
    private String pricingNo;
    private Long algoId;
    /** 关联算法的业务编号；不使用定价编号或数据库主键冒充。 */
    private String algoCode;
    private String algoName;
    /** 广告名称（运营自拟，供购买页选择；纯展示，不参与金额与唯一性判定） */
    private String adName;
    /** 活动示例图 object_key */
    private String exampleImg;
    private String brand;
    private Integer channel;
    private Integer presaleDays;
    private Integer refundEnabled;
    /** 退款範圍:1=僅推廣前可退 2=推廣前與推廣中均可退;NULL=舊語義(全程逐日梯度) */
    private Integer refundScope;
    /** 推廣中退款剩餘量門檻(天/時段/曝光);NULL=1 */
    private Integer minRemainUnits;
    /** 推廣中未消耗付費本金扣費比例0-100;NULL=0 */
    private Integer inProgressFeePercent;
    /** 取消扣费梯度 JSON 字符串 */
    private String cancelFeeTiers;
    /** 折扣模式: global/local */
    private String discountMode;
    /** 全局折扣梯度 JSON 字符串 */
    private String globalDiscountTiers;
    private Integer status;
    /**
     * 关联算法不可售的原因码（null=可售）：金字招牌仍按「算法×頻道」配置定价，
     * 算法停用后这条配置就不能购买，列表要能说清原因。
     */
    private String saleBlockReason;
    private String remark;
    private String updatedBy;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;

    /** 标签计价明细 */
    private List<LabelPriceItem> signboardItems = new ArrayList<>();

    public static AdPricingSignboardVO from(AdPricingSignboard entity) {
        AdPricingSignboardVO vo = new AdPricingSignboardVO();
        vo.setId(entity.getId());
        vo.setPricingNo(entity.getPricingNo());
        vo.setAlgoId(entity.getAlgoId());
        vo.setAlgoName(entity.getAlgoName());
        vo.setAdName(entity.getAdName());
        vo.setExampleImg(entity.getExampleImg());
        vo.setBrand(entity.getBrand());
        vo.setChannel(entity.getChannel());
        vo.setPresaleDays(entity.getPresaleDays());
        vo.setRefundEnabled(entity.getRefundEnabled());
        vo.setRefundScope(entity.getRefundScope());
        vo.setMinRemainUnits(entity.getMinRemainUnits());
        vo.setInProgressFeePercent(entity.getInProgressFeePercent());
        vo.setCancelFeeTiers(entity.getCancelFeeTiers());
        vo.setDiscountMode(entity.getDiscountMode());
        vo.setGlobalDiscountTiers(entity.getGlobalDiscountTiers());
        vo.setStatus(entity.getStatus());
        vo.setRemark(entity.getRemark());
        vo.setUpdatedBy(entity.getUpdatedBy());
        vo.setCreatedAt(entity.getCreatedAt());
        vo.setUpdatedAt(entity.getUpdatedAt());
        return vo;
    }

    /** 标签计价条目 */
    @Data
    public static class LabelPriceItem {
        private Long id;
        /** 标签类型 */
        private String labelType;
        /** 场景（all_macau/all_macau_category/district/district_category/null） */
        private String scenario;
        /** 是否启用 */
        private Boolean enabled;
        /** 标签日单价（MOP/天） */
        private BigDecimal price;
        /** 梯度折扣 JSON */
        private String discountTiers;
    }
}
