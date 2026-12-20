/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
import type { ReactNode } from 'react'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { createInstance } from 'i18next'
import { I18nextProvider } from 'react-i18next'
import type { StoreItem } from '@/api/store'
import zhTW from '@/i18n/locales/zh-TW.json'
import en from '@/i18n/locales/en.json'
import TrafficPackagePicker from './TrafficPackagePicker'

const api = vi.hoisted(() => ({
  fetchAdAlgorithms: vi.fn(), placeAdTrafficOrder: vi.fn(), loadTrafficChannelPricing: vi.fn(),
  fetchStores: vi.fn(), fetchGiftAvailableDays: vi.fn(), fetchFinAccountBalance: vi.fn(),
}))
vi.mock('@/api/adPromotion', () => ({ fetchAdAlgorithms: api.fetchAdAlgorithms, placeAdTrafficOrder: api.placeAdTrafficOrder }))
vi.mock('../_shared/ad-promotion/trafficPricing', () => ({ loadTrafficChannelPricing: api.loadTrafficChannelPricing }))
vi.mock('@/api/store', () => ({ fetchStores: api.fetchStores }))
vi.mock('@/api/gift', () => ({ fetchGiftAvailableDays: api.fetchGiftAvailableDays }))
vi.mock('@/api/finance', () => ({ fetchFinAccountBalance: api.fetchFinAccountBalance }))
vi.mock('@/hooks/usePaymentRule', () => ({ usePaymentRule: () => ({ mode: 'promo_only', mixedPayment: false, switchable: false }) }))
// 下拉用原生选项隔离浮层定位；日期弹窗、单选、确认与真实页面状态逻辑保持原实现。
vi.mock('antd', async importOriginal => ({
  ...await importOriginal<typeof import('antd')>(),
  Select: ({ options = [], value, onChange, disabled, 'aria-label': label }: {
    options?: Array<{ value: string | number; label: ReactNode }>; value?: string | number | null
    onChange?: (value: string | number) => void; disabled?: boolean; 'aria-label'?: string
  }) => <select aria-label={label} value={value ?? ''} disabled={disabled} onChange={event => {
    const option = options.find(item => String(item.value) === event.target.value)
    if (option) onChange?.(option.value)
  }}><option value="" />{options.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}</select>,
}))
const i18n = createInstance()
void i18n.init({ lng: 'zh-TW', fallbackLng: 'en', initAsync: false,
  resources: { 'zh-TW': { adSales: zhTW.adSales, common: zhTW.common, merchantApp: zhTW.merchantApp }, en: { adSales: en.adSales, common: en.common, merchantApp: en.merchantApp } },
  interpolation: { escapeValue: false } })
const store = { id: 1, storeCode: 'S1', storeName: '測試門店', brand: 'flashBee', groupCode: 'G1', mainPeriod: 1, bdList: [] }
const copy = zhTW.adSales.trafficTiming

async function mount() {
  const view = render(<MemoryRouter><I18nextProvider i18n={i18n}>
    <TrafficPackagePicker allowedChannels={[1]} entryLine="delivery" />
  </I18nextProvider></MemoryRouter>)
  await waitFor(() => expect(screen.getByRole('option', { name: '測試投流（DJTL0001）' })).toBeInTheDocument())
  const combos = screen.getAllByRole('combobox')
  fireEvent.change(combos[2], { target: { value: '101' } })
  fireEvent.change(combos[3], { target: { value: 'S1' } })
  fireEvent.click(screen.getByRole('button', { name: new RegExp(`${zhTW.adSales.searchQuery}$`) }))
  await screen.findByText('體驗包')
  fireEvent.click(screen.getByText('體驗包'))
  return view
}
const schedule = () => within(screen.getByRole('region', { name: copy.title }))
const chooseDate = () => {
  fireEvent.click(schedule().getByRole('radio', { name: copy.custom }))
  fireEvent.click(schedule().getByRole('button', { name: /選擇投流日期/ }))
  return screen.getByRole('dialog', { name: copy.chooseDate })
}

