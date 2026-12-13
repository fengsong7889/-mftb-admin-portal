/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 表格块编辑态：矩形网格 + 行/列增删手柄，受控 Input 单元（不走 contentEditable，
 * 避开 IME 组合与选区那一整类已知陷阱）。
 *
 * 上限与后端 DocPrdSections 的 table 校验同源（行 50 / 列 20 / 单元格 500 字）：
 * 后端允许空单元格与 ragged 行，编辑组件自己保持矩形——首次编辑任一单元格时会把
 * 存量 ragged 行补成矩形（补空串，不新增文字内容），因为「行长度不一」在阅读页
 * 只是缺格不渲染，没有保留价值。
 *
 * TableSizePicker 是插入前的尺寸选择浮层（hover 网格快选 + 行列 stepper），
 * 段落/列表/標題工具栏的「插入表格」与新增块栏的「表格」共用同一个。
 * 尺寸契约（上限 / 默认档位 / 空矩阵）在 prdTable.ts，与本文件分开以保住 fast-refresh。
 */
import { useEffect, useRef, useState } from 'react'
import { Button, InputNumber } from 'antd'
import {
  EMPTY_TABLE_SIZE, PICKER_GRID_EDGE, TABLE_LIMITS, emptyTableRows, type TableSize,
} from './prdTable'

/* ── 尺寸选择浮层 ── */

export function TableSizePicker({ defaultSize = EMPTY_TABLE_SIZE, onOk }: {
  defaultSize?: TableSize
  onOk: (size: TableSize) => void
}) {
  const [size, setSize] = useState<TableSize>(defaultSize)
  const [hover, setHover] = useState<TableSize | null>(null)
  // 预览态：hover 优先，未 hover 时回落到已选值——浮层不消失，光标移出网格也不该闪回
  const shown = hover ?? size
  const cells: React.ReactNode[] = []
  for (let r = 1; r <= PICKER_GRID_EDGE; r++) {
    for (let c = 1; c <= PICKER_GRID_EDGE; c++) {
      cells.push(
        <button
          key={`${r}-${c}`} type="button" aria-label={`${r} 行 ${c} 列`}
          className={`prdr-tsp-cell${r <= shown.rows && c <= shown.cols ? ' is-on' : ''}`}
          onMouseEnter={() => setHover({ rows: r, cols: c })}
          onClick={() => { setSize({ rows: r, cols: c }); setHover(null) }}
        />,
      )
    }
  }
  return (
    <div className="prdr-tsp">
      <div className="prdr-tsp-grid" onMouseLeave={() => setHover(null)}>{cells}</div>
      <div className="prdr-tsp-label">{shown.rows} 行 × {shown.cols} 列</div>
      <div className="prdr-tsp-rows">
        <span>行</span>
        <InputNumber size="small" min={1} max={TABLE_LIMITS.maxRows} value={size.rows}
          onChange={v => setSize(s => ({ ...s, rows: Number(v) || 1 }))} style={{ width: 62 }} aria-label="行數" />
        <span>列</span>
        <InputNumber size="small" min={1} max={TABLE_LIMITS.maxCols} value={size.cols}
          onChange={v => setSize(s => ({ ...s, cols: Number(v) || 1 }))} style={{ width: 62 }} aria-label="列數" />
      </div>
      <Button size="small" type="primary" onClick={() => onOk(size)}>插入表格</Button>
    </div>
  )
}

/* ── 网格编辑组件 ── */

interface PrdTableEditorProps {
  rows: string[][]
  onChange: (rows: string[][]) => void
  /** 仅新插入的那一块为真：首格自动聚焦，打开既有文档时不抢焦点 */
  autoFocus?: boolean
}

/** 补齐到矩形：长度已一致时原样返回（保住引用相等，避免无谓重渲染） */
function padRow(row: string[], cols: number): string[] {
  return row.length === cols ? row : [...row, ...Array.from({ length: cols - row.length }, () => '')]
}

