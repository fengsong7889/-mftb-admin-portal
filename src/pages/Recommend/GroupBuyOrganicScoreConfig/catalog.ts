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
  DECAY_DEFAULT_MAX_SCORE,
  ScoreDimension,
  ScoreMode,
  type CouponScoreConfig,
  type OrganicScoreRule,
  type PopularSkinScoreConfig,
  type TrafficBalanceConfig,
} from '../organicTrafficConfig'
import type { RedeemBalanceConfig } from './redeemBalanceConfig'
import type { ProductSalesBalanceConfig, NewProductSupportConfig, ProductAfterSalesConfig } from './productScoreConfig'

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
export type GroupBuyScorePanel = 'coupon' | 'distance' | 'priceLevel' | 'businessState' | 'starTier' | 'activity' | 'popularSkin' | 'newStore' | 'redeemBalance' | 'salesBalance' | 'newProduct' | 'afterSales'
export type GroupBuyOrganicTarget = 'store' | 'product'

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
  /**
   * 流量均衡配置（僅 GB_PLT_03）：按核銷份數梯度加分，與外賣的訂單量梯度是兩套口徑。
   * 未保存時由面板回落到核銷默認口徑（30 天窗口、上界留空待校準）。
   */
  redeemBalanceConfig?: RedeemBalanceConfig
  /** 商品计分专用配置，不能读写门店核销档位。 */
  salesBalanceConfig?: ProductSalesBalanceConfig
  newProductSupportConfig?: NewProductSupportConfig
  afterSalesConfig?: ProductAfterSalesConfig
  /**
   * @deprecated 舊的訂單量梯度配置：口徑已改為核銷份數，本字段不再讀取、不再參與計分。
   * 存量草稿裡若仍帶此字段會原樣保留（不遷移成核銷配置，避免把「單」當「份」）。
   */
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
  // GB_STB_04 營業狀態 2026-01 從界面退役（与外卖 STB_02 同步下线）：
  // - 本目录不再预置该项，新算法不展示；存量草稿内旧 GB_STB_04 行由 merge 阶段的名称不匹配自动丢弃（参考 mergeGroupBuyOrganicRules 名称兼容分支）。
  // - 展示编号由 index.tsx 的 RULE_DISPLAY_CODES 顺势顶位：GB_STB_03→ 01、GB_STB_05→ 02，保证界面上门店维度行号 01–02 连续。
  // - 内部编码不重排（同开头注释“已下線項讓出的號位不重排”），避免存量草稿因編碼對不上整條丟棄。
  { id: 'GB_STB_03', sourceRuleId: 'STB_03', dimension: ScoreDimension.STORE, name: '店鋪綜合分', description: '', panel: 'starTier' },
  { id: 'GB_STB_05', sourceRuleId: 'STB_09', dimension: ScoreDimension.STORE, name: '活動加分', description: '', panel: 'activity' },

  // ===== 平台維度 =====
  // 團購到店不分時段：滿分與衰減係數各只有一個，與外賣的五餐段滿分不同
  { id: 'GB_PLT_01', sourceRuleId: 'PLT_01', dimension: ScoreDimension.PLATFORM, name: '距離衰減', description: '得分 = 滿分 - 衰減係數 × 距離，距離越遠得分越低；本項不分時段，滿分與衰減係數各只有一個配置', panel: 'distance' },
  { id: 'GB_PLT_02', sourceRuleId: 'PLT_02', dimension: ScoreDimension.PLATFORM, name: '全澳格價', description: '商家團購價格與全澳同類商家比價，當前檔位命中已配置的至低／持平即得該檔加分，命中一檔即停不累加；未配置的檔位不加分', panel: 'priceLevel' },
  // 流量均衡：團購按「核銷份數上限 → 固定加分」梯度（低於多少份加多少分，超過末檔不加分）。
  // 不用外賣的訂單量口徑：團購訂單主體是集團 + 商品、無門店列，一張券適用多家門店，訂單量無法歸到單門店；
  // 核銷才是門店真實到店消費，且買了未核銷／已過期的券不該拿扶持分。sourceRuleId 僅保留編碼對照，口徑已分叉。
  { id: 'GB_PLT_03', sourceRuleId: 'PLT_03', dimension: ScoreDimension.PLATFORM, name: '流量均衡', description: '按門店核銷份數梯度非負加分：核銷量越低加分越高，超過末檔不加分；未核銷、已過期、已退款券碼與已撤銷核銷均不計入。本頁僅配檔位，核銷量與門店歸屬由業務系統回傳', panel: 'redeemBalance' },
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

