import dayjs from 'dayjs'
import { AlgorithmType } from '@mftb/contracts/recommendConstants'
import { BIZ_CHANNEL } from '@/constants/bizChannel'
import {
  type AdOrderDetail, type AdOrderItem, type AdPromotionPathData,
} from '@/api/adPromotion'

/* ---- 枚举 ---- */
export enum OrderStatus {
  PENDING_PROMOTION = 1,
  PROMOTING = 2,
  PROMOTED = 3,
  CANCELLED = 4,
  ABORTED = 5,
  REFUNDED = 6,
}

export enum AppType { SHANFENG = 1, MFOOD = 2 }

export enum RecommendChannel { DELIVERY = 2, GROUP_BUY = 3, SUPERMARKET = 4 }

/** 投流广告：订单业务频道 → 定价配置业务频道（读取退款开关/手续费比例配置） */
export const ORDER_CHANNEL_TO_TRAFFIC_BIZ: Record<number, string> = {
  [RecommendChannel.DELIVERY]: BIZ_CHANNEL.FOOD_DELIVERY,
  [RecommendChannel.SUPERMARKET]: BIZ_CHANNEL.SUPERMARKET,
  [RecommendChannel.GROUP_BUY]: BIZ_CHANNEL.GROUP_BUY,
}

// 商圈名称映射：统一引用全局商圈数据（含珠海区域）

// 推荐类型枚举（统一引用 AlgorithmType，避免重复定义导致枚举值不一致）
export type RecommendType = AlgorithmType
export const RecommendType = AlgorithmType
export const RECOMMEND_TYPE_ICON: Partial<Record<RecommendType, string>> = {
  [RecommendType.INVINCIBLE_STAR]: '⭐',
  [RecommendType.HOT_REVIVE_AD]: '🔥',
  [RecommendType.NEW_STORE_AD]: '🏪',
  [RecommendType.TRAFFIC_AD]: '📊',
  [RecommendType.POPULAR_MERCHANT_KA]: '🏆',
  [RecommendType.GOLDEN_SIGNBOARD]: '🌟',
}

/* ---- 接口 ---- */
export interface SlotPriceItem {
  slot: string       // 时段名称，如「早餐」「午餐」
  date: string       // 日期，如「2026-07-16」
  originalPrice: number
  discount: number   // 折扣，10=无折扣，8=8折
  actualPrice: number
  region?: number    // 所属商圈（无敌星星多商圈用）
  /** 团购商品编号（商品订单才有；门店订单为空） */
  productId?: string
  /** 团购商品名称成交快照 */
  productName?: string
}

/* ---- 推广数据接口 ---- */
export interface PromoRecord {
  /** 服务端快照稳定键及已保存路径；仅旧隔离夹具允许缺省。 */
  recordKey?: string
  paths?: AdPromotionPathData
  consumedAmount?: number
  date: string          // 统计日期
  region: string        // 商圈
  waterfallName?: string // 旧夹具的瀑布流名称；服务端报告使用已保存路径
  position?: number      // 旧夹具的展示位置
  slot?: string         // 展示时段（无敌星星用）
  labelName?: string    // 标签名称（金字招牌用）
  scenario?: string | null // 场景（金字招牌用: all_macau/all_macau_category/district/district_category/null）
  impressions: number   // 曝光量
  clicks: number        // 点击量
  clickRate: number     // 点击率（百分比）
  /** 商品维度（团购到店商品订单）：推广效果要能按商品看 */
  productId?: string
  productName?: string
}

/* ---- 時段推薦：兩段式折扣彙總（時段折扣 → 購買天數檔位折扣） ---- */
export interface TimeSlotSummary {
  /** Σ各格原價×時段折扣（天數折扣前小計） */
  slotAfterSubtotal: number
  /** 時段折扣共優惠多少 MOP */
  slotDiscountAmount: number
  /** 購買天數折扣命中檔位（null=未命中） */
  dayTier: { minDays: number; discount: number } | null
  /** 去重日曆天數（檔位匹配口徑） */
  distinctDays: number
  /** 天數折扣共優惠多少 MOP */
  dayDiscountAmount: number
  /** 折後價格 = slotAfterSubtotal × 天數檔位倍率 */
  finalSubtotal: number
}

