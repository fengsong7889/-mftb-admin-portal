/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 统一编辑器行为层（M2c/M3）：把 Word/Notion 式编辑语义落到本 schema 上。
 *
 * - Enter：在光标处把当前 prdBlock 拆成两个块（左保留 blockId，右得新 id）——块是编辑与批注的锚。
 * - Shift+Enter：块内软换行（拆 prdLine，导出为 text 里的 '\n'），保留「一块多行」能力。
 * - blockId 唯一化：拆分/粘贴会复制 attrs 导致重复 id，用 appendTransaction 事后扫描去重，
 *   避免手工算拆分后新块位置（易错）。空 id 也在此补发。
 * - 块级命令：类型切换、插入对象、增/删/移块，全部走事务，纳入统一历史。
 */
import { Extension } from '@tiptap/core'
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state'
import type { Editor } from '@tiptap/core'
import type { PrdBlockKind, PrdLineList } from './schema'

/** 生成稳定且足够唯一的块 id（与既有 PrdEdit 生成口径一致） */
export function newBlockId(prefix = 'blk'): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
}

/** 找到选区所在 prdBlock 的深度（找不到返回 -1） */
function blockDepthOf($from: { depth: number; node: (d: number) => { type: { name: string } } }): number {
  for (let d = $from.depth; d > 0; d--) {
    if ($from.node(d).type.name === 'prdBlock') return d
  }
  return -1
}

/** 顶层块（doc 直接子节点）范围：返回 [start, end) 与该块在 doc 中的下标 */
function topBlockRangeAt(doc: any, pos: number): { from: number; to: number; index: number } | null {
  let index = 0
  let found: { from: number; to: number; index: number } | null = null
  doc.forEach((node: any, offset: number) => {
    const from = offset
    const to = offset + node.nodeSize
    if (found) return
    if (pos >= from && pos < to) found = { from, to, index }
    index++
  })
  return found
}

/** Enter：拆分当前 prdBlock（穿透 prdLine + prdBlock 两层） */
export function splitPrdBlock(editor: Editor): boolean {
  const { state, view } = editor
  const { tr, selection } = state
  const { $from } = selection
  const bd = blockDepthOf($from)
  if (bd < 0) return false
  const depth = $from.depth - bd + 1 // 2：同时拆 prdLine 与 prdBlock
  const pos = $from.pos
  tr.split(pos, depth)
  const mapped = tr.mapping.map(pos, 1)
  tr.setSelection(TextSelection.near(tr.doc.resolve(mapped)))
  tr.scrollIntoView()
  view.dispatch(tr)
  return true
}

/** Shift+Enter：块内软换行（只拆 prdLine，同一 prdBlock 内新增一行） */
export function softBreakLine(editor: Editor): boolean {
  const { state, view } = editor
  const { tr, selection } = state
  const { $from } = selection
  const bd = blockDepthOf($from)
  if (bd < 0) return false
  const depth = $from.depth - bd // 1：只拆 prdLine
  if (depth < 1) return false
  const pos = $from.pos
  tr.split(pos, depth)
  const mapped = tr.mapping.map(pos, 1)
  tr.setSelection(TextSelection.near(tr.doc.resolve(mapped)))
  view.dispatch(tr)
  return true
}

/** 切换当前 prdBlock 的类型（p/h3/quote/li）；进出 li 时同步块级 listKind */
export function setBlockKind(editor: Editor, kind: PrdBlockKind): boolean {
  const { state, view } = editor
  const { tr, selection } = state
  const { $from } = selection
  const bd = blockDepthOf($from)
  if (bd < 0) return false
  const pos = $from.before(bd)
  const node = tr.doc.nodeAt(pos)
  if (!node) return false
  const attrs: Record<string, any> = { ...node.attrs, kind }
  if (kind === 'li') {
    if (!attrs.listKind) attrs.listKind = 'ul'
  } else {
    attrs.listKind = null
  }
  tr.setNodeMarkup(pos, undefined, attrs)
  view.dispatch(tr)
  return true
}

