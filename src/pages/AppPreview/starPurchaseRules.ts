/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */

/**
 * 商家端 APP · 無敵星星購買規則（純邏輯，與後台 DateTimeGrid / AdSalesStarServiceImpl 同口徑）
 *
 * 單獨成文件：避免組件文件混導出函數破壞 Fast Refresh，並便於獨立單測驗證計價與下單載荷。
 * 前端報價只用於展示，最終成交金額、庫存占位與歸屬一律以後端下單接口重算裁決為準。
 */
import dayjs from 'dayjs'
import type {
  AdInventoryCell,
  AdPricingStar,
  AdStarOrderRequest,
} from '@/api/adPromotion'
import { RecommendChannel } from '@mftb/contracts/recommendConstants'
import { StarTarget } from '@mftb/contracts/starAlgorithm'
import {
  DELIVERY_STAR_CHANNELS,
  GROUP_BUY_STAR_CHANNELS,
  parseDiscountTiers,
  type DiscountTierDef,
} from '../_shared/ad-promotion/gridConstants'
import { getMealSlotWindow, type MealSlotKey } from '../_shared/ad-promotion/mealSlotWindows'
import { isPricingBlockedForStore, type BlockTargetStore } from '../_shared/ad-promotion/pricingBlockFilter'
import { MEAL_SLOT_ORDER } from './constants'
import type { MerchantChannel } from './adCatalog'
import type { ChosenCell } from './merchantContext'

export interface StarPricingFilter {
  brand: string
  /** 業務入口頻道：1=外賣到家 2=團購到店 */
  channel: MerchantChannel
  /** 是否為團購商品推廣模式 */
  productMode: boolean
  /** 當前門店（門店模式下參與屏蔽商家過濾；商品模式不傳門店，與後台口徑一致） */
  store?: BlockTargetStore | null
}

/** 業務入口頻道 → 無敵星星可售推薦頻道集合 */
export function starAllowedChannels(channel: MerchantChannel): number[] {
  return channel === 2 ? GROUP_BUY_STAR_CHANNELS : DELIVERY_STAR_CHANNELS
}

/** 過濾當前品牌、頻道、推廣對象及屏蔽名單下可售的無敵星星定價方案 */
export function filterEligibleStarPricings(
  pricings: AdPricingStar[],
  { brand, channel, productMode, store }: StarPricingFilter,
): AdPricingStar[] {
  const allowedChannels = starAllowedChannels(channel)
  return pricings.filter((pricing) => {
    if (pricing.id == null || pricing.status !== 1 || pricing.saleBlockReason) return false
    if (pricing.brand !== brand) return false
    if (pricing.channel == null || !allowedChannels.includes(pricing.channel)) return false
    if (channel === 2) {
      if (productMode && pricing.targetType !== StarTarget.PRODUCT) return false
      if (!productMode && pricing.targetType === StarTarget.PRODUCT) return false
    } else if (pricing.targetType === StarTarget.PRODUCT) {
      return false
    }
    if (!productMode && isPricingBlockedForStore(pricing, store)) return false
    return true
  })
}

/** 廣告名稱回落：存量定價沒有 adName 時使用算法名稱 */
export function starPricingName(pricing: Pick<AdPricingStar, 'adName' | 'algoName'>): string {
  return pricing.adName || pricing.algoName || '無敵星星'
}

/** 解析分商圈時段折扣 JSON（百分比記法：80 = 8折） */
export function parseSlotDiscountMap(slotDiscountsJson?: string | null): Record<number, Record<string, number>> {
  const map: Record<number, Record<string, number>> = {}
  if (!slotDiscountsJson) return map
  try {
    const list: unknown = JSON.parse(slotDiscountsJson)
    if (!Array.isArray(list)) return map
    list.forEach((raw) => {
      if (!raw || typeof raw !== 'object') return
      const record = raw as Record<string, unknown>
      const region = Number(record.region)
      if (!Number.isFinite(region)) return
      const entry: Record<string, number> = {}
      ;['fullDay', 'breakfast', 'lunch', 'afternoon', 'dinner', 'supper'].forEach((key) => {
        const value = Number(record[key])
        if (Number.isFinite(value) && value > 0) entry[key] = value
      })
      map[region] = entry
    })
  } catch {
    return {}
  }
  return map
}

/** 分商圈限時折扣元信息（與後台 AdRegionSlotDiscount 對齊） */
export interface SlotDiscountMeta {
  limitedTime?: boolean
  startDate?: string
  endDate?: string
}