export interface OrderItem {
  id: string
  orderNo: string
  algorithmId: string
  promotionName: string
  /** 成交定價編號快照（廣告ID）；存量訂單可能為空 */
  pricingNo?: string
  /** 成交定價的廣告名稱快照（改名不改歷史）；存量訂單為空 */
  adName?: string
  app: AppType
  channel: RecommendChannel
  region: number | number[]  // 所屬商圈（无敌星星可能有多个）
  recommendType: RecommendType
  slotPosition: number
  groupId: string
  groupName: string
  storeId: string
  storeName: string
  /** 推廣對象快照: 1=門店 2=商品（商品訂單商家区改显团购商品） */
  targetType?: number
  /** 團購商品編碼快照（僅商品訂單） */
  productId?: string
  /** 團購商品名稱快照（僅商品訂單） */
  productName?: string
  storeAddress?: string  // 门店地址（来自 biz_store.address）
  purchaseDate: string
  originalPrice: number
  discountPrice: number
  actualPrice: number
  status: OrderStatus
  orderTime: string
  payTime?: string
  slotPrices: SlotPriceItem[]
  gradientDiscount?: { count: number; discount: number } | null
  /** 時段推薦專用：兩段折扣明細（其他類型無此字段） */
  timeSlotSummary?: TimeSlotSummary
  cancelFeeRules: { maxDays: number; feePercent: number }[]
  refundAmount?: number
  refundEnabled?: boolean // 是否允许退款
  promoStartDate?: string // 推广开始日期
  promoData?: PromoRecord[] // 推广数据
  purchaseDays?: string[] // 新店广告/人气商家：推广日期列表
  skinName?: string // 人气商家：皮膚名称
  giftDays?: number // 赠送天数抵扣快照（抵扣天数）
  giftAmount?: number // 赠送抵扣金额快照
  terminalTime?: string // 终态（已退款/已取消/已中止/已完成）发生的日期时间
  operatorName?: string // 操作人姓名
  operatorId?: string // 操作人工號
  terminalActor?: 'staff' | 'merchant' // 终态操作发起方：业务人员 / 商家
  /** 数据来源：api=后端真实数据 mock=演示数据 */
  source?: 'api' | 'mock'
  /** 金字招牌：按标签分组的购买日期 */
  labelDates?: { label: string; scenario?: string | null; dates: string[] }[]
  /** 投流广告：购买方式（预设档位 / 自定义） */
  trafficMode?: 'tier' | 'custom'
  /** 投流广告：流量包名称（档位购买时） */
  trafficPackageName?: string
  /** 投流广告：购买曝光次数 */
  trafficImpressions?: number
}


/* ---- 后端订单映射 ---- */

/** 餐段时段 key → 中文名称；fullDay=商品維度全天售卖格 */
export const MEAL_SLOT_LABEL: Record<string, string> = {
  breakfast: '早餐', lunch: '午餐', afternoon: '下午茶', dinner: '晚餐', supper: '宵夜', fullDay: '全天',
}

/** 后端频道 → 前端频道（3=超市百货 4=团购到店，其余归美食外卖） */
export function mapAdChannel(channel?: number): RecommendChannel {
  if (channel === 3) return RecommendChannel.SUPERMARKET
  if (channel === 4) return RecommendChannel.GROUP_BUY
  return RecommendChannel.DELIVERY
}

/** 后端订单状态 → 详情页状态（后端 4=已退款 5=已取消） */
export function mapAdStatus(status: number): OrderStatus {
  if (status === 4) return OrderStatus.REFUNDED
  if (status === 5) return OrderStatus.CANCELLED
  return status as OrderStatus
}

/** 解析取消扣费梯度 JSON（[{remainDays,ratio}] → [{maxDays,feePercent}]） */
export function parseCancelFeeTiers(json?: string): { maxDays: number; feePercent: number }[] {
  if (!json) return []
  try {
    const arr = JSON.parse(json)
    if (!Array.isArray(arr)) return []
    return (arr as Array<{ remainDays?: number; ratio?: number }>)
      .filter(t => t && Number(t.remainDays) >= 0 && Number(t.ratio) >= 0)
      .map(t => ({ maxDays: Number(t.remainDays), feePercent: Number(t.ratio) }))
      .sort((a, b) => a.maxDays - b.maxDays)
  } catch {
    return []
  }
}

/** 解析多时段梯度折扣 JSON（[{minSlots,discount}]，百分比记法） */
export function parseDiscountTiers(json?: string): { minSlots: number; discount: number }[] {
  if (!json) return []
  try {
    const arr = JSON.parse(json)
    if (!Array.isArray(arr)) return []
    return (arr as Array<{ minSlots?: number; discount?: number }>)
      .filter(t => t && Number(t.minSlots) > 0 && Number(t.discount) > 0)
      .map(t => ({ minSlots: Number(t.minSlots), discount: Number(t.discount) }))
  } catch {
    return []
  }
}