beforeEach(async () => {
  vi.clearAllMocks()
  vi.spyOn(Date, 'now').mockReturnValue(new Date(2026, 11, 18, 12, 10).getTime())
  api.fetchAdAlgorithms.mockResolvedValue({ records: [{ id: 11, algoType: 15, algoName: '投流' }], total: 1 })
  api.loadTrafficChannelPricing.mockResolvedValue([{
    pricingId: 101, pricingNo: 'DJTL0001', adName: '測試投流', algoId: 11, brand: 'flashBee', bizChannel: '1',
    tiers: [{ id: '5', name: '體驗包', impressions: 1000, price: 200, onSale: true, sort: 1 }],
    ladder: [], customMinQty: 100, customStep: 100,
  }])
  api.fetchStores.mockResolvedValue({ records: [store], total: 1 })
  api.fetchGiftAvailableDays.mockResolvedValue(0)
  api.fetchFinAccountBalance.mockResolvedValue({ virtualBalance: 1000 })
  api.placeAdTrafficOrder.mockResolvedValue({ orderNo: 'ORDER-TEST' })
  await i18n.changeLanguage('zh-TW')
})
afterEach(() => vi.restoreAllMocks())

describe('后台投流购买·投放时机', () => {
  it('先显示时段再显示起投方式，切换自定义不自动弹窗，今天过起投时刻显示不可预约', async () => {
    await mount()
    fireEvent.click(schedule().getByRole('radio', { name: copy.custom }))
    expect(screen.queryByRole('dialog', { name: copy.chooseDate })).not.toBeInTheDocument()
    fireEvent.click(schedule().getByRole('button', { name: /選擇投流日期/ }))
    const dialog = within(screen.getByRole('dialog', { name: copy.chooseDate }))
    expect(dialog.getByRole('button', { name: /今天.*12\/18.*不可預約/ })).toBeDisabled()
    expect(dialog.queryByText('已開始')).not.toBeInTheDocument()
    expect(dialog.getByText(copy.dateRule)).toBeInTheDocument()
  })

  it('修改日期草稿后关闭不覆盖已确认日期，切换时段不串用另一时段的安排', async () => {
    await mount()
    let dialog = within(chooseDate())
    fireEvent.click(dialog.getByRole('button', { name: /12\/20/ }))
    fireEvent.click(dialog.getByRole('button', { name: copy.confirmDate }))
    expect(schedule().getByRole('button', { name: /2026-12-20/ })).toBeInTheDocument()
    fireEvent.click(schedule().getByRole('button', { name: /2026-12-20/ }))
    dialog = within(screen.getByRole('dialog', { name: copy.chooseDate }))
    fireEvent.click(dialog.getByRole('button', { name: /12\/21/ }))
    fireEvent.click(dialog.getByRole('button', { name: /取\s*消/ }))
    expect(schedule().getByRole('button', { name: /2026-12-20/ })).toBeInTheDocument()
    fireEvent.click(schedule().getByRole('radio', { name: copy.allDay }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(schedule().queryByRole('button', { name: /2026-12-20/ })).not.toBeInTheDocument()
    fireEvent.click(schedule().getByRole('radio', { name: copy.business }))
    expect(schedule().getByRole('button', { name: /2026-12-20/ })).toBeInTheDocument()
  })

  it('主营自定义日期按现有日期契约下单，集团门店与频道入口不丢失', async () => {
    await mount()
    const dialog = within(chooseDate())
    fireEvent.click(dialog.getByRole('button', { name: /12\/20/ }))
    fireEvent.click(dialog.getByRole('button', { name: copy.confirmDate }))
    fireEvent.click(screen.getByRole('button', { name: new RegExp(`${zhTW.adSales.payButton}$`) }))
    const confirmation = within(screen.getByRole('dialog', { name: zhTW.adSales.confirmOrder }))
    expect(confirmation.getByText(/2026-12-20.*06:00/)).toBeInTheDocument()
    fireEvent.click(confirmation.getByRole('button', { name: zhTW.adSales.confirmPay }))
    await waitFor(() => expect(api.placeAdTrafficOrder).toHaveBeenCalledOnce())
    expect(api.placeAdTrafficOrder).toHaveBeenCalledWith(expect.objectContaining({
      pricingId: 101, tierId: 5, deliverySlot: 'business', promoStartDate: '2026-12-20',
      entryLine: 'delivery', groupCode: 'G1', storeCode: 'S1',
    }))
  })

  it('全天自定义时刻严格晚于一小时，并随日期一同提交真实订单', async () => {
    await mount()
    fireEvent.click(schedule().getByRole('radio', { name: copy.allDay }))
    fireEvent.click(schedule().getByRole('radio', { name: /自定義日期/ }))
    fireEvent.click(schedule().getByRole('button', { name: /選擇日期與時刻/ }))
    const dialog = within(screen.getByRole('dialog', { name: copy.chooseTimeTitle }))
    const time = dialog.getByRole('combobox', { name: copy.timeLabel })
    expect(within(time).queryByRole('option', { name: '13:00' })).not.toBeInTheDocument()
    expect(within(time).getByRole('option', { name: '13:30' })).toBeInTheDocument()
    fireEvent.click(dialog.getByRole('button', { name: copy.savePreview }))
    expect(screen.getByRole('button', { name: new RegExp(`${zhTW.adSales.payButton}$`) })).toBeEnabled()
    fireEvent.click(screen.getByRole('button', { name: new RegExp(`${zhTW.adSales.payButton}$`) }))
    const confirmation = within(screen.getByRole('dialog', { name: zhTW.adSales.confirmOrder }))
    expect(confirmation.getByText(/2026-12-18.*13:30/)).toBeInTheDocument()
    fireEvent.click(confirmation.getByRole('button', { name: zhTW.adSales.confirmPay }))
    await waitFor(() => expect(api.placeAdTrafficOrder).toHaveBeenCalledWith(expect.objectContaining({
      promoStartAt: '2026-12-18T13:30:00', promoStartDate: '2026-12-18', deliverySlot: 'allday',
    })))
  })

  it('主营业时段未配置时不能预约，全天立即仍可正常选择', async () => {
    api.fetchStores.mockResolvedValue({ records: [{ ...store, mainPeriod: null } as unknown as StoreItem], total: 1 })
    await mount()
    fireEvent.click(schedule().getByRole('radio', { name: copy.custom }))
    expect(schedule().getByRole('button', { name: /選擇投流日期/ })).toBeDisabled()
    fireEvent.click(schedule().getByRole('radio', { name: copy.allDay }))
    fireEvent.click(schedule().getByRole('radio', { name: copy.immediate }))
    expect(screen.getByRole('button', { name: new RegExp(`${zhTW.adSales.payButton}$`) })).toBeEnabled()
  })
})

describe('后台投流购买·折扣与优惠期', () => {
  it.each(['unlimited', 'limited'] as const)('折扣模式 %s：徽标与优惠期正常显示，优惠期置于折合单价之后', async discountTimeMode => {
    api.loadTrafficChannelPricing.mockResolvedValue([{
      pricingId: 101, pricingNo: 'DJTL0001', adName: '測試投流', algoId: 11, brand: 'flashBee', bizChannel: '1',
      tiers: [{ id: '5', name: '體驗包', impressions: 1000, price: 200, onSale: true, sort: 1,
        discountEnabled: true, discount: 8, discountTimeMode, discountStartDate: '2026-12-18', discountEndDate: '2026-12-31' }],
      ladder: [], customMinQty: 100, customStep: 100,
    }])
    await mount()
    const packageSection = screen.getByText(zhTW.adSales.trafficPackageSelectTitle).closest<HTMLElement>('.ant-card')
    if (!packageSection) throw new Error('找不到选择流量包区域')
    const card = within(packageSection).getByText('體驗包').parentElement?.parentElement
    if (!card) throw new Error('找不到流量包卡片')
    const tier = within(card)
    expect(tier.getByText('8折')).toBeInTheDocument()
    if (discountTimeMode === 'limited') {
      expect(tier.getByText('限時')).toBeInTheDocument()
      expect(tier.getByText('優惠期')).toBeInTheDocument()
      expect(tier.getByText('12/18–12/31')).toBeInTheDocument()
      const unit = tier.getByText(/折合單價/)
      const date = card.querySelector('.ad-purchase-discount-date')
      if (!date) throw new Error('找不到优惠期')
      expect(unit.compareDocumentPosition(date) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    } else {
      expect(tier.queryByText('限時')).not.toBeInTheDocument()
      expect(tier.queryByText('優惠期')).not.toBeInTheDocument()
    }
  })

  it('限时折扣日期为空时不渲染无意义的优惠期', async () => {
    api.loadTrafficChannelPricing.mockResolvedValue([{
      pricingId: 101, pricingNo: 'DJTL0001', adName: '測試投流', algoId: 11, brand: 'flashBee', bizChannel: '1',
      tiers: [{ id: '5', name: '體驗包', impressions: 1000, price: 200, onSale: true, sort: 1,
        discountEnabled: true, discount: 8, discountTimeMode: 'limited' }],
      ladder: [], customMinQty: 100, customStep: 100,
    }])
    await mount()
    expect(screen.getByText('限時')).toBeInTheDocument()
    expect(screen.queryByText('優惠期')).not.toBeInTheDocument()
  })
})
