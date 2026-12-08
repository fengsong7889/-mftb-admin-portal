/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 瀑布流去重与排序规则 · 一期最小集：数据模型与本地演示存储。
 *
 * 边界：
 * - 阶段1前端：规则与引用绑定保存在浏览器 localStorage（按账号分键），不是后端真值；
 * - 引用数 N 只代表当前账号当前浏览器的显式绑定，不是全平台统计；
 * - 本模块只描述配置口径，不代表在线召回 / 混排 / 频控已经接通；
 * - 同页同商家唯一、候选资格与算法频控是平台底线，任何规则参数都不能关闭或放宽。
 *
 * 规则不再依赖参照瀑布流：productOrder 始终是全量产品目录的一个排列，
 * 引用时通过 effectiveOrderFor 与瀑布流实际配置类型求交集。
 */
import type { WaterfallBusinessType, WaterfallDraft } from '@mftb/contracts/waterfallTypes'
import { AlgorithmType } from '@mftb/contracts/recommendConstants'
import { getExtension, getLocalStrategy } from '../waterfallConfig/waterfallExtStore'
import { readDraft } from '../waterfallConfig/waterfallDraft'

export type RuleBusinessChannel = 'food' | 'supermarket' | 'groupBuy'
export type PositionPriority = 'slot' | 'product'
export type RefillPolicy = 'ad_then_natural' | 'natural_then_ad' | 'ad_only' | 'natural_only'

const isPositionPriority = (value: unknown): value is PositionPriority => value === 'slot' || value === 'product'
const isRefillPolicy = (value: unknown): value is RefillPolicy =>
  value === 'ad_then_natural' || value === 'natural_then_ad' || value === 'ad_only' || value === 'natural_only'
const normalizeRefillPolicy = (value: unknown): RefillPolicy => isRefillPolicy(value) ? value : 'ad_then_natural'

export interface WaterfallRule {
  id: string
  name: string
  /** 规则归属频道；创建后不可切换 */
  businessChannel: RuleBusinessChannel
  /** 由 businessChannel 推导，兼容现有 Tab 逻辑 */
  businessType: WaterfallBusinessType
  /** 全量产品目录的完整排列，不是某条瀑布流的子集 */
  productOrder: number[]
  positionPriority: PositionPriority
  /** 原池耗尽后的跨产品／自然补位策略 */
  refillPolicy: RefillPolicy
  status: 1 | 2
  updatedAt: string
  updatedBy: string
  /** 仅旧数据迁移期使用，不是版本或模板概念 */
  migrationPending?: boolean
}

export interface RuleBinding {
  ruleId: string
}

export interface RuleBindingContext {
  channel: RuleBusinessChannel
  types: number[]
}

export interface RuleProduct {
  type: number
  label: string
  kind: 'ad' | 'strategy' | 'organic'
}

/** 规则产品全集：只包含可独立占位类型与自然兜底，不含附着权益。 */
export const WATERFALL_RULE_PRODUCT_CATALOG: RuleProduct[] = [
  { type: AlgorithmType.INVINCIBLE_STAR, label: '無敵星星', kind: 'ad' },
  { type: AlgorithmType.TRAFFIC_AD, label: '投流廣告', kind: 'ad' },
  { type: AlgorithmType.HOT_REVIVE_AD, label: '盤活復甦', kind: 'ad' },
  { type: AlgorithmType.NEW_STORE_AD, label: '新店廣告', kind: 'ad' },
  { type: AlgorithmType.EXCLUSIVE_MERCHANT, label: '聯盟商家', kind: 'ad' },
  { type: AlgorithmType.TIME_SLOT_AD, label: '時段推薦', kind: 'ad' },
  { type: AlgorithmType.BRAND_MERCHANT, label: '品牌商家（KA）', kind: 'ad' },
  { type: AlgorithmType.GUESS_YOU_LIKE, label: '猜你喜歡', kind: 'strategy' },
  { type: AlgorithmType.ORGANIC_TRAFFIC, label: '自然流量', kind: 'organic' },
]

export const DEFAULT_PRODUCT_ORDER = WATERFALL_RULE_PRODUCT_CATALOG.map(item => item.type)

