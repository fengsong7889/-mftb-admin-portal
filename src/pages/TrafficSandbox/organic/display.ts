/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { AppType, AREA_TO_REGIONS, Region, AlgorithmType, RecommendChannel, ServiceStatus } from '@mftb/contracts/recommendConstants'
import { fetchStores, type StoreItem } from '@/api/store'
import { fetchOrganicScoreConfig } from '@/api/organicScore'
import { fetchAdAlgorithms, type AdAlgorithm } from '@/api/adPromotion'
import { getSessionType } from '@/api/merchantAuth'
import {
  DEFAULT_ORGANIC_SCORE_RULES, normalizeOrganicRuleId, isOrganicRuleVisible, ScoreDimension, ScoreMode,
  TIME_PERIOD_KEYS, TIME_PERIOD_LABELS, type OrganicScoreRule,
} from '../../Recommend/organicTrafficConfig'
import { GROUP_BUY_ORGANIC_RULES, mergeGroupBuyOrganicRules } from '../../Recommend/GroupBuyOrganicScoreConfig/catalog'
import { POINTS, SCENES } from './fixtures'
import type { BoardQuery, Coordinate, Dimension, MerchantScoreSnapshot, MerchantScoreStore, RuleInput, RuleResult } from './types'

export const DEFAULT_QUERY: BoardQuery = { brand: AppType.SHANFENG, point: 'A', scene: 'normal', keyword: '', merchantId: '', regions: [], eligibility: 'all', scoreBand: '', page: 1, size: 20 }
export const scoreText = (value: number | null | undefined): string => value == null ? '—' : value.toFixed(2)
export const rankText = (value: number | null | undefined, population?: number): string => value == null ? '—' : population == null ? `${value}` : `${value} / ${population}`
export const brandLabel = (brand: AppType): string => brand === AppType.MFOOD ? 'mFood' : '閃蜂'

export function expandRegions(values: (string | number)[]): Region[] {
  return [...new Set(values.flatMap(v => AREA_TO_REGIONS[String(v)] ?? [Number(v) as Region]).filter(v => Number.isInteger(v) && v >= 1 && v <= 11))]
}
export function readBoardQuery(params: URLSearchParams): BoardQuery {
  const eligibility = params.get('status')
  const scene = SCENES.find(s => s.value === params.get('scene'))?.value ?? 'normal'
  const page = Number(params.get('page') || 1)
  const size = Number(params.get('size') || 20)
  return { ...DEFAULT_QUERY, brand: params.get('brand') === String(AppType.MFOOD) ? AppType.MFOOD : AppType.SHANFENG,
    point: params.get('point') === 'B' ? 'B' : 'A', scene,
    keyword: (params.get('keyword') ?? '').slice(0, 100), merchantId: params.get('merchant') ?? '',
    regions: expandRegions((params.get('regions') ?? '').split(',').filter(Boolean)),
    eligibility: eligibility === 'ranked' || eligibility === 'bottom' || eligibility === 'filtered' || eligibility === 'pending' ? eligibility : 'all',
    scoreBand: params.get('band') ?? '',
    page: Number.isInteger(page) && page > 0 ? Math.min(page, 120) : 1, size: [10, 20, 50, 100].includes(size) ? size : 20 }
}
export function coordinateError(lat: number | null, lng: number | null): string | null {
  if (lat == null || lng == null) return '請完整填寫經度與緯度'
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return '經緯度必須為有效數字'
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return '緯度須為 -90～90，經度須為 -180～180'
  return null
}
export function matchSamplePoint(coordinate: Coordinate): 'A' | 'B' | null {
  // 仅精确匹配预设，不把附近手填点吸附成已计算位置。
  return Object.values(POINTS).find(p => Math.abs(p.lat - coordinate.lat) < 1e-8 && Math.abs(p.lng - coordinate.lng) < 1e-8)?.id ?? null
}
export function rankChange(a: number | null, b: number | null): string {
  if (a == null && b == null) return '不可比較'
  if (a == null) return '新進入'
  if (b == null) return '退出'
  return a === b ? '持平' : a > b ? `提升 ${a - b} 名` : `下降 ${b - a} 名`
}

