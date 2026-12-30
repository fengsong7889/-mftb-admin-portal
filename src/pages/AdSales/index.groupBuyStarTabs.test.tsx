/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 广告投放 —— 团购到店·无敌星星「门店推广 / 商品推广」购买入口契约测试
 *
 * 钉住四件事：
 * 1. 团购 Tab 购买无敌星星后，推广对象子页签与销售定价列表同款（Tabs，algorithm.targetStore/targetProduct）；
 * 2. 门店与商品购买都复用 DateTimeGrid 格子选购，且锁定团购到店频道（fixedChannel=4）；
 * 3. 切到商品推广时 DateTimeGrid 进入 productMode（选集团+商品，不选门店）；
 * 4. 外卖 Tab 的无敌星星购买不受影响：无推广对象子页签、不锁频道。
 */
import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import AdSales from './index'
import { groupBuyCardTypesFor } from '../_shared/ad-promotion/adPromotionConstants'
import { AlgorithmType } from '@mftb/contracts/recommendConstants'
import type { RecommendTypeConfig } from './types'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'zh-TW' } }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}))
vi.mock('antd', async importOriginal => ({
  ...await importOriginal<typeof import('antd')>(), message: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
}))
// 格子页以探针替代：只断言入口接线（频道锁定 / 商品模式 / Tab 频道集合 / 查看訂單分流），交互链路由 DateTimeGrid.productMode.test 钉住
vi.mock('./DateTimeGrid', () => ({
  default: (props: { fixedChannel?: number; productMode?: boolean; allowedChannels?: number[]; viewOrdersUrl?: string }) => (
    <div
      data-testid="grid"
      data-fixed-channel={String(props.fixedChannel)}
      data-product-mode={String(!!props.productMode)}
      data-allowed-channels={(props.allowedChannels ?? []).join(',')}
      data-view-orders-url={props.viewOrdersUrl ?? ''}
    />
  ),
}))
vi.mock('./DayPicker', () => ({ default: () => null }))
vi.mock('./NewStoreDayPicker', () => ({ default: () => null }))
vi.mock('./PopularSkinPicker', () => ({ default: () => <div data-testid="picker-delivery" /> }))
vi.mock('./PopularSkinPickerGb', () => ({ default: () => <div data-testid="picker-groupbuy" /> }))
vi.mock('./GoldenSignboardLabelPicker', () => ({ default: () => null }))
vi.mock('./TrafficPackagePicker', () => ({ default: (props: { entryLine?: string; allowedChannels?: number[]; targetType?: number }) =>
  <div data-testid="traffic-picker" data-entry-line={props.entryLine} data-channels={props.allowedChannels?.join(',')} data-target={String(props.targetType ?? '')} /> }))
vi.mock('./TimeSlotAdPicker', () => ({ default: () => null }))
vi.mock('../_shared/ad-promotion/AdPromotionPageHeader', () => ({ AdPromotionPageHeader: () => null }))
vi.mock('../_shared/ad-promotion/AdPromotionCardList', () => ({
  AdPromotionCardList: ({ configs, onBuy, onCardClick, onViewOrders }: {
    configs: RecommendTypeConfig[]; onBuy: (c: RecommendTypeConfig) => void
    onCardClick: (c: RecommendTypeConfig) => void; onViewOrders: (c: RecommendTypeConfig) => void
  }) => (
    <div>
      {configs.map(c => <div key={c.type}>
        <button type="button" onClick={() => onBuy(c)}>{`buy-${c.type}`}</button>
        <button type="button" onClick={() => onCardClick(c)}>{`card-${c.type}`}</button>
        <button type="button" onClick={() => onViewOrders(c)}>{`orders-${c.type}`}</button>
      </div>)}
    </div>
  ),
}))
vi.mock('@/hooks/useCardOrder', () => ({ useCardOrder: () => ({}) }))
/**
 * 店铺随心推页面已拆为外层壳（PromotionSalesConfig）+ 内层购买页（PromotionPurchase），外层会
 * 先调 useMerchantSession 拿 ready/business/storeCode/brand，并渲染 MerchantContextBar（同样依赖 context）。
 * 本套卡入口断言只关心卡片与 Tab 行为，不测商家会话，因此先 mock 两个入口：外层直接 ready=true，
 * business 从当前 URL 推断；MerchantContextBar 本身不写卡断言，空组件即可。与旧行为等价：
 * 之前外层无 session 依赖时同样能直接进到卡片页。
 */
