/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
import request, { SILENT_HEADER } from './request'

export type DecayChannel = 1 | 2 | 3
export type DecayScope = 'global' | DecayChannel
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
export type TagDecayOverrides = Partial<TagDecayValues>
export interface TagDecayPolicy {
  schemaVersion: 1
  revision: number
  values: Readonly<TagDecayValues>
  channelOverrides: Readonly<Partial<Record<DecayChannel, Readonly<TagDecayOverrides>>>>
  updatedBy: string
  updatedAt: string
}
export interface TagDecayUpdateRequest { expectedRevision: number; values: TagDecayOverrides }

/** 请求和响应共用字段边界，页面元数据复用此表；服务端仍独立重验。 */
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
function validValues(value: unknown, complete: boolean): boolean {
  if (!isObject(value)) return false
  const keys = Object.keys(value)
  if (complete && keys.length !== Object.keys(TAG_DECAY_LIMITS).length) return false
  return keys.every(key => {
    if (!Object.hasOwn(TAG_DECAY_LIMITS, key)) return false
    const number = value[key]
    if (key.endsWith('IdleClearDays') && number === null) return true
    const { min, max } = TAG_DECAY_LIMITS[key as keyof TagDecayValues]
    return typeof number === 'number' && Number.isInteger(number) && number >= min && number <= max
  })
}

/** 无效响应一律拒绝，禁止把缺失配置静默替换为默认值再写回。 */
export function parseTagDecayPolicy(raw: unknown): TagDecayPolicy {
  if (!isObject(raw) || raw.schemaVersion !== 1 || !Number.isInteger(raw.revision)
    || typeof raw.revision !== 'number' || raw.revision < 1 || raw.revision > 2147483647
    || !validValues(raw.values, true) || !isObject(raw.channelOverrides)
    || Object.entries(raw.channelOverrides).some(([channel, values]) => !['1', '2', '3'].includes(channel) || !validValues(values, false))
    || typeof raw.updatedBy !== 'string' || typeof raw.updatedAt !== 'string' || !Number.isFinite(Date.parse(raw.updatedAt))) {
    throw new Error('Invalid tag decay policy response')
  }
  return raw as unknown as TagDecayPolicy
}
const SILENT = { headers: { [SILENT_HEADER]: '1' } }
export async function fetchTagDecayPolicy(): Promise<TagDecayPolicy> {
  return parseTagDecayPolicy(await request.get<unknown, unknown>('/ad/tag-decay-policy', SILENT))
}
export async function updateTagDecayPolicy(scope: DecayScope, body: TagDecayUpdateRequest): Promise<TagDecayPolicy> {
  if (!['global', 1, 2, 3].includes(scope) || !Number.isInteger(body.expectedRevision) || body.expectedRevision < 1
    || !validValues(body.values, scope === 'global')) throw new Error('Invalid tag decay policy request')
  return parseTagDecayPolicy(await request.put<unknown, unknown>(`/ad/tag-decay-policy/${scope}`, body, SILENT))
}
