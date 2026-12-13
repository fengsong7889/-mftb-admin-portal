/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * PrdBlock[] ⇄ ProseMirror 文档 双向适配器（M2）。
 *
 * 不变量（数据保真的核心，单测逐项守）：
 * 1. 块 id / 顺序 / 类型 / 文本原样保留；未修改块往返后与原块语义等价。
 * 2. 行内格式（formats 字符区间）与块内多行（text 里的 '\n'）双向可逆：
 *    导入时按 formats 边界切分并挂 marks，导出时按 marks 还原区间并 normalize。
 * 3. 两套列表表达分别还原：li 走块级 listKind（lists 恒空）；p/h3/quote 走行级 lists。
 * 4. math/table/image 原子块的 latex / rows / src+width+caption 存于 attrs，往返不变。
 * 5. 偏移一律按 UTF-16（JS string 索引）计，与前端批注、阅读页切分口径一致。
 *
 * 反复编辑不产生漂移：blocksToDoc∘docToBlocks 对已规范化的文档是幂等的（见 adapter.test.ts）。
 */
import type { Node as PMNode } from '@tiptap/pm/model'
import type { PrdBlock, PrdBlockType } from '../data'
import type {
  InlineStyle, PrdInlineColor, PrdInlineFormat, PrdInlineSize, PrdListLine,
} from '../inlineFormat'
import {
  boundaryPoints, formatsCovering, isEmptyStyle, mergeStyle, normalizeFormats, normalizeLists,
} from '../inlineFormat'
import type { PrdBlockKind, PrdLineList } from './schema'

/* ── PM JSON 结构（导入侧产出，交给 editor.setContent / schema.nodeFromJSON） ── */

export interface PMMarkJSON { type: string; attrs?: Record<string, unknown> }
export interface PMNodeJSON {
  type: string
  attrs?: Record<string, unknown>
  text?: string
  marks?: PMMarkJSON[]
  content?: PMNodeJSON[]
}

const TEXT_KINDS: PrdBlockType[] = ['p', 'h3', 'quote', 'li']

function styleToMarks(s: InlineStyle): PMMarkJSON[] {
  const marks: PMMarkJSON[] = []
  if (s.bold) marks.push({ type: 'bold' })
  if (s.italic) marks.push({ type: 'italic' })
  if (s.underline) marks.push({ type: 'underline' })
  if (s.color) marks.push({ type: 'color', attrs: { color: s.color } })
  if (s.size) marks.push({ type: 'size', attrs: { size: s.size } })
  return marks
}

/** 把 [ls,le) 一段纯文本按 formats 切成带 marks 的 text 节点（局部坐标做边界切分） */
function buildInline(text: string, formats: PrdInlineFormat[], ls: number, le: number): PMNodeJSON[] {
  const out: PMNodeJSON[] = []
  if (le <= ls) return out
  const lineLen = le - ls
  const ranges = formats
    .filter(f => f.end > ls && f.start < le)
    .map(f => ({ start: Math.max(f.start, ls) - ls, end: Math.min(f.end, le) - ls }))
  const pts = boundaryPoints(lineLen, ranges)
  for (let i = 0; i < pts.length - 1; i++) {
    const s = pts[i]
    const e = pts[i + 1]
    if (e <= s) continue
    const chunk = text.slice(ls + s, ls + e)
    if (!chunk) continue
    const style = mergeStyle(formatsCovering(formats, ls + s, ls + e))
    const node: PMNodeJSON = { type: 'text', text: chunk }
    const marks = styleToMarks(style)
    if (marks.length) node.marks = marks
    out.push(node)
  }
  return out
}

function textBlockToNode(b: PrdBlock): PMNodeJSON {
  const kind = b.type as PrdBlockKind
  const formats = normalizeFormats(b.formats ?? [], b.text.length)
  const lists = kind === 'li' ? [] : normalizeLists(b.lists ?? [], b.text.length)
  const lines = b.text.split('\n')
  const lineNodes: PMNodeJSON[] = []
  let ls = 0
  for (const line of lines) {
    const le = ls + line.length
    const ln: PMNodeJSON = { type: 'prdLine', content: buildInline(b.text, formats, ls, le) }
    if (kind !== 'li') {
      const hit = lists.find(l => l.start <= ls && l.end >= ls)
      if (hit) ln.attrs = { list: hit.kind }
    }
    lineNodes.push(ln)
    ls = le + 1 // 跳过 '\n'
  }
  const attrs: Record<string, unknown> = { blockId: b.id, kind }
  if (kind === 'li') attrs.listKind = b.listKind ?? 'ul'
  return { type: 'prdBlock', attrs, content: lineNodes }
}

