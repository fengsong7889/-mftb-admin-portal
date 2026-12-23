/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { message } from 'antd'
import dayjs from 'dayjs'
import { useTranslation } from 'react-i18next'
import AdPromotionBalanceLabel from '../_shared/ad-promotion/AdPromotionBalanceLabel'
import {
  fetchAdReviveInventory,
  fetchAdRevivePricingList,
  lockAdReviveCells,
  placeAdReviveOrder,
  setAdSalesListContext,
  unlockAdReviveCells,
  type AdPricingRevive,
  type AdReviveInventoryCell,
  type AdReviveOrderRequest,
} from '@/api/adPromotion'
import { fetchFinAccountBalance } from '@/api/finance'
import { fetchGiftAvailableDays } from '@/api/gift'
import { usePaymentRule } from '@/hooks/usePaymentRule'
import { getSystemRuleValue } from '@/hooks/useSystemRules'
import { AlgorithmType, REGION_LABEL_KEY } from '@mftb/contracts/recommendConstants'
import { UI_TO_BACKEND_BRAND } from '../_shared/ad-promotion/gridConstants'
import {
  DEFAULT_LOCK_SECONDS,
  GIFT_AD_TYPE,
  getPresaleOpenTime,
  parseDayTiers,
} from '../_shared/ad-promotion/dayPickerConstants'
import MerchantBottomSheet from './MerchantBottomSheet'
import MerchantDateRangeSheet, { MerchantPurchaseDates } from './MerchantDateRangeSheet'
import ExcludedWeekdayPicker from '../_shared/ad-promotion/ExcludedWeekdayPicker'
import { useAppToast } from './useAppToast'
import { adBusinessChannel, adIdSuffix } from './adCatalog'
import { useMerchantPurchaseText } from './useMerchantPurchaseText'
import { MerchantAdChoice } from './AdExampleBanner'
import MerchantMonthCalendar from './MerchantMonthCalendar'
import MerchantPricingSwitcher, { type MerchantPricingOption } from './MerchantPricingSwitcher'
import { useMerchant } from './merchantContext'
import { readCurrentStore } from './MerchantStorePicker'
import { showMerchantPurchaseSuccess, type MobileNavApi, type MerchantScreen } from './nav'
import {
  calcReviveQuote,
  filterEligibleRevivePricings,
  parseReviveCancelFeeTiers,
  revivePricingName,
  type ReviveGiftMode,
} from './revivePurchaseRules'

interface MerchantReviveBuyProps {
  nav: MobileNavApi<MerchantScreen>
  algoType: number
  algoId: number
  algoName: string
  /** 后端推荐频道：外卖=2、团购=4 */
  channel: number
}