export default function PrdTableEditor({ rows, onChange, autoFocus }: PrdTableEditorProps) {
  const cols = rows.reduce((m, r) => Math.max(m, r.length), 0)
  const firstRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    if (autoFocus) firstRef.current?.focus()
  }, [autoFocus])

  const setCell = (r: number, c: number, value: string) =>
    onChange(rows.map((row, ri) => (ri === r ? padRow(row, cols).map((v, ci) => (ci === c ? value : v)) : padRow(row, cols))))

  const addRow = (after: number) => {
    if (rows.length >= TABLE_LIMITS.maxRows) return
    const next = [...rows]
    next.splice(after + 1, 0, ...emptyTableRows({ rows: 1, cols: cols || 1 }))
    onChange(next.map(r => padRow(r, cols || 1)))
  }
  const removeRow = (r: number) => {
    if (rows.length <= 1) return
    onChange(rows.filter((_, ri) => ri !== r))
  }
  const addCol = (after: number) => {
    if (cols >= TABLE_LIMITS.maxCols) return
    onChange(rows.map(r => { const p = padRow(r, cols); p.splice(after + 1, 0, ''); return p }))
  }
  const removeCol = (c: number) => {
    if (cols <= 1) return
    onChange(rows.map(r => padRow(r, cols).filter((_, ci) => ci !== c)))
  }

  if (rows.length === 0) {
    return (
      <div className="prdr-te-empty-tip">
        尚無表格行 ·
        <Button
          size="small" type="link"
          onClick={() => onChange(emptyTableRows(EMPTY_TABLE_SIZE))}
        >
          新增首行
        </Button>
      </div>
    )
  }

  const gridStyle = { gridTemplateColumns: `44px repeat(${cols}, minmax(0, 1fr))` }

  return (
    <div className="prdr-te" role="group" aria-label="表格內容編輯">
      {/* 列操作行：每列「在右侧插入 / 删除本列」 */}
      <div className="prdr-te-row prdr-te-colops" style={gridStyle}>
        <span className="prdr-te-gutter" aria-hidden="true" />
        {Array.from({ length: cols }, (_, c) => (
          <span className="prdr-te-gutter" key={c}>
            <button type="button" className="prdr-te-btn" aria-label={`在第 ${c + 1} 列右側插入列`}
              disabled={cols >= TABLE_LIMITS.maxCols} onClick={() => addCol(c)}>＋</button>
            <button type="button" className="prdr-te-btn prdr-te-btn-del" aria-label={`刪除第 ${c + 1} 列`}
              disabled={cols <= 1} onClick={() => removeCol(c)}>×</button>
          </span>
        ))}
      </div>
      {rows.map((row, r) => (
        <div className={`prdr-te-row${r === 0 ? ' prdr-te-head' : ''}`} key={r} style={gridStyle}>
          <span className="prdr-te-gutter">
            <button type="button" className="prdr-te-btn" aria-label={`在第 ${r + 1} 行下方插入行`}
              disabled={rows.length >= TABLE_LIMITS.maxRows} onClick={() => addRow(r)}>＋</button>
            <button type="button" className="prdr-te-btn prdr-te-btn-del" aria-label={`刪除第 ${r + 1} 行`}
              disabled={rows.length <= 1} onClick={() => removeRow(r)}>×</button>
          </span>
          {padRow(row, cols).map((v, c) => (
            <input
              key={c}
              ref={r === 0 && c === 0 ? firstRef : undefined}
              className="prdr-te-cell" value={v} maxLength={TABLE_LIMITS.maxCellChars}
              placeholder={r === 0 ? '表頭' : '內容'}
              aria-label={`第 ${r + 1} 行 第 ${c + 1} 列`}
              onChange={e => setCell(r, c, e.target.value)}
            />
          ))}
        </div>
      ))}
    </div>
  )
}