/** 顶层块的绝对节点位置清单（setNodeMarkup / nodeAt 用的「节点位置」= 首子节点位置 - 1；
 *  Node.forEach 回调给的是相对 content 的偏移，直接 1+offset 会命中块**内部**的子节点） */
function topNodePositions(doc: any): number[] {
  const out: number[] = []
  let pos = 0
  for (let i = 0; i < doc.childCount; i++) { out.push(pos); pos += doc.child(i).nodeSize }
  return out
}

/** li 块级列表标记切换（ol/ul）：跨块选区时把选区**触及的所有 li 块**一并切换。
 *  只改锚点块会让用户选了三行点一下只变一行，与工具栏其他跨块命令不一致 */
export function setBlockListKind(editor: Editor, kind: PrdLineList): boolean {
  const { state, view } = editor
  const { tr, selection } = state
  const { $from, $to } = selection
  if (blockDepthOf($from) < 0) return false
  let touched = 0
  const tops = topNodePositions(state.doc)
  for (let i = 0; i < state.doc.childCount; i++) {
    const node = state.doc.child(i)
    if (node.attrs.kind !== 'li') continue
    // node 占据绝对区间 [tops[i]+1, tops[i]+nodeSize)；折叠光标时多放一个
    // 单位，否则「光标在末行行首」（p === 块尾）会漏判
    const from = tops[i] + 1
    const to = from + node.nodeSize
    if ($from.pos === $to.pos) {
      if (!($from.pos >= from && $from.pos < to + 1)) continue
    } else if (to <= $from.pos || from >= $to.pos) continue
    tr.setNodeMarkup(tops[i], undefined, { ...node.attrs, listKind: kind })
    touched += 1
  }
  if (!touched) return false
  view.dispatch(tr)
  return true
}

/** 当前光标所在行的列表标记（用于工具栏高亮） */
export function activeLineList(editor: Editor): PrdLineList | null {
  const { state } = editor
  const { $from } = state.selection
  for (let d = $from.depth; d > 0; d--) {
    if ($from.node(d).type.name === 'prdLine') return ($from.node(d).attrs.list as PrdLineList) ?? null
  }
  return null
}

/** 非 li 文本块：切换光标所在行的行级列表标记（同值再点取消） */
export function toggleLineList(editor: Editor, kind: PrdLineList): boolean {
  const { state, view } = editor
  const { tr, selection } = state
  const { $from } = selection
  let linePos = -1
  let lineNode: any = null
  for (let d = $from.depth; d > 0; d--) {
    if ($from.node(d).type.name === 'prdLine') { linePos = $from.before(d); lineNode = $from.node(d); break }
  }
  if (linePos < 0 || !lineNode) return false
  const next = lineNode.attrs.list === kind ? null : kind
  tr.setNodeMarkup(linePos, undefined, { ...lineNode.attrs, list: next })
  view.dispatch(tr)
  return true
}

/** 在当前选区之后插入一个原子对象块（math/table/image） */
export function insertObjectAfterSelection(
  editor: Editor,
  type: 'prdMath' | 'prdTable' | 'prdImage',
  attrs: Record<string, unknown>,
): boolean {
  const { state, view } = editor
  const { tr, selection } = state
  const nodeType = state.schema.nodes[type]
  if (!nodeType) return false
  const node = nodeType.create({ blockId: newBlockId(type === 'prdMath' ? 'math' : type === 'prdTable' ? 'tbl' : 'img'), ...attrs })
  // 插到当前顶层块之后
  const range = topBlockRangeAt(tr.doc, selection.$from.pos)
  const at = range ? range.to : selection.to
  tr.insert(at, node)
  tr.setSelection(TextSelection.near(tr.doc.resolve(at + node.nodeSize)))
  tr.scrollIntoView()
  view.dispatch(tr)
  return true
}

