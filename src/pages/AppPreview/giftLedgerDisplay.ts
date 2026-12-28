/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */

/**
 * 商家端 APP · 赠送额度流水展示映射（纯逻辑，与组件解耦）。
 *
 * 只决定标签、语义色、金额方向与时间文案；不过滤接口数据、不改业务金额。
 * 后端真实 tradeType：ad_purchase / manual_deduct / auto_expire / ad_refund_restore；
 * 后台历史下拉另兼容 ad_refund，故两种退款取值都映射为「退回」。
 */
export type GiftLedgerTone = 'in' | 'consume' | 'deduct' | 'expire' | 'refund' | 'neutral'

export interface GiftLedgerTradeDisplay {
  tagKey: string
  tone: GiftLedgerTone
  amountTone: 'in' | 'out' | 'neutral'
  timeOnKey: string
}

const TRADE_DISPLAY: Record<string, GiftLedgerTradeDisplay> = {
  ad_purchase: { tagKey: 'giftTagConsume', tone: 'consume', amountTone: 'out', timeOnKey: 'giftConsumedOn' },
  manual_deduct: { tagKey: 'giftTagDeduct', tone: 'deduct', amountTone: 'out', timeOnKey: 'giftDeductedOn' },
  auto_expire: { tagKey: 'giftTagExpire', tone: 'expire', amountTone: 'out', timeOnKey: 'giftExpiredOn' },
  ad_refund_restore: { tagKey: 'giftTagRefund', tone: 'refund', amountTone: 'in', timeOnKey: 'giftRefundedOn' },
  ad_refund: { tagKey: 'giftTagRefund', tone: 'refund', amountTone: 'in', timeOnKey: 'giftRefundedOn' },
}

/** 未知类型保留真实金额方向，标签回落「變動」，绝不猜测业务类型。 */
export function getGiftTradeDisplay(tradeType: string, balanceChange?: number | null): GiftLedgerTradeDisplay {
  const known = TRADE_DISPLAY[tradeType]
  if (known) return known
  const amountTone = balanceChange != null && balanceChange > 0
    ? 'in'
    : balanceChange != null && balanceChange < 0 ? 'out' : 'neutral'
  return { tagKey: 'giftTagOther', tone: 'neutral', amountTone, timeOnKey: 'giftChangedOn' }
}
