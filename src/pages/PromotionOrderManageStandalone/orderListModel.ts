/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 團購到店订单列表的展示模型（纯函数，不依赖 React）。
 * <p>
 * 单独成文件有两个原因：列表页已近千行，「推廣對象／推廣商品／推廣範圍」三列的判定口径要能脱离
 * 组件验证；且这些判定只在团购入口生效，美食外賣分支必须逐字保持原行为，把差异集中在一处才看得出边界。
 */
import type { AdOrderStoreRef } from '@/api/adPromotion'
import type { ProductStoreSummaryItem } from '../AdSales/productStoreGroups'
import type { BaseOrderItem } from '../_shared/promotion-order'

/** 商品订单的逐商品摘要（后端列表接口下发；未下发时为 null，前端如实标注资料不完整，不伪造清单） */
export interface OrderProductSummary {
  productId: string
  productName?: string | null
  /** 当前适用门店：null=目录已查不到该商品，[]=未配绑定，两者展示口径不同 */
  stores?: AdOrderStoreRef[] | null
}

/**
 * 列表行模型：在共享 BaseOrderItem 之上保留团购展示需要的原始字段。
 * <p>共享适配器只映射主表商品快照，多商品订单主表商品列为空（归属在明细行），
 * 因此 productCount 与摘要必须在列表侧本地保留，不去改动外卖/店鋪推廣共用的转换逻辑。
 */
export interface OrderRowModel extends BaseOrderItem {
  productCount?: number | null
  productSummaries?: OrderProductSummary[] | null
}

export type PromotionTarget = 'store' | 'product'

/**
 * 推广对象判定。
 * <p>targetType 为空是历史数据，后端 AdOrderVO.from 已按门店处理，前端必须同一口径，
 * 否则同一笔单在列表标签与筛选结果上会互相矛盾。
 */
export function promotionTargetOf(row: Pick<OrderRowModel, 'targetType'>): PromotionTarget {
  return row.targetType === 2 ? 'product' : 'store'
}

/** 推广对象的后端筛选值（1=门店 2=商品），与 promotionTargetOf 一一对应 */
export function promotionTargetCode(row: Pick<OrderRowModel, 'targetType'>): 1 | 2 {
  return promotionTargetOf(row) === 'product' ? 2 : 1
}

export interface ProductCellItem {
  pid: string
  name?: string
  /** 当前商品筛选命中的那一项：筛完商品后被选项排在第三、四位等于没筛 */
  hit: boolean
  /** 该商品当前适用门店（+N 面板要靠它保留「商品 ↔ 门店」对应关系） */
  stores?: AdOrderStoreRef[] | null
}

export type ProductCellState =
  /** 门店推广没有商品，或商品订单确实拿不到任何商品归属 */
  | { kind: 'empty' }
  /** 已知是多商品订单（productCount≥2）但后端逐商品摘要未下发：不能画成「没有商品」 */
  | { kind: 'incomplete' }
  | { kind: 'list'; items: ProductCellItem[]; hidden: ProductCellItem[] }

/** 商品列默认展开条数，其余收进 +N，避免长商品名把行高撑开 */
export const PRODUCT_PREVIEW_COUNT = 2

/**
 * 商品列内容：主表商品快照与后端逐商品摘要合并去重。
 * <p>多商品订单主表 productId/productName 为空，只靠主表会把多商品单显示成空白；
 * 反过来，已知多商品却没有摘要时也只能标注资料不完整——把「拿不到」说成「没推商品」是误导。
 */
export function productCellOf(
  row: OrderRowModel,
  selectedProductId?: string,
  previewCount = PRODUCT_PREVIEW_COUNT,
): ProductCellState {
  if (promotionTargetOf(row) !== 'product') {
    return { kind: 'empty' }
  }
  const known = new Map<string, ProductCellItem>()
  ;(row.productSummaries ?? []).forEach(item => {
    if (item.productId && !known.has(item.productId)) {
      known.set(item.productId, {
        pid: item.productId,
        name: item.productName || undefined,
        hit: item.productId === selectedProductId,
        stores: item.stores ?? null,
      })
    }
  })
  if (row.productId && !known.has(row.productId)) {
    known.set(row.productId, {
      pid: row.productId,
      name: row.productName || undefined,
      hit: row.productId === selectedProductId,
      stores: null,
    })
  }
  if (known.size === 0) {
    return (row.productCount ?? 0) >= 2 ? { kind: 'incomplete' } : { kind: 'empty' }
  }
  const items = [...known.values()]
  // 命中项置顶，其余保持原顺序（后端按明细稳定排序下发）
  items.sort((a, b) => Number(b.hit) - Number(a.hit))
  return { kind: 'list', items: items.slice(0, previewCount), hidden: items.slice(previewCount) }
}

