/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createInstance } from 'i18next'
import { I18nextProvider } from 'react-i18next'
import dayjs from 'dayjs'
import { AlgorithmType, RecommendChannel } from '@mftb/contracts/recommendConstants'
import { StarTarget } from '@mftb/contracts/starAlgorithm'
import type { AdInventoryVO, AdPricingStar } from '@/api/adPromotion'
import zhTW from '@/i18n/locales/zh-TW.json'
import en from '@/i18n/locales/en.json'
import {
  buildStarOrderRequest,
  calcStarQuote,
  effectiveStarCellStatus,
  filterEligibleStarPricings,
  parseSlotDiscountMap,
  resolveStarDiscountTiers,
} from './starPurchaseRules'
import { MerchantProvider } from './merchantContext'
import { AlgoStep } from './MerchantPurchase'
import type { MerchantScreen } from './nav'

const api = vi.hoisted(() => ({
  fetchAdPricingList: vi.fn(),
  fetchAdInventory: vi.fn(),
  lockAdCells: vi.fn(),
  unlockAdCells: vi.fn(),
  placeAdStarOrder: vi.fn(),
  setAdSalesListContext: vi.fn(),
  fetchFinAccountBalance: vi.fn(),
  searchWaterfallCatalog: vi.fn(),
  displayConfig: undefined as { salesEnabled?: boolean; exampleImg?: string | null } | undefined,
  currentStore: {
    id: 1,
    storeCode: 'S100',
    storeName: '威尼斯人店',
    groupCode: 'G100',
    groupName: '澳門餐飲集團',
    brand: 'flashBee,mFood',
    bizChannel: '1,2,3',
    bdList: [{ bdEmpId: 'BD01', bdName: '張偉' }],
  },
  channel: 1 as 1 | 2,
  adTarget: 'store' as 'store' | 'product',
}))

vi.mock('@/api/adPromotion', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/api/adPromotion')>()),
  fetchAdPricingList: api.fetchAdPricingList,
  fetchAdInventory: api.fetchAdInventory,
  lockAdCells: api.lockAdCells,
  unlockAdCells: api.unlockAdCells,
  placeAdStarOrder: api.placeAdStarOrder,
  setAdSalesListContext: api.setAdSalesListContext,
}))
vi.mock('@/api/finance', () => ({
  fetchFinAccountBalance: api.fetchFinAccountBalance,
}))
vi.mock('@/api/waterfallCatalog', () => ({
  searchWaterfallCatalog: api.searchWaterfallCatalog,
}))
vi.mock('@/hooks/useSystemRules', () => ({
  getSystemRuleValue: () => undefined,
}))
vi.mock('./MerchantStorePicker', () => ({
  // 模擬真實 readCurrentStore 每次 JSON.parse 返回新對象引用，驗證不會觸發 loadPricings 無限重跑
  readCurrentStore: () => ({ ...api.currentStore }),
}))
vi.mock('./adDisplay', () => ({
  useAdDisplay: () => api.displayConfig,
}))
vi.mock('../_shared/ad-promotion/adDisplayAssets', () => ({
  useAdDisplayImageUrl: () => undefined,
}))

const i18n = createInstance()
void i18n.init({
  lng: 'zh-TW',
  fallbackLng: 'en',
  initAsync: false,
  interpolation: { escapeValue: false },
  resources: {
    'zh-TW': { translation: zhTW, common: zhTW.common },
    en: { translation: en, common: en.common },
  },
})

const TOMORROW = dayjs().add(1, 'day').format('YYYY-MM-DD')
const DAY2 = dayjs().add(2, 'day').format('YYYY-MM-DD')
const GROUP_BUY_DATE = dayjs().add(11, 'day').format('YYYY-MM-DD')

const STANDARD_TIERS = JSON.stringify([
  { minSlots: 3, discount: 95 },
  { minSlots: 5, discount: 90 },
  { minSlots: 8, discount: 85 },
  { minSlots: 10, discount: 80 },
])

