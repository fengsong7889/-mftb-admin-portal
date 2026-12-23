/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { AlgorithmType } from '@mftb/contracts/recommendConstants'
import { INSIGHT_LIMITS, type InsightAlgorithm, type InsightCandidate, type InsightCreateInput, type InsightEntity, type InsightEvidence, type InsightPool, type InsightRun, type InsightSlot } from '@mftb/contracts/waterfallInsight'
import { MEAL_SLOT_KEYS, getMealSlotWindow } from '../../_shared/ad-promotion/mealSlotWindows'
import { evaluateInterestTrial, type TagScore } from '../../Recommend/TrafficAlgorithmConfig/trialCalcMath'
import { distanceKm, entitlementState, insightHash, numberOf, recordOf, recordsOf, seededShuffle, validateInsightPoint } from './insightMath'
import { scoreNatural } from './scoreRules'

const SUPPORTED_TYPES = [AlgorithmType.INVINCIBLE_STAR, AlgorithmType.ORGANIC_TRAFFIC, AlgorithmType.TRAFFIC_AD]
const isNatural = (algorithm: InsightAlgorithm) => algorithm.type === AlgorithmType.ORGANIC_TRAFFIC
function periodOf(run: InsightRun): string | null {
  const local = new Date(Date.parse(run.evaluationTime) + 8 * 3600_000)
  const minute = local.getUTCHours() * 60 + local.getUTCMinutes()
  const window = run.mealWindows.find(item => (minute >= item.startMin && minute < item.endMin) || (item.endMin > 1440 && minute + 1440 < item.endMin))
  const names: Record<string, string> = { afternoon: 'afternoonTea', supper: 'lateNight' }
  return window ? names[window.key] ?? window.key : null
}
export function createInsightRun(input: InsightCreateInput): InsightRun {
  validateInsightPoint(input.point)
  const config = input.config
  if (!input.id || !Number.isFinite(Date.parse(input.evaluationTime)) || !Number.isFinite(input.seed)) throw new Error('INSIGHT_INVALID_CONTEXT')
  if (config.status !== 1 || !config.brand || !config.channel || !['delivery', 'groupBuy'].includes(config.business)
    || (config.business === 'groupBuy') !== (config.channel === 'groupBuy')) throw new Error('INSIGHT_CONFIG_SCOPE')
  if (config.slots.some(slot => !Number.isInteger(slot.position) || slot.position < 1 || slot.position > INSIGHT_LIMITS.maxPosition)
    || new Set(config.slots.map(slot => slot.position)).size !== config.slots.length) throw new Error('INSIGHT_INVALID_SLOTS')
  if (config.binding && (config.binding.status !== 1 || config.binding.business !== config.business || config.binding.channel !== config.channel)) throw new Error('INSIGHT_INVALID_BINDING')
  if (input.entities.length > INSIGHT_LIMITS.maxCandidates || new Set(input.entities.map(entity => entity.id)).size !== input.entities.length) throw new Error('INSIGHT_INVALID_CANDIDATES')
  if (new Set(input.algorithms.map(algorithm => algorithm.code)).size !== input.algorithms.length) throw new Error('INSIGHT_DUPLICATE_ALGORITHM')
  const times = input.entities.map(entity => Date.parse(entity.observedAt)).filter(Number.isFinite)
  const excluded = new Set(input.excludedMerchantIds ?? [])
  for (const algorithm of input.algorithms.filter(item => item.type === AlgorithmType.TRAFFIC_AD)) {
    const max = numberOf(algorithm.params.merchantFreqTimes)
    if (max !== null && max > 0) for (const entity of input.entities) {
      const count = numberOf(recordOf(entity.metrics.impressionCounts)[algorithm.code] ?? entity.metrics.impressionCount)
      if (count !== null && count >= max) excluded.add(entity.merchantId)
    }
  }
  return structuredClone({ id: input.id, dataSource: input.dataSource, evaluationTime: input.evaluationTime,
    dataAsOf: times.length ? new Date(Math.min(...times)).toISOString() : input.dataSource === 'mock' ? input.evaluationTime : '',
    timeZone: 'Asia/Macau', seed: input.seed, point: input.point, config, algorithms: input.algorithms, entities: input.entities,
    status: 'complete', batches: [], usedMerchantIds: [], rotationQueues: {}, excludedMerchantIds: [...excluded], userTags: input.userTags ?? [],
    mealWindows: input.mealWindows ?? MEAL_SLOT_KEYS.map(key => ({ key, ...getMealSlotWindow(key) })), createdAt: new Date().toISOString(), nextPosition: 1, nextDisplayPosition: 1, diagnostics: [],
  })
}
function qualify(run: InsightRun, algorithm: InsightAlgorithm | null, entity: InsightEntity): InsightCandidate {
  const natural = algorithm === null || isNatural(algorithm)
  const points = entity.content === 'product' ? entity.redeemStores.map(store => ({ store, distance: distanceKm(run.point, store.point) }))
    .filter(item => item.distance !== null).sort((a, b) => (a.distance ?? Infinity) - (b.distance ?? Infinity)) : []
  const nearest = points[0]
  const distance = entity.content === 'product' ? nearest?.distance ?? null : distanceKm(run.point, entity.point)
  const merchantId = nearest?.store.id ?? entity.merchantId
  const merchantName = nearest?.store.name ?? entity.merchantName
  const evidence: InsightEvidence[] = []
  let reasonCode = 'ELIGIBLE'
  let outcome: InsightCandidate['outcome'] = 'pass'
  const check = (id: string, name: string, expected: unknown, actual: unknown, result: boolean | null, code: string) => {
    if (outcome !== 'pass') { evidence.push({ id, name, source: 'platform', version: 'insight-v1', condition: name, expected, actual: null, outcome: 'notExecuted', score: null, explanation: '前序條件未通過，本條未執行。' }); return }
    evidence.push({ id, name, source: 'platform', version: 'insight-v1', condition: name, expected, actual, outcome: result === null ? 'missing' : result ? 'pass' : 'fail', score: null, explanation: code })
    if (result !== true) { outcome = result === null ? 'missing' : 'fail'; reasonCode = code }
  }
  check('SCOPE', '業務線、品牌、頻道與內容維度', [run.config.business, run.config.brand, run.config.channel, run.config.content], [entity.business, entity.brand, entity.channel, entity.content],
    entity.business === run.config.business && entity.brand === run.config.brand && entity.channel === run.config.channel && entity.content === run.config.content, 'SCOPE_MISMATCH')
  check('HISTORY', '本次瀏覽已展示門店', false, merchantId, !run.usedMerchantIds.includes(merchantId), 'ALREADY_SHOWN')
  check('FREQUENCY', '本輪頻控禁止集合', false, merchantId, !run.excludedMerchantIds.includes(merchantId), 'FREQUENCY_EXCLUDED')
  if (!natural && algorithm) {
    const entitlements = entity.entitlements.filter(item => item.algorithmCode === algorithm.code && item.targetId === entity.id && item.brand === run.config.brand && item.business === run.config.business && item.channel === run.config.channel)
    const states = entitlements.map(item => entitlementState(item, run.evaluationTime))
    check('PURCHASE', '購買本算法對應廣告', algorithm.code, entitlements.map(item => item.id), entitlements.length > 0, 'NOT_PURCHASED')
    const active = states.some(item => item.status === 'active')
    check('ENTITLEMENT', '投放期、餐段與剩餘曝光有效', 'active', states, states.some(item => item.status === 'missing') && !active ? null : active, states.some(item => item.status === 'exhausted') ? 'EXPOSURE_EXHAUSTED' : 'ENTITLEMENT_INACTIVE')
  }
  check('LISTED', '內容已上架', true, entity.listed, entity.listed, 'NOT_LISTED')
  check('COORDINATE', '可信用戶與履約門店坐標', 'WGS84', distance, distance === null ? null : true, 'COORDINATE_MISSING')
  const statusRules = recordOf(algorithm?.params.storeRules)
  const params = { ...algorithm?.params, ...statusRules }
  const statusAllowed = natural ? !['closed', 'unavailable'].includes(entity.businessStatus)
    : entity.businessStatus === 'open' || (recordOf({ rest: params.statusRest, overwhelmed: params.statusOverwhelmed, closedReservation: params.statusClosed })[entity.businessStatus] === true)
  check('BUSINESS_STATUS', '商家允許展示', true, entity.businessStatus, statusAllowed, 'BUSINESS_STATUS_EXCLUDED')
  const radius = numberOf(entity.deliveryRadiusKm)
  check('REGION', '位置落在本商家允許展示範圍', radius, distance, radius === null || distance === null ? null : distance <= radius, 'OUTSIDE_REGION')
  if (run.config.displayMode === 'category') check('CATEGORY', '候選屬於配置類目', run.config.categoryIds, entity.categoryIds, run.config.categoryIds.some(id => entity.categoryIds.includes(id)), 'CATEGORY_EXCLUDED')
  if (run.config.displayMode === 'custom') check('CUSTOM_LIST', '候選在固定清單內', run.config.fixedSlots.map(slot => slot.itemId), entity.id, run.config.fixedSlots.some(slot => slot.status === 1 && slot.itemId === entity.id), 'OUTSIDE_CUSTOM_LIST')
  if (entity.content === 'product') {
    check('STOCK', '商品可售且有庫存', '> 0 或明確不限', entity.stock, entity.stock === null ? entity.metrics.stockKnown === true ? true : null : entity.stock > 0, 'PRODUCT_SOLD_OUT')
    const now = Date.parse(run.evaluationTime)
    const starts = entity.saleStartsAt === null ? null : Date.parse(entity.saleStartsAt)
    const ends = entity.saleEndsAt === null ? null : Date.parse(entity.saleEndsAt)
    check('SALE_WINDOW', '商品在銷售時間窗', [entity.saleStartsAt, entity.saleEndsAt], run.evaluationTime,
      entity.metrics.saleWindowKnown !== true && starts === null && ends === null ? null : (starts === null || Number.isFinite(starts) && now >= starts) && (ends === null || Number.isFinite(ends) && now < ends), 'OUTSIDE_SALE_WINDOW')
  }
  return { entity, merchantId, merchantName, distanceKm: distance, outcome, reasonCode, score: null, scoreBasis: '', scoreParts: [], evidence, selectedPosition: null, order: null }
}
function buildPool(run: InsightRun, algorithm: InsightAlgorithm, requestedSlots: number): InsightPool {
  const pool: InsightPool = { algorithmCode: algorithm.code, mode: 'unavailable', status: 'complete', candidates: [], orderedEntityIds: [], selectedEntityIds: [], eligibleCount: 0, requestedSlots, selectionProbability: null }
  if (algorithm.status !== 1 || algorithm.brand !== run.config.brand || algorithm.content !== run.config.content || (algorithm.business !== null && algorithm.business !== run.config.business)) { pool.status = 'failed'; return pool }
  if (!SUPPORTED_TYPES.includes(algorithm.type)) { pool.status = 'partial'; return pool }
  pool.candidates = run.entities.map(entity => qualify(run, algorithm, entity))
  let eligible = pool.candidates.filter(candidate => candidate.outcome === 'pass')
  if (isNatural(algorithm)) {
    pool.mode = 'score'
    for (const candidate of eligible) {
      Object.assign(candidate, scoreNatural(algorithm, candidate.entity, { distance: candidate.distanceKm, period: periodOf(run), evaluatedAt: run.evaluationTime, region: candidate.entity.region }))
      if (candidate.score === null) { candidate.outcome = 'missing'; candidate.reasonCode = 'SCORING_INCOMPLETE' }
    }
    eligible = eligible.filter(candidate => candidate.outcome === 'pass').sort((a, b) =>
      Number(a.entity.businessStatus !== 'open') - Number(b.entity.businessStatus !== 'open') || (b.score ?? 0) - (a.score ?? 0) || a.entity.id.localeCompare(b.entity.id))
  } else if (algorithm.type === AlgorithmType.INVINCIBLE_STAR) {
    const params = algorithm.params
    const strategy = recordOf(params.productRules).exposureStrategy ?? recordOf(params.storeRules).merchantExposureStrategy ?? params.merchantExposureStrategy
    if (strategy !== 'random' && strategy !== 'roundRobin') { pool.status = 'partial'; return pool }
    pool.mode = strategy
    const ordered = [...eligible].sort((a, b) => a.entity.id.localeCompare(b.entity.id))
    const unique = new Map<string, InsightCandidate>()
    for (const candidate of ordered) if (!unique.has(candidate.merchantId)) unique.set(candidate.merchantId, candidate)
    const sorted = [...unique.values()]
    if (strategy === 'random') eligible = seededShuffle(sorted, run.seed ^ parseInt(insightHash(`${algorithm.code}:${run.nextPosition}`).slice(6), 16))
    else {
      const old = run.rotationQueues[algorithm.code] ?? []
      const ids = [...old, ...sorted.map(candidate => candidate.entity.id).filter(id => !old.includes(id))]
      eligible = sorted.sort((a, b) => ids.indexOf(a.entity.id) - ids.indexOf(b.entity.id))
      run.rotationQueues[algorithm.code] = ids
    }
    for (const candidate of eligible) candidate.scoreBasis = strategy === 'random' ? '隨機無放回抽取，不計分或競價' : '輪詢隊列，僅推進本次診斷副本'
  } else {
    pool.mode = 'score'
    const p = algorithm.params
    const userMinimum = numberOf(p.userPreferenceMinScore)
    const merchantMinimum = numberOf(p.merchantPreferenceMinScore)
    const dims = Array.isArray(p.newUserDimensions) ? p.newUserDimensions.filter((item): item is string => typeof item === 'string') : []
    if (userMinimum === null || merchantMinimum === null || typeof p.rankPreset !== 'string' || (!run.userTags.length && !dims.length)) { pool.status = 'partial'; return pool }
    const tags = (entity: InsightEntity): TagScore[] => recordsOf(entity.metrics.tags).flatMap(item => typeof item.label === 'string' && numberOf(item.score) !== null ? [{ label: item.label, score: item.score as number }] : [])
    const results = evaluateInterestTrial(run.userTags, eligible.map(candidate => {
      const states = candidate.entity.entitlements.filter(item => item.algorithmCode === algorithm.code).map(item => entitlementState(item, run.evaluationTime))
      const remaining = states.reduce((sum, item) => sum + (item.remainingImpressions ?? 0), 0)
      const total = candidate.entity.entitlements.filter(item => item.algorithmCode === algorithm.code).reduce((sum, item) => sum + (item.purchasedImpressions ?? 0), 0)
      return { id: candidate.entity.id, name: candidate.merchantName, tags: tags(candidate.entity), remaining, total, quality: numberOf(candidate.entity.metrics.quality) ?? 0, qualityKnown: numberOf(candidate.entity.metrics.quality) !== null, distance: candidate.distanceKm ?? Infinity, paid: true }
    }), { userMinimum, merchantMinimum, coverageMinimum: p.coverageFilterEnabled === true ? numberOf(p.matchThreshold) ?? 0 : 0,
      metric: typeof p.similarityMetric === 'string' ? p.similarityMetric : 'cosine', preset: p.rankPreset, factors: Array.isArray(p.rankFactors) ? p.rankFactors.filter((item): item is string => typeof item === 'string') : [],
      tieRule: typeof p.rankTieBreak === 'string' ? p.rankTieBreak : 'random', direction: typeof p.remainingTrafficDirection === 'string' ? p.remainingTrafficDirection : 'moreFirst',
      maxDistance: Math.max(0, ...eligible.map(candidate => candidate.entity.deliveryRadiusKm ?? 0)), coldStartDimensions: dims, randomSeed: run.seed })
    const byId = new Map(results.results.map(item => [item.m.id, item]))
    for (const candidate of eligible) {
      const row = byId.get(candidate.entity.id)
      candidate.score = row?.score ?? null
      candidate.scoreBasis = row?.match.coldStart ? '無用戶標籤，按已保存冷啟動維度計算' : `投流排序：${p.rankPreset}`
      if (!row?.admitted) { candidate.outcome = 'fail'; candidate.reasonCode = 'TRAFFIC_MATCH_REJECTED' }
      candidate.evidence.push({ id: 'TRAFFIC_SCORE', name: '投流匹配與冷啟動', source: 'algorithm', version: algorithm.contentHash, condition: candidate.scoreBasis, expected: p, actual: row ? { coldStart: row.match.coldStart, coverage: row.match.coverage, norm: row.norm, reason: row.reason } : null, outcome: row?.admitted ? 'pass' : 'fail', score: candidate.score, explanation: candidate.scoreBasis })
    }
    const order = results.ranked.map(item => item.m.id)
    eligible = eligible.filter(candidate => candidate.outcome === 'pass').sort((a, b) => order.indexOf(a.entity.id) - order.indexOf(b.entity.id))
  }
  pool.eligibleCount = new Set(eligible.map(candidate => candidate.merchantId)).size
  pool.orderedEntityIds = eligible.map((candidate, index) => { candidate.order = index + 1; return candidate.entity.id })
  if (pool.candidates.some(candidate => candidate.outcome === 'missing' || candidate.outcome === 'unsupported')) pool.status = 'partial'
  return pool
}
/** 产生新快照，不改旧批次或输入；没有任何交易或曝光写入依赖。 */
export function executeInsightBatch(snapshot: InsightRun, limit: number = INSIGHT_LIMITS.batchSize): InsightRun {
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) throw new Error('INSIGHT_INVALID_LIMIT')
  if (snapshot.nextPosition > INSIGHT_LIMITS.maxPosition || (snapshot.batches.length && snapshot.batches.at(-1)?.nextCursor === null)) throw new Error('INSIGHT_EXHAUSTED')
  const run = structuredClone(snapshot)
  const start = run.nextPosition
  const end = Math.min(INSIGHT_LIMITS.maxPosition, start + limit - 1)
  const slots: InsightSlot[] = Array.from({ length: end - start + 1 }, (_, offset) => {
    const position = start + offset
    const planned = run.config.slots.find(slot => slot.position === position && slot.status === 1)?.algorithmCode ?? null
    return { position, displayPosition: null, plannedAlgorithmCode: planned, actualAlgorithmCode: null, source: 'empty', candidate: null, ruleId: run.config.binding?.id ?? 'WF_BASIC', reasonCode: 'NO_CANDIDATE', reason: '', evidence: [], status: 'complete' }
  })
  const required = new Set(slots.map(slot => slot.plannedAlgorithmCode).filter((code): code is string => !!code))
  if (run.config.naturalAlgorithmCode) required.add(run.config.naturalAlgorithmCode)
  if (run.config.binding) for (const algorithm of run.algorithms) required.add(algorithm.code)
  const pools = new Map<string, InsightPool>()
  for (const code of required) {
    const algorithm = run.algorithms.find(item => item.code === code)
    pools.set(code, algorithm ? buildPool(run, algorithm, slots.filter(slot => slot.plannedAlgorithmCode === code).length)
      : { algorithmCode: code, mode: 'unavailable', status: 'failed', candidates: [], orderedEntityIds: [], selectedEntityIds: [], eligibleCount: 0, requestedSlots: 0, selectionProbability: null })
  }
  const used = new Set(run.usedMerchantIds)
  const choose = (slot: InsightSlot, code: string, source: InsightSlot['source']): boolean => {
    const pool = pools.get(code)
    if (!pool || pool.mode === 'unavailable') { slot.status = 'partial'; slot.reasonCode = 'ALGORITHM_UNAVAILABLE'; return false }
    const candidate = pool.orderedEntityIds.map(id => pool.candidates.find(item => item.entity.id === id)).find(item => item && item.outcome === 'pass' && !used.has(item.merchantId))
    if (!candidate) {
      if (pool.status !== 'complete') { slot.status = 'partial'; slot.reasonCode = 'CANDIDATES_INCOMPLETE' }
      return false
    }
    if (pool.status !== 'complete') slot.status = 'partial'
    used.add(candidate.merchantId)
    candidate.selectedPosition = slot.position
    pool.selectedEntityIds.push(candidate.entity.id)
    Object.assign(slot, { actualAlgorithmCode: code, source, candidate, reasonCode: source === 'fallback' ? 'NATURAL_FALLBACK' : source === 'refill' ? 'CROSS_PRODUCT_REFILL' : pool.mode === 'random' ? 'RANDOM_SELECTED' : pool.mode === 'roundRobin' ? 'ROTATION_SELECTED' : 'SCORE_SELECTED', evidence: [...candidate.evidence] })
    return true
  }
  if (run.config.displayMode === 'custom') {
    for (const slot of slots) {
      const fixed = run.config.fixedSlots.find(item => item.position === slot.position && item.status === 1)
      if (!fixed) { slot.reasonCode = 'NO_FIXED_ITEM'; continue }
      const entity = run.entities.find(item => item.id === fixed.itemId)
      if (!entity) { slot.status = 'partial'; slot.reasonCode = 'FIXED_ITEM_MISSING'; continue }
      const candidate = qualify(run, null, entity)
      if (candidate.outcome === 'pass' && !used.has(candidate.merchantId)) { used.add(candidate.merchantId); candidate.selectedPosition = slot.position; Object.assign(slot, { source: 'custom', candidate, evidence: candidate.evidence, reasonCode: 'FIXED_LIST_SELECTED' }) }
      else { slot.reasonCode = candidate.reasonCode; slot.evidence = candidate.evidence; if (candidate.outcome === 'missing') slot.status = 'partial' }
    }
  } else {
    const primary = slots.filter(slot => slot.plannedAlgorithmCode && run.algorithms.find(algorithm => algorithm.code === slot.plannedAlgorithmCode)?.type !== AlgorithmType.ORGANIC_TRAFFIC)
    if (run.config.binding?.positionPriority === 'product') primary.sort((a, b) => {
      const typeOf = (slot: InsightSlot) => run.algorithms.find(item => item.code === slot.plannedAlgorithmCode)?.type ?? -1
      const order = run.config.binding!.productOrder
      return order.indexOf(typeOf(a)) - order.indexOf(typeOf(b)) || a.position - b.position
    })
    for (const slot of primary) {
      const algorithm = run.algorithms.find(item => item.code === slot.plannedAlgorithmCode)
      choose(slot, slot.plannedAlgorithmCode!, algorithm?.type === AlgorithmType.INVINCIBLE_STAR ? 'star' : 'paid')
    }
    for (const slot of slots.filter(item => !item.candidate)) {
      if (slot.status === 'partial' && ['ALGORITHM_UNAVAILABLE', 'CANDIDATES_INCOMPLETE'].includes(slot.reasonCode)) continue
      const natural = run.config.naturalAlgorithmCode
      const binding = run.config.binding
      const currentType = run.algorithms.find(item => item.code === slot.plannedAlgorithmCode)?.type
      const configuredTypes = new Set(run.config.slots.filter(item => item.status === 1).map(item => run.algorithms.find(algorithm => algorithm.code === item.algorithmCode)?.type))
      const order = binding?.productOrder.filter(type => configuredTypes.has(type) && type !== AlgorithmType.ORGANIC_TRAFFIC) ?? []
      const after = currentType === undefined ? [] : order.slice(order.indexOf(currentType) + 1)
      const adCodes = run.algorithms.filter(item => after.includes(item.type)).sort((a, b) => after.indexOf(a.type) - after.indexOf(b.type)).map(item => item.code)
      const policy = binding?.refillPolicy ?? 'natural_only'
      const codes = policy === 'ad_only' ? adCodes : policy === 'natural_only' ? natural ? [natural] : [] : policy === 'natural_then_ad' ? [...(natural ? [natural] : []), ...adCodes] : [...adCodes, ...(natural ? [natural] : [])]
      if (slot.plannedAlgorithmCode && run.algorithms.find(item => item.code === slot.plannedAlgorithmCode)?.type === AlgorithmType.ORGANIC_TRAFFIC) codes.unshift(slot.plannedAlgorithmCode)
      for (const code of [...new Set(codes)]) {
        const directNatural = !slot.plannedAlgorithmCode || run.algorithms.find(item => item.code === slot.plannedAlgorithmCode)?.type === AlgorithmType.ORGANIC_TRAFFIC
        if (choose(slot, code, code === natural || code === slot.plannedAlgorithmCode && directNatural ? directNatural ? 'natural' : 'fallback' : 'refill')) break
      }
      if (!slot.candidate && !natural && !slot.plannedAlgorithmCode) slot.reasonCode = 'NO_NATURAL_CONFIG'
    }
  }
  for (const pool of pools.values()) {
    for (const candidate of pool.candidates) if (candidate.outcome === 'pass' && candidate.selectedPosition === null && used.has(candidate.merchantId)) { candidate.outcome = 'fail'; candidate.reasonCode = 'DUPLICATE_IN_BATCH' }
    if (pool.mode === 'random' && [...pools.values()].filter(item => item.mode === 'random' || item.mode === 'roundRobin').length === 1) pool.selectionProbability = pool.eligibleCount ? pool.selectedEntityIds.length / pool.eligibleCount : 0
    if (pool.mode === 'roundRobin') { const queue = run.rotationQueues[pool.algorithmCode] ?? []; run.rotationQueues[pool.algorithmCode] = [...queue.filter(id => !pool.selectedEntityIds.includes(id)), ...pool.selectedEntityIds] }
  }
  for (const slot of slots) {
    if (slot.candidate) slot.displayPosition = run.nextDisplayPosition++
    slot.reason = slot.source === 'star' ? '本算法合格池隨機無放回抽中，按坑位次序展示；不比較購買金額。'
      : slot.source === 'fallback' ? '原坑位合格候選已不足，按本配置自然兜底，取尚未展示的合格商家。'
      : slot.source === 'refill' ? '按顯式綁定規則跨產品遞補，並保留實際算法來源。'
      : slot.source === 'custom' ? '此內容在固定清單內且符合展示資格；不引入清單外內容。'
      : slot.source === 'natural' ? '使用本配置自然算法，按得分與同分技術順序選取尚未展示商家。'
      : slot.source === 'paid' ? '本廣告算法選取合格商家；詳細排序依據見候選證據。'
      : slot.reasonCode === 'ALGORITHM_UNAVAILABLE' ? '算法引用不可用或規則尚未支持，不能冒稱無候選或偷換自然來源。'
      : slot.reasonCode === 'CANDIDATES_INCOMPLETE' ? '候選資料或計分規則不完整，無法判定此位，不冒稱候選永久耗盡。' : '本位沒有其他合格候選，不複製商家、不擴大地域或類目範圍。'
  }
  run.usedMerchantIds = [...used]
  run.nextPosition = end + 1
  const futureSlot = run.config.slots.some(slot => slot.status === 1 && slot.position > end) || run.config.fixedSlots.some(slot => slot.status === 1 && slot.position > end)
  const remaining = run.entities.some(entity => !used.has(entity.merchantId) && !run.excludedMerchantIds.includes(entity.merchantId))
  const status = slots.some(slot => slot.status !== 'complete') || [...pools.values()].some(pool => pool.status !== 'complete') ? 'partial' : 'complete'
  const nextCursor = end < INSIGHT_LIMITS.maxPosition && (futureSlot || remaining && slots.some(slot => slot.candidate)) ? `${run.id}:${end + 1}` : null
  run.batches.push({ index: run.batches.length + 1, startPosition: start, endPosition: end, slots, pools: [...pools.values()], status, nextCursor })
  run.status = run.batches.some(batch => batch.status !== 'complete') ? 'partial' : 'complete'
  return run
}
