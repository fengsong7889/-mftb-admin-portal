/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */

/**
 * 商家端 APP 首页 · 广告目录的展示口径（纯逻辑，不含组件）
 *
 * 单独成文件的原因：组件文件混导出常量会触发 react-refresh/only-export-components，
 * 破坏 Fast Refresh；卡片展示规则需要被首页与后续订单筛选共用。
 *
 * 三条口径均指向后台既有真源，不在 APP 侧另立副本：
 * - 可购买类型全集 = RECOMMEND_TYPE_CONFIGS 中 enabled=true 的项（联盟商家 enabled=false 不出现）
 * - 图标 = AD_TYPE_ICON；配色 = HERO_CARD_STYLES 渐变（与算法库/广告投放/销售定价同源）
 * - 团购频道的类型白名单 = groupBuyCardTypesFor(推广对象)（盘活复苏团购入口 2026-11-18 已下线，不得加回；门店型广告不随商品推广出售）
 */
import dayjs from 'dayjs'
import type { AdAlgorithm } from '@/api/adPromotion'
import { AlgorithmType, RecommendChannel } from '@mftb/contracts/recommendConstants'
import { BIZ_CHANNEL, BIZ_CHANNEL_LABEL_MAP } from '@/constants/bizChannel'
import { RECOMMEND_TYPE_CONFIGS } from '../_shared/ad-promotion/types'
import { AD_TYPE_ICON, HERO_CARD_STYLES } from '../_shared/ad-promotion/heroCardStyles'
import { groupBuyCardTypesFor } from '../_shared/ad-promotion/adPromotionConstants'

/** 业务频道（次级筛选）：1=外賣到家 2=團購到店，对应 AdAlgorithmQuery.businessType */
export type MerchantChannel = 1 | 2

export const CHANNEL_OPTIONS: { value: MerchantChannel; label: string; icon: string }[] = [
  { value: 1, label: '外賣到家', icon: '🛵' },
  { value: 2, label: '團購到店', icon: '🏪' },
]

/** 团购频道的推广对象（后台 AdSales 的 groupBuyStarTarget 同口径） */
export type GroupBuyTarget = 'store' | 'product'

/** 购买闭环文案的默认值真源；正式显示由 useMerchantPurchaseText 按当前语言解析。 */
export const MERCHANT_PURCHASE_TEXT = {
  confirmOrder: '確認訂單',
  confirmPurchase: '確認購買',
  preparing: '準備中…',
  submitting: '提交中…',
  success: '購買成功',
  viewOrder: '查看訂單',
  continuePurchase: '繼續購買',
  otherPromotions: '其他推廣方式',
} as const

/** 全部广告共用同一键表，不在业务页面选择同义文案。 */
export const MERCHANT_PURCHASE_KEYS: Record<keyof typeof MERCHANT_PURCHASE_TEXT, string> = {
  confirmOrder: 'merchantApp.purchaseConfirmOrder',
  confirmPurchase: 'merchantApp.purchaseConfirmPurchase',
  preparing: 'merchantApp.purchasePreparing',
  submitting: 'merchantApp.purchaseSubmitting',
  success: 'adSales.purchaseSuccess',
  viewOrder: 'merchantApp.purchaseViewOrders',
  continuePurchase: 'adSales.continueBuy',
  otherPromotions: 'merchantApp.purchaseOtherPromotions',
}

/** 目录只缓存已经加载的售卖入口与封面，不缓存库存、价格或赠送额度。 */
export interface MerchantAdCatalogItem {
  type: number
  algorithms: AdAlgorithm[]
  coverImg?: string | null
  slogan?: string | null
}
export interface MerchantAdCatalogSnapshot {
  scope: string
  storeCode: string
  brand: string
  channel: MerchantChannel
  target: GroupBuyTarget
  items: MerchantAdCatalogItem[]
}

export function merchantAdCatalogScope(storeCode: string | undefined, brand: string | null, channel: MerchantChannel, target: GroupBuyTarget): string {
  return JSON.stringify([storeCode ?? '', brand ?? '', channel, channel === 2 ? target : 'store'])
}

export const TARGET_OPTIONS: { value: GroupBuyTarget; label: string }[] = [
  { value: 'store', label: '門店推廣' },
  { value: 'product', label: '商品推廣' },
]

/** 可购买类型全集（按后台卡片顺序），联盟商家等 enabled=false 的类型被排除 */
export const PURCHASABLE_TYPES: AlgorithmType[] = RECOMMEND_TYPE_CONFIGS
  .filter((c) => c.enabled)
  .map((c) => c.type)

/** APP 购买页尚未迁移的类型不在此标记，避免把后端已具备的能力误显示为「待接入」 */
export const PENDING_BACKEND_TYPES: AlgorithmType[] = []

