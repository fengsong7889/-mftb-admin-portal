/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import MerchantReviveBuy from './MerchantReviveBuy'
import i18n from '@/i18n'

const api = vi.hoisted(() => ({
  fetchAdRevivePricingList: vi.fn(),
  fetchAdReviveInventory: vi.fn(),
  lockAdReviveCells: vi.fn(),
  unlockAdReviveCells: vi.fn(),
  placeAdReviveOrder: vi.fn(),
  setAdSalesListContext: vi.fn(),
}))
const finance = vi.hoisted(() => ({ fetchFinAccountBalance: vi.fn() }))
const gift = vi.hoisted(() => ({ fetchGiftAvailableDays: vi.fn() }))
const paymentRule = vi.hoisted(() => ({ mode: 'promo_only' as 'promo_only' | 'gift_only' | 'mixed' | 'switchable' }))

vi.mock('@/api/adPromotion', () => api)
vi.mock('@/api/finance', () => finance)
vi.mock('@/api/gift', () => gift)
vi.mock('@/hooks/usePaymentRule', () => ({
  usePaymentRule: () => ({
    mode: paymentRule.mode,
    switchable: paymentRule.mode === 'switchable',
    mixedPayment: paymentRule.mode === 'mixed',
  }),
}))
vi.mock('@/hooks/useSystemRules', () => ({ getSystemRuleValue: () => 60 }))
vi.mock('./AdExampleBanner', () => ({
  default: () => null,
  MerchantAdPreview: ({ name, onOpenPlans }: { name: string; onOpenPlans?: () => void }) => (
    <div>{name}{onOpenPlans && <button type="button" onClick={onOpenPlans}>選擇推廣</button>}</div>
  ),
  MerchantAdChoice: ({ name, selected }: { name: string; selected?: boolean }) => (
    <span data-selected={selected ? 'true' : 'false'}>{name}</span>
  ),
}))
vi.mock('./MerchantMonthCalendar', () => ({
  default: ({ onToggleDate }: { onToggleDate: (date: string) => void }) => (
    <button type="button" onClick={() => onToggleDate('2026-12-18')}>select-date</button>
  ),
}))
vi.mock('./merchantContext', () => ({
  useMerchant: () => ({
    brand: 'shanfeng',
    store: {
      id: 1,
      storeCode: 'S1',
      storeName: '測試門店',
      groupCode: 'G1',
      region: 1,
      bdList: [{ bdEmpId: 'BD1', bdName: '業務員' }],
    },
  }),
}))
vi.mock('./MerchantStorePicker', () => ({ readCurrentStore: () => null }))

const pricing = {
  id: 11,
  algoId: 101,
  algoName: '盤活復甦算法',
  adName: '開業方案',
  pricingNo: 'DJPH0011',
  brand: 'flashBee',
  channel: 2,
  status: 1,
  presaleDays: 180,
  regionPrices: [{ region: 1, dailyPrice: 100, dailySalesLimit: 2 }],
}

const nav = { push: vi.fn(), back: vi.fn(), reset: vi.fn(), replace: vi.fn() }

describe('MerchantReviveBuy', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('zh-TW')
    vi.clearAllMocks()
    window.localStorage.clear()
    paymentRule.mode = 'promo_only'
    api.fetchAdRevivePricingList.mockResolvedValue({ records: [pricing], total: 1 })
    api.fetchAdReviveInventory.mockResolvedValue({
      algoId: 101,
      presaleDays: 180,
      refundEnabled: 1,
      cells: [{ bizDate: '2026-12-18', region: 1, dailyPrice: 100, salesLimit: 2, remaining: 2, status: 'available' }],
    })
    api.lockAdReviveCells.mockResolvedValue(undefined)
    api.unlockAdReviveCells.mockResolvedValue(undefined)
    api.placeAdReviveOrder.mockResolvedValue({ orderNo: 'ORDER1' })
    finance.fetchFinAccountBalance.mockResolvedValue({ virtualBalance: 1000 })
    gift.fetchGiftAvailableDays.mockResolvedValue(0)
  })

  it('混合支付下无可用赠送天数时只展示空态，不显示 0 天输入框', async () => {
    paymentRule.mode = 'mixed'
    render(<MerchantReviveBuy nav={nav as never} algoType={3} algoId={101} algoName="盤活復甦算法" channel={2} />)
    expect(await screen.findByText('開業方案')).toBeInTheDocument()
    fireEvent.click(await screen.findByRole('button', { name: 'select-date' }))
    fireEvent.click(screen.getByRole('button', { name: '確認訂單' }))
    const dialog = within(await screen.findByRole('dialog', { name: '確認訂單' }))
    expect(dialog.queryByText('支付方式')).toBeNull()
    expect(dialog.queryByRole('spinbutton', { name: '贈送天數抵扣' })).toBeNull()
    expect(dialog.getByText('贈送天數抵扣').parentElement).toHaveTextContent('無')
    expect(dialog.getByText('我的賬戶餘額')).toBeInTheDocument()
  })

  it('唯一定价自动选中，锁与下单均携带定价ID和算法ID', async () => {
    render(
      <MerchantReviveBuy
        nav={nav as never}
        algoType={3}
        algoId={101}
        algoName="盤活復甦算法"
        channel={2}
      />,
    )

    expect(await screen.findByText('開業方案')).toBeInTheDocument()
    fireEvent.click(await screen.findByRole('button', { name: 'select-date' }))
    fireEvent.click(screen.getByRole('button', { name: '確認訂單' }))

    await screen.findByRole('dialog', { name: '確認訂單' })
    expect(api.lockAdReviveCells).toHaveBeenCalledWith(expect.objectContaining({
      algoId: 101,
      pricingId: 11,
      channel: 2,
      bdEmpId: 'BD1',
      cells: [{ bizDate: '2026-12-18', region: 1 }],
    }))

    fireEvent.click(screen.getByRole('button', { name: '確認購買' }))
    await waitFor(() => expect(api.placeAdReviveOrder).toHaveBeenCalledWith(expect.objectContaining({
      algoId: 101,
      pricingId: 11,
      channel: 2,
      bdEmpId: 'BD1',
    })))
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith(expect.objectContaining({ key: 'success', orderNo: 'ORDER1' })))
  })

  it('多个定价时默认展示第一套，并可点击标签切换', async () => {
    api.fetchAdRevivePricingList.mockResolvedValue({
      records: [pricing, { ...pricing, id: 12, adName: '第二方案', pricingNo: 'DJPH0012' }],
      total: 2,
    })
    render(
      <MerchantReviveBuy
        nav={nav as never}
        algoType={3}
        algoId={101}
        algoName="盤活復甦算法"
        channel={2}
      />,
    )

    expect(await screen.findByText('開業方案')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '選擇推廣' }))
    const firstChoice = within(await screen.findByRole('dialog', { name: '選擇推廣' })).getByRole('button', { name: '開業方案' })
    expect(firstChoice).toHaveAttribute('aria-pressed', 'true')
    expect(within(firstChoice).getByText('開業方案')).toHaveAttribute('data-selected', 'true')
    await waitFor(() => expect(api.fetchAdReviveInventory).toHaveBeenCalledWith(
      101, 'S1', 'G1', 2, 11,
    ))

    fireEvent.click(within(screen.getByRole('dialog', { name: '選擇推廣' })).getByRole('button', { name: '第二方案' }))
    await waitFor(() => expect(api.fetchAdReviveInventory).toHaveBeenCalledWith(
      101, 'S1', 'G1', 2, 12,
    ))
    expect(screen.getByText('第二方案')).toBeInTheDocument()
  })
})
