/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */

/** 口径算例的可执行回归：把 trafficFormulaSpec 里每条算例的输入喂给 trialCalcMath 的纯函数，
 * 断言结果与算例文本写出的数值一致。
 * 目的：口径（实现）与展示（算例文本）任一侧被改动而另一侧没跟上时，这里立刻变红。
 * 新增带 example / pairExample 的口径条目时，必须在 COVERED_EXAMPLES / COVERED_PAIR_EXAMPLES 登记，
 * 否则末尾的覆盖元测试会失败。 */
import { describe, expect, it } from 'vitest'
import { FORMULA_SPECS } from './trafficFormulaSpec'
import {
  buildAllPositiveRows, collaborativeScores, computeCoverage, computeDecay, computeExplorationQuotas,
  computeSimilarity, decayState, windowScore, evaluateClickTrial, evaluateInterestTrial, evaluateRecallPool, matchOf,
  normalizeRank, rankScore, tagSetJaccard, tieBreakOrder, type TagScore, type TrialMerchant,
} from './trialCalcMath'

/** 已在下方逐条复算的条目；新增算例时同步登记。 */
const COVERED_EXAMPLES = [
  'tagSets', 'coverage', 'cosine', 'jaccard', 'thresholdFilter', 'recallPool', 'truncationExemption',
  'decaySteps', 'decayScore', 'decayFinal', 'windowScore', 'rankTagHeat', 'scoreConsumeFirst', 'scoreCustom',
  'coldScore', 'quasiJaccard', 'cf', 'quota', 'clickLimit',
]
const COVERED_PAIR_EXAMPLES = ['cosine', 'jaccard']

/** tagSets / coverage / cosine / jaccard 共用的算例输入：θ_m = 50、θ_u = 10。 */
const USER_TAGS: TagScore[] = [{ label: '汉堡', score: 40 }, { label: '炸鸡', score: 15 }, { label: '甜品', score: 25 }]
const MERCHANT_TAGS: TagScore[] = [{ label: '汉堡', score: 120 }, { label: '炸鸡', score: 80 }, { label: '饮品', score: 30 }]

/** thresholdFilter / truncationExemption 共用的算例输入：θ_u = 10、θ_m = 50。 */
const USER_B: TagScore[] = [{ label: '汉堡', score: 100 }, { label: '沙拉', score: 12 }, { label: '薯条', score: 8 }]
const MERCHANT_B: TagScore[] = [{ label: '汉堡', score: 120 }, { label: '沙拉', score: 30 }, { label: '甜品', score: 20 }]

