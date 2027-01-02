/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import i18n from '@/i18n'
import { SLOT_FALLBACK_ORDER, allocateSlots, computeSimilarity, matchOf, type SlotPick } from '../TrafficAlgorithmConfig/trialCalcMath'
import { mealPeriodLayersFromLegacy, normalizeMealPeriodLayers } from '../TrafficAlgorithmConfig/config'
import { TAG_DECAY_POLICY } from '../TagDecaySettings/store'
import { CREATABLE_SCENES, sceneFromParams } from './scenes'

/** P1 仅用于路由识别，不注册到正式销售/坑位枚举，不向后端提交。 */
export const SIMILAR_PREVIEW_TYPE = 17
export const SIMILAR_ALGO_NAME = '全域相似策略'
export const SIMILAR_ALGO_ICON = '🧲'
export const SIMILAR_ALGO_DESC = '全局策略交互式推薦\n點擊實時多場景回插'
export const SIMILAR_HERO_GRADIENT = 'radial-gradient(120% 150% at 86% 0%, rgba(129, 140, 248, 0.55) 0%, rgba(129, 140, 248, 0) 55%), linear-gradient(135deg, #1E1B4B 0%, #312E81 100%)'
export type Business = 'delivery' | 'groupBuy'
export type BusinessChannel = 'food' | 'supermarket' | 'groupBuy'
export type TargetType = 1 | 2
export type BizChannel = 'food' | 'supermarket'
export type EligibilityPolicy = 'deliveryStatusV1' | 'groupBuyStrictV1'
export type CategoryAnchor = 'merchant' | 'product'
export type Source = 'merchantSimilar' | 'userSimilar' | 'sameCategory'
export type Factor = 'match' | 'traffic' | 'quality' | 'distance' | 'tagHeat'
export const FACTOR_VALUES: Factor[] = ['match', 'traffic', 'quality', 'distance', 'tagHeat']
export type TieBreak = 'trafficDirection' | 'quality' | 'distance' | 'random' | 'tagHeat' | 'match'
export const TIE_BREAK_VALUES: TieBreak[] = ['trafficDirection', 'quality', 'distance', 'random', 'tagHeat', 'match']
export type CategoryLevel = 'primary' | 'secondary' | 'tertiary'
export type InsertStyle = 'fade' | 'slide' | 'none'
export type RegionScope = 'delivery' | 'tradeArea'
export type TimeSlotFill = 'adjacent' | 'any'

export const REGION_SCOPE_OPTIONS: { value: RegionScope; label: string }[] = [
  { value: 'delivery', label: '配送範圍內' }, { value: 'tradeArea', label: '用戶所在商圈' },
]
export const TIME_SLOT_FILL_OPTIONS: { value: TimeSlotFill; label: string }[] = [
  { value: 'adjacent', label: '相鄰時段投流商家' }, { value: 'any', label: '全時段投流商家' },
]
export const GROUP_BUY_REGION_OPTIONS = [
  { value: 'macau', label: '澳門區域' }, { value: 'taipa', label: '氹仔區域' },
]
export const INSERT_STYLE_OPTIONS: { value: InsertStyle; label: string }[] = [
  { value: 'fade', label: '漸變插入' }, { value: 'slide', label: '右側切入' }, { value: 'none', label: '直接插入' },
]
export const SOURCE_OPTIONS: { value: Source; label: string }[] = [
  { value: 'merchantSimilar', label: '商家相似推薦' },
  { value: 'userSimilar', label: '用戶協同推薦' },
  { value: 'sameCategory', label: '同類目商家推薦' },
]
/** 交互式推荐（场景1）可选来源：userSimilar 已移出为推荐能力独立场景 code8，本场景只留商家相似＋同类目（轻量、可离线预计算）。 */
export const SCENE1_SOURCE_OPTIONS: { value: Source; label: string }[] = SOURCE_OPTIONS.filter(option => option.value !== 'userSimilar')
export const CATEGORY_LEVEL_OPTIONS: { value: CategoryLevel; label: string }[] = [
  { value: 'primary', label: '一級類目' }, { value: 'secondary', label: '二級類目' }, { value: 'tertiary', label: '三級類目' },
]
export const sourceLabel = (source: Source): string => {
  const option = SOURCE_OPTIONS.find(o => o.value === source)
  return i18n.t(`recommend.similar.form.source.${source}`, { defaultValue: option?.label ?? source })
}
export const sourceLabelFor = (source: Source, targetType: TargetType): string => {
  if (targetType === 2 && source === 'merchantSimilar') return i18n.t('recommend.similar.form.source.productSimilar', { defaultValue: '商品相似推薦' })
  if (targetType === 2 && source === 'sameCategory') return i18n.t('recommend.similar.form.source.productSameCategory', { defaultValue: '同類目商品推薦' })
  return sourceLabel(source)
}
export const normalizeSlotFallbackOrder = (order: readonly string[], modes: readonly string[]): string[] =>
  [...new Set(order)].filter(source => modes.includes(source))
export const deriveSlotFallbackOrder = (modes: readonly string[]): string[] =>
  SLOT_FALLBACK_ORDER.filter(source => modes.includes(source))
export const BRAND_OPTIONS = [{ value: 'flashBee', label: '閃蜂' }, { value: 'mFood', label: 'mFood' }]

/** 单业务可执行配置；公共名称/品牌/场景不进入该结构。 */
export interface BusinessConfigValues {
  targetType: TargetType
  bizChannel: BizChannel
  eligibilityPolicy: EligibilityPolicy
  merchantMinimum: number
  userMinimum: number
  metric: 'cosine' | 'weightedJaccard'
  threshold: number
  userThreshold: number
  modes: Source[]
  categoryAnchor: CategoryAnchor
  categoryLevel: CategoryLevel
  count: 1 | 2
  slot1: Source
  slot2: Source
  slotFallbackOrder: string[]
  triggerMode: 'instant' | 'dwell'
  dwellSeconds: number
  dailyMode: 'unlimited' | 'limited'
  dailyLimit: number
  merchantFreqHours: number
  merchantFreqTimes: number
  rankPreset: 'matchFirst' | 'consumeFirst' | 'custom'
  factors: Factor[]
  tieBreak: TieBreak
  insertStyle: InsertStyle
  insertAnimMs: number
  regionScope: RegionScope
  timeSlotEnabled: boolean
  timeSlotFill: TimeSlotFill
  groupBuyRegionAreas: string[]
  soldOutFilterEnabled: boolean
  statusOpen: boolean
  statusRest: boolean
  statusOverwhelmed: boolean
  statusClosedReservation: boolean
  mealPeriodFallbackLayers: string[]
}

