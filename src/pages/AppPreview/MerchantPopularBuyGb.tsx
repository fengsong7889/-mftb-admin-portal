/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */

/**
 * 商家端 APP ·「團購到店」人氣商家購買頁（到店商戶通）
 *
 * 動線：方案 → 皮膚 → 日期 → 明細 → 確認。與到家商戶通的人氣商家頁同形，
 * 但**刻意是一份獨立副本**（2026-12-26 用戶要求）：兩個頻道後續會各自演進，
 * 共用組件或共用取數寫法都會把改動互相傳導過去。後台側同樣是兩份獨立實現
 * （PopularSkinPicker / PopularSkinPricing 與 PopularSkinPickerGb / PopularSkinPricingGb）。
 *
 * 與到家副本的三處實質差異：
 * 1. 定價只認團購到店頻道——取數一律經 popularMerchantGbApi，頻道在本頁鎖死為
 *    RecommendChannel.GROUP_BUY，後端 biz_ad_pricing_hot 以 channel 分行隔離兩邊定價；
 * 2. 售賣口徑鎖 salesChannel=2（團購），不再按外賣的 [2,3] 放行；
 * 3. 頂部活動示例卡讀「團購到店」的展示配置（外賣頁讀的是外賣那一行），
 *    方案記憶鍵獨立，避免兩邊選中同一條定價。
 *
 * 金額一律取服務端報價（v2 優先、legacy 兜底），前端不自算折扣與贈送抵扣，
 * 避免與後端 HotDiscountPolicy 出現兩套口徑；下單優先走 v2 冪等契約。
 */
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Spin, message } from 'antd'
import { AppstoreOutlined, PictureOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import { useTranslation } from 'react-i18next'
import { AlgorithmType } from '@mftb/contracts/recommendConstants'
import { fetchFinAccountBalance } from '@/api/finance'
import { fetchGiftAvailableDays } from '@/api/gift'
import { GIFT_BUSINESS } from '../_shared/ad-promotion/adPromotionConstants'
import { useBillingCurrency } from '@/contexts/useBillingCurrency'
import { usePaymentRule } from '@/hooks/usePaymentRule'
import {
  SMALL_SKIN_TEMPLATES,
  type DisplayMode,
  type LargeLayout,
  type SkinSaleConfig,
  type SkinTier,
} from '@/constants/popularSkinTemplates'
import type {
  AdAlgorithm,
  AdBillingQuote,
  AdHotInventoryVO,
  AdHotOrderRequest,
  AdHotSkinPrice,
  AdPricingHot,
  HotDiscountFields,
} from '@/api/adPromotion'
import {
  fetchGbHotInventory,
  fetchGbHotPricingList,
  fetchGbHotQuote,
  GB_CHANNEL,
  GB_GIFT_AD_TYPE,
  isGbPricingSellable,
  placeGbHotOrder,
  placeGbHotOrderV2,
  quoteGbHotOrder,
  setGbSalesListContext,
} from './popularMerchantGbApi'
import { formatAdAmount, formatAdNumber } from '../_shared/ad-promotion/adCurrency'
import AdPromotionBalanceNote from '../_shared/ad-promotion/AdPromotionBalanceNote'
import AdGiftDaysCard from '../_shared/ad-promotion/AdGiftDaysCard'
import AdOrderDiscountRow from '../_shared/ad-promotion/AdOrderDiscountRow'
import AdRefundNotice from '../_shared/ad-promotion/AdRefundNotice'
import ExcludedWeekdayPicker from '../_shared/ad-promotion/ExcludedWeekdayPicker'
import { parseDayTiers, type DayTier } from '../_shared/ad-promotion/dayPickerConstants'
import SkinTemplatePreview from '../Recommend/WaterfallAdd/SkinTemplatePreview'
import MerchantBottomSheet from './MerchantBottomSheet'
import MerchantDateRangeSheet, { MerchantPurchaseDates } from './MerchantDateRangeSheet'
import MerchantMonthCalendar, { type MerchantMonthCalendarDateCell } from './MerchantMonthCalendar'
import MerchantPricingSwitcher, { type MerchantPricingOption } from './MerchantPricingSwitcher'
import { MerchantAdChoice } from './AdExampleBanner'
import { useMerchant } from './merchantContext'
import { readCurrentStore } from './MerchantStorePicker'
import { useAppToast } from './useAppToast'
import { useMerchantPurchaseText } from './useMerchantPurchaseText'
import { adBusinessChannel, adIdSuffix } from './adCatalog'
import { showMerchantPurchaseSuccess, type MerchantScreen, type MobileNavApi } from './nav'
import './MerchantPopularBuyGb.css'

interface MerchantPopularBuyGbProps {
  algoType: number
  algoId: number
  algoName: string
  algorithms?: AdAlgorithm[]
  /** 展示頻道（RecommendChannel）：團購到店固定為 4 */
  channel: number
  pricingId?: number
  nav: MobileNavApi<MerchantScreen>
}

interface PopularSkinView extends SkinSaleConfig {
  sold?: number
  borderColor?: string
}

/** 服務端報價歸一後的金額視圖；billing 存在即代表可走 v2 冪等下單。 */
interface PopularGbQuote {
  source: 'v2' | 'legacy'
  original: number
  discounted: number
  gift: number
  payable: number
  billing: AdBillingQuote | null
}

type PopularGbTradeRequest = Omit<AdHotOrderRequest, 'expectedAmount'>

function newClientRequestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  return `popular-gb-${Date.now()}-${Math.random().toString(36).slice(2)}`
}

