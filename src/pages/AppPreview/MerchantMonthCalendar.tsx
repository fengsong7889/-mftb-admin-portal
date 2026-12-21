/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
import { useEffect, useMemo, useState } from 'react'
import dayjs from 'dayjs'
import { useTranslation } from 'react-i18next'
import type { AdReviveInventoryCell } from '@/api/adPromotion'
import { formatAdAmount } from '../_shared/ad-promotion/adCurrency'
import {
  buildCalendarGrid,
  buildMonthList,
  isPresaleDate,
} from '../_shared/ad-promotion/dayPickerConstants'

interface MerchantMonthCalendarProps {
  presaleDays: number
  cells: AdReviveInventoryCell[]
  selectedDates: string[]
  onToggleDate: (date: string) => void
  onPresaleClick: (date: string) => void
}

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六']

/** 盘活复苏移动月历：只接收当前商圈格子，月份与待开售口径复用后台共享件 */
export default function MerchantMonthCalendar({
  presaleDays,
  cells,
  selectedDates,
  onToggleDate,
  onPresaleClick,
}: MerchantMonthCalendarProps) {
  const { t } = useTranslation('merchantApp')
  const [currentMonth, setCurrentMonth] = useState(() => dayjs().startOf('month'))
  const months = useMemo(() => {
    const monthList = buildMonthList(presaleDays)
    // APP 只保留可售月份和最近一个待开售月，不沿用后台的整页补齐。
    const nextPresaleIndex = monthList.findIndex(month => isPresaleDate(month.startOf('month'), presaleDays))
    if (nextPresaleIndex >= 0) return monthList.slice(0, nextPresaleIndex + 1)
    const lastMonth = monthList[monthList.length - 1]
    return lastMonth ? [...monthList, lastMonth.add(1, 'month')] : monthList
  }, [presaleDays])
  const grid = useMemo(() => buildCalendarGrid(currentMonth), [currentMonth])
  const cellMap = useMemo(() => {
    const map = new Map<string, AdReviveInventoryCell>()
    cells.forEach((cell) => map.set(cell.bizDate, cell))
    return map
  }, [cells])

  useEffect(() => {
    setCurrentMonth(dayjs().startOf('month'))
  }, [presaleDays])

  return (
    <div className="ap-cal-card">
      <div className="ap-cal-monthstrip" aria-label="選擇月份">
        {months.map((month) => {
          const key = month.format('YYYY-MM')
          const presale = isPresaleDate(month.startOf('month'), presaleDays)
          return (
            <button
              key={key}
              type="button"
              className={`ap-cal-month${currentMonth.isSame(month, 'month') ? ' is-active' : ''}`}
              onClick={() => setCurrentMonth(month)}
            >
              <span>{month.year() === dayjs().year() ? month.format('M月') : month.format('YY年M月')}</span>
              {presale ? <em>待開售</em> : null}
            </button>
          )
        })}
      </div>
      <div className="ap-cal-weekdays">
        {WEEKDAYS.map((day) => <span key={day}>{day}</span>)}
      </div>
      <div className="ap-cal-grid">
        {grid.flatMap((week, weekIndex) => week.map((date, dayIndex) => {
          if (!date) {
            return <span key={`${weekIndex}-${dayIndex}`} className="ap-cal-cell is-empty" />
          }
          const dateStr = date.format('YYYY-MM-DD')
          // 与后台购买页按自然日判断一致，过去日期不因残留库存显示为可购或售罄。
          const past = date.isBefore(dayjs(), 'day')
          const presale = !past && isPresaleDate(date, presaleDays)
          const cell = cellMap.get(dateStr)
          const selected = !past && selectedDates.includes(dateStr)
          const soldOut = !past && !presale && !!cell && (cell.remaining <= 0 || cell.status === 'soldOut')
          const unavailable = past || (!presale && !cell)
          const className = [
            'ap-cal-cell',
            selected ? 'is-selected' : '',
            presale ? 'is-presale' : '',
            soldOut ? 'is-soldout' : '',
            unavailable ? 'is-unavailable' : '',
          ].filter(Boolean).join(' ')
          return (
            <button
              key={dateStr}
              type="button"
              className={className}
              disabled={soldOut || unavailable}
              onClick={() => {
                if (presale) onPresaleClick(dateStr)
                else if (!soldOut && !unavailable) onToggleDate(dateStr)
              }}
            >
              <span className="ap-cal-day">{date.date()}</span>
              {presale ? (
                <span className="ap-cal-stock">待開售</span>
              ) : soldOut ? (
                <span className="ap-cal-stock">售罄</span>
              ) : unavailable ? (
                <>
                  <span className="ap-cal-stock">{past ? t('purchaseUnselectable') : '不可售'}</span>
                  <span className="ap-cal-price">—</span>
                </>
              ) : (
                <>
                  <span className="ap-cal-price">{formatAdAmount(cell?.dailyPrice)}</span>
                  <span className="ap-cal-stock">餘{(cell?.remaining ?? 0)}</span>
                </>
              )}
            </button>
          )
        }))}
      </div>
    </div>
  )
}
