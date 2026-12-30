/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { describe, expect, it } from 'vitest'
import {
  MERCHANT_BUSINESS, buildMerchantOrderDetailUrl, buildMerchantOrderListUrl,
  defaultBusinessOfStore, merchantBusinessType, merchantOrderChannels, merchantPurchaseChannels,
  normalizeMerchantBusiness, storeSupportsBusiness,
} from './merchantPromotionContext'

describe('商家推广业务上下文', () => {
  it('外卖与团购的业务类型、订单频道和购买频道互不混用', () => {
    expect(merchantBusinessType(MERCHANT_BUSINESS.DELIVERY)).toBe(1)
    expect(merchantBusinessType(MERCHANT_BUSINESS.GROUP_BUY)).toBe(2)
    expect(merchantOrderChannels(MERCHANT_BUSINESS.DELIVERY)).toBe('2,3')
    expect(merchantOrderChannels(MERCHANT_BUSINESS.GROUP_BUY)).toBe('4')
    expect(merchantPurchaseChannels(MERCHANT_BUSINESS.DELIVERY)).toEqual([2, 3])
    expect(merchantPurchaseChannels(MERCHANT_BUSINESS.GROUP_BUY)).toEqual([4])
  })

  it('门店业务使用独立频道码，未知参数默认拒绝', () => {
    expect(storeSupportsBusiness({ bizChannel: '1,2' }, MERCHANT_BUSINESS.DELIVERY)).toBe(true)
    expect(storeSupportsBusiness({ bizChannel: '1,2' }, MERCHANT_BUSINESS.GROUP_BUY)).toBe(false)
    expect(storeSupportsBusiness({ bizChannel: '3' }, MERCHANT_BUSINESS.GROUP_BUY)).toBe(true)
    expect(defaultBusinessOfStore({ bizChannel: '3' })).toBe(MERCHANT_BUSINESS.GROUP_BUY)
    expect(defaultBusinessOfStore({ bizChannel: '1,3' })).toBe(MERCHANT_BUSINESS.DELIVERY)
    expect(normalizeMerchantBusiness('groupBuy')).toBe(MERCHANT_BUSINESS.GROUP_BUY)
    expect(normalizeMerchantBusiness('other')).toBeNull()
  })

  it('商家订单链接保留完整上下文且不再伪装成广告投放来源', () => {
    const list = new URL(buildMerchantOrderListUrl({
      business: MERCHANT_BUSINESS.GROUP_BUY, storeCode: 'S1', brand: 'flashBee', type: '投流廣告',
    }), 'https://example.test')
    expect(list.pathname).toBe('/promotion-sales-config/orders')
    expect(list.searchParams.get('biz')).toBe('groupBuy')
    expect(list.searchParams.get('channels')).toBe('4')
    expect(list.searchParams.get('from')).toBeNull()

    const detail = new URL(buildMerchantOrderDetailUrl({
      business: MERCHANT_BUSINESS.DELIVERY, storeCode: 'S1', brand: 'mFood', orderNo: 'AD1',
    }), 'https://example.test')
    expect(detail.pathname).toBe('/order-detail')
    expect(detail.searchParams.get('id')).toBe('AD1')
    expect(detail.searchParams.get('from')).toBe('merchant-promotion')
    expect(detail.searchParams.get('biz')).toBe('delivery')
  })
})