const ALGO_LABEL: Record<number, string> = {
  [AlgorithmType.INVINCIBLE_STAR]: '無敵星星',
  [AlgorithmType.HOT_REVIVE_AD]: '盤活復甦',
  [AlgorithmType.TRAFFIC_AD]: '投流廣告',
  [AlgorithmType.TIME_SLOT_AD]: '時段推薦',
  [AlgorithmType.NEW_STORE_AD]: '新店廣告',
  [AlgorithmType.BRAND_MERCHANT]: '品牌商家（KA）',
  [AlgorithmType.EXCLUSIVE_MERCHANT]: '聯盟商家',
  [AlgorithmType.POPULAR_MERCHANT_KA]: '人氣商家',
  [AlgorithmType.GUESS_YOU_LIKE]: '猜你喜歡',
  [AlgorithmType.ORGANIC_TRAFFIC]: '自然流量',
  [AlgorithmType.GOLDEN_SIGNBOARD]: '金字招牌',
}

export const algoLabel = (type: number): string =>
  WATERFALL_RULE_PRODUCT_CATALOG.find(item => item.type === type)?.label ?? ALGO_LABEL[type] ?? `算法${type}`

export const BUSINESS_LABEL: Record<WaterfallBusinessType, string> = {
  delivery: '外賣到家',
  groupBuy: '團購到店',
}

export const CHANNEL_LABEL: Record<RuleBusinessChannel, string> = {
  food: '美食外賣',
  supermarket: '超市百貨',
  groupBuy: '團購到店',
}

export const allowedChannelsForTab = (businessType: WaterfallBusinessType): RuleBusinessChannel[] =>
  businessType === 'groupBuy' ? ['groupBuy'] : ['food', 'supermarket']

export const businessTypeForChannel = (channel: RuleBusinessChannel): WaterfallBusinessType =>
  channel === 'groupBuy' ? 'groupBuy' : 'delivery'

export const isRuleChannel = (value: unknown): value is RuleBusinessChannel =>
  value === 'food' || value === 'supermarket' || value === 'groupBuy'

/** 从瀑布流草稿取得规则频道；团购优先于默认 bizChannel=food。 */
export function channelOfDraft(draft: Pick<WaterfallDraft, 'businessType' | 'bizChannel'>): RuleBusinessChannel {
  return draft.businessType === 'groupBuy' ? 'groupBuy' : (draft.bizChannel === 'supermarket' ? 'supermarket' : 'food')
}

/** 从瀑布流草稿提取真实占位来源类型：启用坑位算法类型去重 + 启用的自然兜底。 */
export function instanceTypesOf(draft: WaterfallDraft, customNaturalOn?: boolean): number[] {
  const types: number[] = []
  for (const slot of draft.algoSlots ?? []) {
    if (slot.status === 2) continue
    if (!Number.isInteger(slot.algorithmType)) continue
    if (!types.includes(slot.algorithmType)) types.push(slot.algorithmType)
  }
  const naturalActive = draft.displayCategoryMode === 'custom'
    ? (customNaturalOn ?? false) && !!draft.naturalAlgoId
    : !!draft.naturalAlgoId
  if (naturalActive && !types.includes(AlgorithmType.ORGANIC_TRAFFIC)) types.push(AlgorithmType.ORGANIC_TRAFFIC)
  return types
}

/** 将旧顺序扩展为完整产品目录；保留人工相对顺序，缺失类型插入自然流量之前。 */
export function expandProductOrder(current: number[]): number[] {
  const safeCurrent = Array.isArray(current) ? current : []
  const catalogTypes = DEFAULT_PRODUCT_ORDER
  const kept = safeCurrent.filter((type, index) => catalogTypes.includes(type) && safeCurrent.indexOf(type) === index)
  const missing = catalogTypes.filter(type => !kept.includes(type))
  if (!kept.includes(AlgorithmType.ORGANIC_TRAFFIC)) return [...kept, ...missing]
  const organicIndex = kept.indexOf(AlgorithmType.ORGANIC_TRAFFIC)
  return [
    ...kept.slice(0, organicIndex),
    ...missing.filter(type => type !== AlgorithmType.ORGANIC_TRAFFIC),
    ...kept.slice(organicIndex),
  ]
}

