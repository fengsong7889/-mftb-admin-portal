/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * DateTimeGrid 商品推广购买模式（productMode + fixedChannel=4）契约测试
 *
 * 钉住商品星星从「全天格子」改为「分时段格子」后的购买链路：
 * 1. 查询区为 品牌→算法→集团→商品，不出现门店/BD/频道下拉（频道锁定团购到店）；
 * 2. 算法候选按 targetType=2 + businessType=2 + pricingChannel=4 切片，不拉门店列表；
 * 3. 商品候选按所选集团过滤（目录适配层 groupCode 参数）；
 * 4. 库存按 集团+频道 查询（不带门店），格子为 5 餐段而非 fullDay；
 * 5. 加购锁定与下单均携带 productId/productName + groupCode + 实际餐段，不带 storeCode。
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import dayjs from 'dayjs'
import DateTimeGrid from './DateTimeGrid'
import { AlgorithmType, AppType, RecommendChannel, Region } from '@mftb/contracts/recommendConstants'
import { StarTarget, AdBusinessType } from '@mftb/contracts/starAlgorithm'
import type { InventoryItem } from './types'

const api = vi.hoisted(() => ({
  algorithms: vi.fn(),
  pricingList: vi.fn(),
  inventory: vi.fn(),
  pricingActive: vi.fn(),
  pricingChannels: vi.fn(),
  placeOrder: vi.fn(),
  lockCells: vi.fn(),
  unlockCells: vi.fn(),
  stores: vi.fn(),
  bdOptions: vi.fn(),
  catalogGroups: vi.fn(),
  catalogSearch: vi.fn(),
  balance: vi.fn(),
}))

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'zh-TW' } }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}))
vi.mock('antd', async importOriginal => ({
  ...await importOriginal<typeof import('antd')>(), message: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
}))
vi.mock('@/api/adPromotion', async importOriginal => ({
  ...await importOriginal<typeof import('@/api/adPromotion')>(),
  fetchAdAlgorithms: api.algorithms,
  fetchAdPricingList: api.pricingList,
  fetchAdInventory: api.inventory,
  fetchAdPricingActive: api.pricingActive,
  fetchAdPricingChannels: api.pricingChannels,
  placeAdStarOrder: api.placeOrder,
  lockAdCells: api.lockCells,
  unlockAdCells: api.unlockCells,
}))
vi.mock('@/api/store', () => ({ fetchStores: api.stores, fetchStoreBdOptions: api.bdOptions }))
vi.mock('@/api/waterfallCatalog', () => ({
  fetchCatalogGroups: api.catalogGroups,
  searchWaterfallCatalog: api.catalogSearch,
  getWaterfallCategoryName: () => '套餐',
}))
vi.mock('@/api/finance', () => ({ fetchFinAccountBalance: api.balance }))
vi.mock('@/hooks/useSystemRules', () => ({ getSystemRuleValue: () => 60 }))

const PRODUCT = {
  id: 'GD9001', name: '雙人海鮮火鍋套餐', contentType: 'product', brand: 'flashBee',
  categoryId: 'pc_set', enabled: true, price: 299, image: '🍲',
  groupCode: 'GRP0001', groupName: '閃蜂餐飲集團',
}

/** 固定「当天 05:00」：早于早餐 6 点开售线，保证当天 5 个餐段格子全部可售 */
const FIXED_NOW = new Date(2026, 10, 30, 5, 0, 0)

function inventoryItemOf(): InventoryItem {
  const today = dayjs().format('YYYY-MM-DD')
  return {
    id: 1, adId: 'AD1', promotionName: '無敵星星', app: AppType.SHANFENG,
    channel: RecommendChannel.GROUP_BUY, slotPosition: 1, dailyPrice: 100,
    availableStartDate: today, availableEndDate: dayjs().add(7, 'day').format('YYYY-MM-DD'),
    totalSlots: 48, soldSlots: 0, algorithmType: AlgorithmType.INVINCIBLE_STAR, region: Region.KOKSAA,
  }
}

function inventoryVO() {
  const today = dayjs()
  const cells = [] as Array<{ bizDate: string; region: number; mealSlot: string; cellPrice: number; salesLimit: number; remaining: number; status: string }>
  for (let d = 0; d < 7; d++) {
    for (const slot of ['breakfast', 'lunch', 'afternoon', 'dinner', 'supper']) {
      cells.push({
        bizDate: today.add(d, 'day').format('YYYY-MM-DD'), region: 1, mealSlot: slot,
        cellPrice: 20, salesLimit: 1, remaining: 1, status: 'available',
      })
    }
  }
  return {
    algoId: 101, presaleDays: 7,
    discountTiers: '[{"minSlots":3,"discount":95}]', slotDiscounts: null, cells,
  }
}

