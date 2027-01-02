// 短标签/选项走 t(key, { defaultValue: 源文案 })（键见本文件末尾 trafficCfg.*）；长句业务口径按 Recommend 域惯例保留硬编码。
// 参数键与现有接口保持兼容：新键只加不改，旧键退役后仍挂载透传存量。
import i18n from '@/i18n'

export type TrafficGroup = 'availability' | 'recall' | 'matching' | 'ranking' | 'exploration' | 'similarRec' | 'frequency'

// 五组流水线（探索已移出投流）：准入 → 召回范围（抓取范围，约束匹配/冷启动两路）→ 标签/匹配 → 排序规则（① 匹配路径 ② 用户冷启动）→ 频控/展示。
// 探索与坑位填充已迁「通用能力›推荐能力」独立探索能力（瀑布流引用）；投流只做纯付费广告算法。探索键退役隐藏挂载、透传存量。
// 召回先定「谁能进候选池」，排序只定「池内谁先」；跨广告类型的坑位顺序由瀑布流策略的坑位序号决定。
export const TRAFFIC_GROUPS: { key: TrafficGroup; title: string; translateTitle?: boolean }[] = [
  { key: 'availability', title: '基础与可用性' },
  { key: 'recall', title: '召回范围' },
  { key: 'matching', title: '标签与兴趣匹配' },
  { key: 'ranking', title: '排序规则' },
  { key: 'similarRec', title: '相似推荐' },
  { key: 'frequency', title: '商家频控' },
]

/** 排序预设＝单轴排序：匹配优先按匹配得分、消耗优先按流量包剩余量（匹配达标者内）。
 * 自定义因子＝勾选子集归一后等权相加。预设不展示/不校验因子勾选。 */
export const RANK_CUSTOM_DEFAULT_FACTORS = ['match', 'quality', 'distance']
/** 两套排序字段前缀：rank=排序规则① 匹配路径；similarRank=点击后相似推荐独立优先级。 */
export const RANK_PREFIXES = ['rank', 'similarRank'] as const
export type RankPrefix = typeof RANK_PREFIXES[number]
export const rankField = <P extends RankPrefix, S extends string>(prefix: P, suffix: S): `${P}${S}` & TrafficFieldName => `${prefix}${suffix}` as `${P}${S}` & TrafficFieldName
/** 参与排序的因子枚举（仅自定义因子时勾选，替代手填权重）。 */
export const RANK_FACTOR_OPTIONS = [
  { label: '匹配分', value: 'match' },
  { label: '剩余比例', value: 'traffic' },
  { label: '质量分', value: 'quality' },
  { label: '距离', value: 'distance' },
  { label: '匹配标签热度', value: 'tagHeat' },
]
/** 同分决胜基础选项；「按流量包方向」在纯余量排序时无意义，由 normalize/ UI 过滤。 */
export const RANK_TIE_BREAK_OPTIONS = [
  { label: '剩余曝光次数多者优先', value: 'trafficDirection' },
  { label: '质量分高者优先', value: 'quality' },
  { label: '距离近者优先', value: 'distance' },
  { label: '随机探索', value: 'random' },
  { label: '匹配标签热度高者优先', value: 'tagHeat' },
  { label: '匹配分高者优先', value: 'match' },
]
/** 纯余量排序（消耗优先 / 自定义仅勾余量）时「按流量包方向」决胜无意义。 */
export const isTrafficOnlyRank = (preset: string, factors: string[]) =>
  preset === 'consumeFirst' || (preset === 'custom' && factors.length === 1 && factors[0] === 'traffic')
/** 同分决胜选项 → 排序因子映射（单一真源）：自定义模式下决胜只能选已勾选因子映射／随机／热度，投流与相似引擎插入排序共用。 */
export const RANK_TIE_TO_FACTOR: Record<string, string> = { trafficDirection: 'traffic', quality: 'quality', distance: 'distance', tagHeat: 'tagHeat', match: 'match' }
/** 同分决胜死选项：决胜维度≡主排序单一轴时永远打不平同分（匹配优先×匹配分高者优先、消耗优先×剩余曝光次数多者优先、
 *  自定义仅勾单因子×该因子映射项）。把旧 isTrafficOnlyRank 只针对余量的特例推广为全因子通用规则，投流与相似引擎共用。 */
export const deadTieBreaks = (preset: string, factors: string[]): string[] => {
  if (preset === 'matchFirst') return ['match']
  if (preset === 'consumeFirst') return ['trafficDirection']
  if (preset === 'custom' && factors.length === 1) {
    const axis = factors[0]
    return Object.keys(RANK_TIE_TO_FACTOR).filter(key => RANK_TIE_TO_FACTOR[key] === axis)
  }
  return []
}

/** 冷启动一期维度真源：三个维度均可自由勾选（至少保留一项），集合语义、无优先级。
 * 距离/剩余流量包归一后等权综合分高者先；质量分软优选（达线者先、不硬准入）。
 * sections.tsx 的维度卡与 serialize 的归一都以此为唯一真源，避免默认值/可选范围/保存值三处不一致。 */
export const V1_DIMENSIONS = ['remainingTraffic', 'qualityScore', 'distance'] as const
/** 默认勾选＝距离＋流量：与解锁前的固定生效范围一致，存量行为不静默反转。 */
export const COLD_START_DEFAULT_DIMENSIONS = ['distance', 'remainingTraffic'] as const
/** v4 起三维度自由勾选＋综合分（顺序无意义）；v3 及更早为固定生效语义，读取时收敛为默认勾选。 */
export const TRAFFIC_CONFIG_VERSION = 4
export const RETIRED_DIMENSIONS = ['regionPopular', 'completionRate'] as const

export interface TrafficAlgorithmValues {
  statusOpen: boolean
  statusRest: boolean
  statusOverwhelmed: boolean
  statusClosed: boolean
  /** 休息打烊·接收预定：仅该子状态可纳入；不接收预定（statusClosed）强制不展示。 */
  statusClosedReservation: boolean
  consistencyCheckInterval: number | null
  merchantExposureStrategy: string
  merchantKeywordStatsMode: string
  merchantKeywordStatsDays: number | null
  userKeywordStatsMode: string
  userKeywordStatsDays: number | null
  userPreferenceMinScore: number | null
  merchantPreferenceMinScore: number | null
  matchingIncludeSubthresholdTags: boolean
  qualityFilterEnabled: boolean
  coverageFilterEnabled: boolean
  matchThreshold: number | null
  /** 三类探索来源共享的总预留上限（占本广告可用坑位比例），默认 30%，硬上限 50%。 */
  explorationCapPercent: number | null
  userSimilarThreshold: number | null
  matchingUserSimilarEnabled: boolean
  matchingUserSimilarThreshold: number | null
  matchingUserSimilarMode: string
  matchingUserSimilarRatio: number | null
  matchingUserSimilarSlots: number | null
  soldOutFilterEnabled: boolean
  productCheckInterval: number | null
  merchantFreqHours: number | null
  merchantFreqTimes: number | null
  keywordFreqHours: number | null
  keywordFreqTimes: number | null
  maxUserTags: number | null
  explorationSlots: number | null
  maxMerchantsPerKeyword: number | null
  merchantDecayDays: number | null
  merchantDecayPoints: number | null
  merchantRetainedTagCount: number | null
  merchantTagIdleClearDays: number | null
  userDecayDays: number | null
  userDecayPoints: number | null
  userRetainedTagCount: number | null
  userTagIdleClearDays: number | null
  newTagBoostMultiplier: number | null
  maxBoostTagCount: number | null
  generativeRecommendEnabled: boolean
  generativeTriggerMode: string
  dwellTimeThreshold: number | null
  generativeTriggerScope: string
  generativeMerchantCount: number | null
  generativePriorityMode: string
  generativePriorityMode2: string
  generativeDailyLimitMode: string
  generativeDailyLimit: number | null
  generativeSkipMerchantCount: number | null
  newUserDimensions: string[]
  qualityScoreThreshold: number | null
  regionPopularStatsDays: number | null
  popularityMetrics: string[]
  regionPopularTopPercent: number | null
  completionRateThreshold: number | null
  completionMinOrderCount: number | null
  remainingTrafficDirection: string
  merchantColdStartEnabled: boolean
  merchantColdStartReserveMode: string
  merchantColdStartRatio: number | null
  merchantColdStartSlots: number | null
  merchantColdStartDimensions: string[]
  merchantColdStartQualityThreshold: number | null
  merchantColdStartDirection: string
  merchantColdStartTieBreak: string
  quasiEmptyEnabled: boolean
  quasiEmptyReserveMode: string
  quasiEmptyRatio: number | null
  quasiEmptySlots: number | null
  quasiEmptyTieBreak: string
  newMerchantBoostEnabled: boolean
  newMerchantDays: number | null
  newMerchantExplorationSlots: number | null
  similarRecModes: string[]
  similarRecPriority: string
  similarRecSlot1Source: string
  similarRecSlot2Source: string
  similarityMetric: string
  similarityThreshold: number | null
  categoryMatchLevel: string
  rankPreset: string
  rankFactors: string[]
  rankWeightMatch: number | null
  rankWeightTraffic: number | null
  rankWeightQuality: number | null
  rankWeightDistance: number | null
  rankTieBreak: string
  rankPoolSize: number | null
  mealPeriodPriorityEnabled: boolean
  /** 候选不足补齐（历史单值，仅派生兼容；真源为 mealPeriodFallbackLayers） */
  mealPeriodFallback: string
  /** 候选不足补齐的有序层：secondary＝辅营时段；adjacent＝相邻时段；any＝全时段。瀑布流兜底为固定终态，不入数组。 */
  mealPeriodFallbackLayers: string[]
  coldStartRegionScope: string
  /**
   * 团购到店投流召回区域多选（批次 6）：macau=澳门区域（Region 1~5）、taipa=氹仔区域（Region 6~11）。
   * <p>方案 §3.6：团购无配送范围语义，区域改为显式多选，API 始终提交非空数组，
   * 禁止用空数组表达“全选”（空数组会被当作未配置）；珠海不进广告召回。默认两者全选。
   */
  groupBuyRegionAreas: string[]
  recallMerchantScope: string
  similarRankMode: string
  similarRankPreset: string
  similarRankFactors: string[]
  similarRankWeightMatch: number | null
  similarRankWeightTraffic: number | null
  similarRankWeightQuality: number | null
  similarRankWeightDistance: number | null
  similarRankTieBreak: string
  similarRankScope: string
  similarAnchor: string
  similarBlendRatio: number | null
  similarChainEnabled: boolean
  similarChainDepth: number | null
}

