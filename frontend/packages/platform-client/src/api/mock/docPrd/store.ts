/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 需求文档库本地数据源（第一阶段）：种子 13 份广告 PRD + localStorage 覆盖层。
 * 编辑/归档/同步/回滚全部落本机持久化，刷新不丢；第二阶段切真实后端后本文件退役。
 * 规则变更检测在演示期以「规则基线 vs 当前规则」差异表驱动，接口语义与真实指纹一致。
 */
import dayjs from 'dayjs'
import { STAR_CONTENT } from './seedStar'
import { OTHER_SEEDS } from './seedOthers'
import { nextVersion, type AdPrdDoc, type AdPrdPage, type AdPrdQuery, type PrdChangeType, type PrdRuleChange, type PrdVersion } from './types'

const STORE_KEY = 'doc-prd-library:v1'

/** 广告类型 → 繁中名称（与算法库 i18n 真值一致） */
const AD_NAMES: Record<number, string> = {
  1: '無敵星星', 2: '新店廣告', 3: '盤活復甦', 4: '獨家商家', 5: '人氣商家',
  6: '猜你喜歡', 7: '自然流量', 11: '品牌商家(KA)', 12: '點金廣告',
  13: '金字招牌', 14: '商品促銷', 15: '投流廣告', 16: '時段推薦廣告',
}

/**
 * 演示期规则差异表：当前规则相对文档基线的变化项。
 * 第二阶段由后端按算法库/定价配置真值计算指纹差异替换。
 */
const RULE_DIFFS: Record<number, string[]> = {
  1: ['預售天數 7 → 12', '數據一致性定時校驗 5 分鐘 → 10 分鐘'],
  3: ['預售天數 180 → 90'],
}

interface Overlay {
  content?: string
  currentVersion?: string
  versions?: PrdVersion[]
  status?: 0 | 1
  syncStatus?: 0 | 1
  syncHint?: string
  rowVersion?: number
  updatedBy?: string
  updatedAt?: string
}

function loadOverlays(): Record<number, Overlay> {
  try {
    const raw = localStorage.getItem(STORE_KEY)
    return raw ? JSON.parse(raw) as Record<number, Overlay> : {}
  } catch {
    return {}
  }
}

function saveOverlays(map: Record<number, Overlay>) {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(map))
  } catch {
    // 存储满/隐私模式：本次会话内仍可用，不阻断操作
  }
}

function now(): string {
  return dayjs().format('YYYY-MM-DD HH:mm:ss')
}

/** 种子文档（含无敌星星全量正文） */
function seedDocs(): AdPrdDoc[] {
  const base: AdPrdDoc[] = [{
    id: 1, adType: 1, adName: AD_NAMES[1], title: `${AD_NAMES[1]}廣告產品需求文檔`,
    docNo: 'PRD-AD-001', bizChannels: ['外賣到家', '團購到店'], purchasable: true,
    currentVersion: 'v1.0', syncStatus: 1,
    syncHint: RULE_DIFFS[1].join('；'),
    status: 1, content: STAR_CONTENT, rowVersion: 0, author: 'system',
    createdAt: '2026-11-20 10:00:00', updatedBy: 'system', updatedAt: '2026-11-25 16:30:00',
    versions: [{
      version: 'v1.0', changeType: 'init', summary: '按《無敵星星廣告產品需求文檔_界面版》定版結構初始生成：全鏈路章節、字段說明、截圖與驗收點。',
      changedBy: 'system', changedAt: '2026-11-20 10:00:00', content: STAR_CONTENT,
    }],
  }]
  for (const s of OTHER_SEEDS) {
    base.push({
      id: s.adType, adType: s.adType, adName: s.adName, title: `${s.adName}廣告產品需求文檔`,
      docNo: `PRD-AD-${String(s.adType).padStart(3, '0')}`, bizChannels: s.channels, purchasable: s.purchasable,
      currentVersion: 'v1.0', syncStatus: 0, status: 1, content: s.content, rowVersion: 0, author: 'system',
      createdAt: '2026-11-22 09:00:00', updatedBy: 'system', updatedAt: '2026-11-24 11:00:00',
      versions: [{
        version: 'v1.0', changeType: 'init', summary: '按現行算法庫/定價/購買契約初始生成：概述、關聯菜單、業務規則、字段說明與驗收要點。',
        changedBy: 'system', changedAt: '2026-11-22 09:00:00', content: s.content,
      }],
    })
  }
  return base
}

/** 一键生成的上送载荷：文档版式真源在前端种子，后端负责存储/权限/审计 */
export function seedPayload() {
  return seedDocs().map(d => ({
    adType: d.adType, adName: d.adName, title: d.title, docNo: d.docNo,
    bizChannels: d.bizChannels, purchasable: d.purchasable, content: d.content,
  }))
}

/** 合并种子与本机覆盖层 */
export function allDocs(): AdPrdDoc[] {
  const overlays = loadOverlays()
  return seedDocs().map(doc => {
    const o = overlays[doc.id]
    if (!o) return doc
    return {
      ...doc,
      content: o.content ?? doc.content,
      currentVersion: o.currentVersion ?? doc.currentVersion,
      versions: o.versions ?? doc.versions,
      status: o.status ?? doc.status,
      syncStatus: o.syncStatus ?? doc.syncStatus,
      syncHint: o.syncHint !== undefined ? o.syncHint : doc.syncHint,
      rowVersion: o.rowVersion ?? doc.rowVersion,
      updatedBy: o.updatedBy ?? doc.updatedBy,
      updatedAt: o.updatedAt ?? doc.updatedAt,
    }
  })
}

