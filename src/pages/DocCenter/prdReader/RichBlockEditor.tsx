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
import { Tooltip } from 'antd'
import {
  BoldOutlined, OrderedListOutlined, UnderlineOutlined, UnorderedListOutlined,
} from '@ant-design/icons'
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
}

interface ActiveState {
  b: boolean
  u: boolean
  color: string | null
  size: string | null
  list: PrdListKind | null
}

const EMPTY_ACTIVE: ActiveState = { b: false, u: false, color: null, size: null, list: null }

export default function RichBlockEditor({ value, formats, lists, onChange, placeholder }: RichBlockEditorProps) {
  const editRef = useRef<HTMLDivElement | null>(null)
  const lastTextRef = useRef<string | null>(null)
  const [active, setActive] = useState<ActiveState>(EMPTY_ACTIVE)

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
      list: activeLineList(el),
    })
  }

  /* 挂载 / 外部文本变化时重建 DOM；自身输入引起的 value 回流不重建（保光标） */
  useEffect(() => {
    const el = editRef.current
    if (!el) return
    if (lastTextRef.current === value) return
    lastTextRef.current = value
    el.replaceChildren(buildEditableFragment(value, formats ?? [], lists ?? []))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value])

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
        <Tooltip title="有序編號（1. 2. 3.）：按行編號，回車自動續號">
          <button type="button" aria-label="有序編號" className={`prdr-rte-btn${active.list === 'ol' ? ' is-on' : ''}`} onClick={() => applyList('ol')}>
            <OrderedListOutlined />
          </button>
        </Tooltip>
        <Tooltip title="無序圓點（•）：按行加圓點前綴">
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