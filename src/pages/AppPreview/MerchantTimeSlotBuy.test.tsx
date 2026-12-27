/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分，完整许可见根目录 LICENSE。
 */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RecommendChannel, ServiceStatus } from '@mftb/contracts/recommendConstants'
import type { AdPricingTimeSlot } from '@/api/adPromotion'
import i18n from '@/i18n'
import type { MobileNavApi, MerchantScreen } from './nav'
import MerchantTimeSlotBuy from './MerchantTimeSlotBuy'
import { SuccessStep } from './MerchantPurchase'

const api = vi.hoisted(() => ({
  pricings: vi.fn(), purchased: vi.fn(), order: vi.fn(), account: vi.fn(), gift: vi.fn(), context: vi.fn(), groupCode: 'G1',
}))
vi.mock('@/api/adPromotion', () => ({ fetchAdTimeSlotPricingList: api.pricings, fetchAdTimeSlotPurchasedCells: api.purchased,
  placeAdTimeSlotOrder: api.order, setAdSalesListContext: api.context }))
vi.mock('@/api/finance', () => ({ fetchFinAccountBalance: api.account }))
vi.mock('@/api/gift', () => ({ fetchGiftAvailableDays: api.gift }))
vi.mock('./merchantContext', () => ({ useMerchant: () => ({ brand: 'shanfeng', store: null }) }))
vi.mock('./MerchantStorePicker', () => ({ readCurrentStore: () => ({
  id: 1, groupCode: api.groupCode, storeCode: 'S1', storeName: '測試門店', bizChannel: '1',
  bdList: [{ bdEmpId: 'BD1', bdName: '業務員' }],
}) }))
vi.mock('./adDisplay', () => ({ useAdDisplay: () => null }))
vi.mock('../_shared/ad-promotion/adDisplayAssets', () => ({ useAdDisplayImageUrl: () => null }))
const nav: MobileNavApi<MerchantScreen> = {
  current: { key: 'home' }, stack: [{ key: 'home' }], canGoBack: true,
  push: vi.fn(), back: vi.fn(), reset: vi.fn(), replace: vi.fn(),
}
const pricing: AdPricingTimeSlot = {
  id: 201, pricingNo: 'DJSD0001', adName: '午晚餐推薦', brand: 'flashBee',
  status: ServiceStatus.ENABLED, channel: RecommendChannel.DELIVERY, presaleDays: 7,
  daysDiscountEnabled: 1, daysDiscountTiers: JSON.stringify([{ minDays: 2, discount: 9 }]),
  slots: [{ slotKey: 'lunch', slotName: '午餐', price: 200, discountEnabled: true, discount: 8 },
    { slotKey: 'dinner', slotName: '晚餐', price: 100, discountEnabled: false }],
}
async function mount() {
  const view = render(<MerchantTimeSlotBuy channel={RecommendChannel.DELIVERY} nav={nav} />)
  await screen.findByRole('button', { name: /午餐/ })
  return view
}
async function showSuccess(view: ReturnType<typeof render>) {
  await waitFor(() => expect(nav.replace).toHaveBeenCalledWith(expect.objectContaining({ key: 'success', orderNo: 'SLOT-TEST' })))
  const completed = vi.mocked(nav.replace).mock.calls.at(-1)?.[0]
  if (completed?.key !== 'success') throw new Error('未进入统一购买成功屏幕')
  view.rerender(<SuccessStep nav={nav} orderNo={completed.orderNo} result={completed.result} />)
}
async function choose() {
  fireEvent.click(screen.getByRole('button', { name: /午餐/ }))
  fireEvent.click(screen.getByRole('button', { name: /晚餐/ }))
  fireEvent.click(await screen.findByRole('button', { name: '12月19日 可選' }))
  fireEvent.click(screen.getByRole('button', { name: '12月20日 可選' }))
  fireEvent.click(screen.getByRole('button', { name: '確認訂單' }))
  return within(screen.getByRole('dialog', { name: '確認訂單' }))
}
beforeEach(async () => {
  vi.clearAllMocks()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 19, 12))
  api.groupCode = 'G1'
  api.pricings.mockResolvedValue({ records: [pricing], total: 1 })
  api.purchased.mockResolvedValue([])
  api.account.mockResolvedValue({ virtualBalance: 1000 })
  api.gift.mockResolvedValue(3)
  api.order.mockResolvedValue({ orderNo: 'SLOT-TEST', actualAmount: 468 })
  await i18n.changeLanguage('zh-TW')
})
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })

