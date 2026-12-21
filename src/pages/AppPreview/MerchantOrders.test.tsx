/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { message } from 'antd'
import type { AdOrderDetail, AdOrderPromotionReport } from '@/api/adPromotion'
import dayjs from 'dayjs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AlgorithmType } from '@mftb/contracts/recommendConstants'
import { OrdersScreen, OrderDetailScreen } from './MerchantOrders'

const api = vi.hoisted(() => ({
  fetchAdOrders: vi.fn(),
  fetchAdOrderDetail: vi.fn(),
  fetchAdOrderSummary: vi.fn(),
  fetchAdOrderPromotionData: vi.fn(),
  language: 'zh-TW',
  refundAdOrder: vi.fn(),
  refundAdOrderProduct: vi.fn(),
}))

vi.mock('@/api/adPromotion', async importOriginal => ({ ...(await importOriginal<typeof import('@/api/adPromotion')>()), ...api }))
vi.mock('react-i18next', async () => {
  const { createInstance } = await import('i18next')
  const { default: zh } = await import('@/i18n/locales/zh-TW.json')
  const { default: en } = await import('@/i18n/locales/en.json')
  const instance = createInstance()
  await instance.init({ lng: 'zh-TW', initAsync: false, resources: { 'zh-TW': { translation: zh }, en: { translation: en } } })
  const fixed = { zh: instance.getFixedT('zh-TW'), en: instance.getFixedT('en') }
  return { useTranslation: () => ({ t: api.language === 'en' ? fixed.en : fixed.zh }), initReactI18next: { type: '3rdParty', init: () => {} } }
})
vi.mock('./merchantContext', () => ({
  useMerchant: () => ({ brand: 'shanfeng', channel: 1 }),
}))
vi.mock('./MerchantStorePicker', () => ({
  readCurrentStore: () => ({ id: 1, storeCode: 'S1', groupCode: 'G1', brand: 'flashBee' }),
}))

const nav = { push: vi.fn(), back: vi.fn(), reset: vi.fn(), replace: vi.fn(), updateCurrent: vi.fn() }
afterEach(() => { message.destroy() })
const reviveOrder = {
  orderNo: 'REVIVE1',
  algoType: AlgorithmType.HOT_REVIVE_AD,
  status: 2,
  orderTime: dayjs().format('YYYY-MM-DD HH:mm:ss'),
  storeName: '復甦門店',
  purchaseDays: ['2026-12-18'],
  actualAmount: 100,
}
const starOrder = {
  orderNo: 'STAR1',
  algoType: AlgorithmType.INVINCIBLE_STAR,
  status: 2,
  orderTime: dayjs().format('YYYY-MM-DD HH:mm:ss'),
  storeName: '星星門店',
  itemCount: 1,
  actualAmount: 200,
}

describe('OrdersScreen 初始筛选', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    api.language = 'zh-TW'
    api.fetchAdOrders.mockImplementation((params?: { algoType?: number }) => Promise.resolve({
      records: params?.algoType === AlgorithmType.HOT_REVIVE_AD ? [reviveOrder] : [reviveOrder, starOrder],
      total: params?.algoType === AlgorithmType.HOT_REVIVE_AD ? 1 : 2,
    }))
  })

  it('从购买页进入时默认全部页签并只显示盘活复苏订单', async () => {
    const { container } = render(
      <OrdersScreen nav={nav as never} initialAlgoType={AlgorithmType.HOT_REVIVE_AD} />,
    )

    await waitFor(() => expect(container.querySelectorAll('.ap-ord-card')).toHaveLength(1))
    expect(api.fetchAdOrders).toHaveBeenCalledWith(expect.objectContaining({
      algoType: AlgorithmType.HOT_REVIVE_AD,
      brand: 'flashBee',
      channels: '2,3',
      groupCode: 'G1',
      storeCode: 'S1',
    }))
    expect(screen.getByText('復甦門店')).toBeInTheDocument()
    expect(screen.queryByText('星星門店')).not.toBeInTheDocument()
    expect(screen.getByRole('tab', { name: '全部' })).toHaveAttribute('aria-selected', 'true')
  })

  it('门店名称缺失不回显门店编码，广告ID保留末四位且接口归属不变', async () => {
    api.fetchAdOrders.mockResolvedValue({ records: [{ ...reviveOrder, storeName: '',
      storeCode: 'PRIVATE_STORE_902', pricingNo: 'PRIVATE_PRICING_0902' }], total: 1 })
    const { container } = render(<OrdersScreen nav={nav as never} initialAlgoType={AlgorithmType.HOT_REVIVE_AD} />)
    await waitFor(() => expect(container.querySelectorAll('.ap-ord-card')).toHaveLength(1))
    expect(screen.getByText('REVIVE1')).toBeInTheDocument()
    expect(container).not.toHaveTextContent('PRIVATE_STORE_902')
    expect(container).not.toHaveTextContent('PRIVATE_PRICING_0902')
    expect(container).toHaveTextContent('廣告ID PR0902')
    expect(container.querySelector('[title*="PRIVATE"], [aria-label*="PRIVATE"]')).toBeNull()
    expect(api.fetchAdOrders).toHaveBeenCalledWith(expect.objectContaining({ storeCode: 'S1', groupCode: 'G1' }))
  })
})

