/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 销售定价卡片主界面 —— 停售广告沉底契约。
 * <p>
 * 本菜单是排序真源（运营拖拽出来的顺序要原样保留），停售只是临时状态：
 * 因此只允许在渲染层把停售卡片整体挪到末尾，两组内部维持拖拽顺序，且不得写回持久化顺序。
 * 这里同时守住另一半：停售卡片仍要能进「廣告設置」把开关打开，沉底不等于失去入口。
 */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import PricingList from './index'
import { AlgorithmType } from '@mftb/contracts/recommendConstants'
import type { AdDisplayConfig } from '@/api/adPromotion'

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
// 顺序真源透传：只验证停售沉底这一层，拖拽持久化不在本契约范围
vi.mock('@/hooks/useCardOrder', () => ({
  useCardOrder: () => ({
    sortCards: (cards: unknown[]) => [...cards],
    getDragProps: () => ({}),
    swapCards: vi.fn(),
  }),
}))
vi.mock('@/components/BrandTag', () => ({
  default: ({ value }: { value?: number }) => <span data-testid={`brand-tag-${value}`} />,
}))

/** 运营关掉新店廣告（外卖到家频道）的销售总开关 */
const NEW_STORE_OFF: AdDisplayConfig = { algoType: AlgorithmType.NEW_STORE_AD, channel: 1, salesEnabled: false }

const emptyPage = { records: [], total: 0 }

function renderCards() {
  return render(
    <MemoryRouter initialEntries={['/promotion-waterfall']}>
      <Routes>
        <Route path="/promotion-waterfall" element={<PricingList />} />
      </Routes>
    </MemoryRouter>,
  )
}

const deliveryTitles = (container: HTMLElement) =>
  Array.from(container.querySelectorAll('.algo-card-stage:first-of-type .algo-card-title')).map(node => node.textContent)

beforeEach(() => {
  vi.clearAllMocks()
  api.displayConfigList.mockResolvedValue([NEW_STORE_OFF])
  api.starList.mockResolvedValue(emptyPage)
  api.reviveList.mockResolvedValue(emptyPage)
  api.hotList.mockResolvedValue(emptyPage)
  api.signboardList.mockResolvedValue(emptyPage)
  api.timeSlotList.mockResolvedValue(emptyPage)
  api.trafficList.mockResolvedValue(emptyPage)
  api.algoList.mockResolvedValue(emptyPage)
})

describe('銷售定價卡片·停售沉底', () => {
  it('停售的新店廣告沉到外卖 Tab 末尾，其余卡片保持拖拽顺序', async () => {
    const { container } = renderCards()

    await waitFor(() => expect(container.querySelector('.ad-card-off-badge')).not.toBeNull())
    expect(deliveryTitles(container)).toEqual([
      'algorithm.typeInvincibleStar',
      'algorithm.typeHotRevive',
      'algorithm.typePopularMerchant',
      'algorithm.typeTraffic',
      'algorithm.typeGoldenSignboard',
      // 时段推荐广告在本菜单走跨命名空间键（recommend:timeSlotAdName），t 被 mock 成回显键名
      'recommend:timeSlotAdName',
      'algorithm.typeNewStore',
    ])
  })

  it('沉底后仍可进「廣告設置」重新打开总开关', async () => {
    const { container } = renderCards()
    await waitFor(() => expect(container.querySelector('.ad-card-off-badge')).not.toBeNull())

    const lastCard = Array.from(container.querySelectorAll<HTMLElement>('.algo-card-wrapper')).pop() as HTMLElement
    fireEvent.click(within(lastCard).getByText('recommend.adDisplay.settingsBtn'))

    expect(await screen.findByText(/recommend\.adDisplay\.title/)).toBeInTheDocument()
  })
})
