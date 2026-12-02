/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { fireEvent, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { I18nextProvider } from 'react-i18next'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '@/i18n'
import TeamWorklog from './TeamWorklog'
import { fetchCpmEmployeeOptions, fetchEmployeeLedger } from './worklogApi'

vi.mock('./worklogApi', () => ({
  fetchCpmEmployeeOptions: vi.fn(),
  fetchEmployeeLedger: vi.fn(),
}))

vi.mock('@/components/EmployeeSelect', () => ({
  default: ({ placeholder, onChange, onPick }: {
    placeholder?: string
    onChange: (ids: number[]) => void
    onPick: (items: { id: number; name: string }[]) => void
  }) => (
    <button type="button" onClick={() => {
      onChange([7])
      onPick([{ id: 7, name: '張三' }])
    }}>
      {placeholder}
    </button>
  ),
}))

vi.mock('./WorklogGantt', () => ({
  default: ({ leadingFilter, emptyState, loadLedger }: {
    leadingFilter?: ReactNode
    emptyState?: ReactNode
    loadLedger?: (query: { keyword: string }) => Promise<unknown>
  }) => (
    <div>
      {leadingFilter}
      {emptyState ?? (
        <button type="button" onClick={() => void loadLedger?.({ keyword: '巡檢' })}>
          load-ledger
        </button>
      )}
    </div>
  ),
}))

function mount() {
  return render(
    <I18nextProvider i18n={i18n}>
      <TeamWorklog />
    </I18nextProvider>,
  )
}

beforeEach(async () => {
  await i18n.changeLanguage('zh-TW')
  vi.mocked(fetchCpmEmployeeOptions).mockReset()
  vi.mocked(fetchEmployeeLedger).mockReset()
})

describe('管理者员工工作台账', () => {
  it('未选员工时只显示必选提示，不请求台账', () => {
    mount()

    expect(screen.getByText('請先選擇員工')).toBeTruthy()
    expect(screen.queryByText('load-ledger')).toBeNull()
    expect(fetchEmployeeLedger).not.toHaveBeenCalled()
  })

  it('选择员工后按 userId 请求只读台账', async () => {
    vi.mocked(fetchEmployeeLedger).mockResolvedValue({
      data: { groups: [], holidays: [], makeup: [], compOff: [], leave: [] },
      loadedTaskCount: 0,
      matchingTaskCount: 0,
      truncated: false,
      hasEarlierArchive: false,
      earlierArchiveCount: 0,
      rangeStart: null,
      rangeEnd: null,
      hasUngrouped: false,
    })
    mount()

    fireEvent.click(screen.getByRole('button', { name: '請選擇員工' }))
    fireEvent.click(screen.getByRole('button', { name: 'load-ledger' }))

    expect(fetchEmployeeLedger).toHaveBeenCalledWith(7, { keyword: '巡檢' })
  })
})
