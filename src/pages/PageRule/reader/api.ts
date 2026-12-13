/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 页面级规则说明的取数层（Phase 1：全部落本地，不发任何请求）。
 *
 * 与文档中心的差别只有一处：这里不调 `/api/doc/v3/prd/*`，而是直接读写 `data.ts` 的本地层。
 * 导出签名刻意与文档库 api.ts 保持一致，阅读器与编辑器组件因此无需改动调用点。
 *
 * Phase 2 把各函数体换成 `/api/page-rules`（page_rule_note / annotation / progress / view / asset）即可，
 * 组件层不用再动。
 */
import request, { isBackendUnavailable, SILENT_HEADER } from '@/api/request'
import * as local from './data'
import { ruleSkeleton } from './ruleBlocks'
import type { PrdAnnotation, PrdCategory, PrdDocVersion, PrdProduct, PrdSection, PrdVersionStatus } from './data'

/**
 * Phase 1 本地层就是唯一真源（没有后端可离线），因此置 true：
 * 否则 book 会把它当离线，搜索面板会提示「目前為離線內容」，与规则说明的语义不符。
 */
export const backendOnline = true

/** 版本出参：前端模型 + 并发序号（保存时回传做防覆盖） */
export interface PrdVersionPayload extends Omit<PrdDocVersion, 'sections'> {
  sections: PrdSection[]
  rowVersion?: number
  dbId?: number
}

export const VERSION_KEY = (v: { productKey: string; version: string }) => `${v.productKey}-${v.version.toLowerCase()}`

/* ────────────────── 主链路：读 / 写（走后端 page_rule_note） ────────────────── */

const BASE = '/page-rules'

/** 后端 NoteView 出参（见 PageRuleService.NoteView） */
interface NoteView {
  pageKey: string
  menuKey: string
  title: string
  summary: string
  content: PrdSection[]
  rowVersion: number
  updatedBy: string
  updatedAt: string
  canEdit: boolean
}

/**
 * 后端已有规则说明、但本地种子没有该页面时，动态补一个产品线。
 *
 * 阅读器按 version.productKey 去 book.products 里找产品，找不到会直接进空态；
 * 用户新建的页面不在演示种子里，必须补上才能正常渲染。
 */
const dynamicProducts = new Map<string, PrdProduct>()

function toVersion(view: NoteView): PrdDocVersion {
  if (!dynamicProducts.has(view.pageKey)) {
    dynamicProducts.set(view.pageKey, {
      key: view.pageKey, name: view.title || view.pageKey, enName: '', desc: '',
      accent: 'brand', category: 'rule', builtin: false,
    })
  }
  return {
    // 单页单版本：pageKey 同时是版本 id 与产品线 key
    id: view.pageKey,
    productKey: view.pageKey,
    version: 'V1.0.0',
    title: view.title,
    summary: view.summary,
    changeKind: 'feature',
    author: view.updatedBy || '系统',
    status: 'published',
    createdAt: view.updatedAt,
    publishedAt: view.updatedAt,
    sections: view.content ?? [],
    rowVersion: view.rowVersion,
    canEdit: view.canEdit,
  }
}

/**
 * 404 判定必须认「业务码」，不能只认 HTTP 状态。
 *
 * 后端 `BusinessException(404)` 经 GlobalExceptionHandler 返回的是 **HTTP 200 + Result{code:404}**，
 * request.ts 的响应拦截器把它转成「带 code 的普通 Error」（没有 response 字段）。
 * 只看 `err.response` 会漏判，于是「尚未编写」被当成请求失败往上抛，
 * 编辑页吃进 catch 分支 → 用户看到「無法載入服務端文檔或修訂」。
 * HTTP 层的 404（端点未注册 / 静态部署无后端）不在此列，交给 isBackendUnavailable 走离线兜底。
 */
function isNotFound(err: unknown): boolean {
  const e = err as { code?: number; response?: { data?: { code?: number } } }
  return e?.code === 404 || e?.response?.data?.code === 404
}

export async function listCategories(): Promise<PrdCategory[]> {
  return local.loadCategories()
}

export async function listProducts(): Promise<PrdProduct[]> {
  const seeds = local.loadProducts()
  const extra = [...dynamicProducts.values()].filter(item => !seeds.some(seed => seed.key === item.key))
  return [...seeds, ...extra]
}

export async function listVersions(productKey: string): Promise<PrdDocVersion[]> {
  return local.loadVersions(productKey)
}

