/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/* 投流配置公式试算的纯逻辑层（与试算弹层组件分离，对齐自然流量 organicTrafficConfig 的分层惯例）。
 * 只做演示计算，不写库、不替代后端重验。 */

export interface SimRow { label: string; a: number; b: number }

export interface TagScore { label: string; score: number }

/** 样例标签名代替标准标签 ID；重复行取最高有效分，不重复计覆盖、不叠加分值。 */
function selectedTags(tags: TagScore[], minimum: number): Map<string, number> {
  const scores = new Map<string, number>()
  for (const tag of tags) {
    const id = tag.label.normalize('NFKC').trim()
    if (!id || !Number.isFinite(tag.score) || tag.score <= 0 || tag.score < minimum) continue
    scores.set(id, Math.max(scores.get(id) ?? 0, tag.score))
  }
  return scores
}

/** 统一对齐维度；输入是独立的新 Map，不改写上游画像或其他算法实例的数据。 */
function alignTagScores(user: Map<string, number>, merchant: Map<string, number>): SimRow[] {
  return [...new Set([...user.keys(), ...merchant.keys()])]
    .map(label => ({ label, a: merchant.get(label) ?? 0, b: user.get(label) ?? 0 }))
}

/** 截断豁免只作用于排序输入：保留当前有效正分，不恢复已清零分，也不改变准入集合。 */
export function buildAllPositiveRows(user: TagScore[], merchant: TagScore[]): SimRow[] {
  return alignTagScores(selectedTags(user, 0), selectedTags(merchant, 0))
}

/** 两侧独立过门槛，覆盖率用交集；相似度使用并集维度，单侧不存在或不达标时补零。
 * availability（售罄或下架商品标签截断）：传入时，商家标签对应商品全部售罄或下架则不计入商家达标集合，
 * 覆盖率分子与相似度维度一并剔除；不传时行为与历史完全一致。 */
export function matchOf(user: TagScore[], merchant: TagScore[], uMin: number, mMin: number, availability?: Record<string, boolean>) {
  const userSelected = selectedTags(user, uMin)
  const merchantSelected = selectedTags(merchant, mMin)
  const unavailableLabels: string[] = []
  if (availability) {
    for (const id of [...merchantSelected.keys()]) {
      if (availability[id] === false) { merchantSelected.delete(id); unavailableLabels.push(id) }
    }
  }
  const coveredLabels = [...userSelected.keys()].filter(id => merchantSelected.has(id))
  const rows = alignTagScores(userSelected, merchantSelected)
  return { userSelCount: userSelected.size, merchantSelCount: merchantSelected.size,
    coveredCount: coveredLabels.length, coveredLabels, coldStart: userSelected.size === 0,
    coverage: computeCoverage(coveredLabels.length, userSelected.size), rows, unavailableLabels }
}

/** 商家标签三段拆解（售罄或下架商品标签截断）：达标／因商品售罄或下架被截断／未达商家门槛。供召回与门槛试算逐段展示。 */
export function merchantTagBreakdown(tags: TagScore[], mMin: number, availability?: Record<string, boolean>) {
  const scores = new Map<string, number>()
  for (const tag of tags) {
    const id = tag.label.normalize('NFKC').trim()
    if (!id || !Number.isFinite(tag.score) || tag.score <= 0) continue
    scores.set(id, Math.max(scores.get(id) ?? 0, tag.score))
  }
  const qualified: string[] = []
  const unavailable: string[] = []
  const belowThreshold: string[] = []
  for (const [id, score] of scores) {
    if (score < mMin) belowThreshold.push(id)
    else if (availability && availability[id] === false) unavailable.push(id)
    else qualified.push(id)
  }
  return { qualified, unavailable, belowThreshold }
}

/** 召回候选池约束链的一行候选；字段与「基础与可用性」两个面板的配置项一一对应。 */
export interface RecallCandidate {
  name: string
  /** 已购本广告 */
  purchased: boolean
  /** 流量包剩余次数 */
  remaining: number
  /** 商家资格是否允许展示（打烊不接收预定／已下架／待签约／已终止／未入驻为 false） */
  displayable: boolean
  /** 是否在用户所在商圈 */
  inTradeArea: boolean
  /** 配送范围是否覆盖用户位置 */
  deliveryCovers: boolean
  /** 主营时段 */
  period: string
  /** 辅营时段（最多 2 个，不可与主营重复）；商家未配置时为空 */
  secondaryPeriods?: string[]
  tags: TagScore[]
  /** 售罄或下架商品标签截断：标签名 → 该标签是否存在可购买商品（false 表示全部售罄或下架） */
  availability?: Record<string, boolean>
}

export type RecallPeriodLayer = 'current' | 'secondary' | 'adjacent' | 'rest'

export interface RecallPoolSettings {
  /** 区域召回范围：delivery＝配送范围内；tradeArea＝用户所在商圈 */
  regionScope: string
  mealPeriodPriorityEnabled: boolean
  /** 候选不足补齐的有序层：secondary＝辅营时段；adjacent＝相邻时段；any＝全时段；空＝仅当前时段层 */
  mealPeriodFallbackLayers: string[]
  currentPeriod: string
  adjacentPeriods: string[]
  merchantMinScore: number
}