function formatMop(value: number): string {
  return value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

/** 盘活复苏独立购买页：多定价选择 + 当前商圈日历 + 赠送抵扣 + 加购锁 */
export default function MerchantReviveBuy({ nav, channel, algoId, algoName }: MerchantReviveBuyProps) {
  const { t } = useTranslation()
  const purchaseText = useMerchantPurchaseText()
  const { showToast, toastNode } = useAppToast()
  const { brand, store: contextStore, adCatalog } = useMerchant()
  const [store] = useState(() => readCurrentStore() ?? contextStore)
  const backendBrand = UI_TO_BACKEND_BRAND[brand ?? 'mfood']
  const salesChannel = channel === 4 ? 2 : 1
  const { mode, switchable } = usePaymentRule(GIFT_AD_TYPE)
  const lockSeconds = getSystemRuleValue<number>('ad_click_cart_lock_seconds') || DEFAULT_LOCK_SECONDS

  const [pricings, setPricings] = useState<AdPricingRevive[]>([])
  const [pricingLoading, setPricingLoading] = useState(true)
  const [pricingError, setPricingError] = useState(false)
  const [selectedPricingId, setSelectedPricingId] = useState<number | null>(null)
  const [selectorOpen, setSelectorOpen] = useState(false)
  const [pricingKeyword, setPricingKeyword] = useState('')
  const [pendingPricingId, setPendingPricingId] = useState<number | null>(null)

  const [inventory, setInventory] = useState<Awaited<ReturnType<typeof fetchAdReviveInventory>> | null>(null)
  const [inventoryLoading, setInventoryLoading] = useState(false)
  const [inventoryError, setInventoryError] = useState(false)
  const [selectedDates, setSelectedDates] = useState<string[]>([])
  const [detailOpen, setDetailOpen] = useState(false)
  const [batchOpen, setBatchOpen] = useState(false)
  const [batchStart, setBatchStart] = useState('')
  const [batchEnd, setBatchEnd] = useState('')
  const [restDays, setRestDays] = useState<number[]>([])
  const [balance, setBalance] = useState<number | null>(null)
  const [giftDaysBalance, setGiftDaysBalance] = useState(0)
  const [paymentMode, setPaymentMode] = useState<'promo' | 'gift'>('promo')
  const [giftDaysUsed, setGiftDaysUsed] = useState(0)

  const [sheetOpen, setSheetOpen] = useState(false)
  const [locking, setLocking] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [lockExpireAt, setLockExpireAt] = useState<number | null>(null)
  const [now, setNow] = useState(Date.now())
  const lockRequestRef = useRef<AdReviveOrderRequest | null>(null)
  const lockExpiredRef = useRef(false)
  const inventoryRequestRef = useRef(0)

  useEffect(() => {
    setAdSalesListContext({ salesChannel })
    return () => setAdSalesListContext(null)
  }, [salesChannel])

  const loadPricings = useCallback(async () => {
    setPricingLoading(true)
    setPricingError(false)
    try {
      const result = await fetchAdRevivePricingList({ page: 1, size: 200, brand: backendBrand, status: 1 })
      setPricings(result.records ?? [])
    } catch {
      setPricings([])
      setPricingError(true)
    } finally {
      setPricingLoading(false)
    }
  }, [backendBrand])

  useEffect(() => { void loadPricings() }, [loadPricings])

  const eligiblePricings = useMemo(
    () => filterEligibleRevivePricings(pricings, { brand: backendBrand, channel, store }),
    [pricings, backendBrand, channel, store],
  )
  const selectedPricing = useMemo(
    () => eligiblePricings.find((item) => item.id === selectedPricingId) ?? null,
    [eligiblePricings, selectedPricingId],
  )
  const pricingMemoryKey = `merchant:revive-pricing:${backendBrand}:${channel}:${store?.id ?? store?.storeCode ?? 'unknown'}`
  const pricingOptions = useMemo<MerchantPricingOption[]>(() => eligiblePricings.flatMap((pricing) => (
    pricing.id == null
      ? []
      : [{ id: pricing.id, name: revivePricingName(pricing), pricingNo: pricing.pricingNo }]
  )), [eligiblePricings])

  const loadInventory = useCallback(async (clearDates: boolean) => {
    const requestId = ++inventoryRequestRef.current
    if (!selectedPricing?.id || !store?.storeCode || store.region == null) {
      setInventory(null)
      return
    }
    setInventoryLoading(true)
    setInventoryError(false)
    try {
      const result = await fetchAdReviveInventory(
        selectedPricing.algoId,
        store.storeCode,
        store.groupCode,
        channel,
        selectedPricing.id,
      )
      if (requestId !== inventoryRequestRef.current) return
      setInventory(result)
      if (clearDates) {
        setSelectedDates([])
        setGiftDaysUsed(0)
      }
    } catch {
      if (requestId !== inventoryRequestRef.current) return
      setInventory(null)
      setInventoryError(true)
    } finally {
      if (requestId === inventoryRequestRef.current) setInventoryLoading(false)
    }
  }, [channel, selectedPricing?.algoId, selectedPricing?.id, store?.groupCode, store?.region, store?.storeCode])

  useEffect(() => { void loadInventory(true) }, [loadInventory])

  const loadAccount = useCallback(async () => {
    if (!store?.groupCode || store.id == null) {
      setBalance(null)
      setGiftDaysBalance(0)
      return
    }
    const [balanceResult, giftResult] = await Promise.allSettled([
      fetchFinAccountBalance(store.groupCode, backendBrand),
      fetchGiftAvailableDays(store.id, GIFT_AD_TYPE),
    ])
    setBalance(balanceResult.status === 'fulfilled' && balanceResult.value
      ? Number(balanceResult.value.virtualBalance)
      : null)
    setGiftDaysBalance(giftResult.status === 'fulfilled' ? giftResult.value : 0)
  }, [backendBrand, store?.groupCode, store?.id])

  useEffect(() => { void loadAccount() }, [loadAccount])

  const regionLabel = store?.region != null && REGION_LABEL_KEY[store.region]
    ? t(`translation:${REGION_LABEL_KEY[store.region]}`)
    : ''
  const regionCells = useMemo(
    () => (inventory?.cells ?? []).filter((cell) => cell.region === store?.region) as AdReviveInventoryCell[],
    [inventory?.cells, store?.region],
  )
  const cellMap = useMemo(() => {
    const map = new Map<string, AdReviveInventoryCell>()
    regionCells.forEach((cell) => map.set(cell.bizDate, cell))
    return map
  }, [regionCells])
  const dayTiers = useMemo(
    () => parseDayTiers(selectedPricing?.discountTiers ?? inventory?.discountTiers),
    [selectedPricing?.discountTiers, inventory?.discountTiers],
  )
  const originalTotal = useMemo(
    () => selectedDates.reduce((sum, date) => sum + Number(cellMap.get(date)?.dailyPrice ?? 0), 0),
    [cellMap, selectedDates],
  )
  const giftMode: ReviveGiftMode = mode === 'gift_only' || (switchable && paymentMode === 'gift')
    ? 'auto'
    : mode === 'promo_only' || (switchable && paymentMode === 'promo')
      ? 'none'
      : 'manual'
  const quote = useMemo(
    () => calcReviveQuote({
      days: selectedDates.length,
      originalTotal,
      tiers: dayTiers,
      giftDaysBalance,
      giftDaysUsed,
      giftMode,
    }),
    [selectedDates.length, originalTotal, dayTiers, giftDaysBalance, giftDaysUsed, giftMode],
  )
  const giftInsufficient = giftMode === 'auto' && giftDaysBalance < selectedDates.length
  const balanceInsufficient = balance != null && quote.payableAmount > balance
  const cancelFeeTiers = useMemo(
    () => parseReviveCancelFeeTiers(selectedPricing?.cancelFeeTiers),
    [selectedPricing?.cancelFeeTiers],
  )
  const refundEnabled = inventory?.refundEnabled ?? selectedPricing?.refundEnabled

  const orderRequest = useMemo<AdReviveOrderRequest | null>(() => {
    if (!selectedPricing?.id || !store || store.region == null) return null
    return {
      algoId: selectedPricing.algoId,
      pricingId: selectedPricing.id,
      groupCode: store.groupCode,
      storeCode: store.storeCode,
      bdEmpId: store.bdList?.[0]?.bdEmpId,
      channel,
      giftDays: quote.effectiveGiftDays > 0 ? quote.effectiveGiftDays : undefined,
      cells: selectedDates.map((bizDate) => ({ bizDate, region: store.region as number })),
    }
  }, [channel, quote.effectiveGiftDays, selectedDates, selectedPricing?.algoId, selectedPricing?.id, store])

  const closeSettlement = useCallback(async (expired = false) => {
    if (submitting) return
    setSheetOpen(false)
    const lockedRequest = lockRequestRef.current
    lockRequestRef.current = null
    if (lockedRequest) {
      try { await unlockAdReviveCells(lockedRequest) } catch { /* 锁到期后后端也会自动释放 */ }
    }
    setLockExpireAt(null)
    if (expired) {
      setSelectedDates([])
      message.info('鎖定已到期，請重新選擇日期')
    }
    void loadInventory(false)
  }, [loadInventory, submitting])

  const openSettlement = async () => {
    if (!orderRequest || selectedDates.length === 0 || locking || giftInsufficient || balanceInsufficient) return
    setLocking(true)
    try {
      await lockAdReviveCells(orderRequest)
      lockRequestRef.current = orderRequest
      lockExpiredRef.current = false
      setNow(Date.now())
      setLockExpireAt(Date.now() + lockSeconds * 1000)
      setSheetOpen(true)
    } catch (error) {
      message.error(error instanceof Error ? error.message : '鎖定失敗，請稍後重試')
      void loadInventory(false)
    } finally {
      setLocking(false)
    }
  }

  const submitOrder = async () => {
    if (!orderRequest || submitting || giftInsufficient || balanceInsufficient) return
    setSubmitting(true)
    try {
      const order = await placeAdReviveOrder(orderRequest)
      lockRequestRef.current = null
      setLockExpireAt(null)
      setSheetOpen(false)
      showMerchantPurchaseSuccess(nav, { order,
        returnTo: { key: 'buy', algoType: AlgorithmType.HOT_REVIVE_AD, algoId, algoName, channel },
        storeName: store?.storeName, planName: selectedPricing ? revivePricingName(selectedPricing) : algoName,
        identifier: adIdSuffix(selectedPricing ?? {}), catalogScope: adCatalog?.scope })
      void loadAccount()
    } catch (error) {
      message.error(error instanceof Error ? error.message : '下單失敗，請稍後重試')
      void loadInventory(false)
    } finally {
      setSubmitting(false)
    }
  }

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

  useEffect(() => () => {
    const lockedRequest = lockRequestRef.current
    if (lockedRequest) void unlockAdReviveCells(lockedRequest)
  }, [])

  const applyPricing = (id: number | null) => {
    inventoryRequestRef.current += 1
    setSelectedPricingId(id)
    setSelectedDates([])
    setBatchOpen(false)
    setBatchStart('')
    setBatchEnd('')
    setInventory(null)
    setGiftDaysUsed(0)
    setSelectorOpen(false)
    setPendingPricingId(null)
  }

  const handleSelectPricing = (id: number) => {
    if (id === selectedPricingId) {
      setSelectorOpen(false)
      return
    }
    if (selectedDates.length > 0) {
      setPendingPricingId(id)
      setSelectorOpen(false)
      return
    }
    applyPricing(id)
  }

  const toggleDate = (date: string) => {
    setSelectedDates((current) => current.includes(date)
      ? current.filter((item) => item !== date)
      : [...current, date].sort())
  }

  const today = dayjs().format('YYYY-MM-DD')
  const presaleDays = selectedPricing?.presaleDays ?? inventory?.presaleDays ?? 180
  const lastDate = dayjs().add(presaleDays - 1, 'day').format('YYYY-MM-DD')
  const handleBatchRange = (from: string, to: string, excludedDates: string[] = []) => {
    if (!selectedPricing || !inventory || inventoryLoading || inventoryError) return
    if (!from || !to || from > to || from < today || to > lastDate) {
      showToast(t('merchantApp.timeSlotSelectRangeWarn')); return
    }
    const added: string[] = []
    for (let date = dayjs(from); !date.isAfter(dayjs(to), 'day'); date = date.add(1, 'day')) {
      const value = date.format('YYYY-MM-DD')
      const cell = cellMap.get(value)
      if (!restDays.includes(date.day()) && !excludedDates.includes(value) && cell && cell.remaining > 0 && cell.status !== 'soldOut'
        && !selectedDates.includes(value)) added.push(value)
    }
    if (!added.length) { showToast(t('merchantApp.purchaseNoDatesToAdd')); return }
    setSelectedDates(current => [...new Set([...current, ...added])].sort())
    setBatchStart(from)
    setBatchEnd(to)
    setBatchOpen(false)
    showToast(t('adSales.batchAddSuccess', { count: added.length }), 'success')
  }

  const handlePresaleClick = (date: string) => {
    const openTime = getPresaleOpenTime(dayjs(date), selectedPricing?.presaleDays ?? 180)
    message.info(`${dayjs(date).format('M月D日')} 將於 ${openTime.format('M月D日 HH:mm')} 開售`)
  }

  const visiblePricings = useMemo(() => {
    const keyword = pricingKeyword.trim().toLowerCase()
    if (!keyword) return eligiblePricings
    return eligiblePricings.filter((pricing) => revivePricingName(pricing).toLowerCase().includes(keyword))
  }, [eligiblePricings, pricingKeyword])

  const lockRemaining = lockExpireAt ? Math.max(0, Math.ceil((lockExpireAt - now) / 1000)) : 0
  const basePricingCount = pricings.filter((pricing) => pricing.brand === backendBrand
    && pricing.channel === channel
    && pricing.status === 1).length

  return (
    <Fragment>
      <div className="ap-body ap-revive-buy">
        {!store ? (
          <div className="ap-empty">
            <div className="ap-empty-icon" aria-hidden="true">🏪</div>
            <div className="ap-empty-title">未找到當前門店</div>
            <div className="ap-empty-sub">請重新登入並選擇門店後再購買廣告</div>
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
                channel: salesChannel,
                algoType: AlgorithmType.HOT_REVIVE_AD,
                brand: backendBrand,
                exampleImg: selectedPricing?.exampleImg,
                businessChannel: adBusinessChannel(selectedPricing ?? { channel }),
              }}
            />

            {pricingLoading ? (
              <div className="ap-empty-tip">載入廣告方案…</div>
            ) : pricingError ? (
              <div className="ap-empty">
                <div className="ap-empty-title">廣告方案加載失敗</div>
                <div className="ap-empty-sub">請檢查網絡後重試</div>
                <button type="button" className="ap-retry" onClick={() => void loadPricings()}>重新載入</button>
              </div>
            ) : store.region == null ? (
              <div className="ap-empty">
                <div className="ap-empty-title">當前門店未配置商圈</div>
                <div className="ap-empty-sub">盤活復蘇按商圈售賣，請先完成門店商圈配置</div>
              </div>
            ) : eligiblePricings.length === 0 ? (
              <div className="ap-empty">
                <div className="ap-empty-title">暫無可購買的廣告方案</div>
                <div className="ap-empty-sub">
                  {basePricingCount === 0 ? '當前品牌與頻道暫無啟用定價' : '當前門店可能被屏蔽或所在商圈未配置計價'}
                </div>
              </div>
            ) : !selectedPricing ? (
              <div className="ap-empty-tip">載入廣告方案…</div>
            ) : (
              <>
                {dayTiers.length > 0 && (
                  <div className="ap-revive-discount">
                    <div className="ap-revive-discount-list">
                      {dayTiers.map((tier) => (
                        <span
                          key={tier.minDays}
                          className={quote.tier?.minDays === tier.minDays ? 'is-active' : ''}
                        >
                          {tier.minDays}天{tier.discount > 10 ? tier.discount / 10 : tier.discount}折
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                <section className="ap-traffic-section ap-ad-purchase-section" aria-label="投放安排">
                  <div className="ap-ad-purchase-section-head">
                    <div>
                      <div className="ap-traffic-section-title">投放安排</div>
                      <div className="ap-traffic-section-desc">選擇投放日期與商圈</div>
                    </div>
                    <span className="ap-ad-purchase-section-actions">
                      <span className="ap-sec-sub">{regionLabel}</span>
                      <button type="button" className="ap-ts-text-button" disabled={inventoryLoading || inventoryError || !inventory}
                        onClick={() => setBatchOpen(true)}>{t('merchantApp.purchaseBatch')}</button>
                    </span>
                  </div>

                  {inventoryLoading || !inventory ? (
                    <div className="ap-empty-tip">載入可售日期…</div>
                  ) : inventoryError ? (
                    <div className="ap-empty">
                      <div className="ap-empty-title">庫存加載失敗</div>
                      <div className="ap-empty-sub">可能尚未配置定價，或網絡/權限異常</div>
                      <button type="button" className="ap-retry" onClick={() => void loadInventory(false)}>重新載入</button>
                    </div>
                  ) : (
                    <>
                      <MerchantMonthCalendar
                        presaleDays={selectedPricing.presaleDays ?? inventory?.presaleDays ?? 180}
                        cells={regionCells}
                        selectedDates={selectedDates}
                        onToggleDate={toggleDate}
                        onPresaleClick={handlePresaleClick}
                      />
                    </>
                  )}
                </section>
                <div className={`ap-revive-bottom-bar${giftInsufficient || balanceInsufficient ? ' has-warn' : ''}`}>
                  <div className="ap-revive-bottom-info">
                    <div className="ap-revive-bottom-total">{selectedDates.length > 0 ? `MOP ${formatMop(quote.payableAmount)}` : '--'}</div>
                    {giftInsufficient || balanceInsufficient ? (
                      <div className="ap-revive-bottom-warn">
                        {giftInsufficient ? '贈送天數不足，無法使用贈送抵扣' : '推廣金餘額不足，請先充值'}
                      </div>
                    ) : (
                      <div className="ap-revive-bottom-sub">
                        {selectedDates.length === 0 ? '請選擇投放日期' : `原價 ${formatMop(quote.originalTotal)}`}
                        {quote.discountAmount > 0 ? ` · 優惠 ${formatMop(quote.discountAmount)}` : ''}
                        {quote.giftDeduction > 0 ? ` · 贈送抵扣 ${formatMop(quote.giftDeduction)}` : ''}
                      </div>
                    )}
                  </div>
                  <button type="button" className="ap-ad-detail-button" disabled={selectedDates.length === 0} onClick={() => setDetailOpen(true)}>明細</button>
                  <button
                    type="button"
                    className="ap-adcard-btn is-primary"
                    disabled={selectedDates.length === 0 || inventoryLoading || inventoryError || locking || giftInsufficient || balanceInsufficient}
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
          {visiblePricings.map((pricing) => (
            <button
              key={pricing.id}
              type="button"
              className={`ap-revive-option${pricing.id === selectedPricingId ? ' is-active' : ''}`}
              aria-pressed={pricing.id === selectedPricingId}
              onClick={() => pricing.id != null && handleSelectPricing(pricing.id)}
            >
              <MerchantAdChoice name={revivePricingName(pricing)} idSuffix={adIdSuffix(pricing)}
                              businessChannel={adBusinessChannel(pricing)} selected={pricing.id === selectedPricingId} />
            </button>
          ))}
          {visiblePricings.length === 0 && <div className="ap-empty-tip">沒有匹配的廣告方案</div>}
        </div>
      </MerchantBottomSheet>

      <MerchantBottomSheet
        open={pendingPricingId != null}
        title="更換推廣？"
        onClose={() => setPendingPricingId(null)}
        footer={(
          <div className="ap-sheet-actions">
            <button type="button" className="ap-adcard-btn" onClick={() => setPendingPricingId(null)}>取消</button>
            <button type="button" className="ap-adcard-btn is-primary" onClick={() => applyPricing(pendingPricingId)}>確認更換</button>
          </div>
        )}
      >
        <div className="ap-revive-confirm-text">更換推廣後，已選日期與結算信息將被清空。</div>
      </MerchantBottomSheet>

      {batchOpen && selectedPricing && <MerchantDateRangeSheet mode="paged" minDate={today} maxDate={lastDate}
        initialFrom={batchStart || today} initialTo={batchEnd || undefined}
        allowExcludedDates excludedWeekdays={restDays}
        title="批量添加投放日期" confirmText={t('merchantApp.purchaseAddCalendar')}
        onClose={() => setBatchOpen(false)} onConfirm={handleBatchRange}
        extra={<ExcludedWeekdayPicker variant="mobile" value={restDays} onChange={setRestDays} />} />}

      <MerchantBottomSheet
        open={detailOpen}
        title="已選明細"
        onClose={() => setDetailOpen(false)}
        footer={(
          <div className="ap-sheet-actions">
            <button type="button" className="ap-adcard-btn" disabled={selectedDates.length === 0} onClick={() => setSelectedDates([])}>清空</button>
            <button type="button" className="ap-adcard-btn is-primary"
              disabled={selectedDates.length === 0 || inventoryLoading || inventoryError || locking || giftInsufficient || balanceInsufficient}
              onClick={() => { setDetailOpen(false); void openSettlement() }}>{purchaseText.confirmOrder}</button>
          </div>
        )}
      >
        {selectedDates.length > 0 ? <>
          <div className="ap-sheet-section-title">已選 {selectedDates.length} 天</div>
          <MerchantPurchaseDates dates={selectedDates} formatDate={date => dayjs(date).format('M月D日')} onRemove={toggleDate} />
          <div className="ap-sheet-section">
            <div className="ap-buy-sheet-row"><span>原價</span><b>MOP {formatMop(quote.originalTotal)}</b></div>
            <div className="ap-buy-sheet-row"><span>優惠金額</span><b>- MOP {formatMop(quote.discountAmount)}</b></div>
            {quote.giftDeduction > 0 && <div className="ap-buy-sheet-row"><span>贈送抵扣</span><b>- MOP {formatMop(quote.giftDeduction)}</b></div>}
            <div className="ap-buy-sheet-row"><span>應付金額</span><b className="ap-sheet-total">MOP {formatMop(quote.payableAmount)}</b></div>
          </div>
        </> : <div className="ap-empty-tip">暫無已選日期</div>}
      </MerchantBottomSheet>

      <MerchantBottomSheet
        open={sheetOpen}
        title={purchaseText.confirmOrder}
        className="ap-revive-order-sheet"
        onClose={() => void closeSettlement()}
        closeDisabled={submitting}
        footer={(
          <button
            type="button"
            className="ap-buy-submit"
            disabled={submitting || giftInsufficient || balanceInsufficient}
            onClick={() => void submitOrder()}
          >
            {submitting ? purchaseText.submitting : purchaseText.confirmPurchase}
          </button>
        )}
      >
        <div className="ap-revive-lock-tip">
          <div className="ap-revive-lock-head">
            <span>廣告已為您鎖定</span>
            <span className="ap-revive-lock-countdown" role="timer" aria-label="剩餘支付時間">
              <b>{lockRemaining}</b> 秒
            </span>
          </div>
          <div className="ap-revive-lock-desc">把握推廣機會，逾時未付將開放其他商家購買。</div>
        </div>
        <div className="ap-buy-sheet-row"><span>廣告名稱</span><b>{selectedPricing ? revivePricingName(selectedPricing) : '-'}</b></div>
        <div className="ap-buy-sheet-row"><span>{t('merchantApp.purchaseBizChannel')}</span><b>{adBusinessChannel(selectedPricing ?? {})}</b></div>
        <div className="ap-buy-sheet-row"><span>門店</span><b>{store?.storeName}</b></div>
        <div className="ap-buy-sheet-row"><span>商圈</span><b>{regionLabel || '-'}</b></div>
        <div className="ap-buy-sheet-row"><span>投放日期</span><b>{selectedDates.length} 天</b></div>
        <div className="ap-sheet-date-chips">
          {selectedDates.map((date) => <span key={date}>{dayjs(date).format('M月D日')}</span>)}
        </div>

        {switchable && (
          <div className="ap-sheet-section">
            <div className="ap-sheet-section-title">支付方式</div>
            <div className="ap-revive-paymodes">
              <button
                type="button"
                className={paymentMode === 'promo' ? 'is-active' : ''}
                onClick={() => setPaymentMode('promo')}
              >推廣金支付</button>
              <button
                type="button"
                className={paymentMode === 'gift' ? 'is-active' : ''}
                disabled={giftDaysBalance <= 0}
                onClick={() => setPaymentMode('gift')}
              >贈送天數抵扣</button>
            </div>
          </div>
        )}

        {(mode === 'mixed' || giftMode === 'auto') && (
          <div className="ap-sheet-section">
            <div className="ap-sheet-section-title">贈送天數抵扣</div>
            {giftMode === 'auto' ? (
              <div className="ap-revive-gift-auto">使用 {quote.effectiveGiftDays} 天贈送額度</div>
            ) : (
              <div className="ap-revive-gift-input">
                <span>可用 {giftDaysBalance} 天</span>
                <input
                  type="number"
                  min={0}
                  max={quote.maxGiftDays}
                  aria-label="贈送天數抵扣"
                  disabled={quote.maxGiftDays <= 0}
                  value={giftDaysUsed}
                  onChange={(event) => setGiftDaysUsed(Math.min(quote.maxGiftDays, Math.max(0, Number(event.target.value) || 0)))}
                />
                <span>天</span>
              </div>
            )}
          </div>
        )}

        <div className="ap-sheet-section">
          <div className="ap-buy-sheet-row"><span>原價</span><b>MOP {formatMop(quote.originalTotal)}</b></div>
          <div className="ap-buy-sheet-row"><span>梯度折扣</span><b>{quote.tier ? `${quote.discountPercent > 10 ? quote.discountPercent / 10 : quote.discountPercent}折` : '無'}</b></div>
          <div className="ap-buy-sheet-row"><span>優惠金額</span><b>- MOP {formatMop(quote.discountAmount)}</b></div>
          {quote.giftDeduction > 0 && (
            <div className="ap-buy-sheet-row"><span>贈送抵扣</span><b>- MOP {formatMop(quote.giftDeduction)}</b></div>
          )}
          <div className="ap-buy-sheet-row"><span>應付金額</span><b className="ap-sheet-total">MOP {formatMop(quote.payableAmount)}</b></div>
          <div className="ap-buy-sheet-row"><span><AdPromotionBalanceLabel /></span><b>{balance == null ? '--' : `MOP ${formatMop(balance)}`}</b></div>
        </div>

        {refundEnabled === 2 && <div className="ap-revive-no-refund">此廣告不支持退款</div>}
        {refundEnabled !== 2 && cancelFeeTiers.length > 0 && (
          <div className="ap-sheet-section">
            <div className="ap-sheet-section-title">取消扣費規則</div>
            {cancelFeeTiers.map((tier) => (
              <div key={tier.remainDays} className="ap-sheet-rule-line">距投放 {tier.remainDays} 天內取消，扣費 {tier.ratio}%</div>
            ))}
          </div>
        )}
        {(giftInsufficient || balanceInsufficient) && (
          <div className="ap-revive-warn">
            {giftInsufficient ? '贈送天數不足，無法使用贈送抵扣' : '推廣金餘額不足，請先充值'}
          </div>
        )}
      </MerchantBottomSheet>
      {toastNode}
    </Fragment>
  )
}
