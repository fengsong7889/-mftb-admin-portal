/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import { CalendarOutlined, GiftOutlined, ShopOutlined } from '@ant-design/icons'
import { useTranslation } from 'react-i18next'
import { readTextArray } from '@/i18n'
import dayjs from 'dayjs'
import {
  fetchAdNewStoreInventory, placeAdNewStoreOrder, setAdSalesListContext,
  type AdAlgorithm, type AdNewStoreInventoryVO,
} from '@/api/adPromotion'
import { AlgorithmType, RecommendChannel } from '@mftb/contracts/recommendConstants'
import { UI_TO_BACKEND_BRAND } from '../_shared/ad-promotion/gridConstants'
import { MerchantAdChoice, MerchantAdPreview, MerchantAdResult } from './AdExampleBanner'
import MerchantBottomSheet from './MerchantBottomSheet'
import MerchantDateRangeSheet from './MerchantDateRangeSheet'
import MerchantTimeSlotCalendar from './MerchantTimeSlotCalendar'
import { adBusinessChannel } from './adCatalog'
import { readCurrentStore } from './MerchantStorePicker'
import { useMerchant } from './merchantContext'
import { readableRequestError } from './merchantPurchaseGuards'
import { useAppToast } from './useAppToast'
import type { MobileNavApi, MerchantScreen } from './nav'

interface MerchantNewStoreBuyProps {
  algoId: number
  algoName: string
  algorithms?: AdAlgorithm[]
  channel: number
  nav: MobileNavApi<MerchantScreen>
}
interface SubmittedOrder {
  orderNo: string
  dates: string[]
}
const daysValue = (value: number | undefined) => Math.max(0, Math.trunc(Number(value) || 0))