/** 解析多天梯度折扣 JSON（[{minDays,discount}]，盘活复苏，映射为 minSlots 口徑复用展示邏輯） */
export function parseDayDiscountTiers(json?: string): { minSlots: number; discount: number }[] {
  if (!json) return []
  try {
    const arr = JSON.parse(json)
    if (!Array.isArray(arr)) return []
    return (arr as Array<{ minDays?: number; discount?: number }>)
      .filter(t => t && Number(t.minDays) > 0 && Number(t.discount) > 0)
      .map(t => ({ minSlots: Number(t.minDays), discount: Number(t.discount) }))
  } catch {
    return []
  }
}

export function getStageIndex(status: OrderStatus): number {
  switch (status) {
    case OrderStatus.PENDING_PROMOTION: return 1
    case OrderStatus.PROMOTING: return 2
    case OrderStatus.PROMOTED: return 3
    case OrderStatus.CANCELLED: return 3
    case OrderStatus.ABORTED: return 3
    case OrderStatus.REFUNDED: return 3
    default: return 0
  }
}

/** 商品可核销门店的视图形（与 AdSales 的 ProductStoreSummaryItem 结构一致，不跨页引入类型依赖） */
export interface ApplicableStoreView {
  id: string
  name: string
  groupCode?: string
  groupName?: string
}

/** 详情页商品行视图：名称/编码/格子数/金额/在投数 + 可核销门店 */
export interface DetailProductLine {
  pid: string
  name: string
  cells: number
  amount: number
  active: number
  stores: ApplicableStoreView[]
}

/**
 * 团购到店商品订单的商品行。
 * <p>
 * 优先用后端聚合的 products（带商品-门店绑定表的全量适用门店）；后端未下发时按明细行回落聚合，
 * 让旧响应也能看到本单推了哪些商品（门店留空，由展示组件给「未配置」缺省文案而不是谎称无商品）。
 */
export function toProductLines(detail: AdOrderDetail | null | undefined, items?: AdOrderItem[]): DetailProductLine[] {
  if (!detail) return []
  if (detail.products?.length) {
    return detail.products.map(line => ({
      pid: line.productId,
      name: line.productName || line.productId,
      cells: line.cellCount,
      amount: line.amount ?? 0,
      active: line.activeCount,
      stores: (line.stores ?? []).map(store => ({
        id: store.storeCode ?? '',
        name: store.storeName || store.storeCode || '',
        groupCode: store.groupCode ?? undefined,
        groupName: store.groupName ?? undefined,
      })),
    }))
  }
  const rows = items ?? detail.items ?? []
  const groups = new Map<string, DetailProductLine>()
  rows.forEach(item => {
    const pid = item.productId || detail.productId || ''
    if (!pid) return
    const line = groups.get(pid) ?? {
      pid, name: item.productName || detail.productName || pid,
      cells: 0, amount: 0, active: 0, stores: [],
    }
    line.cells += 1
    line.amount = Math.round((line.amount + (item.salePrice ?? 0)) * 100) / 100
    if (item.deliveryStatus !== 3) line.active += 1
    groups.set(pid, line)
  })
  return [...groups.values()]
}

/** 商品詳情弹窗视图：ID/名稱/實付單價/適用集團門店 */
export interface ProductInfoView {
  pid: string
  name: string
  /** 實付單價 = 該商品實付分攤合計 ÷ 購買格子數 */
  unitPrice: number
  cells: number
  amount: number
  stores: ApplicableStoreView[]
}

/**
 * 从详情响应里取单个商品的信息弹窗数据。
 * <p>單價用「金額÷格子數」而不是某一行的折後價：多商品订单各格实付分摊后并不相等，
 * 取单行会让人以为整件商品就值那个价。
 */
export function productInfoOf(detail: AdOrderDetail | null | undefined, pid: string): ProductInfoView | undefined {
  const line = toProductLines(detail).find(l => l.pid === pid)
  if (!line) return undefined
  return {
    pid: line.pid,
    name: line.name,
    cells: line.cells,
    amount: line.amount,
    unitPrice: line.cells > 0 ? Math.round((line.amount / line.cells) * 100) / 100 : 0,
    stores: line.stores,
  }
}

/* ---- 表格分组（rowSpan 合并口径）---- */

