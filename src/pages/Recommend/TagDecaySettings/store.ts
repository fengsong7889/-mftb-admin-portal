/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分，属专有代码。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { useEffect, useSyncExternalStore } from 'react'
import i18n from '@/i18n'
import { useAuth } from '@/contexts/AuthContext'
import { fetchTagPolicyV2, updateTagPolicyV2, validScoringValues, TAG_DECAY_LIMITS, TAG_SCORING_LIMITS, type DecayScope, type TagDecayOverrides, type TagPolicyV2, type TagDecayValues, type TagScoringValues, type TagScoringOverrides } from '@/api/tagDecay'
import { registerSessionCleaner } from '@/utils/sessionCaches'
export type { DecayChannel, DecayScope, TagDecayOverrides, TagDecayValues, TagScoringValues, TagScoringOverrides } from '@/api/tagDecay'
export type TagDecayPolicy = TagPolicyV2

/** 保留既有策略中心标识；频道覆盖属于同一中心，不生成算法私有副本。 */
export const TAG_DECAY_POLICY = 'global-tag-decay' as const
/** 业务字典编码，不能与含“大首页”的 RecommendChannel 编码混用。 */
export const TAG_DECAY_CHANNELS = [
  { value: 1, label: '美食外賣' },
  { value: 2, label: '超市百貨' },
  { value: 3, label: '團購到店' },
] as const
export const isDecayScope = (value: unknown): value is DecayScope =>
  value === 'global' || TAG_DECAY_CHANNELS.some(channel => channel.value === value)
export const decayScopeLabel = (scope: DecayScope): string => {
  if (scope === 'global') return i18n.t('recommend.tagDecay.scopeGlobal', { defaultValue: '全局預設' })
  if (scope === 1) return i18n.t('recommend.tagDecay.scopeFood', { defaultValue: '美食外賣' })
  if (scope === 2) return i18n.t('recommend.tagDecay.scopeSupermarket', { defaultValue: '超市百貨' })
  if (scope === 3) return i18n.t('recommend.tagDecay.scopeGroupBuy', { defaultValue: '團購到店' })
  throw new Error(i18n.t('recommend.tagDecay.error.invalidPolicy', { defaultValue: '標籤衰變策略格式或取值無效' }))
}
/** label 不带单位：单位由输入框 suffix 展示在后方（AGENTS.md「配置参数单位置于输入框后方」）。 */
export const TAG_DECAY_FIELDS = {
  merchantDecayDays: { label: '商家衰變週期', unit: '天', ...TAG_DECAY_LIMITS.merchantDecayDays },
  merchantDecayPoints: { label: '商家每次減分', unit: '分', ...TAG_DECAY_LIMITS.merchantDecayPoints },
  merchantTagIdleClearDays: { label: '商家無新增清理', unit: '天', ...TAG_DECAY_LIMITS.merchantTagIdleClearDays },
  userDecayDays: { label: '用戶衰變週期', unit: '天', ...TAG_DECAY_LIMITS.userDecayDays },
  userDecayPoints: { label: '用戶每次減分', unit: '分', ...TAG_DECAY_LIMITS.userDecayPoints },
  userTagIdleClearDays: { label: '用戶無新增清理', unit: '天', ...TAG_DECAY_LIMITS.userTagIdleClearDays },
  merchantSaturationCap: { label: '商家有效分上限', unit: '分', ...TAG_DECAY_LIMITS.merchantSaturationCap },
  userSaturationCap: { label: '用戶有效分上限', unit: '分', ...TAG_DECAY_LIMITS.userSaturationCap },
} as const
/** 保留饱和参数分组标识；频道界面按商家／用户侧归组，饱和计算仍待后端接入。 */
export const SATURATION_CAP_FIELDS = ['merchantSaturationCap', 'userSaturationCap'] as const
export type DecayField = keyof typeof TAG_DECAY_FIELDS
export const TAG_DECAY_FIELD_NAMES = Object.keys(TAG_DECAY_FIELDS) as DecayField[]
export const TAG_SCORING_FIELDS = {
  merchantOrderItemPoints: { side: 'merchant', label: '每件完成商品加分', unit: '分', ...TAG_SCORING_LIMITS.merchantOrderItemPoints },
  userOrderProductPoints: { side: 'user', label: '每種完成商品加分', unit: '分', ...TAG_SCORING_LIMITS.userOrderProductPoints },
  userFavoriteMerchantTagPoints: { side: 'user', label: '收藏每標籤加分', unit: '分', ...TAG_SCORING_LIMITS.userFavoriteMerchantTagPoints },
} as const
export type ScoringField = keyof TagScoringValues
export const TAG_SCORING_FIELD_NAMES = Object.keys(TAG_SCORING_FIELDS) as ScoringField[]
export const scoringFieldKey = (name: ScoringField): string => `recommend.tagDecay.scoring.field.${name}`
export const scoringFieldLabel = (name: ScoringField): string => i18n.t(scoringFieldKey(name), { defaultValue: TAG_SCORING_FIELDS[name].label })
/** 字段文案 key（与投流 trafficFieldKey 同口径）：label 只作 defaultValue 兜底，真源在 zh-TW/en 静态包。 */
export const decayFieldKey = (name: DecayField): string => `recommend.tagDecay.field.${name}`
/** 单位复用全站既有分值/天数键，避免同一单位两种译法；其余单位按码位编码。 */
export const decayUnitKey = (unit: string): string => unit === '天' ? 'recommend.dayUnit'
  : unit === '分' ? 'recommend.scoreUnit'
    : `recommend.tagDecay.unit.u${Array.from(unit, c => c.codePointAt(0)!.toString(16)).join('_')}`