const detail: AdOrderDetail = {
  id: 1, orderNo: 'ORDER1', algoType: 15, algoId: 1, algoName: '投流算法', adName: '冬季推廣', pricingNo: 'DJ12340001',
  brand: 'flashBee', channel: 2, groupCode: 'G1', storeCode: 'S1', storeName: '測試門店', status: 2,
  originalAmount: 200, discountAmount: 0, actualAmount: 200, refundAmount: 0, refundEnabled: 1,
  trafficImpressions: 100, orderTime: '2026-12-17 10:00:00',
  trafficRefundPreview: { purchased: 100, consumed: 15, remaining: 85, unitPrice: 2, feePercent: 0,
    grossRefund: 170, feeAmount: 0, refundAmount: 170, allowRefund: true },
  items: [{ id: 1, bizDate: '', region: 0, originalPrice: 200, salePrice: 200, deliveryStatus: 1 }],
}
const report: AdOrderPromotionReport = {
  orderNo: 'ORDER1', algoType: 15, adName: '冬季推廣', source: 'MOCK', dataVersion: 1,
  summary: { purchasedImpressions: 100, consumedImpressions: 60, remainingImpressions: 40,
    totalImpressions: 60, totalClicks: 6, promotionDays: 2, promotionSlots: 0, averageClickRate: 10 },
  records: [10, 20, 30].map((impressions, index) => ({
    recordKey: `R${index + 1}`, date: index === 2 ? '2026-12-18' : '2026-12-17', impressions,
    clicks: impressions / 10, clickRate: 10, consumedAmount: impressions / 5,
    paths: { totalImpressions: impressions, totalClicks: impressions / 10, unattributedImpressions: 0, unattributedClicks: 0,
      rows: [{ waterfallId: `P${index}`, strategyCode: `CODE${index}`, strategyName: `已保存路徑${index}`,
        impressions, clicks: impressions / 10 }] },
  })),
}
function mountDetail(value: AdOrderDetail = detail) {
  api.fetchAdOrderDetail.mockResolvedValue(value)
  return render(<div className="ap-screen ap-screen--dialog-host"><OrderDetailScreen nav={nav as never} orderNo="ORDER1" /></div>)
}

