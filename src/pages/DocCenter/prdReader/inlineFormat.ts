/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 段落行内格式（轻量富文本）：块模型不变，block.text 仍是纯文本，
 * 格式以「字符区间 + 样式」数组（PrdInlineFormat）旁路存储；列表编号以「行区间」
 * （PrdListLine）旁路存储。二者都不混入文本，划线批注偏移与版本 diff 零破坏。
 *
 * 编辑器 DOM 规范形：根下若干行 div（可带 data-list="ol|ul"），行内仅
 * span[data-b|data-u|data-color|data-size] + 文本；换行只由行 div 边界表达。
 * Enter 拆行（新行继承列表属性）、粘贴只取纯文本并按行拆分，DOM 恒为规范形，
 * 因此序列化无需容忍外部 HTML；编辑区样式由 CSS 直接命中 data-* 属性实时呈现。
 */

export type PrdInlineColor = 'danger' | 'info' | 'brand' | 'success' | 'warning' | 'purple'
export type PrdInlineSize = 'sm' | 'lg'
export type PrdListKind = 'ol' | 'ul'

export interface InlineStyle {
  bold?: boolean
  italic?: boolean
  underline?: boolean
  color?: PrdInlineColor
  size?: PrdInlineSize
}

/** 行内格式区间：[start, end) 作用于 block.text 的字符偏移 */
export interface PrdInlineFormat extends InlineStyle {
  start: number
  end: number
}

/** 列表行区间：[start, end) 为该行文字（不含换行符）的字符偏移 */
export interface PrdListLine {
  start: number
  end: number
  kind: PrdListKind
}

export const INLINE_COLOR_META: { key: PrdInlineColor; label: string }[] = [
  { key: 'danger', label: '紅 · 重點' },
  { key: 'info', label: '藍 · 說明' },
  { key: 'brand', label: '橙 · 品牌' },
  { key: 'success', label: '綠 · 通過' },
  { key: 'warning', label: '黃 · 注意' },
  { key: 'purple', label: '紫 · 特殊' },
]

export const INLINE_SIZE_META: { key: PrdInlineSize | 'md'; label: string }[] = [
  { key: 'sm', label: '小' },
  { key: 'md', label: '標準' },
  { key: 'lg', label: '大' },
]

export function isEmptyStyle(s: InlineStyle): boolean {
  return !s.bold && !s.italic && !s.underline && !s.color && !s.size
}

function styleKey(s: InlineStyle): string {
  return `${s.bold ? 1 : 0}|${s.italic ? 1 : 0}|${s.underline ? 1 : 0}|${s.color ?? ''}|${s.size ?? ''}`
}

/** 裁剪越界 / 丢弃空区间 / 合并首尾相接的同样式区间 */
export function normalizeFormats(formats: PrdInlineFormat[], textLen: number): PrdInlineFormat[] {
  const clipped = formats
    .map(f => ({ ...f, start: Math.max(0, Math.min(f.start, textLen)), end: Math.max(0, Math.min(f.end, textLen)) }))
    .filter(f => f.end > f.start && !isEmptyStyle(f))
    .sort((a, b) => a.start - b.start || a.end - b.end)
  const out: PrdInlineFormat[] = []
  for (const f of clipped) {
    const last = out[out.length - 1]
    if (last && last.end === f.start && styleKey(last) === styleKey(f)) last.end = f.end
    else out.push(f)
  }
  return out
}

/** 裁剪越界 / 丢弃空行区间 */
export function normalizeLists(lists: PrdListLine[], textLen: number): PrdListLine[] {
  return lists
    .map(l => ({ ...l, start: Math.max(0, Math.min(l.start, textLen)), end: Math.max(0, Math.min(l.end, textLen)) }))
    .filter(l => l.end > l.start && (l.kind === 'ol' || l.kind === 'ul'))
    .sort((a, b) => a.start - b.start)
}

/** 区间边界点集合（渲染分段用）：0 / 文本长 / 各区间端点 */
export function boundaryPoints(textLen: number, ranges: { start: number; end: number }[]): number[] {
  const pts = new Set<number>([0, textLen])
  for (const r of ranges) {
    pts.add(Math.max(0, Math.min(r.start, textLen)))
    pts.add(Math.max(0, Math.min(r.end, textLen)))
  }
  return [...pts].sort((a, b) => a - b)
}

/** 覆盖某区间的格式列表（调用方保证区间来自边界点切分） */
export function formatsCovering(formats: PrdInlineFormat[], s: number, e: number): PrdInlineFormat[] {
  return formats.filter(f => f.start <= s && f.end >= e)
}

