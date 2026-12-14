/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 订单明细「推广状态」逐格判定
 * <p>
 * 单独成文件：判定口径被「購買商圈時段與價格」下多张表复用，
 * 且组件文件混导出会破坏 Fast Refresh（react-refresh/only-export-components）。
 * <p>
 * 口径（用户 2026-12-13 定版）：
 * - 按时段推广（无敌星星 / 时段推荐）→ 按「开始日期 + 时段开始时间」逐格判定
 *   （1 号早餐=已完成、2 号晚餐=推广中、3 号早餐=待推广）；时间窗由调用方从
 *   统一口径（规则中心 5 个餐段 / 时段推荐定价配置）取好后传入；
 * - 按天推广的广告 → 到当天 00:00 即推广中；
 * - 订单已退款 → 全部格子为已取消（退款只可能发生在推广开始前，不考虑推广中的状态变化）。
 */
import dayjs from 'dayjs'
import { OrderStatus } from './orderUtils'
import type { SlotWindow } from '../_shared/ad-promotion/mealSlotWindows'

export interface CellStatusInput {
  /** 订单总状态（只用于终态，进行中订单一律按时间判定） */
  orderStatus: OrderStatus
  /** 推广日期 YYYY-MM-DD */
  date: string
  /** 该格的时间窗；不传或 null = 按天（当天 00:00 起推广中） */
  window?: SlotWindow | null
  /** 判定基准时刻（默认当前时间，测试可注入） */
  now?: dayjs.Dayjs
}

/**
 * 单格推广状态。
 * <p>
 * 进行中订单（待推广/推广中/已完成）不看订单总状态、只看时间：总状态由后端按订单整体计算，
 * 可能落后于单格时间（例如订单还在「待推广」但今天已到起投日），格子状态以时间为准。
 */
export function resolveCellStatus({ orderStatus, date, window, now = dayjs() }: CellStatusInput): OrderStatus {
  const dayStart = dayjs(date).startOf('day')
  if (!dayStart.isValid()) return OrderStatus.PENDING_PROMOTION
  const start = dayStart.add(window?.startMin ?? 0, 'minute')
  const end = dayStart.add(window?.endMin ?? 24 * 60, 'minute')

  // 已退款：全部格子记为已取消（退款只可能发生在推广开始前）
  if (orderStatus === OrderStatus.REFUNDED) return OrderStatus.CANCELLED
  // 已取消 / 已中止：已经跑完的格子保留已完成，其余跟随终态
  if (orderStatus === OrderStatus.CANCELLED) return now.isBefore(end) ? OrderStatus.CANCELLED : OrderStatus.PROMOTED
  if (orderStatus === OrderStatus.ABORTED) return now.isBefore(end) ? OrderStatus.ABORTED : OrderStatus.PROMOTED

  if (now.isBefore(start)) return OrderStatus.PENDING_PROMOTION
  if (now.isBefore(end)) return OrderStatus.PROMOTING
  return OrderStatus.PROMOTED
}
