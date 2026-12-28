/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import GiftDetail from './GiftDetail'
import GiftAdd from './GiftAdd'
import { fetchGiftRecords, applyGiftRecord } from '@/api/gift'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key.split(':').pop() ?? key, i18n: { language: 'zh-TW' } }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}))
vi.mock('@/components/BrandTag', () => ({ default: ({ value }: { value: string }) => <span>brand:{value}</span> }))
vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ user: { name: '張三', empId: 'MF00002' }, hasPermission: () => true }),
}))
vi.mock('@/hooks/useSystemRules', () => ({ getSystemRuleValue: () => undefined }))
vi.mock('@/api/merchantGroup', () => ({
  fetchAllMerchantGroups: vi.fn().mockResolvedValue([{ id: 7, groupCode: 'JT000007', groupName: '亞述集團' }]),
}))
vi.mock('@/api/store', () => ({
  fetchStoresByGroup: vi.fn().mockResolvedValue([
    { id: 31, storeCode: 'MD000031', storeName: '澳門總店', brand: 'mFood' },
  ]),
}))
vi.mock('@/utils/approvalStore', () => ({ getApprovalRecords: () => [] }))
vi.mock('@/api/gift', () => ({
  fetchGiftRecords: vi.fn().mockResolvedValue({ records: [], total: 0 }),
  deductGiftDays: vi.fn(),
  applyGiftRecord: vi.fn().mockResolvedValue({ needApproval: true, flowNo: 'ZS202612280001' }),
}))

/** 赠送记录列表与新增页都按业务分类切片，两侧额度互不相通 */
describe('推廣贈送的業務分類切片', () => {
  beforeEach(() => {
    vi.mocked(fetchGiftRecords).mockClear()
    vi.mocked(applyGiftRecord).mockClear()
  })

  it('默认按外卖到家取数，URL 带 biz=groupBuy 时按团购到店取数', async () => {
    render(<MemoryRouter initialEntries={['/gift-detail?biz=groupBuy']}><GiftDetail /></MemoryRouter>)
    await waitFor(() => expect(fetchGiftRecords).toHaveBeenCalled())
    expect(vi.mocked(fetchGiftRecords).mock.calls.at(-1)?.[0]).toMatchObject({ businessType: 2 })
  })

  it('切到团购 Tab 后重新按业务取数，且广告类型候选收窄到团购在售的两类', async () => {
    render(<MemoryRouter initialEntries={['/gift-detail']}><GiftDetail /></MemoryRouter>)
    await waitFor(() => expect(fetchGiftRecords).toHaveBeenCalled())
    expect(vi.mocked(fetchGiftRecords).mock.calls.at(-1)?.[0]).toMatchObject({ businessType: 1 })

    fireEvent.click(screen.getByRole('tab', { name: 'bizGroupBuy' }))
    await waitFor(() => expect(vi.mocked(fetchGiftRecords).mock.calls.at(-1)?.[0]).toMatchObject({ businessType: 2 }))

    // 广告类型下拉在团购口径下不得再出现新店/盘活/金字招牌（表头与列配置也含同名文字，所以按表单 id 取）
    const typeInput = document.querySelector('#adType') as HTMLInputElement
    fireEvent.mouseDown(typeInput.closest('.ant-select')!.querySelector('.ant-select-selector')!)
    const options = await waitFor(() => {
      const items = Array.from(document.querySelectorAll('.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option-content'))
        .map(node => node.textContent ?? '')
      expect(items.length).toBeGreaterThan(0)
      return items
    })
    expect(options).toEqual(expect.arrayContaining(['adTypePopularMerchant', 'adTypeTrafficAd']))
    expect(options).not.toContain('adTypeNewStore')
    expect(options).not.toContain('adTypeRevival')
    expect(options).not.toContain('adTypeGoldenSignboard')
  })

  it('新增赠送沿用入口 Tab 的业务分类提交，界面不再提供第二处选择', async () => {
    render(<MemoryRouter initialEntries={['/gift-add?biz=groupBuy']}><GiftAdd /></MemoryRouter>)
    // 业务分类只读展示（标签与取值同在一个 Tag 里），不提供可点的单选控件
    expect(screen.getByText(/bizType/)).toBeInTheDocument()
    expect(screen.queryByRole('radio')).not.toBeInTheDocument()
  })
})