export const decayFieldLabel = (name: DecayField): string => i18n.t(decayFieldKey(name), { defaultValue: TAG_DECAY_FIELDS[name].label })
export const decayUnitLabel = (unit: string): string => i18n.t(decayUnitKey(unit), { defaultValue: unit })
/** 仅供加载前保持组件类型稳定；调用方必须按 loadState 禁用编辑与试算，不作为远端失败兜底。 */
const DEFAULT_POLICY: TagDecayPolicy = { schemaVersion: 2, revision: 1, channelOverrides: {}, channelScoringOverrides: {},
  scoringValues: { merchantOrderItemPoints: 1, userOrderProductPoints: 1, userFavoriteMerchantTagPoints: 1 }, updatedBy: '', updatedAt: '', values: {
  merchantDecayDays: 7, merchantDecayPoints: 1, merchantTagIdleClearDays: 30,
  userDecayDays: 14, userDecayPoints: 1, userTagIdleClearDays: 30,
  // 飽和壓縮（B）的默認基礎上線：商家日出單量大、走量累積極快，故給高預設避免過早觸頂；用戶去重增長較慢。
  merchantSaturationCap: 50000, userSaturationCap: 1000,
} }
type LoadState = 'idle' | 'loading' | 'ready' | 'error'
interface PolicyState { policy: TagDecayPolicy | null; loadState: LoadState; error: string; refreshing: boolean; lastCheckedAt: number | null; reason?: string }
const EMPTY_STATE: PolicyState = { policy: null, loadState: 'idle', error: '', refreshing: false, lastCheckedAt: null }
const states = new Map<string, PolicyState>()
const pending = new Map<string, Promise<void>>()
const listeners = new Set<() => void>()
let generation = 0
const emit = () => listeners.forEach(listener => listener())
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }
const getState = (account: string) => states.get(account) ?? EMPTY_STATE
export const getTagDecayPolicy = (account: string) => getState(account).policy ?? DEFAULT_POLICY
const autoAttempts = new Map<string, number>()
const refreshSubscribers = new Set<{ account: string; epoch: number }>()
const REFRESH_STALE_MS = 60000
const EVENT_REFRESH_MIN_INTERVAL_MS = 10000

