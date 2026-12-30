/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */

/**
 * 商家端界面交付预览 · 确定性 fixture
 *
 * 交付总览画廊需要「同一界面、每种状态都可复现」，而这些界面本身是真实后端驱动、
 * mock 仅在「后端不可用」时才降级——直接平铺会随网络与账号数据忽空忽满，UI 无法逐页核对。
 * 本模块提供一组纯 TS 常量作为画廊唯一数据源：`preview` 存在时各界面用它短路取数，
 * 不触网、不依赖登录门店，保证每台手机里的样子稳定可查。
 *
 * 口径：字段结构严格对齐 @/api 的真实类型（StoreItem / AdAlgorithm / AdPricingHot /
 * GiftAvailableSummary），只是数值是示意样例；正式业务逻辑不读本文件。
 */
import type { StoreItem } from '@/api/store'
import type { AdAlgorithm, AdPricingHot, AdOrder, AdOrderDetail, AdPricingStar, AdInventoryVO, AdRefundPreview, AdOrderPromotionReport } from '@/api/adPromotion'
import type { GiftAvailableSummary, GiftRecordItem, GiftConsumeItem } from '@/api/gift'
import type { FinDetail } from '@/api/finance'
import { AlgorithmType } from '@mftb/contracts/recommendConstants'
import type { ChosenCell } from './merchantContext'
import type { MerchantAdCatalogSnapshot } from './adCatalog'
import type { MerchantPurchaseResult } from './nav'

/**
 * 类型展示名：与 adCatalog.adTypeName 同口径的静态副本。
 * 单独定义是为了不在模块初始化期依赖 adCatalog（部分单测会 mock 它，顶层调用会触发 TDZ）。
 */
const TYPE_LABEL: Record<number, string> = {
  [AlgorithmType.INVINCIBLE_STAR]: '無敵星星',
  [AlgorithmType.NEW_STORE_AD]: '新店廣告',
  [AlgorithmType.HOT_REVIVE_AD]: '盤活復蘇',
  [AlgorithmType.POPULAR_MERCHANT_KA]: '人氣商家',
  [AlgorithmType.GOLDEN_SIGNBOARD]: '金字招牌',
  [AlgorithmType.TRAFFIC_AD]: '投流廣告',
  [AlgorithmType.TIME_SLOT_AD]: '時段推薦',
}
const typeLabel = (type: number): string => TYPE_LABEL[type] ?? String(type)

/** 画廊门店选择结果：决定 allowedBrands 派生出的品牌 Tab 形态 */
export type MerchantPreviewStoreVariant = 'normal' | 'noBrand' | 'mfoodOnly'

/** 正常门店：双品牌，閃蜂 + mFood 两个 Tab 都可点（可购买广告列表有数据） */
export const PREVIEW_STORE: StoreItem = {
  id: 8001,
  groupId: 1,
  groupCode: 'G001',
  groupName: '示例餐飲集團',
  storeCode: 'MF8001',
  storeName: '示例門店（交付預覽）',
  brand: 'flashBee,mFood',
  region: 1,
  currency: 'MOP',
  businessStatus: 1,
  mainPeriod: 4,
}

/** 仅 mFood 门店：閃蜂 Tab 处于禁用态，点击触发「尚未開通此品牌」提示（未开通缺省演示） */
export const PREVIEW_MFOOD_ONLY_STORE: StoreItem = {
  ...PREVIEW_STORE,
  id: 8002,
  storeCode: 'MF8002',
  storeName: '示例門店（僅 mFood）',
  brand: 'mFood',
}

/** 未配置品牌门店：命中「門店未配置可購買品牌」警告横幅 */
export const PREVIEW_NO_BRAND_STORE: StoreItem = {
  ...PREVIEW_STORE,
  id: 8003,
  storeCode: 'MF8003',
  storeName: '示例門店（未配置品牌）',
  brand: '',
}

/** 按门店选择结果取 fixture 门店 */
export function resolvePreviewStore(variant: MerchantPreviewStoreVariant | undefined): StoreItem {
  if (variant === 'noBrand') return PREVIEW_NO_BRAND_STORE
  if (variant === 'mfoodOnly') return PREVIEW_MFOOD_ONLY_STORE
  return PREVIEW_STORE
}

