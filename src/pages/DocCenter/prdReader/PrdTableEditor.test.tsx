import { afterEach, describe, expect, it, vi } from 'vitest'
import type { RenderResult } from '@testing-library/react'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { ConfigProvider } from 'antd'
import PrdTableEditor, { TableSizePicker } from './PrdTableEditor'
import { EMPTY_TABLE_SIZE, TABLE_LIMITS, emptyTableRows } from './prdTable'

/**
 * 只测表格编辑态与尺寸浮层的纯逻辑：维度、写回、上限、ragged 补齐、焦点归属。
 * 每个用例只挂一份渲染并在 afterEach 卸载——同文档同时存在两份网格时，
 * screen 级查询会命中重复元素（实测踩过）。
 */
const mounted: RenderResult[] = []
function mountEditor(props: Parameters<typeof PrdTableEditor>[0]): RenderResult {
  const result = render(<ConfigProvider theme={{ token: { motion: false } }} button={{ autoInsertSpace: false }}>
    <PrdTableEditor {...props} />
  </ConfigProvider>)
  mounted.push(result)
  return result
}
function mountPicker(onOk: (size: { rows: number; cols: number }) => void, defaultSize?: { rows: number; cols: number }): RenderResult {
  const result = render(<ConfigProvider theme={{ token: { motion: false } }} button={{ autoInsertSpace: false }}>
    <TableSizePicker defaultSize={defaultSize} onOk={onOk} />
  </ConfigProvider>)
  mounted.push(result)
  return result
}
afterEach(() => { while (mounted.length) mounted.pop()!.unmount() })

const dataRows = (c: HTMLElement) => c.querySelectorAll('.prdr-te-row:not(.prdr-te-colops)')
const cellInputs = (c: HTMLElement) => [...c.querySelectorAll('.prdr-te-cell')] as HTMLInputElement[]
const insertRowButton = (c: HTMLElement, row: number) => within(dataRows(c)[row] as HTMLElement)
  .getByRole('button', { name: `在第 ${row + 1} 行下方插入行` })