export const isFullProductOrder = (order: number[]): boolean =>
  Array.isArray(order)
  && order.length === DEFAULT_PRODUCT_ORDER.length
  && DEFAULT_PRODUCT_ORDER.every(type => order.includes(type))
  && new Set(order).size === order.length

/** 实例生效顺序 = 规则顺序 ∩ 实例实际类型，保持规则相对次序，不补缺失类型。 */
export const effectiveOrderFor = (rule: WaterfallRule, types: number[]): number[] =>
  Array.isArray(rule.productOrder) ? rule.productOrder.filter(type => types.includes(type)) : []

/** 规则中存在但实例未配置的类型。 */
export const unmatchedTypesFor = (rule: WaterfallRule, types: number[]): number[] =>
  Array.isArray(rule.productOrder) ? rule.productOrder.filter(type => !types.includes(type)) : []

/** 实例包含但不在规则产品目录中的类型；不能静默忽略。 */
export const unknownTypesOf = (types: number[]): number[] =>
  [...new Set(types)].filter(type => !DEFAULT_PRODUCT_ORDER.includes(type))

export const positionPriorityLabel = (priority: PositionPriority): string =>
  priority === 'slot' ? '坑位順序優先' : '廣告優先級優先'

export const refillPolicyLabel = (policy: RefillPolicy): string => {
  const labels: Record<RefillPolicy, string> = {
    ad_then_natural: '廣告遞補後自然兜底',
    natural_then_ad: '自然兜底後廣告遞補',
    ad_only: '僅廣告遞補',
    natural_only: '僅自然兜底',
  }
  return labels[policy] ?? '廣告遞補後自然兜底'
}

export const ruleOrderSummary = (order: number[]): string =>
  Array.isArray(order) && order.length > 0 ? order.map(algoLabel).join(' > ') : '未配置'

/** 原池耗尽后，从当前类型之后按交集顺序尝试广告，再按策略加入自然流量。 */
export function refillTypesFor(rule: WaterfallRule, configuredTypes: number[], currentType?: number): number[] {
  const matched = effectiveOrderFor(rule, configuredTypes)
  const adTypes = matched.filter(type => type !== AlgorithmType.ORGANIC_TRAFFIC)
  const currentIndex = currentType === undefined ? -1 : adTypes.indexOf(currentType)
  const subsequentAds = currentType === undefined ? adTypes : (currentIndex >= 0 ? adTypes.slice(currentIndex + 1) : [])
  const natural = configuredTypes.includes(AlgorithmType.ORGANIC_TRAFFIC)
  switch (rule.refillPolicy) {
    case 'ad_then_natural':
      return natural ? [...subsequentAds, AlgorithmType.ORGANIC_TRAFFIC] : subsequentAds
    case 'natural_then_ad':
      return natural ? [AlgorithmType.ORGANIC_TRAFFIC, ...subsequentAds] : subsequentAds
    case 'ad_only':
      return subsequentAds
    case 'natural_only':
      return natural ? [AlgorithmType.ORGANIC_TRAFFIC] : []
  }
  return []
}

/** 返回不可绑定原因；null 表示可绑定。 */
export function ruleBindingIssue(
  rule: WaterfallRule,
  channel: RuleBusinessChannel,
  types: number[],
): string | null {
  if (rule.migrationPending) return '規則尚未確認業務頻道，請先編輯並保存。'
  if (rule.status !== 1) return '規則已停用，不能新增引用。'
  if (rule.businessChannel !== channel) return `規則屬於「${CHANNEL_LABEL[rule.businessChannel]}」，與本瀑布流業務頻道不一致。`
  if (rule.businessType !== businessTypeForChannel(channel)) return '規則業務線與業務頻道不一致，請編輯規則後重試。'
  if (rule.positionPriority !== 'slot' && rule.positionPriority !== 'product') return '規則同頁排位優先級無效，請編輯規則後重試。'
  if (!isRefillPolicy(rule.refillPolicy)) return '規則缺位補位策略無效，請編輯規則後重試。'
  if (!isFullProductOrder(rule.productOrder)) return '規則產品順序不完整，請編輯後保存。'
  const unknown = unknownTypesOf(types)
  if (unknown.length > 0) return `本瀑布流包含未納入規則目錄的類型：${unknown.map(algoLabel).join('、')}。`
  const matchedAds = effectiveOrderFor(rule, types).filter(type => type !== AlgorithmType.ORGANIC_TRAFFIC)
  if (matchedAds.length === 0) return '本瀑布流沒有可匹配的廣告坑位類型。'
  if (rule.refillPolicy === 'natural_only' && !types.includes(AlgorithmType.ORGANIC_TRAFFIC)) {
    return '本瀑布流未啟用自然流量兜底，不能使用「僅自然兜底」。'
  }
  return null
}