const MOBILE_TIER_META: Record<SkinTier, { labelKey: string; icon: string }> = {
  classic: { labelKey: 'merchantApp.popularTierClassic', icon: '●' },
  premium: { labelKey: 'merchantApp.popularTierPremium', icon: '◆' },
  flagship: { labelKey: 'merchantApp.popularTierFlagship', icon: '★' },
  ultimate: { labelKey: 'merchantApp.popularTierUltimate', icon: '✦' },
}

/**
 * 折扣檔位解析：與後端 HotDiscountPolicy.resolve 同口徑。
 * 未啟用梯度 → 無折扣；shared → 用總梯度；independent → 按當前大小圖取各自梯度。
 */
function resolveTiers(source: HotDiscountFields & { discountTiers?: string | null }, mode: DisplayMode): DayTier[] {
  const shared = parseDayTiers(source.discountTiers ?? undefined)
  const independent = parseDayTiers(mode === 'large' ? source.largeDiscountTiers ?? undefined : source.smallDiscountTiers ?? undefined)
  if (source.discountEnabled === false) return []
  if (source.discountEnabled !== true && shared.length === 0 && independent.length === 0) return []
  if ((source.discountMode ?? 'shared') === 'shared') return shared
  return independent
}

function matchTier(tiers: DayTier[], days: number): DayTier | null {
  return tiers.filter(tier => tier.minDays <= days).sort((a, b) => b.minDays - a.minDays)[0] ?? null
}

function toSkinView(price: AdHotSkinPrice, index: number): PopularSkinView {
  const displayMode: DisplayMode = price.displayMode
    ?? (price.templateKey?.startsWith('large_') ? 'large' : 'small')
  return {
    templateKey: price.templateKey ?? `legacy_${index}`,
    displayMode,
    saleEnabled: true,
    name: price.skinName,
    price: Number(price.price) || 0,
    tier: (price.tier as SkinTier | undefined) ?? 'classic',
    layout: price.dishLayout as LargeLayout | undefined,
    fallbackPosterKey: displayMode === 'large' ? 'poster_red' : undefined,
  }
}

