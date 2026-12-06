/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
export const SEARCH_KINDS = ['title', 'body', 'list', 'quote', 'table', 'formula', 'image', 'annotation'] as const
export type SearchKind = typeof SEARCH_KINDS[number]
export type SearchField = 'documentTitle' | 'sectionTitle' | 'text' | 'cell' | 'caption' | 'alt' | 'figureCaption' | 'figureAlt' | 'latex' | 'mathText' | 'comment' | 'reply'
export type MatchMethod = 'literal' | 'tokens' | 'pinyin' | 'fuzzyPinyin' | 'glob' | 'regex'
export type SearchSort = 'chapter' | 'relevance' | 'type' | 'count'
export type SearchErrorCode = 'syntax' | 'queryTooLong' | 'tooComplex' | 'wildcardOnly' | 'positiveTermRequired' | 'timeout' | 'regexUnavailable' | 'workerUnavailable' | 'cancelled'

/** 内容身份与排版分开；所有字符范围都是原文 UTF-16 [start,end)。 */
export interface ReaderAnchor {
  versionId: string
  revision: string
  sectionId: string
  targetKind: 'document' | 'section' | 'block' | 'cell' | 'figure' | 'annotation'
  blockId?: string
  row?: number
  col?: number
  start?: number
  end?: number
  annotationId?: string
  replyId?: string
}
export interface TextRange { start: number; end: number }
export interface SearchRange extends TextRange {
  method: MatchMethod
  groups?: (TextRange & { index: number })[]
}
export interface SearchEntry {
  id: string
  groupId: string
  kind: SearchKind
  field: SearchField
  text: string
  title: string
  path: string[]
  anchor: ReaderAnchor
  sectionIndex: number
  order: number
  /** 段落内的行级列表仍按原块索引，分类时使用命中偏移判定。 */
  listRanges?: TextRange[]
}
export interface SearchOptions {
  query: string
  mode: 'plain' | 'regex'
  caseSensitive: boolean
  fuzzy: boolean
  kinds: SearchKind[]
  /** 为空数组表示全文；章节选择使用稳定 id，不随预览改变。 */
  sectionIds: string[]
  sort: SearchSort
}
export const DEFAULT_SEARCH_OPTIONS: SearchOptions = {
  query: '', mode: 'plain', caseSensitive: false, fuzzy: true, kinds: [], sectionIds: [], sort: 'chapter',
}
export const MAX_SEARCH_MATCHES = 10_000
export const MAX_QUERY_LENGTH = 512
export const REGEX_TIMEOUT_MS = 500
export interface SearchFieldMatch { entry: SearchEntry; ranges: SearchRange[] }
export interface SearchResult {
  id: string
  kind: SearchKind
  title: string
  path: string[]
  anchor: ReaderAnchor
  fields: SearchFieldMatch[]
  count: number
  score: number
  order: number
}
export interface SearchOccurrence {
  id: string
  resultId: string
  entryId: string
  field: SearchField
  anchor: ReaderAnchor
  range: SearchRange
}
export interface SearchResponse {
  results: SearchResult[]
  occurrences: SearchOccurrence[]
  groupTotal: number
  occurrenceTotal: number
  fullTextTotal: number
  truncated: boolean
  zeroWidthSkipped: number
}
export const emptySearchResponse = (): SearchResponse => ({
  results: [], occurrences: [], groupTotal: 0, occurrenceTotal: 0, fullTextTotal: 0, truncated: false, zeroWidthSkipped: 0,
})
export class PrdSearchError extends Error {
  constructor(public readonly code: SearchErrorCode, public readonly position?: number) {
    // 错误不携带搜索词或正文，避免进入日志与错误上报。
    super(code)
    this.name = 'PrdSearchError'
  }
}
export interface SearchProjection {
  entries: SearchEntry[]
  revision: string
  failedFormulaIds: string[]
}
export type SearchWorkerRequest =
  | { type: 'index'; revision: string; entries: SearchEntry[] }
  | { type: 'search'; revision: string; sequence: number; options: SearchOptions }
export type SearchWorkerResponse =
  | { type: 'ready'; revision: string }
  | { type: 'result'; revision: string; sequence: number; response: SearchResponse }
  | { type: 'error'; revision: string; sequence: number; code: SearchErrorCode; position?: number }
