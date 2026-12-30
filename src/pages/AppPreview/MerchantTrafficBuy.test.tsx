/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import MerchantTrafficBuy from './MerchantTrafficBuy'
import MerchantTimeSlotBuy from './MerchantTimeSlotBuy'
import { RecommendChannel, ServiceStatus } from '@mftb/contracts/recommendConstants'
import type { AdPricingTimeSlot } from '@/api/adPromotion'
import i18n from '@/i18n'
import type { MobileNavApi, MerchantScreen } from './nav'

const state = vi.hoisted(() => ({
  mainPeriod: 1 as number | undefined,
  paymentRule: { mode: 'promo_only', switchable: false, mixedPayment: false },
  fetchAdTrafficPricingList: vi.fn(), fetchAdTrafficPricingDetail: vi.fn(), placeAdTrafficOrder: vi.fn(),
  fetchAdTimeSlotPricingList: vi.fn(), fetchAdTimeSlotPurchasedCells: vi.fn(), placeAdTimeSlotOrder: vi.fn(),
  fetchFinAccountBalance: vi.fn(), fetchGiftAvailableDays: vi.fn(), setAdSalesListContext: vi.fn(),
  searchWaterfallCatalog: vi.fn(),
}))
vi.mock('@/api/waterfallCatalog', () => ({
  searchWaterfallCatalog: state.searchWaterfallCatalog,
  fetchCatalogGroups: vi.fn().mockResolvedValue([]),
}))
vi.mock('@/api/adPromotion', () => ({
  fetchAdTrafficPricingList: state.fetchAdTrafficPricingList,
  fetchAdTrafficPricingDetail: state.fetchAdTrafficPricingDetail,
  placeAdTrafficOrder: state.placeAdTrafficOrder,
  fetchAdTimeSlotPricingList: state.fetchAdTimeSlotPricingList,
  fetchAdTimeSlotPurchasedCells: state.fetchAdTimeSlotPurchasedCells,
  placeAdTimeSlotOrder: state.placeAdTimeSlotOrder,
  setAdSalesListContext: state.setAdSalesListContext,
}))
vi.mock('@/api/finance', () => ({ fetchFinAccountBalance: state.fetchFinAccountBalance }))
vi.mock('@/api/gift', () => ({ fetchGiftAvailableDays: state.fetchGiftAvailableDays }))
vi.mock('@/hooks/usePaymentRule', () => ({ usePaymentRule: () => state.paymentRule }))
vi.mock('./MerchantStorePicker', () => ({ readCurrentStore: () => ({
  id: 1, storeCode: 'S1', storeName: '測試門店', groupCode: 'G1', mainPeriod: state.mainPeriod,
  bdList: [{ bdEmpId: 'BD1', bdName: '業務員' }],
}) }))
vi.mock('./merchantContext', () => ({ useMerchant: () => ({ brand: 'shanfeng', store: null }) }))
vi.mock('./AdExampleBanner', async importOriginal => ({
  ...await importOriginal<typeof import('./AdExampleBanner')>(),
  MerchantAdPreview: ({ name }: { name: string }) => <div>{name}</div>, MerchantAdChoice: () => null,
}))

const nav: MobileNavApi<MerchantScreen> = {
  current: { key: 'home' }, stack: [{ key: 'home' }], canGoBack: true,
  push: vi.fn(), back: vi.fn(), reset: vi.fn(), replace: vi.fn(),
}
const pricing = { id: 101, pricingNo: 'DJTL0001', algoId: 11, adName: '測試投流', bizChannel: 1,
  tiers: [{ id: 5, tierName: '體驗包', impressions: 1000, price: 200, onSale: 1 }], ladder: [] }
async function mount() {
  const view = render(<MerchantTrafficBuy nav={nav} algoType={15} algoId={11} algoName="投流" channel={2} />)
  await screen.findByRole('button', { name: /體驗包/ })
  return view
}
const customMode = () => fireEvent.click(screen.getByRole('tab', { name: /自定義日期/ }))
const openDate = () => {
  fireEvent.click(screen.getByRole('button', { name: '選擇投流日期' }))
  return within(screen.getByRole('dialog', { name: '選擇投流日期' }))
}

