/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearSessionCaches } from '@/utils/sessionCaches'
import { fetchTagPolicyV3, updateTagPolicyV3, type TagDecayValues, type TagPolicyV3, type TagScoringValues } from '@/api/tagDecay'
import { TAG_DECAY_SYSTEM_DEFAULTS, TAG_SCORING_SYSTEM_DEFAULTS, getTagDecayPolicy, loadTagDecayPolicy, resolveTagDecayValues, resolveTagScoringValues, saveTagDecayScope, subscribeTagDecayRefresh } from './store'
import { policyFixture } from './testFixtures'

vi.mock('@/api/tagDecay', async original => ({ ...await original<typeof import('@/api/tagDecay')>(),
  fetchTagPolicyV3: vi.fn(), updateTagPolicyV3: vi.fn(),
}))
vi.mock('@/i18n', () => ({ default: { t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key } }))
const account = 'policy-test'
const subscriptions: Array<() => void> = []
/** v3 每个业务各存一套完整参数：测试载荷一律从系统默认值起步，缺键必须被拒。 */
const decay = (overrides: Partial<TagDecayValues> = {}): TagDecayValues => ({ ...TAG_DECAY_SYSTEM_DEFAULTS, ...overrides })
const scoring = (overrides: Partial<TagScoringValues> = {}): TagScoringValues => ({ ...TAG_SCORING_SYSTEM_DEFAULTS, ...overrides })
const withChannelValues = (revision: number, channel: 1 | 2 | 3, values: TagDecayValues): TagPolicyV3 => {
  const base = policyFixture()
  return { ...base, revision, channelValues: { ...base.channelValues, [channel]: values } }
}
const withChannelScoring = (revision: number, channel: 1 | 2 | 3, values: TagScoringValues): TagPolicyV3 => {
  const base = policyFixture()
  return { ...base, revision, channelScoring: { ...base.channelScoring, [channel]: values } }
}
afterEach(() => { subscriptions.splice(0).forEach(cleanup => cleanup()); vi.useRealTimers(); vi.restoreAllMocks() })
async function flushRequests() { for (let i = 0; i < 6; i++) await Promise.resolve() }
function watchRefresh() { subscriptions.push(subscribeTagDecayRefresh(account)) }
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(done => { resolve = done })
  return { promise, resolve }
}
beforeEach(() => {
  clearSessionCaches()
  vi.mocked(fetchTagPolicyV3).mockReset().mockResolvedValue(policyFixture())
  vi.mocked(updateTagPolicyV3).mockReset()
})