export function getDoc(id: number): AdPrdDoc | undefined {
  return allDocs().find(d => d.id === id)
}

export function listDocs(query: AdPrdQuery): AdPrdPage {
  const page = query.page ?? 1
  const size = query.size ?? 20
  let rows = allDocs()
  if (query.title?.trim()) {
    const kw = query.title.trim().toLowerCase()
    rows = rows.filter(d => d.title.toLowerCase().includes(kw) || d.adName.toLowerCase().includes(kw) || d.docNo.toLowerCase().includes(kw))
  }
  if (query.adType != null) rows = rows.filter(d => d.adType === query.adType)
  if (query.syncStatus != null) rows = rows.filter(d => d.syncStatus === query.syncStatus)
  if (query.status != null) rows = rows.filter(d => d.status === query.status)
  if (query.updatedFrom) rows = rows.filter(d => d.updatedAt.slice(0, 10) >= query.updatedFrom!)
  if (query.updatedTo) rows = rows.filter(d => d.updatedAt.slice(0, 10) <= query.updatedTo!)
  rows = [...rows].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  const total = rows.length
  return { records: rows.slice((page - 1) * size, page * size), total, page, size }
}

function patch(id: number, o: Overlay) {
  const map = loadOverlays()
  map[id] = { ...map[id], ...o }
  saveOverlays(map)
}

/** 追加版本快照并更新当前内容（手动编辑/规则同步/回滚共用）；rowVersion 同步递增，口径与后端一致 */
function appendVersion(doc: AdPrdDoc, changeType: PrdChangeType, summary: string, changedBy: string, content: string): AdPrdDoc {
  const version = nextVersion(doc.currentVersion)
  const at = now()
  const snapshot: PrdVersion = { version, changeType, summary, changedBy, changedAt: at, content }
  const versions = [...doc.versions, snapshot]
  const rowVersion = (doc.rowVersion ?? 0) + 1
  patch(doc.id, { content, currentVersion: version, versions, rowVersion, updatedBy: changedBy, updatedAt: at })
  return { ...doc, content, currentVersion: version, versions, rowVersion, updatedBy: changedBy, updatedAt: at }
}

/** 历史版本正文（本地降级）：从快照取 content */
export function getVersionContent(id: number, version: string): string {
  const doc = getDoc(id)
  if (!doc) throw new Error('文檔不存在')
  const snapshot = doc.versions.find(v => v.version === version)
  if (!snapshot || snapshot.content == null) throw new Error('歷史版本不存在')
  return snapshot.content
}

export function saveDoc(id: number, content: string, summary: string, changedBy: string, changeType: PrdChangeType = 'manual'): AdPrdDoc {
  const doc = getDoc(id)
  if (!doc) throw new Error('文檔不存在')
  return appendVersion(doc, changeType, summary, changedBy, content)
}

export function setDocStatus(id: number, status: 0 | 1, changedBy: string): AdPrdDoc {
  const doc = getDoc(id)
  if (!doc) throw new Error('文檔不存在')
  const summary = status === 0 ? '文檔歸檔：退出默認列表，歷史版本保留可查。' : '文檔啟用：恢復默認列表展示。'
  const next = appendVersion(doc, 'manual', summary, changedBy, doc.content)
  patch(id, { status })
  return { ...next, status }
}

/** 检测规则变更：把差异表命中的文档标记为待同步 */
export function detectRuleChanges(): PrdRuleChange[] {
  const found: PrdRuleChange[] = []
  for (const doc of allDocs()) {
    const diffs = RULE_DIFFS[doc.adType]
    if (!diffs?.length) continue
    const hint = diffs.join('；')
    if (doc.syncStatus !== 1 || doc.syncHint !== hint) {
      patch(doc.id, { syncStatus: 1, syncHint: hint })
    }
    found.push({ adType: doc.adType, adName: doc.adName, changes: diffs })
  }
  return found
}

/** 同步更新：登记规则基线已对齐，生成规则同步版本；手动编辑内容原样保留，不静默覆盖 */
export function syncDoc(id: number, changedBy: string): AdPrdDoc {
  const doc = getDoc(id)
  if (!doc) throw new Error('文檔不存在')
  const diffs = RULE_DIFFS[doc.adType] ?? []
  const summary = diffs.length
    ? `同步規則變更：${diffs.join('；')}。規則基線已對齊最新配置，手動編輯章節保留。`
    : '規則基線已與最新配置核對一致，無需變更正文。'
  const next = appendVersion(doc, 'sync', summary, changedBy, doc.content)
  patch(id, { syncStatus: 0, syncHint: '' })
  return { ...next, syncStatus: 0, syncHint: '' }
}

/** 回滚：取历史快照生成新版本（不抹历史） */
export function rollbackDoc(id: number, version: string, changedBy: string): AdPrdDoc {
  const doc = getDoc(id)
  if (!doc) throw new Error('文檔不存在')
  const snapshot = doc.versions.find(v => v.version === version)
  if (!snapshot || snapshot.content == null) throw new Error('歷史版本不存在')
  return appendVersion(doc, 'rollback', `回滾至 ${version}（${snapshot.changedAt}）內容，回滾本身生成新版本。`, changedBy, snapshot.content)
}

/** 一键生成：为尚无文档的广告类型建档（种子已覆盖 13 类，正常返回 inserted=0） */
export function generateMissing(): { expected: number; existing: number; inserted: number } {
  const expected = Object.keys(AD_NAMES).length
  const existing = allDocs().length
  return { expected, existing, inserted: Math.max(0, expected - existing) }
}