const basePricing: AdPricingStar = {
  id: 201,
  pricingNo: 'DJWD2026120001',
  algoId: 11,
  algoName: '無敵星星外賣算法',
  adName: '外賣黃金無敵星星',
  brand: 'mFood',
  channel: RecommendChannel.DELIVERY,
  targetType: StarTarget.STORE,
  presaleDays: 12,
  refundEnabled: 1,
  discountTiers: STANDARD_TIERS,
  status: 1,
}

const baseInventory: AdInventoryVO = {
  algoId: 11,
  presaleDays: 12,
  discountTiers: STANDARD_TIERS,
  slotDiscounts: JSON.stringify([{ region: 1, fullDay: 80, lunch: 90 }]),
  cells: [
    { bizDate: TOMORROW, region: 1, mealSlot: 'breakfast', cellPrice: 100, remaining: 2, status: 'available' },
    { bizDate: TOMORROW, region: 1, mealSlot: 'lunch', cellPrice: 100, remaining: 1, status: 'available' },
    { bizDate: TOMORROW, region: 1, mealSlot: 'afternoon', cellPrice: 100, remaining: 1, status: 'available' },
    { bizDate: TOMORROW, region: 1, mealSlot: 'dinner', cellPrice: 100, remaining: 0, status: 'soldOut' },
    { bizDate: TOMORROW, region: 1, mealSlot: 'supper', cellPrice: 100, remaining: 0, status: 'upcoming' },
    { bizDate: DAY2, region: 1, mealSlot: 'breakfast', cellPrice: 100, remaining: 0, status: 'unavailable' },
  ],
}

const makeNav = () => ({
  current: { key: 'algo' } as MerchantScreen,
  stack: [{ key: 'home' } as MerchantScreen, { key: 'algo' } as MerchantScreen],
  canGoBack: true,
  push: vi.fn(),
  back: vi.fn(),
  reset: vi.fn(),
  replace: vi.fn(),
  replaceAll: vi.fn(),
})

function renderAlgoStep(nav = makeNav()) {
  sessionStorage.clear()
  localStorage.clear()
  return {
    nav,
    ...render(
      <I18nextProvider i18n={i18n}>
        <MerchantProvider>
          <ContextBoot channel={api.channel} adTarget={api.adTarget}>
            <div className="ap-screen ap-screen--dialog-host">
              <AlgoStep nav={nav} />
            </div>
          </ContextBoot>
        </MerchantProvider>
      </I18nextProvider>,
    ),
  }
}

import { useEffect, type ReactNode } from 'react'
import { useMerchant } from './merchantContext'

function ContextBoot({ channel, adTarget, children }: { channel: 1 | 2; adTarget: 'store' | 'product'; children: ReactNode }) {
  const { setBrand, setStore, setChannel, setAdTarget } = useMerchant()
  useEffect(() => {
    setBrand('mfood')
    setStore(api.currentStore as never)
    setChannel(channel)
    setAdTarget(adTarget)
  }, [adTarget, channel, setAdTarget, setBrand, setChannel, setStore])
  return <>{children}</>
}