export type TrafficFieldName = keyof TrafficAlgorithmValues
export interface TrafficFormIssue { name: string; message: string }

/** 可配补齐层：辅营时段／相邻时段（可勾选、可互换顺序）。全时段与瀑布流兜底都是固定层，不入数组。 */
export const MEAL_PERIOD_LAYER_OPTIONS: { label: string; value: string }[] = [
  { label: '辅营时段投流商家', value: 'secondary' },
  { label: '相邻时段投流商家', value: 'adjacent' },
]
/** 全时段固定层：包含辅营与相邻，恒在可配层之后生效，不可取消、不可移动。 */
export const MEAL_PERIOD_FIXED_LAYER = { label: '全时段投流商家', value: 'any' }
/** 默认顺序＝辅营 → 相邻（全时段固定在后）。 */
export const MEAL_PERIOD_LAYER_DEFAULT_ORDER: string[] = ['secondary', 'adjacent']
/** 归一：只保留可配层，剔除未知值、重复项与固定层，保持业务指定顺序。 */
export const normalizeMealPeriodLayers = (layers: readonly string[]): string[] =>
  [...new Set(layers.filter(layer => MEAL_PERIOD_LAYER_OPTIONS.some(option => option.value === layer)))]
/** 存量单值 → 可配层：adjacent → ['adjacent']；any／waterfall／none → 空（全时段固定存在，无需入数组）。 */
export const mealPeriodLayersFromLegacy = (fallback: string): string[] =>
  fallback === 'adjacent' ? ['adjacent'] : []
/** 可配层 → 旧单值派生兼容值：含相邻 → adjacent；否则 any（全时段固定存在）。旧字段只写派生值，不反向覆盖真源。 */
export const legacyFallbackFromLayers = (layers: readonly string[]): string =>
  layers.includes('adjacent') ? 'adjacent' : 'any'

/** 集中维护默认值，缺失字段才补默认；false、0 和显式空值不被覆盖。 */
export const TRAFFIC_DEFAULTS: TrafficAlgorithmValues = {
  statusOpen: true, statusRest: false, statusOverwhelmed: false, statusClosed: false, statusClosedReservation: false,
  consistencyCheckInterval: null, merchantExposureStrategy: 'trafficProportional',
  merchantKeywordStatsMode: 'all', merchantKeywordStatsDays: 30,
  userKeywordStatsMode: 'all', userKeywordStatsDays: 30,
  userPreferenceMinScore: 10, merchantPreferenceMinScore: 50, matchingIncludeSubthresholdTags: false, qualityFilterEnabled: false,
  coverageFilterEnabled: false, matchThreshold: 30, explorationCapPercent: 30, userSimilarThreshold: 60,
  matchingUserSimilarEnabled: false, matchingUserSimilarThreshold: 60,
  matchingUserSimilarMode: 'fill', matchingUserSimilarRatio: 10, matchingUserSimilarSlots: 1,
  soldOutFilterEnabled: true, productCheckInterval: 5,
  merchantFreqHours: 2, merchantFreqTimes: 1, keywordFreqHours: 1, keywordFreqTimes: 5,
  maxUserTags: 5, explorationSlots: 0, maxMerchantsPerKeyword: 3,
  merchantDecayDays: 7, merchantDecayPoints: 1, merchantRetainedTagCount: null, merchantTagIdleClearDays: 30,
  userDecayDays: 14, userDecayPoints: 1, userRetainedTagCount: null, userTagIdleClearDays: 30,
  newTagBoostMultiplier: 3, maxBoostTagCount: 10,
  generativeRecommendEnabled: true, generativeTriggerMode: 'dwell', dwellTimeThreshold: 10,
  generativeTriggerScope: 'all', generativeMerchantCount: 1,
  generativePriorityMode: 'matchFirst', generativePriorityMode2: 'trafficBalance',
  generativeDailyLimitMode: 'limited', generativeDailyLimit: 3, generativeSkipMerchantCount: 2,
  newUserDimensions: [...COLD_START_DEFAULT_DIMENSIONS], qualityScoreThreshold: 3.5,
  regionPopularStatsDays: 30, popularityMetrics: ['orderCount', 'visitCount'],
  regionPopularTopPercent: 20, completionRateThreshold: 80, completionMinOrderCount: 20,
  remainingTrafficDirection: 'moreFirst',
  merchantColdStartEnabled: false, merchantColdStartReserveMode: 'ratio', merchantColdStartRatio: 10, merchantColdStartSlots: 1,
  merchantColdStartDimensions: [...COLD_START_DEFAULT_DIMENSIONS], merchantColdStartQualityThreshold: 3.5, merchantColdStartDirection: 'moreFirst', merchantColdStartTieBreak: 'random',
  quasiEmptyEnabled: false, quasiEmptyReserveMode: 'ratio', quasiEmptyRatio: 10, quasiEmptySlots: 1, quasiEmptyTieBreak: 'random',
  newMerchantBoostEnabled: false, newMerchantDays: 7, newMerchantExplorationSlots: 1,
  similarRecModes: ['merchantSimilar'], similarRecPriority: 'merchantFirst',
  similarRecSlot1Source: 'merchantSimilar', similarRecSlot2Source: 'userSimilar', similarityMetric: 'cosine', similarityThreshold: 60, categoryMatchLevel: 'secondary',
  rankPreset: 'matchFirst', rankFactors: [],
  rankWeightMatch: 60, rankWeightTraffic: 20, rankWeightQuality: 10, rankWeightDistance: 10,
  rankTieBreak: 'trafficDirection', rankPoolSize: 100,
  mealPeriodPriorityEnabled: true, mealPeriodFallback: 'adjacent', mealPeriodFallbackLayers: [...MEAL_PERIOD_LAYER_DEFAULT_ORDER],
  coldStartRegionScope: 'delivery',
  groupBuyRegionAreas: ['macau', 'taipa'],
  recallMerchantScope: 'trafficOnly',
  similarRankMode: 'inherit', similarRankPreset: 'matchFirst', similarRankFactors: [],
  similarRankWeightMatch: 60, similarRankWeightTraffic: 20, similarRankWeightQuality: 10, similarRankWeightDistance: 10,
  similarRankTieBreak: 'trafficDirection',
  similarRankScope: 'shared', similarAnchor: 'clickedMerchant', similarBlendRatio: 70,
  similarChainEnabled: true, similarChainDepth: 2,
}