export interface RecallPoolRow {
  name: string
  pass: boolean
  /** 进池为「进入候选池」；丢弃时为具体原因 */
  reason: string
  periodLayer: RecallPeriodLayer | null
  qualified: string[]
  unavailable: string[]
  belowThreshold: string[]
}

/** 召回候选池判定：按固定顺序逐道过滤，先命中先丢弃；通过者再算时段分层与标签三段拆解。
 * 顺序＝已购本广告 → 余量 → 商家资格 → 区域 →（时段分层）→ 标签级商品可用性。 */
export function evaluateRecallPool(candidates: RecallCandidate[], settings: RecallPoolSettings): RecallPoolRow[] {
  return candidates.map(candidate => {
    const tags = merchantTagBreakdown(candidate.tags, settings.merchantMinScore, candidate.availability)
    const base = { name: candidate.name, ...tags }
    if (!candidate.purchased) return { ...base, pass: false, reason: '未购本广告', periodLayer: null }
    if (!(candidate.remaining > 0)) return { ...base, pass: false, reason: '流量包余量不足', periodLayer: null }
    if (!candidate.displayable) return { ...base, pass: false, reason: '商家资格不允许展示（打烊不接收预定／已下架等）', periodLayer: null }
    if (settings.regionScope === 'tradeArea' && !candidate.inTradeArea) return { ...base, pass: false, reason: '不在用户所在商圈', periodLayer: null }
    if (settings.regionScope !== 'tradeArea' && !candidate.deliveryCovers) return { ...base, pass: false, reason: '超出配送范围', periodLayer: null }
    // 时段分层：当前时段层固定首位；其余按业务配置的补齐层顺序取首个命中层；
    // 全时段为固定层（包含辅营与相邻），未命中可配层的一律落入全时段层，不会因此被丢弃。
    if (!settings.mealPeriodPriorityEnabled) return { ...base, pass: true, reason: '进入候选池', periodLayer: null }
    const layers = settings.mealPeriodFallbackLayers ?? []
    const matched = candidate.period === settings.currentPeriod
      ? 'current'
      : layers.find(layer => layer === 'secondary'
        ? (candidate.secondaryPeriods ?? []).includes(settings.currentPeriod)
        : layer === 'adjacent' && settings.adjacentPeriods.includes(candidate.period)) ?? 'rest'
    return { ...base, pass: true, reason: '进入候选池', periodLayer: matched as RecallPeriodLayer }
  })
}

/** 覆盖率＝覆盖数÷用户达标偏好标签总数（百分数）；分母 0 记 0，封顶 100。 */
export function computeCoverage(covered: number, total: number): number {
  if (total <= 0) return 0
  return Math.min(100, (covered / total) * 100)
}

/** 衰减：steps=floor(t/decayDays)，score=max(0, initial−steps×decayPoints)。 */
export function computeDecay(initial: number, t: number, decayDays: number, decayPoints: number) {
  const steps = decayDays > 0 ? Math.floor(t / decayDays) : 0
  return { steps, score: Math.max(0, initial - steps * decayPoints) }
}

/** 计分事件：daysAgo＝距今天数（事件时间），points＝该笔已完成且未退款订单为该标签加的分数。 */
export interface ScoreEvent { daysAgo: number; points: number }

/** 滑动窗口有效分（窗口口径单一真源）：有效分＝min(cap, Σ 近 W 天加分)。
 * 滚动窗口按事件时间回看 [0, W)，出窗历史不计入有效分但保留于原始累计（raw）；
 * 线性衰减与闲置清理在窗口开启时被旁路（窗口即遗忘机制）。非法事件（非有限/非正分）不参与。 */
export function windowScore(events: readonly ScoreEvent[], windowDays: number, cap: number) {
  let inWindow = 0
  let outWindow = 0
  for (const event of events) {
    if (!Number.isFinite(event.daysAgo) || !Number.isFinite(event.points) || event.points <= 0 || event.daysAgo < 0) continue
    if (event.daysAgo < windowDays) inWindow += event.points
    else outWindow += event.points
  }
  const raw = inWindow + outWindow
  const effective = Math.min(cap, inWindow)
  return { raw, inWindow, outWindow, effective, capped: inWindow > cap }
}

/** 内容化供给画像标签权重（商家冷启动）：TF×IDF 归一突出有辨识度标签。 */
export interface ContentTagWeight { label: string; tf: number; idf: number; weight: number }

/** 内容化供给画像（商家冷启动）：从商品目录标准标签推导「潜在供给」画像，TF×IDF 归一。
 *  内容/行为分离：仅商家无成交有效标签时用内容画像参与匹配，不污染成交供给热度/tagHeat；成交积累后过渡到行为画像。
 *  tagCounts＝各标签在该商家商品中出现的商品数；totalProducts＝商家商品总数；idf＝可选逆文档频率（热度惩罚，防通用热标签霸榜），缺省 1。
 *  纯试算函数，不写库；真实推导在外部执行端。 */
