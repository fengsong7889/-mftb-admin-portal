/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { useEffect, useState } from 'react'
import { REGION_LABEL_KEY, RecommendChannel, ServiceStatus } from '@mftb/contracts/recommendConstants'
import { CONTENT_TYPE_CODE } from '@mftb/contracts/waterfallTypes'
import {
  fetchGroupBuyScorePage, GROUP_BUY_SCORE_BRANDS, type GroupBuyScoreAlgorithm, type GroupBuyScoreBrand,
  type GroupBuyScoreObject, type GroupBuyScoreStoreRef, type GroupBuyScoreWaterfall,
} from '@/api/groupBuyMerchantScore'
import { GROUP_BUY_ORGANIC_RULES, GROUP_BUY_PRODUCT_RULES, type GroupBuyOrganicTarget } from '../../Recommend/GroupBuyOrganicScoreConfig/catalog'
import { ScoreDimension } from '../../Recommend/organicTrafficConfig'
import { virtualRuleScore } from './display'

export const GROUP_BUY_SCORE_NOTICE = '門店、商品、所屬集團、品牌、商圈及綁定資料來自真實接口。分數和排名僅供虛擬展示，不代表實際推薦結果。'
export const scoreBrandName = (brand: GroupBuyScoreBrand) => brand === 'mFood' ? 'mFood' : '閃蜂'
export const scoreWaterfallName = (row: GroupBuyScoreWaterfall) => `${row.name}（${row.code}）${row.status === ServiceStatus.DISABLED ? '（停用）' : ''}`
export const scoreDimensions = [ScoreDimension.COMMERCIAL, ScoreDimension.STORE, ScoreDimension.PLATFORM] as const
export const dimensionName = (dimension: ScoreDimension, target: GroupBuyOrganicTarget) =>
  dimension === ScoreDimension.COMMERCIAL ? '商業維度' : dimension === ScoreDimension.PLATFORM ? '平台維度' : target === 'product' ? '商品維度' : '店鋪維度'
export const storeRegionKey = (store: GroupBuyScoreStoreRef) =>
  store.districtId != null && store.districtName ? `district:${store.districtId}` : store.region != null && REGION_LABEL_KEY[store.region] ? `region:${store.region}` : ''
export const storeRegionName = (store: GroupBuyScoreStoreRef, translate: (key: string) => string) =>
  store.districtName || (store.region == null || !REGION_LABEL_KEY[store.region] ? '' : translate(REGION_LABEL_KEY[store.region]))
export const groupText = (store: GroupBuyScoreStoreRef) => [store.groupCode, store.groupName].filter(Boolean).join('／')
export const storeText = (store: GroupBuyScoreStoreRef) => `${store.code}／${store.name}`
export const uniqueText = (values: string[]) => [...new Set(values.filter(Boolean))].join('、')

export function groupBuyScoreRules(target: GroupBuyOrganicTarget, algorithm?: GroupBuyScoreAlgorithm) {
  const catalog = target === 'product' ? GROUP_BUY_PRODUCT_RULES : GROUP_BUY_ORGANIC_RULES
  const saved = new Map(algorithm?.rules.map(rule => [rule.id, rule]))
  return catalog.map(rule => {
    const stored = saved.get(rule.id)
    return { ...rule, savedStatus: algorithm?.revision != null && stored?.name === rule.name ? stored.status : null }
  })
}

export interface RankedGroupBuyObject extends GroupBuyScoreObject {
  rank: number | null
  total: number | null
  dimensions: Partial<Record<ScoreDimension, number>>
  ruleScores: Record<string, number>
}

