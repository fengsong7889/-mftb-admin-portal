/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
import { describe, expect, it } from 'vitest'
import type { AdPricingRevive } from '@/api/adPromotion'
import {
  calcReviveQuote,
  filterEligibleRevivePricings,
  parseReviveCancelFeeTiers,
  revivePricingName,
} from './revivePurchaseRules'

const store = { storeCode: 'S1', groupCode: 'G1', region: 1 }
const basePricing: AdPricingRevive = {
  id: 1,
  algoId: 10,
  algoName: '盤活復甦-澳門',
  adName: '開業甦醒方案',
  pricingNo: 'DJPH0001',
  brand: 'flashBee',
  channel: 2,
  status: 1,
  presaleDays: 180,
  regionPrices: [{ region: 1, dailyPrice: 100, dailySalesLimit: 2 }],
}

describe('盘活复苏可购定价筛选', () => {
  it('按品牌、频道、状态、屏蔽名单与当前商圈收窄', () => {
    const list: AdPricingRevive[] = [
      basePricing,
      { ...basePricing, id: 2, brand: 'mFood' },
      { ...basePricing, id: 3, channel: 3 },
      { ...basePricing, id: 4, status: 2 },
      { ...basePricing, id: 5, saleBlockReason: 'BINDING_MISMATCH' },
      { ...basePricing, id: 6, regionPrices: [{ region: 2, dailyPrice: 100, dailySalesLimit: 2 }] },
      {
        ...basePricing,
        id: 7,
        blockMerchant: 1,
        blockList: JSON.stringify([{ storeCode: 'S1' }]),
      },
    ]

    expect(filterEligibleRevivePricings(list, { brand: 'flashBee', channel: 2, store }))
      .toEqual([basePricing])
  })

  it('门店未配置商圈或频道不在盘活复苏可售范围时返回空', () => {
    expect(filterEligibleRevivePricings([basePricing], {
      brand: 'flashBee', channel: 2, store: { ...store, region: null },
    })).toEqual([])
    expect(filterEligibleRevivePricings([basePricing], {
      brand: 'flashBee', channel: 4, store,
    })).toEqual([])
  })
})

describe('盘活复苏报价', () => {
  it('按天数命中梯度折扣并按赠送天数抵扣', () => {
    const result = calcReviveQuote({
      days: 3,
      originalTotal: 300,
      tiers: [{ minDays: 3, discount: 95 }],
      giftDaysBalance: 2,
      giftDaysUsed: 1,
      giftMode: 'manual',
    })
    expect(result).toMatchObject({
      discountPercent: 95,
      discountedTotal: 285,
      discountAmount: 15,
      effectiveGiftDays: 1,
      giftDeduction: 95,
      payableAmount: 190,
    })
  })

  it('纯赠送模式自动使用全部可用赠送天数', () => {
    const result = calcReviveQuote({
      days: 3,
      originalTotal: 300,
      tiers: [],
      giftDaysBalance: 2,
      giftDaysUsed: 0,
      giftMode: 'auto',
    })
    expect(result.effectiveGiftDays).toBe(2)
    expect(result.giftDeduction).toBe(200)
    expect(result.payableAmount).toBe(100)
  })
})

describe('盘活复苏展示辅助', () => {
  it('广告名称缺失时回落算法名称', () => {
    expect(revivePricingName({ ...basePricing, adName: '' })).toBe('盤活復甦-澳門')
  })

  it('取消扣费梯度按剩余天数升序并限制比例范围', () => {
    expect(parseReviveCancelFeeTiers(JSON.stringify([
      { remainDays: 7, ratio: 20 },
      { remainDays: 1, ratio: 120 },
    ]))).toEqual([
      { remainDays: 1, ratio: 100 },
      { remainDays: 7, ratio: 20 },
    ])
  })
})
