/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属作者个人所有的专有软件，完整许可见仓库根目录 LICENSE。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchAdOrderPromotionData, type AdOrderPromotionReport } from './adPromotion'
const api = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('./request', () => ({ default: api, SILENT_HEADER: 'X-Silent', isBackendUnavailable: () => false }))
const valid = (): AdOrderPromotionReport => ({
  orderNo: 'ORDER1', algoType: 15, source: 'MOCK', dataVersion: 1,
  summary: { totalImpressions: 10, totalClicks: 1, promotionDays: 1, promotionSlots: 0, averageClickRate: 10,
    purchasedImpressions: 100, consumedImpressions: 10, remainingImpressions: 90 },
  records: [{ recordKey: 'R1', date: '2026-12-19', impressions: 10, clicks: 1, clickRate: 10, consumedAmount: 2,
    paths: { totalImpressions: 10, totalClicks: 1, unattributedImpressions: 0, unattributedClicks: 0,
      rows: [{ waterfallId: 'P1', strategyCode: 'PB1', strategyName: '路徑', impressions: 10, clicks: 1 }] } }],
})
beforeEach(() => vi.clearAllMocks())
describe('共享推广报告响应契约', () => {
  it.each(['MOCK', 'REAL'] as const)('%s 合法报告原样返回，不重新生成数字', async source => {
    const value = { ...valid(), source }
    api.get.mockResolvedValue(value)
    expect(await fetchAdOrderPromotionData('ORDER1')).toBe(value)
    expect(api.get).toHaveBeenCalledWith('/ad/orders/ORDER1/promotion-data', expect.objectContaining({ headers: { 'X-Silent': '1' } }))
  })
  it.each([
    ['订单归属', (r: AdOrderPromotionReport) => { r.orderNo = 'OTHER' }],
    ['来源', (r: AdOrderPromotionReport) => { r.source = 'OTHER' as never }],
    ['版本', (r: AdOrderPromotionReport) => { r.dataVersion = 0 }],
    ['曝光量', (r: AdOrderPromotionReport) => { r.records[0].impressions = -1 }],
    ['点击上限', (r: AdOrderPromotionReport) => { r.records[0].clicks = 11 }],
    ['消耗金额', (r: AdOrderPromotionReport) => { r.records[0].consumedAmount = -1 }],
    ['路径合计', (r: AdOrderPromotionReport) => { r.records[0].paths.rows[0].impressions = 9 }],
    ['总量', (r: AdOrderPromotionReport) => { r.summary.totalImpressions = 11 }],
    ['剩余曝光', (r: AdOrderPromotionReport) => { r.summary.remainingImpressions = 91 }],
    ['非整数数量', (r: AdOrderPromotionReport) => { r.summary.purchasedImpressions = 100.5 }],
    ['重复路径', (r: AdOrderPromotionReport) => { r.records[0].paths.rows.push({ ...r.records[0].paths.rows[0] }) }],
    ['重复记录', (r: AdOrderPromotionReport) => { r.records.push({ ...r.records[0] }) }],
    ['CTR', (r: AdOrderPromotionReport) => { r.summary.averageClickRate = 101 }],
  ] as const)('%s 不合法时拒绝展示', async (_name, mutate) => {
    const value = valid(); mutate(value); api.get.mockResolvedValue(value)
    await expect(fetchAdOrderPromotionData('ORDER1')).rejects.toThrow()
  })
  it('关闭模拟数据后的空报告仍保留真实购买量，不报格式错误', async () => {
    const value = valid(); value.source = 'EMPTY'; value.dataVersion = 0; value.records = []
    Object.assign(value.summary, { totalImpressions: 0, totalClicks: 0, promotionDays: 0, averageClickRate: 0, consumedImpressions: 0, remainingImpressions: 100 })
    api.get.mockResolvedValue(value)
    expect(await fetchAdOrderPromotionData('ORDER1')).toBe(value)
  })
})
