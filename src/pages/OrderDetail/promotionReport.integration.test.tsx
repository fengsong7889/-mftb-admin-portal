/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属作者个人所有的专有软件，完整许可见仓库根目录 LICENSE。
 */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AdOrderDetail, AdOrderPromotionReport } from '@/api/adPromotion'
import { promotionMetrics, aggregatePromotionPaths } from '@/utils/adPromotionReport'
import OrderDetail from './index'
import MerchantPromoData from '../AppPreview/MerchantPromoData'

const state = vi.hoisted(() => ({
  fetchAdOrderDetail: vi.fn(), fetchAdOrderPromotionData: vi.fn(),
  fetchAdPricingActive: vi.fn(), fetchAdRevivePricingActive: vi.fn(), fetchAdSignboardPricingActive: vi.fn(),
  fetchAdTimeSlotPricingDetail: vi.fn(), refundAdOrder: vi.fn(), cancelAdOrder: vi.fn(),
}))
vi.mock('@/api/adPromotion', async importOriginal => ({
  ...(await importOriginal<typeof import('@/api/adPromotion')>()), ...state,
}))
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ hasPermission: () => false }) }))
vi.mock('@/hooks/useCountUp', () => ({ useCountUp: (value: number) => value, default: (value: number) => value }))
vi.mock('react-i18next', async () => {
  const { createInstance } = await import('i18next')
  const { default: zh } = await import('@/i18n/locales/zh-TW.json')
  const instance = createInstance()
  await instance.init({ lng: 'zh-TW', initAsync: false, resources: { 'zh-TW': { translation: zh } } })
  const t = instance.getFixedT('zh-TW')
  return { useTranslation: () => ({ t }), initReactI18next: { type: '3rdParty', init: () => {} } }
})

const detail: AdOrderDetail = {
  id: 1, orderNo: 'DDMOCK1', algoType: 15, algoId: 10, algoName: '投流算法', adName: '冬季推廣', pricingNo: 'DJ1',
  brand: 'flashBee', channel: 2, groupCode: 'G1', groupName: '集團', storeCode: 'S1', storeName: '門店',
  status: 2, originalAmount: 200, actualAmount: 200, discountAmount: 0, refundAmount: 0, refundEnabled: 1,
  orderTime: '2026-12-18 10:00:00', trafficImpressions: 1000, trafficMode: 'tier', trafficPackageName: '體驗包',
  refundPreview: { mode: 'traffic', currencyCode: 'MOP', refundEnabled: 1, rulesAvailable: true, canSubmit: true,
    paidAmount: 200, baseAmount: 200, discountAdjustmentAmount: 0, feeAmount: 17.6, refundAmount: 158.4,
    feePercent: 10, lines: [] },
  trafficRefundPreview: { purchased: 1000, consumed: 120, remaining: 880, unitPrice: 0.2, feePercent: 10,
    grossRefund: 176, feeAmount: 17.6, refundAmount: 158.4, allowRefund: true },
  items: [{ id: 10, bizDate: '', region: 0, originalPrice: 200, salePrice: 200, deliveryStatus: 1,
    impressions: 1000, consumedImpressions: 120, unitPrice: 0.2 }],
}
const report: AdOrderPromotionReport = {
  orderNo: 'DDMOCK1', algoType: 15, adName: '冬季推廣', source: 'MOCK', dataVersion: 4,
  summary: { purchasedImpressions: 1000, consumedImpressions: 400, remainingImpressions: 600,
    totalImpressions: 400, totalClicks: 32, promotionDays: 1, promotionSlots: 0, averageClickRate: 8 },
  records: [{ recordKey: '15:10', date: '2026-12-18', impressions: 400, clicks: 32, clickRate: 8, consumedAmount: 80,
    paths: { totalImpressions: 400, totalClicks: 32, unattributedImpressions: 0, unattributedClicks: 0,
      rows: [{ waterfallId: 'REAL-SNAPSHOT-ID', strategyCode: 'PATH1', strategyName: '已保存路徑', impressions: 400, clicks: 32 }] } }],
}
// 後台推廣數據頁仍用共享 promotionMetrics 的四項投流指標；商家端新版式改為 1 主 + 3 次級。
const metricLabels = ['購買曝光量', '已消耗曝光量', '剩餘曝光量', '平均點擊率']

function mountBackend() {
  return render(<MemoryRouter initialEntries={['/order-detail?id=DDMOCK1&from=ad-sales']}><OrderDetail /></MemoryRouter>)
}

beforeEach(() => {
  vi.clearAllMocks()
  state.fetchAdOrderDetail.mockResolvedValue(detail)
  state.fetchAdOrderPromotionData.mockResolvedValue(report)
  state.fetchAdPricingActive.mockResolvedValue(null)
  window.location.hash = '#/order-detail?id=DDMOCK1'
  localStorage.clear()
})

