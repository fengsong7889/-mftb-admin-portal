/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分，完整许可见根目录 LICENSE。
 */
import type { ReactNode } from 'react'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { createInstance } from 'i18next'
import { I18nextProvider } from 'react-i18next'
import zhTW from '@/i18n/locales/zh-TW.json'
import en from '@/i18n/locales/en.json'
import TimeSlotAdPicker from './TimeSlotAdPicker'

const api = vi.hoisted(() => ({ pricings: vi.fn(), stores: vi.fn(), account: vi.fn(), purchased: vi.fn(), order: vi.fn() }))
vi.mock('@/api/adPromotion', () => ({ fetchAdTimeSlotPricingList: api.pricings, fetchAdTimeSlotPurchasedCells: api.purchased,
  placeAdTimeSlotOrder: api.order }))
vi.mock('@/api/store', () => ({ fetchStores: api.stores }))
vi.mock('@/api/finance', () => ({ fetchFinAccountBalance: api.account }))
vi.mock('antd', async importOriginal => ({
  ...await importOriginal<typeof import('antd')>(),
  Select: ({ options = [], value, onChange, disabled }: {
    options?: Array<{ value: string | number; label: ReactNode }>; value?: string | number
    onChange?: (value: string | number) => void; disabled?: boolean
  }) => <select value={value ?? ''} disabled={disabled} onChange={event => {
    const option = options.find(item => String(item.value) === event.target.value)
    if (option) onChange?.(option.value)
  }}><option value="" />{options.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}</select>,
}))
const i18n = createInstance()
void i18n.init({ lng: 'zh-TW', fallbackLng: 'en', initAsync: false,
  resources: { 'zh-TW': { translation: zhTW, adSales: zhTW.adSales, common: zhTW.common, merchantApp: zhTW.merchantApp },
    en: { translation: en, adSales: en.adSales, common: en.common, merchantApp: en.merchantApp } },
  interpolation: { escapeValue: false } })
const pricing = { id: 201, adName: '外賣時段推廣', brand: 'flashBee', channel: 2, status: 1, presaleDays: 7,
  slots: [{ slotKey: 'lunch', slotName: '午餐', price: 200, discountEnabled: true, discount: 8,
    discountTimeMode: 'limited', discountStartDate: '2026-12-18', discountEndDate: '2026-12-31' }] }
async function mount() {
  render(<MemoryRouter><I18nextProvider i18n={i18n}><TimeSlotAdPicker /></I18nextProvider></MemoryRouter>)
  await waitFor(() => expect(screen.getByRole('option', { name: '外賣時段推廣' })).toBeInTheDocument())
  const combos = screen.getAllByRole('combobox')
  fireEvent.change(combos[0], { target: { value: 'flashBee' } })
  fireEvent.change(combos[1], { target: { value: '2' } })
  fireEvent.change(combos[2], { target: { value: '201' } })
  fireEvent.change(combos[3], { target: { value: 'S1' } })
  fireEvent.click(screen.getByRole('button', { name: /查\s*詢$/ }))
  const name = await screen.findByText('午餐')
  const card = name.parentElement?.parentElement
  if (!card) throw new Error('找不到推荐时段卡片')
  return within(card)
}
beforeEach(async () => {
  vi.clearAllMocks()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 19, 12))
  api.pricings.mockResolvedValue({ records: [pricing], total: 1 })
  api.stores.mockResolvedValue({ records: [{ id: 1, storeCode: 'S1', storeName: '測試門店', groupCode: 'G1', bdList: [] }], total: 1 })
  api.account.mockResolvedValue({ virtualBalance: 1000 })
  api.purchased.mockResolvedValue([])
  await i18n.changeLanguage('zh-TW')
})
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })

describe('后台时段推荐购买·限时折扣', () => {
  it('限时折扣显示时钟徽标、优惠期和折后价格', async () => {
    const card = await mount()
    expect(card.getByText('限時')).toBeInTheDocument()
    expect(card.getByText('8折')).toBeInTheDocument()
    expect(card.getByText('優惠期')).toBeInTheDocument()
    expect(card.getByText('12/18–12/31')).toBeInTheDocument()
    expect(card.getByText('MOP 160.00/天')).toBeInTheDocument()
    expect(api.order).not.toHaveBeenCalled()
  })

  it('普通折扣不显示限时或优惠期标签', async () => {
    api.pricings.mockResolvedValue({ records: [{ ...pricing, slots: [{ ...pricing.slots[0], discountTimeMode: 'unlimited' }] }], total: 1 })
    const card = await mount()
    expect(card.getByText('8折')).toBeInTheDocument()
    expect(card.queryByText('限時')).not.toBeInTheDocument()
    expect(card.queryByText('優惠期')).not.toBeInTheDocument()
  })

  it('限时优惠日期为空不崩溃，也不展示无意义日期', async () => {
    api.pricings.mockResolvedValue({ records: [{ ...pricing,
      slots: [{ ...pricing.slots[0], discountStartDate: null, discountEndDate: null }] }], total: 1 })
    const card = await mount()
    expect(card.getByText('限時')).toBeInTheDocument()
    expect(card.queryByText('優惠期')).not.toBeInTheDocument()
  })
})
