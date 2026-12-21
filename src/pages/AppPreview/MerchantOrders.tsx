/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */

/**
 * 商家端 APP · 我的订单 / 订单详情（第 4 批）
 *
 * 本批不新增后端字段：订单接口已按类型返回所需数据——
 * 星星用 dateSlots/mealSlots/regions、复苏与新店用 purchaseDays、
 * 人气用 skinNames/skinTiers、招牌用 labelDates、商品订单用 products。
 * 因此这里只做「按类型分派展示」，不改契约。
 *
 * 退款口径：只有 refundEnabled===1 且订单仍有效（待推廣/推廣中）才给入口；
 * 多商品订单按商品行退款（refund-product），单商品/门店订单走整单退款。
 * 退款金额由后端按取消扣费梯度裁决，前端只负责二次确认与展示说明。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Spin, message } from 'antd'
import i18n, { type TFunction } from 'i18next'
import { useTranslation } from 'react-i18next'
import { CloseOutlined, FilterOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import {
  fetchAdOrders,
  fetchAdOrderDetail,
  refundAdOrder,
  refundAdOrderProduct,
  type AdOrder,
  type AdOrderDetail,
} from '@/api/adPromotion'
import { AlgorithmType, RecommendChannel } from '@mftb/contracts/recommendConstants'
import { UI_TO_BACKEND_BRAND } from '../_shared/ad-promotion/gridConstants'
import { ORDER_STATUS_COLOR, ORDER_STATUS_LABEL_KEY, regionName, mealSlotLabel } from './constants'
import { adTypeName, adTypeOrder, adIdSuffix, formatMerchantBusinessId, PURCHASABLE_TYPES } from './adCatalog'
import { useMerchant } from './merchantContext'
import { readCurrentStore } from './MerchantStorePicker'
import MerchantDateRangeSheet, { MerchantPurchaseDates } from './MerchantDateRangeSheet'
import AppSegmentedControl from './AppSegmentedControl'
import MerchantPromoData from './MerchantPromoData'
import { type MerchantScreen, type MobileNavApi, type MerchantOrderSection, type MerchantPromotionView, type MerchantPromotionPeriod } from './nav'

/** 购买数量文案：按类型取对应字段，避免把「天數」写成「時段」 */
export function purchaseSummary(o: AdOrder, t: TFunction = i18n.t): string {
  switch (o.algoType) {
    case AlgorithmType.INVINCIBLE_STAR:
      return t('appAdOrders.summarySlots', { count: o.itemCount ?? 0 })
    case AlgorithmType.HOT_REVIVE_AD:
    case AlgorithmType.NEW_STORE_AD:
      return t('appAdOrders.summaryDays', { count: o.purchaseDays?.length ?? o.itemCount ?? 0 })
    case AlgorithmType.POPULAR_MERCHANT_KA:
      return t('appAdOrders.summarySkins', { count: o.skinNames?.length ?? o.itemCount ?? 0 })
    case AlgorithmType.GOLDEN_SIGNBOARD:
      return t('appAdOrders.summaryLabels', { count: o.labelDates?.length ?? o.itemCount ?? 0 })
    case AlgorithmType.TRAFFIC_AD:
      return t('appAdOrders.summaryExposures', { count: o.trafficImpressions ?? o.itemCount ?? 0 })
    default:
      return t('appAdOrders.summaryItems', { count: o.itemCount ?? 0 })
  }
}

/** 投放日期概要：优先取类型专属字段，取不到时回退到明细日期 */
function purchaseRange(o: AdOrder): string {
  const days = o.purchaseDays?.length
    ? o.purchaseDays
    : (o.dateSlots ?? []).map((d) => d.date)
  if (!days.length) return '-'
  const sorted = [...days].sort()
  return sorted.length === 1 ? sorted[0] : `${sorted[0]} ~ ${sorted[sorted.length - 1]}`
}

/** 后端 LocalDateTime 统一序列化为毫秒时间戳，也可能是字符串 */
function formatTime(value?: string | number): string {
  if (!value) return '-'
  const d = dayjs(typeof value === 'number' ? value : String(value))
  return d.isValid() ? d.format('YYYY-MM-DD HH:mm') : String(value)
}

