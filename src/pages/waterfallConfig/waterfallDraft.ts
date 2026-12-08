/**
 * 瀑布流完整草稿在「表单页」与「坑位配置页」之间的传递（sessionStorage）。
 *
 * 取代旧版仅传递算法坑位数组（slotConfigDraftSlots / slotConfigResultSlots）的方式：
 * 现在传递整个 WaterfallDraft，并按记录 key 隔离，避免不同策略草稿串用。
 */
import type { WaterfallDraft } from '@mftb/contracts/waterfallTypes'

const DRAFT_KEY = 'wf_slot_draft_v1'

interface DraftEnvelope {
  /** 归属记录 key（server_<id> / local_<localId> / new_<会话id>） */
  key: string
  draft: WaterfallDraft
  /** 规则绑定页写入的待保存选择：'none'=显式解绑；缺省=未修改 */
  pendingRuleChoice?: string
  /** 自定义模式自然开关：草稿类型未携带，规则页需要它判断自然是否为来源 */
  customNaturalOn?: boolean
}

/** 写入草稿（进入坑位页前调用）；保留同 key 草稿上已挂的规则待选项 */
export function writeDraft(draft: WaterfallDraft): boolean {
  const previous = readEnvelope(draft.key)
  const env: DraftEnvelope = {
    key: draft.key,
    draft,
    ...(previous?.pendingRuleChoice !== undefined ? { pendingRuleChoice: previous.pendingRuleChoice } : {}),
    ...(previous?.customNaturalOn !== undefined ? { customNaturalOn: previous.customNaturalOn } : {}),
  }
  try {
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify(env))
    return true
  } catch {
    return false
  }
}

function readEnvelope(expectedKey?: string): DraftEnvelope | null {
  try {
    const raw = sessionStorage.getItem(DRAFT_KEY)
    if (!raw) return null
    const env = JSON.parse(raw) as DraftEnvelope
    if (expectedKey && env.key !== expectedKey) return null
    return env
  } catch {
    return null
  }
}

/**
 * 读取草稿。传入 expectedKey 做归属校验：key 不一致时返回 null，
 * 防止刷新/切换记录后读到别的策略草稿。
 */
export function readDraft(expectedKey?: string): WaterfallDraft | null {
  return readEnvelope(expectedKey)?.draft ?? null
}

/** 规则绑定待保存选择：'none'=显式解绑，字符串=规则 id，undefined=未修改 */
export function setPendingRuleChoice(expectedKey: string, choice: string | null): boolean {
  const env = readEnvelope(expectedKey)
  if (!env) return false
  if (choice === null) delete env.pendingRuleChoice
  else env.pendingRuleChoice = choice
  try { sessionStorage.setItem(DRAFT_KEY, JSON.stringify(env)); return true } catch { return false }
}
export function getPendingRuleChoice(expectedKey?: string): string | undefined {
  return readEnvelope(expectedKey)?.pendingRuleChoice
}

/** 自定义模式自然开关：供规则页判断自然是否作为真实来源 */
export function setCustomNaturalFlag(expectedKey: string, on: boolean): void {
  const env = readEnvelope(expectedKey)
  if (!env) return
  env.customNaturalOn = on
  try { sessionStorage.setItem(DRAFT_KEY, JSON.stringify(env)) } catch { /* 存储满时由主流程感知 */ }
}
export function getCustomNaturalFlag(expectedKey?: string): boolean | undefined {
  return readEnvelope(expectedKey)?.customNaturalOn
}

/** 消费草稿（读取后清除），避免下次进入误用旧草稿 */
export function consumeDraft(expectedKey?: string): WaterfallDraft | null {
  const draft = readDraft(expectedKey)
  if (draft) clearDraft()
  return draft
}

export function clearDraft(): void {
  try {
    sessionStorage.removeItem(DRAFT_KEY)
  } catch {
    /* 忽略 */
  }
}

/**
 * 为「新增」会话生成稳定 key：新增尚未拿到 server/local id 前，
 * 用会话级 key 隔离草稿，保存成功后再切换到正式 key。
 */
export function newSessionKey(businessType: string): string {
  return `new_${businessType}_${Date.now().toString(36)}`
}
