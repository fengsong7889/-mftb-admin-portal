/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 团购到店商品订单的商品行聚合。
 * <p>
 * 商品推广是集团维度下单（订单不选门店），详情页要能回答「推了哪些商品、能在哪些门店核销、
 * 各商品花了多少」。后端聚合的 products 是首选真源（带跨集团门店），
 * 后端未下发时按明细行回落，不能让商品清单整块消失。
 */
import { describe, expect, it } from 'vitest'
import { toProductLines } from './orderUtils'
import type { AdOrderDetail, AdOrderItem } from '@/api/adPromotion'

/**
 * 造商品订单详情：明细只写被测逻辑要读的字段，其余留空。
 * 这里故意不比 `AdOrderItem` 严格，否则加个新字段就要把所有例子补满。
 */
type DetailOverrides = Omit<Partial<AdOrderDetail>, 'items'> & { items?: Array<Partial<AdOrderItem>> }

const detail = (overrides: DetailOverrides): AdOrderDetail => ({
  orderNo: 'DDWD202611300000',
  algoType: 1,
  algoId: 101,
  status: 2,
  targetType: 2,
  productCount: 2,
  items: [],
  ...overrides,
} as unknown as AdOrderDetail)

describe('訂單詳情: 推廣商品行聚合', () => {
  it('优先用后端 products：格子数、金额与跨集团适用门店一并对齐', () => {
    const lines = toProductLines(detail({
      products: [
        {
          productId: 'GD9001', productName: '【火鍋】雙人海鮮火鍋套餐', cellCount: 2, amount: 160, activeCount: 1,
          stores: [
            { storeCode: 'MD000009', storeName: '新馬路店', groupCode: 'JT000001', groupName: '閃蜂集團' },
            { storeCode: 'MD000088', storeName: '華發店', groupCode: 'JT000006', groupName: '灣區集團' },
          ],
        },
        { productId: 'GD9002', productName: '100元代金券', cellCount: 3, amount: 240, activeCount: 3, stores: [] },
      ],
    }))

    expect(lines).toHaveLength(2)
    expect(lines[0]).toMatchObject({
      pid: 'GD9001', name: '【火鍋】雙人海鮮火鍋套餐', cells: 2, amount: 160, active: 1,
    })
    // 门店按“编码即ID、名称可回落”的结构交给跨集团摘要组件
    expect(lines[0].stores).toEqual([
      { id: 'MD000009', name: '新馬路店', groupCode: 'JT000001', groupName: '閃蜂集團' },
      { id: 'MD000088', name: '華發店', groupCode: 'JT000006', groupName: '灣區集團' },
    ])
    // 商品没有绑定门店时是真实的空范围，不是漏算
    expect(lines[1].stores).toEqual([])
  })

  it('后端未下发 products：按明细行回落聚合，已退款格子不计在投数', () => {
    const lines = toProductLines(detail({
      items: [
        { productId: 'GD9001', productName: '火鍋套餐', bizDate: '2026-12-02', salePrice: 100, deliveryStatus: 2 },
        { productId: 'GD9001', productName: '火鍋套餐', bizDate: '2026-12-03', salePrice: 60, deliveryStatus: 3 },
        { productId: 'GD9002', productName: '代金券', bizDate: '2026-12-02', salePrice: 240, deliveryStatus: 2 },
      ],
    }))

    expect(lines.map(l => l.pid)).toEqual(['GD9001', 'GD9002'])
    expect(lines[0]).toMatchObject({ cells: 2, amount: 160, active: 1 })
    expect(lines[1]).toMatchObject({ cells: 1, amount: 240, active: 1 })
  })

  it('明细行没有商品归属时回落主表商品快照；两者都空则不编造商品行', () => {
    const fallback = toProductLines(detail({
      productId: 'GD9004', productName: '五星酒店自助晚餐',
      items: [{ bizDate: '2026-12-02', salePrice: 50, deliveryStatus: 2 }],
    }))
    expect(fallback).toEqual([{ pid: 'GD9004', name: '五星酒店自助晚餐', cells: 1, amount: 50, active: 1, stores: [] }])

    expect(toProductLines(detail({ items: [{ bizDate: '2026-12-02', salePrice: 50 }] }))).toEqual([])
    expect(toProductLines(null)).toEqual([])
  })
})
