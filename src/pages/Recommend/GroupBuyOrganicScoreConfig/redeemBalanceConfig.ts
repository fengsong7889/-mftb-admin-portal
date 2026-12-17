/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 團購到店 · 流量均衡（GB_PLT_03）的核銷梯度配置。
 *
 * 與外賣 PLT_03 的訂單量梯度是兩套口徑、兩份配置，不共用同一個數據結構：
 *  - 外賣按「訂單量」計：訂單主體就是門店，單量天然可歸屬；
 *  - 團購按「核銷份數」計：團購訂單主體是「集團 + 商品」（biz_groupbuy_order 無門店列），
 *    一張券適用多家門店，訂單量無法歸到單門店；核銷才是門店真實到店消費，
 *    且買了未核銷／已過期的券不該讓門店拿扶持分。
 *
 * 計數單位按核銷碼（份）而非訂單：一單多碼（買 N 份 = N 個核銷碼）。
 * 統計窗口按核銷時間（verified_at）滾動，不按下單時間：核銷有滯後（券有有效期）。
 *
 * 歸屬前提：核銷記錄必須帶門店。無門店歸屬的核銷不計入，也不能當作真實 0 份去取最高檔
 * （數據缺失不能當 0）。本倉只配檔位與分值，核銷量與門店歸屬由業務系統回傳。
 *
 * 排除口徑固定、不提供開關：未核銷、已過期、已退款券碼、已撤銷核銷一律不計入。
 */
import { REGION_KEYS, type RegionKey } from '../organicTrafficConfig'

/** 核銷梯度單檔：核銷份數上界（null = 待運營校準）→ 非負固定加分 */
export interface RedeemBalanceBand {
  maxRedeems: number | null
  score: number | null
}

export interface RedeemBalanceConfig {
  /** 統計窗口：按核銷時間滾動過去 N 天（核銷有滯後，默認比外賣的 7 天長） */
  statDays: number
  /** 更新間隔（分鐘） */
  refreshMinutes: number
  /** 不參與本項的商家（門店編碼） */
  excludedStoreCodes: string[]
  /** 區域梯度：澳門 / 氹仔各自一套 */
  regions: Record<RegionKey, RedeemBalanceBand[]>
}

/** 梯度檔位數上限（與外賣一致，避免配置行無上限膨脹） */
export const REDEEM_BALANCE_MAX_TIERS = 20
/** 單檔核銷份數上限 */
export const REDEEM_BALANCE_MAX_REDEEMS = 10000000
/** 單檔加分上限 */
export const REDEEM_BALANCE_MAX_SCORE = 1000

/** 默認檔位：分值沿用外賣建議草稿，核銷份數上界留空由運營按核銷口徑重新校準 */
const defaultBands = (): RedeemBalanceBand[] => [80, 60, 50, 30].map(score => ({ maxRedeems: null, score }))

export const DEFAULT_REDEEM_BALANCE_CONFIG: RedeemBalanceConfig = {
  statDays: 30,
  refreshMinutes: 60,
  excludedStoreCodes: [],
  regions: { MACAU: defaultBands(), TAIPA: defaultBands() },
}

/**
 * 讀取歸一化：草稿只存 JSON（字符串或已解析物件），非法值一律丟棄，
 * 不猜未寫入的格子該配多少分——上界缺失即視為「未配置」，該檔不參與計分。
 */
export function normalizeRedeemBalanceConfig(raw?: string | RedeemBalanceConfig | null): RedeemBalanceConfig {
  const base = structuredClone(DEFAULT_REDEEM_BALANCE_CONFIG)
  let parsed: Partial<RedeemBalanceConfig> | null = null
  if (typeof raw === 'string') {
    try { parsed = JSON.parse(raw) as Partial<RedeemBalanceConfig> } catch { parsed = null }
  } else if (raw && typeof raw === 'object') {
    parsed = raw
  }
  if (!parsed) return base
  const num = (v: unknown, fb: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fb)
  const strArr = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
  const bands = (v: unknown): RedeemBalanceBand[] => {
    if (!Array.isArray(v) || v.length === 0) return defaultBands()
    return v.map(item => ({
      maxRedeems: item && typeof item.maxRedeems === 'number' && Number.isFinite(item.maxRedeems) ? item.maxRedeems : null,
      score: item && typeof item.score === 'number' && Number.isFinite(item.score) ? item.score : null,
    }))
  }
  const regions = (parsed.regions ?? {}) as Partial<Record<RegionKey, RedeemBalanceBand[]>>
  return {
    statDays: num(parsed.statDays, base.statDays),
    refreshMinutes: num(parsed.refreshMinutes, base.refreshMinutes),
    excludedStoreCodes: strArr(parsed.excludedStoreCodes),
    regions: REGION_KEYS.reduce((acc, region) => {
      acc[region] = bands(regions[region])
      return acc
    }, {} as Record<RegionKey, RedeemBalanceBand[]>),
  }
}
