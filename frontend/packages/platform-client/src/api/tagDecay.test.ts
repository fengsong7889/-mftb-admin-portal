/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchTagDecayPolicy, parseTagDecayPolicy, updateTagDecayPolicy, fetchTagPolicyV2, parseTagPolicyV2, updateTagPolicyV2, type TagDecayPolicy, type TagPolicyV2 } from './tagDecay'
import request from './request'

vi.mock('./request', () => ({ default: { get: vi.fn(), put: vi.fn() }, SILENT_HEADER: 'X-Request-Silent' }))
const fixture = (): TagDecayPolicy => ({
  schemaVersion: 1, revision: 1, updatedBy: 'system', updatedAt: '2026-12-06T00:00:00Z',
  values: { merchantDecayDays: 7, merchantDecayPoints: 1, merchantTagIdleClearDays: 30,
    userDecayDays: 14, userDecayPoints: 1, userTagIdleClearDays: 30, merchantSaturationCap: 50000, userSaturationCap: 1000 },
  channelOverrides: {},
})
const fullFixture = (): TagPolicyV2 => ({ ...fixture(), schemaVersion: 2,
  scoringValues: { merchantOrderItemPoints: 1, userOrderProductPoints: 1, userFavoriteMerchantTagPoints: 1 }, channelScoringOverrides: {},
})
beforeEach(() => vi.clearAllMocks())

describe('标签衰变策略 API 契约', () => {
  it('真实 GET 与 PUT 带静默头，频道覆盖保留显式 null', async () => {
    vi.mocked(request.get).mockResolvedValue(fixture())
    expect(await fetchTagDecayPolicy()).toEqual(fixture())
    expect(request.get).toHaveBeenCalledWith('/ad/tag-decay-policy', { headers: { 'X-Request-Silent': '1' } })
    const next = { ...fixture(), revision: 2, channelOverrides: { 3: { userTagIdleClearDays: null } } }
    vi.mocked(request.put).mockResolvedValue(next)
    const body = { expectedRevision: 1, values: { userTagIdleClearDays: null } }
    expect(await updateTagDecayPolicy(3, body)).toEqual(next)
    expect(request.put).toHaveBeenCalledWith('/ad/tag-decay-policy/3', body, { headers: { 'X-Request-Silent': '1' } })
  })

  it.each([null, [], {}, { ...fixture(), schemaVersion: 2 }, { ...fixture(), revision: 0 },
    { ...fixture(), values: {} }, { ...fixture(), channelOverrides: { 4: {} } },
    { ...fixture(), channelOverrides: { 1: { userDecayDays: null } } },
    { ...fixture(), values: { ...fixture().values, userDecayDays: '14' } },
    { ...fixture(), channelOverrides: { 2: { unknown: 1 } } },
    { ...fixture(), updatedAt: 'invalid' }])('拒绝异常响应，不填默认值：%j', raw => {
    expect(() => parseTagDecayPolicy(raw)).toThrow()
  })

  it('v2 使用独立端点一次提交两组参数，保留 v1 契约', async () => {
    vi.mocked(request.get).mockResolvedValue(fullFixture())
    expect(await fetchTagPolicyV2()).toEqual(fullFixture())
    expect(request.get).toHaveBeenCalledWith('/ad/tag-decay-policy/v2', { headers: { 'X-Request-Silent': '1' } })
    const next = { ...fullFixture(), revision: 2, channelScoringOverrides: { 3: { userOrderProductPoints: 4 } } }
    vi.mocked(request.put).mockResolvedValue(next)
    const body = { expectedRevision: 1, values: { userTagIdleClearDays: null }, scoringValues: { userOrderProductPoints: 4 } }
    expect(await updateTagPolicyV2(3, body)).toEqual(next)
    expect(request.put).toHaveBeenCalledWith('/ad/tag-decay-policy/v2/3', body, { headers: { 'X-Request-Silent': '1' } })
    expect(() => parseTagDecayPolicy(fullFixture())).toThrow()
  })

  it.each([null, {}, { ...fullFixture(), schemaVersion: 1 }, { ...fullFixture(), scoringValues: {} },
    { ...fullFixture(), scoringValues: { ...fullFixture().scoringValues, clickPoints: 1 } },
    { ...fullFixture(), scoringValues: { ...fullFixture().scoringValues, userOrderProductPoints: 0 } },
    { ...fullFixture(), scoringValues: { ...fullFixture().scoringValues, userOrderProductPoints: 101 } },
    { ...fullFixture(), channelScoringOverrides: { 1: { userOrderProductPoints: null } } },
    { ...fullFixture(), channelScoringOverrides: { 3: { userOrderProductPoints: 1.5 } } },
    { ...fullFixture(), channelScoringOverrides: { 2: { userOrderProductPoints: '1' } } },
    { ...fullFixture(), channelScoringOverrides: { 4: {} } },
    { ...fullFixture(), revision: 0 }, { ...fullFixture(), values: {} },
  ])('v2 严格拒绝缺字段、未知行为及非法取值：%j', raw => {
    expect(() => parseTagPolicyV2(raw)).toThrow()
  })

  it('v2 请求在出网前验证完整字段及版本范围', async () => {
    await expect(updateTagPolicyV2('global', { expectedRevision: 1, values: fullFixture().values, scoringValues: {} })).rejects.toThrow()
    await expect(updateTagPolicyV2(1, { expectedRevision: 2147483647, values: {}, scoringValues: {} })).rejects.toThrow()
    await expect(updateTagPolicyV2(1, { expectedRevision: 1, values: {}, scoringValues: { userOrderProductPoints: -1 } })).rejects.toThrow()
    expect(request.put).not.toHaveBeenCalled()
  })

  it('保存参数不合规时不请求，API 失败不降级为本地成功', async () => {
    await expect(updateTagDecayPolicy('global', { expectedRevision: 1, values: {} })).rejects.toThrow()
    expect(request.put).not.toHaveBeenCalled()
    vi.mocked(request.put).mockRejectedValue(new Error('409'))
    await expect(updateTagDecayPolicy(1, { expectedRevision: 1, values: {} })).rejects.toThrow('409')
  })
})