export const VIRTUAL_SCORE_NOTICE = '門店、集團、商圈及業務資料來自真實接口；分數為虛擬展示，排名按虛擬分數排列，不代表實際推薦結果。'
const SCORE_DIMENSIONS: { value: ScoreDimension; key: Dimension }[] = [
  { value: ScoreDimension.COMMERCIAL, key: 'commercial' },
  { value: ScoreDimension.STORE, key: 'store' },
  { value: ScoreDimension.PLATFORM, key: 'platform' },
]

/** 稳定的展示分数：不使用随机数，不接受金额或业务指标，不回写生产评分。 */
export function virtualRuleScore(storeCode: string, brand: string, channel: number, ruleCode: string): number {
  let hash = 2166136261
  const key = `${brand}:${channel}:${storeCode}:${ruleCode}`
  for (let index = 0; index < key.length; index += 1) hash = Math.imul(hash ^ key.charCodeAt(index), 16777619)
  return (100 + (hash >>> 0) % 4901) / 100
}

/** 全量读取当前会话可见门店：分批取数，失败或不完整时不返回样例榜单。 */
export async function loadRealScoreStores(brand: string, channel: number, isActive: () => boolean = () => true): Promise<StoreItem[]> {
  const stores = new Map<number, StoreItem>()
  for (let page = 1; page <= 100; page += 1) {
    if (!isActive()) throw new Error('Cancelled store request')
    const result = await fetchStores({ page, size: 200, brand, bizType: channel === 2 ? 'groupBuy' : 'delivery' })
    if (!isActive()) throw new Error('Cancelled store request')
    if (!result || !Array.isArray(result.records) || !Number.isInteger(result.total) || result.total < 0 || result.total > 20000) {
      throw new Error('Invalid store response')
    }
    for (const store of result.records) {
      if (!Number.isInteger(store.id) || store.id <= 0 || !store.storeCode || !store.storeName || stores.has(store.id)) {
        throw new Error('Invalid or overlapping store page')
      }
      stores.set(store.id, store)
    }
    if (stores.size >= result.total) {
      return [...stores.values()].filter(store => (store.brand ?? '').split(',').map(value => value.trim()).includes(brand))
    }
    if (result.records.length === 0) throw new Error('Incomplete store response')
  }
  throw new Error('Incomplete store response')
}

/** 只解析团购门店协议，商品算法不能套入门店排名。 */
function groupBuyScoring(algo: AdAlgorithm): Record<string, unknown> | null {
  if (typeof algo.params !== 'string' || algo.params.length > 262144) return null
  try {
    const parsed: unknown = JSON.parse(algo.params)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
    const params = parsed as Record<string, unknown>
    if (params.schemaVersion !== 1 || params.targetType !== 1 || !Array.isArray(params.applicableBusinessTypes)
      || params.applicableBusinessTypes.length !== 1 || params.applicableBusinessTypes[0] !== 2
      || !params.scoring || typeof params.scoring !== 'object' || Array.isArray(params.scoring)) return null
    return params.scoring as Record<string, unknown>
  } catch { return null }
}

export function merchantScoreChannel(algo?: AdAlgorithm): number {
  return algo && (groupBuyScoring(algo) || algo.channel === RecommendChannel.GROUP_BUY) ? 2 : 1
}