export function rankGroupBuyObjects(objects: GroupBuyScoreObject[], algorithm: GroupBuyScoreAlgorithm, target: GroupBuyOrganicTarget): RankedGroupBuyObject[] {
  const rules = groupBuyScoreRules(target, algorithm).filter(rule => rule.savedStatus === ServiceStatus.ENABLED)
  const rows = objects.map<RankedGroupBuyObject>(object => {
    const ruleScores: Record<string, number> = {}
    const dimensions: Partial<Record<ScoreDimension, number>> = {}
    let total = 0
    for (const rule of rules) {
      // 隔离品牌、算法、版本和对象维度；业务指标不参与虚拟分。
      const score = virtualRuleScore(object.code, algorithm.brand, RecommendChannel.GROUP_BUY, `${target}:${algorithm.code}:${algorithm.revision}:${rule.id}`)
      ruleScores[rule.id] = score
      dimensions[rule.dimension] = Math.round(((dimensions[rule.dimension] ?? 0) + score) * 100) / 100
      total += score
    }
    return { ...object, rank: null, total: rules.length ? Math.round(total * 100) / 100 : null, dimensions, ruleScores }
  }).sort((a, b) => (b.total ?? -1) - (a.total ?? -1) || a.code.localeCompare(b.code))
  return rows.map((row, index) => row.total == null ? row : { ...row, rank: index + 1 })
}

const SOURCE_PAGE_SIZE = 200
const SOURCE_MAX_PAGES = 100
export async function loadCompleteScorePages<T extends { code: string }>(
  load: (page: number, size: number) => Promise<{ records: T[]; total: number }>, signal: AbortSignal,
): Promise<T[]> {
  const rows = new Map<string, T>()
  let total: number | undefined
  for (let page = 1; page <= SOURCE_MAX_PAGES; page += 1) {
    if (signal.aborted) throw new Error('Cancelled score request')
    const result = await load(page, SOURCE_PAGE_SIZE)
    if (signal.aborted) throw new Error('Cancelled score request')
    if (!Array.isArray(result?.records) || !Number.isSafeInteger(result.total) || result.total < 0
      || result.total > SOURCE_MAX_PAGES * SOURCE_PAGE_SIZE || (total != null && result.total !== total)) throw new Error('Invalid score page')
    total = result.total
    for (const row of result.records) {
      if (!row?.code || rows.has(row.code)) throw new Error('Invalid or overlapping score page')
      rows.set(row.code, row)
    }
    if (rows.size === total) return [...rows.values()]
    if (rows.size > total || !result.records.length) throw new Error('Incomplete score pages')
  }
  throw new Error('Incomplete score pages')
}

interface SourceState<T> { key: string; rows: T[]; failed: boolean }
function useScoreSource<T>(key: string, load: (signal: AbortSignal) => Promise<T[]>) {
  const [state, setState] = useState<SourceState<T>>({ key: '', rows: [], failed: false })
  useEffect(() => {
    if (!key) return
    const controller = new AbortController()
    void load(controller.signal).then(rows => {
      if (!controller.signal.aborted) setState({ key, rows, failed: false })
    }).catch(() => {
      if (!controller.signal.aborted) setState({ key, rows: [], failed: true })
    })
    return () => controller.abort()
    // key 包含目标、品牌（若有）和重试版本；不因渲染时构造函数而重复加载。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return { rows: key && state.key === key ? state.rows : undefined, failed: !!key && state.key === key && state.failed, loading: !!key && state.key !== key }
}

export function useGroupBuyScoreSources(target: GroupBuyOrganicTarget, active: boolean, generation: number) {
  const targetType = CONTENT_TYPE_CODE[target]
  const key = active ? `${targetType}:${generation}` : ''
  const algorithms = useScoreSource(key, async signal => (await Promise.all(GROUP_BUY_SCORE_BRANDS.map(currentBrand =>
    loadCompleteScorePages((page, size) => fetchGroupBuyScorePage('algorithms', { brand: currentBrand, targetType, page, size }, signal), signal),
  ))).flat())
  const waterfalls = useScoreSource(key, async signal => (await Promise.all(GROUP_BUY_SCORE_BRANDS.map(currentBrand =>
    loadCompleteScorePages((page, size) => fetchGroupBuyScorePage('waterfalls', { brand: currentBrand, targetType, page, size }, signal), signal),
  ))).flat())
  return { algorithms, waterfalls }
}

export function useGroupBuyScoreObjects(target: GroupBuyOrganicTarget, active: boolean, generation: number, brand?: GroupBuyScoreBrand) {
  const targetType = CONTENT_TYPE_CODE[target]
  return useScoreSource(active && brand ? `${targetType}:${generation}:${brand}` : '', signal => {
    if (!brand) return Promise.resolve([])
    return loadCompleteScorePages((page, size) => fetchGroupBuyScorePage('objects', { brand, targetType, page, size }, signal), signal)
  })
}
