package com.mftb.admin.dto;

import com.mftb.admin.entity.AdOrderItemHot;
import com.mftb.admin.entity.AdOrderItemNewStore;
import com.mftb.admin.entity.AdOrderItemRevive;
import com.mftb.admin.entity.AdOrderItemSignboard;
import com.mftb.admin.entity.AdOrderItemTimeSlot;
import com.mftb.admin.entity.AdOrderItemStar;
import com.mftb.admin.entity.AdOrderItemTraffic;
import lombok.Data;
import lombok.EqualsAndHashCode;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;

/**
 * 广告订单详情 VO（含无敌星星明细）
 */
@Data
@EqualsAndHashCode(callSuper = true)
public class AdOrderDetailVO extends AdOrderVO {

    /** 订单明细（格子列表） */
    private List<Item> items = new ArrayList<>();

    /** 全类型退款预估：只读成交快照与真实明细，整单及商品行均与实际退款同源。 */
    private RefundPreview refundPreview;

    @Data
    public static class RefundPreview {
        /** scheduled=逐项排期扣费，traffic=剩余曝光退款，newStore=仅终止赠送推广。 */
        private String mode;
        private String currencyCode;
        private Integer refundEnabled;
        private boolean rulesAvailable;
        private boolean canSubmit;
        private String reason;
        private String cancelFeeTiers;
        private Integer refundFeePercent;
        private BigDecimal paidAmount = BigDecimal.ZERO;
        private BigDecimal baseAmount = BigDecimal.ZERO;
        private BigDecimal discountAdjustmentAmount = BigDecimal.ZERO;
        private BigDecimal feeAmount = BigDecimal.ZERO;
        private BigDecimal refundAmount = BigDecimal.ZERO;
        /** 仅所有明细命中同一档时有值，跨档订单不得伪造统一费率。 */
        private BigDecimal feePercent;
        private Long remainDays;
        private List<RefundFeeLine> lines = new ArrayList<>();
        private LocalDateTime generatedAt;
    }

    @Data
    public static class RefundFeeLine {
        private LocalDate bizDate;
        private long remainDays;
        private BigDecimal feePercent;
        private int itemCount;
        private BigDecimal baseAmount = BigDecimal.ZERO;
        private BigDecimal refundAmount = BigDecimal.ZERO;
    }

    /** 仅由真实投流明细计算，绝不采用推广展示 Mock。 */
    private TrafficRefundPreview trafficRefundPreview;

    @Data
    public static class TrafficRefundPreview {
        private long purchased;
        private long consumed;
        private long remaining;
        private BigDecimal unitPrice = BigDecimal.ZERO;
        private int feePercent;
        private BigDecimal grossRefund = BigDecimal.ZERO;
        private BigDecimal feeAmount = BigDecimal.ZERO;
        private BigDecimal refundAmount = BigDecimal.ZERO;
        private boolean allowRefund;
    }

    /**
     * 推广商品行（仅商品订单 target_type=2）：按商品归属汇总格子数、金额与可售（核销）门店。
     * <p>
     * 下单只选集团不选门店，订单主表又不承载多商品归属，没有这份聚合前端就看不出
     * 「本单推了哪些商品、可在哪些门店核销」。非商品订单为空。
     */
    private List<ProductLine> products = new ArrayList<>();

