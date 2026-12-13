/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import type { ReactNode } from 'react'
import { decorationBoundaries, type SearchDecoration } from './decorations'

export function SearchHighlightSlice({ children, ranges, start, end }: {
  children: ReactNode; ranges: SearchDecoration[]; start: number; end: number
}) {
  const covering = ranges.filter(range => range.start <= start && range.end >= end)
  const range = covering.find(item => item.current) ?? covering[0]
  if (!range) return <span data-reader-start={start} data-reader-end={end}>{children}</span>
  const groups = (range.groups ?? []).filter(group => group.start <= start && group.end >= end)
  const group = groups[groups.length - 1]
  return <mark
    className={`prdr-search-highlight${range.current ? ' is-current' : ''}${group ? ` prdr-search-highlight--group-${(group.index - 1) % 4}` : ''}`}
    data-search-hit={range.hitId} data-reader-start={start} data-reader-end={end}
    data-search-groups={groups.length ? groups.map(item => item.index).join(',') : undefined}
    title={groups.length ? groups.map(item => `$${item.index}`).join(' · ') : undefined}
  >{children}</mark>
}

/** 片段、单元格、标题与批注共用；offset 是该片段在源文本中的 UTF-16 起点。 */
export function PrdSearchHighlightedText({ text, ranges = [], offset = 0 }: { text: string; ranges?: SearchDecoration[]; offset?: number }) {
  if (!ranges.length) return <>{text}</>
  const points = new Set([0, text.length])
  for (const range of decorationBoundaries(ranges)) {
    points.add(Math.max(0, Math.min(text.length, range.start - offset)))
    points.add(Math.max(0, Math.min(text.length, range.end - offset)))
  }
  const boundaries = [...points].sort((a, b) => a - b)
  return <>{boundaries.slice(0, -1).map((start, index) => {
    const end = boundaries[index + 1]
    return <SearchHighlightSlice key={`${start}:${end}`} ranges={ranges} start={start + offset} end={end + offset}>{text.slice(start, end)}</SearchHighlightSlice>
  })}</>
}
