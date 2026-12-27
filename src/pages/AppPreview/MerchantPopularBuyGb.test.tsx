/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */

/**
 * 團購到店人氣商家購買頁 · 定向用例
 *
 * 验收重点是「与到家商户通隔离」这件事本身：
 * 1. 定价取数必须带上团购到店频道（channel=4），外卖定价行不得进入本页；
 * 2. 页面类名走独立的 ap-popular-gb-* 一套，不渲染到家副本的容器类；
 * 3. 金额仍以服务端报价为准并走 v2 幂等下单（与到家共用契约但代码路径独立）。
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '@/i18n'
import MerchantPopularBuyGb from './MerchantPopularBuyGb'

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
const switcher = vi.hoisted(() => vi.fn())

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
    adCatalog: { scope: 'group-buy' },
  }),
}))
vi.mock('./MerchantStorePicker', () => ({ readCurrentStore: () => null }))
vi.mock('./useAppToast', () => ({ useAppToast: () => ({ showToast: vi.fn(), toastNode: null }) }))
vi.mock('./MerchantPricingSwitcher', () => ({
  default: (props: {
    options: Array<{ id: number; name: string }>
    selectedId: number | null
    onSelect: (id: number) => void
    onOpenAll: () => void
    preview?: { channel: number; businessChannel?: string }
  }) => {
    switcher(props)
    return <div>
      <span data-testid="selected-plan">{props.options.find((option) => option.id === props.selectedId)?.name}</span>
      <span data-testid="preview-channel">{props.preview?.channel}</span>
      {props.options.length > 1 && <button type="button" onClick={props.onOpenAll}>選擇推廣</button>}
      {props.options.map((option) => <button key={option.id} type="button" onClick={() => props.onSelect(option.id)}>{option.name}</button>)}
    </div>
  },
}))
vi.mock('./AdExampleBanner', () => ({ MerchantAdChoice: ({ name }: { name: string }) => <span>{name}</span> }))
vi.mock('../Recommend/WaterfallAdd/SkinTemplatePreview', () => ({
  default: () => <div data-testid="skin-preview" />,
}))
vi.mock('./MerchantMonthCalendar', () => ({
  default: ({ dateCells, onToggleDate }: { dateCells: Array<{ bizDate: string }>; onToggleDate: (date: string) => void }) => (
    <div>
      <button type="button" onClick={() => onToggleDate(dateCells[0]?.bizDate ?? '2026-12-26')}>select-date</button>
    </div>
  ),
}))
vi.mock('./MerchantDateRangeSheet', () => ({ default: () => null, MerchantPurchaseDates: () => null }))
vi.mock('../_shared/ad-promotion/ExcludedWeekdayPicker', () => ({ default: () => null }))
vi.mock('../_shared/ad-promotion/AdRefundNotice', () => ({ default: () => null }))

const nav = { push: vi.fn(), back: vi.fn(), reset: vi.fn(), replace: vi.fn(), replaceAll: vi.fn() }

/** 团购到店定价行：channel=4（RecommendChannel.GROUP_BUY） */
function gbPricing(id: number, adName: string, skinName: string) {
  return {
    id,
    algoId: null,
    adName,
    pricingNo: `DJRQ${id}`,
    brand: 'flashBee',
    channel: 4,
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

/** 外卖到家定价行：同品牌同启用，但频道是外卖，团购页必须把它挡掉 */
function deliveryPricing(id: number, adName: string, skinName: string) {
  return { ...gbPricing(id, adName, skinName), channel: 2 }
}

function inventoryOf(pricingId: number, skinName: string) {
  return {
    algoId: pricingId,
    presaleDays: 30,
    refundEnabled: 1,
    discountEnabled: true,
    discountMode: 'shared',
    discountTiers: '[{"minDays":3,"discount":90}]',
    skinSoldCounts: { [skinName]: 128 },
    cells: [{
      bizDate: '2026-12-26',
      skinName,
      templateKey: 'small_red',
      displayMode: 'small',
      price: 18,
      tier: 'classic',
      status: 'available',
    }],
  }
}

const GROUP_BUY_CHANNEL = 4

describe('MerchantPopularBuyGb 团购到店人气商家购买页', () => {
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
      records: [gbPricing(95, '團購人氣商家', '活力紅'), deliveryPricing(77, '外賣人氣商家', '外線皮膚')],
      total: 2,
    })
    api.fetchAdHotInventory.mockImplementation((pricingId: number) => Promise.resolve(inventoryOf(pricingId, '活力紅')))
    api.quoteAdHotOrder.mockResolvedValue({
      pricingId: 95,
      currencyCode: 'MOP',
      territoryCode: 'MO',
      contextVersion: '18',
      quotedPricingFingerprint: 'c'.repeat(64),
      originalAmount: 18,
      discountedAmount: 18,
      giftAmount: 0,
      actualAmount: 18,
    })
    api.placeAdHotOrderV2.mockResolvedValue({ orderNo: 'ORDER-GB-POPULAR-1' })
    finance.fetchFinAccountBalance.mockResolvedValue({ virtualBalance: 1000 })
    gift.fetchGiftAvailableDays.mockResolvedValue(0)
  })

  it('定价只取团购到店频道，外卖行不得混入本页', async () => {
    render(<MerchantPopularBuyGb algoType={5} algoId={0} algoName="人氣商家" channel={GROUP_BUY_CHANNEL} nav={nav as never} />)
    expect(await screen.findByTestId('selected-plan')).toHaveTextContent('團購人氣商家')
    expect(api.fetchAdHotPricingList).toHaveBeenCalledWith(expect.objectContaining({ channel: GROUP_BUY_CHANNEL, brand: 'flashBee', status: 1 }))
    // 外賣定價行（channel=2）被频道锁死挡在门外，只剩团购那一条，连「全部方案」入口都不该出现
    expect(screen.queryByText('外賣人氣商家')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '選擇推廣' })).not.toBeInTheDocument()
  })

  it('售卖口径锁定团购，示例卡读团购那一行展示配置', async () => {
    render(<MerchantPopularBuyGb algoType={5} algoId={0} algoName="人氣商家" channel={GROUP_BUY_CHANNEL} nav={nav as never} />)
    await screen.findByTestId('selected-plan')
    expect(api.setAdSalesListContext).toHaveBeenCalledWith({ salesChannel: 2 })
    // 展示配置频道：团购=2（壳内 sales 语义），不是外卖的 1
    expect(screen.getByTestId('preview-channel')).toHaveTextContent('2')
    expect(switcher.mock.calls[0][0].memoryKey).toContain('popular-gb-pricing')
  })

  it('渲染团购副本独立类名，不复用到家容器', async () => {
    const { container } = render(
      <MerchantPopularBuyGb algoType={5} algoId={0} algoName="人氣商家" channel={GROUP_BUY_CHANNEL} nav={nav as never} />,
    )
    await screen.findByTestId('selected-plan')
    expect(container.querySelector('.ap-popular-gb-skin-section')).not.toBeNull()
    expect(container.querySelector('.ap-popular-gb-preview')).not.toBeNull()
    expect(container.querySelector('.ap-popular-skin-section')).toBeNull()
    expect(container.querySelector('.ap-popular-preview')).toBeNull()
    expect(screen.getByRole('tab', { name: '活力紅' })).toBeInTheDocument()
    expect(await screen.findByText('已售 128 單')).toBeInTheDocument()
  })

  it('金额取服务端报价并以 v2 指纹幂等下单', async () => {
    render(<MerchantPopularBuyGb algoType={5} algoId={0} algoName="人氣商家" channel={GROUP_BUY_CHANNEL} nav={nav as never} />)
    await screen.findByTestId('selected-plan')
    fireEvent.click(await screen.findByRole('button', { name: 'select-date' }))

    await waitFor(() => expect(api.quoteAdHotOrder).toHaveBeenCalledWith(expect.objectContaining({
      algoId: 95,
      pricingId: 95,
      groupCode: 'G1',
      storeCode: 'S1',
      cells: [{ bizDate: '2026-12-26', skinName: '活力紅' }],
      brand: 'flashBee',
    }), expect.any(AbortSignal)))

    fireEvent.click(await screen.findByRole('button', { name: '確認訂單' }))
    expect(await screen.findByText('應付金額')).toBeInTheDocument()
    fireEvent.click(await screen.findByRole('button', { name: '確認購買' }))

    await waitFor(() => expect(api.placeAdHotOrderV2).toHaveBeenCalledWith(expect.objectContaining({
      algoId: 95,
      pricingId: 95,
      quotedPricingFingerprint: 'c'.repeat(64),
      expectedAmount: '18.00',
      clientRequestId: expect.any(String),
    })))
    await waitFor(() => expect(nav.replaceAll).toHaveBeenCalledWith([
      { key: 'home' },
      expect.objectContaining({ key: 'success', orderNo: 'ORDER-GB-POPULAR-1' }),
    ]))
  })

  it('账单上下文未就绪时回落 legacy 试算与下单', async () => {
    billing.status = 'legacy'
    api.fetchAdHotQuote.mockResolvedValue({
      pricingId: 95, skinName: '活力紅', days: 1, discountSource: 'none', matchedMinDays: null,
      discountPercent: 100, unitPrice: 18, originalAmount: 18, discountedAmount: 18,
      giftDays: 0, giftAmount: 0, actualAmount: 18,
    })
    api.placeAdHotOrder.mockResolvedValue({ orderNo: 'ORDER-GB-POPULAR-2' })
    render(<MerchantPopularBuyGb algoType={5} algoId={0} algoName="人氣商家" channel={GROUP_BUY_CHANNEL} nav={nav as never} />)
    await screen.findByTestId('selected-plan')
    fireEvent.click(await screen.findByRole('button', { name: 'select-date' }))
    await waitFor(() => expect(api.fetchAdHotQuote).toHaveBeenCalled())
    fireEvent.click(await screen.findByRole('button', { name: '確認訂單' }))
    fireEvent.click(await screen.findByRole('button', { name: '確認購買' }))
    await waitFor(() => expect(api.placeAdHotOrder).toHaveBeenCalledWith(expect.objectContaining({
      algoId: 95, expectedAmount: 18,
    })))
    expect(api.placeAdHotOrderV2).not.toHaveBeenCalled()
  })

  it('团购侧没有可用定价时给出明确空态而不是报错', async () => {
    api.fetchAdHotPricingList.mockResolvedValue({ records: [deliveryPricing(77, '外賣人氣商家', '外線皮膚')], total: 1 })
    render(<MerchantPopularBuyGb algoType={5} algoId={0} algoName="人氣商家" channel={GROUP_BUY_CHANNEL} nav={nav as never} />)
    expect(await screen.findByText('團購到店暫未配置可購買的人氣商家')).toBeInTheDocument()
    expect(api.fetchAdHotInventory).not.toHaveBeenCalled()
  })
})
