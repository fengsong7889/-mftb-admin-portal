/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 销售定价列表 —— 算法名称可见性契约。
 *
 * 人气商家与时段推荐不在算法库维护算法配置，列表查询区、表格列和导出列均不应暴露算法名称；
 * 其它仍由算法库驱动的广告类型必须保留该字段，避免把本次收敛误扩到同源列表。
 */
import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import PricingList from './index'
import { AlgorithmType, RecommendChannel, ServiceStatus } from '@mftb/contracts/recommendConstants'

const api = vi.hoisted(() => ({
  displayConfigList: vi.fn(),
  starList: vi.fn(),
  reviveList: vi.fn(),
  hotList: vi.fn(),
  signboardList: vi.fn(),
  trafficList: vi.fn(),
  timeSlotList: vi.fn(),
  algoList: vi.fn(),
}))

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'zh-TW' } }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}))
vi.mock('antd', async importOriginal => ({
  ...await importOriginal<typeof import('antd')>(), message: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
}))
vi.mock('@/api/adPromotion', async importOriginal => ({
  ...await importOriginal<typeof import('@/api/adPromotion')>(),
  fetchAdDisplayConfigList: api.displayConfigList,
  fetchAdPricingList: api.starList,
  fetchAdRevivePricingList: api.reviveList,
  fetchAdHotPricingList: api.hotList,
  fetchAdSignboardPricingList: api.signboardList,
  fetchAdTrafficPricingList: api.trafficList,
  fetchAdTimeSlotPricingList: api.timeSlotList,
  fetchAdAlgorithms: api.algoList,
}))
vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ hasPermission: () => true, hasMenuPermission: () => true }),
}))
vi.mock('@/hooks/useColumnConfig', () => ({
  useColumnConfig: () => ({ configComponent: null, applyConfig: (cols: unknown[]) => cols }),
}))
vi.mock('@/hooks/useCardOrder', () => ({
  useCardOrder: () => ({ sortCards: (cards: unknown[]) => cards, getDragProps: () => ({}) }),
}))
vi.mock('@/components/BrandTag', () => ({
  default: ({ value }: { value?: number }) => <span data-testid={`brand-tag-${value}`} />,
}))

const emptyPage = { records: [], total: 0 }

function renderList(entry: string) {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route path="/promotion-waterfall" element={<PricingList />} />
      </Routes>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  api.displayConfigList.mockResolvedValue([])
  api.starList.mockResolvedValue(emptyPage)
  api.reviveList.mockResolvedValue(emptyPage)
  api.hotList.mockResolvedValue(emptyPage)
  api.signboardList.mockResolvedValue(emptyPage)
  api.trafficList.mockResolvedValue(emptyPage)
  api.timeSlotList.mockResolvedValue(emptyPage)
  api.algoList.mockResolvedValue(emptyPage)
})

describe('銷售定價列表算法名稱可見性', () => {
  it('人氣商家不渲染算法名稱查詢條件與列表字段', async () => {
    api.hotList.mockResolvedValue({
      records: [{ id: 31, pricingNo: 'HT000031', adName: '人氣商家定價', algoName: '不應顯示的算法', brand: 'flashBee', channel: RecommendChannel.DELIVERY, status: ServiceStatus.ENABLED }],
      total: 1,
    })
    renderList(`/promotion-waterfall?module=delivery&type=${AlgorithmType.POPULAR_MERCHANT_KA}`)

    await waitFor(() => expect(screen.getByText('人氣商家定價')).toBeInTheDocument())
    expect(screen.queryByText('waterfall.colAlgorithmName')).not.toBeInTheDocument()
    expect(screen.queryByText('不應顯示的算法')).not.toBeInTheDocument()
  })

  it('時段推薦不渲染算法名稱查詢條件與列表字段', async () => {
    api.timeSlotList.mockResolvedValue({
      records: [{ id: 32, pricingNo: 'TS000032', adName: '時段推薦定價', algoName: '不應顯示的算法', brand: 'flashBee', channel: RecommendChannel.DELIVERY, status: ServiceStatus.ENABLED }],
      total: 1,
    })
    renderList(`/promotion-waterfall?module=delivery&type=${AlgorithmType.TIME_SLOT_AD}`)

    await waitFor(() => expect(screen.getByText('時段推薦定價')).toBeInTheDocument())
    expect(screen.queryByText('waterfall.colAlgorithmName')).not.toBeInTheDocument()
    expect(screen.queryByText('不應顯示的算法')).not.toBeInTheDocument()
  })

  it('金字招牌仍保留算法名稱查詢條件與列表字段', async () => {
    api.signboardList.mockResolvedValue({
      records: [{ id: 33, pricingNo: 'ZP000033', adName: '金字招牌定價', algoCode: 'SFJZ0033', algoName: '珠海金字招牌', brand: 'flashBee', channel: RecommendChannel.DELIVERY, status: ServiceStatus.ENABLED }],
      total: 1,
    })
    renderList(`/promotion-waterfall?module=delivery&type=${AlgorithmType.GOLDEN_SIGNBOARD}`)

    await waitFor(() => expect(screen.getByText('金字招牌定價')).toBeInTheDocument())
    expect(screen.getAllByText('waterfall.colAlgorithmName').length).toBeGreaterThan(0)
    expect(screen.getByText('珠海金字招牌')).toBeInTheDocument()
  })
})
