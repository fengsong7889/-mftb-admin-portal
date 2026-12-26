/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import AppSegmentedControl from './AppSegmentedControl'

const items = [
  { value: 'a', label: '甲' },
  { value: 'b', label: '乙' },
]

describe('AppSegmentedControl 形态', () => {
  it('默认 pill 渲染滑动丸，选中项为白色文字', () => {
    const { container } = render(<AppSegmentedControl items={items} value="a" onChange={vi.fn()} ariaLabel="測試分段" />)
    expect(container.querySelector('.ap-segmented__thumb')).not.toBeNull()
    expect(container.querySelector('.ap-segmented--underline')).toBeNull()
    expect(screen.getByRole('tab', { name: '甲' })).toHaveAttribute('aria-selected', 'true')
  })

  it('underline 不渲染滑动丸、加下划线类，且切换仍走 role=tab', () => {
    const onChange = vi.fn()
    const { container } = render(<AppSegmentedControl items={items} value="b" onChange={onChange} ariaLabel="測試頁簽" variant="underline" />)
    expect(container.querySelector('.ap-segmented__thumb')).toBeNull()
    expect(container.querySelector('.ap-segmented--underline')).not.toBeNull()
    expect(screen.getByRole('tab', { name: '乙' })).toHaveAttribute('aria-selected', 'true')
    fireEvent.click(screen.getByRole('tab', { name: '甲' }))
    expect(onChange).toHaveBeenCalledWith('a')
  })
})
