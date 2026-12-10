/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import i18n from '@/i18n'
import { TRAFFIC_FIELDS, type TrafficAlgorithmValues, type TrafficFieldName } from './config'

/** 只组织规则视图，不计算候选、不模拟线上执行。依据：sections.tsx / trialCalcMath.ts。
 * 公式、符号表与标准算例统一由 trafficFormulaSpec.ts 提供，本文件不再保存公式文本，避免与文档漂移。
 * 标签来源、行为反馈与标签更新三层依据全局「标签计分策略」页面已保存的口径，不在算法内新增计分规则。
 * 文案统一走 i18n（recommend.trafficPanorama 命名空间）；key 一律写字面量，动态拼接的 key 不在
 * check:i18n 的引用解析射程内，会变成无人看守的缺口。 */
export type PanoramaModuleId = 'sourceMerchant' | 'sourceUser' | 'recall' | 'tags' | 'vector' | 'coverage' | 'cosine' | 'jaccard' | 'ranking' | 'output' | 'frequency' | 'rejected' | 'cold' | 'merchantCold' | 'quasiEmpty' | 'collaborative' | 'fallback' | 'feedbackOrder' | 'feedbackFavorite' | 'feedbackBoundary' | 'lifecycleAdd' | 'lifecycleDecay' | 'lifecycleReadmit'
/** 只给符号与策略字段名，不复制策略取值，避免在算法内形成私有计分配置。 */
export interface PanoramaPolicyRef { symbol: string; field: string; meaning: string }
export interface PanoramaModule {
  id: PanoramaModuleId
  title: string
  summary: string
  params: string
  condition: string
  badge?: string
  /** 徽标是否高亮；与文案解耦，避免翻译后靠字符串比较判定样式。 */
  badgeTone?: 'selected'
  fields: TrafficFieldName[]
  details: { title: string; text: string }[]
  /** 引用全局「标签计分策略」字段；缺省表示本模块不涉及计分参数。 */
  policyRefs?: PanoramaPolicyRef[]
  /** 行为 → 标签变化对照，仅用于只读说明。 */
  matrix?: { caption: string; headers: string[]; rows: string[][] }
  /** 详情入口文案；缺省沿用「查看公式詳情」，规则卡使用「查看規則與算例」。 */
  detailLabel?: string
}
export type PanoramaLayerId = 'source' | 'admission' | 'tags' | 'matching' | 'ranking' | 'output' | 'feedback' | 'lifecycle'
export interface PanoramaLayer {
  id: PanoramaLayerId
  number: string
  title: string
  english: string
  summary: string
  modules: PanoramaModuleId[]
  flow: string
  /** 本层之后的手递说明；缺省沿用 flow，避免输出契约与层间箭头重复同一句。 */
  handoff?: string
}
/** 层级序号按稳定 ID 固定：层间提示、导航与详情标题都从这张表派生，增删层后不会出现硬编码编号漂移。 */
const LAYER_NUMBERS: Record<PanoramaLayerId, string> = {
  source: '01', admission: '02', tags: '03', matching: '04', ranking: '05', output: '06', feedback: '07', lifecycle: '08',
}
export const layerNumber = (id: PanoramaLayerId): string => LAYER_NUMBERS[id]

/** 层级结构与文案一起按当前语言生成。
 * language 只用于让调用方的 useMemo 依赖语言变化（取值统一走模块级 i18n.t），传空即当前语言。 */
export function buildPanoramaLayers(_language?: string): PanoramaLayer[] {
  return [
    { id: 'source', number: LAYER_NUMBERS.source, title: i18n.t('recommend.trafficPanorama.layers.source.title'), english: 'TAG ORIGIN',
      summary: i18n.t('recommend.trafficPanorama.layers.source.summary'),
      modules: ['sourceMerchant', 'sourceUser'], flow: i18n.t('recommend.trafficPanorama.layers.source.flow') },
    { id: 'admission', number: LAYER_NUMBERS.admission, title: i18n.t('recommend.trafficPanorama.layers.admission.title'), english: 'ELIGIBILITY',
      summary: i18n.t('recommend.trafficPanorama.layers.admission.summary'),
      modules: ['recall', 'tags', 'rejected'], flow: i18n.t('recommend.trafficPanorama.layers.admission.flow') },
    { id: 'tags', number: LAYER_NUMBERS.tags, title: i18n.t('recommend.trafficPanorama.layers.tags.title'), english: 'TAG COMPUTATION',
      summary: i18n.t('recommend.trafficPanorama.layers.tags.summary'),
      modules: ['vector', 'coverage'], flow: i18n.t('recommend.trafficPanorama.layers.tags.flow') },
    { id: 'matching', number: LAYER_NUMBERS.matching, title: i18n.t('recommend.trafficPanorama.layers.matching.title'), english: 'SIMILARITY & MATCHING',
      summary: i18n.t('recommend.trafficPanorama.layers.matching.summary'),
      modules: ['cosine', 'jaccard', 'collaborative'], flow: i18n.t('recommend.trafficPanorama.layers.matching.flow') },
    { id: 'ranking', number: LAYER_NUMBERS.ranking, title: i18n.t('recommend.trafficPanorama.layers.ranking.title'), english: 'RANKING STRATEGY',
      summary: i18n.t('recommend.trafficPanorama.layers.ranking.summary'),
      modules: ['ranking', 'cold', 'merchantCold', 'quasiEmpty'], flow: i18n.t('recommend.trafficPanorama.layers.ranking.flow') },
    { id: 'output', number: LAYER_NUMBERS.output, title: i18n.t('recommend.trafficPanorama.layers.output.title'), english: 'RESULT & DELIVERY',
      summary: i18n.t('recommend.trafficPanorama.layers.output.summary'),
      modules: ['output', 'frequency', 'fallback'], flow: i18n.t('recommend.trafficPanorama.layers.output.flow'),
      handoff: i18n.t('recommend.trafficPanorama.layers.output.handoff', { feedback: layerNumber('feedback') }) },
    { id: 'feedback', number: LAYER_NUMBERS.feedback, title: i18n.t('recommend.trafficPanorama.layers.feedback.title'), english: 'BEHAVIOR FEEDBACK',
      summary: i18n.t('recommend.trafficPanorama.layers.feedback.summary'),
      modules: ['feedbackOrder', 'feedbackFavorite', 'feedbackBoundary'], flow: i18n.t('recommend.trafficPanorama.layers.feedback.flow') },
    { id: 'lifecycle', number: LAYER_NUMBERS.lifecycle, title: i18n.t('recommend.trafficPanorama.layers.lifecycle.title'), english: 'TAG LIFECYCLE',
      summary: i18n.t('recommend.trafficPanorama.layers.lifecycle.summary'),
      modules: ['lifecycleAdd', 'lifecycleDecay', 'lifecycleReadmit'], flow: i18n.t('recommend.trafficPanorama.layers.lifecycle.flow') },
  ]
}

