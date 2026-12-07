/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属专有软件组成部分，完整许可条款见仓库根目录 LICENSE。
 */
import request, { SILENT_HEADER } from '@/api/request'
import type { PrdBlock, PrdDocVersion, PrdSection, PrdVersionStatus } from './data'

/** 修订相关接口禁止本地降级；读失败不是“没有历史”，写失败不是“已保存”。 */
const BASE = '/doc/v3/prd/versions'
const silent = { headers: { [SILENT_HEADER]: '1' } }
const path = (key: string) => `${BASE}/${encodeURIComponent(key)}`
export const REVISION_ACTION = { publish: 1, save: 2, restore: 3, legacy: 4 } as const
export interface RevisionStats { added: number; removed: number; modified: number; moved: number; formatted: number }
export interface RevisionMeta {
  id: number; no: number; previousNo: number | null; action: number; restoredFromNo: number | null
  author: string; employeeNo: string; time: string; stats: RevisionStats; note: string
}
export interface RevisionSnapshot { title: string; summary: string; sections: PrdSection[] }
export interface RevisionDetail { meta: RevisionMeta; snapshot: RevisionSnapshot; contentHash: string }
export interface RevisionPage {
  total: number; upperRevisionNo: number; currentNo: number | null; rowVersion: number
  status: PrdVersionStatus; records: RevisionMeta[]
}
export type RevisionPart = PrdBlock | Omit<PrdSection, 'blocks'> | { title: string; summary: string }
export interface RevisionChange {
  key: string; scope: 'document' | 'section' | 'block'; sectionId: string; sectionTitle: string
  beforeSectionId: string; beforeSectionTitle: string; kinds: (keyof RevisionStats)[]
  before: RevisionPart | null; after: RevisionPart | null; beforeIndex: number | null; afterIndex: number | null
}
export interface RevisionComparison { from: RevisionDetail; to: RevisionDetail; stats: RevisionStats; changes: RevisionChange[]; rowVersion: number }
export interface RevisionWriteResult { version: PrdDocVersion; revisionNo: number | null; changed: boolean }
export interface ContentSaveRequest extends RevisionSnapshot { expectedRowVersion: number; operationId: string; note: string }
export interface RevisionQuery { page: number; pageSize: number; upperRevisionNo?: number; keyword?: string; action?: number; start?: string; end?: string }

const record = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const integer = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0
// 后端全局 default-property-inclusion=non_null 会把 null 字段整个省略，客户端拿到的是 undefined，
// 因此可空判定必须同时接受 null 与 undefined（缺省即空），否则合法响应会被误判为格式不符。
const nullableInteger = (v: unknown) => v === null || v === undefined || integer(v)
const text = (v: unknown): v is string => typeof v === 'string'
const status = (v: unknown): v is PrdVersionStatus => v === 'draft' || v === 'published' || v === 'archived'
const stats = (v: unknown): v is RevisionStats => record(v) && ['added', 'removed', 'modified', 'moved', 'formatted'].every(key => integer(v[key]))
const meta = (v: unknown): v is RevisionMeta => record(v) && integer(v.id) && integer(v.no) && nullableInteger(v.previousNo)
  && nullableInteger(v.restoredFromNo) && [1, 2, 3, 4].includes(Number(v.action)) && text(v.author) && text(v.employeeNo) && text(v.time) && text(v.note) && stats(v.stats)
const block = (v: unknown): v is PrdBlock => record(v) && text(v.id) && text(v.text) && ['h3', 'p', 'li', 'quote', 'table', 'image', 'math'].includes(String(v.type))
  && (v.rows === undefined || (Array.isArray(v.rows) && v.rows.every(row => Array.isArray(row) && row.every(text))))
  && (v.formats === undefined || (Array.isArray(v.formats) && v.formats.every(format => record(format) && integer(format.start) && integer(format.end))))
  && (v.lists === undefined || (Array.isArray(v.lists) && v.lists.every(line => record(line) && integer(line.start) && integer(line.end))))
