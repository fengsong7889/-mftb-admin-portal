/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 需求文档 · 阅读版数据层（本地种子 + localStorage 覆盖层）。
 *
 * 定位（第二阶段后）：本文件是**离线降级层**——后端 `/api/doc/v3/prd/*` 可达时由
 * `api.ts` + `store.ts` 供真实数据，不可达（未启动后端 / 静态部署）时按同一套口径回落到这里，
 * 保证界面全链路仍可操作。旧广告 PRD 库（docPrdLibrary + doc_ad_prd 表）已于 2026-11 整体下线。
 */
import dayjs from 'dayjs'
import type { PrdInlineFormat, PrdListKind, PrdListLine } from './inlineFormat'
import { RULE_SEED_PRODUCTS, RULE_SEED_VERSIONS } from './ruleSeed'

/* ── 契约 ── */

export type PrdVersionStatus = 'draft' | 'published' | 'archived'

/** 变更类型：创建新版本时由作者标记，系统据此建议下一版本号 */
export type PrdChangeKind = 'arch' | 'ui' | 'feature' | 'rule' | 'patch' | 'bugfix'

export type PrdBlockType = 'h3' | 'p' | 'li' | 'quote' | 'table' | 'image' | 'math'

/** 正文块：文本块（h3/p/li/quote）支持划线批注；table 只读展示；image 为快照附图（只读）；
 *  math 为数学公式块（text 存 LaTeX 源码，KaTeX 渲染，v1 不开放划线） */
export interface PrdBlock {
  id: string
  type: PrdBlockType
  text: string
  /** 兼容旧 h3 类型；未设置时仍为三级标题，已发布快照不做批量回写。 */
  headingLevel?: 1 | 2 | 3 | 4 | 5 | 6
  /** 图片替代文字与图注独立；缺省回退 caption，不包含资产地址。 */
  alt?: string
  rows?: string[][]
  /** math 块：块级居中独行公式（display mode）；缺省 true；false 预留行内语义，v1 不启用 */
  mathDisplay?: boolean
  /** image 块：展示宽度百分比（相对右页正文宽），缺省 100；编辑页可调 */
  width?: number
  /** image 块：图注（来源系统·菜单 / 说明），阅读器渲染于图下方 */
  caption?: string
  /** 文本块行内格式（加粗/下划线/语义色/字号）：字符区间旁路存储，text 保持纯文本，
   *  划线批注偏移与版本 diff 不受影响；阅读页按区间还原样式 */
  formats?: PrdInlineFormat[]
  /** 文本块列表行（有序编号/无序圆点）：行区间旁路存储，阅读页还原编号前缀 */
  lists?: PrdListLine[]
  /** li 块级标记：有序编号（ol）/ 无序圆点（ul），新增列表块时选定并持久化；
   *  缺省 ul 兼容存量。与行内 lists 互斥：li 块只认块级标记，避免双重前缀 */
  listKind?: PrdListKind
}

export type PrdFigureKind =
  | 'cover' | 'chart' | 'flow' | 'phone' | 'formula'
  | 'form' | 'billing' | 'coldstart' | 'dashboard' | 'checklist'

/** 章节关联原型图类型（编辑抽屉 Select 用） */
export const FIGURE_KIND_META: Record<PrdFigureKind, string> = {
  cover: '產品封面', chart: '數據圖表', flow: '業務流程', phone: '手機原型', formula: '公式算法',
  form: '表單原型', billing: '計費流程', coldstart: '冷啟動', dashboard: '數據看板', checklist: '驗收清單',
}

/** 一节 = 阅读器一个双页跨页：左页图（figureImage 快照/上传，legacy figure 内置插图），右页文（blocks） */
export interface PrdSection {
  id: string
  title: string
  /** @deprecated 内置插图类型：仅存量种子章节保留渲染，新章节不再使用（配图统一走快照/上传） */
  figure?: PrdFigureKind
  /** 章节配图（左页大图）：页面快照 / 本地上传粘贴的 PNG dataURL；优先级高于 legacy figure */
  figureImage?: string
  /** 章节配图的替代文字；未设置时回退 caption。 */
  figureAlt?: string
  caption: string
  blocks: PrdBlock[]
}

export interface PrdDocVersion {
  id: string
  productKey: string
  /** 三段式语义化版本号，如 V2.1.0 */
  version: string
  title: string
  summary: string
  changeKind: PrdChangeKind
  author: string
  status: PrdVersionStatus
  createdAt: string
  publishedAt?: string
  sections: PrdSection[]
  /** 后端并发版本号：草稿保存原样回传，不一致 409（本地层无此字段） */
  rowVersion?: number
  /** 后端下发的写权限标记：false 时界面不渲染编辑入口（本地层无此字段） */
  canEdit?: boolean
}