export function contentTagProfile(tagCounts: Record<string, number>, totalProducts: number, idf?: Record<string, number>): ContentTagWeight[] {
  if (!Number.isFinite(totalProducts) || totalProducts <= 0) return []
  return Object.entries(tagCounts)
    .filter(([label, count]) => label.trim() !== '' && Number.isFinite(count) && count > 0)
    .map(([label, count]) => {
      const tf = count / totalProducts
      const idfValue = Number.isFinite(idf?.[label]) ? (idf as Record<string, number>)[label] : 1
      return { label, tf, idf: idfValue, weight: tf * idfValue }
    })
    .sort((a, b) => b.weight - a.weight || a.label.localeCompare(b.label))
}

/** 准空弱相关：仅按标签名集合算 Jaccard 重合度（不计有效分），承认弱相关但非零；只供探索预留内排序。 */
export function tagSetJaccard(userNames: string[], merchantNames: string[]): number {
  const a = new Set(userNames)
  const b = new Set(merchantNames)
  if (a.size === 0 || b.size === 0) return 0
  let inter = 0
  for (const x of a) if (b.has(x)) inter++
  const union = a.size + b.size - inter
  return union > 0 ? inter / union : 0
}

/** 相似度中间量与两族结果；rows 为参与计算的标签向量（调用方先按门槛过滤）。 */
export function computeSimilarity(rows: SimRow[], metric: string) {
  const dot = rows.reduce((s, r) => s + r.a * r.b, 0)
  const sumA2 = rows.reduce((s, r) => s + r.a * r.a, 0)
  const sumB2 = rows.reduce((s, r) => s + r.b * r.b, 0)
  const sumMin = rows.reduce((s, r) => s + Math.min(r.a, r.b), 0)
  const sumMax = rows.reduce((s, r) => s + Math.max(r.a, r.b), 0)
  const denom = Math.sqrt(sumA2) * Math.sqrt(sumB2)
  const cosine = denom > 0 ? dot / denom : 0
  const jaccard = sumMax > 0 ? sumMin / sumMax : 0
  return { dot, sumA2, sumB2, sumMin, sumMax, cosine, jaccard, value: metric === 'weightedJaccard' ? jaccard : cosine }
}

export interface RankNorms { match: number; traffic: number; quality: number; distance: number; remaining: number; tagHeat: number }
export interface RankInput { match: number; remaining: number; total: number; quality: number; distance: number; qualityKnown?: boolean; tagHeat?: number }
/** 自定义因子归一；剩余次数单独保留，消费预设不能误用比例或冷启动的方向。
 * 暂无评分不获得质量加分（记0），但不被过滤——付费资格与评分解耦。 */
export function normalizeRank(raw: RankInput, maxDistance: number, maxTagHeat = 0): RankNorms {
  const clamp = (v: number) => Math.min(1, Math.max(0, v))
  return {
    match: clamp(raw.match), remaining: raw.remaining,
    traffic: raw.total > 0 ? clamp(raw.remaining / raw.total) : 0,
    quality: raw.qualityKnown === false ? 0 : clamp(raw.quality / 5),
    distance: maxDistance > 0 ? 1 - clamp(raw.distance / maxDistance) : 0,
    tagHeat: maxTagHeat > 0 ? clamp((raw.tagHeat ?? 0) / maxTagHeat) : 0,
  }
}
/** 消耗优先按绝对剩余次数降序；自定义空选或非法选项不生成误导性的默认得分。 */
export function rankScore(preset: string, factors: string[], n: RankNorms): number | null {
  if (preset === 'matchFirst') return n.match
  if (preset === 'consumeFirst') return n.remaining
  if (preset !== 'custom' || !factors.length || factors.some(f => !['match', 'traffic', 'quality', 'distance', 'tagHeat'].includes(f))) return null
  const selected = [...new Set(factors)] as Array<'match' | 'traffic' | 'quality' | 'distance' | 'tagHeat'>
  return selected.reduce((sum, factor) => sum + n[factor], 0) / selected.length
}

/** 最终同分兜底的稳定随机分：同一商家在同一随机种子下结果固定，换种子后重新探索。 */
export function randomTieScore(id: string, seed = 0): number {
  let hash = Number.isFinite(seed) ? Math.trunc(seed) | 0 : 0
  for (let i = 0; i < id.length; i++) hash = Math.imul(hash ^ id.charCodeAt(i), 0x01000193)
  hash ^= hash >>> 16
  hash = Math.imul(hash, 0x85ebca6b)
  hash ^= hash >>> 13
  hash = Math.imul(hash, 0xc2b2ae35)
  hash ^= hash >>> 16
  return (hash >>> 0) / 0xffffffff
}

/** 无新增计数的天数单独计时，不被衰减任务更新时间重置；原始订单历史不删除。 */
export function decayState(initial: number, elapsed: number, period: number, points: number, idleDays: number, clearDays: number | null, minimum: number) {
  const decayed = computeDecay(initial, elapsed, period, points)
  const expired = clearDays !== null && clearDays > 0 && idleDays >= clearDays
  const score = expired ? 0 : decayed.score
  return { ...decayed, score, expired, qualified: score > 0 && score >= minimum }
}

