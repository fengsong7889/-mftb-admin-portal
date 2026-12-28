/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */

/**
 * 商家端 APP · 金字招牌购买页
 *
 * 真实链路：销售定价 → 库存/资格评估 → 服务端报价 → v2 幂等下单；旧后端缺少 v2 时回落 legacy 下单。
 */
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Spin, message } from 'antd'
import { useTranslation } from 'react-i18next'
import dayjs from 'dayjs'
import { AlgorithmType, REGION_LABEL_KEY } from '@mftb/contracts/recommendConstants'
import { useBillingCurrency } from '@/contexts/useBillingCurrency'
import { fetchFinAccountBalance } from '@/api/finance'
import { fetchGiftAvailableDays } from '@/api/gift'
import { GIFT_BUSINESS } from '../_shared/ad-promotion/adPromotionConstants'
import { usePaymentRule } from '@/hooks/usePaymentRule'
import {
  fetchAdSignboardInventory,
  fetchAdSignboardPricingList,
  placeAdSignboardOrder,
  placeAdSignboardOrderV2,
  quoteAdSignboardOrder,
  setAdSalesListContext,
  type AdAlgorithm,
  type AdBillingQuote,
  type AdPricingSignboard,
  type AdSignboardInventoryCell,
  type AdSignboardInventoryVO,
  type AdSignboardLabelPrice,
  type AdSignboardOrderRequest,
  type AdSignboardTradeRequest,
} from '@/api/adPromotion'
import AdPromotionBalanceNote from '../_shared/ad-promotion/AdPromotionBalanceNote'
import AdGiftDaysCard from '../_shared/ad-promotion/AdGiftDaysCard'
import AdOrderDiscountRow from '../_shared/ad-promotion/AdOrderDiscountRow'
import { formatAdAmount, formatAdNumber } from '../_shared/ad-promotion/adCurrency'
import { parseDayTiers, type DayTier } from '../_shared/ad-promotion/dayPickerConstants'
import { UI_TO_BACKEND_BRAND } from '../_shared/ad-promotion/gridConstants'
import {
  SIGNBOARD_LABEL_GROUP_LABELS,
  SIGNBOARD_SCENARIOS,
  signboardLabelMeta,
  signboardScenarioMeta,
  signboardTagText,
  type SignboardLabelGroup,
  type SignboardScenario,
} from '../Recommend/signboardLabels'
import { useMerchantPurchaseText } from './useMerchantPurchaseText'
import { useMerchant } from './merchantContext'
import { readCurrentStore } from './MerchantStorePicker'
import { useAppToast } from './useAppToast'
import { adBusinessChannel, adIdSuffix } from './adCatalog'
import { MerchantAdChoice } from './AdExampleBanner'
import MerchantPricingSwitcher from './MerchantPricingSwitcher'
import MerchantBottomSheet from './MerchantBottomSheet'
import AdRefundNotice from '../_shared/ad-promotion/AdRefundNotice'
import MerchantDateRangeSheet, { MerchantPurchaseDates } from './MerchantDateRangeSheet'
import ExcludedWeekdayPicker from '../_shared/ad-promotion/ExcludedWeekdayPicker'
import MerchantMonthCalendar from './MerchantMonthCalendar'
import { showMerchantPurchaseSuccess, type MobileNavApi, type MerchantScreen } from './nav'

interface SignboardOption {
  key: string
  labelType: string
  scenario: SignboardScenario | null
  price: number
  priced: boolean
  discountTiers: DayTier[]
  qualified: boolean
  conditionDesc?: string | null
  qualificationScope?: string | null
  categoryName?: string | null
  actualCount?: number | null
  discountText: string
}

interface MerchantGoldenSignboardBuyProps {
  algoType: number
  algoId: number
  algoName: string
  algorithms?: AdAlgorithm[]
  channel: number
  nav: MobileNavApi<MerchantScreen>
}

const GIFT_AD_TYPE_SIGNBOARD = 'golden_signboard'

const scenarioLabel = (scenario?: string | null) => signboardScenarioMeta(scenario)?.label ?? ''

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100
}

function optionKey(labelType: string, scenario?: string | null): string {
  return `${labelType}:${scenario ?? ''}`
}

function toOption(label: AdSignboardLabelPrice | undefined, labelType: string, scenario: SignboardScenario | null): SignboardOption {
  const price = label ? Number(label.pricePerDay) || 0 : 0
  const priced = !!label && (label.enabled === true || label.enabled === 1) && price > 0
  const discountTiers = parseDayTiers(label?.discountTiers ?? undefined)
  return {
    key: optionKey(labelType, scenario),
    labelType,
    scenario,
    price,
    priced,
    discountTiers,
    qualified: label?.qualified !== false,
    conditionDesc: label?.conditionDesc ?? null,
    qualificationScope: label?.qualificationScope ?? null,
    categoryName: label?.categoryName ?? null,
    actualCount: label?.actualCount ?? null,
    discountText: discountTiers.length > 0
      ? discountTiers.map(tier => `${tier.minDays}天${tier.discount % 10 === 0 ? tier.discount / 10 : tier.discount}折`).join(' · ')
      : '無梯度折扣',
  }
}

function matchDiscountPercent(tiers: DayTier[], days: number): number {
  let percent = 100
  for (const tier of [...tiers].sort((a, b) => a.minDays - b.minDays)) {
    if (days >= tier.minDays) percent = tier.discount
  }
  return percent <= 10 ? percent * 10 : percent
}

function parseCancelFeeTiers(json?: string | null): { maxDays: number; feePercent: number }[] {
  if (!json) return []
  try {
    const arr = JSON.parse(json)
    if (!Array.isArray(arr)) return []
    return (arr as Array<{ remainDays?: number; ratio?: number }>)
      .filter(item => item && Number(item.remainDays) >= 0 && Number(item.ratio) >= 0)
      .map(item => ({ maxDays: Number(item.remainDays), feePercent: Number(item.ratio) }))
      .sort((a, b) => a.maxDays - b.maxDays)
  } catch {
    return []
  }
}

function pricingName(pricing: AdPricingSignboard): string {
  return pricing.adName || pricing.algoName || `招牌#${pricing.id ?? '--'}`
}

function newClientRequestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  return `signboard-${Date.now()}-${Math.random().toString(36).slice(2)}`
}