/** 商品计分的独立目录：只复用配置面板，不继承门店分值或门店核销量。 */
const PRODUCT_SEEDS: Seed[] = [
  { id: 'GB_P_COM_01', dimension: ScoreDimension.COMMERCIAL, name: '活動加分', description: '商品參加正常進行中的活動即得對應固定加分，多個活動獨立計分、可累加；未開始、已過期或已失效的活動不加分，不自動繼承門店活動', panel: 'activity' },
  { id: 'GB_P_PRD_01', dimension: ScoreDimension.STORE, name: '售後保障', description: '按商品實際退款政策命中「不支持退款」或「隨時退過期退」對應分值，命中一檔、不累加；本頁僅配置分值，不修改商品退款政策', panel: 'afterSales' },
  { id: 'GB_P_PLT_01', dimension: ScoreDimension.PLATFORM, name: '距離衰減', description: '距離取用戶至該商品支持核銷的有效商家中最近一家的直線距離；得分 = max(0, 滿分 - 衰減係數 × 最近直線距離)，不分時段、不累加多家商家距離分。無可核銷商家不參與自然候選，坐標缺失不能當作 0 公里', panel: 'distance' },
  { id: 'GB_P_PLT_02', dimension: ScoreDimension.PLATFORM, name: '流量均衡', description: '按商品有效銷量梯度固定加分，銷量小於門檻即得對應分值；門檻遞增、加分不遞增，命中一檔、不累加，等於或超過末檔門檻不加分；不按門店核銷量計分', panel: 'salesBalance' },
  { id: 'GB_P_PLT_03', dimension: ScoreDimension.PLATFORM, name: '新品扶持', description: '商品帶新品標識即得固定加分，無新品標識不加分；新品標識沿用用戶端既有規則，由業務系統統一判定，本頁只配置分值，不另設扶持天數', panel: 'newProduct' },
]

export const GROUP_BUY_PRODUCT_RULES: GroupBuyOrganicRule[] = PRODUCT_SEEDS.map(seed => {
  const rule = standaloneRule(seed)
  if (seed.panel === 'distance') return { ...rule, mode: ScoreMode.DECAY, score: DECAY_DEFAULT_MAX_SCORE, decayCoefficient: DECAY_DEFAULT_COEFFICIENT }
  if (seed.panel === 'salesBalance') return { ...rule, mode: ScoreMode.TIERED }
  if (seed.panel === 'activity') return { ...rule, activityItems: [] }
  return rule
})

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
export function mergeGroupBuyOrganicRules(value: Record<string, unknown> | undefined, target: GroupBuyOrganicTarget = 'store'): GroupBuyOrganicRule[] {
  const saved = Array.isArray((value as { rules?: unknown } | undefined)?.rules)
    ? ((value as { rules: unknown[] }).rules)
    : []
  const savedById = new Map<string, Record<string, unknown>>()
  saved.forEach(item => {
    if (item && typeof item === 'object' && typeof (item as { id?: unknown }).id === 'string') {
      savedById.set((item as { id: string }).id, item as Record<string, unknown>)
    }
  })
  const catalog = target === 'product' ? GROUP_BUY_PRODUCT_RULES : GROUP_BUY_ORGANIC_RULES
  return catalog.map(seed => {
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
