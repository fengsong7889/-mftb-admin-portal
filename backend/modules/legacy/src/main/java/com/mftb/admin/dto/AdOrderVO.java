package com.mftb.admin.dto;

import com.mftb.admin.entity.AdOrder;
import lombok.Data;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 广告订单列表行 VO
 */
@Data
public class AdOrderVO {

    private Long id;
    private String orderNo;
    private Integer algoType;
    private Long algoId;
    private String algoName;
    private String algoCode;
    /** 成交定价编号快照（广告ID）；定价被删除后仍可说明依据哪条配置 */
    private String pricingNo;
    /** 成交定价的广告名称快照（改名不改历史；存量订单为空） */
    private String adName;
    private String brand;
    private String currencyCode;
    private String territoryCode;
    private Integer currencySnapshotSource;
    private Integer channel;
    private String groupCode;
    private String groupName;
    private String storeCode;
    private String storeName;
    /** 推广对象快照: 1=门店 2=商品 */
    private Integer targetType;
    /** 团购商品编码快照（仅商品订单） */
    private String productId;
    /** 团购商品名称快照（仅商品订单） */
    private String productName;
    /** 商品子行数量（多商品订单≥2；单商品/门店订单为 null，读取按 1 处理） */
    private Integer productCount;
    /**
     * 逐商品摘要（仅订单列表的团购商品订单装配，详情继续用 products）。
     * <p>不复用详情的 ProductLine：列表只要展示字段，带 cellCount/amount 会让调用方误以为
     * 可以拿它算部分退款，而列表口径本就没有逐格重算的裁决依据。
     */
    private List<ProductSummary> productSummaries;
    private String bdEmpId;
    private Integer operatorType;
    private String operatorId;
    private String operatorName;
    /** 门店地址（来自 biz_store.address，门店自身地址） */
    private String storeAddress;
    /** 购买商圈（明细去重聚合） */
    private List<Integer> regions;
    /** 购买时段（明细去重聚合, 如 breakfast/lunch） */
    private List<String> mealSlots;
    /** 按(商圈,日期)分组的购买时段（无敌星星） */
    private List<DateSlotGroup> dateSlots;
    /** 购买日期列表（盘活复苏按天售卖，明细 biz_date 去重排序） */
    private List<String> purchaseDays;
    /** 购买皮肤列表（人气商家明细 skin_name 去重排序） */
    private List<String> skinNames;
    /** 皮肤等级列表（人气商家：根据 skin_name 查定价配置 tier 去重排序） */
    private List<String> skinTiers;
    /** 按标签分组的购买日期（金字招牌：每个标签对应的日期列表） */
    private List<LabelDateGroup> labelDates;
    /** 业务频道（投流广告: 1=美食外卖 2=超市百货 3=团购到店，自定价配置回填） */
    private Integer bizChannel;
    /** 购买方式（投流广告: tier=预设档位, custom=自定义曝光） */
    private String trafficMode;
    /** 流量包名称（投流广告: 套餐名称或自定义曝光次数） */
    private String trafficPackageName;
    /** 购买曝光次数（投流广告） */
    private Long trafficImpressions;
    /** 投流时段（投流广告: business=营业时间, allday=全天） */
    private String deliverySlot;
    private Integer itemCount;
    private BigDecimal originalAmount;
    private BigDecimal discountAmount;
    private BigDecimal actualAmount;
    private BigDecimal refundAmount;
    /** 赠送天数抵扣快照 */
    private Integer giftDays;
    /** 赠送抵扣金额快照 */
    private BigDecimal giftAmount;
    /** 退款开关快照: 1=允许退款 2=不允许 */
    private Integer refundEnabled;
    private Integer status;
    private LocalDateTime orderTime;
    private LocalDateTime payTime;
    private String flowNo;
    private String remark;
    private LocalDateTime createdAt;

