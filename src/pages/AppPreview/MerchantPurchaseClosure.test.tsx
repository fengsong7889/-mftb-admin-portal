/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createInstance } from 'i18next'
import { I18nextProvider } from 'react-i18next'
import { AlgorithmType } from '@mftb/contracts/recommendConstants'
import zhTW from '@/i18n/locales/zh-TW.json'
import zhCN from '@/i18n/locales/zh-CN.json'
import en from '@/i18n/locales/en.json'
import { MerchantAdResult } from './AdExampleBanner'
import { SuccessStep } from './MerchantPurchase'
import MerchantAdRecommendations from './MerchantAdRecommendations'
import { merchantAdCatalogScope, MERCHANT_PURCHASE_KEYS, MERCHANT_PURCHASE_TEXT, type MerchantAdCatalogSnapshot } from './adCatalog'
import { showMerchantPurchaseSuccess, useMobileNav, type MerchantPurchaseResult, type MerchantScreen } from './nav'
import { useMerchantPurchaseText } from './useMerchantPurchaseText'

const state = vi.hoisted(() => ({
  clearCart: vi.fn(), setInventory: vi.fn(),
  store: { storeCode: 'S1', storeName: '門店甲', brand: 'flashBee' },
  brand: 'shanfeng', channel: 1, target: 'store', algo: { id: 11 },
  catalog: null as MerchantAdCatalogSnapshot | null,
}))
vi.mock('./merchantContext', () => ({ useMerchant: () => ({
  brand: state.brand, store: state.store, channel: state.channel, adTarget: state.target,
  algo: state.algo, clearCart: state.clearCart, setInventory: state.setInventory, adCatalog: state.catalog,
}) }))
vi.mock('./MerchantStorePicker', () => ({ readCurrentStore: () => state.store }))
vi.mock('./adDisplay', () => ({ useAdDisplay: () => null }))
vi.mock('../_shared/ad-promotion/adDisplayAssets', () => ({ useAdDisplayImageUrl: () => undefined }))

const types = [AlgorithmType.INVINCIBLE_STAR, AlgorithmType.HOT_REVIVE_AD, AlgorithmType.NEW_STORE_AD,
  AlgorithmType.TIME_SLOT_AD, AlgorithmType.TRAFFIC_AD, AlgorithmType.POPULAR_MERCHANT_KA, AlgorithmType.GOLDEN_SIGNBOARD]
const i18n = createInstance()
void i18n.init({ lng: 'zh-TW', fallbackLng: 'en', initAsync: false, interpolation: { escapeValue: false },
  resources: { 'zh-TW': { translation: zhTW }, 'zh-CN': { translation: zhCN }, en: { translation: en } } })
const wrapper = ({ children }: { children: React.ReactNode }) => <I18nextProvider i18n={i18n}>{children}</I18nextProvider>
const scope = () => merchantAdCatalogScope(state.store.storeCode, state.brand, state.channel as 1 | 2, state.target as 'store' | 'product')
const resultFor = (type: number): MerchantPurchaseResult => ({
  order: { orderNo: 'ORDER-1', algoType: type, adName: '成交廣告', algoName: '成交算法', storeName: '成交門店',
    pricingNo: 'DJ12345678', algoCode: 'SF87654321', actualAmount: 12.34, giftDays: 2, giftAmount: 3.21 },
  returnTo: type === AlgorithmType.INVINCIBLE_STAR ? { key: 'cells' }
    : { key: 'buy', algoType: type, algoId: 11, algoName: '原方案', channel: 2 },
  storeName: '試算門店', planName: '試算方案', catalogScope: scope(),
})
const makeNav = () => ({ current: { key: 'home' } as MerchantScreen, stack: [{ key: 'home' } as MerchantScreen], canGoBack: false,
  push: vi.fn(), back: vi.fn(), reset: vi.fn(), replace: vi.fn(), replaceAll: vi.fn() })
const catalogFor = (itemTypes = types): MerchantAdCatalogSnapshot => ({
  scope: scope(), storeCode: state.store.storeCode, brand: state.brand, channel: state.channel as 1 | 2,
  target: state.target as 'store' | 'product', items: itemTypes.map(type => ({ type, algorithms: [{ id: 11, algoType: type, algoName: '真實方案', algoCode: `AC${type}` }] })),
})

beforeEach(async () => {
  vi.clearAllMocks()
  state.store = { storeCode: 'S1', storeName: '門店甲', brand: 'flashBee' }
  state.brand = 'shanfeng'; state.channel = 1; state.target = 'store'; state.algo = { id: 11 }; state.catalog = null
  await i18n.changeLanguage('zh-TW')
})

