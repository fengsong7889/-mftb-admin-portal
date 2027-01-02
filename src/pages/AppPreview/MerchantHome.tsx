/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */

/**
 * 商家端 APP 首页（到家商户通）：品牌上下文 → 推广金余额 → 推广记录 → 可购买广告卡片。
 *
 * 与旧版 HomeScreen 的本质区别：旧版渲染 constants.ts 里硬编码的 MOBILE_PRODUCTS
 * （六项静态卡片、五项「敬請期待」），本版改为**真实算法驱动**——
 * 只展示「当前品牌/频道可售」的广告：独立定价类型取启用定价，新店广告取启用算法，
 * 时段推荐从定价表补出类型；算法停用/删除不阻断仍启用的定价售卖。
 * 按 2026-12-13 用户拍板：卡片不再显示「銷售中」徽章（该状态后台本就不存在）。
 *
 * 数据降级原则（不伪造）：
 * - 余额依赖「集团 + 品牌」，集团上下文缺失或接口无权限时显示 `--`，不填演示数字；
 * - 「已購買」状态取自真实订单接口，接口失败（含商家侧无后台菜单权限导致的 403）时
 *   整列徽标隐藏，而不是猜一个状态贴上去；
 * - 投流广告后端已具备下单能力，卡片不再标记「待接入」；尚未迁移的 APP 购买页在页面内提示。
 *
 * 本批（第 1 批）只交付首页展示与导航骨架：推广金明细页、非星星类型的选购动线、
 * 订单页按类型预筛分别在第 2/3/4 批接入，占位入口均在点击处给出明确提示。
 *
 * 视觉口径（2026-12-13 精修）：外壳是「模拟 APP」，不随后台深浅主题翻面，
 * 因此沿用 appPreview.css 壳内既有固定色板（品牌橙 #E8720C 等），与周边 6500 行保持一致；
 * 广告卡的类型色一律取 HERO_CARD_STYLES 渐变（与算法库/广告投放/销售定价三菜单同源），
 * 本文件不出现任何按广告类型写死的颜色。
 */
import { Fragment, useCallback, useEffect, useMemo, useState } from 'react'
import { Spin, message } from 'antd'
import { ArrowDownOutlined, ArrowUpOutlined, EyeInvisibleOutlined, EyeOutlined, FilterOutlined, RightOutlined } from '@ant-design/icons'
import { useTranslation } from 'react-i18next'
import {
  fetchAdAlgorithms,
  fetchAdHotPricingList,
  fetchAdOrderSummary,
  fetchAdTimeSlotPricingList,
  setAdSalesListContext,
  type AdAlgorithm,
  type AdPricingHot,
} from '@/api/adPromotion'
import { fetchFinAccountBalance } from '@/api/finance'
import { fetchGiftAvailableSummary, type GiftAvailableSummary } from '@/api/gift'
import { fetchStores } from '@/api/store'
import { useCardOrder } from '@/hooks/useCardOrder'
import { AlgorithmType } from '@mftb/contracts/recommendConstants'
import { UI_TO_BACKEND_BRAND } from '../_shared/ad-promotion/gridConstants'
import { putSoldOutLast } from '../_shared/ad-promotion/soldOutOrdering'
import { BRAND_OPTIONS, type MobileBrand } from './constants'
import { useAppToast } from './useAppToast'
import { useMerchant } from './merchantContext'
import { type MerchantScreen, type MobileNavApi } from './nav'
import {
  TARGET_OPTIONS,
  PURCHASABLE_TYPES,
  adTypeName,
  adTypeOrder,
  isPendingBackend,
  isTypeInChannel,
  merchantAdCatalogScope,
} from './adCatalog'
import { useAdDisplayConfigs } from './adDisplay'
import MerchantBottomSheet from './MerchantBottomSheet'
import AppSegmentedControl from './AppSegmentedControl'
import MerchantAdCard from './MerchantAdCard'
import { PromoWalletArt } from './MerchantBalanceDetail'
import { readCurrentStore } from './MerchantStorePicker'
import { merchantRankTrendText, useMerchantRankTrend } from '../TrafficSandbox/organic/display'
import { useMerchantAppScoreData } from './useMerchantAppScoreData'
import { PREVIEW_ACTIVE_ORDER_COUNT, PREVIEW_BALANCE, PREVIEW_GIFT_SUMMARY, PREVIEW_HOT_PRICINGS, PREVIEW_SCORE, resolvePreviewAlgos, resolvePreviewStore } from './merchantPreviewFixtures'
import type { MerchantPreviewSpec } from './merchantPreview'

