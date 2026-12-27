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

// 注：团购到店的盤活復甦入口已下线（2026-11-18 用户拍板），不要把 HOT_REVIVE_AD 加回此数组；
// 投流广告按同日用户要求加入团购 tab（与算法库/销售定价同口径）。
// 团购卡片顺序与销售定价同源，新增类型时记得同步 groupBuyCardTypesFor 的推广对象口径。