describe('七类广告统一购买闭环', () => {
  it.each(types)('类型 %s 只展示成交真值并保留两个统一操作', type => {
    const onView = vi.fn(); const onContinue = vi.fn()
    const { container } = render(<MerchantAdResult result={resultFor(type)} orderNo="旧订单" amount={999}
      onView={onView} onContinue={onContinue} />, { wrapper })
    expect(screen.getByRole('status')).toHaveTextContent('購買成功')
    expect(container.querySelectorAll('button')).toHaveLength(2)
    expect(container).toHaveTextContent('ORDER-1')
    expect(container).toHaveTextContent('成交門店')
    expect(container).not.toHaveTextContent('試算方案')
    expect(container).not.toHaveTextContent('999')
    expect(container).not.toHaveTextContent('有效期')
    expect(container).not.toHaveTextContent('業務頻道')
    if (type === AlgorithmType.NEW_STORE_AD) {
      expect(container).toHaveTextContent('成交算法'); expect(container).toHaveTextContent('SF4321')
      expect(container).toHaveTextContent('2 天'); expect(container).not.toHaveTextContent('MOP')
      expect(container).not.toHaveTextContent('實付')
    } else {
      expect(container).toHaveTextContent('成交廣告'); expect(container).toHaveTextContent('DJ5678')
      expect(container).toHaveTextContent('MOP 12.34')
      if (type === AlgorithmType.TIME_SLOT_AD) expect(container).toHaveTextContent('2 個日期時段')
      else if (type === AlgorithmType.HOT_REVIVE_AD) expect(container).toHaveTextContent('2 天')
      else { expect(container).not.toHaveTextContent('2 天'); expect(container).toHaveTextContent('MOP 3.21') }
    }
    fireEvent.click(screen.getByRole('button', { name: '查看訂單' })); expect(onView).toHaveBeenCalledOnce()
    fireEvent.click(screen.getByRole('button', { name: '繼續購買' })); expect(onContinue).toHaveBeenCalledOnce()
  })

  it.each(types)('类型 %s 缺失成交金额或抵扣数量不伪造零、不回退试算', type => {
    const result = resultFor(type)
    result.order = { orderNo: 'ORDER-1', algoType: type }
    const { container } = render(<MerchantAdResult result={result} orderNo="ORDER-1" amount={999}
      onView={vi.fn()} onContinue={vi.fn()} />, { wrapper })
    expect(container.querySelector('.ap-sheet-total')).toHaveTextContent('--')
    expect(container).not.toHaveTextContent('999'); expect(container).not.toHaveTextContent('MOP 0.00')
    expect(container).not.toHaveTextContent('0 天')
  })

  it.each(types)('类型 %s 继续同类型购买，只清理本次输入并保留门店及方案上下文', type => {
    const nav = makeNav(); const result = resultFor(type)
    render(<SuccessStep nav={nav} orderNo="ORDER-1" result={result} />, { wrapper })
    fireEvent.click(screen.getByRole('button', { name: '查看訂單' }))
    expect(nav.push).toHaveBeenCalledWith({ key: 'orderDetail', orderNo: 'ORDER-1' })
    fireEvent.click(screen.getByRole('button', { name: '繼續購買' }))
    expect(nav.replaceAll).toHaveBeenCalledWith([{ key: 'home' }, result.returnTo])
    expect(state.clearCart).toHaveBeenCalledTimes(type === AlgorithmType.INVINCIBLE_STAR ? 1 : 0)
    expect(state.setInventory).toHaveBeenCalledTimes(type === AlgorithmType.INVINCIBLE_STAR ? 1 : 0)
    expect(state.store.storeCode).toBe('S1'); expect(state.algo.id).toBe(11)
  })

  it.each(types)('类型 %s 成功导航移除旧确认节点，详情返回只到成功页', type => {
    const go = vi.spyOn(history, 'go').mockImplementation(() => {})
    const back = vi.spyOn(history, 'back').mockImplementation(() => {})
    const { result: nav } = renderHook(() => useMobileNav<MerchantScreen>({ key: 'home' }))
    act(() => { nav.current.push({ key: 'cells' }); nav.current.push({ key: 'cart' }) })
    act(() => showMerchantPurchaseSuccess(nav.current, resultFor(type)))
    expect(nav.current.stack.map(screen => screen.key)).toEqual(['home', 'success'])
    // 消化旧历史回退，然后测试详情层的返回不会恢复旧购物车。
    act(() => window.dispatchEvent(new PopStateEvent('popstate', { state: { navDepth: 1 } })))
    act(() => nav.current.push({ key: 'orderDetail', orderNo: 'ORDER-1' }))
    act(() => nav.current.back())
    expect(nav.current.current.key).toBe('success')
    expect(nav.current.stack.map(screen => screen.key)).toEqual(['home', 'success'])
    go.mockRestore(); back.mockRestore()
  })

  it.each(['zh-TW', 'zh-CN', 'en'])('%s 所有闭环键有真实译文且随语言切换更新', async language => {
    await i18n.changeLanguage(language)
    const { result } = renderHook(useMerchantPurchaseText, { wrapper })
    for (const key of Object.keys(MERCHANT_PURCHASE_KEYS) as (keyof typeof MERCHANT_PURCHASE_TEXT)[]) {
      expect(i18n.exists(MERCHANT_PURCHASE_KEYS[key], { lng: language, fallbackLng: false })).toBe(true)
      expect(result.current[key]).toBe(i18n.t(MERCHANT_PURCHASE_KEYS[key]))
    }
    const { container } = render(<MerchantAdResult result={resultFor(AlgorithmType.TIME_SLOT_AD)} orderNo="ORDER-1"
      onView={vi.fn()} onContinue={vi.fn()} />, { wrapper })
    expect(container).toHaveTextContent(i18n.t('merchantApp.purchaseAdName'))
    expect(container).toHaveTextContent(i18n.t('merchantApp.timeSlotCells', { count: 2 }))
    if (language === 'en') expect(container).not.toHaveTextContent('贈送抵扣')
  })
})