/** 造一条算法记录：卡片名/类型/配色均走后台同源常量，这里只补最小可渲染字段 */
function makeAlgo(type: AlgorithmType, brand: 'flashBee' | 'mFood'): AdAlgorithm {
  return {
    id: 9000 + type,
    algoCode: `PREV_${type}`,
    algoName: typeLabel(type),
    algoType: type,
    brand,
    status: 1,
  }
}

/** 到家（外賣）频道可售算法全集（与 adCatalog.WATERFALL_DELIVERY_TYPES 对齐） */
export const PREVIEW_ALGOS_DELIVERY: AdAlgorithm[] = [
  AlgorithmType.INVINCIBLE_STAR,
  AlgorithmType.HOT_REVIVE_AD,
  AlgorithmType.NEW_STORE_AD,
  AlgorithmType.POPULAR_MERCHANT_KA,
  AlgorithmType.TRAFFIC_AD,
  AlgorithmType.GOLDEN_SIGNBOARD,
  AlgorithmType.TIME_SLOT_AD,
].map((type) => makeAlgo(type, 'flashBee'))

/** 到店（團購）频道可售算法（与 adCatalog.WATERFALL_GROUP_BUY_TYPES 对齐：门店推广口径） */
export const PREVIEW_ALGOS_GROUPBUY: AdAlgorithm[] = [
  AlgorithmType.INVINCIBLE_STAR,
  AlgorithmType.TRAFFIC_AD,
  AlgorithmType.POPULAR_MERCHANT_KA,
].map((type) => makeAlgo(type, 'flashBee'))

/** 按业务频道取可售算法 fixture：1=到家 2=到店 */
export function resolvePreviewAlgos(channel: 1 | 2): AdAlgorithm[] {
  return channel === 2 ? PREVIEW_ALGOS_GROUPBUY : PREVIEW_ALGOS_DELIVERY
}

/** 人气商家定价入口（首页聚合人气商家卡片用；示意定价编号与前缀） */
export const PREVIEW_HOT_PRICINGS: AdPricingHot[] = [{
  id: 7001,
  pricingNo: 'DJRQ2026100100001',
  algoId: 9005,
  algoName: typeLabel(AlgorithmType.POPULAR_MERCHANT_KA),
  adName: '人氣商家·示範方案',
  brand: 'flashBee',
  channel: 2,
  presaleDays: 30,
}]

/** 虚拟推广金余额（MOP）：正常态展示，缺省态用 null 显示 `--` */
export const PREVIEW_BALANCE = 12345.67

/** 推广中订单数：正常态数值，缺省态 null */
export const PREVIEW_ACTIVE_ORDER_COUNT = 3

/** 可用赠送汇总：正常态有天数 + 曝光，缺省态用 0/null 组合演示 */
export const PREVIEW_GIFT_SUMMARY: GiftAvailableSummary = {
  totalDays: 30,
  totalExposures: 5000,
  items: [
    { adType: typeLabel(AlgorithmType.INVINCIBLE_STAR), available: 20, unit: 'day' },
    { adType: typeLabel(AlgorithmType.TRAFFIC_AD), available: 5000, unit: 'exposure' },
    { adType: typeLabel(AlgorithmType.NEW_STORE_AD), available: 10, unit: 'day' },
  ],
}

/** 权重分指标：正常态给一个稳定分数与排名，避免画廊依赖取数 */
export const PREVIEW_SCORE = { totalScore: 86.5, regionRank: 12, regionId: 1 }

/* ───────────────── 购买动线 / 账户明细 / 推广记录 预览样例 ───────────────── */

/** 选门店步骤（StoreStep）正常态门店列表 */
export const PREVIEW_STORES: StoreItem[] = [
  PREVIEW_STORE,
  { ...PREVIEW_STORE, id: 8011, storeCode: 'MF8011', storeName: '示例門店二（交付預覽）' },
]

