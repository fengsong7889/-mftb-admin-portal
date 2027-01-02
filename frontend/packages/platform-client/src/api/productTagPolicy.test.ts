/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchProductTagPolicy, parseProductTagPolicy, updateProductTagPolicy, type ProductTagPolicy, type ProductTagScoringValues } from './productTagPolicy'
import request from './request'

vi.mock('./request', () => ({ default: { get: vi.fn(), put: vi.fn() }, SILENT_HEADER: 'X-Request-Silent' }))
const values = (): ProductTagScoringValues => ({
  productOrderItemPoints: 1, productDecayDays: 7, productDecayPoints: 1,
  productTagIdleClearDays: 30, productSaturationCap: 50000,
})
const fixture = (): ProductTagPolicy => ({ schemaVersion: 1, revision: 1, values: values(), updatedBy: 'system', updatedAt: '2026-12-29T00:00:00Z' })

beforeEach(() => vi.clearAllMocks())

describe('商品标签计分策略 API 契约', () => {
  it('GET/PUT 使用独立端点与静默头，闲置清理保留显式 null', async () => {
    vi.mocked(request.get).mockResolvedValue(fixture())
    expect(await fetchProductTagPolicy()).toEqual(fixture())
    expect(request.get).toHaveBeenCalledWith('/ad/product-tag-policy', { headers: { 'X-Request-Silent': '1' } })
    const next = { ...fixture(), revision: 2, values: { ...values(), productTagIdleClearDays: null } }
    vi.mocked(request.put).mockResolvedValue(next)
    const body = { expectedRevision: 1, values: next.values }
    expect(await updateProductTagPolicy(body)).toEqual(next)
    expect(request.put).toHaveBeenCalledWith('/ad/product-tag-policy', body, { headers: { 'X-Request-Silent': '1' } })
  })

  it('拒绝缺键、未知键、越界值与错误版本', () => {
    expect(() => parseProductTagPolicy({ ...fixture(), schemaVersion: 3 })).toThrow()
    expect(() => parseProductTagPolicy({ ...fixture(), values: { ...values(), productOrderItemPoints: 0 } })).toThrow()
    expect(() => parseProductTagPolicy({ ...fixture(), values: { ...values(), merchantOrderItemPoints: 1 } })).toThrow()
    const missing = { ...values() } as Record<string, unknown>
    delete missing.productDecayDays
    expect(() => parseProductTagPolicy({ ...fixture(), values: missing })).toThrow()
  })

  it('无效请求在发 API 前拒绝', async () => {
    await expect(updateProductTagPolicy({ expectedRevision: 0, values: values() })).rejects.toThrow('Invalid product tag policy request')
    await expect(updateProductTagPolicy({ expectedRevision: 1, values: { ...values(), productSaturationCap: 9 } })).rejects.toThrow('Invalid product tag policy request')
    expect(request.put).not.toHaveBeenCalled()
  })

  it('商品计分窗口为可选键：缺席/null/1–365 合法，越界拒绝', () => {
    expect(() => parseProductTagPolicy(fixture())).not.toThrow()
    expect(() => parseProductTagPolicy({ ...fixture(), values: { ...values(), productScoreWindowDays: null } })).not.toThrow()
    expect(() => parseProductTagPolicy({ ...fixture(), values: { ...values(), productScoreWindowDays: 30 } })).not.toThrow()
    expect(() => parseProductTagPolicy({ ...fixture(), values: { ...values(), productScoreWindowDays: 0 } })).toThrow()
    expect(() => parseProductTagPolicy({ ...fixture(), values: { ...values(), productScoreWindowDays: 366 } })).toThrow()
  })
})