export interface PrototypeValues extends BusinessConfigValues {
  name: string
  brand: string
  business: Business
  businessTypes: Business[]
  scene: number
  tagDecayPolicy: typeof TAG_DECAY_POLICY
  /** 分业务真源；扁平字段只是当前正在编辑业务的视图。 */
  businessConfigs: Record<Business, BusinessConfigValues>
}

export const businessChannelOf = (values: Pick<PrototypeValues, 'business' | 'bizChannel'>): BusinessChannel =>
  values.business === 'groupBuy' ? 'groupBuy' : values.bizChannel

/** 团购式配置模型判定（前后端单一口径）：团购到店，或外卖到家下的超市百货。
 *  两者均门店／商品双对象＋澳门／氹仔区域＋groupBuyStrictV1 严格资格＋无时段；美食外卖 food 仍仅门店＋配送范围＋时段。 */
export const groupBuyStyleOf = (business: Business, bizChannel: BizChannel): boolean =>
  business === 'groupBuy' || (business === 'delivery' && bizChannel === 'supermarket')
export const isGroupBuyStyle = (values: Pick<PrototypeValues, 'business' | 'bizChannel'>): boolean =>
  groupBuyStyleOf(values.business, values.bizChannel)

type FlatPrototypeValues = Omit<PrototypeValues, 'businessConfigs'>

const BASE_DEFAULTS: FlatPrototypeValues = {
  name: '', brand: 'flashBee', business: 'delivery', businessTypes: ['delivery'], scene: 1, tagDecayPolicy: TAG_DECAY_POLICY,
  targetType: 1, bizChannel: 'food', eligibilityPolicy: 'deliveryStatusV1', categoryAnchor: 'merchant', groupBuyRegionAreas: [],
  merchantMinimum: 50, userMinimum: 10,
  metric: 'cosine', threshold: 60, userThreshold: 60,
  modes: ['merchantSimilar'], categoryLevel: 'secondary', count: 1, slot1: 'merchantSimilar', slot2: 'merchantSimilar',
  slotFallbackOrder: ['merchantSimilar'],
  triggerMode: 'instant', dwellSeconds: 10, dailyMode: 'unlimited', dailyLimit: 3,
  merchantFreqHours: 2, merchantFreqTimes: 1,
  rankPreset: 'matchFirst', factors: ['match', 'quality', 'distance'], tieBreak: 'quality',
  insertStyle: 'fade', insertAnimMs: 1000,
  regionScope: 'delivery', timeSlotEnabled: true, timeSlotFill: 'adjacent',
  soldOutFilterEnabled: true,
  statusOpen: true, statusRest: false, statusOverwhelmed: false, statusClosedReservation: false,
  mealPeriodFallbackLayers: ['secondary', 'adjacent'],
}

const cloneConfig = (config: BusinessConfigValues): BusinessConfigValues => ({
  ...config,
  modes: [...config.modes], factors: [...config.factors], slotFallbackOrder: [...config.slotFallbackOrder],
  groupBuyRegionAreas: [...config.groupBuyRegionAreas], mealPeriodFallbackLayers: [...config.mealPeriodFallbackLayers],
})

export const extractBusinessConfig = (values: FlatPrototypeValues, _business: Business): BusinessConfigValues => {
  const { name: _name, brand: _brand, business: _businessField, businessTypes: _businessTypes, scene: _scene,
    tagDecayPolicy: _tagDecayPolicy, businessConfigs: _businessConfigs, ...config } = values as PrototypeValues
  return cloneConfig(config)
}

export const applyBusinessConfig = (values: PrototypeValues, business: Business, config: BusinessConfigValues): PrototypeValues => ({
  ...values, business, ...cloneConfig(config), businessTypes: values.businessTypes, businessConfigs: values.businessConfigs,
})

export const updateBusinessConfig = (values: PrototypeValues, business: Business, config: BusinessConfigValues): PrototypeValues => {
  const businessConfigs = { ...values.businessConfigs, [business]: cloneConfig(config) }
  return { ...values, businessConfigs, ...(values.business === business ? cloneConfig(config) : {}) }
}

const GROUP_BUY_DEFAULTS: BusinessConfigValues = {
  ...extractBusinessConfig(BASE_DEFAULTS, 'groupBuy'),
  targetType: 1, eligibilityPolicy: 'groupBuyStrictV1', categoryAnchor: 'merchant',
  regionScope: 'tradeArea', timeSlotEnabled: false, timeSlotFill: 'any', mealPeriodFallbackLayers: [],
  groupBuyRegionAreas: ['macau', 'taipa'],
  statusOpen: true, statusRest: false, statusOverwhelmed: false, statusClosedReservation: false,
}

/** 超市百货默认＝团购式模型＋bizChannel supermarket（仍属外卖 businessType=1）。 */
const SUPERMARKET_DEFAULTS: BusinessConfigValues = {
  ...cloneConfig(GROUP_BUY_DEFAULTS), bizChannel: 'supermarket', targetType: 1, categoryAnchor: 'merchant',
}

/** 按业务频道取默认配置：团购／超市走团购式，美食外卖走外卖式。 */
export const channelDefaultConfig = (channel: BusinessChannel): BusinessConfigValues =>
  channel === 'groupBuy' ? cloneConfig(GROUP_BUY_DEFAULTS)
    : channel === 'supermarket' ? cloneConfig(SUPERMARKET_DEFAULTS)
      : cloneConfig(PROTOTYPE_DEFAULTS.businessConfigs.delivery)

export const PROTOTYPE_DEFAULTS: PrototypeValues = {
  ...BASE_DEFAULTS,
  businessConfigs: {
    delivery: extractBusinessConfig(BASE_DEFAULTS, 'delivery'),
    groupBuy: cloneConfig(GROUP_BUY_DEFAULTS),
  },
}

export const createPrototypeValues = (businessTypes: Business[] = ['delivery'], scene = 1): PrototypeValues => {
  const normalized = businessTypes.length ? [...new Set(businessTypes)] : ['delivery'] as Business[]
  const business = normalized[0]
  const values: PrototypeValues = {
    ...PROTOTYPE_DEFAULTS,
    name: '', brand: business === 'groupBuy' ? 'mFood' : 'flashBee', business, businessTypes: normalized, scene,
    businessConfigs: {
      delivery: cloneConfig(PROTOTYPE_DEFAULTS.businessConfigs.delivery),
      groupBuy: cloneConfig(PROTOTYPE_DEFAULTS.businessConfigs.groupBuy),
    },
  }
  return applyBusinessConfig(values, business, values.businessConfigs[business])
}

