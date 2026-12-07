/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 需求文档库后端接口层（第二阶段）。
 *
 * 口径与 `@/api/docPrdLibrary` 的既有做法一致：
 * - 「后端不可用」（网络断 / 404 / 5xx）→ 降级到本地种子 + localStorage 覆盖层（`data.ts`），
 *   静态部署与未启后端的场景下界面仍全链路可操作；
 * - 业务错误（4xx 带响应体，如 409 版本冲突、400 正文越界）**不降级**，原样抛出由页面提示——
 *   把「版本号已被占用」悄悄写进 localStorage 会让用户以为保存成功了。
 *
 * 图片走 assetId 引用而不是 dataURL：`figureImage` / 图片块的 `text` 形如 `asset:12`，
 * 渲染由 PrdImage 解析（签名 URL 优先，失败退回 blob→objectURL）。
 */
import request, { isBackendUnavailable, resolveApiBaseUrl, SILENT_HEADER } from '@/api/request'
import * as local from './data'
import type { PrdAnnotation, PrdCategory, PrdDocVersion, PrdProduct, PrdSection, PrdVersionStatus } from './data'

const BASE = '/doc/v3/prd'
const VERSION_KEY = (v: { productKey: string; version: string }) => `${v.productKey}-${v.version.toLowerCase()}`

/** 后端可达性由真实调用推断，不额外发探测请求（避免多一次首屏往返）。 */
export let backendOnline = true
function markOnline(online: boolean) {
  backendOnline = online
}
function unavailable(err: unknown) {
  const down = isBackendUnavailable(err)
  // 5xx = 后端可达、只是瞬时错误：本次按不可用降级，但不翻转全局在线标记。
  // 否则一次抖动（重启窗口 / 连接池陈旧连接）会把整个会话「粘住」判离线，后续读全部回落本地种子，
  // 表现为偶发「文档版本不存在」或「版本已被删除」。仅无响应(断线/超时)与 404(静态部署无路由)才判离线。
  const status = (err as { response?: { status?: number } })?.response?.status
  if (status !== undefined && status >= 500) return down
  markOnline(!down)
  return down
}

/** 版本出参：前端模型 + 并发序号（草稿保存回传做防覆盖）。 */
export interface PrdVersionPayload extends Omit<PrdDocVersion, 'sections'> {
  sections: PrdSection[]
  rowVersion?: number
  dbId?: number
}

/* ────────────────── 分類頁簽字典 ────────────────── */

/** 后端用 code 作稳定键，前端字典类型沿用 key；这里统一转形，避免页面里到处写 c.code ?? c.key */
interface WireCategory { code: string; name: string; sortOrder?: number; builtin?: boolean; productCount?: number }
const toCategory = (c: WireCategory): PrdCategory => ({ key: c.code, name: c.name })

export async function listCategories(): Promise<PrdCategory[]> {
  try {
    const rows = await request.get<unknown, WireCategory[]>(`${BASE}/categories`)
    markOnline(true)
    return rows.map(toCategory)
  } catch (err) {
    if (unavailable(err)) return local.loadCategories()
    throw err
  }
}

export async function createCategory(name: string): Promise<PrdCategory | null> {
  try {
    return toCategory(await request.post<unknown, WireCategory>(`${BASE}/categories`, { name }))
  } catch (err) {
    if (unavailable(err)) return local.addCategory(name)
    throw err
  }
}

export async function updateCategory(code: string, name: string): Promise<boolean> {
  try {
    await request.put(`${BASE}/categories/${encodeURIComponent(code)}`, { name })
    return true
  } catch (err) {
    if (unavailable(err)) return local.updateCategory(code, name)
    throw err
  }
}

/** 删除分类：后端在仍有产品线归属时返回 409，message 即提示文案，交给调用方展示。 */
export async function deleteCategory(code: string): Promise<boolean> {
  try {
    await request.delete(`${BASE}/categories/${encodeURIComponent(code)}`)
    return true
  } catch (err) {
    if (unavailable(err)) return local.deleteCategory(code)
    throw err
  }
}

/* ────────────────── 產品線 ────────────────── */

interface ProductWire {
  code: string; name: string; enName?: string; desc?: string; accent?: string;
  customColor?: string | null; category?: string; builtin?: boolean;
  versionCount?: number; latestVersion?: string | null; updatedAt?: string;
}