export type ScopeCellState =
  | { kind: 'store'; code?: string; name?: string }
  /** 商品推广但后端未下发逐商品门店（旧响应）：如实标注，不拿集团门店凑数 */
  | { kind: 'pending' }
  /** 本单商品的目录绑定全查不到（商品已删除）：範圍不可用 */
  | { kind: 'unavailable' }
  /** 商品仍在目录但一个门店都没绑：未配置適用門店（与「查不到」必须分开）；partial=另有商品范围查不到 */
  | { kind: 'unconfigured'; partial: boolean }
  /**
   * 商品推广的适用门店并集。
   * @param partial 本单存在查不到范围的商品：不能把已知门店数当完整总数报给用户
   */
  | { kind: 'products'; stores: ProductStoreSummaryItem[]; partial: boolean }

/** 门店引用 → 摘要组件入参（ProductStoreSummary 按 id 做 key，缺编码时回落名称） */
function toStoreItem(store: AdOrderStoreRef): ProductStoreSummaryItem {
  const code = store.storeCode ?? ''
  return {
    id: code || store.storeName || '',
    name: store.storeName || code,
    groupCode: store.groupCode ?? undefined,
    groupName: store.groupName ?? undefined,
  }
}

/** 单个商品的适用范围摘要（展开面板里逐商品保留对应关系，不把并集当成每个商品的范围） */
export type ProductScopeHint =
  | { kind: 'unavailable' }
  | { kind: 'unconfigured' }
  | { kind: 'stores'; storeCount: number; groupCount: number }

/**
 * 商品行摘要：门店按编码去重，集团数只统计有归属的门店。
 * <p>无归属集团不计入集团数，否则会把「门店主数据缺集团」误报成「跨集团」。
 */
export function productScopeHintOf(stores?: AdOrderStoreRef[] | null): ProductScopeHint {
  if (stores == null) return { kind: 'unavailable' }
  const codes = new Set<string>()
  const groups = new Set<string>()
  for (const store of stores) {
    const key = store.storeCode || store.storeName || ''
    if (!key) continue
    codes.add(key)
    if (store.groupCode) groups.add(store.groupCode)
  }
  if (codes.size === 0) return { kind: 'unconfigured' }
  return { kind: 'stores', storeCount: codes.size, groupCount: groups.size }
}

/** 門店展示文本：「編號 · 名稱」；缺编号时只显示名称，不伪造编号 */
export function storeDisplayLabel(store: ProductStoreSummaryItem): string {
  if (!store.id || store.id === store.name) return store.name
  return `${store.id} · ${store.name}`
}

/** 弹窗里的门店行：额外带「是否命中当前門店筛选」，只标本店，不把整个集团标成命中 */
export interface ScopePanelStore extends ProductStoreSummaryItem {
  hit: boolean
}

/** 推廣範圍弹窗里的单个商品行：商品信息 + 该商品自己的适用门店（集团作为门店列表的一列展示） */
export interface ScopePanelProduct {
  pid: string
  name?: string
  /** 商品編號精确命中当前筛选 */
  hit: boolean
  /** 本商品范围内含命中门店：排序优先，但不误标成整组命中 */
  hasHitStore: boolean
  scope: ProductScopeHint
  stores: ScopePanelStore[]
}

/**
 * 範圍弹窗的逐商品数据：保留「商品 ↔ 门店」对应关系；命中项置顶（与商品列同一排序）。
 * <p>只列并集门店会让人读不出哪家店属于哪个商品；同一家店被多个商品绑定时，
 * 在各组里都出现是范围事实而不是重复。
 * <p>排序先按完整集合算好再分页，计数不能从当前页反推；其余条目保持后端稳定顺序。
 */
