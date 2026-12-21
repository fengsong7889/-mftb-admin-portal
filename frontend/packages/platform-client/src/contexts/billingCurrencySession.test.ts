/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属专有软件组成部分，完整许可见仓库根目录 LICENSE。
 */
import { describe, expect, it, vi } from 'vitest'
import type { BillingMetadata } from '@mftb/contracts/money'
import { BillingMetadataUnavailableError } from '@mftb/contracts/money'
import { BillingCurrencySession, billingPreferenceKey } from './billingCurrencySession'
const metadata: BillingMetadata = {
  defaultTerritoryCode: 'MO', contextVersion: '1', moneyMode: 'legacy_mop',
  currencies: ['MOP', 'CNY', 'USD'].map(currencyCode => ({ currencyCode, nameZh: currencyCode, nameEn: currencyCode, symbol: currencyCode, minorUnit: 2, enabled: true, version: 0 })),
  territories: [['MO', 'CN', 'MOP'], ['CN', 'CN', 'CNY'], ['US', 'US', 'USD']].map(([territoryCode, countryCode, currencyCode]) => ({ territoryCode, countryCode, currencyCode, nameZh: territoryCode, nameEn: territoryCode, nameKey: `billing.territories.${territoryCode}`, enabled: true, version: 0 })),
}
function storage(): Storage {
  const values = new Map<string, string>()
  return { getItem: key => values.get(key) ?? null, setItem: (key, value) => { values.set(key, value) },
    removeItem: key => { values.delete(key) }, clear: () => values.clear(), key: index => [...values.keys()][index] ?? null, get length() { return values.size } }
}
function setup() {
  const local = storage(), tab = storage()
  const fetchMetadata = vi.fn(async () => metadata), confirmDiscard = vi.fn(async () => true)
  const session = new BillingCurrencySession({ fetchMetadata, confirmDiscard, sessionStorage: tab, preferenceStorage: local })
  return { session, local, tab, fetchMetadata, confirmDiscard }
}
function guard() { return { isBusy: vi.fn(() => false), isDirty: vi.fn(() => true), cleanup: vi.fn(async () => {}), discard: vi.fn() } }
function deferred<T>() { let resolve!: (value: T) => void; return { promise: new Promise<T>(r => { resolve = r }), resolve: (value: T) => resolve(value) } }

