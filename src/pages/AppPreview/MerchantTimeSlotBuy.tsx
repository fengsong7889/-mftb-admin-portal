/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import dayjs from 'dayjs'
import { useTranslation } from 'react-i18next'
import { showMerchantPurchaseSuccess, type MobileNavApi, type MerchantScreen } from './nav'
import { AlgorithmType, RecommendChannel, ServiceStatus } from '@mftb/contracts/recommendConstants'
import {
  fetchAdTimeSlotPricingList, fetchAdTimeSlotPurchasedCells, placeAdTimeSlotOrder, setAdSalesListContext,
  type AdPricingTimeSlot, type AdTimeSlotItem,
} from '@/api/adPromotion'
import { fetchFinAccountBalance } from '@/api/finance'
import { fetchGiftAvailableDays } from '@/api/gift'
import { DELIVERY_STAR_CHANNELS, UI_TO_BACKEND_BRAND } from '../_shared/ad-promotion/gridConstants'
import { getPresaleOpenTime, parseDayTiers } from '../_shared/ad-promotion/dayPickerConstants'
import { MerchantAdChoice } from './AdExampleBanner'
import MerchantBottomSheet from './MerchantBottomSheet'
import MerchantPricingSwitcher from './MerchantPricingSwitcher'
import MerchantTimeSlotCalendar from './MerchantTimeSlotCalendar'
import MerchantDateRangeSheet, { MerchantPurchaseDates } from './MerchantDateRangeSheet'
import ExcludedWeekdayPicker from '../_shared/ad-promotion/ExcludedWeekdayPicker'
import MerchantDiscountBadge, { MerchantDiscountDate } from './MerchantDiscount'
import { adBusinessChannel, adBusinessChannelCode, adIdSuffix } from './adCatalog'
import { useMerchantPurchaseText } from './useMerchantPurchaseText'
import { channelClosedMessage, closedStoreChannelLabel, readableRequestError } from './merchantPurchaseGuards'
import { readCurrentStore } from './MerchantStorePicker'
import { useMerchant } from './merchantContext'
import { useAppToast } from './useAppToast'
import { parseReviveCancelFeeTiers } from './revivePurchaseRules'

interface SelectedItem { slotKey: string; dates: string[] }
const GIFT_AD_TYPE = 'time_slot'
const DEFAULT_PRESALE_DAYS = 7
const money = (value: number) => value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const round2 = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100
const slotPrice = (slot: AdTimeSlotItem) => round2(Number(slot.price ?? 0)
  * (slot.discountEnabled && Number(slot.discount) > 0 ? Number(slot.discount) / 10 : 1))