describe('远端策略状态与业务隔离', () => {
  it('读取合并请求，保存成功前不改变当前版本', async () => {
    await Promise.all([loadTagDecayPolicy(account), loadTagDecayPolicy(account)])
    expect(fetchTagPolicyV3).toHaveBeenCalledTimes(1)
    const remote = deferred<TagPolicyV3>()
    vi.mocked(updateTagPolicyV3).mockReturnValue(remote.promise)
    const saving = saveTagDecayScope(account, 3, decay({ userDecayDays: 45, userTagIdleClearDays: null }), 1, scoring())
    expect(getTagDecayPolicy(account).revision).toBe(1)
    remote.resolve(withChannelValues(2, 3, decay({ userDecayDays: 45, userTagIdleClearDays: null })))
    await saving
    const policy = getTagDecayPolicy(account)
    expect(policy.revision).toBe(2)
    expect(resolveTagDecayValues(policy, 3).userTagIdleClearDays).toBeNull()
    expect(resolveTagDecayValues(policy, 3).userDecayDays).toBe(45)
    expect(resolveTagDecayValues(policy, 1).userDecayDays).toBe(14)
    expect(resolveTagDecayValues(policy, 2).userDecayDays).toBe(14)
  })

  it('v3 没有继承层：改一个业务不传递到其它业务', () => {
    const policy = withChannelValues(1, 3, decay({ userDecayDays: 45, userTagIdleClearDays: null, merchantDecayDays: 10 }))
    expect(resolveTagDecayValues(policy, 3)).toMatchObject({ userDecayDays: 45, userTagIdleClearDays: null, merchantDecayDays: 10 })
    expect(resolveTagDecayValues(policy, 1)).toEqual(TAG_DECAY_SYSTEM_DEFAULTS)
    expect(resolveTagDecayValues(policy, 2)).toEqual(TAG_DECAY_SYSTEM_DEFAULTS)
  })

  it('API 保存失败、版本冲突、缺键与越界一律拒绝且不修改缓存', async () => {
    await loadTagDecayPolicy(account)
    vi.mocked(updateTagPolicyV3).mockRejectedValue(new Error('conflict'))
    await expect(saveTagDecayScope(account, 1, decay({ userDecayDays: 21 }), 1, scoring())).rejects.toThrow('conflict')
    expect(getTagDecayPolicy(account)).toEqual(policyFixture())
    await expect(saveTagDecayScope(account, 1, decay({ userDecayDays: 21 }), 0, scoring())).rejects.toThrow('規則已更新')
    await expect(saveTagDecayScope(account, 1, decay({ userDecayDays: 0 }), 1, scoring())).rejects.toThrow()
    await expect(saveTagDecayScope(account, 1, decay(), 1, scoring({ userOrderTagCapLimit: 0 }))).rejects.toThrow()
    await expect(saveTagDecayScope(account, 1, { ...decay(), merchantDecayDays: undefined } as unknown as TagDecayValues, 1, scoring())).rejects.toThrow()
    await expect(saveTagDecayScope(account, 1, decay(), 1, { ...scoring(), userOrderTagCapLimit: undefined } as unknown as TagScoringValues)).rejects.toThrow()
    expect(updateTagPolicyV3).toHaveBeenCalledTimes(1)
  })

  it('读取失败时禁止保存，重试成功后才能编辑', async () => {
    vi.mocked(fetchTagPolicyV3).mockRejectedValueOnce(new Error('offline'))
    await loadTagDecayPolicy(account)
    await expect(saveTagDecayScope(account, 1, decay(), 1, scoring())).rejects.toThrow('請先成功載入')
    expect(updateTagPolicyV3).not.toHaveBeenCalled()
    await loadTagDecayPolicy(account, true)
    expect(getTagDecayPolicy(account).updatedBy).toBe('test-operator')
  })

  it('旧 GET 不覆盖后完成的较新保存', async () => {
    await loadTagDecayPolicy(account)
    const savingResponse = deferred<TagPolicyV3>()
    vi.mocked(updateTagPolicyV3).mockReturnValue(savingResponse.promise)
    const saving = saveTagDecayScope(account, 1, decay({ userDecayDays: 21 }), 1, scoring())
    const oldRead = deferred<TagPolicyV3>()
    vi.mocked(fetchTagPolicyV3).mockReturnValue(oldRead.promise)
    const loading = loadTagDecayPolicy(account, true)
    savingResponse.resolve(withChannelValues(2, 1, decay({ userDecayDays: 21 })))
    await saving
    oldRead.resolve(policyFixture())
    await loading
    expect(getTagDecayPolicy(account).revision).toBe(2)
  })

  it('四项加分含上限与八项衰变在同一次请求中保存', async () => {
    await loadTagDecayPolicy(account)
    const payload = scoring({ userFavoriteMerchantTagPoints: 5, userOrderTagCapLimit: 3 })
    vi.mocked(updateTagPolicyV3).mockResolvedValue(withChannelScoring(2, 3, payload))
    await saveTagDecayScope(account, 3, decay(), 1, payload)
    expect(updateTagPolicyV3).toHaveBeenCalledWith(3, { expectedRevision: 1, values: decay(), scoringValues: payload })
    expect(resolveTagScoringValues(getTagDecayPolicy(account), 3)).toMatchObject({ userFavoriteMerchantTagPoints: 5, userOrderTagCapLimit: 3 })
    expect(resolveTagScoringValues(getTagDecayPolicy(account), 1).userOrderTagCapLimit).toBeNull()
    await expect(saveTagDecayScope(account, 3, decay(), 2, scoring({ userOrderProductPoints: 0 }))).rejects.toThrow()
    expect(updateTagPolicyV3).toHaveBeenCalledTimes(1)
  })

  it('后台读取失败保留快照但阻止保存，成功检查后恢复', async () => {
    await loadTagDecayPolicy(account)
    vi.mocked(fetchTagPolicyV3).mockRejectedValueOnce(new Error('offline'))
    await loadTagDecayPolicy(account, true)
    expect(getTagDecayPolicy(account)).toEqual(policyFixture())
    await expect(saveTagDecayScope(account, 1, decay(), 1, scoring())).rejects.toThrow('請先成功載入')
    expect(updateTagPolicyV3).not.toHaveBeenCalled()
    await loadTagDecayPolicy(account, true)
    vi.mocked(updateTagPolicyV3).mockResolvedValue(policyFixture())
    await expect(saveTagDecayScope(account, 1, decay(), 1, scoring())).resolves.toEqual(policyFixture())
  })

  it('多引用面共用自动监听，60秒新鲜期与隐藏页保护生效且无轮询', async () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-06T00:00:00Z'))
    const visible = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true)
    await loadTagDecayPolicy(account)
    watchRefresh(); watchRefresh()
    window.dispatchEvent(new Event('focus')); await flushRequests()
    expect(fetchTagPolicyV3).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(61000)
    expect(fetchTagPolicyV3).toHaveBeenCalledTimes(1)
    visible.mockReturnValue('hidden')
    window.dispatchEvent(new Event('focus')); await flushRequests()
    expect(fetchTagPolicyV3).toHaveBeenCalledTimes(1)
    visible.mockReturnValue('visible')
    document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event('focus')); await flushRequests()
    expect(fetchTagPolicyV3).toHaveBeenCalledTimes(2)
    expect(updateTagPolicyV3).not.toHaveBeenCalled()
  })

  it('串行焦点失败风暴被10秒尝试节流拦住，手动与网络恢复仍能重试', async () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-06T00:00:00Z'))
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true)
    await loadTagDecayPolicy(account); watchRefresh()
    vi.advanceTimersByTime(61000)
    vi.mocked(fetchTagPolicyV3).mockRejectedValue(new Error('unavailable'))
    window.dispatchEvent(new Event('focus')); await flushRequests()
    // 每个请求完成后再发下一次事件，不能让在途去重掩盖缺失的时间节流。
    for (let i = 0; i < 10; i++) {
      vi.advanceTimersByTime(100)
      window.dispatchEvent(new Event('focus')); await flushRequests()
    }
    expect(fetchTagPolicyV3).toHaveBeenCalledTimes(2)
    await loadTagDecayPolicy(account, true)
    expect(fetchTagPolicyV3).toHaveBeenCalledTimes(3)
    window.dispatchEvent(new Event('online')); await flushRequests()
    expect(fetchTagPolicyV3).toHaveBeenCalledTimes(4)
    vi.advanceTimersByTime(10000)
    window.dispatchEvent(new Event('focus')); await flushRequests()
    expect(fetchTagPolicyV3).toHaveBeenCalledTimes(5)
    expect(getTagDecayPolicy(account)).toEqual(policyFixture())
  })

  it('卸载与退出会话后自动事件不读取旧账号', async () => {
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true)
    await loadTagDecayPolicy(account); watchRefresh()
    clearSessionCaches()
    window.dispatchEvent(new Event('online')); await flushRequests()
    expect(fetchTagPolicyV3).toHaveBeenCalledTimes(1)
    subscriptions.splice(0).forEach(cleanup => cleanup())
    window.dispatchEvent(new Event('online')); await flushRequests()
    expect(fetchTagPolicyV3).toHaveBeenCalledTimes(1)
  })

  it('会话清理后旧读写响应不能恢复旧账号缓存', async () => {
    const reading = deferred<TagPolicyV3>()
    vi.mocked(fetchTagPolicyV3).mockReturnValue(reading.promise)
    const pending = loadTagDecayPolicy(account)
    clearSessionCaches()
    reading.resolve(policyFixture())
    await pending
    expect(getTagDecayPolicy(account).updatedAt).toBe('')
    vi.mocked(fetchTagPolicyV3).mockResolvedValue(policyFixture())
    await loadTagDecayPolicy(account)
    const savingResponse = deferred<TagPolicyV3>()
    vi.mocked(updateTagPolicyV3).mockReturnValue(savingResponse.promise)
    const saving = saveTagDecayScope(account, 1, decay(), 1, scoring())
    clearSessionCaches()
    savingResponse.resolve({ ...policyFixture(), revision: 2 })
    await expect(saving).rejects.toThrow('登入狀態已改變')
    expect(getTagDecayPolicy(account).updatedAt).toBe('')
  })
})
