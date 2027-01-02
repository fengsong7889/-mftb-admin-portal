/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchTagPolicyV3, parseTagPolicyV3, updateTagPolicyV3, type TagDecayValues, type TagPolicyV3, type TagScoringValues } from './tagDecay'
import request from './request'

vi.mock('./request', () => ({ default: { get: vi.fn(), put: vi.fn() }, SILENT_HEADER: 'X-Request-Silent' }))
const values = (): TagDecayValues => ({ merchantDecayDays: 7, merchantDecayPoints: 1, merchantTagIdleClearDays: 30,
  userDecayDays: 14, userDecayPoints: 1, userTagIdleClearDays: 30, merchantSaturationCap: 50000, userSaturationCap: 1000 })
const scoring = (): TagScoringValues => ({ merchantOrderItemPoints: 1, userOrderProductPoints: 1, userFavoriteMerchantTagPoints: 1, userOrderTagCapLimit: null })
/** v3 三个业务各一套完整参数，fixture 故意按频道复制，避免测试里出现共享引用。 */
const fixture = (): TagPolicyV3 => ({
  schemaVersion: 3, revision: 1, updatedBy: 'system', updatedAt: '2026-12-06T00:00:00Z',
  channelValues: { 1: values(), 2: values(), 3: values() },
  channelScoring: { 1: scoring(), 2: scoring(), 3: scoring() },
})
const withValues = (channel: 1 | 2 | 3, patch: Partial<TagDecayValues>): TagPolicyV3 => {
  const base = fixture()
  return { ...base, channelValues: { ...base.channelValues, [channel]: { ...base.channelValues[channel], ...patch } } }
}
const withScoring = (channel: 1 | 2 | 3, patch: Partial<TagScoringValues>): TagPolicyV3 => {
  const base = fixture()
  return { ...base, channelScoring: { ...base.channelScoring, [channel]: { ...base.channelScoring[channel], ...patch } } }
}
/** 模拟旧版本或手工改坏的数据：直接缺一个必需键。 */
const withoutValueKey = (channel: 1 | 2 | 3, key: string): TagPolicyV3 => {
  const base = fixture()
  const copy = { ...base.channelValues[channel] } as Record<string, unknown>
  delete copy[key]
  return { ...base, channelValues: { ...base.channelValues, [channel]: copy as unknown as TagDecayValues } }
}
/** 模拟加分组的坏数据：改未知键、写 null 或删掉上限键。 */
const patchScoring = (channel: 1 | 2 | 3, key: string, value: unknown): TagPolicyV3 => {
  const base = fixture()
  const copy = { ...base.channelScoring[channel] } as Record<string, unknown>
  copy[key] = value
  return { ...base, channelScoring: { ...base.channelScoring, [channel]: copy as unknown as TagScoringValues } }
}
const dropScoringKey = (channel: 1 | 2 | 3, key: string): TagPolicyV3 => {
  const base = fixture()
  const copy = { ...base.channelScoring[channel] } as Record<string, unknown>
  delete copy[key]
  return { ...base, channelScoring: { ...base.channelScoring, [channel]: copy as unknown as TagScoringValues } }
}
beforeEach(() => vi.clearAllMocks())

