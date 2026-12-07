/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import PrdViewHistoryModal, { type PrdViewPage, type PrdViewRecord } from './PrdViewHistoryModal'

const rows = (n: number, from: number): PrdViewRecord[] =>
  Array.from({ length: n }, (_, i) => ({
    name: `員工${from + i}`, empId: `MF${String(from + i).padStart(5, '0')}`,
    viewedAt: `2026-12-06 10:0${i}:0${i}`,
  }))

function renderModal(loader: (page: number, pageSize: number) => Promise<PrdViewPage>) {
  return render(
    <PrdViewHistoryModal open versionLabel="無敵星星 · V2.1.0" total={25} loader={loader} onClose={() => {}} />,
  )
}

describe('需求文档库·浏览记录弹窗', () => {
  it('打开即按第一页取数，渲染姓名/工号/浏览时间三列与总数', async () => {
    const loader = vi.fn(async () => ({ total: 25, records: rows(10, 1) }))
    renderModal(loader)
    await waitFor(() => expect(loader).toHaveBeenCalledWith(1, 10))
    expect(await screen.findByText('員工1')).toBeInTheDocument()
    expect(screen.getByText('MF00001')).toBeInTheDocument()
    expect(screen.getByText('2026-12-06 10:00:00')).toBeInTheDocument()
    // antd Table 设 scroll.y 会渲染隐藏的测量表头副本，故按列头存在断言而非唯一
    expect(screen.getAllByText('瀏覽時間').length).toBeGreaterThan(0)
    expect(screen.getByText('共 25 條瀏覽記錄')).toBeInTheDocument()
  })

  it('翻到第二页时按新页码重新取数', async () => {
    const loader = vi.fn(async (page: number) => ({ total: 25, records: rows(10, (page - 1) * 10 + 1) }))
    renderModal(loader)
    await screen.findByText('員工1')
    fireEvent.click(screen.getByTitle('2'))
    await waitFor(() => expect(loader).toHaveBeenCalledWith(2, 10))
    expect(await screen.findByText('員工11')).toBeInTheDocument()
  })

  it('无记录时展示空态而非报错', async () => {
    const loader = vi.fn(async () => ({ total: 0, records: [] }))
    renderModal(loader)
    await waitFor(() => expect(loader).toHaveBeenCalledWith(1, 10))
    expect(await screen.findByText('暫無瀏覽記錄')).toBeInTheDocument()
  })
})
