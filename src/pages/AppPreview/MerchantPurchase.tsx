/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */

/**
 * 商家端 · 無敵星星真實購買閉環（對齊後台 AdSales › DateTimeGrid 全鏈路）
 *
 * 完整業務對齊：
 * - 可售口徑：掛載 setAdSalesListContext({ salesChannel }) + useAdDisplay 卡片級停售攔截；
 * - 方案真源：按啟用中的定價記錄（pricingId）選方案，按頻道（外賣 2/3、團購 4）、
 *   團購對象（門店/商品）及 isPricingBlockedForStore 屏蔽名單過濾；
 * - 庫存與四態：調 fetchAdInventory(algoId, storeCode?, groupCode, channel, pricingId)，
 *   支持 available / soldOut / upcoming / unavailable，當天已過餐段開始時間自動置不可售；
 * - 雙層折上折：先分商圈餐段/全天5段折扣（slotDiscounts），再按總時段數梯度折上折（discountTiers），
 *   常駐梯度折扣橫幅並實時提示湊單進度；
 * - 60 秒加購鎖：確認下單前調 lockAdCells 鎖定庫存並倒計時，取消/到期調 unlockAdCells 釋放；
 * - 真實下單：調 placeAdStarOrder（門店模式帶 storeCode；團購商品模式禁傳 storeCode、帶 items 子行）。
 *
 * ⚠️ 例外登记（对 .qoder/rules/frontend-ui-design-spec.md §B.3「提交类必须 Modal.confirm」）：
 *   原因：本页在真机上按 APP 惯例用「底部确认 sheet」呈现二次确认，居中 Modal 在手机
 *         上遮罩高、按钮偏小、单手够不到；确认内容与执行顺序（校验 → 锁格 → 确认 → 调 API）不变，
 *         不新增色值。
 *   风险：仅 /app-preview 原型页的确认交互形态与桌面端不同，后台业务页不受影响。
 *   补偿：范围限定 MerchantBottomSheet；正式立项时随设计稿统一为移动端确认组件。
 *   负责人：产品/前端（本原型发起人）。到期：随 APP 正式立项、原型下线即移除。
 */
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Spin, message } from 'antd'
import { useTranslation } from 'react-i18next'
import dayjs from 'dayjs'
import {
  fetchAdInventory,
  fetchAdPricingList,
  lockAdCells,
  placeAdStarOrder,
  setAdSalesListContext,
  unlockAdCells,
  type AdInventoryCell,
  type AdPricingStar,
  type AdStarOrderRequest,
} from '@/api/adPromotion'
import { fetchStores, type StoreItem } from '@/api/store'
import { fetchFinAccountBalance } from '@/api/finance'
import { searchWaterfallCatalog, type WaterfallCatalogItem } from '@/api/waterfallCatalog'
import { getSystemRuleValue } from '@/hooks/useSystemRules'
import { AlgorithmType, RecommendChannel } from '@mftb/contracts/recommendConstants'
import { StarTarget } from '@mftb/contracts/starAlgorithm'
import {
  getPresaleOpenTime,
  UI_TO_BACKEND_BRAND,
} from '../_shared/ad-promotion/gridConstants'
import { DEFAULT_LOCK_SECONDS } from '../_shared/ad-promotion/dayPickerConstants'
import AdPromotionBalanceLabel from '../_shared/ad-promotion/AdPromotionBalanceLabel'
import AdPromotionBalanceNote from '../_shared/ad-promotion/AdPromotionBalanceNote'
import AdOrderDiscountRow from '../_shared/ad-promotion/AdOrderDiscountRow'
import { formatAdAmount, formatAdNumber } from '../_shared/ad-promotion/adCurrency'
import {
  BRAND_OPTIONS,
  MEAL_SLOT_NAME,
  MEAL_SLOT_ORDER,
  mealSlotLabel,
  regionName,
  type MobileBrand,
} from './constants'
import { cellKey, useMerchant, type ChosenCell } from './merchantContext'
import { MerchantAdChoice, MerchantAdResult } from './AdExampleBanner'
import MerchantAdRecommendations from './MerchantAdRecommendations'
import MerchantBottomSheet from './MerchantBottomSheet'
import MerchantMonthCalendar, { type MerchantMonthCalendarDateCell } from './MerchantMonthCalendar'
import MerchantDiscountBadge, { MerchantDiscountDate } from './MerchantDiscount'
import MerchantPricingSwitcher, { type MerchantPricingOption } from './MerchantPricingSwitcher'
import { readCurrentStore } from './MerchantStorePicker'
import { PREVIEW_STORES, PREVIEW_STORE, PREVIEW_INVENTORY, PREVIEW_STAR_PRICINGS, PREVIEW_BALANCE } from './merchantPreviewFixtures'
import type { MerchantPreviewSpec } from './merchantPreview'
import { useAdDisplay } from './adDisplay'
import { adBusinessChannel, adBusinessChannelCode, adIdSuffix } from './adCatalog'
import { useMerchantPurchaseText } from './useMerchantPurchaseText'
import { useAppToast } from './useAppToast'
import { channelClosedMessage, closedStoreChannelLabel, readableRequestError } from './merchantPurchaseGuards'
import AdRefundNotice from '../_shared/ad-promotion/AdRefundNotice'
import {
  buildStarOrderRequest,
  calcStarQuote,
  effectiveStarCellStatus,
  filterEligibleStarPricings,
  formatStarDiscountLabel,
  getSlotDiscountFactor,
  parseSlotDiscountMap,
  parseSlotDiscountMetaMap,
  resolveStarDiscountTiers,
  starPricingName,
} from './starPurchaseRules'
import {
  merchantPurchaseResultType,
  showMerchantPurchaseSuccess,
  type MerchantPurchaseResult,
  type MerchantScreen,
  type MobileNavApi,
} from './nav'

type Nav = MobileNavApi<MerchantScreen>
const WEEK = ['日', '一', '二', '三', '四', '五', '六']
const MAX_STAR_PRODUCTS = 10