export interface TrialMerchant { id: string; name: string; tags: TagScore[]; remaining: number; total: number; quality: number; distance: number; qualityKnown?: boolean; paid: boolean; category?: string }
export interface TrialSettings {
  userMinimum: number; merchantMinimum: number; coverageMinimum: number; metric: string;
  /** 缺省关闭，仅直接匹配相似度消费；协同和点击后推荐不读取此项。 */
  matchingIncludeSubthresholdTags?: boolean
  qualityPreference?: { enabled: boolean; line: number }; preset: string; factors: string[]; tieRule: string; direction: string; maxDistance: number
  /** 冷启动勾选维度（集合语义、无优先级）：距离/流量归一等权综合分，质量软优选；不传默认距离＋流量。 */
  coldStartDimensions?: readonly string[]
  /** 示例中由调用方给定的已展示/频控排除集合，不模拟真实计数。 */
  excludedMerchantIds?: readonly string[]
  /** 最终同分兜底的随机种子；同一轮试算保持稳定，重新随机时由调用方更换。 */
  randomSeed?: number
}

/** 两场景共用资格检查；样例必须明确标记已购本广告，不能把缺失资格当作已购。 */
function merchantExclusion(m: TrialMerchant, settings: TrialSettings): string {
  if (!m.id || ![m.remaining, m.total, m.distance].every(Number.isFinite) || m.total <= 0 || m.remaining < 0 || m.remaining > m.total || m.distance < 0
    || (m.qualityKnown !== false && (!Number.isFinite(m.quality) || m.quality < 0 || m.quality > 5))) return '样例数据无效'
  if (m.paid !== true) return '未购本广告，仅自然层可考虑'
  if (m.remaining === 0) return '剩余曝光次数已耗尽'
  if (!Number.isFinite(settings.maxDistance) || m.distance > settings.maxDistance) return '超出示例最大直线距离'
  if (settings.excludedMerchantIds?.includes(m.id)) return '已在本次排除集合中（已展示或频控）'
  return ''
}

const slotCount = (count: number) => Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0

export type ExplorationQuotaSourceId = 'collaborative' | 'quasiEmpty' | 'merchantColdStart'
export interface ExplorationQuotaSourceInput {
  id: ExplorationQuotaSourceId
  enabled: boolean
  mode: 'fill' | 'ratio' | 'fixed'
  ratio?: number | null
  slots?: number | null
  /** 为空表示未知候选数，只展示配额不模拟回补。 */
  candidates?: number | null
}
export interface ExplorationQuotaRow {
  id: ExplorationQuotaSourceId
  requested: number
  initialQuota: number
  finalSlots: number
  candidates: number | null
  note: string
}
export interface ExplorationQuotaResult {
  totalSlots: number
  capPercent: number
  capSlots: number
  requestedTotal: number
  reservedSlots: number
  matchSlots: number
  truncated: boolean
  rows: ExplorationQuotaRow[]
}

/** 三类探索来源统一配额试算：同以本广告总坑位 L 为分母，合计受共享上限 E 约束。
 * 固定优先级：用户协同 > 准空弱相关 > 商家冷启动；候选不足释放的名额先让给后续探索来源，再回匹配。 */
export function computeExplorationQuotas(totalSlots: number, capPercent: number | null | undefined, sources: ExplorationQuotaSourceInput[]): ExplorationQuotaResult {
  const total = slotCount(totalSlots)
  const cap = Number.isFinite(capPercent) ? Math.min(50, Math.max(10, Math.trunc(capPercent as number))) : 30
  const capSlots = Math.floor(total * cap / 100)
  const order: ExplorationQuotaSourceId[] = ['collaborative', 'quasiEmpty', 'merchantColdStart']
  const sourceMap = new Map(sources.map(source => [source.id, source]))
  const requested = new Map<ExplorationQuotaSourceId, number>()
  for (const id of order) {
    const source = sourceMap.get(id)
    if (!source?.enabled || source.mode === 'fill') {
      requested.set(id, 0)
    } else if (source.mode === 'fixed') {
      requested.set(id, Math.min(slotCount(source.slots ?? 0), total))
    } else {
      const ratio = Number.isFinite(source.ratio) ? Math.max(0, source.ratio as number) : 0
      requested.set(id, Math.floor(total * ratio / 100))
    }
  }
  let remaining = capSlots
  const initial = new Map<ExplorationQuotaSourceId, number>()
  for (const id of order) {
    const quota = Math.min(requested.get(id) ?? 0, remaining)
    initial.set(id, quota)
    remaining -= quota
  }
  const rows: ExplorationQuotaRow[] = order.map(id => {
    const source = sourceMap.get(id)
    const candidates = source?.candidates == null ? null : slotCount(source.candidates)
    const initialQuota = initial.get(id) ?? 0
    const finalSlots = candidates === null ? initialQuota : Math.min(initialQuota, candidates)
    return { id, requested: requested.get(id) ?? 0, initialQuota, finalSlots, candidates, note: '' }
  })
  let released = rows.reduce((sum, row) => sum + (row.initialQuota - row.finalSlots), 0)
  for (const row of rows) {
    const candidateCap = row.candidates === null ? row.requested : Math.min(row.requested, row.candidates)
    const extra = Math.min(released, Math.max(0, candidateCap - row.finalSlots))
    row.finalSlots += extra
    released -= extra
  }
  for (const row of rows) {
    const source = sourceMap.get(row.id)
    const notes: string[] = []
    if (!source?.enabled) notes.push('未开启')
    else if (source.mode === 'fill') notes.push('仅补缺口，不参与预留')
    else {
      if (row.requested > row.initialQuota) notes.push('共享上限按优先级裁剪')
      if (row.candidates !== null && row.candidates < row.initialQuota) notes.push('候选不足，名额回补后续/匹配')
      if (row.finalSlots > row.initialQuota) notes.push('承接其他来源回补')
      if (!notes.length) notes.push('按请求预留')
    }
    row.note = notes.join('；')
  }
  const reservedSlots = rows.reduce((sum, row) => sum + row.finalSlots, 0)
  return {
    totalSlots: total,
    capPercent: cap,
    capSlots,
    requestedTotal: rows.reduce((sum, row) => sum + row.requested, 0),
    reservedSlots,
    matchSlots: total - reservedSlots,
    truncated: rows.some(row => row.requested > row.initialQuota),
    rows,
  }
}