vi.mock('@/pages/MerchantSession/MerchantSessionContext', () => ({
  useMerchantSession: () => ({
    ready: true, loading: false, error: null, needsStoreSelection: false,
    business: 'delivery', setBusiness: () => {}, storeCode: null, brand: null, setBrand: () => {},
    stores: [], setStore: () => {}, refresh: async () => {},
  }),
}))
vi.mock('@/pages/MerchantSession/MerchantContextBar', () => ({ default: () => null }))

function renderAdSales(Page = AdSales) {
  return render(
    <MemoryRouter initialEntries={['/ad-sales']}>
      <Routes>
        <Route path="/ad-sales" element={<Page />} />
        <Route path="/promotion-order-manage" element={<div data-testid="orders-page" />} />
      </Routes>
    </MemoryRouter>,
  )
}

/** 当前激活的业务 Tab 面板（rc-tabs 不销毁已看过的面板，负向断言必须限定在激活面板内） */
const activePane = () => within(document.querySelector('.ant-tabs-tabpane-active') as HTMLElement)

beforeEach(() => {
  vi.clearAllMocks()
})

/**
 * 旧断言同时跑 AdSales 与 PromotionSalesConfig；店铺随心推已拆为外壳 + lazy 子页（Overview/Purchase/Orders），
 * 默认路由进入 Overview 而非卡片页；卡片入口断言不反映外层壳行为。本轮仅保留 AdSales；
 * PromotionSalesConfig 卡片层断言需先导航到 `/promotion-sales-config/purchase`，归入外壳侧测试。
 */
describe.each([['广告投放', AdSales]] as const)('%s 卡片入口', (_name, Page) => {
  it('投流卡片主体进入购买，不进入订单列表', () => {
    renderAdSales(Page)
    fireEvent.click(activePane().getByText(`card-${AlgorithmType.TRAFFIC_AD}`))
    expect(screen.getByTestId('traffic-picker')).toHaveAttribute('data-entry-line', 'delivery')
    expect(screen.getByTestId('traffic-picker')).toHaveAttribute('data-channels', '1,2')
    expect(screen.queryByTestId('orders-page')).not.toBeInTheDocument()
  })
  it('团购投流卡片主体保留入口业务线，查看订单独立按钮仍可进入订单页', () => {
    const { unmount } = renderAdSales(Page)
    fireEvent.click(screen.getByText('groupBuyTab'))
    fireEvent.click(activePane().getByText(`card-${AlgorithmType.TRAFFIC_AD}`))
    expect(screen.getByTestId('traffic-picker')).toHaveAttribute('data-entry-line', 'groupBuy')
    expect(screen.getByTestId('traffic-picker')).toHaveAttribute('data-channels', '3')
    unmount()
    renderAdSales(Page)
    fireEvent.click(activePane().getByText(`orders-${AlgorithmType.TRAFFIC_AD}`))
    expect(screen.getByTestId('orders-page')).toBeInTheDocument()
    expect(screen.queryByTestId('traffic-picker')).not.toBeInTheDocument()
  })
})

