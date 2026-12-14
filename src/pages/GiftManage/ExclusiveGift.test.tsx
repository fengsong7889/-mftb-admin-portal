/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import ExclusiveGift from './ExclusiveGift'
import ExclusiveGiftDetail from './ExclusiveGiftDetail'
import { DEMO_ROWS, buildPaths } from './exclusiveGiftDemo'

// t 返回原始 key：断言直接针对 i18n 键，避免受语言包内容影响
// 剥掉 ns: 前缀：check:i18n 要求跨命名空间引用写成 `ns:key` 才能静态解析（模块级函数
// 把 t 当参数传入时，检查器推不出 useTranslation 的 ns），真实 i18next 对此行为不变
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key.split(':').pop() ?? key, i18n: { language: 'zh-TW' } }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}))
vi.mock('@/components/BrandTag', () => ({ default: ({ value }: { value: string }) => <span>brand:{value}</span> }))
vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ hasPermission: () => true, hasMenuPermission: () => true }),
}))

/** 列标题同时出现在表头与列配置面板，用 getAllByText 断言存在 */
const expectShown = (text: string) => expect(screen.getAllByText(text).length).toBeGreaterThan(0)
const expectHidden = (text: string) => expect(screen.queryAllByText(text)).toHaveLength(0)

describe('專屬贈送列表', () => {
  it('品牌商家(KA) Tab 展示曝光額度三列，不展示曝光量列', () => {
    render(<MemoryRouter><ExclusiveGift /></MemoryRouter>)
    expectShown('col.group')
    expectShown('col.quotaTotal')
    expectShown('col.quotaUsed')
    expectShown('col.remaining')
    expectHidden('col.impressions')
  })

  it('聯盟商家 Tab 只給曝光指標，訂單口徑不在列表', () => {
    render(<MemoryRouter><ExclusiveGift /></MemoryRouter>)
    fireEvent.click(screen.getByRole('tab', { name: 'algoType.alliance' }))
    expectShown('col.impressions')
    expectHidden('col.quotaTotal')
    expectHidden('col.quotaTotalOrder')
  })

  it('查詢條件統一為下拉搜索框（集團/門店/算法）', () => {
    render(<MemoryRouter><ExclusiveGift /></MemoryRouter>)
    expect(screen.getByText('search.group')).toBeInTheDocument()
    expect(screen.getByText('search.store')).toBeInTheDocument()
    expect(screen.getByText('search.algo')).toBeInTheDocument()
    expect(screen.getAllByRole('combobox').length).toBeGreaterThanOrEqual(3)
  })
})

describe('專屬贈送詳情', () => {
  const allianceRow = DEMO_ROWS.find(row => row.benefitUnit === 'order'
    && buildPaths(row).some(path => path.attributedOrders > 0))

  it('三個模塊齊備，聯盟權益按訂單口徑命名', () => {
    expect(allianceRow).toBeDefined()
    render(
      <MemoryRouter initialEntries={[`/gift-exclusive-detail?key=${encodeURIComponent(allianceRow!.key)}`]}>
        <ExclusiveGiftDetail />
      </MemoryRouter>,
    )
    expectShown('module.groupStore')
    expectShown('module.grant')
    expectShown('module.waterfall')
    expectShown('col.quotaTotalOrder')
    expectShown('col.remainingOrder')
    expectShown('path.conversion')
    expectShown('path.orderCount')
  })

  it('點擊下單數量彈出訂單明細（訂單號/下單時間/訂單狀態）', () => {
    expect(allianceRow).toBeDefined()
    render(
      <MemoryRouter initialEntries={[`/gift-exclusive-detail?key=${encodeURIComponent(allianceRow!.key)}`]}>
        <ExclusiveGiftDetail />
      </MemoryRouter>,
    )
    const orderButtons = screen.getAllByRole('button', { name: /^\d+$/ })
    expect(orderButtons.length).toBeGreaterThan(0)
    fireEvent.click(orderButtons[0])
    expect(screen.getByText('orders.orderNo')).toBeInTheDocument()
    expect(screen.getByText('orders.orderTime')).toBeInTheDocument()
    expect(screen.getByText('orders.orderStatus')).toBeInTheDocument()
  })

  it('找不到記錄時給出提示與返回入口', () => {
    render(
      <MemoryRouter initialEntries={['/gift-exclusive-detail?key=missing']}>
        <ExclusiveGiftDetail />
      </MemoryRouter>,
    )
    expect(screen.getByText('detail.notFound')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'common.back' })).toBeInTheDocument()
  })
})