/** 冷启动层内软优选分组：启用且已评分达线者先，其余合格者后；不跨层、不作硬准入。 */
function coldQualityGroup(m: TrialMerchant, pref?: { enabled: boolean; line: number }): number {
  return pref?.enabled && m.qualityKnown !== false && m.quality >= pref.line ? 0 : 1
}

/** 兴趣匹配局部试算，返回过程与排除原因；不会假装已模拟时段、真实支付资格或曝光计数。
 * 质量不再硬过滤；覆盖率关闭时仍须至少一个共同达标标签。 */
export function evaluateInterestTrial(user: TagScore[], merchants: TrialMerchant[], settings: TrialSettings) {
  const prelim = merchants.map(m => {
    const match = matchOf(user, m.tags, settings.userMinimum, settings.merchantMinimum)
    const similarityRows = settings.matchingIncludeSubthresholdTags === true && !match.coldStart
      ? buildAllPositiveRows(user, m.tags) : match.rows
    const sim = computeSimilarity(similarityRows, settings.metric)
    // 命中标签热度：商家在「双方均达标」交集标签上的有效分之和，反映“卖得更好”的供给强度。
    const rawTagHeat = match.rows.reduce((s, r) => s + (r.a > 0 && r.b > 0 ? r.a : 0), 0)
    return { m, match, similarityRows, sim, rawTagHeat }
  })
  const maxTagHeat = Math.max(0, ...prelim.map(p => p.rawTagHeat))
  const results = prelim.map(({ m, match, similarityRows, sim, rawTagHeat }) => {
    const norm = normalizeRank({ ...m, match: sim.value, tagHeat: rawTagHeat }, settings.maxDistance, maxTagHeat)
    const score = match.coldStart ? 0 : rankScore(settings.preset, settings.factors, norm)
    let reason = merchantExclusion(m, settings)
    if (reason) { /* 资格不通过时，不用标签或评分原因覆盖它。 */ }
    else if (!match.coldStart && match.coveredCount === 0) reason = '没有双方达标的共同标签'
    else if (!match.coldStart && settings.coverageMinimum > 0 && match.coverage < settings.coverageMinimum) reason = '未达到最低覆盖比例'
    else if (score === null) reason = '排序策略未配置有效因子'
    return { m, match, similarityRows, sim, norm, score, reason, admitted: reason === '' }
  })
  // 冷启动综合分：勾选的距离/流量归一后等权平均；最大余量取本轮合格候选，避免被排除商家拉偏尺度。
  if (results.some(r => r.match.coldStart)) {
    const dims = settings.coldStartDimensions ?? ['distance', 'remainingTraffic']
    const maxRemaining = Math.max(0, ...results.filter(r => r.admitted).map(r => r.m.remaining))
    for (const r of results) {
      if (!r.match.coldStart) continue
      const parts: number[] = []
      if (dims.includes('distance')) parts.push(r.norm.distance)
      if (dims.includes('remainingTraffic')) {
        const ratio = maxRemaining > 0 ? Math.min(1, r.m.remaining / maxRemaining) : 0
        parts.push(settings.direction === 'lessFirst' ? 1 - ratio : ratio)
      }
      r.score = parts.length > 0 ? parts.reduce((s, x) => s + x, 0) / parts.length : 0
    }
  }
  const explorationScores = new Map(results.map(r => [r.m.id, randomTieScore(r.m.id, settings.randomSeed)]))
  const ranked = results.filter(r => r.admitted).sort((a, b) => {
    if (a.match.coldStart) {
      return coldQualityGroup(a.m, settings.qualityPreference) - coldQualityGroup(b.m, settings.qualityPreference)
        || (b.score ?? 0) - (a.score ?? 0)
    }
    return (b.score ?? 0) - (a.score ?? 0)
      || tieBreakOrder({ ...a.m, tagHeat: a.norm.tagHeat, match: a.norm.match }, { ...b.m, tagHeat: b.norm.tagHeat, match: b.norm.match }, settings.tieRule, 'moreFirst')
      || (explorationScores.get(a.m.id) ?? 0) - (explorationScores.get(b.m.id) ?? 0)
      || a.m.id.localeCompare(b.m.id)
  })
  return { results, ranked, rejected: results.filter(r => !r.admitted) }
}

/** purchased 为已过滤取消/全额退款的有效消费者成交商家 ID 集合，非广告销售订单。 */
export interface Neighbor { id: string; tags: TagScore[]; purchased: string[] }
export const MAX_NEIGHBORS = 20
/** 标签找邻居：用户×用户同门槛完整向量；排除零相似/未达门槛；取前 MAX_NEIGHBORS。
 * CF(u,m)=Σ sim(u,v)·I(v成交m) ÷ Σ sim(u,v)；同一邻居对同一商家只计一次支持。 */