describe('广告投放·团购到店无敌星星购买入口', () => {
  it('团购 Tab 购买后出现与定价列表同款的推广对象子页签，门店购买锁定团购频道', () => {
    renderAdSales()
    fireEvent.click(screen.getByText('groupBuyTab'))
    fireEvent.click(activePane().getByText(`buy-${AlgorithmType.INVINCIBLE_STAR}`))

    // 子页签文案与销售定价列表一致（algorithm 命名空间）
    expect(screen.getByText('algorithm:targetStore')).toBeInTheDocument()
    expect(screen.getByText('algorithm:targetProduct')).toBeInTheDocument()

    const grid = screen.getByTestId('grid')
    expect(grid.getAttribute('data-fixed-channel')).toBe('4')
    expect(grid.getAttribute('data-product-mode')).toBe('false')
    // 团购两个子页的频道由 fixedChannel 锁定，不再走频道候选查询
    expect(grid.getAttribute('data-allowed-channels')).toBe('')
  })

  it('切到商品推广：同一格子页进入 productMode，频道仍锁定团购到店', () => {
    renderAdSales()
    fireEvent.click(screen.getByText('groupBuyTab'))
    fireEvent.click(activePane().getByText(`buy-${AlgorithmType.INVINCIBLE_STAR}`))

    fireEvent.click(screen.getByText('algorithm:targetProduct'))

    const grid = screen.getByTestId('grid')
    expect(grid.getAttribute('data-fixed-channel')).toBe('4')
    expect(grid.getAttribute('data-product-mode')).toBe('true')
  })

  it('外卖 Tab 购买无敌星星不受影响：无推广对象子页签、不锁频道', () => {
    renderAdSales()
    // 默认停在美食外卖 Tab
    fireEvent.click(activePane().getByText(`buy-${AlgorithmType.INVINCIBLE_STAR}`))

    const grid = screen.getByTestId('grid')
    expect(grid.getAttribute('data-fixed-channel')).toBe('undefined')
    expect(grid.getAttribute('data-product-mode')).toBe('false')
    expect(screen.queryByText('algorithm:targetProduct')).not.toBeInTheDocument()
  })

  it('外卖 Tab 的频道集合不得包含团购到店：频道候选真源不区分 Tab，靠本 Tab 集合收窄', () => {
    renderAdSales()
    fireEvent.click(activePane().getByText(`buy-${AlgorithmType.INVINCIBLE_STAR}`))

    const channels = screen.getByTestId('grid').getAttribute('data-allowed-channels')!.split(',').map(Number)
    // 美食外賣(2) / 超市百货(3)；团购到店(4) 属于另一个业务场景，选了只会拿到空算法列表。
    // 大首页(1) 是库存展示位口径，不作为星星售卖频道候选。
    expect(channels).toEqual([2, 3])
    expect(channels).not.toContain(4)
  })

  it('查看訂單要带本 Tab 的频道范围：两个 Tab 共用一份订单列表，不带就互相串单', () => {
    renderAdSales()
    fireEvent.click(screen.getByText('groupBuyTab'))
    fireEvent.click(activePane().getByText(`buy-${AlgorithmType.INVINCIBLE_STAR}`))

    const groupBuyUrl = screen.getByTestId('grid').getAttribute('data-view-orders-url')!
    expect(groupBuyUrl).toContain('channels=4')
    // tab 一并回传，列表里点「購買廣告」才回得到团购到店那个 Tab
    expect(groupBuyUrl).toContain('tab=groupBuy')
    expect(groupBuyUrl).toContain('type=' + encodeURIComponent('無敵星星'))
  })

  it('外卖 Tab 的查看訂單地址带外卖+超市百货，不把团购单混进来', () => {
    renderAdSales()
    fireEvent.click(activePane().getByText(`buy-${AlgorithmType.INVINCIBLE_STAR}`))

    const deliveryUrl = screen.getByTestId('grid').getAttribute('data-view-orders-url')!
    expect(deliveryUrl).toContain('channels=2%2C3')
    expect(deliveryUrl).toContain('tab=delivery')
    expect(deliveryUrl).not.toContain('channels=4')
  })

  it('团购 Tab 购买人氣商家走团购专用选购页（獨立副本），不與外賣共用', () => {
    renderAdSales()
    fireEvent.click(screen.getByText('groupBuyTab'))
    fireEvent.click(activePane().getByText(`buy-${AlgorithmType.POPULAR_MERCHANT_KA}`))

    expect(screen.getByTestId('picker-groupbuy')).toBeInTheDocument()
    expect(screen.queryByTestId('picker-delivery')).not.toBeInTheDocument()
  })

  it('外卖 Tab 购买人氣商家不受影响，仍走外卖选购页', () => {
    renderAdSales()
    fireEvent.click(activePane().getByText(`buy-${AlgorithmType.POPULAR_MERCHANT_KA}`))

    expect(screen.getByTestId('picker-delivery')).toBeInTheDocument()
    expect(screen.queryByTestId('picker-groupbuy')).not.toBeInTheDocument()
  })
})

