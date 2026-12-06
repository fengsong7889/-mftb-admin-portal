/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import katex from 'katex'
import type { PrdAnnotation, PrdDocVersion } from '../data'
import { PrdSearchError, type ReaderAnchor, type SearchEntry, type SearchField, type SearchKind, type SearchProjection } from './types'

/** 非安全摘要只用于内存缓存失效；权限始终来自当前已授权的正文响应。 */
export function searchContentHash(value: string): string {
  let hash = 2166136261
  for (let i = 0; i < value.length; i++) hash = Math.imul(hash ^ value.charCodeAt(i), 16777619)
  return (hash >>> 0).toString(36)
}
export function documentRevision(version: PrdDocVersion): string {
  const projection = version.sections.map(section => [section.id, section.title, section.caption, section.figureAlt, !!(section.figure || section.figureImage),
    section.blocks.map(block => [block.id, block.type, block.type === 'image' ? '' : block.text, block.rows, block.caption, block.alt, block.headingLevel, block.lists])])
  return `${version.rowVersion ?? 0}:${searchContentHash(JSON.stringify([version.title, projection]))}`
}

/** 只读取 KaTeX 的 MathML 文本；源码 annotation 不能作为显示文本再索引一次。 */
export function formulaSearchText(latex: string): string | null {
  if (!latex.trim()) return ''
  try {
    const markup = katex.renderToString(latex, { output: 'mathml', throwOnError: true, trust: false, maxExpand: 1000, maxSize: 20, strict: 'ignore' })
    const doc = new DOMParser().parseFromString(markup, 'text/html')
    const root = doc.querySelector('math')
    if (!root) return null
    const read = (node: Element): string => {
      const tag = node.localName
      if (tag === 'annotation' || tag === 'annotation-xml') return ''
      if (['mi', 'mn', 'mtext'].includes(tag)) return node.textContent ?? ''
      if (tag === 'mo') return ` ${node.textContent ?? ''} `
      if (tag === 'mspace') return ' '
      const parts = [...node.children].map(read)
      if (tag === 'mfrac') return `${parts[0] ?? ''} / ${parts[1] ?? ''}`
      if (tag === 'msqrt') return `√(${parts.join('')})`
      return parts.join('')
    }
    return read(root).replace(/\s+/gu, ' ').trim()
  } catch {
    return null
  }
}
const pause = () => new Promise<void>(resolve => setTimeout(resolve, 0))

