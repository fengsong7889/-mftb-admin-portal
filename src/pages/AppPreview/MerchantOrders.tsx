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
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Modal, Spin, message } from 'antd'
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
import { AlgorithmType } from '@mftb/contracts/recommendConstants'
import { UI_TO_BACKEND_BRAND } from '../_shared/ad-promotion/gridConstants'
import { ORDER_STATUS_COLOR, ORDER_STATUS_NAME, regionName, mealSlotLabel } from './constants'
import { adTypeName, adTypeOrder, PURCHASABLE_TYPES } from './adCatalog'
import { useMerchant } from './merchantContext'
import { readCurrentStore } from './MerchantStorePicker'
import { type MerchantScreen, type MobileNavApi } from './nav'

/** 购买数量文案：按类型取对应字段，避免把「天數」写成「時段」 */
export function purchaseSummary(o: AdOrder): string {
  switch (o.algoType) {
    case AlgorithmType.INVINCIBLE_STAR:
      return `${o.itemCount ?? 0} 個時段`
    case AlgorithmType.HOT_REVIVE_AD:
    case AlgorithmType.NEW_STORE_AD:
      return `${o.purchaseDays?.length ?? o.itemCount ?? 0} 天`
    case AlgorithmType.POPULAR_MERCHANT_KA:
      return `${o.skinNames?.length ?? o.itemCount ?? 0} 個皮膚`
    case AlgorithmType.GOLDEN_SIGNBOARD:
      return `${o.labelDates?.length ?? o.itemCount ?? 0} 個標籤`
    case AlgorithmType.TRAFFIC_AD:
      return `${o.itemCount ?? 0} 次曝光`
    default:
      return `${o.itemCount ?? 0} 項`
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

function brandLabel(brand?: string): string {
  if (brand === 'flashBee') return '閃蜂'
  if (brand === 'mFood') return 'MFOOD'
  return ''
}

/* ───────────────── 订单列表 ───────────────── */

type RecordTab = 'all' | 'pending' | 'active' | 'completed' | 'refunded'

const RECORD_TABS: { value: RecordTab; label: string }[] = [
  { value: 'all', label: '全部' },
  { value: 'pending', label: '待推廣' },
  { value: 'active', label: '推廣中' },
  { value: 'completed', label: '已完成' },
  { value: 'refunded', label: '已退款' },
]

type RangeDays = 7 | 30 | 'custom'

const RANGE_OPTIONS: { value: RangeDays; label: string }[] = [
  { value: 7, label: '近 7 天' },
  { value: 30, label: '近 30 天' },
  { value: 'custom', label: '自定義' },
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
      message.warning('請選擇完整的查詢週期')
      return
    }
    if (draftRange === 'custom' && dayjs(draftCustomFrom).isAfter(dayjs(draftCustomTo), 'day')) {
      message.warning('開始日期不能晚於結束日期')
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
        <div className="ap-fin-quick-scroll" role="tablist" aria-label="推廣記錄狀態">
          {RECORD_TABS.map((item) => (
            <button
              key={item.value}
              type="button"
              role="tab"
              aria-selected={tab === item.value}
              className={`ap-fin-chip${tab === item.value ? ' is-active' : ''}`}
              onClick={() => setTab(item.value)}
            >
              {item.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          className={`ap-fin-filter-button${hasFilter ? ' has-filter' : ''}`}
          onClick={openFilter}
        >
          <FilterOutlined />
          <span>篩選</span>
        </button>
      </div>

      {loading ? (
        <div className="ap-empty-tip"><Spin /></div>
      ) : failed ? (
        <div className="ap-empty">
          <div className="ap-empty-icon" aria-hidden="true">⚠️</div>
          <div className="ap-empty-title">訂單加載失敗</div>
          <div className="ap-empty-sub">可能是網絡或權限問題，請稍後重試</div>
          <button type="button" className="ap-retry" onClick={() => load(1, false)}>重新載入</button>
        </div>
      ) : visible.length === 0 ? (
        <div className="ap-empty">
          <div className="ap-empty-icon" aria-hidden="true">🧾</div>
          <div className="ap-empty-title">{tab === 'all' ? '暫無推廣記錄' : tab === 'pending' ? '暫無待推廣訂單' : tab === 'active' ? '暫無推廣中訂單' : tab === 'completed' ? '暫無已完成訂單' : '暫無已退款訂單'}</div>
          <div className="ap-empty-sub">切換推廣狀態或查詢週期後再查看</div>
        </div>
      ) : (
        visible.map((o) => {
          const color = ORDER_STATUS_COLOR[o.status] || ORDER_STATUS_COLOR[5]
          return (
            <div
              key={o.orderNo}
              className="ap-ord-card"
              onClick={() => nav.push({ key: 'orderDetail', orderNo: o.orderNo })}
            >
              <div className="ap-ord-head">
                <div className="ap-ord-title-row">
                  <span className="ap-ord-type">{adTypeName(o.algoType)}</span>
                  {brandLabel(o.brand) && <span className="ap-ord-brand">{brandLabel(o.brand)}</span>}
                </div>
                <span className="ap-adcard-owned" style={{ color: color.fg, background: color.bg }}>
                  {ORDER_STATUS_NAME[o.status] || '未知'}
                </span>
              </div>
              <div className="ap-ord-store">{o.storeName || o.groupName || '-'}</div>
              <div className="ap-ord-meta">
                <span>{purchaseRange(o)}</span>
                <span>·</span>
                <span>{purchaseSummary(o)}</span>
              </div>
              <div className="ap-ord-foot">
                <span className="ap-ord-time">{formatTime(o.orderTime ?? o.createdAt)}</span>
                <span className="ap-ord-amount">MOP {formatMop(o.actualAmount)}</span>
              </div>
            </div>
          )
        })
      )}
      {loadingMore && <div className="ap-empty-tip"><Spin size="small" /></div>}
      {!loading && !loadingMore && !failed && visible.length > 0 && !hasMore && (
        <div className="ap-empty-tip">已載入全部推廣記錄</div>
      )}
    </div>

    {filterOpen && (
      <div className="ap-fin-filter-mask" onClick={() => setFilterOpen(false)}>
        <div
          className="ap-fin-filter-panel"
          role="dialog"
          aria-modal="true"
          aria-label="篩選推廣記錄"
          onClick={(event) => event.stopPropagation()}
        >
          <div className="ap-fin-filter-header">
            <b>篩選推廣記錄</b>
            <button type="button" aria-label="關閉" onClick={() => setFilterOpen(false)}>
              <CloseOutlined />
            </button>
          </div>
          <div className="ap-fin-filter-content">
            <div className="ap-fin-panel-section">
              <div className="ap-fin-panel-label">推廣狀態</div>
              <div className="ap-fin-panel-grid">
                {RECORD_TABS.map((item) => (
                  <button
                    key={item.value}
                    type="button"
                    className={`ap-fin-panel-option${draftTab === item.value ? ' is-active' : ''}`}
                    onClick={() => setDraftTab(item.value)}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="ap-fin-panel-section">
              <div className="ap-fin-panel-label">廣告類型</div>
              <div className="ap-fin-panel-grid">
                <button
                  type="button"
                  className={`ap-fin-panel-option${draftAdTypeFilter === 0 ? ' is-active' : ''}`}
                  onClick={() => setDraftAdTypeFilter(0)}
                >
                  全部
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
              <div className="ap-fin-panel-label">查詢週期</div>
              <div className="ap-fin-range" role="tablist" aria-label="查詢週期">
                {RANGE_OPTIONS.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    role="tab"
                    aria-selected={draftRange === option.value}
                    className={`ap-fin-range-item${draftRange === option.value ? ' is-active' : ''}`}
                    onClick={() => setDraftRange(option.value)}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
              {draftRange === 'custom' && (
                <div className="ap-fin-custom-date">
                  <input type="date" value={draftCustomFrom} onChange={(event) => setDraftCustomFrom(event.target.value)} />
                  <span>至</span>
                  <input type="date" value={draftCustomTo} onChange={(event) => setDraftCustomTo(event.target.value)} />
                </div>
              )}
            </div>
          </div>
          <div className="ap-fin-panel-footer">
            <button type="button" className="is-plain" onClick={resetDraft}>重置</button>
            <button type="button" className="is-primary" onClick={confirmFilter}>確定</button>
          </div>
        </div>
      </div>
    )}
    </>
  )
}

/* ───────────────── 订单详情 ───────────────── */

export function OrderDetailScreen({ orderNo, nav }: {
  orderNo: string
  nav: MobileNavApi<MerchantScreen>
}) {
  const [detail, setDetail] = useState<AdOrderDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)

  const load = useCallback(() => {
    let alive = true
    setLoading(true)
    setFailed(false)
    fetchAdOrderDetail(orderNo)
      .then((d) => { if (alive) setDetail(d) })
      .catch(() => { if (alive) { setDetail(null); setFailed(true) } })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [orderNo])

  useEffect(() => { load() }, [load])

  /** 可退款：开关允许，且订单仍在待推廣/推廣中 */
  const refundable = !!detail
    && detail.refundEnabled === 1
    && (detail.status === 1 || detail.status === 2)

  const confirmRefund = (productId?: string) => {
    if (!detail) return
    Modal.confirm({
      title: productId ? '確認退款該商品？' : '確認申請退款？',
      className: 'custom-confirm-modal',
      icon: <span className="confirm-icon-wrapper confirm-icon-wrapper--danger"><span className="confirm-icon-text">!</span></span>,
      okText: '確認退款',
      cancelText: '取消',
      okButtonProps: { danger: true },
      content: (
        <div className="confirm-info-card">
          <div className="confirm-info-row">
            <span>訂單：</span><b>{detail.orderNo}</b>
          </div>
          <div className="confirm-info-row">
            <span>{productId ? '該商品實付' : '實付金額'}：</span>
            <b>MOP {formatMop(productId
              ? detail.products?.find((p) => p.productId === productId)?.amount
              : detail.actualAmount)}</b>
          </div>
          <div className="confirm-info-row">
            <span>退款說明：</span>
            <b>按取消扣費梯度計算，已投放部分可能扣除費用；退款將回補推廣金賬戶</b>
          </div>
        </div>
      ),
      onOk: async () => {
        try {
          const next = productId
            ? await refundAdOrderProduct(orderNo, productId)
            : await refundAdOrder(orderNo)
          setDetail(next)
          message.success('退款申請已提交')
        } catch (err) {
          message.error(err instanceof Error ? err.message : '退款失敗，請稍後重試')
          throw err
        }
      },
    })
  }

  if (loading) return <div className="ap-body"><div className="ap-empty-tip"><Spin /></div></div>
  if (failed || !detail) {
    return (
      <div className="ap-body">
        <div className="ap-empty">
          <div className="ap-empty-icon" aria-hidden="true">⚠️</div>
          <div className="ap-empty-title">訂單詳情加載失敗</div>
          <div className="ap-empty-sub">可能是網絡或權限問題，請稍後重試</div>
          <button type="button" className="ap-retry" onClick={load}>重新載入</button>
        </div>
      </div>
    )
  }

  const color = ORDER_STATUS_COLOR[detail.status] || ORDER_STATUS_COLOR[5]
  const multiProduct = (detail.products?.length ?? 0) > 1

  return (
    <div className="ap-body">
      {/* 头部：类型 + 状态 + 方案名 */}
      <div className="ap-od-head">
        <div className="ap-od-head-top">
          <span className="ap-od-type">{adTypeName(detail.algoType)}</span>
          <span className="ap-adcard-owned" style={{ color: color.fg, background: color.bg }}>
            {ORDER_STATUS_NAME[detail.status] || '未知'}
          </span>
        </div>
        <div className="ap-od-algo">{detail.algoName}</div>
        <div className="ap-od-order-no">訂單號 {detail.orderNo}</div>
      </div>

      {/* 订单信息 */}
      <div className="ap-card ap-od-kv">
        <div className="ap-kv"><span>下單時間</span><b>{formatTime(detail.orderTime ?? detail.createdAt)}</b></div>
        <div className="ap-kv"><span>支付時間</span><b>{formatTime(detail.payTime)}</b></div>
        <div className="ap-kv"><span>投放門店</span><b>{detail.storeName || '-'}</b></div>
        <div className="ap-kv"><span>原價</span><b>MOP {formatMop(detail.originalAmount)}</b></div>
        <div className="ap-kv"><span>優惠</span><b>- MOP {formatMop(detail.discountAmount)}</b></div>
        {detail.giftAmount ? (
          <div className="ap-kv"><span>贈送抵扣</span><b>- MOP {formatMop(detail.giftAmount)}</b></div>
        ) : null}
        <div className="ap-kv">
          <span>實付</span>
          <b style={{ color: 'var(--brand)' }}>MOP {formatMop(detail.actualAmount)}</b>
        </div>
        {detail.refundAmount ? (
          <div className="ap-kv"><span>已退款</span><b>MOP {formatMop(detail.refundAmount)}</b></div>
        ) : null}
      </div>

      {/* 购买明细：按类型分派 */}
      <div className="ap-card">
        <div className="ap-section-title" style={{ marginTop: 0 }}>購買明細 · {purchaseSummary(detail)}</div>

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

        {(detail.algoType === AlgorithmType.HOT_REVIVE_AD || detail.algoType === AlgorithmType.NEW_STORE_AD)
          && (detail.purchaseDays?.length ?? 0) > 0 && (
          detail.purchaseDays!.map((day) => (
            <div key={day} className="ap-od-row">
              <div className="ap-od-row-main">
                <div className="ap-od-row-title">{day}</div>
              </div>
              <span className="ap-od-row-side">1 天</span>
            </div>
          ))
        )}

        {detail.algoType === AlgorithmType.POPULAR_MERCHANT_KA && (
          <>
            {(detail.skinNames ?? []).map((skin) => (
              <div key={skin} className="ap-od-row">
                <div className="ap-od-row-main">
                  <div className="ap-od-row-title">{skin}</div>
                  <div className="ap-od-row-sub">{(detail.purchaseDays ?? []).length} 天</div>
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
                <div className="ap-od-row-sub">{group.dates.length} 天</div>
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
                <div className="ap-od-row-title">{p.productName || p.productId}</div>
                <div className="ap-od-row-sub">
                  {active}/{p.cellCount} 個格子 · {p.stores?.length ?? 0} 家適用門店
                </div>
              </div>
              {multiProduct && refundable && active > 0 && (
                <button
                  type="button"
                  className="ap-od-refund-link"
                  onClick={() => confirmRefund(p.productId)}
                >
                  退款
                </button>
              )}
            </div>
          )
        })}
      </div>

      {/* 底部操作：推广数据 + 退款 */}
      <div className="ap-od-actions">
        <button
          type="button"
          className="ap-adcard-btn"
          onClick={() => nav.push({ key: 'promoData', orderNo: detail.orderNo, algoType: detail.algoType })}
        >
          查看推廣數據
        </button>
        {refundable && !multiProduct && (
          <button type="button" className="ap-od-refund-btn" onClick={() => confirmRefund()}>
            申請退款
          </button>
        )}
      </div>
      {!refundable && detail.status !== 4 && detail.status !== 5 && (
        <div className="ap-od-hint">該訂單未開放退款（退款開關已關閉）</div>
      )}
    </div>
  )
}