beforeEach(async () => {
  await i18n.changeLanguage('zh-TW')
  vi.clearAllMocks()
  state.mainPeriod = 1
  state.paymentRule = { mode: 'promo_only', switchable: false, mixedPayment: false }
  vi.spyOn(Date, 'now').mockReturnValue(new Date(2026, 11, 18, 12, 10).getTime())
  state.fetchAdTrafficPricingList.mockResolvedValue({ records: [pricing], total: 1 })
  state.fetchAdTrafficPricingDetail.mockResolvedValue(pricing)
  state.fetchAdTimeSlotPricingList.mockResolvedValue({ records: [], total: 0 })
  state.fetchAdTimeSlotPurchasedCells.mockResolvedValue([])
  state.placeAdTimeSlotOrder.mockResolvedValue({ orderNo: 'TIMESLOT-TEST', actualAmount: 160 })
  state.fetchFinAccountBalance.mockResolvedValue({ virtualBalance: 1000 })
  state.fetchGiftAvailableDays.mockResolvedValue(0)
  state.placeAdTrafficOrder.mockResolvedValue({ orderNo: 'ORDER-TEST' })
  state.searchWaterfallCatalog.mockResolvedValue({ records: [], total: 0 })
})
afterEach(() => vi.restoreAllMocks())

