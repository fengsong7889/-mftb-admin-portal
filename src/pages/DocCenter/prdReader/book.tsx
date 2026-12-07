/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 需求文档库的取数容器（第二阶段）。
 *
 * 设计要点：模块级缓存 + `useSyncExternalStore` 订阅，把「后端异步」收敛在这里，
 * 页面里的同步读（`loadProducts()` / `getVersion(id)` 之类）保持不变——
 * data.ts 的同名读函数会优先取本缓存，缓存为空时才回落 localStorage。
 * 后端不可用时 `offline` 置真，界面继续用本地层全链路可操作，不弹错误也不空屏。
 */
import { useSyncExternalStore } from 'react'
import * as api from './api'
import {
  loadCategories, loadProducts,
  prdCache, setPrdCache,
  type PrdBookCache, type PrdCategory, type PrdDocVersion, type PrdProduct,
} from './data'

let seq = 0
let ready = false
let offline = false
let inflight: Promise<void> | null = null
const listeners = new Set<() => void>()

function blank(): PrdBookCache {
  return prdCache() ?? {
    products: null, categories: null, versions: {}, details: {},
    progress: null, progressItems: null, viewMode: null,
  }
}

function bump() {
  seq += 1
  listeners.forEach(listener => listener())
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/**
 * 拉取书架级数据（产品线 + 分类 + 各产品线版本元数据 + 阅读态）。
 *
 * 版本列表按产品线并发取：书架每张卡片都要显示版本数与最新版的更新时间，
 * 少一次往返就少一次「卡片先出来后补数字」的跳动。force 用于写操作之后的重取。
 */
export function hydratePrdBook(force = false): Promise<void> {
  if (!force && inflight) return inflight
  const cache = blank()
  const task = (async () => {
    try {
      const [products, categories, progress, viewMode] = await Promise.all([
        api.listProducts(), api.listCategories(), api.listProgress(8), api.getViewMode(),
      ])
      cache.products = products
      cache.categories = categories
      cache.progress = Object.fromEntries(progress.map(p => [p.versionId, p.pageIndex]))
      cache.progressItems = progress.map(p => ({ versionId: p.versionId, section: p.pageIndex, at: p.updatedAt ?? '' }))
      cache.viewMode = viewMode
      const grouped = await Promise.all(products.map(p => api.listVersions(p.key)))
      // 整体替换而不是就地写入：页面拿 book.versions 做 useMemo 依赖，
      // 就地改字段会让数组身份不变，重取后卡片数字不刷新
      const versions: Record<string, PrdDocVersion[]> = {}
      products.forEach((p, index) => { versions[p.key] = grouped[index] })
      cache.versions = versions
      offline = !api.backendOnline
      ready = true
    } catch {
      // 列表整体失败（如权限被收回）：保留本地层，不让书架白屏
      cache.products = null
      offline = true
      ready = true
    }
    setPrdCache(cache)
    inflight = null
    bump()
  })()
  inflight = task
  return task
}

/** 取单个版本详情（正文）：阅读页与编辑页进入时调用，结果进缓存供同步读复用。 */
export async function ensurePrdVersion(id: string, force = false): Promise<PrdDocVersion | null> {
  const cache = blank()
  if (!force && cache.details[id]) return cache.details[id]
  const version = await api.getVersion(id)
  if (version) cache.details[id] = version
  setPrdCache(cache)
  bump()
  return version
}

/** 写操作后把某个版本的旧缓存丢掉，下一次读会重新拉取（避免拿到保存前的 sections）。 */
export function invalidatePrdVersion(id: string): void {
  const cache = blank()
  delete cache.details[id]
  for (const key of Object.keys(cache.versions)) delete cache.versions[key]
  setPrdCache(cache)
}

/** 写成功后直接接纳服务端回执；不能紧接着用失败降级的读取覆盖并发令牌。 */
export function acceptPrdVersion(version: PrdDocVersion): void {
  const cache = blank()
  cache.details = { ...cache.details, [version.id]: version }
  const rows = cache.versions[version.productKey]
  if (rows) cache.versions = { ...cache.versions, [version.productKey]: rows.map(row => row.id === version.id ? version : row) }
  setPrdCache(cache)
  bump()
}

/** 写完成 → 重取书架数据并通知订阅者。 */
export async function afterPrdMutation(mutate: () => Promise<unknown>): Promise<unknown> {
  const result = await mutate()
  await hydratePrdBook(true)
  return result
}

/**
 * 订阅取数状态并直接交出集合。
 *
 * 为什么返回数据而不是只返一个 seq 让页面自己调 loadProducts()：
 * 把 `book.seq` 放进 useMemo 依赖是假依赖（规则看不到 memo 体读了缓存），
 * 一放就是五条 react-hooks 告警；而集合本身就是真依赖——每次 hydrate 都整体替换新数组，
 * 页面依赖它能拿到准确的重算时机。
 */
export function usePrdBook() {
  useSyncExternalStore(subscribe, () => seq, () => seq)
  const cache = prdCache()
  return {
    ready, offline, hydrate: hydratePrdBook,
    products: cache?.products ?? loadProducts(),
    categories: cache?.categories ?? loadCategories(),
    /** 按产品线的版本元数据（未取过的产品线为空数组，不回落本地避免离线/在线两套结果混在一起） */
    versions: cache?.versions ?? {},
    detailCount: Object.keys(cache?.details ?? {}).length,
  } satisfies {
    ready: boolean; offline: boolean; hydrate: (force?: boolean) => Promise<void>
    products: PrdProduct[]; categories: PrdCategory[]
    versions: Record<string, PrdDocVersion[]>; detailCount: number
  }
}

/** 版本详情订阅：详情页用它在取数完成后重绘。 */
export function usePrdVersion(id: string | null) {
  useSyncExternalStore(subscribe, () => seq, () => seq)
  const cached = id ? prdCache()?.details[id] : undefined
  return { version: cached ?? null, loading: !!id && !cached }
}

/** 首帧兜底：模块内任何页面都可能在 provider 之前读到未就绪状态，这里统一发起一次。 */
export function ensurePrdBookBootstrapped(): void {
  if (!ready && !inflight) void hydratePrdBook()
}
