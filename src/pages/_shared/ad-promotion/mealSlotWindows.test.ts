/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { describe, expect, it, vi } from 'vitest'

/**
 * 时段窗真值来自规则中心（sys_config → localStorage 同步缓存）。
 * 这里直接替掉读取函数：既避免测试依赖后端，也让「运营改了时段」这条分支可测。
 */
const { ruleValues } = vi.hoisted(() => ({ ruleValues: {} as Record<string, string> }))

vi.mock('@/hooks/useSystemRules', () => ({
  getSystemRuleValue: (key: string) => ruleValues[key],
}))

import {
  getMealSlotWindow,
  normalizeHmForPicker,
  parseSlotRange,
  slotWindowOf,
  windowFromTimes,
} from './mealSlotWindows'

describe('parseSlotRange', () => {
  it('解析标准写法，24:00 作为结束时间合法', () => {
    expect(parseSlotRange('06:00-10:00')).toMatchObject({ startMin: 360, endMin: 600 })
    expect(parseSlotRange('21:00-24:00')).toMatchObject({ startMin: 1260, endMin: 1440 })
  })

  it('兼容运营会写的分隔符、单位数小时与带秒时刻', () => {
    expect(parseSlotRange('13:00~17:00')).toMatchObject({ startMin: 780, endMin: 1020 })
    expect(parseSlotRange('9:00 至 11:00')).toMatchObject({ startMin: 540, endMin: 660 })
    expect(parseSlotRange('10:00:00-13:00:00')).toMatchObject({ startMin: 600, endMin: 780 })
  })

  it('结束早于开始视为跨零点，宵夜 21:00-05:00 落到次日', () => {
    expect(parseSlotRange('21:00-05:00')).toMatchObject({ startMin: 1260, endMin: 1740 })
  })

  it('非法值返回 null 而不是抛错，由调用方回落默认', () => {
    expect(parseSlotRange('')).toBeNull()
    expect(parseSlotRange('06:00')).toBeNull()
    expect(parseSlotRange('morning-noon')).toBeNull()
    expect(parseSlotRange('25:00-26:00')).toBeNull()
    expect(parseSlotRange('06:60-10:00')).toBeNull()
    expect(parseSlotRange(60)).toBeNull()
  })
})

describe('时段取值口径', () => {
  it('规则未配置时回落内置默认（与后端 MealSlotWindow 逐字对齐）', () => {
    expect(getMealSlotWindow('breakfast')).toMatchObject({ startMin: 360, endMin: 600 })
    expect(getMealSlotWindow('dinner')).toMatchObject({ startMin: 1020, endMin: 1260 })
    expect(getMealSlotWindow('supper')).toMatchObject({ startMin: 1260, endMin: 1440 })
  })

  it('规则配置后按配置取值，运营改时段不需要改代码', () => {
    ruleValues.meal_slot_breakfast_range = '07:30-11:00'
    expect(getMealSlotWindow('breakfast')).toMatchObject({ startMin: 450, endMin: 660 })
    expect(slotWindowOf('早餐')).toMatchObject({ startMin: 450 })
    expect(slotWindowOf('breakfast')).toMatchObject({ startMin: 450 })
    delete ruleValues.meal_slot_breakfast_range
  })

  it('识别不了的时段名回 null，由调用方按天兜底而不是猜窗口', () => {
    expect(slotWindowOf('自定義時段 1')).toBeNull()
    expect(slotWindowOf('')).toMatchObject({ startMin: 0, endMin: 1440 })
    expect(slotWindowOf('全天')).toMatchObject({ startMin: 0, endMin: 1440 })
  })

  it('时段推荐定价的起止时刻同样按跨零点解析', () => {
    expect(windowFromTimes('21:00', '02:00')).toMatchObject({ startMin: 1260, endMin: 1560 })
    expect(windowFromTimes('06:00', null)).toBeNull()
  })

  it('24:00 不是合法时刻，喂给时间选择器前转成 00:00', () => {
    expect(normalizeHmForPicker('24:00')).toBe('00:00')
    expect(normalizeHmForPicker('06:30')).toBe('06:30')
  })
})