export default function MerchantGoldenSignboardBuy({ algoId, algoName, channel, nav }: MerchantGoldenSignboardBuyProps) {
  const { t } = useTranslation()
  const purchaseText = useMerchantPurchaseText()
  const { brand, store: contextStore, adCatalog } = useMerchant()
  const { showToast, toastNode } = useAppToast()
  const billing = useBillingCurrency()
  const [store] = useState(() => readCurrentStore() ?? contextStore)
  const backendBrand = UI_TO_BACKEND_BRAND[brand ?? 'mfood']
  const salesChannel = channel === 4 ? 2 : 1
  const { mode } = usePaymentRule(GIFT_AD_TYPE_SIGNBOARD)

  const [pricings, setPricings] = useState<AdPricingSignboard[]>([])
  const [pricingLoading, setPricingLoading] = useState(true)
  const [pricingError, setPricingError] = useState(false)
  const [selectedPricingId, setSelectedPricingId] = useState<number | null>(null)
  const [selectorOpen, setSelectorOpen] = useState(false)
  const [pendingPricingId, setPendingPricingId] = useState<number | null>(null)
  const [planKeyword, setPlanKeyword] = useState('')

  const [inventory, setInventory] = useState<AdSignboardInventoryVO | null>(null)
  const [inventoryLoading, setInventoryLoading] = useState(false)
  const [inventoryError, setInventoryError] = useState(false)
  const inventoryRequestRef = useRef(0)

  const [selected, setSelected] = useState<Record<string, string[]>>({})
  const [activeKey, setActiveKey] = useState('')
  const [qualificationOption, setQualificationOption] = useState<SignboardOption | null>(null)
  const [hideUnqualified, setHideUnqualified] = useState(true)
  const [summaryOpen, setSummaryOpen] = useState(false)
  const [batchOpen, setBatchOpen] = useState(false)
  const [dateSyncSource, setDateSyncSource] = useState<{ key: string; dates: string[] } | null>(null)
  const [dateSyncTargets, setDateSyncTargets] = useState<string[]>([])
  const [dateSyncMode, setDateSyncMode] = useState<'replace' | 'merge'>('replace')
  const [restDays, setRestDays] = useState<number[]>([])
  const [sheetOpen, setSheetOpen] = useState(false)
  const [giftUsed, setGiftUsed] = useState(0)
  const [balance, setBalance] = useState<number | null>(null)
  const [giftDaysBalance, setGiftDaysBalance] = useState(0)
  const [quote, setQuote] = useState<AdBillingQuote | null>(null)
  const [quoteError, setQuoteError] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const clientRequestIdRef = useRef<string | null>(null)
  const submittingRef = useRef(false)

  const selectedPricing = useMemo(
    () => pricings.find(item => item.id === selectedPricingId) ?? null,
    [pricings, selectedPricingId],
  )
  const activeAlgoId = selectedPricing?.algoId ?? algoId
  const activeAlgoName = selectedPricing?.algoName || algoName
  const eligiblePricings = useMemo(
    () => pricings.filter(item => item.id != null && item.channel === channel && item.brand === backendBrand),
    [backendBrand, channel, pricings],
  )
  const pricingOptions = useMemo(() => eligiblePricings.flatMap(item => (
    item.id == null ? [] : [{ id: item.id, name: pricingName(item), pricingNo: item.pricingNo }]
  )), [eligiblePricings])
  const visiblePlans = pricingOptions.filter(plan => plan.name.toLowerCase().includes(planKeyword.trim().toLowerCase()))
  const pricingMemoryKey = `merchant:signboard-pricing:${backendBrand}:${channel}:${store?.storeCode ?? 'unknown'}`

  const options = useMemo(() => {
    const labels = (inventory?.labels ?? []).filter(label => label.enabled === true || label.enabled === 1)
    const labelTypes = [...new Set(labels.map(label => label.labelType))]
    return labelTypes.flatMap(labelType => {
      if (signboardLabelMeta(labelType)?.group === 'comparison') {
        return SIGNBOARD_SCENARIOS.map(meta => {
          const label = labels.find(item => item.labelType === labelType
            && (item.scenario || 'all_macau') === meta.apiValue)
          return toOption(label, labelType, meta.apiValue)
        })
      }
      const label = labels.find(item => item.labelType === labelType && !item.scenario)
      return label ? [toOption(label, labelType, null)] : []
    })
  }, [inventory])
  const visibleOptions = useMemo(() => options
    .filter(option => option.priced)
    .filter(option => !hideUnqualified || option.qualified), [hideUnqualified, options])
  const activeOption = visibleOptions.find(option => option.key === activeKey) ?? visibleOptions[0] ?? null
  const regionName = store?.region != null && REGION_LABEL_KEY[store.region]
    ? t(`translation:${REGION_LABEL_KEY[store.region]}`)
    : '商圈'

  useEffect(() => {
    setAdSalesListContext({ salesChannel })
    return () => setAdSalesListContext(null)
  }, [salesChannel])

  useEffect(() => {
    let alive = true
    setPricingLoading(true)
    setPricingError(false)
    fetchAdSignboardPricingList({ page: 1, size: 200, brand: backendBrand, status: 1 })
      .then(res => {
        if (!alive) return
        const rows = (res.records ?? []).filter(item => item.channel === channel && item.brand === backendBrand)
        setPricings(rows)
      })
      .catch(() => {
        if (!alive) return
        setPricings([])
        setPricingError(true)
      })
      .finally(() => {
        if (alive) setPricingLoading(false)
      })
    return () => { alive = false }
  }, [backendBrand, channel])

  useEffect(() => {
    if (eligiblePricings.length === 0) {
      setSelectedPricingId(null)
      return
    }
    if (selectedPricingId != null && eligiblePricings.some(item => item.id === selectedPricingId)) return
    const remembered = Number(window.localStorage.getItem(pricingMemoryKey))
    const next = eligiblePricings.find(item => item.id === remembered) ?? eligiblePricings[0]
    setSelectedPricingId(next.id ?? null)
  }, [eligiblePricings, pricingMemoryKey, selectedPricingId])

  useEffect(() => {
    if (selectedPricingId == null) return
    try {
      window.localStorage.setItem(pricingMemoryKey, String(selectedPricingId))
    } catch {
      // 隐私模式只影响记忆，不阻断购买。
    }
  }, [pricingMemoryKey, selectedPricingId])

  const loadInventory = useCallback(async (clearSelection: boolean) => {
    const requestId = ++inventoryRequestRef.current
    if (!selectedPricing?.id || !store?.storeCode || !store.groupCode) {
      setInventory(null)
      setInventoryError(false)
      return
    }
    setInventoryLoading(true)
    setInventoryError(false)
    try {
      const result = await fetchAdSignboardInventory(activeAlgoId, store.storeCode, store.groupCode, channel, selectedPricing.id)
      if (requestId !== inventoryRequestRef.current) return
      setInventory(result)
      if (clearSelection) {
        setDateSyncSource(null)
        setSelected({})
        setActiveKey('')
        setGiftUsed(0)
        clientRequestIdRef.current = null
      }
    } catch {
      if (requestId !== inventoryRequestRef.current) return
      setInventory(null)
      setInventoryError(true)
    } finally {
      if (requestId === inventoryRequestRef.current) setInventoryLoading(false)
    }
  }, [activeAlgoId, channel, selectedPricing?.id, store?.groupCode, store?.storeCode])

  useEffect(() => { void loadInventory(true) }, [loadInventory])

  useEffect(() => {
    if (!visibleOptions.length) {
      setActiveKey('')
      return
    }
    if (!activeKey || !visibleOptions.some(option => option.key === activeKey)) {
      const preferred = visibleOptions.find(option => option.priced && option.qualified)
        ?? visibleOptions.find(option => option.priced)
        ?? visibleOptions[0]
      setActiveKey(preferred.key)
    }
  }, [activeKey, visibleOptions])

  useEffect(() => {
    if (!store?.groupCode || store.id == null) {
      setBalance(null)
      setGiftDaysBalance(0)
      return
    }
    let alive = true
    Promise.allSettled([
      fetchFinAccountBalance(store.groupCode, backendBrand),
      // 金字招牌只在卖外卖到家：取外卖侧额度（与后端按频道推导的口径一致）
      fetchGiftAvailableDays(store.id, GIFT_AD_TYPE_SIGNBOARD, GIFT_BUSINESS.DELIVERY),
    ]).then(([balanceResult, giftResult]) => {
      if (!alive) return
      setBalance(balanceResult.status === 'fulfilled' && balanceResult.value
        ? Number(balanceResult.value.virtualBalance)
        : null)
      setGiftDaysBalance(giftResult.status === 'fulfilled' ? giftResult.value : 0)
    })
    return () => { alive = false }
  }, [backendBrand, store?.groupCode, store?.id])

  const selectedEntries = useMemo(() => options
    .filter(option => option.priced && selected[option.key]?.length)
    .map(option => {
      const dates = selected[option.key] ?? []
      const discount = matchDiscountPercent(option.discountTiers, dates.length)
      const subtotal = round2(option.price * dates.length * discount / 100)
      const nextTier = discount >= 100
        ? option.discountTiers.filter((tier) => tier.minDays > dates.length).sort((a, b) => a.minDays - b.minDays)[0] ?? null
        : null
      return { option, dates, discount, subtotal, nextTier }
    }), [options, selected])

  const totalCells = selectedEntries.reduce((sum, entry) => sum + entry.dates.length, 0)
  const selectedLabelCount = new Set(selectedEntries.map((entry) => entry.option.labelType)).size
  const selectedDayCount = new Set(selectedEntries.flatMap((entry) => entry.dates)).size
  const originalTotal = selectedEntries.reduce((sum, entry) => sum + entry.option.price * entry.dates.length, 0)
  const discountedTotal = round2(selectedEntries.reduce((sum, entry) => sum + entry.subtotal, 0))
  const giftMode = mode === 'promo_only' ? 'none' : 'manual'
  const maxGiftUsable = Math.min(giftDaysBalance, totalCells)
  const effectiveGift = giftMode === 'none' ? 0 : Math.min(giftUsed, maxGiftUsable)
  const localGiftDeduction = totalCells > 0 ? round2(discountedTotal / totalCells * effectiveGift) : 0
  const localPayable = round2(discountedTotal - localGiftDeduction)
  const displayOriginal = quote?.originalAmount ?? originalTotal
  const displayDiscounted = quote?.discountedAmount ?? discountedTotal
  const displayGift = quote?.giftAmount ?? localGiftDeduction
  const displayPayable = quote?.actualAmount ?? localPayable
  const balanceInsufficient = balance != null && displayPayable > balance
  const giftInsufficient = mode === 'gift_only' && giftDaysBalance < totalCells
  const canUseV2 = billing.status === 'ready'
  const useV2Submit = canUseV2 && !!quote && !quoteError

  const findScenarioConflict = useCallback((option: SignboardOption, date: string): SignboardOption | undefined => {
    if (!option.scenario) return undefined
    return options.find(candidate => candidate.labelType === option.labelType
      && candidate.scenario !== option.scenario
      && selected[candidate.key]?.includes(date))
  }, [options, selected])

  const baseRequest = useMemo<AdSignboardOrderRequest | null>(() => {
    if (!selectedPricing?.id || !store) return null
    const cells = selectedEntries.flatMap(entry => entry.dates.map(bizDate => ({
      bizDate,
      labelType: entry.option.labelType,
      scenario: entry.option.scenario,
    })))
    if (cells.length === 0) return null
    const bdEmpId = Number(store.bdList?.[0]?.bdEmpId)
    return {
      algoId: activeAlgoId,
      pricingId: selectedPricing.id,
      groupCode: store.groupCode,
      storeCode: store.storeCode,
      bdEmpId: Number.isFinite(bdEmpId) ? bdEmpId : null,
      channel,
      brand: backendBrand,
      giftDays: effectiveGift > 0 ? effectiveGift : undefined,
      cells,
    }
  }, [activeAlgoId, backendBrand, channel, effectiveGift, selectedEntries, selectedPricing?.id, store])

  const captureRequest = billing.captureRequest
  useEffect(() => {
    clientRequestIdRef.current = null
    setQuote(null)
    setQuoteError(false)
  }, [baseRequest])

  useEffect(() => {
    if (!baseRequest || !canUseV2) return
    let active: ReturnType<typeof captureRequest>
    try {
      active = captureRequest()
    } catch {
      setQuoteError(true)
      return
    }
    setQuoteError(false)
    quoteAdSignboardOrder({
      ...baseRequest,
      territoryCode: active.territoryCode,
      expectedCurrencyCode: active.expectedCurrencyCode,
      expectedContextVersion: active.expectedContextVersion,
      brand: backendBrand,
    }, active.signal)
      .then(result => {
        if (active.isCurrent()) setQuote(result)
      })
      .catch(() => {
        if (active.isCurrent()) {
          setQuote(null)
          setQuoteError(true)
        }
      })
      .finally(() => active.release())
    return () => active.release()
  }, [backendBrand, baseRequest, canUseV2, captureRequest])

  const applyPricing = useCallback((id: number) => {
    inventoryRequestRef.current += 1
    setSelectedPricingId(id)
    setSelectorOpen(false)
    setPendingPricingId(null)
    setDateSyncSource(null)
    setSelected({})
    setActiveKey('')
    setGiftUsed(0)
    setSheetOpen(false)
    setQuote(null)
    setQuoteError(false)
    clientRequestIdRef.current = null
  }, [])

  const handleSelectPricing = (id: number) => {
    if (id === selectedPricingId) {
      setSelectorOpen(false)
      return
    }
    if (totalCells > 0) {
      setPendingPricingId(id)
      setSelectorOpen(false)
      return
    }
    applyPricing(id)
  }

  const handleLabelTabClick = (labelOptions: SignboardOption[]) => {
    const next = labelOptions.find(option => selected[option.key])
      ?? labelOptions.find(option => option.priced && option.qualified)
      ?? labelOptions.find(option => option.priced)
      ?? labelOptions[0]
    if (next) setActiveKey(next.key)
  }

  const clearSelection = () => {
    setDateSyncSource(null)
    setSelected({})
    setGiftUsed(0)
    setQuote(null)
    setQuoteError(false)
    clientRequestIdRef.current = null
  }

  const handleOptionClick = (option: SignboardOption) => {
    if (!option.priced) {
      showToast('該場景暫未定價，暫不可購買', 'info')
      return
    }
    if (!option.qualified) {
      setQualificationOption(option)
      return
    }
    if (selected[option.key]) {
      setSelected(current => {
        const next = { ...current }
        delete next[option.key]
        return next
      })
      return
    }
    const previousKey = options.find(candidate => candidate.labelType === option.labelType && selected[candidate.key])?.key
    setSelected(current => {
      const next = { ...current }
      Object.keys(next).forEach(key => {
        if (key.startsWith(`${option.labelType}:`) && key !== option.key) delete next[key]
      })
      next[option.key] = previousKey && previousKey !== option.key
        ? (current[previousKey] ?? current[option.key] ?? [])
        : (current[option.key] ?? [])
      return next
    })
    setActiveKey(option.key)
  }

  const cellForDate = useCallback((option: SignboardOption, date: string): AdSignboardInventoryCell | undefined => {
    return (inventory?.cells ?? []).find(cell => cell.labelType === option.labelType
      && (cell.scenario ?? null) === option.scenario
      && cell.bizDate === date)
  }, [inventory?.cells])

  const toggleDate = (date: string) => {
    if (!activeOption) return
    const cell = cellForDate(activeOption, date)
    if (cell?.status === 'purchased') {
      showToast('該日期本商家已購買', 'fail')
      return
    }
    const conflict = findScenarioConflict(activeOption, date)
    if (conflict) {
      showToast('同一天同一標籤只能展示一種場景', 'fail')
      return
    }
    setSelected(current => {
      const dates = current[activeOption.key] ?? []
      const nextDates = dates.includes(date) ? dates.filter(value => value !== date) : [...dates, date].sort()
      return { ...current, [activeOption.key]: nextDates }
    })
  }

  const removeDate = (key: string, date: string) => {
    setSelected(current => ({ ...current, [key]: (current[key] ?? []).filter(value => value !== date) }))
  }

  const removeOption = (key: string) => {
    setSelected(current => {
      const next = { ...current }
      delete next[key]
      return next
    })
    if (activeKey === key) {
      const next = options.find(option => option.priced && option.qualified)
        ?? options.find(option => option.priced)
        ?? options[0]
      setActiveKey(next?.key ?? '')
    }
  }

  const dateCells = useMemo(() => {
    if (!activeOption) return []
    return (inventory?.cells ?? [])
      .filter(cell => cell.labelType === activeOption.labelType && (cell.scenario ?? null) === activeOption.scenario)
      .map(cell => {
        const conflict = findScenarioConflict(activeOption, cell.bizDate)
        return {
          bizDate: cell.bizDate,
          price: Number(cell.pricePerDay) || activeOption.price,
          available: cell.status === 'available' && !conflict,
          statusLabel: cell.status === 'purchased' ? '已購買' : conflict ? '場景衝突' : undefined,
        }
      })
  }, [activeOption, findScenarioConflict, inventory?.cells])

  const handleBatchRange = (from: string, to: string, excludedDates: string[] = []) => {
    if (!activeOption) return
    const availableDates = new Set(dateCells.filter(cell => cell.available).map(cell => cell.bizDate))
    const conflictSkipped = new Set<string>()
    const added: string[] = []
    for (let cursor = dayjs(from); !cursor.isAfter(dayjs(to), 'day'); cursor = cursor.add(1, 'day')) {
      const date = cursor.format('YYYY-MM-DD')
      if (restDays.includes(cursor.day()) || excludedDates.includes(date)) continue
      if (findScenarioConflict(activeOption, date)) {
        conflictSkipped.add(date)
        continue
      }
      if (!availableDates.has(date)) continue
      if (!(selected[activeOption.key] ?? []).includes(date)) added.push(date)
    }
    if (added.length > 0) {
      setSelected(current => ({
        ...current,
        [activeOption.key]: [...new Set([...(current[activeOption.key] ?? []), ...added])].sort(),
      }))
    }
    setBatchOpen(false)
    const skipText = conflictSkipped.size > 0 ? `，已跳過 ${conflictSkipped.size} 個場景衝突日期` : ''
    showToast(added.length > 0 ? `已添加 ${added.length} 個日期${skipText}` : '沒有可添加的日期', added.length > 0 ? 'success' : 'info')
  }

  // 單次同步不建立持續綁定；只寫入已選場景，後續仍可逐標籤獨立編輯。
  const dateSyncCandidates = options.filter(option => dateSyncSource
    && option.labelType !== dateSyncSource.key.split(':')[0]
    && Object.prototype.hasOwnProperty.call(selected, option.key)
    && option.priced && option.qualified).map(option => {
    const dates = (dateSyncSource?.dates ?? []).filter(date => !dayjs(date).isBefore(dayjs(), 'day')
      && cellForDate(option, date)?.status === 'available'
      && !(inventory?.cells ?? []).some(cell => cell.bizDate === date
        && cell.labelType === option.labelType && cell.status === 'purchased')
      && !findScenarioConflict(option, date))
    return { option, dates, skipped: (dateSyncSource?.dates.length ?? 0) - dates.length }
  })
  const syncableTargetKeys = dateSyncCandidates.filter(item => item.dates.length > 0).map(item => item.option.key)
  const selectedSyncCandidates = dateSyncCandidates.filter(item => item.dates.length > 0 && dateSyncTargets.includes(item.option.key))
  const allSyncTargetsSelected = syncableTargetKeys.length > 0 && selectedSyncCandidates.length === syncableTargetKeys.length
  const canSyncDates = !!activeOption && !!selected[activeOption.key]?.length
    && options.some(option => option.labelType !== activeOption.labelType
      && Object.prototype.hasOwnProperty.call(selected, option.key) && option.priced && option.qualified)
  const handleOpenDateSync = () => {
    if (!activeOption || !canSyncDates) return
    setDateSyncSource({ key: activeOption.key, dates: [...selected[activeOption.key]].sort() })
    setDateSyncMode('replace')
    setDateSyncTargets(options.filter(option => option.labelType !== activeOption.labelType
      && Object.prototype.hasOwnProperty.call(selected, option.key) && option.priced && option.qualified
      && selected[option.key].length === 0).map(option => option.key))
  }
  const handleApplyDateSync = () => {
    if (!dateSyncSource || !selectedSyncCandidates.length) return
    setSelected(current => {
      const next = { ...current }
      selectedSyncCandidates.forEach(({ option, dates }) => {
        if (!Object.prototype.hasOwnProperty.call(current, option.key)) return
        next[option.key] = dateSyncMode === 'merge'
          ? [...new Set([...current[option.key], ...dates])].sort() : [...dates]
      })
      return next
    })
    const skipped = selectedSyncCandidates.reduce((sum, item) => sum + item.skipped, 0)
    setDateSyncSource(null)
    showToast(`已同步至 ${selectedSyncCandidates.length} 個標籤${skipped ? `，跳過 ${skipped} 個已購或不可選的日期格子` : ''}；仍可獨立修改`, 'success')
  }

  const groupedLabels = useMemo(() => (['comparison', 'aggregate'] as SignboardLabelGroup[]).map(group => {
    const labelTypes = [...new Set(visibleOptions
      .filter(option => signboardLabelMeta(option.labelType)?.group === group)
      .map(option => option.labelType))]
    const labels = labelTypes.map(labelType => ({
      labelType,
      options: visibleOptions.filter(option => option.labelType === labelType),
    }))
    return { group, labels }
  }).filter(group => group.labels.length > 0), [visibleOptions])
  const labelCount = useMemo(() => new Set(visibleOptions.map(option => option.labelType)).size, [visibleOptions])

  const openSettlement = () => {
    if (totalCells === 0 || balanceInsufficient || giftInsufficient) return
    if (!clientRequestIdRef.current) clientRequestIdRef.current = newClientRequestId()
    setSheetOpen(true)
  }

  const submitOrder = async () => {
    if (submittingRef.current || !baseRequest || totalCells === 0 || balanceInsufficient || giftInsufficient) return
    submittingRef.current = true
    setSubmitting(true)
    try {
      const order = useV2Submit && quote
        ? await placeAdSignboardOrderV2({
            ...baseRequest,
            territoryCode: quote.territoryCode,
            expectedCurrencyCode: quote.currencyCode,
            expectedContextVersion: quote.contextVersion ?? billing.contextVersion ?? '',
            clientRequestId: clientRequestIdRef.current ?? newClientRequestId(),
            quotedPricingFingerprint: quote.quotedPricingFingerprint,
            expectedAmount: quote.actualAmount.toFixed(2),
            brand: backendBrand,
          } satisfies AdSignboardTradeRequest)
        : await placeAdSignboardOrder(baseRequest)
      clientRequestIdRef.current = null
      setSheetOpen(false)
      showMerchantPurchaseSuccess(nav, {
        order,
        returnTo: { key: 'buy', algoType: AlgorithmType.GOLDEN_SIGNBOARD, algoId: activeAlgoId, algoName: activeAlgoName, channel },
        storeName: store?.storeName,
        planName: selectedPricing ? pricingName(selectedPricing) : algoName,
        identifier: adIdSuffix(selectedPricing ?? {}),
        catalogScope: adCatalog?.scope,
      })
      setSelected({})
      setGiftUsed(0)
      void loadInventory(true)
    } catch (error) {
      const msg = error instanceof Error ? error.message : '下單失敗，請稍後重試'
      message.error(msg)
      setSheetOpen(false)
      void loadInventory(false)
    } finally {
      submittingRef.current = false
      setSubmitting(false)
    }
  }

  const cancelFeeRules = parseCancelFeeTiers(inventory?.cancelFeeTiers ?? selectedPricing?.cancelFeeTiers)
  const refundEnabled = inventory?.refundEnabled === 1 || inventory?.refundEnabled === true

  if (!store) {
    return <div className="ap-body">
      <div className="ap-empty">
        <div className="ap-empty-icon" aria-hidden="true">🏪</div>
        <div className="ap-empty-title">未找到當前門店</div>
        <div className="ap-empty-sub">請重新登入並選擇門店後再購買廣告</div>
      </div>
    </div>
  }

  return <Fragment>
    <div className="ap-body ap-gsb-buy">
      <MerchantPricingSwitcher
        options={pricingOptions}
        selectedId={selectedPricingId}
        onSelect={handleSelectPricing}
        onDefaultSelect={applyPricing}
        onOpenAll={() => setSelectorOpen(true)}
        memoryKey={pricingMemoryKey}
        preview={{
          channel: salesChannel,
          algoType: AlgorithmType.GOLDEN_SIGNBOARD,
          brand: backendBrand,
          businessChannel: adBusinessChannel({ channel }),
        }}
      />

      {pricingLoading && <div className="ap-empty-tip"><Spin /></div>}
      {pricingError && <div className="ap-empty">
        <div className="ap-empty-icon" aria-hidden="true">⚠️</div>
        <div className="ap-empty-title">定價方案加載失敗</div>
        <div className="ap-empty-sub">請檢查網絡或稍後重試</div>
      </div>}
      {!pricingLoading && !pricingError && pricingOptions.length === 0 && <div className="ap-empty">
        <div className="ap-empty-icon" aria-hidden="true">🏅</div>
        <div className="ap-empty-title">暫無可購買方案</div>
        <div className="ap-empty-sub">該門店所屬頻道尚未配置啟用中的金字招牌定價</div>
      </div>}

      {inventoryLoading && !pricingLoading && <div className="ap-empty-tip"><Spin /></div>}
      {inventoryError && !pricingLoading && !inventoryLoading && <div className="ap-empty">
        <div className="ap-empty-icon" aria-hidden="true">⚠️</div>
        <div className="ap-empty-title">庫存加載失敗</div>
        <div className="ap-empty-sub">可能定價未啟用、算法未配置或網絡權限異常</div>
        <button type="button" className="ap-retry" onClick={() => void loadInventory(true)}>重新載入</button>
      </div>}

      {!inventoryLoading && inventory && <Fragment>
        <section className="ap-traffic-section ap-ad-purchase-section" aria-label="選擇招牌標籤">
          <div className="ap-ad-purchase-section-head">
            <div>
              <div className="ap-traffic-section-title">選擇招牌標籤</div>
              <div className="ap-traffic-section-desc">可多選不同標籤；同一標籤切換場景會保留已選日期</div>
            </div>
            <span className="ap-sec-sub">{store.storeName}</span>
          </div>

          <div className="ap-gsb-filter-row">
            <span>共 {labelCount} 個標籤</span>
            <button type="button" role="switch" aria-checked={hideUnqualified}
              className={`ap-gsb-filter-toggle${hideUnqualified ? ' is-active' : ''}`}
              onClick={() => setHideUnqualified(current => !current)}>
              <span>隱藏不滿足標籤</span><i aria-hidden="true" />
            </button>
          </div>

          {groupedLabels.map(({ group, labels }) => <div className="ap-gsb-label-group" key={group}>
            <div className="ap-gsb-group-title">{SIGNBOARD_LABEL_GROUP_LABELS[group]}</div>
            <div className="ap-gsb-label-tabs" role="tablist" aria-label={SIGNBOARD_LABEL_GROUP_LABELS[group]}>
              {labels.map(({ labelType, options: labelOptions }) => {
                const meta = signboardLabelMeta(labelType)
                const selectedOption = labelOptions.find(option => selected[option.key])
                const prices = labelOptions.filter(option => option.priced).map(option => option.price)
                const minPrice = prices.length ? Math.min(...prices) : 0
                const maxPrice = prices.length ? Math.max(...prices) : 0
                const isActive = activeOption?.labelType === labelType
                return <button
                  key={labelType}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  className={`ap-gsb-label-tab${isActive ? ' is-active' : ''}${selectedOption ? ' has-selection' : ''}`}
                  onClick={() => handleLabelTabClick(labelOptions)}
                >
                  <span className="ap-gsb-label-tab-icon" aria-hidden="true">{meta?.icon ?? '🏅'}</span>
                  <span className="ap-gsb-label-tab-copy">
                    <span className="ap-gsb-label-tab-name">{meta?.label ?? labelType}</span>
                    <span className="ap-gsb-label-tab-price">{prices.length ? `MOP ${formatAdNumber(minPrice, 0)}${maxPrice !== minPrice ? `–${formatAdNumber(maxPrice, 0)}` : ''}/天` : '未定價'}</span>
                  </span>
                  {selectedOption && <span className="ap-gsb-label-tab-check" aria-hidden="true">✓</span>}
                </button>
              })}
            </div>

            {labels.map(({ labelType, options: labelOptions }) => {
              if (activeOption?.labelType !== labelType) return null
              const meta = signboardLabelMeta(labelType)
              const selectedOption = labelOptions.find(option => selected[option.key])
              const discountText = labelOptions.find(option => option.priced)?.discountText ?? '無梯度折扣'
              return <div key={labelType} className={`ap-gsb-label-group-card${selectedOption ? ' is-selected' : ''}`}>
                <div className="ap-gsb-label-group-head">
                  <span className="ap-gsb-label-group-icon" aria-hidden="true">{meta?.icon ?? '🏅'}</span>
                  <div className="ap-gsb-label-group-copy">
                    <div className="ap-gsb-label-group-title">{meta?.label ?? labelType}</div>
                    <div className="ap-gsb-label-discount">{discountText}</div>
                  </div>
                </div>
                <div className="ap-gsb-scenario-list">
                  {labelOptions.map(option => {
                    const isSelected = !!selected[option.key]
                    const isActive = activeKey === option.key
                    const scenarioMeta = signboardScenarioMeta(option.scenario)
                    return <button
                      key={option.key}
                      type="button"
                      className={`ap-gsb-scenario-row${isSelected ? ' is-selected' : ''}${isActive ? ' is-active' : ''}${!option.priced ? ' is-unpriced' : ''}${!option.qualified ? ' is-unqualified' : ''}`}
                      aria-pressed={isSelected}
                      onClick={() => handleOptionClick(option)}
                    >
                      <span className="ap-gsb-scenario-radio" aria-hidden="true">{isSelected ? '✓' : ''}</span>
                      <span className="ap-gsb-scenario-name">{scenarioMeta?.label ?? '全量數據門檻'}</span>
                      <span className="ap-gsb-scenario-price">
                        {option.priced ? <><span className="ap-gsb-scenario-currency">MOP</span><b>{formatAdNumber(option.price, 0)}</b><i>/天</i></> : '未定價'}
                      </span>
                      <span className="ap-gsb-scenario-preview">{signboardTagText({
                        labelType: option.labelType,
                        scenario: option.scenario,
                        regionName,
                        categoryName: option.categoryName,
                        qualificationScope: option.qualificationScope,
                        actualCount: option.actualCount,
                      })}</span>
                      <span className={`ap-gsb-scenario-status${option.priced && option.qualified ? ' is-ok' : ''}`}>
                        {!option.priced ? '暫不可購買' : option.qualified ? '已滿足條件' : '暫不滿足條件 ›'}
                      </span>
                    </button>
                  })}
                </div>
              </div>
            })}
          </div>)}

          {groupedLabels.length === 0 && <div className="ap-empty-tip">當前無滿足條件的標籤</div>}
        </section>

        {activeOption?.priced && <section className="ap-traffic-section ap-ad-purchase-section" aria-label="選擇投放日期">
          <div className="ap-ad-purchase-section-head">
            <div>
              <div className="ap-traffic-section-title">選擇投放日期</div>
              <div className="ap-traffic-section-desc">當前編輯：{signboardLabelMeta(activeOption.labelType)?.label}{activeOption.scenario ? ` · ${scenarioLabel(activeOption.scenario)}` : ''}</div>
            </div>
            <button type="button" className="ap-ts-text-button" onClick={() => setBatchOpen(true)}>批量選擇</button>
          </div>
          <div className="ap-gsb-date-sync-toolbar">
            <span>日期可複製到其他已選標籤</span>
            <button type="button" className="ap-ad-detail-button" disabled={!canSyncDates} onClick={handleOpenDateSync}>複製日期</button>
          </div>

          <MerchantMonthCalendar
            variant="date"
            presaleDays={inventory.presaleDays ?? selectedPricing?.presaleDays ?? 7}
            cells={[]}
            dateCells={dateCells}
            selectedDates={selected[activeOption.key] ?? []}
            onToggleDate={toggleDate}
            onPresaleClick={() => showToast('尚未到開售時間')}
          />
        </section>}

        <div className={`ap-revive-bottom-bar${balanceInsufficient || giftInsufficient ? ' has-warn' : ''}`}>
          <div className="ap-gsb-bottom-main">
            <div className="ap-gsb-bottom-price">
              <div className="ap-gsb-bottom-summary-amount">{totalCells > 0 ? formatAdAmount(displayPayable) : '--'}</div>
              {balanceInsufficient || giftInsufficient ? (
                <div className="ap-revive-bottom-warn">{balanceInsufficient ? '推廣金餘額不足，請先充值' : '贈送天數不足，無法全額抵扣'}</div>
              ) : totalCells > 0 ? (
                <div className="ap-gsb-bottom-price-line">
                  <span>原價 <s>{formatAdAmount(displayOriginal)}</s></span>
                  <span>折扣價 <b>{formatAdAmount(displayDiscounted)}</b></span>
                </div>
              ) : <div className="ap-gsb-bottom-summary-meta">請選擇標籤與投放日期</div>}
            </div>
            <button type="button" className="ap-gsb-detail-button" disabled={totalCells === 0} onClick={() => setSummaryOpen(true)}>
              明細
            </button>
          </div>
          <button type="button" className="ap-adcard-btn is-primary" disabled={totalCells === 0 || balanceInsufficient || giftInsufficient} onClick={openSettlement}>
            {purchaseText.confirmOrder}
          </button>
        </div>
      </Fragment>}
    </div>

    <MerchantBottomSheet open={selectorOpen} title="選擇推廣" onClose={() => setSelectorOpen(false)}>
      <input className="ap-revive-search" value={planKeyword} onChange={event => setPlanKeyword(event.target.value)} placeholder="搜索推廣" />
      <div className="ap-revive-options">
        {visiblePlans.map(plan => <button key={plan.id} type="button"
          className={`ap-revive-option${plan.id === selectedPricingId ? ' is-active' : ''}`}
          aria-pressed={plan.id === selectedPricingId} onClick={() => handleSelectPricing(plan.id)}>
          <MerchantAdChoice name={plan.name} idSuffix={plan.pricingNo ? adIdSuffix({ pricingNo: plan.pricingNo }) : String(plan.id)} businessChannel={adBusinessChannel({ channel })} selected={plan.id === selectedPricingId} />
        </button>)}
        {visiblePlans.length === 0 && <div className="ap-empty-tip">沒有匹配的廣告方案</div>}
      </div>
    </MerchantBottomSheet>

    <MerchantBottomSheet open={pendingPricingId != null} title="更換推廣？" onClose={() => setPendingPricingId(null)}
      footer={<div className="ap-sheet-actions">
        <button type="button" className="ap-adcard-btn" onClick={() => setPendingPricingId(null)}>取消</button>
        <button type="button" className="ap-adcard-btn is-primary" onClick={() => pendingPricingId != null && applyPricing(pendingPricingId)}>確認更換</button>
      </div>}>
      <div className="ap-revive-confirm-text">更換推廣後，已選標籤、日期與結算信息將被清空。</div>
    </MerchantBottomSheet>

    <MerchantBottomSheet open={qualificationOption != null} title="購買條件" onClose={() => setQualificationOption(null)}
      footer={<button type="button" className="ap-buy-submit" onClick={() => setQualificationOption(null)}>知道了</button>}>
      {qualificationOption && <div className="ap-gsb-qualification-detail">
        <div className="ap-gsb-qualification-title">
          {signboardLabelMeta(qualificationOption.labelType)?.icon} {signboardLabelMeta(qualificationOption.labelType)?.label}
          {qualificationOption.scenario ? ` · ${scenarioLabel(qualificationOption.scenario)}` : ''}
        </div>
        <div className="ap-gsb-condition-box">
          <span>需要滿足</span>
          <b>{qualificationOption.conditionDesc || '暫無條件說明'}</b>
        </div>
      </div>}
    </MerchantBottomSheet>

    <MerchantBottomSheet open={dateSyncSource != null} title="複製日期到其他標籤" onClose={() => setDateSyncSource(null)}
      footer={<div className="ap-sheet-actions">
        <button type="button" className="ap-adcard-btn" onClick={() => setDateSyncSource(null)}>取消</button>
        <button type="button" className="ap-adcard-btn is-primary" disabled={!selectedSyncCandidates.length} onClick={handleApplyDateSync}>確認同步</button>
      </div>}>
      {dateSyncSource && <>
        <div className="ap-gsb-sync-source">
          <b>{signboardLabelMeta(dateSyncSource.key.split(':')[0])?.label} · {scenarioLabel(dateSyncSource.key.split(':')[1]) || '全量門檻'}</b>
          <span>{dateSyncSource.dates.length} 天 · 可獨立修改</span>
          <MerchantPurchaseDates dates={dateSyncSource.dates} formatDate={date => dayjs(date).format('M月D日')} />
        </div>
        <div className="ap-gsb-sync-modes" role="group" aria-label="日期同步方式">
          <button type="button" aria-pressed={dateSyncMode === 'replace'} className={`ap-adcard-btn${dateSyncMode === 'replace' ? ' is-primary' : ''}`} onClick={() => setDateSyncMode('replace')}>替換為相同日期</button>
          <button type="button" aria-pressed={dateSyncMode === 'merge'} className={`ap-adcard-btn${dateSyncMode === 'merge' ? ' is-primary' : ''}`} onClick={() => setDateSyncMode('merge')}>合併追加</button>
        </div>
        <p className="ap-gsb-sync-note">{dateSyncMode === 'replace' ? '替換日期' : '追加去重'}；已購及不可選日期跳過。</p>
        <div className="ap-gsb-sync-select-head">
          <span>選擇接收日期的標籤</span>
          <button type="button" className="ap-ts-text-button" disabled={!syncableTargetKeys.length}
            onClick={() => setDateSyncTargets(allSyncTargetsSelected ? [] : syncableTargetKeys)}>{allSyncTargetsSelected ? '取消全選' : '全選'}</button>
        </div>
        <div className="ap-gsb-sync-targets">
          {dateSyncCandidates.map(({ option, dates }) => <label key={option.key} className="ap-gsb-sync-target">
            <input type="checkbox" checked={dates.length > 0 && dateSyncTargets.includes(option.key)} disabled={!dates.length}
              onChange={event => setDateSyncTargets(current => event.target.checked ? [...current, option.key] : current.filter(key => key !== option.key))} />
            <span><b>{signboardLabelMeta(option.labelType)?.icon} {signboardLabelMeta(option.labelType)?.label} · {scenarioLabel(option.scenario) || '全量門檻'}</b></span>
          </label>)}
        </div>
      </>}
    </MerchantBottomSheet>

    <MerchantBottomSheet open={summaryOpen} title="選購明細" onClose={() => setSummaryOpen(false)}
      footer={<div className="ap-sheet-actions">
        <button type="button" className="ap-adcard-btn" disabled={totalCells === 0} onClick={clearSelection}>一鍵清空</button>
        <button type="button" className="ap-adcard-btn is-primary" disabled={totalCells === 0 || balanceInsufficient || giftInsufficient}
          onClick={() => { setSummaryOpen(false); openSettlement() }}>{purchaseText.confirmOrder}</button>
      </div>}>
      {selectedEntries.length > 0 ? (
        <div className="ap-gsb-summary-list">
          {selectedEntries.map(({ option, dates: optionDates, discount, subtotal }) => <div className="ap-gsb-summary-card" key={option.key}>
            <div className="ap-gsb-summary-head">
              <b>{signboardLabelMeta(option.labelType)?.icon} {signboardLabelMeta(option.labelType)?.label}{option.scenario ? ` · ${scenarioLabel(option.scenario)}` : ''}</b>
              <button type="button" onClick={() => removeOption(option.key)}>移除</button>
            </div>
            <MerchantPurchaseDates dates={optionDates} formatDate={date => dayjs(date).format('M月D日')} onRemove={date => removeDate(option.key, date)} />
            <div className="ap-gsb-summary-total">
              <span>{optionDates.length} 天 · {discount / 10} 折</span>
              <b>{formatAdAmount(subtotal)}</b>
            </div>
          </div>)}
        </div>
      ) : <div className="ap-empty-tip">暫無已選標籤</div>}
    </MerchantBottomSheet>

    {batchOpen && activeOption && <MerchantDateRangeSheet
      mode="paged"
      minDate={inventory?.cells?.[0]?.bizDate ?? dayjs().format('YYYY-MM-DD')}
      maxDate={inventory?.cells?.[inventory.cells.length - 1]?.bizDate ?? dayjs().add((inventory?.presaleDays ?? 7) - 1, 'day').format('YYYY-MM-DD')}
      allowExcludedDates excludedWeekdays={restDays}
      title="批量添加投放日期"
      confirmText="添加到日曆"
      onClose={() => setBatchOpen(false)}
      onConfirm={handleBatchRange}
      extra={<ExcludedWeekdayPicker variant="mobile" value={restDays} onChange={setRestDays} />}
    />}

    <MerchantBottomSheet open={sheetOpen} title={purchaseText.confirmOrder} className="ap-gsb-order-sheet"
      onClose={() => !submitting && setSheetOpen(false)} closeDisabled={submitting}
      footer={<button type="button" className="ap-buy-submit" disabled={submitting || balanceInsufficient || giftInsufficient} onClick={submitOrder}>
        {submitting ? purchaseText.submitting : purchaseText.confirmPurchase}
      </button>}>
      <div className="ap-buy-sheet-row"><span>廣告名稱</span><b>{selectedPricing ? pricingName(selectedPricing) : '--'}</b></div>
      <div className="ap-buy-sheet-row"><span>業務頻道</span><b>{adBusinessChannel({ channel })}</b></div>
      <div className="ap-buy-sheet-row"><span>門店</span><b>{store.storeName}</b></div>
      <div className="ap-buy-sheet-row"><span>投放數量</span><b>{t('merchantApp.signboardPurchaseCount', { labels: selectedLabelCount, days: selectedDayCount })}</b></div>

      <div className="ap-gsb-order-items">
        {selectedEntries.map(({ option, dates: optionDates, discount, subtotal }) => <div className="ap-gsb-order-item" key={option.key}>
          <div className="ap-sheet-section-title">{signboardLabelMeta(option.labelType)?.icon} {signboardLabelMeta(option.labelType)?.label}{option.scenario ? ` · ${scenarioLabel(option.scenario)}` : ''}</div>
          <MerchantPurchaseDates dates={optionDates} formatDate={date => dayjs(date).format('M月D日')} />
          <div className="ap-gsb-order-item-meta"><span>{optionDates.length} 天 · {discount / 10} 折</span><b>{formatAdAmount(subtotal)}</b></div>
        </div>)}
      </div>

      {mode !== 'promo_only' && <div className="ap-sheet-section">
        <AdGiftDaysCard
          available={giftDaysBalance}
          value={effectiveGift}
          max={maxGiftUsable}
          onChange={setGiftUsed}
        />
      </div>}

      <div className="ap-sheet-section">
        <div className="ap-buy-sheet-row"><span>原價</span><b>{formatAdAmount(displayOriginal)}</b></div>
        {selectedEntries.some((entry) => entry.discount < 100 || entry.nextTier) ? (
          selectedEntries.map((entry) => {
            const label = `${signboardLabelMeta(entry.option.labelType)?.label ?? entry.option.labelType}${entry.option.scenario ? ` · ${scenarioLabel(entry.option.scenario)}` : ''}`
            if (entry.discount < 100) {
              return (
                <AdOrderDiscountRow
                  key={entry.option.key}
                  label={label}
                  discount={entry.discount / 10}
                  amount={round2(entry.option.price * entry.dates.length - entry.subtotal)}
                />
              )
            }
            if (entry.nextTier) {
              return (
                <AdOrderDiscountRow
                  key={entry.option.key}
                  label={label}
                  amount={0}
                  guide={t('merchantApp.discountNextTierGuide', {
                    days: entry.nextTier.minDays - entry.dates.length,
                    discount: entry.nextTier.discount / 10,
                  })}
                />
              )
            }
            return null
          })
        ) : (
          <div className="ap-buy-sheet-row">
            <span>{t('merchantApp.discountLabel')}</span>
            <b className="ap-sheet-empty-value">{t('merchantApp.emptyValue')}</b>
          </div>
        )}
        {displayGift > 0 && <div className="ap-buy-sheet-row"><span>贈送抵扣</span><b>- {formatAdAmount(displayGift)}</b></div>}
        <div className="ap-buy-sheet-row"><span>應付金額</span><b className="ap-sheet-total">{formatAdAmount(displayPayable)}</b></div>
      </div>
      <AdPromotionBalanceNote amount={balance === null ? '--' : formatAdAmount(balance)} />

      <AdRefundNotice variant="mobile" refundEnabled={refundEnabled}
        rules={cancelFeeRules.map(rule => ({ remainDays: rule.maxDays, ratio: rule.feePercent }))} />
      {(balanceInsufficient || giftInsufficient) && <div className="ap-revive-warn">{balanceInsufficient ? '推廣金餘額不足，請先充值' : '贈送天數不足，無法全額抵扣'}</div>}
    </MerchantBottomSheet>

    {toastNode}
  </Fragment>
}
