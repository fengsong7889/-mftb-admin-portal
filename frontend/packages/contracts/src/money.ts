/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属专有软件组成部分，完整许可见仓库根目录 LICENSE。
 */
/** 金额和币种始终成对；不能使用界面当前地区解释历史金额。 */
export interface MoneyView {
  currencyCode: string
  amounts: Record<string, string | null>
}
export type MoneyMode = 'legacy_mop' | 'snapshot_only' | 'multi_currency'
export const BILLING_METADATA_CHANGED_EVENT = 'billing:metadata-changed'
/** 仅用于已确认旧后端的兼容展示，不代表服务端元数据、市场授权或可用报价。 */
export const LEGACY_BILLING_TERRITORY_CODE = 'MO'
export const LEGACY_BILLING_CURRENCY_CODE = 'MOP'
/** metadata 路由未实现与配置损坏/权限拒绝必须区分，不能伪造一个 ready 响应。 */
export class BillingMetadataUnavailableError extends Error {
  constructor() { super('BILLING_METADATA_ENDPOINT_UNAVAILABLE'); this.name = 'BillingMetadataUnavailableError' }
}
export interface CurrencyMetadata {
  currencyCode: string
  nameZh: string
  nameEn: string
  symbol: string
  minorUnit: number
  enabled: boolean
  version: number
}
export interface TerritoryMetadata {
  territoryCode: string
  countryCode: string
  currencyCode: string
  nameZh: string
  nameEn: string
  nameKey: string
  enabled: boolean
  version: number
}
export interface BillingMetadata {
  defaultTerritoryCode: string
  moneyMode: MoneyMode
  contextVersion: string
  territories: TerritoryMetadata[]
  currencies: CurrencyMetadata[]
}
export interface NewTradeContext {
  territoryCode: string
  expectedCurrencyCode: string
  expectedContextVersion: string
  clientRequestId: string
}
export interface BillingContext {
  territoryCode: string
  currencyCode: string
  contextVersion: string
  availability: {
    marketEnabled: boolean
    pricingConfigured: boolean
    accountExists: boolean
    transactionAllowed: boolean
    reason: string | null
  }
}
