/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import PurchaseMetrics from './PurchaseMetrics'

const api = vi.hoisted(() => ({
  fetchFinAccountBalance: vi.fn(),
  fetchGiftBrandSummary: vi.fn(),
}))
const score = vi.hoisted(() => ({ hook: vi.fn(), retry: vi.fn() }))
const auth = vi.hoisted(() => ({ sessionType: 'merchant' as 'merchant' | 'platform' }))
const session = vi.hoisted(() => ({
  stores: [{ id: 1, storeCode: 'S1', storeName: '澳門總店', groupCode: 'G1', groupName: '閃蜂集團', brand: 'flashBee,mFood', bizChannel: '1,3' }] as Record<string, unknown>[],
  storeCode: 'S1',
  groupCode: 'G1',
  currencyCode: 'MOP',
}))

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('@/api/finance', () => ({ fetchFinAccountBalance: api.fetchFinAccountBalance }))
vi.mock('@/api/gift', () => ({ fetchGiftBrandSummary: api.fetchGiftBrandSummary }))
vi.mock('@/api/merchantAuth', () => ({ getSessionType: () => auth.sessionType }))
vi.mock('@/pages/MerchantSession/MerchantSessionContext', () => ({ useMerchantSession: () => session }))
vi.mock('@/pages/_shared/ad-promotion/useMerchantPromotionScore', () => ({
  useMerchantPromotionScore: (args: unknown) => {
    score.hook(args)
    return {
      loading: false, failed: false, businessEnabled: true, message: null, retry: score.retry,
      snapshot: { stores: [
        { storeCode: 'S1', totalScore: 88.5, regionRank: 3, regionPopulation: 20 },
        { storeCode: 'S2', totalScore: 66.1, regionRank: 5, regionPopulation: 12 },
      ] },
    }
  },
}))
vi.mock('@/components/AnimatedNumber', () => ({
  default: ({ value, prefix = '', suffix = '', decimals = 0 }: { value: number; prefix?: string; suffix?: string; decimals?: number }) =>
    `${prefix}${value.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}${suffix}`,
}))
vi.mock('@/components/HelpPopover', () => ({ default: () => null }))
// 品牌胶囊走全局 BrandTag（黄/橙实底），测试里只关心品牌值与顺序
vi.mock('@/components/BrandTag', () => ({ default: ({ value }: { value: unknown }) => <span data-testid="brand-tag">{String(value)}</span> }))

/** 跳轉探針：把落地路徑與 query 原樣渲染出來，便於斷言深鏈參數 */
function Probe() {
  const location = useLocation()
  return <div data-testid="probe">{location.pathname}{location.search}</div>
}

function renderMetrics(entry = '/promotion-sales-config?storeCode=S1&brand=flashBee&biz=groupBuy') {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <PurchaseMetrics businessType={2} />
      <Routes>
        <Route path="/promotion-sales-config/credits" element={<Probe />} />
        <Route path="/promotion-sales-config/gift-ledger" element={<Probe />} />
        <Route path="/promotion-sales-config/score" element={<Probe />} />
      </Routes>
    </MemoryRouter>,
  )
}

/** scope 行下拉順序固定：集團(0) → 門店(1) */
const openScopeSelect = (container: HTMLElement, index: number) => {
  fireEvent.mouseDown(container.querySelectorAll('.merchant-purchase-metrics__scope .ant-select-selector')[index] as HTMLElement)
}

beforeEach(() => {
  vi.clearAllMocks()
  auth.sessionType = 'merchant'
  session.stores = [{ id: 1, storeCode: 'S1', storeName: '澳門總店', groupCode: 'G1', groupName: '閃蜂集團', brand: 'flashBee,mFood', bizChannel: '1,3' }]
  session.storeCode = 'S1'
  session.groupCode = 'G1'
  api.fetchFinAccountBalance.mockImplementation((groupId: string, brand: string) => Promise.resolve({
    groupId, brand, exists: true, virtualBalance: brand === 'mFood' ? 1000 : 2000, status: 'normal',
  }))
  api.fetchGiftBrandSummary.mockResolvedValue({ totalDays: 5, totalExposures: 100, items: [{ adType: 'new_store', available: 5, unit: 'day' }] })
})