/** 输入是授权后的结构化数据；永不读取页面 DOM，也不传递任何图片地址给 Worker。 */
export async function buildSearchProjection(
  version: PrdDocVersion,
  annotations: PrdAnnotation[],
  signal?: AbortSignal,
  formulaCache = new Map<string, string | null>(),
): Promise<SearchProjection> {
  const entries: SearchEntry[] = []
  const revision = documentRevision(version)
  const failedFormulaIds: string[] = []
  const blocks = new Map<string, { sectionId: string; sectionIndex: number; path: string[]; order: number; title: string }>()
  const formulas: { latex: string; entry: SearchEntry }[] = []
  let order = 0
  const assertActive = () => { if (signal?.aborted) throw new PrdSearchError('cancelled') }
  const add = (text: string | undefined, field: SearchField, kind: SearchKind, anchor: ReaderAnchor, path: string[], title: string, sectionIndex: number, groupId: string, customOrder?: number) => {
    if (!text?.trim()) return null
    const id = JSON.stringify([version.id, anchor.sectionId, anchor.blockId, anchor.row, anchor.col, anchor.annotationId, anchor.replyId, field])
    const entry: SearchEntry = { id, groupId: `${version.id}:${groupId}`, kind, field, text, title, path, anchor, sectionIndex, order: customOrder ?? order++ }
    entries.push(entry)
    return entry
  }
  const firstSection = version.sections[0]?.id ?? ''
  add(version.title, 'documentTitle', 'title', { versionId: version.id, revision, sectionId: firstSection, targetKind: 'document' }, [], version.title, 0, 'document')
  for (const [sectionIndex, section] of version.sections.entries()) {
    assertActive()
    const base: ReaderAnchor = { versionId: version.id, revision, sectionId: section.id, targetKind: 'section' }
    const sectionPath = [version.title, section.title]
    add(section.title, 'sectionTitle', 'title', base, [version.title], section.title, sectionIndex, `section:${section.id}`)
    if (section.figure || section.figureImage) {
      const figureAnchor: ReaderAnchor = { ...base, targetKind: 'figure' }
      add(section.caption, 'figureCaption', 'image', figureAnchor, sectionPath, section.caption || section.title, sectionIndex, `figure:${section.id}`)
      if (section.figureAlt && section.figureAlt !== section.caption) add(section.figureAlt, 'figureAlt', 'image', figureAnchor, sectionPath, section.caption || section.title, sectionIndex, `figure:${section.id}`)
    }
    const headings: { level: number; title: string }[] = []
    for (const [blockIndex, block] of section.blocks.entries()) {
      if (blockIndex % 64 === 0) { assertActive(); await pause() }
      const anchor: ReaderAnchor = { ...base, targetKind: 'block', blockId: block.id }
      if (block.type === 'h3') {
        while (headings.length && headings[headings.length - 1].level >= (block.headingLevel ?? 3)) headings.pop()
      }
      const path = [...sectionPath, ...headings.map(heading => heading.title)]
      const title = block.type === 'h3' ? block.text : headings[headings.length - 1]?.title || section.title
      blocks.set(block.id, { sectionId: section.id, sectionIndex, path, order, title })
      if (block.type === 'table') {
        for (const [row, cells] of (block.rows ?? []).entries()) {
          for (const [col, cell] of cells.entries()) add(cell, 'cell', 'table', { ...anchor, targetKind: 'cell', row, col }, path, title, sectionIndex, `cell:${block.id}:${row}:${col}`)
        }
      } else if (block.type === 'image') {
        add(block.caption, 'caption', 'image', anchor, path, block.caption || title, sectionIndex, block.id)
        if (block.alt && block.alt !== block.caption) add(block.alt, 'alt', 'image', anchor, path, block.caption || title, sectionIndex, block.id)
      } else if (block.type === 'math') {
        add(block.text, 'latex', 'formula', anchor, path, title, sectionIndex, block.id)
        // 显示文本晚于源码补齐，但源顺序不因异步公式渲染而变化。
        const display = add(block.text, 'mathText', 'formula', anchor, path, title, sectionIndex, block.id)
        if (display) formulas.push({ latex: block.text, entry: display })
      } else {
        const kind: SearchKind = block.type === 'h3' ? 'title' : block.type === 'li' ? 'list' : block.type === 'quote' ? 'quote' : 'body'
        const entry = add(block.text, 'text', kind, anchor, path, title, sectionIndex, block.id)
        if (entry && block.type !== 'li' && block.lists?.length) entry.listRanges = block.lists.map(list => ({ start: list.start, end: list.end }))
      }
      if (block.type === 'h3') headings.push({ level: block.headingLevel ?? 3, title: block.text })
    }
  }
  for (const [index, formula] of formulas.entries()) {
    assertActive()
    if (index % 8 === 0) await pause()
    const key = formula.latex
    let value = formulaCache.get(key)
    if (value === undefined) {
      value = formulaSearchText(key)
      if (formulaCache.size >= 256) formulaCache.delete(formulaCache.keys().next().value!)
      formulaCache.set(key, value)
    }
    formula.entry.text = value ?? ''
    if (value === null) failedFormulaIds.push(formula.entry.anchor.blockId!)
  }
  for (const [annotationIndex, annotation] of annotations.entries()) {
    assertActive()
    if (annotation.versionId !== version.id) continue
    const segment = annotation.segments.find(item => blocks.has(item.blockId)) ?? annotation.segments[0]
    const owner = segment ? blocks.get(segment.blockId) : undefined
    const anchor: ReaderAnchor = { versionId: version.id, revision, sectionId: owner?.sectionId ?? firstSection, targetKind: 'annotation',
      blockId: segment?.blockId, start: segment?.start, end: segment?.end, annotationId: annotation.id }
    const path = owner?.path ?? [version.title]
    const annotationOrder = (owner?.order ?? order) + 0.5 + annotationIndex / Math.max(annotations.length, 1) * 0.4
    add(annotation.comment, 'comment', 'annotation', anchor, path, owner?.title ?? version.title, owner?.sectionIndex ?? 0, `annotation:${annotation.id}`, annotationOrder)
    annotation.replies.forEach((reply, index) => add(reply.text, 'reply', 'annotation', { ...anchor, replyId: reply.id }, path,
      owner?.title ?? version.title, owner?.sectionIndex ?? 0, `reply:${annotation.id}:${reply.id}`, annotationOrder + (index + 1) / (annotation.replies.length + 1) / Math.max(annotations.length, 1) * 0.1))
  }
  assertActive()
  const valid = entries.filter(entry => !!entry.text.trim())
  return { entries: valid, revision: `${revision}:${searchContentHash(JSON.stringify(annotations.map(annotation => [annotation.id, annotation.segments, annotation.comment, annotation.replies])))}`, failedFormulaIds }
}