export default function MerchantPopularBuyGb({ algoId, algoName, channel, pricingId, nav }: MerchantPopularBuyGbProps) {
  const { t } = useTranslation()
  const purchaseText = useMerchantPurchaseText()
  const { brand, store: contextStore, adCatalog } = useMerchant()
  const { showToast, toastNode } = useAppToast()
  const billing = useBillingCurrency()
  /** 門店只在掛載時取一次：readCurrentStore() 每次調用都新建對象，放進依賴會讓報價請求無限重發 */
  const [store] = useState(() => readCurrentStore() ?? contextStore)
  const backendBrand = brand === 'shanfeng' ? 'flashBee' : 'mFood'
  const { mode: paymentRule } = usePaymentRule(GB_GIFT_AD_TYPE)

  const [pricings, setPricings] = useState<AdPricingHot[]>([])
  const [pricingLoading, setPricingLoading] = useState(true)
  const [pricingError, setPricingError] = useState(false)
  const [inventory, setInventory] = useState<AdHotInventoryVO | null>(null)
  const [inventoryLoading, setInventoryLoading] = useState(false)
  const [inventoryError, setInventoryError] = useState(false)
  const [selectedPlanId, setSelectedPlanId] = useState<number | null>(pricingId ?? null)
  const [selectorOpen, setSelectorOpen] = useState(false)
  const [pendingPlanId, setPendingPlanId] = useState<number | null>(null)
  const [planKeyword, setPlanKeyword] = useState('')
  const [mode, setMode] = useState<DisplayMode>('small')
  const [selectedSkinKey, setSelectedSkinKey] = useState('')
  const [selectedDates, setSelectedDates] = useState<string[]>([])
  const [detailOpen, setDetailOpen] = useState(false)
  const [batchOpen, setBatchOpen] = useState(false)
  const [restDays, setRestDays] = useState<number[]>([])
  const [sheetOpen, setSheetOpen] = useState(false)
  const [previewOpen, setPreviewOpen] = useState(false)
  const [balance, setBalance] = useState<number | null>(null)
  const [giftDaysBalance, setGiftDaysBalance] = useState(0)
  const [giftDaysUsed, setGiftDaysUsed] = useState(0)
  const [quote, setQuote] = useState<PopularGbQuote | null>(null)
  const [quoteLoading, setQuoteLoading] = useState(false)
  const [quoteError, setQuoteError] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const inventoryRequestRef = useRef(0)
  const clientRequestIdRef = useRef<string | null>(null)
  const submittingRef = useRef(false)

  /** 團購頻道示例卡讀團購那一行展示配置（頻道碼與售賣口碼不同：展示 4 → 售賣 2） */
  const displayChannel = channel === GB_CHANNEL ? 2 : 1

  const loadPricings = useCallback(async () => {
    setPricingLoading(true)
    setPricingError(false)
    try {
      const result = await fetchGbHotPricingList({ page: 1, size: 200, brand: backendBrand, status: 1 })
      const rows = (result.records ?? []).filter((pricing) => isGbPricingSellable(pricing, backendBrand))
      setPricings(rows)
      setSelectedPlanId((current) => rows.some((pricing) => pricing.id === current)
        ? current
        : rows.some((pricing) => pricing.id === pricingId) ? pricingId ?? null : rows[0]?.id ?? null)
    } catch {
      setPricings([])
      setPricingError(true)
    } finally {
      setPricingLoading(false)
    }
  }, [backendBrand, pricingId])

  useEffect(() => setGbSalesListContext(), [])

  useEffect(() => { void loadPricings() }, [loadPricings])

  const planOptions = useMemo<MerchantPricingOption[]>(() => pricings.flatMap((pricing) => pricing.id == null
    ? []
    : [{ id: pricing.id, name: pricing.adName || pricing.algoName || algoName || t('merchantApp.popularFallbackName'), pricingNo: pricing.pricingNo }]),
  [algoName, pricings, t])
  const selectedPlan = planOptions.find((plan) => plan.id === selectedPlanId) ?? planOptions[0]
  const selectedPricing = pricings.find((pricing) => pricing.id === selectedPlanId) ?? pricings[0] ?? null

  const loadInventory = useCallback(async () => {
    const requestId = ++inventoryRequestRef.current
    if (!selectedPricing?.id || !store?.storeCode || !store.groupCode) {
      setInventory(null)
      return
    }
    setInventoryLoading(true)
    setInventoryError(false)
    setInventory(null)
    try {
      const result = await fetchGbHotInventory(selectedPricing.id, store.storeCode, store.groupCode)
      if (requestId !== inventoryRequestRef.current) return
      setInventory(result)
    } catch {
      if (requestId !== inventoryRequestRef.current) return
      setInventoryError(true)
    } finally {
      if (requestId === inventoryRequestRef.current) setInventoryLoading(false)
    }
  }, [selectedPricing?.id, store?.groupCode, store?.storeCode])

  useEffect(() => { void loadInventory() }, [loadInventory])

  const loadAccount = useCallback(async () => {
    if (!store?.groupCode || store.id == null) {
      setBalance(null)
      setGiftDaysBalance(0)
      return
    }
    const [balanceResult, giftResult] = await Promise.allSettled([
      fetchFinAccountBalance(store.groupCode, backendBrand),
      // 本页是團購到店（到店商户通）副本：只能取团购侧发放的人氣商家天数
      fetchGiftAvailableDays(store.id, GB_GIFT_AD_TYPE, GIFT_BUSINESS.GROUP_BUY),
    ])
    setBalance(balanceResult.status === 'fulfilled' && balanceResult.value
      ? Number(balanceResult.value.virtualBalance)
      : null)
    setGiftDaysBalance(giftResult.status === 'fulfilled' ? Number(giftResult.value) || 0 : 0)
  }, [backendBrand, store?.groupCode, store?.id])

  useEffect(() => { void loadAccount() }, [loadAccount])

  const pricingSkins = useMemo<PopularSkinView[]>(() => {
    const cells = inventory?.cells ?? []
    if (cells.length === 0) return (selectedPricing?.skins ?? []).map(toSkinView)
    const seen = new Set<string>()
    return cells.filter((cell) => {
      if (seen.has(cell.skinName)) return false
      seen.add(cell.skinName)
      return true
    }).map((cell) => {
      const displayMode: DisplayMode = cell.displayMode
        ?? (cell.templateKey?.startsWith('large_') ? 'large' : 'small')
      return {
        templateKey: cell.templateKey ?? `legacy_${cell.skinName}`,
        displayMode,
        saleEnabled: true,
        name: cell.skinName,
        price: Number(cell.price) || 0,
        tier: (cell.tier as SkinTier | undefined) ?? 'classic',
        layout: cell.dishLayout as LargeLayout | undefined,
        fallbackPosterKey: displayMode === 'large' ? 'poster_red' : undefined,
        borderColor: cell.borderColor,
        sold: inventory?.skinSoldCounts?.[cell.skinName] ?? 0,
      }
    })
  }, [inventory, selectedPricing])
  const visibleSkins = useMemo(() => pricingSkins.filter((skin) => skin.displayMode === mode), [mode, pricingSkins])
  const selectedSkin = visibleSkins.find((skin) => skin.templateKey === selectedSkinKey) ?? visibleSkins[0]
  const skinTabRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const container = skinTabRef.current
    const active = container?.querySelector<HTMLElement>('[aria-selected="true"]')
    if (!container || !active || typeof container.scrollTo !== 'function') return
    container.scrollTo({ left: active.offsetLeft - (container.clientWidth - active.clientWidth) / 2, behavior: 'smooth' })
  }, [mode, selectedSkinKey, visibleSkins])
  const visiblePlans = planOptions.filter((plan) => plan.name.toLowerCase().includes(planKeyword.trim().toLowerCase()))
  const presaleDays = inventory?.presaleDays ?? selectedPricing?.presaleDays ?? 30
  const discountTiers = useMemo(
    () => resolveTiers(inventory ?? selectedPricing ?? {}, mode),
    [inventory, mode, selectedPricing],
  )

  useEffect(() => {
    const first = selectedPricing?.skins?.[0]
    const firstView = first ? toSkinView(first, 0) : null
    setMode(firstView?.displayMode ?? 'small')
    setSelectedSkinKey(firstView?.templateKey ?? '')
    setSelectedDates([])
    setGiftDaysUsed(0)
    setDetailOpen(false)
    setSheetOpen(false)
    setPreviewOpen(false)
  }, [selectedPricing])

  const dateCells = useMemo<MerchantMonthCalendarDateCell[]>(() => {
    if (!inventory || !selectedSkin) return []
    return inventory.cells
      .filter((cell) => cell.skinName === selectedSkin.name)
      .map((cell) => ({
        bizDate: cell.bizDate,
        price: Number(cell.price) || 0,
        available: cell.status === 'available',
        statusLabel: cell.status === 'purchased' ? t('merchantApp.purchasePurchased') : '',
      }))
  }, [inventory, selectedSkin, t])

  const selectedDateSet = useMemo(() => new Set(selectedDates), [selectedDates])
  const days = selectedDates.length
  const matchedTier = matchTier(discountTiers, days)
  /** 未命中任何梯度檔位時，取距離當前購買天數最近的一檔（用於加量引導） */
  const nextTier = matchedTier || discountTiers.length === 0
    ? null
    : discountTiers.filter((tier) => tier.minDays > days).sort((a, b) => a.minDays - b.minDays)[0] ?? null
  /** 支持贈送的廣告直接展示可調抵扣；gift_only 不足額仍阻斷，其餘由推廣金自動補差 */
  const giftEnabled = paymentRule !== 'promo_only'
  const giftFullCover = paymentRule === 'gift_only'
  const maxGiftUsable = Math.min(giftDaysBalance, days)
  const effectiveGift = giftEnabled ? Math.min(giftDaysUsed, maxGiftUsable) : 0
  const giftInsufficient = giftFullCover && days > 0 && giftDaysBalance < days
  const balanceInsufficient = quote != null && balance != null && quote.payable > balance

  const baseRequest = useMemo<PopularGbTradeRequest | null>(() => {
    if (!selectedPricing?.id || !store?.groupCode || !store.storeCode || !selectedSkin || days === 0) return null
    return {
      /** 人氣商家的 algoId 即定價配置ID（biz_ad_pricing_hot.id） */
      algoId: selectedPricing.id,
      pricingId: selectedPricing.id,
      groupCode: store.groupCode,
      storeCode: store.storeCode,
      bdEmpId: store.bdList?.[0]?.bdEmpId,
      giftDays: effectiveGift > 0 ? effectiveGift : undefined,
      cells: selectedDates.map(bizDate => ({ bizDate, skinName: selectedSkin.name })),
    }
  }, [days, effectiveGift, selectedDates, selectedPricing?.id, selectedSkin, store])

  /** 報價：v2 優先（服務端權威金額 + 指紋），失敗或未就緒時回落 legacy 只讀試算 */
  const captureRequest = billing.captureRequest
  useEffect(() => {
    clientRequestIdRef.current = null
    setQuote(null)
    setQuoteError(false)
    if (!baseRequest) {
      setQuoteLoading(false)
      return
    }
    let settled = false
    let disposed = false
    const controller = new AbortController()
    setQuoteLoading(true)
    const runLegacy = () => fetchGbHotQuote(baseRequest, controller.signal)
      .then((result) => {
        if (disposed || settled) return
        settled = true
        setQuoteLoading(false)
        setQuote({
          source: 'legacy',
          original: Number(result.originalAmount) || 0,
          discounted: Number(result.discountedAmount) || 0,
          gift: Number(result.giftAmount) || 0,
          payable: Number(result.actualAmount) || 0,
          billing: null,
        })
      })
      .catch(() => {
        if (settled || controller.signal.aborted) return
        settled = true
        setQuoteLoading(false)
        setQuote(null)
        setQuoteError(true)
      })
    if (billing.status !== 'ready') {
      void runLegacy()
      return () => { disposed = true; controller.abort(); setQuoteLoading(false) }
    }
    let active: ReturnType<typeof captureRequest>
    try {
      active = captureRequest()
    } catch {
      void runLegacy()
      return () => { disposed = true; controller.abort(); setQuoteLoading(false) }
    }
    quoteGbHotOrder({
      ...baseRequest,
      brand: backendBrand,
      territoryCode: active.territoryCode,
      expectedCurrencyCode: active.expectedCurrencyCode,
      expectedContextVersion: active.expectedContextVersion,
    }, active.signal)
      .then((result) => {
        if (disposed || !active.isCurrent()) return
        settled = true
        setQuoteLoading(false)
        setQuote({
          source: 'v2',
          original: Number(result.originalAmount) || 0,
          discounted: Number(result.discountedAmount) || 0,
          gift: Number(result.giftAmount) || 0,
          payable: Number(result.actualAmount) || 0,
          billing: result,
        })
      })
      .catch(() => { if (!disposed && active.isCurrent() && !settled) void runLegacy() })
      .finally(() => active.release())
    return () => { disposed = true; controller.abort(); active.release() }
  }, [backendBrand, baseRequest, billing.status, captureRequest])

  const original = quote?.original ?? 0
  const discounted = quote?.discounted ?? 0
  const giftAmount = quote?.gift ?? 0
  const payable = quote?.payable ?? 0
  /** 2026-12-28 暂时停用「赠送天数现金价值」口径：商家侧统一按 1 天赠送额度抵 1 天购买天数。
   *  保留下方 AdGiftDaysCard 的 cashValue 传参，传 0 时组件内部短路不渲染 MOP/天 与封顶说明；
   *  后端 AdSalesHotServiceImpl 已同步屏蔽 cashValue 分支，团购频道与外卖频道口径一致，恢复时把此行换回读 inventory/selectedPricing 即可。*/
  const giftCashValue: number = 0
  const canSubmit = days > 0 && !quoteLoading && !!quote && !quoteError && !balanceInsufficient && !giftInsufficient

  const applyPlan = (id: number) => {
    setSelectedPlanId(id)
    setSelectedDates([])
    setGiftDaysUsed(0)
    setDetailOpen(false)
    setSheetOpen(false)
    setSelectorOpen(false)
    setPendingPlanId(null)
  }

  const handleSelectPlan = (id: number) => {
    if (id === selectedPlanId) {
      setSelectorOpen(false)
      return
    }
    if (selectedDates.length > 0) {
      setPendingPlanId(id)
      setSelectorOpen(false)
      return
    }
    applyPlan(id)
  }

  const handleModeChange = (next: DisplayMode) => {
    if (next === mode) return
    setMode(next)
    const first = pricingSkins.find((skin) => skin.displayMode === next)
    if (first) setSelectedSkinKey(first.templateKey)
    setSelectedDates([])
    setGiftDaysUsed(0)
    setDetailOpen(false)
    setSheetOpen(false)
  }

  const toggleDate = (date: string) => {
    const cell = dateCells.find(item => item.bizDate === date)
    if (!cell?.available) return
    setSelectedDates(current => current.includes(date)
      ? current.filter(item => item !== date)
      : [...current, date].sort())
  }

  const handleBatchRange = (from: string, to: string, excludedDates: string[] = []) => {
    const added: string[] = []
    for (let date = dayjs(from); !date.isAfter(dayjs(to), 'day'); date = date.add(1, 'day')) {
      const key = date.format('YYYY-MM-DD')
      const cell = dateCells.find(item => item.bizDate === key)
      if (!cell?.available || restDays.includes(date.day()) || excludedDates.includes(key) || selectedDateSet.has(key)) continue
      added.push(key)
    }
    if (!added.length) {
      showToast(t('merchantApp.purchaseNoDatesToAdd'), 'fail')
      return
    }
    setSelectedDates(current => [...new Set([...current, ...added])].sort())
    setBatchOpen(false)
    showToast(t('merchantApp.popularDatesAdded', { count: added.length }), 'success')
  }

  const openSettlement = () => {
    if (!canSubmit) return
    if (!clientRequestIdRef.current) clientRequestIdRef.current = newClientRequestId()
    setSheetOpen(true)
  }

  const submitOrder = async () => {
    if (submittingRef.current || !baseRequest || !quote || quoteError || balanceInsufficient || giftInsufficient) return
    submittingRef.current = true
    setSubmitting(true)
    try {
      const order = quote.billing
        ? await placeGbHotOrderV2({
            ...baseRequest,
            brand: backendBrand,
            territoryCode: quote.billing.territoryCode,
            expectedCurrencyCode: quote.billing.currencyCode,
            expectedContextVersion: quote.billing.contextVersion ?? billing.contextVersion ?? '',
            clientRequestId: clientRequestIdRef.current ?? newClientRequestId(),
            quotedPricingFingerprint: quote.billing.quotedPricingFingerprint,
            expectedAmount: quote.billing.actualAmount.toFixed(2),
          })
        : await placeGbHotOrder({ ...baseRequest, expectedAmount: quote.payable })
      clientRequestIdRef.current = null
      setSheetOpen(false)
      showMerchantPurchaseSuccess(nav, {
        order,
        returnTo: { key: 'buy', algoType: AlgorithmType.POPULAR_MERCHANT_KA, algoId, algoName, channel, pricingId: selectedPricing?.id },
        storeName: store?.storeName,
        planName: selectedPlan?.name || algoName,
        identifier: adIdSuffix(selectedPricing ?? {}),
        catalogScope: adCatalog?.scope,
      })
      setSelectedDates([])
      setGiftDaysUsed(0)
      setGiftDaysBalance(current => Math.max(0, current - effectiveGift))
      void loadInventory()
      void loadAccount()
    } catch (error) {
      message.error(error instanceof Error ? error.message : t('merchantApp.purchaseOrderFailed'))
      setSheetOpen(false)
      void loadInventory()
    } finally {
      submittingRef.current = false
      setSubmitting(false)
    }
  }

  const previewAppearance = selectedSkin?.displayMode === 'small' ? {
    borderColor: selectedSkin.borderColor ?? SMALL_SKIN_TEMPLATES.find((item) => item.key === selectedSkin.templateKey)?.borderColor,
    backgroundImage: SMALL_SKIN_TEMPLATES.find((item) => item.key === selectedSkin.templateKey)?.gradientCss,
  } : undefined
  const selectedTier = selectedSkin ? MOBILE_TIER_META[selectedSkin.tier] : null
  const cancelFeeTiers = selectedPricing?.cancelFeeTiers ?? null
  const refundEnabled = inventory?.refundEnabled ?? selectedPricing?.refundEnabled

  if (!store) {
    return <div className="ap-body">
      <div className="ap-empty">
        <div className="ap-empty-icon" aria-hidden="true">🏪</div>
        <div className="ap-empty-title">{t('merchantApp.purchaseStoreMissing')}</div>
        <div className="ap-empty-sub">{t('merchantApp.purchaseStoreLoginNotice')}</div>
      </div>
    </div>
  }

  return <Fragment>
    <div className="ap-body">
      {pricingLoading ? <div className="ap-empty-tip"><Spin /></div> : pricingError ? <div className="ap-empty">
        <div className="ap-empty-icon" aria-hidden="true">⚠️</div>
        <div className="ap-empty-title">{t('merchantApp.popularPricingLoadFailed')}</div>
        <div className="ap-empty-sub">{t('appAdOrders.loadFailedHint')}</div>
        <button type="button" className="ap-retry" onClick={() => void loadPricings()}>{t('appAdOrders.reload')}</button>
      </div> : planOptions.length === 0 ? <div className="ap-empty">
        <div className="ap-empty-icon" aria-hidden="true">🏷️</div>
        <div className="ap-empty-title">{t('merchantApp.popularGbNoPlan')}</div>
        <div className="ap-empty-sub">{t('merchantApp.popularNoPlanDesc')}</div>
      </div> : <>
        <MerchantPricingSwitcher
          options={planOptions}
          selectedId={selectedPlanId}
          onSelect={handleSelectPlan}
          onDefaultSelect={applyPlan}
          onOpenAll={() => setSelectorOpen(true)}
          memoryKey={`merchant:popular-gb-pricing:${backendBrand}:${store.storeCode}`}
          preview={{
            channel: displayChannel,
            algoType: AlgorithmType.POPULAR_MERCHANT_KA,
            brand: backendBrand,
            businessChannel: adBusinessChannel({ channel }),
          }}
        />

        <section className="ap-traffic-section ap-ad-purchase-section ap-popular-gb-skin-section" aria-label={t('merchantApp.popularSkinSectionAria')}>
          <div className="ap-popular-gb-section-head">
            <div>
              <div className="ap-popular-gb-section-title">{t('merchantApp.popularSkinSectionTitle')}</div>
              <div className="ap-popular-gb-section-subtitle">{t('merchantApp.popularSkinSectionDesc')}</div>
            </div>
            <span className="ap-popular-gb-count">{t('merchantApp.popularSkinsAvailable', { count: visibleSkins.length })}</span>
          </div>

          <div className="ap-popular-gb-mode-grid" role="tablist" aria-label={t('merchantApp.popularModeAria')}>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'small'}
              className={`ap-popular-gb-mode-card${mode === 'small' ? ' is-active' : ''}`}
              onClick={() => handleModeChange('small')}
            >
              <span className="ap-popular-gb-mode-icon"><AppstoreOutlined /></span>
              <span className="ap-popular-gb-mode-copy">
                <b>{t('merchantApp.popularModeSmall')}</b>
                <small>{t('merchantApp.popularModeSkins', { count: pricingSkins.filter((skin) => skin.displayMode === 'small').length })}</small>
              </span>
              {mode === 'small' && <span className="ap-popular-gb-mode-check" aria-hidden="true">✓</span>}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'large'}
              className={`ap-popular-gb-mode-card${mode === 'large' ? ' is-active' : ''}`}
              onClick={() => handleModeChange('large')}
            >
              <span className="ap-popular-gb-mode-icon"><PictureOutlined /></span>
              <span className="ap-popular-gb-mode-copy">
                <b>{t('merchantApp.popularModeLarge')}</b>
                <small>{t('merchantApp.popularModeSkins', { count: pricingSkins.filter((skin) => skin.displayMode === 'large').length })}</small>
              </span>
              {mode === 'large' && <span className="ap-popular-gb-mode-check" aria-hidden="true">✓</span>}
            </button>
          </div>

          <div ref={skinTabRef} className="ap-pricing-switcher-scroll ap-popular-gb-tabs" role="tablist" aria-label={t('merchantApp.popularSkinTabsAria')}>
            {visibleSkins.map((skin) => {
              const active = selectedSkin?.templateKey === skin.templateKey
              return <button
                key={skin.templateKey}
                type="button"
                role="tab"
                aria-selected={active}
                className={`ap-pricing-switcher-chip ap-popular-gb-tab${active ? ' is-active' : ''}`}
                onClick={() => {
                  setSelectedSkinKey(skin.templateKey)
                  setSelectedDates([])
                  setGiftDaysUsed(0)
                  setDetailOpen(false)
                  setSheetOpen(false)
                }}
              >
                {skin.name}
              </button>
            })}
          </div>

          {selectedSkin && <div className="ap-card ap-popular-gb-preview" aria-label={t('merchantApp.popularPreviewAria')}>
            <div className="ap-popular-gb-preview-head">
              <div>
                <div className="ap-popular-gb-preview-title">{t('merchantApp.popularPreviewTitle')}</div>
              </div>
              <button type="button" className="ap-ts-text-button ap-popular-gb-expand" onClick={() => setPreviewOpen(true)}>{t('merchantApp.popularPreviewExpand')}</button>
            </div>
            <div className={`ap-popular-gb-preview-stage${mode === 'large' ? ' is-large' : ''}`}>
              <SkinTemplatePreview skin={selectedSkin} merchantName={store.storeName} appearance={previewAppearance} />
            </div>
            <div className="ap-popular-gb-meta">
              {selectedTier && <span className="ap-popular-gb-tier" data-tier={selectedSkin.tier}>
                <span aria-hidden="true" style={{ fontSize: 9 }}>{selectedTier.icon}</span>{t(selectedTier.labelKey)}
              </span>}
              <span className="ap-popular-gb-sales">{inventoryLoading ? t('merchantApp.popularSalesLoading') : t('merchantApp.popularSoldCount', { count: selectedSkin.sold ?? 0 })}</span>
              <span className="ap-popular-gb-price">{t('merchantApp.popularPriceDaily', { price: formatAdNumber(selectedSkin.price, 0) })}</span>
            </div>
          </div>}
        </section>

        <section className="ap-traffic-section ap-ad-purchase-section" aria-label={t('merchantApp.purchaseChooseDates')}>
          <div className="ap-ad-purchase-section-head ap-popular-gb-date-head">
            <div>
              <div className="ap-traffic-section-title">{t('merchantApp.purchaseChooseDates')}</div>
              <div className="ap-traffic-section-desc">{t('merchantApp.popularCurrentSkin', { name: selectedSkin?.name ?? '--' })}</div>
            </div>
            <div className="ap-ad-purchase-section-actions">
              <button type="button" className="ap-ts-text-button" onClick={() => setBatchOpen(true)}>{t('merchantApp.purchaseBatch')}</button>
            </div>
          </div>

          {discountTiers.length > 0 && <div className="ap-revive-discount">
            <div className="ap-revive-discount-list">
              {discountTiers.map((tier) => <span
                key={tier.minDays}
                className={matchedTier?.minDays === tier.minDays ? 'is-active' : ''}
              >
                {t('merchantApp.popularDiscountTier', { days: tier.minDays, discount: tier.discount / 10 })}
              </span>)}
            </div>
          </div>}

          {inventoryLoading ? <div className="ap-empty-tip"><Spin size="small" /> {t('merchantApp.popularInventoryLoading')}</div> : inventoryError ? <div className="ap-empty">
            <div className="ap-empty-title">{t('merchantApp.popularInventoryLoadFailed')}</div>
            <div className="ap-empty-sub">{t('appAdOrders.loadFailedHint')}</div>
            <button type="button" className="ap-retry" onClick={() => void loadInventory()}>{t('appAdOrders.reload')}</button>
          </div> : <MerchantMonthCalendar
            variant="date"
            presaleDays={presaleDays}
            cells={[]}
            dateCells={dateCells}
            selectedDates={selectedDates}
            availableLabel=""
            onToggleDate={toggleDate}
            onPresaleClick={() => showToast(t('merchantApp.popularPresaleNotOpen'))}
          />}
        </section>

        <div className={`ap-revive-bottom-bar${balanceInsufficient || giftInsufficient ? ' has-warn' : ''}`}>
          <div className="ap-gsb-bottom-main">
            <div className="ap-gsb-bottom-price">
              <div className="ap-gsb-bottom-summary-amount">{days > 0 && quote ? formatAdAmount(payable) : '--'}</div>
              {balanceInsufficient || giftInsufficient ? (
                <div className="ap-revive-bottom-warn">
                  {balanceInsufficient ? t('adSales.balanceInsufficient') : t('merchantApp.popularGiftInsufficient')}
                </div>
              ) : quoteLoading && days > 0 ? (
                <div className="ap-gsb-bottom-summary-meta">{t('merchantApp.popularQuoting')}</div>
              ) : quoteError && days > 0 ? (
                <div className="ap-revive-bottom-warn">{t('merchantApp.popularQuoteFailed')}</div>
              ) : days > 0 ? (
                <div className="ap-gsb-bottom-price-line">
                  <span>{t('merchantApp.purchaseOriginalAmount')} <s>{formatAdAmount(original)}</s></span>
                  <span>{t('merchantApp.popularDiscountedAmount')} <b>{formatAdAmount(discounted)}</b></span>
                </div>
              ) : <div className="ap-gsb-bottom-summary-meta">{t('merchantApp.popularReselectSkinAndDate')}</div>}
            </div>
            <button type="button" className="ap-ad-detail-button" disabled={days === 0} onClick={() => setDetailOpen(true)}>{t('merchantApp.popularDetail')}</button>
          </div>
          <button
            type="button"
            className="ap-adcard-btn is-primary"
            disabled={!canSubmit || submitting}
            onClick={openSettlement}
          >
            {purchaseText.confirmOrder}
          </button>
        </div>
      </>}
    </div>

    <MerchantBottomSheet open={previewOpen} title={t('merchantApp.popularPreviewSheetTitle')} onClose={() => setPreviewOpen(false)}>
      {selectedSkin && <SkinTemplatePreview skin={selectedSkin} merchantName={store.storeName} appearance={previewAppearance} />}
      <div className="ap-sheet-rule-line" style={{ marginTop: 8 }}>{t('merchantApp.popularPreviewNote')}</div>
    </MerchantBottomSheet>

    <MerchantBottomSheet open={selectorOpen} title={t('merchantApp.purchaseChoosePlan')} onClose={() => setSelectorOpen(false)}>
      <input className="ap-revive-search" value={planKeyword} onChange={event => setPlanKeyword(event.target.value)} placeholder={t('merchantApp.purchaseSearchPlan')} />
      <div className="ap-revive-options">
        {visiblePlans.map(plan => <button
          key={plan.id}
          type="button"
          className={`ap-revive-option${plan.id === selectedPlanId ? ' is-active' : ''}`}
          aria-pressed={plan.id === selectedPlanId}
          onClick={() => handleSelectPlan(plan.id)}
        >
          <MerchantAdChoice
            name={plan.name}
            idSuffix={plan.pricingNo?.slice(-4) ?? '--'}
            businessChannel={adBusinessChannel({ channel })}
            selected={plan.id === selectedPlanId}
          />
        </button>)}
        {visiblePlans.length === 0 && <div className="ap-empty-tip">{t('merchantApp.purchaseNoMatchingPlan')}</div>}
      </div>
    </MerchantBottomSheet>

    <MerchantBottomSheet
      open={pendingPlanId != null}
      title={t('merchantApp.purchaseSwitchPlanTitle')}
      onClose={() => setPendingPlanId(null)}
      footer={<div className="ap-sheet-actions">
        <button type="button" className="ap-adcard-btn" onClick={() => setPendingPlanId(null)}>{t('common.cancel')}</button>
        <button type="button" className="ap-adcard-btn is-primary" onClick={() => pendingPlanId != null && applyPlan(pendingPlanId)}>{t('merchantApp.purchaseConfirmSwitch')}</button>
      </div>}
    >
      <div className="ap-revive-confirm-text">{t('merchantApp.purchaseSwitchClearsDates')}</div>
    </MerchantBottomSheet>

    {batchOpen && <MerchantDateRangeSheet
      mode="paged"
      minDate={dayjs().format('YYYY-MM-DD')}
      maxDate={dayjs().add(presaleDays - 1, 'day').format('YYYY-MM-DD')}
      allowExcludedDates
      excludedWeekdays={restDays}
      title={t('merchantApp.purchaseBatchTitle')}
      confirmText={t('merchantApp.purchaseAddCalendar')}
      extra={<ExcludedWeekdayPicker variant="mobile" value={restDays} onChange={setRestDays} />}
      onClose={() => setBatchOpen(false)}
      onConfirm={handleBatchRange}
    />}

    <MerchantBottomSheet
      open={detailOpen}
      title="選購明細"
      onClose={() => setDetailOpen(false)}
      footer={<div className="ap-sheet-actions">
        <button type="button" className="ap-adcard-btn" disabled={days === 0} onClick={() => { setSelectedDates([]); setGiftDaysUsed(0) }}>{t('merchantApp.purchaseClear')}</button>
        <button type="button" className="ap-adcard-btn is-primary" disabled={!canSubmit}
          onClick={() => { setDetailOpen(false); openSettlement() }}>{purchaseText.confirmOrder}</button>
      </div>}
    >
      {selectedSkin && days > 0 ? <div className="ap-gsb-summary-list">
        <div className="ap-gsb-summary-card">
          <div className="ap-gsb-summary-head"><b>{selectedSkin.name}</b><span>{t('merchantApp.purchaseDays', { count: days })}</span></div>
          <MerchantPurchaseDates dates={selectedDates} formatDate={date => dayjs(date).format(t('merchantApp.purchaseMonthDayFormat'))} onRemove={toggleDate} />
          <div className="ap-gsb-summary-total">
            <span>{matchedTier ? t('merchantApp.purchaseDiscountValue', { discount: matchedTier.discount / 10 }) : t('merchantApp.popularNoDiscount')}</span>
            <b>{quote ? formatAdAmount(discounted) : '--'}</b>
          </div>
        </div>
      </div> : <div className="ap-empty-tip">{t('adSales.noSelectedDate')}</div>}
    </MerchantBottomSheet>

    <MerchantBottomSheet
      open={sheetOpen}
      title={purchaseText.confirmOrder}
      className="ap-gsb-order-sheet"
      onClose={() => !submitting && setSheetOpen(false)}
      closeDisabled={submitting}
      footer={<button type="button" className="ap-buy-submit" disabled={!canSubmit || submitting} onClick={submitOrder}>
        {submitting ? purchaseText.submitting : purchaseText.confirmPurchase}
      </button>}
    >
      <div className="ap-buy-sheet-row"><span>{t('merchantApp.purchaseAdName')}</span><b>{selectedPlan?.name ?? '--'}</b></div>
      <div className="ap-buy-sheet-row"><span>{t('merchantApp.purchaseBizChannel')}</span><b>{adBusinessChannel({ channel })}</b></div>
      <div className="ap-buy-sheet-row"><span>{t('merchantApp.purchaseStore')}</span><b>{store.storeName}</b></div>
      <div className="ap-buy-sheet-row"><span>{t('merchantApp.popularSkinField')}</span><b>{selectedSkin?.name ?? '--'}</b></div>
      <div className="ap-buy-sheet-row"><span>{t('merchantApp.popularPurchaseCount')}</span><b>{t('merchantApp.purchaseDays', { count: days })}</b></div>
      <div className="ap-sheet-section">
        <div className="ap-sheet-section-title">{t('merchantApp.purchaseDate')}</div>
        <MerchantPurchaseDates dates={selectedDates} formatDate={date => dayjs(date).format(t('merchantApp.purchaseMonthDayFormat'))} />
      </div>
      {giftEnabled && <div className="ap-sheet-section">
        <AdGiftDaysCard
          available={giftDaysBalance}
          value={effectiveGift}
          max={maxGiftUsable}
          onChange={setGiftDaysUsed}
          cashValue={giftCashValue}
        />
      </div>}
      <div className="ap-sheet-section">
        {quoteLoading && <div className="ap-revive-gift-auto">{t('merchantApp.popularQuoting')}</div>}
        {quoteError && <div className="ap-revive-bottom-warn">
          {t('merchantApp.popularQuoteFailed')}
          <button type="button" className="ap-ts-text-button" onClick={() => void loadInventory()}>{t('appAdOrders.reload')}</button>
        </div>}
        <div className="ap-buy-sheet-row"><span>{t('merchantApp.purchaseOriginalAmount')}</span><b>{formatAdAmount(original)}</b></div>
        {matchedTier ? (
          <AdOrderDiscountRow
            label={t('merchantApp.discountLabel')}
            discount={matchedTier.discount / 10}
            amount={Math.max(0, original - discounted)}
          />
        ) : nextTier ? (
          <AdOrderDiscountRow
            label={t('merchantApp.discountLabel')}
            amount={0}
            guide={t('merchantApp.discountNextTierGuide', {
              days: nextTier.minDays - days,
              discount: formatAdNumber(nextTier.discount / 10, 0),
            })}
          />
        ) : (
          <div className="ap-buy-sheet-row">
            <span>{t('merchantApp.discountLabel')}</span>
            <b className="ap-sheet-empty-value">{t('merchantApp.emptyValue')}</b>
          </div>
        )}
        {giftAmount > 0 && <div className="ap-buy-sheet-row"><span>{t('merchantApp.purchaseGiftDeduction')}</span><b>- {formatAdAmount(giftAmount)}</b></div>}
        <div className="ap-buy-sheet-row"><span>{t('merchantApp.purchasePayableAmount')}</span><b className="ap-sheet-total">{formatAdAmount(payable)}</b></div>
      </div>
      <AdPromotionBalanceNote amount={balance == null ? '--' : formatAdAmount(balance)} />
      <AdRefundNotice variant="mobile" refundEnabled={refundEnabled} cancelFeeTiers={cancelFeeTiers} rulesAvailable />
    </MerchantBottomSheet>

    {toastNode}
  </Fragment>
}