const toProduct = (p: ProductWire): PrdProduct => ({
  key: p.code, name: p.name, enName: p.enName ?? '', desc: p.desc ?? '',
  accent: (p.accent ?? 'brand') as PrdProduct['accent'], customColor: p.customColor ?? undefined,
  category: p.category ?? 'other', builtin: p.builtin,
})

export async function listProducts(includeRemoved = false): Promise<PrdProduct[]> {
  try {
    const rows = await request.get<unknown, ProductWire[]>(`${BASE}/products`, { params: { includeRemoved } })
    markOnline(true)
    return rows.map(toProduct)
  } catch (err) {
    if (unavailable(err)) return local.loadProducts()
    throw err
  }
}

export async function createProduct(input: { name: string; desc: string; category?: string; colorHex?: string }): Promise<PrdProduct | null> {
  try {
    return toProduct(await request.post<unknown, ProductWire>(`${BASE}/products`, input))
  } catch (err) {
    if (unavailable(err)) return local.addProduct(input)
    throw err
  }
}

export async function updateProduct(code: string, patch: { name?: string; desc?: string; category?: string; colorHex?: string }): Promise<PrdProduct | null> {
  try {
    return toProduct(await request.put<unknown, ProductWire>(`${BASE}/products/${encodeURIComponent(code)}`, patch))
  } catch (err) {
    if (unavailable(err)) return local.updateProduct(code, patch)
    throw err
  }
}

export async function deleteProduct(code: string): Promise<boolean> {
  try {
    await request.delete(`${BASE}/products/${encodeURIComponent(code)}`)
    return true
  } catch (err) {
    if (unavailable(err)) return local.deleteProduct(code)
    throw err
  }
}

export async function restoreProduct(code: string): Promise<boolean> {
  try {
    await request.post(`${BASE}/products/${encodeURIComponent(code)}/restore`)
    return true
  } catch (err) {
    if (unavailable(err)) return local.restoreProduct(code)
    throw err
  }
}

/* ────────────────── 版本 ────────────────── */

/** 列表项不带 sections：书架/版本线只需要元数据，正文按需单独取。 */
export async function listVersions(productKey: string): Promise<PrdDocVersion[]> {
  try {
    const rows = await request.get<unknown, PrdVersionPayload[]>(`${BASE}/versions`, { params: { product: productKey } })
    markOnline(true)
    return rows.map(v => ({ ...v, sections: v.sections ?? [] }))
  } catch (err) {
    if (unavailable(err)) return local.loadVersions(productKey)
    throw err
  }
}

export async function getVersion(id: string): Promise<PrdDocVersion | null> {
  const fetchOnce = () => request.get<unknown, PrdVersionPayload>(`${BASE}/versions/${encodeURIComponent(id)}`)
  try {
    const version = await fetchOnce()
    markOnline(true)
    return version
  } catch (err) {
    // 5xx/无响应可能是重启或连接池瞬时抖动：退避重试一次再判定，避免把可读版本误报成「不存在」。
    const status = (err as { response?: { status?: number } })?.response?.status
    if (status === undefined || status >= 500) {
      await new Promise(resolve => setTimeout(resolve, 350))
      try {
        const retry = await fetchOnce()
        markOnline(true)
        return retry
      } catch (retryErr) {
        if (unavailable(retryErr)) return local.getVersion(id)
        throw retryErr
      }
    }
    if (unavailable(err)) return local.getVersion(id)
    throw err
  }
}

export async function createVersion(input: {
  productKey: string; version: string; title: string; summary: string
  changeKind: PrdDocVersion['changeKind']; author?: string; baseId?: string; sections?: PrdSection[]
}): Promise<PrdDocVersion | null> {
  try {
    return await request.post<unknown, PrdVersionPayload>(`${BASE}/versions`, {
      productKey: input.productKey, version: input.version, title: input.title,
      summary: input.summary, changeKind: input.changeKind, baseId: input.baseId, sections: input.sections,
    })
  } catch (err) {
    if (unavailable(err)) return local.createVersion({ ...input, author: input.author ?? local.currentUserName() })
    throw err
  }
}

/** 草稿保存：rowVersion 不一致时后端 409，错误信息由页面直接提示（不降级，避免假装保存成功）。 */
export async function saveDraft(id: string, patch: { title: string; sections: PrdSection[]; rowVersion?: number }): Promise<PrdDocVersion | null> {
  try {
    return await request.put<unknown, PrdVersionPayload>(`${BASE}/versions/${encodeURIComponent(id)}/draft`, patch)
  } catch (err) {
    if (unavailable(err)) return local.updateVersionDraft(id, patch) ? getVersionLocal(id) : null
    throw err
  }
}