describe('标签计分策略 API 契约（v3 无全局层）', () => {
  it('真实 GET 与 PUT 带静默头，上限保留显式 null', async () => {
    vi.mocked(request.get).mockResolvedValue(fixture())
    expect(await fetchTagPolicyV3()).toEqual(fixture())
    expect(request.get).toHaveBeenCalledWith('/ad/tag-decay-policy/v3', { headers: { 'X-Request-Silent': '1' } })
    const next = withScoring(3, { userOrderTagCapLimit: 3 })
    vi.mocked(request.put).mockResolvedValue(next)
    const body = { expectedRevision: 1, values: withValues(3, { userTagIdleClearDays: null }).channelValues[3], scoringValues: { ...scoring(), userOrderTagCapLimit: 3 } }
    expect(await updateTagPolicyV3(3, body)).toEqual(next)
    expect(request.put).toHaveBeenCalledWith('/ad/tag-decay-policy/v3/3', body, { headers: { 'X-Request-Silent': '1' } })
  })

  it.each([
    null, [], {}, { ...fixture(), schemaVersion: 2 }, { ...fixture(), revision: 0 }, { ...fixture(), updatedAt: 'invalid' },
    { ...fixture(), values: fixture().channelValues },
    { ...fixture(), channelValues: { 1: values(), 2: values() } },
    { ...fixture(), channelValues: { ...fixture().channelValues, 4: values() } },
    withValues(1, { userDecayDays: '14' as unknown as number }),
    withoutValueKey(2, 'merchantDecayDays'),
    { ...fixture(), channelValues: { ...fixture().channelValues, 3: { ...values(), unknown: 1 } } },
    withScoring(1, { userOrderTagCapLimit: 0 }),
    withScoring(2, { userOrderTagCapLimit: 101 }),
    withScoring(3, { userOrderTagCapLimit: 1.5 }),
    dropScoringKey(1, 'userOrderTagCapLimit'),
    patchScoring(2, 'userOrderProductPoints', null),
    patchScoring(3, 'clickPoints', 1),
  ])('拒绝异常响应，不用默认值补齐缺失业务：%j', raw => {
    expect(() => parseTagPolicyV3(raw)).toThrow()
  })

  it('请求在出网前验证完整字段、上限可空及版本范围', async () => {
    await expect(updateTagPolicyV3('global' as unknown as 1, { expectedRevision: 1, values: values(), scoringValues: scoring() })).rejects.toThrow()
    await expect(updateTagPolicyV3(1, { expectedRevision: 2147483647, values: values(), scoringValues: scoring() })).rejects.toThrow()
    await expect(updateTagPolicyV3(1, { expectedRevision: 1, values: { ...values(), merchantDecayDays: 0 }, scoringValues: scoring() })).rejects.toThrow()
    await expect(updateTagPolicyV3(1, { expectedRevision: 1, values: values(), scoringValues: { ...scoring(), userOrderTagCapLimit: 0 } })).rejects.toThrow()
    await expect(updateTagPolicyV3(1, { expectedRevision: 1, values: values(), scoringValues: { ...scoring(), userOrderTagCapLimit: 101 } })).rejects.toThrow()
    await expect(updateTagPolicyV3(1, { expectedRevision: 1, values: values(), scoringValues: { merchantOrderItemPoints: 1, userOrderProductPoints: 1, userFavoriteMerchantTagPoints: 1 } } as unknown as { expectedRevision: number; values: TagDecayValues; scoringValues: TagScoringValues })).rejects.toThrow()
    expect(request.put).not.toHaveBeenCalled()
    // 上限为 null 是合法配置（不启用），不得被当成缺字段拦下。
    vi.mocked(request.put).mockResolvedValue(fixture())
    await expect(updateTagPolicyV3(2, { expectedRevision: 1, values: values(), scoringValues: scoring() })).resolves.toEqual(fixture())
  })

  it('API 失败不降级为本地成功', async () => {
    vi.mocked(request.put).mockRejectedValue(new Error('409'))
    await expect(updateTagPolicyV3(1, { expectedRevision: 1, values: values(), scoringValues: scoring() })).rejects.toThrow('409')
  })

  it('计分窗口为可选键：缺席/null/1–365 合法，越界与非整数拒绝', async () => {
    // 缺席（旧文档）与 null（不启用）均合法，不用默认值补齐
    expect(() => parseTagPolicyV3(fixture())).not.toThrow()
    expect(() => parseTagPolicyV3(withValues(1, { merchantScoreWindowDays: null, userScoreWindowDays: null }))).not.toThrow()
    expect(() => parseTagPolicyV3(withValues(1, { merchantScoreWindowDays: 30, userScoreWindowDays: 60 }))).not.toThrow()
    expect(() => parseTagPolicyV3(withValues(1, { merchantScoreWindowDays: 0 }))).toThrow()
    expect(() => parseTagPolicyV3(withValues(1, { merchantScoreWindowDays: 366 }))).toThrow()
    expect(() => parseTagPolicyV3(withValues(1, { userScoreWindowDays: 1.5 }))).toThrow()
    // 请求侧同口径：合法窗口放行，越界在出网前拒绝
    vi.mocked(request.put).mockResolvedValue(fixture())
    await expect(updateTagPolicyV3(1, { expectedRevision: 1, values: { ...values(), merchantScoreWindowDays: 30 }, scoringValues: scoring() })).resolves.toEqual(fixture())
    await expect(updateTagPolicyV3(1, { expectedRevision: 1, values: { ...values(), merchantScoreWindowDays: 366 }, scoringValues: scoring() })).rejects.toThrow()
  })

  it('内容化冷启动画像为可选布尔键：缺席/null/false/true 合法，非布尔拒绝', () => {
    expect(() => parseTagPolicyV3(fixture())).not.toThrow()
    expect(() => parseTagPolicyV3(withValues(1, { merchantContentProfileEnabled: null }))).not.toThrow()
    expect(() => parseTagPolicyV3(withValues(1, { merchantContentProfileEnabled: false }))).not.toThrow()
    expect(() => parseTagPolicyV3(withValues(1, { merchantContentProfileEnabled: true }))).not.toThrow()
    expect(() => parseTagPolicyV3(withValues(1, { merchantContentProfileEnabled: 'true' as unknown as boolean }))).toThrow()
    expect(() => parseTagPolicyV3(withValues(1, { merchantContentProfileEnabled: 1 as unknown as boolean }))).toThrow()
  })
})