function renderGrid() {
  return render(
    <MemoryRouter>
      <DateTimeGrid inventoryItem={inventoryItemOf()} fixedChannel={RecommendChannel.GROUP_BUY} productMode />
    </MemoryRouter>,
  )
}

/** antd Select：role 只落在内部 input 上，用 combobox 定位避免 aria-label 双命中 */
const comboboxes = () => screen.getAllByRole('combobox')
async function pickOption(combobox: HTMLElement, optionText: string) {
  fireEvent.mouseDown(combobox)
  fireEvent.click(await screen.findByText(optionText))
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(FIXED_NOW)
  api.algorithms.mockResolvedValue({ records: [{ id: 101, algoName: '團購星星商品', algoCode: 'WD0001', brand: 'flashBee' }], total: 1 })
  // 購買頁改按廣告名稱選方案：候選來自定價表（下拉值=定價ID）
  api.pricingList.mockResolvedValue({
    records: [{
      id: 11, algoId: 101, algoName: '團購星星商品', adName: '團購星星商品',
      pricingNo: 'DJWD20261201000', brand: 'flashBee', channel: 4, targetType: 2, blockMerchant: 2,
    }],
    total: 1,
  })
  api.pricingActive.mockResolvedValue({ refundEnabled: 1, discountTiers: '[{"minSlots":3,"discount":95}]' })
  api.pricingChannels.mockResolvedValue([4])
  api.inventory.mockResolvedValue(inventoryVO())
  api.catalogGroups.mockResolvedValue([{ groupCode: 'GRP0001', groupName: '閃蜂餐飲集團' }])
  api.catalogSearch.mockResolvedValue({ records: [PRODUCT], total: 1 })
  api.balance.mockResolvedValue({ virtualBalance: 10000 })
  api.lockCells.mockResolvedValue(undefined)
  api.unlockCells.mockResolvedValue(undefined)
  api.placeOrder.mockResolvedValue({ orderNo: 'DDWD0001', actualAmount: 19 })
  api.stores.mockResolvedValue({ records: [], total: 0 })
  api.bdOptions.mockResolvedValue([])
})

afterEach(() => {
  vi.useRealTimers()
})

/** 弹窗内勾选首个商品并确认：画笔自动指向首个商品 */
async function pickProductViaModal() {
  fireEvent.click(screen.getByRole('button', { name: /选择推广商品/ }))
  await waitFor(() => expect(api.catalogSearch).toHaveBeenCalledWith(expect.objectContaining({ groupCode: 'GRP0001', contentType: 'product' })))
  const idCell = await screen.findByText('GD9001')
  const checkbox = (idCell.closest('td') as HTMLElement).querySelector('input[type="checkbox"]') as HTMLInputElement
  fireEvent.click(checkbox)
  fireEvent.click(screen.getByText('确认选择'))
  await waitFor(() => expect(screen.getByRole('button', { name: '雙人海鮮火鍋套餐，当前画笔' })).toBeInTheDocument())
}

