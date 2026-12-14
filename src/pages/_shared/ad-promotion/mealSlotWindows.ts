/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 餐段时段的时间窗：全系统唯一取值口径
 * <p>
 * 真值在「平台支撑系统》规则中心》廣告銷售規則」的 5 条时段规则（meal_slot_*_range）。
 * 本模块是所有消费端（购买页时段标签、订单详情推广状态判定、时段推荐预设时段）的统一读取入口：
 * 规则未配置或格式非法时回落到内置默认值（与后端 AdOrderServiceImpl.computeStarEffectiveStatus 同口径），
 * 保证「规则还没配」时系统行为与现状完全一致。
 * <p>
 * 单独成文件：判定口径被多个页面复用，且组件文件混导出会破坏 Fast Refresh。
 */
import { getSystemRuleValue } from '@/hooks/useSystemRules'

export const MEAL_SLOT_KEYS = ['breakfast', 'lunch', 'afternoon', 'dinner', 'supper'] as const
export type MealSlotKey = (typeof MEAL_SLOT_KEYS)[number]

/** 规则中心规则 key（每个时段一条，值形如 `06:00-10:00`） */
export const MEAL_SLOT_RULE_KEYS: Record<MealSlotKey, string> = {
  breakfast: 'meal_slot_breakfast_range',
  lunch: 'meal_slot_lunch_range',
  afternoon: 'meal_slot_afternoon_range',
  dinner: 'meal_slot_dinner_range',
  supper: 'meal_slot_supper_range',
}

/** 时段展示名（与 orderUtils.MEAL_SLOT_LABEL 同名，避免两处命名漂移） */
export const MEAL_SLOT_LABELS: Record<MealSlotKey, string> = {
  breakfast: '早餐',
  lunch: '午餐',
  afternoon: '下午茶',
  dinner: '晚餐',
  supper: '宵夜',
}

/** 内置兜底时间窗（规则缺失或格式非法时使用） */
const FALLBACK_RANGES: Record<MealSlotKey, [string, string]> = {
  breakfast: ['06:00', '10:00'],
  lunch: ['10:00', '13:00'],
  afternoon: ['13:00', '17:00'],
  dinner: ['17:00', '21:00'],
  supper: ['21:00', '24:00'],
}

/**
 * 餐段格子索引（半小时一格，0 = 00:00）。
 * <p>
 * 刻意不由时间窗推导：它是与后端库存 timeSlots 的匹配键（购物车覆盖判定、可售格数都按它算），
 * 改它会直接影响下单库存匹配。要让格子索引跟随规则变化，需第二阶段与后端库存口径一起改。
 */
export const MEAL_SLOT_CELL_INDEXES: Record<MealSlotKey, number[]> = {
  breakfast: [14, 15, 16, 17, 18, 19],
  lunch: [22, 23, 24, 25, 26, 27],
  afternoon: [28, 29, 30, 31, 32, 33],
  dinner: [34, 35, 36, 37, 38, 39, 40, 41],
  supper: [42, 43, 44, 45, 46, 47, 0, 1, 2, 3],
}

export interface SlotWindow {
  /** 相对当天 00:00 的分钟偏移 */
  startMin: number
  /** 结束偏移；跨零点时大于 1440 */
  endMin: number
  /** 展示用起止时刻（保持配置写法，如 `21:00` / `05:00`） */
  startLabel: string
  endLabel: string
}

/** 全天格子（商品维度全天售卖格 / 无餐段明细） */
const FULL_DAY: SlotWindow = { startMin: 0, endMin: 24 * 60, startLabel: '00:00', endLabel: '24:00' }

function parseHm(text: string): number | null {
  const m = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(text.trim())
  if (!m) return null
  const hour = Number(m[1])
  const minute = Number(m[2])
  if (minute > 59 || hour > 24 || (hour === 24 && minute > 0)) return null
  return hour * 60 + minute
}

/**
 * 解析 `HH:mm-HH:mm`（兼容 ~ / – / — / 至 分隔与单位数小时）；非法值回 null。
 * 结束时间早于开始时间视为跨零点（宵夜 21:00-05:00）。
 */
export function parseSlotRange(raw: unknown): SlotWindow | null {
  if (typeof raw !== 'string') return null
  const parts = raw.trim().split(/\s*(?:-|~|–|—|至)\s*/)
  if (parts.length !== 2) return null
  const startMin = parseHm(parts[0])
  const endRaw = parseHm(parts[1])
  if (startMin == null || endRaw == null) return null
  return {
    startMin,
    endMin: endRaw <= startMin ? endRaw + 24 * 60 : endRaw,
    startLabel: parts[0].trim(),
    endLabel: parts[1].trim(),
  }
}

/** 起止时刻（时段推荐定价的 startTime/endTime）→ 时间窗；缺任一端回 null */
export function windowFromTimes(start?: string | null, end?: string | null): SlotWindow | null {
  if (!start || !end) return null
  return parseSlotRange(`${start}-${end}`)
}

/**
 * 时间选择器安全的时刻写法：`24:00` 不是合法时刻，转成 `00:00`（配合跨零点语义，结束早于开始即视为次日）。
 * 只用于要喂给 TimePicker/dayjs 的场景；展示文案仍用配置原文。
 */
export function normalizeHmForPicker(hm: string): string {
  return hm.trim() === '24:00' ? '00:00' : hm.trim()
}

/** 某餐段的时间窗：规则中心优先，回落内置默认 */
export function getMealSlotWindow(key: MealSlotKey): SlotWindow {
  return parseSlotRange(getSystemRuleValue(MEAL_SLOT_RULE_KEYS[key]))
    ?? parseSlotRange(FALLBACK_RANGES[key].join('-'))!
}

const LABEL_TO_KEY: Record<string, MealSlotKey> = Object.fromEntries(
  MEAL_SLOT_KEYS.map(key => [MEAL_SLOT_LABELS[key], key]),
) as Record<string, MealSlotKey>

/**
 * 时段 key / 展示名 → 时间窗。
 * 识别不了的时段名（如运营自命名时段）回 null，由调用方按「当天 00:00 起推广中」的按天口径兜底，不猜时间窗。
 * 空值与「全天」按全天处理。
 */
export function slotWindowOf(slot?: string | null): SlotWindow | null {
  if (!slot) return FULL_DAY
  if (slot === '全天' || slot === 'fullDay' || slot === 'All Day') return FULL_DAY
  const key = (MEAL_SLOT_KEYS as readonly string[]).includes(slot)
    ? (slot as MealSlotKey)
    : LABEL_TO_KEY[slot]
  return key ? getMealSlotWindow(key) : null
}
