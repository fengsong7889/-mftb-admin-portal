/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */

/**
 * 专属赠送（品牌商家 KA / 联盟商家）演示夹具。
 *
 * 一行 = 门店 × 算法：算法库配好品牌商家/联盟商家算法并被瀑布流引用后，
 * 命中该算法的所有门店都会计算额度并曝光，运营需要的是全量列表而不是逐店查询。
 *
 * 真实曝光/订单回流尚未接入，页面先用固定夹具自洽演示：
 * - 所有数字由稳定哈希生成（无随机数），同一门店每次打开完全一致、可对账；
 * - 详情路径严格守恒——「各瀑布流合计 + 未归因 = 该行曝光/点击/订单总量」。
 * 真实接入后整体替换为接口返回，不得出现「主表演示、路径真实」的混合口径。
 */

export type ExclusiveAlgoType = 'ka' | 'alliance'
export type BenefitUnit = 'exposure' | 'order'
export type GrantStatus = 'promoting' | 'completed' | 'disabled'
/** 瀑布流当前状态：启用 / 停用 / 删除（删除后仍保留历史曝光路径） */
export type WaterfallStatus = 'enabled' | 'disabled' | 'deleted'
export type DemoOrderStatus = 'completed' | 'delivering' | 'cancelled'

export interface DemoGroup {
  id: number
  code: string
  name: string
}

export interface DemoStore {
  storeId: number
  storeCode: string
  storeName: string
  groupId: number
  groupCode: string
  groupName: string
  brand: string
  level: string
}

export interface DemoAlgorithm {
  algoType: ExclusiveAlgoType
  algoCode: string
  algoName: string
  benefitUnit: BenefitUnit
}

/** 列表一行 = 门店 × 算法 的专属赠送权益 */
export interface ExclusiveRow extends DemoStore {
  key: string
  algoType: ExclusiveAlgoType
  algoCode: string
  algoName: string
  benefitUnit: BenefitUnit
  /** 赠送额度（曝光次数 / 订单量） */
  quotaTotal: number
  /** 已消耗额度 */
  quotaUsed: number
  impressions: number
  clicks: number
  attributedOrders: number
  /** 当前有效引用该算法的瀑布流条数（启用中的瀑布流 + 启用中的坑位）；0 = 已无有效引用 */
  activeRefCount: number
}

export interface DemoOrder {
  orderNo: string
  orderTime: string
  orderStatus: DemoOrderStatus
}

export interface ExclusivePathRow {
  key: string
  strategyCode: string
  strategyName: string
  /** 坑位列表（保留字段，界面不展示） */
  slots: string
  /** 该瀑布流当前状态；未归因行没有瀑布流，为空 */
  waterfallStatus?: WaterfallStatus
  impressions: number
  clicks: number
  /** 下单数量（联盟商家） */
  attributedOrders: number
  /** 该路径的订单明细（联盟商家） */
  orders: DemoOrder[]
  /** 未归因行：不属于任何瀑布流，单独列出不冒充路径 */
  unattributed?: boolean
}

export const BRAND_LABEL: Record<string, string> = { flashBee: '閃蜂', mFood: 'mFood' }

/** 展示文案一律走 i18n 键：模块级常量不能调用 hook 版 t()，由消费方 t(key) */
export const ALGO_TYPE_LABEL_KEY: Record<ExclusiveAlgoType, string> = {
  ka: 'algoType.ka',
  alliance: 'algoType.alliance',
}

export const BENEFIT_UNIT_LABEL_KEY: Record<BenefitUnit, string> = {
  exposure: 'unit.exposure',
  order: 'unit.order',
}

/** 状态一律三字：推廣中 / 已完成（额度用尽）/ 已停用（曾有数据，但当前已无有效瀑布流引用） */
export const STATUS_META: Record<GrantStatus, { labelKey: string; tagColor: string; barColor: string }> = {
  promoting: { labelKey: 'status.promoting', tagColor: 'success', barColor: 'var(--success)' },
  completed: { labelKey: 'status.completed', tagColor: 'blue', barColor: 'var(--info)' },
  disabled: { labelKey: 'status.disabled', tagColor: 'warning', barColor: 'var(--warning)' },
}