describe('DateTimeGrid 商品推广购买模式', () => {
  it('查询区为品牌→算法→集团→BD：不出现门店/频道下拉，BD 候选选定集团后才拉取', async () => {
    renderGrid()
    // 品牌 + 算法 + 集团 + 归属BD 共 4 个下拉（频道锁定后隐藏，门店不渲染；商品走弹窗不进下拉）
    expect(comboboxes()).toHaveLength(4)
    expect(screen.getByRole('combobox', { name: '集團名稱' })).toBeInTheDocument()
    expect(screen.queryByText('storeNameLabel')).not.toBeInTheDocument()
    expect(screen.getByText('bdLabel')).toBeInTheDocument()
    expect(screen.queryByText('channelLabel')).not.toBeInTheDocument()
    // 商品池入口存在但须先选品牌与集团
    expect(screen.getByRole('button', { name: /选择推广商品/ })).toBeDisabled()
    // 未查询前给出「选集团与商品」引导
    expect(screen.getByText('selectGroupProductFirst')).toBeInTheDocument()

    await pickOption(comboboxes()[0], 'flashBee')
    await waitFor(() => expect(api.pricingList).toHaveBeenCalled())
    // 方案候选按商品对象切片
    expect(api.pricingList).toHaveBeenLastCalledWith(expect.objectContaining({
      targetType: StarTarget.PRODUCT, channel: 4,
    }))
    // 锁定频道不再查询频道候选，商品模式不拉门店；BD 候选只在选定集团后按集团拉取
    expect(api.pricingChannels).not.toHaveBeenCalled()
    expect(api.stores).not.toHaveBeenCalled()
    expect(api.bdOptions).not.toHaveBeenCalled()
    // 集团候选来自目录适配层
    await waitFor(() => expect(api.catalogGroups).toHaveBeenCalledWith(expect.objectContaining({ contentType: 'product', brand: 'flashBee' })))
  })

  it('选集团后弹窗按集团拉商品；确认画笔后查询库存带集团+频道不带门店，格子为 5 餐段', async () => {
    renderGrid()
    await pickOption(comboboxes()[0], 'flashBee')
    await waitFor(() => expect(api.catalogGroups).toHaveBeenCalled())
    await pickOption(screen.getByRole('combobox', { name: '集團名稱' }), '閃蜂餐飲集團（GRP0001）')
    // 归属BD候选按选定集团下所有门店的绑定关系拉取（真实数据，非手输）
    await waitFor(() => expect(api.bdOptions).toHaveBeenCalledWith('GRP0001'))
    await pickProductViaModal()
    await pickOption(comboboxes()[1], '團購星星商品(DJWD20261201000)')

    fireEvent.click(screen.getByText('searchQuery'))
    await waitFor(() => expect(api.inventory).toHaveBeenCalledWith(101, undefined, 'GRP0001', 4, 11))
    // 格子区激活：5 个餐段列头（而非全天单格）
    await waitFor(() => expect(screen.getByText('breakfast')).toBeInTheDocument())
    expect(screen.getByText('lunch')).toBeInTheDocument()
    expect(screen.getByText('afternoon')).toBeInTheDocument()
    expect(screen.getByText('dinner')).toBeInTheDocument()
    expect(screen.getByText('supper')).toBeInTheDocument()
    // 已选商品概览：商品名 + 归属集团 + 适用门店预配置提示
    expect(screen.getAllByText('雙人海鮮火鍋套餐').length).toBeGreaterThan(0)
    expect(screen.getByText('storePresetTag')).toBeInTheDocument()
  })

  it('加购锁定与下单携带商品+集团+实际餐段，不带门店', async () => {
    renderGrid()
    await pickOption(comboboxes()[0], 'flashBee')
    await waitFor(() => expect(api.catalogGroups).toHaveBeenCalled())
    await pickOption(screen.getByRole('combobox', { name: '集團名稱' }), '閃蜂餐飲集團（GRP0001）')
    await pickProductViaModal()
    await pickOption(comboboxes()[1], '團購星星商品(DJWD20261201000)')
    fireEvent.click(screen.getByText('searchQuery'))
    await waitFor(() => expect(api.inventory).toHaveBeenCalled())
    await waitFor(() => expect(screen.getByText('breakfast')).toBeInTheDocument())

    // 点选当天第一商圈的早餐格（表格第 1 行第 2 列），再右侧加购
    const firstRow = document.querySelector('tbody tr') as HTMLElement
    fireEvent.click(firstRow.querySelectorAll('td')[1])
    fireEvent.click(screen.getByText('confirmAddCart'))
    await waitFor(() => expect(api.lockCells).toHaveBeenCalled())
    const lockArg = api.lockCells.mock.calls[0][0]
    expect(lockArg).toMatchObject({ algoId: 101, groupCode: 'GRP0001', channel: 4 })
    expect(lockArg.storeCode).toBeUndefined()
    // items 子行携带商品归属（一格一商品由服务端跨行互斥裁决）；顶层 cells 为拉平兼容字段
    expect(lockArg.items).toEqual([{ productId: 'GD9001', productName: '雙人海鮮火鍋套餐', cells: [{ bizDate: dayjs().format('YYYY-MM-DD'), region: 1, mealSlot: 'breakfast' }] }])
    expect(lockArg.cells).toEqual([{ bizDate: dayjs().format('YYYY-MM-DD'), region: 1, mealSlot: 'breakfast' }])

    // 支付下单：订单归属集团+商品，明细写实际餐段
    fireEvent.click(screen.getByText('payButton'))
    fireEvent.click(await screen.findByText('confirmPay'))
    await waitFor(() => expect(api.placeOrder).toHaveBeenCalled())
    const orderArg = api.placeOrder.mock.calls[0][0]
    expect(orderArg).toMatchObject({ algoId: 101, groupCode: 'GRP0001', channel: 4 })
    expect(orderArg.storeCode).toBeUndefined()
    expect(orderArg.bdEmpId).toBeUndefined()
    expect(orderArg.items).toEqual([{ productId: 'GD9001', productName: '雙人海鮮火鍋套餐', cells: [{ bizDate: dayjs().format('YYYY-MM-DD'), region: 1, mealSlot: 'breakfast' }] }])
    expect(orderArg.cells).toEqual([{ bizDate: dayjs().format('YYYY-MM-DD'), region: 1, mealSlot: 'breakfast' }])
  })
})