describe('starPurchaseRules 纯逻辑与后台计价/过滤对齐', () => {
  it('按品牌、业务频道、推广对象和屏蔽商家过滤可售定价方案', () => {
    const blocked: AdPricingStar = {
      ...basePricing,
      id: 202,
      adName: '被屏蔽方案',
      blockMerchant: 1,
      blockList: JSON.stringify([{ storeCode: 'S100' }]),
    }
    const groupBuyStore: AdPricingStar = {
      ...basePricing,
      id: 203,
      adName: '團購門店星星',
      channel: RecommendChannel.GROUP_BUY,
      targetType: StarTarget.STORE,
    }
    const groupBuyProduct: AdPricingStar = {
      ...basePricing,
      id: 204,
      adName: '團購商品星星',
      channel: RecommendChannel.GROUP_BUY,
      targetType: StarTarget.PRODUCT,
    }
    const supermarket: AdPricingStar = {
      ...basePricing,
      id: 205,
      adName: '超市百貨星星',
      channel: RecommendChannel.SUPERMARKET,
    }
    const list = [basePricing, blocked, groupBuyStore, groupBuyProduct, supermarket]

    const deliveryEligible = filterEligibleStarPricings(list, {
      brand: 'mFood',
      channel: 1,
      productMode: false,
      store: { storeCode: 'S100', groupCode: 'G100' },
    })
    expect(deliveryEligible.map((p) => p.id)).toEqual([201, 205])

    const gbProductEligible = filterEligibleStarPricings(list, {
      brand: 'mFood',
      channel: 2,
      productMode: true,
      store: { storeCode: 'S100', groupCode: 'G100' },
    })
    expect(gbProductEligible.map((p) => p.id)).toEqual([204])
  })

  it('双层折上折：先算分商圈餐段/全天5段折扣，再按 3/5/8/10 多时段梯度折上折', () => {
    const slotDiscountMap = parseSlotDiscountMap(JSON.stringify([{ region: 1, fullDay: 80, lunch: 90 }]))
    const tiers = resolveStarDiscountTiers(STANDARD_TIERS)

    // 3 格含午餐 9 折：100 + 90 + 100 = 290，再享满 3 格 95 折 = 275.50
    const quote3 = calcStarQuote({
      cells: [
        { bizDate: TOMORROW, region: 1, mealSlot: 'breakfast', cellPrice: 100 },
        { bizDate: TOMORROW, region: 1, mealSlot: 'lunch', cellPrice: 100 },
        { bizDate: TOMORROW, region: 1, mealSlot: 'afternoon', cellPrice: 100 },
      ],
      slotDiscountMap,
      tiers,
      productMode: false,
    })
    expect(quote3.originalTotal).toBe(300)
    expect(quote3.slotDiscountedTotal).toBe(290)
    expect(quote3.tier?.minSlots).toBe(3)
    expect(quote3.nextTier?.minSlots).toBe(5)
    expect(quote3.slotsNeededForNextTier).toBe(2)
    expect(quote3.actualTotal).toBe(275.5)

    // 集齐同日同商圈全部 5 段 → 全天 8 折（500 * 0.8 = 400），再享满 5 格 9 折 = 360.00
    const quote5 = calcStarQuote({
      cells: ['breakfast', 'lunch', 'afternoon', 'dinner', 'supper'].map((mealSlot) => ({
        bizDate: TOMORROW,
        region: 1,
        mealSlot,
        cellPrice: 100,
      })),
      slotDiscountMap,
      tiers,
      productMode: false,
    })
    expect(quote5.originalTotal).toBe(500)
    expect(quote5.slotDiscountedTotal).toBe(400)
    expect(quote5.tier?.minSlots).toBe(5)
    expect(quote5.actualTotal).toBe(360)
  })

  it('当天已过餐段开始时间强制判为不可售', () => {
    const today = dayjs().format('YYYY-MM-DD')
    const noon = new Date(`${today}T12:30:00`)
    expect(effectiveStarCellStatus({ bizDate: today, mealSlot: 'breakfast', status: 'available', remaining: 1 }, noon)).toBe('unavailable')
    expect(effectiveStarCellStatus({ bizDate: today, mealSlot: 'dinner', status: 'available', remaining: 1 }, noon)).toBe('available')
  })

  it('团购商品模式下单载荷携带 items、锁定 channel=4 且禁传 storeCode', () => {
    const payload = buildStarOrderRequest({
      pricing: { id: 204, algoId: 12, channel: RecommendChannel.GROUP_BUY },
      store: { groupCode: 'G100', storeCode: 'S100', bdList: [{ bdEmpId: 'BD01' }] },
      channel: 2,
      productMode: true,
      cells: [
        { bizDate: TOMORROW, region: 1, mealSlot: 'breakfast', cellPrice: 100, productId: 'P1', productName: '雙人餐' },
        { bizDate: TOMORROW, region: 1, mealSlot: 'lunch', cellPrice: 100, productId: 'P2', productName: '四人餐' },
      ],
    })
    expect(payload.storeCode).toBeUndefined()
    expect(payload.channel).toBe(RecommendChannel.GROUP_BUY)
    expect(payload.pricingId).toBe(204)
    expect(payload.items).toHaveLength(2)
    expect(payload.cells).toHaveLength(2)
  })
})