/** 只有仍挂载且属于当前会话的引用面才能触发读取；没有定时轮询。 */
const handleAutoRefresh = (event: Event) => {
  if (document.visibilityState !== 'visible' || navigator.onLine === false) return
  const now = Date.now()
  const accounts = new Set([...refreshSubscribers].filter(item => item.epoch === generation).map(item => item.account))
  for (const account of accounts) {
    if (pending.has(account)) continue
    const checkedAt = getState(account).lastCheckedAt
    if (event.type !== 'online') {
      if (checkedAt !== null && now - checkedAt < REFRESH_STALE_MS) continue
      const attemptedAt = autoAttempts.get(account)
      if (attemptedAt !== undefined && now - attemptedAt < EVENT_REFRESH_MIN_INTERVAL_MS) continue
    }
    autoAttempts.set(account, now)
    void loadTagDecayPolicy(account, true)
  }
}
export function subscribeTagDecayRefresh(account: string): () => void {
  if (!account || typeof window === 'undefined') return () => {}
  const token = { account, epoch: generation }
  if (!refreshSubscribers.size) {
    window.addEventListener('focus', handleAutoRefresh)
    window.addEventListener('online', handleAutoRefresh)
    document.addEventListener('visibilitychange', handleAutoRefresh)
  }
  refreshSubscribers.add(token)
  return () => {
    refreshSubscribers.delete(token)
    if (!refreshSubscribers.size) {
      window.removeEventListener('focus', handleAutoRefresh)
      window.removeEventListener('online', handleAutoRefresh)
      document.removeEventListener('visibilitychange', handleAutoRefresh)
    }
  }
}
registerSessionCleaner(() => { generation += 1; states.clear(); pending.clear(); autoAttempts.clear(); emit() })

/** 失败原因留一份可读文案（业务码 / HTTP 状态 / 网络错误），供界面提示；
 * 读取失败被静默头吞掉后，只给通用文案会让用户与运维都无从判断。 */
function describeFailure(failure: unknown): string {
  const error = failure as { message?: string; response?: { status?: number; data?: { message?: string } } }
  const status = error?.response?.status
  const backend = error?.response?.data?.message
  if (typeof backend === 'string' && backend.trim()) return status ? `HTTP ${status}：${backend}` : backend
  if (status) return `HTTP ${status}`
  return typeof error?.message === 'string' ? error.message : ''
}

/** 同一会话的引用面合并读取，重新进入时刷新；旧请求不得覆盖较新保存结果。 */
export function loadTagDecayPolicy(account: string, force = false): Promise<void> {
  if (!account) return Promise.resolve()
  const inflight = pending.get(account)
  if (inflight) return inflight
  const previous = getState(account)
  if (!force && previous.loadState === 'ready') return Promise.resolve()
  const epoch = generation
  states.set(account, { ...previous, loadState: previous.policy ? 'ready' : 'loading', refreshing: true, error: '' }); emit()
  const task = Promise.resolve().then(fetchTagPolicyV2).then(policy => {
    if (epoch !== generation) return
    const newer = getState(account).policy
    states.set(account, { policy: newer && newer.revision > policy.revision ? newer : policy,
      loadState: 'ready', error: '', refreshing: false, lastCheckedAt: Date.now() })
  }).catch((failure: unknown) => {
    if (epoch !== generation) return
    const current = getState(account)
    // 在旧 GET 期间已经保存成功时，旧请求的失败不能污染新保存结果。
    if (current.policy && current.policy.revision > (previous.policy?.revision ?? 0)) {
      states.set(account, { ...current, refreshing: false })
      return
    }
    states.set(account, { ...current, loadState: current.policy ? 'ready' : 'error', refreshing: false,
      error: i18n.t('recommend.tagDecay.loadFailed', { defaultValue: '策略載入失敗，請重試；不會使用本地預設代替服務端配置。' }),
      reason: describeFailure(failure) })
  }).finally(() => {
    if (epoch === generation) { pending.delete(account); emit() }
  })
  pending.set(account, task)
  return task
}

