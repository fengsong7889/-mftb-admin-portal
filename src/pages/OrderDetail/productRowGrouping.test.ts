/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 商品维度进表格后的分组与取数口径。
 * <p>
 * 「購買商圈時段與價格」与「推廣數據」两张表同用「商圈 → 商品 → 時段」层级与列序，
 * 表格靠 rowSpan 合并，合并行数算错就会整表错位（少一行则后面串行，多一行则出现空单元格）；
 * 商品详情弹窗的實付單價必须用「金額÷格子數」，取某一行折後價会误导成整件商品的价。
 */
import { describe, expect, it } from 'vitest'
import { groupPromoRowsByRegion, groupSlotRowsByRegion, productInfoOf, toProductLines } from './orderUtils'
import type { PromoRecord, SlotPriceItem } from './orderUtils'
import type { AdOrderDetail } from '@/api/adPromotion'

const cell = (overrides: Partial<SlotPriceItem>): SlotPriceItem => ({
  slot: '午餐', date: '2026-12-02', originalPrice: 100, discount: 10, actualPrice: 100,
  region: 1, ...overrides,
})

const promo = (overrides: Partial<PromoRecord>): PromoRecord => ({
  date: '2026-12-02', region: '黑沙環區', waterfallName: '推薦瀑布流A', position: 1,
  slot: '午市', impressions: 1000, clicks: 60, clickRate: 6,
  ...overrides,
})

describe('訂單詳情: 商圈→商品→時段分組', () => {
  it('商品订单：商圈放最外层，一个商圈只出现一次，商圈内按商品分行', () => {
    const groups = groupSlotRowsByRegion([
      cell({ productId: 'GD9001', productName: '火鍋套餐', region: 1 }),
      cell({ productId: 'GD9001', productName: '火鍋套餐', region: 1, slot: '晚餐' }),
      cell({ productId: 'GD9002', productName: '代金券', region: 1 }),
      cell({ productId: 'GD9001', productName: '火鍋套餐', region: 2 }),
    ], 1)

    expect(groups.map(g => [g.region, g.rowCount])).toEqual([[1, 3], [2, 1]])
    // 商圈 1 下：GD9001 占两行（商品单元格 rowSpan=2）、GD9002 占一行
    expect(groups[0].products.map(p => [p.pid, p.rowCount])).toEqual([['GD9001', 2], ['GD9002', 1]])
    expect(groups[0].products[0].slots.map(s => s.slot)).toEqual(['午餐', '晚餐'])
    // 同一商品跳商圈时在各商圈块下各出现一次：这恰恰是「哪个商圈推了哪个商品」的真实语义
    expect(groups[1].products.map(p => p.pid)).toEqual(['GD9001'])
  })

  it('门店订单：没有商品归属时每个商圈退化成一个商品组，行为与加列前一致', () => {
    const groups = groupSlotRowsByRegion([cell({ region: 1 }), cell({ region: 2, slot: '晚餐' })], 1)

    expect(groups.map(g => [g.region, g.rowCount, g.products.length])).toEqual([[1, 1, 1], [2, 1, 1]])
    expect(groups[0].products[0].pid).toBeUndefined()
  })

  it('缺商圈的格子回落订单主商圈，不会因为 region 为空而分裂出 undefined 组', () => {
    const groups = groupSlotRowsByRegion([cell({ region: undefined }), cell({ region: undefined })], 7)

    expect(groups.map(g => g.region)).toEqual([7])
    expect(groups[0].rowCount).toBe(2)
  })

  it('推廣數據：商圈 → 商品 → 時段三层 rowCount 都要对得上，否则 rowSpan 串列', () => {
    const groups = groupPromoRowsByRegion([
      promo({ productId: 'GD9001', productName: '火鍋套餐', region: '黑沙環區', slot: '午市' }),
      promo({ productId: 'GD9001', productName: '火鍋套餐', region: '黑沙環區', slot: '午市', clicks: 80, clickRate: 8 }),
      promo({ productId: 'GD9001', productName: '火鍋套餐', region: '新馬路區', slot: '晚市' }),
      promo({ productId: 'GD9002', productName: '代金券', region: '黑沙環區', slot: '午市' }),
    ], '全時段')

    // 商圈放最外层：同一个商圈只一个块，块内按商品分行（与格子表列序一致）
    expect(groups.map(g => [g.region, g.rowCount])).toEqual([['黑沙環區', 3], ['新馬路區', 1]])
    expect(groups[0].products.map(p => [p.pid, p.rowCount])).toEqual([['GD9001', 2], ['GD9002', 1]])
    expect(groups[0].products[0].slotGroups[0].slot).toBe('午市')
    expect(groups[0].products[0].slotGroups[0].recs).toHaveLength(2)
  })

  it('没有时段的记录（全天位）用传入的缺省文案分组，不产生 undefined 组键', () => {
    const groups = groupPromoRowsByRegion([promo({ slot: undefined }), promo({ slot: undefined })], '全時段')

    expect(groups).toHaveLength(1)
    expect(groups[0].products[0].pid).toBeUndefined()
    expect(groups[0].products[0].slotGroups.map(s => s.slot)).toEqual(['全時段'])
    expect(groups[0].rowCount).toBe(2)
  })
})

