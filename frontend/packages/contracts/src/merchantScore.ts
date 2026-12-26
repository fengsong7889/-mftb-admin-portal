/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */

/** 商家端权重分业务类型，与后端 business_type 一致。 */
export type MerchantScoreBusinessType = 1 | 2

export interface MerchantScoreDimension {
  dimension: number
  weight: number
  sortOrder: number
}

/** 外卖到家全局计分项；团购到店使用 algorithm.scoring 中的独立计分项。 */
export interface MerchantScoreRule {
  id: string
  name: string
  dimension: number
  mode: number
  status: number
  score: number | null
  description: string
  builtin: number
}

export interface MerchantScoreConfig {
  dimensions: MerchantScoreDimension[]
  rules: MerchantScoreRule[]
}

export interface MerchantScoreAlgorithm {
  code: string
  name: string
  brand: string
  revision: number | null
  updatedAt: string | number | null
  scoring: Record<string, unknown>
}

/** 只返回排名与计分所需的最小门店字段，不暴露联系人、证照等经营资料。 */
export interface MerchantScoreStore {
  id: number
  groupId: number
  groupCode: string
  groupName: string
  storeCode: string
  storeName: string
  brand: string
  region: number | null
  businessStatus: number | null
  mainPeriod: number | null
}

export interface MerchantStoreScoreSource {
  businessType: MerchantScoreBusinessType
  brand: string
  storeCode: string
  /** 当前门店是否已开通对应业务；false 时只展示 message，不生成权重分。 */
  businessEnabled: boolean
  message: string | null
  config: MerchantScoreConfig | null
  algorithm: MerchantScoreAlgorithm | null
  stores: MerchantScoreStore[]
}
