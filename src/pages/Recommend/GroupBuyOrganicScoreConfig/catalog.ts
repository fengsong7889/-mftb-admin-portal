/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { ServiceStatus } from '@mftb/contracts/recommendConstants'
import {
  DEFAULT_COUPON_SCORE_CONFIG,
  DEFAULT_ORGANIC_SCORE_RULES,
  DEFAULT_PRICE_LEVEL_SCORE_CONFIG,
  DECAY_DEFAULT_COEFFICIENT,
  ScoreDimension,
  ScoreMode,
  type CouponScoreConfig,
  type OrganicScoreRule,
  type PopularSkinScoreConfig,
  type TrafficBalanceConfig,
} from '../organicTrafficConfig'

/**
 * 團購到店 · 自然流量 · 門店計分的計分項目錄。
 *
 * 口徑：與外賣到家同名的計分項直接複製外賣配置（維度、計分方式、檔位、面板與文案），
 * 不另造一套；外賣沒有的新增項本輪只佔位展示，計分口徑與配置項待確認後再接入。
 * 本目錄是團購獨立計分（落 biz_ad_algorithm.params.scoring）的真源，不讀寫外賣全局計分項接口。
 */

/**
 * 展開區使用的編輯器：與外賣同名計分項一一對應。
 * 距離衰減在團購到店不分時段（外賣為五餐段滿分），因此獨立用「單一滿分 + 單一衰減係數」面板。
 */
export type GroupBuyScorePanel = 'coupon' | 'distance' | 'priceLevel' | 'businessState' | 'starTier' | 'activity' | 'popularSkin' | 'newStore' | 'trafficBalance'

export interface GroupBuyOrganicRule extends OrganicScoreRule {
  /** 外賣到家同口徑計分項編碼；複製項才有值，新增項為空 */
  sourceRuleId?: string
  /** 新增項：計分口徑與配置項待確認，本輪只佔位展示、不提供編輯入口 */
  pending?: boolean
  /** 展開區使用的編輯器（新增項為空） */
  panel?: GroupBuyScorePanel
  /** 券類計分 v1 配置（僅平台官方神券；未保存時由面板回落到外賣默認檔位） */
  couponConfig?: CouponScoreConfig
  /** 人氣商家皮膚計分配置（僅 GB_COM_01；未保存時由面板回落到空清單，未配置的格子不計分） */
  popularSkinConfig?: PopularSkinScoreConfig
  /** 流量均衡配置（僅 GB_PLT_03；未保存時由面板回落到外賣默認口徑，與外賣同構） */
  trafficBalanceConfig?: TrafficBalanceConfig
}

interface Seed {
  id: string
  sourceRuleId?: string
  dimension: ScoreDimension
  name: string
  description: string
  panel?: GroupBuyScorePanel
}

/**
 * 展示順序即需求清單順序：商業 → 店鋪 → 平台。
 *
 * 編碼規範沿用外賣的「維度前綴 + 兩位數序號」，但團購到店是獨立計分體系：各維度從 01 起連續編號，
 * 不接續外賣號位；GB_ 前綴區分頻道，避免與外賣全局計分項編碼重複（sourceRuleId 仍記錄外賣同項編碼供對照）。
 * 已下線項讓出的號位不重排：重排會讓存量草稿因編碼對不上而被整條丟棄，配置隨之消失。
 */
const SEEDS: Seed[] = [
  // ===== 商業維度 =====
  { id: 'GB_COM_01', sourceRuleId: 'COM_POPULAR', dimension: ScoreDimension.COMMERCIAL, name: '人氣商家', description: '', panel: 'popularSkin' },
  // 店标-新店：團購自有可配置項，配置內容只有「新店加分」一個固定加分
  { id: 'GB_COM_03', dimension: ScoreDimension.COMMERCIAL, name: '店标-新店', description: '門店帶新店店標時的固定加分', panel: 'newStore' },
  { id: 'GB_COM_04', sourceRuleId: 'COM_07', dimension: ScoreDimension.COMMERCIAL, name: '平台官方神券', description: '', panel: 'coupon' },

  // ===== 店鋪維度 =====
  // 店鋪月銷／年銷已取消：改為平台維度的流量均衡（GB_PLT_03），本維度不再保留該兩項
  { id: 'GB_STB_03', sourceRuleId: 'STB_03', dimension: ScoreDimension.STORE, name: '店鋪綜合分', description: '', panel: 'starTier' },
  { id: 'GB_STB_04', sourceRuleId: 'STB_02', dimension: ScoreDimension.STORE, name: '營業狀態', description: '', panel: 'businessState' },
  { id: 'GB_STB_05', sourceRuleId: 'STB_09', dimension: ScoreDimension.STORE, name: '活動加分', description: '', panel: 'activity' },

  // ===== 平台維度 =====
  // 團購到店不分時段：滿分與衰減係數各只有一個，與外賣的五餐段滿分不同
  { id: 'GB_PLT_01', sourceRuleId: 'PLT_01', dimension: ScoreDimension.PLATFORM, name: '距離衰減', description: '得分 = 滿分 - 衰減係數 × 距離，距離越遠得分越低；本項不分時段，滿分與衰減係數各只有一個配置', panel: 'distance' },
  { id: 'GB_PLT_02', sourceRuleId: 'PLT_02', dimension: ScoreDimension.PLATFORM, name: '全澳格價', description: '商家團購價格與全澳同類商家比價，當前檔位命中已配置的至低／持平即得該檔加分，命中一檔即停不累加；未配置的檔位不加分', panel: 'priceLevel' },
  // 流量均衡：與外賣同構的「訂單量上限 → 固定加分」梯度（低於多少單加多少分，超過末檔不加分）
  { id: 'GB_PLT_03', sourceRuleId: 'PLT_03', dimension: ScoreDimension.PLATFORM, name: '流量均衡', description: '', panel: 'trafficBalance' },
]

