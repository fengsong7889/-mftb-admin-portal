package com.mftb.admin.util;

/**
 * 广告算法类型编码 → 广告类型名称
 * <p>
 * 财务明细「变动类别」记录广告类型（如无敌星星），便于按广告算法追溯消费/退款。
 * 新增广告算法时在此登记类型名称。
 */
public final class AdAlgoTypeNames {

    /** 未知类型的兜底名称 */
    public static final String FALLBACK = "廣告消費";

    private AdAlgoTypeNames() {
    }

    /** 广告类型名称: 1=无敌星星 2=新店广告 3=盘活复苏 4=流量广告 5=人气商家 13=金字招牌 15=投流广告 */
    public static String of(Integer algoType) {
        if (algoType == null) {
            return FALLBACK;
        }
        return switch (algoType) {
            case 1 -> "無敵星星";
            case 2 -> "新店廣告";
            case 3 -> "盤活復蘇";
            case 4 -> "流量廣告";
            case 5 -> "人氣商家";
            case 13 -> "金字招牌";
            case 15 -> "投流廣告";
            default -> FALLBACK;
        };
    }

    /**
     * 算法类型编码 → 赠送账本 adType（与各 AdSales*ServiceImpl.GIFT_AD_TYPE 同源）。
     * <p>退款回补赠送权益时反查用；16=時段推薦在销售侧为私有常量，此处同步登记。
     */
    public static String giftAdType(Integer algoType) {
        if (algoType == null) {
            return null;
        }
        return switch (algoType) {
            case 2 -> "new_store";
            case 3 -> "revival";
            case 5 -> "popular_merchant";
            case 13 -> "golden_signboard";
            case 15 -> "traffic_ad";
            case 16 -> "time_slot";
            default -> null;
        };
    }
}