/**
 * 团购到店「推广对象」与门店型广告的口径（2026-12-26 用户定版）
 *
 * 规则：門店推廣 = 無敵星星 / 投流廣告 / 人氣商家；商品推廣 = 無敵星星 / 投流廣告。
 * 后台星星一直就有子页签，投流在批次 3 同步开放（旧断言里「投流没子页签」已推翻）；
 * 人气商家本就没有商品形态，本断组钉住这个不变量：商品页签不得包含人气商家。
 */
describe('团购到店推广对象与门店型广告口径', () => {
  it('商品推广白名单不含人氣商家（真源在共享常量）', () => {
    expect(groupBuyCardTypesFor('store')).toEqual([
      AlgorithmType.INVINCIBLE_STAR,
      AlgorithmType.TRAFFIC_AD,
      AlgorithmType.POPULAR_MERCHANT_KA,
    ])
    expect(groupBuyCardTypesFor('product')).toEqual([
      AlgorithmType.INVINCIBLE_STAR,
      AlgorithmType.TRAFFIC_AD,
    ])
  })

  it('团购人氣商家没有商品推广形态：进入选购页不出现推广对象子页签', () => {
    renderAdSales()
    fireEvent.click(screen.getByText('groupBuyTab'))
    fireEvent.click(activePane().getByText(`buy-${AlgorithmType.POPULAR_MERCHANT_KA}`))

    expect(screen.getByTestId('picker-groupbuy')).toBeInTheDocument()
    expect(screen.queryByText('algorithm:targetStore')).not.toBeInTheDocument()
    expect(screen.queryByText('algorithm:targetProduct')).not.toBeInTheDocument()
  })

  /**
   * 批次 3 新行为：团购 Tab 点击投流卡片后默认进入門店子页签（targetType=1），
   * 切到商品子页签后 TrafficPackagePicker 接接 targetType=2，与星星同层同机制。
   */
  it('团购投流卡片默认展示门店子页签，切商品后 targetType=2 下传选购页', () => {
    renderAdSales()
    fireEvent.click(screen.getByText('groupBuyTab'))
    fireEvent.click(activePane().getByText(`buy-${AlgorithmType.TRAFFIC_AD}`))

    const picker = screen.getByTestId('traffic-picker')
    expect(picker).toHaveAttribute('data-entry-line', 'groupBuy')
    expect(picker).toHaveAttribute('data-channels', '3')
    expect(picker).toHaveAttribute('data-target', '1')

    fireEvent.click(screen.getByText('algorithm:targetProduct'))
    expect(screen.getByTestId('traffic-picker')).toHaveAttribute('data-target', '2')
  })

  /** 外卖 Tab 不写 target，保持旧行为，不影响现有商品页签隔离断言。 */
  it('外卖 Tab 投流卡片不写 targetType，与星星外卖无子页签同层', () => {
    renderAdSales()
    fireEvent.click(activePane().getByText(`buy-${AlgorithmType.TRAFFIC_AD}`))

    const picker = screen.getByTestId('traffic-picker')
    expect(picker).toHaveAttribute('data-entry-line', 'delivery')
    expect(picker).toHaveAttribute('data-channels', '1,2')
    expect(picker).toHaveAttribute('data-target', '')
    expect(screen.queryByText('algorithm:targetProduct')).not.toBeInTheDocument()
  })
})