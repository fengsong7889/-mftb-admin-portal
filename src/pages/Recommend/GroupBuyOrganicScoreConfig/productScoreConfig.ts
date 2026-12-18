/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import type { RegionKey } from '../organicTrafficConfig'
import { DEFAULT_REDEEM_BALANCE_CONFIG } from './redeemBalanceConfig'

/** 商品销量与门店核销量使用独立字段，不能把门店核销配置当成商品销售配置。 */
export interface ProductSalesBand {
  /** 销量严格小于此门槛时命中；未配置的档位不参与计分。 */
  maxSales: number | null
  score: number | null
}

export interface ProductSalesBalanceConfig {
  statDays: number
  refreshMinutes: number
  regions: Record<RegionKey, ProductSalesBand[]>
}

export interface NewProductSupportConfig {
  /** 有新品标识时的固定加分；新品资格沿用用户端规则，不另设天数。 */
  score: number | null
}

/** 只配置两种售后政策的分值，不修改商品本身的退款政策。 */
export interface ProductAfterSalesConfig {
  nonRefundableScore: number | null
  flexibleRefundScore: number | null
}

export const PRODUCT_SCORE_LIMIT = 1000
export const PRODUCT_SALES_LIMIT = 10000000
export const PRODUCT_SALES_MAX_TIERS = 20

/** 沿用门店面板的统计窗口和建议分值，销量门槛留空，不能套用核销门槛。 */
export const DEFAULT_PRODUCT_SALES_BALANCE_CONFIG: ProductSalesBalanceConfig = {
  statDays: DEFAULT_REDEEM_BALANCE_CONFIG.statDays,
  refreshMinutes: DEFAULT_REDEEM_BALANCE_CONFIG.refreshMinutes,
  regions: {
    MACAU: DEFAULT_REDEEM_BALANCE_CONFIG.regions.MACAU.map(band => ({ maxSales: null, score: band.score })),
    TAIPA: DEFAULT_REDEEM_BALANCE_CONFIG.regions.TAIPA.map(band => ({ maxSales: null, score: band.score })),
  },
}

/** 新品扶持分值保持空白，运营仅配置有新品标识时的加分。 */
export const DEFAULT_NEW_PRODUCT_SUPPORT_CONFIG: NewProductSupportConfig = { score: null }
export const DEFAULT_PRODUCT_AFTER_SALES_CONFIG: ProductAfterSalesConfig = {
  nonRefundableScore: null,
  flexibleRefundScore: null,
}

const recordOf = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
const integerOf = (value: unknown, min: number, max: number): number | null =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max ? value : null

/** 服务端配置可能来自旧草稿或手工导入：非法分值保留未配置态，不当作真实零分。 */
export function normalizeProductSalesBalanceConfig(value: unknown): ProductSalesBalanceConfig {
  const raw = recordOf(value)
  const regions = recordOf(raw.regions)
  const normalizeBands = (key: RegionKey): ProductSalesBand[] => {
    const list = regions[key]
    if (!Array.isArray(list) || !list.length) return structuredClone(DEFAULT_PRODUCT_SALES_BALANCE_CONFIG.regions[key])
    return list.slice(0, PRODUCT_SALES_MAX_TIERS).map(item => {
      const band = recordOf(item)
      return { maxSales: integerOf(band.maxSales, 1, PRODUCT_SALES_LIMIT), score: integerOf(band.score, 0, PRODUCT_SCORE_LIMIT) }
    })
  }
  return {
    statDays: integerOf(raw.statDays, 1, 365) ?? DEFAULT_PRODUCT_SALES_BALANCE_CONFIG.statDays,
    refreshMinutes: integerOf(raw.refreshMinutes, 1, 1440) ?? DEFAULT_PRODUCT_SALES_BALANCE_CONFIG.refreshMinutes,
    regions: { MACAU: normalizeBands('MACAU'), TAIPA: normalizeBands('TAIPA') },
  }
}

export function normalizeNewProductSupportConfig(value: unknown): NewProductSupportConfig {
  return { score: integerOf(recordOf(value).score, 0, PRODUCT_SCORE_LIMIT) }
}

export function normalizeProductAfterSalesConfig(value: unknown): ProductAfterSalesConfig {
  const raw = recordOf(value)
  return {
    nonRefundableScore: integerOf(raw.nonRefundableScore, 0, PRODUCT_SCORE_LIMIT),
    flexibleRefundScore: integerOf(raw.flexibleRefundScore, 0, PRODUCT_SCORE_LIMIT),
  }
}
