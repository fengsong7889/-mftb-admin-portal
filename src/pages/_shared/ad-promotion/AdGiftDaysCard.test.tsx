/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属作者个人所有的专有软件，完整许可见仓库根目录 LICENSE。
 */
import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '@/i18n'
import AdGiftDaysCard from './AdGiftDaysCard'

describe('AdGiftDaysCard', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('zh-TW')
  })

  it('展示可用、本次使用与用后剩余，且不重复展示抵扣金额', () => {
    render(<AdGiftDaysCard available={5} value={2} max={3} onChange={vi.fn()} />)
    expect(screen.getByText('可用 5 天')).toBeInTheDocument()
    expect(screen.getByText('本次使用')).toBeInTheDocument()
    expect(screen.getByRole('spinbutton', { name: '贈送天數抵扣' })).toHaveValue(2)
    expect(screen.getByText('用後剩餘 3 天')).toBeInTheDocument()
    expect(screen.queryByText('抵扣金額')).toBeNull()
    expect(screen.queryByText(/- MOP/)).toBeNull()
  })

  it('全部抵扣使用本次订单上限，输入值始终限制在 0 到上限之间', () => {
    const onChange = vi.fn()
    render(<AdGiftDaysCard available={5} value={0} max={3} onChange={onChange} />)
    fireEvent.click(screen.getByRole('button', { name: '全部抵扣' }))
    expect(onChange).toHaveBeenCalledWith(3)
    fireEvent.change(screen.getByRole('spinbutton', { name: '贈送天數抵扣' }), { target: { value: '99' } })
    expect(onChange).toHaveBeenLastCalledWith(3)
    fireEvent.change(screen.getByRole('spinbutton', { name: '贈送天數抵扣' }), { target: { value: '-2' } })
    expect(onChange).toHaveBeenLastCalledWith(0)
  })

  it('可用额度为零时只展示统一空态，不渲染输入框', () => {
    render(<AdGiftDaysCard available={0} value={0} max={0} onChange={vi.fn()} />)
    expect(screen.getByText('無')).toBeInTheDocument()
    expect(screen.queryByRole('spinbutton')).toBeNull()
    expect(screen.queryByRole('button', { name: '全部抵扣' })).toBeNull()
  })

  it('投流广告按曝光次数展示，不出现天数单位', () => {
    render(<AdGiftDaysCard available={100} value={20} max={50} onChange={vi.fn()} unit="exposure" />)
    expect(screen.getByText('可用 100 次')).toBeInTheDocument()
    expect(screen.getByText('用後剩餘 80 次')).toBeInTheDocument()
    expect(screen.getByRole('spinbutton', { name: '贈送曝光抵扣' })).toBeInTheDocument()
  })

  it('仅配置现金价值时展示折算与订单封顶说明', () => {
    render(<AdGiftDaysCard available={30} value={5} max={5} onChange={vi.fn()} cashValue={10} />)
    expect(screen.getByText('每份贈送折算 MOP 10/天')).toBeInTheDocument()
    expect(screen.getByText('按訂單應付金額封頂抵扣')).toBeInTheDocument()
  })

  it('只读场景展示使用数值，不渲染输入框与全部抵扣按钮', () => {
    const { container } = render(<AdGiftDaysCard available={28} value={1} max={28} readOnly />)
    expect(container.querySelector('.ap-gift-days-stat > b')).toHaveTextContent('1 天')
    expect(screen.getByText('用後剩餘 27 天')).toBeInTheDocument()
    expect(screen.queryByRole('spinbutton')).toBeNull()
    expect(screen.queryByRole('button', { name: '全部抵扣' })).toBeNull()
  })
})
