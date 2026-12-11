/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
import request, { SILENT_HEADER } from './request'

export type DecayChannel = 1 | 2 | 3
/** v3 起作用域只剩三个业务频道：全局预设层已随去全局改造废弃，不再存在 'global' 作用域。 */
export type DecayScope = DecayChannel
export const TAG_DECAY_CHANNEL_KEYS: readonly DecayChannel[] = [1, 2, 3]

export interface TagDecayValues {
  merchantDecayDays: number
  merchantDecayPoints: number
  merchantTagIdleClearDays: number | null
  userDecayDays: number
  userDecayPoints: number
  userTagIdleClearDays: number | null
  merchantSaturationCap: number
  userSaturationCap: number
}

/** 加分与上限独立建模；上限为 null 表示不启用，沿用闲置清理的显式 null 口径。 */
export interface TagScoringValues {
  merchantOrderItemPoints: number
  userOrderProductPoints: number
  userFavoriteMerchantTagPoints: number
  userOrderTagCapLimit: number | null
}

/** v3 快照：三个业务各一套完整参数，没有默认层，因此任一频道缺失即视为响应无效。 */
export interface TagPolicyV3 {
  schemaVersion: 3
  revision: number
  channelValues: Readonly<Record<DecayChannel, TagDecayValues>>
  channelScoring: Readonly<Record<DecayChannel, TagScoringValues>>
  updatedBy: string
  updatedAt: string
}
export interface TagPolicyUpdateRequest { expectedRevision: number; values: TagDecayValues; scoringValues: TagScoringValues }

/** 请求和响应共用字段边界，页面元数据复用此表；服务端仍独立重验。 */
export const TAG_SCORING_LIMITS = {
  merchantOrderItemPoints: { min: 1, max: 100 },
  userOrderProductPoints: { min: 1, max: 100 },
  userFavoriteMerchantTagPoints: { min: 1, max: 100 },
  userOrderTagCapLimit: { min: 1, max: 100 },
} as const
export const TAG_DECAY_LIMITS = {
  merchantDecayDays: { min: 1, max: 365 },
  merchantDecayPoints: { min: 1, max: 100 },
  merchantTagIdleClearDays: { min: 1, max: 365 },
  userDecayDays: { min: 1, max: 365 },
  userDecayPoints: { min: 1, max: 100 },
  userTagIdleClearDays: { min: 1, max: 365 },
  merchantSaturationCap: { min: 10, max: 100000 },
  userSaturationCap: { min: 10, max: 100000 },
} as const

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

/** 八项衰变必须齐全：闲置清理允许显式 null（关闭），其余为区间内整数。 */
export function validDecayValues(value: unknown): value is TagDecayValues {
  if (!isObject(value)) return false
  const keys = Object.keys(value)
  if (keys.length !== Object.keys(TAG_DECAY_LIMITS).length) return false
  return keys.every(key => {
    if (!Object.hasOwn(TAG_DECAY_LIMITS, key)) return false
    const number = value[key]
    if (key.endsWith('IdleClearDays') && number === null) return true
    const { min, max } = TAG_DECAY_LIMITS[key as keyof TagDecayValues]
    return typeof number === 'number' && Number.isInteger(number) && number >= min && number <= max
  })
}

/** 四项加分必须齐全：三项加分 1–100；上限为 1–100 整数或显式 null（不启用）。 */
export function validScoringValues(value: unknown): value is TagScoringValues {
  if (!isObject(value)) return false
  const keys = Object.keys(value)
  if (keys.length !== Object.keys(TAG_SCORING_LIMITS).length) return false
  return keys.every(key => {
    if (!Object.hasOwn(TAG_SCORING_LIMITS, key)) return false
    const number = value[key]
    if (key === 'userOrderTagCapLimit' && number === null) return true
    const { min, max } = TAG_SCORING_LIMITS[key as keyof typeof TAG_SCORING_LIMITS]
    return typeof number === 'number' && Number.isInteger(number) && number >= min && number <= max
  })
}

/** 三个业务必须齐备：缺一即拒绝，禁止用默认值补出看不见的配置。
 *  键数限定为 3 且 1/2/3 逐个存在，已足以排除 0/4/home 等未知频道键。 */
function parseChannelMap<V>(raw: unknown, check: (value: unknown) => value is V): Record<DecayChannel, V> | null {
  if (!isObject(raw) || Object.keys(raw).length !== TAG_DECAY_CHANNEL_KEYS.length) return null
  const map = {} as Record<DecayChannel, V>
  for (const channel of TAG_DECAY_CHANNEL_KEYS) {
    const value = raw[String(channel)]
    if (!check(value)) return null
    map[channel] = value
  }
  return map
}

/** 无效响应一律拒绝，禁止把缺失配置静默替换为默认值再写回。 */
export function parseTagPolicyV3(raw: unknown): TagPolicyV3 {
  const allowed = ['schemaVersion', 'revision', 'channelValues', 'channelScoring', 'updatedBy', 'updatedAt']
  if (!isObject(raw) || raw.schemaVersion !== 3 || typeof raw.revision !== 'number' || !Number.isInteger(raw.revision)
    || raw.revision < 1 || raw.revision > 2147483647
    || typeof raw.updatedBy !== 'string' || typeof raw.updatedAt !== 'string' || !Number.isFinite(Date.parse(raw.updatedAt))
    || Object.keys(raw).some(key => !allowed.includes(key))) {
    throw new Error('Invalid tag policy v3 response')
  }
  const channelValues = parseChannelMap(raw.channelValues, validDecayValues)
  const channelScoring = parseChannelMap(raw.channelScoring, validScoringValues)
  if (!channelValues || !channelScoring) throw new Error('Invalid tag policy v3 response')
  return { schemaVersion: 3, revision: raw.revision, channelValues, channelScoring, updatedBy: raw.updatedBy, updatedAt: raw.updatedAt }
}

const SILENT = { headers: { [SILENT_HEADER]: '1' } }
export async function fetchTagPolicyV3(): Promise<TagPolicyV3> {
  return parseTagPolicyV3(await request.get<unknown, unknown>('/ad/tag-decay-policy/v3', SILENT))
}
export async function updateTagPolicyV3(scope: DecayScope, body: TagPolicyUpdateRequest): Promise<TagPolicyV3> {
  if (!TAG_DECAY_CHANNEL_KEYS.includes(scope) || !Number.isInteger(body.expectedRevision) || body.expectedRevision < 1 || body.expectedRevision >= 2147483647
    || Object.keys(body).some(key => !['expectedRevision', 'values', 'scoringValues'].includes(key))
    || !validDecayValues(body.values) || !validScoringValues(body.scoringValues)) {
    throw new Error('Invalid tag policy v3 request')
  }
  return parseTagPolicyV3(await request.put<unknown, unknown>(`/ad/tag-decay-policy/v3/${scope}`, body, SILENT))
}
export async function fetchTagPolicyEffective(channel: number): Promise<unknown> {
  return request.get<unknown, unknown>(`/ad/tag-decay-policy/v3/effective?bizChannel=${channel}`, SILENT)
}
export async function fetchTagPolicyRevisions(): Promise<unknown> {
  return request.get<unknown, unknown>('/ad/tag-decay-policy/v3/revisions', SILENT)
}
