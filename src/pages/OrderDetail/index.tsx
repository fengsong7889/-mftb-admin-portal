import { useEffect, useState, useMemo, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Tag, Descriptions, Card, Empty, Modal, message, Space, Tabs, Spin, Result } from 'antd'
import {
  CheckOutlined, ClockCircleOutlined, CloseOutlined,
  ShopOutlined, FileTextOutlined, DollarOutlined,
  ExclamationCircleOutlined, RollbackOutlined, DownOutlined, RightOutlined,
  BarChartOutlined, EyeOutlined, AimOutlined, FireOutlined, HourglassOutlined,
} from '@ant-design/icons'
import DetailPageHeader from '@/components/DetailPageHeader'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  fetchAdOrderDetail,
  fetchAdPricingActive,
  fetchAdRevivePricingActive,
  fetchAdSignboardPricingActive,
  fetchAdTimeSlotPricingDetail,
  refundAdOrder,
  cancelAdOrder,
} from '@/api/adPromotion'
import type { AdOrderDetail } from '@/api/adPromotion'
import { AlgorithmType, REGION_LABEL_KEY } from '@mftb/contracts/recommendConstants'
import { BIZ_CHANNEL } from '@/constants/bizChannel'
import { type TrafficChannelPricing } from '../AdSales/types'
import { summarizeStoreGroups } from '../AdSales/productStoreGroups'
import { loadTrafficChannelPricing } from '../_shared/ad-promotion/trafficPricing'
import { useCountUp } from '@/hooks/useCountUp'
import AnimatedNumber from '@/components/AnimatedNumber'
import { OrderStatus, AppType, RecommendChannel, RecommendType, MEAL_SLOT_LABEL, RECOMMEND_TYPE_ICON, ORDER_CHANNEL_TO_TRAFFIC_BIZ, getStageIndex, getStageTime, parseCancelFeeTiers, parseDiscountTiers, parseDayDiscountTiers, groupSlotRowsByRegion, groupPromoRowsByRegion, productInfoOf } from './orderUtils'
import type { OrderItem, SlotPriceItem, PromoRecord } from './orderUtils'
import { toDetailOrder, REFUNDED_BEFORE_PROMO_IDS, TERMINAL_STATUSES } from './mockOrderData'
import PromotionPathsDrawer, { type PromotionPathScope } from './PromotionPathsDrawer'

/* ---- 动画百分比组件 ---- */
function AnimatedPercent({ values, suffix = '%' }: { values: number[]; suffix?: string }) {
  const avg = values.length > 0 ? values.reduce((s, v) => s + v, 0) / values.length : 0
  const [display, setDisplay] = useState(0)
  const rafRef = useRef<number>(0)
  useEffect(() => {
    const start = performance.now()
    const duration = 1200
    const animate = (now: number) => {
      const elapsed = now - start
      const progress = Math.min(elapsed / duration, 1)
      const eased = progress === 1 ? 1 : 1 - Math.pow(2, -10 * progress)
      setDisplay(+(avg * eased).toFixed(1))
      if (progress < 1) {
        rafRef.current = requestAnimationFrame(animate)
      }
    }
    rafRef.current = requestAnimationFrame(animate)
    return () => cancelAnimationFrame(rafRef.current)
  }, [avg])
  return <>{display}{suffix}</>
}

/* ---- 卡片标题组件 ---- */
function CardTitle({ icon, text }: { icon: React.ReactNode; text: string }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
      <div style={{
        width: 24, height: 24, borderRadius: 6, background: 'var(--info-soft)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}>
        {icon}
      </div>
      <span style={{ fontSize: 15, fontWeight: 600, color: 'var(--text-1)' }}>{text}</span>
    </div>
  )
}

/* ---- 商品名稱单元格 ---- */
/**
 * 「商品ID · 商品名稱」：ID 用次要样式，名稱用品牌色当作可点入口，整列点開商品詳情（含跨集团适用门店）。
 * <p>不加下划线：表格里一排下划线会把商品列看成纯装饰的链接堆，颜色已经足够表达可点；
 * 用 role=button + 键盘事件而不是只挂 onClick：表格里的可点元素也要能键盘访问。
 */
function ProductCell({ pid, name, onOpen }: { pid?: string; name?: string; onOpen: (pid: string) => void }) {
  if (!pid) return <span style={{ color: 'var(--text-3)' }}>—</span>
  return (
    <span
      role="button"
      tabIndex={0}
      onClick={() => onOpen(pid)}
      onKeyDown={e => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onOpen(pid)
        }
      }}
      style={{ cursor: 'pointer', display: 'inline-block', maxWidth: '100%' }}
    >
      <span className="num" style={{ color: 'var(--text-3)', fontSize: 12 }}>{pid}</span>
      <span style={{ color: 'var(--text-3)', margin: '0 4px' }}>·</span>
      <span style={{ color: 'var(--brand)' }}>{name || pid}</span>
    </span>
  )
}

