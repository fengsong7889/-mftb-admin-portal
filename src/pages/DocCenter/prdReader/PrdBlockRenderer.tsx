/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { createElement, type CSSProperties, type ReactNode } from 'react'
import type { PrdAnnotation, PrdBlock } from './data'
import PrdFormula from './PrdFormula'
import PrdImage from './PrdImage'
import { boundaryPoints, formatsCovering, listKindAt, mergeStyle, normalizeFormats, normalizeLists } from './inlineFormat'
import { PrdSearchHighlightedText, SearchHighlightSlice } from './search/PrdSearchHighlight'
import { decorationBoundaries, decorationKey, type SearchDecoration, type SearchDecorations } from './search/decorations'

/** 同一渲染器供可见页、隐藏测量器和全文打印使用；测量/打印不传搜索装饰。 */
export function renderTableRows(block: PrdBlock, rowFrom: number, rowTo: number, key: string, decorations?: SearchDecorations) {
  const rows = block.rows ?? []
  const head = rows[0] ?? []
  const first = Math.max(1, rowFrom)
  const cellText = (text: string, row: number, col: number) => <PrdSearchHighlightedText text={text} ranges={decorations?.get(decorationKey('cell', { blockId: block.id, row, col }))} />
  return <table key={key} className="prdr-table" data-reader-block-id={block.id}>
    <thead><tr>{head.map((text, col) => <th key={col} data-reader-cell={`0:${col}`}>{cellText(text, 0, col)}</th>)}</tr></thead>
    <tbody>{rows.slice(first, rowTo).map((row, index) => <tr key={first + index}>{row.map((text, col) => <td key={col} data-reader-cell={`${first + index}:${col}`}>{cellText(text, first + index, col)}</td>)}</tr>)}</tbody>
  </table>
}
export function renderBlockNode(block: PrdBlock, inner: ReactNode, key: string, onImgLoad?: () => void, decorations?: SearchDecorations): ReactNode {
  const nodeProps = { 'data-reader-block-id': block.id }
  switch (block.type) {
    case 'h3': {
      const level = Number.isInteger(block.headingLevel) && block.headingLevel! >= 1 && block.headingLevel! <= 6 ? block.headingLevel! : 3
      return createElement(`h${level}`, { ...nodeProps, key, 'data-block-id': block.id, className: `prdr-heading prdr-heading--${level}` }, inner)
    }
    case 'p': return <p key={key} {...nodeProps} data-block-id={block.id}>{inner}</p>
    case 'li': return block.listKind === 'ol'
      ? <ol key={key} className="prdr-list-ol"><li {...nodeProps} data-block-id={block.id}>{inner}</li></ol>
      : <ul key={key}><li {...nodeProps} data-block-id={block.id}>{inner}</li></ul>
    case 'quote': return <div key={key} {...nodeProps} className="prdr-quote" data-block-id={block.id}>{inner}</div>
    case 'image': {
      const caption = decorations?.get(decorationKey('caption', { blockId: block.id })) ?? []
      const alt = decorations?.get(decorationKey('alt', { blockId: block.id })) ?? []
      const hits = [...caption, ...alt]
      const active = hits.find(hit => hit.current)
      return <figure key={key} {...nodeProps} className={`prdr-block-figure${hits.length ? ' prdr-search-object' : ''}${active ? ' is-current' : ''}`} data-search-hit={active?.hitId ?? hits[0]?.hitId} style={{ width: `${block.width ?? 100}%` }}>
        <PrdImage className="prdr-block-image" src={block.text} alt={block.alt || block.caption || '章節快照附圖'} onLoad={onImgLoad} />
        {block.caption ? <figcaption className="prdr-block-figcap"><PrdSearchHighlightedText text={block.caption} ranges={caption} /></figcaption> : null}
      </figure>
    }
    case 'table': return renderTableRows(block, 1, block.rows?.length ?? 1, key, decorations)
    case 'math': {
      const hits = [...decorations?.get(decorationKey('latex', { blockId: block.id })) ?? [], ...decorations?.get(decorationKey('mathText', { blockId: block.id })) ?? []]
      const active = hits.find(hit => hit.current)
      return <PrdFormula key={key} latex={block.text} display={block.mathDisplay !== false} readerBlockId={block.id} searchHitId={active?.hitId ?? hits[0]?.hitId} className={hits.length ? `prdr-search-object${active ? ' is-current' : ''}` : undefined} />
    }
    default: return null
  }
}

