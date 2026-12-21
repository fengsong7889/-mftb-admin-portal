/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 销售定价列表 —— 团购到店·无敌星星「门店推广 / 商品推广」分栏契约测试
 *
 * 钉住四件容易悄悄 regress 的事：
 * 1. 只有「团购到店 + 无敌星星」才出现推广对象子页签；其它业务 Tab、其它广告类型都不得出现，
 *    否则用户会在没有 target_type 语义的列表上看到一格空的假分栏。
 * 2. 子页签取数必须带 channel=4 + targetType，且切页签会重新取数——
 *    定价维度是「算法 × 频道 × 推广对象」，只在前端过滤会在拉取上限处把另一类记录挤掉。
 * 3. 存量记录 target_type 为空（改造前写入）一律视为门店：既不能两边都不显示，也不能混进商品页签。
 * 4. 新增／编辑／详情链接必须携带 module+type+target，返回列表与保存后回跳不得落回外卖或门店列表。
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import PricingList from './index'
import { AlgorithmType, RecommendChannel, ServiceStatus } from '@mftb/contracts/recommendConstants'
import { StarTarget } from '@mftb/contracts/starAlgorithm'
import type { AdPricingStar } from '@/api/adPromotion'

const api = vi.hoisted(() => ({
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

/** 团购到店星星定价：门店、商品、以及「改造前存量」（target_type 未写，应视为门店） */
const STORE_PRICING: AdPricingStar = { id: 11, pricingNo: 'DJWD000011', algoId: 101, algoName: '團購星星門店', brand: 'flashBee', channel: RecommendChannel.GROUP_BUY, targetType: StarTarget.STORE, presaleDays: 7, status: ServiceStatus.ENABLED }
const PRODUCT_PRICING: AdPricingStar = { id: 12, pricingNo: 'DJWD000012', algoId: 102, algoName: '團購星星商品', brand: 'mFood', channel: RecommendChannel.GROUP_BUY, targetType: StarTarget.PRODUCT, presaleDays: 7, status: ServiceStatus.ENABLED }
const LEGACY_PRICING: AdPricingStar = { id: 13, pricingNo: 'DJWD000013', algoId: 103, algoName: '團購星星存量', brand: 'flashBee', channel: RecommendChannel.GROUP_BUY, presaleDays: 7, status: ServiceStatus.ENABLED }
/** 外卖到家星星定价：不得出现在团购到店列表 */
const DELIVERY_PRICING: AdPricingStar = { id: 14, pricingNo: 'DJWD000014', algoId: 104, algoName: '外賣星星門店', brand: 'flashBee', channel: RecommendChannel.DELIVERY, targetType: StarTarget.STORE, presaleDays: 7, status: ServiceStatus.ENABLED }

function LocationProbe() {
  const location = useLocation()
  return <output aria-label="當前路由">{location.pathname}{location.search}</output>
}

const currentPath = () => new URLSearchParams(screen.getByLabelText('當前路由').textContent?.split('?')[1] ?? '')

function renderList(entry: string) {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <LocationProbe />
      <Routes>
        <Route path="/promotion-waterfall" element={<PricingList />} />
        <Route path="/promotion-waterfall-add" element={<output aria-label="已進入定價表單頁">表單</output>} />
      </Routes>
    </MemoryRouter>,
  )
}

/** 服务端切片口径：带 targetType 的请求只回对应对象的记录（存量 NULL 归门店） */
function stubStarList() {
  api.starList.mockImplementation((params?: { targetType?: number }) => {
    const targetType = params?.targetType
    const rows = targetType === StarTarget.PRODUCT
      ? [PRODUCT_PRICING]
      : targetType === StarTarget.STORE
        ? [STORE_PRICING, LEGACY_PRICING]
        : [STORE_PRICING, PRODUCT_PRICING, LEGACY_PRICING, DELIVERY_PRICING]
    return Promise.resolve({ records: rows, total: rows.length })
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  stubStarList()
  api.reviveList.mockResolvedValue({ records: [], total: 0 })
  api.hotList.mockResolvedValue({ records: [], total: 0 })
  api.signboardList.mockResolvedValue({ records: [], total: 0 })
  api.trafficList.mockResolvedValue({ records: [], total: 0 })
  api.timeSlotList.mockResolvedValue({ records: [], total: 0 })
  api.algoList.mockResolvedValue({ records: [], total: 0 })
})

const GROUP_BUY_STAR_ENTRY = '/promotion-waterfall?module=groupBuy&type=1&target=store'

describe('金字招牌算法信息', () => {
  it('算法列表为空时仍显示定价接口返回的业务编号和名称', async () => {
    api.signboardList.mockResolvedValue({ records: [{ id: 20, pricingNo: 'DJZP20', algoId: 676,
      algoCode: 'SFJZ20261220000', algoName: '珠海金字招牌', brand: 'flashBee', channel: 2, status: 1 }], total: 1 })
    renderList('/promotion-waterfall?module=delivery&type=13')
    await waitFor(() => expect(screen.getByText('SFJZ20261220000')).toBeInTheDocument())
    expect(screen.getByText('珠海金字招牌')).toBeInTheDocument()
  })
  it('旧接口无编号时保留 SFJZ 算法候选作为兼容回落', async () => {
    api.signboardList.mockResolvedValue({ records: [{ id: 20, algoId: 676,
      algoName: '珠海金字招牌', brand: 'flashBee', channel: 2, status: 1 }], total: 1 })
    api.algoList.mockResolvedValue({ records: [{ id: 676, algoCode: 'SFJZ20261220000', algoName: '珠海金字招牌', algoType: 13 }], total: 1 })
    renderList('/promotion-waterfall?module=delivery&type=13')
    await waitFor(() => expect(screen.getByText('SFJZ20261220000')).toBeInTheDocument())
  })
})

describe('团购到店·无敌星星定价分栏', () => {
  it('门店页签只出门店与存量记录，并按频道+对象向服务端取数', async () => {
    renderList(GROUP_BUY_STAR_ENTRY)

    await waitFor(() => expect(screen.getByText('團購星星門店')).toBeInTheDocument())
    expect(screen.getByText('團購星星存量')).toBeInTheDocument()
    expect(screen.queryByText('團購星星商品')).not.toBeInTheDocument()
    // 外卖频道记录不得出现在团购到店列表
    expect(screen.queryByText('外賣星星門店')).not.toBeInTheDocument()

    expect(api.starList).toHaveBeenLastCalledWith(
      expect.objectContaining({ channel: RecommendChannel.GROUP_BUY, targetType: StarTarget.STORE }),
    )
  })

  it('切到商品页签会重新按对象取数，列表只剩商品记录', async () => {
    renderList(GROUP_BUY_STAR_ENTRY)
    await waitFor(() => expect(screen.getByText('團購星星門店')).toBeInTheDocument())

    fireEvent.click(screen.getByText('recommend.starPricingProductTab'))

    await waitFor(() => expect(screen.getByText('團購星星商品')).toBeInTheDocument())
    expect(screen.queryByText('團購星星門店')).not.toBeInTheDocument()
    expect(screen.queryByText('團購星星存量')).not.toBeInTheDocument()
    expect(api.starList).toHaveBeenLastCalledWith(
      expect.objectContaining({ channel: RecommendChannel.GROUP_BUY, targetType: StarTarget.PRODUCT }),
    )
  })

  it('新增／编辑／详情链接都带 module+type+target', async () => {
    renderList('/promotion-waterfall?module=groupBuy&type=1&target=product')
    await waitFor(() => expect(screen.getByText('團購星星商品')).toBeInTheDocument())

    fireEvent.click(screen.getByText('common.add'))
    expect(currentPath().get('module')).toBe('groupBuy')
    expect(currentPath().get('type')).toBe('1')
    expect(currentPath().get('target')).toBe('product')
    expect(currentPath().has('id')).toBe(false)
  })

  it('编辑链接沿用记录自身的推广对象快照并带上定价 ID', async () => {
    renderList(GROUP_BUY_STAR_ENTRY)
    await waitFor(() => expect(screen.getByText('團購星星存量')).toBeInTheDocument())

    // 存量记录（无快照）从门店页签进入时按门店上下文跳转；列表行 id 是服务端 ID 的负值编码，链接要还原成正数
    fireEvent.click(screen.getAllByText('common.edit')[0])
    expect(currentPath().get('target')).toBe('store')
    expect(currentPath().get('id')).toBe('11')
    expect(currentPath().get('module')).toBe('groupBuy')
  })

  it('详情链接保持只读模式上下文，不丢失业务 Tab 与推广对象', async () => {
    renderList(GROUP_BUY_STAR_ENTRY)
    await waitFor(() => expect(screen.getByText('團購星星門店')).toBeInTheDocument())

    fireEvent.click(screen.getAllByText('common.detail')[0])
    expect(currentPath().get('mode')).toBe('detail')
    expect(currentPath().get('module')).toBe('groupBuy')
    expect(currentPath().get('target')).toBe('store')
  })

  it('外卖到家列表不渲染推广对象子页签，也不混入团购记录', async () => {
    renderList('/promotion-waterfall?module=delivery&type=1')
    await waitFor(() => expect(screen.getByText('外賣星星門店')).toBeInTheDocument())
    expect(screen.queryByText('團購星星門店')).not.toBeInTheDocument()
    expect(screen.queryByText('recommend.starPricingProductTab')).not.toBeInTheDocument()
    // 外卖侧不传频道与对象切片，保持原有「一次拉全量 + 前端按频道过滤」口径
    expect(api.starList).toHaveBeenCalledWith(expect.not.objectContaining({ targetType: expect.anything() }))
  })

  it('非法推广对象参数回落门店口径，不凭空长出商品记录', async () => {
    renderList('/promotion-waterfall?module=groupBuy&type=1&target=bogus')
    await waitFor(() => expect(screen.getByText('團購星星門店')).toBeInTheDocument())
    expect(screen.queryByText('團購星星商品')).not.toBeInTheDocument()
  })

  it('团购到店人氣商家按頻道向服务端取数，外卖记录不会把团购记录挤掉', async () => {
    const GB_HOT = { id: 21, pricingNo: 'HT000021', adName: '團購人氣商家', algoName: '人氣商家', brand: 'flashBee', channel: RecommendChannel.GROUP_BUY, status: ServiceStatus.ENABLED }
    const DL_HOT = { id: 22, pricingNo: 'HT000022', adName: '外賣人氣商家', algoName: '人氣商家', brand: 'flashBee', channel: RecommendChannel.DELIVERY, status: ServiceStatus.ENABLED }
    // 服务端按頻道切片：带 channel=4 只回团购记录，不带则回外卖记录（模拟分页上限把另一侧挤掉）
    api.hotList.mockImplementation((params?: { channel?: number }) =>
      Promise.resolve({ records: params?.channel === RecommendChannel.GROUP_BUY ? [GB_HOT] : [DL_HOT], total: 1 }))

    renderList(`/promotion-waterfall?module=groupBuy&type=${AlgorithmType.POPULAR_MERCHANT_KA}`)

    await waitFor(() => expect(screen.getByText('團購人氣商家')).toBeInTheDocument())
    expect(screen.queryByText('外賣人氣商家')).not.toBeInTheDocument()
    expect(api.hotList).toHaveBeenCalledWith(expect.objectContaining({ channel: RecommendChannel.GROUP_BUY }))
  })
})
