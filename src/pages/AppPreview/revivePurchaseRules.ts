/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */

import type { AdPricingRevive } from '@/api/adPromotion'
import { REVIVE_PURCHASE_CHANNELS } from '../_shared/ad-promotion/gridConstants'
import { isPricingBlockedForStore } from '../_shared/ad-promotion/pricingBlockFilter'
import type { DayTier } from '../_shared/ad-promotion/dayPickerConstants'

export interface RevivePricingStore {
  storeCode?: string
  groupCode?: string
  region?: number | null
}

export interface RevivePricingFilter {
  brand: string
  /** 推荐频道码：外卖=2、超市=3、团购=4 */
  channel: number
  store?: RevivePricingStore | null
}

/** 盤活復蘇可購方案：品牌、頻道、啟用狀態、商家屏蔽與當前商圈四重收窄 */
export function filterEligibleRevivePricings(
  pricings: AdPricingRevive[],
  { brand, channel, store }: RevivePricingFilter,
): AdPricingRevive[] {
  if (!REVIVE_PURCHASE_CHANNELS.includes(channel) || store?.region == null) return []
  return pricings.filter((pricing) => {
    if (pricing.id == null || pricing.status !== 1 || pricing.saleBlockReason) return false
    if (pricing.brand !== brand || pricing.channel !== channel) return false
    if (isPricingBlockedForStore(pricing, store)) return false
    return (pricing.regionPrices ?? []).some((item) => item.region === store.region)
  })
}

/** 廣告名稱回落：存量定價沒有 adName 時使用算法名稱 */
export function revivePricingName(pricing: AdPricingRevive): string {
  return pricing.adName || pricing.algoName || '-'
}

/** 按已選天數命中梯度折扣；無命中時不打折 */
export function matchReviveDayTier(tiers: DayTier[], days: number): DayTier | null {
  let matched: DayTier | null = null
  for (const tier of tiers) {
    if (days >= tier.minDays) matched = tier
  }
  return matched
}

export type ReviveGiftMode = 'auto' | 'manual' | 'none'

export interface ReviveQuoteInput {
  days: number
  originalTotal: number
  tiers: DayTier[]
  giftDaysBalance: number
  giftDaysUsed: number
  giftMode: ReviveGiftMode
}

/** 前端報價只用於展示，最終金額以後端下單重算為準 */
export function calcReviveQuote({
  days,
  originalTotal,
  tiers,
  giftDaysBalance,
  giftDaysUsed,
  giftMode,
}: ReviveQuoteInput) {
  const tier = matchReviveDayTier(tiers, days)
  const discountPercent = tier?.discount ?? 100
  const discountedTotal = round2(originalTotal * discountPercent / 100)
  const maxGiftDays = Math.min(Math.max(0, giftDaysBalance), Math.max(0, days))
  const effectiveGiftDays = giftMode === 'auto'
    ? maxGiftDays
    : giftMode === 'none'
      ? 0
      : Math.min(Math.max(0, giftDaysUsed), maxGiftDays)
  const giftDeduction = days > 0
    ? Math.min(discountedTotal, round2(discountedTotal / days * effectiveGiftDays))
    : 0
  return {
    tier,
    discountPercent,
    originalTotal: round2(originalTotal),
    discountedTotal,
    discountAmount: round2(originalTotal - discountedTotal),
    maxGiftDays,
    effectiveGiftDays,
    giftDeduction,
    payableAmount: round2(discountedTotal - giftDeduction),
  }
}

export interface ReviveCancelFeeTier {
  remainDays: number
  ratio: number
}

/** 解析取消扣費梯度；remainDays 越小，取消時扣費比例越高 */
export function parseReviveCancelFeeTiers(json?: string | null): ReviveCancelFeeTier[] {
  if (!json) return []
  try {
    const parsed: unknown = JSON.parse(json)
    if (!Array.isArray(parsed)) return []
    return parsed
      .map((item) => {
        if (!item || typeof item !== 'object') return null
        const row = item as Record<string, unknown>
        const remainDays = Number(row.remainDays)
        const ratio = Number(row.ratio)
        if (!Number.isFinite(remainDays) || !Number.isFinite(ratio)) return null
        return { remainDays, ratio: Math.min(100, Math.max(0, ratio)) }
      })
      .filter((item): item is ReviveCancelFeeTier => item !== null)
      .sort((a, b) => a.remainDays - b.remainDays)
  } catch {
    return []
  }
}

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100
}
