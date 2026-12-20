/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import dayjs from 'dayjs'
import { useTranslation } from 'react-i18next'
import {
  fetchAdTrafficPricingDetail,
  fetchAdTrafficPricingList,
  placeAdTrafficOrder,
  setAdSalesListContext,
  type AdPricingTraffic,
  type AdTrafficLadderRow,
  type AdTrafficTier,
} from '@/api/adPromotion'
import { fetchFinAccountBalance } from '@/api/finance'
import { fetchGiftAvailableDays } from '@/api/gift'
import { usePaymentRule } from '@/hooks/usePaymentRule'
import { AlgorithmType } from '@mftb/contracts/recommendConstants'
import { UI_TO_BACKEND_BRAND } from '../_shared/ad-promotion/gridConstants'
import { getMealSlotWindow, MEAL_SLOT_KEYS, MEAL_SLOT_LABELS } from '../_shared/ad-promotion/mealSlotWindows'
import {
  calcCustomAmount,
  findLadderUnitPrice,
  type TrafficPriceLadderRow,
} from '../_shared/ad-promotion/types'
import { MerchantAdChoice, MerchantAdPreview } from './AdExampleBanner'
import AppSegmentedControl from './AppSegmentedControl'
import MerchantBottomSheet from './MerchantBottomSheet'
import MerchantDiscountBadge, { MerchantDiscountDate } from './MerchantDiscount'
import { adBusinessChannel, adBusinessChannelCode, adIdSuffix, adTypeName } from './adCatalog'
import { channelClosedMessage, closedStoreChannelLabel, readableRequestError } from './merchantPurchaseGuards'
import { useMerchant } from './merchantContext'
import { readCurrentStore } from './MerchantStorePicker'
import type { MobileNavApi, MerchantScreen } from './nav'
import { useAppToast } from './useAppToast'

interface MerchantTrafficBuyProps {
  nav: MobileNavApi<MerchantScreen>
  algoType: number
  algoId: number
  algoName: string
  /** 后端推荐频道：外卖=2、团购=4 */
  channel: number
}

/** 投流赠送额度的单位是曝光次数，与赠送管理中的 traffic_ad 口径一致 */
const GIFT_AD_TYPE_TRAFFIC = 'traffic_ad'
const MAX_PROMO_START_OFFSET_DAYS = 7
const TIME_STEP_MINUTES = 30
const MIN_BOOKING_LEAD_MS = 60 * 60 * 1000

type TrafficDeliverySlot = 'business' | 'allday'
interface TrafficStart { date: string; time: string }

interface TrafficTier {
  id: number
  name: string
  impressions: number
  price: number
  discountEnabled: boolean
  discount?: number
  discountTimeMode?: string
  discountStartDate?: string
  discountEndDate?: string
}

function formatMop(value: number): string {
  return value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100
}

function normalizeTier(tier: AdTrafficTier, index: number): TrafficTier | null {
  if (tier.onSale === 2 || !tier.id) return null
  return {
    id: Number(tier.id),
    name: tier.tierName || `檔位 ${index + 1}`,
    impressions: Number(tier.impressions ?? 0),
    price: Number(tier.price ?? 0),
    discountEnabled: tier.discountEnabled === 1,
    discount: tier.discount == null ? undefined : Number(tier.discount),
    discountTimeMode: tier.discountTimeMode,
    discountStartDate: tier.discountStartDate,
    discountEndDate: tier.discountEndDate,
  }
}

function normalizeLadder(rows?: AdTrafficLadderRow[]): TrafficPriceLadderRow[] {
  return (rows ?? []).map((row, index) => ({
    id: String(row.id ?? index),
    minQty: Number(row.minQty ?? 0),
    maxQty: Number(row.maxQty ?? 0),
    unitPrice: Number(row.unitPrice ?? 0),
  }))
}

function availableTrafficTimes(date: string, now: number): string[] {
  if (!date) return []
  return Array.from({ length: 24 * 60 / TIME_STEP_MINUTES }, (_, index) => {
    const minutes = index * TIME_STEP_MINUTES
    return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
  }).filter(time => dayjs(`${date}T${time}`).valueOf() > now + MIN_BOOKING_LEAD_MS)
}

function isTrafficBookingDateAvailable(date: string, now: number, allDay: boolean, mainStartMinutes?: number): boolean {
  const day = dayjs(date)
  if (!day.isValid() || day.isBefore(dayjs(now), 'day')
    || day.isAfter(dayjs(now).add(MAX_PROMO_START_OFFSET_DAYS, 'day'), 'day')) return false
  return allDay ? day.hour(23).minute(30).valueOf() > now + MIN_BOOKING_LEAD_MS
    : mainStartMinutes != null && day.startOf('day').add(mainStartMinutes, 'minute').valueOf() > now
}