describe('后台与 APP 共用推广快照', () => {
  it('共同指标逐项相同，且使用快照消耗而非真实退款明细消耗', async () => {
    const backend = mountBackend()
    // 推广数据页签异步渲染，用 findByRole 等待挂载完成（避免 jsdom 下 fireEvent 假阴性）
    const promoTab = await screen.findByRole('tab', { name: /推廣數據$/ })
    fireEvent.click(promoTab)
    // 後台與 APP 端一致隱藏來源/版本標籤（OrderDetail 已移除該 Space 塊）；改用加載完成後的曝光路徑按鈕作為同步點
    await screen.findByRole('button', { name: '全部曝光路徑' })
    const backendCards = metricLabels.map(label => {
      const node = within(backend.container).getByText(label).parentElement
      expect(node).not.toBeNull()
      return node!.textContent ?? ''
    })
    expect(backendCards[0]).toContain('1,000')
    expect(backendCards[1]).toContain('400')
    expect(backendCards[2]).toContain('600')
    expect(backendCards[3]).toContain('8.0%')
    expect(within(backend.container).getByRole('button', { name: '全部曝光路徑' })).toBeInTheDocument()
    expect(within(backend.container).getByRole('button', { name: '曝光路徑明細' })).toBeInTheDocument()
    backend.unmount()
    const merchant = render(<MerchantPromoData orderNo="DDMOCK1" algoType={15} />)
    await screen.findByText('冬季推廣')
    // 商家端新版式：主卡總曝光量 + 3 次級（總點擊量/整體點擊率/累計消耗），與後台讀同一快照
    expect(screen.getByRole('group', { name: '總曝光量' })).toHaveTextContent('400')
    expect(screen.getByRole('group', { name: '總點擊量' })).toHaveTextContent('32')
    expect(screen.getByRole('group', { name: '整體點擊率' })).toHaveTextContent('8.0%')
    expect(screen.getByRole('group', { name: '累計消耗 (MOP)' })).toHaveTextContent('80.00')
    // 商家端主卡總曝光量(400) == 後台已消耗曝光量(400)，證明雙端共用同一快照
    expect(backendCards[1]).toContain('400')
    fireEvent.click(screen.getByRole('tab', { name: '明細' }))
    expect(merchant.container.querySelectorAll('.ap-pd-table-row')).toHaveLength(1)
    expect(screen.queryByText('成交單數')).not.toBeInTheDocument()
    expect(screen.queryByText('數據版本 4')).not.toBeInTheDocument()
    expect(screen.queryByText('模擬數據')).not.toBeInTheDocument()
    expect(report.dataVersion).toBe(4)
    expect(report.source).toBe('MOCK')
    expect(state.fetchAdOrderPromotionData).toHaveBeenCalledWith('DDMOCK1')
    expect(detail.trafficRefundPreview?.consumed).toBe(120)
  })

  it('快照路径来自数据库数据，不生成示例策略替代', () => {
    const paths = aggregatePromotionPaths(report.records)
    expect(paths.rows).toEqual(report.records[0].paths.rows)
    expect(paths.totalImpressions).toBe(400)
    expect(paths.unattributedImpressions).toBe(0)
  })

  it('报告失败不隐藏后台真实订单，重试恢复同一版本', async () => {
    state.fetchAdOrderPromotionData.mockRejectedValueOnce(new Error('unavailable'))
    mountBackend()
    await screen.findByText('冬季推廣')
    fireEvent.click(await screen.findByRole('tab', { name: /推廣數據$/ }))
    await screen.findByText('推廣數據載入失敗，請重試')
    expect(screen.getByText('冬季推廣')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /重\s*試/ }))
    await screen.findByRole('button', { name: '全部曝光路徑' })
    expect(state.fetchAdOrderPromotionData).toHaveBeenCalledTimes(2)
  })

  it('REAL 来源直接展示，不残留 Mock 提示', async () => {
    state.fetchAdOrderPromotionData.mockResolvedValue({ ...report, source: 'REAL' })
    render(<MerchantPromoData orderNo="DDMOCK1" algoType={15} />)
    await screen.findByText('冬季推廣')
    expect(screen.queryByText('真實數據')).not.toBeInTheDocument()
    expect(screen.queryByText('模擬數據')).not.toBeInTheDocument()
    expect(screen.getByRole('group', { name: '總曝光量' })).toHaveTextContent('400')
  })

  it('切换订单后迟到请求不覆盖新订单', async () => {
    let resolveOld!: (value: AdOrderPromotionReport) => void
    state.fetchAdOrderPromotionData.mockImplementation((no: string) => no === 'DDMOCK1'
      ? new Promise<AdOrderPromotionReport>(resolve => { resolveOld = resolve })
      : Promise.resolve({ ...report, orderNo: 'NEW', adName: '新廣告' }))
    const view = render(<MerchantPromoData orderNo="DDMOCK1" algoType={15} />)
    await waitFor(() => expect(state.fetchAdOrderPromotionData).toHaveBeenCalledWith('DDMOCK1'))
    view.rerender(<MerchantPromoData orderNo="NEW" algoType={15} />)
    await screen.findByText('新廣告')
    await act(async () => { resolveOld(report) })
    expect(screen.queryByText('冬季推廣')).not.toBeInTheDocument()
    expect(screen.getByText('新廣告')).toBeInTheDocument()
  })

  it('七类指标映射不引入成交字段', () => {
    for (const type of [1, 2, 3, 5, 13, 15, 16]) {
      const fields = promotionMetrics(report, type)
      expect(fields).toHaveLength(4)
      expect(fields.some(field => field.key === 'order')).toBe(false)
    }
  })
})