export interface PrdProduct {
  key: string
  name: string
  enName: string
  desc: string
  /** 封面主色（语义色档位，无自定义色时使用） */
  accent: 'brand' | 'info' | 'purple' | 'success'
  /** 自定义封面色（hex），优先于 accent */
  customColor?: string
  /** 需求分类键（书架页签字典 PrdCategory.key）；'other' 为不设页签的兜底分类 */
  category: string
  builtin?: boolean
}

/** 需求分类（书架页签）字典项：键稳定、名称可维护 */
export interface PrdCategory {
  key: string
  name: string
}

/** 兜底分类：不归入任何页签，仅在「全部文檔」可见 */
export const UNCATEGORIZED_KEY = 'other'

/** 上架颜色预设（ColorPicker presets：暖/冷/中性/莫兰迪四组），书身、书脊、徽章统一跟随 */
export const PRODUCT_COLOR_PRESETS: { label: string; colors: string[] }[] = [
  { label: '暖色系', colors: ['#E8720C', '#FA8C16', '#D46B08', '#AD4E00', '#F5222D', '#FF7A45', '#C41D7F', '#DD3D95'] },
  { label: '冷色系', colors: ['#722ED1', '#5E46D8', '#3D5DDD', '#1890FF', '#096DD9', '#13C2C2', '#20B5B5', '#2F54EB'] },
  { label: '中性系', colors: ['#262626', '#434343', '#595959', '#8C8C8C', '#BFBFBF', '#7A6A5F', '#5B6B7C', '#3E4C59'] },
  { label: '莫蘭迪', colors: ['#B45309', '#A16207', '#9A6A4F', '#7D8C74', '#6B8E9F', '#8B7E9C', '#A89F91', '#7C8A99'] },
]

/** hex 色值校验（#RRGGBB） */
export function isValidHex(v: string): boolean {
  return /^#[0-9a-fA-F]{6}$/.test(v.trim())
}

/** 划线批注：segments 记录每个文本块内的字符偏移，渲染时切分为 <mark> */
export interface PrdAnnotation {
  id: string
  versionId: string
  segments: { blockId: string; start: number; end: number }[]
  quote: string
  comment: string
  author: string
  createdAt: string
  /** 评价（点赞）过的用户名列表 */
  likes: string[]
  /** 后端回传「我是否已点过」；本地层无此字段时用 likes 比对姓名 */
  liked?: boolean
  replies: { id: string; author: string; text: string; createdAt: string; isAuthor: boolean }[]
  /** 解决状态：0 未解决 / 1 已解决；并发版本防旧请求覆盖。 */
  resolved?: boolean
  stateVersion?: number
}

export const VERSION_STATUS_META: Record<PrdVersionStatus, { label: string; color: string }> = {
  draft: { label: '草稿', color: 'warning' },
  published: { label: '已發布', color: 'success' },
  archived: { label: '已歸檔', color: 'default' },
}

export const CHANGE_KIND_META: Record<PrdChangeKind, { label: string; desc: string; bump: 'major' | 'minor' | 'patch' }> = {
  arch: { label: '架構重構', desc: '產品整體架構重構、核心業務邏輯大改、新增獨立子模組', bump: 'major' },
  ui: { label: '設計調整', desc: '頁面結構、視覺形態或交互路徑的較大設計調整', bump: 'minor' },
  feature: { label: '新增功能', desc: '新增功能模組、新增頁面或新增獨立能力', bump: 'minor' },
  rule: { label: '規則調整', desc: '業務規則、計費口徑、算法權重等口徑變更', bump: 'minor' },
  patch: { label: '小幅修補', desc: '小功能修補、文案修改、交互微調', bump: 'patch' },
  bugfix: { label: 'Bug 修復', desc: '缺陷修復，不改變既有業務口徑', bump: 'patch' },
}

/** 变更类型展示顺序：高频在前、架构重构垫底（仅 UI 排序，递增规则见 CHANGE_KIND_META.bump） */
export const CHANGE_KIND_ORDER: PrdChangeKind[] = ['feature', 'ui', 'rule', 'bugfix', 'patch', 'arch']

/* ── 版本号规则（对齐平台支撑系统语义化版本方案） ── */

export function parseVersion(v: string): [number, number, number] | null {
  const m = /^V?(\d+)\.(\d+)\.(\d+)$/.exec(v.trim())
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null
}

export function compareVersions(a: string, b: string): number {
  const pa = parseVersion(a) ?? [0, 0, 0]
  const pb = parseVersion(b) ?? [0, 0, 0]
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pa[i] - pb[i]
  }
  return 0
}

