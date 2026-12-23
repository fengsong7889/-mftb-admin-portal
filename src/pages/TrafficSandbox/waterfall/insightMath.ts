/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import type { InsightEntitlement, InsightPoint } from '@mftb/contracts/waterfallInsight'

export const recordOf = (value: unknown): Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
export const numberOf = (value: unknown): number | null => typeof value === 'number' && Number.isFinite(value) ? value : null
export const recordsOf = (value: unknown): Record<string, unknown>[] => Array.isArray(value) ? value.map(recordOf) : []
export function parseInsightJson(value: unknown): unknown {
  if (typeof value !== 'string') return value
  if (value.length > 262144) throw new Error('INSIGHT_INVALID_JSON')
  try { return JSON.parse(value) as unknown } catch { throw new Error('INSIGHT_INVALID_JSON') }
}
/** 内容指纹用于变更提示，不作为签名或鉴权凭证。 */
export function insightHash(value: unknown): string {
  const canonical = (item: unknown): unknown => Array.isArray(item) ? item.map(canonical) : item !== null && typeof item === 'object'
    ? Object.fromEntries(Object.entries(recordOf(item)).sort(([a], [b]) => a.localeCompare(b)).map(([key, val]) => [key, canonical(val)])) : item
  const input = JSON.stringify(canonical(value)) ?? ''
  let hash = 2166136261
  for (const character of input) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619)
  return `fnv1a-${(hash >>> 0).toString(16).padStart(8, '0')}`
}
export function seededShuffle<T>(input: readonly T[], seed: number): T[] {
  const result = [...input]
  let state = seed >>> 0
  const next = () => {
    state = (state + 0x6d2b79f5) | 0
    let value = Math.imul(state ^ (state >>> 15), 1 | state)
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
  for (let index = result.length - 1; index > 0; index--) {
    const other = Math.floor(next() * (index + 1))
    ;[result[index], result[other]] = [result[other], result[index]]
  }
  return result
}
export function validateInsightPoint(point: InsightPoint): void {
  if (point.coordinateSystem !== 'WGS84' || numberOf(point.latitude) === null || numberOf(point.longitude) === null
    || Math.abs(point.latitude) > 90 || Math.abs(point.longitude) > 180) throw new Error('INSIGHT_INVALID_POINT')
}
export function distanceKm(from: InsightPoint, to: InsightPoint | null): number | null {
  if (!to) return null
  try { validateInsightPoint(from); validateInsightPoint(to) } catch { return null }
  const radians = Math.PI / 180
  const latitude = (to.latitude - from.latitude) * radians / 2
  const longitude = (to.longitude - from.longitude) * radians / 2
  const value = Math.sin(latitude) ** 2 + Math.cos(from.latitude * radians) * Math.cos(to.latitude * radians) * Math.sin(longitude) ** 2
  return 6371.0088 * 2 * Math.atan2(Math.sqrt(value), Math.sqrt(Math.max(0, 1 - value)))
}
export interface EntitlementState {
  status: 'active' | 'pending' | 'expired' | 'refunded' | 'cancelled' | 'exhausted' | 'outsideWindow' | 'missing'
  remainingSeconds: number | null
  futureSeconds: number | null
  remainingImpressions: number | null
}
/** 只按冻结时刻读权益；不修改次数、订单、库存或钱包。 */
export function entitlementState(item: InsightEntitlement, evaluatedAt: string): EntitlementState {
  const result: EntitlementState = { status: 'missing', remainingSeconds: null, futureSeconds: null, remainingImpressions: null }
  const now = Date.parse(evaluatedAt)
  const start = Date.parse(item.startsAt)
  const end = item.endsAt === null ? null : Date.parse(item.endsAt)
  if (![now, start].every(Number.isFinite) || (end !== null && (!Number.isFinite(end) || end <= start))) return result
  if (item.status !== 'paid') return { ...result, status: item.status }
  if (item.purchasedImpressions !== null || item.consumedImpressions !== null) {
    const purchased = numberOf(item.purchasedImpressions)
    const consumed = numberOf(item.consumedImpressions)
    if (purchased === null || consumed === null || purchased < 0 || consumed < 0 || consumed > purchased) return result
    result.remainingImpressions = purchased - consumed
    if (!result.remainingImpressions) return { ...result, status: 'exhausted' }
  }
  if (now < start) return { ...result, status: 'pending' }
  if (end !== null && now >= end) return { ...result, status: 'expired', remainingSeconds: 0 }
  if (item.windows.length) {
    const windows = item.windows.map(window => ({ start: Date.parse(window.startsAt), end: Date.parse(window.endsAt) }))
    if (windows.some(window => !Number.isFinite(window.start) || !Number.isFinite(window.end) || window.end <= window.start)) return result
    const current = windows.find(window => now >= window.start && now < window.end)
    result.futureSeconds = windows.filter(window => window.start > now).reduce((sum, window) => sum + (window.end - window.start) / 1000, 0)
    return { ...result, status: current ? 'active' : 'outsideWindow', remainingSeconds: current ? Math.max(0, (Math.min(current.end, end ?? current.end) - now) / 1000) : 0 }
  }
  return { ...result, status: 'active', remainingSeconds: end === null ? null : (end - now) / 1000 }
}