/** 新店广告沿用已有赠送查询和零金额下单，只独立呈现免费选购动线，不引入定价或推广金支付。 */
export default function MerchantNewStoreBuy({ algoId, algoName, algorithms = [], channel, nav }: MerchantNewStoreBuyProps) {
  const { t } = useTranslation('merchantApp')
  const weekdays = readTextArray(t, 'purchaseWeekdays', 'merchantApp.purchaseWeekdays')
  const dateText = (date: string) => dayjs(date).format(t(dayjs(date).year() === dayjs().year() ? 'purchaseMonthDayFormat' : 'purchaseFullDateFormat'))
  const { brand, store: contextStore } = useMerchant()
  const [store] = useState(() => readCurrentStore() ?? contextStore)
  const backendBrand = UI_TO_BACKEND_BRAND[brand ?? 'mfood']
  const { showToast, toastNode } = useAppToast()
  const [inventory, setInventory] = useState<AdNewStoreInventoryVO | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadFailure, setLoadFailure] = useState<unknown>(null)
  const loadError = loadFailure ? readableRequestError(loadFailure, t('newStoreGiftLoadFailed')) : ''
  const [selectedDates, setSelectedDates] = useState<string[]>([])
  const [selectorOpen, setSelectorOpen] = useState(false)
  const [keyword, setKeyword] = useState('')
  const [pendingAlgoId, setPendingAlgoId] = useState<number | null>(null)
  const [batchOpen, setBatchOpen] = useState(false)
  const [batchStart, setBatchStart] = useState('')
  const [batchEnd, setBatchEnd] = useState('')
  const [restDays, setRestDays] = useState<number[]>([])
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [submitted, setSubmitted] = useState<SubmittedOrder | null>(null)
  const requestSeq = useRef(0)
  const submittingRef = useRef(false)

  useEffect(() => {
    setAdSalesListContext({ salesChannel: channel === RecommendChannel.GROUP_BUY ? 2 : 1 })
    return () => setAdSalesListContext(null)
  }, [channel])

  const loadInventory = useCallback(async () => {
    const requestId = ++requestSeq.current
    setSelectedDates([])
    setLoading(true)
    setLoadFailure(null)
    setInventory(null)
    if (!store) { setLoading(false); return }
    try {
      const result = await fetchAdNewStoreInventory(algoId, store.storeCode)
      if (requestId === requestSeq.current) setInventory(result)
    } catch (error) {
      if (requestId === requestSeq.current) setLoadFailure(error)
    } finally {
      if (requestId === requestSeq.current) setLoading(false)
    }
  }, [algoId, store])
  useEffect(() => {
    void loadInventory()
    return () => { requestSeq.current += 1 }
  }, [loadInventory])

  const plans = algorithms.filter((item): item is AdAlgorithm & { id: number } => item.id != null && item.algoType === AlgorithmType.NEW_STORE_AD)
  const selectedPlan = plans.find(item => item.id === algoId)
  const planName = inventory?.algoName || selectedPlan?.algoName || algoName || t('newStoreName')
  const businessChannel = adBusinessChannel(selectedPlan?.channel != null ? selectedPlan : { channel })
  const visiblePlans = plans.filter(item => item.algoName.toLowerCase().includes(keyword.trim().toLowerCase()))
  const totalDays = daysValue(inventory?.totalGiftDays)
  const usedDays = daysValue(inventory?.usedGiftDays)
  const remainingDays = daysValue(inventory?.remainingGiftDays)
  const today = dayjs().format('YYYY-MM-DD')
  // 新店没有预售或逐日库存：日期上限只取服务端赠送有效期，缺失时不补造固定窗口。
  const expireDate = inventory?.expireDate && dayjs(inventory.expireDate).isValid()
    ? dayjs(inventory.expireDate).format('YYYY-MM-DD') : null
  const windowReady = !!expireDate && expireDate >= today
  const eligible = !!inventory && remainingDays > 0 && windowReady && !loading && !loadError
  const selectedValid = selectedDates.length > 0 && selectedDates.length <= remainingDays
    && selectedDates.every(date => date >= today && !!expireDate && date <= expireDate)
  const canConfirm = eligible && selectedValid
  const windowDays = expireDate ? Math.max(1, dayjs(expireDate).diff(dayjs(today), 'day') + 1) : 1
  const unavailableTitle = remainingDays <= 0
    ? totalDays > 0 && usedDays >= totalDays ? t('newStoreGiftExhausted') : t('newStoreGiftUnavailable')
    : !expireDate ? t('newStoreExpireMissing') : t('newStoreGiftExpired')
  const unavailableNote = remainingDays <= 0 ? t('newStoreGiftContact')
    : t('newStoreExpireContact')

  const applyPlan = (id: number) => {
    const plan = plans.find(item => item.id === id)
    if (!plan) return
    nav.replace({ key: 'buy', algoType: AlgorithmType.NEW_STORE_AD, algoId: id,
      algoName: plan.algoName, channel, algorithms: plans })
  }
  const handleSelectPlan = (id: number) => {
    setSelectorOpen(false)
    if (id === algoId) return
    if (selectedDates.length) { setPendingAlgoId(id); return }
    applyPlan(id)
  }
  const handleToggleDate = (date: string) => {
    if (selectedDates.includes(date)) { setSelectedDates(current => current.filter(value => value !== date)); return }
    if (!eligible || !expireDate || date < today || date > expireDate) return
    if (selectedDates.length >= remainingDays) { showToast(t('newStoreMaxDaysWarn', { count: remainingDays })); return }
    setSelectedDates(current => [...current, date].sort())
  }
  const handleBatchRange = (from: string, to: string) => {
    if (!eligible || !expireDate || from < today || to > expireDate || from > to) {
      showToast(t('newStoreBatchDateInvalid')); return
    }
    const dates: string[] = []
    for (let date = dayjs(from); !date.isAfter(dayjs(to), 'day'); date = date.add(1, 'day')) {
      if (!restDays.includes(date.day())) dates.push(date.format('YYYY-MM-DD'))
    }
    if (!dates.length) { showToast(t('purchaseNoDatesToAdd')); return }
    const combined = [...new Set([...selectedDates, ...dates])].sort()
    if (combined.length > remainingDays) {
      showToast(t('newStoreBatchOverLimit', { count: combined.length, max: remainingDays })); return
    }
    setSelectedDates(combined)
    setBatchStart(from)
    setBatchEnd(to)
    setBatchOpen(false)
    showToast(t('purchaseSelectedDays', { count: combined.length }), 'success')
  }
  const handleOpenConfirm = () => {
    if (!canConfirm) return
    if (!store?.groupCode) { showToast(t('purchaseGroupMissing'), 'fail'); return }
    setConfirmOpen(true)
  }
  const handleSubmit = async () => {
    if (submittingRef.current || !canConfirm || !store?.groupCode) return
    if (selectedDates.some(date => date < dayjs().format('YYYY-MM-DD') || !expireDate || date > expireDate)) {
      showToast(t('purchaseDatesExpired')); return
    }
    // 这里只做 UX 防重与范围检查；赠送余额、日期重复、门店归属及最终扣减仍由后端重验。
    submittingRef.current = true
    setSubmitting(true)
    const dates = [...selectedDates]
    try {
      const order = await placeAdNewStoreOrder({
        algoId, groupCode: store.groupCode, storeCode: store.storeCode,
        giftDays: dates.length, cells: dates.map(bizDate => ({ bizDate })),
      })
      setSubmitted({ orderNo: order.orderNo, dates })
      setConfirmOpen(false)
    } catch (error) {
      showToast(readableRequestError(error, t('purchaseOrderFailed')), 'fail')
    } finally {
      submittingRef.current = false
      setSubmitting(false)
    }
  }

  if (submitted) return <Fragment>
    <div className="ap-body">
      <MerchantAdResult description={t('newStoreSuccessUsage', { count: submitted.dates.length })}
        onView={() => nav.push({ key: 'orderDetail', orderNo: submitted.orderNo })}
        onContinue={() => { setSubmitted(null); setSelectedDates([]); setBatchStart(''); setBatchEnd(''); void loadInventory() }}
        onDone={() => nav.reset({ key: 'home' })}>
          <div className="ap-buy-sheet-row"><span>{t('purchaseAdName')}</span><b>{planName}</b></div>
          <div className="ap-buy-sheet-row"><span>{t('purchaseStore')}</span><b>{store?.storeName}</b></div>
          <div className="ap-buy-sheet-row"><span>{t('purchaseOrderNumber')}</span><b>{submitted.orderNo}</b></div>
          <div className="ap-buy-sheet-row"><span>{t('purchasePaidAmount')}</span><b className="ap-sheet-total">MOP 0.00</b></div>
          <div className="ap-sheet-date-chips">{submitted.dates.map(date => <span key={date}>{dateText(date)}</span>)}</div>
      </MerchantAdResult>
    </div>
    {toastNode}
  </Fragment>

  return <Fragment>
    <div className="ap-body ap-newstore-buy">
      {!store ? <div className="ap-empty">
        <div className="ap-empty-icon"><ShopOutlined aria-hidden="true" /></div>
        <div className="ap-empty-title">{t('purchaseStoreMissing')}</div>
        <div className="ap-empty-sub">{t('purchaseStoreLoginNotice')}</div>
      </div> : <>
        <MerchantAdPreview channel={channel === RecommendChannel.GROUP_BUY ? 2 : 1}
          algoType={AlgorithmType.NEW_STORE_AD} brand={backendBrand} name={planName}
          businessChannel={businessChannel} showPricingNo={false}
          onOpenPlans={plans.length > 1 ? () => setSelectorOpen(true) : undefined} />
        {loading ? <div className="ap-empty-tip">{t('newStoreGiftLoading')}</div> : loadError ? <div className="ap-empty" role="alert">
          <div className="ap-empty-title">{t('newStoreGiftLoadFailedTitle')}</div>
          <div className="ap-empty-sub">{loadError}</div>
          <button type="button" className="ap-retry" onClick={() => void loadInventory()}>{t('retry')}</button>
        </div> : <>
          <section className="ap-traffic-section ap-ad-purchase-section ap-newstore-benefits" aria-label={t('newStoreBenefitsTitle')}>
            <div className="ap-ad-purchase-section-head">
              <div><div className="ap-traffic-section-title">{t('newStoreBenefitsTitle')}</div>
                <div className="ap-traffic-section-desc">{t('newStoreBenefitsDescription')}</div></div>
              <span className="ap-newstore-free-badge"><GiftOutlined aria-hidden="true" />{t('newStoreFreeTag')}</span>
            </div>
            <div className="ap-newstore-gift-values">
              <div className="is-available"><span>{t('newStoreGiftAvailable')}</span><b>{remainingDays}<i>{t('adSales:dayUnitCount')}</i></b></div>
              <div><span>{t('newStoreGiftUsed')}</span><b>{usedDays}<i>{t('adSales:dayUnitCount')}</i></b></div>
              <div><span>{t('newStoreGiftTotal')}</span><b>{totalDays}<i>{t('adSales:dayUnitCount')}</i></b></div>
            </div>
            <div className="ap-newstore-benefit-note"><CalendarOutlined aria-hidden="true" />
              <span>{t('purchaseGiftExpireDate')} <b>{expireDate ? dayjs(expireDate).format(t('purchaseFullDateFormat')) : t('purchasePending')}</b></span>
            </div>
            <div className="ap-newstore-benefit-note"><ShopOutlined aria-hidden="true" /><span>{store.storeName}</span></div>
          </section>
          <section className="ap-traffic-section ap-ad-purchase-section" aria-label={t('purchaseChooseDates')}>
            <div className="ap-ad-purchase-section-head"><div>
              <div className="ap-traffic-section-title">{t('purchaseChooseDates')}</div>
              <div className="ap-traffic-section-desc">{eligible && expireDate ? t('newStoreAvailableUntil', { date: dateText(expireDate), count: selectedDates.length }) : t('newStoreGiftCheckFirst')}</div>
            </div><button type="button" className="ap-ts-text-button" disabled={!eligible} onClick={() => setBatchOpen(true)}>{t('purchaseBatch')}</button></div>
            {eligible ? <>
              <MerchantTimeSlotCalendar presaleDays={windowDays} showPresaleDates={false}
                selectedDates={selectedDates} onToggleDate={handleToggleDate} onPresaleClick={() => undefined}
                unavailableLabel={date => selectedDates.length >= remainingDays && !selectedDates.includes(date) ? t('purchaseUnselectable') : null}
                note={t('newStoreCapacityNote', { count: remainingDays })} />
              {selectedDates.length >= remainingDays && <div className="ap-newstore-selection-note">{t('newStoreCapacityReached')}</div>}
              {selectedDates.length > 0 && <div className="ap-revive-selected">
                <div className="ap-revive-selected-head"><span>{t('purchaseSelectedDays', { count: selectedDates.length })}</span>
                  <button type="button" onClick={() => setSelectedDates([])}>{t('purchaseClear')}</button></div>
                <div className="ap-revive-selected-chips">{selectedDates.map(date => <button type="button" key={date}
                  onClick={() => handleToggleDate(date)}>{dateText(date)} ×</button>)}</div>
              </div>}
            </> : <div className="ap-empty"><div className="ap-empty-title">{unavailableTitle}</div>
              <div className="ap-empty-sub">{unavailableNote}</div>
              <button type="button" className="ap-retry" onClick={() => void loadInventory()}>{t('newStoreGiftRefresh')}</button></div>}
          </section>
        </>}
        <div className="ap-revive-bottom-bar">
          <div className="ap-revive-bottom-info"><div className="ap-revive-bottom-total">{selectedDates.length ? t('purchaseSelectedDays', { count: selectedDates.length }) : t('purchaseGiftDeduction')}</div>
            <div className="ap-revive-bottom-sub">{loading ? t('newStoreGiftLoadingShort') : loadError ? t('newStoreGiftReload') : !eligible ? unavailableTitle
              : selectedDates.length ? t('newStoreAvailableDays', { count: remainingDays }) : t('newStoreIdleFooter', { count: remainingDays })}</div></div>
          <button type="button" className="ap-adcard-btn is-primary" disabled={!canConfirm} onClick={handleOpenConfirm}>{t('purchaseConfirmOrder')}</button>
        </div>
      </>}
    </div>
    <MerchantBottomSheet open={selectorOpen} title={t('purchaseChoosePlan')} onClose={() => setSelectorOpen(false)}>
      <input className="ap-revive-search" aria-label={t('purchaseSearchPlan')} placeholder={t('purchaseSearchPlan')} value={keyword} onChange={event => setKeyword(event.target.value)} />
      <div className="ap-revive-options">{visiblePlans.map(plan => <button type="button" key={plan.id}
        className={`ap-revive-option${plan.id === algoId ? ' is-active' : ''}`} aria-pressed={plan.id === algoId}
        onClick={() => handleSelectPlan(plan.id)}>
        <MerchantAdChoice name={plan.algoName} idSuffix="" showId={false}
          businessChannel={adBusinessChannel(plan)} selected={plan.id === algoId} />
      </button>)}</div>
      {!visiblePlans.length && <div className="ap-empty-tip">{t('purchaseNoMatchingPlan')}</div>}
    </MerchantBottomSheet>
    <MerchantBottomSheet open={pendingAlgoId != null} title={t('purchaseSwitchPlanTitle')} onClose={() => setPendingAlgoId(null)}
      footer={<div className="ap-sheet-actions"><button type="button" className="ap-adcard-btn" onClick={() => setPendingAlgoId(null)}>{t('common:cancel')}</button>
        <button type="button" className="ap-adcard-btn is-primary" onClick={() => pendingAlgoId != null && applyPlan(pendingAlgoId)}>{t('purchaseConfirmSwitch')}</button></div>}>
      <div className="ap-revive-confirm-text">{t('purchaseSwitchClearsDates')}</div>
    </MerchantBottomSheet>
    {batchOpen && expireDate && <MerchantDateRangeSheet mode="paged" minDate={today} maxDate={expireDate}
      initialFrom={batchStart || today} initialTo={batchEnd || undefined} title={t('purchaseBatchTitle')} confirmText={t('purchaseAddCalendar')}
      onClose={() => setBatchOpen(false)} onConfirm={handleBatchRange}
      extra={<div className="ap-ts-rest-block"><div className="ap-sheet-section-title">{t('purchaseRestDays')}</div>
        <div className="ap-ts-rest-days">{weekdays.map((label, index) => <button type="button" key={label}
          className={`ap-adcard-btn${restDays.includes(index) ? ' is-primary' : ''}`} aria-pressed={restDays.includes(index)}
          onClick={() => setRestDays(current => current.includes(index) ? current.filter(day => day !== index) : [...current, index])}>{label}</button>)}</div>
        <div className="ap-traffic-section-desc ap-ts-calendar-note">{t('newStoreBatchNote', { count: remainingDays })}</div>
      </div>} />}
    <MerchantBottomSheet open={confirmOpen} title={t('purchaseConfirmOrder')} className="ap-ts-order-sheet" closeDisabled={submitting}
      onClose={() => setConfirmOpen(false)} footer={<button type="button" className="ap-buy-submit" disabled={submitting || !canConfirm}
        onClick={() => void handleSubmit()}>{submitting ? t('purchaseSubmitting') : t('purchaseConfirmSubmit')}</button>}>
      <div className="ap-buy-sheet-row"><span>{t('purchaseAdName')}</span><b>{planName}</b></div>
      <div className="ap-buy-sheet-row"><span>{t('purchaseAdType')}</span><b>{t('newStoreName')}</b></div>
      <div className="ap-buy-sheet-row"><span>{t('purchaseBizChannel')}</span><b>{businessChannel}</b></div>
      <div className="ap-buy-sheet-row"><span>{t('purchaseStore')}</span><b>{store?.storeName}</b></div>
      <div className="ap-buy-sheet-row"><span>{t('timeSlotDayCountLabel')}</span><b>{t('purchaseDays', { count: selectedDates.length })}</b></div>
      <div className="ap-sheet-date-chips">{selectedDates.map(date => <span key={date}>{dateText(date)}</span>)}</div>
      <div className="ap-sheet-section"><div className="ap-sheet-section-title">{t('purchaseGiftDeduction')}</div>
        <div className="ap-buy-sheet-row"><span>{t('purchaseGiftAvailableDays')}</span><b>{t('purchaseDays', { count: remainingDays })}</b></div>
        <div className="ap-buy-sheet-row"><span>{t('purchaseGiftUse')}</span><b>{t('purchaseDays', { count: selectedDates.length })}</b></div>
        <div className="ap-buy-sheet-row"><span>{t('purchaseGiftProjectedRemaining')}</span><b>{t('purchaseDays', { count: Math.max(0, remainingDays - selectedDates.length) })}</b></div>
        <div className="ap-buy-sheet-row"><span>{t('purchaseGiftExpireDate')}</span><b>{expireDate ? dayjs(expireDate).format(t('purchaseFullDateFormat')) : '--'}</b></div>
      </div>
      <div className="ap-sheet-section"><div className="ap-buy-sheet-row"><span>{t('purchasePayableAmount')}</span><b className="ap-sheet-total">MOP 0.00</b></div>
        <div className="ap-newstore-selection-note">{t('newStoreGiftUsageNote')}</div></div>
    </MerchantBottomSheet>
    {toastNode}
  </Fragment>
}