interface FieldDefinition {
  label: string
  group: TrafficGroup
  kind: 'number' | 'boolean' | 'select' | 'multiple' | 'hidden'
  min?: number
  max?: number
  unit?: string
  precision?: number
  options?: { label: string; value: string }[]
  dependencies?: TrafficFieldName[]
  disabled?: boolean
}
const priorityOptions = [
  { label: '匹配度优先', value: 'matchFirst' },
  { label: '剩余流量包优先（历史策略）', value: 'trafficBalance' },
  { label: '混合评分（历史策略）', value: 'hybrid' },
]
const numberField = (label: string, group: TrafficGroup, min: number, max: number, unit: string, dependencies?: TrafficFieldName[]): FieldDefinition =>
  ({ label, group, kind: 'number', min, max, unit, precision: 0, dependencies })

export const TRAFFIC_FIELDS: Record<TrafficFieldName, FieldDefinition> = {
  statusOpen: { label: '营业中', group: 'availability', kind: 'boolean', disabled: true },
  statusRest: { label: '休息一会，马上回来', group: 'availability', kind: 'boolean' },
  statusOverwhelmed: { label: '爆单了，暂停接单一会', group: 'availability', kind: 'boolean' },
  // 休息打烊已拆分为两个子状态：接收预定可配（statusClosedReservation），不接收预定强制不展示（statusClosed 恒 false）。
  statusClosed: { label: '休息打烊 · 不接收预定', group: 'availability', kind: 'boolean', disabled: true },
  statusClosedReservation: { label: '休息打烊 · 接收预定', group: 'availability', kind: 'boolean' },
  soldOutFilterEnabled: { label: '售罄与下架过滤', group: 'availability', kind: 'boolean' },
  consistencyCheckInterval: numberField('数据一致性检查周期', 'availability', 1, 1440, '分钟'),
  productCheckInterval: numberField('商品可用性检查周期', 'availability', 1, 60, '分钟', ['soldOutFilterEnabled']),
  merchantExposureStrategy: { label: '当前保存的曝光策略', group: 'matching', kind: 'hidden' },
  // 统计范围固定为全部历史（自定义周期因技术实现难度取消）：以下 4 个键不再渲染选择器，
  // 仅保留在契约白名单中透传存量参数，兴趣匹配模块以固定口径卡展示（见 sections.tsx）。
  merchantKeywordStatsMode: { label: '商家标签统计范围', group: 'matching', kind: 'select', options: [] },
  merchantKeywordStatsDays: numberField('商家统计周期', 'matching', 1, 365, '天', ['merchantKeywordStatsMode']),
  userKeywordStatsMode: { label: '用户标签统计范围', group: 'matching', kind: 'select', options: [] },
  userKeywordStatsDays: numberField('用户统计周期', 'matching', 1, 365, '天', ['userKeywordStatsMode']),
  // 商家标签由众多买家订单聚合、用户标签仅本人订单累加，量级不对称，门槛分侧独立配置。
  userPreferenceMinScore: numberField('用户偏好识别最低分', 'matching', 1, 100, '分'),
  merchantPreferenceMinScore: numberField('商家偏好识别最低分', 'matching', 1, 1000, '分'),
  // 仅豁免直接匹配相似度的标签截断；覆盖率、准入、热度及协同仍使用达标标签。
  matchingIncludeSubthresholdTags: { label: '标签截断豁免', group: 'matching', kind: 'boolean' },
  // 全局质量硬开关已退役：付费但暂无评分的商家不应被排除；质量改为冷启动软优选（qualityScore 维度）。
  qualityFilterEnabled: { label: '启用商家质量门槛', group: 'availability', kind: 'boolean' },
  coverageFilterEnabled: { label: '启用最低覆盖比例', group: 'matching', kind: 'boolean' },
  matchThreshold: { ...numberField('最低覆盖比例', 'matching', 1, 100, '%', ['coverageFilterEnabled']) },
  // 用户协同／商家冷启动／准空弱相关共享的探索总上限：分母是本广告可用坑位，默认 30%，硬上限 50%。
  explorationCapPercent: { ...numberField('探索预留共享总上限', 'exploration', 10, 50, '%') },
  // 普通投流与点击后协同独立启用、独立调门槛，共用用户邻居与 CF 计算；旧记录缺省关闭。
  matchingUserSimilarEnabled: { label: '启用用户协同补充', group: 'exploration', kind: 'boolean' },
  matchingUserSimilarThreshold: { ...numberField('协同补充最低用户相似度', 'exploration', 1, 100, '%', ['matchingUserSimilarEnabled']) },
  // 补充方式：不足时补充＝直接匹配优先、协同只补缺口（保护付费直接匹配曝光）；
  // 按比例预留＝探索配额，即使直接匹配充足也先给协同留坑位×比例（向下取整）；固定坑位＝预留指定 X 个请求，运行时受 min(X,L)、共享上限与优先级约束；任一路不足回补另一路。
  matchingUserSimilarMode: { label: '协同补充方式', group: 'exploration', kind: 'select',
    dependencies: ['matchingUserSimilarEnabled'], options: [
      { label: '不足时补充（默认・直接匹配优先）', value: 'fill' }, { label: '按比例预留（探索配额・直接充足也预留）', value: 'ratio' }, { label: '固定坑位（指定 X 个・直接充足也预留）', value: 'fixed' },
    ] },
  matchingUserSimilarRatio: { ...numberField('协同预留比例', 'exploration', 1, 100, '%', ['matchingUserSimilarEnabled', 'matchingUserSimilarMode']) },
  matchingUserSimilarSlots: { ...numberField('协同固定坑位', 'exploration', 1, 10, '个', ['matchingUserSimilarEnabled', 'matchingUserSimilarMode']) },
  // 标签上限已退役：按分截断会漏掉排名靠后但与对方重合的标签；匹配改为全部达标标签参与，字段保持挂载透传存量。
  maxUserTags: numberField('参与匹配的标签上限', 'matching', 1, 20, '个'),
  // 探索位＝达标标签之外额外纳入的新标签数（加法，不再从上限里扣）；只参与相似度、不计入覆盖率分母。
  explorationSlots: numberField('新偏好探索标签数', 'matching', 0, 10, '个'),
  maxMerchantsPerKeyword: numberField('同标签商家展示上限', 'frequency', 1, 10, '家'),
  // 外卖频控窗口不必整小时：支持小数（0.5 小时=30 分钟），下限 0.5 小时。
  merchantFreqHours: { ...numberField('同商家统计窗口', 'frequency', 0.5, 24, '小时'), precision: 1 },
  merchantFreqTimes: numberField('同商家最多展示', 'frequency', 1, 20, '次'),
  keywordFreqHours: numberField('同标签统计窗口', 'frequency', 1, 24, '小时'),
  keywordFreqTimes: numberField('同标签最多展示', 'frequency', 1, 20, '次'),
  merchantDecayDays: numberField('商家标签衰减周期', 'matching', 1, 365, '天'),
  merchantDecayPoints: numberField('商家标签每次减分', 'matching', 1, 100, '分'),
  // 保留＝豁免「衰减到0即删」（保留最热 N 个）；清理＝保留标签无变动过期；二者不矛盾，口径见 sections 衰减弹层。
  merchantRetainedTagCount: numberField('商家保留最热标签数', 'matching', 0, 50, '个'),
  merchantTagIdleClearDays: { ...numberField('商家标签无新增清理天数', 'matching', 1, 365, '天') },
  userDecayDays: numberField('用户标签衰减周期', 'matching', 1, 365, '天'),
  userDecayPoints: numberField('用户标签每次减分', 'matching', 1, 100, '分'),
  userRetainedTagCount: numberField('用户保留最热标签数', 'matching', 0, 50, '个'),
  userTagIdleClearDays: { ...numberField('用户标签无新增清理天数', 'matching', 1, 365, '天') },
  newTagBoostMultiplier: numberField('新标签有效分加速倍数', 'matching', 1, 10, '倍'),
  maxBoostTagCount: numberField('同时加速标签上限', 'matching', 1, 50, '个'),
  generativeRecommendEnabled: { label: '浏览后相似推荐', group: 'similarRec', kind: 'boolean' },
  generativeTriggerMode: { label: '触发条件', group: 'similarRec', kind: 'select', dependencies: ['generativeRecommendEnabled'], options: [
    { label: '点击即触发', value: 'instant' }, { label: '停留达到时长后触发', value: 'dwell' },
  ] },
  dwellTimeThreshold: numberField('停留时长门槛', 'similarRec', 3, 120, '秒', ['generativeRecommendEnabled', 'generativeTriggerMode']),
  generativeTriggerScope: { label: '触发范围', group: 'similarRec', kind: 'select', dependencies: ['generativeRecommendEnabled'], options: [
    { label: '全部坑位（含非投流）', value: 'all' }, { label: '仅投流坑位', value: 'trafficOnly' },
  ] },
  generativeMerchantCount: numberField('每次推荐商家数量', 'similarRec', 1, 2, '家', ['generativeRecommendEnabled']),
  // 历史优先级枚举已被共用排序规则取代：保持挂载透传存量，UI 不再提供选择。
  generativePriorityMode: { label: '第 1 家优先级', group: 'similarRec', kind: 'select', options: priorityOptions, dependencies: ['generativeRecommendEnabled'] },
  generativePriorityMode2: { label: '第 2 家优先级', group: 'similarRec', kind: 'select', options: priorityOptions, dependencies: ['generativeRecommendEnabled', 'generativeMerchantCount'] },
  generativeDailyLimitMode: { label: '单用户每日触发限制', group: 'frequency', kind: 'select', dependencies: ['generativeRecommendEnabled'], options: [
    { label: '限制次数', value: 'limited' }, { label: '不限制', value: 'unlimited' },
  ] },
  generativeDailyLimit: numberField('单用户每日触发上限', 'frequency', 1, 50, '次', ['generativeRecommendEnabled', 'generativeDailyLimitMode']),
  generativeSkipMerchantCount: numberField('再次触发前跳过商家点击', 'similarRec', 0, 50, '家', ['generativeRecommendEnabled']),
  newUserDimensions: { label: '用户冷启动排序维度', group: 'ranking', kind: 'multiple', options: [
    { label: '剩余流量包', value: 'remainingTraffic' }, { label: '商家质量分', value: 'qualityScore' },
    { label: '区域热门度', value: 'regionPopular' }, { label: '订单完成率', value: 'completionRate' }, { label: '距离', value: 'distance' },
  ] },
  qualityScoreThreshold: { ...numberField('综合评分优选线', 'ranking', 0, 5, '分', ['newUserDimensions']), precision: 1 },
  regionPopularStatsDays: numberField('热门度统计周期', 'ranking', 1, 365, '天', ['newUserDimensions']),
  popularityMetrics: { label: '热门度指标', group: 'ranking', kind: 'multiple', dependencies: ['newUserDimensions'], options: [
    { label: '下单数', value: 'orderCount' }, { label: '访问量', value: 'visitCount' }, { label: '复购率', value: 'repurchaseRate' },
  ] },
  regionPopularTopPercent: numberField('区域热门度前百分比', 'ranking', 1, 100, '%', ['newUserDimensions']),
  completionRateThreshold: numberField('订单完成率门槛', 'ranking', 0, 100, '%', ['newUserDimensions']),
  completionMinOrderCount: numberField('完成率最低订单样本', 'ranking', 1, 10000, '单', ['newUserDimensions']),
  // 一期：剩余流量包方向可配（剩余多优先/剩余少优先），默认剩余多优先以加速大包消耗。
  remainingTrafficDirection: { label: '流量包排序方向', group: 'ranking', kind: 'select', options: [
    { label: '剩余多优先', value: 'moreFirst' }, { label: '剩余少优先', value: 'lessFirst' },
  ] },
  // 商家冷启动（0 标签供给）：关闭＝全走匹配准入；开启＝预留坑位（探索配额，比例或固定），0 标签候选不足回补匹配路径。
  // 与已退役 newMerchantBoost*（仅新店扶持）不同：覆盖新店＋标签清零老商家；比例上限 50%、固定上限 10 坑保护匹配主路。
  merchantColdStartEnabled: { label: '启用商家冷启动预留', group: 'exploration', kind: 'boolean' },
  // 预留方式：比例＝随本广告坑位数缩放（向下取整）；固定＝指定 X 个请求，运行时 min(X,L) 后受共享上限与优先级约束。
  merchantColdStartReserveMode: { label: '商家冷启动预留方式', group: 'exploration', kind: 'select', dependencies: ['merchantColdStartEnabled'], options: [
    { label: '按比例预留（随坑位数缩放）', value: 'ratio' }, { label: '固定坑位（指定 X 个）', value: 'fixed' },
  ] },
  merchantColdStartRatio: { ...numberField('商家冷启动预留比例', 'exploration', 1, 50, '%', ['merchantColdStartEnabled', 'merchantColdStartReserveMode']) },
  merchantColdStartSlots: { ...numberField('商家冷启动固定坑位', 'exploration', 1, 10, '个', ['merchantColdStartEnabled', 'merchantColdStartReserveMode']) },
  // 商家冷启动排序维度与用户冷启动同形态（勾选式・至少一项）：距离/剩余流量包归一等权综合，质量分软优选；独立字段不与用户侧耦合。
  merchantColdStartDimensions: { label: '商家冷启动排序维度', group: 'exploration', kind: 'multiple', dependencies: ['merchantColdStartEnabled'], options: [
    { label: '剩余流量包', value: 'remainingTraffic' }, { label: '商家质量分', value: 'qualityScore' }, { label: '距离', value: 'distance' },
  ] },
  merchantColdStartQualityThreshold: { ...numberField('商家冷启动评分优选线', 'exploration', 0, 5, '分', ['merchantColdStartEnabled', 'merchantColdStartDimensions']), precision: 1 },
  merchantColdStartDirection: { label: '商家冷启动流量方向', group: 'exploration', kind: 'select', dependencies: ['merchantColdStartEnabled', 'merchantColdStartDimensions'], options: [
    { label: '剩余多优先', value: 'moreFirst' }, { label: '剩余少优先', value: 'lessFirst' },
  ] },
  // 商家冷启动同分决胜：复用排序同分决胜枚举；0 标签商家匹配分与匹配标签热度恒 0，两轴永远打不平故剔除（与同分决胜死选项过滤同理念），默认随机探索。
  merchantColdStartTieBreak: { label: '商家冷启动同分决胜', group: 'exploration', kind: 'select', dependencies: ['merchantColdStartEnabled'],
    options: RANK_TIE_BREAK_OPTIONS.filter(o => !['match', 'tagHeat'].includes(o.value)) },
  // 准空弱相关（有标签但全部低于 θ_m）：独立开关＋独立配额＋独立同分决胜；排序用标签名 Jaccard（不计分），公式仅在试算展示。
  quasiEmptyEnabled: { label: '启用准空弱相关预留', group: 'exploration', kind: 'boolean' },
  quasiEmptyReserveMode: { label: '准空预留方式', group: 'exploration', kind: 'select', dependencies: ['quasiEmptyEnabled'], options: [
    { label: '按比例预留（随坑位数缩放）', value: 'ratio' }, { label: '固定坑位（指定 X 个）', value: 'fixed' },
  ] },
  quasiEmptyRatio: { ...numberField('准空预留比例', 'exploration', 1, 50, '%', ['quasiEmptyEnabled', 'quasiEmptyReserveMode']) },
  quasiEmptySlots: { ...numberField('准空固定坑位', 'exploration', 1, 10, '个', ['quasiEmptyEnabled', 'quasiEmptyReserveMode']) },
  quasiEmptyTieBreak: { label: '准空同分决胜', group: 'exploration', kind: 'select', dependencies: ['quasiEmptyEnabled'],
    options: RANK_TIE_BREAK_OPTIONS.filter(o => !['match', 'tagHeat'].includes(o.value)) },
  // 新商家扶持字段已退役：新店与标签清零商家统一走 merchantColdStart* 预留；旧字段保持挂载透传存量。
  newMerchantBoostEnabled: { label: '新商家冷启动扶持', group: 'ranking', kind: 'boolean' },
  newMerchantDays: numberField('新商家判定天数', 'ranking', 1, 90, '天', ['newMerchantBoostEnabled']),
  newMerchantExplorationSlots: numberField('新商家探索坑位', 'ranking', 0, 10, '个', ['newMerchantBoostEnabled']),
  // 相似推荐三模式（可叠加）：商家相似/用户相似/同类目；相似度基于标签有效分向量。
  similarRecModes: { label: '推荐模式', group: 'similarRec', kind: 'multiple', dependencies: ['generativeRecommendEnabled'], options: [
    { label: '商家相似推荐', value: 'merchantSimilar' }, { label: '用户协同推荐', value: 'userSimilar' }, { label: '同类目商家推荐', value: 'sameCategory' },
  ] },
  // 全局填充顺序已退役：改为按坑位选来源（见 similarRecSlot1/2Source），保持挂载透传存量。
  similarRecPriority: { label: '候选填充顺序（已退役）', group: 'similarRec', kind: 'select',
    dependencies: ['generativeRecommendEnabled'], options: [
      { label: '按顺序（商家相似优先）', value: 'merchantFirst' },
      { label: '用户协同优先', value: 'userFirst' },
    ] },
  // 按坑位选优先来源：可选项只列已勾选模式；第 2 位仅在选择 2 家时激活。
  similarRecSlot1Source: { label: '第 1 位优先来源', group: 'similarRec', kind: 'select',
    dependencies: ['generativeRecommendEnabled'], options: [
      { label: '商家相似推荐', value: 'merchantSimilar' }, { label: '用户协同推荐', value: 'userSimilar' }, { label: '同类目商家推荐', value: 'sameCategory' },
    ] },
  similarRecSlot2Source: { label: '第 2 位优先来源', group: 'similarRec', kind: 'select',
    dependencies: ['generativeRecommendEnabled', 'generativeMerchantCount'], options: [
      { label: '商家相似推荐', value: 'merchantSimilar' }, { label: '用户协同推荐', value: 'userSimilar' }, { label: '同类目商家推荐', value: 'sameCategory' },
    ] },
  userSimilarThreshold: { ...numberField('相似用户最低相似度', 'similarRec', 1, 100, '%', ['generativeRecommendEnabled', 'similarRecModes']) },
  // 算法级相似度算法：兴趣匹配匹配分与相似推荐相似度共用；覆盖率只管兴趣匹配准入（广度），相似度管排序（强度）。
  // 不随相似推荐开关门控：相似推荐关闭时兴趣匹配仍用它算匹配分。
  similarityMetric: { label: '相似度算法', group: 'matching', kind: 'select', options: [
    { label: '余弦相似度', value: 'cosine' }, { label: '加权 Jaccard', value: 'weightedJaccard' },
  ] },
  similarityThreshold: numberField('相似度门槛', 'similarRec', 1, 100, '%', ['generativeRecommendEnabled', 'similarRecModes']),
  categoryMatchLevel: { label: '类目匹配层级', group: 'similarRec', kind: 'select', dependencies: ['generativeRecommendEnabled', 'similarRecModes'], options: [
    { label: '一级类目', value: 'primary' }, { label: '二级类目', value: 'secondary' },
  ] },
  // ── 召回范围·商家侧（锁定口径：只召回已购投流的商家；其它召回类型待后续开放，执行未接入）──
  recallMerchantScope: { label: '商家召回范围', group: 'recall', kind: 'select', options: [
    { label: '仅投流商家', value: 'trafficOnly' }, { label: '全量商家（待开放）', value: 'allMerchants' },
  ] },
  // ── 召回范围（约束匹配/冷启动两路候选池；仅两档：配送范围内 / 用户所在商圈；口径见 sections.tsx 问号弹层）──
  coldStartRegionScope: { label: '区域召回范围', group: 'recall', kind: 'select', options: [
    { label: '配送范围内', value: 'delivery' }, { label: '用户所在商圈', value: 'tradeArea' },
  ] },
  // 团购到店投流专属多选区域（批次 6）：外卖分支不渲染，仅团购分支取；默认两者全选，空数组由表单校验拦截。
  groupBuyRegionAreas: { label: '团购召回区域', group: 'recall', kind: 'multiple', options: [
    { label: '澳門區域', value: 'macau' }, { label: '氹仔區域', value: 'taipa' },
  ] },
  // ── 排序规则①：匹配路径排序（双方有达标标签的候选集→坑位）──
  rankPreset: { label: '排序策略', group: 'ranking', kind: 'select', options: [
    { label: '匹配优先', value: 'matchFirst' }, { label: '消耗优先', value: 'consumeFirst' },
    { label: '自定义因子', value: 'custom' },
  ] },
  rankFactors: { label: '参与排序因子', group: 'ranking', kind: 'multiple', options: RANK_FACTOR_OPTIONS },
  // 权重数值已退役（改为勾选因子等权）：保持挂载透传存量，不再展示/校验。
  rankWeightMatch: numberField('权重·匹配分', 'ranking', 0, 100, '%'),
  rankWeightTraffic: numberField('权重·流量余量', 'ranking', 0, 100, '%'),
  rankWeightQuality: numberField('权重·质量分', 'ranking', 0, 100, '%'),
  rankWeightDistance: numberField('权重·距离', 'ranking', 0, 100, '%'),
  rankTieBreak: { label: '同分决胜', group: 'ranking', kind: 'select', options: RANK_TIE_BREAK_OPTIONS },
  // 候选池上限已退役：坑位数由瀑布流策略决定，本算法对全量已购商家打分排序；
  // 截断会使长尾广告主永不轮转、违背按购买量消耗。保持挂载透传存量。
  rankPoolSize: numberField('候选池上限', 'ranking', 10, 2000, '家'),
  // 当前时段优先＝召回后推荐按当前主营时段（餐段）优先展示：排序前先按当前餐段过滤候选；不足时按「候选不足补齐」分层补，
  // 或交由瀑布流配置的自然流量兜底算法补位（不在本模块配）。
  mealPeriodPriorityEnabled: { label: '当前时段优先', group: 'recall', kind: 'boolean' },
  // 旧单值字段仅作派生兼容：隐藏挂载、不再编辑，真源是 mealPeriodFallbackLayers；瀑布流兜底已固定为终态。
  mealPeriodFallback: { label: '候选不足补齐', group: 'recall', kind: 'hidden' },
  mealPeriodFallbackLayers: { label: '候选不足补齐', group: 'recall', kind: 'multiple', dependencies: ['mealPeriodPriorityEnabled'], options: [...MEAL_PERIOD_LAYER_OPTIONS] },
  // ── 相似推荐·独立优先级（可沿用总排序或独立配置）──
  similarRankMode: { label: '优先级来源', group: 'similarRec', kind: 'select', dependencies: ['generativeRecommendEnabled'], options: [
    { label: '沿用匹配路径排序', value: 'inherit' }, { label: '独立配置', value: 'independent' },
  ] },
  similarRankPreset: { label: '独立排序策略', group: 'similarRec', kind: 'select', dependencies: ['generativeRecommendEnabled', 'similarRankMode'], options: [
    { label: '匹配优先', value: 'matchFirst' }, { label: '消耗优先', value: 'consumeFirst' },
    { label: '自定义因子', value: 'custom' },
  ] },
  similarRankFactors: { label: '独立参与因子', group: 'similarRec', kind: 'multiple', dependencies: ['generativeRecommendEnabled', 'similarRankMode'], options: RANK_FACTOR_OPTIONS },
  similarRankWeightMatch: numberField('独立权重·匹配分', 'similarRec', 0, 100, '%', ['generativeRecommendEnabled', 'similarRankMode']),
  similarRankWeightTraffic: numberField('独立权重·流量余量', 'similarRec', 0, 100, '%', ['generativeRecommendEnabled', 'similarRankMode']),
  similarRankWeightQuality: numberField('独立权重·质量分', 'similarRec', 0, 100, '%', ['generativeRecommendEnabled', 'similarRankMode']),
  similarRankWeightDistance: numberField('独立权重·距离', 'similarRec', 0, 100, '%', ['generativeRecommendEnabled', 'similarRankMode']),
  similarRankTieBreak: { label: '独立同分决胜', group: 'similarRec', kind: 'select', dependencies: ['generativeRecommendEnabled', 'similarRankMode'], options: RANK_TIE_BREAK_OPTIONS },
  // 退役：排序范围/链式触发已被「优先级来源」与每日上限+同商家曝光频控取代，保持挂载透传存量。
  similarRankScope: { label: '排序范围', group: 'similarRec', kind: 'select', dependencies: ['generativeRecommendEnabled'], options: [
    { label: '沿用共用排序规则', value: 'shared' }, { label: '仅按相似度排序', value: 'similarityOnly' },
  ] },
  similarAnchor: { label: '相似度锚点', group: 'similarRec', kind: 'select', dependencies: ['generativeRecommendEnabled', 'similarRecModes'], options: [
    { label: '被点击商家标签向量', value: 'clickedMerchant' }, { label: '当前用户标签向量', value: 'user' },
    { label: '商家＋用户融合', value: 'blend' },
  ] },
  similarBlendRatio: numberField('融合时商家权重', 'similarRec', 0, 100, '%', ['generativeRecommendEnabled', 'similarAnchor']),
  similarChainEnabled: { label: '允许对推荐商家再次触发', group: 'similarRec', kind: 'boolean', dependencies: ['generativeRecommendEnabled'] },
  similarChainDepth: numberField('链式触发最大层数', 'similarRec', 1, 3, '层', ['generativeRecommendEnabled', 'similarChainEnabled']),
}