const section = (v: unknown): v is PrdSection => record(v) && text(v.id) && text(v.title) && text(v.caption) && Array.isArray(v.blocks) && v.blocks.every(block)
const snapshot = (v: unknown): v is RevisionSnapshot => record(v) && text(v.title) && text(v.summary) && Array.isArray(v.sections) && v.sections.every(section)
const detail = (v: unknown): v is RevisionDetail => record(v) && meta(v.meta) && snapshot(v.snapshot) && text(v.contentHash)
const page = (v: unknown): v is RevisionPage => record(v) && integer(v.total) && typeof v.upperRevisionNo === 'number' && Number.isInteger(v.upperRevisionNo)
  && v.upperRevisionNo >= -1 && nullableInteger(v.currentNo) && integer(v.rowVersion) && status(v.status) && Array.isArray(v.records) && v.records.every(meta)
const part = (v: unknown, scope: unknown) => v === null || v === undefined || (scope === 'block' ? block(v) : record(v) && text(v.title) && (scope === 'document' ? text(v.summary) : text(v.id) && text(v.caption)))
const change = (v: unknown): v is RevisionChange => record(v) && text(v.key) && ['document', 'section', 'block'].includes(String(v.scope))
  && text(v.sectionId) && text(v.sectionTitle) && text(v.beforeSectionId) && text(v.beforeSectionTitle) && Array.isArray(v.kinds)
  && v.kinds.every(kind => ['added', 'removed', 'modified', 'moved', 'formatted'].includes(String(kind)))
  && part(v.before, v.scope) && part(v.after, v.scope) && nullableInteger(v.beforeIndex) && nullableInteger(v.afterIndex)
const comparison = (v: unknown): v is RevisionComparison => record(v) && detail(v.from) && detail(v.to) && stats(v.stats) && integer(v.rowVersion) && Array.isArray(v.changes) && v.changes.every(change)
const version = (v: unknown): v is PrdDocVersion => snapshot(v) && record(v) && text(v.id) && text(v.productKey) && text(v.version)
  && status(v.status) && text(v.author) && integer(v.rowVersion)
const writeResult = (v: unknown): v is RevisionWriteResult => record(v) && version(v.version) && nullableInteger(v.revisionNo) && typeof v.changed === 'boolean'
function parse<T>(value: unknown, schema: (v: unknown) => v is T): T {
  if (!schema(value)) throw new Error('PRD_REVISION_INVALID_RESPONSE')
  return value
}
export function newPrdOperationId(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('')
}
export async function fetchRevisionVersion(key: string): Promise<PrdDocVersion> {
  return parse(await request.get(path(key), silent), version)
}
export async function fetchRevisions(key: string, query: RevisionQuery, signal?: AbortSignal): Promise<RevisionPage> {
  return parse(await request.get(`${path(key)}/revisions`, { ...silent, params: query, signal }), page)
}
export async function fetchRevision(key: string, no: number, signal?: AbortSignal): Promise<RevisionDetail> {
  return parse(await request.get(`${path(key)}/revisions/${no}`, { ...silent, signal }), detail)
}
export async function compareRevisions(key: string, from: number, to: number, signal?: AbortSignal): Promise<RevisionComparison> {
  return parse(await request.get(`${path(key)}/revisions/compare`, { ...silent, params: { from, to }, signal }), comparison)
}
export async function previewRevisionRestore(key: string, no: number): Promise<RevisionComparison> {
  return parse(await request.get(`${path(key)}/revisions/${no}/restore-preview`, silent), comparison)
}
export async function savePublishedContent(key: string, body: ContentSaveRequest): Promise<RevisionWriteResult> {
  return parse(await request.put(`${path(key)}/content`, body, silent), writeResult)
}
export async function restoreRevision(key: string, no: number, body: { expectedRowVersion: number; operationId: string; reason: string }): Promise<RevisionWriteResult> {
  return parse(await request.post(`${path(key)}/revisions/${no}/restore`, body, silent), writeResult)
}