/** 金额展示：千分位 + 两位小数，与财务报表口径一致；无数据时由调用方显示 `--` */
function formatMop(value: number): string {
  return value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

const BRAND_TABS: { value: MobileBrand | 'other'; label: string; short: string }[] = [
  ...BRAND_OPTIONS,
  { value: 'other', label: '其他', short: '其他' },
]

/** 与销售定价 Waterfall 同键同默认顺序；服务端排序由 useCardOrder 统一读取 */
const WATERFALL_DELIVERY_TYPES = [
  AlgorithmType.INVINCIBLE_STAR,
  AlgorithmType.HOT_REVIVE_AD,
  AlgorithmType.NEW_STORE_AD,
  AlgorithmType.POPULAR_MERCHANT_KA,
  AlgorithmType.TRAFFIC_AD,
  AlgorithmType.GOLDEN_SIGNBOARD,
  AlgorithmType.TIME_SLOT_AD,
]
const WATERFALL_GROUP_BUY_TYPES = [
  AlgorithmType.INVINCIBLE_STAR,
  AlgorithmType.TRAFFIC_AD,
  AlgorithmType.POPULAR_MERCHANT_KA,
]

export default function MerchantHome({ nav, preview }: { nav: MobileNavApi<MerchantScreen>; preview?: MerchantPreviewSpec }) {
  const { t } = useTranslation()
  const { brand, setBrand, setStore, store, channel: ctxChannel, adTarget, setAdTarget, setAdCatalog } = useMerchant()
  // 交付预览注入：preview 存在（画廊传入的稳定对象）时，频道以注入值为准、门店用 fixture，
  // 并在各取数 effect 早返回，保证画廊离线、确定、可复现；正式调用不传 preview，行为与现状一致。
  const pv = preview ?? null
  const pvState = preview?.state
  const { showToast, toastNode } = useAppToast(undefined, pvState === 'brandToast')
  const channel = pv ? pv.channel : ctxChannel
  const currentStore = pv ? resolvePreviewStore(pv.store) : (readCurrentStore() ?? store)
  const { sortCards: sortAdCards } = useCardOrder(
    channel === 2 ? 'waterfall-card-order-groupBuy' : 'waterfall-card-order-delivery',
    channel === 2 ? WATERFALL_GROUP_BUY_TYPES : WATERFALL_DELIVERY_TYPES,
    'waterfall',
    // 交付预览不拉服务端排序（卡片顺序 fixture 无关紧要），避免平铺时批量触发鉴权请求
    !pv,
  )
  /** 品牌只允许取当前门店实际拥有的品牌；单品牌门店锁定，多品牌门店才允许切换 */
  const allowedBrands = useMemo(() => {
    const codes = new Set((currentStore?.brand ?? '').split(',').map(value => value.trim()).filter(Boolean))
    return BRAND_OPTIONS.filter(option => codes.has(UI_TO_BACKEND_BRAND[option.value]))
  }, [currentStore?.brand])
  const activeBrand = brand && allowedBrands.some(option => option.value === brand)
    ? brand
    : allowedBrands[0]?.value ?? null
  const backendBrand = activeBrand ? UI_TO_BACKEND_BRAND[activeBrand] : undefined
  const { snapshot: scoreSnapshot, loading: scoreLoading, failed: scoreFailed, businessEnabled: scoreEnabled } = useMerchantAppScoreData({ brand: backendBrand, channel,
    storeCode: currentStore?.storeCode, enabled: !pv && !!currentStore?.storeCode && !!backendBrand })
  const liveScore = scoreSnapshot.stores.find(item => item.storeCode === currentStore?.storeCode)
  // 预览：正常态注入示意分数让指标呈现「已就绪」；metricsEmpty 留空演示 `--`。真实门店分链路仍走后端，此处仅画廊示意。
  const previewScore = pv && pvState !== 'metricsEmpty'
    ? { storeCode: currentStore?.storeCode, totalScore: PREVIEW_SCORE.totalScore, regionRank: PREVIEW_SCORE.regionRank, regionId: PREVIEW_SCORE.regionId } as NonNullable<typeof liveScore>
    : null
  const currentScore = pv ? previewScore ?? undefined : liveScore
  /** 分数链路就绪（非加载中／非失败／业务开启）才把「无数据」显示为 0；否则显示未知 `--`，避免伪造零 */
  const scoreReady = pv ? pvState !== 'metricsEmpty' && pvState !== 'metricsLoading' : (!scoreLoading && !scoreFailed && scoreEnabled)
  const liveRankTrend = useMerchantRankTrend(`${backendBrand ?? ''}:${channel}:${currentStore?.storeCode ?? ''}:${currentScore?.regionId ?? ''}`, currentScore?.regionRank)
  const rankTrend = pv ? (pvState === 'metricsEmpty' || pvState === 'metricsLoading' ? null : 2) : liveRankTrend
  // 预览传 enabled=!pv：hook 直接返回空数组且不发请求（售罄 / 自定义封面由独立原子瓦片演示）
  const { configs: displayConfigs, loading: displayLoading } = useAdDisplayConfigs(channel, backendBrand, !pv)

  // 與後台 AdSales 一致：商家端定價列表統一走「可售」口徑，離開頁面時清除上下文
  useEffect(() => {
    if (pv) return
    setAdSalesListContext({ salesChannel: channel })
    return () => setAdSalesListContext(null)
  }, [channel, pv])

  const isTypeSoldOut = useCallback(
    (type: number) => displayConfigs.some((item) => item.algoType === type && item.salesEnabled === false),
    [displayConfigs],
  )

  /** 团购频道的推广对象：门店推广 / 商品推广（对应后台 groupBuyStarTarget） */
  const target = adTarget ?? 'store'
  const setTarget = setAdTarget
  const [adTypeFilter, setAdTypeFilter] = useState<number | 0>(pvState === 'filteredEmpty' ? AlgorithmType.POPULAR_MERCHANT_KA : 0)
  const [filterOpen, setFilterOpen] = useState(pvState === 'filterSheet')
  const [algos, setAlgos] = useState<AdAlgorithm[]>(() => pv && pvState !== 'empty' && pvState !== 'error' && pvState !== 'loading' && pvState !== 'noBrand' ? resolvePreviewAlgos(pv.channel) : [])
  const [hotPricings, setHotPricings] = useState<AdPricingHot[]>([])
  const [loading, setLoading] = useState(() => (pv ? pvState === 'loading' : true))
  const [loadFailed, setLoadFailed] = useState(() => (pv ? pvState === 'error' : false))

  /** 余额所需集团：优先沿用购买动线里已选门店的集团（含草稿恢复），否则取本账号可见门店的集团 */
  const [groupCode, setGroupCode] = useState<string | null>(currentStore?.groupCode ?? null)
  const [balance, setBalance] = useState<number | null>(() => (pv ? (pvState === 'metricsEmpty' ? null : PREVIEW_BALANCE) : null))
  const [balanceLoading, setBalanceLoading] = useState(pvState === 'metricsLoading')
  /**
   * 脱敏开关：一次盖住本屏全部经营数字（虚拟推广金 / 权重分 / 区域排名 / 推广中 / 可用赠送）。
   * 只改展示不拦取数；加载中仍显示加载指示、未知仍显示 --，不把「没有数据」伪装成「已隐藏」。
   * 预览态仍沿用 hiddenBalance 这个 state 键（画廊清单与用例依赖它），语义已扩到全部指标。
   */
  const [hideAmounts, setHideAmounts] = useState(pvState === 'hiddenBalance')
  const [activeOrderCount, setActiveOrderCount] = useState<number | null>(() => (pv ? (pvState === 'metricsEmpty' || pvState === 'metricsLoading' ? null : PREVIEW_ACTIVE_ORDER_COUNT) : null))
  const [giftSummary, setGiftSummary] = useState<GiftAvailableSummary | null>(() => (pv ? (pvState === 'metricsEmpty' ? null : pvState === 'giftZero' ? { totalDays: 0, totalExposures: 0, items: [] } : PREVIEW_GIFT_SUMMARY) : null))
  const [giftSummaryLoading, setGiftSummaryLoading] = useState(pvState === 'metricsLoading')

  useEffect(() => {
    if (pvState === 'brandToast') showToast('尚未開通此品牌，如有疑問請聯絡業務助理', 'fail')
  }, [pvState, showToast])

  /* 品牌与购买动线共享同一份 brand；门店品牌变化时自动收敛到首个允许品牌 */
  useEffect(() => {
    if (pv) return
    if (activeBrand && brand !== activeBrand) setBrand(activeBrand)
  }, [activeBrand, brand, setBrand, pv])

  useEffect(() => {
    if (pv) return
    if (currentStore && currentStore.storeCode !== store?.storeCode) setStore(currentStore)
  }, [currentStore, store?.storeCode, setStore, pv])

  useEffect(() => {
    if (currentStore?.groupCode) { setGroupCode(currentStore.groupCode); return }
    let alive = true
    fetchStores({ page: 1, size: 1 })
      .then((res) => { if (alive) setGroupCode(res.records?.[0]?.groupCode ?? null) })
      .catch(() => { if (alive) setGroupCode(null) })
    return () => { alive = false }
  }, [currentStore?.groupCode])

  useEffect(() => {
    if (pv) return
    if (!groupCode || !backendBrand) { setBalance(null); return }
    let alive = true
    setBalanceLoading(true)
    fetchFinAccountBalance(groupCode, backendBrand)
      .then((bal) => { if (alive) setBalance(bal ? Number(bal.virtualBalance) : null) })
      .catch(() => { if (alive) setBalance(null) })
      .finally(() => { if (alive) setBalanceLoading(false) })
    return () => { alive = false }
  }, [groupCode, backendBrand, pv])

  useEffect(() => {
    if (pv) return
    if (!groupCode || !backendBrand) { setActiveOrderCount(null); return }
    let alive = true
    fetchAdOrderSummary({
      groupCode,
      storeCode: currentStore?.storeCode,
      brand: backendBrand,
      channels: channel === 2 ? '4' : '2,3',
    })
      .then((result) => { if (alive) setActiveOrderCount(result?.active ?? 0) })
      .catch(() => { if (alive) setActiveOrderCount(null) })
    return () => { alive = false }
  }, [backendBrand, channel, currentStore?.storeCode, groupCode, pv])

  useEffect(() => {
    if (pv) return
    if (currentStore?.id == null) { setGiftSummary(null); setGiftSummaryLoading(false); return }
    let alive = true
    setGiftSummaryLoading(true)
    // 可用赠送按入口业务取数：channel 就是业务分类（1=外賣到家 2=團購到店），
    // 到家商户通与到店商户通看到的数字必须各自独立，否则两个入口会互报对方的额度。
    fetchGiftAvailableSummary(currentStore.id, channel)
      .then((result) => { if (alive) setGiftSummary(result) })
      .catch(() => { if (alive) setGiftSummary(null) })
      .finally(() => { if (alive) setGiftSummaryLoading(false) })
    return () => { alive = false }
  }, [currentStore?.id, channel, pv])

  const loadAlgos = useCallback(async () => {
    // 预览：不触网，按注入 state 直接铺设「可购买列表 / 加载 / 失败 / 空 / 未配置品牌」态，其余保持真实取数
    if (pv) {
      const wantList = pvState !== 'empty' && pvState !== 'filteredEmpty' && pvState !== 'error' && pvState !== 'loading' && pvState !== 'noBrand'
      setAlgos(wantList ? resolvePreviewAlgos(pv.channel) : [])
      setHotPricings(wantList ? PREVIEW_HOT_PRICINGS : [])
      setLoading(pvState === 'loading')
      setLoadFailed(pvState === 'error')
      return
    }
    if (!backendBrand) {
      setAlgos([])
      setHotPricings([])
      setLoading(false)
      setLoadFailed(false)
      return
    }
    setLoading(true)
    setLoadFailed(false)
    const isProductTarget = channel === 2 && target === 'product'
    const baseQuery = {
      page: 1,
      size: 500,
      brand: backendBrand,
      businessType: channel,
      // 商品推广不选门店：后端 AdStarAlgorithmQuerySupport 对 targetType=PRODUCT 且带 storeCode 的查询直接判 422，
      // 传了会让商品卡片整列空掉。门店推广/外卖仍按门店过滤屏蔽名单。
      storeCode: isProductTarget ? undefined : currentStore?.storeCode,
      // 仅团购需要区分门店/商品推广；外卖传了会误伤不携带 targetType 的历史算法
      targetType: channel === 2 ? (target === 'product' ? 2 : 1) : undefined,
      // 批次 6：团购频道下把业务/推荐两个定价域都收窄，与批次 1 拆分后的 pricingBizChannel/pricingRecommendChannel 对齐；
      // 旧接口 pricingChannel 在团购下将同传两个域优先取 recommend，避免外卖侧有定价就把团购卡片点亮。
      ...(channel === 2 ? { pricingBizChannel: 3, pricingRecommendChannel: 4 } : {}),
      usage: 'sales' as const,
    }
    const [pricedResult, newStoreResult, timeSlotResult, hotPricingResult] = await Promise.allSettled([
      // 有独立定价的类型：算法停用/删除不应影响仍启用的定价售卖，因此不传 status
      fetchAdAlgorithms({ ...baseQuery, hasPricing: true }),
      // 新店广告没有定价表，沿用「启用中的算法」口径
      fetchAdAlgorithms({ ...baseQuery, algoType: AlgorithmType.NEW_STORE_AD, status: 1 }),
      // 时段推荐没有算法记录，必须从定价表补出可售类型
      fetchAdTimeSlotPricingList({ page: 1, size: 200, brand: backendBrand, status: 1 }),
      // 人气商家已与算法解耦，新定价的 algo_id 为空，必须直接读定价表生成入口
      fetchAdHotPricingList({ page: 1, size: 200, brand: backendBrand, status: 1 }),
    ])
    if (pricedResult.status === 'rejected' && newStoreResult.status === 'rejected'
      && timeSlotResult.status === 'rejected' && hotPricingResult.status === 'rejected') {
      setAlgos([])
      setHotPricings([])
      setLoadFailed(true)
      setLoading(false)
      return
    }
    const pricedAlgos = pricedResult.status === 'fulfilled'
      ? (pricedResult.value.records ?? []).filter((algo) => algo.algoType !== AlgorithmType.NEW_STORE_AD && algo.algoType !== AlgorithmType.TIME_SLOT_AD)
      : []
    const newStoreAlgos = newStoreResult.status === 'fulfilled' ? (newStoreResult.value.records ?? []) : []
    const timeSlotPricings = timeSlotResult.status === 'fulfilled' ? (timeSlotResult.value.records ?? []) : []
    const pricingChannels = channel === 2 ? [4] : [2, 3]
    const hasTimeSlotPricing = timeSlotPricings.some((pricing) => pricing.brand === backendBrand
      && pricing.channel != null
      && pricingChannels.includes(pricing.channel))
    const timeSlotAlgo: AdAlgorithm[] = hasTimeSlotPricing
      ? [{ id: 0, algoCode: '', algoName: adTypeName(AlgorithmType.TIME_SLOT_AD), algoType: AlgorithmType.TIME_SLOT_AD, brand: backendBrand, status: 1 }]
      : []
    const eligibleHotPricings = hotPricingResult.status === 'fulfilled'
      ? (hotPricingResult.value.records ?? []).filter((pricing) => pricing.brand === backendBrand
        && pricing.status === 1
        && pricing.channel != null
        && pricingChannels.includes(pricing.channel))
      : []
    const legacyHotAlgos = pricedAlgos.filter((algo) => algo.algoType === AlgorithmType.POPULAR_MERCHANT_KA)
    const hotAlgos: AdAlgorithm[] = eligibleHotPricings.length > 0
      ? [{ id: eligibleHotPricings[0].algoId ?? 0, algoCode: '', algoName: adTypeName(AlgorithmType.POPULAR_MERCHANT_KA), algoType: AlgorithmType.POPULAR_MERCHANT_KA, brand: backendBrand, status: 1 }]
      : legacyHotAlgos
    const nonHotPricedAlgos = pricedAlgos.filter((algo) => algo.algoType !== AlgorithmType.POPULAR_MERCHANT_KA)
    setHotPricings(eligibleHotPricings)
    setAlgos([...nonHotPricedAlgos, ...newStoreAlgos, ...timeSlotAlgo, ...hotAlgos])
    setLoading(false)
  }, [backendBrand, channel, currentStore?.storeCode, target])

  useEffect(() => { loadAlgos() }, [loadAlgos])

  /**
   * 按广告类型聚合：同一类型下的多个算法对商家是同一个商品。
   * 算法差异体现在瀑布流坑位等内部维度（一个算法可被配到几十个位置），
   * 所以卡片不展示方案名/几号位，否则商家会被内部概念淹没。
   * 团购还要按推广对象再筛一层：皮肤这类门店型广告不随商品推广出售。
   */
  const groups = useMemo(() => {
    const map = new Map<number, AdAlgorithm[]>()
    algos
      .filter((a) => isTypeInChannel(a.algoType, channel, target))
      .forEach((a) => {
        const list = map.get(a.algoType)
        if (list) list.push(a)
        else map.set(a.algoType, [a])
      })
    return [...map.entries()]
      .map(([type, list]) => ({
        type,
        list: list.slice().sort((x, y) => x.algoName.localeCompare(y.algoName, 'zh-Hant')),
      }))
      .sort((a, b) => adTypeOrder(a.type) - adTypeOrder(b.type))
  }, [algos, channel, target])

  const visibleGroups = useMemo(() => {
    const filtered = adTypeFilter ? groups.filter((group) => group.type === adTypeFilter) : groups
    const ordered = sortAdCards(filtered, (group) => group.type)
    return putSoldOutLast(ordered, (group) => isTypeSoldOut(group.type))
  }, [adTypeFilter, groups, isTypeSoldOut, sortAdCards])

  const catalogItems = useMemo(() => sortAdCards(groups, group => group.type)
    .filter((group) => !isTypeSoldOut(group.type))
    .map(group => {
      const display = displayConfigs.find(item => item.algoType === group.type)
      return { type: group.type, algorithms: group.list, coverImg: display?.coverImg, slogan: display?.slogan }
    }), [groups, sortAdCards, displayConfigs, isTypeSoldOut])
  const catalogStoreCode = currentStore?.storeCode
  useEffect(() => {
    if (!setAdCatalog) return
    if (pv) return
    if (loading || loadFailed || displayLoading || !catalogStoreCode || !activeBrand) { setAdCatalog(null); return }
    setAdCatalog({ scope: merchantAdCatalogScope(catalogStoreCode, activeBrand, channel, target),
      storeCode: catalogStoreCode, brand: activeBrand, channel, target, items: catalogItems })
  }, [loading, loadFailed, displayLoading, catalogStoreCode, activeBrand, channel, target, catalogItems, setAdCatalog, pv])

  /** 筛选项与当前推广对象下真正有入口的类型对齐，不列出选了必然为空的类型 */
  const filterTypes = useMemo(
    () => [...PURCHASABLE_TYPES].filter((type) => isTypeInChannel(type, channel, target))
      .sort((a, b) => adTypeOrder(a) - adTypeOrder(b)),
    [channel, target],
  )

  /** 有活动介绍图先进入介绍页；无图直接进入对应购买动线 */
  const openPurchase = (type: number, list: AdAlgorithm[], adName: string) => {
    const currentStore = readCurrentStore() ?? store
    if (!currentStore) {
      message.warning('未找到當前門店，請重新登入並選擇門店')
      return
    }
    setStore(currentStore)
    const storeBrands = (currentStore.brand ?? '').split(',').map((value) => value.trim()).filter(Boolean)
    const currentBackendBrand = brand === 'shanfeng' ? 'flashBee' : brand === 'mfood' ? 'mFood' : ''
    if (!currentBackendBrand || !storeBrands.includes(currentBackendBrand)) {
      if (storeBrands.includes('flashBee')) setBrand('shanfeng')
      else if (storeBrands.includes('mFood')) setBrand('mfood')
    }
    const display = displayConfigs.find((item) => item.algoType === type)
    if (display?.salesEnabled === false) {
      showToast('該廣告暫停售賣', 'fail')
      return
    }
    const pricingId = type === AlgorithmType.POPULAR_MERCHANT_KA ? hotPricings[0]?.id : undefined
    const purchaseName = type === AlgorithmType.POPULAR_MERCHANT_KA ? hotPricings[0]?.adName || adName : adName
    if (display?.introImg) {
      // target 跟首页推广对象开关（团购频道下门店/商品）一同下传，介绍页与后续 buy 不会默默回到门店。
      nav.push({ key: 'intro', algoType: type, algoId: list[0]?.id ?? 0, algoName: purchaseName, channel, algorithms: list, pricingId, target })
      return
    }
    if (type === AlgorithmType.INVINCIBLE_STAR) {
      nav.push({ key: 'algo' })
      return
    }
    /**
     * 选购页用的展示频道（RecommendChannel）：外賣到家=2、團購到店=4。
     * 团购频道下金字招牌/时段类已有既有约定，人气商家按这个值分派到团购副本并读团购那一行展示配置。
     */
    const buyDisplayChannel = channel === 2 ? 4 : 2
    nav.push({ key: 'buy', algoType: type, algoId: list[0]?.id ?? 0, algoName: purchaseName, channel: buyDisplayChannel, algorithms: list, pricingId, target })
  }

  const activeBrandIndex = BRAND_TABS.findIndex((tab) => tab.value === activeBrand)

  return (
    <Fragment>
      {/* 顶部通栏品牌 Tab：与导航栏无缝衔接，底部品牌橙短指示条滑动切换 */}
      <div className="ap-home-tabs" role="tablist" aria-label="品牌">
        {activeBrandIndex >= 0 && (
          <span
            className="ap-home-tabs__indicator"
            style={{
              width: `calc(100% / ${BRAND_TABS.length})`,
              transform: `translateX(${activeBrandIndex * 100}%)`,
            }}
            aria-hidden="true"
          />
        )}
        {BRAND_TABS.map((tab) => {
          const disabled = tab.value === 'other' || !allowedBrands.some((option) => option.value === tab.value)
          const selected = tab.value === activeBrand
          return (
            <button
              key={tab.value}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-disabled={disabled ? true : undefined}
              className={`ap-home-tabs__item${selected ? ' is-active' : ''}${disabled ? ' is-disabled' : ''}`}
              onClick={() => {
                if (disabled) {
                  showToast(t('merchantApp.brandNotEnabledTip', { defaultValue: '尚未開通此品牌，如有疑問請聯繫業務助理' }), 'fail')
                  return
                }
                if (tab.value !== 'other') setBrand(tab.value)
              }}
            >
              {tab.label}
            </button>
          )
        })}
      </div>

    <div className="ap-body">
      {allowedBrands.length === 0 && (
        <div className="ap-promo-warning">門店未配置可購買品牌，請先完善門店資料</div>
      )}

      {/* 业务频道不在本页切换：由「外卖管理 · 到家商户通」与「团购核销 · 到店商户通」两个入口决定 */}

      {/* 商户账户模块：上方明亮暖橙金虚拟推广金 Hero + 下方三列核心指标 */}
      <div className="ap-promo-account">
        <div className="ap-promo-hero">
          <div className="ap-promo-hero-main">
            <div className="ap-promo-hero-head">
              <span className="ap-promo-hero-title">{t('merchantApp.virtualPromo')}</span>
              <span className="ap-promo-hero-tag">{t('merchantApp.giftIncluded')}</span>
              <button
                type="button"
                className="ap-promo-hero-eye"
                aria-label={hideAmounts ? t('merchantApp.showAmounts') : t('merchantApp.hideAmounts')}
                onClick={() => setHideAmounts((prev) => !prev)}
              >
                {hideAmounts ? <EyeInvisibleOutlined /> : <EyeOutlined />}
              </button>
            </div>
            <div className="ap-promo-account-amount">
              {balanceLoading ? (
                <Spin size="small" />
              ) : balance === null ? (
                <span className="ap-promo-account-empty">--</span>
              ) : hideAmounts ? (
                '******'
              ) : (
                formatMop(balance)
              )}
            </div>
            <button
              type="button"
              className="ap-promo-hero-link"
              onClick={() => nav.push({ key: 'balanceDetail', groupCode })}
            >
              <span>{t('merchantApp.viewAccountDetail')}</span>
              <RightOutlined className="ap-promo-hero-link-caret" />
            </button>
          </div>
          <PromoWalletArt />
        </div>

        {/* 两个商户通共享三列指标入口：权重分、区域排名、推广中 */}
        <div className="ap-promo-metrics">
          <button
            type="button"
            className="ap-promo-metric"
            onClick={() => nav.push({ key: 'weightScore' })}
          >
            <span className="ap-promo-metric-label">
              {t('merchantApp.metricWeightScore')} <RightOutlined className="ap-promo-metric-caret" />
            </span>
            <span className="ap-promo-metric-value">
              <span className={`ap-promo-metric-num${scoreReady ? '' : ' is-empty'}`}>
                {scoreReady ? (hideAmounts ? '******' : (currentScore?.totalScore ?? 0).toFixed(2)) : '--'}
              </span>
            </span>
          </button>

          <button
            type="button"
            className="ap-promo-metric"
            onClick={() => nav.push({ key: 'weightScore' })}
          >
            <span className="ap-promo-metric-label">
              {t('merchantApp.metricRegionRank')} <RightOutlined className="ap-promo-metric-caret" />
            </span>
            <span className="ap-promo-metric-value">
              <span className={`ap-promo-metric-num${scoreReady ? '' : ' is-empty'}`}>
                {scoreReady ? (hideAmounts ? '******' : (currentScore?.regionRank ?? 0)) : '--'}
              </span>
              {/* 趋势文本本身带名次差值，脱敏时一并隐藏，否则从「上升 3」反推出真实排名 */}
              {!hideAmounts && rankTrend != null && (
                <span className={`ap-promo-metric-trend${rankTrend < 0 ? ' is-down' : ''}`}>
                  {rankTrend > 0 ? <ArrowUpOutlined /> : rankTrend < 0 ? <ArrowDownOutlined /> : null}
                  {merchantRankTrendText(rankTrend)}
                </span>
              )}
            </span>
          </button>

          <button
            type="button"
            className="ap-promo-metric"
            onClick={() => nav.push({ key: 'orders' })}
          >
            <span className="ap-promo-metric-label">
              {t('merchantApp.metricPromoting')} <RightOutlined className="ap-promo-metric-caret" />
            </span>
            <span className="ap-promo-metric-value">
              <span className={`ap-promo-metric-num${activeOrderCount === null ? ' is-empty' : ''}`}>
                {activeOrderCount === null ? '--' : hideAmounts ? '******' : activeOrderCount}
              </span>
              {!hideAmounts && activeOrderCount !== null && <span className="ap-promo-metric-unit">筆</span>}
            </span>
          </button>

          <button
            type="button"
            className="ap-promo-metric ap-promo-metric--gift"
            onClick={() => {
              if (!currentStore?.id) {
                showToast('未找到當前門店，請重新登入並選擇門店', 'fail')
                return
              }
              nav.push({ key: 'giftDetail', storeId: currentStore.id, businessType: channel })
            }}
          >
            <span className="ap-promo-metric-label">
              {t('merchantApp.metricGiftDays')} <RightOutlined className="ap-promo-metric-caret" />
            </span>
            <span className={`ap-promo-metric-value${!hideAmounts && giftSummary != null && giftSummary.totalDays > 0 && giftSummary.totalExposures > 0 ? ' ap-promo-metric-value--dual' : ''}`}>
              {giftSummaryLoading ? (
                <span className="ap-promo-metric-num is-empty"><Spin size="small" /></span>
              ) : giftSummary == null ? (
                <span className="ap-promo-metric-num is-empty">--</span>
              ) : hideAmounts ? (
                <span className="ap-promo-metric-num">******</span>
              ) : giftSummary.totalDays <= 0 && giftSummary.totalExposures <= 0 ? (
                <span className="ap-promo-metric-num">0</span>
              ) : (
                <>
                  {giftSummary.totalDays > 0 && (
                    <span className="ap-promo-metric-gift-part">
                      <span className="ap-promo-metric-num">{giftSummary.totalDays}</span>
                      <span className="ap-promo-metric-unit">{t('merchantApp.giftDayUnit')}</span>
                    </span>
                  )}
                  {giftSummary.totalDays > 0 && giftSummary.totalExposures > 0 && (
                    <span className="ap-promo-metric-sep" aria-hidden="true">·</span>
                  )}
                  {giftSummary.totalExposures > 0 && (
                    <span className="ap-promo-metric-gift-part">
                      <span className="ap-promo-metric-num">{giftSummary.totalExposures}</span>
                      <span className="ap-promo-metric-unit">{t('merchantApp.giftExposureUnit')}</span>
                    </span>
                  )}
                </>
              )}
            </span>
          </button>
        </div>
      </div>

      <div className="ap-sec-head ap-ad-list-head">
        <span className="ap-sec-bar" aria-hidden="true" />
        <span className="ap-sec-title">可購買廣告</span>
        {!loading && !loadFailed && groups.length > 0 && (
          <span className="ap-sec-sub">共 {visibleGroups.length} 類</span>
        )}
        <button
          type="button"
          className={`ap-ad-filter-button${adTypeFilter ? ' is-active' : ''}`}
          onClick={() => setFilterOpen(true)}
        >
          <FilterOutlined />
          <span>{adTypeFilter ? adTypeName(adTypeFilter) : '篩選'}</span>
        </button>
        {/* 第三级（仅团购）：放在区块标题右侧，避免三行 Tab 堆叠 */}
        {channel === 2 && (
          <AppSegmentedControl
            ariaLabel="推廣對象"
            className="ap-targetseg"
            size="small"
            value={target}
            onChange={setTarget}
            items={TARGET_OPTIONS.map((option) => ({ value: option.value, label: option.label }))}
          />
        )}
      </div>

      {loading ? (
        <div className="ap-skel-list" aria-label="載入中">
          {[0, 1, 2].map((i) => (
            <div key={i} className="ap-skel-card">
              <span className="ap-skel-icon" />
              <div className="ap-skel-main">
                <span className="ap-skel-line is-lg" />
                <span className="ap-skel-line is-sm" />
              </div>
              <div className="ap-skel-row">
                <span className="ap-skel-pill is-wide" />
                <span className="ap-skel-pill" />
              </div>
            </div>
          ))}
        </div>
      ) : loadFailed ? (
        <div className="ap-empty">
          <div className="ap-empty-icon" aria-hidden="true">⚠️</div>
          <div className="ap-empty-title">廣告列表加載失敗</div>
          <div className="ap-empty-sub">可能是網絡或權限問題，請稍後重試</div>
          <button type="button" className="ap-retry" onClick={loadAlgos}>重新載入</button>
        </div>
      ) : visibleGroups.length === 0 ? (
        <div className="ap-empty">
          <div className="ap-empty-icon" aria-hidden="true">📢</div>
          <div className="ap-empty-title">{adTypeFilter ? '暫無該廣告' : '該品牌當前頻道暫無可購買廣告'}</div>
          <div className="ap-empty-sub">{adTypeFilter ? '請切換其它廣告類型查看' : allowedBrands.length > 1 ? '可切換品牌後再查看' : '請稍後再查看'}</div>
          {adTypeFilter ? (
            <div className="ap-empty-actions">
              <button type="button" className="ap-retry is-primary" onClick={() => setAdTypeFilter(0)}>查看全部</button>
            </div>
          ) : (
            <div className="ap-empty-actions">
              <button type="button" className="ap-retry" onClick={loadAlgos}>重新載入</button>
              <button type="button" className="ap-retry is-primary" onClick={() => nav.push({ key: 'orders' })}>查看推廣記錄</button>
            </div>
          )}
        </div>
      ) : (
        visibleGroups.map((g) => {
          const pending = isPendingBackend(g.type)
          const display = displayConfigs.find((item) => item.algoType === g.type)
          const soldOut = display?.salesEnabled === false
          // 卡片只表达广告类型；具体广告名称/定价方案在购买页选择
          const displayName = adTypeName(g.type)
          return (
            <MerchantAdCard key={g.type} type={g.type} coverImg={display?.coverImg} slogan={display?.slogan}
              pending={pending} soldOut={soldOut} disabled={displayLoading} onPurchase={() => openPurchase(g.type, g.list, displayName)} />
          )
        })
      )}
    </div>
    <MerchantBottomSheet open={filterOpen} title="篩選廣告類型" onClose={() => setFilterOpen(false)}>
      <div className="ap-fin-panel-section">
        <div className="ap-fin-panel-label">廣告類型</div>
        <div className="ap-fin-panel-grid">
          <button
            type="button"
            className={`ap-fin-panel-option${adTypeFilter === 0 ? ' is-active' : ''}`}
            onClick={() => { setAdTypeFilter(0); setFilterOpen(false) }}
          >
            全部
          </button>
          {filterTypes.map((type) => (
            <button
              key={type}
              type="button"
              className={`ap-fin-panel-option${adTypeFilter === type ? ' is-active' : ''}`}
              onClick={() => { setAdTypeFilter(type); setFilterOpen(false) }}
            >
              {adTypeName(type)}
            </button>
          ))}
        </div>
      </div>
    </MerchantBottomSheet>
    {toastNode}
    </Fragment>
  )
}