/** 第一阶段只展示真实只读定价及选购草稿，不执行扣款；商家范围校验和下单在界面确认后统一联调。 */
export default function MerchantTimeSlotBuy({ channel, nav, algoId = 0, algoName }: { channel: number; nav: MobileNavApi<MerchantScreen>; algoId?: number; algoName?: string }) {
  const { t } = useTranslation('merchantApp')
  const purchaseText = useMerchantPurchaseText()
  const dateText = (date: string) => dayjs(date).format(t('purchaseMonthDayFormat'))
  const pricingName = (pricing: AdPricingTimeSlot) => pricing.adName || pricing.algoName || t('timeSlotUnnamedPlan')
  const { brand, store: contextStore, adCatalog } = useMerchant()
  const [store] = useState(() => readCurrentStore() ?? contextStore)
  const backendBrand = UI_TO_BACKEND_BRAND[brand ?? 'mfood']
  const { showToast, toastNode } = useAppToast()
  const [pricings, setPricings] = useState<AdPricingTimeSlot[]>([])
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [selectorOpen, setSelectorOpen] = useState(false)
  const [keyword, setKeyword] = useState('')
  const [pendingId, setPendingId] = useState<number | null>(null)
  const [selectedSlots, setSelectedSlots] = useState<string[]>([])
  const [selectedDates, setSelectedDates] = useState<string[]>([])
  const [detailOpen, setDetailOpen] = useState(false)
  const [purchased, setPurchased] = useState<Set<string>>(new Set())
  const [purchasedLoading, setPurchasedLoading] = useState(false)
  const [purchasedFailed, setPurchasedFailed] = useState(false)
  const [purchasedRetry, setPurchasedRetry] = useState(0)
  const [balance, setBalance] = useState<number | null>(null)
  const [giftBalance, setGiftBalance] = useState<number | null>(null)
  const [giftUsed, setGiftUsed] = useState(0)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [batchOpen, setBatchOpen] = useState(false)
  const [batchStart, setBatchStart] = useState('')
  const [batchEnd, setBatchEnd] = useState('')
  const [restDays, setRestDays] = useState<number[]>([])
  const pricingRequest = useRef(0)
  const submittingRef = useRef(false)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    setAdSalesListContext({ salesChannel: 1 })
    return () => setAdSalesListContext(null)
  }, [])

  const loadPricings = useCallback(async () => {
    const requestId = ++pricingRequest.current
    setLoading(true)
    setFailed(false)
    try {
      const result = await fetchAdTimeSlotPricingList({ brand: backendBrand, status: ServiceStatus.ENABLED, page: 1, size: 200 })
      if (requestId !== pricingRequest.current) return
      setPricings((result.records ?? []).filter(p => p.id != null && p.brand === backendBrand
        && p.status === ServiceStatus.ENABLED && p.channel != null && DELIVERY_STAR_CHANNELS.includes(p.channel)))
    } catch {
      if (requestId !== pricingRequest.current) return
      setPricings([])
      setFailed(true)
    } finally {
      if (requestId === pricingRequest.current) setLoading(false)
    }
  }, [backendBrand])
  useEffect(() => {
    void loadPricings()
    return () => { pricingRequest.current += 1 }
  }, [loadPricings])

  const selected = pricings.find(p => p.id === selectedId) ?? null
  const slots = selected?.slots ?? []
  const presaleDays = Math.max(1, Number(selected?.presaleDays ?? DEFAULT_PRESALE_DAYS))
  const today = dayjs().format('YYYY-MM-DD')
  const lastDate = dayjs().add(presaleDays - 1, 'day').format('YYYY-MM-DD')

  useEffect(() => {
    let alive = true
    setPurchased(new Set())
    setPurchasedFailed(false)
    if (!selectedId || !store?.groupCode) { setPurchasedLoading(false); return }
    setPurchasedLoading(true)
    fetchAdTimeSlotPurchasedCells(selectedId, store.groupCode)
      .then(result => { if (alive) setPurchased(new Set(result ?? [])) })
      .catch(() => { if (alive) setPurchasedFailed(true) })
      .finally(() => { if (alive) setPurchasedLoading(false) })
    return () => { alive = false }
  }, [selectedId, store?.groupCode, purchasedRetry])

  useEffect(() => {
    let alive = true
    setBalance(null)
    setGiftBalance(null)
    if (!store?.groupCode || store.id == null) return
    Promise.allSettled([
      fetchFinAccountBalance(store.groupCode, backendBrand),
      fetchGiftAvailableDays(store.id, GIFT_AD_TYPE),
    ]).then(([account, gift]) => {
      if (!alive) return
      setBalance(account.status === 'fulfilled' && account.value ? Number(account.value.virtualBalance) : null)
      setGiftBalance(gift.status === 'fulfilled' ? Math.max(0, Math.trunc(gift.value)) : null)
    })
    return () => { alive = false }
  }, [backendBrand, store?.groupCode, store?.id])

  // APP 选择即形成订单草稿，无需加购；条目仍保持后端的「时段 + 日期集合」结构。
  const selectedItems = useMemo<SelectedItem[]>(() => selectedSlots.map(slotKey => ({
    slotKey, dates: [...new Set(selectedDates)],
  })), [selectedSlots, selectedDates])
  const purchaseDays = useMemo(() => new Set(selectedDates).size, [selectedDates])
  const cellCount = selectedItems.reduce((sum, item) => sum + item.dates.length, 0)
  const tiers = useMemo(() => selected?.daysDiscountEnabled === 1
    ? parseDayTiers(selected.daysDiscountTiers ?? undefined) : [], [selected])
  const cancelFeeTiers = useMemo(() => parseReviveCancelFeeTiers(selected?.cancelFeeTiers), [selected?.cancelFeeTiers])
  const tier = [...tiers].reverse().find(item => item.minDays <= purchaseDays)
  const original = round2(selectedItems.reduce((sum, item) => sum + Number(slots.find(s => s.slotKey === item.slotKey)?.price ?? 0) * item.dates.length, 0))
  const slotTotal = round2(selectedItems.reduce((sum, item) => {
    const slot = slots.find(s => s.slotKey === item.slotKey)
    return sum + (slot ? slotPrice(slot) : 0) * item.dates.length
  }, 0))
  // 与后台现有报价顺序一致：时段折扣 → 去重天数折扣 → 按格数折算赠送抵扣；仅用于界面预估。
  const discounted = round2(slotTotal * (tier ? tier.discount / 10 : 1))
  const maxGift = Math.min(giftBalance ?? 0, cellCount)
  const effectiveGift = Math.min(giftUsed, maxGift)
  const deduction = cellCount > 0 ? Math.min(discounted, round2(discounted / cellCount * effectiveGift)) : 0
  const payable = round2(discounted - deduction)
  const insufficient = balance != null && payable > balance

  const applyPricing = (id: number) => {
    setSelectedId(id)
    setSelectedSlots([])
    setSelectedDates([])
    setGiftUsed(0)
    setPendingId(null)
    setSelectorOpen(false)
  }
  const handleSelectPricing = (id: number) => {
    if (id === selectedId) { setSelectorOpen(false); return }
    if (selectedSlots.length || selectedDates.length) { setPendingId(id); setSelectorOpen(false); return }
    applyPricing(id)
  }
  const unavailableLabel = (date: string) => selectedSlots.some(key => purchased.has(`${date}|${key}`)) ? t('purchasePurchased') : null
  const handleToggleDate = (date: string) => setSelectedDates(current => current.includes(date)
    ? current.filter(value => value !== date) : [...current, date].sort())
  const invalidDates = selectedDates.some(date => date < today || date > lastDate || unavailableLabel(date))
  const selectionReady = !!selected && selectedSlots.length > 0 && purchaseDays > 0
    && selectedSlots.every(key => slots.some(slot => slot.slotKey === key)) && !invalidDates
    && !loading && !failed && !purchasedLoading && !purchasedFailed
  const handlePreviewOrder = () => {
    if (!selected || !selectionReady || insufficient) return
    const closed = closedStoreChannelLabel(store, adBusinessChannelCode(selected))
    if (closed) { showToast(channelClosedMessage(closed, t('timeSlotName')), 'fail'); return }
    if (!store?.groupCode) { showToast(t('purchaseGroupMissing'), 'fail'); return }
    setSheetOpen(true)
  }
  /** 第二阶段接通既有下单契约；只传选购意图，金额、赠送余额、权限和重复购买由服务端重验。 */
  const handleSubmitOrder = async () => {
    if (submittingRef.current || !selectionReady || insufficient || selected?.id == null || !store?.groupCode) return
    const currentDay = dayjs().format('YYYY-MM-DD')
    const currentEnd = dayjs().add(presaleDays - 1, 'day').format('YYYY-MM-DD')
    if (selectedDates.some(date => date < currentDay || date > currentEnd)) {
      showToast(t('purchaseDatesExpired')); return
    }
    submittingRef.current = true
    setSubmitting(true)
    try {
      const order = await placeAdTimeSlotOrder({
        pricingId: selected.id, groupCode: store.groupCode, storeCode: store.storeCode,
        bdEmpId: store.bdList?.[0]?.bdEmpId, channel: selected.channel,
        giftDays: effectiveGift, items: selectedItems,
      }, { silent: true })
      setSheetOpen(false)
      showMerchantPurchaseSuccess(nav, { order,
        returnTo: { key: 'buy', algoType: AlgorithmType.TIME_SLOT_AD, algoId, algoName: algoName || t('timeSlotName'), channel },
        storeName: store.storeName, planName: pricingName(selected), identifier: adIdSuffix(selected), catalogScope: adCatalog?.scope })
    } catch (error) {
      showToast(readableRequestError(error, t('purchaseOrderFailed')), 'fail')
    } finally {
      submittingRef.current = false
      setSubmitting(false)
    }
  }
  const handleBatchRange = (rangeStart: string, rangeEnd: string, excludedDates: string[] = []) => {
    if (!rangeStart || !rangeEnd || rangeStart > rangeEnd || rangeStart < today || rangeEnd > lastDate) {
      showToast(t('timeSlotSelectRangeWarn')); return
    }
    const dates: string[] = []
    for (let date = dayjs(rangeStart); !date.isAfter(dayjs(rangeEnd), 'day'); date = date.add(1, 'day')) {
      const value = date.format('YYYY-MM-DD')
      if (!restDays.includes(date.day()) && !excludedDates.includes(value) && !unavailableLabel(value)) dates.push(value)
    }
    if (!dates.length) { showToast(t('purchaseNoDatesToAdd')); return }
    setBatchStart(rangeStart)
    setBatchEnd(rangeEnd)
    setSelectedDates(current => [...new Set([...current, ...dates])].sort())
    setBatchOpen(false)
    showToast(t('purchaseDatesAdded'), 'success')
  }
  const handlePresale = (date: string) => showToast(t('timeSlotPresaleNotice', {
    date: dateText(date), time: getPresaleOpenTime(dayjs(date), presaleDays).format(`${t('purchaseMonthDayFormat')} HH:mm`),
  }))
  const pricingOptions = pricings.flatMap(p => p.id == null ? [] : [{ id: p.id, name: pricingName(p), pricingNo: p.pricingNo }])
  const visiblePricings = pricings.filter(p => pricingName(p).toLowerCase().includes(keyword.trim().toLowerCase()))

  return <Fragment>
    <div className="ap-body ap-ts-buy">
      {!store || channel === RecommendChannel.GROUP_BUY ? <div className="ap-empty">
        <div className="ap-empty-title">{t(!store ? 'purchaseStoreMissing' : 'timeSlotDeliveryOnly')}</div>
        <div className="ap-empty-sub">{t(!store ? 'purchaseReselectStore' : 'timeSlotDeliveryReturn')}</div>
      </div> : loading ? <div className="ap-empty-tip">{t('timeSlotLoading')}</div> : failed ? <div className="ap-empty">
        <div className="ap-empty-title">{t('timeSlotPlansLoadFailed')}</div>
        <button type="button" className="ap-retry" onClick={() => void loadPricings()}>{t('retry')}</button>
      </div> : !pricings.length ? <div className="ap-empty">
        <div className="ap-empty-title">{t('timeSlotEmptyTitle')}</div>
        <div className="ap-empty-sub">{t('timeSlotEmptyDescription')}</div>
      </div> : <>
        <MerchantPricingSwitcher options={pricingOptions} selectedId={selectedId} onSelect={handleSelectPricing}
          onDefaultSelect={applyPricing} onOpenAll={() => setSelectorOpen(true)}
          memoryKey={`merchant:timeslot-pricing:${backendBrand}:${store.storeCode}`}
          preview={{ channel: 1, algoType: AlgorithmType.TIME_SLOT_AD, brand: backendBrand,
            exampleImg: selected?.exampleImg, businessChannel: adBusinessChannel(selected ?? {}) }} />
        {selected && <>
          <section className="ap-traffic-section ap-ad-purchase-section" aria-label={t('timeSlotChooseSlots')}>
            <div className="ap-ad-purchase-section-head"><div>
              <div className="ap-traffic-section-title">{t('timeSlotChooseSlots')}</div>
              <div className="ap-traffic-section-desc">{t('timeSlotSlotsNote')}</div>
            </div><span className="ap-sec-sub">{store.storeName}</span></div>
            <div className="ap-traffic-tiers ap-ts-slots">
              {slots.map(slot => {
                const discounted = slot.discountEnabled && Number(slot.discount) > 0 && Number(slot.discount) < 10
                const limited = discounted && slot.discountTimeMode === 'limited'
                return <button key={slot.slotKey} type="button"
                  className={`ap-traffic-tier ap-ts-slot${selectedSlots.includes(slot.slotKey) ? ' is-active' : ''}`}
                  aria-pressed={selectedSlots.includes(slot.slotKey)} onClick={() => setSelectedSlots(current => current.includes(slot.slotKey)
                    ? current.filter(key => key !== slot.slotKey) : [...current, slot.slotKey])}>
                  <span className="ap-ts-slot-head"><b>{slot.slotName}</b>
                    {discounted && <MerchantDiscountBadge discount={Number(slot.discount)} limited={limited} />}
                  </span>
                  <span className="ap-ts-slot-time">{slot.startTime && slot.endTime ? `${slot.startTime}–${slot.endTime}` : t('timeSlotTimeFromPricing')}</span>
                  <span className="ap-ts-slot-price"><em>MOP {money(slotPrice(slot))}<i>{t('timeSlotPerDay')}</i></em></span>
                  {discounted && <del className="ap-purchase-original-price">MOP {money(Number(slot.price ?? 0))}</del>}
                  {limited && <MerchantDiscountDate startDate={slot.discountStartDate ?? undefined} endDate={slot.discountEndDate ?? undefined} />}
                  {selectedSlots.includes(slot.slotKey) && <strong className="ap-traffic-tier-check" aria-hidden="true">✓</strong>}
                </button>
              })}
            </div>
            {!slots.length && <div className="ap-empty-tip">{t('timeSlotNoSlots')}</div>}
          </section>
          {tiers.length > 0 && <div className="ap-revive-discount">
            <div className="ap-revive-discount-list">{tiers.map(item => <span key={item.minDays}
              className={tier?.minDays === item.minDays ? 'is-active' : ''}>{t('timeSlotDayTier', { count: item.minDays, discount: item.discount })}</span>)}</div>
          </div>}
          <section className="ap-traffic-section ap-ad-purchase-section" aria-label={t('purchaseChooseDates')}>
            <div className="ap-ad-purchase-section-head"><div>
              <div className="ap-traffic-section-title">{t('purchaseChooseDates')}</div>
              <div className="ap-traffic-section-desc">{t('timeSlotSellableUntil', { date: dateText(lastDate), count: selectedDates.length })}</div>
            </div><button type="button" className="ap-ts-text-button" onClick={() => setBatchOpen(true)}>{t('purchaseBatch')}</button></div>
            {purchasedLoading ? <div className="ap-empty-tip">{t('timeSlotPurchasedLoading')}</div> : purchasedFailed ? <div className="ap-empty">
              <div className="ap-empty-title">{t('timeSlotPurchasedFailed')}</div><div className="ap-empty-sub">{t('timeSlotPurchasedRetryNote')}</div>
              <button type="button" className="ap-retry" onClick={() => setPurchasedRetry(current => current + 1)}>{t('retry')}</button>
            </div> : <MerchantTimeSlotCalendar key={selectedId} presaleDays={presaleDays} selectedDates={selectedDates}
              unavailableLabel={unavailableLabel} onToggleDate={handleToggleDate} onPresaleClick={handlePresale} />}
            {invalidDates && <div className="ap-revive-warn">{t('timeSlotInvalidSelection')}</div>}
          </section>
        </>}
        <div className={`ap-revive-bottom-bar${insufficient ? ' has-warn' : ''}`}>
          <div className="ap-revive-bottom-info"><div className="ap-revive-bottom-total">{selectionReady ? `MOP ${money(payable)}` : '--'}</div>
            <div className={insufficient ? 'ap-revive-bottom-warn' : 'ap-revive-bottom-sub'}>{insufficient ? t('timeSlotInsufficient')
              : !selectedSlots.length ? t('timeSlotChooseSlots') : !purchaseDays ? t('purchaseReselectDates')
                : invalidDates ? t('timeSlotReselect') : t('timeSlotSelectionAmount', { count: purchaseDays, slots: selectedSlots.length })}</div></div>
          <button type="button" className="ap-ad-detail-button" disabled={selectedSlots.length === 0 && selectedDates.length === 0} onClick={() => setDetailOpen(true)}>明細</button>
          <button type="button" className="ap-adcard-btn is-primary" disabled={!selectionReady || insufficient || submitting}
            onClick={handlePreviewOrder}>{purchaseText.confirmOrder}</button>
        </div>
      </>}
    </div>
    <MerchantBottomSheet open={selectorOpen} title={t('purchaseChoosePlan')} onClose={() => setSelectorOpen(false)}>
      <input className="ap-revive-search" aria-label={t('purchaseSearchPlan')} placeholder={t('purchaseSearchPlan')} value={keyword} onChange={event => setKeyword(event.target.value)} />
      <div className="ap-revive-options">{visiblePricings.map(p => <button key={p.id} type="button"
        className={`ap-revive-option${p.id === selectedId ? ' is-active' : ''}`} aria-pressed={p.id === selectedId}
        onClick={() => p.id != null && handleSelectPricing(p.id)}>
        <MerchantAdChoice name={pricingName(p)} idSuffix={adIdSuffix(p)} businessChannel={adBusinessChannel(p)} selected={p.id === selectedId} />
      </button>)}</div>
      {!visiblePricings.length && <div className="ap-empty-tip">{t('purchaseNoMatchingPlan')}</div>}
    </MerchantBottomSheet>
    <MerchantBottomSheet open={pendingId != null} title={t('purchaseSwitchPlanTitle')} onClose={() => setPendingId(null)}
      footer={<div className="ap-sheet-actions"><button type="button" className="ap-adcard-btn" onClick={() => setPendingId(null)}>{t('common:cancel')}</button>
        <button type="button" className="ap-adcard-btn is-primary" onClick={() => pendingId != null && applyPricing(pendingId)}>{t('purchaseConfirmSwitch')}</button></div>}>
      <div className="ap-revive-confirm-text">{t('purchaseSwitchClearsSlots')}</div>
    </MerchantBottomSheet>
    {batchOpen && <MerchantDateRangeSheet
      mode="paged"
      minDate={today}
      maxDate={lastDate}
      initialFrom={batchStart || undefined}
      initialTo={batchEnd || undefined}
      allowExcludedDates excludedWeekdays={restDays}
      title="批量添加投放日期"
      confirmText={t('purchaseAddCalendar')}
      onClose={() => setBatchOpen(false)}
      onConfirm={handleBatchRange}
      extra={<ExcludedWeekdayPicker variant="mobile" value={restDays} onChange={setRestDays} />}
    />}
    <MerchantBottomSheet open={detailOpen} title="已選明細" onClose={() => setDetailOpen(false)}
      footer={<div className="ap-sheet-actions">
        <button type="button" className="ap-adcard-btn" disabled={selectedSlots.length === 0 && selectedDates.length === 0}
          onClick={() => { setSelectedSlots([]); setSelectedDates([]); setGiftUsed(0) }}>清空</button>
        <button type="button" className="ap-adcard-btn is-primary" disabled={!selectionReady || insufficient || submitting}
          onClick={() => { setDetailOpen(false); handlePreviewOrder() }}>{purchaseText.confirmOrder}</button>
      </div>}>
      {selectedItems.length > 0 ? <div className="ap-gsb-summary-list">
        {selectedItems.map(item => <div className="ap-gsb-summary-card" key={item.slotKey}>
          <div className="ap-gsb-summary-head"><b>{slots.find(slot => slot.slotKey === item.slotKey)?.slotName ?? item.slotKey}</b>
            <button type="button" onClick={() => setSelectedSlots(current => current.filter(key => key !== item.slotKey))}>移除</button>
          </div>
          <MerchantPurchaseDates dates={item.dates} formatDate={dateText} onRemove={handleToggleDate} />
          <div className="ap-gsb-summary-total"><span>{t('purchaseDays', { count: item.dates.length })}</span>
            <b>MOP {money(slotPrice(slots.find(slot => slot.slotKey === item.slotKey) ?? { price: 0 } as AdTimeSlotItem) * item.dates.length)}</b></div>
        </div>)}
      </div> : <div className="ap-empty-tip">暫無已選時段</div>}
    </MerchantBottomSheet>
    <MerchantBottomSheet open={sheetOpen} title={purchaseText.confirmOrder} className="ap-ts-order-sheet" closeDisabled={submitting} onClose={() => setSheetOpen(false)}
      footer={<button type="button" className="ap-buy-submit" disabled={submitting || !selectionReady || insufficient}
        onClick={() => void handleSubmitOrder()}>{submitting ? purchaseText.submitting : purchaseText.confirmPurchase}</button>}>
      <div className="ap-buy-sheet-row"><span>{t('purchaseAdName')}</span><b>{selected ? pricingName(selected) : '--'}</b></div>
      <div className="ap-buy-sheet-row"><span>{t('purchaseBizChannel')}</span><b>{adBusinessChannel(selected ?? {})}</b></div>
      <div className="ap-buy-sheet-row"><span>{t('purchaseStore')}</span><b>{store?.storeName}</b></div>
      <div className="ap-buy-sheet-row"><span>{t('timeSlotDayCountLabel')}</span><b>{t('purchaseDays', { count: purchaseDays })}</b></div>
      <div className="ap-buy-sheet-row"><span>{t('timeSlotCellCountLabel')}</span><b>{t('timeSlotCells', { count: cellCount })}</b></div>
      {selectedItems.map(item => <div key={`${item.slotKey}:${item.dates.join(',')}`} className="ap-ts-cart-item">
        <div className="ap-sheet-section-title">{slots.find(slot => slot.slotKey === item.slotKey)?.slotName}</div>
        <div className="ap-sheet-date-chips">{item.dates.map(date => <span key={date}>{dateText(date)}</span>)}</div>
      </div>)}
      <div className="ap-sheet-section"><div className="ap-sheet-section-title">{t('timeSlotGiftLabel')}</div>
        <div className="ap-revive-gift-input"><span>{t('timeSlotAvailableCells', { countText: giftBalance == null ? '--' : giftBalance })}</span>
          <input type="number" inputMode="numeric" min={0} max={maxGift} step={1} disabled={maxGift <= 0} value={effectiveGift}
            aria-label={t('timeSlotGiftLabel')} onChange={event => setGiftUsed(Math.min(maxGift, Math.max(0, Math.trunc(Number(event.target.value) || 0))))} /></div>
        <div className="ap-traffic-section-desc ap-ts-calendar-note">{t('timeSlotGiftCellsNote')}</div>
      </div>
      <div className="ap-sheet-section">
        <div className="ap-buy-sheet-row"><span>{t('purchaseOriginalAmount')}</span><b>MOP {money(original)}</b></div>
        <div className="ap-buy-sheet-row"><span>{t('timeSlotSlotDiscount')}</span><b>− MOP {money(round2(original - slotTotal))}</b></div>
        <div className="ap-buy-sheet-row"><span>{t('timeSlotDaysDiscount')}{tier ? t('timeSlotDiscountBrackets', { discount: tier.discount }) : ''}</span><b>− MOP {money(round2(slotTotal - discounted))}</b></div>
        {deduction > 0 && <div className="ap-buy-sheet-row"><span>{t('timeSlotGiftDiscount')}</span><b>− MOP {money(deduction)}</b></div>}
        <div className="ap-buy-sheet-row"><span>{t('timeSlotEstimatedPayable')}</span><b className="ap-sheet-total">MOP {money(payable)}</b></div>
        <div className="ap-buy-sheet-row"><span>{t('timeSlotPromoBalance')}</span><b>{balance == null ? '--' : `MOP ${money(balance)}`}</b></div>
      </div>
      {selected?.refundEnabled === 2 && <div className="ap-revive-no-refund">{t('timeSlotNoRefund')}</div>}
      {selected?.refundEnabled !== 2 && cancelFeeTiers.length > 0 && <div className="ap-sheet-section">
        <div className="ap-sheet-section-title">{t('timeSlotCancelRules')}</div>
        {cancelFeeTiers.map(item => <div key={item.remainDays} className="ap-sheet-rule-line">{t('timeSlotCancelRule', { days: item.remainDays, ratio: item.ratio })}</div>)}
      </div>}
      {insufficient && <div className="ap-revive-warn">{t('timeSlotInsufficient')}</div>}
    </MerchantBottomSheet>
    {toastNode}
  </Fragment>
}