/** 将外卖全局计分配置转换为展示目录；非法或重复项不进入榜单。 */
export function normalizeOrganicScoreConfig(config: { rules: Array<{
  ruleCode: string; name: string; dimension: number; mode: number; status: number; description?: string; builtin?: number
}> }): OrganicScoreRule[] {
  const seen = new Set<string>()
  const rules = config.rules.flatMap<OrganicScoreRule>(rule => {
    const id = normalizeOrganicRuleId(rule?.ruleCode)
    if (!id || seen.has(id) || typeof rule.name !== 'string' || !rule.name.trim()
      || !SCORE_DIMENSIONS.some(dimension => dimension.value === rule.dimension)
      || typeof rule.mode !== 'number' || !Object.values(ScoreMode).includes(rule.mode)
      || ![ServiceStatus.ENABLED, ServiceStatus.DISABLED].includes(rule.status)) return []
    seen.add(id)
    return [{ id, name: rule.name, dimension: rule.dimension as ScoreDimension,
      mode: rule.mode as ScoreMode, status: rule.status as ServiceStatus,
      description: rule.description ?? '', score: 0, builtin: rule.builtin === 1 }]
  })
  return rules
}

interface MerchantScoreQuery { brand?: string; channel: number; storeCode?: string; algorithm?: AdAlgorithm; enabled?: boolean }

async function loadScoreCatalog(query: MerchantScoreQuery, sessionType: string): Promise<OrganicScoreRule[]> {
  if (query.channel === 2) {
    if (query.algorithm) {
      const scoring = groupBuyScoring(query.algorithm)
      if (!scoring) throw new Error('Invalid group-buy configuration')
      return mergeGroupBuyOrganicRules(scoring)
    }
    const result = await fetchAdAlgorithms({ page: 1, size: 200, algoType: AlgorithmType.ORGANIC_TRAFFIC,
      brand: query.brand, businessType: 2, targetType: 1, status: ServiceStatus.ENABLED,
      storeCode: query.storeCode, usage: 'sales' })
    if (!Array.isArray(result?.records) || result.total > result.records.length) throw new Error('Incomplete configuration')
    const candidates = result.records.filter(algo => algo.algoType === AlgorithmType.ORGANIC_TRAFFIC
      && algo.brand === query.brand && algo.status === ServiceStatus.ENABLED)
      .map(groupBuyScoring).filter((value): value is Record<string, unknown> => value !== null)
    if (candidates.length !== 1) throw new Error('Ambiguous configuration')
    return mergeGroupBuyOrganicRules(candidates[0])
  }
  // 商家会话不调用未开放的全局配置，不借用平台令牌或放宽白名单。
  if (sessionType === 'merchant') throw new Error('Configuration unavailable to merchant sessions')
  const config = await fetchOrganicScoreConfig()
  if (!Array.isArray(config?.rules) || config.rules.length === 0) throw new Error('Unavailable configuration')
  const rules = normalizeOrganicScoreConfig(config)
  if (rules.length === 0) throw new Error('Unavailable configuration')
  return rules
}

const STORE_BUSINESS_STATE = { OPEN: 1, RESTING: 2 } as const
function realRuleInputs(store: StoreItem, ruleCode: string): RuleInput[] {
  if (ruleCode === 'STB_02' || ruleCode === 'GB_STB_04') return [{ label: '營業狀態',
    value: store.businessStatus === STORE_BUSINESS_STATE.OPEN ? '營業中' : store.businessStatus === STORE_BUSINESS_STATE.RESTING ? '休息中' : null }]
  if (ruleCode === 'STB_01') {
    const key = store.mainPeriod == null ? undefined : TIME_PERIOD_KEYS[store.mainPeriod - 1]
    return [{ label: '門店主營時段', value: key ? TIME_PERIOD_LABELS[key] : null }]
  }
  return []
}

