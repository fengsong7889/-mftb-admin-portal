/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service.support;

import com.mftb.admin.dto.AdPricingHotVO;
import com.mftb.admin.dto.AdPricingReviveVO;
import com.mftb.admin.dto.AdPricingSignboardVO;
import com.mftb.admin.dto.AdPricingStarVO;
import com.mftb.admin.dto.AdPricingTimeSlotVO;
import com.mftb.admin.entity.AdOrder;
import com.mftb.admin.entity.AdPricingTraffic;
import com.mftb.admin.util.JsonUtils;
import org.springframework.util.StringUtils;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

/**
 * 订单成交定价快照：下单那一刻把「退款/取消/金额重算会用到的定价配置」固化进订单，
 * 此后定价被停用、修改或删除，都不得改变已成交订单的应退金额。
 * <p>
 * 为什么必须自持：退款与取消原先始终回查 {@code biz_ad_pricing_*} 当前配置，
 * 管理员改一次扣费梯度或折扣档位，就会连带改写所有历史订单的应退金额；
 * 定价被逻辑删除后更会查不到配置，{@code matchCancelFeeRate} 按 0 手续费全额退——
 * 这在业务和财务上都不可接受。
 * <p>
 * 字段口径：只收参与成交计价与退款重算的项（退款开关、取消扣费梯度，星星另加折扣档位与时段折扣，
 * 投流另加手续费比例）。<b>不</b>复制预售天数、可售时段、屏蔽商家名单等纯销售门槛配置——
 * 它们决定「能不能卖、卖多少」，成交后已固化进明细金额，复制进来只会无谓扩大敏感数据面。
 * <p>
 * 快照列是 JSON 文本、无数据库约束，靠两道补偿兜底：
 * 写入只由服务端从已加载的定价对象生成（不接受前端传入）；
 * 读取时必需键缺失即判定快照不可用（{@link #SOURCE_UNVERIFIED}），拒绝自动退款转人工，
 * 绝不按默认值退钱。
 */
