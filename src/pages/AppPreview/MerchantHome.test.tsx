/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AlgorithmType } from '@mftb/contracts/recommendConstants'
import { adTypeName } from './adCatalog'
import MerchantHome from './MerchantHome'
import zhTW from '@/i18n/locales/zh-TW.json'

const state = vi.hoisted(() => ({
  configs: [] as Array<{ algoType: number; introImg?: string; coverImg?: string; salesEnabled?: boolean }>,
  loading: false,
  coverUrl: undefined as string | undefined,
  cardOrder: [] as number[],
  channel: 1,
  adTarget: undefined as 'store' | 'product' | undefined,
  setBrand: vi.fn(),
  setStore: vi.fn(),
  setAdTarget: vi.fn(),
  push: vi.fn(),
}))

const api = vi.hoisted(() => ({
  fetchAdAlgorithms: vi.fn(),
  fetchAdHotPricingList: vi.fn(),
  fetchAdOrderSummary: vi.fn(),
  fetchAdTimeSlotPricingList: vi.fn(),
  setAdSalesListContext: vi.fn(),
  fetchFinAccountBalance: vi.fn(),
  fetchGiftAvailableSummary: vi.fn(),
  fetchStores: vi.fn(),
  fetchOrganicScoreConfig: vi.fn(),
  fetchMerchantStoreScoreSource: vi.fn(),
}))

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', initReactI18next: () => undefined },
  useTranslation: () => ({
    t: (key: string) => key.split('.').reduce<unknown>((value, part) => (
      value && typeof value === 'object' ? (value as Record<string, unknown>)[part] : undefined
    ), zhTW) ?? key,
  }),
}))
vi.mock('@/api/adPromotion', () => api)
vi.mock('@/api/finance', () => ({ fetchFinAccountBalance: api.fetchFinAccountBalance }))
vi.mock('@/api/gift', () => ({ fetchGiftAvailableSummary: api.fetchGiftAvailableSummary }))
vi.mock('@/api/store', () => ({ fetchStores: api.fetchStores }))
vi.mock('@/api/organicScore', () => ({ fetchOrganicScoreConfig: api.fetchOrganicScoreConfig }))
vi.mock('@/api/merchantScore', () => ({ fetchMerchantStoreScoreSource: api.fetchMerchantStoreScoreSource }))
vi.mock('@/api/merchantAuth', () => ({ getSessionType: () => 'merchant-staff' }))
vi.mock('@/hooks/useCardOrder', () => ({
  useCardOrder: (_storageKey: string, defaultTypes: number[]) => ({
    sortCards: <T,>(items: T[], getType: (item: T) => number) => {
      const order = state.cardOrder.length ? state.cardOrder : defaultTypes
      return [...items].sort((a, b) => order.indexOf(getType(a)) - order.indexOf(getType(b)))
    },
  }),
}))
vi.mock('./merchantContext', () => ({
  useMerchant: () => ({
    brand: 'shanfeng',
    setBrand: state.setBrand,
    setStore: state.setStore,
    store: {
      id: 1,
      storeCode: 'S1',
      storeName: '測試門店',
      groupCode: 'G1',
      brand: 'flashBee',
      region: 1,
    },
    channel: state.channel,
    adTarget: state.adTarget,
    setAdTarget: state.setAdTarget,
  }),
}))
vi.mock('./MerchantStorePicker', () => ({
  readCurrentStore: () => ({
    id: 1,
    storeCode: 'S1',
    storeName: '測試門店',
    groupCode: 'G1',
    brand: 'flashBee',
    region: 1,
  }),
}))
vi.mock('./adDisplay', () => ({
  useAdDisplayConfigs: () => ({ configs: state.configs, loading: state.loading }),
}))
vi.mock('../_shared/ad-promotion/adDisplayAssets', () => ({
  useAdDisplayImageUrl: () => state.coverUrl,
}))
vi.mock('../_shared/ad-promotion/AdPromotionDescription', () => ({
  default: () => <div>廣告描述</div>,
}))

const nav = { push: state.push, back: vi.fn(), reset: vi.fn() }

