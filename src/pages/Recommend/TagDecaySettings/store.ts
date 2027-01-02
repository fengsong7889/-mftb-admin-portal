/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分，属专有代码。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { useEffect, useSyncExternalStore } from 'react'
import i18n from '@/i18n'
import { useAuth } from '@/contexts/AuthContext'
import { fetchTagPolicyV3, updateTagPolicyV3, validDecayValues, validScoringValues, TAG_DECAY_CHANNEL_KEYS, TAG_DECAY_LIMITS, TAG_SCORING_LIMITS, type DecayScope, type TagPolicyV3, type TagDecayValues, type TagScoringValues } from '@/api/tagDecay'
import { registerSessionCleaner } from '@/utils/sessionCaches'
export type { DecayChannel, DecayScope, TagDecayValues, TagScoringValues } from '@/api/tagDecay'
export type TagDecayPolicy = TagPolicyV3

/** 策略中心标识保持不变：它是既有原型数据的引用值，改名会让存量草稿校验失败。 */
export const TAG_DECAY_POLICY = 'global-tag-decay' as const
/** 业务字典编码，不能与含“大首页”的 RecommendChannel 编码混用。 */
export const TAG_DECAY_CHANNELS = [
  { value: 1, label: '美食外賣' },
  { value: 2, label: '超市百貨' },
  { value: 3, label: '團購到店' },
] as const
export const isDecayScope = (value: unknown): value is DecayScope =>
  TAG_DECAY_CHANNEL_KEYS.some(channel => channel === value)
export const decayScopeLabel = (scope: DecayScope): string => {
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
  merchantScoreWindowDays: { label: '商家計分窗口', unit: '天', ...TAG_DECAY_LIMITS.merchantScoreWindowDays },
  userDecayDays: { label: '用戶衰變週期', unit: '天', ...TAG_DECAY_LIMITS.userDecayDays },
  userDecayPoints: { label: '用戶每次減分', unit: '分', ...TAG_DECAY_LIMITS.userDecayPoints },
  userTagIdleClearDays: { label: '用戶無新增清理', unit: '天', ...TAG_DECAY_LIMITS.userTagIdleClearDays },
  userScoreWindowDays: { label: '用戶計分窗口', unit: '天', ...TAG_DECAY_LIMITS.userScoreWindowDays },
  merchantSaturationCap: { label: '商家單標籤有效分上限', unit: '分', ...TAG_DECAY_LIMITS.merchantSaturationCap },
  userSaturationCap: { label: '用戶單標籤有效分上限', unit: '分', ...TAG_DECAY_LIMITS.userSaturationCap },
} as const
/** 保留饱和参数分组标识；上限语义为「单标签」护栏（防刷分/防数值失控，非全店共享池、非预算）。 */
export const SATURATION_CAP_FIELDS = ['merchantSaturationCap', 'userSaturationCap'] as const
export type DecayField = keyof typeof TAG_DECAY_FIELDS
export const TAG_DECAY_FIELD_NAMES = Object.keys(TAG_DECAY_FIELDS) as DecayField[]
export const TAG_SCORING_FIELDS = {
  merchantOrderItemPoints: { side: 'merchant', label: '售出商品加分', unit: '分', ...TAG_SCORING_LIMITS.merchantOrderItemPoints },
  userOrderProductPoints: { side: 'user', label: '下單商品加分', unit: '分', ...TAG_SCORING_LIMITS.userOrderProductPoints },
  userFavoriteMerchantTagPoints: { side: 'user', label: '收藏加分', unit: '分', ...TAG_SCORING_LIMITS.userFavoriteMerchantTagPoints },
} as const
export type ScoringField = keyof TagScoringValues
export type ScoringPointField = keyof typeof TAG_SCORING_FIELDS
/** 加分网格字段：上限不进网格，由独立开关行编辑。 */
export const TAG_SCORING_FIELD_NAMES = Object.keys(TAG_SCORING_FIELDS) as ScoringPointField[]
/** 用户侧同订单商品同标签加分上限：null 表示不启用，与闲置清理的显式 null 同口径。 */
export const ORDER_TAG_CAP_FIELD = 'userOrderTagCapLimit' as const
export const ORDER_TAG_CAP_LIMITS = TAG_SCORING_LIMITS[ORDER_TAG_CAP_FIELD]
/** 开启时写入的起始值：外卖场景常见 2~3 种同类商品，取 3 作为可改起点而非硬限制。 */
export const ORDER_TAG_CAP_DEFAULT = 3
export type ScoringDraftField = ScoringPointField | typeof ORDER_TAG_CAP_FIELD
export const scoringFieldKey = (name: ScoringPointField): string => `recommend.tagDecay.scoring.field.${name}`
export const scoringFieldLabel = (name: ScoringPointField): string => i18n.t(scoringFieldKey(name), { defaultValue: TAG_SCORING_FIELDS[name].label })
/** 字段文案 key（与投流 trafficFieldKey 同口径）：label 只作 defaultValue 兜底，真源在 zh-TW/en 静态包。 */
export const decayFieldKey = (name: DecayField): string => `recommend.tagDecay.field.${name}`
/** 单位复用全站既有分值/天数键，避免同一单位两种译法；其余单位按码位编码。 */
export const decayUnitKey = (unit: string): string => unit === '天' ? 'recommend.dayUnit'
  : unit === '分' ? 'recommend.scoreUnit'
    : `recommend.tagDecay.unit.u${Array.from(unit, c => c.codePointAt(0)!.toString(16)).join('_')}`
