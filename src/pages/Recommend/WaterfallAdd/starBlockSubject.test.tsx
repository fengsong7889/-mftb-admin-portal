/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 无敌星星定价表单 —— 屏蔽主体按推广对象分叉的渲染契约
 *
 * 背景：商品推广的订单归属「集团＋商品」且不选门店，购买链路只送 groupCode+productId，
 * 而销售端屏蔽校验比对的是名单里的 storeCode / groupCode。因此商品维度配门店名单是
 * 一个"开着却谁都拦不住"的静默失效配置，屏蔽主体必须是集团。
 *
 * 本文件用编辑模式（后端快照回填）而不是点开关来验证，顺带钉住回填口径：
 * 1. 商品推广：标签为「屏蔽集团」，名单来自 blockList 的集团条目，不再出现门店选择入口；
 * 2. 门店推广：标签仍为「屏蔽商家」，门店名单与选择入口保持原样（不得一起收紧）；
 * 3. 商品维度存量记录若曾配过门店名单：读回集团名单为空，不得把门店名当成集团名显示。
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import WaterfallAdd from './index'

const api = vi.hoisted(() => ({
  pricingDetail: vi.fn(),
  reviveDetail: vi.fn(),
  algorithms: vi.fn(),
  pricingList: vi.fn(),
  stores: vi.fn(),
  merchantGroups: vi.fn(),
}))

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'zh-TW' } }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}))
vi.mock('antd', async importOriginal => ({
  ...await importOriginal<typeof import('antd')>(), message: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
}))
// 地图与详情头不是被测点：Leaflet 需要真实 DOM 尺寸，DetailPageHeader 依赖权限上下文
vi.mock('react-leaflet', () => ({
  MapContainer: ({ children }: { children?: ReactNode }) => <div data-testid="map">{children}</div>,
  TileLayer: () => null,
  useMap: () => ({
    attributionControl: { setPrefix: () => {} },
    invalidateSize: () => {},
    setView: () => {},
  }),
}))
vi.mock('@/components/DetailPageHeader', () => ({
  default: ({ title }: { title: string }) => <h2>{title}</h2>,
}))
vi.mock('@/api/store', () => ({ fetchStores: api.stores }))
// 屏蔽集团候选的正式来源是集团主档，不是门店去重；必须一起 mock，否则会打真实请求
vi.mock('@/api/merchantGroup', () => ({ fetchAllMerchantGroups: api.merchantGroups }))
vi.mock('@/api/adPromotion', async importOriginal => ({
  ...await importOriginal<typeof import('@/api/adPromotion')>(),
  fetchAdPricingDetail: api.pricingDetail,
  fetchAdRevivePricingDetail: api.reviveDetail,
  fetchAdAlgorithms: api.algorithms,
  fetchAdPricingList: api.pricingList,
}))

/** 后端 blockList 是 JSON 字符串；名单条目形状由推广对象决定 */
const GROUP_LIST = JSON.stringify([{ groupCode: 'JT0001', groupName: '集團A' }])
const STORE_LIST = JSON.stringify([{ storeCode: 'MD0001', storeName: '門店A', groupCode: 'JT0001', groupName: '集團A' }])

function pricingDetailOf(overrides: Record<string, unknown>) {
  return {
    id: 12, algoId: 101, algoName: '團購星星', brand: 'flashBee', channel: 4,
    presaleDays: 7, status: 1, blockMerchant: 1, sellTimeSlots: '["fullDay"]',
    discountTiers: null, slotDiscounts: null, cancelFeeTiers: null, regionPrices: [],
    ...overrides,
  }
}

function renderForm(entry: string) {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route path="/promotion-waterfall-add" element={<WaterfallAdd />} />
      </Routes>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  api.algorithms.mockResolvedValue({ records: [], total: 0 })
  api.pricingList.mockResolvedValue({ records: [], total: 0 })
  api.reviveDetail.mockResolvedValue({})
  api.stores.mockResolvedValue({
    records: [{ storeCode: 'MD0001', storeName: '門店A', groupCode: 'JT0001', groupName: '集團A' }],
  })
  // 集团主档默认与门店目录一致；单独有用例验证「主档优先、门店目录只兜底」
  api.merchantGroups.mockResolvedValue([{ groupCode: 'JT0001', groupName: '集團A', storeCount: 1 }])
})