export async function setVersionStatus(id: string, status: PrdVersionStatus): Promise<void> {
  try {
    await request.post(`${BASE}/versions/${encodeURIComponent(id)}/status`, { status })
  } catch (err) {
    if (unavailable(err)) { local.setVersionStatus(id, status); return }
    throw err
  }
}

export async function deleteVersion(id: string): Promise<boolean> {
  try {
    await request.delete(`${BASE}/versions/${encodeURIComponent(id)}`)
    return true
  } catch (err) {
    if (unavailable(err)) return local.deleteVersion(id)
    throw err
  }
}

const getVersionLocal = (id: string): PrdDocVersion | null => local.getVersion(id)

/* ────────────────── 批注 ────────────────── */

/** 后端批注主键是 BIGINT，前端模型用字符串 id（兼做 React key 与跳转锚点），这里统一转形 */
interface WireAnnotation extends Omit<PrdAnnotation, 'id' | 'replies'> { id: number; replies: (PrdAnnotation['replies'][number] & { id: number | string })[] }
const toAnnotation = (a: WireAnnotation): PrdAnnotation => ({
  ...a,
  id: String(a.id),
  replies: (a.replies ?? []).map(r => ({ ...r, id: String(r.id) })),
})

export async function listAnnotations(versionId: string): Promise<PrdAnnotation[]> {
  try {
    const rows = await request.get<unknown, WireAnnotation[]>(`${BASE}/versions/${encodeURIComponent(versionId)}/annotations`)
    return rows.map(toAnnotation)
  } catch (err) {
    if (unavailable(err)) return local.loadAnnotations(versionId)
    throw err
  }
}

export async function createAnnotation(input: {
  versionId: string; segments: PrdAnnotation['segments']; quote: string; comment: string; author?: string
}): Promise<PrdAnnotation | null> {
  try {
    const created = await request.post<unknown, WireAnnotation>(
      `${BASE}/versions/${encodeURIComponent(input.versionId)}/annotations`,
      { segments: input.segments, quote: input.quote, comment: input.comment })
    return toAnnotation(created)
  } catch (err) {
    if (unavailable(err)) return local.addAnnotation({
      versionId: input.versionId, segments: input.segments, quote: input.quote,
      comment: input.comment, author: input.author ?? local.currentUserName(),
    })
    throw err
  }
}

export async function deleteAnnotation(id: number | string): Promise<void> {
  try {
    await request.delete(`${BASE}/annotations/${id}`)
  } catch (err) {
    if (unavailable(err)) { local.removeAnnotation(String(id)); return }
    throw err
  }
}

export async function toggleAnnotationLike(id: number | string): Promise<boolean> {
  try {
    const result = await request.post<unknown, { liked: boolean }>(`${BASE}/annotations/${id}/like`)
    return !!result?.liked
  } catch (err) {
    if (unavailable(err)) { local.toggleAnnotationLike(String(id), local.currentUserName()); return false }
    throw err
  }
}

export async function addAnnotationReply(id: number | string, text: string): Promise<void> {
  try {
    await request.post(`${BASE}/annotations/${id}/replies`, { text })
  } catch (err) {
    if (unavailable(err)) { local.addAnnotationReply(String(id), { author: local.currentUserName(), text, isAuthor: false }); return }
    throw err
  }
}

/* ────────────────── 图片资产 ────────────────── */

export interface PrdAsset {
  id: number; url?: string; mime?: string; sizeBytes?: number
  width?: number | null; height?: number | null; source?: number
}

/** 原始字节体上传：与文档库资产同一口径（浏览器自动带 Content-Length）。 */
export async function uploadImage(blob: Blob, fileName: string, source: 1 | 2 | 3): Promise<PrdAsset> {
  const response = await request.post<unknown, PrdAsset>(`${BASE}/assets`, blob, {
    params: { fileName, source },
    headers: { 'Content-Type': blob.type || 'image/png' },
    timeout: 120000,
  })
  markOnline(true)
  return response
}

/** 图片引用串：入库与渲染都用它，`asset:{id}` 由 PrdImage 解析成可访问地址。 */
export const assetRef = (id: number | string) => `asset:${id}`
export function assetIdOf(ref: string | undefined | null): number | null {
  if (!ref) return null
  const matched = /^asset:(\d+)$/.exec(ref)
  return matched ? Number(matched[1]) : null
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error('圖片讀取失敗'))
    reader.readAsDataURL(blob)
  })
}