/** 按变更类型建议下一版本号：major 归零次/修订，minor 归零修订，patch 仅进修订 */
export function suggestNextVersion(current: string, kind: PrdChangeKind): string {
  const p = parseVersion(current) ?? [0, 0, 0]
  const bump = CHANGE_KIND_META[kind].bump
  if (bump === 'major') return `V${p[0] + 1}.0.0`
  if (bump === 'minor') return `V${p[0]}.${p[1] + 1}.0`
  return `V${p[0]}.${p[1]}.${p[2] + 1}`
}

/** 构造正文块的小工具：starterSections 仍在用它生成初始章节骨架 */
const B = (id: string, type: PrdBlockType, text: string, rows?: string[][]): PrdBlock => ({ id, type, text, rows })

const SEED_PRODUCTS: PrdProduct[] = RULE_SEED_PRODUCTS
// 文档库原产品线种子保留但不再使用，Phase 2 清理

/** 规则说明种子：pageKey 同时充当产品线 key 与版本 id（单页单版本） */
const SEED_VERSIONS = RULE_SEED_VERSIONS
// 文档库原种子保留但不再使用，Phase 2 清理

/** 规则说明不带内置批注种子：批注一律由用户在线创建 */
function seedAnnotations(): PrdAnnotation[] {
  return []
}

/* ── localStorage 覆盖层 ── */

const KEY_PRODUCTS = 'page-rule/products-v1'
/**
 * v2：主链路已改走 page_rule_note，本地只留「服务端尚未编写时的种子兜底」。
 * 旧键里存的是纯前端阶段的本机草稿，继续读会把新种子盖掉，让开发者看到过期内容。
 * page_rule_note 当时为空，没有真实数据丢失，因此直接换键丢弃而不是写迁移。
 */
const KEY_VERSIONS = 'page-rule/versions-v2'
const KEY_ANNOTATIONS = 'page-rule/annotations-v1'
const KEY_PROGRESS = 'page-rule/progress-v1'

function readJSON<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    return raw ? JSON.parse(raw) as T : fallback
  } catch {
    return fallback
  }
}

function writeJSON(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // 隐私模式 / 存储已满：本次会话内状态仍有效，不阻断交互
  }
}

interface VersionOverlay {
  created: PrdDocVersion[]
  statusPatch: Record<string, { status: PrdVersionStatus; publishedAt?: string }>
  /** 已删除的内置种子版本墓碑（自定义版本直接从 created 移除） */
  removed: string[]
  /** 草稿内容覆盖（编辑保存）：仅草稿允许，发布快照不可变 */
  contentPatch: Record<string, { title: string; sections: PrdSection[] }>
}

function readOverlay(): VersionOverlay {
  const raw = readJSON<Partial<VersionOverlay>>(KEY_VERSIONS, {})
  return {
    created: raw.created ?? [], statusPatch: raw.statusPatch ?? {},
    removed: raw.removed ?? [], contentPatch: raw.contentPatch ?? {},
  }
}

/* ── 后端数据缓存（第二阶段）──
 * book.ts 拉到接口数据后注进来；下文的同名单读函数一律「缓存优先 → 回落本地层」，
 * 页面因此不必把已有的同步读改写一遍。缓存只在后端可达时有值，离线时为 null。 */
export interface PrdBookCache {
  products: PrdProduct[] | null
  categories: PrdCategory[] | null
  versions: Record<string, PrdDocVersion[]>
  details: Record<string, PrdDocVersion>
  progress: Record<string, number> | null
  /** 后端口径的最近阅读列表（带时间）：书架「继续阅读」用它，不能拿本地顺序冒充 */
  progressItems: { versionId: string; section: number; at: string }[] | null
  viewMode: 'single' | 'spread' | null
}

let cache: PrdBookCache | null = null

export function setPrdCache(next: PrdBookCache | null): void {
  cache = next
}

export function prdCache(): PrdBookCache | null {
  return cache
}

/** 当前登录人姓名快照：本地降级层的作者/批注人取这里，真实后端一律从 JWT 取。 */
export function currentUserName(): string {
  try {
    const raw = localStorage.getItem('user_info')
    const user = raw ? JSON.parse(raw) as { name?: string; username?: string } : null
    return user?.name || user?.username || '我'
  } catch {
    return '我'
  }
}

/** 阅读视图模式：后端不可用时的本地兜底持久化（与阅读页同一个键，避免两套真值） */
const VIEW_MODE_KEY = 'prd-reader/view-mode'

export function loadViewMode(): 'single' | 'spread' {
  if (cache?.viewMode) return cache.viewMode
  try { return localStorage.getItem(VIEW_MODE_KEY) === 'spread' ? 'spread' : 'single' } catch { return 'single' }
}

