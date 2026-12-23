/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import type { WaterfallBusinessType } from '@mftb/contracts/waterfallTypes'
import type { InsightAlgorithm, InsightConfig, InsightRun, InsightScoreRule } from '@mftb/contracts/waterfallInsight'
import request, { SILENT_HEADER } from './request'
import type { AdAlgorithm, WaterfallStrategy } from './adPromotion'
import type { OrganicRuleVO } from './organicScore'

const silent = { headers: { [SILENT_HEADER]: '1' } }
const objectOf = (value: unknown): Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
const jsonOf = (value: unknown): unknown => {
  if (typeof value !== 'string') return value
  if (value.length > 262144) throw new Error('INSIGHT_INVALID_RESPONSE')
  try { return JSON.parse(value) as unknown } catch { throw new Error('INSIGHT_INVALID_RESPONSE') }
}
/** 指纹用于失效提示，不充当发布版本或安全签名。 */
export function waterfallContentHash(value: unknown): string {
  const sort = (item: unknown): unknown => Array.isArray(item) ? item.map(sort) : item !== null && typeof item === 'object'
    ? Object.fromEntries(Object.entries(objectOf(item)).sort(([a], [b]) => a.localeCompare(b)).map(([key, val]) => [key, sort(val)])) : item
  let hash = 2166136261
  for (const character of JSON.stringify(sort(value)) ?? '') hash = Math.imul(hash ^ character.charCodeAt(0), 16777619)
  return `fnv1a-${(hash >>> 0).toString(16).padStart(8, '0')}`
}
export function normalizeWaterfallConfig(raw: WaterfallStrategy): InsightConfig {
  if (!Number.isInteger(raw.id) || (raw.id ?? 0) < 1 || !raw.strategyName || ![1, 2].includes(raw.businessType ?? -1)
    || ![1, 2].includes(raw.contentType ?? -1) || ![1, 2].includes(raw.status ?? -1)) throw new Error('INSIGHT_INVALID_CONFIG')
  const business = raw.businessType === 2 ? 'groupBuy' : 'delivery'
  const channel = raw.bizChannel === 'food' || raw.bizChannel === 'supermarket' || raw.bizChannel === 'groupBuy' ? raw.bizChannel : null
  const mode = raw.displayCategoryMode == null ? business === 'groupBuy' ? 'category' : 'algorithm' : raw.displayCategoryMode
  if (!['algorithm', 'category', 'custom'].includes(mode)) throw new Error('INSIGHT_INVALID_CONFIG')
  const result: InsightConfig = { key: `server_${raw.id}`, serverId: raw.id!, source: 'server', code: raw.strategyCode ?? null, name: raw.strategyName,
    business, brand: raw.brand ?? '', channel, content: raw.contentType === 2 ? 'product' : 'store', displayMode: mode as InsightConfig['displayMode'], layoutColumns: raw.layoutColumns === 2 ? 2 : 1,
    status: raw.status!, filterDislike: raw.filterDislike === 1, naturalAlgorithmCode: raw.naturalAlgoId ?? null,
    slots: (raw.slots ?? []).map(slot => ({ position: slot.slotPosition, algorithmCode: slot.algoId, status: slot.status ?? 1 })),
    fixedSlots: (raw.fixedSlots ?? []).map(slot => ({ position: slot.slotPosition, itemId: slot.itemId, itemName: slot.itemName, status: slot.status ?? 1 })), categoryIds: raw.fallbackCategoryIds ?? [],
    sortMode: ['score', 'sales', 'distance', 'random'].includes(raw.sortMode ?? '') ? raw.sortMode as InsightConfig['sortMode'] : null,
    binding: null, updatedAt: raw.updatedAt ?? null, updatedBy: raw.updatedBy ?? null, contentHash: '' }
  if (result.slots.some(slot => !Number.isInteger(slot.position) || slot.position < 1 || slot.position > 500 || !slot.algorithmCode)
    || new Set(result.slots.map(slot => slot.position)).size !== result.slots.length) throw new Error('INSIGHT_INVALID_CONFIG')
  result.contentHash = waterfallContentHash(result)
  return result
}
export async function fetchInsightConfigs(business: WaterfallBusinessType, signal?: AbortSignal): Promise<InsightConfig[]> {
  const map = new Map<number, InsightConfig>()
  for (let page = 1; page <= 100; page++) {
    const result = await request.get<unknown, { records: WaterfallStrategy[]; total: number }>('/ad/waterfall', { ...silent, signal, params: { businessType: business === 'delivery' ? 1 : 2, status: 1, page, size: 100 } })
    if (!Array.isArray(result?.records) || !Number.isInteger(result.total) || result.total < 0 || result.total > 10000) throw new Error('INSIGHT_INVALID_RESPONSE')
    for (const raw of result.records) {
      const config = normalizeWaterfallConfig(raw)
      if (config.business !== business || config.status !== 1 || map.has(config.serverId!)) throw new Error('INSIGHT_INVALID_RESPONSE')
      map.set(config.serverId!, config)
    }
    if (map.size === result.total) return [...map.values()]
    if (!result.records.length || map.size > result.total) throw new Error('INSIGHT_INCOMPLETE_CONFIGS')
  }
  throw new Error('INSIGHT_INCOMPLETE_CONFIGS')
}
export async function fetchInsightConfig(id: number, signal?: AbortSignal): Promise<InsightConfig> {
  return normalizeWaterfallConfig(await request.get<unknown, WaterfallStrategy>(`/ad/waterfall/${id}`, { ...silent, signal }))
}
export function normalizeInsightAlgorithm(raw: AdAlgorithm): InsightAlgorithm {
  if (!raw.algoCode || !raw.algoName || !Number.isInteger(raw.algoType) || ![1, 2].includes(raw.status ?? -1)) throw new Error('INSIGHT_INVALID_ALGORITHM')
  const params = objectOf(jsonOf(raw.params ?? '{}'))
  const businesses = params.applicableBusinessTypes
  const business: WaterfallBusinessType | null = Array.isArray(businesses) && businesses.length === 1
    ? businesses[0] === 2 ? 'groupBuy' : businesses[0] === 1 ? 'delivery' : null : raw.channel === 4 ? 'groupBuy' : null
  const scoring = objectOf(params.scoring)
  const rules: InsightScoreRule[] = Array.isArray(scoring.rules) ? scoring.rules.map(item => {
    const row = objectOf(item)
    if (typeof row.id !== 'string' || typeof row.name !== 'string' || !finite(row.dimension) || !finite(row.mode) || ![1, 2].includes(Number(row.status))) throw new Error('INSIGHT_INVALID_RULES')
    return { id: row.id, name: row.name, dimension: row.dimension, mode: row.mode, status: row.status as number, score: finite(row.score) ? row.score : null, params: row }
  }) : []
  return { code: raw.algoCode, name: raw.algoName, type: raw.algoType, brand: raw.brand ?? '', business, content: params.targetType === 2 ? 'product' : 'store',
    status: raw.status!, params, rules, revision: finite(params.revision) ? params.revision : null, updatedAt: raw.updatedAt ?? null, contentHash: waterfallContentHash({ ...raw, params }) }
}
export async function fetchInsightAlgorithm(code: string, signal?: AbortSignal): Promise<InsightAlgorithm> {
  return normalizeInsightAlgorithm(await request.get<unknown, AdAlgorithm>(`/ad/algorithms/by-code/${encodeURIComponent(code)}`, { ...silent, signal }))
}
export async function fetchInsightNaturalRules(signal?: AbortSignal): Promise<InsightScoreRule[]> {
  const result = await request.get<unknown, { rules: OrganicRuleVO[] }>('/organic-score', { ...silent, signal })
  if (!Array.isArray(result?.rules) || !result.rules.length) throw new Error('INSIGHT_RULES_UNAVAILABLE')
  return result.rules.map(raw => {
    if (!raw.ruleCode || !raw.name || !finite(raw.dimension) || !finite(raw.mode) || ![1, 2].includes(raw.status)) throw new Error('INSIGHT_INVALID_RULES')
    const params = { ...raw } as Record<string, unknown>
    for (const key of ['tiers', 'conditionItems', 'multiplierTiers', 'activityItems', 'freeShippingConfig', 'memberBonusConfig', 'trafficBalanceConfig', 'storeLabelConfig', 'timePeriodConfig', 'decayPeriodConfig', 'priceLevelConfig', 'popularSkinConfig', 'regionConfigs', 'blockedMerchants']) if (params[key] != null) params[key] = jsonOf(params[key])
    return { id: raw.ruleCode, name: raw.name, dimension: raw.dimension, mode: raw.mode, status: raw.status, score: finite(raw.score) ? raw.score : null, params }
  })
}
/** 后续真实诊断适配；不以接口失败自动回落 Mock。 */
export async function createRealInsightRun(input: { businessType: number; configId: number; latitude: number; longitude: number; coordinateSystem: 'WGS84'; limit: number; clientRequestId: string }, signal?: AbortSignal): Promise<InsightRun> {
  return request.post<unknown, InsightRun>('/ad/waterfall-insights/runs', input, { ...silent, signal })
}
export async function fetchRealInsightRun(id: string, signal?: AbortSignal): Promise<InsightRun> {
  return request.get<unknown, InsightRun>(`/ad/waterfall-insights/runs/${encodeURIComponent(id)}`, { ...silent, signal })
}
export async function fetchRealInsightBatch(id: string, cursor: string, clientRequestId: string, signal?: AbortSignal): Promise<InsightRun> {
  return request.post<unknown, InsightRun>(`/ad/waterfall-insights/runs/${encodeURIComponent(id)}/batches`, { cursor, clientRequestId }, { ...silent, signal })
}