/**
 * 图片落地：上传成功返回 `asset:{id}` 引用，后端不可用（断线/静态部署）时才退回 dataURL。
 * 业务错误（如超尺寸、非图片）直接抛出——那种情况静默降级成 dataURL 会把正文撑爆，
 * 而用户看到的是「保存成功」，问题会被埋到下一次打开文档才爆。
 */
export async function persistImage(blob: Blob, fileName: string, source: 1 | 2 | 3): Promise<string> {
  try {
    const asset = await uploadImage(blob, fileName, source)
    return assetRef(asset.id)
  } catch (err) {
    if (isBackendUnavailable(err)) {
      markOnline(false)
      return blobToDataUrl(blob)
    }
    throw err
  }
}

export async function grantAssetUrl(id: number): Promise<string> {
  const result = await request.get<unknown, { url: string; ttl: number }>(`${BASE}/assets/${id}/grant`)
  // 后端返的是“相对 API 根”的路径（/doc/v3/...），resolveApiBaseUrl() 已以 /api 结尾；
  // 不能剔掉 /api 否则图片请求落到前端静态服务 404（生产不同源时同样错）
  return `${resolveApiBaseUrl()}${result.url}`
}

export async function fetchAssetBlob(id: number): Promise<Blob> {
  return request.get<unknown, Blob>(`${BASE}/assets/${id}/raw`, { responseType: 'blob' })
}

/* ────────────────── 阅读态 ────────────────── */

export interface PrdProgressItem { versionId: string; pageIndex: number; totalPages?: number | null; percent?: number; updatedAt?: string }

export async function listProgress(limit = 6): Promise<PrdProgressItem[]> {
  try {
    const rows = await request.get<unknown, PrdProgressItem[]>(`${BASE}/reading/progress`, { params: { limit } })
    markOnline(true)
    return rows
  } catch (err) {
    if (unavailable(err)) return local.loadProgressList(limit).map(p => ({ versionId: p.versionId, pageIndex: p.section }))
    throw err
  }
}

export async function saveProgress(versionId: string, pageIndex: number, totalPages?: number, anchorJson?: string, contentRevision?: string): Promise<void> {
  try {
    await request.put(`${BASE}/versions/${encodeURIComponent(versionId)}/progress`, { pageIndex, totalPages, anchorJson, contentRevision })
  } catch (err) {
    // 进度是纯体验数据，后端异常时静默落本地即可，不打断阅读
    if (unavailable(err)) { local.saveProgress(versionId, pageIndex); return }
    throw err
  }
}

export type PrdViewMode = 'single' | 'spread'

export async function getViewMode(): Promise<PrdViewMode> {
  try {
    const result = await request.get<unknown, { viewMode: PrdViewMode }>(`${BASE}/prefs`)
    return result?.viewMode === 'spread' ? 'spread' : 'single'
  } catch (err) {
    if (unavailable(err)) return local.loadViewMode()
    return 'single'
  }
}

export async function setViewMode(mode: PrdViewMode): Promise<void> {
  local.saveViewMode(mode)
  try {
    await request.put(`${BASE}/prefs`, { viewMode: mode })
  } catch (err) {
    if (unavailable(err)) return
    throw err
  }
}

export { VERSION_KEY }

/* ────────────────── 收藏与书签 ────────────────── */

export interface PrdFavorite { productKey: string; productName: string; latestVersionKey: string }
export interface PrdBookmark { id: number; anchorJson: string; label: string; createdAt: string }

export async function listFavorites(): Promise<PrdFavorite[]> {
  try {
    return await request.get<unknown, PrdFavorite[]>(`${BASE}/favorites`)
  } catch (err) {
    if (unavailable(err)) return []
    throw err
  }
}

export async function toggleFavorite(productKey: string): Promise<void> {
  await request.post(`${BASE}/favorites/toggle`, { productKey })
}

export async function listBookmarks(versionKey: string): Promise<PrdBookmark[]> {
  try {
    return await request.get<unknown, PrdBookmark[]>(`${BASE}/versions/${encodeURIComponent(versionKey)}/bookmarks`)
  } catch (err) {
    if (unavailable(err)) return []
    throw err
  }
}