export function saveViewMode(mode: 'single' | 'spread'): void {
  if (cache) cache.viewMode = mode
  try { localStorage.setItem(VIEW_MODE_KEY, mode) } catch { /* 隐私模式忽略 */ }
}

/* ── 产品线 ── */

/* ── 产品线（种子 + 自定义 + 内置覆盖/下架标记，统一走 localStorage 覆盖层） ── */

interface ProductStore {
  custom: PrdProduct[]
  /** 内置种子产品的编辑覆盖（key → 字段补丁） */
  overrides: Record<string, Partial<PrdProduct>>
  /** 已下架的内置种子产品 key */
  removed: string[]
}

function readProductStore(): ProductStore {
  const raw = readJSON<ProductStore | PrdProduct[]>(KEY_PRODUCTS, { custom: [], overrides: {}, removed: [] })
  // 兼容旧版纯数组存储
  if (Array.isArray(raw)) return { custom: raw, overrides: {}, removed: [] }
  return { custom: raw.custom ?? [], overrides: raw.overrides ?? {}, removed: raw.removed ?? [] }
}

function writeProductStore(store: ProductStore): void {
  writeJSON(KEY_PRODUCTS, store)
}

export function loadProducts(): PrdProduct[] {
  if (cache?.products) return cache.products
  return localProducts()
}

function localProducts(): PrdProduct[] {
  const store = readProductStore()
  const seeds = SEED_PRODUCTS
    .filter(p => !store.removed.includes(p.key))
    .map(p => ({ ...p, ...store.overrides[p.key] }))
  const custom = store.custom.filter(p => !store.removed.includes(p.key))
  return [...seeds, ...custom]
}

export function addProduct(input: { name: string; desc: string; category?: string; colorHex?: string }): PrdProduct {
  const product: PrdProduct = {
    key: `p-${Date.now().toString(36)}`,
    name: input.name, enName: 'PRODUCT LINE', desc: input.desc || '自定義產品線',
    accent: 'brand', customColor: input.colorHex, category: input.category ?? 'other',
  }
  const store = readProductStore()
  store.custom.push(product)
  writeProductStore(store)
  return product
}

/** 编辑产品线：自定义产品改列表，内置产品写覆盖层；已下架/不存在返回 null */
export function updateProduct(key: string, patch: { name?: string; desc?: string; category?: string; colorHex?: string }): PrdProduct | null {
  const store = readProductStore()
  if (store.removed.includes(key)) return null
  const idx = store.custom.findIndex(p => p.key === key)
  const apply = (p: PrdProduct): PrdProduct => ({
    ...p,
    name: patch.name?.trim() || p.name,
    desc: patch.desc?.trim() ?? p.desc,
    category: patch.category ?? p.category,
    customColor: patch.colorHex ?? p.customColor,
  })
  if (idx >= 0) {
    store.custom[idx] = apply(store.custom[idx])
    writeProductStore(store)
    return store.custom[idx]
  }
  const seed = SEED_PRODUCTS.find(p => p.key === key)
  if (!seed) return null
  store.overrides[key] = { ...store.overrides[key], ...apply({ ...seed, ...store.overrides[key] }) }
  writeProductStore(store)
  return { ...seed, ...store.overrides[key] }
}

/** 下架产品线（内置/自定义均可）：级联移除版本、状态补丁、阅读进度与关联批注 */
export function deleteProduct(key: string): boolean {
  const store = readProductStore()
  const isCustom = store.custom.some(p => p.key === key)
  const isSeed = SEED_PRODUCTS.some(p => p.key === key)
  if (!isCustom && !isSeed) return false
  if (store.removed.includes(key)) return false
  if (isCustom) store.custom = store.custom.filter(p => p.key !== key)
  else store.removed.push(key)
  delete store.overrides[key]
  writeProductStore(store)
  // 版本覆盖层：清掉该产品的创建版本与全部状态补丁
  const overlay = readOverlay()
  overlay.created = overlay.created.filter(v => v.productKey !== key)
  for (const id of Object.keys(overlay.statusPatch)) {
    if (id.startsWith(`${key}-`)) delete overlay.statusPatch[id]
  }
  writeJSON(KEY_VERSIONS, overlay)
  // 阅读进度
  const progress = readJSON<Record<string, { section: number; at: string }>>(KEY_PROGRESS, {})
  for (const id of Object.keys(progress)) {
    if (id.startsWith(`${key}-`)) delete progress[id]
  }
  writeJSON(KEY_PROGRESS, progress)
  // 关联批注（按版本 id 前缀过滤）
  const anns = readJSON<PrdAnnotation[]>(KEY_ANNOTATIONS, [])
  writeJSON(KEY_ANNOTATIONS, anns.filter(a => !a.versionId.startsWith(`${key}-`)))
  return true
}