describe('MerchantHome 广告卡片与购买入口', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    state.configs = []
    state.loading = false
    state.coverUrl = undefined
    state.cardOrder = []
    state.channel = 1
    state.adTarget = undefined
    api.fetchAdAlgorithms.mockImplementation((params?: { algoType?: number }) => Promise.resolve(
      params?.algoType === AlgorithmType.NEW_STORE_AD
        ? { records: [], total: 0 }
        : { records: [{ id: 11, algoType: AlgorithmType.HOT_REVIVE_AD, algoName: '盤活復甦算法', brand: 'flashBee' }], total: 1 },
    ))
    api.fetchAdTimeSlotPricingList.mockResolvedValue({ records: [], total: 0 })
    api.fetchAdHotPricingList.mockResolvedValue({ records: [], total: 0 })
    api.fetchAdOrderSummary.mockResolvedValue({ active: 0, history: 0, pending: 0, promoting: 0, completed: 0, refunded: 0 })
    api.fetchFinAccountBalance.mockResolvedValue({ virtualBalance: 1000 })
    api.fetchGiftAvailableSummary.mockResolvedValue({
      totalDays: 5,
      totalExposures: 100,
      items: [
        { adType: 'popular_merchant', available: 5, unit: 'day' },
        { adType: 'traffic_ad', available: 100, unit: 'exposure' },
      ],
    })
    api.fetchStores.mockResolvedValue({ records: [], total: 0 })
    api.fetchOrganicScoreConfig.mockResolvedValue({ dimensions: [], rules: [] })
    api.fetchMerchantStoreScoreSource.mockImplementation(({ businessType }) => Promise.resolve({
      businessType, brand: 'flashBee', storeCode: 'S1', businessEnabled: true, message: null, config: null, algorithm: null, stores: [],
    }))
  })

  it.each([1, 2])('频道 %s 展示可用赠送天数并进入独立详情页', async channel => {
    state.channel = channel
    render(<MerchantHome nav={nav as never} />)
    const account = document.querySelector('.ap-promo-account') as HTMLElement
    const gift = within(account).getByRole('button', { name: /可用贈送/ })
    await waitFor(() => expect(gift).toHaveTextContent('5'))
    expect(gift).toHaveTextContent('天')
    fireEvent.click(gift)
    // 可用赠送的取数与详情入口都必须带上当前频道对应的业务（1=外賣到家 / 2=團購到店），
    // 两个商户通入口共享同一门店时不能互报对方的额度
    expect(api.fetchGiftAvailableSummary).toHaveBeenCalledWith(1, channel)
    expect(state.push).toHaveBeenCalledWith({ key: 'giftDetail', storeId: 1, businessType: channel })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('可用赠送天数为零时仍展示数字并可进入详情核对来源', async () => {
    api.fetchGiftAvailableSummary.mockResolvedValue({ totalDays: 0, totalExposures: 0, items: [] })
    render(<MerchantHome nav={nav as never} />)
    const account = document.querySelector('.ap-promo-account') as HTMLElement
    const gift = within(account).getByRole('button', { name: /可用贈送/ })
    await waitFor(() => expect(gift).toHaveTextContent('0'))
    fireEvent.click(gift)
    // 默认频道是外賣到家，详情入口必须带 businessType=1
    expect(state.push).toHaveBeenCalledWith({ key: 'giftDetail', storeId: 1, businessType: 1 })
  })

  it('赠送汇总加载失败时显示未知而非伪造零', async () => {
    api.fetchGiftAvailableSummary.mockRejectedValue(new Error('network'))
    render(<MerchantHome nav={nav as never} />)
    const account = document.querySelector('.ap-promo-account') as HTMLElement
    const gift = within(account).getByRole('button', { name: /可用贈送/ })
    await waitFor(() => expect(gift).toHaveTextContent('--'))
  })

  it('无封面图时展示渐变兜底而不是灰底占位', async () => {
    const { container } = render(<MerchantHome nav={nav as never} />)
    await screen.findByRole('button', { name: '購買廣告' })
    const cover = container.querySelector('.ap-adcard-cover-wrap') as HTMLElement
    expect(cover.style.background).toContain('gradient')
    expect(container.querySelector('.ap-img-placeholder')).toBeNull()
    expect(container.querySelector('.ap-adcard-cover-type')).not.toBeNull()
    expect(container.querySelector('.ap-adcard-title-row .ap-adcard-cover-type')).toBeNull()
    expect(container.querySelector('.ap-adcard-title')?.textContent).toBe(adTypeName(AlgorithmType.HOT_REVIVE_AD))
    expect(container.querySelector('.ap-adcard-head .ap-adcard-buy')).not.toBeNull()
    expect(container.querySelector('.ap-adcard-actions')).toBeNull()
    expect(container.querySelector('.ap-promo-hero-title')?.textContent).toBe('虛擬推廣金')
    expect(container.querySelector('.ap-promo-hero-tag')?.textContent).toBe('含贈送')
    expect(container.querySelector('.ap-promo-account-amount')?.textContent).not.toContain('MOP')
  })

  it.each([1, 2])('频道 %s 的三合一账户模块保留导航，未知权重排名不显示原型数字', async channel => {
    state.channel = channel
    api.fetchAdOrderSummary.mockResolvedValue({ active: 1 })
    const { container } = render(<MerchantHome nav={nav as never} />)
    const account = container.querySelector('.ap-promo-account')!
    const weight = within(account as HTMLElement).getByRole('button', { name: /權重分/ })
    expect(weight).toHaveTextContent('--')
    expect(weight).not.toHaveTextContent('72.3')
    expect(weight).not.toHaveTextContent('12')
    fireEvent.click(weight)
    expect(state.push).toHaveBeenCalledWith({ key: 'weightScore' })
    const rank = within(account as HTMLElement).getByRole('button', { name: /區域排名/ })
    expect(rank).toHaveTextContent('--')
    const orders = within(account as HTMLElement).getByRole('button', { name: /推廣中/ })
    await waitFor(() => expect(orders).toHaveTextContent('1'))
    expect(orders).not.toHaveTextContent('筆訂單')
    fireEvent.click(orders)
    expect(state.push).toHaveBeenCalledWith({ key: 'orders' })
    fireEvent.click(within(account as HTMLElement).getByRole('button', { name: /查看帳戶明細/ }))
    expect(state.push).toHaveBeenCalledWith({ key: 'balanceDetail', groupCode: 'G1' })
    expect([...account.querySelectorAll('.ap-promo-metric-label')].map(node => node.textContent?.replace(/\s/g, ''))).toEqual([
      '權重分', '區域排名', '推廣中', '可用贈送',
    ])
  })

  it.each([1, 2])('频道 %s 从业务类型接口生成虚拟分数和商圈排名，其他账户数据仍真实取数', async channel => {
    state.channel = channel
    const store = { id: 1, groupId: 1, groupCode: 'G1', groupName: '接口集團',
      storeCode: 'S1', storeName: '接口門店', brand: 'flashBee', region: 1, businessStatus: 1, mainPeriod: null }
    api.fetchMerchantStoreScoreSource.mockResolvedValue({
      businessType: channel, brand: 'flashBee', storeCode: 'S1', businessEnabled: true, message: null, config: null, algorithm: null, stores: [store],
    })
    api.fetchAdOrderSummary.mockResolvedValue({ active: 3 })
    const { container } = render(<MerchantHome nav={nav as never} />)
    const account = container.querySelector<HTMLElement>('.ap-promo-account')!
    const weight = within(account).getByRole('button', { name: /權重分/ })
    const rank = within(account).getByRole('button', { name: /區域排名/ })
    await waitFor(() => expect(rank).toHaveTextContent('1'))
    expect(weight.querySelector('.ap-promo-metric-num')?.textContent).toMatch(/^\d+\.\d{2}$/)
    expect(weight).not.toHaveTextContent('虛擬分數')
    expect(weight).not.toHaveTextContent('商圈虛擬排名')
    expect(weight).not.toHaveTextContent('可見門店')
    expect(api.fetchMerchantStoreScoreSource).toHaveBeenCalledWith({
      businessType: channel, brand: 'flashBee', storeCode: 'S1',
    }, expect.any(AbortSignal))
    const orders = within(account).getByRole('button', { name: /推廣中/ })
    await waitFor(() => expect(orders).toHaveTextContent('3'))
    fireEvent.click(weight)
    expect(state.push).toHaveBeenCalledWith({ key: 'weightScore' })
  })

  /**
   * 脱敏眼睛的作用域是整屏经营数字（2026-12-31 用户定版）：只盖推广金不够，
   * 权重分 / 排名 / 推广中 / 可用赠送同属经营数据；排名趋势与「筆」单位也必须一起隐藏，
   * 否则能从「上升 N」反推真实名次。用预览注入跑：两个商户通频道都覆盖且离线确定性。
   */
  it.each([1, 2] as const)('频道 %s 点眼睛后五项经营数字全部 ******，趋势与单位一并隐藏，再点恢复', async channel => {
    const { container } = render(<MerchantHome nav={nav as never} preview={{ channel, state: 'normal' }} />)
    const account = container.querySelector<HTMLElement>('.ap-promo-account')!
    const weight = within(account).getByRole('button', { name: /權重分/ })
    const rank = within(account).getByRole('button', { name: /區域排名/ })
    const orders = within(account).getByRole('button', { name: /推廣中/ })
    const gift = within(account).getByRole('button', { name: /可用贈送/ })
    const amount = container.querySelector('.ap-promo-account-amount')!
    const realAmount = amount.textContent!
    const realScore = weight.querySelector('.ap-promo-metric-num')!.textContent!
    expect(realScore).toBe('86.50')
    expect(rank).toHaveTextContent('12')
    expect(orders).toHaveTextContent('3')
    expect(gift).toHaveTextContent('30')
    // 先确认趋势 / 单位 / 双值本来就在，下面的「隐藏」断言才有意义
    expect(account.querySelector('.ap-promo-metric-trend')).not.toBeNull()
    expect(account.querySelector('.ap-promo-metric-unit')).not.toBeNull()
    expect(account.querySelector('.ap-promo-metric-value--dual')).not.toBeNull()

    fireEvent.click(within(account).getByRole('button', { name: '隱藏數據' }))
    expect(amount.textContent).toBe('******')
    for (const metric of [weight, rank, orders, gift]) {
      expect(metric.querySelector('.ap-promo-metric-num')?.textContent).toBe('******')
    }
    expect(account.querySelector('.ap-promo-metric-trend')).toBeNull()
    expect(account.querySelector('.ap-promo-metric-unit')).toBeNull()
    expect(account.querySelector('.ap-promo-metric-value--dual')).toBeNull()
    // 真实数值一个都不得残留（含赠送曝光与趋势文案）
    expect(account.textContent).not.toContain(realAmount)
    expect(account.textContent).not.toContain('86.50')
    expect(account.textContent).not.toContain('5000')
    expect(account.textContent).not.toContain('上升')
    expect(within(account).getByRole('button', { name: '顯示數據' })).toBeInTheDocument()

    fireEvent.click(within(account).getByRole('button', { name: '顯示數據' }))
    expect(amount.textContent).toBe(realAmount)
    expect(weight.querySelector('.ap-promo-metric-num')?.textContent).toBe(realScore)
    expect(rank).toHaveTextContent('12')
    expect(orders).toHaveTextContent('筆')
    expect(gift).toHaveTextContent('天')
    expect(account.querySelector('.ap-promo-metric-trend')).not.toBeNull()
  })

  /** 交付画廊的 hiddenBalance 冻结瓦片必须挂载即全脱敏，不能只盖推广金、靠交互才看得出效果。 */
  it('交付画廊 hiddenBalance 瓦片：挂载即五项全 ******，趋势与单位不渲染', () => {
    const { container } = render(<MerchantHome nav={nav as never} preview={{ channel: 2, state: 'hiddenBalance' }} />)
    const account = container.querySelector<HTMLElement>('.ap-promo-account')!
    expect(container.querySelector('.ap-promo-account-amount')?.textContent).toBe('******')
    const nums = Array.from(account.querySelectorAll('.ap-promo-metric-num'))
    expect(nums).toHaveLength(4)
    nums.forEach(node => expect(node.textContent).toBe('******'))
    expect(account.querySelector('.ap-promo-metric-trend')).toBeNull()
    expect(account.querySelector('.ap-promo-metric-unit')).toBeNull()
    expect(within(account).getByRole('button', { name: '顯示數據' })).toBeInTheDocument()
  })

  it('无活动介绍图时直接进入购买广告页', async () => {
    render(<MerchantHome nav={nav as never} />)
    fireEvent.click(await screen.findByRole('button', { name: '購買廣告' }))
    expect(state.push).toHaveBeenCalledWith(expect.objectContaining({
      key: 'buy',
      algoType: AlgorithmType.HOT_REVIVE_AD,
      algoId: 11,
      channel: 2,
    }))
  })

  it('有活动介绍图时先进入活动介绍页', async () => {
    state.configs = [{ algoType: AlgorithmType.HOT_REVIVE_AD, introImg: 'intro-key' }]
    render(<MerchantHome nav={nav as never} />)
    fireEvent.click(await screen.findByRole('button', { name: '購買廣告' }))
    expect(state.push).toHaveBeenCalledWith(expect.objectContaining({
      key: 'intro',
      algoType: AlgorithmType.HOT_REVIVE_AD,
      algoId: 11,
      channel: 1,
    }))
  })

  it('人气商家独立定价没有算法记录时也显示入口并携带定价 ID', async () => {
    api.fetchAdHotPricingList.mockResolvedValue({
      records: [{ id: 95, algoId: null, adName: '新版人氣商家', brand: 'flashBee', channel: 2, status: 1 }],
      total: 1,
    })
    const { container } = render(<MerchantHome nav={nav as never} />)
    await screen.findAllByText('人氣商家')
    const hotCard = [...container.querySelectorAll('.ap-adcard')]
      .find(card => card.querySelector('.ap-adcard-title')?.textContent === '人氣商家') as HTMLElement
    expect(hotCard).toBeTruthy()
    fireEvent.click(within(hotCard).getByRole('button', { name: '購買廣告' }))
    expect(state.push).toHaveBeenCalledWith(expect.objectContaining({
      key: 'buy',
      algoType: AlgorithmType.POPULAR_MERCHANT_KA,
      algoId: 0,
      algoName: '新版人氣商家',
      channel: 2,
      pricingId: 95,
    }))
  })

  it('团购频道只列本频道可买的类型，人气商家仅门店推广', async () => {
    // 2026-12-26 用户定版：到店商戶通——门店推广=無敵星星/投流廣告/人氣商家；商品推廣=無敵星星/投流廣告
    state.channel = 2
    api.fetchAdAlgorithms.mockImplementation((params?: { algoType?: number }) => Promise.resolve(
      params?.algoType === AlgorithmType.NEW_STORE_AD
        ? { records: [], total: 0 }
        : {
            records: [
              { id: 1, algoType: AlgorithmType.INVINCIBLE_STAR, algoName: '星星算法', brand: 'flashBee' },
              { id: 15, algoType: AlgorithmType.TRAFFIC_AD, algoName: '投流算法', brand: 'flashBee' },
              { id: 3, algoType: AlgorithmType.HOT_REVIVE_AD, algoName: '盤活復甦算法', brand: 'flashBee' },
              { id: 13, algoType: AlgorithmType.GOLDEN_SIGNBOARD, algoName: '金字招牌算法', brand: 'flashBee' },
            ],
            total: 4,
          },
    ))
    api.fetchAdHotPricingList.mockResolvedValue({
      records: [{ id: 96, algoId: null, adName: '團購人氣商家', brand: 'flashBee', channel: 4, status: 1 }],
      total: 1,
    })

    const openSheet = async () => {
      fireEvent.click(screen.getByRole('button', { name: /篩選/ }))
      return within(await screen.findByRole('dialog', { name: '篩選廣告類型' }))
    }

    // 商品推廣：皮膚是门店资产，人气商家既不进卡片也不进筛选项
    state.adTarget = 'product'
    const productView = render(<MerchantHome nav={nav as never} />)
    await waitFor(() => expect(productView.container.querySelectorAll('.ap-adcard')).toHaveLength(2))
    expect(screen.queryByText('人氣商家')).not.toBeInTheDocument()
    const productSheet = await openSheet()
    expect(productSheet.getByRole('button', { name: '無敵星星' })).toBeInTheDocument()
    expect(productSheet.getByRole('button', { name: '投流廣告' })).toBeInTheDocument()
    expect(productSheet.queryByRole('button', { name: '人氣商家' })).not.toBeInTheDocument()
    expect(productSheet.queryByRole('button', { name: '盤活復蘇' })).not.toBeInTheDocument()
    expect(productSheet.queryByRole('button', { name: '金字招牌' })).not.toBeInTheDocument()
    fireEvent.click(productSheet.getByRole('button', { name: '全部' }))
    productView.unmount()

    // 门店推廣：同一份团购定价立即出现人气商家入口
    state.adTarget = 'store'
    render(<MerchantHome nav={nav as never} />)
    await waitFor(() => expect(document.querySelectorAll('.ap-adcard')).toHaveLength(3))
    const hotCard = [...document.querySelectorAll('.ap-adcard')]
      .find(card => card.querySelector('.ap-adcard-title')?.textContent === '人氣商家')
    expect(hotCard).toBeTruthy()
    const storeSheet = await openSheet()
    expect(storeSheet.getByRole('button', { name: '人氣商家' })).toBeInTheDocument()
    expect(storeSheet.queryByRole('button', { name: '盤活復蘇' })).not.toBeInTheDocument()
    expect(storeSheet.queryByRole('button', { name: '金字招牌' })).not.toBeInTheDocument()
  })

  it('可按广告类型筛选可购买广告', async () => {
    api.fetchAdAlgorithms.mockImplementation((params?: { algoType?: number }) => Promise.resolve(
      params?.algoType === AlgorithmType.NEW_STORE_AD
        ? { records: [], total: 0 }
        : {
            records: [
              { id: 11, algoType: AlgorithmType.HOT_REVIVE_AD, algoName: '盤活復甦算法', brand: 'flashBee' },
              { id: 12, algoType: AlgorithmType.POPULAR_MERCHANT_KA, algoName: '人氣商家算法', brand: 'flashBee' },
            ],
            total: 2,
          },
    ))
    render(<MerchantHome nav={nav as never} />)
    await waitFor(() => expect(screen.getAllByRole('button', { name: '購買廣告' })).toHaveLength(2))
    fireEvent.click(screen.getByRole('button', { name: /篩選/ }))
    const dialog = await screen.findByRole('dialog', { name: '篩選廣告類型' })
    expect(within(dialog).getByRole('button', { name: adTypeName(AlgorithmType.TIME_SLOT_AD) })).toBeInTheDocument()
    expect(within(dialog).queryByText(/個方案/)).not.toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', { name: /人氣商家/ }))
    await waitFor(() => expect(screen.getAllByRole('button', { name: '購買廣告' })).toHaveLength(1))
    expect(screen.getByText('共 1 類')).toBeInTheDocument()
  })

  it('广告顺序同步销售定价配置', async () => {
    state.cardOrder = [
      AlgorithmType.TIME_SLOT_AD,
      AlgorithmType.INVINCIBLE_STAR,
      AlgorithmType.HOT_REVIVE_AD,
    ]
    api.fetchAdAlgorithms.mockImplementation((params?: { algoType?: number }) => Promise.resolve(
      params?.algoType === AlgorithmType.NEW_STORE_AD
        ? { records: [], total: 0 }
        : {
            records: [
              { id: 11, algoType: AlgorithmType.HOT_REVIVE_AD, algoName: '復甦算法', brand: 'flashBee' },
              { id: 12, algoType: AlgorithmType.INVINCIBLE_STAR, algoName: '星星算法', brand: 'flashBee' },
            ],
            total: 2,
          },
    ))
    api.fetchAdTimeSlotPricingList.mockResolvedValue({
      records: [{ id: 30, adName: '時段方案', brand: 'flashBee', channel: 2, status: 1 }],
      total: 1,
    })
    const { container } = render(<MerchantHome nav={nav as never} />)
    await waitFor(() => expect(container.querySelectorAll('.ap-adcard')).toHaveLength(3))
    expect([...container.querySelectorAll('.ap-adcard-title')].map((node) => node.textContent)).toEqual([
      '時段推薦',
      '無敵星星',
      '盤活復蘇',
    ])
  })

  it('外卖7类广告均有配置时全部展示', async () => {
    const pricedTypes = [
      AlgorithmType.INVINCIBLE_STAR,
      AlgorithmType.HOT_REVIVE_AD,
      AlgorithmType.POPULAR_MERCHANT_KA,
      AlgorithmType.TRAFFIC_AD,
      AlgorithmType.GOLDEN_SIGNBOARD,
    ]
    api.fetchAdAlgorithms.mockImplementation((params?: { algoType?: number }) => Promise.resolve(
      params?.algoType === AlgorithmType.NEW_STORE_AD
        ? { records: [{ id: 20, algoType: AlgorithmType.NEW_STORE_AD, algoName: '新店算法', brand: 'flashBee', status: 1 }], total: 1 }
        : { records: pricedTypes.map((type, index) => ({ id: index + 1, algoType: type, algoName: `算法${type}`, brand: 'flashBee', status: 1 })), total: pricedTypes.length },
    ))
    api.fetchAdTimeSlotPricingList.mockResolvedValue({
      records: [{ id: 30, adName: '時段方案', brand: 'flashBee', channel: 2, status: 1 }],
      total: 1,
    })
    render(<MerchantHome nav={nav as never} />)
    await waitFor(() => expect(screen.getAllByRole('button', { name: '購買廣告' })).toHaveLength(7))
    expect(screen.queryByText('待接入後端')).not.toBeInTheDocument()
  })

  it('筛选无结果类型时显示暂无该广告', async () => {
    render(<MerchantHome nav={nav as never} />)
    await screen.findByRole('button', { name: '購買廣告' })
    fireEvent.click(screen.getByRole('button', { name: /篩選/ }))
    fireEvent.click(await screen.findByRole('button', { name: adTypeName(AlgorithmType.TIME_SLOT_AD) }))
    expect(await screen.findByText('暫無該廣告')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '購買廣告' })).not.toBeInTheDocument()
  })

  it('已停售广告卡片置灰、禁用购买并沉底展示', async () => {
    state.configs = [{ algoType: AlgorithmType.INVINCIBLE_STAR, salesEnabled: false }]
    api.fetchAdAlgorithms.mockImplementation((params?: { algoType?: number }) => Promise.resolve(
      params?.algoType === AlgorithmType.NEW_STORE_AD
        ? { records: [], total: 0 }
        : {
            records: [
              { id: 12, algoType: AlgorithmType.INVINCIBLE_STAR, algoName: '星星算法', brand: 'flashBee' },
              { id: 11, algoType: AlgorithmType.HOT_REVIVE_AD, algoName: '復甦算法', brand: 'flashBee' },
            ],
            total: 2,
          },
    ))
    const { container } = render(<MerchantHome nav={nav as never} />)
    await waitFor(() => expect(container.querySelectorAll('.ap-adcard')).toHaveLength(2))
    const cards = [...container.querySelectorAll('.ap-adcard')]
    expect(cards.map((card) => card.querySelector('.ap-adcard-title')?.textContent)).toEqual([
      '盤活復蘇',
      '無敵星星',
    ])
    expect(cards[1]).toHaveClass('is-sold-out')
    expect(within(cards[1] as HTMLElement).getByRole('button', { name: '購買廣告' })).toBeDisabled()
    expect(api.setAdSalesListContext).toHaveBeenCalledWith({ salesChannel: 1 })
  })
})
