/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import dayjs from 'dayjs'
import { useTranslation } from 'react-i18next'
import { readTextArray } from '@/i18n'
import MerchantBottomSheet from './MerchantBottomSheet'

interface MerchantPurchaseDatesProps {
  dates: string[]
  formatDate: (date: string) => string
  onRemove?: (date: string) => void
}

/** 长日期集合默认只显示六天，展开部分独立滚动，不改变完整的选购集合。 */
export function MerchantPurchaseDates({ dates, formatDate, onRemove }: MerchantPurchaseDatesProps) {
  const { t } = useTranslation()
  const [expanded, setExpanded] = useState(false)
  const listId = useId()
  const renderDate = (date: string) => onRemove
    ? <button type="button" key={date} onClick={() => onRemove(date)}>{formatDate(date)} ×</button>
    : <span key={date}>{formatDate(date)}</span>
  const chipsClass = onRemove ? 'ap-revive-selected-chips' : 'ap-sheet-date-chips'
  if (!dates.length) return null
  return <div className="ap-purchase-dates">
    <div id={listId} className={`${chipsClass} ap-purchase-dates-scroll`} role="region" aria-label={t('orderDetail.promoDate')} tabIndex={0}>
      {(expanded ? dates : dates.slice(0, 6)).map(renderDate)}
    </div>
    {dates.length > 6 && <button type="button" className="ap-ts-text-button ap-purchase-dates-toggle"
      aria-expanded={expanded} aria-controls={listId} onClick={() => setExpanded(current => !current)}>
      <span>{!expanded && '……'}{t('appAdReport.chartRangeCount', { count: dates.length })}</span>
      <span>{t(expanded ? 'orderDetail.collapse' : 'orderDetail.expand')}</span>
    </button>}
  </div>
}

interface MerchantDateRangeSheetProps {
  /** 滚动模式必传；分页模式不传时可一直向前翻月。 */
  minDate?: string
  maxDate: string
  initialFrom?: string
  initialTo?: string
  title: string
  onClose: () => void
  onConfirm: (from: string, to: string, excludedDates?: string[]) => void
  /** 自定义确认文案；不传时沿用推广记录的「确定（共 N 天）」。 */
  confirmText?: string
  /** scroll=连续滚动月历（短窗口）；paged=单月切换（订单历史等长窗口）。 */
  mode?: 'scroll' | 'paged'
  /** 仅购买页开启；订单查询等区间筛选保持原行为。 */
  allowExcludedDates?: boolean
  excludedWeekdays?: number[]
  /** 日历上方的补充操作区，如不投放星期。 */
  extra?: ReactNode
}

/**
 * 手机壳内日期区间选择：点选开始/结束，反向选择自动交换。
 * 只负责交互与 ISO 日期回传，不改变调用方原有查询或加购逻辑。
 */
