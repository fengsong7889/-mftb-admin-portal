/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属专有软件组成部分，完整许可见仓库根目录 LICENSE。
 */
import { describe, it, expect, vi } from 'vitest'
const http = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('./request', () => ({ default: http, SILENT_HEADER: 'X-Request-Silent' }))
import { fetchBillingMetadata, isBillingMetadataEndpointMissing, parseBillingContext, parseBillingMetadata } from './billing'
import { BillingMetadataUnavailableError } from '@mftb/contracts/money'
const metadata = () => ({ defaultTerritoryCode: 'MO', moneyMode: 'legacy_mop', contextVersion: '1',
  currencies: [{ currencyCode: 'MOP', nameZh: '澳門幣', nameEn: 'Macanese Pataca', symbol: 'MOP', minorUnit: 2, enabled: true, version: 0 }],
  territories: [{ territoryCode: 'MO', countryCode: 'CN', currencyCode: 'MOP', nameZh: '中國-澳門', nameEn: 'China - Macao', nameKey: 'billing.territories.MO', enabled: true, version: 0 }],
})
const missingEndpoint = (status = 404, data: unknown = { code: 404, data: null }) => ({
  isAxiosError: true, config: { url: '/billing/metadata', method: 'get' }, response: { status, data },
})
describe('交易配置响应校验', () => {
  it('仅 metadata GET 的 HTTP 路由缺失识别为旧版本，错误探测静默', async () => {
    http.get.mockRejectedValueOnce(missingEndpoint())
    await expect(fetchBillingMetadata()).rejects.toBeInstanceOf(BillingMetadataUnavailableError)
    expect(http.get).toHaveBeenCalledWith('/billing/metadata', expect.objectContaining({ headers: { 'X-Request-Silent': '1', 'X-Billing-Contract': '2' } }))
  })
  it.each([401, 403, 409, 422, 500, 503])('HTTP %s 不能恢复旧交易或伪造配置', async status => {
    const error = missingEndpoint(status)
    expect(isBillingMetadataEndpointMissing(error)).toBe(false)
    http.get.mockRejectedValueOnce(error)
    await expect(fetchBillingMetadata()).rejects.toBe(error)
  })
  it('业务 404、其他资源 404、POST 404 及通用错误不得视为缺 metadata 路由', () => {
    expect(isBillingMetadataEndpointMissing({ code: 404 })).toBe(false)
    expect(isBillingMetadataEndpointMissing(new Error('404 Not Found'))).toBe(false)
    expect(isBillingMetadataEndpointMissing(missingEndpoint(404, { code: 404, data: { reason: 'BILLING_SCOPE_FORBIDDEN' } }))).toBe(false)
    expect(isBillingMetadataEndpointMissing(missingEndpoint(404, { code: 403 }))).toBe(false)
    expect(isBillingMetadataEndpointMissing(missingEndpoint(404, { path: '/api/ad/pricing/star' }))).toBe(false)
    expect(isBillingMetadataEndpointMissing({ ...missingEndpoint(), config: { url: '/billing/context', method: 'get' } })).toBe(false)
    expect(isBillingMetadataEndpointMissing({ ...missingEndpoint(), config: { url: '/billing/metadata', method: 'post' } })).toBe(false)
  })
  it('200 的无效结构仍拒绝，不走兼容模式', async () => {
    http.get.mockResolvedValueOnce({})
    await expect(fetchBillingMetadata()).rejects.toThrow('BILLING_METADATA_INVALID')
  })
  it('澳门独立地区码关联中国主权，默认 MO 与语言无关', () => {
    expect(parseBillingMetadata(metadata()).territories[0]).toMatchObject({ territoryCode: 'MO', countryCode: 'CN', currencyCode: 'MOP' })
  })
  it.each([null, {}, { ...metadata(), contextVersion: 1 }, { ...metadata(), moneyMode: 'convert' }, { ...metadata(), defaultTerritoryCode: 'china' }])('拒绝无效配置而非 MOP 兜底', value => {
    expect(() => parseBillingMetadata(value)).toThrow('BILLING_METADATA_INVALID')
  })
  it('拒绝未知映射、重复代码、未启用币种和精度污染', () => {
    const value = metadata()
    expect(() => parseBillingMetadata({ ...value, currencies: [] })).toThrow()
    expect(() => parseBillingMetadata({ ...value, territories: [...value.territories, ...value.territories] })).toThrow()
    expect(() => parseBillingMetadata({ ...value, currencies: value.currencies.map(c => ({ ...c, enabled: false })) })).toThrow()
    expect(() => parseBillingMetadata({ ...value, currencies: value.currencies.map(c => ({ ...c, minorUnit: 0 })) })).toThrow()
  })
  it.each([null, undefined])('合法可交易响应允许空拒绝原因，并归一为 null', reason => {
    const value = { territoryCode: 'MO', currencyCode: 'MOP', contextVersion: '18', availability: {
      marketEnabled: true, pricingConfigured: true, accountExists: true, transactionAllowed: true, reason,
    } }
    expect(parseBillingContext(value, 'MO').availability.reason).toBeNull()
  })
  it('拒绝矛盾的可交易状态以及未解释的禁止交易，不伪造就绪', () => {
    const value = { territoryCode: 'MO', currencyCode: 'MOP', contextVersion: '18', availability: {
      marketEnabled: true, pricingConfigured: true, accountExists: true, transactionAllowed: false, reason: 'ACCOUNT_REQUIRED',
    } }
    expect(parseBillingContext(value, 'MO').availability.transactionAllowed).toBe(false)
    expect(() => parseBillingContext({ ...value, territoryCode: 'US' }, 'MO')).toThrow('BILLING_CONTEXT_INVALID')
    expect(() => parseBillingContext({ ...value, availability: { ...value.availability, reason: null } }, 'MO')).toThrow()
    expect(() => parseBillingContext({ ...value, availability: { ...value.availability, reason: null, accountExists: false, transactionAllowed: true } }, 'MO')).toThrow()
  })
})