export const TRAFFIC_FIELD_NAMES = Object.keys(TRAFFIC_DEFAULTS) as TrafficFieldName[]

/** 退役字段仅归档，不参与新配置的校验和执行输入。条件关闭的现行字段不属于退役字段。
 *  探索与坑位填充已移出投流（迁通用能力探索能力）：共享上限/协同/商家冷启动/准空全部退役，隐藏挂载透传存量。 */
export const TRAFFIC_RETIRED_FIELDS: readonly TrafficFieldName[] = [
  'merchantExposureStrategy', 'maxUserTags', 'rankPoolSize', 'explorationSlots', 'qualityFilterEnabled',
  'maxMerchantsPerKeyword', 'keywordFreqHours', 'keywordFreqTimes',
  'merchantRetainedTagCount', 'userRetainedTagCount',
  'newTagBoostMultiplier', 'maxBoostTagCount', 'newMerchantBoostEnabled', 'newMerchantDays', 'newMerchantExplorationSlots',
  'regionPopularStatsDays', 'popularityMetrics', 'regionPopularTopPercent', 'completionRateThreshold', 'completionMinOrderCount',
  'generativePriorityMode', 'generativePriorityMode2', 'generativeTriggerScope', 'generativeSkipMerchantCount', 'similarRecPriority',
  'similarRankScope', 'similarAnchor', 'similarBlendRatio', 'similarChainEnabled', 'similarChainDepth',
  'rankWeightMatch', 'rankWeightTraffic', 'rankWeightQuality', 'rankWeightDistance',
  'similarRankWeightMatch', 'similarRankWeightTraffic', 'similarRankWeightQuality', 'similarRankWeightDistance',
  // 探索与坑位填充（已移出投流）：共享上限＋用户协同＋商家冷启动＋准空弱相关。
  'explorationCapPercent',
  'matchingUserSimilarEnabled', 'matchingUserSimilarThreshold', 'matchingUserSimilarMode', 'matchingUserSimilarRatio', 'matchingUserSimilarSlots',
  'merchantColdStartEnabled', 'merchantColdStartReserveMode', 'merchantColdStartRatio', 'merchantColdStartSlots',
  'merchantColdStartDimensions', 'merchantColdStartQualityThreshold', 'merchantColdStartDirection', 'merchantColdStartTieBreak',
  'quasiEmptyEnabled', 'quasiEmptyReserveMode', 'quasiEmptyRatio', 'quasiEmptySlots', 'quasiEmptyTieBreak',
]
/** 已固定为全部历史的废弃选择项（仅透传兼容存量参数，UI 不再提供选择）。 */
export const TRAFFIC_FIXED_STATS_FIELDS = [
  'merchantKeywordStatsMode', 'merchantKeywordStatsDays', 'userKeywordStatsMode', 'userKeywordStatsDays',
] as const
export const isParamsObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** 预设/自定义归一（读/写同口径）：预设不保留因子勾选；存量 balanced 转自定义并回退默认子集；
 * 纯余量排序时「按流量包方向」决胜无意义，归一为质量分高者优先。 */
