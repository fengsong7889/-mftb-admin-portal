/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * toDetailOrder 真實訂單的推廣數據填充口徑（無敵星星 / 盤活復甦）。
 * <p>
 * 效果回流接口至今没有，按既定约定先用 mock 填充；此前只有時段推薦走了这套过渡逻辑，
 * 导致真实入库的星星单——尤其「已推廣完成」——详情一片空白。这里钉住：
 * 已投放的格子才给数据、待推廣与未投放即取消不给、其他类型不被顺手改动。
 */
import { describe, expect, it } from 'vitest'
import dayjs from 'dayjs'
import { toDetailOrder } from './mockOrderData'
import type { AdOrderDetail, AdOrderPromotionReport } from '@/api/adPromotion'

const yesterday = dayjs().subtract(2, 'day').format('YYYY-MM-DD')
const today = dayjs().format('YYYY-MM-DD')
const nextWeek = dayjs().add(7, 'day').format('YYYY-MM-DD')

/** 星星订单：3 格（其中一格已退款），日期可控 */
function starVo(overrides: Partial<AdOrderDetail> = {}): AdOrderDetail {
  return {
    orderNo: 'DDWD202612020000',
    algoType: 1,
    algoId: 101,
    algoName: '團購星星門店',
    algoCode: 'SFWD20261130001',
    brand: 'flashBee',
    channel: 4,
    groupCode: 'GRP0001',
    groupName: '閃蜂餐飲集團',
    status: 2,
    orderTime: Date.now(),
    itemCount: 3,
    originalAmount: 600,
    discountAmount: 120,
    actualAmount: 480,
    refundAmount: 0,
    refundEnabled: 1,
    regions: [1],
    items: [
      { id: 1, bizDate: yesterday, region: 1, mealSlot: 'breakfast', originalPrice: 200, salePrice: 160, deliveryStatus: 2 },
      { id: 2, bizDate: yesterday, region: 1, mealSlot: 'lunch', originalPrice: 200, salePrice: 160, deliveryStatus: 2 },
      { id: 3, bizDate: today, region: 1, mealSlot: 'dinner', originalPrice: 200, salePrice: 160, deliveryStatus: 3 },
    ],
    ...overrides,
  } as unknown as AdOrderDetail
}

function savedReport(vo: AdOrderDetail): AdOrderPromotionReport {
  const records = vo.items.map((item, index) => ({
    recordKey: `${vo.algoType}:${item.id}`, date: item.bizDate, region: '-', slot: item.mealSlot ?? undefined,
    productId: item.productId ?? undefined, productName: item.productName ?? undefined,
    impressions: 1000 + index * 100, clicks: 100 + index * 10, clickRate: 10,
    paths: { rows: [], totalImpressions: 1000 + index * 100, totalClicks: 100 + index * 10,
      unattributedImpressions: 1000 + index * 100, unattributedClicks: 100 + index * 10 },
  }))
  return { orderNo: vo.orderNo, algoType: vo.algoType, source: 'MOCK', dataVersion: 3, records,
    summary: { totalImpressions: records.reduce((sum, r) => sum + r.impressions, 0),
      totalClicks: records.reduce((sum, r) => sum + r.clicks, 0), averageClickRate: 10, promotionDays: 2, promotionSlots: 3 } }
}

const adapt = (vo: AdOrderDetail, report?: AdOrderPromotionReport) => toDetailOrder(vo, undefined, undefined, report)

describe('toDetailOrder 仅消费已保存的推广报告', () => {
  it('未取得报告时不在本地生成随机曝光，订单身份与金额仍正常', () => {
    const vo = starVo({ status: 3, adName: '冬季推廣', pricingNo: 'DJ1' })
    const order = adapt(vo)
    expect(order.promoData).toBeUndefined()
    expect(order.adName).toBe('冬季推廣')
    expect(order.pricingNo).toBe('DJ1')
    expect(order.actualPrice).toBe(480)
  })

  it('每个已保存格子的曝光、点击、CTR 与路径原样透传', () => {
    const vo = starVo({ status: 3 }), report = savedReport(vo)
    const rows = adapt(vo, report).promoData ?? []
    expect(rows).toHaveLength(3)
    rows.forEach((row, index) => {
      expect(row.recordKey).toBe(report.records[index].recordKey)
      expect(row.impressions).toBe(report.records[index].impressions)
      expect(row.clicks).toBe(report.records[index].clicks)
      expect(row.clickRate).toBe(10)
      expect(row.paths).toEqual(report.records[index].paths)
      expect(row.date).toBe(report.records[index].date)
    })
    expect(adapt(vo, report).promoData).toEqual(rows)
  })

  it('待推广/未来投放：服务端空报告不会被前端补造数字', () => {
    const vo = starVo({ status: 1, purchaseDays: [nextWeek] }), report = savedReport(vo)
    report.records = []
    expect(adapt(vo, report).promoData).toEqual([])
    expect(adapt(vo).promoData).toBeUndefined()
  })

  it('退款后保留服务端历史，未投放取消仍按空报告展示', () => {
    const vo = starVo({ status: 4 }), report = savedReport(vo)
    expect(adapt(vo, report).promoData).toHaveLength(3)
    report.records = []
    expect(adapt(starVo({ status: 5 }), report).promoData).toEqual([])
  })

  it('七类广告均可消费同一契约，不再只给星星/盘活本地随机数据', () => {
    for (const algoType of [1, 2, 3, 5, 13, 15, 16]) {
      const vo = starVo({ algoType, status: 3 }), report = savedReport(vo)
      expect(adapt(vo, report).promoData?.map(r => r.impressions)).toEqual([1000, 1100, 1200])
    }
  })

  it('商品维度与格子归属均保留', () => {
    const vo = starVo({ status: 3, items: [
      { id: 1, bizDate: yesterday, region: 1, mealSlot: 'breakfast', productId: 'GD9001', productName: '火鍋套餐', originalPrice: 200, salePrice: 160, deliveryStatus: 2 },
      { id: 2, bizDate: yesterday, region: 1, mealSlot: 'lunch', productId: 'GD9002', productName: '代金券', originalPrice: 200, salePrice: 160, deliveryStatus: 2 },
    ] })
    const order = adapt(vo, savedReport(vo))
    expect(order.promoData?.map(r => [r.productId, r.productName])).toEqual([['GD9001', '火鍋套餐'], ['GD9002', '代金券']])
    expect(order.slotPrices.map(sp => sp.productId)).toEqual(['GD9001', 'GD9002'])
  })

  it('其它订单的报告不能串入当前订单', () => {
    const vo = starVo(), report = savedReport(vo)
    report.orderNo = 'OTHER'
    expect(adapt(vo, report).promoData).toBeUndefined()
  })

  it('模拟效果改变不改变成交金额与退款开关', () => {
    const vo = starVo(), report = savedReport(vo)
    report.records[0].impressions = 12345
    const order = adapt(vo, report)
    expect(order.actualPrice).toBe(vo.actualAmount)
    expect(order.originalPrice).toBe(vo.originalAmount)
    expect(order.refundEnabled).toBe(true)
  })
})
