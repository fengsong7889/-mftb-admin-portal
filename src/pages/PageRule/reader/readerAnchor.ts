/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import type { PrdDocVersion } from './data'
import type { ReaderPage } from './prdPaginate'
import type { ReaderAnchor } from './search/types'

export interface ResolvedReaderAnchor {
  anchor: ReaderAnchor
  pageIndex: number
  sectionIndex: number
  fallback: 'none' | 'sectionMissing' | 'blockMissing' | 'locationChanged'
}

/** 页码是投影而非身份；表头重复和表格续排必须使用源行坐标。 */
export function resolveReaderAnchor(anchor: ReaderAnchor, version: PrdDocVersion, pages: ReaderPage[], revision: string): ResolvedReaderAnchor | null {
  if (anchor.versionId !== version.id || !pages.length || !version.sections.length) return null
  let sectionIndex = version.sections.findIndex(section => section.id === anchor.sectionId)
  let fallback: ResolvedReaderAnchor['fallback'] = 'none'
  let resolved: ReaderAnchor = { ...anchor, revision }
  const changed = !!anchor.revision && anchor.revision !== revision
  if (changed) { resolved.start = undefined; resolved.end = undefined; fallback = 'locationChanged' }
  if (anchor.blockId) {
    const owner = version.sections.findIndex(section => section.blocks.some(block => block.id === anchor.blockId))
    if (owner >= 0) sectionIndex = owner
  }
  if (sectionIndex < 0) { sectionIndex = 0; fallback = 'sectionMissing' }
  const section = version.sections[sectionIndex]
  resolved.sectionId = section.id
  const firstTextPage = pages.findIndex(page => page.sectionIdx === sectionIndex && page.kind === 'text')
  const firstPage = firstTextPage >= 0 ? firstTextPage : Math.max(0, pages.findIndex(page => page.sectionIdx === sectionIndex))
  if (anchor.targetKind === 'document') return { anchor: resolved, pageIndex: firstPage, sectionIndex, fallback }
  if (anchor.targetKind === 'figure') {
    const figure = pages.findIndex(page => page.sectionIdx === sectionIndex && page.kind === 'figure')
    return { anchor: figure >= 0 ? resolved : { ...resolved, targetKind: 'section' }, pageIndex: figure >= 0 ? figure : firstPage, sectionIndex, fallback: figure >= 0 ? fallback : 'locationChanged' }
  }
  if (!anchor.blockId) return { anchor: { ...resolved, targetKind: anchor.targetKind === 'annotation' ? 'annotation' : 'section' }, pageIndex: firstPage, sectionIndex, fallback }
  const bi = section.blocks.findIndex(block => block.id === anchor.blockId)
  if (bi < 0) {
    resolved = { versionId: version.id, revision, sectionId: section.id, targetKind: 'section', annotationId: anchor.annotationId, replyId: anchor.replyId }
    return { anchor: resolved, pageIndex: firstPage, sectionIndex, fallback: 'blockMissing' }
  }
  const block = section.blocks[bi]
  if (anchor.targetKind === 'cell' && (block.type !== 'table' || anchor.row === undefined || anchor.col === undefined || !Number.isInteger(anchor.row) || !Number.isInteger(anchor.col) || !block.rows?.[anchor.row] || anchor.col >= block.rows[anchor.row].length || anchor.row < 0 || anchor.col < 0)) {
    resolved = { ...resolved, targetKind: 'block', row: undefined, col: undefined, start: undefined, end: undefined }
    fallback = 'locationChanged'
  }
  const sourceText = resolved.targetKind === 'cell' ? block.rows?.[resolved.row!]?.[resolved.col!] ?? '' : block.type === 'image' ? block.caption ?? block.alt ?? '' : block.text
  if (resolved.start !== undefined && (!Number.isInteger(resolved.start) || resolved.start < 0 || resolved.start > sourceText.length || (resolved.end !== undefined && (resolved.end < resolved.start || resolved.end > sourceText.length)))) {
    resolved.start = undefined
    resolved.end = undefined
    fallback = 'locationChanged'
  }
  const pageIndex = pages.findIndex(page => page.sectionIdx === sectionIndex && page.kind === 'text' && page.items.some(item => {
    if (item.bi !== bi) return false
    if (resolved.targetKind !== 'cell' || resolved.row === 0 || item.rowTo === undefined) return true
    return resolved.row !== undefined && resolved.row >= (item.rowFrom ?? 1) && resolved.row < item.rowTo
  }))
  return { anchor: resolved, pageIndex: pageIndex >= 0 ? pageIndex : firstPage, sectionIndex, fallback: pageIndex >= 0 ? fallback : 'locationChanged' }
}