describe('交易地区单标签页状态机', () => {
  it('未登录不请求；首次升级忽略旧国家偏好并默认 MO', async () => {
    const { session, local, fetchMetadata } = setup()
    local.setItem('selected_country', 'china'); local.setItem('login_country', 'usa')
    await session.setPrincipal(null)
    expect(fetchMetadata).not.toHaveBeenCalled()
    await session.setPrincipal('platform:1')
    expect(session.getSnapshot().currencyMetadata?.currencyCode).toBe('MOP')
    expect(fetchMetadata).toHaveBeenCalledTimes(1)
  })
  it('本标签页优先于主体偏好，主体偏好优先于集团默认', async () => {
    const { session, local, tab } = setup()
    local.setItem(billingPreferenceKey('merchant:1'), 'CN')
    tab.setItem('billing.active.v2:merchant:1', 'US')
    await session.setPrincipal('merchant:1', 'MO')
    expect(session.getSnapshot().activeTerritory?.territoryCode).toBe('US')
    await session.setPrincipal('merchant:2', 'CN')
    expect(session.getSnapshot().currencyMetadata?.currencyCode).toBe('CNY')
  })
  it('取消切换不清草稿、不解锁、不终止旧读取', async () => {
    const { session, confirmDiscard } = setup()
    await session.setPrincipal('platform:1')
    const request = session.captureRequest(), g = guard()
    session.registerGuard(g); confirmDiscard.mockResolvedValue(false)
    expect(await session.switchTerritory('CN')).toBe(false)
    expect(g.cleanup).not.toHaveBeenCalled(); expect(g.discard).not.toHaveBeenCalled()
    expect(request.isCurrent()).toBe(true)
    expect(session.getSnapshot().activeTerritory?.territoryCode).toBe('MO')
  })
  it('解锁失败保留旧地区和草稿，但晚到响应失效', async () => {
    const { session } = setup()
    await session.setPrincipal('platform:1')
    const request = session.captureRequest(), g = guard()
    g.cleanup.mockRejectedValue(new Error('unlock failed')); session.registerGuard(g)
    expect(await session.switchTerritory('CN')).toBe(false)
    expect(g.discard).not.toHaveBeenCalled()
    expect(session.getSnapshot().activeTerritory?.territoryCode).toBe('MO')
    expect(request.isCurrent()).toBe(false); expect(request.signal.aborted).toBe(true)
  })
  it('全部旧锁释放成功才清草稿并提交新地区，旧价格余额失效', async () => {
    const { session } = setup()
    await session.setPrincipal('platform:1')
    const request = session.captureRequest(), g = guard(), unlocked = deferred<void>()
    g.cleanup.mockReturnValue(unlocked.promise); session.registerGuard(g)
    const switching = session.switchTerritory('CN')
    await Promise.resolve()
    expect(session.getSnapshot().activeTerritory?.territoryCode).toBe('MO')
    expect(g.discard).not.toHaveBeenCalled()
    expect(await session.switchTerritory('US')).toBe(false)
    unlocked.resolve(); expect(await switching).toBe(true)
    expect(g.discard).toHaveBeenCalledOnce()
    expect(request.isCurrent()).toBe(false)
    expect(session.captureRequest().expectedCurrencyCode).toBe('CNY')
  })
  it('提交或结果未知时禁止切换和刷新，不创建第二次请求', async () => {
    const { session, fetchMetadata, confirmDiscard } = setup()
    await session.setPrincipal('platform:1')
    const g = guard(); g.isBusy.mockReturnValue(true); session.registerGuard(g)
    expect(await session.switchTerritory('CN')).toBe(false)
    expect(await session.refresh()).toBe(false)
    expect(confirmDiscard).not.toHaveBeenCalled(); expect(fetchMetadata).toHaveBeenCalledOnce()
  })
  it('换主体取消旧请求，旧配置晚到不能覆盖新主体', async () => {
    const { session, fetchMetadata } = setup()
    const old = deferred<BillingMetadata>()
    fetchMetadata.mockReturnValueOnce(old.promise)
    const loading = session.setPrincipal('platform:1')
    await session.setPrincipal('merchant:2', 'CN')
    old.resolve(metadata); await loading
    expect(session.getSnapshot().principalId).toBe('merchant:2')
    expect(session.getSnapshot().activeTerritory?.territoryCode).toBe('CN')
  })
  it('跨标签页改偏好不强制切换当前地区；下次同主体初始化才读取', async () => {
    const { session, local } = setup()
    await session.setPrincipal('platform:1')
    local.setItem(billingPreferenceKey('platform:1'), 'US')
    expect(session.getSnapshot().activeTerritory?.territoryCode).toBe('MO')
  })
  it('旧接口缺失进入独立兼容状态，不生成 metadata/版本或可交易 v2 上下文', async () => {
    const { session, local, fetchMetadata, confirmDiscard } = setup()
    local.setItem(billingPreferenceKey('platform:1'), 'CN')
    fetchMetadata.mockRejectedValueOnce(new BillingMetadataUnavailableError())
    await session.setPrincipal('platform:1')
    expect(session.getSnapshot()).toMatchObject({ status: 'legacy', metadata: null, activeTerritory: null, currencyMetadata: null, contextVersion: null })
    expect(local.getItem(billingPreferenceKey('platform:1'))).toBe('CN')
    expect(() => session.captureRequest()).toThrow('BILLING_CONTEXT_REQUIRED')
    expect(await session.switchTerritory('CN')).toBe(false)
    expect(await session.switchTerritory('US')).toBe(false)
    expect(confirmDiscard).not.toHaveBeenCalled()
    expect(await session.refresh()).toBe(true)
    expect(session.getSnapshot().status).toBe('ready')
  })
  it('兼容页面提交中不允许刷新升级接口或丢失当前交易', async () => {
    const { session, fetchMetadata } = setup()
    fetchMetadata.mockRejectedValueOnce(new BillingMetadataUnavailableError())
    await session.setPrincipal('platform:1')
    const g = guard(); g.isBusy.mockReturnValue(true); session.registerGuard(g)
    expect(await session.refresh()).toBe(false)
    expect(fetchMetadata).toHaveBeenCalledTimes(1)
    expect(session.getSnapshot().status).toBe('legacy')
  })
  it('旧主体晚到的路由缺失不能把新主体的正常配置降级', async () => {
    const { session, fetchMetadata } = setup()
    let reject!: (error: Error) => void
    fetchMetadata.mockReturnValueOnce(new Promise<BillingMetadata>((_, fail) => { reject = fail }))
    const old = session.setPrincipal('platform:1')
    await session.setPrincipal('merchant:2')
    reject(new BillingMetadataUnavailableError()); await old
    expect(session.getSnapshot()).toMatchObject({ principalId: 'merchant:2', status: 'ready' })
  })
  it('未知或停用币种拒绝；配置请求失败不默认伪造 MOP', async () => {
    const { session, fetchMetadata } = setup()
    fetchMetadata.mockRejectedValueOnce(new Error('unavailable'))
    await session.setPrincipal('platform:1')
    expect(session.getSnapshot().status).toBe('error')
    expect(() => session.captureRequest()).toThrow('BILLING_CONTEXT_REQUIRED')
    expect(await session.refresh()).toBe(true)
    expect(await session.switchTerritory('ZZ')).toBe(false)
  })
  it('StrictMode 清理后同主体可重新加载；原响应不会恢复失效状态', async () => {
    const { session, fetchMetadata } = setup()
    await session.setPrincipal('platform:1')
    const request = session.captureRequest()
    session.dispose()
    await session.setPrincipal('platform:1')
    expect(fetchMetadata).toHaveBeenCalledTimes(2)
    expect(request.isCurrent()).toBe(false)
    expect(session.getSnapshot().status).toBe('ready')
  })
})
