/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { clearSessionCaches } from '@/utils/sessionCaches'
import { fetchTagDecayPolicy, updateTagDecayPolicy, type TagDecayPolicy } from '@/api/tagDecay'
import { getTagDecayPolicy, loadTagDecayPolicy, resolveTagDecayValues, saveTagDecayScope } from './store'
import { policyFixture } from './testFixtures'

vi.mock('@/api/tagDecay', async original => ({ ...await original<typeof import('@/api/tagDecay')>(),
  fetchTagDecayPolicy: vi.fn(), updateTagDecayPolicy: vi.fn(),
}))
vi.mock('@/i18n', () => ({ default: { t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key } }))
const account = 'policy-test'
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(done => { resolve = done })
  return { promise, resolve }
}
beforeEach(() => {
  clearSessionCaches()
  vi.mocked(fetchTagDecayPolicy).mockReset().mockResolvedValue(policyFixture())
  vi.mocked(updateTagDecayPolicy).mockReset()
})

describe('远端策略状态与继承', () => {
  it('读取合并请求，保存成功前不改变当前版本', async () => {
    await Promise.all([loadTagDecayPolicy(account), loadTagDecayPolicy(account)])
    expect(fetchTagDecayPolicy).toHaveBeenCalledTimes(1)
    const remote = deferred<TagDecayPolicy>()
    vi.mocked(updateTagDecayPolicy).mockReturnValue(remote.promise)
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
    vi.mocked(updateTagDecayPolicy).mockRejectedValue(new Error('conflict'))
    await expect(saveTagDecayScope(account, 1, { userDecayDays: 21 }, 1)).rejects.toThrow('conflict')
    expect(getTagDecayPolicy(account)).toEqual(policyFixture())
    await expect(saveTagDecayScope(account, 1, { userDecayDays: 21 }, 0)).rejects.toThrow('規則已更新')
    await expect(saveTagDecayScope(account, 1, { userDecayDays: 0 }, 1)).rejects.toThrow()
    expect(updateTagDecayPolicy).toHaveBeenCalledTimes(1)
  })

  it('读取失败时禁止保存，重试成功后才能编辑', async () => {
    vi.mocked(fetchTagDecayPolicy).mockRejectedValueOnce(new Error('offline'))
    await loadTagDecayPolicy(account)
    await expect(saveTagDecayScope(account, 1, {}, 1)).rejects.toThrow('請先成功載入')
    expect(updateTagDecayPolicy).not.toHaveBeenCalled()
    await loadTagDecayPolicy(account, true)
    expect(getTagDecayPolicy(account).updatedBy).toBe('test-operator')
  })

  it('旧 GET 不覆盖后完成的较新保存', async () => {
    await loadTagDecayPolicy(account)
    const savingResponse = deferred<TagDecayPolicy>()
    vi.mocked(updateTagDecayPolicy).mockReturnValue(savingResponse.promise)
    const saving = saveTagDecayScope(account, 1, { userDecayDays: 21 }, 1)
    const oldRead = deferred<TagDecayPolicy>()
    vi.mocked(fetchTagDecayPolicy).mockReturnValue(oldRead.promise)
    const loading = loadTagDecayPolicy(account, true)
    savingResponse.resolve({ ...policyFixture(), revision: 2, channelOverrides: { 1: { userDecayDays: 21 } } })
    await saving
    oldRead.resolve(policyFixture())
    await loading
    expect(getTagDecayPolicy(account).revision).toBe(2)
  })

  it('会话清理后旧读写响应不能恢复旧账号缓存', async () => {
    const reading = deferred<TagDecayPolicy>()
    vi.mocked(fetchTagDecayPolicy).mockReturnValue(reading.promise)
    const pending = loadTagDecayPolicy(account)
    clearSessionCaches()
    reading.resolve(policyFixture())
    await pending
    expect(getTagDecayPolicy(account).updatedAt).toBe('')
    vi.mocked(fetchTagDecayPolicy).mockResolvedValue(policyFixture())
    await loadTagDecayPolicy(account)
    const savingResponse = deferred<TagDecayPolicy>()
    vi.mocked(updateTagDecayPolicy).mockReturnValue(savingResponse.promise)
    const saving = saveTagDecayScope(account, 1, {}, 1)
    clearSessionCaches()
    savingResponse.resolve({ ...policyFixture(), revision: 2 })
    await expect(saving).rejects.toThrow('登入狀態已改變')
    expect(getTagDecayPolicy(account).updatedAt).toBe('')
  })
})
