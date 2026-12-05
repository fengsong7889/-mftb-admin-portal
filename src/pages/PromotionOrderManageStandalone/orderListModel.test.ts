/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { describe, expect, it, beforeEach } from 'vitest'
import { AppType, RecommendChannel, Region } from '@mftb/contracts/recommendConstants'
import { OrderStatus, RecommendType, type BaseOrderItem } from '../_shared/promotion-order'
import {
  promotionTargetCode,
  promotionTargetOf,
  productCellOf,
  productScopeHintOf,
  scopeCellOf,
  scopePanelProductsOf,
  seedColumnPrefsIfAbsent,
  storeDisplayLabel,
  type OrderRowModel,
} from './orderListModel'

/** 必填字段给足，用例只覆盖自己关心的差异，避免每处都重抄一遍订单行 */
const BASE_ROW: BaseOrderItem = {
  id: '1',
  orderNo: 'DDWD202612010001',
  algorithmId: 'WD00001',
  promotionName: '無敵星星',
  app: AppType.SHANFENG,
  channel: RecommendChannel.GROUP_BUY,
  region: Region.KOKSAA,
  recommendType: RecommendType.INVINCIBLE_STAR,
  slotPosition: 0,
  groupId: 'JT000001',
  groupName: '閃蜂餐飲集團',
  storeId: 'MD000009',
  storeName: '新馬路店',
  mealSlots: ['lunch'],
  purchaseDate: '2026-12-01',
  originalPrice: 500,
  discountPrice: 400,
  actualPrice: 400,
  status: OrderStatus.PROMOTING,
  orderTime: '2026-12-01 10:00:00',
}

function productRow(overrides: Partial<OrderRowModel> = {}): OrderRowModel {
  return { ...BASE_ROW, targetType: 2, storeId: '', storeName: '', ...overrides } as OrderRowModel
}

describe('推廣對象判定', () => {
  it('targetType 缺失的历史单按门店推广，与后端展示默认值同口径', () => {
    expect(promotionTargetOf(productRow({ targetType: undefined }))).toBe('store')
    expect(promotionTargetCode(productRow({ targetType: null as unknown as number }))).toBe(1)
    expect(promotionTargetCode(productRow({ targetType: 2 }))).toBe(2)
  })
})

describe('推廣商品列', () => {
  it('门店推广不显示商品', () => {
    expect(productCellOf({ ...BASE_ROW, targetType: 1 })).toEqual({ kind: 'empty' })
  })

  it('主表快照与逐商品摘要合并去重，超出预览的收进 +N', () => {
    const cell = productCellOf(productRow({
      productId: 'GD9003',
      productName: '主表商品',
      productSummaries: [
        { productId: 'GD9001', productName: '火鍋套餐' },
        { productId: 'GD9001', productName: '火鍋套餐' },
        { productId: 'GD9002', productName: '代金券' },
      ],
    }), undefined, 2)
    expect(cell.kind).toBe('list')
    if (cell.kind !== 'list') return
    expect(cell.items.map(i => i.pid)).toEqual(['GD9001', 'GD9002'])
    expect(cell.hidden.map(i => i.pid)).toEqual(['GD9003'])
  })

  it('筛选命中的商品排在第一位，即使它原本在第三位', () => {
    const cell = productCellOf(productRow({
      productSummaries: [
        { productId: 'GD9001', productName: 'A' },
        { productId: 'GD9002', productName: 'B' },
        { productId: 'GD9003', productName: 'C' },
      ],
    }), 'GD9003', 2)
    if (cell.kind !== 'list') throw new Error('expected list cell')
    expect(cell.items[0]).toMatchObject({ pid: 'GD9003', hit: true })
    expect(cell.items[1].hit).toBe(false)
  })

  it('已知是多商品但后端没下发清单时标资料不全，不画成「没推商品」', () => {
    expect(productCellOf(productRow({ productCount: 3 }))).toEqual({ kind: 'incomplete' })
    // 单商品且没摘要 → 回退主表快照；主表也没有才是真无商品
    expect(productCellOf(productRow({ productCount: 1, productId: 'GD9001', productName: '套餐' })))
      .toMatchObject({ kind: 'list', items: [{ pid: 'GD9001' }] })
    expect(productCellOf(productRow({ productCount: null }))).toEqual({ kind: 'empty' })
  })
})