export function isPendingBackend(type: number): boolean {
  return PENDING_BACKEND_TYPES.includes(type as AlgorithmType)
}

/**
 * 该类型在当前业务频道（+ 团购推广对象）下是否提供入口。
 * 门店型/商品型名单的唯一真源在 _shared/ad-promotion/adPromotionConstants，
 * 后台选购卡片与销售定价共用同一份规则，不在 APP 侧另写一份。
 */
export function isTypeInChannel(type: number, channel: MerchantChannel, target: GroupBuyTarget = 'store'): boolean {
  if (channel !== 2) return PURCHASABLE_TYPES.includes(type as AlgorithmType)
  return groupBuyCardTypesFor(target).includes(type as AlgorithmType)
}

/** 类型展示名：沿用后台 RECOMMEND_TYPE_CONFIGS.name（业务名，路由与订单筛选同源） */
export function adTypeName(type: number): string {
  return RECOMMEND_TYPE_CONFIGS.find((c) => c.type === type)?.name ?? `類型 ${type}`
}

/** 业务编号只展示来源前缀前两字母及数字末四位；缺前缀的存量编号不补造 SF/DJ。 */
export function formatMerchantBusinessId(code?: string | null): string {
  const value = code?.trim() ?? ''
  const suffix = value.match(/\d{1,4}$/)?.[0]
  if (!suffix) return '--'
  const prefix = value.match(/^[A-Za-z]{2}/)?.[0]
  return prefix ? `${prefix}${suffix}` : suffix
}

/** 广告 ID 指真实定价编号，只展示数字末四位；缺值不以算法 ID 或数组序号代替。 */
export function adIdSuffix(item: object): string {
  const pricingNo = 'pricingNo' in item && typeof item.pricingNo === 'string' ? item.pricingNo.trim() : ''
  // 数字部分仍只留末四位；新增两字母来源前缀用于区分算法与销售定价。
  return formatMerchantBusinessId(pricingNo)
}

/** 限时折扣日期只在卡片展示一次：同年用 M/D，跨年补年份，避免歧义。 */
export function formatDiscountDateRange(startDate?: string, endDate?: string): string | null {
  if (!startDate || !endDate) return null
  const start = dayjs(startDate)
  const end = dayjs(endDate)
  if (!start.isValid() || !end.isValid() || start.isAfter(end, 'day')) return null
  const pattern = start.year() === end.year() ? 'M/D' : 'YYYY/M/D'
  return `${start.format(pattern)}–${end.format(pattern)}`
}

const RECOMMEND_TO_BUSINESS_CHANNEL: Record<number, string> = {
  [RecommendChannel.DELIVERY]: BIZ_CHANNEL.FOOD_DELIVERY,
  [RecommendChannel.SUPERMARKET]: BIZ_CHANNEL.SUPERMARKET,
  [RecommendChannel.GROUP_BUY]: BIZ_CHANNEL.GROUP_BUY,
}

/** 投流定价是业务频道码，其他定价是推荐频道码；统一换算成业务频道码（1=美食外賣 2=超市百貨 3=團購到店），未知值返回 null。 */
export function adBusinessChannelCode(item: object, domain: 'business' | 'recommend' = 'recommend'): string | null {
  const value = domain === 'business'
    ? 'bizChannel' in item ? item.bizChannel : undefined
    : 'channel' in item ? item.channel : undefined
  const key = domain === 'business' ? String(value ?? '') : RECOMMEND_TO_BUSINESS_CHANNEL[Number(value)]
  return key && BIZ_CHANNEL_LABEL_MAP[key] ? key : null
}

/** 投流定价是业务频道码，其他定价是推荐频道码；未知值不猜成美食外卖。 */
export function adBusinessChannel(item: object, domain: 'business' | 'recommend' = 'recommend'): string {
  const key = adBusinessChannelCode(item, domain)
  return key ? BIZ_CHANNEL_LABEL_MAP[key] : '頻道待同步'
}

/** 类型图标：全局唯一 emoji 源，禁止在 APP 侧另写一套 */
export function adTypeIcon(type: number): string {
  return AD_TYPE_ICON[type as AlgorithmType] ?? '🔆'
}

/** 卡片渐变底：与后台 hero 卡同一份色板（一卡一色相，看色识广告） */
export function adTypeGradient(type: number): string | undefined {
  return HERO_CARD_STYLES[type as AlgorithmType]?.gradient
}

/** 类型在卡片列表中的排序权重（跟随后台卡片顺序，未登记的类型排最后） */
export function adTypeOrder(type: number): number {
  const idx = PURCHASABLE_TYPES.indexOf(type as AlgorithmType)
  return idx === -1 ? PURCHASABLE_TYPES.length : idx
}