describe('门店推广顶部推广资产模块（集团/门店选择 + 查询提交 + 双品牌卡 + 权重分直显）', () => {
  it('商家账号：集团选择器禁用不可选，门店可选；推广金按集团+品牌取数且不随门店变化', async () => {
    const { container } = renderMetrics()
    expect(await screen.findByText('1,000.00')).toBeInTheDocument()
    expect(screen.getByText('2,000.00')).toBeInTheDocument()
    const groupSelect = container.querySelectorAll('.merchant-purchase-metrics__scope .ant-select')[0]
    expect(groupSelect.classList.contains('ant-select-disabled')).toBe(true)
    expect(api.fetchFinAccountBalance).toHaveBeenCalledWith('G1', 'mFood')
    expect(api.fetchFinAccountBalance).toHaveBeenCalledWith('G1', 'flashBee')
    expect(container.querySelectorAll('.merchant-brand-card').length).toBe(2)
    expect(screen.queryByText('buyAd')).not.toBeInTheDocument()
  })

  it('品牌卡顺序 mFood 在前（与推广金明细一致），品牌标识走通用 BrandTag 胶囊', async () => {
    const { container } = renderMetrics()
    await screen.findByText('1,000.00')
    const tags = container.querySelectorAll('.merchant-brand-card [data-testid="brand-tag"]')
    expect(Array.from(tags).map(node => node.textContent)).toEqual(['mFood', 'flashBee'])
    // 权重分块顺序同样 mFood 在前，不跟门店 brand 字串原始顺序
    const scoreTags = container.querySelectorAll('.merchant-score-strip__brand [data-testid="brand-tag"]')
    expect(Array.from(scoreTags).map(node => node.textContent)).toEqual(['mFood', 'flashBee'])
  })

  it('可用赠送按所選門店取数（带 storeId），再分业务频道两行恒展示', async () => {
    const { container } = renderMetrics()
    await screen.findByText('1,000.00')
    expect(api.fetchGiftBrandSummary).toHaveBeenCalledWith('G1', 'mFood', 1, 1)
    expect(api.fetchGiftBrandSummary).toHaveBeenCalledWith('G1', 'mFood', 2, 1)
    expect(api.fetchGiftBrandSummary).toHaveBeenCalledWith('G1', 'flashBee', 1, 1)
    expect(api.fetchGiftBrandSummary).toHaveBeenCalledWith('G1', 'flashBee', 2, 1)
    expect(container.textContent).toContain('availableGift · deliveryTab')
    expect(container.textContent).toContain('availableGift · groupBuyTab')
    expect(container.textContent).toContain('5dayUnit·100exposureUnit')
    // 口径备注两行：第一行只讲赠送、第二行只讲推广金
    expect(container.textContent).toContain('giftScopeHintGift')
    expect(container.textContent).toContain('giftScopeHintCredits')
    expect(container.querySelectorAll('.merchant-brand-card__note span').length).toBe(4)
  })

  it('切店只改草稿不取数；点「查询」才按新门店更新赠送与权重分', async () => {
    session.stores = [
      { id: 1, storeCode: 'S1', storeName: '澳門總店', groupCode: 'G1', groupName: '閃蜂集團', brand: 'flashBee', bizChannel: '1' },
      { id: 2, storeCode: 'S2', storeName: '氹仔分店', groupCode: 'G1', groupName: '閃蜂集團', brand: 'flashBee', bizChannel: '1' },
    ]
    const { container } = renderMetrics()
    await screen.findByText('2,000.00')
    await waitFor(() => expect(api.fetchGiftBrandSummary).toHaveBeenCalledTimes(2))
    const giftCallsBefore = api.fetchGiftBrandSummary.mock.calls.length
    openScopeSelect(container, 1)
    fireEvent.click(await screen.findByText('氹仔分店（S2）', { selector: '.ant-select-item-option-content' }))
    // 草稿阶段：赠送不重新取数，权重分仍按已提交门店 S1（hook 每次渲染都会调用，只断言参数不数次数）
    expect(api.fetchGiftBrandSummary.mock.calls.length).toBe(giftCallsBefore)
    expect(score.hook).toHaveBeenLastCalledWith(expect.objectContaining({ storeCode: 'S1', enabled: true }))
    expect(screen.queryByText('66.10')).not.toBeInTheDocument()
    await userEvent.click(screen.getByText('search'))
    await waitFor(() => expect(api.fetchGiftBrandSummary).toHaveBeenCalledWith('G1', 'flashBee', 1, 2))
    expect(score.hook).toHaveBeenLastCalledWith(expect.objectContaining({ storeCode: 'S2', enabled: true }))
    expect(await screen.findByText('66.10')).toBeInTheDocument()
  })

  it('平台会话（多集团员工）：集团可选且只列授权集团，切换集团后指标与门店跟随换口径', async () => {
    auth.sessionType = 'platform'
    session.stores = [
      { id: 1, storeCode: 'S1', storeName: '澳門總店', groupCode: 'G1', groupName: '集團一', brand: 'flashBee', bizChannel: '1' },
      { id: 2, storeCode: 'S2', storeName: '氹仔分店', groupCode: 'G2', groupName: '集團二', brand: 'mFood', bizChannel: '1' },
    ]
    const { container } = renderMetrics()
    await screen.findByText('2,000.00')
    const groupSelect = container.querySelectorAll('.merchant-purchase-metrics__scope .ant-select')[0]
    expect(groupSelect.classList.contains('ant-select-disabled')).toBe(false)
    openScopeSelect(container, 0)
    expect(await screen.findByText('集團二（G2）', { selector: '.ant-select-item-option-content' })).toBeInTheDocument()
    expect(screen.queryByText('集團三', { selector: '.ant-select-item-option-content' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByText('集團二（G2）', { selector: '.ant-select-item-option-content' }))
    await waitFor(() => expect(api.fetchFinAccountBalance).toHaveBeenCalledWith('G2', 'mFood'))
    expect(api.fetchGiftBrandSummary).toHaveBeenCalledWith('G2', 'mFood', 1, 2)
    expect(await screen.findByText('66.10')).toBeInTheDocument()
  })

  it('余额接口失败显示「--」＋重试，不伪造零；重试触发重新取数', async () => {
    api.fetchFinAccountBalance.mockResolvedValue(null)
    const { container } = renderMetrics()
    await waitFor(() => expect(api.fetchFinAccountBalance).toHaveBeenCalledTimes(2))
    expect(container.textContent).toContain('--')
        const retries = screen.getAllByText('retry')
    expect(retries.length).toBe(2)
    await userEvent.click(retries[0])
    await waitFor(() => expect(api.fetchFinAccountBalance).toHaveBeenCalledTimes(4))
  })

  it('无可见门店时不渲染品牌卡，也不发取数请求', async () => {
    session.stores = []
    session.storeCode = ''
    session.groupCode = ''
    const { container } = renderMetrics()
    await waitFor(() => expect(container.querySelectorAll('.merchant-brand-card').length).toBe(0))
    expect(api.fetchFinAccountBalance).not.toHaveBeenCalled()
    expect(api.fetchGiftBrandSummary).not.toHaveBeenCalled()
    expect(screen.getByText('scoreStoreHint')).toBeInTheDocument()
  })

  it('赠送只展示非零项：仅有曝光时不拼「0天」', async () => {
    api.fetchGiftBrandSummary.mockResolvedValue({ totalDays: 0, totalExposures: 100, items: [{ adType: 'traffic_ad', available: 100, unit: 'exposure' }] })
    const { container } = renderMetrics()
    expect((await screen.findAllByText('100exposureUnit')).length).toBe(4)
    expect(container.textContent).not.toContain('0dayUnit')
  })

  it('推广金入口深链带集团+品牌（不带门店筛选），落到独立明细菜单', async () => {
    renderMetrics('/promotion-sales-config?type=invincible_star&tab=groupBuy&storeCode=S1&brand=flashBee&biz=groupBuy')
    await screen.findByText('1,000.00')
    await userEvent.click(screen.getAllByText('balanceTab')[0])
    expect(screen.getByTestId('probe').textContent)
      .toBe('/promotion-sales-config/credits?groupCode=G1&walletBrand=mFood')
  })

  it('赠送入口深链带已提交门店与业务频道，落到独立赠送菜单', async () => {
    renderMetrics()
    await screen.findByText('1,000.00')
    await userEvent.click(screen.getAllByText('giftTab')[0])
    expect(screen.getByTestId('probe').textContent)
      .toBe('/promotion-sales-config/gift-ledger?storeCode=S1&biz=groupBuy')
  })

  it('权重分按已提交门店直显：区域排名只展示名次不展示总数', async () => {
    const { container } = renderMetrics()
    expect((await screen.findAllByText('88.50')).length).toBe(2)
    expect(screen.getAllByText('3').length).toBe(2)
    expect(container.textContent).not.toContain('/ 20')
    expect(container.querySelectorAll('.merchant-score-strip__brand').length).toBe(2)
    expect(score.hook).toHaveBeenCalledWith(expect.objectContaining({ storeCode: 'S1', brand: 'mFood', businessType: 2, enabled: true }))
    expect(score.hook).toHaveBeenCalledWith(expect.objectContaining({ storeCode: 'S1', brand: 'flashBee', businessType: 2, enabled: true }))
  })

  it('权重分明细入口带门店/品牌/频道参数落到评分明细页', async () => {
    session.stores = [{ id: 1, storeCode: 'S1', storeName: '澳門總店', groupCode: 'G1', groupName: '閃蜂集團', brand: 'flashBee', bizChannel: '1' }]
    renderMetrics()
    await screen.findByText('2,000.00')
    await userEvent.click(await screen.findByText('viewScoreDetail'))
    expect(screen.getByTestId('probe').textContent)
      .toBe('/promotion-sales-config/score?storeCode=S1&brand=flashBee&biz=groupBuy')
  })

  it('门店未配置品牌时权重分区显示提示，不取数', async () => {
    session.stores = [{ id: 1, storeCode: 'S1', storeName: '澳門總店', groupCode: 'G1', groupName: '閃蜂集團', brand: '', bizChannel: '1' }]
    renderMetrics()
    await waitFor(() => expect(api.fetchFinAccountBalance).not.toHaveBeenCalled())
    expect(screen.getByText('scoreStoreHint')).toBeInTheDocument()
    expect(score.hook).not.toHaveBeenCalled()
  })

  /**
   * 脱敏开关：推广资产是演示 / 截图高频模块，必须能一键盖住全部经营数字。
   * 只断言「推广金被盖住」不够：赠送、权重分、排名同属经营数据，漏一个就等于没脱敏。
   */
  it('脱敏开关一次盖住两品牌推广金 / 可用赠送 / 权重分 / 排名，再点恢复真实数值', async () => {
    const { container } = renderMetrics()
    await screen.findByText('1,000.00')
    // 默认不脱敏：四类数字都在
    expect(screen.getAllByText('88.50').length).toBe(2)
    expect(container.textContent).toContain('5dayUnit·100exposureUnit')

    fireEvent.click(screen.getByRole('button', { name: /maskAmounts/ }))
    // 两品牌 ×（推广金 + 到家赠送 + 到店赠送）= 6 处，两品牌 ×（权重分 + 排名）= 4 处
    const cardValues = Array.from(container.querySelectorAll('.merchant-brand-card__value'))
    expect(cardValues).toHaveLength(6)
    cardValues.forEach(node => expect(node.textContent).toBe('******'))
    const scoreValues = Array.from(container.querySelectorAll('.merchant-score-strip__metric b'))
    expect(scoreValues).toHaveLength(4)
    scoreValues.forEach(node => expect(node.textContent).toBe('******'))
    // 真实数值一个都不得残留（含赠送的天数 / 曝光与名次）
    for (const leaked of ['1,000.00', '2,000.00', '88.50', '5dayUnit', '100exposureUnit']) {
      expect(container.textContent).not.toContain(leaked)
    }
    expect(screen.getByRole('button', { name: /showAmounts/ })).toHaveAttribute('aria-pressed', 'true')

    fireEvent.click(screen.getByRole('button', { name: /showAmounts/ }))
    expect(await screen.findByText('1,000.00')).toBeInTheDocument()
    expect(screen.getByText('2,000.00')).toBeInTheDocument()
    expect(screen.getAllByText('88.50').length).toBe(2)
    expect(container.textContent).toContain('5dayUnit·100exposureUnit')
    expect(screen.getByRole('button', { name: /maskAmounts/ })).toHaveAttribute('aria-pressed', 'false')
  })

  /** 脱敏只改展示：加载中仍给加载指示、无数据仍给 --，不把「没有数据」伪装成「已隐藏」。 */
  it('脱敏不改写加载中与无数据口径，也不拦取数', async () => {
    api.fetchFinAccountBalance.mockImplementation(() => new Promise(() => { /* 永不 resolve：保持加载态 */ }))
    api.fetchGiftBrandSummary.mockResolvedValue(null)
    const { container } = renderMetrics()
    fireEvent.click(await screen.findByRole('button', { name: /maskAmounts/ }))
    await waitFor(() => expect(api.fetchGiftBrandSummary).toHaveBeenCalled())
    // 推广金仍在加载 → 加载指示而不是 ******
    expect(container.querySelectorAll('.merchant-brand-card__value .ant-spin').length).toBe(2)
    // 赠送无数据 → 四行都是 --
    const giftRows = Array.from(container.querySelectorAll('.merchant-brand-card__row'))
      .filter(row => (row.textContent ?? '').includes('availableGift'))
    expect(giftRows).toHaveLength(4)
    giftRows.forEach(row => expect(row.querySelector('.merchant-brand-card__value')?.textContent).toBe('--'))
    // 取数照旧发（脱敏不是权限边界，也不得因为隐藏而少拉数据）
    expect(api.fetchFinAccountBalance).toHaveBeenCalledWith('G1', 'mFood')
    expect(api.fetchGiftBrandSummary).toHaveBeenCalledWith('G1', 'mFood', 1, 1)
  })
})