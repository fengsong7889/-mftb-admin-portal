/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { describe, expect, it } from 'vitest'
import { AlgorithmType } from '@mftb/contracts/recommendConstants'
import type { InsightAlgorithm, InsightConfig, InsightCreateInput, InsightPoint } from '@mftb/contracts/waterfallInsight'
import { createInsightRun, executeInsightBatch } from './mockEngine'
import { createMockDataset, INSIGHT_SAMPLE_POINTS } from './mockDataset'
import { distanceKm, entitlementState, insightHash, seededShuffle } from './insightMath'
import { scoreNatural } from './scoreRules'

const now = '2026-01-20T04:00:00.000Z'
const point: InsightPoint = { ...INSIGHT_SAMPLE_POINTS[0] }
const config: InsightConfig = { key: 'server_1', serverId: 1, source: 'server', name: '已保存策略', code: 'WF-1', business: 'delivery', brand: 'flashBee', channel: 'food', content: 'store',
  displayMode: 'algorithm', layoutColumns: 1, status: 1, filterDislike: false, naturalAlgorithmCode: 'N1', slots: [1, 2, 3].map(position => ({ position, algorithmCode: 'S1', status: 1 })), fixedSlots: [], categoryIds: [], sortMode: null, binding: null, updatedAt: now, updatedBy: 'operator', contentHash: 'config-v1' }
const star: InsightAlgorithm = { code: 'S1', name: '無敵星星', type: AlgorithmType.INVINCIBLE_STAR, brand: 'flashBee', business: 'delivery', content: 'store', status: 1, params: { merchantExposureStrategy: 'random' }, rules: [], revision: 1, updatedAt: now, contentHash: 'star-v1' }
const natural: InsightAlgorithm = { ...star, code: 'N1', name: '自然流量', type: AlgorithmType.ORGANIC_TRAFFIC, params: {}, rules: [
  { id: 'STB_06', name: '自動接單', dimension: 2, mode: 1, status: 1, score: 50, params: {} },
  { id: 'PLT_01', name: '距離衰減', dimension: 4, mode: 2, status: 1, score: 100, params: { decayCoefficient: 5, decayPeriodConfig: { items: [{ periodValue: 'lunch', periodName: '午餐', score: 100 }] } } },
] }
function input(overrides: Partial<InsightCreateInput> = {}): InsightCreateInput {
  const cfg = overrides.config ?? structuredClone(config)
  const algorithms = overrides.algorithms ?? structuredClone([star, natural])
  return { config: cfg, algorithms, entities: createMockDataset(cfg, algorithms, now), point, evaluationTime: now, seed: 8, id: 'run-1', dataSource: 'mock', ...overrides }
}