export function collaborativeScores(user: TagScore[], neighbors: Neighbor[], opts: { currentUserId: string; userMinimum: number; metric: string; threshold: number }) {
  // 先按消费者 ID 去重、排除本人，再取邻居；重复记录不能占用多个邻居名额或支持票。
  const unique = new Map<string, Neighbor>()
  for (const n of neighbors) if (n.id && n.id !== opts.currentUserId && !unique.has(n.id)) unique.set(n.id, n)
  const valid = Boolean(opts.currentUserId) && Number.isFinite(opts.threshold) && opts.threshold >= 1 && opts.threshold <= 100
  const sims = (valid ? [...unique.values()] : [])
    .map(n => ({ n, sim: computeSimilarity(matchOf(user, n.tags, opts.userMinimum, opts.userMinimum).rows, opts.metric).value }))
    .filter(x => x.sim > 0 && x.sim * 100 + 1e-10 >= opts.threshold)
    .sort((a, b) => b.sim - a.sim)
    .slice(0, MAX_NEIGHBORS)
  const denom = sims.reduce((s, x) => s + x.sim, 0)
  const acc = new Map<string, { num: number; support: number }>()
  for (const x of sims) for (const store of new Set(x.n.purchased)) {
    if (!store) continue
    const e = acc.get(store) ?? { num: 0, support: 0 }
    e.num += x.sim; e.support += 1; acc.set(store, e)
  }
  return { neighbors: sims, denom,
    scores: [...acc.entries()].map(([store, e]) => ({ store, cf: denom > 0 ? e.num / denom : 0, support: e.support })).sort((a, b) => b.cf - a.cf) }
}

export type TrialSource = 'direct' | 'coldStart' | 'merchantSimilar' | 'userSimilar' | 'sameCategory'
export interface TrialCandidate { m: TrialMerchant; source: TrialSource; matchScore: number | null; score: number }

function uniqueCandidates(items: TrialCandidate[]): TrialCandidate[] {
  const seen = new Set<string>()
  return items.filter(item => {
    if (seen.has(item.m.id)) return false
    seen.add(item.m.id)
    return true
  })
}

/** 候补链的固定默认顺序：商家相似 → 用户协同 → 同类目（相似性强度递减、保量性递增）。
 *  仅在调用方未显式给出候补链时使用；显式给出空数组表示「不回补、缺口保留」。 */
export const SLOT_FALLBACK_ORDER: readonly TrialSource[] = ['merchantSimilar', 'userSimilar', 'sameCategory']

/** 取数方式：slot1／slot2＝命中该位优先来源；slot2Fallback＝第 2 位优先来源取不到、经候补链回补；fill＝仍有空位、按候补链补位。 */
export type SlotPickReason = 'slot1' | 'slot2' | 'slot2Fallback' | 'fill'
export interface SlotPick<T> { position: number; item: T; source: TrialSource; preferred: string | null; reason: SlotPickReason }
export interface SlotAllocationInput<T> {
  /** 各来源已排序候选池（来源内排序由调用方完成；本函数不跨来源混排）；
   *  可与 poolProvider 二选一：传 pools 为 eager，传 poolProvider 为懒求值（按需算某来源池）。 */
  pools?: ReadonlyArray<{ source: TrialSource; items: readonly T[] }>
  /** 懒求值供池器：仅当某来源未在 pools 中给出时按需调用（首次访问才算该池），填满 limit 即停，避免 eager 全算。 */
  poolProvider?: (source: TrialSource) => readonly T[]
  /** 本轮可插入数量上限（硬插入场景＝配置数量，不再受瀑布流坑位约束） */
  limit: number
  modes: readonly string[]
  slot1Source: string
  slot2Source: string
  /** 候补链：某位优先来源取不到时按此顺序回补；空数组＝不回补；缺省＝固定顺序。 */
  fallbackOrder?: readonly string[]
  /** 候选唯一标识（跨位去重键）；投流取 m.id，本页预览取 id。 */
  idOf: (item: T) => string
}
export interface SlotAllocationResult<T> { picks: SlotPick<T>[]; shortfall: number }

/** 按位取数 + 候补链（单一真源，投流点击后推荐与全域相似策略共用，位次语义不得各写一套）：
 *  ① 第 1 位只取 slot1 优先来源；② 第 2 位取 slot2 优先来源，取不到时按候补链回补（跳过已试过的 slot2）；
 *  ③ 仍有空位时按候补链顺序补满；④ 跨位按 idOf 去重；⑤ 候补链取不到则保留缺口，
 *  不复制商家、不放宽准入、不用自然流凑数。 */