export const NUMBER_FIELDS = {
  merchantMinimum: { label: '商家標籤最低有效分', unit: '分', min: 1, max: 1000 },
  userMinimum: { label: '用戶標籤最低有效分', unit: '分', min: 1, max: 100 },
  threshold: { label: '商家相似度門檻', unit: '%', min: 1, max: 100 },
  userThreshold: { label: '相似用戶門檻', unit: '%', min: 1, max: 100 },
  count: { label: '每次推薦商家數', unit: '家', min: 1, max: 2 },
  dwellSeconds: { label: '停留時長門檻', unit: '秒', min: 3, max: 120 },
  dailyLimit: { label: '單用戶每日上限', unit: '次', min: 1, max: 50 },
  merchantFreqHours: { label: '同商家統計窗口', unit: '小時', min: 0.5, max: 24 },
  merchantFreqTimes: { label: '同商家最多展示', unit: '次', min: 1, max: 20 },
} as const
export type NumericField = keyof typeof NUMBER_FIELDS
export const numberPrecision = (name: NumericField) => name === 'merchantFreqHours' ? 1 : 0
export interface PrototypeIssue { name: keyof PrototypeValues; business?: Business; message: string }

const msg = (n: number, zh: string, vars?: Record<string, string | number>) => i18n.t(`recommend.similar.form.validate.${n}`, { ...vars, defaultValue: zh })
const fieldLabel = (name: NumericField, fallback: string) => i18n.t(`recommend.similar.form.field.${name}`, { defaultValue: fallback })

const validateCommon = (values: PrototypeValues): PrototypeIssue[] => {
  const issues: PrototypeIssue[] = []
  const add = (name: keyof PrototypeValues, message: string) => issues.push({ name, message })
  if (!values.name?.trim() || values.name.length > 100) add('name', msg(1, '請填寫 1–100 字的算法名稱'))
  if (!BRAND_OPTIONS.some(option => option.value === values.brand)) add('brand', msg(2, '請選擇有效品牌'))
  if (!Array.isArray(values.businessTypes) || values.businessTypes.length !== 1
    || values.businessTypes[0] !== values.business
    || values.businessTypes.some(item => !['delivery', 'groupBuy'].includes(item))) {
    add('businessTypes', msg(146, '請選擇且僅選擇一個業務頻道'))
  }
  if (!CREATABLE_SCENES.some(scene => scene.code === values.scene)) add('scene', msg(4, '請選擇可建立算法的場景'))
  if (values.tagDecayPolicy !== TAG_DECAY_POLICY) add('tagDecayPolicy', msg(5, '必須引用標籤計分策略'))
  return issues
}

const validateBusinessConfig = (values: PrototypeValues, business: Business): PrototypeIssue[] => {
  const issues: PrototypeIssue[] = []
  const add = (name: keyof PrototypeValues, message: string) => issues.push({ name, business, message })
  if (!['delivery', 'groupBuy'].includes(values.business)) add('business', msg(3, '業務範圍必須來自有效的算法庫 Tab'))
  if (business === 'delivery' && !['food', 'supermarket'].includes(values.bizChannel)) add('bizChannel', msg(145, '請選擇有效的外賣業務頻道'))
  const gbStyle = groupBuyStyleOf(business, values.bizChannel)
  if (gbStyle) {
    // 团购到店与超市百货同模型：门店／商品双对象＋澳门／氹仔区域＋严格资格＋无时段。
    if (values.targetType !== 1 && values.targetType !== 2) add('targetType', msg(135, '僅支援門店或商品維度'))
    if (values.eligibilityPolicy !== 'groupBuyStrictV1') add('eligibilityPolicy', msg(136, '團購式可用性策略無效'))
    if (!values.groupBuyRegionAreas.length || values.groupBuyRegionAreas.some(area => !['macau', 'taipa'].includes(area))) {
      add('groupBuyRegionAreas', msg(137, '召回區域至少選擇澳門或氹仔'))
    }
    if (values.statusOpen !== true || values.statusRest !== false || values.statusOverwhelmed !== false || values.statusClosedReservation !== false) {
      add('statusOpen', msg(138, '僅允許營業中，其他狀態必須關閉'))
    }
    if (values.targetType === 2 && values.soldOutFilterEnabled !== true) add('soldOutFilterEnabled', msg(139, '商品必須開啟售罄與下架過濾'))
  } else {
    // 美食外卖：仅门店＋配送范围＋时段＋deliveryStatusV1。
    if (values.targetType !== 1) add('targetType', msg(130, '美食外賣僅支援門店維度'))
    if (values.eligibilityPolicy !== 'deliveryStatusV1') add('eligibilityPolicy', msg(131, '外賣可用性策略無效'))
    if (!REGION_SCOPE_OPTIONS.some(option => option.value === values.regionScope)) add('regionScope', msg(132, '請選擇有效的外賣召回範圍'))
    if (typeof values.timeSlotEnabled !== 'boolean') add('timeSlotEnabled', msg(133, '當前時段優先必須為布林值'))
    if (values.mealPeriodFallbackLayers.some(layer => !['secondary', 'adjacent'].includes(layer))) add('mealPeriodFallbackLayers', msg(134, '補齊層包含無效值'))
  }
  if (!values.modes?.length || values.modes.some(m => !SOURCE_OPTIONS.some(s => s.value === m))) add('modes', msg(6, '至少選擇一種推薦來源'))
  if (!values.modes.includes(values.slot1)) add('slot1', msg(7, '請選擇已啟用的來源'))
  if (values.count === 2 && !values.modes.includes(values.slot2)) add('slot2', msg(8, '請選擇已啟用的來源'))
  const fallbackOrder = values.slotFallbackOrder ?? []
  if (fallbackOrder.some(source => !(values.modes as string[]).includes(source))) add('slotFallbackOrder', msg(127, '候補順序只能包含已啟用的推薦來源'))
  if (new Set(fallbackOrder).size !== fallbackOrder.length) add('slotFallbackOrder', msg(128, '候補順序不可重複同一來源'))
  for (const name of Object.keys(NUMBER_FIELDS) as NumericField[]) {
    if (name === 'dailyLimit' && values.dailyMode !== 'limited') continue
    if (name === 'dwellSeconds' && values.triggerMode !== 'dwell') continue
    if (name === 'threshold' && !values.modes.includes('merchantSimilar')) continue
    if (name === 'userThreshold' && !values.modes.includes('userSimilar')) continue
    const { label, unit, min, max } = NUMBER_FIELDS[name]
    const value = values[name]
    if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max
      || (name === 'merchantFreqHours' ? Number(value.toFixed(1)) !== value : !Number.isInteger(value))) {
      const zhTail = name === 'merchantFreqHours' ? '，最多一位小數' : '，且為整數'
      add(name, msg(9, `${label}須在 ${min}–${max}${unit ? ` ${unit}` : ''} 之間${zhTail}`, {
        label: fieldLabel(name, label), min, max,
        unit: unit ? i18n.t(`recommend.similar.form.unit.${unit}`, { defaultValue: unit }) : '',
        tail: name === 'merchantFreqHours' ? msg(91, zhTail) : msg(92, zhTail),
      }))
    }
  }
  if (values.modes.includes('sameCategory')) {
    if (!CATEGORY_LEVEL_OPTIONS.some(o => o.value === values.categoryLevel)) add('categoryLevel', msg(10, '請選擇類目匹配層級'))
    const expectedAnchor = values.targetType === 2 ? 'product' : 'merchant'
    if (values.categoryAnchor !== expectedAnchor) add('categoryAnchor', msg(140, '同類目錨點必須與推廣對象一致'))
  }
  if (!['cosine', 'weightedJaccard'].includes(values.metric)) add('metric', msg(11, '請選擇相似度算法'))
  if (values.rankPreset === 'custom' && (!values.factors.length || values.factors.some(f => !FACTOR_VALUES.includes(f)))) add('factors', msg(12, '至少選擇一個有效排序因子'))
  if (!TIE_BREAK_VALUES.includes(values.tieBreak)) add('tieBreak', msg(13, '請選擇有效的同分決勝'))
  if (!INSERT_STYLE_OPTIONS.some(option => option.value === values.insertStyle)) add('insertStyle', msg(141, '請選擇有效的插入樣式'))
  return issues
}

