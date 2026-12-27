/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 團購到店人氣商家定價表單 —— 業務頻道必須「鎖定且有值」
 *
 * 回歸成因（2026-12-26 實測）：本欄下拉只允許團購到店一個值，但歷史實現只有 disabled、
 * 沒有 initialValue，而回填邏輯只在編輯/詳情態執行。新增態因此一直是空值：
 * 要麼被 required 校驗擋住保存，要麼落庫 channel=NULL —— 外賣與團購兩側列表都查不到這一行，
 * APP 團購頻道也就永遠不出人氣商家入口。
 */
import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import PopularSkinPricingGb from './PopularSkinPricingGb'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'zh-TW' } }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}))
vi.mock('antd', async importOriginal => ({
  ...await importOriginal<typeof import('antd')>(),
  message: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
}))
vi.mock('@/api/adPromotion', async importOriginal => ({
  ...await importOriginal<typeof import('@/api/adPromotion')>(),
  fetchAdHotPricingDetail: vi.fn(),
  createAdHotPricing: vi.fn(),
  updateAdHotPricing: vi.fn(),
}))
// 非被测点：皮膚卡、示例圖上傳、退款卡只負責渲染大塊表單
vi.mock('./SkinTemplateSection', () => ({ default: () => null }))
vi.mock('../../_shared/ad-promotion/PricingExampleImageUpload', () => ({ default: () => null }))
vi.mock('./components/AdRefundConfigCard', async importOriginal => ({
  ...await importOriginal<typeof import('./components/AdRefundConfigCard')>(),
  default: () => null,
}))

const renderForm = () => render(
  <MemoryRouter initialEntries={['/promotion-waterfall-add?type=5&module=groupBuy']}>
    <Routes>
      <Route path="/promotion-waterfall-add" element={<PopularSkinPricingGb />} />
    </Routes>
  </MemoryRouter>,
)

/** 只看業務頻道那一格：其他下拉也有佔位符，全域查詢會誤報 */
const channelField = () => {
  const label = screen.getByText('recommend.popularSkin.channelLabel')
  const item = label.closest('.ant-form-item')
  if (!item) throw new Error('找不到業務頻道表單格')
  return within(item as HTMLElement)
}

describe('團購到店人氣商家定價表單的業務頻道口徑', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('新增態即顯示鎖定的團購到店頻道，不是空白禁用', () => {
    renderForm()

    // Select 鎖死不可改（頻道隔離鐵律），但必須有值
    const field = channelField()
    expect(field.getByText('recommend.channelGroupBuyName')).toBeInTheDocument()
    expect(field.queryByText('recommend.popularSkin.pleaseSelect')).not.toBeInTheDocument()
    expect(field.getByRole('combobox')).toBeDisabled()
  })

  it('保存校驗不再把業務頻道當漏填項', async () => {
    renderForm()
    fireEvent.click(screen.getByRole('button', { name: /common:save/ }))

    // 廣告名稱仍按要求報錯，說明校驗確實跑過；業務頻道已有預設值，不應再報「請選擇」
    expect(await screen.findByText('recommend.adNameRequired')).toBeInTheDocument()
    expect(channelField().queryByText('recommend.popularSkin.selectChannel')).not.toBeInTheDocument()
  })
})
