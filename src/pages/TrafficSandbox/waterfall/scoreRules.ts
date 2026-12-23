/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { AlgorithmType } from '@mftb/contracts/recommendConstants'
import type { InsightAlgorithm, InsightCandidate, InsightEntity, InsightEvidence, InsightScoreRule } from '@mftb/contracts/waterfallInsight'
import { ScoreMode, normalizeOrganicRuleId, RETIRED_ORGANIC_RULE_IDS, readStarTierBands, readOntimeRateBands, readCancelRateBands, readCancelMinOrders, computeCouponScore, type CouponScoreConfig } from '../../Recommend/organicTrafficConfig'
import { numberOf, recordOf, recordsOf, entitlementState } from './insightMath'

export interface RuleContext { distance: number | null; period: string | null; evaluatedAt: string; region: string | null }
const evidenceFor = (rule: InsightScoreRule, algorithm: InsightAlgorithm, actual: unknown, score: number | null, explanation: string): InsightEvidence => ({
  id: rule.id, name: rule.name, source: 'algorithm', version: algorithm.contentHash, condition: String(rule.params.description ?? rule.name),
  expected: { mode: rule.mode, score: rule.score, ...rule.params }, actual, outcome: score === null ? 'missing' : score === 0 ? 'fail' : 'pass', score, explanation,
})
const itemsOf = (value: unknown) => recordsOf(recordOf(value).items ?? value)
function couponConfig(value: unknown): CouponScoreConfig | null {
  const raw = recordOf(value)
  const thresholdBands = recordsOf(raw.thresholdBands).map(band => ({ upper: numberOf(band.upper), score: numberOf(band.score) }))
  const discountBands = recordsOf(raw.discountBands).map(band => ({ lower: numberOf(band.lower), score: numberOf(band.score) }))
  if (['enrollmentEnabled', 'thresholdEnabled', 'discountEnabled', 'enrollWhenGuarded'].some(key => typeof raw[key] !== 'boolean')
    || numberOf(raw.enrollmentScore) === null || numberOf(raw.guardMultiplier) === null
    || !Array.isArray(raw.thresholdBands) || !Array.isArray(raw.discountBands)
    || thresholdBands.some(band => band.upper === null || band.score === null) || discountBands.some(band => band.lower === null || band.score === null)) return null
  return { enrollmentEnabled: raw.enrollmentEnabled as boolean, enrollmentScore: raw.enrollmentScore as number,
    thresholdEnabled: raw.thresholdEnabled as boolean, thresholdBands: thresholdBands as { upper: number; score: number }[],
    discountEnabled: raw.discountEnabled as boolean, discountBands: discountBands as { lower: number; score: number }[],
    guardMultiplier: raw.guardMultiplier as number, enrollWhenGuarded: raw.enrollWhenGuarded as boolean }
}
/** 参数缺失不补模板或猜值；规则停用、未命中和未支持是不同结果。 */
function evaluateRule(rule: InsightScoreRule, algorithm: InsightAlgorithm, entity: InsightEntity, context: RuleContext): InsightEvidence {
  const id = normalizeOrganicRuleId(rule.id) ?? rule.id
  const sourceIds: Record<string, string> = {
    GB_COM_01: 'COM_POPULAR', GB_COM_03: 'NEW_STORE', GB_COM_04: 'COM_07',
    GB_STB_03: 'STB_03', GB_STB_04: 'STB_02', GB_STB_05: 'STB_09',
    GB_PLT_01: 'PLT_01', GB_PLT_02: 'PLT_02', GB_PLT_03: 'PLT_03',
    GB_P_COM_01: 'STB_09', GB_P_PLT_01: 'PLT_01', GB_P_PLT_02: 'PLT_03',
    GB_P_PLT_03: 'NEW_PRODUCT', GB_P_PRD_01: 'PRODUCT_POLICY',
  }
  const shortId = sourceIds[id] ?? id
  const p = rule.params
  const m = entity.metrics
  const emit = (actual: unknown, score: number | null, text: string) => evidenceFor(rule, algorithm, actual, score, text)
  if (rule.status !== 1) return { ...emit(null, 0, '規則已停用，不計分。'), outcome: 'disabled' }
  if (RETIRED_ORGANIC_RULE_IDS.includes(id)) return { ...emit(null, 0, '已退役規則不參與計分。'), outcome: 'disabled' }
  if (algorithm.brand === 'mFood' && id === 'COM_07') return { ...emit(null, 0, '此品牌不適用平台官方神券。'), outcome: 'notExecuted' }
  if (shortId === 'PLT_01') {
    const coefficient = numberOf(p.decayCoefficient)
    const periods = itemsOf(p.decayPeriodConfig)
    const max = algorithm.business === 'delivery' && entity.content === 'store'
      ? numberOf(periods.find(item => item.periodValue === context.period)?.score)
      : rule.score
    if (context.distance === null || coefficient === null || max === null) return emit({ distance: context.distance, period: context.period }, null, '缺少坐標、衰減係數或本時段滿分。')
    const score = Math.max(0, max - coefficient * context.distance)
    return emit({ distance: context.distance, period: context.period }, score, `max(0, ${max} − ${coefficient} × ${context.distance}) = ${score}；距離單位 km。`)
  }
  if (shortId === 'STB_03') {
    const quality = numberOf(m.quality)
    const bands = readStarTierBands(recordsOf(p.conditionItems))
    if (quality === null || !bands.length) return emit({ quality }, null, '缺少綜合評分或已保存檔位。')
    const band = bands.find(item => quality >= item.star)
    return emit({ quality, band }, band?.score ?? 0, '按綜合評分由高到低命中一檔，不累加。')
  }
  if (shortId === 'STB_05') {
    const rate = numberOf(m.ontimeRate)
    const bands = readOntimeRateBands(recordsOf(p.conditionItems))
    if (rate === null || !bands.length) return emit({ rate }, null, '缺少準時率或已保存檔位。')
    const band = bands.find(item => rate >= item.rate)
    return emit({ rate, band }, band?.score ?? 0, '按準時率命中一檔；不是即時出餐資料。')
  }
  if (shortId === 'STB_08') {
    const orders = numberOf(m.orders)
    const cancelled = numberOf(m.cancelledOrders)
    const items = recordsOf(p.conditionItems)
    const minimum = readCancelMinOrders(items)
    const bands = readCancelRateBands(items)
    if (orders === null || cancelled === null || minimum === undefined || !bands.length) return emit({ orders, cancelled }, null, '缺少有效單量、取消量、樣本門檻或檔位。')
    if (orders < minimum || orders <= 0) return emit({ orders, minimum }, null, '樣本量不足，不當作 0% 取消率。')
    const rate = cancelled / orders * 100
    const band = bands.find(item => rate <= item.maxRate)
    return emit({ orders, cancelled, rate, band }, band?.score ?? 0, '外賣單取消率按上界命中一檔，不累加。')
  }
  if (shortId === 'STB_02') {
    const item = recordsOf(p.conditionItems)[0]
    if (entity.businessStatus !== 'open') return emit({ status: entity.businessStatus }, 0, '休息或爆單墊底展示，不獲正常營業分。')
    return emit({ status: entity.businessStatus }, numberOf(item?.score) ?? rule.score, '按已保存正常營業檔計分。')
  }
  if (['COM_01', 'COM_03', 'COM_04', 'COM_05', 'COM_07', 'GB_COM_04'].includes(id) && p.couponConfig !== undefined) {
    const cfg = couponConfig(p.couponConfig)
    const benchmark = numberOf(m.benchmark)
    const threshold = numberOf(m.couponThreshold)
    const discount = numberOf(m.couponAmount)
    if (!cfg || benchmark === null || benchmark <= 0 || threshold === null || discount === null || typeof m.enrolled !== 'boolean') return emit({ benchmark, threshold, discount }, null, '缺少已保存券檔位或可信活動指標。')
    if (!m.enrolled) return emit({ enrolled: false }, 0, '未報名，不計報名分、門檻分或力度分。')
    const result = computeCouponScore(cfg, benchmark, threshold, discount)
    return emit({ benchmark, threshold, discount, result }, result.canCompute ? result.total : null, '報名分＋門檻分＋力度分；護欄觸發按已保存開關停發，不反填總分。')
  }
  if (shortId === 'COM_02' && p.freeShippingConfig !== undefined) {
    const cfg = recordOf(p.freeShippingConfig)
    const threshold = numberOf(m.couponThreshold)
    const bands = recordsOf(cfg.thresholdBands)
    const guard = numberOf(cfg.guardThreshold)
    if (typeof m.enrolled !== 'boolean' || threshold === null || numberOf(cfg.enrollmentScore) === null || guard === null || !bands.length) return emit({ threshold }, null, '缺少運費活動指標或已保存護欄、檔位。')
    if (!m.enrolled) return emit({ enrolled: false }, 0, '未報名減免運費，不計分。')
    const guarded = threshold > guard
    const matched = [...bands].sort((a, b) => (numberOf(a.threshold) ?? 0) - (numberOf(b.threshold) ?? 0)).find(band => threshold <= (numberOf(band.threshold) ?? -1))
    const enrollment = cfg.enrollmentEnabled === true && (!guarded || cfg.enrollWhenGuarded === true) ? numberOf(cfg.enrollmentScore) ?? 0 : 0
    return emit({ threshold, guarded, matched }, enrollment + (guarded ? 0 : matched ? numberOf(matched.score) ?? 0 : 0), '報名分＋門檻分；超出護欄依已保存開關停發。')
  }
  if (shortId === 'COM_06' && p.memberBonusConfig !== undefined) {
    const cfg = recordOf(p.memberBonusConfig)
    const amount = numberOf(m.memberBonus)
    const bands = recordsOf(cfg.bonusTiers)
    if (typeof m.enrolled !== 'boolean' || amount === null || numberOf(cfg.enrollmentScore) === null || !bands.length) return emit({ amount }, null, '缺少會員活動指標或已保存加碼檔位。')
    const matched = [...bands].sort((a, b) => (numberOf(b.amount) ?? 0) - (numberOf(a.amount) ?? 0)).find(band => amount >= (numberOf(band.amount) ?? Infinity))
    return emit({ amount, matched }, !m.enrolled ? 0 : (cfg.enrollmentEnabled === true ? numberOf(cfg.enrollmentScore) ?? 0 : 0) + (matched ? numberOf(matched.score) ?? 0 : 0), '有效報名分＋最高命中加碼檔；不累加多檔。')
  }
  if (shortId === 'COM_POPULAR') {
    const cfg = itemsOf(p.popularSkinConfig)
    const holdings = recordsOf(m.skins)
    if (!Array.isArray(m.skins)) return emit(null, null, '缺少生效人氣皮膚資料。')
    const matched = cfg.filter(item => holdings.some(holding => holding.displayMode === item.displayMode && holding.tier === item.tier))
    return emit({ matched }, Math.max(0, ...matched.map(item => numberOf(item.score) ?? 0)), '生效皮膚只取最高已配置的一檔，未配置不加分。')
  }
  if (shortId === 'STB_09') {
    if (!Array.isArray(m.activities)) return emit(null, null, '缺少活動狀態與有效期資料。')
    const active = recordsOf(m.activities).filter(item => item.status === 'active' && typeof item.id === 'string')
    const matched = recordsOf(p.activityItems).filter(item => active.some(activity => activity.id === item.activityId))
    return emit({ active, matched }, matched.reduce((sum, item) => sum + (numberOf(item.score) ?? 0), 0), '只累加已報名且進行中的配置活動，商品不繼承門店活動。')
  }
  if (shortId === 'PLT_03') {
    const product = entity.content === 'product'
    const groupBuy = algorithm.business === 'groupBuy'
    const cfg = recordOf(product ? p.salesBalanceConfig : groupBuy ? p.redeemBalanceConfig : p.trafficBalanceConfig)
    const metric = numberOf(product ? m.sales : groupBuy ? m.redeems : m.orders)
    const key = product ? 'maxSales' : groupBuy ? 'maxRedeems' : 'maxOrders'
    const bands = recordsOf(recordOf(cfg.regions)[context.region === 'taipa' ? 'TAIPA' : 'MACAU'])
    if (metric === null || !bands.length || bands.some(band => numberOf(band[key]) === null || numberOf(band.score) === null)) return emit({ metric, key }, null, '缺少本業務線有效指標或已校準檔位；不套用另一業務線配置。')
    if (Array.isArray(cfg.excludedStoreCodes) && cfg.excludedStoreCodes.includes(entity.merchantId)) return emit({ excluded: entity.merchantId }, 0, '命中本項排除名單，不獲均衡加分。')
    const sorted = [...bands].sort((a, b) => (numberOf(a[key]) ?? 0) - (numberOf(b[key]) ?? 0))
    const band = sorted.find(item => product ? metric < (numberOf(item[key]) ?? 0) : metric <= (numberOf(item[key]) ?? 0))
    return emit({ metric, unit: product ? '銷售份數' : groupBuy ? '核銷份數' : '有效訂單', band }, band ? numberOf(band.score) : 0, '命中一檔即停；未退款、未撤銷的有效指標已由資料源過濾。')
  }
  if (shortId === 'PLT_02') {
    const cfg = itemsOf(p.priceLevelConfig)
    if (!cfg.length || typeof m.priceLevel !== 'string') return emit({ priceLevel: m.priceLevel }, null, '缺少價格檔位或已保存配置。')
    const item = cfg.find(row => row.levelValue === m.priceLevel)
    return emit({ priceLevel: m.priceLevel, item }, item ? numberOf(item.score) : 0, '命中當前價格檔，不累加其他檔位。')
  }
  if (shortId === 'STB_01') {
    const cfg = itemsOf(p.timePeriodConfig)
    if (!cfg.length || context.period === null) return emit({ period: context.period }, null, '缺少當前時段或已保存分時段配置。')
    const item = cfg.find(row => row.periodValue === context.period)
    return emit({ period: context.period, item }, item ? numberOf(item.score) : 0, '只計當前時段一檔，未配置時段不加分。')
  }
  if (shortId === 'STB_04') {
    const cfg = itemsOf(p.storeLabelConfig)
    if (!cfg.length || typeof m.storeLabel !== 'string') return emit({ label: m.storeLabel }, null, '缺少門店標籤或已保存分值。')
    const item = cfg.find(row => row.labelValue === m.storeLabel)
    return emit({ label: m.storeLabel, item }, item ? numberOf(item.score) : 0, '同一門店按當前標籤命中一檔。')
  }
  if (shortId === 'COM_10') {
    const cfg = itemsOf(p.signboardConfig)
    if (!cfg.length) return emit({ labels: m.signboardLabels }, 0, '未配置招牌標籤分值，不設兜底分。')
    const owned = new Set(Array.isArray(m.signboardLabels) ? m.signboardLabels : [])
    const matched = cfg.filter(item => owned.has(item.labelType))
    return emit({ labels: [...owned], matched }, matched.reduce((sum, item) => sum + (numberOf(item.score) ?? 0), 0), '有效標籤去重後逐個累加。')
  }
  if (shortId === 'COM_SLOT') {
    const purchased = entity.entitlements.some(item => item.algorithmType === AlgorithmType.TIME_SLOT_AD && entitlementState(item, context.evaluatedAt).status === 'active')
    return emit({ purchased }, purchased ? rule.score : 0, '僅生效的時段推薦權益給一次固定分。')
  }
  if (shortId === 'NEW_PRODUCT') return emit({ newProduct: m.newProduct }, typeof m.newProduct === 'boolean' ? m.newProduct ? numberOf(recordOf(p.newProductSupportConfig).score) : 0 : null, '新品標識由資料源提供，不另設扶持天數。')
  if (shortId === 'PRODUCT_POLICY') {
    const cfg = recordOf(p.afterSalesConfig)
    const value = m.refundPolicy === 'nonRefundable' ? cfg.nonRefundableScore : m.refundPolicy === 'flexible' ? cfg.flexibleRefundScore : null
    return emit({ policy: m.refundPolicy }, numberOf(value), '命中商品退款政策一檔，不繼承門店保障分。')
  }
  const knownBase = ['COM_01', 'COM_02', 'COM_03', 'COM_04', 'COM_05', 'COM_06', 'COM_07', 'STB_06', 'STB_07', 'NEW_STORE'].includes(shortId)
  const flag = shortId === 'STB_06' ? m.autoAccept : shortId === 'STB_07' ? m.autoCorrect : shortId === 'NEW_STORE' ? m.newStore : typeof p.metricKey === 'string' ? m[p.metricKey] : knownBase ? m.enrolled : undefined
  if (rule.mode === ScoreMode.RULE_BONUS || rule.mode === ScoreMode.RULE_DEDUCTION) {
    if (typeof flag !== 'boolean' || rule.score === null) return emit({ flag }, null, '缺少明確匹配指標或分值。')
    if (shortId === 'STB_07' && p.prerequisites === '停用自動校正') return emit({ flag }, 0, '算法已停用自動校正，本項不加分。')
    return emit({ flag }, flag ? rule.mode === ScoreMode.RULE_DEDUCTION ? -Math.abs(rule.score) : rule.score : 0, '按已保存的基礎規則模式計一次；不是草稿中的新計分檔位。')
  }
  if (rule.mode === ScoreMode.AMOUNT_MULTIPLIER) {
    const amount = numberOf(shortId === 'COM_06' ? m.memberBonus : m.couponAmount)
    return emit({ amount }, amount !== null && rule.score !== null ? amount * rule.score : null, '金額倍率模式：Mock 指標金額 × 已保存倍率。')
  }
  if (rule.mode === ScoreMode.TIERED || rule.mode === ScoreMode.TIERED_MULTIPLIER) {
    const benchmark = numberOf(m.benchmark)
    const value = numberOf(rule.mode === ScoreMode.TIERED_MULTIPLIER ? m.couponThreshold : m.sales)
    const bands = recordsOf(rule.mode === ScoreMode.TIERED_MULTIPLIER ? p.multiplierTiers : p.tiers)
    if (!bands.length || value === null || (rule.mode === ScoreMode.TIERED_MULTIPLIER && (benchmark === null || benchmark <= 0))) return emit({ value, benchmark }, null, '缺少已保存梯度或業務指標。')
    const band = bands.find(item => rule.mode === ScoreMode.TIERED_MULTIPLIER ? value <= (numberOf(item.multiplier) ?? 0) * (benchmark ?? 0) : item.direction === 'MORE_THAN' ? value > (numberOf(item.threshold) ?? Infinity) : value < (numberOf(item.threshold) ?? -Infinity))
    return emit({ value, benchmark, band }, band ? numberOf(band.score) : 0, '按已保存梯度命中一檔，不重新編造檔位。')
  }
  return { ...emit(null, null, '此規則尚未接入可判定的指標協議，不猜測自然分。'), outcome: 'unsupported' }
}
export function scoreNatural(algorithm: InsightAlgorithm, entity: InsightEntity, context: RuleContext): Pick<InsightCandidate, 'score' | 'scoreParts' | 'evidence' | 'scoreBasis'> {
  if (!algorithm.rules.length) return { score: null, scoreParts: [], evidence: [], scoreBasis: '自然規則資料未取得' }
  const evidence = algorithm.rules.map(rule => evaluateRule(rule, algorithm, entity, context))
  const scoreParts = [1, 2, 4].map(dimension => {
    const items = evidence.filter((_, index) => algorithm.rules[index].dimension === dimension)
    return { dimension, score: items.some(item => item.score === null) ? null : items.reduce((sum, item) => sum + (item.score ?? 0), 0) }
  })
  const score = scoreParts.some(part => part.score === null) ? null : scoreParts.reduce((sum, part) => sum + (part.score ?? 0), 0)
  return { score, scoreParts, evidence, scoreBasis: '商業＋店鋪／商品＋平台，直接相加；同分以穩定 ID 技術裁決' }
}