export default function MerchantDateRangeSheet({
  minDate, maxDate, initialFrom, initialTo, title, onClose, onConfirm, confirmText, mode = 'scroll', extra,
  allowExcludedDates = false, excludedWeekdays = [],
}: MerchantDateRangeSheetProps) {
  const { t } = useTranslation()
  const [from, setFrom] = useState(initialFrom)
  const [to, setTo] = useState(initialTo)
  const [excluding, setExcluding] = useState(false)
  const [excludedDates, setExcludedDates] = useState<string[]>([])
  const [visibleMonth, setVisibleMonth] = useState(() => dayjs(initialFrom ?? initialTo ?? maxDate).startOf('month'))
  const scrollRef = useRef<HTMLDivElement>(null)
  const months = useMemo(() => {
    if (mode === 'paged') return [visibleMonth.format('YYYY-MM')]
    const start = dayjs(minDate ?? visibleMonth).startOf('month')
    const last = dayjs(maxDate).startOf('month')
    const result: string[] = []
    let cursor = start
    while (cursor.isBefore(last) || cursor.isSame(last, 'month')) {
      result.push(cursor.format('YYYY-MM'))
      cursor = cursor.add(1, 'month')
    }
    return result
  }, [maxDate, minDate, mode, visibleMonth])
  const activeMonth = mode === 'paged'
    ? visibleMonth.format('YYYY-MM')
    : dayjs(from ?? initialFrom ?? maxDate).format('YYYY-MM')
  const canConfirm = !!from && !!to && from <= to && (!minDate || from >= minDate) && to <= maxDate
  let dayCount = canConfirm ? dayjs(to).diff(dayjs(from), 'day') + 1 : 0
  if (canConfirm && allowExcludedDates) {
    dayCount = 0
    for (let date = dayjs(from); !date.isAfter(dayjs(to), 'day'); date = date.add(1, 'day')) {
      if (!excludedDates.includes(date.format('YYYY-MM-DD')) && !excludedWeekdays.includes(date.day())) dayCount++
    }
  }
  const monthDay = (value: string) => dayjs(value).format(t('appAdReport.monthDayFormat'))
  const monthTitle = (value: string) => dayjs(value).format(t('appAdReport.monthYearFormat'))
  const weekLabels = useMemo(() => readTextArray(t, 'adSales.weekdayShort', 'adSales.weekdayShort'), [t])
  const selectDate = (value: string) => {
    if (allowExcludedDates && excluding) {
      if (!from || !to || value < from || value > to) return
      setExcludedDates(current => current.includes(value) ? current.filter(date => date !== value) : [...current, value].sort())
      return
    }
    if (!from || to) { setFrom(value); setTo(undefined); setExcludedDates([]); return }
    if (value < from) { setFrom(value); setTo(from) } else setTo(value)
  }
  useEffect(() => {
    if (mode !== 'scroll') return
    const target = scrollRef.current?.querySelector(`[data-month="${activeMonth}"]`)
    if (typeof target?.scrollIntoView === 'function') target.scrollIntoView({ block: 'start' })
  }, [activeMonth, mode])
  const previousDisabled = mode === 'paged' && !!minDate && !visibleMonth.isAfter(dayjs(minDate), 'month')
  const nextDisabled = mode === 'paged' && !visibleMonth.isBefore(dayjs(maxDate), 'month')

  return <MerchantBottomSheet open title={title} onClose={onClose} className={`ap-promo-range-sheet${mode === 'paged' ? ' ap-range-sheet--paged' : ''}`}
    footer={<div className="ap-range-footer">
      <div className="ap-range-footer-dates">
        <span>{t('appAdReport.rangeStartValue', { date: from ? monthDay(from) : t('appAdReport.rangeUnselected') })}</span>
        <span>{t('appAdReport.rangeEndValue', { date: to ? monthDay(to) : t('appAdReport.rangeUnselected') })}</span>
      </div>
      <button type="button" className="ap-range-confirm" disabled={!canConfirm || (allowExcludedDates && !dayCount)}
        onClick={() => {
          if (!canConfirm) return
          if (allowExcludedDates) onConfirm(from!, to!, excludedDates)
          else onConfirm(from!, to!)
        }}>
        {confirmText ?? (canConfirm ? t('appAdReport.rangeConfirmCount', { count: dayCount }) : t('appAdReport.rangeConfirm'))}
      </button>
    </div>}>
    {extra && <div className="ap-range-extra">{extra}</div>}
    {allowExcludedDates && <div className="ap-range-exclusion-tools">
      <div>
        <button type="button" className={`ap-adcard-btn${!excluding ? ' is-primary' : ''}`} onClick={() => setExcluding(false)}>選日期區間</button>
        <button type="button" className={`ap-adcard-btn${excluding ? ' is-filtering' : ''}`} disabled={!canConfirm}
          onClick={() => setExcluding(true)}>不投放日期{excludedDates.length ? `（${excludedDates.length}）` : ''}</button>
      </div>
      <span>{excluding ? '點日期可排除，再點恢復；可跨月。' : '選好區間後，可排除指定日期。'}</span>
    </div>}
    {mode === 'paged' && <div className="ap-range-month-nav">
      <button type="button" aria-label={t('meeting.previousMonth')} disabled={previousDisabled} onClick={() => setVisibleMonth(month => month.subtract(1, 'month'))}>‹</button>
      <b>{monthTitle(visibleMonth.format('YYYY-MM'))}</b>
      <button type="button" aria-label={t('meeting.nextMonth')} disabled={nextDisabled} onClick={() => setVisibleMonth(month => month.add(1, 'month'))}>›</button>
    </div>}
    <div className="ap-range-week">{weekLabels.map(label => <span key={label}>{label}</span>)}</div>
    <div className="ap-range-scroll" ref={scrollRef}>
      {months.map(month => {
        const first = dayjs(`${month}-01`)
        const total = first.daysInMonth()
        const offset = first.day()
        const cells = Array.from({ length: Math.ceil((offset + total) / 7) * 7 }, (_, index) => index < offset ? null : first.add(index - offset, 'day'))
        return <section key={month} className="ap-range-month" data-month={month} data-active-month={month === activeMonth}>
          {mode === 'scroll' && <div className="ap-range-month-title">{monthTitle(month)}</div>}
          <div className="ap-range-days">{cells.map((day, index) => {
            if (!day) return <span key={`blank-${month}-${index}`} className="ap-range-blank" />
            const value = day.format('YYYY-MM-DD')
            const disabled = (!!minDate && value < minDate) || value > maxDate
              || (allowExcludedDates && excluding && (!from || !to || value < from || value > to))
            const isExcluded = allowExcludedDates && !!from && !!to && value >= from && value <= to
              && (excludedDates.includes(value) || excludedWeekdays.includes(day.day()))
            const isFrom = value === from
            const isTo = value === to
            const inRange = !!from && !!to && value > from && value < to
            return <button key={value} type="button" disabled={disabled} aria-label={value} aria-pressed={allowExcludedDates && excluding ? excludedDates.includes(value) : isFrom || isTo}
              className={`ap-range-day${isFrom ? ' is-start' : ''}${isTo ? ' is-end' : ''}${inRange ? ' is-in-range' : ''}${value === dayjs().format('YYYY-MM-DD') ? ' is-today' : ''}${isExcluded ? ' is-excluded' : ''}`}
              onClick={() => selectDate(value)}>
              <b>{day.date()}</b>
              {isExcluded ? <small>跳過</small> : <>
                {isFrom && <small>{t('appAdReport.rangeStart')}</small>}
                {isTo && <small>{t('appAdReport.rangeEnd')}</small>}
              </>}
            </button>
          })}</div>
        </section>
      })}
    </div>
  </MerchantBottomSheet>
}
