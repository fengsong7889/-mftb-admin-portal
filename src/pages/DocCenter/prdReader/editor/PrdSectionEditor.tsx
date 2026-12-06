/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 章节级统一编辑器宿主（M2c/M3）。
 *
 * 一个章节 = 一个 Tiptap 实例（编辑期真源为 PM 文档），持久化真源仍是 PrdBlock[]：
 * onUpdate 时 docToBlocks 回吐给父组件（PrdEdit）用于保存；父组件的 blocks 变化不反灌编辑器
 * （编辑器挂载后即为该章节的唯一编辑真源，靠外层 key=sectionId 在切章时重建）。
 *
 * 块的移动/删除通过「浮动块手柄」实现：手柄跟随当前光标所在顶层块，hover/聚焦时于左侧 gutter 显现，
 * 含拖拽 grip + ⋯ 菜单（上移/下移/删除），取代此前每块右侧常驻的 ↑↓🗑。所有块操作走事务，纳入统一撤销栈。
 */
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { Dropdown, Modal, Tooltip, type MenuProps } from 'antd'
import { ArrowDownOutlined, ArrowUpOutlined, DeleteOutlined, EllipsisOutlined, HolderOutlined } from '@ant-design/icons'
import { EditorContent, useEditor, type Editor } from '@tiptap/react'
import type { PrdBlock } from '../data'
import { blocksToDoc, docToBlocks } from './adapter'
import { prdEditorReactExtensions } from './ObjectNodeViews'
import {
  activeTopIndex, deleteTopBlock, insertObjectAfterSelection, moveTopBlock, moveTopBlockBefore,
} from './behavior'
import PrdEditorToolbar from './PrdEditorToolbar'

export interface PrdSectionEditorHandle {
  /** 异步上传/快照完成后，把图片插入到当前光标所在块之后 */
  insertImage: (src: string, width?: number, caption?: string) => void
  focus: () => void
}

interface PrdSectionEditorProps {
  initialBlocks: PrdBlock[]
  onChange: (blocks: PrdBlock[]) => void
  /** 点击图片按钮：父组件走文件选择 + 上传，完成后调 handle.insertImage */
  onRequestImage: () => void
  /** 点击快照按钮：父组件打开页面快照弹窗，完成后调 handle.insertImage */
  onRequestSnapshot: () => void
}

interface HandlePos { top: number; index: number }

/** 顶层块的真实 DOM：NodeView 会把 wrapper 多套一层，故从 PM 位置取节点再回溯到
 *  view.dom 的直接子节点；atom 块的 domAtPos 不可靠，这里按「下标 → children[i]」直取 */
function editorChild(ed: Editor, index: number): HTMLElement | null {
  const kids = Array.from(ed.view.dom.children) as HTMLElement[]
  return kids[index] ?? null
}