function normalizeRankPreset(target: TrafficAlgorithmValues, prefix: RankPrefix) {
  const presetField = rankField(prefix, 'Preset')
  const factorsField = rankField(prefix, 'Factors')
  const tieField = rankField(prefix, 'TieBreak')
  if (target[presetField] === 'balanced') {
    target[presetField] = 'custom'
    if (target[factorsField].length === 0) target[factorsField] = [...RANK_CUSTOM_DEFAULT_FACTORS]
  }
  if (target[presetField] !== 'custom') target[factorsField] = []
  // 死选项迁移：当前决胜与主排序同轴时永远打不平，归一到首个活选项。
  const dead = deadTieBreaks(target[presetField], target[factorsField])
  if (dead.includes(String(target[tieField]))) {
    target[tieField] = RANK_TIE_BREAK_OPTIONS.find(o => !dead.includes(o.value))?.value ?? 'random'
  }
}

/** 只接受契约中的基础类型；异常配置阻止编辑，不能静默以默认值覆盖。 */
export function readTrafficParams(raw: unknown): TrafficAlgorithmValues {
  if (!isParamsObject(raw)) throw new Error('投流配置格式无效，请检查原始配置后重试')
  const source = raw
  const result = { ...TRAFFIC_DEFAULTS }
  function restore<K extends TrafficFieldName>(name: K) {
    const value = source[name] === undefined ? TRAFFIC_DEFAULTS[name] : source[name]
    const kind = TRAFFIC_FIELDS[name].kind
    const valid = kind === 'number' ? value === null || (typeof value === 'number' && Number.isFinite(value))
      : kind === 'boolean' ? typeof value === 'boolean'
      : kind === 'multiple' ? Array.isArray(value) && value.every(item => typeof item === 'string')
      : typeof value === 'string'
    if (!valid && TRAFFIC_RETIRED_FIELDS.includes(name)) {
      result[name] = TRAFFIC_DEFAULTS[name]
      return
    }
    if (!valid) throw new Error(`投流配置“${trafficFieldLabel(name)}”格式无效，请检查后重试`)
    // 已按字段种类验证后赋值；数组独立复制，避免污染默认值及原始配置。
    result[name] = (Array.isArray(value) ? [...value] : value) as TrafficAlgorithmValues[K]
  }
  TRAFFIC_FIELD_NAMES.forEach(restore)
  // 质量软优选迁移：v4 记录直接信任现行勾选（内部二次 read 会把已归一值误当旧记录重迁移）；
  // v3 及更早为固定生效语义，收敛为默认勾选，质量软优选沿用勾选；
  // 更早版本：旧全局硬开关或旧维度里的 qualityScore → 冷启动 qualityScore 维度；默认关闭。
  if (source.trafficConfigVersion !== TRAFFIC_CONFIG_VERSION) {
    const qualityEnabled = source.trafficConfigVersion !== 3 && source.qualityFilterEnabled !== undefined
      ? source.qualityFilterEnabled === true
      : Array.isArray(source.newUserDimensions) && source.newUserDimensions.includes('qualityScore')
    result.newUserDimensions = [...COLD_START_DEFAULT_DIMENSIONS, ...(qualityEnabled ? ['qualityScore'] : [])]
  }
  // 覆盖率开关迁移：显式 null 保留待配置；缺失/旧 0 → 关闭且隐藏值回 30；旧正数 → 开启并保留；显式开关优先。
  const rawCoverage = source.matchThreshold
  const oldCoverage = typeof rawCoverage === 'number' ? rawCoverage : null
  result.coverageFilterEnabled = source.coverageFilterEnabled !== undefined
    ? source.coverageFilterEnabled === true
    : oldCoverage !== null && oldCoverage > 0
  result.matchThreshold = rawCoverage === null ? null : oldCoverage !== null && oldCoverage > 0 ? oldCoverage : 30
  const knownModes = ['merchantSimilar', 'userSimilar', 'sameCategory']
  const previousModes = result.similarRecModes
  result.similarRecModes = [...new Set(previousModes.filter(mode => knownModes.includes(mode)))]
  // 只启用了已下线模式的旧配置保持关闭，不能静默替换为另一种推荐。
  if (previousModes.length > 0 && result.similarRecModes.length === 0) result.generativeRecommendEnabled = false
  if (result.similarityMetric === 'overlap') result.similarityMetric = 'weightedJaccard'
  if (['district', 'city'].includes(result.coldStartRegionScope)) result.coldStartRegionScope = 'delivery'
  RANK_PREFIXES.forEach(prefix => normalizeRankPreset(result, prefix))
  // 存量 none＝「不补齐」，语义即交由瀑布流自然流量兜底算法补位，统一归一为 waterfall。
  if (result.mealPeriodFallback === 'none') result.mealPeriodFallback = 'waterfall'
  // 补齐层真源是 layers；仅当存量记录显式带旧单值字段时才由它单向派生（空对象/新记录用默认顺序），不反向覆盖。
  if (source.mealPeriodFallbackLayers === undefined && source.mealPeriodFallback !== undefined) {
    result.mealPeriodFallbackLayers = mealPeriodLayersFromLegacy(result.mealPeriodFallback)
  }
  result.mealPeriodFallbackLayers = normalizeMealPeriodLayers(result.mealPeriodFallbackLayers)
  return result
}

