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
import type { AdOrderDetail } from '@/api/adPromotion'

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

describe('toDetailOrder 真實星星/盤活訂單的推廣數據', () => {
  it('已推廣完成：每格都出曝光/點擊/轉化，不再是一片零值', () => {
    const order = toDetailOrder(starVo({ status: 3 }))

    const records = order.promoData ?? []
    expect(records).toHaveLength(3)
    records.forEach(rec => {
      expect(rec.impressions).toBeGreaterThan(0)
      expect(rec.clicks).toBeGreaterThan(0)
      expect(rec.clickRate).toBeGreaterThan(0)
      expect(rec.clickRate).toBeLessThan(100)
      expect(rec.date).toBeTruthy()
      expect(rec.waterfallName).toBeTruthy()
    })
  })

  it('待推廣：不生成推廣數據（還沒投放，给数据就是谎报效果）', () => {
    expect(toDetailOrder(starVo({ status: 1 })).promoData).toBeUndefined()
  })

  it('推廣中：只算已过去的投放日，未到期的格子不提前给量', () => {
    const order = toDetailOrder(starVo({
      status: 2,
      items: [
        { id: 1, bizDate: yesterday, region: 1, mealSlot: 'breakfast', originalPrice: 200, salePrice: 160, deliveryStatus: 2 },
        { id: 2, bizDate: nextWeek, region: 1, mealSlot: 'lunch', originalPrice: 200, salePrice: 160, deliveryStatus: 1 },
        { id: 3, bizDate: nextWeek, region: 1, mealSlot: 'dinner', originalPrice: 200, salePrice: 160, deliveryStatus: 1 },
      ],
    }))

    const records = order.promoData ?? []
    expect(records).toHaveLength(1)
    expect(records[0].date).toBe(yesterday)
  })

  it('退款前有投放 → 仍保留效果数据；未投放就取消 → 不给', () => {
    // 后端 4=已退款、5=已取消
    expect(toDetailOrder(starVo({ status: 4 })).promoData?.length).toBe(3)
    expect(toDetailOrder(starVo({ status: 5, items: [
      { id: 1, bizDate: nextWeek, region: 1, mealSlot: 'breakfast', originalPrice: 200, salePrice: 160, deliveryStatus: 1 },
    ] })).promoData).toBeUndefined()
  })

  it('盤活復甦同样补齐（明细无餐段，按日期出条目）', () => {
    const order = toDetailOrder(starVo({
      algoType: 3,
      status: 3,
      items: [
        { id: 1, bizDate: yesterday, region: 1, originalPrice: 300, salePrice: 270, deliveryStatus: 2 },
        { id: 2, bizDate: today, region: 1, originalPrice: 300, salePrice: 270, deliveryStatus: 2 },
      ],
    }))

    expect(order.promoData).toHaveLength(2)
    expect(order.promoData?.[0].impressions).toBeGreaterThan(0)
  })

  it('商品订单：推广数据按「商品×商圈×时段」出条目，效果才能分商品看', () => {
    const order = toDetailOrder(starVo({
      status: 3,
      items: [
        { id: 1, bizDate: yesterday, region: 1, mealSlot: 'breakfast', productId: 'GD9001', productName: '火鍋套餐', originalPrice: 200, salePrice: 160, deliveryStatus: 2 },
        { id: 2, bizDate: yesterday, region: 1, mealSlot: 'lunch', productId: 'GD9002', productName: '代金券', originalPrice: 200, salePrice: 160, deliveryStatus: 2 },
      ],
    }))

    const records = order.promoData ?? []
    expect(records).toHaveLength(2)
    expect(records.map(r => [r.productId, r.productName])).toEqual([['GD9001', '火鍋套餐'], ['GD9002', '代金券']])
    // 格子表也要带上商品归属，列表行才能按商品合并
    expect(order.slotPrices.map(sp => sp.productId)).toEqual(['GD9001', 'GD9002'])
  })

  it('其他类型不被顺手改动：時段推薦仍走自己的口径，人氣商家仍為空', () => {
    expect(toDetailOrder(starVo({ algoType: 5, status: 3 })).promoData).toBeUndefined()
    expect(toDetailOrder(starVo({ algoType: 13, status: 3 })).promoData).toBeUndefined()
  })
})