function objectBlockToNode(b: PrdBlock): PMNodeJSON {
  if (b.type === 'math') {
    return { type: 'prdMath', attrs: { blockId: b.id, latex: b.text, mathDisplay: b.mathDisplay !== false } }
  }
  if (b.type === 'table') {
    return { type: 'prdTable', attrs: { blockId: b.id, rows: b.rows ?? [] } }
  }
  return {
    type: 'prdImage',
    attrs: { blockId: b.id, src: b.text, width: b.width ?? 100, caption: b.caption ?? '' },
  }
}

/** PrdBlock[] → PM 文档 JSON（空章节兜底一个空段落，避免 PM 空 doc 非法） */
export function blocksToDoc(blocks: PrdBlock[]): PMNodeJSON {
  const content = blocks.map(b => (TEXT_KINDS.includes(b.type) ? textBlockToNode(b) : objectBlockToNode(b)))
  if (content.length === 0) {
    content.push({ type: 'prdBlock', attrs: { blockId: '', kind: 'p' }, content: [{ type: 'prdLine', content: [] }] })
  }
  return { type: 'doc', content }
}

/* ── 导出侧：PM Node → PrdBlock[] ── */

function marksToStyle(marks: readonly { type: { name: string }; attrs: Record<string, any> }[]): InlineStyle {
  const s: InlineStyle = {}
  for (const m of marks) {
    switch (m.type.name) {
      case 'bold': s.bold = true; break
      case 'italic': s.italic = true; break
      case 'underline': s.underline = true; break
      case 'color': s.color = m.attrs.color as PrdInlineColor; break
      case 'size': s.size = m.attrs.size as PrdInlineSize; break
      default: break
    }
  }
  return s
}

function nodeToTextBlock(node: PMNode): PrdBlock {
  const kind = ((node.attrs.kind as PrdBlockKind) ?? 'p')
  const blockId = (node.attrs.blockId as string) ?? ''
  let text = ''
  const rawFormats: PrdInlineFormat[] = []
  const rawLists: PrdListLine[] = []
  let lineIdx = 0
  node.forEach(line => {
    if (lineIdx > 0) text += '\n'
    const lineStart = text.length
    line.forEach(inline => {
      if (!inline.isText) return // 本 schema 无非文本 inline
      const t = inline.text ?? ''
      if (!t) return
      const start = text.length
      text += t
      const style = marksToStyle(inline.marks)
      if (!isEmptyStyle(style)) rawFormats.push({ start, end: text.length, ...style })
    })
    if (kind !== 'li') {
      const list = line.attrs.list as PrdLineList | null
      if (list) rawLists.push({ start: lineStart, end: text.length, kind: list })
    }
    lineIdx++
  })
  const block: PrdBlock = { id: blockId, type: kind as PrdBlockType, text }
  if (kind === 'li') {
    // 阅读页对 li 缺省按 ul 渲染（存量数据大量不带 listKind），因此只在有序时写出，
    // 避免「只打开编辑页再保存」就给旧块批量补一个 ul（正文字节无谓漂移）
    if (node.attrs.listKind === 'ol') block.listKind = 'ol'
  } else {
    const lists = normalizeLists(rawLists, text.length)
    if (lists.length) block.lists = lists
  }
  const formats = normalizeFormats(rawFormats, text.length)
  if (formats.length) block.formats = formats
  return block
}

function nodeToObjectBlock(node: PMNode): PrdBlock {
  const id = (node.attrs.blockId as string) ?? ''
  if (node.type.name === 'prdMath') {
    // mathDisplay 缺省即 true（阅读页按 !== false 判定）：仅在显式 false 时写出，保持未改块字节稳定
    const block: PrdBlock = { id, type: 'math', text: (node.attrs.latex as string) ?? '' }
    if (node.attrs.mathDisplay === false) block.mathDisplay = false
    return block
  }
  if (node.type.name === 'prdTable') {
    return { id, type: 'table', text: '', rows: (node.attrs.rows as string[][]) ?? [] }
  }
  const block: PrdBlock = {
    id, type: 'image', text: (node.attrs.src as string) ?? '', width: (node.attrs.width as number) ?? 100,
  }
  const caption = node.attrs.caption as string
  if (caption) block.caption = caption
  return block
}

/** PM 文档 → PrdBlock[]（gapcursor 等辅助节点不产出块） */
export function docToBlocks(doc: PMNode): PrdBlock[] {
  const out: PrdBlock[] = []
  doc.forEach(node => {
    switch (node.type.name) {
      case 'prdBlock': out.push(nodeToTextBlock(node)); break
      case 'prdMath':
      case 'prdTable':
      case 'prdImage': out.push(nodeToObjectBlock(node)); break
      default: break
    }
  })
  return out
}
