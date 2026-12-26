/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
import { useEffect, useMemo, useState } from 'react'
import dayjs from 'dayjs'
import { useTranslation } from 'react-i18next'
import type { AdReviveInventoryCell } from '@/api/adPromotion'
import { formatAdNumber } from '../_shared/ad-promotion/adCurrency'
import {
  buildCalendarGrid,
  buildMonthList,
  isPresaleDate,
} from '../_shared/ad-promotion/dayPickerConstants'

export interface MerchantMonthCalendarDateCell {
  bizDate: string
  price: number
  available: boolean
  statusLabel?: string
}

interface MerchantMonthCalendarProps {
  presaleDays: number
  cells: AdReviveInventoryCell[]
  selectedDates: string[]
  onToggleDate: (date: string) => void
  onPresaleClick: (date: string) => void
  /** date=非库存型日期格子；不传时保持盘活复苏库存口径。 */
  variant?: 'inventory' | 'date'
  dateCells?: MerchantMonthCalendarDateCell[]
  unavailableLabel?: (date: string) => string | null
  /** 可购日期默认显示「可購買」；不需要该冗余文案时传空字符串。 */
  availableLabel?: string
}

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六']

/** 盘活复苏移动月历：只接收当前商圈格子，月份与待开售口径复用后台共享件；date 形态供金字招牌等非库存格子复用。 */
export default function MerchantMonthCalendar({
  presaleDays,
  cells,
  selectedDates,
  onToggleDate,
  onPresaleClick,
  variant = 'inventory',
  dateCells = [],
  unavailableLabel,
  availableLabel = '可購買',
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
    const map = new Map<string, MerchantMonthCalendarDateCell>()
    if (variant === 'date') {
      dateCells.forEach((cell) => map.set(cell.bizDate, cell))
      return map
    }
    cells.forEach((cell) => map.set(cell.bizDate, {
      bizDate: cell.bizDate,
      price: cell.dailyPrice,
      available: cell.status === 'available' && cell.remaining > 0,
      statusLabel: cell.status === 'soldOut' || cell.remaining <= 0 ? '售罄' : `餘${cell.remaining}`,
    }))
    return map
  }, [cells, dateCells, variant])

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
              <span>{month.format(t('purchaseYearMonthFormat'))}</span>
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
          const blocked = !past && !presale && !!cell && !cell.available
          const unavailable = past || (!presale && !cell)
          const className = [
            'ap-cal-cell',
            selected ? 'is-selected' : '',
            presale ? 'is-presale' : '',
            blocked ? 'is-soldout' : '',
            unavailable ? 'is-unavailable' : '',
          ].filter(Boolean).join(' ')
          return (
            <button
              key={dateStr}
              type="button"
              className={className}
              disabled={blocked || unavailable}
              onClick={() => {
                if (presale) onPresaleClick(dateStr)
                else if (!blocked && !unavailable) onToggleDate(dateStr)
              }}
            >
              <span className="ap-cal-day">{date.date()}</span>
              {presale ? (
                <span className="ap-cal-stock">待開售</span>
              ) : blocked ? (
                <span className="ap-cal-stock">{cell?.statusLabel || '不可選'}</span>
              ) : unavailable ? (
                <>
                  <span className="ap-cal-stock">{unavailableLabel?.(dateStr) || (past ? t('purchaseUnselectable') : '不可售')}</span>
                  <span className="ap-cal-price">—</span>
                </>
              ) : (
                <>
                  <span className="ap-cal-price">{formatAdNumber(cell?.price, 0)}</span>
                  <span className="ap-cal-stock">{cell?.statusLabel ?? availableLabel}</span>
                </>
              )}
            </button>
          )
        }))}
      </div>
    </div>
  )
}