/** 合并覆盖格式为单一样式（后写优先：数组序即应用序） */
export function mergeStyle(list: InlineStyle[]): InlineStyle {
  const out: InlineStyle = {}
  for (const s of list) {
    if (s.bold) out.bold = true
    if (s.italic) out.italic = true
    if (s.underline) out.underline = true
    if (s.color) out.color = s.color
    if (s.size) out.size = s.size
  }
  return out
}

/** 取某行起点命中的列表类型 */
export function listKindAt(lists: PrdListLine[], lineStart: number): PrdListKind | null {
  return lists.find(l => l.start <= lineStart && l.end >= lineStart)?.kind ?? null
}

/* ── 编辑器 DOM ↔ 区间模型 ── */

const MARK_ATTRS = ['b', 'i', 'u', 'color', 'size'] as const
export type MarkAttr = typeof MARK_ATTRS[number]

function styleToDataset(s: InlineStyle): Record<string, string> {
  const d: Record<string, string> = {}
  if (s.bold) d.b = '1'
  if (s.italic) d.i = '1'
  if (s.underline) d.u = '1'
  if (s.color) d.color = s.color
  if (s.size) d.size = s.size
  return d
}

/** 向容器追加一段文本（行内使用，不再产生 br：换行只由行 div 边界表达） */
function appendInlineText(parent: Node, chunk: string): void {
  if (chunk) parent.appendChild(document.createTextNode(chunk))
}

/** 由纯文本 + 行内区间 + 列表行构建编辑器初始 DOM（createElement/textContent，不拼 HTML 字符串） */
export function buildEditableFragment(text: string, formats: PrdInlineFormat[], lists: PrdListLine[] = []): DocumentFragment {
  const frag = document.createDocumentFragment()
  const normLists = normalizeLists(lists, text.length)
  const lines = text.split('\n')
  let lineStart = 0
  lines.forEach((line, li) => {
    const lineEnd = lineStart + line.length
    const div = document.createElement('div')
    const kind = listKindAt(normLists, lineStart)
    if (kind) div.dataset.list = kind
    const pts = boundaryPoints(line.length, formats.map(f => ({ start: f.start - lineStart, end: f.end - lineStart })))
      .map(p => Math.max(0, Math.min(p, line.length)))
    for (let i = 0; i < pts.length - 1; i++) {
      const s = pts[i]
      const e = pts[i + 1]
      if (e <= s) continue
      const chunk = line.slice(s, e)
      const style = mergeStyle(formatsCovering(formats, lineStart + s, lineStart + e))
      if (isEmptyStyle(style)) {
        appendInlineText(div, chunk)
      } else {
        const span = document.createElement('span')
        for (const [k, v] of Object.entries(styleToDataset(style))) span.dataset[k] = v
        appendInlineText(span, chunk)
        div.appendChild(span)
      }
    }
    if (!div.childNodes.length) div.appendChild(document.createElement('br'))
    frag.appendChild(div)
    lineStart = lineEnd + 1
    void li
  })
  return frag
}

interface TextUnit { node: Node; start: number; end: number; kind: 'text' | 'br' | 'nl' }

/** 文本单元流：text / 行内 br / 行 div 边界的虚拟换行（nl 的 node 即该行 div） */
function collectUnits(root: HTMLElement): { units: TextUnit[]; total: number } {
  const units: TextUnit[] = []
  let acc = 0
  const walkInline = (n: Node): void => {
    if (n.nodeType === Node.TEXT_NODE) {
      const len = (n.nodeValue ?? '').length
      units.push({ node: n, start: acc, end: acc + len, kind: 'text' })
      acc += len
      return
    }
    if (n.nodeType !== Node.ELEMENT_NODE) return
    if ((n as HTMLElement).tagName === 'BR') {
      units.push({ node: n, start: acc, end: acc + 1, kind: 'br' })
      acc += 1
      return
    }
    n.childNodes.forEach(walkInline)
  }
  const kids = [...root.childNodes]
  kids.forEach((child, i) => {
    if (child.nodeType === Node.TEXT_NODE || (child.nodeType === Node.ELEMENT_NODE && (child as HTMLElement).tagName === 'BR')) {
      walkInline(child)
      return
    }
    if (child.nodeType === Node.ELEMENT_NODE) {
      const isLine = (child as HTMLElement).tagName === 'DIV'
      child.childNodes.forEach(walkInline)
      if (isLine && i < kids.length - 1) {
        units.push({ node: child, start: acc, end: acc + 1, kind: 'nl' })
        acc += 1
      }
    }
  })
  return { units, total: acc }
}

