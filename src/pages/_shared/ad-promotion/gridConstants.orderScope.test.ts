/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 广告销售两个 Tab → 订单列表的频道范围契约。
 * <p>
 * 订单列表是两个 Tab 共用的一页，分流全靠跳转时带的 channels 参数：带错就等于把外卖单
 * 递给团购入口（反之亦然）。同时 tab 必须一起回传，否则从列表点「購買廣告」会掉回外卖 Tab。
 */
import { describe, expect, it } from 'vitest'
import { buildAdSalesOrderUrl, tabOrderChannels } from './gridConstants'

describe('廣告銷售入口的訂單頻道分流', () => {
  it('美食外賣 Tab 給外賣+超市百貨，團購到店 Tab 只給團購到店', () => {
    expect(tabOrderChannels('delivery')).toEqual([2, 3])
    expect(tabOrderChannels('groupBuy')).toEqual([4])
    // 两个 Tab 的频道集合不得重叠，否则同一笔单在两个入口都出现
    expect(tabOrderChannels('delivery').some(c => tabOrderChannels('groupBuy').includes(c))).toBe(false)
  })

  it('跳转地址同时带类型、来源、频道范围与 Tab 回链', () => {
    const url = buildAdSalesOrderUrl('無敵星星', 'groupBuy')
    const [path, search] = url.split('?')
    const params = new URLSearchParams(search)

    expect(path).toBe('/promotion-order-manage')
    expect(params.get('type')).toBe('無敵星星')
    expect(params.get('from')).toBe('ad-sales')
    expect(params.get('channels')).toBe('4')
    expect(params.get('tab')).toBe('groupBuy')
  })

  it('频道范围用逗号串下发（后端按 List<Integer> 绑定），不是数组重复键', () => {
    const params = new URLSearchParams(buildAdSalesOrderUrl('投流廣告', 'delivery').split('?')[1])

    expect(params.getAll('channels')).toEqual(['2,3'])
  })
})
