/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
import { fireEvent, render, screen } from '@testing-library/react'
import dayjs from 'dayjs'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import i18n from '@/i18n'
import MerchantMonthCalendar from './MerchantMonthCalendar'

describe('MerchantMonthCalendar', () => {
  beforeAll(async () => {
    await i18n.changeLanguage('zh-TW')
  })

  it('可隐藏可购买日期的冗余文案', () => {
    const today = dayjs().format('YYYY-MM-DD')
    render(<MerchantMonthCalendar
      variant="date"
      presaleDays={7}
      cells={[]}
      dateCells={[{ bizDate: today, price: 100, available: true, statusLabel: '' }]}
      selectedDates={[]}
      availableLabel=""
      onToggleDate={vi.fn()}
      onPresaleClick={vi.fn()}
    />)
    expect(screen.getByRole('button', { name: /100/ })).not.toHaveTextContent('可購買')
  })

  it('展示可售日期并支持选择，售罄日期不可点击', () => {
    // 固定到月中：月末跑用例时 +1 天会跨月，售罄格落在默认月份视图外；
    // 旧写法改用昨天，而昨天属过去日期会被渲染成「不可售」，每月 28 号后用例必红。
    vi.useFakeTimers()
    vi.setSystemTime(dayjs().date(15).startOf('day').toDate())
    try {
      const today = dayjs().format('YYYY-MM-DD')
      const soldDateStr = dayjs().add(1, 'day').format('YYYY-MM-DD')
      const onToggleDate = vi.fn()
      const onPresaleClick = vi.fn()
      render(
        <MerchantMonthCalendar
          presaleDays={7}
          cells={[
            { bizDate: today, region: 1, dailyPrice: 100, salesLimit: 2, remaining: 2, status: 'available' },
            { bizDate: soldDateStr, region: 1, dailyPrice: 100, salesLimit: 1, remaining: 0, status: 'soldOut' },
          ]}
          selectedDates={[]}
          onToggleDate={onToggleDate}
          onPresaleClick={onPresaleClick}
        />,
      )

      const todayCell = screen.getByRole('button', { name: /100/ })
      expect(todayCell).not.toHaveTextContent('$')
      fireEvent.click(todayCell)
      expect(onToggleDate).toHaveBeenCalledWith(today)

      const soldOutCell = screen.getByRole('button', { name: /售罄/ })
      expect(soldOutCell).toBeDisabled()
    } finally {
      vi.useRealTimers()
    }
  })
})
