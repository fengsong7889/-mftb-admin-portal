/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { I18nextProvider } from 'react-i18next'
import dayjs from 'dayjs'
import i18n from '@/i18n'
import WorklogCalendar from './WorklogCalendar'
import { type GanttData, type GanttGroup, type GanttTask } from './worklogGanttModel'

/**
 * 月历视图契约：按天铺排期、每格最多 3 条 + 「+N」折叠、休息日置灰。
 * 只读——不测写操作（本组件没有任何写入口）。
 */
const ANCHOR = dayjs('2026-11-23') // 周一

function task(id: string, title: string, start: string, end: string, progress = 50): GanttTask {
  return { id, title, start, end, progress, note: '' }
}

function mount(groups: GanttGroup[], data?: Partial<GanttData>) {
  const full: GanttData = { groups, holidays: [], makeup: [], compOff: [], leave: [], ...data }
  return render(
    <I18nextProvider i18n={i18n}>
      <WorklogCalendar groups={groups} data={full} anchor={ANCHOR} />
    </I18nextProvider>,
  )
}

beforeEach(async () => {
  await i18n.changeLanguage('zh-TW')
})

describe('月历视图（只读）', () => {
  it('把已排期子任务铺到它覆盖的那一天', () => {
    mount([{ id: 'g1', title: '工作項', hue: 0, tasks: [task('t1', '接口联调', '2026-11-23', '2026-11-23')] }])

    expect(screen.getByText('接口联调')).toBeTruthy()
    expect(screen.getByText('50%')).toBeTruthy()
  })

  it('跨天排期在区间内每天都出现', () => {
    mount([{ id: 'g1', title: '工作項', hue: 0, tasks: [task('t2', '联调', '2026-11-23', '2026-11-25')] }])

    // 23/24/25 三天各一条同名 chip
    expect(screen.getAllByText('联调')).toHaveLength(3)
  })

  it('未排期任务不出现在月历（无 start/end 无法定位到天）', () => {
    mount([{ id: 'g1', title: '工作項', hue: 0, tasks: [{ id: 't3', title: '未排期', start: null, end: null, progress: 0, note: '' }] }])

    expect(screen.queryByText('未排期')).toBeNull()
  })

  it('单日超过 3 条折叠成「+N」', () => {
    const tasks = [1, 2, 3, 4].map(n => task(`t${n}`, `任务${n}`, '2026-11-23', '2026-11-23'))
    mount([{ id: 'g1', title: '工作項', hue: 0, tasks }])

    expect(screen.getByText('任务1')).toBeTruthy()
    expect(screen.getByText('任务3')).toBeTruthy()
    expect(screen.queryByText('任务4')).toBeNull()
    expect(screen.getByText(/還有\s*1\s*條/)).toBeTruthy()
  })
})