describe('口径算例与试算实现的一致性', () => {
  it('tagSets：两侧达标集合与算例一致', () => {
    const m = matchOf(USER_TAGS, MERCHANT_TAGS, 10, 50)
    expect(m.merchantSelCount).toBe(2)
    expect(m.userSelCount).toBe(3)
    expect(m.coveredCount).toBe(2)
    expect(m.coveredLabels).toEqual(['汉堡', '炸鸡'])
    expect(FORMULA_SPECS.tagSets.example?.result).toContain('A = {汉堡, 炸鸡}')
    expect(FORMULA_SPECS.tagSets.example?.result).toContain('B = {汉堡, 炸鸡, 甜品}')
  })

  it('coverage：分母只用用户侧、封顶 100、零分母记 0', () => {
    expect(computeCoverage(2, 3)).toBeCloseTo(66.6667, 3)
    expect(computeCoverage(0, 0)).toBe(0)
    expect(computeCoverage(5, 3)).toBe(100)
    expect(FORMULA_SPECS.coverage.example?.result).toContain('66.67%')
  })

  it('cosine / jaccard：算例向量复算与文本一致', () => {
    const sim = computeSimilarity(matchOf(USER_TAGS, MERCHANT_TAGS, 10, 50).rows, 'cosine')
    expect(sim.dot).toBe(6000)
    expect(sim.sumA2).toBe(20800)
    expect(sim.sumB2).toBe(2450)
    expect(sim.cosine).toBeCloseTo(0.8405, 4)
    expect(sim.jaccard).toBeCloseTo(0.2444, 4)
    expect(FORMULA_SPECS.cosine.example?.result).toContain('0.8405')
    expect(FORMULA_SPECS.jaccard.example?.result).toContain('0.2444')
  })

  it('cosine / jaccard：固定教学向量（pairExample）复算与文本一致', () => {
    const sim = computeSimilarity([
      { label: '汉堡', a: 60, b: 60 },
      { label: '炸鸡', a: 80, b: 80 },
      { label: '甜品', a: 0, b: 100 },
    ], 'cosine')
    expect(sim.dot).toBe(10000)
    expect(sim.sumA2).toBe(10000)
    expect(sim.sumB2).toBe(20000)
    expect(sim.cosine).toBeCloseTo(0.7071, 4)
    expect(sim.sumMin).toBe(140)
    expect(sim.sumMax).toBe(240)
    expect(sim.jaccard).toBeCloseTo(0.5833, 4)
    expect(FORMULA_SPECS.cosine.pairExample?.result).toContain('0.7071')
    expect(FORMULA_SPECS.jaccard.pairExample?.result).toContain('0.5833')
  })

  it('thresholdFilter：两侧门槛独立、覆盖率 50%', () => {
    const m = matchOf(USER_B, MERCHANT_B, 10, 50)
    expect(m.userSelCount).toBe(2)
    expect(m.merchantSelCount).toBe(1)
    expect(m.coveredCount).toBe(1)
    expect(m.coverage).toBeCloseTo(50, 10)
    expect(FORMULA_SPECS.thresholdFilter.example?.result).toContain('50%')
  })

  it('truncationExemption：开启只扩相似度维度，覆盖率不变', () => {
    const off = matchOf(USER_B, MERCHANT_B, 10, 50).rows
    const on = buildAllPositiveRows(USER_B, MERCHANT_B)
    expect(off.map(r => r.label)).toEqual(['汉堡', '沙拉'])
    expect(on.map(r => r.label)).toEqual(['汉堡', '沙拉', '薯条', '甜品'])
    expect(on.find(r => r.label === '沙拉')).toEqual({ label: '沙拉', a: 30, b: 12 })
    expect(on.find(r => r.label === '薯条')).toEqual({ label: '薯条', a: 0, b: 8 })
    expect(on.find(r => r.label === '甜品')).toEqual({ label: '甜品', a: 20, b: 0 })
    expect(matchOf(USER_B, MERCHANT_B, 10, 50).coverage).toBeCloseTo(50, 10)
    expect(FORMULA_SPECS.truncationExemption.example?.result).toContain('覆盖率不变')
  })

  it('recallPool：过滤顺序、时段分层与商品下架标签截断', () => {
    const rows = evaluateRecallPool([
      { name: '甲', purchased: true, remaining: 900, displayable: true, inTradeArea: true, deliveryCovers: true, period: '午餐', tags: [{ label: '汉堡', score: 120 }, { label: '沙拉', score: 30 }] },
      { name: '乙', purchased: true, remaining: 800, displayable: false, inTradeArea: true, deliveryCovers: true, period: '午餐', tags: [{ label: '汉堡', score: 200 }] },
      { name: '丙', purchased: true, remaining: 700, displayable: true, inTradeArea: true, deliveryCovers: true, period: '晚餐', tags: [{ label: '汉堡', score: 90 }], availability: { 汉堡: false } },
    ], { regionScope: 'delivery', mealPeriodPriorityEnabled: true, mealPeriodFallbackLayers: [], currentPeriod: '午餐', adjacentPeriods: [], merchantMinScore: 50 })
    expect(rows[0]).toMatchObject({ name: '甲', pass: true, periodLayer: 'current', qualified: ['汉堡'], belowThreshold: ['沙拉'] })
    expect(rows[1]).toMatchObject({ name: '乙', pass: false })
    expect(rows[2]).toMatchObject({ name: '丙', pass: true, periodLayer: 'rest', qualified: [], unavailable: ['汉堡'] })
    const result = FORMULA_SPECS.recallPool.example?.result ?? ''
    expect(result).toContain('甲（当前时段层）')
    expect(result).toContain('丙（其余时段层')
    expect(result).toContain('乙（资格不允许展示）')
  })

  it('decaySteps / decayScore / decayFinal：衰减与无新增清理', () => {
    expect(computeDecay(120, 25, 7, 1)).toEqual({ steps: 3, score: 117 })
    expect(decayState(120, 25, 7, 1, 3, 30, 50)).toMatchObject({ steps: 3, score: 117, expired: false, qualified: true })
    expect(decayState(120, 40, 7, 1, 31, 30, 50)).toMatchObject({ steps: 5, score: 0, expired: true, qualified: false })
    expect(FORMULA_SPECS.decaySteps.example?.result).toContain('steps = 3')
    expect(FORMULA_SPECS.decayScore.example?.result).toContain('117')
    expect(FORMULA_SPECS.decayFinal.example?.result).toContain('117')
    expect(FORMULA_SPECS.decayFinal.example?.result).toContain('score_final = 0')
  })

  it('windowScore：窗口内加分按单标签上限截断，出窗历史归零（与算例文本一致）', () => {
    const fried = windowScore([{ daysAgo: 40, points: 50000 }], 30, 50000)
    const wings = windowScore([{ daysAgo: 5, points: 300 }], 30, 50000)
    expect(fried.effective).toBe(0)
    expect(wings.effective).toBe(300)
    // 现行线性衰减对照：炸鸡 40 天仍主导（50000 − ⌊40÷7⌋×1 = 49995）
    expect(decayState(50000, 40, 7, 1, 0, 30, 0).score).toBe(49995)
    expect(FORMULA_SPECS.windowScore.example?.steps.join(' ')).toContain('49995')
    expect(FORMULA_SPECS.windowScore.example?.result).toContain('翻转')
  })

  it('rankTagHeat：交集标签商家有效分之和的归一', () => {
    const base = { match: 0, remaining: 0, total: 1, quality: 0, distance: 0 }
    expect(normalizeRank({ ...base, tagHeat: 1200 }, 0, 1200).tagHeat).toBe(1)
    expect(normalizeRank({ ...base, tagHeat: 900 }, 0, 1200).tagHeat).toBeCloseTo(0.75, 10)
    expect(normalizeRank({ ...base, tagHeat: 900 }, 0, 0).tagHeat).toBe(0)
    expect(FORMULA_SPECS.rankTagHeat.example?.result).toContain('1.0000')
    expect(FORMULA_SPECS.rankTagHeat.example?.result).toContain('0.7500')
  })

  it('scoreConsumeFirst：按剩余绝对次数比较，同分走质量分决胜', () => {
    const a = normalizeRank({ match: 0, remaining: 800, total: 1000, quality: 4.2, distance: 1 }, 5)
    const b = normalizeRank({ match: 0, remaining: 800, total: 1000, quality: 4.6, distance: 1 }, 5)
    expect(rankScore('consumeFirst', [], a)).toBe(800)
    expect(rankScore('consumeFirst', [], b)).toBe(800)
    expect(tieBreakOrder({ quality: 4.2, distance: 1, remaining: 800 }, { quality: 4.6, distance: 1, remaining: 800 }, 'quality', 'moreFirst')).toBeGreaterThan(0)
    expect(FORMULA_SPECS.scoreConsumeFirst.example?.result).toContain('B 排在 A 之前')
  })

  it('scoreCustom：勾选因子各自归一后等权平均', () => {
    const factors = ['match', 'quality', 'distance']
    const jia = normalizeRank({ match: 0.8405, remaining: 0, total: 1, quality: 4.5, distance: 1.2 }, 5)
    const yi = normalizeRank({ match: 0.8, remaining: 0, total: 1, quality: 4.8, distance: 0.9 }, 5)
    expect(jia.quality).toBeCloseTo(0.9, 10)
    expect(jia.distance).toBeCloseTo(0.76, 10)
    expect(yi.quality).toBeCloseTo(0.96, 10)
    expect(yi.distance).toBeCloseTo(0.82, 10)
    expect(rankScore('custom', factors, jia)).toBeCloseTo(0.8335, 4)
    expect(rankScore('custom', factors, yi)).toBeCloseTo(0.86, 4)
    expect(rankScore('custom', [], jia)).toBeNull()
    expect(FORMULA_SPECS.scoreCustom.example?.result).toContain('0.8600 > 0.8335')
  })

  it('coldScore：冷启动维度等权平均，R_max 取本轮合格候选的最大剩余次数', () => {
    const merchants: TrialMerchant[] = [
      { id: '甲', name: '甲', tags: [], remaining: 600, total: 1000, quality: 3, distance: 1, paid: true },
      { id: '乙', name: '乙', tags: [], remaining: 900, total: 1000, quality: 3, distance: 3, paid: true },
    ]
    const { results } = evaluateInterestTrial([], merchants, {
      userMinimum: 10, merchantMinimum: 50, coverageMinimum: 0, metric: 'cosine',
      preset: 'matchFirst', factors: [], tieRule: 'quality', direction: 'moreFirst', maxDistance: 5,
      coldStartDimensions: ['distance', 'remainingTraffic'],
    })
    const jia = results.find(r => r.m.id === '甲')
    const yi = results.find(r => r.m.id === '乙')
    expect(jia?.match.coldStart).toBe(true)
    expect(jia?.norm.distance).toBeCloseTo(0.8, 10)
    expect(yi?.norm.distance).toBeCloseTo(0.4, 10)
    expect(jia?.score).toBeCloseTo(0.7333, 4)
    expect(yi?.score).toBeCloseTo(0.7, 4)
    expect(FORMULA_SPECS.coldScore.example?.input).toContain('R_max = 900')
    expect(FORMULA_SPECS.coldScore.example?.steps.join(' ')).toContain('0.7333')
  })

  it('quasiJaccard：只比标签名集合，不计有效分', () => {
    expect(tagSetJaccard(['汉堡', '薯条'], ['汉堡', '薯条', '可乐'])).toBeCloseTo(0.6667, 4)
    expect(tagSetJaccard([], ['汉堡'])).toBe(0)
    expect(FORMULA_SPECS.quasiJaccard.example?.result).toContain('0.667')
  })

  it('cf：邻居门槛过滤与协同得分分子分母', () => {
    // 邻居标签分取小数以精确凑出算例的 0.80 / 0.65 / 0.40；userMinimum 放到 0.01 以免门槛先把这些分值过滤掉。
    const user: TagScore[] = [{ label: 'A', score: 1 }]
    const neighbors = [
      { id: 'v1', tags: [{ label: 'A', score: 4 }, { label: 'B', score: 3 }], purchased: ['M1', 'M2'] },
      { id: 'v2', tags: [{ label: 'A', score: 0.8553 }, { label: 'B', score: 1 }], purchased: ['M1'] },
      { id: 'v3', tags: [{ label: 'A', score: 0.43644 }, { label: 'B', score: 1 }], purchased: ['M3'] },
    ]
    const { neighbors: sims, denom, scores } = collaborativeScores(user, neighbors, {
      currentUserId: 'u', userMinimum: 0.01, metric: 'cosine', threshold: 60,
    })
    expect(sims.map(s => s.n.id)).toEqual(['v1', 'v2'])
    expect(sims[0].sim).toBeCloseTo(0.8, 3)
    expect(sims[1].sim).toBeCloseTo(0.65, 3)
    expect(denom).toBeCloseTo(1.45, 3)
    expect(scores.find(s => s.store === 'M1')?.cf).toBeCloseTo(1, 3)
    expect(scores.find(s => s.store === 'M2')?.cf).toBeCloseTo(0.5517, 3)
    expect(scores.find(s => s.store === 'M3')).toBeUndefined()
    expect(FORMULA_SPECS.cf.example?.result).toContain('0.5517')
  })

  it('quota：比例预留向下取整并受共享上限约束', () => {
    const r = computeExplorationQuotas(5, 30, [{ id: 'collaborative', enabled: true, mode: 'ratio', ratio: 30, candidates: 2 }])
    expect(r.capSlots).toBe(1)
    expect(r.rows[0].requested).toBe(1)
    expect(r.rows[0].finalSlots).toBe(1)
    expect(r.matchSlots).toBe(4)
    expect(FORMULA_SPECS.quota.example?.steps.join(' ')).toContain('Q = ⌊5 × 30 ÷ 100⌋ = ⌊1.5⌋ = 1')
  })

  it('clickLimit：回插数量取 2、配置数量与坑位数的最小值，候选不足时保留缺口', () => {
    const trial = evaluateClickTrial({
      currentUserId: 'u', user: [], neighbors: [], anchorMerchantId: 'A', anchorTags: [], merchants: [],
      settings: {
        userMinimum: 10, merchantMinimum: 50, coverageMinimum: 0, metric: 'cosine',
        preset: 'matchFirst', factors: [], tieRule: 'quality', direction: 'moreFirst', maxDistance: 5,
        enabled: true, similarityThreshold: 60, userSimilarThreshold: 60, modes: [],
        requestedCount: 2, availableSlots: 2, slot1Source: 'merchantSimilar', slot2Source: 'userSimilar',
      },
    })
    expect(trial.limit).toBe(2)
    expect(trial.selected).toHaveLength(0)
    expect(trial.shortfall).toBe(2)
    expect(FORMULA_SPECS.clickLimit.example?.steps.join(' ')).toContain('L = min(2, 2, 2) = 2')
  })

  it('覆盖元测试：每条带算例的口径条目都已登记复算断言', () => {
    const withExample = Object.values(FORMULA_SPECS).filter(s => s.example).map(s => s.id)
    const withPairExample = Object.values(FORMULA_SPECS).filter(s => s.pairExample).map(s => s.id)
    expect(withExample.filter(id => !COVERED_EXAMPLES.includes(id))).toEqual([])
    expect(withPairExample.filter(id => !COVERED_PAIR_EXAMPLES.includes(id))).toEqual([])
  })
})