/** 複製外賣同名計分項的配置：文案、計分方式、檔位與面板全部沿用外賣，不重新設計 */
function fromDelivery(seed: Seed): GroupBuyOrganicRule {
  const tpl = DEFAULT_ORGANIC_SCORE_RULES.find(rule => rule.id === seed.sourceRuleId)
  const base: GroupBuyOrganicRule = {
    id: seed.id,
    sourceRuleId: seed.sourceRuleId,
    dimension: seed.dimension,
    name: seed.name,
    // seed 自帶說明時以團購口徑為準（如距離衰減不分時段），否則沿用外賣原文案
    description: seed.description || tpl?.description || '',
    mode: tpl?.mode ?? ScoreMode.RULE_BONUS,
    score: tpl?.score ?? 0,
    status: ServiceStatus.ENABLED,
    builtin: true,
    panel: seed.panel,
  }
  if (!tpl) return { ...base, pending: true }
  return {
    ...base,
    conditionItems: tpl.conditionItems ? structuredClone(tpl.conditionItems) : undefined,
    activityItems: tpl.activityItems ? structuredClone(tpl.activityItems) : undefined,
    decayCoefficient: tpl.decayCoefficient ?? DECAY_DEFAULT_COEFFICIENT,
    // 價格檔位不隨目錄預置：面板以「未保存」態展示外賣默認檔位，
    // 運營保存後才寫進草稿，避免把目錄默認值誤標成已保存配置
  }
}

/** 新增項：只佔位，不帶任何可編輯配置 */
function pendingRule(seed: Seed): GroupBuyOrganicRule {
  return {
    id: seed.id,
    dimension: seed.dimension,
    name: seed.name,
    description: seed.description,
    mode: ScoreMode.RULE_BONUS,
    score: 0,
    status: ServiceStatus.ENABLED,
    builtin: true,
    pending: true,
  }
}

/** 團購自有可配置項（無外賣來源）：不帶外賣檔位，只按自身面板配置（如店标-新店的固定加分） */
function standaloneRule(seed: Seed): GroupBuyOrganicRule {
  return {
    id: seed.id,
    dimension: seed.dimension,
    name: seed.name,
    description: seed.description,
    mode: ScoreMode.RULE_BONUS,
    score: 0,
    status: ServiceStatus.ENABLED,
    builtin: true,
    panel: seed.panel,
  }
}

/** 門店計分 tab 的計分項真源（順序與需求清單一致） */
export const GROUP_BUY_ORGANIC_RULES: GroupBuyOrganicRule[] = SEEDS.map(seed =>
  seed.sourceRuleId ? fromDelivery(seed) : seed.panel ? standaloneRule(seed) : pendingRule(seed),
)

/** 目錄自帶、運營不可改的字段：保存的草稿只能覆寫可編輯部分 */
const catalogOwnedFields = (seed: GroupBuyOrganicRule) => ({
  id: seed.id,
  sourceRuleId: seed.sourceRuleId,
  dimension: seed.dimension,
  name: seed.name,
  panel: seed.panel,
  pending: seed.pending,
  builtin: seed.builtin,
})

/** 讀取頁面草稿（params.scoring.rules）並疊到目錄上；草稿缺失或字段非法時回落目錄默認值 */
export function mergeGroupBuyOrganicRules(value: Record<string, unknown> | undefined): GroupBuyOrganicRule[] {
  const saved = Array.isArray((value as { rules?: unknown } | undefined)?.rules)
    ? ((value as { rules: unknown[] }).rules)
    : []
  const savedById = new Map<string, Record<string, unknown>>()
  saved.forEach(item => {
    if (item && typeof item === 'object' && typeof (item as { id?: unknown }).id === 'string') {
      savedById.set((item as { id: string }).id, item as Record<string, unknown>)
    }
  })
  return GROUP_BUY_ORGANIC_RULES.map(seed => {
    const hit = savedById.get(seed.id)
    // 草稿必須是同一個計分項：編碼重新編排後，舊草稿若名稱對不上就整條丟棄，
    // 避免把「舊 GB_STB_05 營業狀態」的配置套到新 GB_STB_05 活動加分上
    if (!hit || (typeof hit.name === 'string' && hit.name !== seed.name)) return structuredClone(seed)
    // 目錄字段最後疊回：草稿只能改可編輯字段，改不了編碼 / 維度 / 名稱 / 面板
    return { ...seed, ...hit, ...catalogOwnedFields(seed) }
  })
}

/** 面板未保存配置時的回落值（與外賣面板同源） */
export const GROUP_BUY_PANEL_FALLBACKS = {
  coupon: DEFAULT_COUPON_SCORE_CONFIG,
  priceLevel: DEFAULT_PRICE_LEVEL_SCORE_CONFIG,
} as const
