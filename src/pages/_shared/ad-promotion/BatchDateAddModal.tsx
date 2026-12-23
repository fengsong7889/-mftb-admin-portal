/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
import { useState, type ReactNode } from 'react'
import { Button, DatePicker, Modal } from 'antd'
import type { Dayjs } from 'dayjs'
import ExcludedWeekdayPicker from './ExcludedWeekdayPicker'

interface BatchDateAddModalProps {
  minDate: string
  maxDate: string
  disabled?: boolean
  confirmDisabled?: boolean
  extra?: ReactNode
  /** 无敌星星专属投放范围，其它广告不传。 */
  scope?: ReactNode
  /** 清空额外范围选择，不清空主日历。 */
  onClear?: () => void
  /** 只读当前已加载的可售状态；缺库存时由调用页拒绝。 */
  isDateAvailable?: (date: string) => boolean
  /** 追加日期草稿；返回 false 时保留弹窗供用户修正。 */
  onConfirm: (dates: string[]) => boolean | void
}

/** 一次性批量操作：区间、星期与指定日期排除全部收在弹窗内。 */
export default function BatchDateAddModal({
  minDate, maxDate, disabled, confirmDisabled, extra, scope, onClear, isDateAvailable, onConfirm,
}: BatchDateAddModalProps) {
  const [open, setOpen] = useState(false)
  const [from, setFrom] = useState<Dayjs | null>(null)
  const [to, setTo] = useState<Dayjs | null>(null)
  const range = from && to && !from.isAfter(to, 'day') ? [from, to] as const : null
  const [weekdays, setWeekdays] = useState<number[]>([])
  const [excluded, setExcluded] = useState<Dayjs[]>([])
  const dates: string[] = []
  let skipped = 0
  if (range) {
    const excludedKeys = new Set(excluded.map(date => date.format('YYYY-MM-DD')))
    for (let date = range[0].startOf('day'); !date.isAfter(range[1], 'day'); date = date.add(1, 'day')) {
      const key = date.format('YYYY-MM-DD')
      if (key < minDate || key > maxDate || weekdays.includes(date.day()) || excludedKeys.has(key)
        || (isDateAvailable && !isDateAvailable(key))) skipped++
      else dates.push(key)
    }
  }
  const clearConditions = () => {
    setFrom(null); setTo(null); setWeekdays([]); setExcluded([])
    onClear?.()
  }
  const outsideWindow = (date: Dayjs) => date.format('YYYY-MM-DD') < minDate || date.format('YYYY-MM-DD') > maxDate
  return <>
    <Button disabled={disabled} onClick={() => {
      setFrom(null); setTo(null); setWeekdays([]); setExcluded([]); setOpen(true)
    }}>批量添加投放日期</Button>
    <Modal open={open && !disabled} className="ad-batch-date-modal" width={720}
      title={<div className="ad-batch-date-heading">
        <b>批量添加投放日期</b>
        <span>僅追加可選日期，保留原有選擇。</span>
      </div>}
      onCancel={() => setOpen(false)}
      footer={<div className="ad-batch-date-footer">
        <div className="ad-batch-date-result" aria-live="polite">
          <b>{range ? <>符合日期規則 <strong>{dates.length}</strong> 天</> : '請選擇投放日期範圍'}</b>
          {range && <span>排除 {skipped} 天 · 重疊日期只計一次</span>}
        </div>
        <div className="ad-batch-date-actions">
          <Button onClick={clearConditions}>清空</Button>
          <Button type="primary" disabled={!dates.length || confirmDisabled}
            onClick={() => { if (dates.length && !confirmDisabled && onConfirm(dates) !== false) setOpen(false) }}>添加到日曆</Button>
        </div>
      </div>}>
      <div className="ad-batch-date-body">
        {extra && <div className="ad-batch-date-extra">{extra}</div>}
        {scope && <section className="ad-batch-date-scope">
          <b className="ad-batch-date-section-title">投放範圍</b>
          {scope}
        </section>}
        <section>
          <b className="ad-batch-date-section-title">投放日期範圍</b>
          <div className="ad-batch-date-range">
            <div className="ad-batch-date-field">
              <span>開始日期</span>
              <DatePicker value={from} format="YYYY/MM/DD" variant="borderless" aria-label="開始日期"
                onChange={value => { setFrom(value); setExcluded([]) }}
                disabledDate={date => outsideWindow(date) || (!!to && date.isAfter(to, 'day'))} />
            </div>
            <span className="ad-batch-date-range-divider">至</span>
            <div className="ad-batch-date-field">
              <span>結束日期</span>
              <DatePicker value={to} format="YYYY/MM/DD" variant="borderless" aria-label="結束日期"
                onChange={value => { setTo(value); setExcluded([]) }}
                disabledDate={date => outsideWindow(date) || (!!from && date.isBefore(from, 'day'))} />
            </div>
          </div>
        </section>
        <section className="ad-batch-date-filters">
          <ExcludedWeekdayPicker variant="batch" value={weekdays} onChange={setWeekdays} />
          <div className="ad-batch-date-exclusions">
            <b className="ad-batch-date-section-title">指定排除日期</b>
            <div className="ad-batch-date-exclusion-chips">
              {excluded.map(date => <Button key={date.format('YYYY-MM-DD')} aria-label={`取消排除 ${date.format('YYYY-MM-DD')}`}
                onClick={() => setExcluded(current => current.filter(item => !item.isSame(date, 'day')))}>{date.format('M月D日')} ×</Button>)}
              <DatePicker multiple value={excluded} disabled={!range} className="ad-batch-date-exclusion-picker"
                aria-label="選擇排除日期" placeholder="＋ 選擇日期（可多選）" maxTagCount={0}
                suffixIcon={null} allowClear={false}
                onChange={value => setExcluded((value ?? []).sort((a, b) => a.valueOf() - b.valueOf()))}
                disabledDate={date => !range || date.isBefore(range[0], 'day') || date.isAfter(range[1], 'day')} />
            </div>
          </div>
        </section>
      </div>
    </Modal>
  </>
}
