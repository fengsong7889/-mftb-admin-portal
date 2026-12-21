/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属专有软件组成部分，完整许可见仓库根目录 LICENSE。
 */
import request, { SILENT_HEADER } from './request'
import type { BillingMetadata, BillingContext, CurrencyMetadata, TerritoryMetadata } from '@mftb/contracts/money'
import { BILLING_METADATA_CHANGED_EVENT, BillingMetadataUnavailableError } from '@mftb/contracts/money'
import { isAxiosError } from 'axios'
const notifyChanged = () => { window.dispatchEvent(new Event(BILLING_METADATA_CHANGED_EVENT)) }

const options = { headers: { [SILENT_HEADER]: '1', 'X-Billing-Contract': '2' } }
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const isVersion = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
const isRevision = (value: unknown): value is string => typeof value === 'string' && /^[1-9]\d*$/.test(value)
const text = (value: unknown): value is string => typeof value === 'string' && value.length > 0
const code = (value: unknown, length: number): value is string => typeof value === 'string' && value.length === length && /^[A-Z]+$/.test(value)
function isCurrency(value: unknown): value is CurrencyMetadata {
  return isObject(value) && code(value.currencyCode, 3) && text(value.nameZh) && text(value.nameEn)
    && text(value.symbol) && typeof value.enabled === 'boolean' && isVersion(value.version)
    && isVersion(value.minorUnit) && value.minorUnit <= 3 && (!value.enabled || value.minorUnit === 2)
}
function isTerritory(value: unknown): value is TerritoryMetadata {
  return isObject(value) && code(value.territoryCode, 2) && code(value.countryCode, 2) && code(value.currencyCode, 3)
    && text(value.nameZh) && text(value.nameEn) && text(value.nameKey) && typeof value.enabled === 'boolean' && isVersion(value.version)
}
/** 显式检查配置响应，未知币种、重复代码、缺失映射一律拒绝，不能默认当作 MOP。 */
export function parseBillingMetadata(value: unknown): BillingMetadata {
  if (!isObject(value) || !code(value.defaultTerritoryCode, 2) || !isRevision(value.contextVersion)
    || !['legacy_mop', 'snapshot_only', 'multi_currency'].includes(String(value.moneyMode))
    || !Array.isArray(value.currencies) || !value.currencies.every(isCurrency)
    || !Array.isArray(value.territories) || !value.territories.every(isTerritory)) throw new Error('BILLING_METADATA_INVALID')
  const currencies = value.currencies
  const territories = value.territories
  if (new Set(currencies.map(c => c.currencyCode)).size !== currencies.length
    || new Set(territories.map(t => t.territoryCode)).size !== territories.length
    || territories.some(t => !currencies.some(c => c.currencyCode === t.currencyCode && (!t.enabled || c.enabled)))
    || !territories.some(t => t.territoryCode === value.defaultTerritoryCode && t.enabled)) throw new Error('BILLING_METADATA_INVALID')
  return value as unknown as BillingMetadata
}
/** 只识别本次 metadata GET 的 HTTP 路由缺失；鉴权、业务 reason、配置 503 和解析失败不能降级。 */
export function isBillingMetadataEndpointMissing(error: unknown): boolean {
  if (!isAxiosError(error) || error.response?.status !== 404 || error.config?.method?.toLowerCase() !== 'get') return false
  const path = error.config.url?.split(/[?#]/)[0]
  if (path !== '/billing/metadata' && path !== '/api/billing/metadata') return false
  const body: unknown = error.response.data
  if (isObject(body)) {
    if (body.reason != null || (isObject(body.data) && body.data.reason != null)) return false
    if (body.code != null && body.code !== 404) return false
    if (typeof body.path === 'string' && body.path !== '/api/billing/metadata' && body.path !== '/billing/metadata') return false
  }
  return true
}
export async function fetchBillingMetadata(signal?: AbortSignal): Promise<BillingMetadata> {
  try {
    return parseBillingMetadata(await request.get<unknown, unknown>('/billing/metadata', { ...options, signal }))
  } catch (error) {
    if (isBillingMetadataEndpointMissing(error)) throw new BillingMetadataUnavailableError()
    throw error
  }
}
/** 可交易时没有拒绝原因；NON_NULL 响应省略 reason 时只在真实允许状态下归一为 null。 */
export function parseBillingContext(data: unknown, territoryCode: string): BillingContext {
  if (!isObject(data) || data.territoryCode !== territoryCode || !code(data.currencyCode, 3) || !isRevision(data.contextVersion)
    || !isObject(data.availability)) throw new Error('BILLING_CONTEXT_INVALID')
  const availability = data.availability
  if (['marketEnabled', 'pricingConfigured', 'accountExists', 'transactionAllowed'].some(key => typeof availability[key] !== 'boolean'))
    throw new Error('BILLING_CONTEXT_INVALID')
  if (availability.transactionAllowed) {
    if (!availability.marketEnabled || !availability.pricingConfigured || !availability.accountExists
      || (availability.reason !== undefined && availability.reason !== null)) throw new Error('BILLING_CONTEXT_INVALID')
  } else if (!text(availability.reason)) throw new Error('BILLING_CONTEXT_INVALID')
  return { ...data, availability: { ...availability, reason: availability.reason ?? null } } as unknown as BillingContext
}
export async function fetchBillingContext(territoryCode: string, groupCode?: string, brand?: string, signal?: AbortSignal): Promise<BillingContext> {
  const data = await request.get<unknown, unknown>('/billing/context', { ...options, params: { territoryCode, groupCode, brand }, signal })
  return parseBillingContext(data, territoryCode)
}
export type CurrencyEdit = Omit<CurrencyMetadata, 'version'> & { expectedVersion: number; expectedContextVersion: string }
export type TerritoryEdit = Omit<TerritoryMetadata, 'version' | 'nameKey'> & { expectedVersion: number; expectedContextVersion: string }
export function saveBillingCurrency(data: CurrencyEdit, create: boolean): Promise<void> {
  return (create ? request.post('/billing/currencies', data, options) : request.put(`/billing/currencies/${data.currencyCode}`, data, options)).then(notifyChanged)
}
export function saveBillingTerritory(data: TerritoryEdit, create: boolean): Promise<void> {
  return (create ? request.post('/billing/territories', data, options) : request.put(`/billing/territories/${data.territoryCode}`, data, options)).then(notifyChanged)
}
export function saveBillingDefault(territoryCode: string, expectedContextVersion: string): Promise<void> {
  return request.put('/billing/default-territory', { territoryCode, expectedContextVersion }, options).then(notifyChanged)
}
export interface GroupBillingMarket { brand: string; territoryCode: string; enabled: boolean; version: number }
export interface GroupBillingView { defaultBillingTerritoryCode: string; markets: GroupBillingMarket[]; contextVersion: string; brands: string[] }
export async function fetchGroupBillingMarkets(groupCode: string): Promise<GroupBillingView> {
  const data = await request.get<unknown, unknown>(`/billing/groups/${encodeURIComponent(groupCode)}/markets`, options)
  if (!isObject(data) || !code(data.defaultBillingTerritoryCode, 2) || !isRevision(data.contextVersion) || !Array.isArray(data.markets)
    || !Array.isArray(data.brands) || !data.brands.every(text)
    || data.markets.some(m => !isObject(m) || !text(m.brand) || !code(m.territoryCode, 2) || typeof m.enabled !== 'boolean' || !isVersion(m.version)))
    throw new Error('BILLING_MARKETS_INVALID')
  return data as unknown as GroupBillingView
}
export function saveGroupBillingMarkets(groupCode: string, data: GroupBillingView): Promise<void> {
  return request.put(`/billing/groups/${encodeURIComponent(groupCode)}/markets`, {
    defaultBillingTerritoryCode: data.defaultBillingTerritoryCode,
    expectedContextVersion: data.contextVersion,
    markets: data.markets.map(({ version, ...m }) => ({ ...m, expectedVersion: version })),
  }, options).then(notifyChanged)
}