/** 已下架的内置种子产品列表（书架「恢復內置需求」安全网入口用） */
export function removedBuiltinProducts(): PrdProduct[] {
  const store = readProductStore()
  return SEED_PRODUCTS.filter(p => store.removed.includes(p.key))
}

/** 恢复已下架的内置产品：找回种子产品与内置版本快照/种子批注；下架期间被清除的自定义数据无法找回 */
export function restoreProduct(key: string): boolean {
  const store = readProductStore()
  if (!store.removed.includes(key)) return false
  store.removed = store.removed.filter(k => k !== key)
  writeProductStore(store)
  // 清掉该产品种子版本的删除墓碑，内置版本快照随之回归
  const overlay = readOverlay()
  overlay.removed = overlay.removed.filter(id => !id.startsWith(`${key}-`))
  writeJSON(KEY_VERSIONS, overlay)
  // 种子批注补回（不覆盖用户现存批注）
  const anns = readJSON<PrdAnnotation[]>(KEY_ANNOTATIONS, [])
  const have = new Set(anns.map(a => a.id))
  for (const a of seedAnnotations()) {
    if (a.versionId.startsWith(`${key}-`) && !have.has(a.id)) anns.push(a)
  }
  writeJSON(KEY_ANNOTATIONS, anns)
  return true
}

/* ── 需求分类（书架页签）字典：种子 + localStorage 覆盖层，与产品线同一套持久化口径 ── */

const KEY_CATEGORIES = 'page-rule/categories-v1'
const SEED_CATEGORIES: PrdCategory[] = [{ key: 'ad', name: '廣告需求' }]

export function loadCategories(): PrdCategory[] {
  if (cache?.categories) return cache.categories
  const raw = readJSON<PrdCategory[] | null>(KEY_CATEGORIES, null)
  if (!raw || !Array.isArray(raw)) return [...SEED_CATEGORIES]
  return raw.filter(c => c && typeof c.key === 'string' && typeof c.name === 'string')
}

function writeCategories(list: PrdCategory[]): void {
  writeJSON(KEY_CATEGORIES, list)
}

/** 新增分类页签：同名拒绝；返回新建项或 null */
export function addCategory(name: string): PrdCategory | null {
  const trimmed = name.trim()
  if (!trimmed) return null
  const list = loadCategories()
  if (list.some(c => c.name === trimmed)) return null
  const cat: PrdCategory = { key: `c-${Date.now().toString(36)}`, name: trimmed }
  writeCategories([...list, cat])
  return cat
}

/** 改名分类页签：空名/同名拒绝 */
export function updateCategory(key: string, name: string): boolean {
  const trimmed = name.trim()
  if (!trimmed) return false
  const list = loadCategories()
  if (list.some(c => c.key !== key && c.name === trimmed)) return false
  const hit = list.find(c => c.key === key)
  if (!hit) return false
  hit.name = trimmed
  writeCategories(list)
  return true
}

/** 删除分类页签：仍有产品线占用时拒绝（调用方据此提示先迁移） */
export function deleteCategory(key: string): boolean {
  const list = loadCategories()
  if (!list.some(c => c.key === key)) return false
  if (loadProducts().some(p => p.category === key)) return false
  writeCategories(list.filter(c => c.key !== key))
  return true
}

/** 分类显示名：字典未收录（含兜底 other）返回 null */
export function categoryName(key: string): string | null {
  return loadCategories().find(c => c.key === key)?.name ?? null
}

/* ── 版本 ── */

export function loadVersions(productKey: string): PrdDocVersion[] {
  const cached = cache?.versions[productKey]
  if (cached) return cached
  return localVersions(productKey)
}

function localVersions(productKey: string): PrdDocVersion[] {
  const store = readProductStore()
  if (store.removed.includes(productKey)) return []
  const overlay = readOverlay()
  const all = [...SEED_VERSIONS, ...overlay.created]
    .filter(v => v.productKey === productKey && !overlay.removed.includes(v.id))
    .map(v => {
      const cp = overlay.contentPatch[v.id]
      const patched = overlay.statusPatch[v.id] ? { ...v, ...overlay.statusPatch[v.id] } : v
      return cp ? { ...patched, title: cp.title, sections: cp.sections } : patched
    })
  return all.sort((a, b) => compareVersions(b.version, a.version) || b.createdAt.localeCompare(a.createdAt))
}

export function getVersion(id: string): PrdDocVersion | null {
  const cached = cache?.details[id]
  if (cached) return cached
  return localVersion(id)
}