describe('訂單詳情: 商品詳情弹窗取数', () => {
  const detail = {
    orderNo: 'DDWD202611300000',
    targetType: 2,
    products: [
      {
        productId: 'GD9001', productName: '【火鍋】雙人海鮮火鍋套餐', cellCount: 4, amount: 300, activeCount: 4,
        stores: [
          { storeCode: 'MD000009', storeName: '新馬路店', groupCode: 'JT000001', groupName: '閃蜂集團' },
          { storeCode: 'MD000088', storeName: '華發店', groupCode: 'JT000006', groupName: '灣區集團' },
        ],
      },
    ],
    items: [],
  } as unknown as AdOrderDetail

  it('實付單價 = 該商品實付合計 ÷ 格子數，不是某一行的折後價', () => {
    const info = productInfoOf(detail, 'GD9001')

    expect(info).toMatchObject({ pid: 'GD9001', name: '【火鍋】雙人海鮮火鍋套餐', cells: 4, amount: 300, unitPrice: 75 })
    expect(info?.stores).toHaveLength(2)
  })

  it('分摊不整除时保留两位，不把分位误差展示成 MOP 74.999', () => {
    const info = productInfoOf({ ...detail, products: [{ ...detail.products![0], amount: 100, cellCount: 3 }] } as AdOrderDetail, 'GD9001')

    expect(info?.unitPrice).toBe(33.33)
  })

  it('点开的商品不在详情里时返回 undefined，弹窗不渲染空壳', () => {
    expect(productInfoOf(detail, 'GD9999')).toBeUndefined()
    expect(productInfoOf(null, 'GD9001')).toBeUndefined()
  })

  it('后端未下发 products 时仍按明细行回落（弹窗不因旧响应而空白）', () => {
    const fallback = {
      orderNo: 'DDWD202612040000', targetType: 2, productId: 'GD9004', productName: '五星酒店自助晚餐',
      items: [
        { productId: 'GD9004', productName: '五星酒店自助晚餐', salePrice: 50, deliveryStatus: 2 },
        { productId: 'GD9004', productName: '五星酒店自助晚餐', salePrice: 50, deliveryStatus: 2 },
      ],
    } as unknown as AdOrderDetail

    const info = productInfoOf(fallback, 'GD9004')

    expect(info).toMatchObject({ cells: 2, amount: 100, unitPrice: 50 })
    // 回落路径没有门店绑定信息，弹窗要显式说明「未配置」而不是谎称有店
    expect(info?.stores).toEqual([])
    expect(toProductLines(fallback)).toHaveLength(1)
  })
})