/* ---- 主组件 ---- */
export default function OrderDetail() {
  const navigate = useNavigate()
  const { t } = useTranslation()

  // 枚舉標籤（依賴 t，定義在組件內以便響應語言切換）
  const statusLabel = (v: OrderStatus) => {
    const map: Partial<Record<OrderStatus, { label: string; color: string }>> = {
      [OrderStatus.PENDING_PROMOTION]: { label: t('promotionOrderManage.statusPending'), color: 'blue' },
      [OrderStatus.PROMOTING]: { label: t('promotionOrderManage.statusPromoting'), color: 'green' },
      [OrderStatus.PROMOTED]: { label: t('promotionOrderManage.statusCompleted'), color: 'purple' },
      [OrderStatus.CANCELLED]: { label: t('promotionOrderManage.statusCancelled'), color: 'red' },
      [OrderStatus.ABORTED]: { label: t('promotionOrderManage.statusAborted'), color: 'orange' },
      [OrderStatus.REFUNDED]: { label: t('promotionOrderManage.statusRefunded'), color: 'red' },
    }
    return map[v] || { label: String(v), color: 'default' }
  }
  const appLabel = (v: AppType) => (v === AppType.SHANFENG ? t('common.flashBee') : 'mFood')
  const channelLabel = (v: RecommendChannel) => ({
    [RecommendChannel.DELIVERY]: t('promotionOrderManage.chDelivery'),
    [RecommendChannel.GROUP_BUY]: t('promotionOrderManage.chGroupBuy'),
    [RecommendChannel.SUPERMARKET]: t('promotionOrderManage.chSupermarket'),
  }[v])
  const recommendTypeLabel = (v: RecommendType) => {
    const map: Partial<Record<RecommendType, string>> = {
      [RecommendType.INVINCIBLE_STAR]: t('promotionReport.recTypeInvincibleStar'),
      [RecommendType.HOT_REVIVE_AD]: t('promotionReport.recTypeHotRevive'),
      [RecommendType.NEW_STORE_AD]: t('promotionReport.recTypeNewStore'),
      [RecommendType.TRAFFIC_AD]: t('promotionReport.recTypeTraffic'),
      [RecommendType.POPULAR_MERCHANT_KA]: t('promotionOrderManage.recTypePopular'),
      [RecommendType.GOLDEN_SIGNBOARD]: t('recommend.algoGoldenSignboard'),
      [RecommendType.TIME_SLOT_AD]: t('algorithm.typeTimeSlotAd'),
    }
    return map[v] || String(v)
  }
  // 餐段時段名（數據層 key → 展示名，響應語言切換）
  const slotLabel = (v: string) => {
    // 1. 全天
    if (v === '全天' || v === 'All Day') return t('orderDetail.allDay')
    // 2. API 原始 key（breakfast/lunch/afternoon/dinner/supper）→ 直接翻譯
    const keyMap: Record<string, string> = {
      breakfast: t('orderDetail.slotBreakfast'),
      lunch: t('orderDetail.slotLunch'),
      afternoon: t('orderDetail.slotAfternoon'),
      dinner: t('orderDetail.slotDinner'),
      supper: t('orderDetail.slotSupper'),
    }
    if (keyMap[v]) return keyMap[v]
    // 3. 中文標籤（mock 數據 / 已轉換數據）→ 反查 key 再翻譯
    const key = Object.entries(MEAL_SLOT_LABEL).find(([, label]) => label === v)?.[0]
    if (key && keyMap[key]) return keyMap[key]
    // 4. 無法識別 → 原樣返回
    return v
  }
  const [searchParams] = useSearchParams()
  const orderId = searchParams.get('id')
  const orderType = searchParams.get('type') || ''
  // 来源标识：透传回訂單列表，保證返回鏈路（廣告銷售 vs 店鋪推廣）不丟失
  const fromSource = searchParams.get('from') || ''
  // 入口 Tab 的頻道范围/Tab 标识也要透传：否则从团购入口进详情再返回列表就丢了分流
  const entryQuery = `${searchParams.get('channels') ? `&channels=${encodeURIComponent(searchParams.get('channels')!)}` : ''}${searchParams.get('tab') ? `&tab=${encodeURIComponent(searchParams.get('tab')!)}` : ''}`
  const backToListPath = `/promotion-order-manage?type=${encodeURIComponent(orderType)}${fromSource ? `&from=${encodeURIComponent(fromSource)}` : ''}${entryQuery}`
  const [order, setOrder] = useState<OrderItem | null>(null)
  const [refundModalVisible, setRefundModalVisible] = useState(false)
  const [slotsCollapsed, setSlotsCollapsed] = useState(false)
  const [promoAnimKey, setPromoAnimKey] = useState(0)
  /** 真實訂單後端加載中（初始即為 true，避免首幀閃現「訂單不存在」） */
  const [apiLoading, setApiLoading] = useState(() => {
    const oid = new URLSearchParams(window.location.hash.split('?')[1] || '').get('id')
    return !!oid
  })
  /** 加載失敗原因：not-found=訂單不存在 transient=後端暫不可用/網絡異常 */
  const [loadError, setLoadError] = useState<'not-found' | 'transient' | null>(null)
  /** 重試計數: 臨時失敗時點「重新加載」觸發重新請求 */
  const [retryKey, setRetryKey] = useState(0)
  /** 多商品訂單：原始詳情（商品行與商品詳情弹窗需要明細级商品归属，OrderItem 适配层不承载） */
  const [rawDetail, setRawDetail] = useState<AdOrderDetail | null>(null)
  /** 当前点开详情的商品編號（格子表與推廣數據表的商品列共用一个弹窗） */
  const [productInfoPid, setProductInfoPid] = useState<string | null>(null)
  /** 曝光路径下钻的统计范围（null=未打开）；阶段1 仅界面，路径数据为按范围总量拆分 */
  const [pathScope, setPathScope] = useState<PromotionPathScope | null>(null)

  // 从后端加载真实订单详情（id 即订单号），含计价配置中的退款规则与梯度折扣
  const loadApiOrder = async (orderNo: string): Promise<OrderItem> => {
    const detail = await fetchAdOrderDetail(orderNo)
    setRawDetail(detail)
    let pricing: {
      cancelFeeRules: { maxDays: number; feePercent: number }[]
      refundEnabled: boolean
      discountTiers: { minSlots: number; discount: number }[]
    } | undefined
    /** 時段推薦專用：傳入定價的時段折扣與天數檔位，費用明細才能拆兩段折扣 */
    let timeSlotPricing: Parameters<typeof toDetailOrder>[2]
    try {
      // 按算法類型取對應計價配置：盤活復蘇(3)/金字招牌(13)/無敵星星分開處理，避免聯合類型收窄丟失各自字段
      if (detail.algoType === 3) {
        const p = await fetchAdRevivePricingActive(detail.algoId).catch(() => null)
        if (p) {
          pricing = {
            cancelFeeRules: parseCancelFeeTiers(p.cancelFeeTiers ?? undefined),
            refundEnabled: p.refundEnabled === 1,
            discountTiers: parseDayDiscountTiers(p.discountTiers),
          }
        }
      } else if (detail.algoType === 13) {
        // 金字招牌無時段梯度折扣，僅取退款開關與取消扣費梯度（globalDiscountTiers 為全局折扣，不映射為梯度展示）
        const p = await fetchAdSignboardPricingActive(detail.algoId).catch(() => null)
        if (p) {
          pricing = {
            cancelFeeRules: parseCancelFeeTiers(p.cancelFeeTiers ?? undefined),
            refundEnabled: p.refundEnabled === 1,
            discountTiers: [],
          }
        }
      } else if (detail.algoType === 16) {
        // 時段推薦：algoId 存的是定價配置ID；取時段折扣與天數檔位供兩段式費用明細
        const p = await fetchAdTimeSlotPricingDetail(detail.algoId).catch(() => null)
        if (p) {
          pricing = {
            cancelFeeRules: parseCancelFeeTiers(p.cancelFeeTiers ?? undefined),
            refundEnabled: p.refundEnabled === 1,
            discountTiers: [],
          }
          let daysTiers: { minDays: number; discount: number }[] = []
          if (p.daysDiscountEnabled === 1 && p.daysDiscountTiers) {
            try {
              const arr: unknown = JSON.parse(p.daysDiscountTiers)
              if (Array.isArray(arr)) {
                daysTiers = (arr as { minDays?: number; discount?: number }[])
                  .map(t => ({ minDays: Number(t.minDays) || 0, discount: Number(t.discount) || 0 }))
                  .filter(t => t.minDays > 0 && t.discount > 0)
              }
            } catch { /* 配置解析失敗降級 */ }
          }
          timeSlotPricing = { slots: p.slots ?? [], daysTiers }
        }
      } else {
        const p = await fetchAdPricingActive(detail.algoId).catch(() => null)
        if (p) {
          pricing = {
            cancelFeeRules: parseCancelFeeTiers(p.cancelFeeTiers),
            refundEnabled: p.refundEnabled === 1,
            discountTiers: parseDiscountTiers(p.discountTiers),
          }
        }
      }
    } catch {
      // 计价配置缺失时使用默认规则
    }
    return toDetailOrder(detail, pricing, timeSlotPricing)
  }

  useEffect(() => {
    if (!orderId) return
    // 真實訂單：id 即訂單號，從後端加載（區分加載中 / 訂單不存在 / 臨時失敗）
    let cancelled = false
    setApiLoading(true)
    setLoadError(null)
    loadApiOrder(orderId)
      .then(o => { if (!cancelled) setOrder(o) })
      .catch((err: unknown) => {
        if (cancelled) return
        setOrder(null)
        const msg = err instanceof Error ? err.message : ''
        setLoadError(msg.includes('訂單不存在') ? 'not-found' : 'transient')
      })
      .finally(() => { if (!cancelled) setApiLoading(false) })
    return () => { cancelled = true }
  }, [orderId, retryKey])

  // 计算退款信息
  const refundInfo = useMemo(() => {
    if (!order) return null
    const rules = [...order.cancelFeeRules].sort((a, b) => a.maxDays - b.maxDays)
    const today = new Date()
    const promoStart = order.promoStartDate ? new Date(order.promoStartDate) : null

    // 已退款 → 以退款金額為源，反推扣費比例並匹配到對應規則
    if (order.status === OrderStatus.REFUNDED) {
      const refundAmount = order.refundAmount ?? 0
      const feePercent = order.actualPrice > 0
        ? Math.round((1 - refundAmount / order.actualPrice) * 100)
        : 0
      // 根據扣費比例匹配到對應的規則（feePercent 為0表示超出規則全額退款）
      const matchedRule = rules.find(r => r.feePercent === feePercent) ?? null
      const daysBefore = matchedRule?.maxDays ?? 0
      return { daysBefore, feePercent, refundAmount, matchedRule, isPromoting: false }
    }

    // 推广中或已完成 → 退款金额为0
    if (order.status === OrderStatus.PROMOTING || order.status === OrderStatus.PROMOTED) {
      return { daysBefore: 0, feePercent: 100, refundAmount: 0, matchedRule: null, isPromoting: true }
    }

    // 待推广 → 基于规则计算
    if (promoStart) {
      const diffMs = promoStart.getTime() - today.getTime()
      const daysBefore = Math.max(0, Math.ceil(diffMs / (1000 * 60 * 60 * 24)))
      // 找到匹配的扣费规则
      let feePercent = 100
      let matchedRule: { maxDays: number; feePercent: number } | null = null
      for (const rule of rules) {
        if (daysBefore <= rule.maxDays) {
          feePercent = rule.feePercent
          matchedRule = rule
          break
        }
      }
      // 如果天数大于所有规则的maxDays，不扣费
      if (daysBefore > rules[rules.length - 1]?.maxDays) {
        feePercent = 0
      }
      const refundAmount = Math.round(order.actualPrice * (1 - feePercent / 100))
      const refundGiftDays = Math.round((order.giftDays ?? 0) * (1 - feePercent / 100))
      return { daysBefore, feePercent, refundAmount, refundGiftDays, matchedRule, isPromoting: false }
    }
    return null
  }, [order])

  /** 投流廣告：退款口徑（手續費比例 / 是否允許退款）取自後端頻道定價配置 */
  const [trafficChannelPricing, setTrafficChannelPricing] = useState<TrafficChannelPricing[]>([])
  useEffect(() => {
    if (order?.recommendType !== RecommendType.TRAFFIC_AD) return
    let cancelled = false
    loadTrafficChannelPricing()
      .then(list => { if (!cancelled) setTrafficChannelPricing(list) })
      .catch(() => { if (!cancelled) setTrafficChannelPricing([]) })
    return () => { cancelled = true }
  }, [order])

  if (!order) {
    return (
      <div className="content-area" style={{ minHeight: 400, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        {apiLoading ? (
          <Spin size="large" tip={t('orderDetail.loading')}>
            <div style={{ width: 200, height: 80 }} />
          </Spin>
        ) : loadError === 'transient' ? (
          <Result
            status="warning"
            title={t('orderDetail.loadFailed')}
            subTitle={t('orderDetail.loadFailedSub')}
            extra={<Button type="primary" onClick={() => setRetryKey(k => k + 1)}>{t('orderDetail.reload')}</Button>}
          />
        ) : (
          <Empty description={t('orderDetail.notFound')} />
        )}
      </div>
    )
  }

  const statusInfo = statusLabel(order.status)
  const isRefunded = order.status === OrderStatus.REFUNDED
  const isNewStore = order.recommendType === RecommendType.NEW_STORE_AD
  const isPopular = order.recommendType === RecommendType.POPULAR_MERCHANT_KA
  const isRevive = order.recommendType === RecommendType.HOT_REVIVE_AD
  const isGoldenSignboard = order.recommendType === RecommendType.GOLDEN_SIGNBOARD
  const isTrafficAd = order.recommendType === RecommendType.TRAFFIC_AD
  /** 時段推薦廣告：無算法，algoId 存定價配置ID，名稱由運營自命名 */
  const isTimeSlotAd = order.recommendType === RecommendType.TIME_SLOT_AD

  /**
   * 打开曝光路径下钻：行入口继承该行维度与该行总量，整单入口用整单累计。
   * 曝光占比分母＝该范围总曝光（不是当前分页合计），由抽屉按范围展示。
   */
  const openPathScope = (
    kind: 'row' | 'order',
    dimensions: { label: string; value: string }[],
    recs: PromoRecord[],
  ) => {
    setPathScope({
      kind,
      orderNo: order.orderNo,
      dimensions,
      totalImpressions: recs.reduce((s, r) => s + r.impressions, 0),
      totalClicks: recs.reduce((s, r) => s + r.clicks, 0),
    })
  }

  /** 金字招牌標籤類型 → 中文翻譯映射 */
  const SIGNBOARD_LABEL_CN: Record<string, { label: string; icon: string; color: string }> = {
    hot: { label: '熱門', icon: '\uD83D\uDD25', color: 'var(--danger)' },
    popular: { label: '人氣', icon: '\uD83D\uDC51', color: '#FAAD14' },
    sales: { label: '銷量', icon: '\uD83D\uDCC8', color: 'var(--info)' },
    rating: { label: '好評', icon: '\u2B50', color: 'var(--success)' },
    repurchase: { label: '復購', icon: '\uD83D\uDD04', color: 'var(--purple)' },
    favorites: { label: '收藏', icon: '\u2764\uFE0F', color: '#EB2F96' },
    customers: { label: '顧客數', icon: '\uD83D\uDC65', color: '#13C2C2' },
  }

  /** 金字招牌場景 → 中文後綴 */
  const SIGNBOARD_SCENARIO_CN: Record<string, string> = {
    all_macau: '全澳對比',
    district: '商圈對比',
  }

  /** 格式化標籤+場景顯示（如：熱門-全澳對比） */
  const fmtSignboardLabel = (label: string, scenario?: string | null) => {
    const cfg = SIGNBOARD_LABEL_CN[label]
    const name = cfg?.label || label
    const suffix = scenario ? SIGNBOARD_SCENARIO_CN[scenario] : null
    return suffix ? `${name}-${suffix}` : name
  }

  /** 根據場景獲取推廣商圈顯示文案 */
  const getSignboardRegionDisplay = (scenario?: string | null) => {
    if (scenario === 'all_macau' || !scenario) {
      // 全澳對比 或 統計類（無場景）→ 全澳區域
      return '全澳區域'
    }
    if (scenario === 'district') {
      // 商圈對比 → 門店所在區域
      const regionVal = Array.isArray(order.region) ? order.region[0] : order.region
      return regionVal ? t(REGION_LABEL_KEY[regionVal]) : '—'
    }
    return '—'
  }

  // 新店廣告已取消：保留「待推廣 / 推廣中」節點展示，但因未推廣即取消，兩節點以另色標記並打叉
  const isCancelledBeforePromo = isNewStore && order.status === OrderStatus.CANCELLED
  const progressStagesBase = [
    { key: 'ordered', label: t('orderDetail.stageOrdered') },
    { key: 'pending', label: t('orderDetail.stagePending') },
    { key: 'promoting', label: t('orderDetail.stagePromoting') },
    { key: 'done', label: t('orderDetail.stageDone') },
  ]
  const progressStages = isCancelledBeforePromo
    ? [
        { key: 'ordered', label: t('orderDetail.stageOrdered') },
        { key: 'pending', label: t('orderDetail.stagePending') },
        { key: 'promoting', label: t('orderDetail.stagePromoting') },
        { key: 'cancelled', label: t('orderDetail.stageCancelled') },
      ]
    : progressStagesBase
  const lastStageIdx = progressStages.length - 1
  const currentStage = isCancelledBeforePromo ? lastStageIdx : getStageIndex(order.status)
  // 無敵星星 / 盤活復蘇：部分已退款訂單為「未推廣即退款」，待推廣 + 推廣中節點需打叉
  const isRefundedBeforePromo = isRefunded && REFUNDED_BEFORE_PROMO_IDS.has(order.id)
  // 未推廣即結束（已取消 / 未推廣即退款）：待推廣(1)、推廣中(2) 兩節點以叉號 + 另色標記
  const skipStageIdxs: number[] = (isCancelledBeforePromo || isRefundedBeforePromo) ? [1, 2] : []

  // 最後一個節點（終態）的主題色：已完成維持橙色，已退款/已取消/已中止分別區分
  const terminalTheme = (() => {
    switch (order.status) {
      case OrderStatus.REFUNDED:  // 已退款（無敵星星、盤活復蘇）→ 紅色
        return { grad: 'linear-gradient(135deg, #FF4D4F, #FF7875)', main: '#FF4D4F', shadow: 'rgba(255,77,79,', ripple: 'rgba(255,77,79,' }
      case OrderStatus.CANCELLED: // 已取消（新店廣告）→ 灰色
        return { grad: 'linear-gradient(135deg, #8C8C8C, #BFBFBF)', main: '#8C8C8C', shadow: 'rgba(140,140,140,', ripple: 'rgba(140,140,140,' }
      case OrderStatus.ABORTED:   // 已中止（新店廣告）→ 紅色
        return { grad: 'linear-gradient(135deg, #FF4D4F, #FF7875)', main: '#FF4D4F', shadow: 'rgba(255,77,79,', ripple: 'rgba(255,77,79,' }
      default:                    // 已完成（維持橙色）
        return { grad: 'linear-gradient(135deg, #E8720C, #F59432)', main: '#E8720C', shadow: 'rgba(232,114,12,', ripple: 'rgba(232,114,12,' }
    }
  })()

  // 新店廣告：計算每推廣日的狀態
  const getDayStatus = (day: string): OrderStatus => {
    const today = new Date().toISOString().split('T')[0]
    if (order.status === OrderStatus.PROMOTED) return OrderStatus.PROMOTED
    if (order.status === OrderStatus.CANCELLED) {
      return day < today ? OrderStatus.PROMOTED : OrderStatus.CANCELLED
    }
    if (order.status === OrderStatus.ABORTED) {
      return day < today ? OrderStatus.PROMOTED : OrderStatus.ABORTED
    }
    if (order.status === OrderStatus.PROMOTING) {
      if (day < today) return OrderStatus.PROMOTED
      if (day === today) return OrderStatus.PROMOTING
      return OrderStatus.PENDING_PROMOTION
    }
    // PENDING_PROMOTION
    return day < today ? OrderStatus.PROMOTED : OrderStatus.PENDING_PROMOTION
  }

  // 按日期分组时段（普通计算，不用 useMemo，因为已在条件返回之后）
  const slotsByDateMap = new Map<string, SlotPriceItem[]>()
  order.slotPrices.forEach(sp => {
    if (!slotsByDateMap.has(sp.date)) slotsByDateMap.set(sp.date, [])
    slotsByDateMap.get(sp.date)!.push(sp)
  })
  const slotsByDate = Array.from(slotsByDateMap.entries())

  const totalOriginal = order.slotPrices.reduce((s, sp) => s + sp.originalPrice, 0)
  const slotSubtotal = order.slotPrices.reduce((s, sp) => s + sp.actualPrice, 0)
  const gradientMultiplier = order.gradientDiscount ? order.gradientDiscount.discount / 10 : 1
  // finalPrice = 梯度折後總額（贈送抵扣前）；明細已還原為抵扣前口徑，梯度步得出折後總額
  const finalPrice = Math.round(slotSubtotal * gradientMultiplier)
  // 贈送天數抵扣快照：區分純推廣金 / 純贈送抵扣 / 混合支付三種展示
  const giftDays = order.giftDays ?? 0
  const giftAmount = order.giftAmount ?? 0
  // 實付推廣金（贈送抵扣後）
  const actualPaid = Math.max(0, finalPrice - giftAmount)
  const totalSaved = totalOriginal - actualPaid
  // 支付方式检测：直接使用后端存储的 actualAmount 判断，避免 slot 价格反推精度误差
  const payMode: 'promo' | 'gift' | 'mixed' = giftDays > 0 ? (order.actualPrice > 0 ? 'mixed' : 'gift') : 'promo'

  /** 投流廣告贈送名額以曝光次數計（非天數）：抵扣相關展示文案與單位按口徑切換 */
  const giftDeductLabel = isTrafficAd ? '贈送曝光次數抵扣' : t('orderDetail.giftDeductDaysLabel')
  const giftDeductTipText = isTrafficAd
    ? `使用 ${giftDays.toLocaleString()} 次贈送曝光次數抵扣訂單金額`
    : t('orderDetail.giftDeductTip', { days: giftDays })
  const giftCountSuffix = isTrafficAd ? '次' : t('orderDetail.daysSuffix')
  const giftOnlyPaidLabel = isTrafficAd ? '贈送曝光次數抵扣' : t('orderDetail.giftDeductLabel')

  // 已退款：以「實付推廣金額」(actualPaid) 為基準計算退款，保證與費用明細一致，一目了然
  const refundAmountByPaid = Math.round(actualPaid * (1 - (refundInfo?.feePercent ?? 0) / 100))

  // 投流廣告退款：商家購買的是曝光次數，按「投流廣告定價配置」的計算公式退款 ——
  // 已消耗曝光按訂單實際單價扣除不予退還，剩餘未消耗曝光價值退還商家，手續費比例取自頻道定價配置
  // 退款金額 = 剩餘未消耗曝光 × 訂單實際單價 − 退款手續費；實際單價 = 實付金額 ÷ 購買次數；手續費 = 可退金額 × 手續費比例
  const trafficRefund = isTrafficAd ? (() => {
    const purchased = order.trafficImpressions ?? 0
    const consumed = (order.promoData ?? []).reduce((s, d) => s + d.impressions, 0)
    const remaining = Math.max(0, purchased - consumed)
    const unitPrice = purchased > 0 ? order.actualPrice / purchased : 0
    const channelPricing = trafficChannelPricing.find(
      p => p.bizChannel === ORDER_CHANNEL_TO_TRAFFIC_BIZ[order.channel])
    const feePercent = channelPricing?.refundFeePercent ?? 0
    const grossRefund = Math.round(remaining * unitPrice * 100) / 100
    const feeAmount = Math.round(grossRefund * feePercent) / 100
    const refundAmount = Math.max(0, Math.round((grossRefund - feeAmount) * 100) / 100)
    return {
      purchased, consumed, remaining, unitPrice, feePercent, grossRefund, feeAmount, refundAmount,
      allowRefund: channelPricing?.allowRefund !== false,
    }
  })() : null

  const handleRefund = () => {
    setRefundModalVisible(true)
  }

  const confirmRefund = async () => {
    // 真實訂單：調用後端退款/取消接口
    if (order?.source === 'api') {
      try {
        // 新店廣告調用取消接口（狀態→已取消），其它類型調用退款接口（狀態→已退款）
        if (isNewStore) {
          await cancelAdOrder(order.orderNo)
        } else {
          await refundAdOrder(order.orderNo)
        }
        const fresh = await loadApiOrder(order.orderNo)
        setOrder(fresh)
        setRefundModalVisible(false)
        message.success(isNewStore ? t('orderDetail.cancelSuccess') : t('orderDetail.refundSuccess'))
      } catch (err) {
        message.error((err as Error).message || (isNewStore ? t('orderDetail.cancelFail') : t('orderDetail.refundFail')))
      }
      return
    }
    // 投流廣告：退款按剩餘曝光折算，退款後狀態為「已退款」並記錄退款金額
    const newStatus = isNewStore ? OrderStatus.CANCELLED : isTrafficAd ? OrderStatus.REFUNDED : OrderStatus.PROMOTED
    setOrder(prev => prev ? { ...prev, status: newStatus, ...(isTrafficAd ? { refundAmount: trafficRefund?.refundAmount } : {}) } : null)
    setRefundModalVisible(false)
    message.success(isNewStore ? t('orderDetail.cancelSuccess') : t('orderDetail.refundSuccessShort'))
  }

  return (
    <div className="content-area">
      {/* 顶部导航栏（全局詳情頁統一規範：紫色頂條 + 橙色返回；訂單無編輯頁，不展示編輯按鈕） */}
      <DetailPageHeader
        title={t('orderDetail.detailTitle')}
        tags={
          <Tag color={statusInfo.color} style={{
            fontSize: 12, padding: '2px 10px', borderRadius: 4,
            fontWeight: 500, animation: 'statusPulse 2.5s ease-in-out infinite',
            margin: 0,
          }}>{statusInfo.label}</Tag>
        }
        onBack={() => navigate(backToListPath)}
      />

      {/* 订单状态流程 */}
      <div style={{
        position: 'relative', background: 'var(--surface-2)', marginBottom: 16,
        borderRadius: 12, boxShadow: '0 2px 12px rgba(0,0,0,0.06)',
        overflow: 'hidden',
      }}>
        <div style={{ padding: '24px 32px 20px', animation: 'headerFadeSlideIn 0.5s ease' }}>
          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'center' }}>
            {progressStages.map((stage, idx) => {
              const isPast = idx < currentStage
              const isCurrent = idx === currentStage
              const isFuture = idx > currentStage
              const isSkip = skipStageIdxs.includes(idx)
              const stageTime = isSkip ? '' : getStageTime(order.status, idx, order)
              // 終態節點（已退款/已取消/已中止）：展示發起方信息（業務人員：姓名+工號；商家：門店名稱+ID）
              const isTerminalNode = idx === lastStageIdx && TERMINAL_STATUSES.includes(order.status)
              const isMerchantActor = order.terminalActor === 'merchant'
              const showActor = isTerminalNode && (isMerchantActor ? !!order.storeName : !!order.operatorName)
              const terminalActionWord = order.status === OrderStatus.REFUNDED ? t('orderDetail.actionRefund')
                : order.status === OrderStatus.CANCELLED ? t('orderDetail.actionCancel')
                : order.status === OrderStatus.ABORTED ? t('orderDetail.actionAbort') : ''
              const terminalActorTypeLabel = (isMerchantActor ? t('orderDetail.actorMerchant') : t('orderDetail.actorStaff')) + terminalActionWord

              /** 阶段图标 */
              const stageIcon = () => {
                if (isSkip) return <CloseOutlined style={{ fontSize: 15, color: '#fff' }} />
                if (isRefunded && idx === lastStageIdx) return <RollbackOutlined style={{ fontSize: 15, color: '#fff' }} />
                if (isPast) return <CheckOutlined style={{ fontSize: 15, color: '#fff' }} />
                if (isCurrent) return (
                  <div style={{
                    width: 10, height: 10, borderRadius: '50%', background: 'var(--surface-2)',
                    animation: 'nodeBreath 1.5s ease-in-out infinite',
                  }} />
                )
                return <ClockCircleOutlined style={{ fontSize: 14, color: 'var(--text-4)' }} />
              }

              /** 阶段背景渐变 */
              const nodeBg = isSkip
                ? 'linear-gradient(135deg, #FF7875, #FFA39E)'
                : isPast
                  ? 'linear-gradient(135deg, #52C41A, #73D13D)'
                  : isCurrent
                    ? terminalTheme.grad
                    : '#fff'

              return (
                <div key={stage.key} style={{
                  display: 'flex', alignItems: 'flex-start',
                  flex: idx < lastStageIdx ? 1 : 'none',
                }}>
                  {/* 阶段节点 + 标签 */}
                  <div style={{
                    display: 'flex', flexDirection: 'column', alignItems: 'center',
                    minWidth: 90, position: 'relative',
                  }}>
                    {/* 圆形节点 */}
                    <div style={{
                      width: 38, height: 38, borderRadius: '50%',
                      background: nodeBg,
                      border: isFuture ? '2px solid #E8E8E8' : 'none',
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      boxShadow: isCurrent
                        ? `0 0 0 4px ${terminalTheme.shadow}0.12), 0 2px 8px ${terminalTheme.shadow}0.25)`
                        : isSkip
                          ? '0 2px 6px rgba(255,77,79,0.25)'
                          : isPast
                            ? '0 2px 6px rgba(82,196,26,0.25)'
                            : '0 1px 3px rgba(0,0,0,0.06)',
                      transition: 'all 0.4s cubic-bezier(0.4, 0, 0.2, 1)',
                      zIndex: 2,
                      animation: isCurrent
                        ? 'nodeBreath 2s ease-in-out infinite'
                        : (idx === currentStage + 1 ? 'nextNodeReact 2s ease-in-out infinite' : 'none'),
                    }}>
                      {stageIcon()}
                    </div>
                    {/* 阶段标签 */}
                    <div style={{
                      marginTop: 10, fontSize: 13,
                      fontWeight: isCurrent ? 700 : (isSkip || isPast) ? 600 : 400,
                      color: isSkip ? 'var(--danger)' : isPast ? 'var(--success)' : isCurrent ? terminalTheme.main : 'var(--text-3)',
                      whiteSpace: 'nowrap', transition: 'color 0.3s',
                      animation: isCurrent ? 'nodeBreath 2s ease-in-out infinite' : 'none',
                      textShadow: isCurrent ? `0 0 8px ${terminalTheme.ripple}0.3)` : 'none',
                    }}>
                      {idx === lastStageIdx
                        ? (isRefunded ? t('promotionOrderManage.statusRefunded')
                          : order.status === OrderStatus.CANCELLED ? t('promotionOrderManage.statusCancelled')
                          : order.status === OrderStatus.ABORTED ? t('promotionOrderManage.statusAborted')
                          : stage.label)
                        : stage.label}
                    </div>
                    {/* 时间信息 */}
                    {stageTime && (
                      <div style={{
                        fontSize: 11, color: 'var(--text-3)',
                        whiteSpace: 'nowrap', textAlign: 'center',
                        padding: '2px 8px', background: 'var(--surface-3)',
                        borderRadius: 4, marginTop: 6,
                      }}>
                        {stageTime}
                      </div>
                    )}
                    {/* 發起方信息（終態節點：已退款/已取消/已中止） */}
                    {showActor && (
                      <div style={{
                        marginTop: 6, textAlign: 'center', whiteSpace: 'nowrap',
                        padding: '3px 10px', background: 'var(--danger-soft)',
                        border: '1px solid var(--danger-border)', borderRadius: 4,
                      }}>
                        <div style={{ fontSize: 11, fontWeight: 600, color: '#cf1322', marginBottom: 2 }}>
                          {terminalActorTypeLabel}
                        </div>
                        {isMerchantActor ? (
                          <>
                            <div style={{ fontSize: 11, color: 'var(--text-2)' }}>
                              {t('orderDetail.storeLabel', { name: order.storeName })}
                            </div>
                            <div style={{ fontSize: 11, color: 'var(--text-3)' }}>
                              {t('orderDetail.storeIdLabel', { id: order.storeId })}
                            </div>
                          </>
                        ) : (
                          <>
                            <div style={{ fontSize: 11, color: 'var(--text-2)' }}>
                              {t('orderDetail.operatorLabel', { name: order.operatorName })}
                            </div>
                            <div style={{ fontSize: 11, color: 'var(--text-3)' }}>
                              {t('orderDetail.empIdLabel', { id: order.operatorId })}
                            </div>
                          </>
                        )}
                      </div>
                    )}
                    {/* 当前阶段波纹动效 */}
                    {isCurrent && (
                      <>
                        {/* 波纹 1 - 从节点边缘向外扩散 */}
                        <div style={{
                          position: 'absolute', top: -4, left: '50%',
                          width: 46, height: 46, borderRadius: '50%',
                          border: `2px solid ${terminalTheme.ripple}0.35)`,
                          marginLeft: -23,
                          animation: 'rippleExpand 2s ease-out infinite',
                          pointerEvents: 'none',
                        }} />
                        {/* 波纹 2（延迟） */}
                        <div style={{
                          position: 'absolute', top: -4, left: '50%',
                          width: 46, height: 46, borderRadius: '50%',
                          border: `2px solid ${terminalTheme.ripple}0.25)`,
                          marginLeft: -23,
                          animation: 'rippleExpand 2s ease-out infinite 0.8s',
                          pointerEvents: 'none',
                        }} />
                      </>
                    )}
                  </div>
                  {/* 连接线 */}
                  {idx < lastStageIdx && (
                    <div style={{
                      flex: 1, height: 3, marginTop: 18, minWidth: 32,
                      background: skipStageIdxs.length > 0
                        ? '#F0F0F0'
                        : idx < currentStage
                          ? 'linear-gradient(90deg, #52C41A, #73D13D)'
                          : idx === currentStage
                            ? 'linear-gradient(90deg, #E8720C, #F59432)'
                            : '#F0F0F0',
                      borderRadius: 2,
                      position: 'relative',
                      overflow: 'hidden',
                    }}>
                      {/* 当前阶段前进动画线条 */}
                      {idx === currentStage && (
                        <div style={{
                          position: 'absolute', top: 0, left: 0, height: '100%',
                          width: '40%', borderRadius: 2,
                          background: 'linear-gradient(90deg, transparent, rgba(255,255,255,0.6), transparent)',
                          animation: 'progressShimmer 2s ease-in-out infinite',
                        }} />
                      )}
                      {/* 下一阶段连接线渐变流动 */}
                      {idx === currentStage && (
                        <div style={{
                          position: 'absolute', top: 0, left: 0, height: '100%',
                          width: '50%', borderRadius: 2,
                          background: 'linear-gradient(90deg, transparent, rgba(232,114,12,0.5), rgba(245,148,50,0.3), transparent)',
                          animation: 'lineGlow 2s ease-in-out infinite',
                        }} />
                      )}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      </div>

      {/* Tab 切换区域 */}
      <div style={{
        background: 'var(--surface-2)', borderRadius: 12, boxShadow: '0 2px 12px rgba(0,0,0,0.06)',
        overflow: 'hidden', marginBottom: 16,
      }}>
        <Tabs
          defaultActiveKey="orderInfo"
          onChange={(key) => { if (key === 'promoData') setPromoAnimKey(k => k + 1) }}
          style={{ padding: '0 24px' }}
          items={[
            {
              key: 'orderInfo',
              label: (
                <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 14, fontWeight: 600 }}>
                  <FileTextOutlined style={{ color: 'var(--info)' }} /> {t('orderDetail.tabOrderInfo')}
                </span>
              ),
              children: (
                <div style={{ padding: '8px 0 0' }}>
                  {/* 购买商家信息 */}
                  <Card title={<CardTitle icon={<ShopOutlined style={{ fontSize: 12, color: 'var(--info)' }} />} text={t('orderDetail.buyMerchantInfo')} />}
                    style={{ marginBottom: 16, borderRadius: 8, border: 'none' }} styles={{ body: { padding: '16px 24px' } }}>
        <Descriptions column={3} labelStyle={{ color: 'var(--text-3)', fontSize: 13 }} contentStyle={{ fontSize: 13 }}>
          <Descriptions.Item label={t('orderDetail.colGroup')}>
            <span>{order.groupName}</span>
            <span style={{ color: 'var(--text-3)', fontSize: 12 }}>{t('orderDetail.idSuffix', { id: order.groupId })}</span>
          </Descriptions.Item>
          {/* 團購到店商品推廣是集团维度下单（商品挂集团而非单门店），
              商家信息再摆「門店/門店地址」只会误导用户以为按店采买，商品与核销范围统一挂商品行 */}
          {order.targetType !== 2 && (
            <Descriptions.Item label={t('orderDetail.colStore')}>
              <span>{order.storeName}</span>
              <span style={{ color: 'var(--text-3)', fontSize: 12 }}>{t('orderDetail.idSuffix', { id: order.storeId })}</span>
            </Descriptions.Item>
          )}
          {order.targetType !== 2 && (
            <Descriptions.Item label={t('orderDetail.colStoreRegion')}>
              {order.storeAddress || <span style={{ color: 'var(--text-4)' }}>—</span>}
            </Descriptions.Item>
          )}
        </Descriptions>
                  </Card>

                  {/* 订单信息 */}
      <Card title={
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <CardTitle icon={<FileTextOutlined style={{ fontSize: 12, color: 'var(--info)' }} />} text={t('orderDetail.orderInfo')} />
          <div style={{
            display: 'flex', alignItems: 'center', gap: 6,
            padding: '4px 12px', background: 'var(--warning-soft)',
            borderRadius: 4, border: '1px solid var(--warning-border)',
            marginLeft: 4,
          }}>
            <span style={{ fontSize: 11, color: 'var(--brand)', fontWeight: 600 }}>{t('orderDetail.orderNo')}</span>
            <span style={{ fontSize: 13, color: 'var(--text-1)', fontWeight: 700, letterSpacing: 0.5 }}>
              {order.orderNo}
            </span>
          </div>
        </div>
      }
        style={{ marginBottom: 16, borderRadius: 8, border: 'none' }} styles={{ body: { padding: '16px 24px' } }}>
        <Descriptions column={3} labelStyle={{ color: 'var(--text-3)', fontSize: 13 }} contentStyle={{ fontSize: 13 }}>
          <Descriptions.Item label={t('orderDetail.colAdType')}>
            <Tag color="gold">{RECOMMEND_TYPE_ICON[order.recommendType]} {recommendTypeLabel(order.recommendType)}</Tag>
          </Descriptions.Item>
          {/* 推廣對象是订单的采购标的，不是买家身份，所以跟「推廣類型」放同一模块。
              只有無敵星星同时有门店/商品两种标的；其他广告类型只有门店一种，标出来反而会误导
              （例如让人以为投流广告也是“門店推廣”） */}
          {order.recommendType === RecommendType.INVINCIBLE_STAR && (
            <Descriptions.Item label={t('orderDetail.colTargetType')}>
              {/* 标签与配色与订单列表的「推廣對象」列一致，列表↔详情不能两套读法 */}
              <Tag color={order.targetType === 2 ? 'purple' : 'blue'} style={{ margin: 0 }}>
                {order.targetType === 2 ? t('algorithm.targetProduct') : t('algorithm.targetStore')}
              </Tag>
            </Descriptions.Item>
          )}
          <Descriptions.Item label={t('common.colBrand')}>{appLabel(order.app)}</Descriptions.Item>
          <Descriptions.Item label={t('common.colChannel')}>{channelLabel(order.channel)}</Descriptions.Item>
          <Descriptions.Item label={isPopular ? '配置ID' : isTimeSlotAd ? '定價ID' : t('orderDetail.colAlgorithmId')}>
            <span style={{ color: 'var(--text-3)', fontSize: 12 }}>{order.algorithmId}</span>
          </Descriptions.Item>
          <Descriptions.Item label={isPopular ? '人氣商家名稱' : isTimeSlotAd ? '時段推薦名稱' : t('orderDetail.colAlgorithmName')}>{order.promotionName}</Descriptions.Item>
          {isGoldenSignboard ? (
            <Descriptions.Item label="購買標籤">
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {order.labelDates?.map((ld, idx) => {
                  const labelCfg = SIGNBOARD_LABEL_CN[ld.label]
                  return (
                    <Tag key={idx} color={labelCfg?.color || 'geekblue'}>
                      {labelCfg ? `${labelCfg.icon} ${fmtSignboardLabel(ld.label, ld.scenario)}` : fmtSignboardLabel(ld.label, ld.scenario)}
                    </Tag>
                  )
                }) || (order.skinName && (
                  <Tag color={SIGNBOARD_LABEL_CN[order.skinName]?.color || 'geekblue'}>
                    {SIGNBOARD_LABEL_CN[order.skinName] ? `${SIGNBOARD_LABEL_CN[order.skinName].icon} ${SIGNBOARD_LABEL_CN[order.skinName].label}` : order.skinName}
                  </Tag>
                ))}
              </div>
            </Descriptions.Item>
          ) : isTrafficAd ? (
            <Descriptions.Item label="購買內容">
              <Space size={4}>
                <Tag color={order.trafficMode === 'custom' ? 'purple' : 'orange'} style={{ margin: 0 }}>
                  {order.trafficMode === 'custom' ? '自定義' : (order.trafficPackageName || '-')}
                </Tag>
                <span style={{ fontSize: 13, color: 'var(--text-2)' }}>
                  {(order.trafficImpressions ?? 0).toLocaleString()} 次曝光
                </span>
              </Space>
            </Descriptions.Item>
          ) : order.skinName && (
            <Descriptions.Item label={t('orderDetail.skinKit')}>
              <Tag color="geekblue">{order.skinName}</Tag>
            </Descriptions.Item>
          )}
        </Descriptions>
                  </Card>

                  {/* 购买时段与价格明细 */}
      <Card
        title={
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}
            onClick={() => setSlotsCollapsed(!slotsCollapsed)}>
            <CardTitle icon={<DollarOutlined style={{ fontSize: 12, color: 'var(--info)' }} />} text={isNewStore ? t('orderDetail.slotTitleNewStore') : (isPopular || isRevive) ? t('orderDetail.slotTitlePopular') : isGoldenSignboard ? t('orderDetail.slotTitleGoldenSignboard') : isTrafficAd ? '購買流量包' : isTimeSlotAd ? '購買時段與價格' : t('orderDetail.slotTitleStar')} />
            <span style={{ fontSize: 12, color: 'var(--text-3)', marginLeft: 4 }}>
              {slotsCollapsed ? <RightOutlined /> : <DownOutlined />}
            </span>
            <span style={{ fontSize: 12, color: 'var(--text-3)' }}>{slotsCollapsed ? t('orderDetail.expand') : t('orderDetail.collapse')}</span>
          </div>
        }
        style={{ marginBottom: 16, borderRadius: 8, border: 'none' }} styles={{ body: { padding: slotsCollapsed ? '0 24px' : '16px 24px' } }}>

        {!slotsCollapsed && (<>
        {/* 投流廣告：流量包購買信息（按曝光計價，無日期/時段明細） */}
        {isTrafficAd && (
          <div style={{ border: '1px solid var(--border-2)', borderRadius: 8, overflow: 'hidden', marginBottom: 12 }}>
            <div style={{
              background: 'var(--surface-3)', padding: '8px 16px', borderBottom: '1px solid var(--border-2)',
              fontSize: 13, fontWeight: 600, color: 'var(--text-1)',
            }}>
              {order.trafficMode === 'custom' ? '自定義曝光次數' : (order.trafficPackageName || '流量包')}
            </div>
            <div style={{ padding: '12px 16px', display: 'flex', alignItems: 'center', gap: 16, fontSize: 13 }}>
              <span style={{ color: 'var(--text-3)' }}>購買曝光次數：</span>
              <span style={{ fontWeight: 700, color: 'var(--brand)', fontSize: 16 }}>
                {(order.trafficImpressions ?? 0).toLocaleString()} 次
              </span>
            </div>
          </div>
        )}
        {/* 无敌星星：按日期分组。商品订单列序为「商圈 → 商品名稱 → 時段 → 原價 → 折扣 → 折後價」，
            商圈整列 rowSpan（与美食外賣门店单的「推廣商圈」列同一套合并与宽度口径），商圈内再按商品合并 */}
        {order.recommendType === RecommendType.INVINCIBLE_STAR && slotsByDate.map(([date, slots]) => {
          const isProductOrder = order.targetType === 2
          const defaultRegion = (Array.isArray(order.region) ? order.region[0] : order.region) as number
          const regionGroups = groupSlotRowsByRegion(slots, defaultRegion)
          return (
          <div key={date} style={{
            border: '1px solid var(--border-2)', borderRadius: 8, marginBottom: 12, overflow: 'hidden',
          }}>
            <div style={{
              background: 'var(--surface-3)', padding: '8px 16px', borderBottom: '1px solid var(--border-2)',
              fontSize: 13, fontWeight: 600, color: 'var(--text-1)',
            }}>
              {date}
            </div>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13, tableLayout: 'fixed' }}>
              <colgroup>
                {/* 商圈列宽度与门店单一致；商品列占 24%，其余三列从门店单口径里等比腾让 */}
                <col style={{ width: '18%' }} />
                {isProductOrder && <col style={{ width: '24%' }} />}
                <col style={{ width: isProductOrder ? '14%' : '18%' }} />
                <col style={{ width: isProductOrder ? '14%' : '20%' }} />
                <col style={{ width: isProductOrder ? '14%' : '16%' }} />
                <col style={{ width: isProductOrder ? '16%' : '28%' }} />
              </colgroup>
              <thead>
                <tr style={{ background: 'var(--surface-3)' }}>
                  <th style={{ padding: '8px 16px', textAlign: 'center', fontWeight: 600, color: 'var(--text-1)', fontSize: 12, background: 'var(--info-hover-tint)', borderBottom: '1px solid var(--info-hover-border)' }}>{t('promotionOrderManage.colRegion')}</th>
                  {isProductOrder && (
                    <th style={{ padding: '8px 16px', textAlign: 'center', fontWeight: 600, color: 'var(--text-1)', fontSize: 12, background: 'var(--info-hover-tint)', borderBottom: '1px solid var(--info-hover-border)' }}>{t('orderDetail.colProductName')}</th>
                  )}
                  {/* 列名从「廣告位」改为「時段」：这一列一直给的就是早市/午市等实际时段，叫廣告位会让人以为是展示位 */}
                  <th style={{ padding: '8px 16px', textAlign: 'center', fontWeight: 600, color: 'var(--text-1)', fontSize: 12, background: 'var(--info-hover-tint)', borderBottom: '1px solid var(--info-hover-border)' }}>{t('orderDetail.colTimeSlot')}</th>
                  <th style={{ padding: '8px 16px', textAlign: 'center', fontWeight: 600, color: 'var(--text-1)', fontSize: 12, background: 'var(--info-hover-tint)', borderBottom: '1px solid var(--info-hover-border)' }}>{t('orderDetail.colOriginalPrice')}</th>
                  <th style={{ padding: '8px 16px', textAlign: 'center', fontWeight: 600, color: 'var(--text-1)', fontSize: 12, background: 'var(--info-hover-tint)', borderBottom: '1px solid var(--info-hover-border)' }}>{t('orderDetail.colDiscount')}</th>
                  <th style={{ padding: '8px 16px', textAlign: 'center', fontWeight: 600, color: 'var(--text-1)', fontSize: 12, background: 'var(--info-hover-tint)', borderBottom: '1px solid var(--info-hover-border)' }}>{t('orderDetail.colFinalPrice')}</th>
                </tr>
              </thead>
              <tbody>
                {(() => {
                  let rowIdx = 0
                  return regionGroups.map(regionGroup => {
                    const regionStart = rowIdx
                    return regionGroup.products.flatMap(product => product.slots.map((sp, si) => {
                      const idx = rowIdx++
                      return (
                        <tr key={idx} style={{ borderTop: idx > 0 ? '1px solid var(--border-2)' : 'none' }}>
                          {/* 商圈列：两种订单同一套 rowSpan 与边线口径，全局看起来是同一张表 */}
                          {idx === regionStart && (
                            <td rowSpan={regionGroup.rowCount} style={{
                              padding: '8px 16px', textAlign: 'center', verticalAlign: 'middle',
                              background: 'transparent',
                              borderLeft: regionGroup.rowCount > 1 ? '1px dashed #E8E8E8' : 'none',
                              borderRight: regionGroup.rowCount > 1 ? '1px dashed #E8E8E8' : 'none',
                            }}>
                              <Tag color="blue" style={{ margin: 0 }}>{t(REGION_LABEL_KEY[regionGroup.region])}</Tag>
                            </td>
                          )}
                          {isProductOrder && si === 0 && (
                            <td rowSpan={product.rowCount} style={{
                              padding: '8px 16px', textAlign: 'center', verticalAlign: 'middle',
                              background: 'var(--surface-3)',
                              borderRight: '1px solid var(--border-2)',
                            }}>
                              <ProductCell pid={product.pid} name={product.name} onOpen={setProductInfoPid} />
                            </td>
                          )}
                          <td style={{ padding: '8px 16px', textAlign: 'center' }}>{slotLabel(sp.slot)}</td>
                          <td style={{ padding: '8px 16px', textAlign: 'center', color: 'var(--text-2)' }}>{sp.originalPrice}</td>
                          <td style={{ padding: '8px 16px', textAlign: 'center' }}>
                            {sp.discount < 10 ? <Tag color="green">{t('orderDetail.discountFold', { n: sp.discount })}</Tag> : <span style={{ color: 'var(--text-3)' }}>{t('orderDetail.noDiscount')}</span>}
                          </td>
                          <td style={{ padding: '8px 16px', textAlign: 'center', fontWeight: 500, color: 'var(--brand)' }}>{sp.actualPrice}</td>
                        </tr>
                      )
                    }))
                  })
                })()}
              </tbody>
            </table>
          </div>
          )
        })}

        {/* 時段推薦廣告：按日期分組，每行一個時段（無商圈），折扣取實付分攤反推 */}
        {isTimeSlotAd && slotsByDate.map(([date, slots]) => (
          <div key={date} style={{
            border: '1px solid var(--border-2)', borderRadius: 8, marginBottom: 12, overflow: 'hidden',
          }}>
            <div style={{
              background: 'var(--surface-3)', padding: '8px 16px', borderBottom: '1px solid var(--border-2)',
              fontSize: 13, fontWeight: 600, color: 'var(--text-1)',
            }}>
              {date}
            </div>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13, tableLayout: 'fixed' }}>
              <colgroup>
                <col style={{ width: '25%' }} />
                <col style={{ width: '25%' }} />
                <col style={{ width: '25%' }} />
                <col style={{ width: '25%' }} />
              </colgroup>
              <thead>
                <tr style={{ background: 'var(--surface-3)' }}>
                  <th style={{ padding: '8px 16px', textAlign: 'center', fontWeight: 600, color: 'var(--text-1)', fontSize: 12, background: 'var(--info-hover-tint)', borderBottom: '1px solid var(--info-hover-border)' }}>{t('orderDetail.colSlot')}</th>
                  <th style={{ padding: '8px 16px', textAlign: 'center', fontWeight: 600, color: 'var(--text-1)', fontSize: 12, background: 'var(--info-hover-tint)', borderBottom: '1px solid var(--info-hover-border)' }}>{t('orderDetail.colOriginalPrice')}</th>
                  <th style={{ padding: '8px 16px', textAlign: 'center', fontWeight: 600, color: 'var(--text-1)', fontSize: 12, background: 'var(--info-hover-tint)', borderBottom: '1px solid var(--info-hover-border)' }}>{t('orderDetail.colDiscount')}</th>
                  <th style={{ padding: '8px 16px', textAlign: 'center', fontWeight: 600, color: 'var(--text-1)', fontSize: 12, background: 'var(--info-hover-tint)', borderBottom: '1px solid var(--info-hover-border)' }}>{t('orderDetail.colFinalPrice')}</th>
                </tr>
              </thead>
              <tbody>
                {slots.map((sp, i) => (
                  <tr key={i} style={{ borderTop: i > 0 ? '1px solid var(--border-2)' : 'none' }}>
                    <td style={{ padding: '8px 16px', textAlign: 'center' }}>{sp.slot}</td>
                    <td style={{ padding: '8px 16px', textAlign: 'center', color: 'var(--text-2)' }}>{sp.originalPrice}</td>
                    <td style={{ padding: '8px 16px', textAlign: 'center' }}>
                      {sp.discount < 10 ? <Tag color="green">{t('orderDetail.discountFold', { n: sp.discount })}</Tag> : <span style={{ color: 'var(--text-3)' }}>{t('orderDetail.noDiscount')}</span>}
                    </td>
                    <td style={{ padding: '8px 16px', textAlign: 'center', fontWeight: 500, color: 'var(--brand)' }}>{sp.actualPrice}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}

        {/* 盘活复苏/人氣商家（按天計價）：单商圈，商圈为标题，下方平铺推广日期 */}
        {(order.recommendType === RecommendType.HOT_REVIVE_AD || isPopular) && (() => {
          const regionVal = Array.isArray(order.region) ? order.region[0] : order.region
          return (
            <div style={{ border: '1px solid var(--border-2)', borderRadius: 8, overflow: 'hidden', marginBottom: 12 }}>
              <div style={{
                background: 'var(--surface-3)', padding: '8px 16px', borderBottom: '1px solid var(--border-2)',
                fontSize: 13, fontWeight: 600, color: 'var(--text-1)', display: 'flex', alignItems: 'center', gap: 8,
              }}>
                {isPopular ? (
                  <>
                    {/* 人氣商家：購買皮膚，無推廣商圈，只展示皮膚名稱 */}
                    <span style={{ fontSize: 12, color: 'var(--text-3)', fontWeight: 400 }}>{t('orderDetail.skinKit')}</span>
                    <Tag style={{ margin: 0, color: 'var(--brand)', background: 'var(--warning-soft)', borderColor: 'var(--warning-border)' }}>🎨 {order.skinName}</Tag>
                    <span style={{ marginLeft: 'auto', fontSize: 11, color: 'var(--text-3)', fontWeight: 400 }}>{t('orderDetail.skinDailyNote')}</span>
                  </>
                ) : (
                  <>
                    {/* 盤活復蘇：同樣標註投放商圈字段前綴，與人氣商家保持一致 */}
                    <span style={{ fontSize: 12, color: 'var(--text-3)', fontWeight: 400 }}>{t('orderDetail.investRegion')}</span>
                    <Tag color="blue" style={{ margin: 0 }}>{t(REGION_LABEL_KEY[regionVal])}</Tag>
                  </>
                )}
              </div>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13, tableLayout: 'fixed' }}>
                <colgroup>
                  {isPopular ? (
                    <>
                      <col style={{ width: '30%' }} />
                      <col style={{ width: '30%' }} />
                      <col style={{ width: '40%' }} />
                    </>
                  ) : (
                    <>
                      <col style={{ width: '25%' }} />
                      <col style={{ width: '25%' }} />
                      <col style={{ width: '20%' }} />
                      <col style={{ width: '30%' }} />
                    </>
                  )}
                </colgroup>
                <thead>
                  <tr style={{ background: 'var(--surface-3)' }}>
                    <th style={{ padding: '8px 16px', textAlign: 'center', fontWeight: 600, color: 'var(--text-1)', fontSize: 12, background: 'var(--info-hover-tint)', borderBottom: '1px solid var(--info-hover-border)' }}>{(isPopular || isRevive) ? t('orderDetail.promoDate') : t('orderDetail.colSlot')}</th>
                    <th style={{ padding: '8px 16px', textAlign: 'center', fontWeight: 600, color: 'var(--text-1)', fontSize: 12, background: 'var(--info-hover-tint)', borderBottom: '1px solid var(--info-hover-border)' }}>{isPopular ? t('orderDetail.dailyPrice') : isRevive ? t('orderDetail.dayPrice') : t('orderDetail.colOriginalPrice')}</th>
                    {!isPopular && <th style={{ padding: '8px 16px', textAlign: 'center', fontWeight: 600, color: 'var(--text-1)', fontSize: 12, background: 'var(--info-hover-tint)', borderBottom: '1px solid var(--info-hover-border)' }}>{t('orderDetail.colDiscount')}</th>}
                    {!isPopular && <th style={{ padding: '8px 16px', textAlign: 'center', fontWeight: 600, color: 'var(--text-1)', fontSize: 12, background: 'var(--info-hover-tint)', borderBottom: '1px solid var(--info-hover-border)' }}>{t('orderDetail.colFinalPrice')}</th>}
                    {isPopular && <th style={{ padding: '8px 16px', textAlign: 'center', fontWeight: 600, color: 'var(--text-1)', fontSize: 12, background: 'var(--info-hover-tint)', borderBottom: '1px solid var(--info-hover-border)' }}>{t('orderDetail.promoStatus')}</th>}
                  </tr>
                </thead>
                <tbody>
                  {order.slotPrices.map((sp, i) => (
                    <tr key={i} style={{ borderTop: i > 0 ? '1px solid var(--border-2)' : 'none' }}>
                      <td style={{ padding: '8px 16px', textAlign: 'center' }}>{(isPopular || isRevive) ? sp.date : slotLabel(sp.slot)}</td>
                      <td style={{ padding: '8px 16px', textAlign: 'center', color: 'var(--text-2)' }}>{sp.originalPrice}</td>
                      {!isPopular && <td style={{ padding: '8px 16px', textAlign: 'center' }}>
                        {sp.discount < 10 ? <Tag color="green">{t('orderDetail.discountFold', { n: sp.discount })}</Tag> : <span style={{ color: 'var(--text-3)' }}>{t('orderDetail.noDiscount')}</span>}
                      </td>}
                      {!isPopular && <td style={{ padding: '8px 16px', textAlign: 'center', fontWeight: 500, color: 'var(--brand)' }}>{sp.actualPrice}</td>}
                      {isPopular && (() => {
                        const dayStatus = getDayStatus(sp.date)
                        return (
                          <td style={{ padding: '8px 16px', textAlign: 'center' }}>
                            <Tag color={statusLabel(dayStatus).color} style={{ margin: 0 }}>
                              {statusLabel(dayStatus).label}
                            </Tag>
                          </td>
                        )
                      })()}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        })()}

        {/* 新店廣告：推廣商圈與日期（無價格） */}
        {isNewStore && (() => {
          const regionVal = Array.isArray(order.region) ? order.region[0] : order.region
          return (
            <div style={{ border: '1px solid var(--border-2)', borderRadius: 8, overflow: 'hidden', marginBottom: 12 }}>
              <div style={{
                background: 'var(--surface-3)', padding: '8px 16px', borderBottom: '1px solid var(--border-2)',
                fontSize: 13, fontWeight: 600, color: 'var(--text-1)', display: 'flex', alignItems: 'center', gap: 8,
              }}>
                {/* 新店廣告：同樣標註投放商圈字段前綴，與人氣商家保持一致 */}
                <span style={{ fontSize: 12, color: 'var(--text-3)', fontWeight: 400 }}>{t('orderDetail.investRegion')}</span>
                <Tag color="blue" style={{ margin: 0 }}>{t(REGION_LABEL_KEY[regionVal])}</Tag>
              </div>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13, tableLayout: 'fixed' }}>
                <colgroup>
                  <col style={{ width: '40%' }} />
                  <col style={{ width: '30%' }} />
                  <col style={{ width: '30%' }} />
                </colgroup>
                <thead>
                  <tr style={{ background: 'var(--surface-3)' }}>
                    <th style={{ padding: '8px 16px', textAlign: 'center', fontWeight: 600, color: 'var(--text-1)', fontSize: 12, background: 'var(--info-hover-tint)', borderBottom: '1px solid var(--info-hover-border)' }}>{t('orderDetail.promoDate')}</th>
                    <th style={{ padding: '8px 16px', textAlign: 'center', fontWeight: 600, color: 'var(--text-1)', fontSize: 12, background: 'var(--info-hover-tint)', borderBottom: '1px solid var(--info-hover-border)' }}>{t('orderDetail.deductDays')}</th>
                    <th style={{ padding: '8px 16px', textAlign: 'center', fontWeight: 600, color: 'var(--text-1)', fontSize: 12, background: 'var(--info-hover-tint)', borderBottom: '1px solid var(--info-hover-border)' }}>{t('orderDetail.promoStatus')}</th>
                  </tr>
                </thead>
                <tbody>
                  {(order.purchaseDays || []).map((day, i) => {
                    const dayStatus = getDayStatus(day)
                    return (
                      <tr key={i} style={{ borderTop: i > 0 ? '1px solid var(--border-2)' : 'none' }}>
                        <td style={{ padding: '8px 16px', textAlign: 'center' }}>{day}</td>
                        <td style={{ padding: '8px 16px', textAlign: 'center', fontWeight: 500, color: 'var(--brand)' }}>1</td>
                        <td style={{ padding: '8px 16px', textAlign: 'center' }}>
                          <Tag color={statusLabel(dayStatus).color} style={{ margin: 0 }}>
                            {statusLabel(dayStatus).label}
                          </Tag>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )
        })()}

        {/* 金字招牌：標籤 + 推廣商圈 + 購買日期與價格 */}
        {isGoldenSignboard && (() => {
          // 構建日期 → (label, scenario) 映射，供每行查找所屬標籤
          const dateToLabel = new Map<string, { label: string; scenario?: string | null }>()
          order.labelDates?.forEach(ld => {
            ld.dates.forEach(d => dateToLabel.set(d, { label: ld.label, scenario: ld.scenario }))
          })
          // 計算標籤名稱 + 推廣商圈的 rowSpan 合併
          const rows = order.slotPrices.map((sp) => {
            const info = dateToLabel.get(sp.date)
            return info ? `${info.label}|${info.scenario || ''}` : '__none__'
          })
          const rowSpans = rows.map((key, i) => {
            if (i === 0) {
              // 往前看無，往後看連續相同
              let span = 1
              while (i + span < rows.length && rows[i + span] === key) span++
              return span
            }
            if (rows[i] === rows[i - 1]) return 0 // 被合併
            let span = 1
            while (i + span < rows.length && rows[i + span] === key) span++
            return span
          })
          return (
            <div style={{ border: '1px solid var(--border-2)', borderRadius: 8, overflow: 'hidden', marginBottom: 12 }}>
              <div style={{
                background: 'var(--surface-3)', padding: '8px 16px', borderBottom: '1px solid var(--border-2)',
                fontSize: 13, fontWeight: 600, color: 'var(--text-1)',
              }}>
                {t('orderDetail.slotTitleGoldenSignboard')}
              </div>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13, tableLayout: 'fixed' }}>
                <colgroup>
                  <col style={{ width: '18%' }} />
                  <col style={{ width: '14%' }} />
                  <col style={{ width: '28%' }} />
                  <col style={{ width: '15%' }} />
                  <col style={{ width: '25%' }} />
                </colgroup>
                <thead>
                  <tr style={{ background: 'var(--surface-3)' }}>
                    <th style={{ padding: '8px 16px', textAlign: 'center', fontWeight: 600, color: 'var(--text-1)', fontSize: 12, background: 'var(--info-hover-tint)', borderBottom: '1px solid var(--info-hover-border)' }}>{'標籤名稱'}</th>
                    <th style={{ padding: '8px 16px', textAlign: 'center', fontWeight: 600, color: 'var(--text-1)', fontSize: 12, background: 'var(--info-hover-tint)', borderBottom: '1px solid var(--info-hover-border)' }}>{'推廣商圈'}</th>
                    <th style={{ padding: '8px 16px', textAlign: 'center', fontWeight: 600, color: 'var(--text-1)', fontSize: 12, background: 'var(--info-hover-tint)', borderBottom: '1px solid var(--info-hover-border)' }}>{t('orderDetail.promoDate')}</th>
                    <th style={{ padding: '8px 16px', textAlign: 'center', fontWeight: 600, color: 'var(--text-1)', fontSize: 12, background: 'var(--info-hover-tint)', borderBottom: '1px solid var(--info-hover-border)' }}>{t('orderDetail.dailyPrice')}</th>
                    <th style={{ padding: '8px 16px', textAlign: 'center', fontWeight: 600, color: 'var(--text-1)', fontSize: 12, background: 'var(--info-hover-tint)', borderBottom: '1px solid var(--info-hover-border)' }}>{t('orderDetail.promoStatus')}</th>
                  </tr>
                </thead>
                <tbody>
                  {order.slotPrices.map((sp, i) => {
                    const dayStatus = getDayStatus(sp.date)
                    const labelInfo = dateToLabel.get(sp.date)
                    const labelCfg = labelInfo ? SIGNBOARD_LABEL_CN[labelInfo.label] : null
                    const rs = rowSpans[i]
                    return (
                      <tr key={i} style={{ borderTop: i > 0 ? '1px solid var(--border-2)' : 'none' }}>
                        {rs > 0 && (
                          <td rowSpan={rs} style={{
                            padding: '8px 16px', textAlign: 'center', verticalAlign: 'middle',
                            background: rs > 1 ? `${labelCfg?.color || '#8C8C8C'}08` : 'transparent',
                            borderRight: '1px dashed #E8E8E8',
                          }}>
                            {labelCfg ? (
                              <Tag style={{ margin: 0, color: labelCfg.color, background: `${labelCfg.color}10`, borderColor: `${labelCfg.color}40` }}>
                                {labelCfg.icon} {fmtSignboardLabel(labelInfo!.label, labelInfo!.scenario)}
                              </Tag>
                            ) : <span style={{ color: 'var(--text-3)' }}>—</span>}
                          </td>
                        )}
                        {rs > 0 && (
                          <td rowSpan={rs} style={{
                            padding: '8px 16px', textAlign: 'center', verticalAlign: 'middle',
                            background: 'transparent',
                            borderRight: '1px dashed #E8E8E8',
                          }}>
                            <Tag color="blue" style={{ margin: 0 }}>{labelInfo ? getSignboardRegionDisplay(labelInfo.scenario) : '—'}</Tag>
                          </td>
                        )}
                        <td style={{ padding: '8px 16px', textAlign: 'center' }}>{sp.date}</td>
                        <td style={{ padding: '8px 16px', textAlign: 'center', color: 'var(--text-2)' }}>{sp.originalPrice}</td>
                        <td style={{ padding: '8px 16px', textAlign: 'center' }}>
                          <Tag color={statusLabel(dayStatus).color} style={{ margin: 0 }}>
                            {statusLabel(dayStatus).label}
                          </Tag>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )
        })()}

        {/* 費用明細（新店廣告：贈送天數抵扣，無現金支付） */}
        {isNewStore && (() => {
          const days = order.purchaseDays || []
          const deductDays = days.length
          return (
            <div style={{
              padding: '20px', background: 'linear-gradient(135deg, #FFF9F0, #FFF4E6)', borderRadius: 12,
              border: '1px solid #FFE0B2',
            }}>
              {/* 标题 */}
              <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--brand)', marginBottom: 16, display: 'flex', alignItems: 'center', gap: 6 }}>
                <span style={{ fontSize: 16 }}>💰</span> {t('orderDetail.feeDetail')}
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {/* 推廣天數 */}
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 12, color: 'var(--text-3)', minWidth: 90 }}>{t('orderDetail.promoDays')}</span>
                  <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-1)' }}>{t('orderDetail.daysUnit', { count: deductDays })}</span>
                  {deductDays > 0 && (
                    <span style={{ fontSize: 11, color: 'var(--text-4)' }}>{t('orderDetail.dateRangeTip', { start: days[0], end: days[deductDays - 1] })}</span>
                  )}
                </div>

                {/* 分隔线 */}
                <div style={{ height: 1, background: '#FFE0B2', margin: '4px 0' }} />

                {/* 使用抵扣天數 */}
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-1)' }}>{t('orderDetail.useDeductDays')}</span>
                    <span style={{ fontSize: 11, color: 'var(--text-3)' }}>{t('orderDetail.deductRule')}</span>
                  </div>
                  <div style={{
                    padding: '6px 20px', background: 'linear-gradient(135deg, var(--brand), #F59432)',
                    borderRadius: 8, boxShadow: '0 2px 8px rgba(232,114,12,0.3)',
                  }}>
                    <span style={{ fontSize: 22, fontWeight: 700, color: '#fff' }}>{t('orderDetail.daysUnit', { count: deductDays })}</span>
                  </div>
                </div>
              </div>

              {/* 计算公式详解 */}
              <div style={{
                marginTop: 16, padding: '10px 14px', background: 'var(--surface-2)', borderRadius: 8,
                border: '1px dashed var(--warning-border)', fontSize: 12, color: 'var(--text-3)', lineHeight: 2,
              }}>
                <div style={{ fontWeight: 600, color: 'var(--text-2)', marginBottom: 4 }}>{t('orderDetail.calcFormula')}</div>
                {t('orderDetail.perDayCalc', { count: deductDays })}<strong style={{ color: 'var(--brand)' }}>{deductDays}</strong>
                <span style={{ color: 'var(--text-4)' }}>{t('orderDetail.dayUnit')}</span>
              </div>
            </div>
          )
        })()}

        {/* 费用汇总 */}
        {!isNewStore && <div style={{
          padding: '20px', background: 'linear-gradient(135deg, #FFF9F0, #FFF4E6)', borderRadius: 12,
          border: '1px solid #FFE0B2',
        }}>
          {/* 标题 */}
          <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--brand)', marginBottom: 16, display: 'flex', alignItems: 'center', gap: 6 }}>
            <span style={{ fontSize: 16 }}>💰</span> {t('orderDetail.feeDetail')}
            {/* 盤活復蘇/人氣商家：標註支付方式（純推廣金 / 純贈送抵扣 / 混合支付） */}
            {(isRevive || isPopular) && (
              <Tag color={payMode === 'gift' ? 'orange' : payMode === 'mixed' ? 'green' : 'gold'} style={{ margin: 0, fontSize: 11, borderRadius: 4, padding: '0 8px', lineHeight: '20px' }}>
                {payMode === 'gift' ? t('orderDetail.payModeGift') : payMode === 'mixed' ? t('orderDetail.payModeMixed') : t('orderDetail.payModePromo')}
              </Tag>
            )}
          </div>

          {/* 分步计算 */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {/* 第1步：时段小计 */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 12, color: 'var(--text-3)', minWidth: 90 }}>{(isPopular || isRevive) ? t('orderDetail.step1DailyTotal') : t('orderDetail.step1SlotTotal')}</span>
              <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-1)' }}>MOP {totalOriginal}</span>
            </div>

            {/* ②-⑤ 時段推薦：時段折扣 + 購買天數檔位兩段式明細（與上方列表每格折扣對齊） */}
            {isTimeSlotAd && order.timeSlotSummary && (() => {
              const ts = order.timeSlotSummary
              const totalDiscount = Math.round((ts.slotDiscountAmount + ts.dayDiscountAmount) * 100) / 100
              return (
                <>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 12, color: 'var(--text-3)', minWidth: 90 }}>{'②'} {'時段折扣:'}</span>
                    {ts.slotDiscountAmount > 0 ? (
                      <span style={{ fontSize: 13, color: 'var(--text-2)' }}>
                        {'各時段原價×時段折扣'} <strong style={{ color: 'var(--warning)' }}>-MOP {ts.slotDiscountAmount}</strong>
                      </span>
                    ) : (
                      <span style={{ fontSize: 13, color: 'var(--text-3)' }}>{t('orderDetail.noDiscount')}</span>
                    )}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 12, color: 'var(--text-3)', minWidth: 90 }}>{'③'} {'天數折扣:'}</span>
                    {ts.dayTier ? (
                      <span style={{ fontSize: 13, color: 'var(--text-2)' }}>
                        {'購買滿'}{ts.dayTier.minDays}{'天享'} <strong style={{ color: 'var(--brand)' }}>{ts.dayTier.discount}{t('orderDetail.foldSuffix')}</strong>
                        {' ，共計天數 '}{ts.distinctDays}{' 天'} <strong style={{ color: 'var(--warning)' }}>-MOP {ts.dayDiscountAmount}</strong>
                      </span>
                    ) : (
                      <span style={{ fontSize: 13, color: 'var(--text-3)' }}>{'未達折扣門檻（已選 ' + ts.distinctDays + ' 天）'}</span>
                    )}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 12, color: 'var(--text-3)', minWidth: 90 }}>{'④'} {t('orderDetail.orderDiscountLabel')}</span>
                    <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--warning)' }}>MOP {totalDiscount}</span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 12, color: 'var(--text-3)', minWidth: 90 }}>{'⑤'} {t('orderDetail.step3FinalPrice')}</span>
                    <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--brand)' }}>MOP {ts.finalSubtotal}</span>
                  </div>
                </>
              )
            })()}

            {/* ② 梯度折扣（所有訂單類型統一展示，固定第二步；時段推薦走上方兩段式塊不重復渲染） */}
            {!order.gradientDiscount && !order.timeSlotSummary && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 12, color: 'var(--text-3)', minWidth: 90 }}>{'②'} {t('orderDetail.gradientDiscountLabel')}</span>
                <span style={{ fontSize: 13, color: 'var(--text-3)' }}>{t('orderDetail.noDiscount')}</span>
              </div>
            )}

            {!order.timeSlotSummary && order.gradientDiscount && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 12, color: 'var(--text-3)', minWidth: 90 }}>{'②'} {t('orderDetail.gradientDiscountLabel')}</span>
                <span style={{ fontSize: 13, color: 'var(--text-2)' }}>
                  {t('orderDetail.gradientRulePrefix', { count: order.gradientDiscount.count, unit: (isPopular || isRevive) ? t('orderDetail.daysSuffix') : t('orderDetail.slotsSuffix') })} <strong style={{ color: 'var(--brand)' }}>{order.gradientDiscount.discount}{t('orderDetail.foldSuffix')}</strong>
                </span>
              </div>
            )}

            {/* ③ 訂單優惠（折扣金額，無折扣時顯示 0；時段推薦已在兩段式塊內展示） */}
            {!isNewStore && !order.timeSlotSummary && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 12, color: 'var(--text-3)', minWidth: 90 }}>{'③'} {t('orderDetail.orderDiscountLabel')}</span>
                <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--warning)' }}>
                  {order.gradientDiscount ? `MOP ${totalOriginal - finalPrice}` : 'MOP 0'}
                </span>
              </div>
            )}

            {/* ④ 折後價格（所有訂單類型統一展示；時段推薦已在兩段式塊內展示） */}
            {!isNewStore && !order.timeSlotSummary && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 12, color: 'var(--text-3)', minWidth: 90 }}>{'④'} {t('orderDetail.step3FinalPrice')}</span>
                <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--brand)' }}>MOP {order.gradientDiscount ? finalPrice : totalOriginal}</span>
                {(order.gradientDiscount ? totalSaved > 0 : false) && (
                  <span style={{ fontSize: 11, color: 'var(--success)', background: 'var(--success-soft)', padding: '1px 8px', borderRadius: 4, border: '1px solid var(--success-border)' }}>
                    {t('orderDetail.savedAmount', { amount: totalSaved })}
                  </span>
                )}
              </div>
            )}



            {/* 分隔线 */}
            <div style={{ height: 1, background: '#FFE0B2', margin: '4px 0' }} />

            {/* 混合支付：贈送天數抵扣 + 抵扣現金（獨立展示） */}
            {payMode === 'mixed' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {/* 使用赠送天数抵扣 */}
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-1)' }}>{giftDeductLabel}</span>
                    <span style={{ fontSize: 11, color: 'var(--text-3)' }}>{giftDeductTipText}</span>
                  </div>
                  <div style={{
                    padding: '4px 16px', background: 'var(--warning-soft)', border: '1px solid var(--warning-border)',
                    borderRadius: 8,
                  }}>
                    <span style={{ fontSize: 18, fontWeight: 700, color: 'var(--brand)' }}>{giftDays.toLocaleString()} {giftCountSuffix}</span>
                  </div>
                </div>
                {/* 赠送天数抵扣现金（仅人气商家定价配置了现金价值） */}
                {isPopular && <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-1)' }}>{t('orderDetail.giftDeductCashLabel')}</span>
                  </div>
                  <div style={{
                    padding: '4px 16px', background: 'var(--warning-soft)', border: '1px solid var(--warning-border)',
                    borderRadius: 8,
                  }}>
                    <span style={{ fontSize: 18, fontWeight: 700, color: 'var(--brand)' }}>MOP {giftAmount}</span>
                  </div>
                </div>}
              </div>
            )}

            {/* 最终实付 */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-1)' }}>{payMode === 'gift' ? giftOnlyPaidLabel : t('orderDetail.actualPaid')}</span>
                {payMode !== 'gift' && <span style={{ fontSize: 11, color: 'var(--text-3)' }}>
                  {order.gradientDiscount
                    ? ((isPopular || isRevive)
                      ? t(order.gradientDiscount.count > order.slotPrices.length ? 'orderDetail.paidCalcDetailNoGrad' : 'orderDetail.paidCalcDetailGrad', { count: order.slotPrices.length, discount: order.gradientDiscount.discount })
                      : t(order.gradientDiscount.count > order.slotPrices.length ? 'orderDetail.paidCalcSlotNoGrad' : 'orderDetail.paidCalcSlotGrad', { count: order.slotPrices.length, discount: order.gradientDiscount.discount }))
                    : ((isPopular || isRevive) ? t('orderDetail.paidCalcDetail', { count: order.slotPrices.length }) : t('orderDetail.paidCalcSlot', { count: order.slotPrices.length }))
                  }
                </span>}
              </div>
              {payMode === 'gift' ? (
                <div style={{
                  padding: '6px 20px', background: 'linear-gradient(135deg, var(--brand), #F59432)',
                  borderRadius: 8, boxShadow: '0 2px 8px rgba(232,114,12,0.3)',
                }}>
                  <span style={{ fontSize: 22, fontWeight: 700, color: '#fff' }}>{giftDays.toLocaleString()} {giftCountSuffix}</span>
                </div>
              ) : isRefunded ? (
                <div style={{
                  padding: '5px 18px', background: 'var(--warning-soft)', border: '1px solid var(--warning-border)',
                  borderRadius: 8,
                }}>
                  <span style={{ fontSize: 20, fontWeight: 700, color: 'var(--brand)' }}>MOP {actualPaid}</span>
                </div>
              ) : (
                <div style={{
                  padding: '6px 20px', background: 'linear-gradient(135deg, var(--brand), #F59432)',
                  borderRadius: 8, boxShadow: '0 2px 8px rgba(232,114,12,0.3)',
                }}>
                  <span style={{ fontSize: 22, fontWeight: 700, color: '#fff' }}>MOP {actualPaid}</span>
                </div>
              )}
            </div>
          </div>

          {/* 计算公式详解 */}
          <div style={{
            marginTop: 16, padding: '10px 14px', background: 'var(--surface-2)', borderRadius: 8,
            border: '1px dashed var(--warning-border)', fontSize: 12, color: 'var(--text-3)', lineHeight: 2,
          }}>
            <div style={{ fontWeight: 600, color: 'var(--text-2)', marginBottom: 4 }}>{t('orderDetail.calcFormula')}</div>
            {(isPopular || isRevive) ? (
              // 人氣商家/盤活復蘇：按天計價
              <>
                {t('orderDetail.dailyCalc', { count: order.slotPrices.length, price: order.slotPrices[0]?.originalPrice || 0 })}<strong style={{ color: 'var(--text-1)' }}>{totalOriginal}</strong>
                {order.gradientDiscount && (
                  <> × {order.gradientDiscount.discount / 10} = <strong style={{ color: 'var(--brand)' }}>{finalPrice}</strong>
                    {giftDays > 0 && (
                      <> → {t('orderDetail.giftDeductShort', { days: giftDays })}
                        {payMode === 'mixed' && isPopular ? (
                          <> <strong style={{ color: 'var(--brand)' }}>{giftDays} {t('orderDetail.daysSuffix')}</strong> + <strong style={{ color: 'var(--danger)' }}>MOP {actualPaid}</strong></>
                        ) : (
                          <> <strong style={{ color: 'var(--brand)' }}>{giftDays} {t('orderDetail.daysSuffix')}</strong></>
                        )}
                      </>
                    )}
                  </>
                )}
                {!order.gradientDiscount && giftDays > 0 && (
                  <> → {t('orderDetail.giftDeductShort', { days: giftDays })}
                    {payMode === 'mixed' && isPopular ? (
                      <> <strong style={{ color: 'var(--brand)' }}>{giftDays} {t('orderDetail.daysSuffix')}</strong> + <strong style={{ color: 'var(--danger)' }}>MOP {actualPaid}</strong></>
                    ) : (
                      <> <strong style={{ color: 'var(--brand)' }}>{giftDays} {t('orderDetail.daysSuffix')}</strong></>
                    )}
                  </>
                )}
                <span style={{ color: 'var(--text-4)' }}>{t('orderDetail.mopUnit')}</span>
              </>
            ) : isTimeSlotAd && order.timeSlotSummary ? (
              // 時段推薦：兩段式公式 Σ(原價×時段折扣)=時段折後小計 [× 天數檔位倍率 = 折後價]
              <>
                {order.slotPrices.map((sp, i) => (
                  <span key={i}>
                    {sp.slot} {sp.originalPrice}×{sp.discount / 10}{i < order.slotPrices.length - 1 ? ' + ' : ''}
                  </span>
                ))}
                {' = '}
                <strong style={{ color: 'var(--success)' }}>{order.timeSlotSummary.slotAfterSubtotal}</strong>
                {order.timeSlotSummary.dayTier && (
                  <>
                    {' × '}{order.timeSlotSummary.dayTier.discount / 10}
                    （{'購買滿'}{order.timeSlotSummary.dayTier.minDays}{'天享'}{order.timeSlotSummary.dayTier.discount}{'折'}）
                    {' = '}<strong style={{ color: 'var(--brand)' }}>{order.timeSlotSummary.finalSubtotal}</strong>
                  </>
                )}
                <span style={{ color: 'var(--text-4)' }}>{t('orderDetail.mopUnit')}</span>
              </>
            ) : (
              // 其他類型：顯示各時段明細
              <>
                {order.slotPrices.map((sp, i) => (
                  <span key={i}>
                    {sp.slot} {sp.originalPrice}×{sp.discount / 10}{i < order.slotPrices.length - 1 ? ' + ' : ''}
                  </span>
                ))}
                {' = '}
                <strong style={{ color: 'var(--success)' }}>{slotSubtotal}</strong>
                {order.gradientDiscount && (
                  <> × {order.gradientDiscount.discount / 10} = <strong style={{ color: 'var(--brand)' }}>{finalPrice}</strong></>
                )}
                <span style={{ color: 'var(--text-4)' }}>{t('orderDetail.mopUnit')}</span>
              </>
            )}
          </div>
        </div>}

        </>
                  )}
                  </Card>

                  {/* 訂單退款扣費比例 - 独立区块，新店廣告不顯示 */}
                  {!isNewStore && <div style={{
                    marginBottom: 16, padding: '14px 20px', borderRadius: 8,
                    background: order.refundEnabled === false ? 'var(--danger-callout)' : 'var(--surface-3)',
                    border: order.refundEnabled === false ? '1px solid var(--danger-border)' : '1px solid var(--border-2)',
                  }}>
                    <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-1)', marginBottom: 8, display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ width: 4, height: 14, background: '#FF4D4F', borderRadius: 2, display: 'inline-block' }} />
                      {t('orderDetail.refundRuleTitle')}
                      {order.refundEnabled === false && (
                        <Tag color="error" style={{ fontSize: 10, borderRadius: 4, margin: 0, padding: '0 6px', lineHeight: '18px' }}>
                          {t('orderDetail.refundNotAllowed')}
                        </Tag>
                      )}
                      {isRefunded && (
                        <Tag color="red" style={{ fontSize: 10, borderRadius: 4, margin: 0, padding: '0 6px', lineHeight: '18px' }}>
                          {t('orderDetail.refundedTag')}
                        </Tag>
                      )}
                    </div>
                    {order.refundEnabled === false ? (
                      <div style={{
                        fontSize: 14,
                        fontWeight: 600,
                        color: '#cf1322',
                        padding: '12px 16px',
                        background: 'var(--danger-soft)',
                        borderRadius: 6,
                        border: '1px solid #ffa39e',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 8,
                      }}>
                        <ExclamationCircleOutlined style={{ fontSize: 16, color: '#cf1322' }} />
                        <span>{t('orderDetail.refundNotAllowedTip')}</span>
                      </div>
                    ) : (
                      <>
                        <div style={{ fontSize: 12, color: 'var(--text-3)' }}>
                          {order.cancelFeeRules.map((rule, i) => (
                            <span key={i}>
                              {i > 0 && ' | '}
                              {t('orderDetail.refundRuleText', { days: rule.maxDays, percent: rule.feePercent })}
                            </span>
                          ))}
                        </div>
                        {/* 已退款訂單：展示退款金額與匹配到的規則 */}
                        {isRefunded && (
                          <div style={{
                            marginTop: 12, padding: '12px 16px', borderRadius: 8,
                            background: 'var(--danger-callout)', border: '1px solid var(--danger-border)',
                            display: 'flex', flexDirection: 'column', gap: 8,
                          }}>
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                              <span style={{ fontSize: 12, color: 'var(--text-3)' }}>{t('orderDetail.matchedRule')}</span>
                              <span style={{ fontSize: 13, fontWeight: 600, color: '#cf1322' }}>
                                {refundInfo?.matchedRule
                                  ? t('orderDetail.refundRuleText', { days: refundInfo.matchedRule.maxDays, percent: refundInfo.matchedRule.feePercent })
                                  : t('orderDetail.refundNoFee', { days: refundInfo?.daysBefore ?? 0 })}
                              </span>
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                              <span style={{ fontSize: 12, color: 'var(--text-3)' }}>{t('orderDetail.feePercentLabel')}</span>
                              <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-1)' }}>{refundInfo?.feePercent ?? 0}%</span>
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderTop: '1px dashed var(--danger-border)', paddingTop: 12, marginTop: 4 }}>
                              <span style={{ fontSize: 14, fontWeight: 700, color: '#cf1322' }}>{t('orderDetail.refundAmountLabel')}</span>
                              <div style={{
                                padding: '6px 20px', background: 'linear-gradient(135deg, #FF4D4F, #FF7875)',
                                borderRadius: 8, boxShadow: '0 2px 8px rgba(255,77,79,0.35)',
                              }}>
                                <span style={{ fontSize: 22, fontWeight: 700, color: '#fff' }}>MOP {refundAmountByPaid}</span>
                              </div>
                            </div>
                            <div style={{ fontSize: 11, color: 'var(--text-4)' }}>
                              {t('orderDetail.refundFormula', { paid: finalPrice, percent: refundInfo?.feePercent ?? 0, amount: refundAmountByPaid })}
                            </div>
                          </div>
                        )}
                      </>
                    )}
                  </div>}
                </div>
              ),
            },
            ...([{
              key: 'promoData',
              label: (
                <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 14, fontWeight: 600 }}>
                  <BarChartOutlined style={{ color: 'var(--brand)' }} /> {t('orderDetail.tabPromoData')}
                </span>
              ),
              children: (
                <div style={{ padding: '8px 0 0' }}>
                  {/* 待推广状态：显示全0 + 提醒 */}
                  {order.status === OrderStatus.PENDING_PROMOTION && (
                    <div style={{
                      background: '#fffbe6', border: '1px solid #ffe58f', borderRadius: 8,
                      padding: '12px 16px', marginBottom: 16, display: 'flex', alignItems: 'center', gap: 10,
                    }}>
                      <ExclamationCircleOutlined style={{ fontSize: 16, color: '#faad14' }} />
                      <span style={{ fontSize: 13, color: '#8c6e00' }}>{t('orderDetail.promoWaitTip')}</span>
                    </div>
                  )}
                  {/* 汇总统计 */}
                  <div key={promoAnimKey} style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 16, marginBottom: 20 }}>
                    {(() => {
                      const isStar = order.recommendType === RecommendType.INVINCIBLE_STAR
                      const data = order.promoData || []
                      const uniqueDates = new Set(data.map(d => d.date)).size
                      const uniqueSlots = new Set(data.filter(d => d.slot).map(d => `${d.date}-${d.slot}`)).size
                      const totalImpressions = data.reduce((s, d) => s + d.impressions, 0)
                      const totalClicks = data.reduce((s, d) => s + d.clicks, 0)
                      // 投流廣告：購買曝光量 / 已消耗曝光量 / 剩余曝光量 / 平均點擊率
                      const trafficStats = isTrafficAd ? [
                        { label: '購買曝光量', value: <AnimatedNumber value={order.trafficImpressions ?? 0} />, icon: <EyeOutlined />, color: 'var(--info)', bg: '#E6F7FF' },
                        { label: '已消耗曝光量', value: <AnimatedNumber value={totalImpressions} />, icon: <FireOutlined />, color: 'var(--brand)', bg: '#FFF7E6' },
                        { label: '剩余曝光量', value: <AnimatedNumber value={Math.max(0, (order.trafficImpressions ?? 0) - totalImpressions)} />, icon: <HourglassOutlined />, color: 'var(--success)', bg: '#F6FFED' },
                        { label: t('orderDetail.statAvgCtr'), value: data.length > 0 ? <AnimatedPercent values={data.map(d => d.clickRate)} /> : <span>0%</span>, icon: <BarChartOutlined />, color: 'var(--purple)', bg: '#F9F0FF' },
                      ] : null
                      const stats = trafficStats ?? [
                        { label: t('orderDetail.statTotalImpressions'), value: <AnimatedNumber value={totalImpressions} />, icon: <EyeOutlined />, color: 'var(--info)', bg: '#E6F7FF' },
                        { label: t('orderDetail.statTotalClicks'), value: <AnimatedNumber value={totalClicks} />, icon: <AimOutlined />, color: 'var(--success)', bg: '#F6FFED' },
                        { label: isStar ? t('orderDetail.statPromoSlots') : t('orderDetail.statPromoDays'), value: isStar ? <AnimatedNumber value={uniqueSlots} suffix={t('orderDetail.slotsSuffix')} /> : <AnimatedNumber value={uniqueDates} suffix={t('orderDetail.daysSuffix')} />, icon: <ClockCircleOutlined />, color: 'var(--purple)', bg: '#F9F0FF' },
                        { label: t('orderDetail.statAvgCtr'), value: data.length > 0 ? <AnimatedPercent values={data.map(d => d.clickRate)} /> : <span>0%</span>, icon: <BarChartOutlined />, color: 'var(--brand)', bg: '#FFF7E6' },
                      ]
                      return stats.map((stat, i) => (
                        <div key={i} style={{
                          padding: '16px', borderRadius: 12, background: stat.bg,
                          border: `1px solid ${stat.color}22`, textAlign: 'center',
                          transition: 'all 0.35s cubic-bezier(0.4, 0, 0.2, 1)', cursor: 'default',
                          position: 'relative', overflow: 'hidden',
                        }}
                          onMouseEnter={e => {
                            e.currentTarget.style.transform = 'translateY(-4px)'
                            e.currentTarget.style.boxShadow = '0 8px 24px rgba(0, 0, 0, 0.1)'
                          }}
                          onMouseLeave={e => {
                            e.currentTarget.style.transform = 'translateY(0)'
                            e.currentTarget.style.boxShadow = 'none'
                          }}
                        >
                          <div style={{ fontSize: 20, color: stat.color, marginBottom: 6 }}>{stat.icon}</div>
                          <div style={{ fontSize: 22, fontWeight: 700, color: stat.color }}>{stat.value}</div>
                          <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 2 }}>{stat.label}</div>
                        </div>
                      ))
                    })()}
                  </div>

                  {/* 推广数据明细 - 按日期分组，商圈 rowSpan 合并 */}
                  <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-1)', marginBottom: 12, display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span style={{ width: 4, height: 14, background: 'var(--brand)', borderRadius: 2, display: 'inline-block' }} />
                    <span>{RECOMMEND_TYPE_ICON[order.recommendType]} {recommendTypeLabel(order.recommendType)} · {t('orderDetail.promoDetailTitle')}</span>
                    <span style={{ flex: 1 }} />
                    {/* 整单入口：与主表是否有明细无关，始终可查看整单累计的路径表现 */}
                    <Button type="link" size="small" className="promo-path-entry"
                      onClick={() => openPathScope('order', [], order.promoData ?? [])}>{t('orderDetail.pathAllEntry')}</Button>
                  </div>
                  {(order.promoData || []).length === 0 ? (
                    <div style={{ textAlign: 'center', padding: '24px 0', color: 'var(--text-3)', fontSize: 13 }}>{t('orderDetail.noPromoData')}</div>
                  ) : isGoldenSignboard ? (
                    /* 金字招牌：按標籤分組，標籤名稱 + 推廣商圈 + 日期明細 */
                    (() => {
                      const data = order.promoData || []
                      // 按 label+scenario 分組
                      const labelGroups: { label: string; scenario: string | null | undefined; recs: PromoRecord[] }[] = []
                      const labelMap = new Map<string, { label: string; scenario: string | null | undefined; recs: PromoRecord[] }>()
                      data.forEach(rec => {
                        const key = `${rec.labelName || ''}|${rec.scenario || ''}`
                        if (!labelMap.has(key)) {
                          labelMap.set(key, { label: rec.labelName || '', scenario: rec.scenario, recs: [] })
                          labelGroups.push(labelMap.get(key)!)
                        }
                        labelMap.get(key)!.recs.push(rec)
                      })
                      return labelGroups.map(({ label: lbl, scenario: sc, recs: gRecs }, gi) => {
                        const labelCfg = SIGNBOARD_LABEL_CN[lbl]
                        const labelText = fmtSignboardLabel(lbl, sc)
                        const regionDisplay = getSignboardRegionDisplay(sc)
                        return (
                          <div key={gi} style={{ border: '1px solid var(--border-2)', borderRadius: 8, overflow: 'hidden', marginBottom: 12 }}>
                            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13, tableLayout: 'fixed' }}>
                              <colgroup>
                                <col style={{ width: '16%' }} />
                                <col style={{ width: '12%' }} />
                                <col style={{ width: '16%' }} />
                                <col style={{ width: '14%' }} />
                                <col style={{ width: '12%' }} />
                                <col style={{ width: '14%' }} />
                                <col style={{ width: '16%' }} />
                              </colgroup>
                              <thead>
                                <tr style={{ background: 'var(--surface-3)' }}>
                                  <th style={{ padding: '8px 16px', textAlign: 'center', fontWeight: 600, color: 'var(--text-1)', fontSize: 12, background: 'var(--info-hover-tint)', borderBottom: '1px solid var(--info-hover-border)' }}>{'標籤名稱'}</th>
                                  <th style={{ padding: '8px 16px', textAlign: 'center', fontWeight: 600, color: 'var(--text-1)', fontSize: 12, background: 'var(--info-hover-tint)', borderBottom: '1px solid var(--info-hover-border)' }}>{'推廣商圈'}</th>
                                  <th style={{ padding: '8px 16px', textAlign: 'center', fontWeight: 600, color: 'var(--text-1)', fontSize: 12, background: 'var(--info-hover-tint)', borderBottom: '1px solid var(--info-hover-border)' }}>{t('orderDetail.promoDate')}</th>
                                  <th style={{ padding: '8px 16px', textAlign: 'center', fontWeight: 600, color: 'var(--text-1)', fontSize: 12, background: 'var(--info-hover-tint)', borderBottom: '1px solid var(--info-hover-border)' }}>{t('orderDetail.colImpressions')}</th>
                                  <th style={{ padding: '8px 16px', textAlign: 'center', fontWeight: 600, color: 'var(--text-1)', fontSize: 12, background: 'var(--info-hover-tint)', borderBottom: '1px solid var(--info-hover-border)' }}>{t('orderDetail.colClicks')}</th>
                                  <th style={{ padding: '8px 16px', textAlign: 'center', fontWeight: 600, color: 'var(--text-1)', fontSize: 12, background: 'var(--info-hover-tint)', borderBottom: '1px solid var(--info-hover-border)' }}>{t('orderDetail.colCtr')}</th>
                                  <th style={{ padding: '8px 16px', textAlign: 'center', fontWeight: 600, color: 'var(--text-1)', fontSize: 12, background: 'var(--info-hover-tint)', borderBottom: '1px solid var(--info-hover-border)' }}>{t('orderDetail.colAction')}</th>
                                </tr>
                              </thead>
                              <tbody>
                                {gRecs.map((rec, ri) => (
                                  <tr key={ri} style={{ borderTop: ri > 0 ? '1px solid var(--border-2)' : 'none' }}>
                                    {ri === 0 && (
                                      <td rowSpan={gRecs.length} style={{
                                        padding: '8px 16px', textAlign: 'center', verticalAlign: 'middle',
                                        background: `${labelCfg?.color || '#8C8C8C'}08`,
                                        borderRight: '1px dashed #E8E8E8',
                                      }}>
                                        {labelCfg ? (
                                          <Tag style={{ margin: 0, color: labelCfg.color, background: `${labelCfg.color}10`, borderColor: `${labelCfg.color}40` }}>
                                            {labelCfg.icon} {labelText}
                                          </Tag>
                                        ) : <span style={{ color: 'var(--text-3)' }}>{labelText || '—'}</span>}
                                      </td>
                                    )}
                                    {ri === 0 && (
                                      <td rowSpan={gRecs.length} style={{
                                        padding: '8px 16px', textAlign: 'center', verticalAlign: 'middle',
                                        borderRight: '1px dashed #E8E8E8',
                                      }}>
                                        <Tag color="blue" style={{ margin: 0 }}>{regionDisplay}</Tag>
                                      </td>
                                    )}
                                    <td style={{ padding: '8px 16px', textAlign: 'center' }}>{rec.date}</td>
                                    <td style={{ padding: '8px 16px', textAlign: 'center', fontWeight: 500 }}>{rec.impressions.toLocaleString()}</td>
                                    <td style={{ padding: '8px 16px', textAlign: 'center', color: 'var(--success)', fontWeight: 500 }}>{rec.clicks}</td>
                                    <td style={{ padding: '8px 16px', textAlign: 'center' }}>
                                      <span style={{
                                        color: rec.clickRate >= 8 ? 'var(--success)' : rec.clickRate >= 5 ? 'var(--brand)' : 'var(--danger)',
                                        fontWeight: 600,
                                      }}>{rec.clickRate}%</span>
                                    </td>
                                    <td style={{ padding: '8px 16px', textAlign: 'center' }}>
                                      {/* 行级下钻：继承本行「標籤+商圈+日期」维度与本行总量，占比分母不被其他行影响 */}
                                      <Button type="link" size="small" className="promo-path-entry"
                                        onClick={() => openPathScope('row', [
                                          { label: t('orderDetail.pathDimLabel'), value: labelText || '—' },
                                          { label: t('promotionOrderManage.colRegion'), value: regionDisplay },
                                          { label: t('orderDetail.promoDate'), value: rec.date },
                                        ], [rec])}>{t('orderDetail.pathRowEntry')}</Button>
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )
                      })
                    })()
                  ) : order.recommendType === RecommendType.HOT_REVIVE_AD || order.recommendType === RecommendType.NEW_STORE_AD || isPopular || isTrafficAd ? (
                    /* 盤活復蘇/人氣商家/投流廣告：平铺推廣日期明細（投流按曝光計價） */
                    (() => {
                      const regionVal = Array.isArray(order.region) ? order.region[0] : order.region
                      const data = order.promoData || []
                      return (
                        <div style={{ border: '1px solid var(--border-2)', borderRadius: 8, overflow: 'hidden', marginBottom: 12 }}>
                          <div style={{
                            background: 'var(--surface-3)', padding: '8px 16px', borderBottom: '1px solid var(--border-2)',
                            fontSize: 13, fontWeight: 600, color: 'var(--text-1)', display: 'flex', alignItems: 'center', gap: 8,
                          }}>
                            {isPopular ? (
                              <>
                                <span style={{ fontSize: 12, color: 'var(--text-3)', fontWeight: 400 }}>{t('orderDetail.skinKit')}</span>
                                <Tag style={{ margin: 0, color: 'var(--brand)', background: 'var(--warning-soft)', borderColor: 'var(--warning-border)' }}>🎨 {order.skinName}</Tag>
                              </>
                            ) : isTrafficAd ? (
                              <>
                                <span style={{ fontSize: 12, color: 'var(--text-3)', fontWeight: 400 }}>流量包</span>
                                <Tag style={{
                                  margin: 0,
                                  color: order.trafficMode === 'custom' ? 'var(--purple)' : 'var(--brand)',
                                  background: order.trafficMode === 'custom' ? 'var(--purple-soft)' : 'var(--warning-soft)',
                                  borderColor: order.trafficMode === 'custom' ? 'var(--purple-border)' : 'var(--warning-border)',
                                }}>
                                  📊 {order.trafficMode === 'custom' ? '自定義' : (order.trafficPackageName || '-')}
                                </Tag>
                                <span style={{ fontSize: 12, color: 'var(--text-3)', fontWeight: 400 }}>
                                  {(order.trafficImpressions ?? 0).toLocaleString()} 次曝光
                                </span>
                              </>
                            ) : (
                              <Tag color="blue" style={{ margin: 0 }}>{t(REGION_LABEL_KEY[regionVal])}</Tag>
                            )}
                          </div>
                          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13, tableLayout: 'fixed' }}>
                            <colgroup>
                              {isTrafficAd ? (
                                <>
                                  <col style={{ width: '18%' }} />
                                  <col style={{ width: '18%' }} />
                                  <col style={{ width: '18%' }} />
                                  <col style={{ width: '16%' }} />
                                  <col style={{ width: '15%' }} />
                                  <col style={{ width: '15%' }} />
                                </>
                              ) : (
                                <>
                                  <col style={{ width: '22%' }} />
                                  <col style={{ width: '20%' }} />
                                  <col style={{ width: '18%' }} />
                                  <col style={{ width: '20%' }} />
                                  <col style={{ width: '20%' }} />
                                </>
                              )}
                            </colgroup>
                            <thead>
                              <tr style={{ background: 'var(--surface-3)' }}>
                                <th style={{ padding: '8px 16px', textAlign: 'center', fontWeight: 600, color: 'var(--text-1)', fontSize: 12, background: 'var(--info-hover-tint)', borderBottom: '1px solid var(--info-hover-border)' }}>{t('orderDetail.promoDate')}</th>
                                <th style={{ padding: '8px 16px', textAlign: 'center', fontWeight: 600, color: 'var(--text-1)', fontSize: 12, background: 'var(--info-hover-tint)', borderBottom: '1px solid var(--info-hover-border)' }}>{t('orderDetail.colImpressions')}</th>
                                {isTrafficAd && (
                                  <th style={{ padding: '8px 16px', textAlign: 'center', fontWeight: 600, color: 'var(--text-1)', fontSize: 12, background: 'var(--info-hover-tint)', borderBottom: '1px solid var(--info-hover-border)' }}>消耗金額</th>
                                )}
                                <th style={{ padding: '8px 16px', textAlign: 'center', fontWeight: 600, color: 'var(--text-1)', fontSize: 12, background: 'var(--info-hover-tint)', borderBottom: '1px solid var(--info-hover-border)' }}>{t('orderDetail.colClicks')}</th>
                                <th style={{ padding: '8px 16px', textAlign: 'center', fontWeight: 600, color: 'var(--text-1)', fontSize: 12, background: 'var(--info-hover-tint)', borderBottom: '1px solid var(--info-hover-border)' }}>{t('orderDetail.colCtr')}</th>
                                <th style={{ padding: '8px 16px', textAlign: 'center', fontWeight: 600, color: 'var(--text-1)', fontSize: 12, background: 'var(--info-hover-tint)', borderBottom: '1px solid var(--info-hover-border)' }}>{t('orderDetail.colAction')}</th>
                              </tr>
                            </thead>
                            <tbody>
                              {data.map((rec, i) => (
                                <tr key={i} style={{ borderTop: i > 0 ? '1px solid var(--border-2)' : 'none' }}>
                                  <td style={{ padding: '8px 16px', textAlign: 'center' }}>{rec.date}</td>
                                  <td style={{ padding: '8px 16px', textAlign: 'center', fontWeight: 500 }}>{rec.impressions.toLocaleString()}</td>
                                  {isTrafficAd && (
                                    <td style={{ padding: '8px 16px', textAlign: 'center', color: 'var(--brand)', fontWeight: 500 }}>
                                      MOP {(rec.impressions * (trafficRefund?.unitPrice ?? 0)).toFixed(2)}
                                    </td>
                                  )}
                                  <td style={{ padding: '8px 16px', textAlign: 'center', color: 'var(--success)', fontWeight: 500 }}>{rec.clicks}</td>
                                  <td style={{ padding: '8px 16px', textAlign: 'center' }}>
                                    <span style={{
                                      color: rec.clickRate >= 8 ? 'var(--success)' : rec.clickRate >= 5 ? 'var(--brand)' : 'var(--danger)',
                                      fontWeight: 600,
                                    }}>{rec.clickRate}%</span>
                                  </td>
                                  <td style={{ padding: '8px 16px', textAlign: 'center' }}>
                                    {/* 行级下钻：维度取本行日期与表头维度（皮膚/流量包/商圈），分母为本行总曝光 */}
                                    <Button type="link" size="small" className="promo-path-entry"
                                      onClick={() => openPathScope('row', [
                                        { label: t('orderDetail.promoDate'), value: rec.date },
                                        isPopular
                                          ? { label: t('orderDetail.skinKit'), value: order.skinName || '—' }
                                          : isTrafficAd
                                            ? { label: t('orderDetail.pathDimTrafficPackage'), value: order.trafficPackageName || (order.trafficMode === 'custom' ? t('orderDetail.pathDimCustom') : '—') }
                                            : { label: t('promotionOrderManage.colRegion'), value: t(REGION_LABEL_KEY[regionVal]) },
                                      ], [rec])}>{t('orderDetail.pathRowEntry')}</Button>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )
                    })()
                  ) : isTimeSlotAd ? (
                    /* 時段推薦：已投放「日期×時段」平鋪明細（效果數據為 mock 過渡，統計 API 落地後替換） */
                    (() => {
                      const data = order.promoData || []
                      return (
                        <div style={{ border: '1px solid var(--border-2)', borderRadius: 8, overflow: 'hidden', marginBottom: 12 }}>
                          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13, tableLayout: 'fixed' }}>
                            <colgroup>
                              <col style={{ width: '20%' }} /><col style={{ width: '18%' }} /><col style={{ width: '18%' }} /><col style={{ width: '16%' }} /><col style={{ width: '14%' }} /><col style={{ width: '14%' }} />
                            </colgroup>
                            <thead>
                              <tr style={{ background: 'var(--surface-3)' }}>
                                <th style={{ padding: '8px 16px', textAlign: 'center', fontWeight: 600, color: 'var(--text-1)', fontSize: 12, background: 'var(--info-hover-tint)', borderBottom: '1px solid var(--info-hover-border)' }}>{t('orderDetail.promoDate')}</th>
                                <th style={{ padding: '8px 16px', textAlign: 'center', fontWeight: 600, color: 'var(--text-1)', fontSize: 12, background: 'var(--info-hover-tint)', borderBottom: '1px solid var(--info-hover-border)' }}>{t('orderDetail.colSlot')}</th>
                                <th style={{ padding: '8px 16px', textAlign: 'center', fontWeight: 600, color: 'var(--text-1)', fontSize: 12, background: 'var(--info-hover-tint)', borderBottom: '1px solid var(--info-hover-border)' }}>{t('orderDetail.colImpressions')}</th>
                                <th style={{ padding: '8px 16px', textAlign: 'center', fontWeight: 600, color: 'var(--text-1)', fontSize: 12, background: 'var(--info-hover-tint)', borderBottom: '1px solid var(--info-hover-border)' }}>{t('orderDetail.colClicks')}</th>
                                <th style={{ padding: '8px 16px', textAlign: 'center', fontWeight: 600, color: 'var(--text-1)', fontSize: 12, background: 'var(--info-hover-tint)', borderBottom: '1px solid var(--info-hover-border)' }}>{t('orderDetail.colCtr')}</th>
                                <th style={{ padding: '8px 16px', textAlign: 'center', fontWeight: 600, color: 'var(--text-1)', fontSize: 12, background: 'var(--info-hover-tint)', borderBottom: '1px solid var(--info-hover-border)' }}>{t('orderDetail.colAction')}</th>
                              </tr>
                            </thead>
                            <tbody>
                              {data.map((rec, ri) => (
                                <tr key={ri} style={{ borderTop: ri > 0 ? '1px solid var(--border-2)' : 'none' }}>
                                  <td style={{ padding: '8px 16px', textAlign: 'center' }}>{rec.date}</td>
                                  <td style={{ padding: '8px 16px', textAlign: 'center' }}>{rec.slot || t('orderDetail.fullDaySlot')}</td>
                                  <td style={{ padding: '8px 16px', textAlign: 'center', fontWeight: 500 }}>{rec.impressions.toLocaleString()}</td>
                                  <td style={{ padding: '8px 16px', textAlign: 'center', color: 'var(--success)', fontWeight: 500 }}>{rec.clicks}</td>
                                  <td style={{ padding: '8px 16px', textAlign: 'center' }}>
                                    <span style={{
                                      color: rec.clickRate >= 8 ? 'var(--success)' : rec.clickRate >= 5 ? 'var(--brand)' : 'var(--danger)',
                                      fontWeight: 600,
                                    }}>{rec.clickRate}%</span>
                                  </td>
                                  <td style={{ padding: '8px 16px', textAlign: 'center' }}>
                                    {/* 行级下钻：继承本行「日期×時段」维度与本行总量 */}
                                    <Button type="link" size="small" className="promo-path-entry"
                                      onClick={() => openPathScope('row', [
                                        { label: t('orderDetail.promoDate'), value: rec.date },
                                        { label: t('orderDetail.colTimeSlot'), value: rec.slot || t('orderDetail.fullDaySlot') },
                                      ], [rec])}>{t('orderDetail.pathRowEntry')}</Button>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )
                    })()
                  ) : (
                    /* 无敌星星：按日期分组；列序与格子表一致（商圈 → 商品名稱 → 時段 → 指标） */
                    (() => {
                      const data = order.promoData || []
                      const isProductOrder = order.targetType === 2
                      const dateGroups = new Map<string, PromoRecord[]>()
                      data.forEach(rec => {
                        if (!dateGroups.has(rec.date)) dateGroups.set(rec.date, [])
                        dateGroups.get(rec.date)!.push(rec)
                      })
                      return Array.from(dateGroups.entries()).map(([date, recs]) => {
                        const regionGroups = groupPromoRowsByRegion(recs, t('orderDetail.fullDaySlot'))
                        return (
                        <div key={date} style={{ border: '1px solid var(--border-2)', borderRadius: 8, marginBottom: 12, overflow: 'hidden' }}>
                          <div style={{
                            background: 'var(--surface-3)', padding: '8px 16px', borderBottom: '1px solid var(--border-2)',
                            fontSize: 13, fontWeight: 600, color: 'var(--text-1)',
                          }}>
                            {date}
                          </div>
                          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13, tableLayout: 'fixed' }}>
                            <colgroup>
                              {/* 商圈列宽度与「購買商圈時段與價格」表一致；商品列占 20%，新增操作列后其余列等比腾让 */}
                              <col style={{ width: isProductOrder ? '13%' : '16%' }} />
                              {isProductOrder && <col style={{ width: '20%' }} />}
                              <col style={{ width: isProductOrder ? '13%' : '16%' }} />
                              <col style={{ width: isProductOrder ? '16%' : '20%' }} />
                              <col style={{ width: isProductOrder ? '13%' : '16%' }} />
                              <col style={{ width: isProductOrder ? '12%' : '16%' }} />
                              <col style={{ width: isProductOrder ? '13%' : '16%' }} />
                            </colgroup>
                            <thead>
                              <tr style={{ background: 'var(--surface-3)' }}>
                                <th style={{ padding: '8px 16px', textAlign: 'center', fontWeight: 600, color: 'var(--text-1)', fontSize: 12, background: 'var(--info-hover-tint)', borderBottom: '1px solid var(--info-hover-border)' }}>{t('promotionOrderManage.colRegion')}</th>
                                {isProductOrder && (
                                  <th style={{ padding: '8px 16px', textAlign: 'center', fontWeight: 600, color: 'var(--text-1)', fontSize: 12, background: 'var(--info-hover-tint)', borderBottom: '1px solid var(--info-hover-border)' }}>{t('orderDetail.colProductName')}</th>
                                )}
                                <th style={{ padding: '8px 16px', textAlign: 'center', fontWeight: 600, color: 'var(--text-1)', fontSize: 12, background: 'var(--info-hover-tint)', borderBottom: '1px solid var(--info-hover-border)' }}>{t('orderDetail.colTimeSlot')}</th>
                                <th style={{ padding: '8px 16px', textAlign: 'center', fontWeight: 600, color: 'var(--text-1)', fontSize: 12, background: 'var(--info-hover-tint)', borderBottom: '1px solid var(--info-hover-border)' }}>{t('orderDetail.colImpressions')}</th>
                                <th style={{ padding: '8px 16px', textAlign: 'center', fontWeight: 600, color: 'var(--text-1)', fontSize: 12, background: 'var(--info-hover-tint)', borderBottom: '1px solid var(--info-hover-border)' }}>{t('orderDetail.colClicks')}</th>
                                <th style={{ padding: '8px 16px', textAlign: 'center', fontWeight: 600, color: 'var(--text-1)', fontSize: 12, background: 'var(--info-hover-tint)', borderBottom: '1px solid var(--info-hover-border)' }}>{t('orderDetail.colCtr')}</th>
                                <th style={{ padding: '8px 16px', textAlign: 'center', fontWeight: 600, color: 'var(--text-1)', fontSize: 12, background: 'var(--info-hover-tint)', borderBottom: '1px solid var(--info-hover-border)' }}>{t('orderDetail.colAction')}</th>
                              </tr>
                            </thead>
                            <tbody>
                              {(() => {
                                let rowIdx = 0
                                return regionGroups.map(regionGroup => {
                                  const regionStart = rowIdx
                                  return regionGroup.products.map(product => {
                                    const productStart = rowIdx
                                    return product.slotGroups.flatMap(slotGroup => slotGroup.recs.map((rec, si) => {
                                      const idx = rowIdx++
                                      return (
                                        <tr key={idx} style={{ borderTop: idx > 0 ? '1px solid var(--border-2)' : 'none' }}>
                                          {/* 商圈列：与格子表同一套 rowSpan 与虚线边口径，两张表看着是同一张 */}
                                          {idx === regionStart && (
                                            <td rowSpan={regionGroup.rowCount} style={{
                                              padding: '8px 16px', textAlign: 'center', verticalAlign: 'middle',
                                              background: 'transparent',
                                              borderLeft: regionGroup.rowCount > 1 ? '1px dashed #E8E8E8' : 'none',
                                              borderRight: regionGroup.rowCount > 1 ? '1px dashed #E8E8E8' : 'none',
                                            }}>
                                              <Tag color="blue" style={{ margin: 0 }}>{regionGroup.region}</Tag>
                                            </td>
                                          )}
                                          {isProductOrder && idx === productStart && (
                                            <td rowSpan={product.rowCount} style={{
                                              padding: '8px 16px', textAlign: 'center', verticalAlign: 'middle',
                                              background: 'var(--surface-3)', borderRight: '1px solid var(--border-2)',
                                            }}>
                                              <ProductCell pid={product.pid} name={product.name} onOpen={setProductInfoPid} />
                                            </td>
                                          )}
                                          {si === 0 && (
                                            <td rowSpan={slotGroup.recs.length} style={{
                                              padding: '8px 16px', textAlign: 'center', verticalAlign: 'middle',
                                              borderRight: '1px solid var(--border-2)',
                                            }}>
                                              <Tag color="default" style={{ margin: 0 }}>{slotGroup.slot}</Tag>
                                            </td>
                                          )}
                                          <td style={{ padding: '8px 16px', textAlign: 'center', fontWeight: 500 }}>{rec.impressions.toLocaleString()}</td>
                                          <td style={{ padding: '8px 16px', textAlign: 'center', color: 'var(--success)', fontWeight: 500 }}>{rec.clicks}</td>
                                          <td style={{ padding: '8px 16px', textAlign: 'center' }}>
                                            <span style={{
                                              color: rec.clickRate >= 8 ? 'var(--success)' : rec.clickRate >= 5 ? 'var(--brand)' : 'var(--danger)',
                                              fontWeight: 600,
                                            }}>{rec.clickRate}%</span>
                                          </td>
                                          <td style={{ padding: '8px 16px', textAlign: 'center' }}>
                                            {/* 行级下钻：继承本行「日期+商圈+商品+時段」维度与本行总量，占比分母不被其他行影响 */}
                                            <Button type="link" size="small" className="promo-path-entry"
                                              onClick={() => openPathScope('row', [
                                                { label: t('orderDetail.promoDate'), value: date },
                                                { label: t('promotionOrderManage.colRegion'), value: regionGroup.region },
                                                ...(isProductOrder ? [{ label: t('orderDetail.colProductName'), value: product.name || product.pid || '—' }] : []),
                                                { label: t('orderDetail.colTimeSlot'), value: slotGroup.slot },
                                              ], [rec])}>{t('orderDetail.pathRowEntry')}</Button>
                                          </td>
                                        </tr>
                                      )
                                    }))
                                  })
                                })
                              })()}
                            </tbody>
                          </table>
                        </div>
                        )
                      })
                    })()
                  )}
                </div>
              ),
            }]),
          ]}
        />
      </div>

      {/* 底部操作栏 */}
      <div className="form-footer">
        <Button onClick={() => navigate(backToListPath)}>
          {t('orderDetail.backToList')}
        </Button>
        {(order.status === OrderStatus.PENDING_PROMOTION || order.status === OrderStatus.PROMOTING) && order.refundEnabled !== false
          && !(isTrafficAd && trafficRefund?.allowRefund === false) && (
          <Button type="primary" danger icon={<RollbackOutlined />}
            onClick={handleRefund}>
            {isNewStore ? t('orderDetail.cancelPromo') : t('orderDetail.applyRefund')}
          </Button>
        )}
      </div>

      {/* 曝光路径下钻：四套推广明细表共用一个抽屉，不嵌套第二层弹层 */}
      <PromotionPathsDrawer
        open={!!pathScope}
        onClose={() => setPathScope(null)}
        scope={pathScope}
      />

      {/* 商品詳情弹窗：格子表与推廣數據表的「商品名稱」列都点开这里
          （商品不再单独退，所以弹窗只递信息不给退款入口；标题排版与二次确认弹窗一致） */}
      <Modal
        open={!!productInfoPid}
        title={
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <FileTextOutlined style={{ color: 'var(--info)', fontSize: 18 }} />
            <span style={{ fontSize: 16, fontWeight: 600, color: 'var(--text-1)' }}>{t('orderDetail.productInfoTitle')}</span>
          </div>
        }
        onCancel={() => setProductInfoPid(null)}
        footer={<Button onClick={() => setProductInfoPid(null)}>{t('common.close')}</Button>}
        width={560}
      >
        {(() => {
          const info = productInfoOf(rawDetail, productInfoPid ?? '')
          if (!info) return null
          const groups = summarizeStoreGroups(info.stores).groups
          return (
            <Descriptions column={1} labelStyle={{ color: 'var(--text-3)', fontSize: 13 }} contentStyle={{ fontSize: 13 }}>
              <Descriptions.Item label={t('orderDetail.colProductId')}>
                <span className="num">{info.pid}</span>
              </Descriptions.Item>
              <Descriptions.Item label={t('orderDetail.colProductName')}>{info.name}</Descriptions.Item>
              <Descriptions.Item label={t('orderDetail.colApplicableGroupStores')}>
                {groups.length === 0 ? (
                  <span style={{ color: 'var(--text-3)' }}>{t('orderDetail.noApplicableGroupStores')}</span>
                ) : (
                  <div style={{ maxHeight: 260, overflowY: 'auto' }}>
                    {groups.map(group => (
                      <div key={group.key} style={{ marginBottom: 8 }}>
                        <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-2)', marginBottom: 2 }}>
                          {group.label || t('orderDetail.unaffiliatedGroup')}（{group.stores.length}）
                        </div>
                        {group.stores.map(store => (
                          <div key={store.id} style={{ paddingInlineStart: 8, wordBreak: 'break-all' }}>{store.name}</div>
                        ))}
                      </div>
                    ))}
                  </div>
                )}
              </Descriptions.Item>
            </Descriptions>
          )
        })()}
      </Modal>

      {/* 退款/取消推廣确认弹窗 */}
      <Modal
        title={
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <ExclamationCircleOutlined style={{ color: 'var(--danger)', fontSize: 18 }} />
            <span style={{ fontSize: 16, fontWeight: 600, color: 'var(--text-1)' }}>{isNewStore ? t('orderDetail.confirmCancelTitle') : t('orderDetail.confirmRefundTitle')}</span>
          </div>
        }
        open={refundModalVisible}
        onOk={confirmRefund}
        onCancel={() => setRefundModalVisible(false)}
        okText={isNewStore ? t('orderDetail.okCancel') : t('orderDetail.okRefund')}
        cancelText={t('orderDetail.cancel')}
        okButtonProps={{ danger: true }}
      >
        {isNewStore ? (
          <div>
            <div style={{
              background: 'var(--warning-soft)', border: '1px solid var(--warning-border)', borderRadius: 8,
              padding: 16, marginBottom: 16,
            }}>
              <div style={{ fontSize: 13, color: 'var(--text-2)', lineHeight: 2 }}>
                <div style={{ marginBottom: 8 }}>
                  {t('orderDetail.newStoreTip1Prefix')}<strong style={{ color: 'var(--brand)' }}>{t('orderDetail.daysUnit', { count: 60 })}</strong>{t('orderDetail.newStoreTip1Suffix')}
                </div>
                <div style={{ paddingLeft: 8 }}>
                  {t('orderDetail.newStoreTip2')}<br />
                  {t('orderDetail.newStoreTip3')}<br />
                  {t('orderDetail.newStoreTip4', { count: 60 })}
                </div>
              </div>
            </div>
            <div style={{
              background: 'var(--danger-soft)', border: '1px solid #FFA39E', borderRadius: 8,
              padding: 12, marginBottom: 12,
            }}>
              <div style={{ fontSize: 13, color: 'var(--danger)', fontWeight: 600 }}>
                ⚠️ {t('orderDetail.newStoreWarn')}
              </div>
            </div>
            <Descriptions column={1} size="small" labelStyle={{ color: 'var(--text-3)' }} contentStyle={{ fontWeight: 500 }}>
              <Descriptions.Item label={t('orderDetail.orderNo')}>{order.orderNo}</Descriptions.Item>
              <Descriptions.Item label={t('orderDetail.remainingDays')}>
                <span style={{ color: 'var(--brand)', fontWeight: 600 }}>{t('orderDetail.daysUnit', { count: order.purchaseDays?.length || 0 })}</span>
              </Descriptions.Item>
            </Descriptions>
          </div>
        ) : trafficRefund ? (
          <div>
            {/* 投流廣告：按定價配置的計算公式退款（退還剩餘未消耗曝光價值 − 手續費） */}
            <div style={{
              background: 'var(--warning-soft)', border: '1px solid var(--warning-border)', borderRadius: 8,
              padding: 16, marginBottom: 16,
            }}>
              <div style={{ fontSize: 13, color: 'var(--text-2)', lineHeight: 1.8 }}>
                投流廣告按曝光次數計費：已消耗曝光按實際單價扣除不予退還，剩餘未消耗曝光折算金額退還至推廣金餘額
                <br />
                · 發起退款後，該訂單立即停止投放
                <br />
                · 僅退還實付部分，贈送曝光（如有）不予退款
              </div>
            </div>
            <Descriptions column={1} size="small" labelStyle={{ color: 'var(--text-3)' }} contentStyle={{ fontWeight: 500 }}>
              <Descriptions.Item label={t('orderDetail.orderNo')}>{order.orderNo}</Descriptions.Item>
              <Descriptions.Item label="購買曝光量">{trafficRefund.purchased.toLocaleString()} 次</Descriptions.Item>
              <Descriptions.Item label="已消耗曝光量">
                <span style={{ color: 'var(--brand)', fontWeight: 600 }}>{trafficRefund.consumed.toLocaleString()} 次</span>
              </Descriptions.Item>
              <Descriptions.Item label="剩餘未消耗曝光">
                <span style={{ color: 'var(--success)', fontWeight: 600 }}>{trafficRefund.remaining.toLocaleString()} 次</span>
              </Descriptions.Item>
              <Descriptions.Item label="訂單實際單價">MOP {trafficRefund.unitPrice.toFixed(4)} / 次</Descriptions.Item>
              <Descriptions.Item label="退款手續費">
                {trafficRefund.feePercent}% · MOP {trafficRefund.feeAmount.toFixed(2)}
              </Descriptions.Item>
              <Descriptions.Item label={t('orderDetail.refundAmountLabel')}>
                <span style={{ color: 'var(--success)', fontSize: 16, fontWeight: 700 }}>
                  MOP {trafficRefund.refundAmount.toFixed(2)}
                </span>
              </Descriptions.Item>
            </Descriptions>
            <div style={{ marginTop: 12, fontSize: 12, color: 'var(--text-3)', background: 'var(--surface-3)', padding: '8px 12px', borderRadius: 6 }}>
              退款金額 = 剩餘未消耗曝光 {trafficRefund.remaining.toLocaleString()} × 實際單價 {trafficRefund.unitPrice.toFixed(4)} − 手續費 {trafficRefund.feePercent}% = MOP {trafficRefund.refundAmount.toFixed(2)}
              <br />（實際單價 = 實付金額 MOP {order.actualPrice} ÷ 購買曝光 {trafficRefund.purchased.toLocaleString()} 次）
            </div>
          </div>
        ) : payMode === 'gift' && refundInfo?.isPromoting ? (
          <div>
            <div style={{
              background: 'var(--danger-soft)', border: '1px solid #FFA39E', borderRadius: 8,
              padding: 16, marginBottom: 16,
            }}>
              <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--danger)', marginBottom: 8 }}>
                {t('orderDetail.refundGiftZeroTitle')}
              </div>
              <div style={{ fontSize: 13, color: 'var(--text-2)', lineHeight: 1.8 }}>
                {t('orderDetail.refundGiftPromotingTip')}
              </div>
            </div>
            <Descriptions column={1} size="small" labelStyle={{ color: 'var(--text-3)' }} contentStyle={{ fontWeight: 500 }}>
              <Descriptions.Item label={t('orderDetail.orderNo')}>{order.orderNo}</Descriptions.Item>
              <Descriptions.Item label={t('orderDetail.giftDeductLabel')}>
                <span style={{ color: 'var(--brand)', fontWeight: 600 }}>{giftDays} {t('orderDetail.daysSuffix')}</span>
              </Descriptions.Item>
              <Descriptions.Item label={t('orderDetail.refundGiftDaysLabel')}><span style={{ color: 'var(--danger)', fontSize: 16, fontWeight: 700 }}>0 {t('orderDetail.daysSuffix')}</span></Descriptions.Item>
            </Descriptions>
          </div>
        ) : payMode === 'gift' ? (
          <div>
            <div style={{
              background: 'var(--success-soft)', border: '1px solid var(--success-border)', borderRadius: 8,
              padding: 16, marginBottom: 16,
            }}>
              <div style={{ fontSize: 13, color: 'var(--text-2)', lineHeight: 1.8 }}>
                {t('orderDetail.refundGiftDaysTip')}<strong style={{ color: 'var(--success)' }}>{t('orderDetail.daysUnit', { count: refundInfo?.refundGiftDays ?? 0 })}</strong>
              </div>
            </div>
            <Descriptions column={1} size="small" labelStyle={{ color: 'var(--text-3)' }} contentStyle={{ fontWeight: 500 }}>
              <Descriptions.Item label={t('orderDetail.orderNo')}>{order.orderNo}</Descriptions.Item>
              <Descriptions.Item label={t('orderDetail.giftDeductLabel')}>
                <span style={{ color: 'var(--brand)', fontWeight: 600 }}>{giftDays} {t('orderDetail.daysSuffix')}</span>
              </Descriptions.Item>
              <Descriptions.Item label={t('orderDetail.feePercentLabel')}>{refundInfo?.feePercent ?? 0}%</Descriptions.Item>
              <Descriptions.Item label={t('orderDetail.refundGiftDaysLabel')}>
                <span style={{ color: 'var(--success)', fontSize: 16, fontWeight: 700 }}>
                  {refundInfo?.refundGiftDays ?? 0} {t('orderDetail.daysSuffix')}
                </span>
              </Descriptions.Item>
            </Descriptions>
            <div style={{ marginTop: 12, fontSize: 12, color: 'var(--text-3)', background: 'var(--surface-3)', padding: '8px 12px', borderRadius: 6 }}>
              {t('orderDetail.refundGiftFormula', { total: giftDays, percent: refundInfo?.feePercent ?? 0, days: refundInfo?.refundGiftDays ?? 0 })}
            </div>
          </div>
        ) : refundInfo?.isPromoting ? (
          <div>
            <div style={{
              background: 'var(--danger-soft)', border: '1px solid #FFA39E', borderRadius: 8,
              padding: 16, marginBottom: 16,
            }}>
              <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--danger)', marginBottom: 8 }}>
                {t('orderDetail.refundZeroTitle')}
              </div>
              <div style={{ fontSize: 13, color: 'var(--text-2)', lineHeight: 1.8 }}>
                {t('orderDetail.refundPromotingTip1')}<strong style={{ color: 'var(--danger)' }}>{t('orderDetail.refundPromotingTip1Strong')}</strong>{t('orderDetail.refundPromotingTip2')}
                <br />
                <strong>{t('orderDetail.refundPromotingTip3')}</strong>
              </div>
            </div>
            <Descriptions column={1} size="small" labelStyle={{ color: 'var(--text-3)' }} contentStyle={{ fontWeight: 500 }}>
              <Descriptions.Item label={t('orderDetail.orderNo')}>{order.orderNo}</Descriptions.Item>
              <Descriptions.Item label={t('orderDetail.paidAmount')}>MOP {order.actualPrice}</Descriptions.Item>
              <Descriptions.Item label={t('orderDetail.refundAmountLabel')}><span style={{ color: 'var(--danger)', fontSize: 16, fontWeight: 700 }}>MOP 0</span></Descriptions.Item>
            </Descriptions>
          </div>
        ) : (
          <div>
            <div style={{
              background: 'var(--warning-soft)', border: '1px solid var(--warning-border)', borderRadius: 8,
              padding: 16, marginBottom: 16,
            }}>
              <div style={{ fontSize: 13, color: 'var(--text-2)', lineHeight: 1.8 }}>
                {t('orderDetail.refundPendingTip1')}<strong style={{ color: 'var(--brand)' }}>{t('orderDetail.daysUnit', { count: refundInfo?.daysBefore ?? 0 })}</strong>{t('orderDetail.refundPendingTip2', { percent: refundInfo?.feePercent ?? 0 })}
              </div>
            </div>
            <Descriptions column={1} size="small" labelStyle={{ color: 'var(--text-3)' }} contentStyle={{ fontWeight: 500 }}>
              <Descriptions.Item label={t('orderDetail.orderNo')}>{order.orderNo}</Descriptions.Item>
              <Descriptions.Item label={t('orderDetail.paidAmount')}>MOP {order.actualPrice}</Descriptions.Item>
              <Descriptions.Item label={t('orderDetail.feePercentLabel')}>{refundInfo?.feePercent ?? 0}%</Descriptions.Item>
              <Descriptions.Item label={t('orderDetail.refundAmountLabel')}>
                <span style={{ color: 'var(--success)', fontSize: 16, fontWeight: 700 }}>
                  MOP {refundInfo?.refundAmount ?? 0}
                </span>
              </Descriptions.Item>
              {payMode === 'mixed' && (
                <Descriptions.Item label={t('orderDetail.refundGiftDaysLabel')}>
                  <span style={{ color: 'var(--brand)', fontSize: 16, fontWeight: 700 }}>
                    {refundInfo?.refundGiftDays ?? 0} {t('orderDetail.daysSuffix')}
                  </span>
                </Descriptions.Item>
              )}
            </Descriptions>
            <div style={{ marginTop: 12, fontSize: 12, color: 'var(--text-3)', background: 'var(--surface-3)', padding: '8px 12px', borderRadius: 6 }}>
              {t('orderDetail.refundFormula2', { paid: order.actualPrice, percent: refundInfo?.feePercent ?? 0, amount: refundInfo?.refundAmount ?? 0 })}
              {payMode === 'mixed' && (
                <> <br />{t('orderDetail.refundGiftFormula', { total: giftDays, percent: refundInfo?.feePercent ?? 0, days: refundInfo?.refundGiftDays ?? 0 })}</>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}