function localVersion(id: string): PrdDocVersion | null {
  const store = readProductStore()
  const overlay = readOverlay()
  const found = [...SEED_VERSIONS, ...overlay.created].find(v => v.id === id)
  if (!found || store.removed.includes(found.productKey) || overlay.removed.includes(id)) return null
  const cp = overlay.contentPatch[id]
  const patched = overlay.statusPatch[id] ? { ...found, ...overlay.statusPatch[id] } : found
  return cp ? { ...patched, title: cp.title, sections: cp.sections } : patched
}

/** 首版骨架：无基线可继承时生成初始章节，避免空文档（占位文案待作者后续版本补充）。
 *  后端不另存一份骨架：首版正文由前端随建版请求上送，服务端只跑同一套 schema 校验。 */
export function starterSections(title: string): PrdSection[] {
  return [
    {
      id: 'overview', title: '產品概述', caption: `${title} · 章節配圖（待補充快照）`,
      blocks: [
        B('n1-h1', 'h3', '產品定位'),
        B('n1-p1', 'p', '待補充：一句話說明產品服務誰、解決什麼問題，以及與相鄰產品線的邊界。'),
        B('n1-h2', 'h3', '設計目標'),
        B('n1-li1', 'li', '待補充：用戶側 / 商家側 / 平台側各一條可驗收的目標。'),
      ],
    },
    {
      id: 'background', title: '需求背景與目標', caption: '圖 2-1 · 背景數據與量化目標（待補充）',
      blocks: [
        B('n2-h1', 'h3', '背景'),
        B('n2-p1', 'p', '待補充：業務背景、訪談或數據依據，說明為什麼現在做。'),
        B('n2-h2', 'h3', '量化目標'),
        B('n2-li1', 'li', '待補充：可度量的目標口徑與評估窗口。'),
      ],
    },
    {
      id: 'acceptance', title: '驗收標準與邊界', caption: '圖 3-1 · 上線驗收清單（待補充）',
      blocks: [
        B('n3-h1', 'h3', '驗收清單'),
        B('n3-li1', 'li', '待補充：逐條可抽樣驗證的驗收標準。'),
        B('n3-q1', 'quote', '本文檔版本號遵循平台語義化版本方案：架構重構進主版本，功能與規則變更進次版本，修補與修復進修訂號。'),
      ],
    },
  ]
}

export function createVersion(input: {
  productKey: string; version: string; title: string; summary: string
  changeKind: PrdChangeKind; author: string; baseId?: string
}): PrdDocVersion {
  const base = input.baseId ? getVersion(input.baseId) : null
  if (input.baseId && !base) throw new Error('基線版本不存在')
  const id = `${input.productKey}-${input.version.toLowerCase()}`
  if (getVersion(id)) throw new Error(`版本號 ${input.version} 已存在`)
  const doc: PrdDocVersion = {
    id, productKey: input.productKey, version: input.version, title: input.title,
    summary: input.summary, changeKind: input.changeKind, author: input.author,
    status: 'draft', createdAt: dayjs().format('YYYY-MM-DD HH:mm'),
    sections: base ? structuredClone(base.sections) : starterSections(input.title),
  }
  const overlay = readOverlay()
  overlay.created.push(doc)
  writeJSON(KEY_VERSIONS, overlay)
  return doc
}

/** 删除单个版本：自定义版本直接移除、种子版本打墓碑；级联清理阅读进度与批注 */
export function deleteVersion(id: string): boolean {
  const target = getVersion(id)
  if (!target) return false
  const overlay = readOverlay()
  const ci = overlay.created.findIndex(v => v.id === id)
  if (ci >= 0) overlay.created.splice(ci, 1)
  else if (!overlay.removed.includes(id)) overlay.removed.push(id)
  delete overlay.statusPatch[id]
  writeJSON(KEY_VERSIONS, overlay)
  const progress = readJSON<Record<string, { section: number; at: string }>>(KEY_PROGRESS, {})
  delete progress[id]
  writeJSON(KEY_PROGRESS, progress)
  const anns = readJSON<PrdAnnotation[]>(KEY_ANNOTATIONS, [])
  writeJSON(KEY_ANNOTATIONS, anns.filter(a => a.versionId !== id))
  return true
}

/** 草稿编辑保存：仅草稿允许覆盖标题与章节（发布/归档快照不可变）；块 id 保留以对齐批注偏移 */
export function updateVersionDraft(id: string, patch: { title: string; sections: PrdSection[] }): boolean {
  const target = getVersion(id)
  if (!target || target.status !== 'draft') return false
  const overlay = readOverlay()
  overlay.contentPatch[id] = { title: patch.title, sections: patch.sections }
  writeJSON(KEY_VERSIONS, overlay)
  return true
}

