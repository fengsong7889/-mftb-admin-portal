package com.mftb.admin.dto;

import com.mftb.admin.entity.AdPricingRevive;
import lombok.Data;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;

/**
 * 盘活复苏计价配置展示 VO
 */
@Data
public class AdPricingReviveVO {

    private Long id;
    /** 定价编号（按编号生成规则 config_pricing_revive 生成，如 DJPH20260812000） */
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
    private Integer refundEnabled;
    /** 退款範圍:1=僅推廣前可退 2=推廣前與推廣中均可退;NULL=舊語義(全程逐日梯度) */
    private Integer refundScope;
    /** 推廣中退款剩餘量門檻(天/時段/曝光);NULL=1 */
    private Integer minRemainUnits;
    /** 推廣中未消耗付費本金扣費比例0-100;NULL=0 */
    private Integer inProgressFeePercent;
    /** 多天梯度折扣 JSON 字符串 */
    private String discountTiers;
    /** 取消扣费梯度 JSON 字符串 */
    private String cancelFeeTiers;
    private Integer blockMerchant;
    /** 屏蔽商家列表 JSON 字符串 */
    private String blockList;
    private Integer status;
    /**
     * 关联算法不可售的原因码（null=可售）：定价开关与算法可售状态是两个维度，
     * 列表必须能解释「状态是启用、购买页却选不到」到底卡在哪一步。
     */
    private String saleBlockReason;
    private String remark;
    private String updatedBy;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;

    /** 分商圈计价 */
    private List<RegionPriceItem> regionPrices = new ArrayList<>();

    public static AdPricingReviveVO from(AdPricingRevive entity) {
        AdPricingReviveVO vo = new AdPricingReviveVO();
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
        vo.setDiscountTiers(entity.getDiscountTiers());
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

    /** 商圈计价条目 */
    @Data
    public static class RegionPriceItem {
        private Long id;
        private Integer region;
        private BigDecimal dailyPrice;
        /** 每天销售个数（库存） */
        private Integer dailySalesLimit;
    }
}
