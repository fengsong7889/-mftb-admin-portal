/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { describe, expect, it } from 'vitest'
import { isDisplayableByStores } from './storeAggregationTrial'

describe('适用门店聚合裁决', () => {
  it.each([
    { states: ['delisted', 'delisted'], expected: false },
    { states: ['pendingSign', 'pendingSign'], expected: false },
    { states: ['delisted', 'pendingSign'], expected: false },
    { states: ['resting', 'resting'], expected: true },
    { states: ['delisted', 'open'], expected: true },
    { states: ['pendingSign', 'resting'], expected: true },
  ] as const)('门店状态 $states 的展示裁决为 $expected', ({ states, expected }) => {
    expect(isDisplayableByStores(states)).toBe(expected)
  })
})