describe('推廣範圍列', () => {
  it('门店推广显示订单自身门店，缺失时留空由视图补占位', () => {
    expect(scopeCellOf({ ...BASE_ROW, targetType: 1 })).toEqual({
      kind: 'store', code: 'MD000009', name: '新馬路店',
    })
    expect(scopeCellOf({ ...BASE_ROW, targetType: 1, storeId: '-', storeName: '-' }))
      .toEqual({ kind: 'store', code: undefined, name: undefined })
  })

  it('商品推广的门店按编码去重取并集，同店被两个商品关联只计一次', () => {
    const cell = scopeCellOf(productRow({
      productSummaries: [
        {
          productId: 'GD9001',
          stores: [
            { storeCode: 'MD000001', storeName: '店甲', groupCode: 'JT1', groupName: '集團甲' },
            { storeCode: 'MD000002', storeName: '店乙', groupCode: 'JT2', groupName: '集團乙' },
          ],
        },
        {
          productId: 'GD9002',
          stores: [{ storeCode: 'MD000002', storeName: '店乙', groupCode: 'JT2', groupName: '集團乙' }],
        },
      ],
    }))
    if (cell.kind !== 'products') throw new Error('expected products cell')
    expect(cell.stores.map(s => s.id)).toEqual(['MD000001', 'MD000002'])
    expect(cell.partial).toBe(false)
  })

  it('未下发摘要、未配置绑定、范围不可用三者分开', () => {
    expect(scopeCellOf(productRow({ productSummaries: null }))).toEqual({ kind: 'pending' })
    expect(scopeCellOf(productRow({
      productSummaries: [{ productId: 'GD9001', stores: [] }],
    }))).toEqual({ kind: 'unconfigured', partial: false })
    expect(scopeCellOf(productRow({
      productSummaries: [{ productId: 'GD9001', stores: null }],
    }))).toEqual({ kind: 'unavailable' })
  })

  it('部分商品查不到范围时标范围不完整，不把已知门店数当完整总数', () => {
    const cell = scopeCellOf(productRow({
      productSummaries: [
        { productId: 'GD9001', stores: [{ storeCode: 'MD000001', storeName: '店甲' }] },
        { productId: 'GD9002', stores: null },
      ],
    }))
    expect(cell).toMatchObject({ kind: 'products', partial: true })
  })
})

describe('展开面板的逐商品范围摘要', () => {
  it('商品行保留自己的门店数与集团数，不把并集当成每个商品的范围', () => {
    const cell = productCellOf(productRow({
      productSummaries: [
        {
          productId: 'GD9001',
          stores: [
            { storeCode: 'MD000001', groupCode: 'JT1' },
            { storeCode: 'MD000002', groupCode: 'JT2' },
            { storeCode: 'MD000002', groupCode: 'JT2' },
          ],
        },
        { productId: 'GD9002', stores: [{ storeCode: 'MD000003' }] },
      ],
    }), undefined, 1)
    if (cell.kind !== 'list') throw new Error('expected list cell')
    expect(productScopeHintOf(cell.items[0].stores)).toEqual({ kind: 'stores', storeCount: 2, groupCount: 2 })
    // 只有一家的不写集团数：无归属集团不应被算成跨集团
    expect(productScopeHintOf(cell.hidden[0].stores)).toEqual({ kind: 'stores', storeCount: 1, groupCount: 0 })
  })

  it('未配置与查不到分开', () => {
    expect(productScopeHintOf([])).toEqual({ kind: 'unconfigured' })
    expect(productScopeHintOf(null)).toEqual({ kind: 'unavailable' })
    expect(productScopeHintOf(undefined)).toEqual({ kind: 'unavailable' })
  })
})

describe('門店展示文本', () => {
  it('有编号时拼「編號 · 名稱」，只有名称时不伪造编号', () => {
    expect(storeDisplayLabel({ id: 'MD000001', name: '店甲' })).toBe('MD000001 · 店甲')
    // 缺 storeCode 时 toStoreItem 会把名称塞进 id，两者相等就只读名称
    expect(storeDisplayLabel({ id: '店乙', name: '店乙' })).toBe('店乙')
  })
})