describe('MerchantPurchase 无敌星星购买全流程', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    api.displayConfig = undefined
    api.channel = 1
    api.adTarget = 'store'
    api.fetchAdPricingList.mockResolvedValue({ records: [basePricing], total: 1 })
    api.fetchAdInventory.mockResolvedValue(baseInventory)
    api.fetchFinAccountBalance.mockResolvedValue({ virtualBalance: 5000 })
    api.lockAdCells.mockResolvedValue(undefined)
    api.unlockAdCells.mockResolvedValue(undefined)
    api.placeAdStarOrder.mockResolvedValue({
      orderNo: 'STAR2026120001',
      algoType: AlgorithmType.INVINCIBLE_STAR,
      algoId: 11,
      algoName: '無敵星星外賣算法',
      adName: '外賣黃金無敵星星',
      pricingNo: 'DJWD2026120001',
      storeName: '威尼斯人店',
      actualAmount: 275.5,
      originalAmount: 300,
      discountAmount: 24.5,
      refundAmount: 0,
      status: 1,
      groupCode: 'G100',
    })
    api.searchWaterfallCatalog.mockResolvedValue({
      records: [{ id: 'P1', name: '豪華雙人團購餐', enabled: true, price: 188 }],
      total: 1,
    })
  })

  it('挂载可售上下文、渲染四态与双层折扣，锁格确认下单携带完整参数并跳转成功页', async () => {
    const { nav, unmount } = renderAlgoStep()

    await waitFor(() => expect(api.fetchAdInventory).toHaveBeenCalledWith(11, 'S100', 'G100', RecommendChannel.DELIVERY, 201))
    expect(api.setAdSalesListContext).toHaveBeenCalledWith({ salesChannel: 1 })

    // 校验四种格子状态渲染
    expect(await screen.findByText('已售罄')).toBeInTheDocument()
    expect(screen.getByText('待開售')).toBeInTheDocument()
    // 梯度折扣走共享 formatStarDiscountLabel（95 → 9.5折）且为紧凑无空格样式，与盘活复苏同款
    expect(screen.getByText('滿3個時段9.5折')).toBeInTheDocument()

    // 选中 3 个可售餐段：早餐 100 + 午餐 100(9折=90) + 下午茶 100 = 290，再享 95 折 = 275.50
    fireEvent.click(screen.getByRole('button', { name: /早餐/ }))
    fireEvent.click(screen.getByRole('button', { name: /午餐/ }))
    fireEvent.click(screen.getByRole('button', { name: /下午茶/ }))

    expect(screen.getByText('MOP 275.50')).toBeInTheDocument()
    expect(screen.queryByText(/再選/)).not.toBeInTheDocument()

    // 点击确认订单 → 调 lockAdCells 锁格 → 弹出底部确认 sheet
    fireEvent.click(screen.getByRole('button', { name: '確認訂單' }))
    await waitFor(() => expect(api.lockAdCells).toHaveBeenCalledWith(expect.objectContaining({
      algoId: 11,
      pricingId: 201,
      groupCode: 'G100',
      storeCode: 'S100',
      channel: RecommendChannel.DELIVERY,
    })))

    const dialog = await screen.findByRole('dialog', { name: '確認訂單' })
    expect(within(dialog).getByText('時段已為您鎖定')).toBeInTheDocument()
    expect(within(dialog).getByText('MOP 275.50')).toBeInTheDocument()

    // 点击确认购买 → 调 placeAdStarOrder → 跳转成功页
    fireEvent.click(within(dialog).getByRole('button', { name: '確認購買' }))
    await waitFor(() => expect(api.placeAdStarOrder).toHaveBeenCalledWith(expect.objectContaining({
      algoId: 11,
      pricingId: 201,
      groupCode: 'G100',
      storeCode: 'S100',
      bdEmpId: 'BD01',
      channel: RecommendChannel.DELIVERY,
      cells: expect.arrayContaining([
        { bizDate: TOMORROW, region: 1, mealSlot: 'breakfast' },
        { bizDate: TOMORROW, region: 1, mealSlot: 'lunch' },
        { bizDate: TOMORROW, region: 1, mealSlot: 'afternoon' },
      ]),
    })))
    expect(nav.replaceAll).toHaveBeenCalledWith([
      { key: 'home' },
      expect.objectContaining({ key: 'success', orderNo: 'STAR2026120001' }),
    ])

    unmount()
    expect(api.setAdSalesListContext).toHaveBeenLastCalledWith(null)
  })

  it('关闭确认 sheet 时释放加购锁（unlockAdCells）', async () => {
    renderAlgoStep()
    await screen.findByRole('button', { name: /早餐/ })
    fireEvent.click(screen.getByRole('button', { name: /早餐/ }))
    fireEvent.click(screen.getByRole('button', { name: '確認訂單' }))
    const dialog = await screen.findByRole('dialog', { name: '確認訂單' })
    fireEvent.click(within(dialog).getByRole('button', { name: '關閉' }))
    await waitFor(() => expect(api.unlockAdCells).toHaveBeenCalledOnce())
  })

  it('卡片级销售总开关停售时拦截购买并引导查看历史推广记录', async () => {
    api.displayConfig = { salesEnabled: false }
    const { nav } = renderAlgoStep()
    expect(await screen.findByText('無敵星星暫停售賣')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '查看推廣記錄' }))
    expect(nav.push).toHaveBeenCalledWith({ key: 'orders', algoType: AlgorithmType.INVINCIBLE_STAR })
    expect(api.fetchAdPricingList).not.toHaveBeenCalled()
  })

  it('团购商品模式按天售卖：加载商品画笔、选日期以 fullDay items 提交且不传 storeCode', async () => {
    api.channel = 2
    api.adTarget = 'product'
    const gbProductPricing: AdPricingStar = {
      ...basePricing,
      id: 301,
      algoId: 22,
      adName: '團購爆品星星',
      channel: RecommendChannel.GROUP_BUY,
      targetType: StarTarget.PRODUCT,
    }
    api.fetchAdPricingList.mockResolvedValue({ records: [gbProductPricing], total: 1 })
    api.fetchAdInventory.mockResolvedValue({
      ...baseInventory,
      algoId: 22,
      cells: [{ bizDate: GROUP_BUY_DATE, region: 1, mealSlot: 'fullDay', cellPrice: 100, remaining: 2, status: 'available' }],
    })

    renderAlgoStep()
    await waitFor(() => expect(api.fetchAdInventory).toHaveBeenCalledWith(22, undefined, 'G100', RecommendChannel.GROUP_BUY, 301))
    expect(await screen.findByText('豪華雙人團購餐')).toBeInTheDocument()

    // 团购到店无餐段维度：渲染日历（无「早餐」格子），点首个可售日期格即按整天 fullDay 加购
    expect(screen.queryByRole('button', { name: /早餐/ })).not.toBeInTheDocument()
    const monthOffset = dayjs(GROUP_BUY_DATE).startOf('month').diff(dayjs().startOf('month'), 'month')
    const monthButton = document.querySelectorAll<HTMLButtonElement>('.ap-cal-month')[monthOffset]
    if (monthButton) fireEvent.click(monthButton)
    await waitFor(() => expect([...document.querySelectorAll('.ap-cal-grid button.ap-cal-cell:not([disabled]):not(.is-presale)')][0]).toBeTruthy())
    const enabledDay = [...document.querySelectorAll<HTMLButtonElement>('.ap-cal-grid button.ap-cal-cell:not([disabled]):not(.is-presale)')][0]
    fireEvent.click(enabledDay)

    fireEvent.click(screen.getByRole('button', { name: '確認訂單' }))
    const dialog = await screen.findByRole('dialog', { name: '確認訂單' })
    fireEvent.click(within(dialog).getByRole('button', { name: '確認購買' }))

    await waitFor(() => expect(api.placeAdStarOrder).toHaveBeenCalledWith(expect.objectContaining({
      algoId: 22,
      pricingId: 301,
      groupCode: 'G100',
      channel: RecommendChannel.GROUP_BUY,
      items: [expect.objectContaining({
        productId: 'P1',
        productName: '豪華雙人團購餐',
        cells: [expect.objectContaining({ region: 1, mealSlot: 'fullDay' })],
      })],
    })))
    const submitted = api.placeAdStarOrder.mock.calls[0][0]
    expect(submitted.storeCode).toBeUndefined()
  })
})