export function validatePrototype(values: PrototypeValues): PrototypeIssue[] {
  return [...validateCommon(values), ...validateBusinessConfig(values, values.business)]
}

export function validatePrototypeSet(values: PrototypeValues): PrototypeIssue[] {
  const issues = validateCommon(values)
  for (const business of [...new Set(values.businessTypes)]) {
    const config = values.businessConfigs[business] ?? extractBusinessConfig(values, business)
    issues.push(...validateBusinessConfig(applyBusinessConfig(values, business, config), business))
  }
  return issues
}

export const needsTraffic = (values: PrototypeValues) => values.rankPreset === 'consumeFirst'
  || (values.rankPreset === 'custom' && values.factors.includes('traffic'))

const serializeRules = (values: PrototypeValues, business: Business): Record<string, unknown> => {
  const rules: Record<string, unknown> = {
    metric: values.metric,
    modes: values.modes, resultCount: values.count, slot1Source: values.slot1, slot2Source: values.slot2,
    slotFallbackOrder: normalizeSlotFallbackOrder(values.slotFallbackOrder ?? [], values.modes),
    triggerMode: values.triggerMode, dailyLimitMode: values.dailyMode,
    merchantFreqHours: values.merchantFreqHours, merchantFreqTimes: values.merchantFreqTimes,
    rankPreset: values.rankPreset, rankTieBreak: values.tieBreak,
    soldOutFilterEnabled: values.soldOutFilterEnabled,
    statusOpen: values.statusOpen, statusRest: values.statusRest,
    statusOverwhelmed: values.statusOverwhelmed, statusClosedReservation: values.statusClosedReservation,
    insertStyle: values.insertStyle, insertAnimMs: values.insertAnimMs,
  }
  if (values.triggerMode === 'dwell') rules.dwellSeconds = values.dwellSeconds
  if (values.dailyMode === 'limited') rules.dailyLimit = values.dailyLimit
  if (values.modes.includes('merchantSimilar')) rules.merchantSimilarityThreshold = values.threshold
  if (values.modes.includes('userSimilar')) rules.userSimilarityThreshold = values.userThreshold
  if (values.rankPreset === 'custom') rules.rankFactors = values.factors
  if (values.modes.includes('sameCategory')) {
    rules.categoryMatchLevel = values.categoryLevel
    rules.categoryAnchor = values.targetType === 2 ? 'product' : 'merchant'
  }
  if (groupBuyStyleOf(business, values.bizChannel)) {
    rules.groupBuyRegionAreas = [...new Set(values.groupBuyRegionAreas)]
  } else {
    rules.regionScope = values.regionScope
    rules.timeSlotPriority = values.timeSlotEnabled
    rules.timeSlotFill = values.mealPeriodFallbackLayers.includes('adjacent') ? 'adjacent' : 'any'
    rules.mealPeriodFallbackLayers = normalizeMealPeriodLayers(values.mealPeriodFallbackLayers)
  }
  return rules
}

const serializeBusinessConfig = (values: PrototypeValues, business: Business): Record<string, unknown> => {
  const gbStyle = groupBuyStyleOf(business, values.bizChannel)
  return {
    targetType: gbStyle ? values.targetType : 1,
    ...(business === 'delivery' ? { bizChannel: values.bizChannel } : {}),
    eligibilityPolicy: gbStyle ? 'groupBuyStrictV1' : 'deliveryStatusV1',
    tagPolicy: { merchantMinimum: values.merchantMinimum, userMinimum: values.userMinimum },
    similarRules: serializeRules(values, business),
  }
}

export const serializeBusinessConfigForSave = (values: PrototypeValues, business: Business): Record<string, unknown> =>
  serializeBusinessConfig(applyBusinessConfig(values, business, values.businessConfigs[business]), business)

export function serializeSimilarParams(values: PrototypeValues, business: Business): Record<string, unknown> {
  const config = extractBusinessConfig(values, business)
  const next = updateBusinessConfig(values, business, config)
  return serializeSimilarParamsForBusinesses(next, [business])
}

export function serializeSimilarParamsForBusinesses(values: PrototypeValues, businessTypes: Business[]): Record<string, unknown> {
  const normalizedBusinesses = [...new Set(businessTypes)]
  if (normalizedBusinesses.length !== 1 || normalizedBusinesses.some(item => !['delivery', 'groupBuy'].includes(item))) {
    throw new Error('相似推薦僅支援單一業務頻道')
  }
  const businessConfigs: Record<string, unknown> = {}
  for (const business of normalizedBusinesses) {
    const config = values.businessConfigs[business] ?? extractBusinessConfig(values, business)
    const flat = applyBusinessConfig(values, business, config)
    businessConfigs[business === 'groupBuy' ? '2' : '1'] = serializeBusinessConfig(flat, business)
  }
  return {
    schemaVersion: 2,
    applicableBusinessTypes: normalizedBusinesses.map(item => item === 'groupBuy' ? 2 : 1),
    supportedScenes: [values.scene],
    businessConfigs,
  }
}

const asRecord = (value: unknown): Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
  ? value as Record<string, unknown> : {}
const num = (value: unknown, fallback: number) => typeof value === 'number' && Number.isFinite(value) ? value : fallback