    /** 列表页逐商品摘要：商品成交快照 + 该商品当前适用门店 */
    @Data
    public static class ProductSummary {
        /** 团购商品编码（明细行归属，旧单明细缺失时回退主表快照） */
        private String productId;
        /** 商品名称成交快照（目录改名/下架不影响） */
        private String productName;
        /**
         * 当前适用门店（来自商品-门店绑定表，不是成交时范围快照）。
         * <p>空列表=商品存在但当前没绑定；null=目录已查不到该商品（范围不可用），
         * 两者必须分开，否则「没配门店」会被读成「拿不到数据」。
         */
        private List<GroupbuyProductVO.StoreRef> stores;
    }

    /** 按(商圈,日期)分组的时段 */
    @Data
    public static class DateSlotGroup {
        private Integer region;
        private String date;
        private List<String> slots;

        public DateSlotGroup() {}
        public DateSlotGroup(Integer region, String date, List<String> slots) {
            this.region = region;
            this.date = date;
            this.slots = slots;
        }
    }

    /** 按标签分组的日期（金字招牌） */
    @Data
    public static class LabelDateGroup {
        private String label;
        /** 场景: all_macau=全澳对比, all_macau_category=全澳品类对比, district=商圈对比, district_category=商圈品类对比, null=统计类 */
        private String scenario;
        private List<String> dates;

        public LabelDateGroup() {}
        public LabelDateGroup(String label, String scenario, List<String> dates) {
            this.label = label;
            this.scenario = scenario;
            this.dates = dates;
        }
    }

    public BillingTypes.MoneyView getMoney() {
        Map<String,BigDecimal> amounts=new LinkedHashMap<>();
        amounts.put("originalAmount",originalAmount);
        amounts.put("discountAmount",discountAmount);
        amounts.put("actualAmount",actualAmount);
        amounts.put("refundAmount",refundAmount);
        amounts.put("giftAmount",giftAmount);
        return com.mftb.admin.service.support.BillingMoney.view(currencyCode,amounts);
    }

    public static AdOrderVO from(AdOrder entity) {
        AdOrderVO vo = new AdOrderVO();
        vo.setId(entity.getId());
        vo.setOrderNo(entity.getOrderNo());
        vo.setAlgoType(entity.getAlgoType());
        vo.setAlgoId(entity.getAlgoId());
        vo.setAlgoName(entity.getAlgoName());
        vo.setAlgoCode(entity.getAlgoCode());
        vo.setPricingNo(entity.getPricingNo());
        vo.setAdName(entity.getAdName());
        vo.setBrand(entity.getBrand());
        vo.setCurrencyCode(entity.getCurrencyCode());
        vo.setTerritoryCode(entity.getBillingTerritoryCode());
        vo.setCurrencySnapshotSource(entity.getCurrencySnapshotSource());
        vo.setChannel(entity.getChannel());
        vo.setGroupCode(entity.getGroupCode());
        vo.setGroupName(entity.getGroupName());
        vo.setStoreCode(entity.getStoreCode());
        vo.setStoreName(entity.getStoreName());
        vo.setTargetType(entity.getTargetType() == null ? 1 : entity.getTargetType());
        vo.setProductId(entity.getProductId());
        vo.setProductName(entity.getProductName());
        vo.setProductCount(entity.getProductCount());
        vo.setBdEmpId(entity.getBdEmpId());
        vo.setOperatorType(entity.getOperatorType());
        vo.setOperatorId(entity.getOperatorId());
        vo.setOperatorName(entity.getOperatorName());
        vo.setItemCount(entity.getItemCount());
        vo.setOriginalAmount(entity.getOriginalAmount());
        vo.setDiscountAmount(entity.getDiscountAmount());
        vo.setActualAmount(entity.getActualAmount());
        vo.setRefundAmount(entity.getRefundAmount());
        vo.setGiftDays(entity.getGiftDays());
        vo.setGiftAmount(entity.getGiftAmount());
        vo.setRefundEnabled(entity.getRefundEnabled());
        vo.setStatus(entity.getStatus());
        vo.setOrderTime(entity.getOrderTime());
        vo.setPayTime(entity.getPayTime());
        vo.setFlowNo(entity.getFlowNo());
        vo.setRemark(entity.getRemark());
        vo.setCreatedAt(entity.getCreatedAt());
        return vo;
    }
}