export const isRuleBindable = (rule: WaterfallRule, channel: RuleBusinessChannel, types: number[]): boolean =>
  ruleBindingIssue(rule, channel, types) === null

/** 严格读取规则并返回引用不可用原因；null 表示可引用。 */
export function ruleReferenceIssue(ruleId: string, context: RuleBindingContext): string | null {
  let rule: WaterfallRule | undefined
  try { rule = loadRules(true).find(item => item.id === ruleId) } catch { return '規則數據讀取或遷移失敗，請稍後重試。' }
  if (!rule) return '規則不存在或已被刪除。'
  return ruleBindingIssue(rule, context.channel, context.types)
}

/** 严格校验某条瀑布流的现有引用；无引用时返回成功。 */
export function validateExistingBinding(
  waterfallKey: string,
  context: RuleBindingContext,
): { ok: boolean; error?: string } {
  let map: Record<string, RuleBinding>
  try { map = loadBindings(true) } catch { return { ok: false, error: '綁定數據讀取失敗，請稍後重試。' } }
  const binding = map[waterfallKey]
  if (!binding) return { ok: true }
  const issue = ruleReferenceIssue(binding.ruleId, context)
  return issue ? { ok: false, error: `原規則引用已不可用：${issue}` } : { ok: true }
}

/* ==================== 本地演示存储 ==================== */

const RULE_KEY = 'wf_rules_v3'
const BINDING_KEY = 'wf_rule_bindings_v3'
const MIGRATION_FLAG = 'wf_rules_v3_migrated'
const LEGACY_RULE_KEY = 'wf_rules_v2'
const LEGACY_BINDING_KEY = 'wf_rule_bindings_v2'
const LEGACY_TEMPLATE_KEY = 'wf_rule_templates_v1'
const LEGACY_TEMPLATE_BINDING_KEY = 'wf_rule_bindings_v1'
const LEGACY_BACKUP_KEY = 'wf_rule_legacy_backup_v3'

interface LegacyRule {
  id: string
  name: string
  businessType?: WaterfallBusinessType
  businessChannel?: unknown
  referenceWaterfallKey?: string
  productOrder?: number[]
  positionPriority?: PositionPriority
  refillPolicy?: unknown
  status?: 1 | 2
  confirmed?: boolean
  migrationPending?: boolean
  updatedAt?: string
  updatedBy?: string
}

interface LegacyTemplate {
  id: string
  name: string
  scene?: { channel?: string; bizChannel?: string }
  status?: 1 | 2
}

function currentAccount(): string {
  try {
    const raw = localStorage.getItem('user_info')
    if (raw) return JSON.parse(raw)?.username || 'anon'
  } catch { /* 忽略脏数据 */ }
  return 'anon'
}

const scopedKey = (base: string) => `${base}_${currentAccount()}`

function readJson<T>(key: string, fallback: T, strict = false): T {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch (error) {
    if (strict) throw error
    return fallback
  }
}

function writeJson(key: string, value: unknown): boolean {
  try { localStorage.setItem(key, JSON.stringify(value)); return true } catch { return false }
}

const now = () => new Date().toISOString()