const readBusinessConfig = (node: Record<string, unknown>, business: Business): BusinessConfigValues => {
  const tag = asRecord(node.tagPolicy)
  const rules = asRecord(node.similarRules)
  const bizChannel: BizChannel = business === 'delivery' ? (node.bizChannel === 'supermarket' ? 'supermarket' : 'food') : 'food'
  const gbStyle = groupBuyStyleOf(business, bizChannel)
  // 团购式（团购／超市）取团购默认底座，美食外卖取外卖默认底座；存量超市旧记录（target1＋regionScope＋时段）读取即归一化为团购式。
  const fallback = gbStyle ? PROTOTYPE_DEFAULTS.businessConfigs.groupBuy : PROTOTYPE_DEFAULTS.businessConfigs.delivery
  const targetType: TargetType = gbStyle ? (node.targetType === 2 ? 2 : 1) : 1
  const modes = Array.isArray(rules.modes) ? (rules.modes.filter(m => typeof m === 'string') as Source[]) : []
  const modeList = modes.length ? modes : [...fallback.modes]
  const config: BusinessConfigValues = {
    ...cloneConfig(fallback), targetType,
    bizChannel: business === 'delivery' ? bizChannel : fallback.bizChannel,
    eligibilityPolicy: gbStyle ? 'groupBuyStrictV1' : 'deliveryStatusV1',
    categoryAnchor: targetType === 2 ? 'product' : 'merchant',
    merchantMinimum: num(tag.merchantMinimum, fallback.merchantMinimum),
    userMinimum: num(tag.userMinimum, fallback.userMinimum),
    metric: rules.metric === 'weightedJaccard' ? 'weightedJaccard' : 'cosine',
    threshold: num(rules.merchantSimilarityThreshold, fallback.threshold),
    userThreshold: num(rules.userSimilarityThreshold, fallback.userThreshold),
    modes: modeList,
    slotFallbackOrder: Array.isArray(rules.slotFallbackOrder)
      ? normalizeSlotFallbackOrder(rules.slotFallbackOrder.filter((s): s is string => typeof s === 'string'), modeList)
      : deriveSlotFallbackOrder(modeList),
    categoryLevel: CATEGORY_LEVEL_OPTIONS.some(o => o.value === rules.categoryMatchLevel)
      ? rules.categoryMatchLevel as PrototypeValues['categoryLevel'] : fallback.categoryLevel,
    regionScope: !gbStyle ? (rules.regionScope === 'tradeArea' ? 'tradeArea' : 'delivery') : 'tradeArea',
    timeSlotEnabled: !gbStyle ? (typeof rules.timeSlotPriority === 'boolean' ? rules.timeSlotPriority : fallback.timeSlotEnabled) : false,
    timeSlotFill: !gbStyle ? (rules.timeSlotFill === 'any' ? 'any' : 'adjacent') : 'any',
    insertStyle: rules.insertStyle === 'slide' || rules.insertStyle === 'none' ? rules.insertStyle as PrototypeValues['insertStyle'] : 'fade',
    insertAnimMs: num(rules.insertAnimMs, fallback.insertAnimMs),
    soldOutFilterEnabled: gbStyle && targetType === 2 ? true
      : typeof rules.soldOutFilterEnabled === 'boolean' ? rules.soldOutFilterEnabled : fallback.soldOutFilterEnabled,
    statusOpen: gbStyle ? true : typeof rules.statusOpen === 'boolean' ? rules.statusOpen : fallback.statusOpen,
    statusRest: gbStyle ? false : typeof rules.statusRest === 'boolean' ? rules.statusRest : fallback.statusRest,
    statusOverwhelmed: gbStyle ? false : typeof rules.statusOverwhelmed === 'boolean' ? rules.statusOverwhelmed : fallback.statusOverwhelmed,
    statusClosedReservation: gbStyle ? false : typeof rules.statusClosedReservation === 'boolean' ? rules.statusClosedReservation : fallback.statusClosedReservation,
    mealPeriodFallbackLayers: !gbStyle ? (Array.isArray(rules.mealPeriodFallbackLayers)
      ? normalizeMealPeriodLayers(rules.mealPeriodFallbackLayers as string[])
      : mealPeriodLayersFromLegacy(typeof rules.timeSlotFill === 'string' ? rules.timeSlotFill : 'adjacent')) : [],
    groupBuyRegionAreas: gbStyle ? (Array.isArray(rules.groupBuyRegionAreas)
      ? [...new Set(rules.groupBuyRegionAreas.filter((area): area is string => typeof area === 'string'))]
      : [...fallback.groupBuyRegionAreas]) : [],
    count: num(rules.resultCount, 1) === 2 ? 2 : 1,
    slot1: (rules.slot1Source as Source) ?? fallback.slot1,
    slot2: (rules.slot2Source as Source) ?? fallback.slot2,
    triggerMode: rules.triggerMode === 'dwell' ? 'dwell' : 'instant',
    dwellSeconds: num(rules.dwellSeconds, fallback.dwellSeconds),
    dailyMode: rules.dailyLimitMode === 'limited' ? 'limited' : 'unlimited',
    dailyLimit: num(rules.dailyLimit, fallback.dailyLimit),
    merchantFreqHours: num(rules.merchantFreqHours, fallback.merchantFreqHours),
    merchantFreqTimes: num(rules.merchantFreqTimes, fallback.merchantFreqTimes),
    rankPreset: rules.rankPreset === 'consumeFirst' ? 'consumeFirst' : rules.rankPreset === 'custom' ? 'custom' : 'matchFirst',
    factors: Array.isArray(rules.rankFactors) ? (rules.rankFactors.filter((f): f is Factor => typeof f === 'string' && FACTOR_VALUES.includes(f as Factor))) : [...fallback.factors],
    tieBreak: TIE_BREAK_VALUES.includes(rules.rankTieBreak as TieBreak) ? rules.rankTieBreak as TieBreak : 'quality',
  }
  if (!config.modes.includes(config.slot1)) config.slot1 = config.modes[0]
  if (!config.modes.includes(config.slot2)) config.slot2 = config.modes[0]
  return config
}

/** 场景1存量归一化：剔除已移出的 userSimilar，并把指向它的 slot1/slot2/候补重映射到商家相似（去重保序）；
 *  modes 剔除后为空则兑底商家相似，保证至少一路可用、slot 恒合法。不含 userSimilar 的配置原样返回。 */
const normalizeScene1Sources = (config: BusinessConfigValues): BusinessConfigValues => {
  if (!config.modes.includes('userSimilar')) return config
  const filtered = config.modes.filter(mode => mode !== 'userSimilar')
  const modes: Source[] = filtered.length ? filtered : ['merchantSimilar']
  const remap = (source: Source): Source => source === 'userSimilar' ? 'merchantSimilar' : source
  const slot1 = remap(config.slot1)
  const slot2 = remap(config.slot2)
  const slotFallbackOrder = [...new Set(config.slotFallbackOrder.map(s => s === 'userSimilar' ? 'merchantSimilar' : s))].filter(s => modes.includes(s as Source))
  return {
    ...config, modes,
    slot1: modes.includes(slot1) ? slot1 : modes[0],
    slot2: modes.includes(slot2) ? slot2 : modes[0],
    slotFallbackOrder,
  }
}

