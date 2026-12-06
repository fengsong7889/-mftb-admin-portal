/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 对象块的 React NodeView（M2c）：把公式/表格/图片作为「内嵌对象」融入连续正文。
 *
 * - 三者均为 atom 节点（contentEditable=false），复用既有业务组件，不重造轮子：
 *   公式复用 PrdFormula(KaTeX) 渲染 + PrdMathEditor(MathLive) 编辑弹窗（灰度期回退口径，
 *   M3 可换内联激活）；表格复用 PrdTableEditor 受控网格；图片复用 PrdImage。
 * - 数据存于节点 attrs，经 updateAttributes 写回，纳入编辑器统一事务与历史。
 * - 空公式保存等价删除该块（与 PrdEdit 既有口径一致）。
 */
import { useEffect, useState } from 'react'
import { Input, Select } from 'antd'
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from '@tiptap/react'
import Document from '@tiptap/extension-document'
import Gapcursor from '@tiptap/extension-gapcursor'
import History from '@tiptap/extension-history'
import Text from '@tiptap/extension-text'
import PrdFormula from '../PrdFormula'
import PrdImage from '../PrdImage'
import PrdMathEditor from '../PrdMathEditor'
import PrdTableEditor from '../PrdTableEditor'
import {
  BoldMark, ColorMark, ItalicMark, PrdBlockNode, PrdImageNode, PrdLineNode, PrdMathNode,
  PrdTableNode, SizeMark, UnderlineMark,
} from './schema'
import { PrdBlockIdUniqueness, PrdKeymap } from './behavior'

/* ── 公式 NodeView ── */
/** 已经自动弹过编辑窗的空公式节点：按 PM 节点对象身份记账。
 *  不能用 useState(!latex) 判定「是否新建」——撤销/重做会让 NodeView 重新挂载，
 *  空 latex 又被当成新建，导致「插入→取消→撤銷」时节点复活且弹窗自动重开（实测 3/3 必现）。 */
const openedMathNodes = new WeakSet<object>()
function MathNodeView({ node, updateAttributes, deleteNode, selected }: NodeViewProps) {
  const latex = (node.attrs.latex as string) ?? ''
  const display = node.attrs.mathDisplay !== false
  const isNewEmpty = !latex && !openedMathNodes.has(node)
  const [editing, setEditing] = useState(isNewEmpty)
  useEffect(() => {
    // 只在首次挂载判定：已有内容的公式再挂载也不自动弹窗（点预览才编辑）
    if (isNewEmpty) openedMathNodes.add(node)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const close = () => {
    // 空公式取消 ≡ 从未写入：从台账移除，下次重新插入仍能自动进编辑态
    if (!(node.attrs.latex as string)?.trim()) openedMathNodes.delete(node)
    setEditing(false)
  }
  return (
    <NodeViewWrapper className="prdr-pm-math" data-selected={selected ? 'true' : undefined}>
      <div
        className="prdr-edit-math-preview" role="button" tabIndex={0}
        onClick={() => setEditing(true)}
        onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setEditing(true) } }}
      >
        {latex
          ? <PrdFormula latex={latex} display={display} />
          : <span className="prdr-edit-math-empty">空公式 · 點擊編輯寫入 LaTeX 或選內置模板</span>}
        <span className="prdr-edit-math-edit-hint">編輯</span>
      </div>
      <PrdMathEditor
        open={editing}
        latex={latex}
        onCancel={() => { if (!latex.trim()) deleteNode(); else close() }}
        onOk={v => {
          if (!v.trim()) deleteNode()
          else updateAttributes({ latex: v })
          close()
        }}
      />
    </NodeViewWrapper>
  )
}

/* ── 表格 NodeView ── */
function TableNodeView({ node, updateAttributes, selected }: NodeViewProps) {
  const rows = (node.attrs.rows as string[][]) ?? []
  return (
    <NodeViewWrapper className="prdr-pm-table" data-selected={selected ? 'true' : undefined}>
      <PrdTableEditor rows={rows} onChange={r => updateAttributes({ rows: r })} />
    </NodeViewWrapper>
  )
}

/* ── 图片 NodeView ── */
const WIDTH_OPTIONS = [{ value: 100, label: '寬 100%' }, { value: 75, label: '寬 75%' }, { value: 50, label: '寬 50%' }]
function ImageNodeView({ node, updateAttributes, selected }: NodeViewProps) {
  const src = (node.attrs.src as string) ?? ''
  const width = (node.attrs.width as number) ?? 100
  const caption = (node.attrs.caption as string) ?? ''
  return (
    <NodeViewWrapper className="prdr-pm-image" data-selected={selected ? 'true' : undefined}>
      <PrdImage className="prdr-pm-image-img" src={src} alt={caption || '快照附圖'} style={{ width: `${width}%` }} />
      {selected && (
        <div className="prdr-edit-img-meta">
          <Input
            size="small" value={caption} placeholder="圖注（來源 / 說明）" maxLength={80}
            onChange={e => updateAttributes({ caption: e.target.value })}
          />
          <Select
            size="small" value={width} style={{ width: 92, flex: 'none' }}
            onChange={v => updateAttributes({ width: v })} options={WIDTH_OPTIONS}
          />
        </div>
      )}
    </NodeViewWrapper>
  )
}

/* ── 带 NodeView 的原子块扩展 ── */
export const PrdMathNodeView = PrdMathNode.extend({ addNodeView: () => ReactNodeViewRenderer(MathNodeView) })
export const PrdTableNodeView = PrdTableNode.extend({ addNodeView: () => ReactNodeViewRenderer(TableNodeView) })
export const PrdImageNodeView = PrdImageNode.extend({ addNodeView: () => ReactNodeViewRenderer(ImageNodeView) })

/** 编辑器实际使用的扩展集合（schema 结构与纯 schema.ts 一致，NodeView 只影响视图不影响 schema） */
export const prdEditorReactExtensions = [
  Document,
  Text,
  PrdBlockNode,
  PrdLineNode,
  BoldMark,
  ItalicMark,
  UnderlineMark,
  ColorMark,
  SizeMark,
  PrdMathNodeView,
  PrdTableNodeView,
  PrdImageNodeView,
  History,
  Gapcursor,
  PrdBlockIdUniqueness,
  PrdKeymap,
]