/** 格式、批注和搜索一次切片，任何装饰都不修改源 text 或字符偏移。 */
export function renderMarkedText(block: PrdBlock, anns: PrdAnnotation[], flashMark: string | null, onMark: (annId: string) => void, searchRanges: SearchDecoration[] = []) {
  const segs = anns.flatMap(annotation => annotation.segments.filter(segment => segment.blockId === block.id).map(segment => ({ ...segment, annId: annotation.id })))
  const fmts = normalizeFormats(block.formats ?? [], block.text.length)
  const lists = block.type === 'li' ? [] : normalizeLists(block.lists ?? [], block.text.length)
  if (!segs.length && !fmts.length && !lists.length && !searchRanges.length) {
    const lines = block.text.split('\n')
    let offset = 0
    return lines.length > 1 ? lines.map((text, index) => {
      const start = offset
      offset += text.length + 1
      return <span className="prdr-rline" key={index} data-reader-start={start} data-reader-end={start + text.length}>{text || <br />}</span>
    }) : block.text
  }
  const sorted = boundaryPoints(block.text.length, [...segs, ...fmts, ...decorationBoundaries(searchRanges)])
  const lines: { start: number; end: number; nodes: ReactNode[] }[] = []
  let cur: { start: number; end: number; nodes: ReactNode[] } = { start: 0, end: 0, nodes: [] }
  let key = 0
  for (let i = 0; i < sorted.length - 1; i++) {
    const start = sorted[i]
    const end = sorted[i + 1]
    if (end <= start) continue
    const covering = segs.find(segment => segment.start <= start && segment.end >= end)
    const style = mergeStyle(formatsCovering(fmts, start, end))
    const cls = style.size === 'sm' ? 'prdr-fs-sm' : style.size === 'lg' ? 'prdr-fs-lg' : ''
    const css: CSSProperties = {}
    if (style.color) css.color = `var(--${style.color})`
    if (style.bold) css.fontWeight = 600
    if (style.italic) css.fontStyle = 'italic'
    if (style.underline) css.textDecoration = 'underline'
    let offset = start
    block.text.slice(start, end).split('\n').forEach((part, index) => {
      if (index > 0) { lines.push(cur); offset++; cur = { start: offset, end: offset, nodes: [] } }
      if (!part) return
      const styled = cls || Object.keys(css).length ? <span className={cls || undefined} style={css}>{part}</span> : part
      const node = <SearchHighlightSlice key={`s${key++}`} ranges={searchRanges} start={offset} end={offset + part.length}>{styled}</SearchHighlightSlice>
      cur.nodes.push(covering ? <mark key={`m${key++}`} data-ann={covering.annId} className={`prdr-mark${flashMark === covering.annId ? ' is-flash' : ''}`} onClick={() => onMark(covering.annId)}>{node}</mark> : node)
      cur.end = offset + part.length
      offset += part.length
    })
  }
  lines.push(cur)
  let olCounter = 0
  return lines.map((line, index) => {
    const kind = listKindAt(lists, line.start)
    olCounter = kind === 'ol' ? olCounter + 1 : 0
    const body = line.nodes.length ? line.nodes : <br />
    if (kind) return <span className={`prdr-rline prdr-rline-${kind}`} key={index}>
      <span className={kind === 'ol' ? 'prdr-rline-no' : 'prdr-rline-dot'} aria-hidden="true">{kind === 'ol' ? `${olCounter}.` : '•'}</span>
      <span className="prdr-rline-body" data-reader-start={line.start} data-reader-end={line.end}>{body}</span>
    </span>
    return <span className="prdr-rline" key={index} data-reader-start={line.start} data-reader-end={line.end}>{body}</span>
  })
}