public record AdOrderPricingSnapshot(Integer schemaVersion,
                                     Integer pricingType,
                                     Long pricingId,
                                     String pricingNo,
                                     Long algoId,
                                     Integer channel,
                                     Integer targetType,
                                     Integer refundEnabled,
                                     String cancelFeeTiers,
                                     String discountTiers,
                                     String slotDiscounts,
                                     Integer refundFeePercent,
                                     String adName,
                                     Integer refundScope,
                                     Integer minRemainUnits,
                                     Integer inProgressFeePercent,
                                     Integer giftCashValue) {

    /** 快照结构版本：v1 无 adName；v2 加 adName；v3 加退款策略双标准四字段（旧版本按旧语义回放） */
    public static final int SCHEMA_VERSION = 3;

    /** 快照来源: 1=成交时写入 */
    public static final int SOURCE_ORDER = 1;
    /** 快照来源: 2=上线迁移时对存量在途订单一次性冻结（按当时定价生成，非成交时刻原始配置） */
    public static final int SOURCE_BACKFILL = 2;
    /** 快照来源: 3=定价已不可查，快照缺失，退款/取消必须转人工 */
    public static final int SOURCE_UNVERIFIED = 3;

    /** v2 及以前的 13 参形态：测试/回填工具构造旧快照专用，v3 新字段置 NULL=旧语义 */
    public AdOrderPricingSnapshot(Integer schemaVersion, Integer pricingType, Long pricingId, String pricingNo,
                                  Long algoId, Integer channel, Integer targetType, Integer refundEnabled,
                                  String cancelFeeTiers, String discountTiers, String slotDiscounts,
                                  Integer refundFeePercent, String adName) {
        this(schemaVersion, pricingType, pricingId, pricingNo, algoId, channel, targetType, refundEnabled,
                cancelFeeTiers, discountTiers, slotDiscounts, refundFeePercent, adName, null, null, null, null);
    }

    /**
     * 判定快照可用所需的必需键。
     * <p>{@code cancelFeeTiers} 允许显式为 null（成交时就没配梯度），但键必须存在——
     * 键缺失说明这份快照是残缺写入或版本外产物，不能当作「无扣费梯度」放行。
     */
    private static final List<String> REQUIRED_KEYS =
            List.of("schemaVersion", "refundEnabled", "cancelFeeTiers");

    /**
     * 快照里的定价类型（即算法类型）。在此自持一份而不是引守卫/枚举常量：
     * 它是已经落库的持久化契约，不能因为上游分类调整而静默变义。
     */
    public static final int PRICING_TYPE_STAR = AdStarAlgorithmParams.ALGORITHM_TYPE;
    public static final int PRICING_TYPE_REVIVE = 3;
    public static final int PRICING_TYPE_HOT = 5;
    public static final int PRICING_TYPE_SIGNBOARD = 13;
    public static final int PRICING_TYPE_TRAFFIC = 15;
    public static final int PRICING_TYPE_TIME_SLOT = 16;

    /** 无敌星星：折扣档位与时段折扣参与部分退款的重算（跌档、全天判定），必须入快照 */
    public static AdOrderPricingSnapshot ofStar(AdPricingStarVO pricing) {
        return new AdOrderPricingSnapshot(SCHEMA_VERSION, PRICING_TYPE_STAR,
                pricing.getId(), pricing.getPricingNo(), pricing.getAlgoId(), pricing.getChannel(),
                pricing.getTargetType(), pricing.getRefundEnabled(), pricing.getCancelFeeTiers(),
                pricing.getDiscountTiers(), pricing.getSlotDiscounts(), null, pricing.getAdName(),
                pricing.getRefundScope(), pricing.getMinRemainUnits(), pricing.getInProgressFeePercent(), null);
    }

    /** 盘活复苏：退款按明细实付分摊价 × 扣费梯度，单价已固化在明细，公共项即够 */
    public static AdOrderPricingSnapshot ofRevive(AdPricingReviveVO pricing) {
        return new AdOrderPricingSnapshot(SCHEMA_VERSION, PRICING_TYPE_REVIVE,
                pricing.getId(), pricing.getPricingNo(), pricing.getAlgoId(), pricing.getChannel(),
                null, pricing.getRefundEnabled(), pricing.getCancelFeeTiers(),
                pricing.getDiscountTiers(), null, null, pricing.getAdName(),
                pricing.getRefundScope(), pricing.getMinRemainUnits(), pricing.getInProgressFeePercent(), null);
    }

    /** 人气商家：独立定价，退款同样只依赖扣费梯度与明细实付；giftCashValue 固化供审计对账 */
    public static AdOrderPricingSnapshot ofHot(AdPricingHotVO pricing) {
        return new AdOrderPricingSnapshot(SCHEMA_VERSION, PRICING_TYPE_HOT,
                pricing.getId(), pricing.getPricingNo(), pricing.getAlgoId(), pricing.getChannel(),
                null, pricing.getRefundEnabled(), pricing.getCancelFeeTiers(),
                pricing.getDiscountTiers(), null, null, pricing.getAdName(),
                pricing.getRefundScope(), pricing.getMinRemainUnits(), pricing.getInProgressFeePercent(),
                pricing.getGiftCashValue());
    }

    /** 金字招牌：标签单价已固化进明细 original_price/sale_price */
    public static AdOrderPricingSnapshot ofSignboard(AdPricingSignboardVO pricing) {
        return new AdOrderPricingSnapshot(SCHEMA_VERSION, PRICING_TYPE_SIGNBOARD,
                pricing.getId(), pricing.getPricingNo(), pricing.getAlgoId(), pricing.getChannel(),
                null, pricing.getRefundEnabled(), pricing.getCancelFeeTiers(), null, null, null,
                pricing.getAdName(), pricing.getRefundScope(), pricing.getMinRemainUnits(),
                pricing.getInProgressFeePercent(), null);
    }

    /** 投流广告：手续费比例入快照（明细另有同值快照，主表冗余便于审计对账）；targetType 与定价行同步写入，旧存量行归一为门店。*/
    public static AdOrderPricingSnapshot ofTraffic(AdPricingTraffic pricing) {
        return new AdOrderPricingSnapshot(SCHEMA_VERSION, PRICING_TYPE_TRAFFIC,
                pricing.getId(), pricing.getPricingNo(), pricing.getAlgoId(), pricing.getBizChannel(),
                pricing.getTargetType() == null ? 1 : pricing.getTargetType(),
                pricing.getRefundEnabled(), null, null, null, pricing.getRefundFeePercent(),
                pricing.getAdName(), pricing.getRefundScope(), pricing.getMinRemainUnits(),
                pricing.getInProgressFeePercent(), null);
    }

    /** 时段推荐：独立定价、无算法，时段单价已固化进明细 */
    public static AdOrderPricingSnapshot ofTimeSlot(AdPricingTimeSlotVO pricing) {
        return new AdOrderPricingSnapshot(SCHEMA_VERSION, PRICING_TYPE_TIME_SLOT,
                pricing.getId(), pricing.getPricingNo(), pricing.getAlgoId(), pricing.getChannel(),
                null, pricing.getRefundEnabled(), pricing.getCancelFeeTiers(), null, null, null,
                pricing.getAdName(), pricing.getRefundScope(), pricing.getMinRemainUnits(),
                pricing.getInProgressFeePercent(), null);
    }

    /**
     * v3 投流推广中手续费：新单读 inProgressFeePercent，缺失回退旧 refundFeePercent；
     * 旧版本快照保持读 refundFeePercent，不改存量语义。
     */
    public int effectiveTrafficFeePercent() {
        Integer primary = schemaVersion != null && schemaVersion >= 3 ? inProgressFeePercent : null;
        int value = primary != null ? primary : (refundFeePercent != null ? refundFeePercent : 0);
        return Math.max(0, Math.min(100, value));
    }

    /**
     * 序列化为快照列文本。
     * <p>用 LinkedHashMap 保序并显式保留 null 值，使必需键一定存在；序列化失败必须抛出，
     * 由下单事务整体回滚——不允许落库一条没有快照的新订单。
     */
    public String encode() {
        Map<String, Object> node = new LinkedHashMap<>();
        node.put("schemaVersion", schemaVersion);
        node.put("pricingType", pricingType);
        node.put("pricingId", pricingId);
        node.put("pricingNo", pricingNo);
        node.put("algoId", algoId);
        node.put("channel", channel);
        node.put("targetType", targetType);
        node.put("refundEnabled", refundEnabled);
        node.put("cancelFeeTiers", cancelFeeTiers);
        node.put("discountTiers", discountTiers);
        node.put("slotDiscounts", slotDiscounts);
        node.put("refundFeePercent", refundFeePercent);
        node.put("adName", adName);
        node.put("refundScope", refundScope);
        node.put("minRemainUnits", minRemainUnits);
        node.put("inProgressFeePercent", inProgressFeePercent);
        node.put("giftCashValue", giftCashValue);
        String json = JsonUtils.toJson(node);
        if (!StringUtils.hasText(json)) {
            throw new IllegalStateException("成交定價快照序列化失敗, pricingNo=" + pricingNo);
        }
        return json;
    }

    /**
     * 把快照落到订单主表：引用列与快照列一起写，并标 source=1 成交快照。
     * <p>六条下单链路统一走这里，避免某条链路漏写引用列或把 source 写成别的值。
     */
    public void applyTo(AdOrder order) {
        order.setPricingType(pricingType);
        order.setPricingId(pricingId);
        order.setPricingNo(pricingNo);
        order.setAdName(adName);
        order.setAlgorithmRefId(algoId);
        Map<String,Object> snapshot=JsonUtils.parseMap(encode());
        snapshot.put("currencyCode",order.getCurrencyCode());
        snapshot.put("territoryCode",order.getBillingTerritoryCode());
        order.setPricingSnapshot(JsonUtils.toJson(snapshot));
        order.setSnapshotSource(SOURCE_ORDER);
    }

    /**
     * 解析快照列。空文本、非法 JSON、缺必需键或版本不认识都返回 {@link Optional#empty()}，
     * 由调用方按「快照不可用」处理（拒绝自动退款并转人工），不得回退到当前定价或默认值。
     */
    public static Optional<AdOrderPricingSnapshot> parse(String json) {
        if (!StringUtils.hasText(json)) {
            return Optional.empty();
        }
        Map<String, Object> node;
        try {
            node = JsonUtils.parseMap(json);
        } catch (Exception e) {
            return Optional.empty();
        }
        if (node == null || node.isEmpty()) {
            return Optional.empty();
        }
        // 必需键必须存在（值可以为 null：成交时确实没配扣费梯度是合法状态）
        if (!node.keySet().containsAll(REQUIRED_KEYS)) {
            return Optional.empty();
        }
        Integer version = intOf(node.get("schemaVersion"));
        if (version == null || version < 1 || version > SCHEMA_VERSION) {
            // 未来版本不能被当作当前版本解读，宁可转人工
            return Optional.empty();
        }
        return Optional.of(new AdOrderPricingSnapshot(version,
                intOf(node.get("pricingType")),
                longOf(node.get("pricingId")),
                stringOf(node.get("pricingNo")),
                longOf(node.get("algoId")),
                intOf(node.get("channel")),
                intOf(node.get("targetType")),
                intOf(node.get("refundEnabled")),
                stringOf(node.get("cancelFeeTiers")),
                stringOf(node.get("discountTiers")),
                stringOf(node.get("slotDiscounts")),
                intOf(node.get("refundFeePercent")),
                stringOf(node.get("adName")),
                // v3 新增键：旧版本快照缺失属正常，解析为 null 走旧语义
                version >= 3 ? intOf(node.get("refundScope")) : null,
                version >= 3 ? intOf(node.get("minRemainUnits")) : null,
                version >= 3 ? intOf(node.get("inProgressFeePercent")) : null,
                version >= 3 ? intOf(node.get("giftCashValue")) : null));
    }

    private static Integer intOf(Object value) {
        if (value == null) {
            return null;
        }
        if (value instanceof Number number) {
            return number.intValue();
        }
        try {
            return Integer.valueOf(String.valueOf(value).trim());
        } catch (NumberFormatException e) {
            return null;
        }
    }

    private static Long longOf(Object value) {
        if (value == null) {
            return null;
        }
        if (value instanceof Number number) {
            return number.longValue();
        }
        try {
            return Long.valueOf(String.valueOf(value).trim());
        } catch (NumberFormatException e) {
            return null;
        }
    }

    private static String stringOf(Object value) {
        return value == null ? null : String.valueOf(value);
    }
}