/** 状态流转：发布 / 归档 / 恢复；同一产品线仅保留一个「已發布」生效版本 */
export function setVersionStatus(id: string, status: PrdVersionStatus): void {
  const target = getVersion(id)
  if (!target) return
  const overlay = readOverlay()
  if (status === 'published') {
    for (const v of loadVersions(target.productKey)) {
      if (v.status === 'published' && v.id !== id) {
        overlay.statusPatch[v.id] = { status: 'archived', publishedAt: v.publishedAt }
      }
    }
  }
  overlay.statusPatch[id] = {
    status,
    publishedAt: status === 'published' ? dayjs().format('YYYY-MM-DD HH:mm') : target.publishedAt,
  }
  writeJSON(KEY_VERSIONS, overlay)
}

/* ── 批注 ── */

export function loadAnnotations(versionId: string): PrdAnnotation[] {
  const all = readJSON<PrdAnnotation[] | null>(KEY_ANNOTATIONS, null)
  if (all == null) {
    const seeds = seedAnnotations()
    writeJSON(KEY_ANNOTATIONS, seeds)
    return seeds.filter(a => a.versionId === versionId)
  }
  return all.filter(a => a.versionId === versionId)
}

function mutateAnnotations(fn: (all: PrdAnnotation[]) => PrdAnnotation[]): void {
  const all = readJSON<PrdAnnotation[]>(KEY_ANNOTATIONS, seedAnnotations())
  writeJSON(KEY_ANNOTATIONS, fn(all))
}