const PrdSectionEditor = forwardRef<PrdSectionEditorHandle, PrdSectionEditorProps>(
  function PrdSectionEditor({ initialBlocks, onChange, onRequestImage, onRequestSnapshot }, ref) {
    const containerRef = useRef<HTMLDivElement | null>(null)
    const onChangeRef = useRef(onChange)
    onChangeRef.current = onChange
    const [handle, setHandle] = useState<HandlePos | null>(null)
    const [dragIndex, setDragIndex] = useState<number | null>(null)
    const [dropHint, setDropHint] = useState<{ index: number; top: number } | null>(null)
    const [, setTick] = useState(0)

    const editor = useEditor({
      extensions: prdEditorReactExtensions,
      content: blocksToDoc(initialBlocks) as any,
      editorProps: { attributes: { class: 'prdr-pm' } },
      onUpdate: ({ editor: ed }) => { onChangeRef.current(docToBlocks(ed.state.doc)) },
      onTransaction: () => { setTick(t => t + 1) },
    }, [])

    /* 手柄定位：先算光标所在**顶层块下标**，再按下标取编辑器直接子节点量偏移。
     * 不能走 view.domAtPos 向上回溯：选区落在 atom 对象块（公式/表格/图片）时它返回
     * 编辑器根 DIV 或 shadow 内节点，回溯不到 view.dom 的直接子节点 → 手柄不渲染，
     * 导致对象块无法上移/下移/删除/拖拽（实测三类对象块均复现）。 */
    const updateHandle = useCallback((ed: Editor | null) => {
      const container = containerRef.current
      if (!ed || ed.isDestroyed || !container) { setHandle(null); return }
      try {
        const index = activeTopIndex(ed)
        const el = index >= 0 ? editorChild(ed, index) : null
        if (!el) { setHandle(null); return }
        const cRect = container.getBoundingClientRect()
        const eRect = el.getBoundingClientRect()
        setHandle({ top: eRect.top - cRect.top, index })
      } catch {
        setHandle(null)
      }
    }, [])

    useEffect(() => {
      if (!editor) return
      const raf = () => requestAnimationFrame(() => updateHandle(editor))
      raf()
      editor.on('selectionUpdate', raf)
      editor.on('transaction', raf)
      return () => { editor.off('selectionUpdate', raf); editor.off('transaction', raf) }
    }, [editor, updateHandle])

    useImperativeHandle(ref, () => ({
      insertImage: (src, width = 100, caption = '') => {
        if (!editor) return
        insertObjectAfterSelection(editor, 'prdImage', { src, width, caption })
      },
      focus: () => editor?.commands.focus(),
    }), [editor])

    /* 拖拽重排：grip 拖动 → 容器按 Y 落点算目标 index + 落点线 top → moveTopBlockBefore */
    const computeDrop = (clientY: number): { index: number; top: number } => {
      const container = containerRef.current
      if (!editor || !container) return { index: 0, top: 0 }
      const cRect = container.getBoundingClientRect()
      const children = Array.from(editor.view.dom.children) as HTMLElement[]
      for (let i = 0; i < children.length; i++) {
        const r = children[i].getBoundingClientRect()
        if (clientY < r.top + r.height / 2) return { index: i, top: r.top - cRect.top }
      }
      const last = children[children.length - 1]
      return { index: children.length, top: last ? last.getBoundingClientRect().bottom - cRect.top : 0 }
    }
    const onDragOver = (e: React.DragEvent) => {
      if (dragIndex == null) return
      e.preventDefault()
      e.dataTransfer.dropEffect = 'move'
      setDropHint(computeDrop(e.clientY))
    }
    const onDrop = (e: React.DragEvent) => {
      if (dragIndex == null || !editor) return
      e.preventDefault()
      const { index } = computeDrop(e.clientY)
      moveTopBlockBefore(editor, dragIndex, index)
      setDragIndex(null)
      setDropHint(null)
    }

    /* 刪除块要二次确认：块内可能写着整段正文。
     * 不能用 Popconfirm 包住同一个按钮：它与 Dropdown 争同一个 children 的 ref，
     * 且菜单点击会同批次触发 Dropdown onOpenChange(false) 把 confirmDelete 又抹回 false，
     * 实测结果是「点刪除既不出确认框也不删块」的死控件。Modal.confirm 走静态 API，
     * 不依赖触发元素存活，也不会被弹层联动关掉 */
    const confirmDeleteBlock = useCallback((ed: Editor) => {
      Modal.confirm({
        title: '刪除這個內容塊？',
        className: 'custom-confirm-modal',
        icon: <div className="confirm-icon-wrapper confirm-icon-wrapper--danger"><span className="confirm-icon-text">!</span></div>,
        content: <div className="confirm-info-card"><div className="confirm-info-row"><span>刪除後可用工具欄「撤銷」找回，不影響其他內容。</span></div></div>,
        okText: '刪除',
        okButtonProps: { danger: true },
        cancelText: '取消',
        onOk: () => { deleteTopBlock(ed) },
      })
    }, [])

    const handleMenu: MenuProps = {
      items: [
        { key: 'up', icon: <ArrowUpOutlined />, label: '上移', disabled: (handle?.index ?? 0) === 0 },
        { key: 'down', icon: <ArrowDownOutlined />, label: '下移', disabled: !editor || (handle?.index ?? 0) >= editor.state.doc.childCount - 1 },
        { type: 'divider' as const },
        { key: 'del', icon: <DeleteOutlined />, label: '刪除', danger: true },
      ],
      onClick: ({ key, domEvent }) => {
        domEvent.stopPropagation()
        if (!editor) return
        if (key === 'up') moveTopBlock(editor, -1)
        else if (key === 'down') moveTopBlock(editor, 1)
        // 刪除走二次确认（见 confirmDeleteBlock）
        else if (key === 'del') confirmDeleteBlock(editor)
      },
    }

    return (
      <div className="prdr-section-editor">
        <PrdEditorToolbar editor={editor} onRequestImage={onRequestImage} onRequestSnapshot={onRequestSnapshot} />
        <div className="prdr-pm-container" ref={containerRef} onDragOver={onDragOver} onDrop={onDrop}>
          <EditorContent editor={editor} className="prdr-pm-content" />
          {dropHint && (
            <div className="prdr-pm-dropline" style={{ top: dropHint.top }} aria-hidden="true" />
          )}
          {handle && (
            <span className="prdr-pm-handle" style={{ top: handle.top }}>
              <Tooltip title="拖拽調整順序">
                <span
                  className="prdr-edit-block-grip" draggable
                  onDragStart={e => { e.dataTransfer.effectAllowed = 'move'; setDragIndex(handle.index) }}
                  onDragEnd={() => { setDragIndex(null); setDropHint(null) }}
                >
                  <HolderOutlined />
                </span>
              </Tooltip>
              <Dropdown trigger={['click']} menu={handleMenu}>
                <button type="button" className="prdr-edit-block-more" aria-label="塊操作" onClick={e => e.stopPropagation()}>
                  <EllipsisOutlined />
                </button>
              </Dropdown>
            </span>
          )}
        </div>
      </div>
    )
  },
)

export default PrdSectionEditor