/** 格子表：商圈内的商品分组（同一商品的多个时段行合并商品单元格） */
export interface SlotProductGroup {
  pid?: string
  name?: string
  rowCount: number
  slots: SlotPriceItem[]
}

/** 格子表：商圈分组（商品订单用整行分组标题呈现，不再占一列反复贴同一个商圈标签） */
export interface SlotRegionGroup {
  region: number
  /** 该商圈下的数据行数（各商品 rowCount 之和，不含分组标题行） */
  rowCount: number
  products: SlotProductGroup[]
}

/**
 * 把某天的格子按「商圈 → 商品 → 时段」分组。
 * <p>商圈放最外层：读者要看的是「这个商圈推了哪些商品、各商品覆盖了哪些时段」；
 * 按商品分组会把同一个商圈拆散到每个商品块里重复出现，而商品名称是长文本，
 * 反过来把商圈做成第二列又会让同一个商圈反复占位，所以商品订单的商圈走分组标题行、不占列。
 * <p>门店订单没有商品归属，每个商圈退化成一个商品组（pid 为空），仍按商圈列 rowSpan 呈现。
 */
export function groupSlotRowsByRegion(slots: SlotPriceItem[], defaultRegion: number): SlotRegionGroup[] {
  const regionGroups: SlotRegionGroup[] = []
  const byRegion = new Map<number, SlotRegionGroup>()
  slots.forEach(sp => {
    const region = sp.region ?? defaultRegion
    let regionGroup = byRegion.get(region)
    if (!regionGroup) {
      regionGroup = { region, rowCount: 0, products: [] }
      byRegion.set(region, regionGroup)
      regionGroups.push(regionGroup)
    }
    const pid = sp.productId || undefined
    let product = regionGroup.products.find(p => p.pid === pid)
    if (!product) {
      product = { pid, name: sp.productName || pid, rowCount: 0, slots: [] }
      regionGroup.products.push(product)
    }
    product.slots.push(sp)
    product.rowCount += 1
    regionGroup.rowCount += 1
  })
  return regionGroups
}

/** 推广数据表：时段行合并 */
export interface PromoSlotGroup { slot: string; recs: PromoRecord[] }
/** 推广数据表：商圈内的商品分组（同一商品的多个时段行合并商品单元格） */
export interface PromoProductGroup { pid?: string; name?: string; rowCount: number; slotGroups: PromoSlotGroup[] }
/** 推广数据表：商圈分组（第一列，整块 rowSpan） */
export interface PromoRegionGroup { region: string; rowCount: number; products: PromoProductGroup[] }

/**
 * 把某天的推广记录按「商圈 → 商品 → 时段」分组。
 * <p>列序与「購買商圈時段與價格」表一致（商圈在前、商品在后），两张表同一个阅读入口就不能两套层级；
 * 三层都要 rowCount，否则 rowSpan 会把上一组的行算进下一组，表格错位。
 */
export function groupPromoRowsByRegion(recs: PromoRecord[], fullDayLabel: string): PromoRegionGroup[] {
  const regionGroups: PromoRegionGroup[] = []
  const byRegion = new Map<string, PromoRegionGroup>()
  recs.forEach(rec => {
    let regionGroup = byRegion.get(rec.region)
    if (!regionGroup) {
      regionGroup = { region: rec.region, rowCount: 0, products: [] }
      byRegion.set(rec.region, regionGroup)
      regionGroups.push(regionGroup)
    }
    const pid = rec.productId || undefined
    let product = regionGroup.products.find(p => p.pid === pid)
    if (!product) {
      product = { pid, name: rec.productName || pid, rowCount: 0, slotGroups: [] }
      regionGroup.products.push(product)
    }
    const slotName = rec.slot || fullDayLabel
    let slotGroup = product.slotGroups.find(s => s.slot === slotName)
    if (!slotGroup) {
      slotGroup = { slot: slotName, recs: [] }
      product.slotGroups.push(slotGroup)
    }
    slotGroup.recs.push(rec)
    product.rowCount += 1
    regionGroup.rowCount += 1
  })
  return regionGroups
}

export function getStageTime(status: OrderStatus, stageIdx: number, order: OrderItem): string {
  if (stageIdx === 0) return order.orderTime
  if (stageIdx === 1) return order.payTime || ''
  if (stageIdx === 2) return order.promoStartDate ? `${order.promoStartDate} 09:00:00` : ''
  if (stageIdx === 3) {
    return order.terminalTime || ''
  }
  return ''
}

