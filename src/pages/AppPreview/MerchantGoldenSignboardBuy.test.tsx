/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '@/i18n'
import MerchantGoldenSignboardBuy from './MerchantGoldenSignboardBuy'

const api = vi.hoisted(() => ({
  fetchAdSignboardPricingList: vi.fn(),
  fetchAdSignboardInventory: vi.fn(),
  quoteAdSignboardOrder: vi.fn(),
  placeAdSignboardOrderV2: vi.fn(),
  placeAdSignboardOrder: vi.fn(),
  setAdSalesListContext: vi.fn(),
}))
const finance = vi.hoisted(() => ({ fetchFinAccountBalance: vi.fn() }))
const gift = vi.hoisted(() => ({ fetchGiftAvailableDays: vi.fn() }))
const billing = vi.hoisted(() => ({
  status: 'ready',
  contextVersion: '18',
  captureRequest: vi.fn(),
  registerGuard: vi.fn(() => () => {}),
}))

vi.mock('@/api/adPromotion', () => api)
vi.mock('@/api/finance', () => finance)
vi.mock('@/api/gift', () => gift)
vi.mock('@/contexts/useBillingCurrency', () => ({ useBillingCurrency: () => billing }))
vi.mock('@/hooks/usePaymentRule', () => ({
  usePaymentRule: () => ({ mode: 'promo_only', switchable: false, mixedPayment: false }),
}))
vi.mock('./AdExampleBanner', () => ({
  MerchantAdChoice: ({ name }: { name: string }) => <span>{name}</span>,
  MerchantAdPreview: ({ name }: { name: string }) => <div>{name}</div>,
}))
vi.mock('./MerchantPricingSwitcher', () => ({
  default: ({ options, selectedId, onSelect, onOpenAll }: {
    options: { id: number; name: string }[]
    selectedId: number | null
    onSelect: (id: number) => void
    onOpenAll: () => void
  }) => <div>
    <button type="button" onClick={onOpenAll}>選擇推廣</button>
    {options.map(option => <button key={option.id} type="button" aria-pressed={option.id === selectedId} onClick={() => onSelect(option.id)}>
      {option.name}
    </button>)}
  </div>,
}))
vi.mock('./MerchantMonthCalendar', () => ({
  default: ({ dateCells, onToggleDate }: { dateCells: { bizDate: string }[]; onToggleDate: (date: string) => void }) => (
    <button type="button" onClick={() => onToggleDate(dateCells[0]?.bizDate ?? '2026-12-18')}>select-date</button>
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
      bdList: [{ bdEmpId: '12', bdName: '業務員' }],
    },
    adCatalog: { scope: 'delivery' },
  }),
}))
vi.mock('./MerchantStorePicker', () => ({ readCurrentStore: () => null }))

const pricing = {
  id: 11,
  algoId: 101,
  algoName: '金字招牌算法',
  adName: '招牌方案',
  pricingNo: 'DJZP0011',
  brand: 'flashBee',
  channel: 2,
  status: 1,
  presaleDays: 7,
  cancelFeeTiers: '[{"remainDays":3,"ratio":50}]',
  signboardItems: [],
}

const inventory = {
  algoId: 101,
  presaleDays: 7,
  refundEnabled: 1,
  cancelFeeTiers: '[{"remainDays":3,"ratio":50}]',
  labels: [
    {
      labelType: 'hot', scenario: 'all_macau', enabled: true, pricePerDay: 100,
      discountTiers: '[{"minDays":3,"discount":95}]', qualified: true, conditionDesc: '全澳前 10%',
      qualificationScope: 'allMerchants', categoryName: '火鍋', actualCount: null,
    },
    {
      labelType: 'hot', scenario: 'district', enabled: true, pricePerDay: 80,
      discountTiers: null, qualified: true, conditionDesc: '商圈前 10%',
      qualificationScope: 'districtMerchants', categoryName: '火鍋', actualCount: null,
    },
  ],
  cells: [
    { bizDate: '2026-12-18', labelType: 'hot', scenario: 'all_macau', pricePerDay: 100, status: 'available' },
    { bizDate: '2026-12-18', labelType: 'hot', scenario: 'district', pricePerDay: 80, status: 'available' },
  ],
}

const nav = { push: vi.fn(), back: vi.fn(), reset: vi.fn(), replace: vi.fn() }