describe('无敌星星定价的屏蔽主体', () => {
  it('商品推广按集团屏蔽：标签、名单与入口都不得再出现门店语义', async () => {
    api.pricingDetail.mockResolvedValue(pricingDetailOf({ targetType: 2, blockList: GROUP_LIST }))

    renderForm('/promotion-waterfall-add?id=12&type=1&module=groupBuy&target=product')

    await waitFor(() => expect(screen.getByText('recommend.blockGroupsLabel')).toBeInTheDocument())
    expect(screen.queryByText('recommend.blockMerchantsLabel')).not.toBeInTheDocument()
    expect(screen.queryByText('recommend.selectMerchant')).not.toBeInTheDocument()
    expect(screen.queryByText('recommend.manageMerchants')).not.toBeInTheDocument()
    // 与门店模式同一套交互：已选时入口按钮切「管理集團」，名单以名称标签回显（读的是 groupCode/groupName）
    await waitFor(() => expect(screen.getByText('集團A')).toBeInTheDocument())
    expect(screen.getByRole('button', { name: /manageGroups/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /selectGroup$/ })).not.toBeInTheDocument()
    expect(screen.getByText('recommend.blockGroupsTip')).toBeInTheDocument()
  })

  it('门店推广保持按门店屏蔽与门店选择入口，不得被一起收紧', async () => {
    api.pricingDetail.mockResolvedValue(pricingDetailOf({ targetType: 1, blockList: STORE_LIST }))

    renderForm('/promotion-waterfall-add?id=11&type=1&module=groupBuy&target=store')

    await waitFor(() => expect(screen.getByText('recommend.blockMerchantsLabel')).toBeInTheDocument())
    expect(screen.queryByText('recommend.blockGroupsLabel')).not.toBeInTheDocument()
    // 已选门店时入口按钮文案切到「管理商家」，名单标签显示门店名
    expect(screen.getByText('recommend.manageMerchants')).toBeInTheDocument()
    expect(screen.getByText('門店A')).toBeInTheDocument()
  })

  it('商品维度存量记录若曾配门店名单：集团名单读回为空，不把门店名冒充集团名', async () => {
    api.pricingDetail.mockResolvedValue(pricingDetailOf({ targetType: 2, blockList: STORE_LIST }))

    renderForm('/promotion-waterfall-add?id=13&type=1&module=groupBuy&target=product')

    await waitFor(() => expect(screen.getByText('recommend.blockGroupsLabel')).toBeInTheDocument())
    // 门店名单里也带 groupCode，但商品维度不得沿用：那会把「拦一家店」静默放大成「拦整个集团」
    expect(screen.queryByText('JT0001 - 集團A')).not.toBeInTheDocument()
    expect(screen.queryByText('門店A')).not.toBeInTheDocument()
  })

  it('外卖到家门店定价不受影响，仍是屏蔽商家口径', async () => {
    api.pricingDetail.mockResolvedValue(pricingDetailOf({ channel: 2, targetType: 1, blockList: STORE_LIST }))

    renderForm('/promotion-waterfall-add?id=14&type=1&module=delivery')

    await waitFor(() => expect(screen.getByText('recommend.blockMerchantsLabel')).toBeInTheDocument())
    expect(screen.queryByText('recommend.blockGroupsLabel')).not.toBeInTheDocument()
    // 外卖侧不取集团主档：候选池与屏蔽主体都保持门店口径，不该多打一次接口
    expect(api.merchantGroups).not.toHaveBeenCalled()
  })

  /**
   * 候选来源必须是集团主档：门店目录是按取数上限拉的前 500 家，
   * 门店超过上限、或集团还没有任何门店时，那个集团就永远选不到、也就永远屏蔽不到。
   * 同时钉住「与门店选择同一套交互」：入口按钮开弹窗，弹窗内是搜索区 + 表格多选。
   */
  it('屏蔽集团走与商家一致的弹窗多选交互，候选取自主档而不是门店去重', async () => {
    api.pricingDetail.mockResolvedValue(pricingDetailOf({ targetType: 2, blockList: GROUP_LIST }))
    // 主档里有门店目录中不存在的集团 JT9009
    api.merchantGroups.mockResolvedValue([
      { groupCode: 'JT0001', groupName: '集團A', storeCount: 1 },
      { groupCode: 'JT9009', groupName: '無門店集團', storeCount: 0 },
    ])

    renderForm('/promotion-waterfall-add?id=12&type=1&module=groupBuy&target=product')
    await waitFor(() => expect(screen.getByText('recommend.blockGroupsLabel')).toBeInTheDocument())

    fireEvent.click(screen.getByRole('button', { name: /manageGroups/ }))
    expect(await screen.findByText('recommend.selectBlockGroup')).toBeInTheDocument()
    // 弹窗结构与商家弹窗对齐：查询区、重置、表格行多选
    expect(screen.getByRole('button', { name: /common:search/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /common:reset/ })).toBeInTheDocument()
    // 主档独有集团必须出现在列表里，证明候选不是从门店记录凑出来的
    expect(screen.getByText('JT9009')).toBeInTheDocument()
    expect(screen.getByText('無門店集團')).toBeInTheDocument()
    expect(document.querySelectorAll('.ant-table-tbody input[type=checkbox]').length).toBeGreaterThan(0)
    expect(api.merchantGroups).toHaveBeenCalled()
  })
})