/** 在当前块之后插入一个新的空文本块并聚焦 */
export function insertTextBlockAfter(editor: Editor, kind: PrdBlockKind, listKind?: PrdLineList): boolean {
  const { state, view } = editor
  const { tr, selection } = state
  const blockType = state.schema.nodes.prdBlock
  const lineType = state.schema.nodes.prdLine
  if (!blockType || !lineType) return false
  const attrs: Record<string, unknown> = { blockId: newBlockId(), kind, listKind: kind === 'li' ? (listKind ?? 'ul') : null }
  const line = lineType.create({ list: null })
  const block = blockType.create(attrs, [line])
  const range = topBlockRangeAt(tr.doc, selection.$from.pos)
  const at = range ? range.to : selection.to
  tr.insert(at, block)
  tr.setSelection(TextSelection.near(tr.doc.resolve(at + 1)))
  tr.scrollIntoView()
  view.dispatch(tr)
  return true
}

/** 删除光标所在的顶层块（对象块或空文本块）；非空文本块交给默认删除语义 */
export function deleteTopBlock(editor: Editor): boolean {
  const { state, view } = editor
  const { tr, selection } = state
  const range = topBlockRangeAt(tr.doc, selection.$from.pos)
  if (!range) return false
  tr.delete(range.from, range.to)
  tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(range.from, tr.doc.content.size))))
  view.dispatch(tr)
  return true
}

/** 顶层块（doc 直接子节点）列表：节点 + 起止位置。
 *  这里的 from/to 是「减去文档起始边界」的相对坐标（off 从 0 累加），与
 *  moveTopBlockBefore 的落点/锚点算术成套，两边必须保持一致，
 *  单独把起点改成 1 会让「下移一格」算成无操作 */
function topBlocks(doc: any): { node: any; from: number; to: number }[] {
  const out: { node: any; from: number; to: number }[] = []
  let off = 0
  doc.forEach((n: any) => { out.push({ node: n, from: off, to: off + n.nodeSize }); off += n.nodeSize })
  return out
}

/** 当前选区所在顶层块的下标。
 *  用 ResolvedPos.index(0) 直接取「文档第几个子节点」，不靠区间包含心算：
 *  选区落在 atom 对象块（公式/表格/图片）时 $from 就在文档层，旧的区间判定
 *  会把首块左侧边界算成 -1，导致对象块/首块的手柄不渲染、无法上移下移删除 */
export function activeTopIndex(editor: Editor): number {
  const { selection, doc } = editor.state
  const $from = selection.$from
  if ($from.depth === 0) {
    // 边界位置（0 / content.size）没有父链，index(0) 会抛；夹到有效区间
    const pos = Math.min(Math.max($from.pos, 1), doc.content.size)
    try {
      return doc.resolve(pos).index(0)
    } catch {
      return -1
    }
  }
  try {
    return doc.resolve($from.before(1)).index(0)
  } catch {
    return -1
  }
}

/** 把 fromIndex 块移动到 beforeIndex 之前（均为**删除前**坐标）；相邻/相同视为无操作。
 *  两段都在同一份原坐标上算：先按原坐标删源块，再把原坐标的落点减掉一个源块长度
 *  （目标在源之后才会重叠，目标在源之前不受影响）。
 *  ⚠ 不要改成 `tr.doc.content.size` 当「末尾落点」：顶层最后一个节点的 to 不可解析，
 *  content.size 会落在最后一块内部；调用方必须保证 beforeIndex <= length（末尾 = length） */