describe('商家端时段推荐·完整下单流程', () => {
  it('按时段与日期集合提交，逐项展示时段优惠与梯度折扣且不传赠送天数', async () => {
    const view = await mount()
    const dialog = await choose()
    expect(dialog.getByText('業務頻道').parentElement).toHaveTextContent('美食外賣')
    expect(dialog.getByText('投放數量').parentElement).toHaveTextContent('4 個日期時段')
    expect(dialog.getByText('購買天數').parentElement).toHaveTextContent('2 天')
    expect(dialog.getByText('午餐時段優惠（已享 8 折）').parentElement).toHaveTextContent('- MOP 80.00')
    expect(dialog.getByText('梯度折扣（已享 9 折）').parentElement).toHaveTextContent('- MOP 52.00')
    expect(dialog.getByText('應付金額').parentElement).toHaveTextContent('468.00')
    expect(dialog.queryByText('預估應付')).toBeNull()
    expect(api.order).not.toHaveBeenCalled()
    fireEvent.click(dialog.getByRole('button', { name: '確認購買' }))
    await waitFor(() => expect(api.order).toHaveBeenCalledWith({
      pricingId: 201, groupCode: 'G1', storeCode: 'S1', bdEmpId: 'BD1', channel: RecommendChannel.DELIVERY,
      items: [{ slotKey: 'lunch', dates: ['2026-12-19', '2026-12-20'] },
        { slotKey: 'dinner', dates: ['2026-12-19', '2026-12-20'] }],
    }, { silent: true }))
    await showSuccess(view)
    expect(screen.getByText('SLOT-TEST')).toBeInTheDocument()
    expect(screen.getByText(i18n.t('appAdOrders.actualPaid')).parentElement).toHaveTextContent('468.00')
    fireEvent.click(screen.getByRole('button', { name: '查看訂單' }))
    expect(nav.push).toHaveBeenCalledWith({ key: 'orderDetail', orderNo: 'SLOT-TEST' })
  })

  it('时段推荐不支持赠送，确认面板不展示赠送模块', async () => {
    await mount()
    const dialog = await choose()
    expect(dialog.queryByText('贈送額度抵扣')).toBeNull()
    expect(dialog.queryByRole('spinbutton')).toBeNull()
    expect(dialog.queryByText('預估應付')).toBeNull()
    expect(dialog.getByText('應付金額').parentElement).toHaveTextContent('468.00')
  })

  it('过去日期不可选，已购买日期保留明确状态且不可重复选择', async () => {
    api.purchased.mockResolvedValue(['2026-12-19|lunch'])
    await mount()
    fireEvent.click(screen.getByRole('button', { name: /午餐/ }))
    expect(await screen.findByRole('button', { name: '12月19日 已購買' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '12月18日 不可選' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '確認訂單' })).toBeDisabled()
    expect(api.order).not.toHaveBeenCalled()
  })

  it('已购买状态加载失败必须重试成功后才能进入确认', async () => {
    api.purchased.mockRejectedValueOnce(new Error('加载失败'))
    await mount()
    expect(await screen.findByText('已購時段加載失敗')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '確認訂單' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: '重新載入' }))
    expect(await screen.findByRole('button', { name: '12月19日 可選' })).toBeEnabled()
    expect(api.purchased).toHaveBeenCalledTimes(2)
  })

  it('集团信息缺失时不允许进入订单确认', async () => {
    api.groupCode = ''
    await mount()
    fireEvent.click(screen.getByRole('button', { name: /午餐/ }))
    fireEvent.click(screen.getByRole('button', { name: '12月19日 可選' }))
    fireEvent.click(screen.getByRole('button', { name: '確認訂單' }))
    expect(await screen.findByText('門店集團信息不完整，請重新選擇門店')).toBeInTheDocument()
    expect(screen.queryByRole('dialog', { name: '確認訂單' })).not.toBeInTheDocument()
    expect(api.order).not.toHaveBeenCalled()
  })

  it('推广金不足时禁用确认入口', async () => {
    api.account.mockResolvedValue({ virtualBalance: 50 })
    api.gift.mockResolvedValue(0)
    await mount()
    fireEvent.click(screen.getByRole('button', { name: /午餐/ }))
    fireEvent.click(await screen.findByRole('button', { name: '12月19日 可選' }))
    expect(screen.getByText('推廣金餘額不足，請先充值')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '確認訂單' })).toBeDisabled()
    expect(api.order).not.toHaveBeenCalled()
  })

  it('提交中防连点，失败保留确认内容并允许重试', async () => {
    let rejectOrder: ((error: Error) => void) | undefined
    api.order.mockImplementationOnce(() => new Promise((_resolve, reject) => { rejectOrder = reject }))
    await mount()
    const dialog = await choose()
    const button = dialog.getByRole('button', { name: '確認購買' })
    fireEvent.click(button)
    fireEvent.click(button)
    expect(api.order).toHaveBeenCalledOnce()
    expect(dialog.getByRole('button', { name: '關閉' })).toBeDisabled()
    rejectOrder?.(new Error('該時段已被購買'))
    expect(await screen.findByText('該時段已被購買')).toBeInTheDocument()
    expect(dialog.getByRole('button', { name: '確認購買' })).toBeEnabled()
    fireEvent.click(dialog.getByRole('button', { name: '確認購買' }))
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith(expect.objectContaining({ key: 'success', orderNo: 'SLOT-TEST' })))
  })

  it('继续选购刷新推广金余额和已购买格子，不沿用成交前余额', async () => {
    const view = await mount()
    const dialog = await choose()
    fireEvent.click(dialog.getByRole('button', { name: '確認購買' }))
    await showSuccess(view)
    api.account.mockResolvedValue({ virtualBalance: 500 })
    api.purchased.mockResolvedValue(['2026-12-19|lunch'])
    fireEvent.click(screen.getByRole('button', { name: '繼續購買' }))
    expect(nav.replace).toHaveBeenLastCalledWith(expect.objectContaining({ key: 'buy', algoType: 16 }))
    view.rerender(<MerchantTimeSlotBuy key="continue-purchase" channel={RecommendChannel.DELIVERY} nav={nav} />)
    await waitFor(() => expect(api.account).toHaveBeenCalledTimes(2))
    expect(api.gift).not.toHaveBeenCalled()
    expect(api.purchased).toHaveBeenCalled()
    expect(screen.getByRole('button', { name: '確認訂單' })).toBeDisabled()
  })
})