export async function addBookmark(versionKey: string, anchorJson: string, label: string): Promise<number> {
  const result = await request.post<unknown, { id: number }>(`${BASE}/versions/${encodeURIComponent(versionKey)}/bookmarks`, { anchorJson, label })
  return result.id
}

export async function deleteBookmark(id: number): Promise<void> {
  await request.delete(`${BASE}/bookmarks/${id}`)
}

/** 解决/重开批注：显式 PUT 状态，携带并发版本防旧请求覆盖。 */
export async function resolveAnnotation(id: number | string, resolved: boolean, stateVersion: number): Promise<void> {
  await request.put(`${BASE}/annotations/${id}/resolve`, { resolved, stateVersion })
}

/* ────────────────── 瀏覽記錄 ────────────────── */

export interface PrdViewRecord { name: string; empId: string; viewedAt: string }
export interface PrdViewPage { total: number; records: PrdViewRecord[] }

/**
 * 浏览计数是体验型副作用，刻意不走共享的 {@code unavailable()}：后者会翻转全局 backendOnline，
 * 而灰度期前端（Pages）先于后端镜像上线时，旧后端对 /view 返回 404 会把整个会话误判成离线，
 * 连带批注/正文都退回本地降级。这里只用 isBackendUnavailable 判「是否真的不可达」并本地兜底，
 * 权限/业务错误（403/400）不兜底也不翻转，交调用方静默处理。
 *
 * <p>离线兜底为「本浏览器自身访问流水」（localStorage），与全模块「静态部署仍可操作」的降级口径一致；
 * 跨员工真实浏览明细只有接后端后才存在，静态演示下自然只剩自己，这是诚实而非缺陷。</p>
 */
const VIEW_LOG_KEY = (versionKey: string) => `prd-views:${versionKey}`
const VIEW_DEDUP_MS = 5 * 60 * 1000
const VIEW_LOG_CAP = 500

function readLocalViewLog(versionKey: string): PrdViewRecord[] {
  try {
    const rows = JSON.parse(localStorage.getItem(VIEW_LOG_KEY(versionKey)) || '[]')
    return Array.isArray(rows) ? rows as PrdViewRecord[] : []
  } catch { return [] }
}

function localViewStamp(): string {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}

/** 本地 5 分钟窗口去重后追加一条，返回本地累计（仅离线兜底用）。 */
function bumpLocalView(versionKey: string, actor: { name: string; empId?: string }): number {
  const rows = readLocalViewLog(versionKey)
  const head = rows[0]
  const within = !!head && head.name === actor.name &&
    Date.now() - new Date(head.viewedAt.replace(' ', 'T')).getTime() < VIEW_DEDUP_MS
  if (!within) {
    const next = [{ name: actor.name, empId: actor.empId ?? '', viewedAt: localViewStamp() }, ...rows].slice(0, VIEW_LOG_CAP)
    try { localStorage.setItem(VIEW_LOG_KEY(versionKey), JSON.stringify(next)) } catch { /* 配额满即放弃本地兜底 */ }
    return next.length
  }
  return rows.length
}

/** 记录一次浏览并回传累计次数；后端返回 null 表示权限/业务错误，交页面静默处理。 */
export async function recordVersionView(versionKey: string, actor: { name: string; empId?: string }): Promise<number | null> {
  try {
    const result = await request.post<unknown, { viewCount: number }>(
      `${BASE}/versions/${encodeURIComponent(versionKey)}/view`, undefined, { headers: { [SILENT_HEADER]: '1' } })
    return typeof result?.viewCount === 'number' ? result.viewCount : null
  } catch (err) {
    if (isBackendUnavailable(err)) return bumpLocalView(versionKey, actor)
    return null
  }
}

/** 分页取浏览明细：在线走后端（服务端倒序），断线/静态退化为本地流水切片。 */
export async function fetchVersionViews(versionKey: string, page: number, pageSize: number): Promise<PrdViewPage> {
  try {
    const result = await request.get<unknown, PrdViewPage>(
      `${BASE}/versions/${encodeURIComponent(versionKey)}/views`,
      { params: { page, pageSize }, headers: { [SILENT_HEADER]: '1' } })
    return { total: result?.total ?? 0, records: result?.records ?? [] }
  } catch (err) {
    if (!isBackendUnavailable(err)) throw err
    const rows = readLocalViewLog(versionKey)
    const start = (Math.max(1, page) - 1) * pageSize
    return { total: rows.length, records: rows.slice(start, start + pageSize) }
  }
}