function inferChannelFromReference(key?: string): RuleBusinessChannel | null {
  if (!key) return null
  try {
    if (key.startsWith('local_')) {
      const draft = getLocalStrategy(key.slice('local_'.length))
      return draft ? channelOfDraft(draft) : null
    }
    if (key.startsWith('server_')) {
      const id = Number(key.slice('server_'.length))
      const ext = getExtension(id)
      if (!ext) return null
      if (ext.businessType === 'groupBuy') return 'groupBuy'
      return ext.bizChannel ?? null
    }
    const draft = readDraft(key)
    return draft ? channelOfDraft(draft) : null
  } catch {
    return null
  }
}

/** 一次性迁移旧演示数据；旧存储原样备份，不删除。 */
function migrateLegacy(): boolean {
  try {
    return migrateLegacyUnsafe()
  } catch {
    return false
  }
}

function migrateLegacyUnsafe(): boolean {
  const flagKey = scopedKey(MIGRATION_FLAG)
  try { if (localStorage.getItem(flagKey) === '1') return true } catch { return false }

  // 上次可能已写完两份新存储但标记失败；两份都在时直接补标记，避免覆盖用户后续数据。
  const hasNewRules = localStorage.getItem(scopedKey(RULE_KEY)) !== null
  const hasNewBindings = localStorage.getItem(scopedKey(BINDING_KEY)) !== null
  if (hasNewRules && hasNewBindings) {
    try { localStorage.setItem(flagKey, '1') } catch { /* 标记仅用于优化，数据完整即可继续 */ }
    return true
  }
  if (hasNewRules || hasNewBindings) return false

  const legacyRulesRaw = localStorage.getItem(scopedKey(LEGACY_RULE_KEY))
  const legacyBindingsRaw = localStorage.getItem(scopedKey(LEGACY_BINDING_KEY))
  const hasV2 = legacyRulesRaw !== null || legacyBindingsRaw !== null
  const backupKey = scopedKey(LEGACY_BACKUP_KEY)

  if (hasV2) {
    const legacyRules = readJson<LegacyRule[]>(scopedKey(LEGACY_RULE_KEY), [], true)
    const legacyBindings = readJson<Record<string, { ruleId?: string; templateId?: string }>>(scopedKey(LEGACY_BINDING_KEY), {}, true)
    if (!Array.isArray(legacyRules) || !legacyBindings || typeof legacyBindings !== 'object' || Array.isArray(legacyBindings)) return false
    if (!localStorage.getItem(backupKey) && !writeJson(backupKey, {
      rulesRaw: legacyRulesRaw,
      bindingsRaw: legacyBindingsRaw,
      backedUpAt: now(),
    })) return false
    const migrated: WaterfallRule[] = legacyRules
      .filter(rule => rule && typeof rule.id === 'string')
      .map(rule => {
        const referenceChannel = inferChannelFromReference(rule.referenceWaterfallKey)
        const explicitChannel = isRuleChannel(rule.businessChannel) ? rule.businessChannel : null
        const groupBuy = rule.businessType === 'groupBuy'
        const channel = explicitChannel ?? referenceChannel ?? (groupBuy ? 'groupBuy' : 'food')
        const channelCertain = !!explicitChannel || !!referenceChannel || groupBuy
        return {
          id: rule.id,
          name: rule.name,
          businessChannel: channel,
          businessType: businessTypeForChannel(channel),
          productOrder: expandProductOrder(rule.productOrder ?? []),
          positionPriority: isPositionPriority(rule.positionPriority) ? rule.positionPriority : 'slot',
          refillPolicy: normalizeRefillPolicy(rule.refillPolicy),
          status: rule.status === 2 ? 2 : 1,
          updatedAt: rule.updatedAt ?? now(),
          updatedBy: rule.updatedBy ?? currentAccount(),
          migrationPending: rule.migrationPending === true || rule.confirmed !== true || !channelCertain,
        }
      })
    const ids = new Set(migrated.map(rule => rule.id))
    const bindings: Record<string, RuleBinding> = {}
    Object.entries(legacyBindings).forEach(([key, binding]) => {
      const ruleId = binding?.ruleId ?? binding?.templateId
      if (ruleId && ids.has(ruleId)) bindings[key] = { ruleId }
    })
    const rulesOk = writeJson(scopedKey(RULE_KEY), migrated)
    const bindingsOk = writeJson(scopedKey(BINDING_KEY), bindings)
    if (!rulesOk || !bindingsOk) return false
    try { localStorage.setItem(flagKey, '1') } catch { /* 标记仅用于优化，数据完整即可继续 */ }
    return true
  }

  const legacyTemplatesRaw = localStorage.getItem(scopedKey(LEGACY_TEMPLATE_KEY))
  const legacyTemplateBindingsRaw = localStorage.getItem(scopedKey(LEGACY_TEMPLATE_BINDING_KEY))
  const legacyTemplates = readJson<LegacyTemplate[]>(scopedKey(LEGACY_TEMPLATE_KEY), [], true)
  const legacyBindings = readJson<Record<string, { templateId?: string }>>(scopedKey(LEGACY_TEMPLATE_BINDING_KEY), {}, true)
  if (!Array.isArray(legacyTemplates) || !legacyBindings || typeof legacyBindings !== 'object' || Array.isArray(legacyBindings)) return false
  if ((legacyTemplatesRaw !== null || legacyTemplateBindingsRaw !== null)
    && !localStorage.getItem(backupKey)
    && !writeJson(backupKey, {
      templatesRaw: legacyTemplatesRaw,
      bindingsRaw: legacyTemplateBindingsRaw,
      backedUpAt: now(),
    })) return false
  const migrated: WaterfallRule[] = legacyTemplates
    .filter(template => template && typeof template.id === 'string')
    .map(template => {
      const rawChannel = template.scene?.bizChannel ?? template.scene?.channel
      const channel: RuleBusinessChannel = rawChannel === 'groupBuy'
        ? 'groupBuy'
        : rawChannel === 'supermarket'
          ? 'supermarket'
          : rawChannel === 'food'
            ? 'food'
            : 'food'
      return {
        id: template.id,
        name: template.name,
        businessChannel: channel,
        businessType: businessTypeForChannel(channel),
        productOrder: [...DEFAULT_PRODUCT_ORDER],
        positionPriority: 'slot',
        refillPolicy: 'ad_then_natural',
        status: template.status === 2 ? 2 : 1,
        updatedAt: now(),
        updatedBy: currentAccount(),
        migrationPending: true,
      }
    })
  const ids = new Set(migrated.map(rule => rule.id))
  const bindings: Record<string, RuleBinding> = {}
  Object.entries(legacyBindings).forEach(([key, binding]) => {
    if (binding?.templateId && ids.has(binding.templateId)) bindings[key] = { ruleId: binding.templateId }
  })
  const rulesOk = writeJson(scopedKey(RULE_KEY), migrated)
  const bindingsOk = writeJson(scopedKey(BINDING_KEY), bindings)
  if (!rulesOk || !bindingsOk) return false
  try { localStorage.setItem(flagKey, '1') } catch { /* 标记仅用于优化，数据完整即可继续 */ }
  return true
}

