import { AlgorithmType } from '@mftb/contracts/recommendConstants'

/**
 * 广告推广 / 促销配置 各 Tab 展示的卡片默认类型顺序
 *
 * 提取自 AdSales/index.tsx 与 PromotionSalesConfig/index.tsx 的重复常量
 */
export const DELIVERY_CARD_TYPES: AlgorithmType[] = [
  AlgorithmType.INVINCIBLE_STAR,
  AlgorithmType.HOT_REVIVE_AD,
  AlgorithmType.NEW_STORE_AD,
  AlgorithmType.TRAFFIC_AD,
  AlgorithmType.POPULAR_MERCHANT_KA,
  AlgorithmType.GOLDEN_SIGNBOARD,
  AlgorithmType.TIME_SLOT_AD,
]

export const GROUP_BUY_CARD_TYPES: AlgorithmType[] = [
  AlgorithmType.INVINCIBLE_STAR,
  AlgorithmType.TRAFFIC_AD,
  // 人氣商家：團購到店獨立副本（PopularSkinPickerGb / PopularSkinPricingGb），定價與訂單以 channel=GROUP_BUY 隔離
  AlgorithmType.POPULAR_MERCHANT_KA,
]

/**
 * 團購到店的門店型廣告：可售格子挂在門店資產上（人氣商家卖的是門店皮膚，定價行也没有
 * target_type 维度），所以只在「門店推廣」下出售，不得出现在「商品推廣」里。
 * <p>2026-12-26 用戶定版。后台卡片层目前只給無敵星星開門店/商品子页签（AdSales/index.tsx
 * 與 Recommend/Waterfall/index.tsx 均以 isGroupBuyStar 为门），所以本名单当下在后台不生效；
 * 放到共享层是为了以后任何一端新增商品维度时自动沿用同一条规则，而不是各页各写一份。
 */
export const GROUP_BUY_STORE_ONLY_TYPES: AlgorithmType[] = [
  AlgorithmType.POPULAR_MERCHANT_KA,
]

/** 团购到店按推广对象取可见卡片类型：商品推廣不含門店型广告 */
export function groupBuyCardTypesFor(target: 'store' | 'product'): AlgorithmType[] {
  return target === 'product'
    ? GROUP_BUY_CARD_TYPES.filter(type => !GROUP_BUY_STORE_ONLY_TYPES.includes(type))
    : GROUP_BUY_CARD_TYPES
}

/**
 * 赠送业务分类（与后端 AdBusiness、biz_gift_record.business_type、@mftb/contracts 的 AdBusinessType 同取值）：
 * 1=外卖到家 2=团购到店。
 * <p>赠送天数与投流曝光次数按业务分别入账，商家端「到家商户通」只读外卖额度、
 * 「到店商户通」只读团购额度；取值放在共享层是为了后台赠送管理与 APP 商家端只有一份口径。
 */
export const GIFT_BUSINESS = { DELIVERY: 1, GROUP_BUY: 2 } as const
export type GiftBusinessValue = typeof GIFT_BUSINESS[keyof typeof GIFT_BUSINESS]

/**
 * 广告频道（RecommendChannel：4=團購到店）→ 赠送业务分类。
 * <p>投流广告在两侧都售，余额取数与抵扣必须跟随入口频道；非 4 一律归外卖（含大首页/超市百货）。
 */
export function giftBusinessOfAdChannel(channel?: number | null): GiftBusinessValue {
  return channel === 4 ? GIFT_BUSINESS.GROUP_BUY : GIFT_BUSINESS.DELIVERY
}

/**
 * 可赠送的广告类型代码（biz_gift_record.ad_type）。
 * <p>必须与后端 BizSeqService.giftRuleKey 支持的类型一一对应，否则选了就无法生成赠送ID；
 * 也是商家端「可用赠送」页 chips 的全集，所以放在共享层而不是 GiftManage 页面内。
 */
export const GIFTABLE_AD_TYPES = ['new_store', 'revival', 'popular_merchant', 'golden_signboard', 'traffic_ad'] as const

/**
 * 团购到店实际在售、因此可赠送的类型：人氣商家卖天数、投流廣告卖曝光次数。
 * <p>新店/盘活/金字招牌只在算法库与銷售定價的外卖 Tab 提供（GROUP_BUY_CARD_TYPES 不含它们），
 * 混进团购候选等于给商家买不到的广告发额度。
 */
export const GROUP_BUY_GIFTABLE_AD_TYPES = ['popular_merchant', 'traffic_ad'] as const

/** 按业务取可赠送类型：后台发放表单/列表筛选与商家端额度 chips 共用同一份口径 */
export function giftableAdTypesOfBusiness(businessType: GiftBusinessValue): readonly string[] {
  return businessType === GIFT_BUSINESS.GROUP_BUY ? GROUP_BUY_GIFTABLE_AD_TYPES : GIFTABLE_AD_TYPES
}

// 注：团购到店的盤活復甦入口已下线（2026-11-18 用户拍板），不要把 HOT_REVIVE_AD 加回此数组；
// 投流广告按同日用户要求加入团购 tab（与算法库/销售定价同口径）。
// 团购卡片顺序与销售定价同源，新增类型时记得同步 groupBuyCardTypesFor 的推广对象口径。
