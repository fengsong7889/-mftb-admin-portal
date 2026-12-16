/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 销售定价表单 —— 人氣商家按业务分流到「外卖到家 / 团购到店」两份独立组件
 *
 * 团购到店是独立副本（PopularSkinPricingGb），不是同一组件的频道参数分支：
 * 两侧各自维护，团购侧频道锁死团购到店、定價行以 channel=GROUP_BUY 与外卖隔离。
 */
import { render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import WaterfallAdd from './index'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'zh-TW' } }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}))
vi.mock('antd', async importOriginal => ({
  ...await importOriginal<typeof import('antd')>(),
  message: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
}))
// 地图与详情头不是被测点：Leaflet 需要真实 DOM 尺寸，DetailPageHeader 依赖权限上下文
vi.mock('react-leaflet', () => ({
  MapContainer: ({ children }: { children?: ReactNode }) => <div data-testid="map">{children}</div>,
  TileLayer: () => null,
  useMap: () => ({ attributionControl: { setPrefix: () => {} }, invalidateSize: () => {}, setView: () => {} }),
}))
vi.mock('@/components/DetailPageHeader', () => ({ default: ({ title }: { title: string }) => <h2>{title}</h2> }))
vi.mock('@/api/store', () => ({ fetchStores: vi.fn() }))
vi.mock('@/api/merchantGroup', () => ({ fetchAllMerchantGroups: vi.fn() }))
vi.mock('@/api/adPromotion', async importOriginal => ({
  ...await importOriginal<typeof import('@/api/adPromotion')>(),
  fetchAdPricingDetail: vi.fn(),
  fetchAdRevivePricingDetail: vi.fn(),
  fetchAdAlgorithms: vi.fn(),
  fetchAdPricingList: vi.fn(),
}))
// 被测点只有「分流到哪一份组件」：两份定价页与兄弟定价页都用探针替代
vi.mock('./PopularSkinPricing', () => ({ default: () => <div data-testid="pricing-delivery" /> }))
vi.mock('./PopularSkinPricingGb', () => ({ default: () => <div data-testid="pricing-groupbuy" /> }))
vi.mock('./GoldenSignboardPricing', () => ({ default: () => <div data-testid="pricing-signboard" /> }))
vi.mock('./TrafficPackagePricing', () => ({ default: () => null }))
vi.mock('./TimeSlotAdPricing', () => ({ default: () => null }))

const renderForm = (entry: string) => render(
  <MemoryRouter initialEntries={[entry]}>
    <Routes>
      <Route path="/promotion-waterfall-add" element={<WaterfallAdd />} />
    </Routes>
  </MemoryRouter>,
)

describe('人氣商家定價表單按業務分流', () => {
  it('外賣到家走外賣副本', () => {
    renderForm('/promotion-waterfall-add?type=5&module=delivery')

    expect(screen.getByTestId('pricing-delivery')).toBeInTheDocument()
    expect(screen.queryByTestId('pricing-groupbuy')).not.toBeInTheDocument()
  })

  it('團購到店走團購獨立副本，不與外賣共用同一組件', () => {
    renderForm('/promotion-waterfall-add?type=5&module=groupBuy')

    expect(screen.getByTestId('pricing-groupbuy')).toBeInTheDocument()
    expect(screen.queryByTestId('pricing-delivery')).not.toBeInTheDocument()
  })

  it('其它廣告類型不受影響：金字招牌仍走自己的定價頁', () => {
    renderForm('/promotion-waterfall-add?type=13&module=groupBuy')

    expect(screen.getByTestId('pricing-signboard')).toBeInTheDocument()
    expect(screen.queryByTestId('pricing-groupbuy')).not.toBeInTheDocument()
  })
})