function isStoredRule(value: unknown): value is WaterfallRule {
  if (!value || typeof value !== 'object') return false
  const rule = value as Partial<WaterfallRule>
  return typeof rule.id === 'string'
    && rule.id.length > 0
    && typeof rule.name === 'string'
    && rule.name.trim().length > 0
    && isRuleChannel(rule.businessChannel)
    && (rule.businessType === 'delivery' || rule.businessType === 'groupBuy')
    && rule.businessType === businessTypeForChannel(rule.businessChannel)
    && Array.isArray(rule.productOrder)
    && rule.productOrder.every(type => Number.isInteger(type))
    && isPositionPriority(rule.positionPriority)
    && isRefillPolicy(rule.refillPolicy)
    && (rule.status === 1 || rule.status === 2)
    && typeof rule.updatedAt === 'string'
    && typeof rule.updatedBy === 'string'
    && (rule.migrationPending === undefined || typeof rule.migrationPending === 'boolean')
}

function isStoredBinding(value: unknown): value is RuleBinding {
  return !!value && typeof value === 'object' && typeof (value as Partial<RuleBinding>).ruleId === 'string'
    && (value as Partial<RuleBinding>).ruleId!.length > 0
}

function loadRules(strict = false): WaterfallRule[] {
  const migrated = migrateLegacy()
  if (strict && !migrated) throw new Error('RULE_MIGRATION_FAILED')
  if (strict && localStorage.getItem(scopedKey(RULE_KEY)) === null) throw new Error('RULE_STORAGE_MISSING')
  const value = readJson<unknown>(scopedKey(RULE_KEY), [], strict)
  if (!Array.isArray(value)) {
    if (strict) throw new Error('RULE_STORAGE_INVALID')
    return []
  }
  const rules = value.filter(isStoredRule)
  if (strict && rules.length !== value.length) throw new Error('RULE_STORAGE_INVALID')
  return rules
}