/** 只用于界面生效值预览，不承担真实画像转换或推荐执行。 */
export function resolveTagDecayValues(policy: TagDecayPolicy, scope: DecayScope): TagDecayValues {
  if (!isDecayScope(scope)) throw new Error(i18n.t('recommend.tagDecay.error.invalidPolicy', { defaultValue: '標籤衰變策略格式或取值無效' }))
  return { ...policy.values, ...(scope === 'global' ? {} : policy.channelOverrides[scope]) }
}
export function resolveTagScoringValues(policy: TagDecayPolicy, scope: DecayScope): TagScoringValues {
  if (!isDecayScope(scope)) throw new Error(i18n.t('recommend.tagDecay.error.invalidPolicy'))
  return { ...policy.scoringValues, ...(scope === 'global' ? {} : policy.channelScoringOverrides[scope]) }
}
export function scoringFieldError(name: ScoringField, value: unknown): string | undefined {
  const { min, max, unit } = TAG_SCORING_FIELDS[name]
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    return i18n.t('recommend.tagDecay.error.integerRange', { label: scoringFieldLabel(name), min, max, unit: decayUnitLabel(unit) })
  }
}
export function decayFieldError(name: DecayField, value: unknown): string | undefined {
  if (name.endsWith('IdleClearDays') && value === null) return
  const { unit, min, max } = TAG_DECAY_FIELDS[name]
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    // 插值位序交给译文本身：英文语序（between … and …）与繁中不同，不能在代码里拼句子。
    return i18n.t('recommend.tagDecay.error.integerRange', {
      label: decayFieldLabel(name), min, max, unit: decayUnitLabel(unit),
      defaultValue: '{{label}}須為 {{min}}–{{max}} {{unit}} 之間的整數',
    })
  }
}
/** 默认值与频道覆盖均走同一真实保存端点；不再接受内存保存作为成功。 */
export function saveTagDecayPolicy(account: string, values: TagDecayValues, expectedRevision: number) {
  return saveTagDecayScope(account, 'global', values, expectedRevision)
}
export async function saveTagDecayScope(account: string, scope: DecayScope, values: TagDecayOverrides, expectedRevision: number, scoringValues?: TagScoringOverrides) {
  if (!account || !isDecayScope(scope) || !values || typeof values !== 'object' || Array.isArray(values)
    || Object.keys(values).some(key => !Object.hasOwn(TAG_DECAY_FIELDS, key))
    || (scope === 'global' && TAG_DECAY_FIELD_NAMES.some(key => !Object.hasOwn(values, key)))
    || TAG_DECAY_FIELD_NAMES.some(key => (scope === 'global' || Object.hasOwn(values, key)) && decayFieldError(key, values[key]))) {
    throw new Error(i18n.t('recommend.tagDecay.error.invalidPolicy', { defaultValue: '標籤衰變策略格式或取值無效' }))
  }
  const current = getState(account)
  if (current.loadState !== 'ready' || !current.policy || current.refreshing || current.error) throw new Error(i18n.t('recommend.tagDecay.loadRequired', { defaultValue: '請先成功載入服務端策略' }))
  if (current.policy.revision !== expectedRevision) throw new Error(i18n.t('recommend.tagDecay.error.revisionConflict', { defaultValue: '規則已更新，請重新載入後再保存' }))
  const scoring = scoringValues ?? (scope === 'global' ? current.policy.scoringValues : current.policy.channelScoringOverrides[scope] ?? {})
  if (!validScoringValues(scoring, scope === 'global')) throw new Error(i18n.t('recommend.tagDecay.error.invalidPolicy'))
  const epoch = generation
  const next = await updateTagPolicyV2(scope, { values, scoringValues: scoring, expectedRevision })
  if (epoch !== generation) throw new Error(i18n.t('recommend.tagDecay.sessionChanged', { defaultValue: '登入狀態已改變，請重新載入' }))
  const newer = getState(account).policy
  states.set(account, { policy: newer && newer.revision > next.revision ? newer : next, loadState: 'ready', error: '',
    refreshing: pending.has(account), lastCheckedAt: Date.now() })
  emit()
  return next
}
export function useTagDecayPolicy() {
  const { user } = useAuth()
  const account = user?.username ?? ''
  const state = useSyncExternalStore(subscribe, () => getState(account))
  useEffect(() => {
    const unsubscribe = subscribeTagDecayRefresh(account)
    void loadTagDecayPolicy(account, true)
    return unsubscribe
  }, [account])
  const reload = async (): Promise<TagDecayPolicy | null> => {
    const epoch = generation
    await loadTagDecayPolicy(account, true)
    const latest = getState(account)
    return epoch === generation && latest.loadState === 'ready' && !latest.error ? latest.policy : null
  }
  return { account, policy: state.policy ?? DEFAULT_POLICY, loadState: state.loadState, error: state.error,
    reason: state.reason ?? '', refreshing: state.refreshing, lastCheckedAt: state.lastCheckedAt, reload }

}