function pointToOffset(root: HTMLElement, container: Node, offset: number): number {
  const { units, total } = collectUnits(root)
  if (container.nodeType === Node.TEXT_NODE) {
    const u = units.find(x => x.node === container)
    return u ? u.start + offset : total
  }
  const isBefore = (unitNode: Node): boolean => {
    let n: Node | null = unitNode
    while (n && n !== root) {
      const parent: Node | null = n.parentNode
      if (parent === container) return (Array.from(parent.childNodes) as Node[]).indexOf(n) < offset
      n = parent
    }
    return !!(container.compareDocumentPosition(unitNode) & Node.DOCUMENT_POSITION_PRECEDING)
  }
  let acc = 0
  for (const u of units) if (isBefore(u.node)) acc += u.end - u.start
  return acc
}

function offsetToPoint(root: HTMLElement, offset: number): { node: Node; offset: number } {
  const { units, total } = collectUnits(root)
  // 行边界：落在该行 div 的末尾（或下一行起点由 pass1 命中）
  for (const u of units) {
    if (u.kind === 'nl' && offset === u.start) {
      const div = u.node as HTMLElement
      return { node: div, offset: div.childNodes.length }
    }
  }
  // pass 1：边界优先落在单元起点（标记内部），避免恢复到标记外侧导致工具栏高亮丢失
  for (const u of units) {
    if (u.kind === 'br' && offset === u.start) {
      const parent = u.node.parentNode as Node
      return { node: parent, offset: (Array.from(parent.childNodes) as Node[]).indexOf(u.node) }
    }
    if (u.kind === 'text' && offset === u.start) return { node: u.node, offset: 0 }
  }
  // pass 2：单元内部
  for (const u of units) {
    if (u.kind === 'text' && offset > u.start && offset < u.end) return { node: u.node, offset: offset - u.start }
  }
  // 末尾
  if (offset >= total) {
    const lastDiv = [...root.childNodes].reverse().find(n => n.nodeType === Node.ELEMENT_NODE && (n as HTMLElement).tagName === 'DIV')
    if (lastDiv) return { node: lastDiv, offset: lastDiv.childNodes.length }
    return { node: root, offset: root.childNodes.length }
  }
  return { node: root, offset: root.childNodes.length }
}

function rangeAtOffsets(root: HTMLElement, start: number, end: number): Range {
  const a = offsetToPoint(root, start)
  const b = offsetToPoint(root, end)
  const r = document.createRange()
  r.setStart(a.node, a.offset)
  r.setEnd(b.node, b.offset)
  return r
}