/**
 * 读规则说明。
 *
 * 服务端「尚未编写」（业务码 404）与后端不可达都回落到本机种子：种子让未落库的页面
 * 也能就地预览已随代码发布的规则说明，一旦有人保存即以服务端为准。
 * 种子也没有才返回 null —— 界面据此给「立即編寫」空态。
 */
export async function getVersion(id: string): Promise<PrdDocVersion | null> {
  try {
    const view = await request.get<unknown, NoteView>(BASE, {
      params: { pageKey: id }, headers: { [SILENT_HEADER]: '1' },
    })
    return toVersion(view)
  } catch (err) {
    if (isNotFound(err) || isBackendUnavailable(err)) return local.getVersion(id)
    throw err
  }
}

/**
 * 产品线兜底：书架的 listProducts() 与本次取数是并发完成的，新落库的页面
 * 很可能赶在书架重取之后才登记进 dynamicProducts，直接 find 会拿到 undefined
 * 而让阅读器/编辑页误报「载入失败」。规则说明里产品线就是页面本身，就地合成即可。
 */
export function fallbackProduct(version: PrdDocVersion): PrdProduct {
  return {
    key: version.productKey, name: version.title || version.productKey,
    enName: '', desc: '', accent: 'brand', category: 'rule', builtin: false,
  }
}

