/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import type { ReaderAnchor, SearchField, SearchRange, SearchResponse } from './types'

export interface SearchDecoration extends SearchRange { hitId: string; current: boolean }
export type SearchDecorations = Map<string, SearchDecoration[]>
export function decorationKey(field: SearchField, anchor: Partial<ReaderAnchor>): string {
  if (field === 'documentTitle') return JSON.stringify([field, anchor.versionId])
  if (['sectionTitle', 'figureCaption', 'figureAlt'].includes(field)) return JSON.stringify([field, anchor.sectionId])
  if (field === 'comment' || field === 'reply') return JSON.stringify([field, anchor.annotationId, anchor.replyId])
  return JSON.stringify([field, anchor.blockId, anchor.row, anchor.col])
}
export function buildSearchDecorations(response: SearchResponse, activeId?: string): SearchDecorations {
  const decorations: SearchDecorations = new Map()
  for (const occurrence of response.occurrences) {
    const key = decorationKey(occurrence.field, occurrence.anchor)
    const list = decorations.get(key) ?? []
    list.push({ ...occurrence.range, hitId: occurrence.id, current: occurrence.id === activeId })
    decorations.set(key, list)
  }
  return decorations
}
export function decorationBoundaries(ranges: SearchDecoration[]): { start: number; end: number }[] {
  return ranges.flatMap(range => [range, ...(range.groups ?? [])])
}
