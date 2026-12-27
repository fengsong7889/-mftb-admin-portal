/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分，完整许可见根目录 LICENSE。
 */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createInstance } from 'i18next'
import { I18nextProvider } from 'react-i18next'
import { AlgorithmType, RecommendChannel } from '@mftb/contracts/recommendConstants'
import zhTW from '@/i18n/locales/zh-TW.json'
import zhCN from '@/i18n/locales/zh-CN.json'
import en from '@/i18n/locales/en.json'
import type { AdNewStoreInventoryVO } from '@/api/adPromotion'
import type { MobileNavApi, MerchantScreen } from './nav'
import MerchantNewStoreBuy from './MerchantNewStoreBuy'

const api = vi.hoisted(() => ({
  inventory: vi.fn(), order: vi.fn(), context: vi.fn(), groupCode: 'G1', noStore: false,
}))
vi.mock('@/api/adPromotion', () => ({
  fetchAdNewStoreInventory: api.inventory, placeAdNewStoreOrder: api.order, setAdSalesListContext: api.context,
}))
vi.mock('./merchantContext', () => ({ useMerchant: () => ({ brand: 'shanfeng', store: null }) }))
vi.mock('./MerchantStorePicker', () => ({ readCurrentStore: () => api.noStore ? null : ({
  id: 1, storeCode: 'S1', storeName: '測試門店', groupCode: api.groupCode, brand: 'flashBee',
}) }))
vi.mock('./adDisplay', () => ({ useAdDisplay: () => null }))
vi.mock('../_shared/ad-promotion/adDisplayAssets', () => ({ useAdDisplayImageUrl: () => null }))
const i18n = createInstance()
const resources = (json: typeof zhTW | typeof zhCN | typeof en) => ({ translation: json, merchantApp: json.merchantApp, common: json.common, adSales: json.adSales, orderDetail: json.orderDetail, appAdOrders: json.appAdOrders })
void i18n.init({ lng: 'zh-TW', fallbackLng: 'en', initAsync: false,
  resources: { 'zh-TW': resources(zhTW), 'zh-CN': resources(zhCN), en: resources(en) },
  interpolation: { escapeValue: false } })
const nav: MobileNavApi<MerchantScreen> = {
  current: { key: 'home' }, stack: [{ key: 'home' }], canGoBack: true,
  push: vi.fn(), back: vi.fn(), reset: vi.fn(), replace: vi.fn(),
}
const inventory: AdNewStoreInventoryVO = {
  algoId: 11, algoName: '新店專享版', brand: 'flashBee', storeCode: 'S1', storeName: '測試門店',
  totalGiftDays: 5, usedGiftDays: 2, remainingGiftDays: 3, expireDate: '2026-12-31',
}
const plans = [
  { id: 11, algoCode: 'NEW11', algoType: AlgorithmType.NEW_STORE_AD, algoName: '新店專享版' },
  { id: 22, algoCode: 'NEW22', algoType: AlgorithmType.NEW_STORE_AD, algoName: '新店成長版' },
]
async function mount(readyText = '新店推廣贈送') {
  const view = render(<I18nextProvider i18n={i18n}><MerchantNewStoreBuy nav={nav}
    algoId={11} algoName="新店廣告" algorithms={plans} channel={RecommendChannel.DELIVERY} /></I18nextProvider>)
  await screen.findByText(readyText)
  return view
}
const chooseDay = (day: number) => fireEvent.click(screen.getByRole('button', { name: `12月${day}日 可選` }))
const confirmation = () => within(screen.getByRole('dialog', { name: '確認訂單' }))

beforeEach(async () => {
  vi.clearAllMocks()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 19, 12))
  api.noStore = false
  api.groupCode = 'G1'
  api.inventory.mockResolvedValue(inventory)
  api.order.mockResolvedValue({ orderNo: 'NEW-TEST' })
  await i18n.changeLanguage('zh-TW')
})
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })

describe('新店广告购买', () => {
  it('显示真实赠送额度，底栏不显示价格，缺少算法频道时使用入口频道', async () => {
    const view = await mount()
    expect(api.inventory).toHaveBeenCalledWith(11, 'S1')
    expect(screen.getByText('免費投放')).toBeInTheDocument()
    expect(screen.queryByText('美食外賣')).not.toBeInTheDocument()
    expect(screen.queryByText('頻道待同步')).not.toBeInTheDocument()
    const footer = view.container.querySelector('.ap-revive-bottom-bar')
    expect(footer).toHaveTextContent(i18n.t('orderDetail.deductDays'))
    expect(footer).not.toHaveTextContent('MOP')
    expect(view.container.querySelector('.ap-ad-choice-id')).toHaveTextContent('NE11')
    expect(view.container).not.toHaveTextContent('NEW11')
    expect(screen.getByRole('button', { name: '確認訂單' })).toBeDisabled()
    expect(api.order).not.toHaveBeenCalled()
  })

  it('额度查询无权限时显示明确错误，不能进入下单且可重试', async () => {
    api.inventory.mockRejectedValueOnce({ response: { status: 403, data: { message: '您沒有權限查看贈送額度' } } })
    await mount('您沒有權限查看贈送額度')
    expect(screen.getByRole('button', { name: '確認訂單' })).toBeDisabled()
    expect(api.order).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: '重新載入' }))
    expect(await screen.findByText('新店推廣贈送')).toBeInTheDocument()
    expect(api.inventory).toHaveBeenCalledTimes(2)
  })

  it('过去和有效期外日期统一不可选，选择天数达到额度上限仍可取消', async () => {
    api.inventory.mockResolvedValue({ ...inventory, remainingGiftDays: 2, expireDate: '2026-12-20' })
    await mount()
    expect(screen.getByRole('button', { name: '12月18日 不可選' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '12月21日 不可選' })).toBeDisabled()
    expect(screen.queryByText('待開售')).not.toBeInTheDocument()
    chooseDay(19)
    chooseDay(20)
    expect(screen.getByText('已達可用贈送天數，取消已選日期後可重新選擇。')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '12月19日 已選' }))
    expect(screen.getByRole('button', { name: '12月19日 可選' })).toBeEnabled()
  })

  it.each([
    { remainingGiftDays: 0, expireDate: '2026-12-31', expected: '暫無可用的贈送天數' },
    { remainingGiftDays: 3, expireDate: null, expected: '未取得贈送有效期' },
    { remainingGiftDays: 3, expireDate: '2026-12-18', expected: '已超出贈送有效期' },
  ])('不可用额度或有效期 $expected 时不开放确认', async ({ expected, ...patch }) => {
    api.inventory.mockResolvedValue({ ...inventory, ...patch })
    await mount()
    expect(screen.getAllByText(expected).length).toBeGreaterThan(0)
    expect(screen.getByRole('button', { name: '批量選擇' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '確認訂單' })).toBeDisabled()
    expect(api.order).not.toHaveBeenCalled()
  })

  it('批量日期超出赠送额度时保留草稿，跳过休息日后可确认', async () => {
    api.inventory.mockResolvedValue({ ...inventory, remainingGiftDays: 1 })
    await mount()
    fireEvent.click(screen.getByRole('button', { name: '批量選擇' }))
    const dialog = within(screen.getByRole('dialog', { name: '批量添加投放日期' }))
    fireEvent.click(dialog.getByRole('button', { name: '2026-12-20' }))
    fireEvent.click(dialog.getByRole('button', { name: '添加至日曆' }))
    expect(await screen.findByText('合計 2 天，超出可用的 1 天，請縮小日期範圍')).toBeInTheDocument()
    expect(screen.getByRole('dialog', { name: '批量添加投放日期' })).toBeInTheDocument()
    fireEvent.click(dialog.getByRole('button', { name: /週六，點擊跳過投放/ }))
    fireEvent.click(dialog.getByRole('button', { name: '添加至日曆' }))
    expect(await screen.findByRole('button', { name: '12月20日 已選' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.queryByRole('dialog', { name: '批量添加投放日期' })).not.toBeInTheDocument()
    expect(api.order).not.toHaveBeenCalled()
  })

  it('集团信息缺失时在打开确认面板前拦截', async () => {
    api.groupCode = ''
    await mount()
    chooseDay(19)
    fireEvent.click(screen.getByRole('button', { name: '確認訂單' }))
    expect(await screen.findByText('門店集團信息不完整，請重新選擇門店')).toBeInTheDocument()
    expect(screen.queryByRole('dialog', { name: '確認訂單' })).not.toBeInTheDocument()
    expect(api.order).not.toHaveBeenCalled()
  })

  it('确认前不下单，确认后按日期集合与赠送天数提交并支持查看订单', async () => {
    await mount()
    chooseDay(19)
    chooseDay(20)
    fireEvent.click(screen.getByRole('button', { name: '確認訂單' }))
    const dialog = confirmation()
    expect(dialog.getByText('可用 3 天')).toBeInTheDocument()
    expect(dialog.queryByText('虛擬推廣金總額(含贈送)')).toBeNull()
    expect(dialog.getByText('用後剩餘 1 天')).toBeInTheDocument()
    expect(api.order).not.toHaveBeenCalled()
    fireEvent.click(dialog.getByRole('button', { name: '確認購買' }))
    await waitFor(() => expect(api.order).toHaveBeenCalledWith({
      algoId: 11, groupCode: 'G1', storeCode: 'S1', giftDays: 2,
      cells: [{ bizDate: '2026-12-19' }, { bizDate: '2026-12-20' }],
    }))
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith(expect.objectContaining({
      key: 'success', orderNo: 'NEW-TEST', result: expect.objectContaining({ order: { orderNo: 'NEW-TEST' } }),
    })))
    expect(dialog.queryByText('業務頻道')).not.toBeInTheDocument()
  })

  it('提交中关闭按钮禁用且连点只提交一次，下单失败保留选择可重试', async () => {
    let rejectOrder: ((error: Error) => void) | undefined
    api.order.mockImplementationOnce(() => new Promise((_resolve, reject) => { rejectOrder = reject }))
    await mount()
    chooseDay(19)
    fireEvent.click(screen.getByRole('button', { name: '確認訂單' }))
    const dialog = confirmation()
    const button = dialog.getByRole('button', { name: '確認購買' })
    fireEvent.click(button)
    fireEvent.click(button)
    expect(api.order).toHaveBeenCalledOnce()
    expect(dialog.getByRole('button', { name: '關閉' })).toBeDisabled()
    rejectOrder?.(new Error('贈送額度已變更'))
    expect(await screen.findByText('贈送額度已變更')).toBeInTheDocument()
    expect(dialog.getByRole('button', { name: '確認購買' })).toBeEnabled()
    fireEvent.click(dialog.getByRole('button', { name: '確認購買' }))
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith(expect.objectContaining({ key: 'success', orderNo: 'NEW-TEST' })))
    expect(api.order).toHaveBeenCalledTimes(2)
  })

  it('更换推广前提示清空日期，取消更换不丢草稿', async () => {
    await mount()
    chooseDay(19)
    fireEvent.click(screen.getByRole('button', { name: '選擇推廣' }))
    fireEvent.click(screen.getByRole('button', { name: /新店成長版/ }))
    const dialog = within(screen.getByRole('dialog', { name: '更換推廣？' }))
    expect(nav.replace).not.toHaveBeenCalled()
    fireEvent.click(dialog.getByRole('button', { name: '取消' }))
    expect(screen.getByRole('button', { name: '12月19日 已選' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('切换英文和简体中文不会重查额度或清空已选日期', async () => {
    await mount()
    chooseDay(19)
    await act(async () => { await i18n.changeLanguage('en') })
    expect(await screen.findByRole('button', { name: 'Confirm order' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Dec 19 Selected' })).toHaveAttribute('aria-pressed', 'true')
    expect(api.inventory).toHaveBeenCalledOnce()
    await act(async () => { await i18n.changeLanguage('zh-CN') })
    expect(await screen.findByRole('button', { name: '确认订单' })).toBeEnabled()
    expect(screen.getByRole('button', { name: '12月19日 已选' })).toHaveAttribute('aria-pressed', 'true')
    expect(api.inventory).toHaveBeenCalledOnce()
  })
})