function stamp(): string {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

/**
 * 首次编写：本机造一份骨架正文（不落库，点保存才 INSERT）。
 *
 * 同时把产品线登记进 dynamicProducts——编辑页与阅读器都按 productKey 反查产品，
 * 而书架的 listProducts() 早于本次取数完成，不补就会因找不到产品直接报错。
 */
export function newRuleNote(pageKey: string, title: string): PrdDocVersion {
  if (!dynamicProducts.has(pageKey)) {
    dynamicProducts.set(pageKey, {
      key: pageKey, name: title || pageKey, enName: '', desc: '',
      accent: 'brand', category: 'rule', builtin: false,
    })
  }
  const at = stamp()
  return {
    id: pageKey, productKey: pageKey, version: 'V1.0.0', title: title || pageKey, summary: '',
    changeKind: 'feature', author: local.currentUserName(), status: 'published',
    createdAt: at, publishedAt: at, sections: ruleSkeleton(title || pageKey),
  }
}

/** 保存正文：服务端做乐观锁（rowVersion 不一致 409）与权限裁决 */
export async function saveDraft(id: string, patch: { title: string; summary: string; sections: PrdSection[]; rowVersion?: number; operationId?: string }): Promise<PrdDocVersion> {
  try {
    const view = await request.put<unknown, NoteView>(BASE, {
      title: patch.title, summary: patch.summary, content: patch.sections,
      rowVersion: patch.rowVersion ?? null,
    }, { params: { pageKey: id }, headers: { [SILENT_HEADER]: '1' } })
    return toVersion(view)
  } catch (err) {
    if (!isBackendUnavailable(err)) throw err
    const saved = local.updateVersionDraft(id, { title: patch.title, sections: patch.sections })
    const version = local.getVersion(id)
    if (!saved || !version) throw new Error('保存失敗：找不到該頁面的規則說明', { cause: err })
    return version
  }
}

/* ────────────────── 批注（走后端 page_rule_annotation） ────────────────── */

/** 后端 AnnotationView 出参（见 PageRuleCollabService.AnnotationView） */
interface AnnotationView {
  id: number
  segments: PrdAnnotation['segments']
  quote: string
  comment: string
  author: string
  createdAt: string
  likes: string[]
  liked: boolean
  replies: { id: number; author: string; text: string; createdAt: string; isAuthor: boolean }[]
  resolved: boolean
  stateVersion: number
}

const SILENT = { [SILENT_HEADER]: '1' }

/** 主键在前端是字符串（兼做 React key 与跳转锚点），回复同理 */
function toAnnotation(view: AnnotationView, versionId: string): PrdAnnotation {
  return {
    ...view,
    id: String(view.id),
    versionId,
    replies: view.replies.map(reply => ({ ...reply, id: String(reply.id) })),
  }
}

export async function listAnnotations(versionId: string): Promise<PrdAnnotation[]> {
  try {
    const rows = await request.get<unknown, AnnotationView[]>(`${BASE}/annotations`, {
      params: { pageKey: versionId }, headers: SILENT,
    })
    return rows.map(row => toAnnotation(row, versionId))
  } catch (err) {
    // 规则说明尚未编写时后端 404：按「没有批注」处理，不报错
    if (isNotFound(err)) return []
    if (!isBackendUnavailable(err)) throw err
    return local.loadAnnotations(versionId)
  }
}

export async function createAnnotation(input: {
  versionId: string; segments: PrdAnnotation['segments']; quote: string; comment: string; author?: string
}): Promise<PrdAnnotation | null> {
  try {
    const view = await request.post<unknown, AnnotationView>(`${BASE}/annotations`, {
      segments: input.segments, quote: input.quote, comment: input.comment,
    }, { params: { pageKey: input.versionId }, headers: SILENT })
    return toAnnotation(view, input.versionId)
  } catch (err) {
    if (!isBackendUnavailable(err)) throw err
    return local.addAnnotation({
      versionId: input.versionId, segments: input.segments, quote: input.quote, comment: input.comment,
      author: input.author ?? local.currentUserName(),
    })
  }
}

export async function deleteAnnotation(id: number | string): Promise<void> {
  try {
    await request.delete(`${BASE}/annotations/${id}`, { headers: SILENT })
  } catch (err) {
    if (!isBackendUnavailable(err)) throw err
    local.removeAnnotation(String(id))
  }
}

export async function toggleAnnotationLike(id: number | string): Promise<boolean> {
  try {
    const result = await request.post<unknown, { liked: boolean }>(`${BASE}/annotations/${id}/like`, undefined, { headers: SILENT })
    return !!result?.liked
  } catch (err) {
    if (!isBackendUnavailable(err)) throw err
    local.toggleAnnotationLike(String(id), local.currentUserName())
    return true
  }
}

export async function addAnnotationReply(id: number | string, text: string): Promise<void> {
  try {
    await request.post(`${BASE}/annotations/${id}/replies`, { text }, { headers: SILENT })
  } catch (err) {
    if (!isBackendUnavailable(err)) throw err
    local.addAnnotationReply(String(id), { author: local.currentUserName(), text, isAuthor: false })
  }
}

/** 解决 / 重开：服务端带并发版本校验，冲突 409 */
export async function resolveAnnotation(id: number | string, resolved: boolean, stateVersion?: number): Promise<void> {
  try {
    await request.put(`${BASE}/annotations/${id}/resolve`, { resolved, stateVersion: stateVersion ?? 0 }, { headers: SILENT })
  } catch (err) {
    if (!isBackendUnavailable(err)) throw err
    local.resolveAnnotation(String(id), resolved)
  }
}

/* ────────────────── 图片资产（Phase 1 退化为 dataURL，不落资产服务） ────────────────── */

export interface PrdAsset {
  id: number; url?: string; mime?: string; sizeBytes?: number
  width?: number | null; height?: number | null; source?: number
}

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

/** 上传原始字节体（浏览器自动带 Content-Length），成功后正文只存 `asset:{id}` 引用 */
export async function uploadImage(blob: Blob, fileName: string, source: 1 | 2 | 3): Promise<PrdAsset> {
  return request.post<unknown, PrdAsset>(`${BASE}/assets`, blob, {
    params: { fileName, source },
    headers: { 'Content-Type': blob.type || 'image/png', [SILENT_HEADER]: '1' },
    timeout: 120000,
  })
}

/**
 * 图片落地：成功返回 `asset:{id}` 引用；后端不可达时才退回 dataURL。
 * 业务错误（超尺寸、非图片）直接抛出——静默降级成 dataURL 会把正文撑爆，
 * 而用户看到的是「保存成功」，问题会被埋到下一次打开才爆。
 */
export async function persistImage(blob: Blob, fileName?: string, source?: number): Promise<string> {
  try {
    const asset = await uploadImage(blob, fileName ?? 'image.png', (source ?? 2) as 1 | 2 | 3)
    return assetRef(asset.id)
  } catch (err) {
    if (isBackendUnavailable(err)) return blobToDataUrl(blob)
    throw err
  }
}

/**
 * 签名 URL 通道刻意不提供：免 JWT 的图片通道需要在 SecurityConfig 白名单再开一个口子，
 * 而 PrdImage 拿不到签名 URL 时会自动退回「带 JWT 拉 blob → objectURL」，功能完整且不扩大攻击面。
 */
export async function grantAssetUrl(_id?: number): Promise<string> {
  throw new Error('規則說明不提供免 JWT 圖片通道')
}

export async function fetchAssetBlob(id: number): Promise<Blob> {
  return request.get<unknown, Blob>(`${BASE}/assets/${id}/raw`, { responseType: 'blob' })
}

/* ────────────────── 阅读态 ────────────────── */

export interface PrdProgressItem { versionId: string; pageIndex: number; totalPages?: number | null; percent?: number; updatedAt?: string }

export async function listProgress(limit = 6): Promise<PrdProgressItem[]> {
  return local.loadProgressList(limit).map(item => ({ versionId: item.versionId, pageIndex: item.section, updatedAt: item.at }))
}

export async function saveProgress(versionId: string, pageIndex: number, totalPages?: number, anchorJson?: string, contentRevision?: string): Promise<void> {
  try {
    await request.put(`${BASE}/progress`, {
      pageIndex, totalPages: totalPages ?? null, anchorJson: anchorJson ?? null, contentRevision: contentRevision ?? null,
    }, { params: { pageKey: versionId }, headers: SILENT })
  } catch (err) {
    if (!isBackendUnavailable(err)) throw err
    local.saveProgress(versionId, pageIndex)
  }
}

export type PrdViewMode = 'single' | 'spread'

export async function getViewMode(): Promise<PrdViewMode> {
  return local.loadViewMode()
}

export async function setViewMode(mode: PrdViewMode): Promise<void> {
  local.saveViewMode(mode)
}

/* ────────────────── 收藏与书签（规则说明裁剪掉，签名保留以免调用点编译失败） ────────────────── */

export async function listFavorites(): Promise<never[]> { return [] }
export async function toggleFavorite(_productKey?: string): Promise<void> { /* 裁剪：规则说明无收藏概念 */ }
export async function listBookmarks(_versionKey?: string): Promise<never[]> { return [] }
export async function addBookmark(_versionKey?: string, _anchorJson?: string, _label?: string): Promise<number> { return 0 }
export async function deleteBookmark(_id?: number): Promise<void> { /* 裁剪 */ }

/* ────────────────── 浏览记录（本地流水，5 分钟窗口去重） ────────────────── */

export interface PrdViewRecord { name: string; empId: string; viewedAt: string }
export interface PrdViewPage { total: number; records: PrdViewRecord[] }

const VIEW_LOG_KEY = (versionKey: string) => `page-rule/views:${versionKey}`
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

/** 本地兜底：5 分钟窗口去重后追加一条，返回本地累计 */
function bumpLocalView(versionKey: string, actor: { name: string; empId?: string }): number {
  const rows = readLocalViewLog(versionKey)
  const head = rows[0]
  const within = !!head && head.name === actor.name
    && Date.now() - new Date(head.viewedAt.replace(' ', 'T')).getTime() < VIEW_DEDUP_MS
  if (within) return rows.length
  const next = [{ name: actor.name, empId: actor.empId ?? '', viewedAt: localViewStamp() }, ...rows].slice(0, VIEW_LOG_CAP)
  try { localStorage.setItem(VIEW_LOG_KEY(versionKey), JSON.stringify(next)) } catch { /* 配额满即放弃本地记录 */ }
  return next.length
}

/**
 * 记录一次浏览并回传累计次数。
 *
 * 权限 / 业务错误不抛也不翻转在线状态（浏览计数是体验型副作用），
 * 只有后端真正不可达时才落本地流水。
 */
export async function recordVersionView(versionKey: string, actor: { name: string; empId?: string }): Promise<number | null> {
  try {
    const result = await request.post<unknown, { viewCount: number }>(`${BASE}/view`, undefined, {
      params: { pageKey: versionKey }, headers: SILENT,
    })
    return typeof result?.viewCount === 'number' ? result.viewCount : null
  } catch (err) {
    if (isBackendUnavailable(err)) return bumpLocalView(versionKey, actor)
    return null
  }
}

export async function fetchVersionViews(versionKey: string, page: number, pageSize: number): Promise<PrdViewPage> {
  try {
    const result = await request.get<unknown, PrdViewPage>(`${BASE}/views`, {
      params: { pageKey: versionKey, page, pageSize }, headers: SILENT,
    })
    return { total: result?.total ?? 0, records: result?.records ?? [] }
  } catch (err) {
    if (!isBackendUnavailable(err)) throw err
    const rows = readLocalViewLog(versionKey)
    const start = (Math.max(1, page) - 1) * pageSize
    return { total: rows.length, records: rows.slice(start, start + pageSize) }
  }
}

/* ────────────────── 版本演进（规则说明裁剪掉，签名保留） ────────────────── */

export async function createVersion(_input?: unknown): Promise<PrdDocVersion | null> {
  throw new Error('規則說明為單頁單版本，不支持新建版本')
}

export async function setVersionStatus(_id: string, _status: PrdVersionStatus): Promise<void> { /* 裁剪 */ }

export async function deleteVersion(_id?: string): Promise<boolean> {
  throw new Error('規則說明不支持刪除版本')
}