export function allocateSlots<T>(input: SlotAllocationInput<T>): SlotAllocationResult<T> {
  const limit = slotCount(input.limit)
  const order = input.fallbackOrder ?? SLOT_FALLBACK_ORDER
  // 存量配置可能指向已取消勾选的来源：运行时回退到首个已启用来源，不空坑。
  const s1 = input.modes.includes(input.slot1Source) ? input.slot1Source : (input.modes[0] ?? 'merchantSimilar')
  const s2 = input.modes.includes(input.slot2Source) ? input.slot2Source : (input.modes[0] ?? 'merchantSimilar')
  const used = new Set<string>()
  const picks: SlotPick<T>[] = []
  const takeFrom = (source: string, preferred: string | null, reason: SlotPickReason): boolean => {
    const items = input.pools?.find(pool => pool.source === source)?.items ?? input.poolProvider?.(source as TrialSource) ?? []
    for (const item of items) {
      if (picks.length >= limit) return false
      const id = input.idOf(item)
      if (used.has(id)) continue
      picks.push({ position: picks.length + 1, item, source: source as TrialSource, preferred, reason })
      used.add(id)
      return true
    }
    return false
  }
  if (limit >= 1) takeFrom(s1, s1, 'slot1')
  if (limit >= 2 && !takeFrom(s2, s2, 'slot2')) {
    for (const source of order) if (source !== s2 && takeFrom(source, s2, 'slot2Fallback')) break
  }
  for (const source of order) {
    if (picks.length >= limit) break
    takeFrom(source, null, 'fill')
  }
  return { picks, shortfall: Math.max(0, limit - picks.length) }
}

/** 来源内按当前排序配置算分，来源间绝不把 CF 和商家相似度混成同一个排行榜。 */
function rankSource(items: Array<{ m: TrialMerchant; matchScore: number | null }>, source: TrialSource, settings: TrialSettings): TrialCandidate[] {
  const candidates = uniqueCandidates(items.flatMap(({ m, matchScore }) => {
    const norm = normalizeRank({ ...m, match: matchScore ?? 0 }, settings.maxDistance)
    const score = rankScore(settings.preset, settings.factors, norm)
    return score === null ? [] : [{ m, source, matchScore, score }]
  }))
  const explorationScores = new Map(candidates.map(item => [item.m.id, randomTieScore(item.m.id, settings.randomSeed)]))
  return candidates.sort((a, b) => b.score - a.score
    || tieBreakOrder({ ...a.m, match: a.matchScore ?? 0 }, { ...b.m, match: b.matchScore ?? 0 }, settings.tieRule, 'moreFirst')
    || (explorationScores.get(a.m.id) ?? 0) - (explorationScores.get(b.m.id) ?? 0)
    || a.m.id.localeCompare(b.m.id))
}

interface CollaborativeTrialInput {
  currentUserId: string; user: TagScore[]; neighbors: Neighbor[]; merchants: TrialMerchant[]
}
export interface MatchingTrialSettings extends TrialSettings {
  userSimilarEnabled: boolean; userSimilarThreshold: number; availableSlots: number
  /** fill＝直接匹配优先、协同只补缺口；ratio＝按比例预留（向下取整）；fixed＝预留指定坑位数。 */
  mode: string; ratio: number; slots?: number
}

/** 普通投流：先直接匹配，仅有缺口时尝试协同；无用户标签走冷启动，不套用点击后两家上限。
 * 调用方输入同一可用区域/餐段的商家集合；本函数不模拟跨时段补齐或自然流执行。 */
export function evaluateMatchingTrial(opts: CollaborativeTrialInput & { settings: MatchingTrialSettings }) {
  const { settings } = opts
  const direct = evaluateInterestTrial(opts.user, opts.merchants, settings)
  const coldStart = selectedTags(opts.user, settings.userMinimum).size === 0
  const limit = slotCount(settings.availableSlots)
  const primary = uniqueCandidates(direct.ranked.map(r => ({ m: r.m,
    source: coldStart ? 'coldStart' : 'direct', matchScore: coldStart ? null : r.sim.value, score: r.score ?? 0 })))
  // 比例模式即使直接匹配充足也要为协同预留配额；fill 模式仅在有缺口时计算协同。
  const cfNeeded = settings.userSimilarEnabled && !coldStart && (settings.mode === 'ratio' || settings.mode === 'fixed' || primary.length < limit)
  const cf = cfNeeded ? collaborativeScores(opts.user, opts.neighbors, {
    currentUserId: opts.currentUserId, userMinimum: settings.userMinimum, metric: settings.metric, threshold: settings.userSimilarThreshold,
  }) : null
  const scores = new Map(cf?.scores.map(s => [s.store, s.cf]) ?? [])
  const collabPool = rankSource(opts.merchants
    .filter(m => !merchantExclusion(m, settings) && (scores.get(m.id) ?? 0) > 0)
    .map(m => ({ m, matchScore: scores.get(m.id)! })), 'userSimilar', settings)
  // 预留配额：比例＝⌊L×r÷100⌋（向下取整）；固定＝指定坑位数（不超过 L）；直接匹配填其余，任一路不足回补另一路。
  const quota = cf
    ? (settings.mode === 'ratio' ? Math.floor(limit * settings.ratio / 100)
      : settings.mode === 'fixed' ? Math.min(slotCount(settings.slots ?? 0), limit)
      : 0)
    : 0
  let selCollab: TrialCandidate[]
  let selDirect: TrialCandidate[]
  if (quota > 0) {
    selCollab = collabPool.slice(0, quota)
    const usedC = new Set(selCollab.map(x => x.m.id))
    selDirect = primary.filter(x => !usedC.has(x.m.id)).slice(0, limit - selCollab.length)
    const usedD = new Set(selDirect.map(x => x.m.id))
    if (selDirect.length + selCollab.length < limit) {
      selCollab = [...selCollab, ...collabPool.filter(x => !usedC.has(x.m.id) && !usedD.has(x.m.id))
        .slice(0, limit - selDirect.length - selCollab.length)]
    }
  } else {
    selDirect = primary.slice(0, limit)
    const usedD = new Set(selDirect.map(x => x.m.id))
    selCollab = collabPool.filter(x => !usedD.has(x.m.id)).slice(0, limit - selDirect.length)
  }
  const selected = [...selDirect, ...selCollab]
  return { direct, primary, collaborative: selCollab, selected, cf, coldStart, limit, quota, shortfall: limit - selected.length }
}

