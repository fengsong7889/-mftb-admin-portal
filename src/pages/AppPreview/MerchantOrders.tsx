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
import { ORDER_STATUS_COLOR, ORDER_STATUS_NAME, regionName, mealSlotLabel } from './constants'
import { adTypeName } from './adCatalog'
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

/* ───────────────── 订单列表 ───────────────── */

export function OrdersScreen({ nav, algoType }: {
  nav: MobileNavApi<MerchantScreen>
  algoType?: number
}) {
  const [orders, setOrders] = useState<AdOrder[]>([])
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [filter, setFilter] = useState<number | 0>(algoType ?? 0)

  const load = useCallback(() => {
    setLoading(true)
    setFailed(false)
    fetchAdOrders({ page: 1, size: 50 })
      .then((res) => setOrders(res.records ?? []))
      .catch(() => { setOrders([]); setFailed(true) })
      .finally(() => setLoading(false))
  }, [])

  useEffect(() => { load() }, [load])

  /** 从卡片「查看訂單」进来时预筛该类型，同时允许在页内切回全部 */
  useEffect(() => { setFilter(algoType ?? 0) }, [algoType])

  const types = useMemo(() => {
    const set = new Set<number>()
    orders.forEach((o) => set.add(o.algoType))
    return [...set].sort((a, b) => a - b)
  }, [orders])

  const visible = useMemo(
    () => (filter ? orders.filter((o) => o.algoType === filter) : orders),
    [orders, filter],
  )

  return (
    <div className="ap-body">
      {/* 类型筛选：只有存在多种类型时才显示，避免单个类型时占位 */}
      {types.length > 1 && (
        <div className="ap-bd-ranges" role="tablist" aria-label="廣告類型">
          <button
            type="button"
            role="tab"
            aria-selected={filter === 0}
            className={`ap-bd-range${filter === 0 ? ' is-active' : ''}`}
            onClick={() => setFilter(0)}
          >
            全部
          </button>
          {types.map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={filter === t}
              className={`ap-bd-range${filter === t ? ' is-active' : ''}`}
              onClick={() => setFilter(t)}
            >
              {adTypeName(t)}
            </button>
          ))}
        </div>
      )}

      {loading ? (
        <div className="ap-empty-tip"><Spin /></div>
      ) : failed ? (
        <div className="ap-empty">
          <div className="ap-empty-icon" aria-hidden="true">⚠️</div>
          <div className="ap-empty-title">訂單加載失敗</div>
          <div className="ap-empty-sub">可能是網絡或權限問題，請稍後重試</div>
          <button type="button" className="ap-retry" onClick={load}>重新載入</button>
        </div>
      ) : visible.length === 0 ? (
        <div className="ap-empty">
          <div className="ap-empty-icon" aria-hidden="true">🧾</div>
          <div className="ap-empty-title">暫無訂單</div>
          <div className="ap-empty-sub">{filter ? '該類型下還沒有訂單' : '購買廣告後可在此查看訂單'}</div>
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
                <span className="ap-ord-type">{adTypeName(o.algoType)}</span>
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
    </div>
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