function persistRules(rules: WaterfallRule[]): boolean {
  return writeJson(scopedKey(RULE_KEY), rules)
}

function loadBindings(strict = false): Record<string, RuleBinding> {
  const migrated = migrateLegacy()
  if (strict && !migrated) throw new Error('RULE_MIGRATION_FAILED')
  if (strict && localStorage.getItem(scopedKey(BINDING_KEY)) === null) throw new Error('BINDING_STORAGE_MISSING')
  const value = readJson<unknown>(scopedKey(BINDING_KEY), {}, strict)
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    if (strict) throw new Error('BINDING_STORAGE_INVALID')
    return {}
  }
  const entries = Object.entries(value)
  const bindings = entries.filter((entry): entry is [string, RuleBinding] => isStoredBinding(entry[1]))
  if (strict && bindings.length !== entries.length) throw new Error('BINDING_STORAGE_INVALID')
  return Object.fromEntries(bindings)
}

function persistBindings(map: Record<string, RuleBinding>): boolean {
  return writeJson(scopedKey(BINDING_KEY), map)
}

/* ==================== 规则 CRUD ==================== */

export function listRules(businessType?: WaterfallBusinessType): WaterfallRule[] {
  const all = loadRules()
  return businessType ? all.filter(rule => rule.businessType === businessType) : all
}

export function getRule(id: string): WaterfallRule | undefined {
  return loadRules().find(rule => rule.id === id)
}

