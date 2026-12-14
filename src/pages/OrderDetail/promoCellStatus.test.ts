/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { describe, expect, it } from 'vitest'
import dayjs from 'dayjs'
import { OrderStatus } from './orderUtils'
import { resolveCellStatus } from './promoCellStatus'
import type { SlotWindow } from '../_shared/ad-promotion/mealSlotWindows'

/** 晚餐格：17:00-21:00（与后端 computeStarEffectiveStatus 同口径） */
const DINNER: SlotWindow = { startMin: 17 * 60, endMin: 21 * 60, startLabel: '17:00', endLabel: '21:00' }

describe('按天推广的格子状态', () => {
  const now = dayjs('2026-12-14 09:00:00')

  it('到当天 00:00 即推广中，不跟随可能滞后的订单总状态', () => {
    expect(resolveCellStatus({ orderStatus: OrderStatus.PENDING_PROMOTION, date: '2026-12-14', now }))
      .toBe(OrderStatus.PROMOTING)
    expect(resolveCellStatus({ orderStatus: OrderStatus.PROMOTING, date: '2026-12-14', now }))
      .toBe(OrderStatus.PROMOTING)
  })

  it('过去为已完成、未来为待推广', () => {
    expect(resolveCellStatus({ orderStatus: OrderStatus.PROMOTING, date: '2026-12-13', now }))
      .toBe(OrderStatus.PROMOTED)
    expect(resolveCellStatus({ orderStatus: OrderStatus.PENDING_PROMOTION, date: '2026-12-15', now }))
      .toBe(OrderStatus.PENDING_PROMOTION)
  })
})

describe('按时段推广的格子状态', () => {
  it('同一天的不同餐段各自判定（用户口径：1号早餐已完成、2号晚餐推广中、3号早餐待推广）', () => {
    const now = dayjs('2026-12-02 18:00:00')
    const breakfast: SlotWindow = { startMin: 6 * 60, endMin: 10 * 60, startLabel: '06:00', endLabel: '10:00' }
    expect(resolveCellStatus({ orderStatus: OrderStatus.PROMOTING, date: '2026-12-01', window: breakfast, now }))
      .toBe(OrderStatus.PROMOTED)
    expect(resolveCellStatus({ orderStatus: OrderStatus.PROMOTING, date: '2026-12-02', window: DINNER, now }))
      .toBe(OrderStatus.PROMOTING)
    expect(resolveCellStatus({ orderStatus: OrderStatus.PROMOTING, date: '2026-12-03', window: breakfast, now }))
      .toBe(OrderStatus.PENDING_PROMOTION)
  })

  it('时段开始前仍是待推广，结束后转已完成', () => {
    expect(resolveCellStatus({ orderStatus: OrderStatus.PROMOTING, date: '2026-12-14', window: DINNER, now: dayjs('2026-12-14 16:59:00') }))
      .toBe(OrderStatus.PENDING_PROMOTION)
    expect(resolveCellStatus({ orderStatus: OrderStatus.PROMOTING, date: '2026-12-14', window: DINNER, now: dayjs('2026-12-14 21:00:00') }))
      .toBe(OrderStatus.PROMOTED)
  })
})

describe('终态订单的格子状态', () => {
  const now = dayjs('2026-12-14 12:00:00')

  it('已退款一律已取消：退款只可能发生在推广开始前', () => {
    expect(resolveCellStatus({ orderStatus: OrderStatus.REFUNDED, date: '2026-12-10', now }))
      .toBe(OrderStatus.CANCELLED)
    expect(resolveCellStatus({ orderStatus: OrderStatus.REFUNDED, date: '2026-12-20', window: DINNER, now }))
      .toBe(OrderStatus.CANCELLED)
  })

  it('已取消/已中止保留已跑完的格子，其余跟随终态', () => {
    expect(resolveCellStatus({ orderStatus: OrderStatus.CANCELLED, date: '2026-12-10', now }))
      .toBe(OrderStatus.PROMOTED)
    expect(resolveCellStatus({ orderStatus: OrderStatus.CANCELLED, date: '2026-12-20', now }))
      .toBe(OrderStatus.CANCELLED)
    expect(resolveCellStatus({ orderStatus: OrderStatus.ABORTED, date: '2026-12-20', now }))
      .toBe(OrderStatus.ABORTED)
  })
})
