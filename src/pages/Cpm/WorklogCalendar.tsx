/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { useMemo, useState, type CSSProperties } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Tooltip } from 'antd'
import { LeftOutlined, RightOutlined } from '@ant-design/icons'
import dayjs, { type Dayjs } from 'dayjs'
import {
  dayBadge, fmt, isRestDay, mondayOf, overlaps, progressColor, taskStatus, weekdayShort,
  TASK_STATUS_META, type GanttData, type GanttGroup, type GanttTask,
} from './worklogGanttModel'
import './worklogGantt.css'

interface WorklogCalendarProps {
  /** 已按当前筛选条件过滤后的分组（与列表/甘特同一份，不另取数） */
  groups: GanttGroup[]
  /** 台账日历口径（节假日/补班/调休/请假），决定某天是否计工时 */
  data: GanttData
  /** 初始锚定月：取当前查询区间起点，全部档取今天 */
  anchor: Dayjs
}

/** 每格最多直出的任务条数，超出折叠成「+N」 */
const MAX_CHIPS = 3

/**
 * 月历视图（只读）：把「已排期子任务」按天铺到月网格上，回答「这个月每天在忙什么」。
 *
 * <p>为什么只读：编辑能力（改进度/排期/备注）已在甘特与列表里成熟；月历的职责是俯瞰，
 * 再造一套编辑入口会多出第二份写路径与冲突面。点击任务条不做任何写操作。
 * <p>数据口径与列表一致：直接消费已过滤的 groups，不重新请求、不重算工时；
 * 休息日（周末/节假日/调休/请假）按同一份日历判定并置灰，只读不写。
 */
export default function WorklogCalendar({ groups, data, anchor }: WorklogCalendarProps) {
  const { t } = useTranslation()
  const [month, setMonth] = useState(() => anchor.startOf('month'))

  const tasks = useMemo(
    () => groups.flatMap(g => g.tasks.filter(task => task.start && task.end)),
    [groups],
  )

  /** 月网格：从当月 1 号所在周的周一铺到月末所在周的周日，保证每行 7 天 */
  const cells = useMemo(() => {
    const start = mondayOf(month.startOf('month'))
    const end = mondayOf(month.endOf('month')).add(6, 'day')
    const out: Dayjs[] = []
    let cur = start
    while (cur.isBefore(end) || cur.isSame(end, 'day')) {
      out.push(cur)
      cur = cur.add(1, 'day')
    }
    return out
  }, [month])

  const todayKey = fmt(dayjs())
  const monthLabel = month.format(t('cpm.gantt.range.monthFormat', { defaultValue: 'YYYY 年 MM 月' }))

  return (
    <div className="wg-cal">
      <div className="wg-cal__bar">
        <div className="wg-cal__nav">
          <Button size="small" icon={<LeftOutlined />} aria-label={t('cpm.gantt.period.prev', { defaultValue: '上一期' })}
            onClick={() => setMonth(m => m.subtract(1, 'month'))} />
          <strong className="wg-cal__title">{monthLabel}</strong>
          <Button size="small" icon={<RightOutlined />} aria-label={t('cpm.gantt.period.next', { defaultValue: '下一期' })}
            onClick={() => setMonth(m => m.add(1, 'month'))} />
          <Button size="small" onClick={() => setMonth(dayjs().startOf('month'))}>
            {t('cpm.gantt.calendar.thisMonth', { defaultValue: '本月' })}
          </Button>
        </div>
        <span className="wg-cal__hint">
          {t('cpm.gantt.calendar.hint', { defaultValue: '只顯示當前查詢已載入的排期；切到「全部」可看更早或更晚的記錄。' })}
        </span>
      </div>

      <div className="wg-cal__weekdays">
        {[0, 1, 2, 3, 4, 5, 6].map(i => (
          <span key={i} className="wg-cal__weekday">{weekdayShort((i + 1) % 7)}</span>
        ))}
      </div>

      <div className="wg-cal__grid">
        {cells.map(d => {
          const key = fmt(d)
          const rest = isRestDay(d, data)
          const inMonth = d.month() === month.month()
          const dayTasks = tasks.filter(task => overlaps(task, key, key))
          const shown = dayTasks.slice(0, MAX_CHIPS)
          const hidden = dayTasks.length - shown.length
          const special = data.holidays.includes(key) || data.compOff.includes(key)
            ? dayBadge('holiday')
            : data.leave.includes(key) ? dayBadge('leave')
            : data.makeup.includes(key) && rest === false ? dayBadge('makeup') : null
          return (
            <div
              key={key}
              className={`wg-cal__cell${inMonth ? '' : ' is-out'}${rest ? ' is-rest' : ''}${key === todayKey ? ' is-today' : ''}`}
            >
              <div className="wg-cal__date">
                <b>{d.date()}</b>
                {special && <small>{special}</small>}
              </div>
              <div className="wg-cal__chips">
                {shown.map(task => (
                  <Tooltip
                    key={task.id}
                    title={chipTip(task)}
                  >
                    <div className="wg-cal__chip" style={{ '--cal-color': progressColor(task.progress) } as CSSProperties}>
                      <span className="wg-cal__chip-title">{task.title}</span>
                      <span className="wg-cal__chip-pct">{task.progress}%</span>
                    </div>
                  </Tooltip>
                ))}
                {hidden > 0 && (
                  <div className="wg-cal__more">
                    {t('cpm.gantt.calendar.more', { count: hidden, defaultValue: '還有 {{count}} 條' })}
                  </div>
                )}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function chipTip(task: GanttTask): string {
  const status = TASK_STATUS_META[taskStatus(task)].label
  return `${task.title}\n${task.start} ~ ${task.end}\n${status} · ${task.progress}%`
}