/** 解析分商圈限時折扣元信息（是否限時 + 優惠期起止日期） */
export function parseSlotDiscountMetaMap(slotDiscountsJson?: string | null): Record<number, SlotDiscountMeta> {
  const map: Record<number, SlotDiscountMeta> = {}
  if (!slotDiscountsJson) return map
  try {
    const list: unknown = JSON.parse(slotDiscountsJson)
    if (!Array.isArray(list)) return map
    list.forEach((raw) => {
      if (!raw || typeof raw !== 'object') return
      const record = raw as Record<string, unknown>
      const region = Number(record.region)
      if (!Number.isFinite(region)) return
      map[region] = {
        limitedTime: Boolean(record.limitedTime),
        startDate: typeof record.startDate === 'string' ? record.startDate : undefined,
        endDate: typeof record.endDate === 'string' ? record.endDate : undefined,
      }
    })
  } catch {
    return {}
  }
  return map
}

/** 獲取單格時段折扣因子（100 = 無折扣，80 = 8折） */
export function getSlotDiscountFactor(
  slotDiscountMap: Record<number, Record<string, number>>,
  region: number,
  mealSlot: string,
  fullDayCovered: boolean,
): number {
  const entry = slotDiscountMap[region]
  if (!entry) return 100
  const factor = entry[fullDayCovered ? 'fullDay' : mealSlot]
  return factor != null && factor > 0 ? factor : 100
}

/** 格式化折扣顯示文案（與盤活復蘇、gridConstants 同口徑）：90 → 9折，52 → 5.2折，95 → 9.5折 */
export function formatStarDiscountLabel(discount: number): string {
  return `${discount > 10 ? discount / 10 : discount}折`
}

/** 解析多時段梯度折扣（優先使用庫存響應，回落至選中定價；未配置時返回空數組，避免前端虛構折扣） */
export function resolveStarDiscountTiers(
  inventoryTiersJson?: string | null,
  pricingTiersJson?: string | null,
): DiscountTierDef[] {
  const raw = inventoryTiersJson || pricingTiersJson || undefined
  return parseDiscountTiers(raw, '折')
}

/** 規則5：當天已過餐段開始時間，該時段不可售（與後端 AdSalesStarServiceImpl 同口徑） */
export function isStarCellPastToday(bizDate: string, mealSlot: string, now: Date = new Date()): boolean {
  const today = dayjs(now).format('YYYY-MM-DD')
  if (bizDate !== today) return false
  if (!(MEAL_SLOT_ORDER as readonly string[]).includes(mealSlot)) return false
  const window = getMealSlotWindow(mealSlot as MealSlotKey)
  const currentMinutes = now.getHours() * 60 + now.getMinutes()
  return currentMinutes >= window.startMin
}

/** 計算格子的實際可交互狀態（在後端狀態基礎上疊加當天已過時段攔截） */
export function effectiveStarCellStatus(
  cell: Pick<AdInventoryCell, 'bizDate' | 'mealSlot' | 'status' | 'remaining'>,
  now: Date = new Date(),
): AdInventoryCell['status'] {
  if (isStarCellPastToday(cell.bizDate, cell.mealSlot, now)) return 'unavailable'
  if (cell.status === 'available' && cell.remaining != null && cell.remaining <= 0) return 'soldOut'
  return cell.status
}

export interface StarCellQuote {
  cell: ChosenCell
  fullDayCovered: boolean
  slotDiscountFactor: number
  slotDiscountedPrice: number
}

export interface StarQuoteResult {
  cellCount: number
  originalTotal: number
  slotDiscountedTotal: number
  slotDiscountAmount: number
  tier: DiscountTierDef | null
  nextTier: DiscountTierDef | null
  slotsNeededForNextTier: number
  discountPercent: number
  tierDiscountAmount: number
  totalDiscountAmount: number
  actualTotal: number
  cellQuotes: StarCellQuote[]
}