function newRuleId(): string {
  return `rule_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
}

/** 新建或整体更新规则；业务频道创建后不可切换。 */
export function saveRule(input: Omit<WaterfallRule, 'updatedAt' | 'updatedBy'>): { ok: boolean; error?: string } {
  if (typeof input.name !== 'string' || !input.name.trim()) return { ok: false, error: '請填寫規則名稱。' }
  if (input.status !== 1 && input.status !== 2) return { ok: false, error: '請選擇有效的規則狀態。' }
  if (!isRuleChannel(input.businessChannel)) return { ok: false, error: '請選擇有效的業務頻道。' }
  if (!isPositionPriority(input.positionPriority)) {
    return { ok: false, error: '請選擇有效的同頁排位優先級。' }
  }
  if (!isRefillPolicy(input.refillPolicy)) {
    return { ok: false, error: '請選擇有效的缺位補位策略。' }
  }
  let rules: WaterfallRule[]
  try { rules = loadRules(true) } catch { return { ok: false, error: '規則數據讀取或遷移失敗，請稍後重試。' } }
  const existing = rules.find(rule => rule.id === input.id)
  if (input.id && !existing) return { ok: false, error: '規則不存在或已被刪除。' }
  if (existing && !existing.migrationPending && existing.businessChannel !== input.businessChannel) {
    return { ok: false, error: '規則建立後不可切換業務頻道。' }
  }
  if (existing && existing.businessChannel !== input.businessChannel) {
    let used: number
    try { used = Object.values(loadBindings(true)).filter(binding => binding.ruleId === input.id).length } catch {
      return { ok: false, error: '引用數據讀取失敗，請稍後重試。' }
    }
    if (used > 0) return { ok: false, error: '規則仍有瀑布流引用，請先解除引用後再調整業務頻道。' }
  }
  const productOrder = expandProductOrder(input.productOrder)
  if (productOrder.length === 0) return { ok: false, error: '廣告產品優先級不能為空。' }
  if (existing && existing.status === 1 && input.status === 2) {
    let used: number
    try { used = Object.values(loadBindings(true)).filter(binding => binding.ruleId === input.id).length } catch {
      return { ok: false, error: '引用數據讀取失敗，請稍後重試。' }
    }
    if (used > 0) return { ok: false, error: '該規則仍有瀑布流策略引用，請先解除引用後再停用。' }
  }
  const record: WaterfallRule = {
    ...input,
    businessType: businessTypeForChannel(input.businessChannel),
    productOrder,
    migrationPending: false,
    updatedAt: now(),
    updatedBy: currentAccount(),
  }
  if (existing) {
    if (!persistRules(rules.map(rule => (rule.id === input.id ? record : rule)))) {
      return { ok: false, error: '保存失敗：本地存儲不可寫。' }
    }
  } else if (!persistRules([...rules, { ...record, id: record.id || newRuleId() }])) {
    return { ok: false, error: '保存失敗：本地存儲不可寫。' }
  }
  return { ok: true }
}

/** 规则被多少条瀑布流显式引用（按瀑布流身份去重）。 */
export function ruleReferenceCount(ruleId: string): number {
  return Object.values(loadBindings()).filter(binding => binding.ruleId === ruleId).length
}

export function ruleBoundWaterfallKeys(ruleId: string): string[] {
  return Object.entries(loadBindings()).filter(([, binding]) => binding.ruleId === ruleId).map(([key]) => key)
}

/** 删除：内部再次读取绑定重查，存储异常不能当作零引用。 */
export function removeRule(id: string): { ok: boolean; error?: string } {
  let bindings: Record<string, RuleBinding>
  try { bindings = loadBindings(true) } catch { return { ok: false, error: '引用數據讀取失敗，請稍後重試。' } }
  const used = Object.values(bindings).filter(binding => binding.ruleId === id).length
  if (used > 0) return { ok: false, error: `該規則正在被 ${used} 個瀑布流策略使用，請先解除引用後再刪除。` }
  let rules: WaterfallRule[]
  try { rules = loadRules(true) } catch { return { ok: false, error: '規則數據讀取或遷移失敗，請稍後重試。' } }
  if (!rules.some(rule => rule.id === id)) return { ok: false, error: '規則不存在或已被刪除。' }
  if (!persistRules(rules.filter(rule => rule.id !== id))) return { ok: false, error: '刪除失敗：本地存儲不可寫。' }
  return { ok: true }
}

/* ==================== 瀑布流 ↔ 规则绑定 ==================== */

/** 无绑定时返回 null：不再隐式回退到任何“标准规则”。 */
export function getFormalBinding(waterfallKey: string): RuleBinding | null {
  return loadBindings()[waterfallKey] ?? null
}

export function saveBinding(
  waterfallKey: string,
  ruleId: string,
  context: RuleBindingContext,
): { ok: boolean; error?: string } {
  let rule: WaterfallRule | undefined
  try { rule = loadRules(true).find(item => item.id === ruleId) } catch { return { ok: false, error: '規則數據讀取或遷移失敗，請稍後重試。' } }
  if (!rule) return { ok: false, error: '規則不存在或已被刪除。' }
  const issue = ruleBindingIssue(rule, context.channel, context.types)
  if (issue) return { ok: false, error: issue }
  let map: Record<string, RuleBinding>
  try { map = loadBindings(true) } catch { return { ok: false, error: '綁定數據讀取失敗，請稍後重試。' } }
  map[waterfallKey] = { ruleId }
  if (!persistBindings(map)) return { ok: false, error: '綁定保存失敗：本地存儲不可寫。' }
  return { ok: true }
}

export function removeBinding(waterfallKey: string): boolean {
  let map: Record<string, RuleBinding>
  try { map = loadBindings(true) } catch { return false }
  if (!(waterfallKey in map)) return true
  delete map[waterfallKey]
  return persistBindings(map)
}

/** 绑定展示名：规则被删除后显示失效，不恢复悬空引用。 */
export function bindingRuleName(waterfallKey: string): { name: string; missing: boolean } {
  const binding = getFormalBinding(waterfallKey)
  if (!binding) return { name: '', missing: false }
  const rule = getRule(binding.ruleId)
  return rule ? { name: rule.name, missing: false } : { name: '規則已失效', missing: true }
}
