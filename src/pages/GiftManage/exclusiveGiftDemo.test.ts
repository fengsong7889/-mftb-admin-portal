/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { describe, expect, it } from 'vitest'
import {
  DEMO_ROWS,
  buildActiveRefs,
  buildPaths,
  grantStatus,
  remainingQuota,
  usedPercent,
  type ExclusivePathRow,
} from './exclusiveGiftDemo'

const sum = (rows: ExclusivePathRow[], pick: (row: ExclusivePathRow) => number) =>
  rows.reduce((total, row) => total + pick(row), 0)

describe('專屬贈送演示夾具', () => {
  it('路徑明細嚴格守恆：各瀑布流合計 + 未歸因 = 該行總量，且餘量不為負', () => {
    for (const row of DEMO_ROWS) {
      const paths = buildPaths(row)
      const attributed = paths.filter(path => !path.unattributed)
      const rest = paths.find(path => path.unattributed)
      expect(rest).toBeDefined()
      expect(sum(attributed, p => p.impressions) + (rest?.impressions ?? 0)).toBe(row.impressions)
      expect(sum(attributed, p => p.clicks) + (rest?.clicks ?? 0)).toBe(row.clicks)
      expect(sum(attributed, p => p.attributedOrders) + (rest?.attributedOrders ?? 0)).toBe(row.attributedOrders)
      expect(rest?.impressions ?? 0).toBeGreaterThanOrEqual(0)
      expect(rest?.clicks ?? 0).toBeGreaterThanOrEqual(0)
      expect(rest?.attributedOrders ?? 0).toBeGreaterThanOrEqual(0)
    }
  })

  it('狀態判定：額度用盡 → completed；無有效引用 → disabled；其餘 promoting', () => {
    for (const row of DEMO_ROWS) {
      const status = grantStatus(row)
      if (row.quotaUsed >= row.quotaTotal) expect(status).toBe('completed')
      else if (row.activeRefCount === 0) expect(status).toBe('disabled')
      else expect(status).toBe('promoting')
      expect(remainingQuota(row)).toBe(Math.max(row.quotaTotal - row.quotaUsed, 0))
      expect(usedPercent(row)).toBeGreaterThanOrEqual(0)
      expect(usedPercent(row)).toBeLessThanOrEqual(100)
    }
  })

  it('當前有效引用與路徑狀態一致：有效引用全部為啟用，已停用行沒有任何啟用路徑', () => {
    for (const row of DEMO_ROWS) {
      const refs = buildActiveRefs(row)
      expect(refs).toHaveLength(row.activeRefCount)
      const enabled = buildPaths(row).filter(path => path.waterfallStatus === 'enabled')
      expect(enabled).toHaveLength(refs.length)
      if (row.activeRefCount === 0) expect(enabled).toHaveLength(0)
    }
  })

  it('聯盟路徑的訂單明細條數等於下單數量', () => {
    for (const row of DEMO_ROWS.filter(item => item.benefitUnit === 'order')) {
      for (const path of buildPaths(row)) {
        expect(path.orders).toHaveLength(path.attributedOrders)
      }
    }
  })

  it('同一行重複生成結果完全一致（穩定哈希、可復現）', () => {
    for (const row of DEMO_ROWS.slice(0, 12)) {
      expect(buildPaths(row)).toEqual(buildPaths(row))
      expect(buildActiveRefs(row)).toEqual(buildActiveRefs(row))
    }
  })
})