/** 推广金账户明细（FinDetail）正常态流水 */
export const PREVIEW_FIN_DETAILS: FinDetail[] = [
  { detailId: 'LS20261220001', groupId: 'G001', groupName: '示例餐飲集團', brand: 'flashBee', storeId: 'MF8001', storeName: '示例門店（交付預覽）', channel: '外賣到家', tradeType: '充值', changeType: '充值', tradeTime: '2026-12-20 10:30:00', virtualChange: 5000, actualChange: 5000, batchNo: 'PC20261220001', flowNo: 'FL20261220001', bd: 'fengsong', remark: '線上充值' },
  { detailId: 'LS20261221002', groupId: 'G001', groupName: '示例餐飲集團', brand: 'flashBee', storeId: 'MF8001', storeName: '示例門店（交付預覽）', channel: '外賣到家', tradeType: '消費', changeType: typeLabel(AlgorithmType.INVINCIBLE_STAR), tradeTime: '2026-12-21 14:05:00', virtualChange: -1280, actualChange: null, batchNo: 'PC20261221002', flowNo: 'FL20261221002', bd: 'fengsong', remark: '無敵星星扣款' },
  { detailId: 'LS20261222003', groupId: 'G001', groupName: '示例餐飲集團', brand: 'flashBee', storeId: 'MF8001', storeName: '示例門店（交付預覽）', channel: '團購到店', tradeType: '退款', changeType: typeLabel(AlgorithmType.TRAFFIC_AD), tradeTime: '2026-12-22 09:12:00', virtualChange: 600, actualChange: 600, batchNo: 'PC20261222003', flowNo: 'FL20261222003', bd: 'fengsong', remark: '投流退款' },
]

/** 可用赠送记录（GiftRecordItem）正常态 */
export const PREVIEW_GIFT_RECORDS: GiftRecordItem[] = [
  { id: 1, giftId: 'ZS20261201001', groupId: 1, groupCode: 'G001', groupName: '示例餐飲集團', storeId: 8001, storeCode: 'MF8001', storeName: '示例門店（交付預覽）', brand: 'flashBee', adType: typeLabel(AlgorithmType.INVINCIBLE_STAR), businessType: 1, totalDays: 20, validDays: 30, usedDays: 5, remainingDays: 15, status: 1, reason: '新店扶持', credentials: [], approvalStatus: 2 },
  { id: 2, giftId: 'ZS20261201002', groupId: 1, groupCode: 'G001', groupName: '示例餐飲集團', storeId: 8001, storeCode: 'MF8001', storeName: '示例門店（交付預覽）', brand: 'flashBee', adType: typeLabel(AlgorithmType.NEW_STORE_AD), businessType: 1, totalDays: 10, validDays: 60, usedDays: 0, remainingDays: 10, status: 1, reason: '平台活动赠送', credentials: [], approvalStatus: 2 },
]

/** 可用赠送消费流水（GiftConsumeItem）正常态 */
export const PREVIEW_GIFT_CONSUMES: GiftConsumeItem[] = [
  { id: 1, giftRecordId: 1, giftId: 'ZS20261201001', groupId: 1, groupCode: 'G001', groupName: '示例餐飲集團', storeId: 8001, storeCode: 'MF8001', storeName: '示例門店（交付預覽）', brand: 'flashBee', adType: typeLabel(AlgorithmType.INVINCIBLE_STAR), businessType: 1, tradeType: '扣款', balanceChange: -3, changeDate: '2026-12-21', algorithmId: 'WD00001', algorithmName: typeLabel(AlgorithmType.INVINCIBLE_STAR), orderNo: 'SF2026122100001', remainingDays: 15, remark: '投放扣减', createdAt: '2026-12-21 14:05:00' },
]