describe('商家端投流·投放时机', () => {
  it('选择流量包后按定价ID真实下单', async () => {
    const originalPricing = { id: 21, pricingNo: 'DJTL0021', algoId: 15, algoName: '投流算法',
      adName: '外賣流量包', brand: 'flashBee', bizChannel: 1, status: 1 }
    state.fetchAdTrafficPricingList.mockResolvedValue({ records: [originalPricing], total: 1 })
    state.fetchAdTrafficPricingDetail.mockResolvedValue({ ...originalPricing,
      customMinQty: 100, customStep: 100, refundEnabled: 1, refundFeePercent: 10,
      tiers: [{ id: 31, tierName: '成長包', impressions: 5000, price: 900, onSale: 1 }],
      ladder: [{ id: 41, minQty: 100, maxQty: 0, unitPrice: 0.2 }],
    })
    state.fetchFinAccountBalance.mockResolvedValue({ virtualBalance: 2000 })
    state.placeAdTrafficOrder.mockResolvedValue({ orderNo: 'TRAFFIC1' })
    render(<MerchantTrafficBuy nav={nav} algoType={15} algoId={15} algoName="投流算法" channel={2} />)
    expect(await screen.findByText('外賣流量包')).toBeInTheDocument()
    fireEvent.click(await screen.findByRole('button', { name: /成長包/ }))
    await waitFor(() => expect(screen.getByRole('button', { name: '確認訂單' })).toBeEnabled())
    fireEvent.click(screen.getByRole('button', { name: '確認訂單' }))
    fireEvent.click(await screen.findByRole('button', { name: '確認購買' }))
    await waitFor(() => expect(state.placeAdTrafficOrder).toHaveBeenCalledWith(expect.objectContaining({
      pricingId: 21, mode: 'tier', tierId: 31, entryLine: 'delivery',
      groupCode: 'G1', storeCode: 'S1', bdEmpId: 'BD1',
    }), { silent: true }))
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith(expect.objectContaining({
      key: 'success', orderNo: 'TRAFFIC1', result: expect.objectContaining({ order: { orderNo: 'TRAFFIC1' } }),
    })))
  })

  it('切换模式不弹窗，主营今天过起投时刻统一显示不可选而非已开始', async () => {
    await mount()
    customMode()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    const dialog = openDate()
    expect(dialog.getByRole('button', { name: /今天.*12\/18.*不可選/ })).toBeDisabled()
    expect(dialog.queryByText('已開始')).not.toBeInTheDocument()
    fireEvent.click(dialog.getByRole('button', { name: '關閉' }))
    expect(screen.getByRole('tab', { name: /自定義日期/ })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('button', { name: '確認訂單' })).toBeDisabled()
  })

  it('保存日期后修改草稿再关闭不丢原值，主营和全天安排不串用', async () => {
    await mount()
    customMode()
    let dialog = openDate()
    fireEvent.click(dialog.getByRole('button', { name: /12\/20/ }))
    fireEvent.click(dialog.getByRole('button', { name: '確定日期' }))
    expect(screen.getByRole('button', { name: '選擇投流日期' })).toHaveTextContent('12月20日')
    dialog = openDate()
    fireEvent.click(dialog.getByRole('button', { name: /12\/21/ }))
    fireEvent.click(dialog.getByRole('button', { name: '關閉' }))
    expect(screen.getByRole('button', { name: '選擇投流日期' })).toHaveTextContent('12月20日')
    fireEvent.click(screen.getByRole('tab', { name: '全天投流' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: '選擇投流時間' })).not.toHaveTextContent('12月20日')
    fireEvent.click(screen.getByRole('tab', { name: '主營時段' }))
    expect(screen.getByRole('button', { name: '選擇投流日期' })).toHaveTextContent('12月20日')
  })

  it('全天自定义只提供严格晚于一小时的时刻，确认后按精确时刻真实下单', async () => {
    await mount()
    fireEvent.click(screen.getByRole('tab', { name: '全天投流' }))
    customMode()
    fireEvent.click(screen.getByRole('button', { name: '選擇投流時間' }))
    const dialog = within(screen.getByRole('dialog', { name: '選擇投流時間' }))
    expect(dialog.queryByRole('button', { name: '13:00' })).not.toBeInTheDocument()
    expect(dialog.getByRole('button', { name: '13:30' })).toBeInTheDocument()
    fireEvent.click(dialog.getByRole('button', { name: '確定時間' }))
    expect(screen.getByRole('button', { name: '確認訂單' })).toBeEnabled()
    expect(screen.queryByText('預覽安排')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '改為立即投流' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '確認訂單' }))
    const confirmation = within(screen.getByRole('dialog', { name: '確認訂單' }))
    expect(confirmation.getByText('業務頻道').parentElement).toHaveTextContent('美食外賣')
    expect(confirmation.getByText(/12月18日.*13:30.*起投/)).toBeInTheDocument()
    fireEvent.click(confirmation.getByRole('button', { name: '確認購買' }))
    await waitFor(() => expect(state.placeAdTrafficOrder).toHaveBeenCalledWith(expect.objectContaining({
      deliverySlot: 'allday', promoStartDate: '2026-12-18', promoStartAt: '2026-12-18T13:30:00',
      pricingId: 101, storeCode: 'S1', groupCode: 'G1',
    }), { silent: true }))
  })

  it('主营预约通过确认面板按所选日期下单，保留定价门店与入口业务线', async () => {
    await mount()
    customMode()
    const dialog = openDate()
    fireEvent.click(dialog.getByRole('button', { name: /12\/20/ }))
    fireEvent.click(dialog.getByRole('button', { name: '確定日期' }))
    await waitFor(() => expect(screen.getByRole('button', { name: '確認訂單' })).toBeEnabled())
    fireEvent.click(screen.getByRole('button', { name: '確認訂單' }))
    const confirmation = within(screen.getByRole('dialog', { name: '確認訂單' }))
    expect(confirmation.getByText(/12月20日.*06:00.*起投/)).toBeInTheDocument()
    fireEvent.click(confirmation.getByRole('button', { name: '確認購買' }))
    await waitFor(() => expect(state.placeAdTrafficOrder).toHaveBeenCalledOnce())
    expect(state.placeAdTrafficOrder).toHaveBeenCalledWith(expect.objectContaining({
      pricingId: 101, tierId: 5, deliverySlot: 'business', promoStartDate: '2026-12-20',
      entryLine: 'delivery', storeCode: 'S1', groupCode: 'G1',
    }), { silent: true })
  })

  it.each([1, 2])('退款开关 %s：确认面板按成交规则展示退款说明', async refundEnabled => {
    state.fetchAdTrafficPricingDetail.mockResolvedValue({ ...pricing, refundEnabled, refundFeePercent: 10 })
    await mount()
    await waitFor(() => expect(screen.getByRole('button', { name: '確認訂單' })).toBeEnabled())
    fireEvent.click(screen.getByRole('button', { name: '確認訂單' }))
    const dialog = within(screen.getByRole('dialog', { name: '確認訂單' }))
    if (refundEnabled === 2) {
      expect(dialog.getByText('本訂單不支持退款，敬請知悉')).toBeInTheDocument()
      expect(dialog.queryByText(/退款手續費/)).not.toBeInTheDocument()
    } else {
      expect(dialog.queryByText('本訂單不支持退款，敬請知悉')).not.toBeInTheDocument()
      expect(dialog.getByText(/退款手續費 10%/)).toBeInTheDocument()
    }
  })

  it('赠送次数为零时展示空态，推广金购买仍可提交', async () => {
    state.paymentRule = { mode: 'mixed', switchable: false, mixedPayment: true }
    await mount()
    await waitFor(() => expect(screen.getByRole('button', { name: '確認訂單' })).toBeEnabled())
    fireEvent.click(screen.getByRole('button', { name: '確認訂單' }))
    const dialog = within(screen.getByRole('dialog', { name: '確認訂單' }))
    expect(dialog.queryByText('支付方式')).toBeNull()
    expect(dialog.queryByRole('spinbutton', { name: '贈送曝光抵扣' })).toBeNull()
    expect(dialog.getByText('贈送曝光抵扣').parentElement).toHaveTextContent('無')
    expect(dialog.queryByText('贈送曝光餘額')).toBeNull()
    expect(dialog.getByRole('button', { name: '確認購買' })).toBeEnabled()
  })

  it('有赠送次数时允许抵扣且仍按可用上限限制', async () => {
    state.paymentRule = { mode: 'mixed', switchable: false, mixedPayment: true }
    state.fetchGiftAvailableDays.mockResolvedValue(100)
    await mount()
    await waitFor(() => expect(screen.getByRole('button', { name: '確認訂單' })).toBeEnabled())
    fireEvent.click(screen.getByRole('button', { name: '確認訂單' }))
    const dialog = within(screen.getByRole('dialog', { name: '確認訂單' }))
    const input = dialog.getByRole('spinbutton', { name: '贈送曝光抵扣' })
    expect(input).toBeEnabled()
    fireEvent.change(input, { target: { value: '200' } })
    expect(input).toHaveValue(100)
    expect(dialog.queryByText('無')).not.toBeInTheDocument()
    expect(dialog.getByText('應付金額').parentElement).toHaveTextContent('180.00')
  })

  it('switchable 下直接展示赠送空态，不展示支付方式入口', async () => {
    state.paymentRule = { mode: 'switchable', switchable: true, mixedPayment: false }
    await mount()
    await waitFor(() => expect(screen.getByRole('button', { name: '確認訂單' })).toBeEnabled())
    fireEvent.click(screen.getByRole('button', { name: '確認訂單' }))
    const dialog = within(screen.getByRole('dialog', { name: '確認訂單' }))
    expect(dialog.queryByText('支付方式')).toBeNull()
    expect(dialog.queryByRole('button', { name: '贈送曝光抵扣' })).toBeNull()
    expect(dialog.getByText('贈送曝光抵扣').parentElement).toHaveTextContent('無')
    expect(dialog.getByRole('button', { name: '確認購買' })).toBeEnabled()
  })

  it('无主营配置时禁止预约日期，不编造主营开始时间', async () => {
    state.mainPeriod = undefined
    await mount()
    customMode()
    expect(screen.getByRole('button', { name: '選擇投流日期' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '確認訂單' })).toBeDisabled()
  })
})