function formatMop(value?: number | null): string {
  return (value ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

function brandLabel(brand: string | undefined, t: TFunction): string {
  if (brand === 'flashBee') return t('common.flashBee')
  if (brand === 'mFood') return 'MFOOD'
  return t('appAdOrders.brandUnrecorded')
}

/** 订单 channel 已统一为推荐频道码，不能用投流定价的业务频道码解读。 */
const ORDER_CHANNEL_NAME: Record<number, string> = {
  [RecommendChannel.HOME]: 'recommend.channelHome',
  [RecommendChannel.DELIVERY]: 'promotionOrderManage.chDelivery',
  [RecommendChannel.SUPERMARKET]: 'promotionOrderManage.chSupermarket',
  [RecommendChannel.GROUP_BUY]: 'promotionOrderManage.chGroupBuy',
}

/* ───────────────── 订单列表 ───────────────── */

type RecordTab = 'all' | 'pending' | 'active' | 'completed' | 'refunded'

const RECORD_TABS: { value: RecordTab; label: string }[] = [
  { value: 'all', label: 'appAdOrders.all' },
  { value: 'pending', label: 'appAdOrders.pending' },
  { value: 'active', label: 'appAdOrders.active' },
  { value: 'completed', label: 'appAdOrders.completed' },
  { value: 'refunded', label: 'appAdOrders.refunded' },
]
const EMPTY_KEYS: Record<RecordTab, string> = { all: 'appAdOrders.emptyAll', pending: 'appAdOrders.emptyPending', active: 'appAdOrders.emptyActive', completed: 'appAdOrders.emptyCompleted', refunded: 'appAdOrders.emptyRefunded' }

type RangeDays = 7 | 30 | 'custom'

const RANGE_OPTIONS: { value: RangeDays; label: string }[] = [
  { value: 7, label: 'appAdOrders.range7' },
  { value: 30, label: 'appAdOrders.range30' },
  { value: 'custom', label: 'appAdOrders.customRange' },
]

const PAGE_SIZE = 20

function tabStatus(tab: RecordTab): number | undefined {
  if (tab === 'pending') return 1
  if (tab === 'active') return 2
  if (tab === 'completed') return 3
  if (tab === 'refunded') return 4
  return undefined
}

function dateRange(range: RangeDays, customFrom: string, customTo: string) {
  if (range === 'custom') {
    return { startDate: customFrom || undefined, endDate: customTo || undefined }
  }
  return {
    startDate: dayjs().subtract(range - 1, 'day').format('YYYY-MM-DD'),
    endDate: dayjs().format('YYYY-MM-DD'),
  }
}

export function OrdersScreen({ nav, initialAlgoType }: {
  nav: MobileNavApi<MerchantScreen>
  /** 从购买页进入时预设广告类型；有值时默认展示全部状态 */
  initialAlgoType?: number
}) {
  const { t } = useTranslation()
  const { brand, channel, store } = useMerchant()
  const currentStore = readCurrentStore() ?? store
  const backendBrand = brand ? UI_TO_BACKEND_BRAND[brand] : undefined
  const channels = channel === 2 ? '4' : '2,3'
  const initialTab: RecordTab = initialAlgoType != null ? 'all' : 'active'
  const [orders, setOrders] = useState<AdOrder[]>([])
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [failed, setFailed] = useState(false)
  const [page, setPage] = useState(1)
  const [total, setTotal] = useState(0)
  const [tab, setTab] = useState<RecordTab>(initialTab)
  const [adTypeFilter, setAdTypeFilter] = useState<number | 0>(initialAlgoType ?? 0)
  const [range, setRange] = useState<RangeDays>(30)
  const [customFrom, setCustomFrom] = useState('')
  const [customTo, setCustomTo] = useState('')
  const [filterOpen, setFilterOpen] = useState(false)
  const [draftTab, setDraftTab] = useState<RecordTab>(initialTab)
  const [draftAdTypeFilter, setDraftAdTypeFilter] = useState<number | 0>(initialAlgoType ?? 0)
  const [draftRange, setDraftRange] = useState<RangeDays>(30)
  const [draftCustomFrom, setDraftCustomFrom] = useState('')
  const [draftCustomTo, setDraftCustomTo] = useState('')
  const [dateRangeOpen, setDateRangeOpen] = useState(false)

  const load = useCallback((nextPage: number, append: boolean) => {
    if (append) setLoadingMore(true); else setLoading(true)
    setFailed(false)
    const dates = dateRange(range, customFrom, customTo)
    fetchAdOrders({
      page: nextPage,
      size: PAGE_SIZE,
      brand: backendBrand,
      channels,
      groupCode: currentStore?.groupCode,
      storeCode: currentStore?.storeCode,
      algoType: adTypeFilter || undefined,
      status: tabStatus(tab),
      ...dates,
    })
      .then((res) => {
        const records = res.records ?? []
        setOrders((prev) => append ? [...prev, ...records] : records)
        setTotal(res.total ?? records.length)
        setPage(nextPage)
      })
      .catch(() => {
        if (!append) setOrders([])
        setFailed(true)
      })
      .finally(() => {
        if (append) setLoadingMore(false); else setLoading(false)
      })
  }, [adTypeFilter, backendBrand, channels, currentStore?.groupCode, currentStore?.storeCode, customFrom, customTo, range, tab])

  useEffect(() => { load(1, false) }, [load])

  const types = useMemo(
    () => [...PURCHASABLE_TYPES].sort((a, b) => adTypeOrder(a) - adTypeOrder(b)),
    [],
  )

  const visible = orders
  const hasMore = orders.length < total
  const hasFilter = tab !== 'active' || adTypeFilter !== 0 || range !== 30

  const handleScroll = (event: React.UIEvent<HTMLDivElement>) => {
    if (!hasMore || loading || loadingMore || failed) return
    const target = event.currentTarget
    if (target.scrollTop + target.clientHeight < target.scrollHeight - 80) return
    load(page + 1, true)
  }

  const openFilter = () => {
    setDraftTab(tab)
    setDraftAdTypeFilter(adTypeFilter)
    setDraftRange(range)
    setDraftCustomFrom(customFrom)
    setDraftCustomTo(customTo)
    setFilterOpen(true)
  }

  const resetDraft = () => {
    setDraftTab('active')
    setDraftAdTypeFilter(0)
    setDraftRange(30)
    setDraftCustomFrom('')
    setDraftCustomTo('')
  }

  const confirmFilter = () => {
    if (draftRange === 'custom' && (!draftCustomFrom || !draftCustomTo)) {
      message.warning(t('appAdOrders.completeRange'))
      return
    }
    if (draftRange === 'custom' && dayjs(draftCustomFrom).isAfter(dayjs(draftCustomTo), 'day')) {
      message.warning(t('appAdOrders.invalidRange'))
      return
    }
    setTab(draftTab)
    setAdTypeFilter(draftAdTypeFilter)
    setRange(draftRange)
    setCustomFrom(draftCustomFrom)
    setCustomTo(draftCustomTo)
    setFilterOpen(false)
  }

  return (
    <>
    <div className="ap-body" onScroll={handleScroll}>
      <div className="ap-fin-quickbar">
        <div className="ap-fin-quick-scroll" role="tablist" aria-label={t('appAdOrders.statusAria')}>
          {RECORD_TABS.map((item) => (
            <button
              key={item.value}
              type="button"
              role="tab"
              aria-selected={tab === item.value}
              className={`ap-fin-chip${tab === item.value ? ' is-active' : ''}`}
              onClick={() => setTab(item.value)}
            >
              {t(item.label)}
            </button>
          ))}
        </div>
        <button
          type="button"
          className={`ap-fin-filter-button${hasFilter ? ' has-filter' : ''}`}
          onClick={openFilter}
        >
          <FilterOutlined />
          <span>{t('appAdOrders.filter')}</span>
        </button>
      </div>

      {loading ? (
        <div className="ap-empty-tip"><Spin /></div>
      ) : failed ? (
        <div className="ap-empty">
          <div className="ap-empty-icon" aria-hidden="true">⚠️</div>
          <div className="ap-empty-title">{t('appAdOrders.loadFailed')}</div>
          <div className="ap-empty-sub">{t('appAdOrders.loadFailedHint')}</div>
          <button type="button" className="ap-retry" onClick={() => load(1, false)}>{t('appAdOrders.reload')}</button>
        </div>
      ) : visible.length === 0 ? (
        <div className="ap-empty">
          <div className="ap-empty-icon" aria-hidden="true">🧾</div>
          <div className="ap-empty-title">{t(EMPTY_KEYS[tab])}</div>
          <div className="ap-empty-sub">{t('appAdOrders.emptyHint')}</div>
        </div>
      ) : (
        visible.map((o) => {
          const color = ORDER_STATUS_COLOR[o.status] || ORDER_STATUS_COLOR[5]
          const adName = (o.algoType === AlgorithmType.NEW_STORE_AD ? o.algoName : o.adName)?.trim() || t('orderDetail.adNameNotRecorded')
          const adId = o.algoType === AlgorithmType.NEW_STORE_AD ? formatMerchantBusinessId(o.algoCode) : adIdSuffix(o)
          const idLabel = t(o.algoType === AlgorithmType.NEW_STORE_AD ? 'orderDetail.colAlgorithmId' : 'appAdOrders.adId')
          const brandName = brandLabel(o.brand, t)
          const channelName = o.channel == null ? t('appAdOrders.channelUnrecorded') : t(ORDER_CHANNEL_NAME[o.channel] || 'appAdOrders.channelUnknown')
          const storeName = o.storeName || t('appAdOrders.storeUnrecorded')
          const rangeText = purchaseRange(o)
          return (
            <div
              key={o.orderNo}
              className="ap-ord-card"
              onClick={() => nav.push({ key: 'orderDetail', orderNo: o.orderNo })}
            >
              <div className="ap-ord-head">
                <span className="ap-ord-name" aria-label={t('appAdOrders.adNameAria', { name: adName })}>{adName}</span>
                <span className="ap-adcard-owned" style={{ color: color.fg, background: color.bg }}>
                  {t(ORDER_STATUS_LABEL_KEY[o.status] || 'appAdOrders.unknown')}
                </span>
              </div>
              <div className="ap-ord-store">
                <span className="ap-ord-store-name" aria-label={t('appAdOrders.storeAria', { name: storeName })}>{storeName}</span>
              </div>
              <div className="ap-ord-meta">
                <span className="ap-ord-number">
                  <span className="ap-ord-number-label">{t('appAdOrders.orderNo')}</span>
                  <span className="ap-ord-number-value">{o.orderNo}</span>
                </span>
                <span className="ap-ord-summary">{rangeText !== '-' && `${rangeText} · `}{purchaseSummary(o, t)}</span>
              </div>
              <div className="ap-ord-meta ap-ord-tags" aria-label={t('appAdOrders.adInfo')}>
                <span className="ap-ord-tag" title={`${idLabel} ${adId}`} aria-label={`${idLabel} ${adId}`}>{idLabel} {adId}</span>
                <span className="ap-ord-tag">{adTypeName(o.algoType)}</span>
                <span className="ap-ord-tag" aria-label={t('appAdOrders.brandAria', { name: brandName })}>{brandName}</span>
                <span className="ap-ord-tag" aria-label={t('appAdOrders.channelAria', { name: channelName })}>{channelName}</span>
              </div>
              <div className="ap-ord-foot">
                <span className="ap-ord-time">{t('appAdOrders.orderTimeShort')} {formatTime(o.orderTime ?? o.createdAt)}</span>
                {o.algoType === AlgorithmType.NEW_STORE_AD
                  ? <span className="ap-ord-amount">{t('orderDetail.deductDays')} {o.giftDays == null ? '--' : t('orderDetail.daysUnit', { count: o.giftDays })}</span>
                  : <span className="ap-ord-amount" aria-label={t('appAdOrders.amountAria', { amount: formatMop(o.actualAmount) })}>MOP {formatMop(o.actualAmount)}</span>}
              </div>
            </div>
          )
        })
      )}
      {loadingMore && <div className="ap-empty-tip"><Spin size="small" /></div>}
      {!loading && !loadingMore && !failed && visible.length > 0 && !hasMore && (
        <div className="ap-empty-tip">{t('appAdOrders.allLoaded')}</div>
      )}
    </div>

    {filterOpen && (
      <div className="ap-fin-filter-mask" onClick={() => setFilterOpen(false)}>
        <div
          className="ap-fin-filter-panel"
          role="dialog"
          aria-modal="true"
          aria-label={t('appAdOrders.filterRecords')}
          onClick={(event) => event.stopPropagation()}
        >
          <div className="ap-fin-filter-header">
            <b>{t('appAdOrders.filterRecords')}</b>
            <button type="button" aria-label={t('common.close')} onClick={() => setFilterOpen(false)}>
              <CloseOutlined />
            </button>
          </div>
          <div className="ap-fin-filter-content">
            <div className="ap-fin-panel-section">
              <div className="ap-fin-panel-label">{t('appAdOrders.status')}</div>
              <div className="ap-fin-panel-grid">
                {RECORD_TABS.map((item) => (
                  <button
                    key={item.value}
                    type="button"
                    className={`ap-fin-panel-option${draftTab === item.value ? ' is-active' : ''}`}
                    onClick={() => setDraftTab(item.value)}
                  >
                    {t(item.label)}
                  </button>
                ))}
              </div>
            </div>
            <div className="ap-fin-panel-section">
              <div className="ap-fin-panel-label">{t('appAdOrders.adType')}</div>
              <div className="ap-fin-panel-grid">
                <button
                  type="button"
                  className={`ap-fin-panel-option${draftAdTypeFilter === 0 ? ' is-active' : ''}`}
                  onClick={() => setDraftAdTypeFilter(0)}
                >
                  {t('appAdOrders.all')}
                </button>
                {types.map((type) => (
                  <button
                    key={type}
                    type="button"
                    className={`ap-fin-panel-option${draftAdTypeFilter === type ? ' is-active' : ''}`}
                    onClick={() => setDraftAdTypeFilter(type)}
                  >
                    {adTypeName(type)}
                  </button>
                ))}
              </div>
            </div>
            <div className="ap-fin-panel-section">
              <div className="ap-fin-panel-label">{t('appAdOrders.queryRange')}</div>
              <AppSegmentedControl
                ariaLabel={t('appAdOrders.queryRange')}
                className="ap-fin-range"
                value={draftRange}
                onChange={setDraftRange}
                items={RANGE_OPTIONS.map((option) => ({ value: option.value, label: t(option.label) }))}
              />
              {draftRange === 'custom' && (
                <button type="button" className="ap-fin-custom-date-trigger" onClick={() => setDateRangeOpen(true)}>
                  <span>{draftCustomFrom ? dayjs(draftCustomFrom).format(t('appAdReport.monthDayFormat')) : t('appAdReport.rangeUnselected')}</span>
                  <i>{t('appAdOrders.until')}</i>
                  <span>{draftCustomTo ? dayjs(draftCustomTo).format(t('appAdReport.monthDayFormat')) : t('appAdReport.rangeUnselected')}</span>
                </button>
              )}
            </div>
          </div>
          <div className="ap-fin-panel-footer">
            <button type="button" className="is-plain" onClick={resetDraft}>{t('common.reset')}</button>
            <button type="button" className="is-primary" onClick={confirmFilter}>{t('common.confirm')}</button>
          </div>
        </div>
      </div>
    )}
    {dateRangeOpen && (
      <MerchantDateRangeSheet
        mode="paged"
        maxDate={dayjs().format('YYYY-MM-DD')}
        initialFrom={draftCustomFrom || undefined}
        initialTo={draftCustomTo || undefined}
        title={t('appAdOrders.customRange')}
        confirmText={t('common.confirm')}
        onClose={() => setDateRangeOpen(false)}
        onConfirm={(from, to) => {
          setDraftCustomFrom(from)
          setDraftCustomTo(to)
          setDateRangeOpen(false)
        }}
      />
    )}
    </>
  )
}

/* ───────────────── 订单详情 ───────────────── */

export function OrderDetailScreen({ orderNo, nav, initialSection = 'order', initialPromotionView = 'chart', initialPromotionDate, initialPromotionPeriod = { range: 'all' } }: {
  orderNo: string
  nav: MobileNavApi<MerchantScreen>
  initialSection?: MerchantOrderSection
  initialPromotionView?: MerchantPromotionView
  initialPromotionDate?: string
  initialPromotionPeriod?: MerchantPromotionPeriod
}) {
  const { t } = useTranslation()
  const [section, setSection] = useState<MerchantOrderSection>(initialSection)
  const [promotionView, setPromotionView] = useState<MerchantPromotionView>(initialPromotionView)
  const [promotionDate, setPromotionDate] = useState<string | undefined>(initialPromotionDate)
  const [promotionPeriod, setPromotionPeriod] = useState<MerchantPromotionPeriod>(initialPromotionPeriod)
  const changeSection = (next: MerchantOrderSection) => {
    if (refundInFlight.current) return
    setSection(next)
    nav.updateCurrent?.({ key: 'orderDetail', orderNo, section: next, promotionView, promotionDate, promotionPeriod })
  }
  const changePromotionView = (view: MerchantPromotionView, date?: string) => {
    setPromotionView(view); setPromotionDate(date)
    nav.updateCurrent?.({ key: 'orderDetail', orderNo, section: 'promotion', promotionView: view, promotionDate: date, promotionPeriod })
  }
  const changePromotionPeriod = (period: MerchantPromotionPeriod) => {
    setPromotionPeriod(period); setPromotionDate(undefined)
    nav.updateCurrent?.({ key: 'orderDetail', orderNo, section: 'promotion', promotionView, promotionPeriod: period })
  }
  const [detail, setDetail] = useState<AdOrderDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [refundTarget, setRefundTarget] = useState<{ productId?: string } | null>(null)
  const [refunding, setRefunding] = useState(false)
  const [refundError, setRefundError] = useState('')
  const refundInFlight = useRef(false)
  const refundPanel = useRef<HTMLDivElement>(null)
  const refundCancel = useRef<HTMLButtonElement>(null)
  const refundTrigger = useRef<HTMLElement | null>(null)
  const activeOrder = useRef(orderNo)
  const refundAlive = useRef(true)
  activeOrder.current = orderNo
  useEffect(() => {
    refundAlive.current = true
    return () => { refundAlive.current = false }
  }, [])
  const closeRefund = useCallback(() => {
    if (!refundInFlight.current) setRefundTarget(null)
  }, [])
  useEffect(() => {
    if (!refundTarget) return
    refundCancel.current?.focus()
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        closeRefund()
      } else if (event.key === 'Tab') {
        const buttons = refundPanel.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')
        if (!buttons?.length) {
          event.preventDefault()
          refundPanel.current?.focus()
          return
        }
        const first = buttons[0], last = buttons[buttons.length - 1]
        if (event.shiftKey && (document.activeElement === first || !refundPanel.current?.contains(document.activeElement))) {
          event.preventDefault(); last.focus()
        } else if (!event.shiftKey && (document.activeElement === last || !refundPanel.current?.contains(document.activeElement))) {
          event.preventDefault(); first.focus()
        }
      }
    }
    document.addEventListener('keydown', handleKey, true)
    return () => {
      document.removeEventListener('keydown', handleKey, true)
      if (refundTrigger.current?.isConnected) refundTrigger.current.focus()
    }
  }, [refundTarget, closeRefund])
  useEffect(() => { setRefundTarget(null); setRefundError('') }, [orderNo])

  const load = useCallback(() => {
    let alive = true
    setLoading(true)
    setFailed(false)
    fetchAdOrderDetail(orderNo)
      .then((d) => { if (alive && refundAlive.current && activeOrder.current === orderNo) setDetail(d) })
      .catch(() => { if (alive && refundAlive.current && activeOrder.current === orderNo) { setDetail(null); setFailed(true) } })
      .finally(() => { if (alive && refundAlive.current && activeOrder.current === orderNo) setLoading(false) })
    return () => { alive = false }
  }, [orderNo])

  useEffect(() => load(), [load])

  /** 可退款：开关允许，且订单仍在待推廣/推廣中 */
  const refundable = !!detail
    && detail.refundEnabled === 1
    && (detail.status === 1 || detail.status === 2)

  const confirmRefund = (productId?: string) => {
    if (!refundable || refundInFlight.current) return
    refundTrigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    setRefundError('')
    setRefundTarget({ productId })
  }

  const submitRefund = async () => {
    if (!refundTarget || !refundable || refundInFlight.current) return
    refundInFlight.current = true
    setRefunding(true)
    setRefundError('')
    try {
      const next = refundTarget.productId
        ? await refundAdOrderProduct(orderNo, refundTarget.productId)
        : await refundAdOrder(orderNo)
      if (!refundAlive.current || activeOrder.current !== orderNo) return
      setDetail(next)
      setRefundTarget(null)
      message.success(t('appAdOrders.refundSubmitted'))
    } catch (err) {
      if (refundAlive.current && activeOrder.current === orderNo) {
        setRefundError(err instanceof Error ? err.message : t('orderDetail.refundFail'))
      }
    } finally {
      refundInFlight.current = false
      if (refundAlive.current) setRefunding(false)
    }
  }

  if (loading) return <div className="ap-body"><div className="ap-empty-tip"><Spin /></div></div>
  if (failed || !detail) {
    return (
      <div className="ap-body">
        <div className="ap-empty">
          <div className="ap-empty-icon" aria-hidden="true">⚠️</div>
          <div className="ap-empty-title">{t('appAdOrders.detailLoadFailed')}</div>
          <div className="ap-empty-sub">{t('appAdOrders.loadFailedHint')}</div>
          <button type="button" className="ap-retry" onClick={load}>{t('appAdOrders.reload')}</button>
        </div>
      </div>
    )
  }

  const color = ORDER_STATUS_COLOR[detail.status] || ORDER_STATUS_COLOR[5]
  const multiProduct = (detail.products?.length ?? 0) > 1
  const adName = (detail.algoType === AlgorithmType.NEW_STORE_AD ? detail.algoName : detail.adName)?.trim() || t('orderDetail.adNameNotRecorded')
  const adId = detail.algoType === AlgorithmType.NEW_STORE_AD ? formatMerchantBusinessId(detail.algoCode) : adIdSuffix(detail)
  const idLabel = t(detail.algoType === AlgorithmType.NEW_STORE_AD ? 'orderDetail.colAlgorithmId' : 'appAdOrders.adId')
  const brandName = brandLabel(detail.brand, t)
  const channelName = detail.channel == null ? t('appAdOrders.channelUnrecorded') : t(ORDER_CHANNEL_NAME[detail.channel] || 'appAdOrders.channelUnknown')
  const refundProduct = refundTarget?.productId ? detail.products?.find(p => p.productId === refundTarget.productId) : undefined
  const refundPaid = refundTarget?.productId ? refundProduct?.amount : detail.actualAmount

  return (
    <>
    <div className="ap-od-shell-head">
      {/* 固定公共头部：切换订单信息与推广数据时不替换订单身份。 */}
      <div className="ap-od-head">
        <div className="ap-od-head-top">
          <span className="ap-od-name" aria-label={t('appAdOrders.adNameAria', { name: adName })}>{adName}</span>
          <span className="ap-adcard-owned" style={{ color: color.fg, background: color.bg }}>
            {t(ORDER_STATUS_LABEL_KEY[detail.status] || 'appAdOrders.unknown')}
          </span>
        </div>
        <div className="ap-od-order-no">{t('appAdOrders.orderNo')} {detail.orderNo}</div>
        <div className="ap-ord-meta ap-ord-tags" aria-label={t('appAdOrders.adInfo')}>
          <span className="ap-ord-tag" title={`${idLabel} ${adId}`} aria-label={`${idLabel} ${adId}`}>{idLabel} {adId}</span>
          <span className="ap-ord-tag">{adTypeName(detail.algoType)}</span>
          <span className="ap-ord-tag" aria-label={t('appAdOrders.brandAria', { name: brandName })}>{brandName}</span>
          <span className="ap-ord-tag" aria-label={t('appAdOrders.channelAria', { name: channelName })}>{channelName}</span>
        </div>
      </div>
      <AppSegmentedControl<MerchantOrderSection> ariaLabel={t('appAdOrders.detailTabsAria')} value={section} onChange={changeSection}
        items={[{ value: 'order', label: t('appAdOrders.orderInfo') }, { value: 'promotion', label: t('appAdOrders.promotionData') }]} />
    </div>
    <div className="ap-body ap-od-body">
      {section === 'order' ? <>
      {/* 订单信息 */}
      <div className="ap-card ap-od-kv">
        <div className="ap-kv"><span>{t('appAdOrders.orderTime')}</span><b>{formatTime(detail.orderTime ?? detail.createdAt)}</b></div>
        {detail.algoType !== AlgorithmType.NEW_STORE_AD && <div className="ap-kv"><span>{t('appAdOrders.payTime')}</span><b>{formatTime(detail.payTime)}</b></div>}
        <div className="ap-kv"><span>{t('appAdOrders.store')}</span><b>{detail.storeName || '-'}</b></div>
        {detail.algoType === AlgorithmType.TRAFFIC_AD && detail.items.some(item => item.trafficStartAt) && (
          <div className="ap-kv"><span>{t('appAdOrders.startTime')}</span><b>{formatTime(detail.items.find(item => item.trafficStartAt)?.trafficStartAt ?? undefined)}</b></div>
        )}
        {detail.algoType === AlgorithmType.NEW_STORE_AD ? <>
          <div className="ap-kv"><span>{t('merchantApp.purchaseDate')}</span><b>{formatTime(detail.orderTime ?? detail.createdAt).slice(0, 10)}</b></div>
          <div className="ap-kv"><span>{t('orderDetail.deductDays')}</span><b>{detail.giftDays == null ? '--' : t('orderDetail.daysUnit', { count: detail.giftDays })}</b></div>
          <div className="ap-kv"><span>{t('promotionOrderManage.colOrderStatus')}</span><b>{t(ORDER_STATUS_LABEL_KEY[detail.status] || 'appAdOrders.unknown')}</b></div>
        </> : <>
          <div className="ap-kv"><span>{t('appAdOrders.originalPrice')}</span><b>MOP {formatMop(detail.originalAmount)}</b></div>
          <div className="ap-kv"><span>{t('appAdOrders.discount')}</span><b>- MOP {formatMop(detail.discountAmount)}</b></div>
          {detail.giftAmount ? (
            <div className="ap-kv"><span>{t('appAdOrders.giftDiscount')}</span><b>- MOP {formatMop(detail.giftAmount)}</b></div>
          ) : null}
          <div className="ap-kv">
            <span>{t('appAdOrders.actualPaid')}</span>
            <b style={{ color: 'var(--brand)' }}>MOP {formatMop(detail.actualAmount)}</b>
          </div>
          {detail.refundAmount ? (
            <div className="ap-kv"><span>{t('appAdOrders.refunded')}</span><b>MOP {formatMop(detail.refundAmount)}</b></div>
          ) : null}
        </>}
      </div>

      {/* 购买明细：按类型分派 */}
      <div className="ap-card">
        <div className="ap-section-title" style={{ marginTop: 0 }}>{t('appAdOrders.purchaseDetail')} · {purchaseSummary(detail, t)}</div>

        {detail.algoType === AlgorithmType.INVINCIBLE_STAR && (detail.dateSlots?.length ?? 0) > 0 && (
          detail.dateSlots!.map((ds, i) => (
            <div key={i} className="ap-od-row">
              <div className="ap-od-row-main">
                <div className="ap-od-row-title">{ds.date}</div>
                <div className="ap-od-row-sub">{regionName(ds.region)}</div>
              </div>
              <span className="ap-od-row-side">{ds.slots.map(mealSlotLabel).join('、')}</span>
            </div>
          ))
        )}

        {detail.algoType === AlgorithmType.NEW_STORE_AD && <MerchantPurchaseDates dates={detail.purchaseDays ?? []} formatDate={date => date} />}
        {detail.algoType === AlgorithmType.HOT_REVIVE_AD
          && (detail.purchaseDays?.length ?? 0) > 0 && (
          detail.purchaseDays!.map((day) => (
            <div key={day} className="ap-od-row">
              <div className="ap-od-row-main">
                <div className="ap-od-row-title">{day}</div>
              </div>
              <span className="ap-od-row-side">{t('appAdOrders.summaryDays', { count: 1 })}</span>
            </div>
          ))
        )}

        {detail.algoType === AlgorithmType.POPULAR_MERCHANT_KA && (
          <>
            {(detail.skinNames ?? []).map((skin) => (
              <div key={skin} className="ap-od-row">
                <div className="ap-od-row-main">
                  <div className="ap-od-row-title">{skin}</div>
                  <div className="ap-od-row-sub">{t('appAdOrders.summaryDays', { count: (detail.purchaseDays ?? []).length })}</div>
                </div>
              </div>
            ))}
          </>
        )}

        {detail.algoType === AlgorithmType.GOLDEN_SIGNBOARD
          && (detail.labelDates?.length ?? 0) > 0 && (
          detail.labelDates!.map((group) => (
            <div key={`${group.label}-${group.scenario ?? ''}`} className="ap-od-row">
              <div className="ap-od-row-main">
                <div className="ap-od-row-title">{group.label}</div>
                <div className="ap-od-row-sub">{t('appAdOrders.summaryDays', { count: group.dates.length })}</div>
              </div>
            </div>
          ))
        )}

        {/* 商品订单：按商品汇总，多商品时每行可单独退款 */}
        {(detail.products?.length ?? 0) > 0 && detail.products!.map((p) => {
          const active = p.activeCount ?? p.cellCount
          return (
            <div key={p.productId} className="ap-od-row">
              <div className="ap-od-row-main">
                <div className="ap-od-row-title">{p.productName || t('appAdOrders.productNameUnrecorded')}</div>
                <div className="ap-od-row-sub">
                  {t('appAdOrders.productActive', { active, count: p.cellCount, stores: p.stores?.length ?? 0 })}
                </div>
              </div>
              {multiProduct && refundable && active > 0 && (
                <button
                  type="button"
                  className="ap-od-refund-link"
                  onClick={() => confirmRefund(p.productId)}
                >
                  {t('appAdOrders.refund')}
                </button>
              )}
            </div>
          )
        })}
      </div>

      {/* 底部仅保留退款入口，推广数据通过顶部页签查看。 */}
      {refundable && !multiProduct && (
        <div className="ap-od-actions">
          <button type="button" className="ap-od-refund-btn" onClick={() => confirmRefund()}>
            {t('appAdOrders.requestRefund')}
          </button>
        </div>
      )}
      {!refundable && (detail.status === 1 || detail.status === 2) && (
        <div className="ap-od-hint">{t('orderDetail.refundNotAllowedTip')}</div>
      )}
      </> : <MerchantPromoData embedded nav={nav} orderNo={detail.orderNo} algoType={detail.algoType}
        view={promotionView} selectedDate={promotionDate} period={promotionPeriod} onViewChange={changePromotionView} onPeriodChange={changePromotionPeriod} />}
    </div>
    {/* 遮罩与滚动区同级，直接挂在手机屏容器内，不使用后台 body 传送门。 */}
    {refundTarget && <div className="ap-dialog-mask ap-refund-mask" onClick={event => {
      if (event.target === event.currentTarget) closeRefund()
    }}>
      <div ref={refundPanel} className="ap-dialog-panel ap-refund-confirm" role="dialog" aria-modal="true"
        aria-label={t(refundTarget.productId ? 'appAdOrders.refundProductTitle' : 'appAdOrders.refundTitle')} aria-busy={refunding} tabIndex={-1}>
        <div className="ap-dialog-title">{t(refundTarget.productId ? 'appAdOrders.refundProductTitle' : 'appAdOrders.refundTitle')}</div>
        <div className="ap-dialog-text">{t('appAdOrders.refundDestination')}</div>
        <div className="ap-refund-summary">
          <div className="ap-refund-ad-name">{adName}</div>
          {refundProduct && <div className="ap-refund-order-no">{refundProduct.productName || t('appAdOrders.productNameUnrecorded')}</div>}
          <div className="ap-refund-order-no">{t('appAdOrders.orderNo')} {detail.orderNo}</div>
          {detail.algoType === AlgorithmType.NEW_STORE_AD
            ? <div className="ap-refund-money"><span>{t('orderDetail.deductDays')}</span><b>{detail.giftDays == null ? '--' : t('orderDetail.daysUnit', { count: detail.giftDays })}</b></div>
            : <div className="ap-refund-money"><span>{t(refundTarget.productId ? 'appAdOrders.refundProductPaid' : 'appAdOrders.refundPaid')}</span>
              <b>{refundPaid == null ? '--' : `MOP ${formatMop(refundPaid)}`}</b></div>}
          {!refundTarget.productId && detail.trafficRefundPreview?.allowRefund && <div className="ap-refund-money">
            <span>{t('appAdOrders.refundEstimate')}</span><b>MOP {formatMop(detail.trafficRefundPreview.refundAmount)}</b>
          </div>}
        </div>
        <p className="ap-refund-note">{t('appAdOrders.refundNote')}</p>
        {refundError && <div className="ap-dialog-text ap-refund-error" role="alert">{refundError}</div>}
        <div className="ap-dialog-actions">
          <button ref={refundCancel} type="button" className="ap-btn is-plain" disabled={refunding} onClick={closeRefund}>{t('appAdOrders.cancelRefund')}</button>
          <button type="button" className="ap-btn is-danger" disabled={refunding} onClick={() => { void submitRefund() }}>{t(refunding ? 'appAdOrders.submitting' : 'appAdOrders.confirmRefund')}</button>
        </div>
      </div>
    </div>}
    </>
  )
}