/** 計算無敵星星雙層折上折報價：先分商圈餐段/全天折扣，再按總時段數梯度折上折 */
export function calcStarQuote({
  cells,
  slotDiscountMap,
  tiers,
  productMode,
}: {
  cells: ChosenCell[]
  slotDiscountMap: Record<number, Record<string, number>>
  tiers: DiscountTierDef[]
  productMode: boolean
}): StarQuoteResult {
  const coveredByKey = new Map<string, Set<string>>()
  cells.forEach((cell) => {
    const coverKey = `${productMode ? `${cell.productId ?? ''}|` : ''}${cell.bizDate}|${cell.region}`
    const set = coveredByKey.get(coverKey) ?? new Set<string>()
    set.add(cell.mealSlot)
    coveredByKey.set(coverKey, set)
  })

  let originalTotal = 0
  let slotDiscountedTotal = 0
  const cellQuotes: StarCellQuote[] = cells.map((cell) => {
    const coverKey = `${productMode ? `${cell.productId ?? ''}|` : ''}${cell.bizDate}|${cell.region}`
    const covered = coveredByKey.get(coverKey)
    const fullDayCovered = covered != null && MEAL_SLOT_ORDER.every((slot) => covered.has(slot))
    const factor = getSlotDiscountFactor(slotDiscountMap, cell.region, cell.mealSlot, fullDayCovered)
    const unitPrice = Number(cell.cellPrice || 0)
    const discountedPrice = round2(unitPrice * factor / 100)
    originalTotal = round2(originalTotal + unitPrice)
    slotDiscountedTotal = round2(slotDiscountedTotal + discountedPrice)
    return {
      cell,
      fullDayCovered,
      slotDiscountFactor: factor,
      slotDiscountedPrice: discountedPrice,
    }
  })

  const descTiers = [...tiers].sort((a, b) => b.minSlots - a.minSlots)
  const ascTiers = [...tiers].sort((a, b) => a.minSlots - b.minSlots)
  const tier = descTiers.find((item) => cells.length >= item.minSlots) ?? null
  const nextTier = ascTiers.find((item) => cells.length < item.minSlots) ?? null
  const discountPercent = tier
    ? (tier.discount > 10 ? tier.discount : tier.discount * 10)
    : 100
  const actualTotal = round2(slotDiscountedTotal * discountPercent / 100)

  return {
    cellCount: cells.length,
    originalTotal,
    slotDiscountedTotal,
    slotDiscountAmount: round2(originalTotal - slotDiscountedTotal),
    tier,
    nextTier,
    slotsNeededForNextTier: nextTier ? Math.max(0, nextTier.minSlots - cells.length) : 0,
    discountPercent,
    tierDiscountAmount: round2(slotDiscountedTotal - actualTotal),
    totalDiscountAmount: round2(originalTotal - actualTotal),
    actualTotal,
    cellQuotes,
  }
}

/** 構造無敵星星鎖格 / 下單請求體（與後台 DateTimeGrid.handleConfirmPayment 嚴格一致） */
export function buildStarOrderRequest({
  pricing,
  store,
  channel,
  productMode,
  cells,
}: {
  pricing: Pick<AdPricingStar, 'id' | 'algoId' | 'channel'>
  store: { groupCode: string; storeCode?: string; bdList?: Array<{ bdEmpId: string }> }
  channel: MerchantChannel
  productMode: boolean
  cells: ChosenCell[]
}): AdStarOrderRequest {
  const resolvedChannel = productMode
    ? RecommendChannel.GROUP_BUY
    : (pricing.channel ?? (channel === 2 ? RecommendChannel.GROUP_BUY : RecommendChannel.DELIVERY))
  const flatCells = cells.map((cell) => ({
    bizDate: cell.bizDate,
    region: cell.region,
    mealSlot: cell.mealSlot,
  }))
  if (!productMode) {
    return {
      algoId: pricing.algoId,
      pricingId: pricing.id,
      groupCode: store.groupCode,
      storeCode: store.storeCode,
      bdEmpId: store.bdList?.[0]?.bdEmpId || undefined,
      channel: resolvedChannel,
      cells: flatCells,
    }
  }
  const byProduct = new Map<string, { productId: string; productName?: string; cells: { bizDate: string; region: number; mealSlot: string }[] }>()
  cells.forEach((cell) => {
    const pid = cell.productId || ''
    const existing = byProduct.get(pid) ?? { productId: pid, productName: cell.productName, cells: [] }
    existing.cells.push({ bizDate: cell.bizDate, region: cell.region, mealSlot: cell.mealSlot })
    byProduct.set(pid, existing)
  })
  return {
    algoId: pricing.algoId,
    pricingId: pricing.id,
    groupCode: store.groupCode,
    // 商品模式禁傳 storeCode，由團購目錄表與後端裁決適用門店
    bdEmpId: store.bdList?.[0]?.bdEmpId || undefined,
    channel: resolvedChannel,
    items: [...byProduct.values()],
    cells: flatCells,
  }
}

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100
}