export function readSimilarParams(raw: unknown, business: Business): PrototypeValues {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new Error('相似推薦參數格式無效')
  const source = raw as Record<string, unknown>
  const parsedBusinessTypes = Array.isArray(source.applicableBusinessTypes)
    ? source.applicableBusinessTypes.map(item => item === 2 ? 'groupBuy' as const : item === 1 ? 'delivery' as const : null).filter((item): item is Business => item != null)
    : []
  const businessTypes = parsedBusinessTypes.length ? [...new Set(parsedBusinessTypes)] : [business]
  const activeBusiness = businessTypes.includes(business) ? business : businessTypes[0]
  const businessConfigs: Record<Business, BusinessConfigValues> = {
    delivery: cloneConfig(PROTOTYPE_DEFAULTS.businessConfigs.delivery),
    groupBuy: cloneConfig(PROTOTYPE_DEFAULTS.businessConfigs.groupBuy),
  }
  if (source.schemaVersion === 2) {
    const configs = asRecord(source.businessConfigs)
    for (const item of businessTypes) {
      const node = asRecord(configs[item === 'groupBuy' ? '2' : '1'])
      if (!Object.keys(node).length) throw new Error('相似推薦業務配置缺失')
      businessConfigs[item] = readBusinessConfig(node, item)
    }
  } else {
    const legacyNode = { targetType: source.targetType ?? 1, tagPolicy: source.tagPolicy, similarRules: source.similarRules }
    for (const item of businessTypes) businessConfigs[item] = readBusinessConfig(legacyNode, item)
  }
  const scene = sceneFromParams(source)
  // 场景1存量归一化：userSimilar 已移出，读取时剔除该来源并重映射 slot/候补，再保存即落归一化后形状（后端仍容忍旧存储）。
  if (scene === 1) {
    for (const item of businessTypes) businessConfigs[item] = normalizeScene1Sources(businessConfigs[item])
  }
  const values: PrototypeValues = {
    ...PROTOTYPE_DEFAULTS, business: activeBusiness, businessTypes, scene, businessConfigs,
  }
  return applyBusinessConfig(values, activeBusiness, businessConfigs[activeBusiness])
}

export const similarParamsSupportTarget = (raw: unknown, business: Business, targetType: TargetType): boolean => {
  try {
    const values = readSimilarParams(raw, business)
    return values.businessTypes.includes(business) && values.businessConfigs[business].targetType === targetType
  } catch { return false }
}

export interface PreviewBinding { enabled: boolean; draftId?: string; trafficOnly: boolean; trafficSources: string[] }
export const TRAFFIC_SAMPLES = [{ value: 'sample-traffic-a', label: '投流來源 A（匿名示例）' }, { value: 'sample-traffic-b', label: '投流來源 B（匿名示例）' }]
export const ANCHOR_TAGS = [{ label: 'tag-burger', score: 100 }, { label: 'tag-chicken', score: 50 }]
export const USER_TAGS = [{ label: 'tag-burger', score: 20 }, { label: 'tag-chicken', score: 10 }]
export const SAMPLE_NEIGHBORS = [
  { id: 'sample-user-a', tags: USER_TAGS, purchased: ['sample-store-b', 'sample-store-c'] },
  { id: 'sample-user-b', tags: [{ label: 'tag-burger', score: 30 }], purchased: ['sample-store-b'] },
]
export const SAMPLE_MERCHANTS = [
  { id: 'sample-store-a', name: '相似漢堡店 A', tags: ANCHOR_TAGS, category: 'snack', traffic: null, remaining: 0, total: 0, quality: 4.6, distance: 0.8 },
  { id: 'sample-store-b', name: '相似漢堡店 B', tags: [...ANCHOR_TAGS, { label: 'tag-drink', score: 100 }], category: 'snack', traffic: 'sample-traffic-a', remaining: 80, total: 100, quality: 4.3, distance: 1.2 },
  { id: 'sample-store-c', name: '相似炸雞店 C', tags: [{ label: 'tag-burger', score: 80 }, { label: 'tag-chicken', score: 100 }], category: 'snack', traffic: 'sample-traffic-b', remaining: 30, total: 100, quality: 4.5, distance: 1.8 },
  { id: 'sample-store-d', name: '純茶飲店 D', tags: [{ label: 'tag-drink', score: 100 }], category: 'drink', traffic: 'sample-traffic-a', remaining: 0, total: 100, quality: 4.2, distance: 0.5 },
]
export type PreviewScenario = 'normal' | 'one' | 'empty' | 'frequency'
export const PAID_TRAFFIC_SOURCES = ['sample-traffic-a', 'sample-traffic-b']
export const SAMPLE_PAID_MERCHANTS = SAMPLE_MERCHANTS.filter(m => m.traffic !== null && PAID_TRAFFIC_SOURCES.includes(m.traffic) && m.remaining > 0)
export const PAID_TRIAL_BINDING: PreviewBinding = { enabled: true, trafficOnly: true, trafficSources: PAID_TRAFFIC_SOURCES }

