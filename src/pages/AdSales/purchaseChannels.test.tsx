/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属作者个人所有的专有软件，完整许可见仓库根目录 LICENSE。
 */
import type { ReactNode } from 'react'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import PopularSkinPicker from './PopularSkinPicker'
import PopularSkinPickerGb from './PopularSkinPickerGb'
import GoldenSignboardLabelPicker from './GoldenSignboardLabelPicker'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'zh-TW' } }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}))
vi.mock('@/hooks/usePaymentRule', () => ({ usePaymentRule: () => ({ mixedPayment: false, switchable: false, mode: 'promo_only' }) }))
vi.mock('@/api/store', () => ({ fetchStores: () => Promise.resolve({ records: [] }) }))
vi.mock('@/api/adPromotion', async original => ({
  ...await original<typeof import('@/api/adPromotion')>(),
  fetchAdHotPricingList: () => Promise.resolve({ records: [
    { id: 1, adName: 'DL', channel: 2, skins: [{ skinName: 's' }] },
    { id: 2, adName: 'SM', channel: 3, skins: [{ skinName: 's' }] },
    { id: 3, adName: 'GB', channel: 4, skins: [{ skinName: 's' }] },
  ] }),
  fetchAdSignboardPricingList: () => Promise.resolve({ records: [
    { id: 1, algoId: 10, adName: 'DL', channel: 2 },
    { id: 2, algoId: 11, adName: 'GB', channel: 4 },
  ] }),
}))
// 原生选择器仅替换 antd 的弹出层，保留页面真实候选、级联状态与数据过滤逻辑。
vi.mock('antd', () => {
  const Wrap = ({ children }: { children?: ReactNode }) => <div>{children}</div>
  const Select = ({ options = [], value, onChange, disabled }: {
    options?: Array<{ label: ReactNode; value: string | number }>; value?: string | number | null
    onChange?: (value: string | number) => void; disabled?: boolean
  }) => <select disabled={disabled} value={value ?? ''} onChange={e => {
    const option = options.find(item => String(item.value) === e.target.value)
    if (option) onChange?.(option.value)
  }}><option value="" />{options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select>
  return {
    Form: Object.assign(Wrap, { Item: Wrap }), Select, Card: Wrap, Space: Wrap, Tag: Wrap,
    Button: Wrap, InputNumber: Wrap, Switch: Wrap,
    Radio: Object.assign(Wrap, { Group: Wrap, Button: Wrap }),
    DatePicker: Object.assign(Wrap, { RangePicker: Wrap }),
    Empty: Object.assign(Wrap, { PRESENTED_IMAGE_SIMPLE: null }), Modal: () => null,
    message: { error: vi.fn(), warning: vi.fn(), success: vi.fn() },
  }
})

function mount(page: ReactNode) { render(<MemoryRouter>{page}</MemoryRouter>) }
function channels() {
  return within(screen.getAllByRole('combobox')[1]).getAllByRole('option')
    .map(option => (option as HTMLOptionElement).value).filter(Boolean)
}

describe('购买频道与入口业务线隔离', () => {
  it('外卖人气商家只展示外卖和超市，不泄露团购', async () => {
    mount(<PopularSkinPicker />)
    expect(channels()).toEqual(['2', '3'])
    fireEvent.change(screen.getAllByRole('combobox')[0], { target: { value: 'shanfeng' } })
    fireEvent.change(screen.getAllByRole('combobox')[1], { target: { value: '2' } })
    await waitFor(() => expect(screen.getByRole('option', { name: 'DL' })).toBeInTheDocument())
    expect(screen.queryByRole('option', { name: 'GB' })).not.toBeInTheDocument()
  })
  it('团购人气商家只有团购，接口误回外卖记录也不会进入候选', async () => {
    mount(<PopularSkinPickerGb />)
    expect(channels()).toEqual(['4'])
    fireEvent.change(screen.getAllByRole('combobox')[0], { target: { value: 'shanfeng' } })
    await waitFor(() => expect(screen.getByRole('option', { name: 'GB' })).toBeInTheDocument())
    expect(screen.queryByRole('option', { name: 'DL' })).not.toBeInTheDocument()
    expect(screen.queryByRole('option', { name: 'SM' })).not.toBeInTheDocument()
  })
  it('金字招牌默认外卖业务线，可显式收窄到团购业务线', () => {
    mount(<GoldenSignboardLabelPicker />)
    expect(channels()).toEqual(['2', '3'])
  })
  it('金字招牌团购入口不展示外卖或超市', () => {
    mount(<GoldenSignboardLabelPicker allowedChannels={[4]} />)
    expect(channels()).toEqual(['4'])
  })
})
