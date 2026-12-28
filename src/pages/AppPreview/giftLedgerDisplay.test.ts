/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { describe, expect, it } from 'vitest'
import { getGiftTradeDisplay } from './giftLedgerDisplay'

describe('getGiftTradeDisplay 赠送额度流水展示映射', () => {
  it.each([
    ['ad_purchase', 'giftTagConsume', 'consume', 'out', 'giftConsumedOn'],
    ['manual_deduct', 'giftTagDeduct', 'deduct', 'out', 'giftDeductedOn'],
    ['auto_expire', 'giftTagExpire', 'expire', 'out', 'giftExpiredOn'],
    ['ad_refund_restore', 'giftTagRefund', 'refund', 'in', 'giftRefundedOn'],
    ['ad_refund', 'giftTagRefund', 'refund', 'in', 'giftRefundedOn'],
  ] as const)('%s 映射为 %s / %s', (tradeType, tagKey, tone, amountTone, timeOnKey) => {
    expect(getGiftTradeDisplay(tradeType, tradeType.startsWith('ad_refund') ? 1 : -1)).toEqual({
      tagKey, tone, amountTone, timeOnKey,
    })
  })

  it('未知类型不猜业务，标签回落变动并按真实金额方向着色', () => {
    expect(getGiftTradeDisplay('future_type', 1)).toEqual({
      tagKey: 'giftTagOther', tone: 'neutral', amountTone: 'in', timeOnKey: 'giftChangedOn',
    })
    expect(getGiftTradeDisplay('future_type', -1)).toEqual({
      tagKey: 'giftTagOther', tone: 'neutral', amountTone: 'out', timeOnKey: 'giftChangedOn',
    })
    expect(getGiftTradeDisplay('future_type', 0)).toEqual({
      tagKey: 'giftTagOther', tone: 'neutral', amountTone: 'neutral', timeOnKey: 'giftChangedOn',
    })
  })
})