export interface SampleProduct {
  id: string; name: string; tags: { label: string; score: number }[]; categoryPath: string[]
  enabled: boolean; userSellable: boolean; saleStatus: 'on' | 'off' | 'not_started'; stock: number | null
  storeEligible: boolean; region: 'macau' | 'taipa'; traffic: string | null; remaining: number; total: number
  quality: number; distance: number
}
export const SAMPLE_ANCHOR_PRODUCT: SampleProduct = {
  id: 'sample-product-anchor', name: '海鮮火鍋套餐', tags: ANCHOR_TAGS,
  categoryPath: ['food', 'hotpot', 'seafood'], enabled: true, userSellable: true, saleStatus: 'on', stock: 20,
  storeEligible: true, region: 'macau', traffic: null, remaining: 0, total: 0, quality: 4.7, distance: 0,
}
export const SAMPLE_PRODUCTS: SampleProduct[] = [
  { id: 'sample-product-a', name: '麻辣燙套餐', tags: [...ANCHOR_TAGS, { label: 'tag-spicy', score: 80 }], categoryPath: ['food', 'hotpot', 'spicy'], enabled: true, userSellable: true, saleStatus: 'on', stock: 12, storeEligible: true, region: 'macau', traffic: 'sample-traffic-a', remaining: 80, total: 100, quality: 4.6, distance: 0.8 },
  { id: 'sample-product-b', name: '酸菜魚套餐', tags: [{ label: 'tag-fish', score: 100 }, { label: 'tag-sour', score: 60 }], categoryPath: ['food', 'hotpot', 'fish'], enabled: true, userSellable: true, saleStatus: 'on', stock: 8, storeEligible: true, region: 'taipa', traffic: 'sample-traffic-b', remaining: 40, total: 100, quality: 4.8, distance: 1.6 },
  { id: 'sample-product-c', name: '燒烤雙人餐', tags: [{ label: 'tag-bbq', score: 100 }], categoryPath: ['food', 'bbq', 'set'], enabled: true, userSellable: true, saleStatus: 'on', stock: 5, storeEligible: true, region: 'macau', traffic: 'sample-traffic-a', remaining: 20, total: 100, quality: 4.4, distance: 2.1 },
  { id: 'sample-product-d', name: '下架火鍋套餐', tags: ANCHOR_TAGS, categoryPath: ['food', 'hotpot', 'set'], enabled: false, userSellable: true, saleStatus: 'on', stock: 3, storeEligible: true, region: 'macau', traffic: 'sample-traffic-a', remaining: 10, total: 100, quality: 4.1, distance: 1 },
  { id: 'sample-product-e', name: '售罄火鍋套餐', tags: ANCHOR_TAGS, categoryPath: ['food', 'hotpot', 'set'], enabled: true, userSellable: true, saleStatus: 'on', stock: 0, storeEligible: true, region: 'macau', traffic: 'sample-traffic-a', remaining: 10, total: 100, quality: 4.1, distance: 1 },
  { id: 'sample-product-f', name: '無合格門店火鍋套餐', tags: ANCHOR_TAGS, categoryPath: ['food', 'hotpot', 'set'], enabled: true, userSellable: true, saleStatus: 'on', stock: 3, storeEligible: false, region: 'macau', traffic: 'sample-traffic-a', remaining: 10, total: 100, quality: 4.1, distance: 1 },
]
export const SAMPLE_PRODUCT_NEIGHBORS = [
  { id: 'sample-user-a', tags: USER_TAGS, purchased: ['sample-product-a', 'sample-product-b'] },
  { id: 'sample-user-b', tags: [{ label: 'tag-burger', score: 30 }], purchased: ['sample-product-a'] },
]
export const SAMPLE_PAID_PRODUCTS = SAMPLE_PRODUCTS.filter(p => p.enabled && p.userSellable && p.saleStatus === 'on'
  && p.stock !== 0 && p.storeEligible && p.traffic !== null && PAID_TRAFFIC_SOURCES.includes(p.traffic) && p.remaining > 0)
export const ANCHOR_PRODUCT_TAGS = SAMPLE_ANCHOR_PRODUCT.tags

export interface PreviewCandidate { id: string; name: string; kind: 'merchant' | 'product'; source: Source; similarity: number | null; score: number; heat?: number; billing: 'natural' | 'paid' }
export interface PreviewResult { items: PreviewCandidate[]; reasons: string[]; picks: SlotPick<PreviewCandidate>[]; shortfall: number }

const previewMessage = (n: number, zh: string, vars?: Record<string, string | number>) => i18n.t(`recommend.similar.form.validate.${n}`, { ...vars, defaultValue: zh })
const previewMsg = previewMessage

const categoryMatches = (anchor: SampleProduct, candidate: SampleProduct, level: CategoryLevel): boolean => {
  const depth = level === 'primary' ? 1 : level === 'secondary' ? 2 : 3
  return anchor.categoryPath.slice(0, depth).every((code, index) => candidate.categoryPath[index] === code)
}

const merchantEligible = (values: PrototypeValues, binding: PreviewBinding) => {
  const reasons: string[] = []
  const eligible = SAMPLE_MERCHANTS.filter(m => {
    if (binding.trafficOnly && (!m.traffic || !binding.trafficSources.includes(m.traffic) || m.remaining <= 0)) {
      reasons.push(previewMsg(125, '{{name}}：沒有所選來源的有效投流餘量', { name: m.name }))
      return false
    }
    return true
  })
  return { eligible, reasons }
}

/** 单来源候选池（懒求值单元）：userSimilar 已移出交互式推荐，本预览只演商家相似与同类目。 */
const merchantSourcePool = (source: Source, eligible: Array<typeof SAMPLE_MERCHANTS[number]>, values: PrototypeValues, binding: PreviewBinding, reasons: string[]): PreviewCandidate[] => {
  const entries: Array<{ m: typeof SAMPLE_MERCHANTS[number]; match: number | null; rawHeat: number }> = []
  for (const m of eligible) {
    let match: number | null = null
    let rawHeat = 0
    if (source === 'merchantSimilar') {
      const rows = matchOf(ANCHOR_TAGS, m.tags, values.merchantMinimum, values.merchantMinimum).rows
      match = computeSimilarity(rows, values.metric).value
      if (match <= 0 || match * 100 + 1e-10 < values.threshold) { reasons.push(previewMsg(126, '{{name}}：商家標籤相似度未達門檻', { name: m.name })); continue }
      rawHeat = rows.reduce((s, r) => s + (r.a > 0 && r.b > 0 ? r.a : 0), 0)
    } else if (source === 'sameCategory') {
      if (m.category !== 'snack') continue
    } else continue
    entries.push({ m, match, rawHeat })
  }
  return rankCandidates(entries.map(({ m, match, rawHeat }) => ({ item: { id: m.id, name: m.name, kind: 'merchant' as const, source, similarity: match, score: 0, heat: 0, billing: binding.trafficOnly ? 'paid' as const : 'natural' as const }, m, match, rawHeat })), values)
}

const buildMerchantPools = (values: PrototypeValues, binding: PreviewBinding) => {
  const { eligible, reasons } = merchantEligible(values, binding)
  const pools = new Map<Source, PreviewCandidate[]>()
  for (const source of values.modes) pools.set(source, merchantSourcePool(source, eligible, values, binding, reasons))
  return { pools, reasons }
}

const productEligible = (values: PrototypeValues, binding: PreviewBinding) => {
  const reasons: string[] = []
  const eligible = SAMPLE_PRODUCTS.filter(p => {
    if (p.id === SAMPLE_ANCHOR_PRODUCT.id) return false
    if (!p.enabled || !p.userSellable || p.saleStatus !== 'on' || p.stock === 0 || !p.storeEligible) {
      reasons.push(previewMsg(142, '{{name}}：商品狀態、庫存或適用門店不合格', { name: p.name }))
      return false
    }
    if (!values.groupBuyRegionAreas.includes(p.region)) {
      reasons.push(previewMsg(143, '{{name}}：不在已選團購召回區域', { name: p.name }))
      return false
    }
    if (binding.trafficOnly && (!p.traffic || !binding.trafficSources.includes(p.traffic) || p.remaining <= 0)) {
      reasons.push(previewMsg(125, '{{name}}：沒有所選來源的有效投流餘量', { name: p.name }))
      return false
    }
    return true
  })
  return { eligible, reasons }
}

