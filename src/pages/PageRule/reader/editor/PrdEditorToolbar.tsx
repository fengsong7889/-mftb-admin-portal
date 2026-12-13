/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 全局工具栏（编辑器驱动版，M2c）。视觉沿用 M1 外壳（同一套 .prdr-edit-toolbar / .prdr-rte-* 类），
 * 命令层从「下发到活动块句柄」换成「直接操作 Tiptap 编辑器实例」——因此天然获得跨块选区、
 * 统一撤销栈与斜体能力。父组件（PrdSectionEditor）每次事务都重渲染，故 readToolbarActive 恒取到最新状态。
 */
import { useEffect, useState } from 'react'
import { Button, Dropdown, Popover, Select, Tooltip } from 'antd'
import {
  BoldOutlined, CameraOutlined, FunctionOutlined, ItalicOutlined, OrderedListOutlined,
  PictureOutlined, PlusOutlined, RedoOutlined, TableOutlined, UnderlineOutlined, UndoOutlined,
  UnorderedListOutlined,
} from '@ant-design/icons'
import type { Editor } from '@tiptap/react'
import { INLINE_COLOR_META, INLINE_SIZE_META, type PrdListKind } from '../inlineFormat'
import { TableSizePicker } from '../PrdTableEditor'
import { emptyTableRows } from '../prdTable'
import {
  insertObjectAfterSelection, insertTextBlockAfter, readToolbarActive, setBlockKind,
  setBlockListKind, toggleLineList,
} from './behavior'
import type { PrdBlockKind } from './schema'

const BLOCK_TYPE_OPTIONS: { value: PrdBlockKind; label: string }[] = [
  { value: 'p', label: '段落' },
  { value: 'h3', label: '標題' },
  { value: 'li', label: '列表' },
  { value: 'quote', label: '引用' },
]

interface PrdEditorToolbarProps {
  editor: Editor | null
  onRequestImage: () => void
  onRequestSnapshot: () => void
}