describe('配置與規則驅動的瀑布流', () => {
  it('同一算法池五家合格，無放回抽三家，不生成競價分', () => {
    const run = executeInsightBatch(createInsightRun(input()), 3)
    const batch = run.batches[0]
    const pool = batch.pools.find(item => item.algorithmCode === 'S1')!
    expect(pool.eligibleCount).toBe(5)
    expect(pool.selectedEntityIds).toHaveLength(3)
    expect(new Set(batch.slots.map(slot => slot.candidate?.merchantId)).size).toBe(3)
    expect(batch.slots.map(slot => slot.source)).toEqual(['star', 'star', 'star'])
    expect(batch.slots.every(slot => slot.candidate?.score === null)).toBe(true)
    expect(pool.selectionProbability).toBe(0.6)
    expect(pool.orderedEntityIds).toHaveLength(5)
  })
  it('氹仔只有一家星星，另兩個位置按已保存自然規則补位', () => {
    const run = executeInsightBatch(createInsightRun(input({ point: { ...INSIGHT_SAMPLE_POINTS[1] } })), 3)
    expect(run.batches[0].slots.map(slot => slot.source)).toEqual(['star', 'fallback', 'fallback'])
    expect(run.batches[0].slots.slice(1).every(slot => slot.actualAlgorithmCode === 'N1')).toBe(true)
  })
  it('無自然兜底時保留空位，不複製唯一商家', () => {
    const cfg = { ...structuredClone(config), naturalAlgorithmCode: null }
    const run = executeInsightBatch(createInsightRun(input({ config: cfg, point: { ...INSIGHT_SAMPLE_POINTS[1] }, algorithms: [star] })), 3)
    expect(run.batches[0].slots.map(slot => slot.source)).toEqual(['star', 'empty', 'empty'])
    expect(run.batches[0].slots.slice(1).every(slot => slot.displayPosition === null)).toBe(true)
  })
  it('固定種子與快照可重現，不修改輸入、權益或舊批次', () => {
    const context = input()
    const before = JSON.stringify(context)
    const base = createInsightRun(context)
    const first = executeInsightBatch(base, 3)
    const again = executeInsightBatch(base, 3)
    expect(first.batches).toEqual(again.batches)
    expect(base.batches).toEqual([])
    expect(JSON.stringify(context)).toBe(before)
    expect(first.entities).toEqual(context.entities)
    expect(new Set(Array.from({ length: 12 }, (_, seed) => executeInsightBatch(createInsightRun(input({ seed })), 3).batches[0].pools[0].orderedEntityIds.join('|'))).size).toBeGreaterThan(1)
  })
  it('下一批繼承門店歷史，不提前為後頁保留商家', () => {
    const first = executeInsightBatch(createInsightRun(input()), 3)
    const old = JSON.stringify(first)
    const second = executeInsightBatch(first, 3)
    const all = second.batches.flatMap(batch => batch.slots).flatMap(slot => slot.candidate ? [slot.candidate.merchantId] : [])
    expect(new Set(all).size).toBe(all.length)
    expect(second.batches[1].startPosition).toBe(4)
    expect(first.batches).toHaveLength(1)
    expect(JSON.stringify(first)).toBe(old)
    expect(first.usedMerchantIds).toHaveLength(3)
  })
  it('未知算法不能被偷換成自然流量，也不能稱為候選耗盡', () => {
    const unknown = { ...star, type: AlgorithmType.GUESS_YOU_LIKE }
    const run = executeInsightBatch(createInsightRun(input({ algorithms: [unknown, natural] })), 3)
    expect(run.status).toBe('partial')
    expect(run.batches[0].slots.every(slot => slot.source === 'empty' && slot.reasonCode === 'ALGORITHM_UNAVAILABLE')).toBe(true)
  })
  it('失效、未開始、退款與位置不符分開記錄', () => {
    const run = executeInsightBatch(createInsightRun(input()), 3)
    const candidates = run.batches[0].pools[0].candidates
    expect(candidates.find(candidate => candidate.entity.id.endsWith('-077'))?.reasonCode).toBe('ENTITLEMENT_INACTIVE')
    expect(candidates.find(candidate => candidate.entity.id.endsWith('-078'))?.reasonCode).toBe('ENTITLEMENT_INACTIVE')
    expect(candidates.find(candidate => candidate.entity.id.endsWith('-079'))?.reasonCode).toBe('ENTITLEMENT_INACTIVE')
    expect(candidates.find(candidate => candidate.entity.id.endsWith('-006'))?.reasonCode).toBe('OUTSIDE_REGION')
    expect(candidates.find(candidate => candidate.entity.id.endsWith('-075'))?.reasonCode).toBe('NOT_PURCHASED')
  })
  it('商品同店去重，輪詢只推進診斷副本', () => {
    const cfg: InsightConfig = { ...structuredClone(config), business: 'groupBuy', channel: 'groupBuy', content: 'product' }
    const algorithms: InsightAlgorithm[] = [{ ...star, business: 'groupBuy', content: 'product', params: { productRules: { exposureStrategy: 'roundRobin' } } }, { ...natural, business: 'groupBuy', content: 'product' }]
    const run = executeInsightBatch(createInsightRun(input({ config: cfg, algorithms })), 3)
    const rows = run.batches[0].slots.filter(slot => slot.candidate)
    expect(new Set(rows.map(slot => slot.candidate?.merchantId)).size).toBe(rows.length)
    expect(run.batches[0].pools[0].mode).toBe('roundRobin')
    expect(run.rotationQueues.S1).toBeDefined()
    expect(algorithms[0].params).toEqual({ productRules: { exposureStrategy: 'roundRobin' } })
  })
  it('有綁定且只允許廣告遞補時不強行用自然補位', () => {
    const cfg: InsightConfig = { ...structuredClone(config), binding: { id: 'rule-ad-only', name: '只補廣告', business: 'delivery', channel: 'food', source: 'local', status: 1, updatedAt: now, productOrder: [1, 7], positionPriority: 'slot', refillPolicy: 'ad_only' } }
    const run = executeInsightBatch(createInsightRun(input({ config: cfg, point: { ...INSIGHT_SAMPLE_POINTS[1] } })), 3)
    expect(run.batches[0].slots.map(slot => slot.source)).toEqual(['star', 'empty', 'empty'])
    expect(run.batches[0].slots.every(slot => slot.ruleId === 'rule-ad-only')).toBe(true)
  })
  it('固定清單不引入外部高分商家', () => {
    const cfg: InsightConfig = { ...structuredClone(config), displayMode: 'custom', slots: [], fixedSlots: [{ position: 1, itemId: 'fixed-1', itemName: '固定商家', status: 1 }] }
    const ctx = input({ config: cfg })
    ctx.entities.push({ ...ctx.entities[0], id: 'outside', merchantId: 'outside', merchantName: '外部商家' })
    const run = executeInsightBatch(createInsightRun(ctx), 3)
    expect(run.batches[0].slots.map(slot => slot.source)).toEqual(['custom', 'empty', 'empty'])
    expect(run.batches[0].slots[0].candidate?.entity.id).toBe('fixed-1')
  })
  it('跨業務線候選和類目外候選均被排除', () => {
    const cfg = { ...structuredClone(config), displayMode: 'category' as const, categoryIds: ['C1'] }
    const ctx = input({ config: cfg })
    ctx.entities[0].business = 'groupBuy'
    ctx.entities[1].categoryIds = ['OTHER']
    const run = executeInsightBatch(createInsightRun(ctx), 3)
    expect(run.batches[0].pools[0].candidates[0].reasonCode).toBe('SCOPE_MISMATCH')
    expect(run.batches[0].pools[0].candidates[1].reasonCode).toBe('CATEGORY_EXCLUDED')
  })
  it('非法坐標、重复坑位与跨业务绑定拒绝执行', () => {
    expect(() => createInsightRun(input({ point: { ...point, latitude: 91 } }))).toThrow('INSIGHT_INVALID_POINT')
    expect(() => createInsightRun(input({ config: { ...config, slots: [config.slots[0], config.slots[0]] } }))).toThrow('INSIGHT_INVALID_SLOTS')
    expect(() => createInsightRun(input({ config: { ...config, channel: 'groupBuy' } }))).toThrow('INSIGHT_CONFIG_SCOPE')
  })
})
describe('评分与权益证据', () => {
  it('距离按输入计算，分项直接求和；缺坐标不伪造零公里', () => {
    const entity = input().entities[0]
    const a = scoreNatural(natural, entity, { distance: 1, period: 'lunch', evaluatedAt: now, region: 'macau' })
    const b = scoreNatural(natural, entity, { distance: 2, period: 'lunch', evaluatedAt: now, region: 'macau' })
    expect((a.score ?? 0) - (b.score ?? 0)).toBe(5)
    expect(a.scoreParts.reduce((sum, part) => sum + (part.score ?? 0), 0)).toBe(a.score)
    expect(scoreNatural(natural, entity, { distance: null, period: 'lunch', evaluatedAt: now, region: 'macau' }).score).toBeNull()
    expect(distanceKm(point, null)).toBeNull()
  })
  it('权益时长冻结于当前窗口，不按未来最后一天冒充连续时长', () => {
    const entitlement = input().entities[0].entitlements[0]
    entitlement.endsAt = '2026-01-22T12:00:00.000Z'
    entitlement.windows = [{ startsAt: '2026-01-20T03:00:00.000Z', endsAt: '2026-01-20T05:00:00.000Z' }, { startsAt: '2026-01-21T03:00:00.000Z', endsAt: '2026-01-21T05:00:00.000Z' }]
    expect(entitlementState(entitlement, now)).toMatchObject({ status: 'active', remainingSeconds: 3600, futureSeconds: 7200 })
    expect(entitlementState({ ...entitlement, purchasedImpressions: 10, consumedImpressions: 10 }, now).status).toBe('exhausted')
    expect(entitlementState({ ...entitlement, status: 'refunded' }, now).status).toBe('refunded')
  })
  it('稳定指纹不依赖对象键顺序，均匀洗牌不修改原列表', () => {
    expect(insightHash({ a: 1, b: 2 })).toBe(insightHash({ b: 2, a: 1 }))
    const values = [1, 2, 3, 4, 5]
    expect(new Set(seededShuffle(values, 8)).size).toBe(5)
    expect(values).toEqual([1, 2, 3, 4, 5])
  })
})