/** 所有非分数字段均来自门店或配置；缺失业务指标不补成 0、假活动或默认命中。 */
export function createMerchantScoreSnapshot(stores: StoreItem[], catalog: OrganicScoreRule[], brand: string,
  channel: number, observedAt = new Date().toLocaleString('zh-CN', { hour12: false })): MerchantScoreSnapshot {
  const appType = brand === 'mFood' ? AppType.MFOOD : brand === 'flashBee' ? AppType.SHANFENG : undefined
  const currentCatalog = channel === 1 ? catalog.filter(rule => isOrganicRuleVisible(rule.id, appType)) : catalog
  const rows = stores.map<MerchantScoreStore>(store => {
    const rules = currentCatalog.flatMap<RuleResult>(rule => {
      const dimension = SCORE_DIMENSIONS.find(item => item.value === rule.dimension)?.key
      if (!dimension) return []
      const disabled = rule.status === ServiceStatus.DISABLED
      const inputs = realRuleInputs(store, rule.id)
      return [{ ruleCode: rule.id, name: rule.name, dimension, ruleStatus: disabled ? 'disabled' : 'enabled',
        matchStatus: disabled ? 'disabled' : 'missing', reasonCode: 'VIRTUAL_DISPLAY_SCORE',
        reason: '分數為虛擬展示；未提供真實業務指標的項目不推斷匹配結果。',
        metric: inputs[0]?.label ?? '業務指標尚未同步', metricValue: inputs[0]?.value ?? null, unit: null,
        inputs, matchedTier: null, window: '', windowStart: null, windowEnd: null, sampleSize: null,
        rawScore: disabled ? 0 : virtualRuleScore(store.storeCode, brand, channel, rule.id), effectiveMax: null,
        sourceRefs: [`門店主資料 ${store.storeCode}`], observedAt, expression: '虛擬展示分數，並非業務指標計算結果' }]
    })
    const dimensions = SCORE_DIMENSIONS.map(item => ({ dimension: item.key,
      rawScore: Math.round(rules.filter(rule => rule.dimension === item.key).reduce((sum, rule) => sum + (rule.rawScore ?? 0), 0) * 100) / 100 }))
    return { storeId: store.storeCode, storeCode: store.storeCode, storeName: store.storeName,
      merchantId: store.groupCode || '', merchantName: store.groupName || '',
      regionId: Number.isInteger(store.region) && (store.region ?? 0) >= 1 && (store.region ?? 0) <= 11 ? store.region as Region : null,
      realStore: store, eligibility: 'ranked', eligibilityReason: '虛擬展示排名，不代表實際推薦資格',
      totalScore: Math.round(dimensions.reduce((sum, item) => sum + item.rawScore, 0) * 100) / 100,
      globalRank: null, regionRank: null, rankPopulation: stores.length, regionPopulation: 0, sameScore: false,
      dimensions, rules }
  }).sort((left, right) => (right.totalScore ?? 0) - (left.totalScore ?? 0) || left.storeId.localeCompare(right.storeId))
  const populations = new Map<Region, number>()
  const positions = new Map<Region, number>()
  const scores = new Map<number, number>()
  rows.forEach(row => {
    if (row.regionId != null) populations.set(row.regionId, (populations.get(row.regionId) ?? 0) + 1)
    scores.set(row.totalScore ?? 0, (scores.get(row.totalScore ?? 0) ?? 0) + 1)
  })
  rows.forEach((row, index) => {
    row.globalRank = index + 1
    row.sameScore = (scores.get(row.totalScore ?? 0) ?? 0) > 1
    if (row.regionId != null) {
      const position = (positions.get(row.regionId) ?? 0) + 1
      positions.set(row.regionId, position)
      row.regionRank = position
      row.regionPopulation = populations.get(row.regionId) ?? 0
    }
  })
  return { dataMode: 'real-stores-virtual-score', observedAt, stores: rows }
}