/** 自定义投流时间只在手机壳内选择；全天选择日期与时刻，主营时段仅选择日期。 */
function TrafficSchedulePicker({ dates, initialDate, initialTime, deliverySlot, mainStartMinutes, mainPeriodLabel, onClose, onConfirm, onWarn }: {
  dates: string[]; initialDate: string; initialTime: string; deliverySlot: TrafficDeliverySlot
  mainStartMinutes?: number; mainPeriodLabel: string
  onClose: () => void; onConfirm: (date: string, time: string) => void
  /** 壳内轻提示：校验未通过时提示在手机屏内，不用 antd message（会弹到壳外） */
  onWarn: (text: string) => void
}) {
  const { t } = useTranslation('merchantApp')
  const allDay = deliverySlot === 'allday'
  const timesRef = useRef<HTMLDivElement>(null)
  const [now, setNow] = useState(Date.now())
  // 弹层草稿与已确认安排隔离；时钟更新只标记失效，不自动替用户改日期或时刻。
  const [draft, setDraft] = useState<TrafficStart>(() => {
    const cutoff = Date.now()
    const date = dates.includes(initialDate) && isTrafficBookingDateAvailable(initialDate, cutoff, allDay, mainStartMinutes)
      ? initialDate : dates.find(value => isTrafficBookingDateAvailable(value, cutoff, allDay, mainStartMinutes)) ?? ''
    const times = allDay ? availableTrafficTimes(date, cutoff) : []
    return { date, time: times.includes(initialTime) ? initialTime : times[0] ?? '' }
  })
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30000)
    return () => window.clearInterval(timer)
  }, [])
  const timeOptions = useMemo(() => allDay ? availableTrafficTimes(draft.date, now) : [], [allDay, draft.date, now])
  useEffect(() => {
    const container = timesRef.current
    const selected = container?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')
    if (container && selected) container.scrollTop = Math.max(0, selected.offsetTop - 8)
  }, [draft.date])
  const dateValid = dates.includes(draft.date) && isTrafficBookingDateAvailable(draft.date, now, allDay, mainStartMinutes)
  const timeValid = !allDay || timeOptions.includes(draft.time)
  const handleDateChange = (date: string) => {
    const cutoff = Date.now()
    const times = allDay ? availableTrafficTimes(date, cutoff) : []
    setNow(cutoff)
    setDraft(current => ({ date, time: times.includes(current.time) ? current.time : times[0] ?? '' }))
  }
  const handleConfirm = () => {
    const cutoff = Date.now()
    if (!dates.includes(draft.date) || !isTrafficBookingDateAvailable(draft.date, cutoff, allDay, mainStartMinutes)) {
      setNow(cutoff)
      onWarn(allDay ? '所選日期已不可用，請選擇其他日期' : '該日期的主營起投時間已過，請選擇其他日期')
      return
    }
    if (allDay && !availableTrafficTimes(draft.date, cutoff).includes(draft.time)) {
      setNow(cutoff)
      onWarn('請選擇晚於當前時間 1 小時的投流時間')
      return
    }
    onConfirm(draft.date, allDay ? draft.time : '')
  }
  return <MerchantBottomSheet open title={allDay ? '選擇投流時間' : '選擇投流日期'} onClose={onClose}
    className="ap-traffic-time-picker" footer={<button type="button" className="ap-buy-submit"
      disabled={!dateValid || !timeValid} onClick={handleConfirm}>{allDay ? '確定時間' : '確定日期'}</button>}>
    <div className="ap-traffic-time-picker-hint">{allDay ? '僅列出晚於當前時間 1 小時的可選時刻。' : `將於所選日期的${mainPeriodLabel}開始時投放。`}</div>
    <div className="ap-traffic-picker-label"><b>選擇日期</b><span>今天起 7 天內</span></div>
    <div className="ap-traffic-picker-dates" role="group" aria-label="投流日期">
      {dates.map(value => {
        const day = dayjs(value)
        const available = isTrafficBookingDateAvailable(value, now, allDay, mainStartMinutes)
        const label = day.isSame(dayjs(now), 'day') ? '今天' : day.isSame(dayjs(now).add(1, 'day'), 'day') ? '明天'
          : `週${['日', '一', '二', '三', '四', '五', '六'][day.day()]}`
        return <button type="button" key={value} disabled={!available} aria-pressed={draft.date === value}
          className={`ap-traffic-picker-date${draft.date === value ? ' is-active' : ''}`}
          onClick={() => handleDateChange(value)}>
          <span>{label}</span><b>{day.format('M/D')}</b>
          <small>{available ? draft.date === value ? t('purchaseSelected') : '\u00a0' : t(!allDay && mainStartMinutes == null ? 'purchaseUnconfigured' : 'purchaseUnselectable')}</small>
        </button>
      })}
    </div>
    {!allDay && <div className="ap-traffic-time-picker-hint">{t('trafficDateUnavailableNote')}</div>}
    {allDay && <>
      <div className="ap-traffic-picker-label"><b>選擇時刻</b><span>每 30 分鐘一檔</span></div>
      <div ref={timesRef} className="ap-traffic-picker-times" role="group" aria-label="投流時刻">
        {timeOptions.map(time => <button type="button" key={time} aria-pressed={draft.time === time}
          className={`ap-traffic-picker-time${draft.time === time ? ' is-active' : ''}`}
          onClick={() => setDraft(current => ({ ...current, time }))}>{time}</button>)}
      </div>
    </>}
    <div className="ap-traffic-picker-preview" aria-live="polite">
      <span>起投安排</span>
      <b>{draft.date ? `${dayjs(draft.date).format('M月D日')} ${allDay ? draft.time || '請選擇時刻' : mainPeriodLabel}` : '暫無可選日期'}</b>
    </div>
    {(!dateValid || !timeValid) && <div className="ap-traffic-field-error" role="status">
      {!allDay && mainStartMinutes == null ? '門店未配置主營時段，請返回選擇全天投流。' : '所選安排已不可用，請重新選擇日期或時刻。'}
    </div>}
  </MerchantBottomSheet>
}

