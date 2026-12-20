/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { useMemo, useState } from 'react'
import dayjs from 'dayjs'
import { useTranslation } from 'react-i18next'
import { readTextArray } from '@/i18n'
import { buildCalendarGrid, buildMonthList, isPresaleDate } from '../_shared/ad-promotion/dayPickerConstants'

interface MerchantTimeSlotCalendarProps {
  presaleDays: number
  selectedDates: string[]
  unavailableLabel: (date: string) => string | null
  onToggleDate: (date: string) => void
  onPresaleClick: (date: string) => void
  /** 新店赠送仅在有效期内选日期，不显示未来待开售月份及日期。 */
  showPresaleDates?: boolean
  note?: string
}

/** 时段推荐按日期售卖，没有商圈库存数量；只复用盘活复苏月历外观，不伪造余量或日价。 */
export default function MerchantTimeSlotCalendar({
  presaleDays, selectedDates, unavailableLabel, onToggleDate, onPresaleClick,
  showPresaleDates = true, note,
}: MerchantTimeSlotCalendarProps) {
  const { t } = useTranslation('merchantApp')
  const weekdays = readTextArray(t, 'purchaseWeekdayShort', 'merchantApp.purchaseWeekdayShort')
  const [currentMonth, setCurrentMonth] = useState(() => dayjs().startOf('month'))
  const months = useMemo(() => {
    const list = buildMonthList(presaleDays)
    const nextPresale = list.findIndex(month => isPresaleDate(month.startOf('month'), presaleDays))
    return nextPresale >= 0 ? list.slice(0, nextPresale + (showPresaleDates ? 1 : 0)) : list
  }, [presaleDays, showPresaleDates])
  const grid = useMemo(() => buildCalendarGrid(currentMonth), [currentMonth])

  return <div className="ap-cal-card ap-ts-calendar">
    <div className="ap-cal-monthstrip" aria-label={t('adSales:selectMonth')}>
      {months.map(month => <button key={month.format('YYYY-MM')} type="button"
        className={`ap-cal-month${currentMonth.isSame(month, 'month') ? ' is-active' : ''}`}
        aria-pressed={currentMonth.isSame(month, 'month')} onClick={() => setCurrentMonth(month)}>
        <span>{month.format(t(month.year() === dayjs().year() ? 'purchaseMonthFormat' : 'purchaseCrossYearMonthFormat'))}</span>
        {showPresaleDates && isPresaleDate(month.startOf('month'), presaleDays) && <em>{t('purchasePresale')}</em>}
      </button>)}
    </div>
    <div className="ap-cal-weekdays">{weekdays.map(day => <span key={day}>{day}</span>)}</div>
    <div className="ap-cal-grid">
      {grid.flatMap((week, row) => week.map((date, col) => {
        if (!date) return <span key={`${row}-${col}`} className="ap-cal-cell is-empty" />
        const value = date.format('YYYY-MM-DD')
        const past = date.isBefore(dayjs(), 'day')
        const outsideWindow = !past && isPresaleDate(date, presaleDays)
        const presale = showPresaleDates && outsideWindow
        const unavailable = past || (!showPresaleDates && outsideWindow)
        const blocked = !unavailable && !presale ? unavailableLabel(value) : null
        const selected = !unavailable && !presale && !blocked && selectedDates.includes(value)
        const label = unavailable ? t('purchaseUnselectable') : presale ? t('purchasePresale') : blocked || t(selected ? 'purchaseSelected' : 'purchaseSelectable')
        return <button key={value} type="button" aria-label={`${date.format(t('purchaseMonthDayFormat'))} ${label}`}
          aria-pressed={selected} disabled={unavailable || !!blocked}
          className={['ap-cal-cell', selected ? 'is-selected' : '', presale ? 'is-presale' : '',
            unavailable || blocked ? 'is-unavailable' : ''].filter(Boolean).join(' ')}
          onClick={() => presale ? onPresaleClick(value) : onToggleDate(value)}>
          <span className="ap-cal-day">{date.date()}</span><span className="ap-cal-stock">{label}</span>
        </button>
      }))}
    </div>
    <div className="ap-traffic-section-desc ap-ts-calendar-note">{note ?? t('purchaseCalendarNote')}</div>
  </div>
}