export function addAnnotation(input: Omit<PrdAnnotation, 'id' | 'createdAt' | 'likes' | 'replies'>): PrdAnnotation {
  const ann: PrdAnnotation = {
    ...input, id: `ann-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    createdAt: dayjs().format('YYYY-MM-DD HH:mm'), likes: [], replies: [],
  }
  mutateAnnotations(all => [...all, ann])
  return ann
}

export function removeAnnotation(id: string): void {
  mutateAnnotations(all => all.filter(a => a.id !== id))
}

/** 标记已解决 / 重新开启：本地层直接改状态，stateVersion 自增与后端并发口径保持一致 */
export function resolveAnnotation(id: string, resolved: boolean): void {
  mutateAnnotations(all => all.map(a => a.id === id
    ? { ...a, resolved, stateVersion: (a.stateVersion ?? 0) + 1 }
    : a))
}

export function toggleAnnotationLike(id: string, user: string): void {
  mutateAnnotations(all => all.map(a => {
    if (a.id !== id) return a
    const liked = a.likes.includes(user)
    return { ...a, likes: liked ? a.likes.filter(u => u !== user) : [...a.likes, user] }
  }))
}

export function addAnnotationReply(id: string, reply: { author: string; text: string; isAuthor: boolean }): void {
  mutateAnnotations(all => all.map(a => a.id === id ? {
    ...a,
    replies: [...a.replies, {
      id: `rp-${Date.now().toString(36)}`, author: reply.author, text: reply.text,
      createdAt: dayjs().format('YYYY-MM-DD HH:mm'), isAuthor: reply.isAuthor,
    }],
  } : a))
}

/* ── 阅读进度 ── */

export function loadProgress(versionId: string): number {
  if (cache?.progress?.[versionId] != null) return cache.progress[versionId]
  const map = readJSON<Record<string, { section: number; at: string }>>(KEY_PROGRESS, {})
  return map[versionId]?.section ?? 0
}

export function saveProgress(versionId: string, section: number): void {
  const map = readJSON<Record<string, { section: number; at: string }>>(KEY_PROGRESS, {})
  map[versionId] = { section, at: dayjs().format('YYYY-MM-DD HH:mm') }
  writeJSON(KEY_PROGRESS, map)
}

/** 书架「最近阅读」：按最近阅读时间倒序，最多取 limit 条 */
export function loadProgressList(limit = 6): { versionId: string; section: number; at: string }[] {
  if (cache?.progressItems) return cache.progressItems.slice(0, limit)
  const map = readJSON<Record<string, { section: number; at: string }>>(KEY_PROGRESS, {})
  return Object.entries(map)
    .map(([versionId, v]) => ({ versionId, section: v.section, at: v.at }))
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, limit)
}

/** 书架「继续阅读」：取最近一次阅读的版本 */
export function latestProgress(): { versionId: string; section: number; at: string } | null {
  if (cache?.progressItems) return cache.progressItems[0] ?? null
  const map = readJSON<Record<string, { section: number; at: string }>>(KEY_PROGRESS, {})
  const entries = Object.entries(map).sort((a, b) => b[1].at.localeCompare(a[1].at))
  const first = entries[0]
  return first ? { versionId: first[0], section: first[1].section, at: first[1].at } : null
}

/* ── 版本 diff（修改记录） ── */

export interface PrdBlockChange {
  kind: 'added' | 'removed' | 'modified'
  blockId: string
  sectionTitle: string
  type: PrdBlockType
  before?: string
  after?: string
}

/** 块类型中文标签（diff 摘要用；type 变化时在修改记录里给出可读名） */
const BLOCK_TYPE_LABEL: Record<PrdBlockType, string> = {
  h3: '標題', p: '段落', li: '列表', quote: '引用', table: '表格', image: '圖片', math: '公式',
}

/**
 * 块的结构/样式签名：text 未变但类型/行内格式/列表/表格行/图注/标题级别变化时，用它做 diff 展示，
 * 避免统一编辑器里「改了格式或表格却在修改记录看不见」。仅用于展示，不参与存储。
 * Spec 验收要求：同尺寸表格改字、标题/格式值变更均须进入 diff。
 */
function blockSignature(b: PrdBlock): string {
  const head = BLOCK_TYPE_LABEL[b.type] ?? b.type
  if (b.type === 'table') {
    const rows = b.rows ?? []
    const cols = rows.reduce((m, r) => Math.max(m, r.length), 0)
    // 单元格内容摘要：同尺寸但改字必须检出；取每行首尾单元格拼接作为轻量指纹。
    const fingerprint = rows.map(r => `${r[0] ?? ''}|${r[r.length - 1] ?? ''}`).join(';')
    return `${head} ${rows.length}×${cols} · ${fingerprint}`
  }
  if (b.type === 'image') return `${head}${b.caption ? ` · ${b.caption}` : ''}${b.alt ? ` · alt:${b.alt}` : ''} · 寬${b.width ?? 100}%`
  const parts: string[] = [head]
  if (b.type === 'h3' && b.headingLevel) parts.push(`H${b.headingLevel}`)
  if (b.listKind) parts.push(b.listKind === 'ol' ? '有序' : '無序')
  // 格式值变更（颜色/字号/粗体等）须检出，不仅计数段数。
  if (b.formats?.length) parts.push(`行內格式[${b.formats.map(f => `${f.start}-${f.end}:${f.bold ? 'B' : ''}${f.italic ? 'I' : ''}${f.underline ? 'U' : ''}${f.color ?? ''}${f.size ?? ''}`).join(',')}]`)
  if (b.lists?.length) parts.push(`行級列表[${b.lists.map(l => `${l.start}-${l.end}:${l.kind}`).join(',')}]`)
  return parts.join(' · ')
}

export function diffVersions(oldV: PrdDocVersion, newV: PrdDocVersion): PrdBlockChange[] {
  const oldBlocks = new Map<string, { block: PrdBlock; section: PrdSection }>()
  for (const s of oldV.sections) for (const b of s.blocks) oldBlocks.set(b.id, { block: b, section: s })
  const newIds = new Set<string>()
  const changes: PrdBlockChange[] = []
  for (const s of newV.sections) {
    for (const b of s.blocks) {
      newIds.add(b.id)
      const old = oldBlocks.get(b.id)
      if (!old) {
        changes.push({ kind: 'added', blockId: b.id, sectionTitle: s.title, type: b.type, after: b.text })
      } else if (old.block.text !== b.text) {
        changes.push({ kind: 'modified', blockId: b.id, sectionTitle: s.title, type: b.type, before: old.block.text, after: b.text })
      } else {
        // text 相同：仍可能改了类型 / 行内格式 / 列表 / 表格行 / 图注 —— 用签名摘要暴露出来
        const os = blockSignature(old.block)
        const ns = blockSignature(b)
        if (os !== ns) {
          changes.push({ kind: 'modified', blockId: b.id, sectionTitle: s.title, type: b.type, before: os, after: ns })
        }
      }
    }
  }
  for (const [id, { block, section }] of oldBlocks) {
    if (!newIds.has(id)) {
      changes.push({ kind: 'removed', blockId: id, sectionTitle: section.title, type: block.type, before: block.text })
    }
  }
  return changes
}

/** 文本差异切分：公共前缀 / 后缀保留，中段标红（删）标绿（增） */
export function splitDiff(before: string, after: string): { prefix: string; midB: string; midA: string; suffix: string } {
  let p = 0
  const minLen = Math.min(before.length, after.length)
  while (p < minLen && before[p] === after[p]) p++
  let s = 0
  while (s < minLen - p && before[before.length - 1 - s] === after[after.length - 1 - s]) s++
  return {
    prefix: before.slice(0, p),
    midB: before.slice(p, before.length - s),
    midA: after.slice(p, after.length - s),
    suffix: s > 0 ? before.slice(before.length - s) : '',
  }
}

/* ── 后端建档种子（第二阶段落库） ── */