/** 两端共用只读数据链路；切换身份、门店、品牌或算法后立刻隔离旧请求结果。 */
export function useMerchantScoreData(query: MerchantScoreQuery) {
  const { brand, channel, storeCode, algorithm, enabled = true } = query
  const sessionType = getSessionType()
  const key = `${brand ?? ''}:${channel}:${storeCode ?? ''}:${algorithm?.id ?? ''}:${algorithm?.params ?? ''}:${sessionType}:${enabled}`
  const [revision, setRevision] = useState(0)
  const [state, setState] = useState<{ key: string; loading: boolean; failed: boolean; configAvailable: boolean;
    catalog: OrganicScoreRule[]; snapshot: MerchantScoreSnapshot }>({ key: '', loading: true, failed: false,
    configAvailable: false, catalog: [], snapshot: { dataMode: 'real-stores-virtual-score', observedAt: '', stores: [] } })
  const fallback = channel === 2 ? GROUP_BUY_ORGANIC_RULES : DEFAULT_ORGANIC_SCORE_RULES
  useEffect(() => {
    let active = true
    setState({ key, loading: true, failed: false, configAvailable: false, catalog: fallback,
      snapshot: { dataMode: 'real-stores-virtual-score', observedAt: '', stores: [] } })
    if (!enabled || !brand) {
      setState({ key, loading: false, failed: false, configAvailable: false, catalog: fallback,
        snapshot: { dataMode: 'real-stores-virtual-score', observedAt: '', stores: [] } })
      return () => { active = false }
    }
    const catalogRequest = loadScoreCatalog({ brand, channel, storeCode, algorithm }, sessionType)
      .then(catalog => ({ catalog, available: true })).catch(() => ({ catalog: fallback, available: false }))
    Promise.all([loadRealScoreStores(brand, channel, () => active), catalogRequest]).then(([stores, config]) => {
      if (active) setState({ key, loading: false, failed: false, configAvailable: config.available,
        catalog: config.catalog, snapshot: createMerchantScoreSnapshot(stores, config.catalog, brand, channel) })
    }).catch(() => {
      if (active) setState({ key, loading: false, failed: true, configAvailable: false, catalog: fallback,
        snapshot: { dataMode: 'real-stores-virtual-score', observedAt: '', stores: [] } })
    })
    return () => { active = false }
  }, [brand, channel, storeCode, algorithm, sessionType, enabled, key, revision, fallback])
  const retry = useCallback(() => setRevision(value => value + 1), [])
  const emptySnapshot = useMemo<MerchantScoreSnapshot>(() => ({ dataMode: 'real-stores-virtual-score', observedAt: '', stores: [] }), [])
  return { ...state, catalog: state.key === key ? state.catalog : fallback,
    snapshot: state.key === key ? state.snapshot : emptySnapshot, loading: state.key !== key || state.loading,
    failed: state.key === key && state.failed, configAvailable: state.key === key && state.configAvailable, retry }
}

/** 只比较本标签页已展示过的名次，不把未提供的历史榜单编成上升或下降。 */
export function useMerchantRankTrend(scope: string, rank?: number | null): number | null {
  const [trend, setTrend] = useState<{ scope: string; rank: number | null; delta: number | null }>({
    scope: '', rank: null, delta: null,
  })
  useEffect(() => {
    if (!scope || rank == null || !Number.isInteger(rank) || rank < 1) {
      setTrend({ scope, rank: rank ?? null, delta: null })
      return
    }
    let previousRank = rank
    const key = `merchant:display-rank:${scope}`
    try {
      const raw: unknown = JSON.parse(window.sessionStorage.getItem(key) ?? 'null')
      if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
        const saved = raw as { rank?: unknown; previousRank?: unknown }
        const validRank = typeof saved.rank === 'number' && Number.isInteger(saved.rank) && saved.rank > 0
        const validPrevious = typeof saved.previousRank === 'number' && Number.isInteger(saved.previousRank) && saved.previousRank > 0
        if (validRank) previousRank = saved.rank !== rank ? saved.rank as number
          : validPrevious ? saved.previousRank as number : rank
      }
      // 首页与详情复用同一份变化记录；同名次的重复挂载不覆盖上次变化。
      window.sessionStorage.setItem(key, JSON.stringify({ rank, previousRank }))
    } catch {
      // 存储不可用时保留当前名次，趋势按持平显示，不影响页面浏览。
    }
    setTrend({ scope, rank, delta: previousRank - rank })
  }, [scope, rank])
  return trend.scope === scope && trend.rank === rank ? trend.delta : null
}

export function merchantRankTrendText(delta: number | null): string {
  if (delta == null) return ''
  return delta > 0 ? `上升 ${delta}` : delta < 0 ? `下降 ${Math.abs(delta)}` : '持平'
}