describe('商家端购买·折扣渲染回归', () => {
  it.each(['unlimited', 'limited'] as const)('投流套餐折扣 %s：进入购买页可渲染并选择套餐', async discountTimeMode => {
    state.fetchAdTrafficPricingDetail.mockResolvedValue({ ...pricing,
      tiers: [{ ...pricing.tiers[0], discountEnabled: 1, discount: 8, discountTimeMode,
        discountStartDate: '2026-12-18', discountEndDate: '2026-12-31' }],
    })
    await mount()
    const button = screen.getByRole('button', { name: /體驗包/ })
    const tier = within(button)
    expect(tier.getByText('8折')).toBeInTheDocument()
    expect(button).toHaveTextContent('MOP 160.00')
    if (discountTimeMode === 'limited') {
      expect(tier.getByText('限時')).toBeInTheDocument()
      expect(tier.getByText('優惠期')).toBeInTheDocument()
      expect(tier.getByText('12/18–12/31')).toBeInTheDocument()
    } else {
      expect(tier.queryByText('限時')).not.toBeInTheDocument()
      expect(tier.queryByText('優惠期')).not.toBeInTheDocument()
    }
    fireEvent.click(button)
    expect(button).toHaveAttribute('aria-pressed', 'true')
    expect(state.placeAdTrafficOrder).not.toHaveBeenCalled()
  })

  it.each(['unlimited', 'limited'] as const)('推荐时段折扣 %s：进入购买页可渲染并选择时段', async discountTimeMode => {
    const timeSlotPricing: AdPricingTimeSlot = {
      id: 201, adName: '測試時段推薦', brand: 'flashBee',
      status: ServiceStatus.ENABLED, channel: RecommendChannel.DELIVERY,
      slots: [{ slotKey: 'lunch', slotName: '午餐', price: 200, discountEnabled: true, discount: 8,
        discountTimeMode, discountStartDate: '2026-12-18', discountEndDate: '2026-12-31' }],
    }
    state.fetchAdTimeSlotPricingList.mockResolvedValue({ records: [timeSlotPricing], total: 1 })
    render(<MerchantTimeSlotBuy channel={RecommendChannel.DELIVERY} nav={nav} />)
    const button = await screen.findByRole('button', { name: /午餐/ })
    const slot = within(button)
    expect(slot.getByText('8折')).toBeInTheDocument()
    expect(button).toHaveTextContent('MOP 160.00')
    if (discountTimeMode === 'limited') {
      expect(slot.getByText('限時')).toBeInTheDocument()
      expect(slot.getByText('優惠期')).toBeInTheDocument()
      expect(slot.getByText('12/18–12/31')).toBeInTheDocument()
    } else {
      expect(slot.queryByText('限時')).not.toBeInTheDocument()
      expect(slot.queryByText('優惠期')).not.toBeInTheDocument()
    }
    fireEvent.click(button)
    expect(button).toHaveAttribute('aria-pressed', 'true')
    expect(state.placeAdTrafficOrder).not.toHaveBeenCalled()
  })

  it('时段限时折扣的优惠日期为空时仍可渲染，不展示空日期', async () => {
    const timeSlotPricing: AdPricingTimeSlot = {
      id: 201, adName: '測試時段推薦', brand: 'flashBee',
      status: ServiceStatus.ENABLED, channel: RecommendChannel.DELIVERY,
      slots: [{ slotKey: 'lunch', slotName: '午餐', price: 200, discountEnabled: true, discount: 8,
        discountTimeMode: 'limited', discountStartDate: null, discountEndDate: null }],
    }
    state.fetchAdTimeSlotPricingList.mockResolvedValue({ records: [timeSlotPricing], total: 1 })
    render(<MerchantTimeSlotBuy channel={RecommendChannel.DELIVERY} nav={nav} />)
    const slot = within(await screen.findByRole('button', { name: /午餐/ }))
    expect(slot.getByText('8折')).toBeInTheDocument()
    expect(slot.getByText('限時')).toBeInTheDocument()
    expect(slot.queryByText('優惠期')).not.toBeInTheDocument()
    expect(state.placeAdTrafficOrder).not.toHaveBeenCalled()
  })
})