/** 投流广告移动端购买页：多定价选择、流量包档位、预约起投与赠送曝光抵扣 */
export default function MerchantTrafficBuy({ nav, channel }: MerchantTrafficBuyProps) {
  const { brand, store: contextStore } = useMerchant()
  const [store] = useState(() => readCurrentStore() ?? contextStore)
  const backendBrand = UI_TO_BACKEND_BRAND[brand ?? 'mfood']
  const salesChannel = channel === 4 ? 2 : 1
  const allowedBizChannels = useMemo(() => channel === 4 ? [3] : [1, 2], [channel])
  const { mode, switchable, mixedPayment } = usePaymentRule(GIFT_AD_TYPE_TRAFFIC)
  const { showToast, toastNode } = useAppToast()

  const [step, setStep] = useState<'range' | 'success'>('range')
  const [purchaseMode, setPurchaseMode] = useState<'package' | 'custom'>('package')
  const [pricings, setPricings] = useState<AdPricingTraffic[]>([])
  const [pricingLoading, setPricingLoading] = useState(true)
  const [pricingError, setPricingError] = useState(false)
  const [selectedPricingId, setSelectedPricingId] = useState<number | null>(null)
  const [selectorOpen, setSelectorOpen] = useState(false)
  const [pricingKeyword, setPricingKeyword] = useState('')

  const [pricingDetail, setPricingDetail] = useState<AdPricingTraffic | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailError, setDetailError] = useState(false)
  const [selectedTierId, setSelectedTierId] = useState<number | null>(null)
  const [customQty, setCustomQty] = useState<number | null>(null)
  const [deliverySlot, setDeliverySlot] = useState<TrafficDeliverySlot>('business')
  const [timingMode, setTimingMode] = useState<'immediate' | 'custom'>('immediate')
  const [customStarts, setCustomStarts] = useState<Partial<Record<TrafficDeliverySlot, TrafficStart>>>({})
  const [timePickerOpen, setTimePickerOpen] = useState(false)
  const [clockNow, setClockNow] = useState(Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setClockNow(Date.now()), 30000)
    return () => window.clearInterval(timer)
  }, [])

  const [balance, setBalance] = useState<number | null>(null)
  const [giftBalance, setGiftBalance] = useState(0)
  const [paymentMode, setPaymentMode] = useState<'promo' | 'gift'>('promo')
  const [giftUsed, setGiftUsed] = useState(0)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [orderNo, setOrderNo] = useState('')
  const [paidAmount, setPaidAmount] = useState(0)

  useEffect(() => {
    setAdSalesListContext({ salesChannel })
    return () => setAdSalesListContext(null)
  }, [salesChannel])

  const loadPricings = useCallback(async () => {
    setPricingLoading(true)
    setPricingError(false)
    try {
      const result = await fetchAdTrafficPricingList({ page: 1, size: 200, brand: backendBrand, status: 1 })
      setPricings((result.records ?? []).filter((item) => allowedBizChannels.includes(Number(item.bizChannel))))
    } catch {
      setPricings([])
      setPricingError(true)
    } finally {
      setPricingLoading(false)
    }
  }, [allowedBizChannels, backendBrand])

  useEffect(() => { void loadPricings() }, [loadPricings])

  const selectedPricing = useMemo(
    () => pricings.find((item) => item.id === selectedPricingId) ?? null,
    [pricings, selectedPricingId],
  )
  const pricingMemoryKey = `merchant:traffic-pricing:${backendBrand}:${channel}:${store?.id ?? store?.storeCode ?? 'unknown'}`

  useEffect(() => {
    if (pricings.length === 0) return
    if (selectedPricingId != null && pricings.some((item) => item.id === selectedPricingId)) return
    let rememberedId: number | null = null
    try {
      const value = Number(window.localStorage.getItem(pricingMemoryKey))
      rememberedId = Number.isFinite(value) && value > 0 ? value : null
    } catch {
      // 隐私模式下 localStorage 不可用时仍允许正常购买
    }
    const nextPricing = pricings.find((item) => item.id === rememberedId) ?? pricings[0]
    if (nextPricing.id != null) setSelectedPricingId(nextPricing.id)
  }, [pricingMemoryKey, pricings, selectedPricingId])

  useEffect(() => {
    if (selectedPricingId == null) return
    try {
      window.localStorage.setItem(pricingMemoryKey, String(selectedPricingId))
    } catch {
      // 隐私模式下 localStorage 不可用时仍允许正常购买
    }
  }, [pricingMemoryKey, selectedPricingId])

  useEffect(() => {
    if (!selectedPricingId) {
      setPricingDetail(null)
      return
    }
    let alive = true
    setDetailLoading(true)
    setDetailError(false)
    fetchAdTrafficPricingDetail(selectedPricingId)
      .then((detail) => { if (alive) setPricingDetail(detail) })
      .catch(() => {
        if (!alive) return
        setPricingDetail(null)
        setDetailError(true)
      })
      .finally(() => { if (alive) setDetailLoading(false) })
    return () => { alive = false }
  }, [selectedPricingId])

  useEffect(() => {
    setSelectedTierId(null)
    setCustomQty(null)
    setGiftUsed(0)
    setPurchaseMode('package')
  }, [selectedPricingId])

  const loadAccount = useCallback(async () => {
    if (!store?.groupCode || store.id == null) {
      setBalance(null)
      setGiftBalance(0)
      return
    }
    const [balanceResult, giftResult] = await Promise.allSettled([
      fetchFinAccountBalance(store.groupCode, backendBrand),
      fetchGiftAvailableDays(store.id, GIFT_AD_TYPE_TRAFFIC),
    ])
    setBalance(balanceResult.status === 'fulfilled' && balanceResult.value
      ? Number(balanceResult.value.virtualBalance)
      : null)
    setGiftBalance(giftResult.status === 'fulfilled' ? giftResult.value : 0)
  }, [backendBrand, store?.groupCode, store?.id])

  useEffect(() => { void loadAccount() }, [loadAccount])

  const tiers = useMemo(() => {
    const raw = (pricingDetail?.tiers ?? []).map(normalizeTier).filter((item): item is TrafficTier => item !== null)
    return raw.sort((a, b) => a.impressions - b.impressions)
  }, [pricingDetail?.tiers])
  const ladder = useMemo(() => normalizeLadder(pricingDetail?.ladder), [pricingDetail?.ladder])
  const selectedTier = tiers.find((tier) => tier.id === selectedTierId) ?? null

  useEffect(() => {
    if (detailLoading || detailError || !pricingDetail) return
    setSelectedTierId((current) => tiers.some((tier) => tier.id === current) ? current : tiers[0]?.id ?? null)
  }, [detailError, detailLoading, pricingDetail, tiers])

  const customUnit = customQty == null ? null : findLadderUnitPrice(ladder, customQty)
  const customAmount = customQty == null ? 0 : calcCustomAmount(ladder, customQty)
  const tierAmount = selectedTier
    ? (selectedTier.discountEnabled && selectedTier.discount != null
      ? round2(selectedTier.price * selectedTier.discount / 10)
      : round2(selectedTier.price))
    : 0
  const customMinQty = Math.max(1, Number(pricingDetail?.customMinQty ?? 1))
  const customStep = Math.max(1, Number(pricingDetail?.customStep ?? 100))
  const customQtyInvalid = customQty != null
    && (customQty < customMinQty || (customQty - customMinQty) % customStep !== 0)
  const isCustom = purchaseMode === 'custom'
  const hasCustomSelection = customQty != null && customUnit != null && !customQtyInvalid
  const selectionReady = isCustom ? hasCustomSelection : !!selectedTier
  const impressions = isCustom ? customQty ?? 0 : selectedTier?.impressions ?? 0
  const originalAmount = isCustom ? customAmount : selectedTier?.price ?? 0
  const orderAmount = isCustom ? customAmount : tierAmount
  const discountAmount = round2(originalAmount - orderAmount)

  const giftMode: 'auto' | 'manual' | 'none' = mode === 'gift_only' || (switchable && paymentMode === 'gift')
    ? 'auto'
    : mode === 'promo_only' || (switchable && paymentMode === 'promo')
      ? 'none'
      : 'manual'
  const giftUnitValue = orderAmount > 0 && impressions > 0 ? round2(orderAmount / impressions) : 0
  const maxGiftUsable = Math.min(Math.max(0, giftBalance), Math.max(0, impressions))
  const effectiveGift = giftMode === 'auto'
    ? maxGiftUsable
    : giftMode === 'none'
      ? 0
      : Math.min(Math.max(0, giftUsed), maxGiftUsable)
  const giftDeduction = Math.min(orderAmount, round2(effectiveGift * giftUnitValue))
  const payableAmount = round2(orderAmount - giftDeduction)
  const giftInsufficient = selectionReady && giftMode === 'auto' && giftBalance * giftUnitValue < orderAmount
  const balanceInsufficient = selectionReady && balance != null && payableAmount > balance

  const mainPeriodKey = store?.mainPeriod != null ? MEAL_SLOT_KEYS[store.mainPeriod - 1] : null
  const mainPeriodWindow = mainPeriodKey ? getMealSlotWindow(mainPeriodKey) : null
  const deliverySlotLabel = deliverySlot === 'allday'
    ? '全天投放'
    : mainPeriodKey && mainPeriodWindow
      ? `${MEAL_SLOT_LABELS[mainPeriodKey]} ${mainPeriodWindow.startLabel}-${mainPeriodWindow.endLabel}`
      : '門店主營時段'
  const today = dayjs(clockNow).format('YYYY-MM-DD')
  const promoStartDates = useMemo(() => Array.from({ length: MAX_PROMO_START_OFFSET_DAYS + 1 }, (_, index) => (
    dayjs(today).add(index, 'day').format('YYYY-MM-DD')
  )), [today])
  // 两种投流时段分别记住已确认安排，切换不继承另一种时段的日期或时刻。
  const customStartDate = customStarts[deliverySlot]?.date ?? ''
  const customStartTime = customStarts[deliverySlot]?.time ?? ''
  const promoStartDate = timingMode === 'immediate' ? today : customStartDate
  const customTimeValid = !!customStartDate && !!customStartTime
    && dayjs(`${customStartDate}T${customStartTime}`).valueOf() > clockNow + MIN_BOOKING_LEAD_MS
  const customBusinessValid = !!customStartDate && !!mainPeriodWindow
    && dayjs(customStartDate).startOf('day').add(mainPeriodWindow.startMin, 'minute').valueOf() > clockNow
  const scheduleReady = timingMode === 'immediate' || (promoStartDates.includes(customStartDate)
    && (deliverySlot === 'allday' ? customTimeValid : customBusinessValid))
  // 全天预约必须同时提交具体时刻，服务端会重验预约提前量与起投日期。
  const canPurchase = !!selectedPricingId && !!pricingDetail && !detailLoading && !detailError
    && selectionReady && !!promoStartDate && scheduleReady
    && orderAmount > 0 && !giftInsufficient && !balanceInsufficient
  const scheduleSummary = timingMode === 'immediate'
    ? deliverySlot === 'allday' ? '購買成功後立即投流' : '購買成功後啟用，僅在主營時段投放'
    : !customStartDate ? deliverySlot === 'allday' ? '尚未設定投流時間' : '尚未選擇投流日期'
      : deliverySlot === 'allday' ? `${dayjs(customStartDate).format('M月D日')} ${customStartTime} 起投`
        : `${dayjs(customStartDate).format('M月D日')} ${mainPeriodWindow?.startLabel ?? '主營時段開始'} 起投`
  const currentMinutes = dayjs(clockNow).hour() * 60 + dayjs(clockNow).minute()
  const inMainPeriod = !!mainPeriodWindow && (currentMinutes >= mainPeriodWindow.startMin && currentMinutes < mainPeriodWindow.endMin
    || mainPeriodWindow.endMin > 24 * 60 && currentMinutes < mainPeriodWindow.endMin - 24 * 60)
  const immediateBusinessDescription = !mainPeriodWindow ? '購買成功即啟用計劃，實際投放以門店主營時段配置為準。'
    : inMainPeriod ? '當前處於主營時段，購買成功後開始投放。'
      : currentMinutes < mainPeriodWindow.startMin ? `購買成功即啟用計劃，今天 ${mainPeriodWindow.startLabel} 主營開始時投放。`
        : '今天主營時段已結束；購買成功即啟用計劃，實際投放限於門店主營時段。'
  const timingDescription = timingMode === 'immediate'
    ? deliverySlot === 'allday' ? '購買成功後立即開始投放，無需選擇日期或時刻。' : immediateBusinessDescription
    : deliverySlot === 'allday' ? '選擇日期與時刻，須晚於當前時間 1 小時。'
      : '只需選擇日期，於當天的主營時段開始時投放。'
  const handleTimingChange = (next: 'immediate' | 'custom') => {
    setTimingMode(next)
    setClockNow(Date.now())
  }
  const handleDeliverySlotChange = (next: TrafficDeliverySlot) => {
    setDeliverySlot(next)
    setClockNow(Date.now())
  }
  const handleCloseTimePicker = () => setTimePickerOpen(false)
  const handleConfirmTime = (date: string, time: string) => {
    setCustomStarts(current => ({ ...current, [deliverySlot]: { date, time } }))
    setTimePickerOpen(false)
    setClockNow(Date.now())
  }
  const purchaseHint = !scheduleReady
      ? deliverySlot === 'business' && !mainPeriodWindow ? '門店未配置主營時段'
        : customStartDate ? '請重新選擇有效投流時間' : '請選擇投流日期'
    : isCustom
      ? !hasCustomSelection
        ? customQty == null ? '請輸入曝光量' : '請按最少數量與步長填寫'
        : ''
      : !selectedTier ? '請選擇推廣套餐' : ''
  const adjustCustomQty = (direction: -1 | 1) => {
    setCustomQty(Math.max(customMinQty, (customQty ?? customMinQty) + customStep * direction))
  }

  const visiblePricings = useMemo(() => {
    const keyword = pricingKeyword.trim().toLowerCase()
    if (!keyword) return pricings
    return pricings.filter((item) => (item.adName || item.algoName || '-').toLowerCase().includes(keyword))
  }, [pricingKeyword, pricings])

  /** 打开结算前先做门店频道前置拦截：未开通该频道时直接壳内提示，不让商家走到「確認並購買」才被服务端拒绝 */
  const handleOpenSettlement = () => {
    if (!selectedPricing || !canPurchase) return
    const closedChannel = closedStoreChannelLabel(store, adBusinessChannelCode(selectedPricing, 'business'))
    if (closedChannel) {
      showToast(channelClosedMessage(closedChannel, adTypeName(AlgorithmType.TRAFFIC_AD)), 'fail')
      return
    }
    setSheetOpen(true)
  }

  const submitOrder = async () => {
    if (!selectedPricing?.id || !store || !canPurchase || submitting) return
    const cutoff = Date.now()
    if (timingMode === 'custom' && (!isTrafficBookingDateAvailable(customStartDate, cutoff, deliverySlot === 'allday', mainPeriodWindow?.startMin)
      || deliverySlot === 'allday' && !availableTrafficTimes(customStartDate, cutoff).includes(customStartTime))) {
      setClockNow(cutoff)
      showToast('所選起投時間已不可用，請重新選擇')
      return
    }
    setSubmitting(true)
    try {
      // 静默下单：失败提示由壳内 Toast 承担，否则全局拦截器会把同一条错误再弹到手机壳外
      const order = await placeAdTrafficOrder({
        pricingId: selectedPricing.id,
        mode: isCustom ? 'custom' : 'tier',
        tierId: isCustom ? undefined : selectedTier?.id,
        impressions: isCustom ? customQty ?? undefined : undefined,
        deliverySlot,
        promoStartDate,
        promoStartAt: timingMode === 'custom' && deliverySlot === 'allday' ? `${customStartDate}T${customStartTime}:00` : undefined,
        entryLine: channel === 4 ? 'groupBuy' : 'delivery',
        groupCode: store.groupCode,
        storeCode: store.storeCode,
        bdEmpId: store.bdList?.[0]?.bdEmpId,
        giftImpressions: effectiveGift > 0 ? effectiveGift : undefined,
      }, { silent: true })
      setOrderNo(order.orderNo)
      setPaidAmount(payableAmount)
      setSheetOpen(false)
      setStep('success')
      void loadAccount()
    } catch (error) {
      showToast(readableRequestError(error, '下單失敗，請稍後重試'), 'fail')
    } finally {
      setSubmitting(false)
    }
  }

  if (step === 'success') {
    return (
      <div className="ap-body">
        <div className="ap-buy-success">
          <div className="ap-buy-success-icon" aria-hidden="true">✅</div>
          <div className="ap-buy-success-title">下單成功</div>
          <div className="ap-buy-success-sub">訂單號 {orderNo}</div>
          <div className="ap-buy-success-sub">實付 MOP {formatMop(paidAmount)}</div>
          <div className="ap-buy-success-actions">
            <button type="button" className="ap-adcard-btn" onClick={() => {
              setStep('range')
              setSelectedTierId(tiers[0]?.id ?? null)
              setCustomQty(null)
              setGiftUsed(0)
              setPurchaseMode('package')
            }}>繼續選購</button>
            <button type="button" className="ap-adcard-btn is-primary" onClick={() => nav.reset({ key: 'home' })}>完成</button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <Fragment>
      <div className="ap-body ap-traffic-buy">
        {!store ? (
          <div className="ap-empty">
            <div className="ap-empty-icon" aria-hidden="true">🏪</div>
            <div className="ap-empty-title">未找到當前門店</div>
            <div className="ap-empty-sub">請重新登入並選擇門店後再購買廣告</div>
          </div>
        ) : (
          <>
            {selectedPricing && (
              <MerchantAdPreview
                channel={salesChannel}
                algoType={AlgorithmType.TRAFFIC_AD}
                brand={backendBrand}
                exampleImg={selectedPricing.exampleImg}
                name={selectedPricing.adName || selectedPricing.algoName || '未命名方案'}
                pricingNo={selectedPricing.pricingNo || '--'}
                businessChannel={adBusinessChannel(selectedPricing, 'business')}
                onOpenPlans={() => setSelectorOpen(true)}
              />
            )}

            {pricingLoading ? (
              <div className="ap-empty-tip">載入廣告方案…</div>
            ) : pricingError ? (
              <div className="ap-empty">
                <div className="ap-empty-title">廣告方案加載失敗</div>
                <div className="ap-empty-sub">請檢查網絡後重試</div>
                <button type="button" className="ap-retry" onClick={() => void loadPricings()}>重新載入</button>
              </div>
            ) : pricings.length === 0 ? (
              <div className="ap-empty">
                <div className="ap-empty-title">暫無可購買的投流廣告方案</div>
                <div className="ap-empty-sub">請先完成當前品牌與頻道的流量包定價</div>
              </div>
            ) : !selectedPricing ? (
              <div className="ap-empty-tip">載入廣告方案…</div>
            ) : detailLoading ? (
              <div className="ap-empty-tip">載入流量包…</div>
            ) : detailError ? (
              <div className="ap-empty">
                <div className="ap-empty-title">流量包加載失敗</div>
                <div className="ap-empty-sub">請重新載入後再選擇</div>
                <button type="button" className="ap-retry" onClick={() => {
                  const id = selectedPricingId
                  setSelectedPricingId(null)
                  setSelectedPricingId(id)
                }}>重新載入</button>
              </div>
            ) : (
              <>
                <AppSegmentedControl
                  ariaLabel="選擇購買方式"
                  value={purchaseMode}
                  onChange={setPurchaseMode}
                  items={[
                    { value: 'package', label: '推薦套餐', id: 'ap-traffic-package-tab', controls: 'ap-traffic-package-panel' },
                    { value: 'custom', label: '自選曝光量', id: 'ap-traffic-custom-tab', controls: 'ap-traffic-custom-panel' },
                  ]}
                />

                {purchaseMode === 'package' ? (
                  <div id="ap-traffic-package-panel" role="tabpanel" aria-labelledby="ap-traffic-package-tab">
                    <div className="ap-sec-head">
                      <span className="ap-sec-bar" aria-hidden="true" />
                      <span className="ap-sec-title">選擇推廣套餐</span>
                      <span className="ap-sec-sub">{tiers.length} 個可選套餐</span>
                    </div>
                    <div className="ap-traffic-tiers">
                      {tiers.map((tier) => {
                        const amount = tier.discountEnabled && tier.discount != null
                          ? round2(tier.price * tier.discount / 10)
                          : tier.price
                        const discounted = tier.discountEnabled && tier.discount != null && tier.discount > 0 && tier.discount < 10
                        const limited = discounted && tier.discountTimeMode === 'limited'
                        return (
                          <button
                            key={tier.id}
                            type="button"
                            className={`ap-traffic-tier${selectedTierId === tier.id ? ' is-active' : ''}`}
                            aria-pressed={selectedTierId === tier.id}
                            onClick={() => setSelectedTierId(tier.id)}
                          >
                            <span className="ap-traffic-tier-heading">
                              <b>{tier.name}</b>
                              {discounted && <MerchantDiscountBadge discount={Number(tier.discount)} limited={limited} />}
                            </span>
                            <span>{tier.impressions.toLocaleString()} 次曝光</span>
                            <em>MOP {formatMop(amount)}</em>
                            {discounted && <del className="ap-purchase-original-price">MOP {formatMop(tier.price)}</del>}
                            {limited && <MerchantDiscountDate startDate={tier.discountStartDate} endDate={tier.discountEndDate} />}
                            {selectedTierId === tier.id && <strong className="ap-traffic-tier-check" aria-hidden="true">✓</strong>}
                          </button>
                        )
                      })}
                      {tiers.length === 0 && <div className="ap-empty-tip">當前定價未配置可售檔位，可切換「自選曝光量」</div>}
                    </div>
                  </div>
                ) : (
                  <div id="ap-traffic-custom-panel" role="tabpanel" aria-labelledby="ap-traffic-custom-tab">
                    <div className="ap-traffic-section ap-traffic-custom">
                      <div className="ap-traffic-section-title">自選曝光量</div>
                      <div className="ap-traffic-section-desc">根據推廣需要填寫曝光次數</div>
                      <div className="ap-traffic-custom-control">
                        <button type="button" aria-label="減少曝光量" onClick={() => adjustCustomQty(-1)}>−</button>
                        <div className="ap-traffic-custom-input">
                          <input
                            type="number"
                            inputMode="numeric"
                            aria-label="自選曝光量"
                            min={customMinQty}
                            step={customStep}
                            value={customQty ?? ''}
                            placeholder={`最少 ${customMinQty.toLocaleString()} 次`}
                            onChange={(event) => {
                              const value = Number(event.target.value)
                              setCustomQty(Number.isFinite(value) && value > 0 ? value : null)
                            }}
                          />
                          <span>次曝光</span>
                        </div>
                        <button type="button" aria-label="增加曝光量" onClick={() => adjustCustomQty(1)}>+</button>
                      </div>
                      <div className="ap-traffic-custom-hint">
                        最少 {customMinQty.toLocaleString()} 次，按 {customStep.toLocaleString()} 次遞增
                      </div>
                      {customQtyInvalid && <div className="ap-traffic-field-error">曝光量需符合最少數量與步長規則</div>}
                      {customQty != null && customUnit != null && !customQtyInvalid && (
                        <div className="ap-traffic-custom-estimate">
                          <span>單價 MOP {customUnit.toFixed(3)}</span>
                          <b>合計 MOP {formatMop(customAmount)}</b>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                <div className="ap-traffic-section ap-traffic-schedule">
                  <div className="ap-traffic-schedule-head">
                    <div className="ap-traffic-section-title">投放時機</div>
                    <div className="ap-traffic-section-desc">先選投流時段，再決定何時啟動</div>
                  </div>
                  <div className="ap-traffic-schedule-group">
                    <div className="ap-traffic-schedule-label">
                      <span><i className="ap-traffic-schedule-step" aria-hidden="true">1</i>投流時段</span>
                      <b>{deliverySlotLabel}</b>
                    </div>
                    <AppSegmentedControl ariaLabel="投流時段" value={deliverySlot} onChange={handleDeliverySlotChange}
                      items={[{ value: 'business', label: '主營時段' }, { value: 'allday', label: '全天投流' }]} />
                    {deliverySlot === 'business' && !mainPeriodWindow && <div className="ap-traffic-timing-hint">
                      主營時段尚未同步，可選擇全天投流；實際投放以門店配置為準。
                    </div>}
                  </div>
                  <div className="ap-traffic-schedule-group">
                    <div className="ap-traffic-schedule-label">
                      <span><i className="ap-traffic-schedule-step" aria-hidden="true">2</i>起投方式</span>
                    </div>
                    <AppSegmentedControl ariaLabel="投放時機" value={timingMode} onChange={handleTimingChange}
                      items={[
                        { value: 'immediate', label: '立即投流' },
                        { value: 'custom', label: '自定義日期' },
                      ]} />
                    <div className="ap-traffic-timing-hint">{timingDescription}</div>
                    {timingMode === 'custom' && <button type="button"
                      className={`ap-traffic-booking-trigger${customStartDate && !scheduleReady ? ' is-invalid' : ''}`}
                      disabled={deliverySlot === 'business' && !mainPeriodWindow}
                      onClick={() => setTimePickerOpen(true)} aria-haspopup="dialog"
                      aria-label={deliverySlot === 'allday' ? '選擇投流時間' : '選擇投流日期'}>
                      <span className="ap-traffic-booking-value">
                        <b>{customStartDate ? `${dayjs(customStartDate).format('M月D日')}${deliverySlot === 'allday' ? ` ${customStartTime}` : ''}` : deliverySlot === 'allday' ? '點此設定日期與時刻' : '點此選擇日期'}</b>
                        <small>{customStartDate ? deliverySlot === 'allday' ? '將於所選時刻開始投放'
                          : mainPeriodWindow ? `於 ${mainPeriodWindow.startLabel} 主營開始時投放` : '主營時段尚未同步'
                          : deliverySlot === 'allday' ? '全天投流的自定義時間' : '主營時段無需選擇時刻'}</small>
                      </span>
                      <span className="ap-traffic-booking-action">{customStartDate ? '修改' : '選擇'}<i aria-hidden="true">›</i></span>
                    </button>}
                    {timingMode === 'custom' && !scheduleReady && (customStartDate || !mainPeriodWindow && deliverySlot === 'business') && (
                      <div className="ap-traffic-field-error" role="status">{deliverySlot === 'business' && !mainPeriodWindow ? '門店未配置主營時段，請選擇全天投流。' : '所選投流時間已不可用，請點「修改」重新選擇。'}</div>
                    )}
                  </div>
                </div>

                <div className={`ap-revive-bottom-bar${giftInsufficient || balanceInsufficient ? ' has-warn' : ''}`}>
                  <div className="ap-revive-bottom-info">
                    <div className="ap-revive-bottom-total">{selectionReady && impressions > 0 && orderAmount > 0 ? `MOP ${formatMop(payableAmount)}` : '--'}</div>
                    {giftInsufficient || balanceInsufficient ? (
                      <div className="ap-revive-bottom-warn">
                        {giftInsufficient ? '贈送曝光次數不足，無法全額抵扣' : '推廣金餘額不足，請先充值'}
                      </div>
                    ) : (
                      <div className="ap-revive-bottom-sub">
                        {purchaseHint || `${impressions.toLocaleString()} 次曝光`}
                        {!purchaseHint && discountAmount > 0 ? ` · 優惠 ${formatMop(discountAmount)}` : ''}
                        {!purchaseHint && giftDeduction > 0 ? ` · 贈送抵扣 ${formatMop(giftDeduction)}` : ''}
                      </div>
                    )}
                  </div>
                  <button type="button" className="ap-adcard-btn is-primary" disabled={!canPurchase} onClick={handleOpenSettlement}>
                    立即搶購
                  </button>
                </div>
              </>
            )}
          </>
        )}
      </div>

      {timePickerOpen && <TrafficSchedulePicker dates={promoStartDates}
        initialDate={customStartDate || today} initialTime={customStartTime}
        deliverySlot={deliverySlot} mainStartMinutes={mainPeriodWindow?.startMin} mainPeriodLabel={deliverySlotLabel}
        onClose={handleCloseTimePicker} onConfirm={handleConfirmTime} onWarn={showToast} />}

      <MerchantBottomSheet
        open={selectorOpen}
        title="選擇推廣"
        onClose={() => setSelectorOpen(false)}
      >
        <input
          className="ap-revive-search"
          value={pricingKeyword}
          onChange={(event) => setPricingKeyword(event.target.value)}
          placeholder="搜索推廣"
        />
        <div className="ap-revive-options">
          {visiblePricings.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`ap-revive-option${item.id === selectedPricingId ? ' is-active' : ''}`}
              aria-pressed={item.id === selectedPricingId}
              onClick={() => { setSelectedPricingId(item.id ?? null); setSelectorOpen(false) }}
            >
              <MerchantAdChoice name={item.adName || item.algoName || '-'} idSuffix={adIdSuffix(item)}
                              businessChannel={adBusinessChannel(item, 'business')} selected={item.id === selectedPricingId} />
            </button>
          ))}
          {visiblePricings.length === 0 && <div className="ap-empty-tip">沒有匹配的廣告方案</div>}
        </div>
      </MerchantBottomSheet>

      <MerchantBottomSheet
        open={sheetOpen}
        title="確認訂單"
        className="ap-traffic-order-sheet"
        onClose={() => setSheetOpen(false)}
        closeDisabled={submitting}
        footer={(
          <button type="button" className="ap-buy-submit" disabled={submitting || !canPurchase} onClick={() => void submitOrder()}>
            {submitting ? '提交中…' : '確認並購買'}
          </button>
        )}
      >
        <div className="ap-buy-sheet-row"><span>廣告名稱</span><b>{selectedPricing?.adName || selectedPricing?.algoName || '-'}</b></div>
        <div className="ap-buy-sheet-row"><span>門店</span><b>{store?.storeName}</b></div>
        <div className="ap-buy-sheet-row"><span>推廣方式</span><b>{isCustom ? `自選曝光量 ${impressions.toLocaleString()} 次` : selectedTier?.name}</b></div>
        <div className="ap-buy-sheet-row"><span>投放時機</span><b>{timingMode === 'immediate' ? '立即投流' : '自定義日期'}</b></div>
        <div className="ap-buy-sheet-row"><span>起投安排</span><b>{scheduleSummary}</b></div>
        <div className="ap-buy-sheet-row"><span>投流時段</span><b>{deliverySlotLabel}</b></div>
        {!scheduleReady && <div className="ap-traffic-field-error" role="status">投流時間已不可用，請關閉此面板並修改投流日期。</div>}
        {switchable && (
          <div className="ap-sheet-section">
            <div className="ap-sheet-section-title">支付方式</div>
            <div className="ap-revive-paymodes">
              <button type="button" className={paymentMode === 'promo' ? 'is-active' : ''} onClick={() => setPaymentMode('promo')}>推廣金支付</button>
              <button type="button" className={paymentMode === 'gift' ? 'is-active' : ''}
                disabled={giftBalance <= 0} onClick={() => setPaymentMode('gift')}>贈送曝光抵扣</button>
            </div>
          </div>
        )}
        {(mixedPayment || giftMode === 'auto') && (
          <div className="ap-sheet-section">
            <div className="ap-sheet-section-title">贈送曝光抵扣</div>
            {giftMode === 'auto' ? (
              <div className="ap-revive-gift-auto">{maxGiftUsable > 0
                ? `使用 ${effectiveGift.toLocaleString()} 次贈送曝光` : '暫無可用的贈送曝光次數'}</div>
            ) : (
              <div className="ap-revive-gift-input">
                <span>可用 {giftBalance.toLocaleString()} 次</span>
                <input
                  type="number"
                  min={0}
                  max={maxGiftUsable}
                  aria-label="贈送曝光抵扣次數"
                  disabled={maxGiftUsable <= 0}
                  value={effectiveGift}
                  onChange={(event) => setGiftUsed(Math.min(maxGiftUsable, Math.max(0, Number(event.target.value) || 0)))}
                />
                <span>次</span>
              </div>
            )}
          </div>
        )}
        <div className="ap-sheet-section">
          <div className="ap-buy-sheet-row"><span>原價</span><b>MOP {formatMop(originalAmount)}</b></div>
          {discountAmount > 0 && <div className="ap-buy-sheet-row"><span>優惠金額</span><b>- MOP {formatMop(discountAmount)}</b></div>}
          {giftDeduction > 0 && <div className="ap-buy-sheet-row"><span>贈送抵扣</span><b>- MOP {formatMop(giftDeduction)}</b></div>}
          <div className="ap-buy-sheet-row"><span>應付金額</span><b className="ap-sheet-total">MOP {formatMop(payableAmount)}</b></div>
          <div className="ap-buy-sheet-row"><span>推廣金餘額</span><b>{balance == null ? '--' : `MOP ${formatMop(balance)}`}</b></div>
          <div className="ap-buy-sheet-row"><span>贈送曝光餘額</span><b>{giftBalance.toLocaleString()} 次</b></div>
        </div>
        {pricingDetail?.refundEnabled === 2 && (
          <div className="ap-buy-sheet-row"><span>退款手續費</span><b>不支持退款</b></div>
        )}
        {(giftInsufficient || balanceInsufficient) && (
          <div className="ap-revive-warn">
            {giftInsufficient ? '贈送曝光次數不足，無法全額抵扣' : '推廣金餘額不足，請先充值'}
          </div>
        )}
      </MerchantBottomSheet>
      {toastNode}
    </Fragment>
  )
}