describe('範圍弹窗的逐商品门店', () => {
  const twoProducts = productRow({
    productSummaries: [
      {
        productId: 'GD9001',
        stores: [
          { storeCode: 'MD000001', storeName: '店甲' },
          { storeCode: 'MD000002', storeName: '店乙' },
          { storeCode: 'MD000002', storeName: '店乙' },
        ],
      },
      { productId: 'GD9002', stores: [{ storeCode: 'MD000003', storeName: '店丙' }] },
    ],
  })

  it('同商品内门店按编码去重，一家店不会被读成两家', () => {
    const products = scopePanelProductsOf(twoProducts)
    expect(products[0].stores.map(s => s.id)).toEqual(['MD000001', 'MD000002'])
    expect(products[0].scope).toEqual({ kind: 'stores', storeCount: 2, groupCount: 0 })
  })

  it('命中门店只标本行，并把所属商品排到未命中商品之前', () => {
    const products = scopePanelProductsOf(twoProducts, undefined, 'MD000003')
    expect(products.map(p => p.pid)).toEqual(['GD9002', 'GD9001'])
    expect(products[0].hasHitStore).toBe(true)
    expect(products[0].hit).toBe(false)
    expect(products[0].stores[0]).toMatchObject({ id: 'MD000003', hit: true })
    expect(products[1].stores.every(s => !s.hit)).toBe(true)
  })

  it('商品编号命中优先于门店命中：筛中的商品永远排第一', () => {
    const products = scopePanelProductsOf(twoProducts, 'GD9001', 'MD000003')
    expect(products.map(p => p.pid)).toEqual(['GD9001', 'GD9002'])
    expect(products[0].hit).toBe(true)
  })

  it('未配置与查不到继续分开，折叠成弹窗后不退化成同一个空态', () => {
    const products = scopePanelProductsOf(productRow({
      productSummaries: [
        { productId: 'GD9001', stores: [] },
        { productId: 'GD9002', stores: null },
      ],
    }))
    expect(products.find(p => p.pid === 'GD9001')?.scope).toEqual({ kind: 'unconfigured' })
    expect(products.find(p => p.pid === 'GD9002')?.scope).toEqual({ kind: 'unavailable' })
    expect(products.find(p => p.pid === 'GD9002')?.stores).toEqual([])
  })

  it('门店推广订单没有逐商品范围，弹窗不取数', () => {
    expect(scopePanelProductsOf({ ...BASE_ROW, targetType: 1 })).toEqual([])
  })
})

describe('並集範圍的命中置顶', () => {
  it('命中筛选的门店排到预览第一位，其余保持后端稳定顺序', () => {
    const cell = scopeCellOf(productRow({
      productSummaries: [
        { productId: 'GD9001', stores: [{ storeCode: 'MD000001', storeName: '店甲' }] },
        { productId: 'GD9002', stores: [{ storeCode: 'MD000002', storeName: '店乙' }] },
      ],
    }), 'MD000002')
    if (cell.kind !== 'products') throw new Error('expected products cell')
    expect(cell.stores.map(s => s.id)).toEqual(['MD000002', 'MD000001'])
  })
})

describe('列偏好种子迁移', () => {
  beforeEach(() => localStorage.clear())

  it('目标 key 不存在时复制旧偏好，已存在时绝不覆盖用户调整', () => {
    localStorage.setItem('table-config-legacy', '[{"key":"orderNo"}]')
    seedColumnPrefsIfAbsent('legacy', 'groupbuy')
    expect(localStorage.getItem('table-config-groupbuy')).toBe('[{"key":"orderNo"}]')

    localStorage.setItem('table-config-groupbuy', '[{"key":"orderNo","visible":false}]')
    seedColumnPrefsIfAbsent('legacy', 'groupbuy')
    expect(localStorage.getItem('table-config-groupbuy')).toBe('[{"key":"orderNo","visible":false}]')
    // 旧入口（外卖/店鋪推廣）的偏好必须原样保留
    expect(localStorage.getItem('table-config-legacy')).toBe('[{"key":"orderNo"}]')
  })

  it('旧 key 没有值时不写入空种子，交给默认列配置', () => {
    seedColumnPrefsIfAbsent('missing-legacy', 'groupbuy2')
    expect(localStorage.getItem('table-config-groupbuy2')).toBeNull()
  })
})
