/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { message } from 'antd'
import type { AdOrderDetail, AdOrderPromotionReport, AdRefundPreview } from '@/api/adPromotion'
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

  it('推广记录列表不展示商圈/日期/时段数量（避免撑大卡片），但保留商品名与金额', async () => {
    api.fetchAdOrders.mockResolvedValue({
      records: [
        {
          ...starOrder,
          orderNo: 'STAR-SLOT-1',
          adName: '無敵星星黃金版',
          targetType: 2,
          storeName: '',
          productName: '豪華雙人團購餐',
          dateSlots: [{ date: dayjs().add(3, 'day').format('YYYY-MM-DD'), region: 1, slots: ['breakfast', 'lunch'] }],
          itemCount: 2,
          originalAmount: 200,
          discountAmount: 20,
          actualAmount: 180,
          refundAmount: 0,
        },
      ],
      total: 1,
    })
    const { container } = render(<OrdersScreen nav={nav as never} initialAlgoType={AlgorithmType.INVINCIBLE_STAR} />)
    await waitFor(() => expect(container.querySelectorAll('.ap-ord-card')).toHaveLength(1))
    expect(container).toHaveTextContent('豪華雙人團購餐')
    expect(container).toHaveTextContent('已省 20.00')
    expect(container).toHaveTextContent('180.00')
    // 商圈、投放日期与时段数量仅在详情展示，列表卡片不再渲染
    // 投放日期取 today+3：卡片会展示「下單 <今天>」，与今天同日的日期会让断言假红
    expect(container).not.toHaveTextContent('黑沙環區')
    expect(container).not.toHaveTextContent(dayjs().add(3, 'day').format('YYYY-MM-DD'))
    expect(container).not.toHaveTextContent('個時段')
  })
})

const refundPreview: AdRefundPreview = {
  mode: 'traffic', currencyCode: 'MOP', refundEnabled: 1, rulesAvailable: true, canSubmit: true,
  refundFeePercent: 0, paidAmount: 200, baseAmount: 170, discountAdjustmentAmount: 0,
  feeAmount: 0, refundAmount: 170, feePercent: 0, lines: [],
}
const productPreview = (amount: number): AdRefundPreview => ({ ...refundPreview, mode: 'scheduled',
  paidAmount: amount, baseAmount: amount, refundAmount: amount, remainDays: 5, cancelFeeTiers: null })

