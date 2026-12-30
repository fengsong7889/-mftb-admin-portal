/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 店鋪隨心推（商家經營系統）—— 与管理端「銷售定價」的停售状态同步契约。
 * <p>
 * 缺陷现场（2026-12-17 用户实测）：销售定价把「新店廣告」设为停售，广告投放已同步置灰，
 * 商家侧店鋪隨心推仍显示正常可购买。根因不是接口或缓存，而是本页只取了 displayConfigs
 * 却没向共享卡片列表下发 isPurchasable，同时也没设 forSale 取数上下文。
 * 本用例走真实卡片列表渲染，把「角标 + 沉底 + 购买禁用 + 定价列表可售口径」四件事一起钉住。
 */
import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import PromotionSalesConfig from './index'
import { AlgorithmType } from '@mftb/contracts/recommendConstants'
import type { AdDisplayConfig } from '@/api/adPromotion'

const api = vi.hoisted(() => ({
  displayConfigList: vi.fn(),
  setSalesContext: vi.fn(),
  messageInfo: vi.fn(),
}))

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'zh-TW' } }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}))
vi.mock('antd', async importOriginal => ({
  ...await importOriginal<typeof import('antd')>(),
  message: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: api.messageInfo },
}))
vi.mock('@/api/adPromotion', async importOriginal => ({
  ...await importOriginal<typeof import('@/api/adPromotion')>(),
  fetchAdDisplayConfigList: api.displayConfigList,
  setAdSalesListContext: api.setSalesContext,
}))
// 顺序真源透传：本用例只关心停售这一层，拖拽持久化由 useCardOrder 自身链路负责
vi.mock('@/hooks/useCardOrder', () => ({
  useCardOrder: () => ({ sortCards: (cards: unknown[]) => [...cards], getDragProps: () => ({}) }),
}))
// 选购页与本契约无关，全部换成探针，避免打真实取数接口
vi.mock('../AdSales/DateTimeGrid', () => ({ default: () => null }))
vi.mock('../AdSales/DayPicker', () => ({ default: () => null }))
vi.mock('../AdSales/NewStoreDayPicker', () => ({ default: () => <div data-testid="new-store-picker" /> }))
vi.mock('../AdSales/PopularSkinPicker', () => ({ default: () => null }))
vi.mock('../AdSales/PopularSkinPickerGb', () => ({ default: () => null }))
vi.mock('../AdSales/GoldenSignboardLabelPicker', () => ({ default: () => null }))
vi.mock('../AdSales/TrafficPackagePicker', () => ({ default: () => null }))
vi.mock('../AdSales/TimeSlotAdPicker', () => ({ default: () => null }))
vi.mock('../_shared/ad-promotion/AdPromotionPageHeader', () => ({ AdPromotionPageHeader: () => null }))
vi.mock('./CreditsDetail', () => ({ default: () => <div data-testid="credits-detail-page" /> }))
vi.mock('./PurchaseMetrics', () => ({ default: () => null }))
/**
 * 店鋪隨心推已拆为外层壳 + 二级菜单路由（门店推广/推广经营）。购买页去掉了顶部全局上下文条，
 * 业务频道改由页内 Tab 切换并按门店 bizChannel 判定资格。本用例只测「卡片列表与停售同机制」，
 * 不测商家会话，故 mock 为“已就绪 + 外卖门店（bizChannel=1）”，默认从 `/promotion-sales-config` 进入外卖卡片页。
 */
vi.mock('@/pages/MerchantSession/MerchantSessionContext', () => ({
  useMerchantSession: () => ({
    ready: true, loading: false, error: null, needsStoreSelection: false,
    business: 'delivery', setBusiness: () => {}, storeCode: null, brand: null, setBrand: () => {},
    store: { bizChannel: '1' }, stores: [{ bizChannel: '1' }], setStore: () => {}, retry: () => {}, refresh: async () => {},
  }),
}))
vi.mock('@/pages/MerchantSession/MerchantContextBar', () => ({ default: () => null }))

/** 运营在「銷售定價」把新店廣告（外卖到家频道）的销售总开关关掉 */
const NEW_STORE_OFF: AdDisplayConfig = { algoType: AlgorithmType.NEW_STORE_AD, channel: 1, salesEnabled: false }

function renderPage(path = '/promotion-sales-config') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/promotion-sales-config/*" element={<PromotionSalesConfig />} />
      </Routes>
    </MemoryRouter>,
  )
}

const cardTitles = (container: HTMLElement) =>
  Array.from(container.querySelectorAll('.algo-card-title')).map(node => node.textContent)

beforeEach(() => {
  vi.clearAllMocks()
  api.displayConfigList.mockResolvedValue([NEW_STORE_OFF])
})

describe('店鋪隨心推·與銷售定價的停售同步', () => {
  it('停售的新店廣告出现在列表末尾并带停售角标', async () => {
    const { container } = renderPage()

    await waitFor(() => expect(container.querySelector('.ad-card-off-badge')).not.toBeNull())
    // 外卖到家 Tab 的卡片集合，停售项沉底；時段推薦走 labelKey（t 被 mock 成回显键名）
    expect(cardTitles(container)).toEqual([
      '無敵星星', '盤活復蘇', '人氣商家', '投流廣告', '金字招牌', 'recommend:timeSlotAdName', '新店廣告',
    ])
    const cards = Array.from(container.querySelectorAll<HTMLElement>('.algo-card-wrapper'))
    expect(cards[cards.length - 1].classList.contains('ad-card-off')).toBe(true)
  })

  it('停售卡片的购买入口禁用，其余卡片不受影响', async () => {
    const { container } = renderPage()

    await waitFor(() => expect(container.querySelector('.ad-card-off-badge')).not.toBeNull())
    const buyStates = Array.from(container.querySelectorAll<HTMLButtonElement>('.ad-card-action-btn'))
      .filter(button => button.textContent === 'buyAd')
      .map(button => button.disabled)
    expect(buyStates).toEqual([false, false, false, false, false, false, true])
    expect(screen.queryByTestId('new-store-picker')).not.toBeInTheDocument()
  })

  it('定价列表按「可售」口径取数：带本 Tab 频道下发给服务端裁决', async () => {
    renderPage()

    await waitFor(() => expect(api.displayConfigList).toHaveBeenCalledWith(1))
    expect(api.setSalesContext).toHaveBeenCalledWith({ salesChannel: 1 })
  })

  it('明细子路由只渲染明细页，不渲染购买卡片；旧概览深链重定向到明细页', async () => {
    const { container, unmount } = renderPage('/promotion-sales-config/credits')
    expect(await screen.findByTestId('credits-detail-page')).toBeInTheDocument()
    expect(container.querySelector('.algo-card-title')).toBeNull()
    unmount()
    // 旧「推广经营」/insights 深链保留：重定向到 /credits 后仍是明细页，不落回购买卡片
    const legacy = renderPage('/promotion-sales-config/insights')
    expect(await screen.findByTestId('credits-detail-page')).toBeInTheDocument()
    expect(legacy.container.querySelector('.algo-card-title')).toBeNull()
  })
})