describe('成功页其他推广方式的会话隔离', () => {
  it('排除刚购类型、去重并最多显示四类真实入口', () => {
    state.catalog = catalogFor([types[1], types[1], ...types])
    const nav = makeNav()
    const { container } = render(<MerchantAdRecommendations nav={nav} currentType={types[0]} catalogScope={scope()} />, { wrapper })
    expect(container.querySelectorAll('.ap-adcard--compact')).toHaveLength(4)
    expect(screen.getAllByRole('button', { name: '選購' })).toHaveLength(4)
    fireEvent.click(screen.getAllByRole('button', { name: '選購' })[0])
    expect(nav.push).toHaveBeenCalledWith(expect.objectContaining({ key: 'buy', algoType: types[1], algoId: 11 }))
  })

  it.each(['缺目录', '无候选', '无算法ID', '错快照', '换门店', '换品牌', '换入口', '换团购对象', '门店品牌不匹配'])('%s 时隐藏推荐，不落盘', scenario => {
    state.catalog = catalogFor(); const savedScope = scope()
    if (scenario === '缺目录') state.catalog = null
    if (scenario === '无候选') state.catalog = catalogFor([])
    if (scenario === '无算法ID') state.catalog!.items = [{ type: types[0], algorithms: [] }]
    if (scenario === '错快照') state.catalog!.scope = 'old'
    if (scenario === '换门店') state.store = { ...state.store, storeCode: 'S2' }
    if (scenario === '换品牌') state.brand = 'mfood'
    if (scenario === '换入口') state.channel = 2
    if (scenario === '换团购对象') { state.channel = 2; state.target = 'product' }
    if (scenario === '门店品牌不匹配') state.store = { ...state.store, brand: 'other' }
    const saved = vi.mocked(localStorage.setItem).mock.calls.length
    const { container } = render(<MerchantAdRecommendations nav={makeNav()} catalogScope={savedScope} />, { wrapper })
    expect(container).toBeEmptyDOMElement()
    expect(localStorage.setItem).toHaveBeenCalledTimes(saved)
  })

  it('团购商品目录仅在同一对象显示，星星卡只导航选购不直接下单', () => {
    state.channel = 2; state.target = 'product'; state.catalog = catalogFor()
    const nav = makeNav()
    const savedScope = scope()
    const view = render(<MerchantAdRecommendations nav={nav} currentType={AlgorithmType.TRAFFIC_AD} catalogScope={savedScope} />, { wrapper })
    // 團購入口的商品推廣只剩星星（投流是本筆類型必須排除，人氣商家是門店型不隨商品推廣出售，2026-12-26 用戶定版）。
    expect(view.container.querySelectorAll('.ap-adcard--compact')).toHaveLength(1)
    fireEvent.click(screen.getAllByRole('button', { name: '選購' })[0])
    expect(nav.push).toHaveBeenCalledWith({ key: 'algo' })
    state.target = 'store'
    view.rerender(<MerchantAdRecommendations nav={nav} currentType={AlgorithmType.TRAFFIC_AD} catalogScope={savedScope} />)
    expect(view.container).toBeEmptyDOMElement()
  })
})