/** 单来源商品候选池（懒求值单元）：userSimilar 已移出，只演商品相似与同类目。 */
const productSourcePool = (source: Source, eligible: SampleProduct[], values: PrototypeValues, binding: PreviewBinding, reasons: string[]): PreviewCandidate[] => {
  const entries: Array<{ m: SampleProduct; match: number | null; rawHeat: number }> = []
  for (const p of eligible) {
    let match: number | null = null
    let rawHeat = 0
    if (source === 'merchantSimilar') {
      const rows = matchOf(ANCHOR_PRODUCT_TAGS, p.tags, values.merchantMinimum, values.merchantMinimum).rows
      match = computeSimilarity(rows, values.metric).value
      if (match <= 0 || match * 100 + 1e-10 < values.threshold) { reasons.push(previewMsg(144, '{{name}}：商品標籤相似度未達門檻', { name: p.name })); continue }
      rawHeat = rows.reduce((s, r) => s + (r.a > 0 && r.b > 0 ? r.a : 0), 0)
    } else if (source === 'sameCategory') {
      if (!categoryMatches(SAMPLE_ANCHOR_PRODUCT, p, values.categoryLevel)) continue
    } else continue
    entries.push({ m: p, match, rawHeat })
  }
  return rankCandidates(entries.map(({ m, match, rawHeat }) => ({ item: { id: m.id, name: m.name, kind: 'product' as const, source, similarity: match, score: 0, heat: 0, billing: binding.trafficOnly ? 'paid' as const : 'natural' as const }, m, match, rawHeat })), values)
}

const buildProductPools = (values: PrototypeValues, binding: PreviewBinding) => {
  const { eligible, reasons } = productEligible(values, binding)
  const pools = new Map<Source, PreviewCandidate[]>()
  for (const source of values.modes) pools.set(source, productSourcePool(source, eligible, values, binding, reasons))
  return { pools, reasons }
}

const rankCandidates = <T extends { remaining: number; total: number; quality: number; distance: number }>(
  entries: Array<{ item: PreviewCandidate; m: T; match: number | null; rawHeat: number }>, values: PrototypeValues,
): PreviewCandidate[] => {
  const maxHeat = Math.max(0, ...entries.map(e => e.rawHeat))
  const ranked = entries.map(({ item, m, match, rawHeat }) => {
    const factors: Record<Factor, number> = { match: match ?? 0, traffic: m.total ? m.remaining / m.total : 0, quality: m.quality / 5, distance: 1 - m.distance / 3, tagHeat: maxHeat > 0 ? rawHeat / maxHeat : 0 }
    const score = values.rankPreset === 'consumeFirst' ? m.remaining : values.rankPreset === 'custom'
      ? values.factors.reduce((sum, f) => sum + factors[f], 0) / values.factors.length : match ?? 0
    return { ...item, score, heat: factors.tagHeat, sortValue: factors, id: item.id }
  })
  ranked.sort((a, b) => {
    const tie = values.tieBreak === 'quality' ? b.sortValue.quality - a.sortValue.quality
      : values.tieBreak === 'distance' ? a.sortValue.distance - b.sortValue.distance
      : values.tieBreak === 'trafficDirection' ? b.sortValue.traffic - a.sortValue.traffic
      : values.tieBreak === 'match' ? (b.similarity ?? 0) - (a.similarity ?? 0)
      : values.tieBreak === 'tagHeat' ? (b.heat ?? 0) - (a.heat ?? 0) : 0
    return b.score - a.score || tie || a.id.localeCompare(b.id)
  })
  return ranked.map(({ sortValue: _sortValue, ...item }) => item)
}

export function buildSourcePools(values: PrototypeValues, binding: PreviewBinding): { pools: Map<Source, PreviewCandidate[]>; reasons: string[] } {
  return values.targetType === 2 ? buildProductPools(values, binding) : buildMerchantPools(values, binding)
}

export function simulatePreview(values: PrototypeValues, binding: PreviewBinding, scenario: PreviewScenario = 'normal'): PreviewResult {
  const empty = (reasons: string[]): PreviewResult => ({ items: [], reasons, picks: [], shortfall: 0 })
  if (!binding.enabled) return empty([previewMsg(20, '未選擇有效的相似推薦算法')])
  const issues = validatePrototype(values)
  if (issues.length) return empty([issues[0].message])
  if (!binding.trafficOnly && needsTraffic(values)) return empty([previewMsg(21, '自然模式不能使用流量包排序，請改用匹配優先或移除流量因子')])
  if (binding.trafficOnly && !binding.trafficSources.length) return empty([previewMsg(22, '請選擇至少一個允許的投流來源')])
  if (scenario === 'frequency') return empty([previewMsg(23, '示例：同商家曝光已達窗口上限，不放寬頻控')])
  if (scenario === 'empty') return empty([previewMsg(24, '示例：沒有業務合格候選，保留原列表')])
  // 懒求值：按坑位优先级按需算来源池（首次访问才算并缓存），填满 count 即停，不再 eager 全算；
  // userSimilar 已移出交互式推荐，预览只演商家相似与同类目两路轻量来源。
  const reasons: string[] = []
  const cache = new Map<string, PreviewCandidate[]>()
  let poolProvider: (source: string) => PreviewCandidate[]
  if (values.targetType === 2) {
    const { eligible, reasons: baseReasons } = productEligible(values, binding)
    reasons.push(...baseReasons)
    poolProvider = source => {
      if (!cache.has(source)) cache.set(source, productSourcePool(source as Source, eligible, values, binding, reasons))
      return cache.get(source)!
    }
  } else {
    const { eligible, reasons: baseReasons } = merchantEligible(values, binding)
    reasons.push(...baseReasons)
    poolProvider = source => {
      if (!cache.has(source)) cache.set(source, merchantSourcePool(source as Source, eligible, values, binding, reasons))
      return cache.get(source)!
    }
  }
  const { picks, shortfall } = allocateSlots<PreviewCandidate>({
    poolProvider,
    limit: scenario === 'one' ? 1 : values.count,
    modes: values.modes, slot1Source: values.slot1, slot2Source: values.slot2,
    fallbackOrder: values.slotFallbackOrder ?? [], idOf: item => item.id,
  })
  const items = picks.map(pick => pick.item)
  if (!items.length) reasons.push(previewMsg(27, '沒有符合已啟用來源的候選，保留原列表'))
  if (scenario === 'one') reasons.push(previewMsg(28, '示例：僅一家具備展示資格，不複製商家補滿'))
  return { items, reasons: [...new Set(reasons)], picks, shortfall }
}