/** currentVersion=4 表示写入现行版本：维度勾选直接信任入参（内部二次 read 会把已归一值误当旧记录重迁移）。
 * businessType=groupBuy 时自动将外卖专属字段归一：四个开关强制归一、coldStartRegionScope 写 tradeArea（旧枚举保留，实际不取）、
 * mealPeriod 自动关闭且补齐层清空；UI 已隐藏面板但旧字段保持挂载不卸载，回到外卖入口不丢历史。 */
export function serializeTrafficParams(values: unknown, currentVersion?: number, businessType?: 'delivery' | 'groupBuy', targetType?: 'store' | 'product'): Partial<TrafficAlgorithmValues> {
  const result = readTrafficParams(values)
  // 统计范围已固定为全部历史：选择器字段不再挂载，存量 custom 值在保存时统一归一，
  // 避免旧记录的自定义周期透传回参数、误导后续接入的执行服务。
  const fix = <K extends TrafficFieldName>(name: K) => { result[name] = TRAFFIC_DEFAULTS[name] }
  for (const name of TRAFFIC_FIXED_STATS_FIELDS) fix(name)
  // 营业中强制纳入、休息打烊·不接收预定强制排除：存量 true 在保存时归一，不把旧口径透传回执行端。
  result.statusOpen = true
  result.statusClosed = false
  // 重叠系数与 Jaccard 同族易混，一期收敛：存量 overlap 归一为加权 Jaccard。
  if (result.similarityMetric === 'overlap') result.similarityMetric = 'weightedJaccard'
  // 区域召回收敛为两档：存量「同行政区/同城」归一为「配送范围内」，不把已废弃枚举透传回参数。
  if (result.coldStartRegionScope === 'district' || result.coldStartRegionScope === 'city') result.coldStartRegionScope = 'delivery'
  // 冷启动维度归一：剔除退役维度（regionPopular/completionRate），避免新建/存量写入不可选维度。
  // v4 信任入参勾选（UI 三维度自由勾选、校验保证至少一项，空选兜底默认勾选）；旧版本沿用 read 的旧语义收敛。
  const inputDims = isParamsObject(values) && Array.isArray(values.newUserDimensions)
    ? values.newUserDimensions.filter((d): d is string => typeof d === 'string') : result.newUserDimensions
  if (currentVersion === TRAFFIC_CONFIG_VERSION) {
    const checked = [...new Set(inputDims.filter(d => (V1_DIMENSIONS as readonly string[]).includes(d)))]
    result.newUserDimensions = checked.length > 0 ? checked : [...COLD_START_DEFAULT_DIMENSIONS]
  }
  // 商家冷启动维度归一：剔除非法值、空选兜底默认勾选（与用户侧同口径，独立字段）。
  const merchantDims = [...new Set(result.merchantColdStartDimensions.filter(d => (V1_DIMENSIONS as readonly string[]).includes(d)))]
  result.merchantColdStartDimensions = merchantDims.length > 0 ? merchantDims : [...COLD_START_DEFAULT_DIMENSIONS]
  // 共享探索总上限在任何写入路径都收敛到 10～50，避免直改参数绕过匹配主路保护。
  const cap = Number.isFinite(result.explorationCapPercent) ? Math.trunc(result.explorationCapPercent as number) : 30
  result.explorationCapPercent = Math.min(50, Math.max(10, cap))
  // 按坑位来源写入时归一到已勾选模式（read 保留原值以维持 defaults 不变量）；取消勾选后回退首个已勾选模式。
  if (result.generativeRecommendEnabled && result.similarRecModes.length > 0) {
    if (!result.similarRecModes.includes(result.similarRecSlot1Source)) result.similarRecSlot1Source = result.similarRecModes[0]
    if (!result.similarRecModes.includes(result.similarRecSlot2Source)) result.similarRecSlot2Source = result.similarRecModes[0]
  }
  // 排序范围已被「优先级来源」取代：保存时由 similarRankMode 派生，消除两字段语义重叠导致的后端分叉。
  result.similarRankScope = result.similarRankMode === 'independent' ? 'similarityOnly' : 'shared'
  // 团购召回区域（批次 6）：去重 + 丢弃未知值，保证写入只能是 macau/taipa 的显式子集；
  // 是否为空由表单 rules 拦截（至少选一），不在序列化里静默补全，避免把“未选”洗成“全选”违反 §3.6。
  result.groupBuyRegionAreas = [...new Set(result.groupBuyRegionAreas.filter(area => area === 'macau' || area === 'taipa'))]
  // 预设/自定义归一（读/写同口径）：预设清空因子、纯余量排序修正决胜。
  RANK_PREFIXES.forEach(prefix => normalizeRankPreset(result, prefix))
  // 补齐层为真源；旧单值只写派生兼容值，避免双真值互相覆盖。
  result.mealPeriodFallbackLayers = normalizeMealPeriodLayers(result.mealPeriodFallbackLayers)
  result.mealPeriodFallback = legacyFallbackFromLayers(result.mealPeriodFallbackLayers)
  // 团购到店：无外卖餐段与配送范围语义，相关字段自动归一；面板已隐藏，旧字段依旧写入保证向后兼容。
  if (businessType === 'groupBuy') {
    result.statusRest = false
    result.statusOverwhelmed = false
    result.statusClosed = false
    result.statusClosedReservation = false
    // 旧枚举保留 tradeArea（=用户所在商圈），实际团购召回不取，仅为防止字段回归旧 delivery 语义。
    result.coldStartRegionScope = 'tradeArea'
    result.mealPeriodPriorityEnabled = false
    result.mealPeriodFallbackLayers = []
    result.mealPeriodFallback = legacyFallbackFromLayers([])
    // 商品投流资格硬准入：售罄/下架过滤不允许关闭；检查周期缺失时用现行默认 5 分钟兜底，
    // 正常表单校验仍会要求 1~60 的显式整数，这里只防止旧记录或直接调用序列化时写出 false/null。
    if (targetType === 'product') {
      result.soldOutFilterEnabled = true
      if (result.productCheckInterval == null) result.productCheckInterval = TRAFFIC_DEFAULTS.productCheckInterval
    }
  }
  return Object.fromEntries(Object.entries(result).filter(([key]) => !TRAFFIC_RETIRED_FIELDS.includes(key as TrafficFieldName)))
}