export function moveTopBlockBefore(editor: Editor, fromIndex: number, beforeIndex: number): boolean {
  if (fromIndex < 0 || beforeIndex < 0) return false
  const { state, view } = editor
  const tops = topBlocks(state.doc)
  if (fromIndex >= tops.length) return false
  if (beforeIndex === fromIndex || beforeIndex === fromIndex + 1) return false
  const src = tops[fromIndex]
  let targetFrom = beforeIndex >= tops.length ? state.doc.content.size : tops[beforeIndex].from
  // 源在目标之前：删除源后目标位置前移一个源块长度
  if (beforeIndex > fromIndex) targetFrom -= src.node.nodeSize
  const tr = state.tr.delete(src.from, src.to)
  tr.insert(targetFrom, src.node)
  view.dispatch(tr)
  return true
}

/** 上移/下移光标所在的顶层块一格 */
export function moveTopBlock(editor: Editor, dir: -1 | 1): boolean {
  const tops = topBlocks(editor.state.doc)
  const i = activeTopIndex(editor)
  if (i < 0) return false
  if (dir === -1 && i === 0) return false
  if (dir === 1 && i === tops.length - 1) return false
  // 下移：插到 i+2 之前（= 越过下一块）；上移：插到 i-1 之前（= 与上一块互换）。
  // 两者都落在 [0, length] 内，不得超出（超界会被当成「移到末尾」）
  const target = dir === -1 ? i - 1 : i + 2
  return moveTopBlockBefore(editor, i, target)
}

/** blockId 唯一化插件：拆分/粘贴复制 attrs 造成的重复（或空）id 事后补发新 id */
export const PrdBlockIdUniqueness = Extension.create({
  name: 'prdBlockIdUniqueness',
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('prdBlockIdUniqueness'),
        appendTransaction(_trs, _oldState, newState) {
          const seen = new Set<string>()
          const fixes: { pos: number; id: string }[] = []
          newState.doc.descendants((node, pos) => {
            if (node.type.name !== 'prdBlock') return
            const id = node.attrs.blockId as string
            if (!id || seen.has(id)) fixes.push({ pos, id: newBlockId() })
            else seen.add(id)
          })
          if (!fixes.length) return null
          const tr = newState.tr
          for (const f of fixes) {
            const n = tr.doc.nodeAt(f.pos)
            if (n) tr.setNodeMarkup(f.pos, undefined, { ...n.attrs, blockId: f.id })
          }
          tr.setMeta('addToHistory', false) // id 修补不单独占一步撤销
          return tr
        },
      }),
    ]
  },
})

/** Enter / Shift+Enter 键位绑定（挂在编辑器的输入规则扩展上） */
export const PrdKeymap = Extension.create({
  name: 'prdKeymap',
  addKeyboardShortcuts() {
    return {
      Enter: () => splitPrdBlock(this.editor),
      'Shift-Enter': () => softBreakLine(this.editor),
    }
  },
})

/** 供工具栏读取：当前选区生效的行内标记状态 */
export interface ToolbarActive {
  bold: boolean
  italic: boolean
  underline: boolean
  color: string | null
  size: string | null
  kind: PrdBlockKind | null
  listKind: PrdLineList | null
  lineList: PrdLineList | null
  isText: boolean
}

export function readToolbarActive(editor: Editor | null): ToolbarActive {
  const empty: ToolbarActive = {
    bold: false, italic: false, underline: false, color: null, size: null,
    kind: null, listKind: null, lineList: null, isText: false,
  }
  if (!editor) return empty
  const attrs = editor.getAttributes('prdBlock')
  const kind = (attrs.kind as PrdBlockKind) ?? null
  const isText = editor.isActive('prdBlock')
  return {
    bold: editor.isActive('bold'),
    italic: editor.isActive('italic'),
    underline: editor.isActive('underline'),
    color: (editor.getAttributes('color').color as string) ?? null,
    size: (editor.getAttributes('size').size as string) ?? null,
    kind: isText ? kind : null,
    listKind: isText && kind === 'li' ? ((attrs.listKind as PrdLineList) ?? 'ul') : null,
    lineList: isText && kind !== 'li' ? activeLineList(editor) : null,
    isText,
  }
}
