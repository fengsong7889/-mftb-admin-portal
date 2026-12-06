/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { describe, expect, it, vi } from 'vitest'
import request from '@/api/request'
import { fetchCpmEmployeeOptions, fetchEmployeeLedger, fetchLedger, toWorkReport, type ReportDTO } from './worklogApi'

vi.mock('@/api/request', () => ({ default: { get: vi.fn() } }))

describe('服务端汇报 DTO 适配', () => {
  it('兼容 Jackson 输出的 pstart/pend，避免进度与跟进均进变 NaN', () => {
    const row: ReportDTO['groups'][number]['rows'][number] = {
      taskId: 1, groupId: 2, title: '跟进项', groupTitle: '工作项',
      start: '2026-11-26', end: '2026-11-26', pstart: 0, pend: 25,
      delta: 25, hours: 8, overdueDays: 0, planType: 'planned', followUp: true, blocked: false, state: 'doing',
    }
    const dto: ReportDTO = {
      periodType: 'week', start: '2026-11-23', end: '2026-11-29',
      totals: { total: 1, done: 0, doing: 1, pending: 0, inserted: 0, followUpCount: 1, followUpAvg: 25, blockedCount: 0, backlog: 0, risks: 0, hours: 8, avgProgress: 25, avgStart: 0, avgEnd: 25 },
      groups: [{ groupId: 2, title: '工作项', hue: 0, hours: 8, avgStart: 0, avgEnd: 25, doneCount: 0, rows: [row] }],
      risks: [], notes: [], plan: [], insertedRows: [], followUps: [row], blockedRows: [], daily: [],
    }

    const report = toWorkReport(dto)
    expect(report.followUps?.[0].pStart).toBe(0)
    expect(report.followUps?.[0].pEnd).toBe(25)
    expect(report.groups[0].rows[0].pEnd).toBe(25)
  })

  it('管理者台账携带 userId，并复用同一套查询参数', async () => {
    vi.mocked(request.get).mockResolvedValueOnce({
      groups: [], holidays: [], makeups: [], compOffs: [], leaves: [],
      loadedTaskCount: 0, matchingTaskCount: 0, truncated: false,
      hasEarlierArchive: false, earlierArchiveCount: 0,
    })

    await fetchEmployeeLedger(7, { keyword: '巡檢', status: 'doing' })

    expect(request.get).toHaveBeenCalledWith('/cpm/worklog/employee-ledger', {
      params: { keyword: '巡檢', status: 'doing', userId: 7 },
    })
  })

  it('CPM 员工候选只传关键词，不依赖通用人事列表权限', async () => {
    vi.mocked(request.get).mockResolvedValueOnce([{ id: 7, name: '張三', empId: 'MF00007' }])

    const rows = await fetchCpmEmployeeOptions('張三')

    expect(request.get).toHaveBeenCalledWith('/cpm/worklog/employees', { params: { keyword: '張三' } })
    expect(rows).toEqual([{ id: 7, name: '張三', empId: 'MF00007' }])
  })

  it('台账把 sourceType/sourceRef/rdmSync 映射进 GanttTask（RDM 徽标靠 sourceType===rdm_task 才渲染）', async () => {
    vi.mocked(request.get).mockResolvedValueOnce({
      groups: [{ id: 1, title: '工作項', hue: 0, sortOrder: 0, tasks: [{
        id: 5, title: '回写任务', start: '2026-11-23', end: '2026-11-25', progress: 60,
        hours: 24, periodHours: 24, workdays: 3, state: 'doing',
        sourceType: 'rdm_task', sourceRef: '777',
        rdmSync: { enabled: true, state: 'success', taskId: 777, rdmProgress: 60 },
      }] }],
      holidays: [], makeups: [], compOffs: [], leaves: [],
      loadedTaskCount: 1, matchingTaskCount: 1, truncated: false, hasEarlierArchive: false, earlierArchiveCount: 0,
    })

    const res = await fetchLedger({})
    const task = res.data.groups[0].tasks[0]

    expect(task.sourceType).toBe('rdm_task')
    expect(task.sourceRef).toBe('777')
    expect(task.rdmSync?.state).toBe('success')
  })
})