/** 保留扩展参数及历史快照，但禁止原参数合并将退役字段重新带回顶层。 */
export function buildTrafficParams(values: unknown, original: Record<string, unknown> = {}, businessType?: 'delivery' | 'groupBuy', targetType?: 'store' | 'product'): Record<string, unknown> {
  const legacy = isParamsObject(original.legacyTrafficParams) ? { ...original.legacyTrafficParams } : {}
  const extras = { ...original }
  for (const key of TRAFFIC_RETIRED_FIELDS) {
    if (Object.hasOwn(original, key)) legacy[key] = original[key]
    delete extras[key]
  }
  for (const key of ['newUserDimensions', 'similarRecModes'] as const) {
    if (original.trafficConfigVersion !== TRAFFIC_CONFIG_VERSION && Object.hasOwn(original, key)) legacy[key] ??= original[key]
  }
  return { ...extras, ...serializeTrafficParams(values, TRAFFIC_CONFIG_VERSION, businessType, targetType), trafficConfigVersion: TRAFFIC_CONFIG_VERSION,
    ...(Object.keys(legacy).length ? { legacyTrafficParams: legacy } : {}) }
}

export function isTrafficFieldActive(name: TrafficFieldName, values: Partial<TrafficAlgorithmValues>): boolean {
  // 统计范围/周期已固定为全部历史，不再是可编辑字段，永不参与展示与校验；存储值保留原样。
  if (['merchantKeywordStatsMode', 'merchantKeywordStatsDays', 'userKeywordStatsMode', 'userKeywordStatsDays'].includes(name)) return false
  // 退役：标签上限/候选池上限/排序范围/链式触发/新商家扶持/新标签加速不再参与展示与校验，存储值保留原样。
  if (TRAFFIC_RETIRED_FIELDS.includes(name)) return false
  if (name === 'productCheckInterval') return values.soldOutFilterEnabled === true
  if (name === 'rankFactors') return values.rankPreset === 'custom'
  if (name === 'mealPeriodFallback') return false
  if (name === 'mealPeriodFallbackLayers') return values.mealPeriodPriorityEnabled === true
  if (name === 'qualityScoreThreshold') return (values.newUserDimensions ?? []).includes('qualityScore')
  if (name === 'remainingTrafficDirection') return (values.newUserDimensions ?? []).includes('remainingTraffic')
  if (name === 'matchThreshold') return values.coverageFilterEnabled === true
  if (name === 'matchingUserSimilarThreshold') return values.matchingUserSimilarEnabled === true
  if (name === 'matchingUserSimilarMode') return values.matchingUserSimilarEnabled === true
  if (name === 'matchingUserSimilarRatio') return values.matchingUserSimilarEnabled === true && values.matchingUserSimilarMode === 'ratio'
  if (name === 'matchingUserSimilarSlots') return values.matchingUserSimilarEnabled === true && values.matchingUserSimilarMode === 'fixed'
  if (name === 'merchantColdStartReserveMode') return values.merchantColdStartEnabled === true
  if (name === 'merchantColdStartRatio') return values.merchantColdStartEnabled === true && values.merchantColdStartReserveMode === 'ratio'
  if (name === 'merchantColdStartSlots') return values.merchantColdStartEnabled === true && values.merchantColdStartReserveMode === 'fixed'
  if (name === 'merchantColdStartDimensions') return values.merchantColdStartEnabled === true
  if (name === 'merchantColdStartQualityThreshold') return values.merchantColdStartEnabled === true && (values.merchantColdStartDimensions ?? []).includes('qualityScore')
  if (name === 'merchantColdStartDirection') return values.merchantColdStartEnabled === true && (values.merchantColdStartDimensions ?? []).includes('remainingTraffic')
  if (name === 'merchantColdStartTieBreak') return values.merchantColdStartEnabled === true
  if (name === 'quasiEmptyReserveMode') return values.quasiEmptyEnabled === true
  if (name === 'quasiEmptyRatio') return values.quasiEmptyEnabled === true && values.quasiEmptyReserveMode === 'ratio'
  if (name === 'quasiEmptySlots') return values.quasiEmptyEnabled === true && values.quasiEmptyReserveMode === 'fixed'
  if (name === 'quasiEmptyTieBreak') return values.quasiEmptyEnabled === true
  if (name === 'similarRecSlot2Source') return values.generativeRecommendEnabled === true && values.generativeMerchantCount === 2
  if (TRAFFIC_FIELDS[name].dependencies?.includes('generativeRecommendEnabled')) {
    if (!values.generativeRecommendEnabled) return false
    if (name === 'dwellTimeThreshold') return values.generativeTriggerMode === 'dwell'
    if (name === 'generativeDailyLimit') return values.generativeDailyLimitMode === 'limited'
    if (name === 'similarityThreshold') {
      const modes = values.similarRecModes ?? []
      return modes.includes('merchantSimilar')
    }
    if (name === 'categoryMatchLevel') return (values.similarRecModes ?? []).includes('sameCategory')
    if (name === 'userSimilarThreshold') return (values.similarRecModes ?? []).includes('userSimilar')
    if (name === 'similarRankFactors') return values.similarRankMode === 'independent' && values.similarRankPreset === 'custom'
    // 独立优先级子项仅在「独立配置」时激活；沿用坑位排序时隐藏不校验。
    if (name.startsWith('similarRank') && name !== 'similarRankMode') return values.similarRankMode === 'independent'
  }
  return true
}

