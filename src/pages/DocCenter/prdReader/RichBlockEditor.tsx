/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 段落轻量富文本编辑器：contentEditable + 顶部紧凑工具栏
 * （加粗 / 下划线 / 有序编号 / 无序圆点 / 语义色 / 三档字号）。
 *
 * 关键设计：
 * - DOM 为编辑期真源，React 不接管其子节点；仅在挂载 / 外部文本变化时由区间模型重建，
 *   输入过程不回写 DOM，光标与中文输入法组合态天然不受影响；
 * - 格式样式由 CSS 直接命中 data-* 属性，编辑区所见即阅读页所得；
 * - 工具栏 onMouseDown 阻止默认行为，点击按钮不夺走编辑器选区；
 * - Enter 拆行（新行继承列表编号）、粘贴归一为纯文本并按行拆分；
 * - 高度随内容自适应（无上限、无内部滚动条），长段落完整展开。
 */
import { useEffect, useRef, useState } from 'react'
import { Popover, Tooltip } from 'antd'
import {
  BoldOutlined, OrderedListOutlined, TableOutlined, UnderlineOutlined, UnorderedListOutlined,
} from '@ant-design/icons'
import { TableSizePicker } from './PrdTableEditor'
import type { TableSize } from './prdTable'
import {
  INLINE_COLOR_META, INLINE_SIZE_META,
  activeLineList, activeMark, applyMark, buildEditableFragment, pasteLines, serializeEditable, splitLine, toggleLineList,
  type MarkAttr, type PrdInlineFormat, type PrdListKind, type PrdListLine,
} from './inlineFormat'

interface RichBlockEditorProps {
  value: string
  formats?: PrdInlineFormat[]
  lists?: PrdListLine[]
  onChange: (text: string, formats: PrdInlineFormat[], lists: PrdListLine[]) => void
  placeholder?: string
  /** 块级列表模式（li 块）：整块一个标记，工具栏 ol/ul 变为「块类型」单选；
   *  行内 lists 不再生效（DOM 不写 data-list，序列化自然为空） */
  blockListKind?: PrdListKind
  onBlockListKind?: (kind: PrdListKind) => void
  /** 传入时工具栏尾部出现「插入表格」：在本块正下方新增空表格块（不转换当前块，
   *  批注偏移与行内区间因此零感知）；仅段落/列表传 */
  onInsertTable?: (size: TableSize) => void
}

interface ActiveState {
  b: boolean
  u: boolean
  color: string | null
  size: string | null
  list: PrdListKind | null
}

const EMPTY_ACTIVE: ActiveState = { b: false, u: false, color: null, size: null, list: null }

