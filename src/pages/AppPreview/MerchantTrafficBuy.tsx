/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */

import { Fragment, useCallback, useEffect, useMemo, useState } from 'react'
import { message } from 'antd'
import dayjs from 'dayjs'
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
import {
  calcCustomAmount,
  findLadderUnitPrice,
  type TrafficPriceLadderRow,
} from '../_shared/ad-promotion/types'
import AdExampleBanner from './AdExampleBanner'
import MerchantBottomSheet from './MerchantBottomSheet'
import MerchantPricingSwitcher, { type MerchantPricingOption } from './MerchantPricingSwitcher'
import { useMerchant } from './merchantContext'
import { readCurrentStore } from './MerchantStorePicker'
import type { MobileNavApi, MerchantScreen } from './nav'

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
const MAX_PROMO_START_OFFSET_DAYS = 30

interface TrafficTier {
  id: number
  name: string
  impressions: number
  price: number
  discountEnabled: boolean
  discount?: number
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

/** 投流广告移动端购买页：多定价选择、流量包档位、预约起投与赠送曝光抵扣 */
export default function MerchantTrafficBuy({ nav, channel }: MerchantTrafficBuyProps) {
  const { brand, store: contextStore } = useMerchant()
  const [store] = useState(() => readCurrentStore() ?? contextStore)
  const backendBrand = UI_TO_BACKEND_BRAND[brand ?? 'mfood']
  const salesChannel = channel === 4 ? 2 : 1
  const allowedBizChannels = useMemo(() => channel === 4 ? [3] : [1, 2], [channel])
  const { mode, switchable, mixedPayment } = usePaymentRule(GIFT_AD_TYPE_TRAFFIC)

  const [step, setStep] = useState<'range' | 'success'>('range')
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
  const [deliverySlot, setDeliverySlot] = useState<'business' | 'allday'>('business')
  const [promoStartDate, setPromoStartDate] = useState(() => dayjs().format('YYYY-MM-DD'))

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
  const pricingOptions = useMemo<MerchantPricingOption[]>(() => pricings.flatMap((pricing) => (
    pricing.id == null
      ? []
      : [{ id: pricing.id, name: pricing.adName || pricing.algoName || '未命名方案', pricingNo: pricing.pricingNo }]
  )), [pricings])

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

  const customUnit = customQty == null ? null : findLadderUnitPrice(ladder, customQty)
  const customAmount = customQty == null ? 0 : calcCustomAmount(ladder, customQty)
  const tierAmount = selectedTier
    ? (selectedTier.discountEnabled && selectedTier.discount != null
      ? round2(selectedTier.price * selectedTier.discount / 10)
      : round2(selectedTier.price))
    : 0
  const isCustom = customQty != null && customUnit != null
  const impressions = isCustom ? customQty : selectedTier?.impressions ?? 0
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
  const giftInsufficient = giftMode === 'auto' && giftBalance * giftUnitValue < orderAmount
  const balanceInsufficient = balance != null && payableAmount > balance
  const canPurchase = !!selectedPricingId && !!pricingDetail && !detailLoading && !detailError && impressions > 0
    && orderAmount > 0 && !giftInsufficient && !balanceInsufficient

  const visiblePricings = useMemo(() => {
    const keyword = pricingKeyword.trim().toLowerCase()
    if (!keyword) return pricings
    return pricings.filter((item) => [item.adName, item.algoName, item.pricingNo]
      .some((value) => (value ?? '').toLowerCase().includes(keyword)))
  }, [pricingKeyword, pricings])

  const submitOrder = async () => {
    if (!selectedPricing?.id || !store || !canPurchase || submitting) return
    setSubmitting(true)
    try {
      const order = await placeAdTrafficOrder({
        pricingId: selectedPricing.id,
        mode: isCustom ? 'custom' : 'tier',
        tierId: isCustom ? undefined : selectedTier?.id,
        impressions: isCustom ? customQty ?? undefined : undefined,
        deliverySlot,
        promoStartDate,
        entryLine: channel === 4 ? 'groupBuy' : 'delivery',
        groupCode: store.groupCode,
        storeCode: store.storeCode,
        bdEmpId: store.bdList?.[0]?.bdEmpId,
        giftImpressions: effectiveGift > 0 ? effectiveGift : undefined,
      })
      setOrderNo(order.orderNo)
      setPaidAmount(payableAmount)
      setSheetOpen(false)
      setStep('success')
      void loadAccount()
    } catch (error) {
      message.error(error instanceof Error ? error.message : '下單失敗，請稍後重試')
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
              setSelectedTierId(null)
              setCustomQty(null)
              setGiftUsed(0)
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
            <MerchantPricingSwitcher
              options={pricingOptions}
              selectedId={selectedPricingId}
              onSelect={setSelectedPricingId}
              onOpenAll={() => setSelectorOpen(true)}
              memoryKey={pricingMemoryKey}
            />
            {selectedPricing && (
              <AdExampleBanner
                channel={salesChannel}
                algoType={AlgorithmType.TRAFFIC_AD}
                brand={backendBrand}
                exampleImg={selectedPricing.exampleImg}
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
                <div className="ap-sec-head">
                  <span className="ap-sec-bar" aria-hidden="true" />
                  <span className="ap-sec-title">選擇流量包</span>
                  <span className="ap-sec-sub">{store.storeName}</span>
                </div>
                <div className="ap-traffic-tiers">
                  {tiers.map((tier) => {
                    const amount = tier.discountEnabled && tier.discount != null
                      ? round2(tier.price * tier.discount / 10)
                      : tier.price
                    return (
                      <button
                        key={tier.id}
                        type="button"
                        className={`ap-traffic-tier${selectedTierId === tier.id ? ' is-active' : ''}`}
                        onClick={() => { setSelectedTierId(tier.id); setCustomQty(null) }}
                      >
                        <b>{tier.name}</b>
                        <span>{tier.impressions.toLocaleString()} 次曝光</span>
                        <em>MOP {formatMop(amount)}</em>
                        {tier.discountEnabled && tier.discount != null && <small>{tier.discount}折</small>}
                      </button>
                    )
                  })}
                  {tiers.length === 0 && <div className="ap-empty-tip">當前定價未配置可售檔位</div>}
                </div>

                <div className="ap-traffic-section">
                  <div className="ap-traffic-section-title">自定義曝光數量</div>
                  <div className="ap-traffic-custom-row">
                    <input
                      type="number"
                      min={pricingDetail?.customMinQty ?? 1}
                      step={pricingDetail?.customStep ?? 100}
                      value={customQty ?? ''}
                      placeholder={`最少 ${pricingDetail?.customMinQty ?? 1} 次`}
                      onChange={(event) => {
                        const value = Number(event.target.value)
                        setCustomQty(Number.isFinite(value) && value > 0 ? value : null)
                        if (Number.isFinite(value) && value > 0) setSelectedTierId(null)
                      }}
                    />
                    {customQty != null && customUnit != null && (
                      <span>單價 {customUnit.toFixed(3)} · 合計 MOP {formatMop(customAmount)}</span>
                    )}
                  </div>
                </div>

                <div className="ap-traffic-section">
                  <div className="ap-traffic-section-title">開始推廣日期</div>
                  <input
                    className="ap-traffic-date"
                    type="date"
                    min={dayjs().format('YYYY-MM-DD')}
                    max={dayjs().add(MAX_PROMO_START_OFFSET_DAYS, 'day').format('YYYY-MM-DD')}
                    value={promoStartDate}
                    onChange={(event) => setPromoStartDate(event.target.value)}
                  />
                </div>

                <div className="ap-traffic-section">
                  <div className="ap-traffic-section-title">投流時段</div>
                  <div className="ap-traffic-segment">
                    <button type="button" className={deliverySlot === 'business' ? 'is-active' : ''} onClick={() => setDeliverySlot('business')}>主營時段</button>
                    <button type="button" className={deliverySlot === 'allday' ? 'is-active' : ''} onClick={() => setDeliverySlot('allday')}>全天投流</button>
                  </div>
                </div>

                {impressions > 0 && (
                  <div className={`ap-revive-bottom-bar${giftInsufficient || balanceInsufficient ? ' has-warn' : ''}`}>
                    <div className="ap-revive-bottom-info">
                      <div className="ap-revive-bottom-total">MOP {formatMop(payableAmount)}</div>
                      {giftInsufficient || balanceInsufficient ? (
                        <div className="ap-revive-bottom-warn">
                          {giftInsufficient ? '贈送曝光次數不足，無法全額抵扣' : '推廣金餘額不足，請先充值'}
                        </div>
                      ) : (
                        <div className="ap-revive-bottom-sub">
                          {impressions.toLocaleString()} 次曝光
                          {discountAmount > 0 ? ` · 優惠 ${formatMop(discountAmount)}` : ''}
                          {giftDeduction > 0 ? ` · 贈送抵扣 ${formatMop(giftDeduction)}` : ''}
                        </div>
                      )}
                    </div>
                    <button type="button" className="ap-adcard-btn is-primary" disabled={!canPurchase} onClick={() => setSheetOpen(true)}>
                      立即搶購
                    </button>
                  </div>
                )}
              </>
            )}
          </>
        )}
      </div>

      <MerchantBottomSheet
        open={selectorOpen}
        title="選擇廣告名稱"
        onClose={() => setSelectorOpen(false)}
        footer={<button type="button" className="ap-adcard-btn is-block" onClick={() => setSelectorOpen(false)}>取消</button>}
      >
        <input
          className="ap-revive-search"
          value={pricingKeyword}
          onChange={(event) => setPricingKeyword(event.target.value)}
          placeholder="搜索廣告名稱 / 定價編號 / 算法名稱"
        />
        <div className="ap-revive-options">
          {visiblePricings.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`ap-revive-option${item.id === selectedPricingId ? ' is-active' : ''}`}
              onClick={() => { setSelectedPricingId(item.id ?? null); setSelectorOpen(false) }}
            >
              <div className="ap-revive-option-main">
                <b>{item.adName || item.algoName || '-'}</b>
                {item.id === selectedPricingId ? <span>已選</span> : null}
              </div>
              <div className="ap-revive-option-sub">{item.pricingNo || '無定價編號'} · {item.algoName || ''}</div>
              <div className="ap-revive-option-meta">
                <span>業務頻道 {item.bizChannel}</span>
                <span>狀態 {item.status === 1 ? '啟用' : '停用'}</span>
              </div>
            </button>
          ))}
          {visiblePricings.length === 0 && <div className="ap-empty-tip">沒有匹配的廣告方案</div>}
        </div>
      </MerchantBottomSheet>

      <MerchantBottomSheet
        open={sheetOpen}
        title="確認訂單"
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
        <div className="ap-buy-sheet-row"><span>流量包</span><b>{isCustom ? `自定義 ${impressions.toLocaleString()} 次` : selectedTier?.name}</b></div>
        <div className="ap-buy-sheet-row"><span>起投日期</span><b>{promoStartDate}</b></div>
        <div className="ap-buy-sheet-row"><span>投流時段</span><b>{deliverySlot === 'business' ? '主營時段' : '全天投流'}</b></div>
        {switchable && (
          <div className="ap-sheet-section">
            <div className="ap-sheet-section-title">支付方式</div>
            <div className="ap-revive-paymodes">
              <button type="button" className={paymentMode === 'promo' ? 'is-active' : ''} onClick={() => setPaymentMode('promo')}>推廣金支付</button>
              <button type="button" className={paymentMode === 'gift' ? 'is-active' : ''} onClick={() => setPaymentMode('gift')}>贈送曝光抵扣</button>
            </div>
          </div>
        )}
        {(mixedPayment || giftMode === 'auto') && (
          <div className="ap-sheet-section">
            <div className="ap-sheet-section-title">贈送曝光抵扣</div>
            {giftMode === 'auto' ? (
              <div className="ap-revive-gift-auto">使用 {effectiveGift.toLocaleString()} 次贈送曝光</div>
            ) : (
              <div className="ap-revive-gift-input">
                <span>可用 {giftBalance.toLocaleString()} 次</span>
                <input
                  type="number"
                  min={0}
                  max={maxGiftUsable}
                  value={giftUsed}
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
        {pricingDetail?.refundEnabled === 2 && <div className="ap-revive-no-refund">此流量包不支持退款</div>}
        {pricingDetail?.refundEnabled !== 2 && pricingDetail?.refundFeePercent != null && (
          <div className="ap-sheet-rule-line">退款手續費：{pricingDetail.refundFeePercent}%</div>
        )}
        {(giftInsufficient || balanceInsufficient) && (
          <div className="ap-revive-warn">
            {giftInsufficient ? '贈送曝光次數不足，無法全額抵扣' : '推廣金餘額不足，請先充值'}
          </div>
        )}
      </MerchantBottomSheet>
    </Fragment>
  )
}