/** 仅负责前端体验校验；推荐执行与服务端写入仍需后端重验。 */
export function getTrafficFieldError(name: TrafficFieldName, value: unknown, values: Partial<TrafficAlgorithmValues>): string | undefined {
  if (!isTrafficFieldActive(name, values)) return
  const field = TRAFFIC_FIELDS[name]
  const label = trafficFieldLabel(name)
  // 保留标签数/无变动清零天数可留空：留空＝不保留/不清零，不视为缺填。
  if (value === null && ['merchantRetainedTagCount', 'userRetainedTagCount', 'merchantTagIdleClearDays', 'userTagIdleClearDays'].includes(name)) return
  // 补齐层允许为空：空＝仅当前时段层，不足交瀑布流兜底；未知值由归一剔除，不在此报错。
  if (name === 'mealPeriodFallbackLayers') return Array.isArray(value) ? undefined : `${label}必须为列表`
  if (value === undefined || value === null || value === '') return `请填写${label}`
  // 预留档位只展示不可用：执行服务尚未接入「全量商家」混排与计费契约，任何写入路径（直改参数/旧数据）都按无效拒绝。
  if (name === 'recallMerchantScope' && value !== 'trafficOnly') return `${label}当前仅支持「仅投流商家」，全量商家档位尚未开放`
  if (field.kind === 'number') {
    if (typeof value !== 'number' || !Number.isFinite(value)) return `${label}必须为有效数字`
    if (value < field.min! || value > field.max!) return `${label}须在 ${field.min}～${field.max} 之间`
    if (field.precision === 0 && !Number.isInteger(value)) return `${label}必须为整数`
    if (field.precision === 1 && Number(value.toFixed(1)) !== value) return `${label}最多保留一位小数`
  }
  if (field.kind === 'boolean' && typeof value !== 'boolean') return `请选择${label}`
  if (field.kind === 'select' && !field.options?.some(option => option.value === value)) return `请选择有效的${label}`
  if (field.kind === 'multiple' && (!Array.isArray(value) || value.length === 0 || value.some(item => !field.options?.some(option => option.value === item)))) return `${label}至少选择一项有效选项`
}

export function getTrafficGroup(name: string): TrafficGroup | undefined {
  return Object.hasOwn(TRAFFIC_FIELDS, name) ? TRAFFIC_FIELDS[name as TrafficFieldName].group : undefined
}

export function trafficStrategyLabel(strategy: string | undefined): string {
  if (strategy === 'trafficProportional') return '剩余流量包比例分配（历史策略）'
  if (strategy === 'matchFirst') return '兴趣匹配优先'
  return strategy || '待配置'
}

// ── 第二阶段 i18n：短标签键（recommend.trafficCfg.*）；长句业务口径按 Recommend 域惯例保留硬编码。
// 渲染器一律 t(key, { defaultValue: 源中文 })，键缺失/未初始化时回退源文案，单测不依赖语言包。
export const trafficFieldKey = (name: TrafficFieldName): string => `recommend.trafficCfg.field.${name}`
export const trafficOptionKey = (name: TrafficFieldName, value: string): string => {
  const aliases: Partial<Record<TrafficFieldName, TrafficFieldName>> = {
    similarRankPreset: 'rankPreset', similarRankFactors: 'rankFactors', similarRankTieBreak: 'rankTieBreak',
    merchantColdStartDimensions: 'newUserDimensions',
    merchantColdStartTieBreak: 'rankTieBreak',
    quasiEmptyReserveMode: 'merchantColdStartReserveMode',
    quasiEmptyTieBreak: 'rankTieBreak',
  }
  return `recommend.trafficCfg.opt.${aliases[name] ?? name}.${value}`
}
export const trafficGroupKey = (key: TrafficGroup): string => `recommend.trafficCfg.group.${key}`
/** 分值复用已有分值键，分钟保留原键；未知单位按完整字符串编码，避免首字相同导致串义。 */
export const trafficUnitKey = (unit: string): string => {
  const keys: Record<string, string> = {
    '分': 'recommend.scoreUnit', '分钟': 'recommend.trafficCfg.unit.u5206',
    '小时': 'recommend.trafficCfg.unit.u5c0f',
  }
  return keys[unit] ?? `recommend.trafficCfg.unit.u${Array.from(unit, c => c.codePointAt(0)!.toString(16)).join('_')}`
}
/** 字段标签统一走语言包（2026-11-22 已补齐 14 个 field key 的繁中/英文译文并摘除 translateLabel 绕过）；
 *  defaultValue 保留代码简中标签，作为缺译文时的可见兜底。 */
export const trafficFieldLabel = (name: TrafficFieldName): string => i18n.t(trafficFieldKey(name), { defaultValue: TRAFFIC_FIELDS[name].label })