const detail: AdOrderDetail = {
  id: 1, orderNo: 'ORDER1', algoType: 15, algoId: 1, algoName: '投流算法', adName: '冬季推廣', pricingNo: 'DJ12340001',
  brand: 'flashBee', channel: 2, groupCode: 'G1', storeCode: 'S1', storeName: '測試門店', status: 2,
  originalAmount: 200, discountAmount: 0, actualAmount: 200, refundAmount: 0, refundEnabled: 1,
  trafficImpressions: 100, orderTime: '2026-12-17 10:00:00', refundPreview,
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
  return render(<div className="ap-screen ap-screen--dialog-host"><OrderDetailScreen nav={nav as never} orderNo={value.orderNo} /></div>)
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

  it('趋势图展示单指标折线与数值开关，明细列表按日倒序展示曝光路径入口', async () => {
    const view = mountDetail()
    await screen.findByText('冬季推廣')
    fireEvent.click(screen.getByRole('tab', { name: '推廣數據' }))
    await screen.findByText('每日推廣表現')
    // 趋势图单折线与单数据节点
    expect(view.container.querySelectorAll('.ap-pd-trend-line')).toHaveLength(1)
    expect(view.container.querySelectorAll('.ap-pd-trend-dot')).toHaveLength(2)
    // 数值开关与节点数值文本（2 个日期，首尾与峰值点必显）
    expect(view.container.querySelectorAll('.ap-pd-trend-value')).toHaveLength(2)
    fireEvent.click(screen.getByRole('switch', { name: '顯示圖表數值' }))
    expect(view.container.querySelectorAll('.ap-pd-trend-value')).toHaveLength(0)
    // 切换到明细列表，按日期倒序逐日展示，点击整行触发路径下钻
    fireEvent.click(screen.getByRole('tab', { name: '明細' }))
    const rows = view.container.querySelectorAll('.ap-pd-table-row')
    expect(rows).toHaveLength(2)
    expect(rows[0]).toHaveTextContent('12/18')
    fireEvent.click(rows[1] as HTMLElement)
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
    fireEvent.click(screen.getByRole('tab', { name: '明細' }))
    expect(view.container.querySelectorAll('.ap-pd-table-row')).toHaveLength(2)
  })

  it('退款确认直接在手机容器内，金额采用真实后端预估而非模拟消耗', async () => {
    const view = mountDetail()
    const trigger = await screen.findByRole('button', { name: '申請退款' })
    trigger.focus()
    fireEvent.click(trigger)
    const dialog = screen.getByRole('dialog', { name: '確認申請退款？' })
    expect(dialog.closest('.ap-dialog-mask')?.parentElement).toBe(view.container.firstElementChild)
    expect(document.querySelector('.ant-modal-root')).not.toBeInTheDocument()
    // 确认弹窗不再展示广告名称与订单号
    expect(dialog).not.toHaveTextContent('ORDER1')
    expect(dialog).not.toHaveTextContent('冬季推廣')
    await waitFor(() => expect(dialog).toHaveTextContent('MOP 200.00'))
    expect(api.fetchAdOrderDetail).toHaveBeenCalledTimes(2)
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
    await waitFor(() => expect(screen.getByRole('button', { name: '確認退款' })).not.toBeDisabled())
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
    await waitFor(() => expect(screen.getByRole('button', { name: '確認退款' })).not.toBeDisabled())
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
    await waitFor(() => expect(screen.getByRole('button', { name: '確認退款' })).not.toBeDisabled())
    fireEvent.click(screen.getByRole('button', { name: '確認退款' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('網絡暫時不可用')
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '確認退款' })).not.toBeDisabled()
    expect(screen.getByRole('button', { name: '暫不退款' })).not.toBeDisabled()
  })

  it('商品行退款保留单独商品归属，不误调用整单接口', async () => {
    const value = { ...detail, products: [
      { productId: 'P1', productName: '商品甲', cellCount: 1, activeCount: 1, amount: 12.34, refundPreview: productPreview(12.34) },
      { productId: 'P2', productName: '商品乙', cellCount: 1, activeCount: 1, amount: 56.78, refundPreview: productPreview(56.78) },
    ] }
    api.refundAdOrderProduct.mockResolvedValue(value)
    mountDetail(value)
    await screen.findByText('商品甲')
    fireEvent.click(screen.getAllByRole('button', { name: '退款' })[0])
    const dialog = screen.getByRole('dialog', { name: '確認退款該商品？' })
    expect(dialog).toHaveTextContent('商品甲')
    await waitFor(() => expect(dialog).toHaveTextContent('MOP 12.34'))
    fireEvent.click(within(dialog).getByRole('button', { name: '確認退款' }))
    await waitFor(() => expect(api.refundAdOrderProduct).toHaveBeenCalledWith('ORDER1', 'P1'))
    expect(api.refundAdOrder).not.toHaveBeenCalled()
  })

  it('商品名称缺失时不回显商品ID，退款仍携带内部商品归属', async () => {
    const value = { ...detail, products: [
      { productId: 'PRIVATE_PRODUCT_902', productName: '', cellCount: 1, activeCount: 1, amount: 12.34, refundPreview: productPreview(12.34) },
      { productId: 'P2', productName: '商品乙', cellCount: 1, activeCount: 1, amount: 56.78, refundPreview: productPreview(56.78) },
    ] }
    api.refundAdOrderProduct.mockResolvedValue(value)
    const view = mountDetail(value)
    await screen.findByText('商品名稱未記錄')
    expect(view.container).not.toHaveTextContent('PRIVATE_PRODUCT_902')
    fireEvent.click(screen.getAllByRole('button', { name: '退款' })[0])
    const dialog = screen.getByRole('dialog', { name: '確認退款該商品？' })
    expect(dialog).toHaveTextContent('商品名稱未記錄')
    expect(dialog).not.toHaveTextContent('PRIVATE_PRODUCT_902')
    await waitFor(() => expect(within(dialog).getByRole('button', { name: '確認退款' })).not.toBeDisabled())
    fireEvent.click(within(dialog).getByRole('button', { name: '確認退款' }))
    await waitFor(() => expect(api.refundAdOrderProduct).toHaveBeenCalledWith('ORDER1', 'PRIVATE_PRODUCT_902'))
  })

  it('退款未开放时由退款规则卡片统一提示，不重复显示冗余小字，已完成终态不提示', async () => {
    const view = mountDetail({ ...detail, refundEnabled: 2, refundPreview: { ...refundPreview, refundEnabled: 2, canSubmit: false } })
    await screen.findByText('冬季推廣')
    expect(screen.queryByRole('button', { name: '申請退款' })).not.toBeInTheDocument()
    expect(view.container.querySelector('.ap-od-actions')).not.toBeInTheDocument()
    expect(view.container.querySelector('.ap-od-hint')).not.toBeInTheDocument()
    expect(view.container.querySelector('.ap-order-refund-rules')).toHaveTextContent('本訂單不支持退款，敬請知悉')
    const completed = mountDetail({ ...detail, refundEnabled: 2, status: 3, refundPreview: { ...refundPreview, refundEnabled: 2, canSubmit: false } })
    await screen.findByText('冬季推廣')
    expect(completed.container.querySelector('.ap-od-hint')).not.toBeInTheDocument()
  })

  it.each([1, 3, 5, 13, 16])('广告类型 %s 展示成交退款规则，零天100%扣费到账0仍允许确认退款', async algoType => {
    const preview: AdRefundPreview = { ...productPreview(0.12), canSubmit: true, remainDays: 0,
      cancelFeeTiers: '[{"remainDays":0,"ratio":100},{"remainDays":3,"ratio":80}]',
      feePercent: 100, feeAmount: 0.12, refundAmount: 0,
      lines: [{ bizDate: '2026-12-24', remainDays: 0, feePercent: 100, itemCount: 1, baseAmount: 0.12, refundAmount: 0 }] }
    const view = mountDetail({ ...detail, orderNo: 'DDWD202612240000', algoType, actualAmount: 0.12, refundPreview: preview })
    await screen.findByText('冬季推廣')
    expect(view.container.querySelector('.ap-order-refund-rules')).toHaveTextContent('訂單退款扣費比例')
    expect(view.container.querySelector('.ap-order-refund-rules')).toHaveTextContent('推廣前 0 天內扣 100%')
    fireEvent.click(screen.getByRole('button', { name: '申請退款' }))
    const dialog = screen.getByRole('dialog', { name: '確認申請退款？' })
    await waitFor(() => expect(dialog).toHaveTextContent('預計到賬金額'))
    // 精简后只保留扣费比例/扣费金额/预计到账，不再出现退款基数与公式
    expect(dialog).not.toHaveTextContent('本次退款基數')
    expect(dialog).not.toHaveTextContent('預計到賬 =')
    expect(dialog).toHaveTextContent('100%')
    expect(dialog.querySelector('.ap-refund-arrival')).toHaveTextContent('MOP 0.00')
    const confirm = within(dialog).getByRole('button', { name: '確認退款' })
    await waitFor(() => expect(confirm).not.toBeDisabled())
    fireEvent.click(confirm)
    await waitFor(() => expect(api.refundAdOrder).toHaveBeenCalledWith('DDWD202612240000'))
    expect(api.fetchAdOrderDetail).toHaveBeenLastCalledWith('DDWD202612240000')
  })

  it('缺少预估或快照待核验时禁止确认，不回落实付作为退款金额', async () => {
    mountDetail({ ...detail, refundPreview: undefined })
    fireEvent.click(await screen.findByRole('button', { name: '申請退款' }))
    const dialog = screen.getByRole('dialog')
    await waitFor(() => expect(dialog).toHaveTextContent('未取得退款預估'))
    expect(dialog.querySelector('.ap-refund-arrival')).toBeNull()
    expect(within(dialog).getByRole('button', { name: '確認退款' })).toBeDisabled()
    expect(api.refundAdOrder).not.toHaveBeenCalled()
  })

  it('跨天多档退款按本次综合费率展示，不逐日罗列', async () => {
    const preview: AdRefundPreview = { ...productPreview(200), canSubmit: true, remainDays: null,
      feePercent: null, feeAmount: 120, refundAmount: 80,
      lines: [{ bizDate: '2026-12-24', remainDays: 0, feePercent: 100, itemCount: 1, baseAmount: 100, refundAmount: 0 },
        { bizDate: '2026-12-26', remainDays: 2, feePercent: 20, itemCount: 1, baseAmount: 100, refundAmount: 80 }] }
    mountDetail({ ...detail, algoType: 1, refundPreview: preview })
    fireEvent.click(await screen.findByRole('button', { name: '申請退款' }))
    const dialog = screen.getByRole('dialog')
    // 综合费率 = 扣费 120 / 基数 200 = 60%，到账 80
    await waitFor(() => expect(dialog.querySelector('.ap-refund-arrival')).toHaveTextContent('MOP 80.00'))
    expect(dialog).toHaveTextContent('60%')
    expect(dialog).not.toHaveTextContent('本次退款基數')
  })

  it('新店赠送订单预估仅终止推广，不承诺回补推广金或赠送天数', async () => {
    mountDetail({ ...detail, algoType: 2, refundEnabled: undefined, refundPreview: {
      ...productPreview(0), mode: 'newStore', reason: '退款僅終止推廣，無推廣金或贈送天數回補。' } })
    fireEvent.click(await screen.findByRole('button', { name: '申請退款' }))
    const dialog = screen.getByRole('dialog')
    await waitFor(() => expect(dialog).toHaveTextContent('無推廣金或贈送天數回補'))
    expect(dialog.querySelector('.ap-refund-arrival')).toBeNull()
  })

  it('英文切换展示新页签、退款确认与图表视图文案', async () => {
    api.language = 'en'
    mountDetail()
    await screen.findByText('冬季推廣')
    expect(screen.getByRole('tab', { name: 'Order Information' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('tab', { name: 'Promotion Data' }))
    await screen.findByText('Daily Promotion Performance')
    expect(screen.getByRole('tab', { name: 'Trend' })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Details' })).toBeInTheDocument()
  })
})