function formatMop(value: number): string {
  return value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

function groupChosenCellsByDateRegion(cells: ChosenCell[]) {
  const map = new Map<string, { bizDate: string; region: number; cells: ChosenCell[] }>()
  cells.forEach((cell) => {
    const key = `${cell.bizDate}|${cell.region}`
    const group = map.get(key) ?? { bizDate: cell.bizDate, region: cell.region, cells: [] }
    group.cells.push(cell)
    map.set(key, group)
  })
  return [...map.values()].sort((a, b) => a.bizDate.localeCompare(b.bizDate) || a.region - b.region)
}

/* ───────────────────────── 選門店（兼容保留） ───────────────────────── */
export function StoreStep({ nav, preview }: { nav: Nav; channel?: number; preview?: MerchantPreviewSpec }) {
  const { brand, setBrand, setStore } = useMerchant()
  const pv = preview ?? null
  const pvState = preview?.state
  const [stores, setStores] = useState<StoreItem[]>([])
  const [loading, setLoading] = useState(false)
  const [keyword, setKeyword] = useState('')

  const activeBrand: MobileBrand = brand || BRAND_OPTIONS[0].value

  useEffect(() => {
    // 交付预览：不触网，按 state 铺设「有门店 / 该品牌无门店」态
    if (pv) {
      setStores(pvState === 'empty' || pvState === 'error' || pvState === 'notAllowed' ? [] : PREVIEW_STORES)
      setLoading(pvState === 'loading')
      return
    }
    let alive = true
    setLoading(true)
    const backendBrand = UI_TO_BACKEND_BRAND[activeBrand]
    fetchStores({ page: 1, size: 500 })
      .then((res) => {
        if (!alive) return
        const list = (res.records ?? []).filter((s) => !s.brand || s.brand.split(',').some((b) => b.trim() === backendBrand))
        setStores(list)
      })
      .catch(() => alive && setStores([]))
      .finally(() => alive && setLoading(false))
    return () => { alive = false }
  }, [activeBrand, pv, pvState])

  const shown = keyword ? stores.filter((s) => `${s.storeName}${s.groupName}`.includes(keyword)) : stores

  const handlePick = (store: StoreItem) => {
    setBrand(activeBrand)
    setStore(store)
    nav.push({ key: 'algo' })
  }

  return (
    <div className="ap-body">
      <div className="ap-section-title">選擇品牌</div>
      <div className="ap-chips">
        {BRAND_OPTIONS.map((b) => (
          <button
            key={b.value}
            type="button"
            className={`ap-chip${activeBrand === b.value ? ' is-active' : ''}`}
            onClick={() => { setBrand(b.value); setStore(null) }}
          >
            {b.label}
          </button>
        ))}
      </div>
      <div className="ap-section-title">選擇門店</div>
      <input
        className="ap-card"
        style={{ width: '100%', boxSizing: 'border-box', marginBottom: 12, fontSize: 14 }}
        placeholder="搜索門店名稱 / 集團名稱"
        value={keyword}
        onChange={(e) => setKeyword(e.target.value)}
      />
      {pvState === 'notAllowed' ? (
        <div className="ap-empty"><div className="ap-empty-icon">🔒</div><div className="ap-empty-title">暫無選店權限</div><div className="ap-empty-sub">請聯繫管理員開通權限後重試</div><button type="button" className="ap-retry">重新載入</button></div>
      ) : pvState === 'error' ? (
        <div className="ap-empty"><div className="ap-empty-icon">⚠️</div><div className="ap-empty-title">門店列表加載失敗</div><div className="ap-empty-sub">請檢查網絡或權限後重試</div><button type="button" className="ap-retry">重新載入</button></div>
      ) : loading ? (
        <div className="ap-empty-tip"><Spin /></div>
      ) : shown.length === 0 ? (
        <div className="ap-empty-tip">該品牌下暫無門店，請換個品牌</div>
      ) : (
        shown.map((s) => (
          <div key={s.storeCode} className="ap-list-item" onClick={() => handlePick(s)}>
            <div className="ap-list-item-main">
              <div className="ap-list-item-title">{s.storeName}</div>
              <div className="ap-list-item-sub">{s.groupName}</div>
              {s.address ? <div className="ap-list-item-sub">{s.address}</div> : null}
            </div>
            <span style={{ color: '#d9d9d9', fontSize: 18 }}>›</span>
          </div>
        ))
      )}
    </div>
  )
}

/* ───────────────────────── 選方案入口（定價維度對齊後台） ───────────────────────── */
export function AlgoStep({ nav }: { nav: Nav }) {
  return <CellsStep nav={nav} />
}

/* ───────────────────────── 選方案 + 選格子 + 購物車 + 鎖格下單 ───────────────────────── */
export function CellsStep({ nav, initialPricings, preview }: { nav: Nav; initialPricings?: AdPricingStar[]; preview?: MerchantPreviewSpec }) {
  const { t } = useTranslation()
  const purchaseText = useMerchantPurchaseText()
  const { showToast, toastNode } = useAppToast()
  // 交付预览：以固定门店 / 库存 / 方案直接呈现选购格子，取数 effect 早返回、不触网；正式调用不传 preview 行为不变
  const pv = preview ?? null
  const pvState = preview?.state
  const {
    brand,
    store: contextStore,
    channel,
    adTarget,
    starPricing,
    setStarPricing,
    setAlgo,
    inventory: ctxInventory,
    setInventory,
    cart,
    toggleCell,
    upsertCells,
    removeCell,
    removeProductCells,
    clearCart,
    adCatalog,
  } = useMerchant()

  // 预览直接以 fixture 库存渲染（ctxInventory 仍保留给正式路径）
  const inventory = pv ? PREVIEW_INVENTORY : ctxInventory

  // readCurrentStore() 每次調用都會 JSON.parse 返回新對象，必須以 useState 鎖定引用，否則會觸發 loadPricings 無限重跑導致永久加載態
  const [savedStore] = useState(() => readCurrentStore())
  const store = pv ? (pvState === 'noStore' ? null : PREVIEW_STORE) : (savedStore ?? contextStore)
  const storeCode = store?.storeCode
  const groupCode = store?.groupCode
  const activeBrand: MobileBrand = brand ?? 'mfood'
  const backendBrand = UI_TO_BACKEND_BRAND[activeBrand]
  const productMode = channel === 2 && adTarget === 'product'
  /** 团购到店（channel=2）无敌星星按天售卖：无餐段维度，日历多选，下单 mealSlot='fullDay'，与后台 dayMode 对齐 */
  const isGroupBuyDayMode = channel === 2
  const lockSeconds = getSystemRuleValue<number>('ad_click_cart_lock_seconds') || DEFAULT_LOCK_SECONDS

  // 卡片級銷售總開關：與後台 AdSales 同源，已停售則展示停售提示
  const display = useAdDisplay(channel, AlgorithmType.INVINCIBLE_STAR, backendBrand, !pv)
  const salesDisabled = display?.salesEnabled === false

  // 商家端取價一律走「可售」口徑：服務端按卡片級總開關過濾
  useEffect(() => {
    if (pv) return
    setAdSalesListContext({ salesChannel: channel })
    return () => setAdSalesListContext(null)
  }, [channel, pv])

  const [rawPricings, setRawPricings] = useState<AdPricingStar[]>(initialPricings ?? [])
  const [pricingLoading, setPricingLoading] = useState(() => !initialPricings)
  const [pricingError, setPricingError] = useState(false)
  const [selectedPricingId, setSelectedPricingId] = useState<number | null>(() => starPricing?.id ?? null)
  const [selectorOpen, setSelectorOpen] = useState(false)
  const [pricingKeyword, setPricingKeyword] = useState('')
  const [pendingPricingId, setPendingPricingId] = useState<number | null>(null)

  const [inventoryLoading, setInventoryLoading] = useState(false)
  const [inventoryError, setInventoryError] = useState(false)
  const [activeDate, setActiveDate] = useState<string>(pv ? PREVIEW_INVENTORY.cells[0].bizDate : '')
  const [activeRegion, setActiveRegion] = useState<number | null>(null)
  const [regionSheetOpen, setRegionSheetOpen] = useState(false)
  const [regionKeyword, setRegionKeyword] = useState('')
  const regionStripRef = useRef<HTMLDivElement>(null)
  const [balance, setBalance] = useState<number | null>(null)

  // 團購商品畫筆模式狀態
  const [catalogProducts, setCatalogProducts] = useState<WaterfallCatalogItem[]>([])
  const [catalogLoading, setCatalogLoading] = useState(false)
  const [productPickerOpen, setProductPickerOpen] = useState(false)
  const [productKeyword, setProductKeyword] = useState('')
  const [selectedProducts, setSelectedProducts] = useState<WaterfallCatalogItem[]>([])
  const [activeProductId, setActiveProductId] = useState<string | null>(null)

  // 批量選格彈層
  const [batchOpen, setBatchOpen] = useState(false)
  const [batchStartDate, setBatchStartDate] = useState('')
  const [batchEndDate, setBatchEndDate] = useState('')
  const [batchRegions, setBatchRegions] = useState<number[]>([])
  const [batchMeals, setBatchMeals] = useState<string[]>([...MEAL_SLOT_ORDER])

  // 購物車明細 & 60 秒鎖格確認下單 sheet
  const [detailOpen, setDetailOpen] = useState(false)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [locking, setLocking] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [lockExpireAt, setLockExpireAt] = useState<number | null>(null)
  const [now, setNow] = useState(() => Date.now())

  const pricingRequestRef = useRef(0)
  const inventoryRequestRef = useRef(0)
  const lockRequestRef = useRef<AdStarOrderRequest | null>(null)
  const lockExpiredRef = useRef(false)
  const submittingRef = useRef(false)

  // 加載啟用中的無敵星星定價方案
  const loadPricings = useCallback(async () => {
    if (pv) { setRawPricings(PREVIEW_STAR_PRICINGS); setPricingLoading(false); setPricingError(false); return }
    if (initialPricings) {
      setRawPricings(initialPricings)
      setPricingLoading(false)
      setPricingError(false)
      return
    }
    if (!storeCode && !groupCode) {
      setRawPricings([])
      setPricingLoading(false)
      setPricingError(false)
      return
    }
    if (!backendBrand || salesDisabled) {
      setRawPricings([])
      setPricingLoading(false)
      setPricingError(false)
      return
    }
    const requestId = ++pricingRequestRef.current
    setPricingLoading(true)
    setPricingError(false)
    try {
      const res = await fetchAdPricingList({
        page: 1,
        size: 200,
        brand: backendBrand,
        status: 1,
        ...(channel === 2
          ? {
              channel: RecommendChannel.GROUP_BUY,
              targetType: productMode ? StarTarget.PRODUCT : StarTarget.STORE,
            }
          : {}),
      })
      if (requestId !== pricingRequestRef.current) return
      setRawPricings(res?.records ?? [])
    } catch {
      if (requestId !== pricingRequestRef.current) return
      setRawPricings([])
      setPricingError(true)
    } finally {
      if (requestId === pricingRequestRef.current) setPricingLoading(false)
    }
  }, [backendBrand, channel, groupCode, initialPricings, productMode, salesDisabled, storeCode])

  useEffect(() => {
    void loadPricings()
    return () => { pricingRequestRef.current += 1 }
  }, [loadPricings])

  const eligibleLive = useMemo(
    () => filterEligibleStarPricings(rawPricings, {
      brand: backendBrand,
      channel,
      productMode,
      store: storeCode || groupCode ? { storeCode, groupCode } : null,
    }),
    [rawPricings, backendBrand, channel, productMode, storeCode, groupCode],
  )
  // 预览直接以 fixture 方案作为可选列表，绕过后端资格过滤
  const eligiblePricings = pv ? PREVIEW_STAR_PRICINGS : eligibleLive

  const selectedLive = useMemo(
    () => eligiblePricings.find((item) => item.id === selectedPricingId) ?? null,
    [eligiblePricings, selectedPricingId],
  )
  const selectedPricing = pv ? PREVIEW_STAR_PRICINGS[0] : selectedLive

  const pricingOptions = useMemo<MerchantPricingOption[]>(
    () => eligiblePricings.flatMap((pricing) => (
      pricing.id == null
        ? []
        : [{ id: pricing.id, name: starPricingName(pricing), pricingNo: pricing.pricingNo }]
    )),
    [eligiblePricings],
  )

  const pricingMemoryKey = `merchant:star-pricing:${backendBrand}:${channel}:${productMode ? 'product' : 'store'}:${store?.id ?? store?.storeCode ?? 'unknown'}`

  // 同步當前方案到 Context（兼容 CartStep / SuccessStep 讀取 algo & starPricing）
  useEffect(() => {
    setStarPricing(selectedPricing)
    if (selectedPricing) {
      setAlgo({
        id: selectedPricing.algoId,
        algoCode: '',
        algoName: starPricingName(selectedPricing),
        algoType: AlgorithmType.INVINCIBLE_STAR,
        brand: selectedPricing.brand ?? backendBrand,
        channel: selectedPricing.channel,
      })
    }
  }, [backendBrand, selectedPricing, setAlgo, setStarPricing])

  // 加載推廣金餘額
  const loadBalance = useCallback(async () => {
    if (pv) { setBalance(PREVIEW_BALANCE); return }
    if (!store?.groupCode || !backendBrand) {
      setBalance(null)
      return
    }
    try {
      const bal = await fetchFinAccountBalance(store.groupCode, backendBrand)
      setBalance(bal ? Number(bal.virtualBalance) : null)
    } catch {
      setBalance(null)
    }
  }, [backendBrand, store?.groupCode])

  useEffect(() => { void loadBalance() }, [loadBalance])

  // 團購商品模式：加載本集團下可售團購商品
  const loadCatalogProducts = useCallback(async () => {
    if (!productMode || !store?.groupCode || !backendBrand) {
      setCatalogProducts([])
      return
    }
    setCatalogLoading(true)
    try {
      const res = await searchWaterfallCatalog({
        contentType: 'product',
        brand: backendBrand,
        groupCode: store.groupCode,
        channel: 'groupBuy',
        page: 1,
        size: 100,
      })
      const enabled = (res?.records ?? []).filter((item) => item.enabled !== false)
      setCatalogProducts(enabled)
      if (enabled.length > 0) {
        setSelectedProducts((prev) => (prev.length > 0 ? prev : [enabled[0]]))
        setActiveProductId((prev) => prev ?? enabled[0].id)
      }
    } catch {
      setCatalogProducts([])
    } finally {
      setCatalogLoading(false)
    }
  }, [backendBrand, productMode, store?.groupCode])

  useEffect(() => {
    if (!productMode) {
      setSelectedProducts([])
      setActiveProductId(null)
      return
    }
    void loadCatalogProducts()
  }, [loadCatalogProducts, productMode])

  const activeProduct = useMemo(
    () => selectedProducts.find((item) => item.id === activeProductId) ?? null,
    [activeProductId, selectedProducts],
  )

  // 加載庫存（透傳 channel 與 pricingId，商品模式不傳 storeCode）
  const loadInventory = useCallback(async (resetDate: boolean) => {
    if (pv) return
    const requestId = ++inventoryRequestRef.current
    if (!selectedPricing?.id || !store?.groupCode || salesDisabled) {
      setInventory(null)
      setInventoryLoading(false)
      return
    }
    setInventoryLoading(true)
    setInventoryError(false)
    try {
      const inv = await fetchAdInventory(
        selectedPricing.algoId,
        productMode ? undefined : store.storeCode,
        store.groupCode,
        selectedPricing.channel,
        selectedPricing.id,
      )
      if (requestId !== inventoryRequestRef.current) return
      setInventory(inv)
      const invDates = Array.from(new Set((inv?.cells ?? []).map((c) => c.bizDate))).sort()
      setActiveDate((prev) => (resetDate || !prev || !invDates.includes(prev) ? (invDates[0] || '') : prev))
    } catch {
      if (requestId !== inventoryRequestRef.current) return
      setInventory(null)
      setInventoryError(true)
    } finally {
      if (requestId === inventoryRequestRef.current) setInventoryLoading(false)
    }
  }, [productMode, salesDisabled, selectedPricing?.algoId, selectedPricing?.channel, selectedPricing?.id, setInventory, store?.groupCode, store?.storeCode])

  useEffect(() => {
    void loadInventory(true)
    return () => { inventoryRequestRef.current += 1 }
  }, [loadInventory])

  // 日期列表
  const dates = useMemo(
    () => Array.from(new Set((inventory?.cells ?? []).map((c) => c.bizDate))).sort(),
    [inventory],
  )

  const cartByKey = useMemo(() => {
    const map = new Map<string, ChosenCell>()
    cart.forEach((c) => map.set(cellKey(c), c))
    return map
  }, [cart])

  // 所有已配置定價的商圈（規則2：僅渲染配置了定價的商圈）
  const configuredRegions = useMemo(
    () => Array.from(new Set((inventory?.cells ?? []).map((c) => c.region))).sort((a, b) => a - b),
    [inventory],
  )

  const selectedCountByRegion = useMemo(() => {
    const map = new Map<number, number>()
    cart.forEach((c) => map.set(c.region, (map.get(c.region) ?? 0) + 1))
    return map
  }, [cart])

  // 默認聚焦門店所屬商圈（若該商圈已配價），否則聚焦首個已配價商圈
  const storeRegion = store?.region
  useEffect(() => {
    if (configuredRegions.length === 0) {
      setActiveRegion(null)
      return
    }
    setActiveRegion((prev) => {
      if (prev != null && configuredRegions.includes(prev)) return prev
      if (storeRegion != null && configuredRegions.includes(storeRegion)) return storeRegion
      return configuredRegions[0]
    })
  }, [configuredRegions, storeRegion])

  // 切換商圈時將當前選中標籤自動滾動到可視區域居中
  useEffect(() => {
    const container = regionStripRef.current
    const activeChip = container?.querySelector<HTMLElement>('[aria-pressed="true"]')
    if (!container || !activeChip || typeof container.scrollTo !== 'function') return
    container.scrollTo({
      left: activeChip.offsetLeft - (container.clientWidth - activeChip.clientWidth) / 2,
      behavior: 'smooth',
    })
  }, [activeRegion, configuredRegions.length])

  // 當前日期下按商圈分組的格子
  const regionBlocks = useMemo(() => {
    if (!inventory || !activeDate) return []
    const byRegion = new Map<number, AdInventoryCell[]>()
    inventory.cells
      .filter((c) => c.bizDate === activeDate)
      .forEach((c) => {
        const arr = byRegion.get(c.region) ?? []
        arr.push(c)
        byRegion.set(c.region, arr)
      })
    return [...byRegion.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([region, cells]) => ({
        region,
        cells: MEAL_SLOT_ORDER
          .map((slot) => cells.find((c) => c.mealSlot === slot))
          .filter((item): item is AdInventoryCell => Boolean(item)),
      }))
  }, [activeDate, inventory])

  const activeRegionBlock = useMemo(
    () => regionBlocks.find((rb) => rb.region === activeRegion) ?? regionBlocks[0] ?? null,
    [activeRegion, regionBlocks],
  )

  /* ========== 团购按天售卖：当前商圈的日期格子（聚合 5 餐段为一天） ========== */
  const dayDateCells = useMemo<MerchantMonthCalendarDateCell[]>(() => {
    if (!isGroupBuyDayMode || activeRegion == null || !inventory) return []
    const byDate = new Map<string, AdInventoryCell[]>()
    inventory.cells
      .filter((c) => c.region === activeRegion)
      .forEach((c) => {
        const arr = byDate.get(c.bizDate) ?? []
        arr.push(c)
        byDate.set(c.bizDate, arr)
      })
    return [...byDate.entries()].map(([bizDate, cells]) => {
      const anyAvailable = cells.some((c) => effectiveStarCellStatus(c, new Date(now)) === 'available')
      const allSoldOut = cells.every((c) => effectiveStarCellStatus(c, new Date(now)) === 'soldOut')
      // 日单价 = 各餐段单价求和（即后台配置的商圈日单价）
      const price = cells.reduce((s, c) => s + (c.cellPrice ?? 0), 0)
      const minRemaining = Math.min(...cells.map((c) => c.remaining ?? 0))
      const statusLabel = allSoldOut ? '售罄' : minRemaining > 0 && minRemaining <= 5 ? `餘${minRemaining}` : undefined
      return { bizDate, price, available: anyAvailable, statusLabel }
    })
  }, [isGroupBuyDayMode, activeRegion, inventory, now])

  // 当前商圈已选日期（购物车中 mealSlot='fullDay' 且 region=activeRegion）
  const daySelectedDates = useMemo(
    () => cart.filter((c) => c.region === activeRegion && c.mealSlot === 'fullDay').map((c) => c.bizDate),
    [cart, activeRegion],
  )

  // 日历点选：切换当前商圈某一天的全天购买
  const handleDayToggle = (bizDate: string) => {
    if (activeRegion == null) return
    if (productMode && !activeProduct) {
      showToast('請先選擇要推廣的團購商品')
      setProductPickerOpen(true)
      return
    }
    const existing = cart.find((c) => c.bizDate === bizDate && c.region === activeRegion && c.mealSlot === 'fullDay')
    if (existing) {
      removeCell(existing)
      return
    }
    const dayCell = dayDateCells.find((d) => d.bizDate === bizDate)
    if (!dayCell || !dayCell.available) return
    toggleCell({
      bizDate,
      region: activeRegion,
      mealSlot: 'fullDay',
      cellPrice: dayCell.price,
      ...(productMode && activeProduct ? { productId: activeProduct.id, productName: activeProduct.name } : {}),
    })
  }

  const visibleRegionsInSheet = useMemo(() => {
    const kw = regionKeyword.trim().toLowerCase()
    if (!kw) return configuredRegions
    return configuredRegions.filter((r) => regionName(r).toLowerCase().includes(kw))
  }, [configuredRegions, regionKeyword])

  // 折扣配置與雙層報價
  const slotDiscountMap = useMemo(
    () => parseSlotDiscountMap(inventory?.slotDiscounts ?? selectedPricing?.slotDiscounts),
    [inventory?.slotDiscounts, selectedPricing?.slotDiscounts],
  )

  const slotDiscountMetaMap = useMemo(
    () => parseSlotDiscountMetaMap(inventory?.slotDiscounts ?? selectedPricing?.slotDiscounts),
    [inventory?.slotDiscounts, selectedPricing?.slotDiscounts],
  )

  const discountTiers = useMemo(
    () => resolveStarDiscountTiers(inventory?.discountTiers, selectedPricing?.discountTiers),
    [inventory?.discountTiers, selectedPricing?.discountTiers],
  )

  const sortedDisplayTiers = useMemo(
    () => [...discountTiers].sort((a, b) => a.minSlots - b.minSlots),
    [discountTiers],
  )

  const quote = useMemo(
    () => calcStarQuote({ cells: cart, slotDiscountMap, tiers: discountTiers, productMode }),
    [cart, discountTiers, productMode, slotDiscountMap],
  )
  const nextStarTier = quote.tier
    ? null
    : [...discountTiers].filter((tier) => tier.minSlots > cart.length).sort((a, b) => a.minSlots - b.minSlots)[0] ?? null

  const presaleDays = inventory?.presaleDays ?? selectedPricing?.presaleDays ?? 12
  const refundEnabled = selectedPricing?.refundEnabled
  const balanceInsufficient = balance != null && quote.actualTotal > balance

  const orderRequest = useMemo<AdStarOrderRequest | null>(() => {
    if (!selectedPricing?.id || !store?.groupCode || cart.length === 0) return null
    if (productMode && cart.some((c) => !c.productId)) return null
    return buildStarOrderRequest({
      pricing: selectedPricing,
      store,
      channel,
      productMode,
      cells: cart,
    })
  }, [cart, channel, productMode, selectedPricing, store])

  // 切換方案
  const applyPricing = useCallback((id: number) => {
    inventoryRequestRef.current += 1
    clearCart()
    setInventory(null)
    setActiveDate('')
    setSelectedPricingId(id)
    setSelectorOpen(false)
    setPendingPricingId(null)
  }, [clearCart, setInventory])

  const handleSelectPricing = (id: number) => {
    if (id === selectedPricingId) {
      setSelectorOpen(false)
      return
    }
    if (cart.length > 0) {
      setSelectorOpen(false)
      setPendingPricingId(id)
      return
    }
    applyPricing(id)
  }

  // 點擊單格（含待開售提示與團購商品畫筆邏輯）
  const handleCellClick = (cell: AdInventoryCell) => {
    const status = effectiveStarCellStatus(cell, new Date(now))
    if (status === 'upcoming') {
      const openTime = getPresaleOpenTime(dayjs(cell.bizDate), presaleDays)
      showToast(`${dayjs(cell.bizDate).format('M月D日')} 將於 ${openTime.format('M月D日 HH:mm')} 開售`)
      return
    }
    if (status !== 'available') return

    if (productMode) {
      if (!activeProduct) {
        showToast('請先選擇要推廣的團購商品')
        setProductPickerOpen(true)
        return
      }
      const existing = cartByKey.get(cellKey(cell))
      if (existing && existing.productId === activeProduct.id) {
        removeCell(existing)
        return
      }
      const nextCell: ChosenCell = {
        bizDate: cell.bizDate,
        region: cell.region,
        mealSlot: cell.mealSlot,
        cellPrice: cell.cellPrice,
        productId: activeProduct.id,
        productName: activeProduct.name,
      }
      if (existing) {
        upsertCells([nextCell])
        showToast(`已改派為「${activeProduct.name}」`, 'success')
        return
      }
      toggleCell(nextCell)
      return
    }

    toggleCell({
      bizDate: cell.bizDate,
      region: cell.region,
      mealSlot: cell.mealSlot,
      cellPrice: cell.cellPrice,
    })
  }

  // 批量選格
  const openBatchSheet = () => {
    if (dates.length === 0) return
    setBatchStartDate((prev) => (prev && dates.includes(prev) ? prev : dates[0]))
    setBatchEndDate((prev) => (prev && dates.includes(prev) ? prev : dates[Math.min(dates.length - 1, 2)]))
    setBatchRegions((prev) => (prev.length > 0 ? prev.filter((r) => configuredRegions.includes(r)) : configuredRegions))
    setBatchMeals((prev) => (prev.length > 0 ? prev : [...MEAL_SLOT_ORDER]))
    setBatchOpen(true)
  }

  const handleConfirmBatchAdd = () => {
    if (!inventory) return
    if (productMode && !activeProduct) {
      showToast('請先選擇要推廣的團購商品')
      return
    }
    if (!batchStartDate || !batchEndDate || batchStartDate > batchEndDate) {
      showToast('請選擇有效的日期區間')
      return
    }
    if (batchRegions.length === 0 || (!isGroupBuyDayMode && batchMeals.length === 0)) {
      showToast(isGroupBuyDayMode ? '請至少選擇一個商圈' : '請至少選擇一個商圈與時段')
      return
    }
    const nowDate = new Date()
    const additions: ChosenCell[] = []
    let skipped = 0
    if (isGroupBuyDayMode) {
      // 团购按天：按「日期×商圈」聚合 5 餐段为一个 fullDay 格，任一段可售即该天可购
      const byDateRegion = new Map<string, AdInventoryCell[]>()
      inventory.cells.forEach((cell) => {
        if (cell.bizDate < batchStartDate || cell.bizDate > batchEndDate) return
        if (!batchRegions.includes(cell.region)) return
        const key = `${cell.bizDate}|${cell.region}`
        const arr = byDateRegion.get(key) ?? []
        arr.push(cell)
        byDateRegion.set(key, arr)
      })
      byDateRegion.forEach((cells, key) => {
        const [bizDate, regionStr] = key.split('|')
        const region = Number(regionStr)
        const availableCells = cells.filter((c) => effectiveStarCellStatus(c, nowDate) === 'available')
        if (availableCells.length === 0) { skipped += 1; return }
        const dayKey = `${bizDate}|${region}|fullDay`
        if (cart.some((c) => cellKey(c) === dayKey)) return
        const price = availableCells.reduce((s, c) => s + (c.cellPrice ?? 0), 0)
        additions.push({
          bizDate, region, mealSlot: 'fullDay', cellPrice: price,
          ...(productMode && activeProduct ? { productId: activeProduct.id, productName: activeProduct.name } : {}),
        })
      })
    } else {
    inventory.cells.forEach((cell) => {
      if (cell.bizDate < batchStartDate || cell.bizDate > batchEndDate) return
      if (!batchRegions.includes(cell.region) || !batchMeals.includes(cell.mealSlot)) return
      if (effectiveStarCellStatus(cell, nowDate) !== 'available') {
        skipped += 1
        return
      }
      if (cartByKey.has(cellKey(cell))) return
      additions.push({
        bizDate: cell.bizDate,
        region: cell.region,
        mealSlot: cell.mealSlot,
        cellPrice: cell.cellPrice,
        ...(productMode && activeProduct ? { productId: activeProduct.id, productName: activeProduct.name } : {}),
      })
    })
    }
    if (additions.length === 0) {
      showToast(isGroupBuyDayMode ? '所選範圍內沒有可新增的可售日期' : '所選範圍內沒有可新增的可售時段')
      return
    }
    upsertCells(additions)
    setActiveDate(additions[0].bizDate)
    setBatchOpen(false)
    showToast(`已添加 ${additions.length} ${isGroupBuyDayMode ? '天' : '個時段'}${skipped > 0 ? `，跳過 ${skipped} 個不可選${isGroupBuyDayMode ? '日期' : '時段'}` : ''}`, 'success')
  }

  // 60 秒鎖格結算與釋放
  const closeSettlement = useCallback(async (expired = false) => {
    if (submittingRef.current) return
    setSheetOpen(false)
    const locked = lockRequestRef.current
    lockRequestRef.current = null
    if (locked) {
      try {
        await unlockAdCells(locked)
      } catch {
        // 鎖到期後後端會自動釋放
      }
    }
    setLockExpireAt(null)
    if (expired) {
      clearCart()
      showToast('鎖定已到期，請重新選擇時段')
    }
    void loadInventory(false)
  }, [clearCart, loadInventory, showToast])

  const openSettlement = async () => {
    if (!selectedPricing || !store || cart.length === 0 || locking || balanceInsufficient) return
    if (productMode && cart.some((c) => !c.productId)) {
      showToast('請為所有已選時段指定推廣商品', 'fail')
      return
    }
    if (!productMode) {
      const closed = closedStoreChannelLabel(store, adBusinessChannelCode(selectedPricing))
      if (closed) {
        showToast(channelClosedMessage(closed, '無敵星星'), 'fail')
        return
      }
    }
    if (!orderRequest) return
    setLocking(true)
    try {
      await lockAdCells(orderRequest)
      lockRequestRef.current = orderRequest
      lockExpiredRef.current = false
      setNow(Date.now())
      setLockExpireAt(Date.now() + lockSeconds * 1000)
      setDetailOpen(false)
      setSheetOpen(true)
    } catch (error) {
      showToast(readableRequestError(error, '庫存鎖定失敗，請刷新重試'), 'fail')
      void loadInventory(false)
    } finally {
      setLocking(false)
    }
  }

  const submitOrder = async () => {
    if (!orderRequest || !selectedPricing || !store || submittingRef.current || balanceInsufficient) return
    submittingRef.current = true
    setSubmitting(true)
    try {
      const order = await placeAdStarOrder(orderRequest)
      lockRequestRef.current = null
      setLockExpireAt(null)
      setSheetOpen(false)
      clearCart()
      void loadBalance()
      showMerchantPurchaseSuccess(nav, {
        order,
        returnTo: { key: 'cells' },
        storeName: productMode ? (store.groupName || store.storeName) : store.storeName,
        planName: order.adName || starPricingName(selectedPricing),
        identifier: adIdSuffix(order.pricingNo ? order : selectedPricing),
        catalogScope: adCatalog?.scope,
      })
    } catch (error) {
      showToast(readableRequestError(error, '下單失敗，請稍後重試'), 'fail')
      void loadInventory(false)
      void loadBalance()
    } finally {
      submittingRef.current = false
      setSubmitting(false)
    }
  }

  // 倒計時輪詢（僅在鎖格確認彈層打開時運行）
  useEffect(() => {
    if (!sheetOpen) return
    const timer = window.setInterval(() => setNow(Date.now()), 250)
    return () => window.clearInterval(timer)
  }, [sheetOpen])

  useEffect(() => {
    if (!sheetOpen || !lockExpireAt || now < lockExpireAt || lockExpiredRef.current) return
    lockExpiredRef.current = true
    void closeSettlement(true)
  }, [closeSettlement, lockExpireAt, now, sheetOpen])

  // 頁面卸載時釋放未提交的加購鎖
  useEffect(() => () => {
    const locked = lockRequestRef.current
    if (locked) void unlockAdCells(locked).catch(() => {})
  }, [])

  const lockRemaining = lockExpireAt ? Math.max(0, Math.ceil((lockExpireAt - now) / 1000)) : 0
  const visiblePricings = useMemo(() => {
    const kw = pricingKeyword.trim().toLowerCase()
    if (!kw) return eligiblePricings
    return eligiblePricings.filter((p) => starPricingName(p).toLowerCase().includes(kw))
  }, [eligiblePricings, pricingKeyword])

  const visibleCatalogProducts = useMemo(() => {
    const kw = productKeyword.trim().toLowerCase()
    if (!kw) return catalogProducts
    return catalogProducts.filter((p) => p.name.toLowerCase().includes(kw))
  }, [catalogProducts, productKeyword])

  const groupedCart = useMemo(() => groupChosenCellsByDateRegion(cart), [cart])

  const handleToggleProductInPool = (item: WaterfallCatalogItem) => {
    const exists = selectedProducts.some((p) => p.id === item.id)
    if (exists) {
      const next = selectedProducts.filter((p) => p.id !== item.id)
      setSelectedProducts(next)
      removeProductCells(item.id)
      if (activeProductId === item.id) setActiveProductId(next[0]?.id ?? null)
      return
    }
    if (selectedProducts.length >= MAX_STAR_PRODUCTS) {
      showToast(`單批最多選擇 ${MAX_STAR_PRODUCTS} 個商品`)
      return
    }
    setSelectedProducts((prev) => [...prev, item])
    setActiveProductId(item.id)
  }

  return (
    <Fragment>
      <div className="ap-body ap-ad-purchase ap-star-buy">
        {!store ? (
          <div className="ap-empty">
            <div className="ap-empty-icon" aria-hidden="true">🏪</div>
            <div className="ap-empty-title">未找到當前門店</div>
            <div className="ap-empty-sub">請重新登入並選擇門店後再購買廣告</div>
          </div>
        ) : salesDisabled ? (
          <div className="ap-empty">
            <div className="ap-empty-icon" aria-hidden="true">⏸️</div>
            <div className="ap-empty-title">無敵星星暫停售賣</div>
            <div className="ap-empty-sub">該廣告在當前頻道已停售，您仍可查看歷史推廣記錄</div>
            <div className="ap-empty-actions">
              <button
                type="button"
                className="ap-retry is-primary"
                onClick={() => nav.push({ key: 'orders', algoType: AlgorithmType.INVINCIBLE_STAR })}
              >
                查看推廣記錄
              </button>
            </div>
          </div>
        ) : pricingLoading ? (
          <div className="ap-empty-tip"><Spin /></div>
        ) : pricingError ? (
          <div className="ap-empty">
            <div className="ap-empty-title">廣告方案加載失敗</div>
            <div className="ap-empty-sub">請檢查網絡後重試</div>
            <button type="button" className="ap-retry" onClick={() => void loadPricings()}>重新載入</button>
          </div>
        ) : eligiblePricings.length === 0 ? (
          <div className="ap-empty">
            <div className="ap-empty-title">暫無可購買的無敵星星方案</div>
            <div className="ap-empty-sub">當前品牌與頻道可能尚未配價、已停售或該門店已被屏蔽</div>
          </div>
        ) : (
          <>
            <MerchantPricingSwitcher
              options={pricingOptions}
              selectedId={selectedPricingId}
              onSelect={handleSelectPricing}
              onDefaultSelect={applyPricing}
              onOpenAll={() => setSelectorOpen(true)}
              memoryKey={pricingMemoryKey}
              preview={{
                channel,
                algoType: AlgorithmType.INVINCIBLE_STAR,
                brand: backendBrand,
                exampleImg: selectedPricing?.exampleImg,
                businessChannel: adBusinessChannel(selectedPricing ?? { channel: channel === 2 ? RecommendChannel.GROUP_BUY : RecommendChannel.DELIVERY }),
                enabled: !pv,
              }}
            />

            {selectedPricing && (
              <>
                {/* 團購商品推廣：畫筆商品池選擇區 */}
                {productMode && (
                  <section className="ap-traffic-section ap-ad-purchase-section ap-star-product-bar" aria-label="推廣商品">
                    <div className="ap-ad-purchase-section-head">
                      <div>
                        <div className="ap-traffic-section-title">推廣商品（畫筆投放）</div>
                        <div className="ap-traffic-section-desc">先選中當前商品，再點選下方日期投放</div>
                      </div>
                      <button
                        type="button"
                        className="ap-ts-text-button"
                        onClick={() => setProductPickerOpen(true)}
                      >
                        選擇商品
                      </button>
                    </div>
                    {catalogLoading ? (
                      <div className="ap-empty-tip"><Spin size="small" /></div>
                    ) : selectedProducts.length === 0 ? (
                      <div className="ap-star-product-empty">
                        <span>暫未選擇推廣商品</span>
                        <button type="button" className="ap-ts-text-button" onClick={() => setProductPickerOpen(true)}>去選擇</button>
                      </div>
                    ) : (
                      <div className="ap-star-product-chips" role="group" aria-label="已選商品畫筆">
                        {selectedProducts.map((prod) => {
                          const isActive = prod.id === activeProductId
                          const count = cart.filter((c) => c.productId === prod.id).length
                          return (
                            <div key={prod.id} className={`ap-star-product-chip${isActive ? ' is-active' : ''}`}>
                              <button
                                type="button"
                                className="ap-star-product-chip-btn"
                                aria-pressed={isActive}
                                onClick={() => setActiveProductId(prod.id)}
                              >
                                <span className="ap-star-product-chip-name">{prod.name}</span>
                                {count > 0 && <em className="ap-star-product-chip-count">{count}天</em>}
                              </button>
                              <button
                                type="button"
                                className="ap-star-product-chip-del"
                                aria-label={`移除 ${prod.name}`}
                                onClick={() => handleToggleProductInPool(prod)}
                              >
                                ×
                              </button>
                            </div>
                          )
                        })}
                      </div>
                    )}
                  </section>
                )}

                {/* 梯度折扣條：团购按天显示「滿N天」，外卖按时段显示「滿N個時段」 */}
                {sortedDisplayTiers.length > 0 && (
                  <div className="ap-revive-discount" aria-label={isGroupBuyDayMode ? '多日梯度折扣' : '多時段梯度折扣'}>
                    <div className="ap-revive-discount-list">
                      {sortedDisplayTiers.map((tier) => (
                        <span
                          key={tier.minSlots}
                          className={quote.tier?.minSlots === tier.minSlots ? 'is-active' : ''}
                        >
                          滿{tier.minSlots}{isGroupBuyDayMode ? '天' : '個時段'}{formatStarDiscountLabel(tier.discount)}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {/* 投放安排：日期條 × 商圈 × 餐段格子 */}
                <section className="ap-traffic-section ap-ad-purchase-section" aria-label="投放安排">
                  <div className="ap-ad-purchase-section-head">
                    <div>
                      <div className="ap-traffic-section-title">投放安排</div>
                      <div className="ap-traffic-section-desc">{isGroupBuyDayMode ? '選擇投放商圈與日期（按天售賣）' : '選擇投放日期、商圈與時段'}</div>
                    </div>
                    <span className="ap-ad-purchase-section-actions">
                      <span className="ap-sec-sub">預售 {presaleDays} 天</span>
                      <button
                        type="button"
                        className="ap-ts-text-button"
                        disabled={inventoryLoading || inventoryError || dates.length === 0}
                        onClick={openBatchSheet}
                      >
                        批量選擇
                      </button>
                    </span>
                  </div>

                  {inventoryLoading ? (
                    <div className="ap-empty-tip"><Spin /></div>
                  ) : inventoryError ? (
                    <div className="ap-empty">
                      <div className="ap-empty-title">庫存加載失敗</div>
                      <div className="ap-empty-sub">可能尚未配置商圈計價，或網絡異常</div>
                      <button type="button" className="ap-retry" onClick={() => void loadInventory(false)}>重新載入</button>
                    </div>
                  ) : dates.length === 0 ? (
                    <div className="ap-empty-tip">暫無可購時段</div>
                  ) : (
                    <>
                      {!isGroupBuyDayMode && (
                      <div className="ap-date-strip ap-traffic-date-strip" role="group" aria-label="選擇投放日期">
                        {dates.map((d) => {
                          const dj = dayjs(d)
                          const isToday = dj.isSame(dayjs(), 'day')
                          return (
                            <button
                              key={d}
                              type="button"
                              className={`ap-date ap-traffic-date-chip${activeDate === d ? ' is-active' : ''}`}
                              aria-pressed={activeDate === d}
                              onClick={() => setActiveDate(d)}
                            >
                              <span className="ap-date-week">{isToday ? '今天' : `週${WEEK[dj.day()]}`}</span>
                              <span className="ap-date-day">{dj.format('D')}</span>
                              <span className="ap-traffic-date-month">{dj.format('M月')}</span>
                            </button>
                          )
                        })}
                      </div>
                      )}

                      {/* 商圈緊湊切換欄（橫滑切換 + 全部商圈搜索彈層，避免上百商圈長滑動） */}
                      {configuredRegions.length > 0 && (
                        <div className="ap-star-region-nav">
                          <div className="ap-star-region-nav-head">
                            <span className="ap-star-region-nav-label">選擇商圈</span>
                            {configuredRegions.length > 1 && (
                              <button
                                type="button"
                                className="ap-ts-text-button"
                                onClick={() => { setRegionKeyword(''); setRegionSheetOpen(true) }}
                              >
                                全部商圈（{configuredRegions.length}）›
                              </button>
                            )}
                          </div>
                          <div ref={regionStripRef} className="ap-star-region-strip" role="group" aria-label="選擇商圈">
                            {configuredRegions.map((r) => {
                              const isActive = r === activeRegionBlock?.region
                              const count = selectedCountByRegion.get(r) ?? 0
                              return (
                                <button
                                  key={r}
                                  type="button"
                                  className={`ap-star-region-chip${isActive ? ' is-active' : ''}`}
                                  aria-pressed={isActive}
                                  onClick={() => setActiveRegion(r)}
                                >
                                  <span>{regionName(r)}</span>
                                  {count > 0 && <em className="ap-star-region-chip-count">{count}</em>}
                                </button>
                              )
                            })}
                          </div>
                        </div>
                      )}

                      {isGroupBuyDayMode ? (
                        /* 团购按天：当前商圈直接渲染多选日历（无餐段） */
                        <div className="ap-star-day-calendar">
                          <MerchantMonthCalendar
                            presaleDays={presaleDays}
                            cells={[]}
                            variant="date"
                            dateCells={dayDateCells}
                            selectedDates={daySelectedDates}
                            onToggleDate={handleDayToggle}
                            onPresaleClick={(d) => {
                              const openTime = getPresaleOpenTime(dayjs(d), presaleDays)
                              showToast(`${dayjs(d).format('M月D日')} 將於 ${openTime.format('M月D日 HH:mm')} 開售`)
                            }}
                            availableLabel=""
                          />
                        </div>
                      ) : (activeRegionBlock && (() => {
                        const rb = activeRegionBlock
                        const regionFullDayFactor = getSlotDiscountFactor(slotDiscountMap, rb.region, 'fullDay', true)
                        const regionMeta = slotDiscountMetaMap[rb.region]
                        return (
                          <div key={rb.region} className="ap-region-block ap-star-region-block">
                            <div className="ap-region-title-row">
                              <span className="ap-region-title">{regionName(rb.region)}</span>
                              {regionFullDayFactor < 100 && (
                                <span className="ap-cell-discount-tag">全天5段 {formatStarDiscountLabel(regionFullDayFactor)}</span>
                              )}
                            </div>
                            <div className="ap-cell-grid">
                              {rb.cells.map((cell) => {
                                const status = effectiveStarCellStatus(cell, new Date(now))
                                const chosenItem = cartByKey.get(cellKey(cell))
                                const selected = Boolean(chosenItem)
                                const singleFactor = getSlotDiscountFactor(slotDiscountMap, cell.region, cell.mealSlot, false)
                                const discounted = singleFactor < 100
                                const limited = discounted && Boolean(regionMeta?.limitedTime)
                                const displayPrice = discounted
                                  ? Math.round((cell.cellPrice * singleFactor / 100 + Number.EPSILON) * 100) / 100
                                  : cell.cellPrice
                                const cls = status === 'available'
                                  ? (selected ? 'is-selected' : '')
                                  : status === 'soldOut'
                                    ? 'is-sold'
                                    : status === 'upcoming'
                                      ? 'is-upcoming'
                                      : 'is-unavailable'
                                return (
                                  <button
                                    key={`${cell.region}|${cell.mealSlot}`}
                                    type="button"
                                    className={`ap-cell ap-ad-purchase-cell ap-star-cell ${cls}`}
                                    aria-pressed={selected}
                                    disabled={status === 'soldOut' || status === 'unavailable'}
                                    onClick={() => handleCellClick(cell)}
                                  >
                                    <span className="ap-star-cell-head">
                                      <b className="ap-star-cell-name">{MEAL_SLOT_NAME[cell.mealSlot] || cell.mealSlot}</b>
                                      {discounted && (
                                        <MerchantDiscountBadge discount={singleFactor / 10} limited={limited} />
                                      )}
                                    </span>
                                    <span className="ap-star-cell-price">MOP {formatMop(displayPrice)}</span>
                                    <span className="ap-star-cell-meta">
                                      <span className="ap-cell-stock">
                                        {status === 'available' ? `剩 ${cell.remaining ?? 1}`
                                          : status === 'soldOut' ? '已售罄'
                                            : status === 'upcoming' ? '待開售'
                                              : '不可售'}
                                      </span>
                                      {discounted && (
                                        <del className="ap-purchase-original-price">MOP {formatMop(cell.cellPrice)}</del>
                                      )}
                                    </span>
                                    {limited && (
                                      <MerchantDiscountDate startDate={regionMeta?.startDate} endDate={regionMeta?.endDate} />
                                    )}
                                    {productMode && chosenItem?.productName && (
                                      <span className="ap-cell-product-tag" title={chosenItem.productName}>{chosenItem.productName}</span>
                                    )}
                                    {selected && <strong className="ap-traffic-tier-check" aria-hidden="true">✓</strong>}
                                  </button>
                                )
                              })}
                            </div>
                          </div>
                        )
                      }))()}
                    </>
                  )}
                </section>

                {/* 吸底結算欄（實時展示折後實付 + 餘額預警 + 明細購物車 + 鎖格確認） */}
                <div className={`ap-revive-bottom-bar${balanceInsufficient ? ' has-warn' : ''}`}>
                  <div className="ap-revive-bottom-info">
                    <div className="ap-revive-bottom-total">
                      {cart.length > 0 ? `MOP ${formatMop(quote.actualTotal)}` : '--'}
                    </div>
                    {balanceInsufficient ? (
                      <div className="ap-revive-bottom-warn">推廣金餘額不足，請先充值</div>
                    ) : (
                      <div className="ap-revive-bottom-sub">
                        {cart.length === 0
                          ? (isGroupBuyDayMode ? '請選擇投放商圈與日期' : '請選擇投放日期與時段')
                          : (isGroupBuyDayMode
                            ? `已選 ${cart.length} 天${quote.totalDiscountAmount > 0 ? ` · 已省 ${formatMop(quote.totalDiscountAmount)}` : ''}`
                            : `已選 ${cart.length} 個時段${quote.totalDiscountAmount > 0 ? ` · 已省 ${formatMop(quote.totalDiscountAmount)}` : ''}`)}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    className="ap-ad-detail-button"
                    disabled={cart.length === 0}
                    onClick={() => setDetailOpen(true)}
                  >
                    明細
                  </button>
                  <button
                    type="button"
                    className="ap-adcard-btn is-primary"
                    disabled={cart.length === 0 || inventoryLoading || inventoryError || locking || balanceInsufficient}
                    onClick={() => void openSettlement()}
                  >
                    {locking ? purchaseText.preparing : purchaseText.confirmOrder}
                  </button>
                </div>
              </>
            )}
          </>
        )}
      </div>

      {/* 全部商圈搜索彈層（支持百級商圈快速定位） */}
      <MerchantBottomSheet open={regionSheetOpen} title="選擇商圈" onClose={() => setRegionSheetOpen(false)}>
        <input
          className="ap-revive-search"
          value={regionKeyword}
          onChange={(event) => setRegionKeyword(event.target.value)}
          placeholder="搜索商圈名稱"
        />
        <div className="ap-star-region-sheet-grid">
          {visibleRegionsInSheet.map((r) => {
            const isActive = r === activeRegionBlock?.region
            const count = selectedCountByRegion.get(r) ?? 0
            return (
              <button
                key={r}
                type="button"
                className={`ap-fin-panel-option ap-star-region-sheet-item${isActive ? ' is-active' : ''}`}
                aria-pressed={isActive}
                onClick={() => { setActiveRegion(r); setRegionSheetOpen(false) }}
              >
                <span className="ap-star-region-sheet-name">{regionName(r)}</span>
                {r === storeRegion && <em className="ap-star-region-own">本店</em>}
                {count > 0 && <b className="ap-star-region-sheet-count">{count}</b>}
              </button>
            )
          })}
          {visibleRegionsInSheet.length === 0 && <div className="ap-empty-tip">沒有匹配的商圈</div>}
        </div>
      </MerchantBottomSheet>

      {/* 方案切換彈層 */}
      <MerchantBottomSheet open={selectorOpen} title="選擇推廣" onClose={() => setSelectorOpen(false)}>
        <input
          className="ap-revive-search"
          value={pricingKeyword}
          onChange={(event) => setPricingKeyword(event.target.value)}
          placeholder="搜索推廣"
        />
        <div className="ap-revive-options">
          {visiblePricings.map((pricing) => (
            <button
              key={pricing.id}
              type="button"
              className={`ap-revive-option${pricing.id === selectedPricingId ? ' is-active' : ''}`}
              aria-pressed={pricing.id === selectedPricingId}
              onClick={() => pricing.id != null && handleSelectPricing(pricing.id)}
            >
              <MerchantAdChoice
                name={starPricingName(pricing)}
                idSuffix={adIdSuffix(pricing)}
                businessChannel={adBusinessChannel(pricing)}
                selected={pricing.id === selectedPricingId}
              />
            </button>
          ))}
          {visiblePricings.length === 0 && <div className="ap-empty-tip">沒有匹配的廣告方案</div>}
        </div>
      </MerchantBottomSheet>

      {/* 更換方案二次確認 */}
      <MerchantBottomSheet
        open={pendingPricingId != null}
        title="更換推廣？"
        onClose={() => setPendingPricingId(null)}
        footer={(
          <div className="ap-sheet-actions">
            <button type="button" className="ap-adcard-btn" onClick={() => setPendingPricingId(null)}>取消</button>
            <button
              type="button"
              className="ap-adcard-btn is-primary"
              onClick={() => pendingPricingId != null && applyPricing(pendingPricingId)}
            >
              確認更換
            </button>
          </div>
        )}
      >
        <div className="ap-revive-confirm-text">更換推廣後，已選時段與結算信息將被清空。</div>
      </MerchantBottomSheet>

      {/* 團購商品選擇彈層 */}
      {productMode && (
        <MerchantBottomSheet open={productPickerOpen} title="選擇推廣商品" onClose={() => setProductPickerOpen(false)}>
          <input
            className="ap-revive-search"
            value={productKeyword}
            onChange={(event) => setProductKeyword(event.target.value)}
            placeholder="搜索商品名稱"
          />
          <div className="ap-revive-options">
            {catalogLoading ? (
              <div className="ap-empty-tip"><Spin size="small" /></div>
            ) : visibleCatalogProducts.length === 0 ? (
              <div className="ap-empty-tip">該集團暫無可推廣團購商品</div>
            ) : (
              visibleCatalogProducts.map((prod) => {
                const picked = selectedProducts.some((p) => p.id === prod.id)
                return (
                  <button
                    key={prod.id}
                    type="button"
                    className={`ap-revive-option${picked ? ' is-active' : ''}`}
                    aria-pressed={picked}
                    onClick={() => handleToggleProductInPool(prod)}
                  >
                    <div className="ap-ad-choice-content">
                      <div className="ap-revive-option-main ap-ad-choice-name">
                        <b>{prod.name}</b>
                      </div>
                      <div className="ap-ad-choice-meta">
                        {prod.price != null && <small className="ap-ad-preview-channel">MOP {formatMop(prod.price)}</small>}
                        {picked && <small className="ap-ad-choice-selected">✓ 已加入</small>}
                      </div>
                    </div>
                  </button>
                )
              })
            )}
          </div>
        </MerchantBottomSheet>
      )}

      {/* 批量選擇日期 × 商圈 × 時段彈層 */}
      <MerchantBottomSheet
        open={batchOpen}
        title="批量選擇投放時段"
        onClose={() => setBatchOpen(false)}
        footer={(
          <div className="ap-sheet-actions">
            <button type="button" className="ap-adcard-btn" onClick={() => setBatchOpen(false)}>取消</button>
            <button type="button" className="ap-adcard-btn is-primary" onClick={handleConfirmBatchAdd}>確認添加</button>
          </div>
        )}
      >
        <div className="ap-sheet-section">
          <div className="ap-sheet-section-title">日期範圍</div>
          <div className="ap-star-batch-dates">
            <select
              aria-label="開始日期"
              className="ap-star-batch-select"
              value={batchStartDate}
              onChange={(e) => setBatchStartDate(e.target.value)}
            >
              {dates.map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
            <span>至</span>
            <select
              aria-label="結束日期"
              className="ap-star-batch-select"
              value={batchEndDate}
              onChange={(e) => setBatchEndDate(e.target.value)}
            >
              {dates.map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
          </div>
        </div>
        <div className="ap-sheet-section">
          <div className="ap-sheet-section-title">選擇商圈</div>
          <div className="ap-star-batch-grid">
            {configuredRegions.map((region) => {
              const active = batchRegions.includes(region)
              return (
                <button
                  key={region}
                  type="button"
                  className={`ap-fin-panel-option${active ? ' is-active' : ''}`}
                  aria-pressed={active}
                  onClick={() => setBatchRegions((prev) => (active ? prev.filter((r) => r !== region) : [...prev, region]))}
                >
                  {regionName(region)}
                </button>
              )
            })}
          </div>
        </div>
        {!isGroupBuyDayMode && (
        <div className="ap-sheet-section">
          <div className="ap-sheet-section-title">選擇時段</div>
          <div className="ap-star-batch-grid">
            {MEAL_SLOT_ORDER.map((slot) => {
              const active = batchMeals.includes(slot)
              return (
                <button
                  key={slot}
                  type="button"
                  className={`ap-fin-panel-option${active ? ' is-active' : ''}`}
                  aria-pressed={active}
                  onClick={() => setBatchMeals((prev) => (active ? prev.filter((s) => s !== slot) : [...prev, slot]))}
                >
                  {MEAL_SLOT_NAME[slot]}
                </button>
              )
            })}
          </div>
        </div>
        )}
      </MerchantBottomSheet>

      {/* 已選明細 / 購物車彈層 */}
      <MerchantBottomSheet
        open={detailOpen}
        title="選購明細"
        onClose={() => setDetailOpen(false)}
        footer={(
          <div className="ap-sheet-actions">
            <button type="button" className="ap-adcard-btn" disabled={cart.length === 0} onClick={clearCart}>清空</button>
            <button
              type="button"
              className="ap-adcard-btn is-primary"
              disabled={cart.length === 0 || inventoryLoading || inventoryError || locking || balanceInsufficient}
              onClick={() => void openSettlement()}
            >
              {locking ? purchaseText.preparing : purchaseText.confirmOrder}
            </button>
          </div>
        )}
      >
        {cart.length > 0 ? (
          <>
            <div className="ap-sheet-section-title">{isGroupBuyDayMode ? `已選 ${cart.length} 天` : `已選 ${cart.length} 個時段`}</div>
            {quote.cellQuotes.map(({ cell, slotDiscountedPrice, fullDayCovered }) => (
              <div key={cellKey(cell)} className="ap-cart-row">
                <div className="ap-cart-meta">
                  <div className="ap-cart-line1">
                    {regionName(cell.region)}{isGroupBuyDayMode ? '' : ` · ${mealSlotLabel(cell.mealSlot)}`}
                    {fullDayCovered && !isGroupBuyDayMode && <span className="ap-cell-discount-inline">全天優惠</span>}
                  </div>
                  <div className="ap-cart-line2">
                    {cell.bizDate}
                    {productMode && cell.productName ? ` · ${cell.productName}` : ''}
                  </div>
                </div>
                <span className="ap-cart-price">
                  {slotDiscountedPrice < cell.cellPrice
                    ? <>MOP {formatMop(slotDiscountedPrice)} <del className="ap-purchase-original-price">{formatAdNumber(cell.cellPrice, 0)}</del></>
                    : formatAdAmount(cell.cellPrice)}
                </span>
                <button type="button" className="ap-cart-remove" onClick={() => removeCell(cell)} aria-label="移除">×</button>
              </div>
            ))}
            <div className="ap-sheet-section">
              <div className="ap-buy-sheet-row"><span>原價合計</span><b>MOP {formatMop(quote.originalTotal)}</b></div>
              {quote.slotDiscountAmount > 0 && (
                <div className="ap-buy-sheet-row"><span>{isGroupBuyDayMode ? '日折扣優惠' : '時段折扣優惠'}</span><b>- MOP {formatMop(quote.slotDiscountAmount)}</b></div>
              )}
              {quote.tierDiscountAmount > 0 && quote.tier && (
                <AdOrderDiscountRow
                  label={t('merchantApp.discountLabel')}
                  discount={quote.tier.discount / 10}
                  amount={quote.tierDiscountAmount}
                />
              )}
              <div className="ap-buy-sheet-row"><span>應付金額</span><b className="ap-sheet-total">MOP {formatMop(quote.actualTotal)}</b></div>
            </div>
          </>
        ) : (
          <div className="ap-empty-tip">暫無已選時段</div>
        )}
      </MerchantBottomSheet>

      {/* 確認下單底部 Sheet（帶 60 秒鎖格倒計時與雙層折扣明細） */}
      <MerchantBottomSheet
        open={sheetOpen}
        title={purchaseText.confirmOrder}
        className="ap-revive-order-sheet"
        closeDisabled={submitting}
        onClose={() => void closeSettlement(false)}
        footer={(
          <button
            type="button"
            className="ap-buy-submit"
            disabled={submitting || balanceInsufficient || cart.length === 0}
            onClick={() => void submitOrder()}
          >
            {submitting ? purchaseText.submitting : purchaseText.confirmPurchase}
          </button>
        )}
      >
        <div className="ap-revive-lock-tip">
          <div className="ap-revive-lock-head">
            <span>{isGroupBuyDayMode ? '日期已為您鎖定' : '時段已為您鎖定'}</span>
            <span className="ap-revive-lock-countdown" role="timer" aria-label="剩餘支付時間">
              <b>{lockRemaining}</b> 秒
            </span>
          </div>
          <div className="ap-revive-lock-desc">把握推廣機會，逾時未付將自動釋放給其他商家。</div>
        </div>

        <div className="ap-buy-sheet-row"><span>廣告名稱</span><b>{selectedPricing ? starPricingName(selectedPricing) : '-'}</b></div>
        <div className="ap-buy-sheet-row"><span>{t('merchantApp.purchaseBizChannel')}</span><b>{adBusinessChannel(selectedPricing ?? {})}</b></div>
        {productMode ? (
          <div className="ap-buy-sheet-row"><span>所屬集團</span><b>{store?.groupName || store?.groupCode || '-'}</b></div>
        ) : (
          <div className="ap-buy-sheet-row"><span>門店</span><b>{store?.storeName || '-'}</b></div>
        )}
        <div className="ap-buy-sheet-row"><span>{isGroupBuyDayMode ? '投放天數' : '投放時段數'}</span><b>{cart.length} {isGroupBuyDayMode ? '天' : '個時段'}</b></div>

        <div className="ap-sheet-section">
          <div className="ap-sheet-section-title">投放明細</div>
          {groupedCart.map((group) => (
            <div key={`${group.bizDate}|${group.region}`} className="ap-star-confirm-group">
              <div className="ap-star-confirm-group-head">
                <span>{group.bizDate}</span>
                <b>{regionName(group.region)}</b>
              </div>
              <div className="ap-sheet-date-chips">
                {group.cells.map((c) => (
                  <span key={cellKey(c)}>
                    {isGroupBuyDayMode
                      ? (productMode && c.productName ? c.productName : '全天')
                      : (MEAL_SLOT_NAME[c.mealSlot] || c.mealSlot)}
                    {!isGroupBuyDayMode && productMode && c.productName ? `·${c.productName}` : ''}
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>

        <div className="ap-sheet-section">
          <div className="ap-buy-sheet-row"><span>原價</span><b>MOP {formatMop(quote.originalTotal)}</b></div>
          {quote.slotDiscountAmount > 0 && (
            <div className="ap-buy-sheet-row"><span>{isGroupBuyDayMode ? '日折扣優惠' : '時段折扣優惠'}</span><b>- MOP {formatMop(quote.slotDiscountAmount)}</b></div>
          )}
          {quote.tier ? (
            <AdOrderDiscountRow
              label={t('merchantApp.discountLabel')}
              discount={quote.tier.discount / 10}
              amount={quote.tierDiscountAmount}
            />
          ) : nextStarTier ? (
            <AdOrderDiscountRow
              label={t('merchantApp.discountLabel')}
              amount={0}
              guide={t('merchantApp.discountNextTierGuide', {
                days: nextStarTier.minSlots - cart.length,
                discount: nextStarTier.discount / 10,
              })}
            />
          ) : (
            <div className="ap-buy-sheet-row">
              <span>{t('merchantApp.discountLabel')}</span>
              <b className="ap-sheet-empty-value">{t('merchantApp.emptyValue')}</b>
            </div>
          )}
          <div className="ap-buy-sheet-row"><span>應付金額</span><b className="ap-sheet-total">MOP {formatMop(quote.actualTotal)}</b></div>
        </div>
        <AdPromotionBalanceNote amount={balance == null ? '--' : `MOP ${formatMop(balance)}`} />

        <AdRefundNotice variant="mobile" refundEnabled={refundEnabled} cancelFeeTiers={selectedPricing?.cancelFeeTiers} />
        {balanceInsufficient && (
          <div className="ap-revive-warn">推廣金餘額不足，請先充值</div>
        )}
      </MerchantBottomSheet>
      {toastNode}
    </Fragment>
  )
}

/* ───────────────────────── 購物車 / 結算獨立屏（兼容直接導航） ───────────────────────── */
export function CartStep({ nav, businessChannel, preview }: { nav: Nav; businessChannel?: string; preview?: MerchantPreviewSpec }) {
  const { t } = useTranslation()
  const purchaseText = useMerchantPurchaseText()
  const { brand, store: contextStore, channel, adTarget, algo, starPricing, inventory, cart, removeCell, clearCart, adCatalog } = useMerchant()
  // 交付预览：购物车 / 方案 / 库存均由 context 种子注入，仅拦余额取数；正式调用不传 preview 行为不变
  const pv = preview ?? null
  const [savedStore] = useState(() => readCurrentStore())
  const store = savedStore ?? contextStore
  const storeGroupCode = store?.groupCode
  const productMode = channel === 2 && adTarget === 'product'
  /** 团购到店按天售卖：无餐段维度，文案统一用「天」（与 CellsStep 同口径） */
  const isGroupBuyDayMode = channel === 2
  const [balance, setBalance] = useState<number | null>(null)
  const [paying, setPaying] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)

  useEffect(() => {
    if (pv) { setBalance(PREVIEW_BALANCE); return }
    if (!storeGroupCode || !brand) return
    fetchFinAccountBalance(storeGroupCode, UI_TO_BACKEND_BRAND[brand])
      .then((bal) => setBalance(bal ? Number(bal.virtualBalance) : null))
      .catch(() => setBalance(null))
  }, [storeGroupCode, brand, pv])

  const slotDiscountMap = useMemo(
    () => parseSlotDiscountMap(inventory?.slotDiscounts ?? starPricing?.slotDiscounts),
    [inventory?.slotDiscounts, starPricing?.slotDiscounts],
  )
  const discountTiers = useMemo(
    () => resolveStarDiscountTiers(inventory?.discountTiers, starPricing?.discountTiers),
    [inventory?.discountTiers, starPricing?.discountTiers],
  )
  const quote = useMemo(
    () => calcStarQuote({ cells: cart, slotDiscountMap, tiers: discountTiers, productMode }),
    [cart, discountTiers, productMode, slotDiscountMap],
  )
  const balanceInsufficient = balance != null && quote.actualTotal > balance
  const activePricing = starPricing ?? (algo?.id ? { id: undefined, algoId: algo.id, channel: algo.channel } : null)
  const planName = starPricing ? starPricingName(starPricing) : (algo?.algoName || '無敵星星')

  const handleSubmit = () => {
    if (!store || !activePricing?.algoId) { message.error('下單信息不完整'); return }
    if (cart.length === 0) { message.warning('請先選擇至少一個時段'); return }
    if (balanceInsufficient) { message.warning('推廣金餘額不足，請先充值'); return }
    setConfirmOpen(true)
  }

  const doPlaceOrder = async () => {
    if (!store || !activePricing?.algoId) return
    setPaying(true)
    try {
      const payload = buildStarOrderRequest({
        pricing: activePricing,
        store,
        channel,
        productMode,
        cells: cart,
      })
      const order = await placeAdStarOrder(payload)
      clearCart()
      setConfirmOpen(false)
      showMerchantPurchaseSuccess(nav, {
        order,
        returnTo: { key: 'cells' },
        storeName: productMode ? (store.groupName || store.storeName) : store.storeName,
        planName: order.adName || planName,
        identifier: adIdSuffix(order.pricingNo ? order : (starPricing ?? {})),
        catalogScope: adCatalog?.scope,
      })
    } catch (err) {
      message.error(readableRequestError(err, '下單失敗'))
    } finally {
      setPaying(false)
    }
  }

  return (
    <>
      <div className="ap-body ap-ad-purchase">
        <div className="ap-traffic-section ap-ad-purchase-section">
          {!productMode && <div className="ap-kv"><span>門店</span><b>{store?.storeName}</b></div>}
          <div className="ap-kv"><span>所屬集團</span><b>{store?.groupName}</b></div>
          <div className="ap-kv"><span>{t('merchantApp.purchasePlan')}</span><b>{planName}</b></div>
          <div className="ap-kv"><span><AdPromotionBalanceLabel /></span><b>{formatAdAmount(balance)}</b></div>
        </div>
        <div className="ap-traffic-section ap-ad-purchase-section">
          <div className="ap-traffic-section-title">{isGroupBuyDayMode ? `已選日期（${cart.length}）` : `已選時段（${cart.length}）`}</div>
          {cart.map((c) => (
            <div key={cellKey(c)} className="ap-cart-row">
              <div className="ap-cart-meta">
                <div className="ap-cart-line1">{regionName(c.region)}{isGroupBuyDayMode ? '' : ` · ${mealSlotLabel(c.mealSlot)}`}</div>
                <div className="ap-cart-line2">{c.bizDate}{productMode && c.productName ? ` · ${c.productName}` : ''}</div>
              </div>
              <span className="ap-cart-price">{formatAdAmount(c.cellPrice)}</span>
              <button type="button" className="ap-cart-remove" onClick={() => removeCell(c)} aria-label="移除">×</button>
            </div>
          ))}
        </div>
      </div>
      <div className={`ap-stickybar ap-revive-bottom-bar ap-ad-checkout-bar${balanceInsufficient ? ' has-warn' : ''}`}>
        <div className="ap-revive-bottom-info">
          <div className="ap-revive-bottom-total">MOP {formatMop(quote.actualTotal)}</div>
          {balanceInsufficient ? (
            <div className="ap-revive-bottom-warn">推廣金餘額不足，請先充值</div>
          ) : (
            <div className="ap-revive-bottom-sub">
              原價 {formatMop(quote.originalTotal)}{quote.totalDiscountAmount > 0 ? ` · 已優惠 ${formatMop(quote.totalDiscountAmount)}` : ''}
            </div>
          )}
        </div>
        <button type="button" className="ap-adcard-btn is-primary" onClick={handleSubmit} disabled={paying || cart.length === 0 || balanceInsufficient}>
          {paying ? purchaseText.preparing : purchaseText.confirmOrder}
        </button>
      </div>
      <MerchantBottomSheet
        open={confirmOpen}
        title={purchaseText.confirmOrder}
        closeDisabled={paying}
        onClose={() => { if (!paying) setConfirmOpen(false) }}
      >
        <div className="confirm-info-card">
          {!productMode && <div className="confirm-info-row"><span>門店：</span><b>{store?.storeName}</b></div>}
          <div className="confirm-info-row"><span>方案：</span><b>{planName}</b></div>
          <div className="confirm-info-row"><span>{t('merchantApp.purchaseBizChannel')}：</span><b>{businessChannel ?? adBusinessChannel(starPricing ?? algo ?? {})}</b></div>
          <div className="confirm-info-row"><span>{isGroupBuyDayMode ? '天數' : '時段數'}：</span><b>{cart.length}</b></div>
          <div className="confirm-info-row"><span>原價：</span><b>MOP {formatMop(quote.originalTotal)}</b></div>
          {quote.slotDiscountAmount > 0 && (
            <div className="confirm-info-row"><span>{isGroupBuyDayMode ? '日折扣優惠' : '時段折扣優惠'}：</span><b>- MOP {formatMop(quote.slotDiscountAmount)}</b></div>
          )}
          {quote.tierDiscountAmount > 0 && quote.tier && (
            <div className="confirm-info-row">
              <span>{t('merchantApp.discountRowWithRate', { label: t('merchantApp.discountLabel'), discount: formatAdNumber(quote.tier.discount / 10, 0) })}：</span>
              <b>- MOP {formatMop(quote.tierDiscountAmount)}</b>
            </div>
          )}
          <div className="confirm-info-row"><span>{t('merchantApp.purchasePayableAmount')}：</span><b>MOP {formatMop(quote.actualTotal)}</b></div>
        </div>
        <AdRefundNotice variant="mobile" refundEnabled={starPricing?.refundEnabled} cancelFeeTiers={starPricing?.cancelFeeTiers} />
        <div className="ap-sheet-actions">
          <button type="button" className="ap-btn is-plain" disabled={paying} onClick={() => setConfirmOpen(false)}>
            返回修改
          </button>
          <button type="button" className="ap-btn" disabled={paying} onClick={doPlaceOrder}>
            {paying ? purchaseText.submitting : purchaseText.confirmPurchase}
          </button>
        </div>
      </MerchantBottomSheet>
    </>
  )
}

/* ───────────────────────── 下單成功 ───────────────────────── */
export function SuccessStep({ nav, orderNo, amount, result }: { nav: Nav; orderNo: string; amount?: number | null; result?: MerchantPurchaseResult }) {
  const { algo, clearCart, setInventory } = useMerchant()
  const completedOrderNo = result?.order.orderNo || orderNo
  const completedType = merchantPurchaseResultType(result)
  const continuePurchase = () => {
    if (completedType === AlgorithmType.INVINCIBLE_STAR) { clearCart(); setInventory(null) }
    const next: MerchantScreen = result?.returnTo.key === 'cells' && !algo?.id
      ? { key: 'algo' } : result?.returnTo ?? { key: 'algo' }
    if (nav.replaceAll) nav.replaceAll([{ key: 'home' }, next])
    else nav.replace(next)
  }
  return (
    <div className="ap-body ap-purchase-success-body">
      <MerchantAdResult
        result={result}
        orderNo={completedOrderNo}
        amount={amount}
        onView={() => nav.push({ key: 'orderDetail', orderNo: completedOrderNo })}
        onContinue={continuePurchase}
      />
      <MerchantAdRecommendations currentType={completedType} catalogScope={result?.catalogScope} nav={nav} />
    </div>
  )
}