/**
 * 批次 4：团购到店频道 + target=product 开启商品投流，隐藏主营时段、强制 allday，
 * 先选本集团商品后才能下单；服务端 payload 带 targetType=2 与 productId，不写 giftImpressions。
 */
describe('商家端投流·团购商品模式', () => {
  const gbProductPricing = { id: 301, pricingNo: 'DJTL0301', algoId: 15, algoName: '團購商品投流',
    adName: '團購商品投流', brand: 'flashBee', bizChannel: 3, status: 1, targetType: 2,
    tiers: [{ id: 31, tierName: '團購套餐', impressions: 2000, price: 500, onSale: 1 }], ladder: [] }
  const gbProduct = { id: 'GB-P1', name: '雙人下午茶套餐', enabled: true }

  beforeEach(() => {
    state.fetchAdTrafficPricingList.mockResolvedValue({ records: [gbProductPricing], total: 1 })
    state.fetchAdTrafficPricingDetail.mockResolvedValue(gbProductPricing)
    state.searchWaterfallCatalog.mockResolvedValue({ records: [gbProduct], total: 1 })
  })

  it('target=product 不写主营时段，未选商品时确认按钮 disabled', async () => {
    render(<MerchantTrafficBuy nav={nav} algoType={15} algoId={15} algoName="團購商品投流" channel={RecommendChannel.GROUP_BUY} target="product" />)
    // 商品候选拉取（与门店模式同接口）
    await waitFor(() => expect(state.searchWaterfallCatalog).toHaveBeenCalledWith(expect.objectContaining({
      contentType: 'product', brand: 'flashBee', groupCode: 'G1', channel: 'groupBuy',
    })))
    // 主营时段选择器隐藏（AppSegmentedControl 使用 role=tab，商品模式下整块不渲染）
    expect(screen.queryByRole('tab', { name: '主營時段' })).not.toBeInTheDocument()
    // 未选商品时「確認訂單」不可点
    const confirmButton = await screen.findByRole('button', { name: /確認訂單/ })
    expect(confirmButton).toBeDisabled()
    expect(screen.getByText('請選擇推廣商品')).toBeInTheDocument()
    // 不拉赠送余额（商品模式 gift 入口隐藏）
    expect(state.fetchGiftAvailableDays).not.toHaveBeenCalled()
  })

  it('选商品后提交 payload 带 targetType=2/productId，不写 giftImpressions 与主营时段', async () => {
    render(<MerchantTrafficBuy nav={nav} algoType={15} algoId={15} algoName="團購商品投流" channel={RecommendChannel.GROUP_BUY} target="product" />)
    const productBtn = await screen.findByRole('radio', { name: /雙人下午茶套餐/ })
    fireEvent.click(productBtn)
    const confirmOrder = await screen.findByRole('button', { name: /確認訂單/ })
    await waitFor(() => expect(confirmOrder).toBeEnabled())
    fireEvent.click(confirmOrder)
    const confirmBuy = await screen.findByRole('button', { name: /確認購買/ })
    fireEvent.click(confirmBuy)
    await waitFor(() => expect(state.placeAdTrafficOrder).toHaveBeenCalled())
    expect(state.placeAdTrafficOrder).toHaveBeenCalledWith(expect.objectContaining({
      pricingId: 301, tierId: 31, deliverySlot: 'allday',
      entryLine: 'groupBuy', targetType: 2, productId: 'GB-P1',
      groupCode: 'G1', storeCode: 'S1',
      giftImpressions: undefined,
    }), { silent: true })
  })

  it('门店模式不传 target，服务端不写 targetType；商品候选接口不会被拉取', async () => {
    render(<MerchantTrafficBuy nav={nav} algoType={15} algoId={15} algoName="團購門店投流" channel={RecommendChannel.GROUP_BUY} target="store" />)
    await screen.findByRole('button', { name: /團購套餐/ })
    expect(state.searchWaterfallCatalog).not.toHaveBeenCalled()
    // 主营时段步骤仍可见（门店模式保持旧行为）
    expect(screen.getByRole('tab', { name: '主營時段' })).toBeInTheDocument()
  })
})
