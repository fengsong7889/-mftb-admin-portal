/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 停售广告沉底的分区契约。
 * <p>
 * 卡片顺序的真源是「銷售定價」的拖拽排序，本函数只在渲染层把停售项挪到末尾。两条最容易
 * 被改坏的性质：① 两组内部必须保持真源顺序（用 sort 比较器实现就会因稳定性判定而洗牌）；
 * ② 不得改动传入数组（写回顺序等于把「停售」当成用户拖出来的结果持久化，开关重开就回不了原位）。
 */
import { describe, expect, it } from 'vitest'
import { putSoldOutLast } from './soldOutOrdering'

describe('停售廣告沉底的穩定分區', () => {
  it('没有停售项时顺序原样不动', () => {
    expect(putSoldOutLast(['star', 'newStore', 'traffic'], () => false)).toEqual(['star', 'newStore', 'traffic'])
  })

  it('停售项整体沉底，两组各自的相对顺序保持真源顺序', () => {
    const order = putSoldOutLast(
      ['star', 'newStore', 'traffic', 'popular', 'signboard'],
      key => key === 'newStore' || key === 'traffic',
    )
    expect(order).toEqual(['star', 'popular', 'signboard', 'newStore', 'traffic'])
  })

  it('全部停售时不产生二次洗牌', () => {
    expect(putSoldOutLast(['star', 'newStore', 'traffic'], () => true)).toEqual(['star', 'newStore', 'traffic'])
  })

  it('不改动传入数组：渲染层排序不得污染拖拽真源', () => {
    const items = ['star', 'newStore']
    putSoldOutLast(items, key => key === 'star')
    expect(items).toEqual(['star', 'newStore'])
  })
})
