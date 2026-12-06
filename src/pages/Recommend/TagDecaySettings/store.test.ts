/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearSessionCaches } from '@/utils/sessionCaches'
import { fetchTagPolicyV2, updateTagPolicyV2, type TagPolicyV2 as TagDecayPolicy } from '@/api/tagDecay'
import { getTagDecayPolicy, loadTagDecayPolicy, resolveTagDecayValues, resolveTagScoringValues, saveTagDecayScope, subscribeTagDecayRefresh } from './store'
import { policyFixture } from './testFixtures'

vi.mock('@/api/tagDecay', async original => ({ ...await original<typeof import('@/api/tagDecay')>(),
  fetchTagPolicyV2: vi.fn(), updateTagPolicyV2: vi.fn(),
}))
vi.mock('@/i18n', () => ({ default: { t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key } }))
const account = 'policy-test'
const subscriptions: Array<() => void> = []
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
  vi.mocked(fetchTagPolicyV2).mockReset().mockResolvedValue(policyFixture())
  vi.mocked(updateTagPolicyV2).mockReset()
})

describe('远端策略状态与继承', () => {
  it('读取合并请求，保存成功前不改变当前版本', async () => {
    await Promise.all([loadTagDecayPolicy(account), loadTagDecayPolicy(account)])
    expect(fetchTagPolicyV2).toHaveBeenCalledTimes(1)
    const remote = deferred<TagDecayPolicy>()
    vi.mocked(updateTagPolicyV2).mockReturnValue(remote.promise)
    const saving = saveTagDecayScope(account, 3, { userDecayDays: 45, userTagIdleClearDays: null }, 1)
    expect(getTagDecayPolicy(account).revision).toBe(1)
    remote.resolve({ ...policyFixture(), revision: 2, channelOverrides: { 3: { userDecayDays: 45, userTagIdleClearDays: null } } })
    await saving
    const policy = getTagDecayPolicy(account)
    expect(policy.revision).toBe(2)
    expect(resolveTagDecayValues(policy, 3).userTagIdleClearDays).toBeNull()
    expect(resolveTagDecayValues(policy, 3).userDecayDays).toBe(45)
    expect(resolveTagDecayValues(policy, 1).userDecayDays).toBe(14)
    expect(resolveTagDecayValues(policy, 2).userDecayDays).toBe(14)
  })

  it('频道覆盖不受默认修改影响，空覆盖恢复继承', () => {
    const policy = { ...policyFixture(), channelOverrides: { 3: { userDecayDays: 45, userTagIdleClearDays: null } } }
    const changed = { ...policy, values: { ...policy.values, userDecayDays: 21, merchantDecayDays: 10 } }
    expect(resolveTagDecayValues(changed, 3)).toMatchObject({ userDecayDays: 45, userTagIdleClearDays: null, merchantDecayDays: 10 })
    expect(resolveTagDecayValues({ ...changed, channelOverrides: {} }, 3)).toEqual(changed.values)
  })

  it('API 保存失败、版本冲突、非法参数均不修改缓存', async () => {
    await loadTagDecayPolicy(account)
    vi.mocked(updateTagPolicyV2).mockRejectedValue(new Error('conflict'))
    await expect(saveTagDecayScope(account, 1, { userDecayDays: 21 }, 1)).rejects.toThrow('conflict')
    expect(getTagDecayPolicy(account)).toEqual(policyFixture())
    await expect(saveTagDecayScope(account, 1, { userDecayDays: 21 }, 0)).rejects.toThrow('規則已更新')
    await expect(saveTagDecayScope(account, 1, { userDecayDays: 0 }, 1)).rejects.toThrow()
    expect(updateTagPolicyV2).toHaveBeenCalledTimes(1)
  })

  it('读取失败时禁止保存，重试成功后才能编辑', async () => {
    vi.mocked(fetchTagPolicyV2).mockRejectedValueOnce(new Error('offline'))
    await loadTagDecayPolicy(account)
    await expect(saveTagDecayScope(account, 1, {}, 1)).rejects.toThrow('請先成功載入')
    expect(updateTagPolicyV2).not.toHaveBeenCalled()
    await loadTagDecayPolicy(account, true)
    expect(getTagDecayPolicy(account).updatedBy).toBe('test-operator')
  })

  it('旧 GET 不覆盖后完成的较新保存', async () => {
    await loadTagDecayPolicy(account)
    const savingResponse = deferred<TagDecayPolicy>()
    vi.mocked(updateTagPolicyV2).mockReturnValue(savingResponse.promise)
    const saving = saveTagDecayScope(account, 1, { userDecayDays: 21 }, 1)
    const oldRead = deferred<TagDecayPolicy>()
    vi.mocked(fetchTagPolicyV2).mockReturnValue(oldRead.promise)
    const loading = loadTagDecayPolicy(account, true)
    savingResponse.resolve({ ...policyFixture(), revision: 2, channelOverrides: { 1: { userDecayDays: 21 } } })
    await saving
    oldRead.resolve(policyFixture())
    await loading
    expect(getTagDecayPolicy(account).revision).toBe(2)
  })

  it('三项加分按频道继承并与原八项在同一次请求中保存', async () => {
    await loadTagDecayPolicy(account)
    const next = { ...policyFixture(), revision: 2, channelScoringOverrides: { 3: { userFavoriteMerchantTagPoints: 5 } } }
    vi.mocked(updateTagPolicyV2).mockResolvedValue(next)
    await saveTagDecayScope(account, 3, {}, 1, { userFavoriteMerchantTagPoints: 5 })
    expect(updateTagPolicyV2).toHaveBeenCalledWith(3, { expectedRevision: 1, values: {}, scoringValues: { userFavoriteMerchantTagPoints: 5 } })
    expect(resolveTagScoringValues(getTagDecayPolicy(account), 3).userFavoriteMerchantTagPoints).toBe(5)
    expect(resolveTagScoringValues(getTagDecayPolicy(account), 1).userFavoriteMerchantTagPoints).toBe(1)
    await expect(saveTagDecayScope(account, 3, {}, 2, { userFavoriteMerchantTagPoints: 0 })).rejects.toThrow()
    expect(updateTagPolicyV2).toHaveBeenCalledTimes(1)
  })

  it('后台读取失败保留快照但阻止保存，成功检查后恢复', async () => {
    await loadTagDecayPolicy(account)
    vi.mocked(fetchTagPolicyV2).mockRejectedValueOnce(new Error('offline'))
    await loadTagDecayPolicy(account, true)
    expect(getTagDecayPolicy(account)).toEqual(policyFixture())
    await expect(saveTagDecayScope(account, 1, {}, 1, {})).rejects.toThrow('請先成功載入')
    expect(updateTagPolicyV2).not.toHaveBeenCalled()
    await loadTagDecayPolicy(account, true)
    vi.mocked(updateTagPolicyV2).mockResolvedValue(policyFixture())
    await expect(saveTagDecayScope(account, 1, {}, 1, {})).resolves.toEqual(policyFixture())
  })

  it('多引用面共用自动监听，60秒新鲜期与隐藏页保护生效且无轮询', async () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-06T00:00:00Z'))
    const visible = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true)
    await loadTagDecayPolicy(account)
    watchRefresh(); watchRefresh()
    window.dispatchEvent(new Event('focus')); await flushRequests()
    expect(fetchTagPolicyV2).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(61000)
    expect(fetchTagPolicyV2).toHaveBeenCalledTimes(1)
    visible.mockReturnValue('hidden')
    window.dispatchEvent(new Event('focus')); await flushRequests()
    expect(fetchTagPolicyV2).toHaveBeenCalledTimes(1)
    visible.mockReturnValue('visible')
    document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event('focus')); await flushRequests()
    expect(fetchTagPolicyV2).toHaveBeenCalledTimes(2)
    expect(updateTagPolicyV2).not.toHaveBeenCalled()
  })

  it('串行焦点失败风暴被10秒尝试节流拦住，手动与网络恢复仍能重试', async () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-06T00:00:00Z'))
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true)
    await loadTagDecayPolicy(account); watchRefresh()
    vi.advanceTimersByTime(61000)
    vi.mocked(fetchTagPolicyV2).mockRejectedValue(new Error('unavailable'))
    window.dispatchEvent(new Event('focus')); await flushRequests()
    // 每个请求完成后再发下一次事件，不能让在途去重掩盖缺失的时间节流。
    for (let i = 0; i < 10; i++) {
      vi.advanceTimersByTime(100)
      window.dispatchEvent(new Event('focus')); await flushRequests()
    }
    expect(fetchTagPolicyV2).toHaveBeenCalledTimes(2)
    await loadTagDecayPolicy(account, true)
    expect(fetchTagPolicyV2).toHaveBeenCalledTimes(3)
    window.dispatchEvent(new Event('online')); await flushRequests()
    expect(fetchTagPolicyV2).toHaveBeenCalledTimes(4)
    vi.advanceTimersByTime(10000)
    window.dispatchEvent(new Event('focus')); await flushRequests()
    expect(fetchTagPolicyV2).toHaveBeenCalledTimes(5)
    expect(getTagDecayPolicy(account)).toEqual(policyFixture())
  })

  it('卸载与退出会话后自动事件不读取旧账号', async () => {
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true)
    await loadTagDecayPolicy(account); watchRefresh()
    clearSessionCaches()
    window.dispatchEvent(new Event('online')); await flushRequests()
    expect(fetchTagPolicyV2).toHaveBeenCalledTimes(1)
    subscriptions.splice(0).forEach(cleanup => cleanup())
    window.dispatchEvent(new Event('online')); await flushRequests()
    expect(fetchTagPolicyV2).toHaveBeenCalledTimes(1)
  })

  it('会话清理后旧读写响应不能恢复旧账号缓存', async () => {
    const reading = deferred<TagDecayPolicy>()
    vi.mocked(fetchTagPolicyV2).mockReturnValue(reading.promise)
    const pending = loadTagDecayPolicy(account)
    clearSessionCaches()
    reading.resolve(policyFixture())
    await pending
    expect(getTagDecayPolicy(account).updatedAt).toBe('')
    vi.mocked(fetchTagPolicyV2).mockResolvedValue(policyFixture())
    await loadTagDecayPolicy(account)
    const savingResponse = deferred<TagDecayPolicy>()
    vi.mocked(updateTagPolicyV2).mockReturnValue(savingResponse.promise)
    const saving = saveTagDecayScope(account, 1, {}, 1)
    clearSessionCaches()
    savingResponse.resolve({ ...policyFixture(), revision: 2 })
    await expect(saving).rejects.toThrow('登入狀態已改變')
    expect(getTagDecayPolicy(account).updatedAt).toBe('')
  })
})