describe('MerchantGoldenSignboardBuy', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('zh-TW')
    vi.clearAllMocks()
    window.localStorage.clear()
    billing.status = 'ready'
    billing.captureRequest.mockReturnValue({
      territoryCode: 'MO',
      expectedCurrencyCode: 'MOP',
      expectedContextVersion: '18',
      signal: new AbortController().signal,
      isCurrent: () => true,
      release: vi.fn(),
    })
    api.fetchAdSignboardPricingList.mockResolvedValue({ records: [pricing], total: 1 })
    api.fetchAdSignboardInventory.mockResolvedValue(inventory)
    api.quoteAdSignboardOrder.mockResolvedValue({
      pricingId: 11,
      currencyCode: 'MOP',
      territoryCode: 'MO',
      contextVersion: '18',
      quotedPricingFingerprint: 'a'.repeat(64),
      originalAmount: 100,
      discountedAmount: 100,
      giftAmount: 0,
      actualAmount: 100,
    })
    api.placeAdSignboardOrderV2.mockResolvedValue({ orderNo: 'ORDER1' })
    finance.fetchFinAccountBalance.mockResolvedValue({ virtualBalance: 1000 })
    gift.fetchGiftAvailableDays.mockResolvedValue(0)
  })

  it('读取真实定价与库存，并使用 v2 报价指纹幂等下单', async () => {
    render(<MerchantGoldenSignboardBuy
      nav={nav as never}
      algoType={13}
      algoId={101}
      algoName="金字招牌算法"
      channel={2}
    />)

    expect(await screen.findByText('招牌方案')).toBeInTheDocument()
    await waitFor(() => expect(api.fetchAdSignboardInventory).toHaveBeenCalledWith(101, 'S1', 'G1', 2, 11))

    fireEvent.click(await screen.findByRole('button', { name: /全澳商家對比/ }))
    fireEvent.click(screen.getByRole('button', { name: 'select-date' }))
    fireEvent.click(screen.getByRole('button', { name: '確認訂單' }))

    await waitFor(() => expect(api.quoteAdSignboardOrder).toHaveBeenCalledWith(expect.objectContaining({
      algoId: 101,
      pricingId: 11,
      channel: 2,
      brand: 'flashBee',
      territoryCode: 'MO',
      expectedCurrencyCode: 'MOP',
      expectedContextVersion: '18',
      cells: [{ bizDate: '2026-12-18', labelType: 'hot', scenario: 'all_macau' }],
    }), expect.any(AbortSignal)))

    fireEvent.click(screen.getByRole('button', { name: '確認購買' }))
    await waitFor(() => expect(api.placeAdSignboardOrderV2).toHaveBeenCalledWith(expect.objectContaining({
      algoId: 101,
      pricingId: 11,
      channel: 2,
      brand: 'flashBee',
      quotedPricingFingerprint: 'a'.repeat(64),
      expectedAmount: '100.00',
      clientRequestId: expect.any(String),
      cells: [{ bizDate: '2026-12-18', labelType: 'hot', scenario: 'all_macau' }],
    })))
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith(expect.objectContaining({
      key: 'success',
      orderNo: 'ORDER1',
    })))
  })

  it('旧两场景定价只展示已定價場景，未定價場景不再铺开', async () => {
    render(<MerchantGoldenSignboardBuy
      nav={nav as never}
      algoType={13}
      algoId={101}
      algoName="金字招牌算法"
      channel={2}
    />)

    expect(await screen.findByText('全澳商家對比')).toBeInTheDocument()
    expect(screen.getByText('商圈商家對比')).toBeInTheDocument()
    expect(screen.queryByText('全澳品類對比')).not.toBeInTheDocument()
    expect(screen.queryByText('商圈品類對比')).not.toBeInTheDocument()
    expect(screen.queryByText('未定價')).not.toBeInTheDocument()
  })

  it('同一标签切换场景时自动取消原场景并保留已选日期', async () => {
    render(<MerchantGoldenSignboardBuy
      nav={nav as never}
      algoType={13}
      algoId={101}
      algoName="金字招牌算法"
      channel={2}
    />)

    const allMacau = await screen.findByRole('button', { name: /全澳商家對比/ })
    const district = screen.getByRole('button', { name: /商圈商家對比/ })
    fireEvent.click(allMacau)
    fireEvent.click(screen.getByRole('button', { name: 'select-date' }))
    fireEvent.click(district)

    expect(allMacau).toHaveAttribute('aria-pressed', 'false')
    expect(district).toHaveAttribute('aria-pressed', 'true')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '確認訂單' }))
    await waitFor(() => expect(api.quoteAdSignboardOrder).toHaveBeenCalledWith(expect.objectContaining({
      cells: [{ bizDate: '2026-12-18', labelType: 'hot', scenario: 'district' }],
    }), expect.any(AbortSignal)))
  })

  it('v2 报价失败时回落 legacy 下单接口', async () => {
    api.quoteAdSignboardOrder.mockRejectedValue(new Error('endpoint missing'))
    api.placeAdSignboardOrder.mockResolvedValue({ orderNo: 'ORDER2' })
    render(<MerchantGoldenSignboardBuy
      nav={nav as never}
      algoType={13}
      algoId={101}
      algoName="金字招牌算法"
      channel={2}
    />)

    fireEvent.click(await screen.findByRole('button', { name: /全澳商家對比/ }))
    fireEvent.click(screen.getByRole('button', { name: 'select-date' }))
    fireEvent.click(screen.getByRole('button', { name: '確認訂單' }))
    await waitFor(() => expect(api.quoteAdSignboardOrder).toHaveBeenCalled())
    fireEvent.click(screen.getByRole('button', { name: '確認購買' }))

    await waitFor(() => expect(api.placeAdSignboardOrder).toHaveBeenCalledWith(expect.objectContaining({
      pricingId: 11,
      cells: [{ bizDate: '2026-12-18', labelType: 'hot', scenario: 'all_macau' }],
    })))
    expect(api.placeAdSignboardOrderV2).not.toHaveBeenCalled()
  })
})
