/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */

/**
 * 商家端 APP ·「團購到店」人氣商家 · 独立接口封装
 *
 * 存在意义（2026-12-26 用户需求）：到店商戶通與到家商戶通兩個頻道的人氣商家必須互不耦合，
 * 因此本频道不复用到家侧页面的取数写法，所有熱點定價/庫存/報價/下單调用都从这里出。
 *
 * 隔离方式：服务层仍复用后台既有端点（与 PopularSkinPricingGb / PopularSkinPickerGb 同一份真值），
 * 团购与外卖两份配置在 `biz_ad_pricing_hot` 里以 `channel` 分行存放；本封装把团购侧的频道
 * 与售卖口径锁死（`channel=RecommendChannel.GROUP_BUY`、`salesChannel=2`），
 * 调用方无法误传成外卖频道，也就不可能出现「团购页买到外卖定价」这类串道。
 *
 * 契约陷阱（与到家侧同源，勿改）：庫存/報價/下單的 `algoId` 传的是**定價配置ID**
 * （`biz_ad_pricing_hot.id`），不是算法ID；端点本身不带频道参数，频道隔离由定價ID决定。
 */
import {
  fetchAdHotInventory,
  fetchAdHotPricingList,
  fetchAdHotQuote,
  placeAdHotOrder,
  placeAdHotOrderV2,
  quoteAdHotOrder,
  setAdSalesListContext,
  type AdHotInventoryVO,
  type AdHotOrderRequest,
  type AdHotQuote,
  type AdPricingHot,
  type AdBillingQuote,
  type AdOrder,
} from '@/api/adPromotion'
import { RecommendChannel } from '@mftb/contracts/recommendConstants'

/** 團購到店的展示频道编码（biz_ad_pricing_hot.channel 用它与外卖隔离） */
export const GB_CHANNEL = RecommendChannel.GROUP_BUY

/** 商家端售卖口径：1=外賣到家 2=團購到店，服务端据此过滤「可售」定價 */
export const GB_SALES_CHANNEL = 2

/** 人氣商家在贈送管理里的广告类型标识，与后端 AdSalesHotServiceImpl.GIFT_AD_TYPE 对齐 */
export const GB_GIFT_AD_TYPE = 'popular_merchant'

/** 团购側定價分頁查询：频道在本封装内锁死，调用方只能按品牌/状态筛 */
export function fetchGbHotPricingList(params: { brand?: string; status?: number; page?: number; size?: number } = {}) {
  return fetchAdHotPricingList({ ...params, channel: GB_CHANNEL })
}

/** 团购側可售定價的行级校验：品牌一致 + 启用 + 频道锁死团购到店 */
export function isGbPricingSellable(pricing: AdPricingHot, brand?: string): boolean {
  return pricing.status === 1
    && pricing.channel === GB_CHANNEL
    && (brand == null || pricing.brand === brand)
}

/** 团购側庫存查询（algoId 实为定價配置ID，历史契约） */
export function fetchGbHotInventory(pricingId: number, storeCode?: string, groupCode?: string): Promise<AdHotInventoryVO> {
  return fetchAdHotInventory(pricingId, storeCode, groupCode)
}

/** 团购側 legacy 只读试算 */
export function fetchGbHotQuote(data: AdHotOrderRequest, signal?: AbortSignal): Promise<AdHotQuote> {
  return fetchAdHotQuote(data, signal)
}

/** 团购側 v2 只读报价（服务端生成指纹与权威金额） */
export function quoteGbHotOrder(
  data: Parameters<typeof quoteAdHotOrder>[0],
  signal?: AbortSignal,
): Promise<AdBillingQuote> {
  return quoteAdHotOrder(data, signal)
}

/** 团购側 legacy 下单 */
export function placeGbHotOrder(data: AdHotOrderRequest): Promise<AdOrder> {
  return placeAdHotOrder(data)
}

/** 团购側 v2 幂等下单（必须带报价指纹、确认金额与 clientRequestId） */
export function placeGbHotOrderV2(data: Parameters<typeof placeAdHotOrderV2>[0]): Promise<AdOrder> {
  return placeAdHotOrderV2(data)
}

/** 进出团购购买页时切换/清除「可售」列表口径，避免污染销售定价菜单 */
export function setGbSalesListContext(): () => void {
  setAdSalesListContext({ salesChannel: GB_SALES_CHANNEL })
  return () => setAdSalesListContext(null)
}
