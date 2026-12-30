/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { RecommendChannel } from '@mftb/contracts/recommendConstants'

/** 商家 PC 与 APP 共用的业务入口分类。 */
export const MERCHANT_BUSINESS = {
  DELIVERY: 'delivery',
  GROUP_BUY: 'groupBuy',
} as const

export type MerchantBusiness = typeof MERCHANT_BUSINESS[keyof typeof MERCHANT_BUSINESS]
export type MerchantBusinessType = 1 | 2

/** 业务分类到后端 businessType 的唯一映射。 */
export function merchantBusinessType(business: MerchantBusiness): MerchantBusinessType {
  return business === MERCHANT_BUSINESS.GROUP_BUY ? 2 : 1
}

/** 订单频道使用 RecommendChannel：外卖=2/3，团购=4。 */
export function merchantOrderChannels(business: MerchantBusiness): string {
  return business === MERCHANT_BUSINESS.GROUP_BUY
    ? String(RecommendChannel.GROUP_BUY)
    : `${RecommendChannel.DELIVERY},${RecommendChannel.SUPERMARKET}`
}

/** 购买卡片与定价查询使用 RecommendChannel。 */
export function merchantPurchaseChannels(business: MerchantBusiness): number[] {
  return business === MERCHANT_BUSINESS.GROUP_BUY
    ? [RecommendChannel.GROUP_BUY]
    : [RecommendChannel.DELIVERY, RecommendChannel.SUPERMARKET]
}

export function normalizeMerchantBusiness(value: string | null | undefined): MerchantBusiness | null {
  return value === MERCHANT_BUSINESS.DELIVERY || value === MERCHANT_BUSINESS.GROUP_BUY ? value : null
}

/** 门店 biz_channel 使用另一套编码：1=美食外卖 2=超市百货 3=团购到店。 */
export function storeSupportsBusiness(store: { bizChannel?: string }, business: MerchantBusiness): boolean {
  const channels = (store.bizChannel ?? '').split(',').map(value => value.trim()).filter(Boolean)
  return business === MERCHANT_BUSINESS.GROUP_BUY ? channels.includes('3') : channels.includes('1') || channels.includes('2')
}

export function defaultBusinessOfStore(store: { bizChannel?: string }): MerchantBusiness {
  const channels = (store.bizChannel ?? '').split(',').map(value => value.trim()).filter(Boolean)
  const hasHome = channels.includes('1') || channels.includes('2')
  return channels.includes('3') && !hasHome ? MERCHANT_BUSINESS.GROUP_BUY : MERCHANT_BUSINESS.DELIVERY
}

export function storeBrands(store: { brand?: string }): string[] {
  return (store.brand ?? '').split(',').map(value => value.trim()).filter(Boolean)
}

export interface MerchantOrderLinkParams {
  business: MerchantBusiness
  storeCode: string
  brand: string
  type?: string
  orderNo?: string
}

/** 商家订单链接不再复用广告投放的 from=ad-sales，避免商家会话返回不存在的路由。 */
export function buildMerchantOrderListUrl(params: MerchantOrderLinkParams): string {
  const search = new URLSearchParams({
    biz: params.business,
    storeCode: params.storeCode,
    brand: params.brand,
    channels: merchantOrderChannels(params.business),
  })
  if (params.type) search.set('type', params.type)
  return `/promotion-sales-config/orders?${search.toString()}`
}

export function buildMerchantOrderDetailUrl(params: MerchantOrderLinkParams & { orderNo: string }): string {
  const search = new URLSearchParams({
    id: params.orderNo,
    biz: params.business,
    storeCode: params.storeCode,
    brand: params.brand,
    channels: merchantOrderChannels(params.business),
    from: 'merchant-promotion',
  })
  if (params.type) search.set('type', params.type)
  return `/order-detail?${search.toString()}`
}
