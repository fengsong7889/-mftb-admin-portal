/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 需求文档统一编辑器 · 约束 ProseMirror schema（M2）。
 *
 * 设计目标：既能承载「连续编辑」（跨块选区、统一事务与历史），又能与既有 PrdBlock
 * 存储模型无损双向映射——持久化真源仍是 PrdBlock[]，编辑期真源是本 schema 的 PM 文档。
 *
 * 节点映射（与 data.ts 的 PrdBlock 一一对应）：
 * - prdBlock：一个文本块（kind = p / h3 / quote / li），含 1..n 个 prdLine；
 *   attrs.blockId 稳定贯穿拆合，attrs.listKind 仅对 li 生效（块级列表标记）。
 * - prdLine：prdBlock 内的一行；attrs.list 为行级列表标记（仅 p/h3/quote 使用）。
 *   → 一个 PrdBlock 的 text 用 '\n' 连接各行；lists（行区间）由各 prdLine.list 还原。
 * - prdMath / prdTable / prdImage：原子块（atom），data 存于 attrs，由 NodeView 渲染。
 *
 * marks 对应 PrdInlineFormat 的字段：bold / italic / underline / color / size，
 * 与 inlineFormat.ts 的 data-* 口径一致，编辑器与阅读页共用同一套语义。
 *
 * 为什么不用 StarterKit：它带来标准 heading/list/paragraph 结构，无法携带 blockId、
 * 也表达不了「一个块内混排普通行与列表行」这一既有模型，强行套用会丢字段或重排旧正文。
 */
import { Mark, Node, mergeAttributes } from '@tiptap/core'
import Document from '@tiptap/extension-document'
import Gapcursor from '@tiptap/extension-gapcursor'
import History from '@tiptap/extension-history'
import Text from '@tiptap/extension-text'

export type PrdBlockKind = 'p' | 'h3' | 'quote' | 'li'
export type PrdLineList = 'ol' | 'ul'

/** 文本块：一个 PrdBlock（p/h3/quote/li）= 一个 prdBlock 节点，内含 1..n 行 */
export const PrdBlockNode = Node.create({
  name: 'prdBlock',
  group: 'block',
  content: 'prdLine+',
  defining: true,
  addAttributes() {
    return {
      blockId: {
        default: '',
        parseHTML: el => el.getAttribute('data-block-id') ?? '',
        renderHTML: a => ({ 'data-block-id': a.blockId }),
      },
      kind: {
        default: 'p' as PrdBlockKind,
        parseHTML: el => (el.getAttribute('data-kind') as PrdBlockKind) ?? 'p',
        renderHTML: a => ({ 'data-kind': a.kind }),
      },
      // 块级列表标记：仅 li 使用（ol/ul）；其余 kind 恒为 null
      listKind: {
        default: null as PrdLineList | null,
        parseHTML: el => el.getAttribute('data-listkind') as PrdLineList | null,
        renderHTML: a => (a.listKind ? { 'data-listkind': a.listKind } : {}),
      },
    }
  },
  parseDOM() {
    return [{ tag: 'div.prdr-pm-block' }]
  },
  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { class: 'prdr-pm-block' }), 0]
  },
})

/** 行：prdBlock 内一行；list 为行级列表标记（仅 p/h3/quote 用） */
export const PrdLineNode = Node.create({
  name: 'prdLine',
  content: 'inline*',
  addAttributes() {
    return {
      list: {
        default: null as PrdLineList | null,
        parseHTML: el => el.getAttribute('data-list') as PrdLineList | null,
        renderHTML: a => (a.list ? { 'data-list': a.list } : {}),
      },
    }
  },
  parseDOM() {
    return [{ tag: 'div.prdr-pm-line' }]
  },
  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { class: 'prdr-pm-line' }), 0]
  },
})

/* ── 行内格式 marks（与 inlineFormat.ts 的 data-* 口径一致） ── */