/** 推广记录列表（AdOrder）正常态 */
export const PREVIEW_ORDERS: AdOrder[] = [
  { orderNo: 'SF2026122100001', algoType: AlgorithmType.INVINCIBLE_STAR, algoId: 9001, algoName: typeLabel(AlgorithmType.INVINCIBLE_STAR), groupCode: 'G001', groupName: '示例餐飲集團', storeCode: 'MF8001', storeName: '示例門店（交付預覽）', brand: 'flashBee', channel: 2, originalAmount: 1280, discountAmount: 0, actualAmount: 1280, refundAmount: 0, status: 2, refundEnabled: 1, orderTime: '2026-12-21 14:05:00' },
  { orderNo: 'DJ2026122200002', algoType: AlgorithmType.TRAFFIC_AD, algoId: 9015, algoName: typeLabel(AlgorithmType.TRAFFIC_AD), groupCode: 'G001', groupName: '示例餐飲集團', storeCode: 'MF8001', storeName: '示例門店（交付預覽）', brand: 'flashBee', channel: 4, originalAmount: 600, discountAmount: 60, actualAmount: 540, refundAmount: 0, status: 1, refundEnabled: 1, orderTime: '2026-12-22 09:12:00' },
]

/** 推广记录列表：按频道与状态构造确定性订单，五个页签都有真实数据可展示。 */
export function previewOrders(channel: 1 | 2): AdOrder[] {
  const types = channel === 2
    ? [AlgorithmType.INVINCIBLE_STAR, AlgorithmType.TRAFFIC_AD, AlgorithmType.POPULAR_MERCHANT_KA]
    : PREVIEW_ALGOS_DELIVERY.map(algo => algo.algoType)
  return types.flatMap((type, index) => [1, 2, 3, 4].map((status, statusIndex) => ({
    ...PREVIEW_ORDERS[0], orderNo: `SF20261221${String(index + 1).padStart(2, '0')}${statusIndex}`,
    algoType: type, algoId: 9000 + type, algoName: typeLabel(type), adName: `${typeLabel(type)}·示範方案`,
    channel: channel === 2 ? 4 : 2, status, giftDays: type === AlgorithmType.NEW_STORE_AD ? 2 : undefined,
    refundAmount: status === 4 ? 640 : 0,
  })))
}

/** 订单详情（AdOrderDetail）正常态：继承首单 + 一条投放明细 */
export const PREVIEW_ORDER_DETAIL: AdOrderDetail = {
  ...PREVIEW_ORDERS[0],
  items: [{ id: 1, bizDate: '2026-12-21', region: 1, mealSlot: 'lunch', originalPrice: 640, salePrice: 640, deliveryStatus: 2 }],
}

/** 按广告类型构造订单详情快照，覆盖列表 / 详情各自的类型分派形态。 */
export function previewOrderDetail(type: number, channel: 1 | 2 = 1): AdOrderDetail {
  const base: AdOrderDetail = {
    ...PREVIEW_ORDERS[0], algoType: type, algoId: 9000 + type, algoName: typeLabel(type),
    adName: `${typeLabel(type)}·示範方案`, channel: channel === 2 ? 4 : 2,
    items: [{ id: 1, bizDate: '2026-12-28', region: 1, mealSlot: 'lunch', originalPrice: 640, salePrice: 640, deliveryStatus: 2 }],
  }
  if (type === AlgorithmType.NEW_STORE_AD) return { ...base, algoName: '新店廣告', adName: undefined, giftDays: 2, purchaseDays: ['2026-12-28', '2026-12-29'], refundPreview: { ...PREVIEW_REFUND_PREVIEW, mode: 'newStore' } }
  if (type === AlgorithmType.HOT_REVIVE_AD) return { ...base, purchaseDays: ['2026-12-28', '2026-12-29'] }
  if (type === AlgorithmType.POPULAR_MERCHANT_KA) return { ...base, skinNames: ['經典橙'], skinTiers: ['classic'], purchaseDays: ['2026-12-28', '2026-12-29'], items: [{ ...base.items[0], skinName: '經典橙' }] }
  if (type === AlgorithmType.GOLDEN_SIGNBOARD) return { ...base, labelDates: [{ label: '熱門推薦', scenario: '首頁推薦', dates: ['2026-12-28', '2026-12-29'] }] }
  if (type === AlgorithmType.TRAFFIC_AD) return { ...base, trafficMode: 'tier', trafficPackageName: '成長包', trafficImpressions: 5000, items: [{ ...base.items[0], packageName: '成長包', impressions: 5000, trafficStartAt: Date.parse('2026-12-28T13:30:00+08:00'), deliverySlot: 'business' }] }
  if (channel === 2) return { ...base, targetType: 2, storeName: undefined, groupName: '示例餐飲集團', products: [
    { productId: 'P1', productName: '雙人套餐', cellCount: 2, amount: 640, activeCount: 2, refundPreview: PREVIEW_REFUND_PREVIEW },
    { productId: 'P2', productName: '四人套餐', cellCount: 2, amount: 640, activeCount: 2, refundPreview: PREVIEW_REFUND_PREVIEW },
  ] }
  return { ...base, dateSlots: [{ date: '2026-12-28', region: 1, slots: ['lunch', 'dinner'] }] }
}