    public static AdOrderDetailVO from(AdOrderVO order) {
        AdOrderDetailVO vo = new AdOrderDetailVO();
        vo.setId(order.getId());
        vo.setOrderNo(order.getOrderNo());
        vo.setAlgoType(order.getAlgoType());
        vo.setAlgoId(order.getAlgoId());
        vo.setAlgoName(order.getAlgoName());
        vo.setAlgoCode(order.getAlgoCode());
        vo.setPricingNo(order.getPricingNo());
        vo.setAdName(order.getAdName());
        // 推广对象与商品快照必须随详情下发：前端靠 targetType/productCount 判定
        // 「商品订单」与多商品子行区域，漏拷贝会让团购到店商品单退化成门店单展示
        vo.setTargetType(order.getTargetType());
        vo.setProductId(order.getProductId());
        vo.setProductName(order.getProductName());
        vo.setProductCount(order.getProductCount());
        vo.setBrand(order.getBrand());
        vo.setCurrencyCode(order.getCurrencyCode());
        vo.setTerritoryCode(order.getTerritoryCode());
        vo.setCurrencySnapshotSource(order.getCurrencySnapshotSource());
        vo.setChannel(order.getChannel());
        vo.setGroupCode(order.getGroupCode());
        vo.setGroupName(order.getGroupName());
        vo.setStoreCode(order.getStoreCode());
        vo.setStoreName(order.getStoreName());
        vo.setBdEmpId(order.getBdEmpId());
        vo.setOperatorType(order.getOperatorType());
        vo.setOperatorId(order.getOperatorId());
        vo.setOperatorName(order.getOperatorName());
        vo.setStoreAddress(order.getStoreAddress());
        vo.setRegions(order.getRegions());
        vo.setMealSlots(order.getMealSlots());
        vo.setDateSlots(order.getDateSlots());
        vo.setPurchaseDays(order.getPurchaseDays());
        vo.setSkinNames(order.getSkinNames());
        vo.setBizChannel(order.getBizChannel());
        vo.setTrafficMode(order.getTrafficMode());
        vo.setTrafficPackageName(order.getTrafficPackageName());
        vo.setTrafficImpressions(order.getTrafficImpressions());
        vo.setDeliverySlot(order.getDeliverySlot());
        vo.setItemCount(order.getItemCount());
        vo.setOriginalAmount(order.getOriginalAmount());
        vo.setDiscountAmount(order.getDiscountAmount());
        vo.setActualAmount(order.getActualAmount());
        vo.setRefundAmount(order.getRefundAmount());
        vo.setGiftDays(order.getGiftDays());
        vo.setGiftAmount(order.getGiftAmount());
        vo.setRefundEnabled(order.getRefundEnabled());
        vo.setStatus(order.getStatus());
        vo.setOrderTime(order.getOrderTime());
        vo.setPayTime(order.getPayTime());
        vo.setFlowNo(order.getFlowNo());
        vo.setRemark(order.getRemark());
        vo.setCreatedAt(order.getCreatedAt());
        return vo;
    }

    /** 推广商品行：商品归属、购买格子数/金额与可售门店范围（跨集团商品门店分属多个集团） */
    @Data
    public static class ProductLine {
        /** 商品编码（团购目录 biz_groupbuy_product.product_code） */
        private String productId;
        /** 商品名称（成交快照，目录已改名/删除时仍以订单为准） */
        private String productName;
        /** 购买格子数（= 该商品的明细行数） */
        private int cellCount;
        /** 该商品实付分摊金额合计 */
        private BigDecimal amount;
        /** 仍在投放的格子数（已退款行不计），前端据此判定是否展示按行退款入口 */
        private int activeCount;
        /** 本商品退款后剩余订单重算的预估，不能用整单预估冒充。 */
        private RefundPreview refundPreview;
        /** 可售（核销）门店全量，真源 biz_groupbuy_product_store；商品已从目录删除时为空 */
        private List<GroupbuyProductVO.StoreRef> stores = new ArrayList<>();
    }

    /** 订单明细行（商圈 x 日期 x 餐段） */
    @Data
    public static class Item {
        private Long id;
        private LocalDate bizDate;
        private Integer region;
        private String mealSlot;
        /** 皮肤名称（人气商家明细） */
        private String skinName;
        /** 场景（金字招牌：all_macau/all_macau_category/district/district_category/null） */
        private String scenario;
        /** 流量包名称（投流广告） */
        private String packageName;
        /** 购买曝光次数（投流广告） */
        private Long impressions;
        /** 已消耗曝光次数（投流广告，APP回写） */
        private Long consumedImpressions;
        /** 实际单价（投流广告: 实付÷曝光） */
        private BigDecimal unitPrice;
        /** 投流时段（投流广告: business/allday） */
        private String deliverySlot;
        /** 起投日（投流广告：预约起投；为空表示购买即投） */
        private LocalDate trafficStartDate;
        /** 精确起投时刻（澳门时间 UTC+08:00），旧订单为空。 */
        private LocalDateTime trafficStartAt;
        private BigDecimal originalPrice;
        private BigDecimal salePrice;
        private BigDecimal refundPrice;
        /** 团购商品编码快照（多商品订单按行归属；存量行空，前端回退主表商品） */
        private String productId;
        /** 团购商品名称快照（服务端从目录表覆盖） */
        private String productName;
        /** 投放状态: 1=待投放 2=已投放 3=已退款 */
        private Integer deliveryStatus;