export const decayFieldLabel = (name: DecayField): string => i18n.t(decayFieldKey(name), { defaultValue: TAG_DECAY_FIELDS[name].label })
export const decayUnitLabel = (unit: string): string => i18n.t(decayUnitKey(unit), { defaultValue: unit })
/** 系统默认值：与后端 AdTagDecayPolicy.DEFAULTS / v3 上限默认逐项对齐，仅供「恢复默认」动作写回表单；
 *  不作为远端加载失败的兜底。上限默认 null，保证改造前后行为一致。 */
export const TAG_DECAY_SYSTEM_DEFAULTS: TagDecayValues = {
  merchantDecayDays: 7, merchantDecayPoints: 1, merchantTagIdleClearDays: 30,
  userDecayDays: 14, userDecayPoints: 1, userTagIdleClearDays: 30,
  // 饱和压缩（B）的默认基础上线：商家日出单量大、走量累积极快，故给高预设避免过早触顶；用户去重增长较慢。
  merchantSaturationCap: 50000, userSaturationCap: 1000,
  // 计分窗口默认关闭（null＝现行为）：开启后有效分只算近 W 天已完成订单，线性衰减与闲置清理被旁路。
  merchantScoreWindowDays: null, userScoreWindowDays: null,
  // 内容化冷启动画像默认关闭（false＝现行为）：开启后仅无成交有效标签商家用商品目录标签推导潜在供给。
  merchantContentProfileEnabled: false,
}
export const TAG_SCORING_SYSTEM_DEFAULTS: TagScoringValues = {
  merchantOrderItemPoints: 1, userOrderProductPoints: 1, userFavoriteMerchantTagPoints: 1, userOrderTagCapLimit: null,
}
/** 仅供加载前保持组件类型稳定；调用方必须按 loadState 禁用编辑与试算，不作为远端失败兜底。 */
const DEFAULT_POLICY: TagDecayPolicy = { schemaVersion: 3, revision: 1, updatedBy: '', updatedAt: '',
  channelValues: { 1: { ...TAG_DECAY_SYSTEM_DEFAULTS }, 2: { ...TAG_DECAY_SYSTEM_DEFAULTS }, 3: { ...TAG_DECAY_SYSTEM_DEFAULTS } },
  channelScoring: { 1: { ...TAG_SCORING_SYSTEM_DEFAULTS }, 2: { ...TAG_SCORING_SYSTEM_DEFAULTS }, 3: { ...TAG_SCORING_SYSTEM_DEFAULTS } } }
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
  const task = Promise.resolve().then(fetchTagPolicyV3).then(policy => {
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

/** v3 没有默认层：生效值就是该业务自己那一套，只用于界面展示与试算，不承担真实画像转换或推荐执行。 */
export function resolveTagDecayValues(policy: TagDecayPolicy, scope: DecayScope): TagDecayValues {
  if (!isDecayScope(scope)) throw new Error(i18n.t('recommend.tagDecay.error.invalidPolicy', { defaultValue: '標籤衰變策略格式或取值無效' }))
  // 窗口键缺席时归一为 null（不启用），内容画像缺席归一为 false，保证表单状态与比较口径稳定；写入时 null/false 再省略键。
  return { merchantScoreWindowDays: null, userScoreWindowDays: null, merchantContentProfileEnabled: false, ...policy.channelValues[scope] }
}
export function resolveTagScoringValues(policy: TagDecayPolicy, scope: DecayScope): TagScoringValues {
  if (!isDecayScope(scope)) throw new Error(i18n.t('recommend.tagDecay.error.invalidPolicy', { defaultValue: '標籤衰變策略格式或取值無效' }))
  return policy.channelScoring[scope]
}
export function scoringFieldError(name: ScoringPointField, value: unknown): string | undefined {
  const { min, max, unit } = TAG_SCORING_FIELDS[name]
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    return i18n.t('recommend.tagDecay.error.integerRange', { label: scoringFieldLabel(name), min, max, unit: decayUnitLabel(unit) })
  }
}
/** 上限允许留空（＝不启用），一旦填值必须落在区间内，避免半启用状态写进服务端。 */
export function orderTagCapError(value: unknown): string | undefined {
  if (value === null) return
  const { min, max } = ORDER_TAG_CAP_LIMITS
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    return i18n.t('recommend.tagDecay.error.integerRange', {
      label: i18n.t('recommend.tagDecay.cap.title', { defaultValue: '同訂單商品同標籤加分上限' }), min, max,
      unit: i18n.t('recommend.tagDecay.cap.unit', { defaultValue: '次' }),
      defaultValue: '{{label}}須為 {{min}}–{{max}} {{unit}} 之間的整數',
    })
  }
}
export function decayFieldError(name: DecayField, value: unknown): string | undefined {
  if (name.endsWith('IdleClearDays') && value === null) return
  // 计分窗口可留空（null/undefined＝不启用）；一旦填值必须落在区间内。
  if (name.endsWith('ScoreWindowDays') && (value === null || value === undefined)) return
  const { unit, min, max } = TAG_DECAY_FIELDS[name]
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    // 插值位序交给译文本身：英文语序（between … and …）与繁中不同，不能在代码里拼句子。
    return i18n.t('recommend.tagDecay.error.integerRange', {
      label: decayFieldLabel(name), min, max, unit: decayUnitLabel(unit),
      defaultValue: '{{label}}須為 {{min}}–{{max}} {{unit}} 之間的整數',
    })
  }
}
/** 每个业务各存一套完整参数：保存必须同时带齐八项衰变与四项加分，不接受差量。 */
export async function saveTagDecayScope(account: string, scope: DecayScope, values: TagDecayValues, expectedRevision: number, scoringValues: TagScoringValues) {
  if (!account || !isDecayScope(scope) || !validDecayValues(values) || !validScoringValues(scoringValues)) {
    throw new Error(i18n.t('recommend.tagDecay.error.invalidPolicy', { defaultValue: '標籤衰變策略格式或取值無效' }))
  }
  const current = getState(account)
  if (current.loadState !== 'ready' || !current.policy || current.refreshing || current.error) throw new Error(i18n.t('recommend.tagDecay.loadRequired', { defaultValue: '請先成功載入服務端策略' }))
  if (current.policy.revision !== expectedRevision) throw new Error(i18n.t('recommend.tagDecay.error.revisionConflict', { defaultValue: '規則已更新，請重新載入後再保存' }))
  const epoch = generation
  const next = await updateTagPolicyV3(scope, { values, scoringValues, expectedRevision })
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