export const WATERFALL_STATUS_META: Record<WaterfallStatus, { labelKey: string; tagColor: string }> = {
  enabled: { labelKey: 'waterfallStatus.enabled', tagColor: 'success' },
  disabled: { labelKey: 'waterfallStatus.disabled', tagColor: 'warning' },
  deleted: { labelKey: 'waterfallStatus.deleted', tagColor: 'default' },
}

export const ORDER_STATUS_META: Record<DemoOrderStatus, { labelKey: string; tagColor: string }> = {
  completed: { labelKey: 'orderStatus.completed', tagColor: 'success' },
  delivering: { labelKey: 'orderStatus.delivering', tagColor: 'processing' },
  cancelled: { labelKey: 'orderStatus.cancelled', tagColor: 'default' },
}

/** 稳定伪随机（0~1）：同一 seed 永远同一结果，保证演示数据可复现 */
function hash(seed: number): number {
  const x = Math.sin(seed * 12.9898) * 43758.5453
  return x - Math.floor(x)
}

export const DEMO_GROUPS: DemoGroup[] = [
  { id: 1, code: 'GP0001', name: '澳門餐飲集團' },
  { id: 2, code: 'GP0002', name: '葡撻聯盟集團' },
  { id: 3, code: 'GP0003', name: '海鮮美食坊集團' },
]

export const DEMO_ALGORITHMS: DemoAlgorithm[] = [
  { algoType: 'ka', algoCode: 'SFKA0001', algoName: '品牌商家(KA)·大首頁扶持', benefitUnit: 'exposure' },
  { algoType: 'ka', algoCode: 'SFKA0002', algoName: '品牌商家(KA)·團購扶持', benefitUnit: 'exposure' },
  { algoType: 'alliance', algoCode: 'SFLM0001', algoName: '聯盟商家·外賣到家扶持', benefitUnit: 'order' },
  { algoType: 'alliance', algoCode: 'SFLM0002', algoName: '聯盟商家·超市百貨扶持', benefitUnit: 'order' },
]

export const STORE_LEVELS = ['KA', 'RECHARGE', 'A', 'B', 'C', 'D', 'E'] as const
const BRANDS = ['flashBee', 'mFood']
/** 与算法库表单默认阈值同口径：品牌商家保曝光 / 联盟商家保订单 */
const KA_QUOTA: Record<string, number> = { KA: 3000, RECHARGE: 2500, A: 2000, B: 1500, C: 1000, D: 800, E: 500 }
const ALLIANCE_QUOTA: Record<string, number> = { KA: 30, RECHARGE: 25, A: 20, B: 15, C: 10, D: 8, E: 5 }
const STORE_COUNT_PER_GROUP = 12

export const DEMO_STORES: DemoStore[] = DEMO_GROUPS.flatMap((group, groupIdx) =>
  Array.from({ length: STORE_COUNT_PER_GROUP }, (_, idx) => {
    const seq = groupIdx * 100 + idx + 1
    return {
      storeId: seq,
      storeCode: `MD${String(seq).padStart(6, '0')}`,
      storeName: `${group.name.slice(0, 2)}門店${String(idx + 1).padStart(2, '0')}`,
      groupId: group.id,
      groupCode: group.code,
      groupName: group.name,
      brand: BRANDS[Math.floor(hash(seq) * BRANDS.length)],
      level: STORE_LEVELS[Math.floor(hash(seq + 0.5) * STORE_LEVELS.length)],
    }
  }))

function buildRow(store: DemoStore, algo: DemoAlgorithm, seed: number): ExclusiveRow {
  const quotaTotal = algo.benefitUnit === 'exposure' ? KA_QUOTA[store.level] : ALLIANCE_QUOTA[store.level]
  // 列表只收录「已产生数据」的权益；约 15% 演示「已停用」（有历史数据但当前已无有效引用），约 20% 演示「已完成」
  const disabled = hash(seed + 4.4) < 0.15
  const completed = !disabled && hash(seed + 7.3) > 0.8
  const quotaUsed = completed ? quotaTotal : Math.max(1, Math.floor(quotaTotal * (0.05 + hash(seed) * 0.9)))
  const ctr = 0.02 + hash(seed + 3.1) * 0.07
  const impressions = algo.benefitUnit === 'exposure'
    ? quotaUsed
    : Math.round(quotaUsed * (150 + hash(seed + 5.7) * 250))
  return {
    ...store,
    key: `${store.storeCode}|${algo.algoCode}`,
    algoType: algo.algoType,
    algoCode: algo.algoCode,
    algoName: algo.algoName,
    benefitUnit: algo.benefitUnit,
    quotaTotal,
    quotaUsed,
    impressions,
    clicks: Math.round(impressions * ctr),
    attributedOrders: algo.benefitUnit === 'order' ? quotaUsed : 0,
    activeRefCount: disabled ? 0 : 1 + Math.floor(hash(seed + 9.9) * 4),
  }
}