        public static Item from(AdOrderItemStar entity) {
            Item item = new Item();
            item.setId(entity.getId());
            item.setBizDate(entity.getBizDate());
            item.setRegion(entity.getRegion());
            item.setMealSlot(entity.getMealSlot());
            item.setOriginalPrice(entity.getOriginalPrice());
            item.setSalePrice(entity.getSalePrice());
            item.setRefundPrice(entity.getRefundPrice());
            item.setProductId(entity.getProductId());
            item.setProductName(entity.getProductName());
            item.setDeliveryStatus(entity.getDeliveryStatus());
            return item;
        }

        /** 盘活复苏明细（无餐段维度） */
        public static Item from(AdOrderItemRevive entity) {
            Item item = new Item();
            item.setId(entity.getId());
            item.setBizDate(entity.getBizDate());
            item.setRegion(entity.getRegion());
            item.setMealSlot(null);
            item.setOriginalPrice(entity.getOriginalPrice());
            item.setSalePrice(entity.getSalePrice());
            item.setRefundPrice(entity.getRefundPrice());
            item.setDeliveryStatus(entity.getDeliveryStatus());
            return item;
        }

        /** 新店广告明细（无商圈/餐段/定价维度） */
        public static Item from(AdOrderItemNewStore entity) {
            Item item = new Item();
            item.setId(entity.getId());
            item.setBizDate(entity.getBizDate());
            item.setRegion(null);
            item.setMealSlot(null);
            item.setOriginalPrice(BigDecimal.ZERO);
            item.setSalePrice(BigDecimal.ZERO);
            item.setRefundPrice(BigDecimal.ZERO);
            item.setDeliveryStatus(entity.getDeliveryStatus());
            return item;
        }

        /** 人气商家明细（皮肤 x 日期，无商圈/餐段维度） */
        public static Item from(AdOrderItemHot entity) {
            Item item = new Item();
            item.setId(entity.getId());
            item.setBizDate(entity.getBizDate());
            item.setRegion(null);
            item.setMealSlot(null);
            item.setSkinName(entity.getSkinName());
            item.setOriginalPrice(entity.getOriginalPrice());
            item.setSalePrice(entity.getSalePrice());
            item.setRefundPrice(entity.getRefundPrice());
            item.setDeliveryStatus(entity.getDeliveryStatus());
            return item;
        }

        /** 金字招牌明细（标签 x 日期，无商圈/餐段维度） */
        public static Item from(AdOrderItemSignboard entity) {
            Item item = new Item();
            item.setId(entity.getId());
            item.setBizDate(entity.getBizDate());
            item.setRegion(null);
            item.setMealSlot(null);
            item.setSkinName(entity.getLabelType()); // 复用 skinName 字段展示标签类型
            item.setScenario(entity.getScenario());
            item.setOriginalPrice(entity.getOriginalPrice());
            item.setSalePrice(entity.getSalePrice());
            item.setRefundPrice(entity.getRefundPrice());
            item.setDeliveryStatus(entity.getDeliveryStatus());
            return item;
        }

        /** 時段推薦明細（時段 x 日期，復用 mealSlot 承載時段名） */
        public static Item from(AdOrderItemTimeSlot entity) {
            Item item = new Item();
            item.setId(entity.getId());
            item.setBizDate(entity.getBizDate());
            item.setRegion(null);
            item.setMealSlot(entity.getSlotName());
            item.setOriginalPrice(entity.getOriginalPrice());
            item.setSalePrice(entity.getSalePrice());
            item.setRefundPrice(entity.getRefundPrice());
            item.setDeliveryStatus(entity.getDeliveryStatus());
            return item;
        }

        /** 投流广告明细（预付流量包，无日期/商圈/餐段维度） */
        public static Item from(AdOrderItemTraffic entity) {
            Item item = new Item();
            item.setId(entity.getId());
            item.setBizDate(null);
            item.setRegion(null);
            item.setMealSlot(null);
            item.setPackageName(entity.getPackageName());
            item.setImpressions(entity.getImpressions() == null ? null : entity.getImpressions().longValue());
            item.setConsumedImpressions(entity.getConsumedImpressions() == null
                    ? null : entity.getConsumedImpressions().longValue());
            item.setUnitPrice(entity.getUnitPrice());
            item.setDeliverySlot(entity.getDeliverySlot());
            item.setTrafficStartDate(entity.getStartDate());
            item.setTrafficStartAt(entity.getStartAt());
            item.setOriginalPrice(entity.getOriginalPrice());
            item.setSalePrice(entity.getSalePrice());
            item.setRefundPrice(entity.getRefundPrice());
            item.setDeliveryStatus(entity.getDeliveryStatus());
            return item;
        }
    }
}