export function scopePanelProductsOf(
  row: OrderRowModel,
  selectedProductId?: string,
  selectedStoreCode?: string,
): ScopePanelProduct[] {
  const cell = productCellOf(row, selectedProductId, Number.MAX_SAFE_INTEGER)
  if (cell.kind !== 'list') {
    return []
  }
  const products = [...cell.items, ...cell.hidden].map(item => {
    const seen = new Set<string>()
    const stores: ScopePanelStore[] = []
    for (const store of item.stores ?? []) {
      const key = store.storeCode || store.storeName || ''
      if (!key || seen.has(key)) continue
      seen.add(key)
      stores.push({ ...toStoreItem(store), hit: !!selectedStoreCode && key === selectedStoreCode })
    }
    // 命中门店置顶（稳定）：门店只有一层列表，含命中门店的商品整体排前
    stores.sort((a, b) => Number(b.hit) - Number(a.hit))
    return {
      pid: item.pid,
      name: item.name,
      hit: item.hit,
      hasHitStore: stores.some(store => store.hit),
      scope: productScopeHintOf(item.stores),
      stores,
    }
  })
  return products.sort((a, b) =>
    Number(b.hit) - Number(a.hit) || Number(b.hasHitStore) - Number(a.hasHitStore))
}

/**
 * 推廣範圍列内容：门店推广显示订单自身门店；商品推广合并本单全部商品的当前适用门店，
 * 按门店编码去重取并集（同店被多个商品关联只计一次，否则一家店会被读成两家）。
 * <p>商品适用门店挂在商品-门店绑定表上，是「当前范围」而不是成交时快照；列表接口没下发
 * 逐商品门店时只能标未接入：拿购买集团的全部门店兜底，会把「没数据」伪装成「范围很大」。
 */
export function scopeCellOf(row: OrderRowModel, selectedStoreCode?: string): ScopeCellState {
  if (promotionTargetOf(row) === 'product') {
    const summaries = row.productSummaries ?? []
    if (summaries.length === 0) {
      return { kind: 'pending' }
    }
    const seen = new Set<string>()
    const stores: ProductStoreSummaryItem[] = []
    let available = 0
    let partial = false
    for (const item of summaries) {
      if (item.stores == null) {
        partial = true
        continue
      }
      available += 1
      for (const store of item.stores) {
        const key = store.storeCode || store.storeName || ''
        if (!key || seen.has(key)) continue
        seen.add(key)
        stores.push(toStoreItem(store))
      }
    }
    // 一个可查商品都没有 → 范围整体不可用；有可查但全未绑定 → 未配置，两者语义不同
    if (available === 0) return { kind: 'unavailable' }
    if (stores.length === 0) return { kind: 'unconfigured', partial }
    // 命中筛选的那家店置顶（稳定），其余保持原顺序
    if (selectedStoreCode) {
      stores.sort((a, b) => Number(b.id === selectedStoreCode) - Number(a.id === selectedStoreCode))
    }
    return { kind: 'products', stores, partial }
  }
  const code = row.storeId && row.storeId !== '-' ? row.storeId : undefined
  const name = row.storeName && row.storeName !== '-' ? row.storeName : undefined
  return { kind: 'store', code, name }
}

/**
 * 团购列表首次使用时，把旧入口的列偏好复制成新 key 的种子。
 * <p>新列交给 useColumnConfig 的 mergeColumnConfigs 补齐，用户已有的顺序/显隐/锁定不被动重置；
 * 外卖与店鋪推廣继续读旧 key，互不污染。
 * <p>必须在持有 useColumnConfig 的子组件首次渲染（其 useState 初始化即读 localStorage）之前完成，
 * 因此是渲染期同步执行；只在目标 key 不存在时写入，StrictMode 双渲染也不会覆盖用户后续调整。
 */
export function seedColumnPrefsIfAbsent(legacyKey: string, targetKey: string): void {
  try {
    if (localStorage.getItem(`table-config-${targetKey}`) !== null) return
    const legacy = localStorage.getItem(`table-config-${legacyKey}`)
    if (legacy) localStorage.setItem(`table-config-${targetKey}`, legacy)
  } catch {
    // localStorage 不可用（隐私模式等）时退回默认列配置，不得影响列表本身可用
  }
}