/** 推广报表状态：正常 / 空 / 失败均由画廊显式冻结。 */
export function previewPromoReport(state?: string): AdOrderPromotionReport {
  if (state === 'promotionEmpty' || state === 'promotionPending') return { ...PREVIEW_PROMO_REPORT, source: 'EMPTY', summary: { totalImpressions: 0, totalClicks: 0, promotionDays: 0, promotionSlots: 0, averageClickRate: 0 }, records: [] }
  return PREVIEW_PROMO_REPORT
}

/** 内联 SVG 图片：只用于交付图集，不请求后端资产接口。 */
function svgImage(width: number, height: number, body: string): string {
  return `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${body}</svg>`)}`
}

/** 活动介绍长图：1080×1920，静态图整图收缩展示，底部按钮悬浮覆盖在图上。 */
export const PREVIEW_INTRO_IMG = svgImage(1080, 1920, `
  <defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop stop-color="rgb(36,18,77)"/><stop offset="1" stop-color="rgb(109,59,181)"/></linearGradient></defs>
  <rect width="1080" height="1920" fill="url(#bg)"/>
  <circle cx="900" cy="180" r="260" fill="rgb(185,135,255)" opacity=".22"/><circle cx="120" cy="1540" r="320" fill="rgb(255,179,92)" opacity=".16"/>
  <text x="80" y="150" fill="rgb(255,255,255)" font-size="64" font-weight="700">商家推廣活動介紹</text>
  <text x="80" y="220" fill="rgb(232,217,255)" font-size="30">完整長圖內容 · 界面交付示意</text>
  <rect x="80" y="300" width="920" height="330" rx="28" fill="rgb(255,255,255)" opacity=".12"/>
  <text x="130" y="390" fill="rgb(255,255,255)" font-size="44" font-weight="700">01 活動說明</text>
  <text x="130" y="470" fill="rgb(241,232,255)" font-size="30">介紹活動目標、適用門店與推廣權益</text>
  <text x="130" y="530" fill="rgb(241,232,255)" font-size="30">所有內容均排入長圖，不另設文字區</text>
  <rect x="80" y="670" width="920" height="330" rx="28" fill="rgb(255,255,255)" opacity=".12"/>
  <text x="130" y="760" fill="rgb(255,255,255)" font-size="44" font-weight="700">02 推廣玩法</text>
  <text x="130" y="840" fill="rgb(241,232,255)" font-size="30">選擇方案、日期與適用商圈</text>
  <text x="130" y="900" fill="rgb(241,232,255)" font-size="30">確認訂單後查看推廣記錄與效果</text>
  <rect x="80" y="1040" width="920" height="330" rx="28" fill="rgb(255,255,255)" opacity=".12"/>
  <text x="130" y="1130" fill="rgb(255,255,255)" font-size="44" font-weight="700">03 注意事項</text>
  <text x="130" y="1210" fill="rgb(241,232,255)" font-size="30">具體價格、庫存與退款規則以購買頁為準</text>
  <text x="130" y="1270" fill="rgb(241,232,255)" font-size="30">未配置介紹圖時會跳過本頁直接購買</text>
  <rect x="80" y="1430" width="920" height="260" rx="28" fill="rgb(255,179,92)" opacity=".9"/>
  <text x="130" y="1520" fill="rgb(59,27,99)" font-size="44" font-weight="700">04 開始推廣</text>
  <text x="130" y="1600" fill="rgb(59,27,99)" font-size="30">點擊底部懸浮「購買廣告」進入選購</text>
  <text x="80" y="1810" fill="rgb(216,198,242)" font-size="26">本圖為靜態交付示意，不代表真實活動資料</text>
