/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
import { useTranslation } from 'react-i18next'
import { readWeekdayShort } from './weekdayLabels'
import './ExcludedWeekdayPicker.css'

interface ExcludedWeekdayPickerProps {
  value: number[]
  onChange: (days: number[]) => void
  variant?: 'desktop' | 'mobile' | 'batch'
}

/** 广告日期选购的排除星期控件；选中表示跳过，不修改门店营业日。 */
export default function ExcludedWeekdayPicker({ value, onChange, variant = 'desktop' }: ExcludedWeekdayPickerProps) {
  const { t } = useTranslation('adSales')
  const weekdays = readWeekdayShort(t)
  const isBatch = variant === 'batch' || variant === 'mobile'
  return <div className="ad-weekday-exclusion" data-variant={variant}>
    <div className="ad-weekday-exclusion__head">
      <b>{isBatch ? '按星期排除' : '不投放星期'}</b>
      <span>{isBatch ? '點擊設為不投放，再點一次恢復' : '選中即跳過，不影響門店營業時間'}</span>
    </div>
    <div className="ad-weekday-exclusion__days" role="group" aria-label={isBatch ? '按星期排除' : '不投放星期'}>
      {weekdays.map((day, index) => {
        const excluded = value.includes(index)
        const label = `${t('weekdayPrefix')}${day}`
        return <button key={index} type="button" className={`ad-weekday-exclusion__day${excluded ? ' is-excluded' : ''}`}
          aria-pressed={excluded} aria-label={`${label}，${excluded ? '已跳過，點擊恢復' : '點擊跳過投放'}`}
          onClick={() => onChange(excluded ? value.filter(item => item !== index) : [...value, index].sort((a, b) => a - b))}>
          <span className="ad-weekday-exclusion__label">{label}</span>
          <span className="ad-weekday-exclusion__status" aria-hidden="true">{excluded ? (isBatch ? '⊘ 不投放' : '⊘跳過') : '\u00a0'}</span>
        </button>
      })}
    </div>
  </div>
}