/** 每个门店命中一条品牌商家算法 + 一条联盟商家算法 */
export const DEMO_ROWS: ExclusiveRow[] = DEMO_STORES.flatMap((store, idx) => {
  const ka = DEMO_ALGORITHMS[idx % 2 === 0 ? 0 : 1]
  const alliance = DEMO_ALGORITHMS[idx % 2 === 0 ? 2 : 3]
  return [buildRow(store, ka, idx * 2 + 1), buildRow(store, alliance, idx * 2 + 2)]
})

/** 权益状态：额度用尽 → 已完成（终态）；否则无有效引用 → 已停用；否则推广中 */
export function grantStatus(row: ExclusiveRow): GrantStatus {
  if (row.quotaUsed >= row.quotaTotal) return 'completed'
  return row.activeRefCount === 0 ? 'disabled' : 'promoting'
}

export function remainingQuota(row: ExclusiveRow): number {
  return Math.max(row.quotaTotal - row.quotaUsed, 0)
}

/** 已消耗占比（百分比，保留一位小数） */
export function usedPercent(row: ExclusiveRow): number {
  if (row.quotaTotal <= 0) return 0
  return Math.min(Math.round((row.quotaUsed / row.quotaTotal) * 1000) / 10, 100)
}

/** CTR 一律用原始计数相除；分母为 0 时显示「—」 */
export function rowCtr(row: ExclusiveRow): string {
  return row.impressions > 0 ? `${((row.clicks / row.impressions) * 100).toFixed(2)}%` : '—'
}

/** 路径明细的曝光合计（占比分母：同范围总曝光，含未归因） */
export function sumImpressions(rows: ExclusivePathRow[]): number {
  return rows.reduce((sum, row) => sum + row.impressions, 0)
}

/** 当前有效引用的一条瀑布流（瀑布流策略ID + 编号 + 名称 + 引用坑位） */
export interface ActiveRef {
  /** 瀑布流策略ID（biz_ad_waterfall.id） */
  waterfallId: number
  strategyCode: string
  strategyName: string
  slots: string
}

const STRATEGY_POOL: ActiveRef[] = [
  { waterfallId: 101, strategyCode: 'PB20261201001', strategyName: '大首頁-Feed 扶持位', slots: '第 1 位 / 第 2 位' },
  { waterfallId: 102, strategyCode: 'PB20261201002', strategyName: '外賣頻道-Feed 扶持位', slots: '第 3 位' },
  { waterfallId: 103, strategyCode: 'PB20261201003', strategyName: '團購頻道-Feed 扶持位', slots: '第 1 位' },
  { waterfallId: 104, strategyCode: 'PB20261201004', strategyName: '超市頻道-Feed 扶持位', slots: '第 2 位' },
]

function rowSeed(row: ExclusiveRow): number {
  return row.storeId * 31 + row.algoCode.charCodeAt(row.algoCode.length - 1)
}

/** 按稳定哈希从策略池取 count 条（可循环），同一行每次结果一致 */
function pickStrategies(seed: number, count: number): ActiveRef[] {
  const offset = Math.floor(hash(seed + 2.2) * STRATEGY_POOL.length)
  return Array.from({ length: count }, (_, idx) => STRATEGY_POOL[(offset + idx) % STRATEGY_POOL.length])
}

/**
 * 当前有效引用：启用中的瀑布流里、启用中的坑位引用了该算法的策略（按瀑布流去重）。
 * 自然流量兜底引用与相似推荐场景绑定不计入；已停用的行返回空数组。
 */
export function buildActiveRefs(row: ExclusiveRow): ActiveRef[] {
  if (row.activeRefCount === 0) return []
  return pickStrategies(rowSeed(row), Math.min(row.activeRefCount, STRATEGY_POOL.length))
}