`)

/** 每种广告的顶部示例图：尺寸与 MerchantAdPreview 真实组件一致。 */
export function previewExampleImage(type: number): string {
  return svgImage(1200, 675, `
    <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop stop-color="rgb(46,26,71)"/><stop offset=".55" stop-color="rgb(123,75,181)"/><stop offset="1" stop-color="rgb(243,166,74)"/></linearGradient></defs>
    <rect width="1200" height="675" fill="url(#g)"/>
    <circle cx="1050" cy="90" r="210" fill="rgb(255,255,255)" opacity=".12"/><circle cx="120" cy="620" r="240" fill="rgb(255,255,255)" opacity=".08"/>
    <text x="70" y="110" fill="rgb(255,255,255)" font-size="34" font-weight="700">廣告示例圖</text>
    <text x="70" y="330" fill="rgb(255,255,255)" font-size="82" font-weight="700">${typeLabel(type)}</text>
    <text x="70" y="410" fill="rgb(244,233,255)" font-size="36">${typeLabel(type)} · 推廣方案示例</text>
    <rect x="70" y="500" width="360" height="70" rx="35" fill="rgb(255,255,255)" opacity=".18"/>
    <text x="250" y="547" fill="rgb(255,255,255)" font-size="30" text-anchor="middle">活動示例 · 僅供界面交付</text>
  `)
}

/* ───────────────── 购买动线格子 / 购物车 / 退款 / 曝光路径 预览样例 ───────────────── */

/** 无敌星星定价方案（预览直接作为 eligiblePricings，不走 filterEligible 过滤） */
export const PREVIEW_STAR_PRICINGS: AdPricingStar[] = [
  { id: 1, pricingNo: 'DJWD2026120100001', algoId: 9001, adName: '無敵星星·示範方案', brand: 'flashBee', channel: 2, targetType: 1, presaleDays: 30, status: 1 },
]

/** 无敌星星库存格子：2 天 × 2 商圈 × 5 餐段，含可买/售罄/待开售多态 */
function buildInventoryCells(): AdInventoryVO['cells'] {
  const dates = ['2026-12-28', '2026-12-29']
  const regions = [1, 2]
  const slots = ['breakfast', 'lunch', 'afternoon', 'dinner', 'supper'] as const
  const cells: AdInventoryVO['cells'] = []
  dates.forEach((bizDate) => regions.forEach((region) => slots.forEach((mealSlot, i) => {
    const status: 'available' | 'soldOut' | 'unavailable' | 'upcoming' = i === 1 ? 'soldOut' : i === 4 ? 'unavailable' : 'available'
    cells.push({ bizDate, region, mealSlot, cellPrice: 260 + i * 20, salesLimit: 1, remaining: status === 'available' ? 1 : 0, status })
  })))
  return cells
}

/** 选购时段库存（预览直接注入 context inventory，不触网） */
export const PREVIEW_INVENTORY: AdInventoryVO = {
  algoId: 9001,
  presaleDays: 30,
  cells: buildInventoryCells(),
}

/** 购物车已选格子（CartStep 预览） */
export const PREVIEW_CART: ChosenCell[] = [
  { bizDate: '2026-12-28', region: 1, mealSlot: 'lunch', cellPrice: 280 },
  { bizDate: '2026-12-28', region: 1, mealSlot: 'dinner', cellPrice: 320 },
  { bizDate: '2026-12-29', region: 2, mealSlot: 'lunch', cellPrice: 280 },
]

/** 当前选中算法（预览 context algo） */
export const PREVIEW_ALGO: AdAlgorithm = {
  id: 9001, algoCode: 'PREV_STAR', algoName: typeLabel(AlgorithmType.INVINCIBLE_STAR), algoType: AlgorithmType.INVINCIBLE_STAR, brand: 'flashBee', status: 1,
}

/** 成功页推荐目录：仅用于交付图集，scope 与门店、品牌、频道、推广对象严格一致。 */
export function previewCatalog(channel: 1 | 2, target: 'store' | 'product' = 'store'): MerchantAdCatalogSnapshot {
  const types = channel === 2
    ? target === 'product' ? [AlgorithmType.INVINCIBLE_STAR, AlgorithmType.TRAFFIC_AD] : [AlgorithmType.INVINCIBLE_STAR, AlgorithmType.TRAFFIC_AD, AlgorithmType.POPULAR_MERCHANT_KA]
    : PREVIEW_ALGOS_DELIVERY.map(algo => algo.algoType)
  return {
    scope: JSON.stringify([PREVIEW_STORE.storeCode, 'shanfeng', channel, target]),
    storeCode: PREVIEW_STORE.storeCode,
    brand: 'shanfeng',
    channel,
    target,
    items: types.map(type => ({ type, algorithms: [makeAlgo(type, 'flashBee')] })),
  }
}

/** 成功页成交快照：金额与抵扣均为确定性的示意值，不参与真实交易。 */
export function previewPurchaseResult(type: number, channel: 1 | 2, target: 'store' | 'product' = 'store'): MerchantPurchaseResult {
  return {
    order: {
      orderNo: 'SF2026122100001', algoType: type, adName: `${typeLabel(type)}·示範方案`,
      algoName: typeLabel(type), storeName: PREVIEW_STORE.storeName, pricingNo: 'DJWD2026120100001',
      algoCode: 'SF87654321', actualAmount: 1280, giftDays: type === AlgorithmType.TRAFFIC_AD ? 0 : 2,
      giftAmount: type === AlgorithmType.TRAFFIC_AD ? 5000 : 3.21,
    },
    returnTo: type === AlgorithmType.INVINCIBLE_STAR ? { key: 'cells' }
      : { key: 'buy', algoType: type, algoId: 9000 + type, algoName: typeLabel(type), channel: channel === 2 ? 4 : 2 },
    storeName: PREVIEW_STORE.storeName,
    planName: `${typeLabel(type)}·示範方案`,
    catalogScope: previewCatalog(channel, target).scope,
  }
}

/** 退款预估（OrderDetailScreen 退款面板） */
export const PREVIEW_REFUND_PREVIEW: AdRefundPreview = {
  mode: 'scheduled', currencyCode: 'MOP', refundEnabled: 1, rulesAvailable: true, canSubmit: true,
  feePercent: 20, paidAmount: 1280, baseAmount: 640, discountAdjustmentAmount: 0, feeAmount: 128, refundAmount: 512, remainDays: 3,
  lines: [{ bizDate: '2026-12-28', remainDays: 3, feePercent: 20, itemCount: 2, baseAmount: 640, refundAmount: 512 }],
}

/** 推广效果报表（曝光路径 / 推广页签预览） */
export const PREVIEW_PROMO_REPORT: AdOrderPromotionReport = {
  orderNo: 'SF2026122100001', algoType: AlgorithmType.INVINCIBLE_STAR, adName: '無敵星星·示範方案', brand: 'flashBee', channel: 2, storeName: '示例門店（交付預覽）', source: 'REAL', dataVersion: 1,
  summary: { totalImpressions: 24000, totalClicks: 720, promotionDays: 2, promotionSlots: 3, averageClickRate: 3 },
  records: [{
    recordKey: 'R1', date: '2026-12-28', region: '黑沙環', slot: '午餐', impressions: 14000, clicks: 460, clickRate: 3.29,
    paths: { totalImpressions: 14000, totalClicks: 460, unattributedImpressions: 1200, unattributedClicks: 40, rows: [
      { waterfallId: 'W1', strategyCode: 'S_STAR_01', strategyName: '外賣首頁-無敵星星', impressions: 9000, clicks: 300 },
      { waterfallId: 'W2', strategyCode: 'S_STAR_02', strategyName: '外賣頻道-無敵星星', impressions: 3800, clicks: 120 },
    ] },
  }],
}
