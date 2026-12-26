/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '@/i18n'
import MerchantPopularBuy from './MerchantPopularBuy'

const api = vi.hoisted(() => ({
  fetchAdHotPricingList: vi.fn(),
  fetchAdHotInventory: vi.fn(),
  fetchAdHotQuote: vi.fn(),
  quoteAdHotOrder: vi.fn(),
  placeAdHotOrder: vi.fn(),
  placeAdHotOrderV2: vi.fn(),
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
const paymentRule = vi.hoisted(() => ({ mode: 'switchable' as 'promo_only' | 'gift_only' | 'mixed' | 'switchable' }))

vi.mock('@/api/adPromotion', () => api)
vi.mock('@/api/finance', () => finance)
vi.mock('@/api/gift', () => gift)
vi.mock('@/contexts/useBillingCurrency', () => ({ useBillingCurrency: () => billing }))
vi.mock('@/hooks/usePaymentRule', () => ({
  usePaymentRule: () => ({
    mode: paymentRule.mode,
    switchable: paymentRule.mode === 'switchable',
    mixedPayment: paymentRule.mode === 'mixed',
  }),
}))
vi.mock('./merchantContext', () => ({
  useMerchant: () => ({
    brand: 'shanfeng',
    store: {
      id: 1,
      storeCode: 'S1',
      storeName: '測試門店',
      groupCode: 'G1',
      bdList: [{ bdEmpId: '12', bdName: '業務員' }],
    },
    adCatalog: { scope: 'delivery' },
  }),
}))
vi.mock('./MerchantStorePicker', () => ({ readCurrentStore: () => null }))
vi.mock('./useAppToast', () => ({
  useAppToast: () => ({ showToast: vi.fn(), toastNode: null }),
}))
vi.mock('./MerchantPricingSwitcher', () => ({
  default: ({ options, selectedId, onSelect, onOpenAll }: {
    options: Array<{ id: number; name: string }>
    selectedId: number | null
    onSelect: (id: number) => void
    onOpenAll: () => void
  }) => <div>
    <span data-testid="selected-plan">{options.find((option) => option.id === selectedId)?.name}</span>
    {options.length > 1 && <button type="button" onClick={onOpenAll}>選擇推廣</button>}
    {options.map((option) => <button key={option.id} type="button" onClick={() => onSelect(option.id)}>{option.name}</button>)}
  </div>,
}))
vi.mock('./AdExampleBanner', () => ({
  MerchantAdChoice: ({ name }: { name: string }) => <span>{name}</span>,
}))
vi.mock('../Recommend/WaterfallAdd/SkinTemplatePreview', () => ({
  default: () => <div data-testid="skin-preview" />,
}))
vi.mock('./MerchantMonthCalendar', () => ({
  default: ({ dateCells, onToggleDate }: { dateCells: Array<{ bizDate: string }>; onToggleDate: (date: string) => void }) => (
    <div>
      <button type="button" onClick={() => onToggleDate(dateCells[0]?.bizDate ?? '2026-12-26')}>select-date</button>
      {dateCells.map((cell) => (
        <button key={cell.bizDate} type="button" onClick={() => onToggleDate(cell.bizDate)}>{`date:${cell.bizDate}`}</button>
      ))}
    </div>
  ),
}))
vi.mock('./MerchantDateRangeSheet', () => ({
  default: () => null,
  MerchantPurchaseDates: () => null,
}))
vi.mock('../_shared/ad-promotion/ExcludedWeekdayPicker', () => ({ default: () => null }))
vi.mock('../_shared/ad-promotion/AdRefundNotice', () => ({ default: () => null }))

const nav = { push: vi.fn(), back: vi.fn(), reset: vi.fn(), replace: vi.fn() }

function pricing(id: number, adName: string, skinName: string) {
  return {
    id,
    algoId: null,
    adName,
    pricingNo: `DJRQ${id}`,
    brand: 'flashBee',
    channel: 2,
    status: 1,
    presaleDays: 30,
    refundEnabled: 1,
    cancelFeeTiers: '[{"remainDays":3,"ratio":50}]',
    discountEnabled: true,
    discountMode: 'shared',
    discountTiers: '[{"minDays":3,"discount":90}]',
    skins: [{ skinName, templateKey: 'small_red', displayMode: 'small', price: 18, tier: 'classic' }],
  }
}

function inventoryOf(pricingId: number, skinName: string, overrides: Record<string, unknown> = {}) {
  return {
    algoId: pricingId,
    presaleDays: 30,
    refundEnabled: 1,
    discountEnabled: true,
    discountMode: 'shared',
    discountTiers: '[{"minDays":3,"discount":90}]',
    skinSoldCounts: { [skinName]: 386 },
    cells: [{
      bizDate: '2026-12-26',
      skinName,
      templateKey: 'small_red',
      displayMode: 'small',
      price: 18,
      tier: 'classic',
      status: 'available',
    }],
    ...overrides,
  }
}

describe('MerchantPopularBuy 人气商家购买页', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('zh-TW')
    vi.clearAllMocks()
    window.localStorage.clear()
    billing.status = 'ready'
    paymentRule.mode = 'switchable'
    billing.captureRequest.mockReturnValue({
      territoryCode: 'MO',
      expectedCurrencyCode: 'MOP',
      expectedContextVersion: '18',
      signal: new AbortController().signal,
      isCurrent: () => true,
      release: vi.fn(),
    })
    api.fetchAdHotPricingList.mockResolvedValue({
      records: [pricing(95, '新版人氣商家', '活力紅'), pricing(94, '史詩級皮膚', '鎏金')],
      total: 2,
    })
    api.fetchAdHotInventory.mockImplementation((pricingId: number) => Promise.resolve(
      pricingId === 95 ? inventoryOf(95, '活力紅') : inventoryOf(94, '鎏金'),
    ))
    api.quoteAdHotOrder.mockResolvedValue({
      pricingId: 95,
      currencyCode: 'MOP',
      territoryCode: 'MO',
      contextVersion: '18',
      quotedPricingFingerprint: 'b'.repeat(64),
      originalAmount: 18,
      discountedAmount: 18,
      giftAmount: 0,
      actualAmount: 18,
    })
    api.placeAdHotOrderV2.mockResolvedValue({ orderNo: 'ORDER-POPULAR-1' })
    finance.fetchFinAccountBalance.mockResolvedValue({ virtualBalance: 1000 })
    gift.fetchGiftAvailableDays.mockResolvedValue(0)
  })

  it('多套定价显示选择推广入口并可切换，皮肤按横向标签切换', async () => {
    render(<MerchantPopularBuy algoType={5} algoId={0} algoName="人氣商家" channel={2} nav={nav as never} />)
    expect(await screen.findByTestId('selected-plan')).toHaveTextContent('新版人氣商家')
    fireEvent.click(screen.getByRole('button', { name: '選擇推廣' }))
    const dialog = await screen.findByRole('dialog', { name: '選擇推廣' })
    expect(within(dialog).getByText('新版人氣商家')).toBeInTheDocument()
    fireEvent.click(within(dialog).getByText('史詩級皮膚'))
    await waitFor(() => expect(screen.getByTestId('selected-plan')).toHaveTextContent('史詩級皮膚'))
    expect(screen.getByRole('tab', { name: '鎏金' })).toBeInTheDocument()
  })

  it('不展示冗余说明，皮肤等级与真实销量按多语言渲染', async () => {
    const { container } = render(
      <MerchantPopularBuy algoType={5} algoId={0} algoName="人氣商家" channel={2} nav={nav as never} />,
    )
    await screen.findByTestId('selected-plan')
    expect(screen.queryByText('讓門店在推薦列表更出眾')).not.toBeInTheDocument()
    expect(screen.queryByText('可購買')).not.toBeInTheDocument()
    expect(screen.getByText('經典')).toBeInTheDocument()
    expect(screen.getByText('已售 386 單')).toBeInTheDocument()
    expect(container.querySelector('.ap-popular-skin-section')).not.toBeNull()
    expect(container.querySelector('.ap-popular-preview')).not.toBeNull()
    expect(screen.getByRole('tablist', { name: '選擇皮膚' })).toBeInTheDocument()
  })

  it('金额取服务端报价并以 v2 指纹幂等下单', async () => {
    render(<MerchantPopularBuy algoType={5} algoId={0} algoName="人氣商家" channel={2} nav={nav as never} />)
    await screen.findByTestId('selected-plan')
    fireEvent.click(await screen.findByRole('button', { name: 'select-date' }))

    await waitFor(() => expect(api.quoteAdHotOrder).toHaveBeenCalledWith(expect.objectContaining({
      algoId: 95,
      pricingId: 95,
      groupCode: 'G1',
      storeCode: 'S1',
      cells: [{ bizDate: '2026-12-26', skinName: '活力紅' }],
      territoryCode: 'MO',
      expectedCurrencyCode: 'MOP',
      expectedContextVersion: '18',
      brand: 'flashBee',
    }), expect.any(AbortSignal)))

    fireEvent.click(await screen.findByRole('button', { name: '確認訂單' }))
    fireEvent.click(await screen.findByRole('button', { name: '確認購買' }))

    await waitFor(() => expect(api.placeAdHotOrderV2).toHaveBeenCalledWith(expect.objectContaining({
      algoId: 95,
      pricingId: 95,
      quotedPricingFingerprint: 'b'.repeat(64),
      expectedAmount: '18.00',
      clientRequestId: expect.any(String),
      cells: [{ bizDate: '2026-12-26', skinName: '活力紅' }],
    })))
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith(expect.objectContaining({
      key: 'success',
      orderNo: 'ORDER-POPULAR-1',
    })))
  })

  it('账单上下文未就绪时回落 legacy 试算与下单', async () => {
    billing.status = 'legacy'
    api.fetchAdHotQuote.mockResolvedValue({
      pricingId: 95,
      skinName: '活力紅',
      days: 1,
      discountSource: 'none',
      matchedMinDays: null,
      discountPercent: 100,
      unitPrice: 18,
      originalAmount: 18,
      discountedAmount: 18,
      giftDays: 0,
      giftAmount: 0,
      actualAmount: 18,
    })
    api.placeAdHotOrder.mockResolvedValue({ orderNo: 'ORDER-POPULAR-2' })
    render(<MerchantPopularBuy algoType={5} algoId={0} algoName="人氣商家" channel={2} nav={nav as never} />)
    await screen.findByTestId('selected-plan')
    fireEvent.click(await screen.findByRole('button', { name: 'select-date' }))

    await waitFor(() => expect(api.fetchAdHotQuote).toHaveBeenCalled())
    fireEvent.click(await screen.findByRole('button', { name: '確認訂單' }))
    fireEvent.click(await screen.findByRole('button', { name: '確認購買' }))

    await waitFor(() => expect(api.placeAdHotOrder).toHaveBeenCalledWith(expect.objectContaining({
      algoId: 95,
      expectedAmount: 18,
    })))
    expect(api.placeAdHotOrderV2).not.toHaveBeenCalled()
  })

  it('赠送天数为 0 时展示空状态行，不出现 0 天与输入框', async () => {
    paymentRule.mode = 'mixed'
    gift.fetchGiftAvailableDays.mockResolvedValue(0)
    render(<MerchantPopularBuy algoType={5} algoId={0} algoName="人氣商家" channel={2} nav={nav as never} />)
    await screen.findByTestId('selected-plan')
    fireEvent.click(await screen.findByRole('button', { name: 'select-date' }))
    const confirm = await screen.findByRole('button', { name: '確認訂單' })
    await waitFor(() => expect(confirm).toBeEnabled())
    fireEvent.click(confirm)

    const dialog = await screen.findByRole('dialog', { name: '確認訂單' })
    expect(within(dialog).getByText('暫無可用')).toBeInTheDocument()
    expect(dialog.querySelector('.ap-popular-gift-empty')).not.toBeNull()
    expect(dialog.querySelector('.ap-popular-gift-card')).toBeNull()
    expect(within(dialog).queryByRole('spinbutton')).toBeNull()
  })

  it('赠送天数可用时展示抵扣卡片：可用/本次使用/抵扣金额/剩余与折算说明', async () => {
    paymentRule.mode = 'mixed'
    gift.fetchGiftAvailableDays.mockResolvedValue(3)
    api.fetchAdHotInventory.mockResolvedValue(inventoryOf(95, '活力紅', { giftCashValue: 10 }))
    api.quoteAdHotOrder.mockResolvedValue({
      pricingId: 95,
      currencyCode: 'MOP',
      territoryCode: 'MO',
      contextVersion: '18',
      quotedPricingFingerprint: 'b'.repeat(64),
      originalAmount: 18,
      discountedAmount: 18,
      giftAmount: 10,
      actualAmount: 8,
    })
    render(<MerchantPopularBuy algoType={5} algoId={0} algoName="人氣商家" channel={2} nav={nav as never} />)
    await screen.findByTestId('selected-plan')
    fireEvent.click(await screen.findByRole('button', { name: 'select-date' }))
    const confirm = await screen.findByRole('button', { name: '確認訂單' })
    await waitFor(() => expect(confirm).toBeEnabled())
    fireEvent.click(confirm)

    const dialog = await screen.findByRole('dialog', { name: '確認訂單' })
    expect(within(dialog).getByText('可用 3 天')).toBeInTheDocument()
    expect(within(dialog).getByText('本次使用')).toBeInTheDocument()
    expect(within(dialog).getByText('抵扣金額')).toBeInTheDocument()
    expect(within(dialog).getByText('用後剩餘 2 天')).toBeInTheDocument()
    expect(within(dialog).getByText('每份贈送折算 MOP 10/天')).toBeInTheDocument()
    expect(within(dialog).getByText('折後日價 MOP 18.00，超出每份贈送折算價 MOP 10 的差額 MOP 8.00/天 由推廣金補足')).toBeInTheDocument()
    expect(dialog.querySelector('.ap-popular-gift-stat b')).toHaveTextContent('1 天')
    await waitFor(() => expect(dialog.querySelector('.ap-popular-gift-stat.is-deduct b')).toHaveTextContent('- MOP 10.00'))
  })

  it('switchable 模式下赠送天数为 0 时禁用赠送抵扣支付方式，可用时切换后展示卡片', async () => {
    gift.fetchGiftAvailableDays.mockResolvedValue(0)
    const { unmount } = render(<MerchantPopularBuy algoType={5} algoId={0} algoName="人氣商家" channel={2} nav={nav as never} />)
    await screen.findByTestId('selected-plan')
    fireEvent.click(await screen.findByRole('button', { name: 'select-date' }))
    const confirm = await screen.findByRole('button', { name: '確認訂單' })
    await waitFor(() => expect(confirm).toBeEnabled())
    fireEvent.click(confirm)
    const dialog = await screen.findByRole('dialog', { name: '確認訂單' })
    expect(within(dialog).getByRole('button', { name: '贈送天數抵扣' })).toBeDisabled()
    unmount()

    gift.fetchGiftAvailableDays.mockResolvedValue(3)
    render(<MerchantPopularBuy algoType={5} algoId={0} algoName="人氣商家" channel={2} nav={nav as never} />)
    await screen.findByTestId('selected-plan')
    fireEvent.click(await screen.findByRole('button', { name: 'select-date' }))
    const confirmGift = await screen.findByRole('button', { name: '確認訂單' })
    await waitFor(() => expect(confirmGift).toBeEnabled())
    fireEvent.click(confirmGift)
    const giftDialog = await screen.findByRole('dialog', { name: '確認訂單' })
    const giftButton = within(giftDialog).getByRole('button', { name: '贈送天數抵扣' })
    expect(giftButton).toBeEnabled()
    fireEvent.click(giftButton)
    await waitFor(() => expect(within(giftDialog).getByText('可用 3 天')).toBeInTheDocument())
  })

  it('梯度折扣未达标时展示最近一档加量引导', async () => {
    render(<MerchantPopularBuy algoType={5} algoId={0} algoName="人氣商家" channel={2} nav={nav as never} />)
    await screen.findByTestId('selected-plan')
    fireEvent.click(await screen.findByRole('button', { name: 'select-date' }))
    const confirm = await screen.findByRole('button', { name: '確認訂單' })
    await waitFor(() => expect(confirm).toBeEnabled())
    fireEvent.click(confirm)
    const dialog = await screen.findByRole('dialog', { name: '確認訂單' })
    expect(within(dialog).getByText('梯度折扣')).toBeInTheDocument()
    expect(within(dialog).getByText('優惠金額')).toBeInTheDocument()
    expect(within(dialog).getByText('再買 2 天可享 9 折優惠')).toBeInTheDocument()
  })

  it('梯度折扣达标时展示已享受折扣，未配置时展示空状态「無」', async () => {
    const days = ['2026-12-26', '2026-12-27', '2026-12-28']
    const cells = days.map((bizDate) => ({
      bizDate,
      skinName: '活力紅',
      templateKey: 'small_red',
      displayMode: 'small',
      price: 18,
      tier: 'classic',
      status: 'available',
    }))
    api.fetchAdHotInventory.mockResolvedValue(inventoryOf(95, '活力紅', { cells }))
    const { unmount } = render(<MerchantPopularBuy algoType={5} algoId={0} algoName="人氣商家" channel={2} nav={nav as never} />)
    await screen.findByTestId('selected-plan')
    for (const day of days) {
      fireEvent.click(await screen.findByRole('button', { name: `date:${day}` }))
    }
    const confirm = await screen.findByRole('button', { name: '確認訂單' })
    await waitFor(() => expect(confirm).toBeEnabled())
    fireEvent.click(confirm)
    const dialog = await screen.findByRole('dialog', { name: '確認訂單' })
    expect(within(dialog).getByText('已享受 9 折優惠')).toBeInTheDocument()
    expect(within(dialog).queryByText(/再買/)).toBeNull()
    unmount()

    api.fetchAdHotPricingList.mockResolvedValue({
      records: [{ ...pricing(95, '新版人氣商家', '活力紅'), discountEnabled: false, discountTiers: '' }],
      total: 1,
    })
    api.fetchAdHotInventory.mockResolvedValue(inventoryOf(95, '活力紅', { discountEnabled: false, discountTiers: '' }))
    render(<MerchantPopularBuy algoType={5} algoId={0} algoName="人氣商家" channel={2} nav={nav as never} />)
    await screen.findByTestId('selected-plan')
    fireEvent.click(await screen.findByRole('button', { name: 'select-date' }))
    const confirmNoTier = await screen.findByRole('button', { name: '確認訂單' })
    await waitFor(() => expect(confirmNoTier).toBeEnabled())
    fireEvent.click(confirmNoTier)
    const emptyDialog = await screen.findByRole('dialog', { name: '確認訂單' })
    expect(within(emptyDialog).getByText('無')).toBeInTheDocument()
    expect(within(emptyDialog).queryByText(/再買/)).toBeNull()
  })
})