describe('订单详情合并页签与手机退款确认', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    api.language = 'zh-TW'
    api.fetchAdOrderPromotionData.mockResolvedValue(report)
    api.refundAdOrder.mockResolvedValue({ ...detail, status: 4, refundAmount: 170 })
  })

  it('固定同一份基础信息，切换推广数据不跳新页面，不再有底部查看按钮', async () => {
    const view = mountDetail()
    await screen.findByText('冬季推廣')
    const header = view.container.querySelector('.ap-od-head')
    expect(header).toHaveTextContent('ORDER1')
    expect(header).toHaveTextContent('廣告ID DJ0001')
    expect(header).not.toHaveTextContent('DJ12340001')
    expect(header?.querySelector('[title*="DJ12340001"], [aria-label*="DJ12340001"]')).toBeNull()
    expect(screen.queryByRole('button', { name: '查看推廣數據' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('tab', { name: '推廣數據' }))
    await screen.findByText('每日推廣表現')
    expect(view.container.querySelector('.ap-od-head')).toBe(header)
    expect(view.container.querySelector('.ap-pd-head')).not.toBeInTheDocument()
    expect(nav.push).not.toHaveBeenCalled()
    expect(nav.replace).not.toHaveBeenCalled()
    expect(nav.updateCurrent).toHaveBeenCalledWith(expect.objectContaining({ key: 'orderDetail', section: 'promotion' }))
    fireEvent.click(screen.getByRole('tab', { name: '訂單信息' }))
    expect(view.container.querySelector('.ap-od-head')).toBe(header)
    expect(screen.getByRole('button', { name: '申請退款' })).toBeInTheDocument()
  })

  it('图表展示完整周期趋势，切换日期仍保留双层图与当日汇总', async () => {
    const view = mountDetail()
    await screen.findByText('冬季推廣')
    fireEvent.click(screen.getByRole('tab', { name: '推廣數據' }))
    await screen.findByText('每日推廣表現')
    expect(view.container.querySelectorAll('.ap-pd-chart-line')).toHaveLength(3)
    expect(view.container.querySelector('.ap-pd-chart-line')?.getAttribute('d')).toContain('L')
    expect(view.container.querySelectorAll('.ap-pd-chart-value')).toHaveLength(6)
    fireEvent.click(screen.getByRole('button', { name: '查看 2026-12-18 推廣數據' }))
    const readout = view.container.querySelector('.ap-pd-chart-readout')
    expect(readout).toHaveTextContent('曝光 30')
    expect(readout).toHaveTextContent('點擊 3')
    expect(readout).toHaveTextContent('MOP 6.00')
    fireEvent.click(screen.getByRole('switch', { name: '顯示圖表數值' }))
    expect(view.container.querySelectorAll('.ap-pd-chart-value')).toHaveLength(0)
    fireEvent.click(screen.getByRole('tab', { name: '明細列表' }))
    expect(view.container.querySelectorAll('.ap-pd-day-record')).toHaveLength(2)
    fireEvent.click(within(view.container.querySelector('.ap-pd-day-record')!).getByRole('button', { name: '曝光路徑明細' }))
    expect(nav.push).toHaveBeenCalledWith({ key: 'promotionPaths', orderNo: 'ORDER1', recordKeys: ['R1', 'R2'], date: '2026-12-17', dateFrom: undefined, dateTo: undefined })
    expect(nav.updateCurrent).toHaveBeenLastCalledWith({ key: 'orderDetail', orderNo: 'ORDER1', section: 'promotion', promotionView: 'list', promotionDate: '2026-12-18', promotionPeriod: { range: 'all' } })
    expect(nav.replace).not.toHaveBeenCalled()
  })

  it('全部曝光路径跨查询周期汇总，自定义弹层确认后只保留所选区间', async () => {
    const view = mountDetail()
    await screen.findByText('冬季推廣')
    fireEvent.click(screen.getByRole('tab', { name: '推廣數據' }))
    await screen.findByText('每日推廣表現')
    fireEvent.click(screen.getByRole('button', { name: '全部曝光路徑' }))
    expect(nav.push).toHaveBeenCalledWith({ key: 'promotionPaths', orderNo: 'ORDER1', recordKeys: ['R1', 'R2', 'R3'], date: undefined, dateFrom: undefined, dateTo: undefined })
    fireEvent.click(screen.getByRole('button', { name: '自定義' }))
    const sheet = await screen.findByRole('dialog', { name: '選擇推廣日期' })
    fireEvent.click(within(sheet).getByRole('button', { name: '2026-12-18' }))
    fireEvent.click(within(sheet).getByRole('button', { name: '2026-12-17' }))
    fireEvent.click(within(sheet).getByRole('button', { name: '確定（共 2 天）' }))
    expect(nav.updateCurrent).toHaveBeenLastCalledWith(expect.objectContaining({ promotionPeriod: { range: 'custom', from: '2026-12-17', to: '2026-12-18' } }))
    fireEvent.click(screen.getByRole('tab', { name: '明細列表' }))
    expect(view.container.querySelectorAll('.ap-pd-day-record')).toHaveLength(2)
  })

  it('退款确认直接在手机容器内，金额采用真实后端预估而非模拟消耗', async () => {
    const view = mountDetail()
    const trigger = await screen.findByRole('button', { name: '申請退款' })
    trigger.focus()
    fireEvent.click(trigger)
    const dialog = screen.getByRole('dialog', { name: '確認申請退款？' })
    expect(dialog.closest('.ap-dialog-mask')?.parentElement).toBe(view.container.firstElementChild)
    expect(document.querySelector('.ant-modal-root')).not.toBeInTheDocument()
    expect(dialog).toHaveTextContent('ORDER1')
    expect(dialog).toHaveTextContent('MOP 200.00')
    expect(dialog).toHaveTextContent('MOP 170.00')
    expect(screen.getByRole('button', { name: '暫不退款' })).toHaveFocus()
    fireEvent.click(screen.getByRole('button', { name: '暫不退款' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(api.refundAdOrder).not.toHaveBeenCalled()
    expect(trigger).toHaveFocus()
  })

  it('确认弹窗焦点循环，Escape取消时不调用退款接口', async () => {
    mountDetail()
    fireEvent.click(await screen.findByRole('button', { name: '申請退款' }))
    const confirm = screen.getByRole('button', { name: '確認退款' })
    confirm.focus()
    fireEvent.keyDown(confirm, { key: 'Tab' })
    expect(screen.getByRole('button', { name: '暫不退款' })).toHaveFocus()
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true })
    expect(confirm).toHaveFocus()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(api.refundAdOrder).not.toHaveBeenCalled()
  })

  it('提交中防重复且不能关闭，成功后关闭弹窗并更新真实订单状态', async () => {
    let resolve!: (value: AdOrderDetail) => void
    api.refundAdOrder.mockReturnValue(new Promise<AdOrderDetail>(done => { resolve = done }))
    mountDetail()
    fireEvent.click(await screen.findByRole('button', { name: '申請退款' }))
    fireEvent.click(screen.getByRole('button', { name: '確認退款' }))
    fireEvent.click(screen.getByRole('button', { name: '提交中…' }))
    expect(api.refundAdOrder).toHaveBeenCalledOnce()
    expect(screen.getByRole('button', { name: '暫不退款' })).toBeDisabled()
    const dialog = screen.getByRole('dialog')
    fireEvent.keyDown(document, { key: 'Escape' })
    fireEvent.click(dialog.closest('.ap-dialog-mask')!)
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    await act(async () => resolve({ ...detail, status: 4, refundAmount: 170 }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '申請退款' })).not.toBeInTheDocument()
  })

  it('退款失败保留确认内容并允许重试，不错误显示成功状态', async () => {
    api.refundAdOrder.mockRejectedValue(new Error('網絡暫時不可用'))
    mountDetail()
    fireEvent.click(await screen.findByRole('button', { name: '申請退款' }))
    fireEvent.click(screen.getByRole('button', { name: '確認退款' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('網絡暫時不可用')
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '確認退款' })).not.toBeDisabled()
    expect(screen.getByRole('button', { name: '暫不退款' })).not.toBeDisabled()
  })

  it('商品行退款保留单独商品归属，不误调用整单接口', async () => {
    const value = { ...detail, products: [
      { productId: 'P1', productName: '商品甲', cellCount: 1, activeCount: 1, amount: 12.34 },
      { productId: 'P2', productName: '商品乙', cellCount: 1, activeCount: 1, amount: 56.78 },
    ] }
    api.refundAdOrderProduct.mockResolvedValue(value)
    mountDetail(value)
    await screen.findByText('商品甲')
    fireEvent.click(screen.getAllByRole('button', { name: '退款' })[0])
    const dialog = screen.getByRole('dialog', { name: '確認退款該商品？' })
    expect(dialog).toHaveTextContent('商品甲')
    expect(dialog).toHaveTextContent('MOP 12.34')
    fireEvent.click(within(dialog).getByRole('button', { name: '確認退款' }))
    await waitFor(() => expect(api.refundAdOrderProduct).toHaveBeenCalledWith('ORDER1', 'P1'))
    expect(api.refundAdOrder).not.toHaveBeenCalled()
  })

  it('商品名称缺失时不回显商品ID，退款仍携带内部商品归属', async () => {
    const value = { ...detail, products: [
      { productId: 'PRIVATE_PRODUCT_902', productName: '', cellCount: 1, activeCount: 1, amount: 12.34 },
      { productId: 'P2', productName: '商品乙', cellCount: 1, activeCount: 1, amount: 56.78 },
    ] }
    api.refundAdOrderProduct.mockResolvedValue(value)
    const view = mountDetail(value)
    await screen.findByText('商品名稱未記錄')
    expect(view.container).not.toHaveTextContent('PRIVATE_PRODUCT_902')
    fireEvent.click(screen.getAllByRole('button', { name: '退款' })[0])
    const dialog = screen.getByRole('dialog', { name: '確認退款該商品？' })
    expect(dialog).toHaveTextContent('商品名稱未記錄')
    expect(dialog).not.toHaveTextContent('PRIVATE_PRODUCT_902')
    fireEvent.click(within(dialog).getByRole('button', { name: '確認退款' }))
    await waitFor(() => expect(api.refundAdOrderProduct).toHaveBeenCalledWith('ORDER1', 'PRIVATE_PRODUCT_902'))
  })

  it('退款未开放时提示后台口径，已完成终态不再提示', async () => {
    const view = mountDetail({ ...detail, refundEnabled: 2 })
    await screen.findByText('冬季推廣')
    expect(screen.queryByRole('button', { name: '申請退款' })).not.toBeInTheDocument()
    expect(view.container.querySelector('.ap-od-actions')).not.toBeInTheDocument()
    expect(view.container.querySelector('.ap-od-hint')).toHaveTextContent('該訂單不允許退款。如有疑問請聯繫客服。')
    const completed = mountDetail({ ...detail, refundEnabled: 2, status: 3 })
    await screen.findByText('冬季推廣')
    expect(completed.container.querySelector('.ap-od-hint')).not.toBeInTheDocument()
  })

  it('英文切换展示新页签、退款确认与图表视图文案', async () => {
    api.language = 'en'
    mountDetail()
    await screen.findByText('冬季推廣')
    expect(screen.getByRole('tab', { name: 'Order Information' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('tab', { name: 'Promotion Data' }))
    await screen.findByText('Daily Promotion Performance')
    expect(screen.getByRole('tab', { name: 'Chart Overview' })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Detail List' })).toBeInTheDocument()
  })
})