/** 不用默认值覆盖显式空值：从表单进入时，未填写的参数必须显示待配置。 */
export function panoramaValue(values: Partial<TrafficAlgorithmValues>, name: TrafficFieldName): string {
  const field = TRAFFIC_FIELDS[name]
  const value = values[name]
  if (value == null) return i18n.t('recommend.trafficPanorama.value.pending')
  if (typeof value === 'boolean') return value ? i18n.t('recommend.trafficPanorama.value.on') : i18n.t('recommend.trafficPanorama.value.off')
  const label = (item: string) => field.options?.find(option => option.value === item)?.label ?? item
  if (Array.isArray(value)) return value.length ? value.map(label).join('、') : i18n.t('recommend.trafficPanorama.value.none')
  if (typeof value === 'string') return label(value)
  return `${value}${field.unit ? ` ${field.unit}` : ''}`
}

/** 徽标与详情入口用共享 key：同类徽标在多个模块重复出现，拆成按模块的 key 只会增加翻译维护成本。 */
const RULE_DETAIL_LABEL = () => i18n.t('recommend.trafficPanorama.ui.detailRules')

export function buildPanoramaModules(values: Partial<TrafficAlgorithmValues>, _language?: string): PanoramaModule[] {
  const value = (name: TrafficFieldName) => panoramaValue(values, name)
  const coverageOn = values.coverageFilterEnabled === true
  const truncationExempt = values.matchingIncludeSubthresholdTags === true
  const metric = values.similarityMetric
  return [
    {
      id: 'recall', title: i18n.t('recommend.trafficPanorama.modules.recall.title'),
      summary: i18n.t('recommend.trafficPanorama.modules.recall.summary'),
      params: i18n.t('recommend.trafficPanorama.modules.recall.params', { region: value('coldStartRegionScope'), meal: value('mealPeriodPriorityEnabled') }),
      condition: i18n.t('recommend.trafficPanorama.modules.recall.condition'),
      fields: ['recallMerchantScope', 'coldStartRegionScope', 'mealPeriodPriorityEnabled', 'mealPeriodFallback', 'statusOpen', 'statusRest', 'statusOverwhelmed', 'statusClosed', 'statusClosedReservation', 'soldOutFilterEnabled', 'consistencyCheckInterval', 'productCheckInterval'],
      details: [
        { title: i18n.t('recommend.trafficPanorama.modules.recall.details.d1.title'), text: i18n.t('recommend.trafficPanorama.modules.recall.details.d1.text') },
        { title: i18n.t('recommend.trafficPanorama.modules.recall.details.d2.title'), text: i18n.t('recommend.trafficPanorama.modules.recall.details.d2.text') },
        { title: i18n.t('recommend.trafficPanorama.modules.recall.details.d3.title'), text: i18n.t('recommend.trafficPanorama.modules.recall.details.d3.text') },
        { title: i18n.t('recommend.trafficPanorama.modules.recall.details.d4.title'), text: i18n.t('recommend.trafficPanorama.modules.recall.details.d4.text') },
      ],
    },
    {
      id: 'tags', title: i18n.t('recommend.trafficPanorama.modules.tags.title'),
      summary: i18n.t('recommend.trafficPanorama.modules.tags.summary'),
      params: i18n.t('recommend.trafficPanorama.modules.tags.params', { u: value('userPreferenceMinScore'), m: value('merchantPreferenceMinScore') }),
      condition: i18n.t('recommend.trafficPanorama.modules.tags.condition'),
      fields: ['userPreferenceMinScore', 'merchantPreferenceMinScore'],
      details: [
        { title: i18n.t('recommend.trafficPanorama.modules.tags.details.d1.title'), text: i18n.t('recommend.trafficPanorama.modules.tags.details.d1.text', { source: layerNumber('source') }) },
        { title: i18n.t('recommend.trafficPanorama.modules.tags.details.d2.title'), text: i18n.t('recommend.trafficPanorama.modules.tags.details.d2.text') },
        { title: i18n.t('recommend.trafficPanorama.modules.tags.details.d3.title'), text: truncationExempt ? i18n.t('recommend.trafficCfg.truncation.boundaryBody') : i18n.t('recommend.trafficPanorama.modules.tags.details.d3.text') },
        { title: i18n.t('recommend.trafficPanorama.modules.tags.details.d4.title'), text: i18n.t('recommend.trafficPanorama.modules.tags.details.d4.text') },
      ],
    },
    {
      id: 'vector', title: i18n.t('recommend.trafficPanorama.modules.vector.title'),
      summary: truncationExempt ? i18n.t('recommend.trafficCfg.truncation.summaryOn') : i18n.t('recommend.trafficPanorama.modules.vector.summary'),
      params: truncationExempt ? i18n.t('recommend.trafficCfg.truncation.summaryOn') : i18n.t('recommend.trafficCfg.truncation.summaryOff'),
      condition: i18n.t('recommend.trafficPanorama.modules.vector.condition', { ranking: layerNumber('ranking') }),
      fields: ['matchingIncludeSubthresholdTags'],
      details: [
        { title: i18n.t('recommend.trafficPanorama.modules.vector.details.d1.title'), text: truncationExempt ? i18n.t('recommend.trafficCfg.truncation.onBody') : i18n.t('recommend.trafficPanorama.modules.vector.details.d1.text') },
        { title: i18n.t('recommend.trafficPanorama.modules.vector.details.d2.title'), text: i18n.t('recommend.trafficPanorama.modules.vector.details.d2.text') },
        { title: i18n.t('recommend.trafficPanorama.modules.vector.details.d3.title'), text: truncationExempt ? i18n.t('recommend.trafficCfg.truncation.sourceBody') : i18n.t('recommend.trafficPanorama.modules.vector.details.d3.text', { source: layerNumber('source'), lifecycle: layerNumber('lifecycle') }) },
      ],
    },
    {
      id: 'coverage', title: i18n.t('recommend.trafficPanorama.modules.coverage.title'),
      summary: i18n.t('recommend.trafficPanorama.modules.coverage.summary'),
      params: coverageOn ? i18n.t('recommend.trafficPanorama.modules.coverage.paramsOn', { threshold: value('matchThreshold') })
        : values.coverageFilterEnabled === false ? i18n.t('recommend.trafficPanorama.modules.coverage.paramsOff')
          : i18n.t('recommend.trafficPanorama.modules.coverage.paramsPending'),
      condition: i18n.t('recommend.trafficPanorama.modules.coverage.condition'),
      fields: ['coverageFilterEnabled', 'matchThreshold'],
      details: [
        { title: i18n.t('recommend.trafficPanorama.modules.coverage.details.d1.title'), text: i18n.t('recommend.trafficPanorama.modules.coverage.details.d1.text') },
        { title: i18n.t('recommend.trafficPanorama.modules.coverage.details.d2.title'), text: i18n.t('recommend.trafficPanorama.modules.coverage.details.d2.text') },
        { title: i18n.t('recommend.trafficPanorama.modules.coverage.details.d3.title'), text: i18n.t('recommend.trafficPanorama.modules.coverage.details.d3.text') },
        { title: i18n.t('recommend.trafficPanorama.modules.coverage.details.d4.title'), text: i18n.t('recommend.trafficPanorama.modules.coverage.details.d4.text') },
      ],
    },
    {
      id: 'cosine', title: i18n.t('recommend.trafficPanorama.modules.cosine.title'),
      badge: metric === 'cosine' ? i18n.t('recommend.trafficPanorama.badges.selected') : i18n.t('recommend.trafficPanorama.badges.optional'), badgeTone: metric === 'cosine' ? 'selected' : undefined,
      summary: i18n.t('recommend.trafficPanorama.modules.cosine.summary'),
      params: i18n.t('recommend.trafficPanorama.modules.cosine.params', { metric: value('similarityMetric') }),
      condition: i18n.t('recommend.trafficPanorama.modules.cosine.condition'),
      fields: ['similarityMetric'],
      details: [
        { title: i18n.t('recommend.trafficPanorama.modules.cosine.details.d1.title'), text: truncationExempt ? i18n.t('recommend.trafficCfg.truncation.onBody') : i18n.t('recommend.trafficPanorama.modules.cosine.details.d1.text') },
        { title: i18n.t('recommend.trafficPanorama.modules.cosine.details.d2.title'), text: i18n.t('recommend.trafficPanorama.modules.cosine.details.d2.text') },
      ],
    },
    {
      id: 'jaccard', title: i18n.t('recommend.trafficPanorama.modules.jaccard.title'),
      badge: metric === 'weightedJaccard' ? i18n.t('recommend.trafficPanorama.badges.selected') : i18n.t('recommend.trafficPanorama.badges.optional'), badgeTone: metric === 'weightedJaccard' ? 'selected' : undefined,
      summary: i18n.t('recommend.trafficPanorama.modules.jaccard.summary'),
      params: i18n.t('recommend.trafficPanorama.modules.jaccard.params', { metric: value('similarityMetric') }),
      condition: i18n.t('recommend.trafficPanorama.modules.jaccard.condition'),
      fields: ['similarityMetric'],
      details: [
        { title: i18n.t('recommend.trafficPanorama.modules.jaccard.details.d1.title'), text: truncationExempt ? i18n.t('recommend.trafficCfg.truncation.onBody') : i18n.t('recommend.trafficPanorama.modules.jaccard.details.d1.text') },
        { title: i18n.t('recommend.trafficPanorama.modules.jaccard.details.d2.title'), text: i18n.t('recommend.trafficPanorama.modules.jaccard.details.d2.text') },
      ],
    },
    {
      id: 'ranking', title: i18n.t('recommend.trafficPanorama.modules.ranking.title'),
      summary: i18n.t('recommend.trafficPanorama.modules.ranking.summary'),
      params: i18n.t('recommend.trafficPanorama.modules.ranking.params', { preset: value('rankPreset'), tie: value('rankTieBreak') }),
      condition: i18n.t('recommend.trafficPanorama.modules.ranking.condition'),
      fields: ['rankPreset', ...(values.rankPreset === 'custom' ? ['rankFactors' as const] : []), 'rankTieBreak'],
      details: [
        { title: i18n.t('recommend.trafficPanorama.modules.ranking.details.d1.title'), text: i18n.t('recommend.trafficPanorama.modules.ranking.details.d1.text') },
        { title: i18n.t('recommend.trafficPanorama.modules.ranking.details.d2.title'), text: i18n.t('recommend.trafficPanorama.modules.ranking.details.d2.text') },
        { title: i18n.t('recommend.trafficPanorama.modules.ranking.details.d3.title'), text: i18n.t('recommend.trafficPanorama.modules.ranking.details.d3.text') },
        { title: i18n.t('recommend.trafficPanorama.modules.ranking.details.d4.title'), text: i18n.t('recommend.trafficPanorama.modules.ranking.details.d4.text') },
      ],
    },
    {
      id: 'output', title: i18n.t('recommend.trafficPanorama.modules.output.title'),
      summary: i18n.t('recommend.trafficPanorama.modules.output.summary'),
      params: values.matchingUserSimilarEnabled ? i18n.t('recommend.trafficPanorama.modules.output.paramsCollab', { mode: value('matchingUserSimilarMode') })
        : i18n.t('recommend.trafficPanorama.modules.output.paramsDirect'),
      condition: i18n.t('recommend.trafficPanorama.modules.output.condition'),
      fields: ['matchingUserSimilarEnabled', 'matchingUserSimilarMode', ...(values.matchingUserSimilarMode === 'ratio' ? ['matchingUserSimilarRatio' as const] : [])],
      details: [
        { title: i18n.t('recommend.trafficPanorama.modules.output.details.d1.title'), text: i18n.t('recommend.trafficPanorama.modules.output.details.d1.text') },
        { title: i18n.t('recommend.trafficPanorama.modules.output.details.d2.title'), text: i18n.t('recommend.trafficPanorama.modules.output.details.d2.text') },
        { title: i18n.t('recommend.trafficPanorama.modules.output.details.d3.title'), text: i18n.t('recommend.trafficPanorama.modules.output.details.d3.text') },
      ],
    },
    {
      id: 'frequency', title: i18n.t('recommend.trafficPanorama.modules.frequency.title'), badge: i18n.t('recommend.trafficPanorama.badges.alwaysOn'),
      summary: i18n.t('recommend.trafficPanorama.modules.frequency.summary'),
      params: i18n.t('recommend.trafficPanorama.modules.frequency.params', { hours: value('merchantFreqHours'), times: value('merchantFreqTimes') }),
      condition: i18n.t('recommend.trafficPanorama.modules.frequency.condition'),
      fields: ['merchantFreqHours', 'merchantFreqTimes'],
      details: [
        { title: i18n.t('recommend.trafficPanorama.modules.frequency.details.d1.title'), text: i18n.t('recommend.trafficPanorama.modules.frequency.details.d1.text') },
        { title: i18n.t('recommend.trafficPanorama.modules.frequency.details.d2.title'), text: i18n.t('recommend.trafficPanorama.modules.frequency.details.d2.text') },
        { title: i18n.t('recommend.trafficPanorama.modules.frequency.details.d3.title'), text: i18n.t('recommend.trafficPanorama.modules.frequency.details.d3.text') },
      ],
    },
    {
      id: 'rejected', title: i18n.t('recommend.trafficPanorama.modules.rejected.title'), badge: i18n.t('recommend.trafficPanorama.badges.branch'),
      summary: i18n.t('recommend.trafficPanorama.modules.rejected.summary'),
      params: i18n.t('recommend.trafficPanorama.modules.rejected.params'),
      condition: i18n.t('recommend.trafficPanorama.modules.rejected.condition'),
      fields: [],
      details: [
        { title: i18n.t('recommend.trafficPanorama.modules.rejected.details.d1.title'), text: i18n.t('recommend.trafficPanorama.modules.rejected.details.d1.text') },
      ],
    },
    {
      id: 'cold', title: i18n.t('recommend.trafficPanorama.modules.cold.title'), badge: i18n.t('recommend.trafficPanorama.badges.coldStart'),
      summary: i18n.t('recommend.trafficPanorama.modules.cold.summary'),
      params: i18n.t('recommend.trafficPanorama.modules.cold.params', { dimensions: value('newUserDimensions') }),
      condition: i18n.t('recommend.trafficPanorama.modules.cold.condition'),
      fields: ['newUserDimensions', 'remainingTrafficDirection', ...(values.newUserDimensions?.includes('qualityScore') ? ['qualityScoreThreshold' as const] : [])],
      details: [
        { title: i18n.t('recommend.trafficPanorama.modules.cold.details.d1.title'), text: i18n.t('recommend.trafficPanorama.modules.cold.details.d1.text') },
        { title: i18n.t('recommend.trafficPanorama.modules.cold.details.d2.title'), text: i18n.t('recommend.trafficPanorama.modules.cold.details.d2.text') },
        { title: i18n.t('recommend.trafficPanorama.modules.cold.details.d3.title'), text: i18n.t('recommend.trafficPanorama.modules.cold.details.d3.text') },
      ],
    },
    {
      id: 'merchantCold', title: i18n.t('recommend.trafficPanorama.modules.merchantCold.title'), badge: i18n.t('recommend.trafficPanorama.badges.merchantColdStart'),
      summary: i18n.t('recommend.trafficPanorama.modules.merchantCold.summary'),
      params: i18n.t('recommend.trafficPanorama.modules.merchantCold.params', {
        enabled: value('merchantColdStartEnabled'),
        reserve: values.merchantColdStartReserveMode === 'fixed' ? value('merchantColdStartSlots') : value('merchantColdStartRatio'),
        dimensions: value('merchantColdStartDimensions'),
        tie: value('merchantColdStartTieBreak'),
      }),
      condition: i18n.t('recommend.trafficPanorama.modules.merchantCold.condition'),
      fields: ['merchantColdStartEnabled', 'merchantColdStartReserveMode',
        ...(values.merchantColdStartReserveMode === 'fixed' ? ['merchantColdStartSlots' as const] : ['merchantColdStartRatio' as const]),
        'merchantColdStartDimensions', 'merchantColdStartTieBreak',
        ...(values.merchantColdStartDimensions?.includes('qualityScore') ? ['merchantColdStartQualityThreshold' as const] : []),
        ...(values.merchantColdStartDimensions?.includes('remainingTraffic') ? ['merchantColdStartDirection' as const] : [])],
      details: [
        { title: i18n.t('recommend.trafficPanorama.modules.merchantCold.details.d1.title'), text: i18n.t('recommend.trafficPanorama.modules.merchantCold.details.d1.text') },
        { title: i18n.t('recommend.trafficPanorama.modules.merchantCold.details.d2.title'), text: i18n.t('recommend.trafficPanorama.modules.merchantCold.details.d2.text') },
        { title: i18n.t('recommend.trafficPanorama.modules.merchantCold.details.d3.title'), text: i18n.t('recommend.trafficPanorama.modules.merchantCold.details.d3.text') },
        { title: i18n.t('recommend.trafficPanorama.modules.merchantCold.details.d4.title'), text: i18n.t('recommend.trafficPanorama.modules.merchantCold.details.d4.text') },
      ],
    },
    {
      id: 'quasiEmpty', title: i18n.t('recommend.trafficPanorama.modules.quasiEmpty.title'), badge: i18n.t('recommend.trafficPanorama.badges.quasiEmpty'),
      summary: i18n.t('recommend.trafficPanorama.modules.quasiEmpty.summary'),
      params: i18n.t('recommend.trafficPanorama.modules.quasiEmpty.params', {
        enabled: value('quasiEmptyEnabled'),
        reserve: values.quasiEmptyReserveMode === 'fixed' ? value('quasiEmptySlots') : value('quasiEmptyRatio'),
        tie: value('quasiEmptyTieBreak'),
      }),
      condition: i18n.t('recommend.trafficPanorama.modules.quasiEmpty.condition'),
      fields: ['quasiEmptyEnabled', 'quasiEmptyReserveMode',
        ...(values.quasiEmptyReserveMode === 'fixed' ? ['quasiEmptySlots' as const] : ['quasiEmptyRatio' as const]),
        'quasiEmptyTieBreak'],
      details: [
        { title: i18n.t('recommend.trafficPanorama.modules.quasiEmpty.details.d1.title'), text: i18n.t('recommend.trafficPanorama.modules.quasiEmpty.details.d1.text') },
        { title: i18n.t('recommend.trafficPanorama.modules.quasiEmpty.details.d2.title'), text: i18n.t('recommend.trafficPanorama.modules.quasiEmpty.details.d2.text') },
        { title: i18n.t('recommend.trafficPanorama.modules.quasiEmpty.details.d3.title'), text: i18n.t('recommend.trafficPanorama.modules.quasiEmpty.details.d3.text') },
        { title: i18n.t('recommend.trafficPanorama.modules.quasiEmpty.details.d4.title'), text: i18n.t('recommend.trafficPanorama.modules.quasiEmpty.details.d4.text') },
      ],
    },
    {
      id: 'collaborative', title: i18n.t('recommend.trafficPanorama.modules.collaborative.title'),
      badge: values.matchingUserSimilarEnabled ? i18n.t('recommend.trafficPanorama.badges.enabled') : i18n.t('recommend.trafficPanorama.badges.disabled'),
      summary: i18n.t('recommend.trafficPanorama.modules.collaborative.summary'),
      params: i18n.t('recommend.trafficPanorama.modules.collaborative.params', { enabled: value('matchingUserSimilarEnabled'), threshold: value('matchingUserSimilarThreshold') }),
      condition: values.matchingUserSimilarEnabled ? i18n.t('recommend.trafficPanorama.modules.collaborative.conditionOn', { mode: value('matchingUserSimilarMode') })
        : i18n.t('recommend.trafficPanorama.modules.collaborative.conditionOff'),
      fields: ['matchingUserSimilarEnabled', 'matchingUserSimilarThreshold', 'matchingUserSimilarMode', ...(values.matchingUserSimilarMode === 'ratio' ? ['matchingUserSimilarRatio' as const] : [])],
      details: [
        { title: i18n.t('recommend.trafficPanorama.modules.collaborative.details.d1.title'), text: i18n.t('recommend.trafficPanorama.modules.collaborative.details.d1.text') },
        { title: i18n.t('recommend.trafficPanorama.modules.collaborative.details.d2.title'), text: i18n.t('recommend.trafficPanorama.modules.collaborative.details.d2.text') },
        { title: i18n.t('recommend.trafficPanorama.modules.collaborative.details.d3.title'), text: i18n.t('recommend.trafficPanorama.modules.collaborative.details.d3.text') },
      ],
    },
    {
      id: 'fallback', title: i18n.t('recommend.trafficPanorama.modules.fallback.title'), badge: i18n.t('recommend.trafficPanorama.badges.insufficient'),
      summary: i18n.t('recommend.trafficPanorama.modules.fallback.summary'),
      params: values.mealPeriodPriorityEnabled ? i18n.t('recommend.trafficPanorama.modules.fallback.paramsLayered', { mode: value('mealPeriodFallback') })
        : i18n.t('recommend.trafficPanorama.modules.fallback.paramsOff'),
      condition: i18n.t('recommend.trafficPanorama.modules.fallback.condition'),
      fields: ['mealPeriodPriorityEnabled', ...(values.mealPeriodPriorityEnabled ? ['mealPeriodFallback' as const] : [])],
      details: [
        { title: i18n.t('recommend.trafficPanorama.modules.fallback.details.d1.title'), text: i18n.t('recommend.trafficPanorama.modules.fallback.details.d1.text') },
        { title: i18n.t('recommend.trafficPanorama.modules.fallback.details.d2.title'), text: i18n.t('recommend.trafficPanorama.modules.fallback.details.d2.text') },
      ],
    },
    {
      id: 'sourceMerchant', title: i18n.t('recommend.trafficPanorama.modules.sourceMerchant.title'), badge: i18n.t('recommend.trafficPanorama.badges.supply'), detailLabel: RULE_DETAIL_LABEL(),
      summary: i18n.t('recommend.trafficPanorama.modules.sourceMerchant.summary'),
      params: i18n.t('recommend.trafficPanorama.modules.sourceMerchant.params'),
      condition: i18n.t('recommend.trafficPanorama.modules.sourceMerchant.condition'),
      fields: [],
      policyRefs: [{ symbol: 'p_m', field: 'merchantOrderItemPoints', meaning: i18n.t('recommend.trafficPanorama.modules.sourceMerchant.policyRefs.merchantOrderItemPoints') }],
      details: [
        { title: i18n.t('recommend.trafficPanorama.modules.sourceMerchant.details.d1.title'), text: i18n.t('recommend.trafficPanorama.modules.sourceMerchant.details.d1.text') },
        { title: i18n.t('recommend.trafficPanorama.modules.sourceMerchant.details.d2.title'), text: i18n.t('recommend.trafficPanorama.modules.sourceMerchant.details.d2.text') },
        { title: i18n.t('recommend.trafficPanorama.modules.sourceMerchant.details.d3.title'), text: i18n.t('recommend.trafficPanorama.modules.sourceMerchant.details.d3.text') },
        { title: i18n.t('recommend.trafficPanorama.modules.sourceMerchant.details.d4.title'), text: i18n.t('recommend.trafficPanorama.modules.sourceMerchant.details.d4.text') },
        { title: i18n.t('recommend.trafficPanorama.modules.sourceMerchant.details.d5.title'), text: i18n.t('recommend.trafficPanorama.modules.sourceMerchant.details.d5.text') },
      ],
    },
    {
      id: 'sourceUser', title: i18n.t('recommend.trafficPanorama.modules.sourceUser.title'), badge: i18n.t('recommend.trafficPanorama.badges.preference'), detailLabel: RULE_DETAIL_LABEL(),
      summary: i18n.t('recommend.trafficPanorama.modules.sourceUser.summary'),
      params: i18n.t('recommend.trafficPanorama.modules.sourceUser.params'),
      condition: i18n.t('recommend.trafficPanorama.modules.sourceUser.condition'),
      fields: [],
      policyRefs: [
        { symbol: 'p_u', field: 'userOrderProductPoints', meaning: i18n.t('recommend.trafficPanorama.modules.sourceUser.policyRefs.userOrderProductPoints') },
        { symbol: 'p_f', field: 'userFavoriteMerchantTagPoints', meaning: i18n.t('recommend.trafficPanorama.modules.sourceUser.policyRefs.userFavoriteMerchantTagPoints') },
      ],
      details: [
        { title: i18n.t('recommend.trafficPanorama.modules.sourceUser.details.d1.title'), text: i18n.t('recommend.trafficPanorama.modules.sourceUser.details.d1.text') },
        { title: i18n.t('recommend.trafficPanorama.modules.sourceUser.details.d2.title'), text: i18n.t('recommend.trafficPanorama.modules.sourceUser.details.d2.text') },
        { title: i18n.t('recommend.trafficPanorama.modules.sourceUser.details.d3.title'), text: i18n.t('recommend.trafficPanorama.modules.sourceUser.details.d3.text') },
        { title: i18n.t('recommend.trafficPanorama.modules.sourceUser.details.d4.title'), text: i18n.t('recommend.trafficPanorama.modules.sourceUser.details.d4.text') },
      ],
    },
    {
      id: 'feedbackOrder', title: i18n.t('recommend.trafficPanorama.modules.feedbackOrder.title'), detailLabel: RULE_DETAIL_LABEL(),
      summary: i18n.t('recommend.trafficPanorama.modules.feedbackOrder.summary'),
      params: i18n.t('recommend.trafficPanorama.modules.feedbackOrder.params'),
      condition: i18n.t('recommend.trafficPanorama.modules.feedbackOrder.condition'),
      fields: [],
      policyRefs: [
        { symbol: 'p_m', field: 'merchantOrderItemPoints', meaning: i18n.t('recommend.trafficPanorama.modules.feedbackOrder.policyRefs.merchantOrderItemPoints') },
        { symbol: 'p_u', field: 'userOrderProductPoints', meaning: i18n.t('recommend.trafficPanorama.modules.feedbackOrder.policyRefs.userOrderProductPoints') },
      ],
      details: [
        { title: i18n.t('recommend.trafficPanorama.modules.feedbackOrder.details.d1.title'), text: i18n.t('recommend.trafficPanorama.modules.feedbackOrder.details.d1.text') },
        { title: i18n.t('recommend.trafficPanorama.modules.feedbackOrder.details.d2.title'), text: i18n.t('recommend.trafficPanorama.modules.feedbackOrder.details.d2.text') },
        { title: i18n.t('recommend.trafficPanorama.modules.feedbackOrder.details.d3.title'), text: i18n.t('recommend.trafficPanorama.modules.feedbackOrder.details.d3.text') },
        { title: i18n.t('recommend.trafficPanorama.modules.feedbackOrder.details.d4.title'), text: i18n.t('recommend.trafficPanorama.modules.feedbackOrder.details.d4.text') },
      ],
    },
    {
      id: 'feedbackFavorite', title: i18n.t('recommend.trafficPanorama.modules.feedbackFavorite.title'), detailLabel: RULE_DETAIL_LABEL(),
      summary: i18n.t('recommend.trafficPanorama.modules.feedbackFavorite.summary'),
      params: i18n.t('recommend.trafficPanorama.modules.feedbackFavorite.params'),
      condition: i18n.t('recommend.trafficPanorama.modules.feedbackFavorite.condition'),
      fields: [],
      policyRefs: [{ symbol: 'p_f', field: 'userFavoriteMerchantTagPoints', meaning: i18n.t('recommend.trafficPanorama.modules.feedbackFavorite.policyRefs.userFavoriteMerchantTagPoints') }],
      details: [
        { title: i18n.t('recommend.trafficPanorama.modules.feedbackFavorite.details.d1.title'), text: i18n.t('recommend.trafficPanorama.modules.feedbackFavorite.details.d1.text') },
        { title: i18n.t('recommend.trafficPanorama.modules.feedbackFavorite.details.d2.title'), text: i18n.t('recommend.trafficPanorama.modules.feedbackFavorite.details.d2.text') },
        { title: i18n.t('recommend.trafficPanorama.modules.feedbackFavorite.details.d3.title'), text: i18n.t('recommend.trafficPanorama.modules.feedbackFavorite.details.d3.text') },
        { title: i18n.t('recommend.trafficPanorama.modules.feedbackFavorite.details.d4.title'), text: i18n.t('recommend.trafficPanorama.modules.feedbackFavorite.details.d4.text') },
      ],
    },
    {
      id: 'feedbackBoundary', title: i18n.t('recommend.trafficPanorama.modules.feedbackBoundary.title'), badge: i18n.t('recommend.trafficPanorama.badges.boundary'), detailLabel: RULE_DETAIL_LABEL(),
      summary: i18n.t('recommend.trafficPanorama.modules.feedbackBoundary.summary'),
      params: i18n.t('recommend.trafficPanorama.modules.feedbackBoundary.params'),
      condition: i18n.t('recommend.trafficPanorama.modules.feedbackBoundary.condition'),
      fields: [],
      details: [
        { title: i18n.t('recommend.trafficPanorama.modules.feedbackBoundary.details.d1.title'), text: i18n.t('recommend.trafficPanorama.modules.feedbackBoundary.details.d1.text') },
        { title: i18n.t('recommend.trafficPanorama.modules.feedbackBoundary.details.d2.title'), text: i18n.t('recommend.trafficPanorama.modules.feedbackBoundary.details.d2.text') },
        { title: i18n.t('recommend.trafficPanorama.modules.feedbackBoundary.details.d3.title'), text: i18n.t('recommend.trafficPanorama.modules.feedbackBoundary.details.d3.text') },
      ],
    },
    {
      id: 'lifecycleAdd', title: i18n.t('recommend.trafficPanorama.modules.lifecycleAdd.title'), badge: i18n.t('recommend.trafficPanorama.badges.loop'), detailLabel: RULE_DETAIL_LABEL(),
      summary: i18n.t('recommend.trafficPanorama.modules.lifecycleAdd.summary'),
      params: i18n.t('recommend.trafficPanorama.modules.lifecycleAdd.params'),
      condition: i18n.t('recommend.trafficPanorama.modules.lifecycleAdd.condition'),
      fields: [],
      matrix: {
        caption: i18n.t('recommend.trafficPanorama.modules.lifecycleAdd.matrix.caption'),
        headers: [
          i18n.t('recommend.trafficPanorama.modules.lifecycleAdd.matrix.h1'),
          i18n.t('recommend.trafficPanorama.modules.lifecycleAdd.matrix.h2'),
          i18n.t('recommend.trafficPanorama.modules.lifecycleAdd.matrix.h3'),
        ],
        // 矩阵单元格逐格写字面量 key：动态拼接的 key 不在 check:i18n 的引用解析射程内。
        rows: [
          [i18n.t('recommend.trafficPanorama.modules.lifecycleAdd.matrix.r1c1'), i18n.t('recommend.trafficPanorama.modules.lifecycleAdd.matrix.r1c2'), i18n.t('recommend.trafficPanorama.modules.lifecycleAdd.matrix.r1c3')],
          [i18n.t('recommend.trafficPanorama.modules.lifecycleAdd.matrix.r2c1'), i18n.t('recommend.trafficPanorama.modules.lifecycleAdd.matrix.r2c2'), i18n.t('recommend.trafficPanorama.modules.lifecycleAdd.matrix.r2c3')],
          [i18n.t('recommend.trafficPanorama.modules.lifecycleAdd.matrix.r3c1'), i18n.t('recommend.trafficPanorama.modules.lifecycleAdd.matrix.r3c2'), i18n.t('recommend.trafficPanorama.modules.lifecycleAdd.matrix.r3c3')],
          [i18n.t('recommend.trafficPanorama.modules.lifecycleAdd.matrix.r4c1'), i18n.t('recommend.trafficPanorama.modules.lifecycleAdd.matrix.r4c2'), i18n.t('recommend.trafficPanorama.modules.lifecycleAdd.matrix.r4c3')],
          [i18n.t('recommend.trafficPanorama.modules.lifecycleAdd.matrix.r5c1'), i18n.t('recommend.trafficPanorama.modules.lifecycleAdd.matrix.r5c2'), i18n.t('recommend.trafficPanorama.modules.lifecycleAdd.matrix.r5c3')],
          [i18n.t('recommend.trafficPanorama.modules.lifecycleAdd.matrix.r6c1'), i18n.t('recommend.trafficPanorama.modules.lifecycleAdd.matrix.r6c2'), i18n.t('recommend.trafficPanorama.modules.lifecycleAdd.matrix.r6c3')],
        ],
      },
      details: [
        { title: i18n.t('recommend.trafficPanorama.modules.lifecycleAdd.details.d1.title'), text: i18n.t('recommend.trafficPanorama.modules.lifecycleAdd.details.d1.text') },
        { title: i18n.t('recommend.trafficPanorama.modules.lifecycleAdd.details.d2.title'), text: i18n.t('recommend.trafficPanorama.modules.lifecycleAdd.details.d2.text') },
        { title: i18n.t('recommend.trafficPanorama.modules.lifecycleAdd.details.d3.title'), text: i18n.t('recommend.trafficPanorama.modules.lifecycleAdd.details.d3.text') },
        { title: i18n.t('recommend.trafficPanorama.modules.lifecycleAdd.details.d4.title'), text: i18n.t('recommend.trafficPanorama.modules.lifecycleAdd.details.d4.text') },
      ],
    },
    {
      id: 'lifecycleDecay', title: i18n.t('recommend.trafficPanorama.modules.lifecycleDecay.title'),
      summary: i18n.t('recommend.trafficPanorama.modules.lifecycleDecay.summary'),
      params: i18n.t('recommend.trafficPanorama.modules.lifecycleDecay.params'),
      condition: i18n.t('recommend.trafficPanorama.modules.lifecycleDecay.condition'),
      fields: [],
      details: [
        { title: i18n.t('recommend.trafficPanorama.modules.lifecycleDecay.details.d1.title'), text: i18n.t('recommend.trafficPanorama.modules.lifecycleDecay.details.d1.text') },
        { title: i18n.t('recommend.trafficPanorama.modules.lifecycleDecay.details.d2.title'), text: i18n.t('recommend.trafficPanorama.modules.lifecycleDecay.details.d2.text') },
        { title: i18n.t('recommend.trafficPanorama.modules.lifecycleDecay.details.d3.title'), text: i18n.t('recommend.trafficPanorama.modules.lifecycleDecay.details.d3.text') },
        { title: i18n.t('recommend.trafficPanorama.modules.lifecycleDecay.details.d4.title'), text: i18n.t('recommend.trafficPanorama.modules.lifecycleDecay.details.d4.text') },
      ],
    },
    {
      id: 'lifecycleReadmit', title: i18n.t('recommend.trafficPanorama.modules.lifecycleReadmit.title'), detailLabel: RULE_DETAIL_LABEL(),
      summary: i18n.t('recommend.trafficPanorama.modules.lifecycleReadmit.summary'),
      params: i18n.t('recommend.trafficPanorama.modules.lifecycleReadmit.params'),
      condition: i18n.t('recommend.trafficPanorama.modules.lifecycleReadmit.condition'),
      fields: [],
      details: [
        { title: i18n.t('recommend.trafficPanorama.modules.lifecycleReadmit.details.d1.title'), text: i18n.t('recommend.trafficPanorama.modules.lifecycleReadmit.details.d1.text') },
        { title: i18n.t('recommend.trafficPanorama.modules.lifecycleReadmit.details.d2.title'), text: i18n.t('recommend.trafficPanorama.modules.lifecycleReadmit.details.d2.text') },
        { title: i18n.t('recommend.trafficPanorama.modules.lifecycleReadmit.details.d3.title'), text: i18n.t('recommend.trafficPanorama.modules.lifecycleReadmit.details.d3.text') },
        { title: i18n.t('recommend.trafficPanorama.modules.lifecycleReadmit.details.d4.title'), text: i18n.t('recommend.trafficPanorama.modules.lifecycleReadmit.details.d4.text') },
      ],
    },
  ]
}