export default function PrdEditorToolbar({ editor, onRequestImage, onRequestSnapshot }: PrdEditorToolbarProps) {
  const [tableOpen, setTableOpen] = useState(false)
  /* 表格尺寸浮层要能 Esc 关闭：antd Popover 默认只处理自身键盘态，焦点仍在触发钮上时
   * React 合成事件拿不到（弹层是 portal），故挂 document 监听 */
  useEffect(() => {
    if (!tableOpen) return undefined
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setTableOpen(false) }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [tableOpen])
  const a = readToolbarActive(editor)
  const isText = a.isText
  const listActive: PrdListKind | null = a.kind === 'li' ? a.listKind : a.lineList

  const run = (fn: (ed: Editor) => void) => { if (editor) fn(editor) }
  const toggleMark = (name: string) => run(ed => ed.chain().focus().toggleMark(name).run())
  const toggleColor = (color: string) => run(ed => {
    if (a.color === color) ed.chain().focus().unsetMark('color').run()
    else ed.chain().focus().setMark('color', { color }).run()
  })
  const toggleSize = (size: string | null) => run(ed => {
    if (!size) ed.chain().focus().unsetMark('size').run()
    else ed.chain().focus().setMark('size', { size }).run()
  })
  const applyList = (kind: PrdListKind) => run(ed => {
    if (a.kind === 'li') setBlockListKind(ed, kind)
    else toggleLineList(ed, kind)
  })

  return (
    // 工具栏 mousedown 阻止默认：点击按钮不夺走编辑器选区
    <div className="prdr-edit-toolbar" onMouseDown={e => e.preventDefault()}>
      <Select
        size="small"
        className="prdr-edit-toolbar-type"
        value={isText && a.kind ? a.kind : undefined}
        placeholder="塊類型"
        disabled={!isText}
        onChange={v => run(ed => setBlockKind(ed, v as PrdBlockKind))}
        options={BLOCK_TYPE_OPTIONS}
      />
      <span className="prdr-rte-sep" />

      <Tooltip title="加粗">
        <button type="button" aria-label="加粗" disabled={!isText}
          className={`prdr-rte-btn${a.bold ? ' is-on' : ''}`} onClick={() => toggleMark('bold')}>
          <BoldOutlined />
        </button>
      </Tooltip>
      <Tooltip title="斜體">
        <button type="button" aria-label="斜體" disabled={!isText}
          className={`prdr-rte-btn${a.italic ? ' is-on' : ''}`} onClick={() => toggleMark('italic')}>
          <ItalicOutlined />
        </button>
      </Tooltip>
      <Tooltip title="下劃線">
        <button type="button" aria-label="下劃線" disabled={!isText}
          className={`prdr-rte-btn${a.underline ? ' is-on' : ''}`} onClick={() => toggleMark('underline')}>
          <UnderlineOutlined />
        </button>
      </Tooltip>
      <span className="prdr-rte-sep" />

      <Tooltip title={a.kind === 'li' ? '整塊設為有序編號列表（1.）' : '有序編號（1. 2. 3.）'}>
        <button type="button" aria-label="有序編號" disabled={!isText}
          className={`prdr-rte-btn${listActive === 'ol' ? ' is-on' : ''}`} onClick={() => applyList('ol')}>
          <OrderedListOutlined />
        </button>
      </Tooltip>
      <Tooltip title={a.kind === 'li' ? '整塊設為無序圓點列表（•）' : '無序圓點（•）'}>
        <button type="button" aria-label="無序圓點" disabled={!isText}
          className={`prdr-rte-btn${listActive === 'ul' ? ' is-on' : ''}`} onClick={() => applyList('ul')}>
          <UnorderedListOutlined />
        </button>
      </Tooltip>
      <span className="prdr-rte-sep" />

      <span className="prdr-rte-colors">
        {INLINE_COLOR_META.map(c => (
          <Tooltip key={c.key} title={c.label}>
            <button type="button" aria-label={`文字顏色：${c.label}`} disabled={!isText}
              className={`prdr-rte-color${a.color === c.key ? ' is-on' : ''}`}
              style={{ background: `var(--${c.key})` }} onClick={() => toggleColor(c.key)} />
          </Tooltip>
        ))}
      </span>
      <span className="prdr-rte-sep" />

      <span className="prdr-rte-sizes">
        {INLINE_SIZE_META.map(s => (
          <Tooltip key={s.key} title={`字號：${s.label}`}>
            <button type="button" aria-label={`字號：${s.label}`} disabled={!isText}
              className={`prdr-rte-btn prdr-rte-size-btn${(a.size ?? 'md') === s.key ? ' is-on' : ''}`}
              onClick={() => toggleSize(s.key === 'md' ? null : s.key)}>
              {s.label}
            </button>
          </Tooltip>
        ))}
      </span>

      <span className="prdr-edit-toolbar-spacer" />

      <Dropdown
        trigger={['click']}
        menu={{
          items: [
            { key: 'p', label: '段落' },
            { key: 'h3', label: '標題' },
            { key: 'ol', icon: <OrderedListOutlined />, label: '有序編號列表' },
            { key: 'ul', icon: <UnorderedListOutlined />, label: '無序圓點列表' },
            { key: 'quote', label: '引用' },
          ],
          onClick: ({ key }) => run(ed => {
            if (key === 'ol' || key === 'ul') insertTextBlockAfter(ed, 'li', key as PrdListKind)
            else insertTextBlockAfter(ed, key as PrdBlockKind)
          }),
        }}
      >
        <Button size="small" icon={<PlusOutlined />} disabled={!editor}>新增塊</Button>
      </Dropdown>
      <span className="prdr-rte-sep" />

      <Tooltip title="插入公式">
        <Button size="small" type="text" aria-label="插入公式" disabled={!editor} icon={<FunctionOutlined />}
          onClick={() => run(ed => insertObjectAfterSelection(ed, 'prdMath', { latex: '', mathDisplay: true }))} />
      </Tooltip>
      <Popover
        open={tableOpen}
        onOpenChange={setTableOpen}
        trigger="click"
        placement="bottomRight"
        destroyOnHidden
        content={<TableSizePicker onOk={size => { setTableOpen(false); run(ed => insertObjectAfterSelection(ed, 'prdTable', { rows: emptyTableRows(size) })) }} />}
      >
        <Tooltip title="插入表格">
          <Button size="small" type="text" aria-label="插入表格" disabled={!editor} icon={<TableOutlined />} />
        </Tooltip>
      </Popover>
      <Tooltip title="插入圖片">
        <Button size="small" type="text" aria-label="插入圖片" disabled={!editor} icon={<PictureOutlined />} onClick={onRequestImage} />
      </Tooltip>
      <Tooltip title="截取業務頁面作為附圖">
        <Button size="small" type="text" aria-label="插入頁面快照" disabled={!editor} icon={<CameraOutlined />} onClick={onRequestSnapshot} />
      </Tooltip>
      <span className="prdr-rte-sep" />

      <Tooltip title="撤銷">
        <Button size="small" type="text" aria-label="撤銷" disabled={!editor?.can().undo()} icon={<UndoOutlined />}
          onClick={() => run(ed => ed.chain().focus().undo().run())} />
      </Tooltip>
      <Tooltip title="重做">
        <Button size="small" type="text" aria-label="重做" disabled={!editor?.can().redo()} icon={<RedoOutlined />}
          onClick={() => run(ed => ed.chain().focus().redo().run())} />
      </Tooltip>
    </div>
  )
}