export const BoldMark = Mark.create({
  name: 'bold',
  parseDOM() {
    return [{ tag: 'span[data-b]' }, { tag: 'strong' }]
  },
  renderHTML() {
    return ['span', { 'data-b': '1' }, 0]
  },
})

export const ItalicMark = Mark.create({
  name: 'italic',
  parseDOM() {
    return [{ tag: 'span[data-i]' }, { tag: 'em' }]
  },
  renderHTML() {
    return ['span', { 'data-i': '1' }, 0]
  },
})

export const UnderlineMark = Mark.create({
  name: 'underline',
  parseDOM() {
    return [{ tag: 'span[data-u]' }, { tag: 'u' }]
  },
  renderHTML() {
    return ['span', { 'data-u': '1' }, 0]
  },
})

export const ColorMark = Mark.create({
  name: 'color',
  addAttributes() {
    return {
      color: {
        default: 'info',
        parseHTML: el => el.getAttribute('data-color') ?? 'info',
        renderHTML: a => ({ 'data-color': a.color }),
      },
    }
  },
  parseDOM() {
    return [{ tag: 'span[data-color]' }]
  },
  renderHTML({ HTMLAttributes }) {
    return ['span', HTMLAttributes, 0]
  },
})

export const SizeMark = Mark.create({
  name: 'size',
  addAttributes() {
    return {
      size: {
        default: 'lg',
        parseHTML: el => el.getAttribute('data-size') ?? 'lg',
        renderHTML: a => ({ 'data-size': a.size }),
      },
    }
  },
  parseDOM() {
    return [{ tag: 'span[data-size]' }]
  },
  renderHTML({ HTMLAttributes }) {
    return ['span', HTMLAttributes, 0]
  },
})

/* ── 原子对象块（math / table / image）：data 存 attrs，NodeView 在 M2c 接入渲染 ── */

export const PrdMathNode = Node.create({
  name: 'prdMath',
  group: 'block',
  atom: true,
  selectable: true,
  draggable: true,
  addAttributes() {
    return {
      blockId: { default: '', renderHTML: () => ({}) },
      latex: { default: '', renderHTML: () => ({}) },
      mathDisplay: { default: true, renderHTML: () => ({}) },
    }
  },
  parseDOM() {
    return [{ tag: 'div[data-prd-math]' }]
  },
  renderHTML() {
    return ['div', { 'data-prd-math': '' }]
  },
})

export const PrdTableNode = Node.create({
  name: 'prdTable',
  group: 'block',
  atom: true,
  selectable: true,
  draggable: true,
  addAttributes() {
    return {
      blockId: { default: '', renderHTML: () => ({}) },
      rows: { default: [] as string[][], renderHTML: () => ({}) },
    }
  },
  parseDOM() {
    return [{ tag: 'div[data-prd-table]' }]
  },
  renderHTML() {
    return ['div', { 'data-prd-table': '' }]
  },
})

export const PrdImageNode = Node.create({
  name: 'prdImage',
  group: 'block',
  atom: true,
  selectable: true,
  draggable: true,
  addAttributes() {
    return {
      blockId: { default: '', renderHTML: () => ({}) },
      src: { default: '', renderHTML: () => ({}) },
      width: { default: 100, renderHTML: () => ({}) },
      caption: { default: '', renderHTML: () => ({}) },
    }
  },
  parseDOM() {
    return [{ tag: 'div[data-prd-image]' }]
  },
  renderHTML() {
    return ['div', { 'data-prd-image': '' }]
  },
})

/** 统一编辑器扩展集合（Document 默认 content='block+'，四个块节点均属 group:'block'） */
export const prdEditorExtensions = [
  Document,
  Text,
  PrdBlockNode,
  PrdLineNode,
  BoldMark,
  ItalicMark,
  UnderlineMark,
  ColorMark,
  SizeMark,
  PrdMathNode,
  PrdTableNode,
  PrdImageNode,
  History,
  Gapcursor,
]