/** 生成某条路径的订单明细（联盟商家）：订单号唯一、时间与状态由稳定哈希决定 */
function buildOrders(row: ExclusiveRow, pathIndex: number, count: number): DemoOrder[] {
  return Array.from({ length: count }, (_, idx) => {
    const seq = pathIndex * 100 + idx + 1
    const day = 1 + Math.floor(hash(row.storeId + seq) * 12)
    const hour = 8 + Math.floor(hash(row.storeId + seq + 0.3) * 14)
    const minute = Math.floor(hash(row.storeId + seq + 0.7) * 60)
    const statusRoll = hash(row.storeId + seq + 1.1)
    return {
      orderNo: `WM202612${String(day).padStart(2, '0')}${String(row.storeId).padStart(3, '0')}${String(seq).padStart(3, '0')}`,
      orderTime: `2026-12-${String(day).padStart(2, '0')} ${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
      orderStatus: statusRoll < 0.7 ? 'completed' : statusRoll < 0.9 ? 'delivering' : 'cancelled',
    }
  })
}

/**
 * 生成某行的瀑布流路径明细（确定性 + 严格守恒）：
 * 各路径用稳定权重拆分，未归因行吃掉取整余量，保证「路径合计 + 未归因 = 行总量」。
 * 路径是历史事实：已停用/已删除的瀑布流仍按投放时的策略快照展示，并标注当前状态。
 */
export function buildPaths(row: ExclusiveRow): ExclusivePathRow[] {
  const seed = rowSeed(row)
  const active = buildActiveRefs(row)
  const activeIds = new Set(active.map(ref => ref.waterfallId))
  const restPool = STRATEGY_POOL.filter(ref => !activeIds.has(ref.waterfallId))

  // 仍在推广的行：当前有效的引用 + 约四成概率残留一条已停用/已删除的旧引用
  let strategies: { ref: ActiveRef; status: WaterfallStatus }[] = active.map(ref => ({ ref, status: 'enabled' }))
  if (active.length > 0 && restPool.length > 0 && hash(seed + 6.1) < 0.4) {
    const legacy = restPool[Math.floor(hash(seed + 6.6) * restPool.length)]
    strategies.push({ ref: legacy, status: hash(seed + 6.9) < 0.5 ? 'disabled' : 'deleted' })
  }
  // 已停用的行：历史路径全部非启用
  if (active.length === 0) {
    const count = 1 + Math.floor(hash(seed + 9.9) * 3)
    strategies = pickStrategies(seed, count).map((ref, idx) => ({
      ref,
      status: idx % 2 === 0 ? 'disabled' : 'deleted',
    }))
  }

  const attributed = Math.floor(row.impressions * (1 - (0.03 + hash(seed + 1.1) * 0.05)))
  const weights = strategies.map((_, idx) => 0.2 + hash(seed + idx * 2.7))
  const weightSum = weights.reduce((sum, weight) => sum + weight, 0)
  const ctr = row.impressions > 0 ? row.clicks / row.impressions : 0
  // 全部向下取整，保证未归因余量不为负
  const paths: ExclusivePathRow[] = strategies.map(({ ref, status }, idx) => {
    const impressions = Math.floor(attributed * weights[idx] / weightSum)
    const orderCount = Math.floor(row.attributedOrders * weights[idx] / weightSum)
    return {
      key: `p${idx + 1}`,
      strategyCode: ref.strategyCode,
      strategyName: ref.strategyName,
      slots: ref.slots,
      waterfallStatus: status,
      impressions,
      clicks: Math.floor(impressions * ctr),
      attributedOrders: orderCount,
      orders: buildOrders(row, idx + 1, orderCount),
    }
  })

  const sum = (pick: (path: ExclusivePathRow) => number) => paths.reduce((total, path) => total + pick(path), 0)
  const restOrders = row.attributedOrders - sum(path => path.attributedOrders)
  paths.push({
    key: 'unattributed',
    strategyCode: '—',
    strategyName: '未歸因',
    slots: '—',
    impressions: row.impressions - sum(path => path.impressions),
    clicks: row.clicks - sum(path => path.clicks),
    attributedOrders: restOrders,
    orders: buildOrders(row, strategies.length + 1, restOrders),
    unattributed: true,
  })
  return paths
}