export default function RichBlockEditor({ value, formats, lists, onChange, placeholder, blockListKind, onBlockListKind, onInsertTable }: RichBlockEditorProps) {
  const editRef = useRef<HTMLDivElement | null>(null)
  const lastTextRef = useRef<string | null>(null)
  const [active, setActive] = useState<ActiveState>(EMPTY_ACTIVE)
  const [tablePickerOpen, setTablePickerOpen] = useState(false)
  const blockMode = blockListKind != null

  const emit = () => {
    const el = editRef.current
    if (!el) return
    const { text, formats: nextF, lists: nextL } = serializeEditable(el)
    lastTextRef.current = text
    if (text === '' && el.childNodes.length > 0) el.replaceChildren()
    onChange(text, nextF, nextL)
  }

  const refreshActive = () => {
    const el = editRef.current
    if (!el) return
    const sel = window.getSelection()
    if (!sel || sel.rangeCount === 0 || !el.contains(sel.getRangeAt(0).commonAncestorContainer)) {
      setActive(EMPTY_ACTIVE)
      return
    }
    setActive({
      b: activeMark(el, 'b') === '1',
      u: activeMark(el, 'u') === '1',
      color: activeMark(el, 'color'),
      size: activeMark(el, 'size'),
      list: blockMode ? blockListKind : activeLineList(el),
    })
  }

  /* 挂载 / 外部文本变化时重建 DOM；自身输入引起的 value 回流不重建（保光标） */
  useEffect(() => {
    const el = editRef.current
    if (!el) return
    if (lastTextRef.current === value) return
    lastTextRef.current = value
    el.replaceChildren(buildEditableFragment(value, formats ?? [], blockMode ? [] : (lists ?? [])))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, blockMode])

  /* 块级列表标记只写在根节点 data-blocklist：首行一个标记、续行仅缩进，
   * 与阅读页「一个 li 块 = 一个列表项」同语义；切换类型无需重建 DOM（保光标） */
  useEffect(() => {
    const el = editRef.current
    if (!el) return
    if (blockMode) el.dataset.blocklist = blockListKind
    else delete el.dataset.blocklist
  }, [blockMode, blockListKind])

  /* 选区变化 → 工具栏高亮跟随 */
  useEffect(() => {
    const onSel = () => refreshActive()
    document.addEventListener('selectionchange', onSel)
    return () => document.removeEventListener('selectionchange', onSel)
     
  }, [])

  const apply = (attr: MarkAttr, val: string | null) => {
    const el = editRef.current
    if (!el) return
    if (applyMark(el, attr, val)) emit()
    refreshActive()
  }
  const applyList = (kind: PrdListKind) => {
    if (blockMode) {
      onBlockListKind?.(kind)
      // 块级类型即权威值：prop 回流是异步的，高亮必须立即跟随，否则选中态停在旧类型
      setActive(a => ({ ...a, list: kind }))
      return
    }
    const el = editRef.current
    if (!el) return
    if (toggleLineList(el, kind)) emit()
    refreshActive()
  }

  return (
    <div className="prdr-rte">
      <div className="prdr-rte-toolbar" onMouseDown={e => e.preventDefault()}>
        <Tooltip title="加粗">
          <button type="button" aria-label="加粗" className={`prdr-rte-btn${active.b ? ' is-on' : ''}`} onClick={() => apply('b', '1')}>
            <BoldOutlined />
          </button>
        </Tooltip>
        <Tooltip title="下劃線">
          <button type="button" aria-label="下劃線" className={`prdr-rte-btn${active.u ? ' is-on' : ''}`} onClick={() => apply('u', '1')}>
            <UnderlineOutlined />
          </button>
        </Tooltip>
        <Tooltip title={blockMode ? '整塊設為有序編號列表（1.）' : '有序編號（1. 2. 3.）：按行編號，回車自動續號'}>
          <button type="button" aria-label="有序編號" className={`prdr-rte-btn${active.list === 'ol' ? ' is-on' : ''}`} onClick={() => applyList('ol')}>
            <OrderedListOutlined />
          </button>
        </Tooltip>
        <Tooltip title={blockMode ? '整塊設為無序圓點列表（•）' : '無序圓點（•）：按行加圓點前綴'}>
          <button type="button" aria-label="無序圓點" className={`prdr-rte-btn${active.list === 'ul' ? ' is-on' : ''}`} onClick={() => applyList('ul')}>
            <UnorderedListOutlined />
          </button>
        </Tooltip>
        <span className="prdr-rte-sep" />
        <span className="prdr-rte-colors">
          {INLINE_COLOR_META.map(c => (
            <Tooltip key={c.key} title={c.label}>
              <button
                type="button" aria-label={`文字顏色：${c.label}`}
                className={`prdr-rte-color${active.color === c.key ? ' is-on' : ''}`}
                style={{ background: `var(--${c.key})` }}
                onClick={() => apply('color', c.key)}
              />
            </Tooltip>
          ))}
        </span>
        <span className="prdr-rte-sep" />
        <span className="prdr-rte-sizes">
          {INLINE_SIZE_META.map(s => (
            <Tooltip key={s.key} title={`字號：${s.label}`}>
              <button
                type="button" aria-label={`字號：${s.label}`}
                className={`prdr-rte-btn prdr-rte-size-btn${(active.size ?? 'md') === s.key ? ' is-on' : ''}`}
                onClick={() => apply('size', s.key === 'md' ? null : s.key)}
              >
                {s.label}
              </button>
            </Tooltip>
          ))}
        </span>
        {onInsertTable && (
          <>
            <span className="prdr-rte-sep" />
            {/* 浮层渲染在 portal 里，不受工具栏 mousedown preventDefault 影响；
                必须 destroyOnHidden：否则关闭后内容仍挂在 DOM，其 onOk 闭包带着旧块 id，
                隐藏实例与可见实例同时存在时插入会落错位置（实测过） */}
            <Popover
              open={tablePickerOpen}
              onOpenChange={setTablePickerOpen}
              trigger="click"
              placement="bottomRight"
              destroyOnHidden
              content={<TableSizePicker onOk={size => { setTablePickerOpen(false); onInsertTable(size) }} />}
            >
              <Tooltip title="在此塊下方插入表格">
                <button type="button" aria-label="插入表格" className="prdr-rte-btn">
                  <TableOutlined />
                </button>
              </Tooltip>
            </Popover>
          </>
        )}
      </div>
      <div
        ref={editRef}
        className="prdr-rte-input"
        contentEditable
        suppressContentEditableWarning
        role="textbox"
        aria-multiline="true"
        aria-label={placeholder ?? '段落內容'}
        data-placeholder={placeholder ?? '輸入段落內容…'}
        onInput={emit}
        onFocus={refreshActive}
        onKeyUp={refreshActive}
        onMouseUp={refreshActive}
        onKeyDown={e => {
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault()
            const el = editRef.current
            if (el && splitLine(el)) emit()
            refreshActive()
          }
        }}
        onPaste={e => {
          e.preventDefault()
          const el = editRef.current
          const text = e.clipboardData.getData('text/plain')
          if (el && text && pasteLines(el, text)) emit()
        }}
      />
    </div>
  )
}