export function anchorForPage(version: PrdDocVersion, page: ReaderPage, revision: string): ReaderAnchor {
  const section = version.sections[page.sectionIdx]
  const base: ReaderAnchor = { versionId: version.id, revision, sectionId: section.id, targetKind: page.kind === 'figure' ? 'figure' : 'section' }
  if (page.kind === 'figure' || page.first) return base
  const item = page.items[0]
  const block = item && section.blocks[item.bi]
  if (!block) return base
  if (block.type === 'table') return { ...base, targetKind: 'cell', blockId: block.id, row: item.rowFrom ?? 0, col: 0 }
  return { ...base, targetKind: 'block', blockId: block.id, start: 0 }
}
const TARGETS: ReaderAnchor['targetKind'][] = ['document', 'section', 'block', 'cell', 'figure', 'annotation']
const coordinate = (params: URLSearchParams, key: string): number | undefined => {
  const value = params.get(key)
  if (!value || !/^\d{1,6}$/u.test(value)) return undefined
  return Number(value)
}
const identifier = (params: URLSearchParams, key: string): string | undefined => {
  const value = params.get(key)
  return value && value.length <= 128 && ![...value].some(character => character.charCodeAt(0) < 32) ? value : undefined
}
export function anchorFromQuery(search: string, versionId: string, revision: string): ReaderAnchor | null {
  const params = new URLSearchParams(search)
  if (params.get('id') !== versionId) return null
  const sectionId = identifier(params, 'section')
  const blockId = identifier(params, 'block')
  const annotationId = identifier(params, 'annotation')
  if (!sectionId && !blockId && !annotationId && !params.has('target')) return null
  const requested = params.get('target')
  const targetKind = TARGETS.find(kind => kind === requested) ?? (annotationId ? 'annotation' : params.has('row') ? 'cell' : blockId ? 'block' : 'section')
  return { versionId, revision: identifier(params, 'revision') ?? revision, sectionId: sectionId ?? '', targetKind,
    blockId, row: coordinate(params, 'row'), col: coordinate(params, 'col'), start: coordinate(params, 'offset'), end: coordinate(params, 'end'),
    annotationId, replyId: identifier(params, 'reply') }
}
export function readerAnchorPath(anchor: ReaderAnchor): string {
  const params = new URLSearchParams({ id: anchor.versionId, section: anchor.sectionId, target: anchor.targetKind })
  if (anchor.revision) params.set('revision', anchor.revision)
  if (anchor.blockId) params.set('block', anchor.blockId)
  if (anchor.annotationId) params.set('annotation', anchor.annotationId)
  if (anchor.replyId) params.set('reply', anchor.replyId)
  for (const [key, value] of [['row', anchor.row], ['col', anchor.col], ['offset', anchor.start], ['end', anchor.end]] as const) {
    if (value !== undefined && Number.isInteger(value) && value >= 0) params.set(key, String(value))
  }
  return `/doc-prd-library/read?${params}`
}
export function readerAnchorUrl(anchor: ReaderAnchor, base = window.location.href): string {
  const url = new URL(base)
  url.username = ''
  url.password = ''
  url.search = ''
  url.hash = readerAnchorPath(anchor)
  return url.toString()
}