export interface ClickTrialSettings extends TrialSettings {
  enabled: boolean; similarityThreshold: number; userSimilarThreshold: number; modes: string[]; anchorCategory?: string
  requestedCount: number; availableSlots: number; slot1Source: string; slot2Source: string
}
/** 点击后：按坑位选优先来源（第 1 位/第 2 位各选一个已勾选模式），合计≤2。
 * 某位来源无合格候选时按固定顺序回补其余已启用来源，不空坑；跨坑位按商家 ID 去重。 */
export function evaluateClickTrial(opts: CollaborativeTrialInput & { anchorMerchantId: string; anchorTags: TagScore[]; settings: ClickTrialSettings }) {
  const { settings } = opts
  const limit = settings.enabled ? Math.min(2, slotCount(settings.requestedCount), slotCount(settings.availableSlots)) : 0
  const order: TrialSource[] = ['merchantSimilar', 'userSimilar', 'sameCategory']
  const checked = opts.merchants.map(m => ({ m, reason: m.id === opts.anchorMerchantId ? '被点击商家不重复推荐' : merchantExclusion(m, settings) }))
  const eligible = checked.filter(x => !x.reason).map(x => x.m)
  const layers: Array<{ source: TrialSource; items: TrialCandidate[] }> = []
  const cf = settings.enabled && settings.modes.includes('userSimilar') ? collaborativeScores(opts.user, opts.neighbors, {
    currentUserId: opts.currentUserId, userMinimum: settings.userMinimum, metric: settings.metric, threshold: settings.userSimilarThreshold,
  }) : null
  if (settings.enabled && settings.modes.includes('merchantSimilar')) {
    layers.push({ source: 'merchantSimilar', items: rankSource(eligible
      .map(m => ({ m, matchScore: computeSimilarity(matchOf(opts.anchorTags, m.tags, settings.merchantMinimum, settings.merchantMinimum).rows, settings.metric).value }))
      .filter(x => x.matchScore > 0 && x.matchScore * 100 + 1e-10 >= settings.similarityThreshold), 'merchantSimilar', settings) })
  }
  if (settings.enabled && settings.modes.includes('userSimilar')) {
    const scores = new Map(cf?.scores.map(s => [s.store, s.cf]) ?? [])
    layers.push({ source: 'userSimilar', items: rankSource(eligible
      .filter(m => (scores.get(m.id) ?? 0) > 0).map(m => ({ m, matchScore: scores.get(m.id)! })), 'userSimilar', settings) })
  }
  if (settings.enabled && settings.modes.includes('sameCategory') && settings.anchorCategory) {
    layers.push({ source: 'sameCategory', items: rankSource(eligible
      .filter(m => m.category === settings.anchorCategory).map(m => ({ m, matchScore: null })), 'sameCategory', settings) })
  }
  const orderedLayers = order.flatMap(source => layers.filter(layer => layer.source === source))
  const combined = uniqueCandidates(orderedLayers.flatMap(l => l.items))
  // 位次与候补语义统一走 allocateSlots（单一真源）；投流未传候补链时按固定顺序，行为与历史一致。
  const { picks, shortfall } = allocateSlots<TrialCandidate>({
    pools: orderedLayers, limit, modes: settings.modes,
    slot1Source: settings.slot1Source, slot2Source: settings.slot2Source, idOf: item => item.m.id,
  })
  return { layers: orderedLayers, combined, selected: picks.map(pick => pick.item), cf, limit, shortfall, rejected: checked.filter(x => x.reason) }
}

export interface TieRaw { quality: number; distance: number; remaining: number; qualityKnown?: boolean; tagHeat?: number; match?: number }
/** 同分决胜：返回负数＝a 先、正数＝b 先、0＝仍同分（交由最终随机探索兜底）。与配置页 RANK_TIE_BREAK_OPTIONS 同口径。 */
export function tieBreakOrder(a: TieRaw, b: TieRaw, rule: string, direction: string): number {
  if (rule === 'quality') return (b.qualityKnown === false ? 0 : b.quality) - (a.qualityKnown === false ? 0 : a.quality)
  if (rule === 'distance') return a.distance - b.distance
  if (rule === 'trafficDirection') return direction === 'lessFirst' ? a.remaining - b.remaining : b.remaining - a.remaining
  if (rule === 'tagHeat') return (b.tagHeat ?? 0) - (a.tagHeat ?? 0)
  if (rule === 'match') return (b.match ?? 0) - (a.match ?? 0)
  return 0
}