/** 序列化编辑器 DOM → 纯文本 + 行内区间 + 列表行（行 div 边界记 '\n'） */
export function serializeEditable(root: HTMLElement): { text: string; formats: PrdInlineFormat[]; lists: PrdListLine[] } {
  let text = ''
  const rawFormats: PrdInlineFormat[] = []
  const rawLists: PrdListLine[] = []
  const walkInline = (node: Node, style: InlineStyle, skipBr = false): void => {
    if (node.nodeType === Node.TEXT_NODE) {
      const t = node.nodeValue ?? ''
      if (!t) return
      const start = text.length
      text += t
      if (!isEmptyStyle(style)) rawFormats.push({ start, end: text.length, ...style })
      return
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return
    const el = node as HTMLElement
    // 行 div 内的 <br> 只是空行/光标占位：换行一律由行边界表达，不计入文本
    if (el.tagName === 'BR') { if (!skipBr) text += '\n'; return }
    const next: InlineStyle = { ...style }
    if (el.dataset.b) next.bold = true
    if (el.dataset.i) next.italic = true
    if (el.dataset.u) next.underline = true
    if (el.dataset.color) next.color = el.dataset.color as PrdInlineColor
    if (el.dataset.size) next.size = el.dataset.size as PrdInlineSize
    // 容忍浏览器/历史遗留标记
    if (el.tagName === 'B' || el.tagName === 'STRONG') next.bold = true
    if (el.tagName === 'I' || el.tagName === 'EM') next.italic = true
    if (el.tagName === 'U') next.underline = true
    el.childNodes.forEach(c => walkInline(c, next, skipBr))
  }
  const kids = [...root.childNodes]
  kids.forEach((child, i) => {
    if (child.nodeType === Node.ELEMENT_NODE && (child as HTMLElement).tagName === 'DIV') {
      const el = child as HTMLElement
      const lineStart = text.length
      // 空行 div 的占位 <br> 不计入文本（换行只由行边界表达），避免尾部多出一个空行
      const onlyBr = child.childNodes.length === 1 && (child.firstChild as HTMLElement)?.tagName === 'BR'
      if (!onlyBr) child.childNodes.forEach(c => walkInline(c, {}, true))
      if (el.dataset.list) rawLists.push({ start: lineStart, end: text.length, kind: el.dataset.list as PrdListKind })
      if (i < kids.length - 1) text += '\n'
      return
    }
    walkInline(child, {})
    // 根级裸 br（历史 DOM）后补换行语义
    if (child.nodeType === Node.ELEMENT_NODE && (child as HTMLElement).tagName === 'BR' && i < kids.length - 1) text += ''
  })
  return { text, formats: normalizeFormats(rawFormats, text.length), lists: normalizeLists(rawLists, text.length) }
}

/** 选区锚点处的生效格式值（工具栏高亮 / 同值再点=取消 的判定依据） */
export function activeMark(root: HTMLElement, attr: MarkAttr): string | null {
  const sel = window.getSelection()
  if (!sel || sel.rangeCount === 0) return null
  let node: Node | null = sel.getRangeAt(0).startContainer
  if (node.nodeType !== Node.ELEMENT_NODE) node = node.parentElement
  const el = (node as HTMLElement | null)?.closest?.(`span[data-${attr}]`)
  if (!el || !root.contains(el)) return null
  return (el as HTMLElement).dataset[attr] ?? null
}

/** 选区/光标所在行 div（根的直接子级） */
function lineDivAt(root: HTMLElement, node: Node | null): HTMLElement | null {
  let n: HTMLElement | null = node && node.nodeType === Node.TEXT_NODE ? node.parentElement : node as HTMLElement | null
  while (n && n !== root) {
    if (n.parentNode === root && n.nodeType === Node.ELEMENT_NODE) return n
    n = n.parentElement
  }
  return null
}

/** 光标/选区所在行的列表类型（无则 null） */
export function activeLineList(root: HTMLElement): PrdListKind | null {
  const sel = window.getSelection()
  if (!sel || sel.rangeCount === 0) return null
  const line = lineDivAt(root, sel.getRangeAt(0).startContainer)
  if (!line) return null
  return (line.dataset.list as PrdListKind) ?? null
}

/** 切换光标/选区所在行的列表类型；同值再点取消 */
export function toggleLineList(root: HTMLElement, kind: PrdListKind): boolean {
  const sel = window.getSelection()
  if (!sel || sel.rangeCount === 0) return false
  const range = sel.getRangeAt(0)
  if (!root.contains(range.commonAncestorContainer)) return false
  // 跨行选区：覆盖到的每一行统一切换
  const start = pointToOffset(root, range.startContainer, range.startOffset)
  const end = pointToOffset(root, range.endContainer, range.endOffset)
  const lines = [...root.childNodes].filter(n => n.nodeType === Node.ELEMENT_NODE && (n as HTMLElement).tagName === 'DIV') as HTMLElement[]
  let cursor = 0
  let changed = false
  for (const line of lines) {
    const lineText = line.textContent ?? ''
    const ls = cursor
    const le = cursor + lineText.length
    cursor = le + 1
    if (le < start || ls > end) continue
    const had = (line.dataset.list as PrdListKind) ?? null
    const target = had === kind ? null : kind
    if (target) line.dataset.list = target
    else line.removeAttribute('data-list')
    changed = true
  }
  return changed
}

/**
 * 对当前选区应用/取消某个行内格式标记。
 * 先按字符偏移把选区与同属性旧标记求交，用 extractContents 在边界处拆分旧标记并剥掉交集部分
 * （选区完全落在标记内部时也能正确取消，不会嵌套累积）；目标值非空再包一层新 span。
 * 全程不拼 HTML；结束后按原偏移恢复选区。
 */
export function applyMark(root: HTMLElement, attr: MarkAttr, value: string | null): boolean {
  const sel = window.getSelection()
  if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return false
  const range = sel.getRangeAt(0)
  if (!root.contains(range.commonAncestorContainer)) return false
  const start = pointToOffset(root, range.startContainer, range.startOffset)
  const end = pointToOffset(root, range.endContainer, range.endOffset)
  if (end <= start) return false
  const current = activeMark(root, attr)
  const target = current === value ? null : value

  // 1) 剥离选区内的同属性旧标记（边界处自动拆分，保留选区外部分）。
  // 每轮重新查询活 DOM：上一轮拆分/重插会使旧引用失效，嵌套同属性标记逐轮剥净
  for (let guard = 0; guard < 64; guard++) {
    const sp = [...root.querySelectorAll(`span[data-${attr}]`)].find(el => {
      const ms = pointToOffset(root, el, 0)
      const me = pointToOffset(root, el, el.childNodes.length)
      return me > ms && ms < end && me > start
    })
    if (!sp) break
    const ms = pointToOffset(root, sp, 0)
    const me = pointToOffset(root, sp, sp.childNodes.length)
    const a = Math.max(start, ms)
    const b = Math.min(end, me)
    if (b <= a) break
    const r = rangeAtOffsets(root, a, b)
    const frag = r.extractContents()
    frag.querySelectorAll(`span[data-${attr}]`).forEach(x => x.replaceWith(...x.childNodes))
    // 整段剥净时壳已空（可能残留空文本节点，按 textContent 判空）：直接替换掉壳
    if ((sp.textContent ?? '') === '') sp.replaceWith(frag)
    else r.insertNode(frag)
  }
  // 2) 目标值非空 → 包裹选区
  if (target) {
    const r = rangeAtOffsets(root, start, end)
    const frag = r.extractContents()
    const wrap = document.createElement('span')
    wrap.dataset[attr] = target
    wrap.appendChild(frag)
    r.insertNode(wrap)
  }
  // 迭代清掉剥空后的残留 span（嵌套空壳一轮清不净），再合并相邻文本节点
  for (let i = 0; i < 32; i++) {
    const empty = [...root.querySelectorAll('span[data-b],span[data-i],span[data-u],span[data-color],span[data-size]')].filter(sp => (sp.textContent ?? '') === '')
    if (empty.length === 0) break
    empty.forEach(sp => sp.remove())
  }
  root.normalize()
  const restored = rangeAtOffsets(root, start, end)
  sel.removeAllRanges()
  sel.addRange(restored)
  return true
}

/** Enter：把当前行在光标处拆成两行，新行继承列表属性；空列表行回车退出列表 */
export function splitLine(root: HTMLElement): boolean {
  const sel = window.getSelection()
  if (!sel || sel.rangeCount === 0) return false
  const range = sel.getRangeAt(0)
  if (!root.contains(range.commonAncestorContainer)) return false
  const line = lineDivAt(root, range.startContainer)
  if (!line) return false
  const hadList = (line.dataset.list as PrdListKind) ?? null
  // 空列表行回车 = 退出列表（不再拆新行）
  if (hadList && (line.textContent ?? '') === '') {
    line.removeAttribute('data-list')
    return true
  }
  const newLine = document.createElement('div')
  if (hadList) newLine.dataset.list = hadList
  const tail = document.createRange()
  tail.setStart(range.startContainer, range.startOffset)
  tail.setEnd(line, line.childNodes.length)
  newLine.appendChild(tail.extractContents())
  if (!newLine.childNodes.length) newLine.appendChild(document.createElement('br'))
  if (!line.childNodes.length) line.appendChild(document.createElement('br'))
  root.insertBefore(newLine, line.nextSibling)
  const caret = document.createRange()
  caret.setStart(newLine, 0)
  caret.collapse(true)
  sel.removeAllRanges()
  sel.addRange(caret)
  return true
}

/** 粘贴纯文本：按行拆分插入（首行进当前行，其余行成新行 div），继承光标处格式上下文之外不加样式 */
export function pasteLines(root: HTMLElement, text: string): boolean {
  const sel = window.getSelection()
  if (!sel || sel.rangeCount === 0) return false
  const range = sel.getRangeAt(0)
  if (!root.contains(range.commonAncestorContainer)) return false
  range.deleteContents()
  const lines = text.split('\n')
  const line = lineDivAt(root, range.startContainer)
  const first = document.createTextNode(lines[0])
  range.insertNode(first)
  let anchor: Node = first
  let refLine: HTMLElement | null = line
  for (let i = 1; i < lines.length; i++) {
    const div = document.createElement('div')
    if (lines[i]) div.appendChild(document.createTextNode(lines[i]))
    else div.appendChild(document.createElement('br'))
    if (refLine) root.insertBefore(div, refLine.nextSibling)
    else root.appendChild(div)
    refLine = div
    anchor = div.lastChild ?? div
  }
  const caret = document.createRange()
  if (anchor.nodeType === Node.TEXT_NODE) caret.setStart(anchor, (anchor.nodeValue ?? '').length)
  else { caret.setStartAfter(anchor); }
  caret.collapse(true)
  sel.removeAllRanges()
  sel.addRange(caret)
  return true
}