describe('PrdTableEditor', () => {
  it('按 rows 渲染矩形网格，首行为表头', () => {
    const { container } = mountEditor({ rows: [['A', 'B'], ['C', 'D'], ['E', 'F']], onChange: vi.fn() })
    expect(dataRows(container)).toHaveLength(3)
    expect(container.querySelector('.prdr-te-colops')).toBeTruthy()
    expect(container.querySelector('.prdr-te-head')).toBeTruthy()
    expect(cellInputs(container)).toHaveLength(6)
    expect(cellInputs(container).map(i => i.value)).toEqual(['A', 'B', 'C', 'D', 'E', 'F'])
  })

  it('单元格改动只替换目标格并回写完整矩阵', () => {
    const onChange = vi.fn()
    const { container } = mountEditor({ rows: [['h1', 'h2'], ['a', 'b']], onChange })
    fireEvent.change(cellInputs(container)[2], { target: { value: '已改' } })
    expect(onChange).toHaveBeenCalledWith([['h1', 'h2'], ['已改', 'b']])
  })

  it('存量 ragged 行在首次编辑时补成矩形（补空串，不造文字）', () => {
    const onChange = vi.fn()
    const { container } = mountEditor({ rows: [['a', 'b', 'c'], ['d']], onChange })
    fireEvent.change(cellInputs(container)[0], { target: { value: 'A' } })
    expect(onChange).toHaveBeenCalledWith([['A', 'b', 'c'], ['d', '', '']])
  })

  it('加行插在手柄所在行下方', () => {
    const onChange = vi.fn()
    const { container } = mountEditor({ rows: [['x', 'y'], ['p', 'q']], onChange })
    fireEvent.click(insertRowButton(container, 0))
    expect(onChange).toHaveBeenCalledWith([['x', 'y'], ['', ''], ['p', 'q']])
  })

  it('只剩一行 / 一列时删除手柄禁用（表格不会把自己删空）', () => {
    mountEditor({ rows: [['only']], onChange: vi.fn() })
    expect(screen.getByRole('button', { name: '刪除第 1 行' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '刪除第 1 列' })).toBeDisabled()
  })

  it('加列插在目标列右侧，删列保留其余内容', () => {
    const onChange = vi.fn()
    const first = mountEditor({ rows: [['a', 'b']], onChange })
    const colops = first.container.querySelector('.prdr-te-colops') as HTMLElement
    fireEvent.click(within(colops).getByRole('button', { name: '在第 1 列右側插入列' }))
    expect(onChange).toHaveBeenLastCalledWith([['a', '', 'b']])

    onChange.mockClear()
    const second = mountEditor({ rows: [['a', 'b', 'c']], onChange })
    fireEvent.click(within(second.container).getByRole('button', { name: '刪除第 2 列' }))
    expect(onChange).toHaveBeenLastCalledWith([['a', 'c']])
  })

  it('行/列达上限后插入手柄禁用（上限与后端校验同源）', () => {
    const onChange = vi.fn()
    const tall = mountEditor({ rows: Array.from({ length: TABLE_LIMITS.maxRows }, () => ['v']), onChange })
    const tallButtons = [...tall.container.querySelectorAll('[aria-label*="下方插入行"]')] as HTMLButtonElement[]
    expect(tallButtons).toHaveLength(TABLE_LIMITS.maxRows)
    expect(tallButtons.every(b => b.disabled)).toBe(true)

    const wide = mountEditor({ rows: [Array.from({ length: TABLE_LIMITS.maxCols }, () => '')], onChange })
    const wideButtons = [...wide.container.querySelectorAll('[aria-label*="右側插入列"]')] as HTMLButtonElement[]
    expect(wideButtons).toHaveLength(TABLE_LIMITS.maxCols)
    expect(wideButtons.every(b => b.disabled)).toBe(true)
  })

  it('单元格长度上限取自后端同源常量', () => {
    const { container } = mountEditor({ rows: [['a']], onChange: vi.fn() })
    expect(cellInputs(container)[0]).toHaveAttribute('maxLength', String(TABLE_LIMITS.maxCellChars))
  })

  it('无行时给「新增首行」入口，点击后落默认档位矩阵', () => {
    const onChange = vi.fn()
    mountEditor({ rows: [], onChange })
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '新增首行' }))
    expect(onChange).toHaveBeenCalledWith(emptyTableRows(EMPTY_TABLE_SIZE))
  })

  it('autoFocus 只作用于新插入的那一块', () => {
    const first = mountEditor({ rows: [['a']], onChange: vi.fn(), autoFocus: true })
    expect(document.activeElement).toBe(cellInputs(first.container)[0])
    first.unmount()
    const second = mountEditor({ rows: [['b']], onChange: vi.fn() })
    expect(document.activeElement).not.toBe(cellInputs(second.container)[0])
  })
})

describe('TableSizePicker', () => {
  it('默认 2 行 × 3 列，网格点选即时反映且确认后交出尺寸', () => {
    const onOk = vi.fn()
    mountPicker(onOk)
    expect(screen.getByText('2 行 × 3 列')).toBeInTheDocument()
    // 第 3 行第 2 列：每行 8 格 → 索引 (3-1)*8 + (2-1) = 17
    fireEvent.click(screen.getByRole('button', { name: '3 行 2 列' }))
    expect(screen.getByText('3 行 × 2 列')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '插入表格' }))
    expect(onOk).toHaveBeenCalledWith({ rows: 3, cols: 2 })
  })

  it('stepper 可超出 8×8 快选范围，但仍受后端上限约束', () => {
    const onOk = vi.fn()
    mountPicker(onOk)
    const rowsInput = screen.getByRole('spinbutton', { name: '行數' }) as HTMLInputElement
    const colsInput = screen.getByRole('spinbutton', { name: '列數' }) as HTMLInputElement
    expect(rowsInput).toHaveAttribute('aria-valuemax', String(TABLE_LIMITS.maxRows))
    expect(colsInput).toHaveAttribute('aria-valuemax', String(TABLE_LIMITS.maxCols))
    fireEvent.change(rowsInput, { target: { value: '12' } })
    fireEvent.blur(rowsInput)
    fireEvent.click(screen.getByRole('button', { name: '插入表格' }))
    expect(onOk).toHaveBeenCalledWith({ rows: 12, cols: 3 })
  })

  it('defaultSize 决定初始档位', () => {
    mountPicker(vi.fn(), { rows: 5, cols: 4 })
    expect(screen.getByText('5 行 × 4 列')).toBeInTheDocument()
  })
})
