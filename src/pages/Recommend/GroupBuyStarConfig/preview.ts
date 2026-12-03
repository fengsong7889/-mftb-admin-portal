/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import type { AppType } from '@mftb/contracts/recommendConstants'
import { StarExposureStrategy, STAR_INTERVAL, type StarExposureStrategyType } from '@mftb/contracts/starAlgorithm'

// 策略枚举与区间统一来自契约包，页面只保留表单默认值，避免两处真源漂移。
export const ProductExposureStrategy = StarExposureStrategy
export const PRODUCT_STAR_INTERVAL = STAR_INTERVAL
export interface ProductStarPreviewValues {
  name?: string
  brand?: AppType
  consistencyCheckInterval?: number | null
  exposureStrategy: StarExposureStrategyType
}
/** 商品型曝光合同口径固定随机计算：默认值即唯一可选值，表单字段同步禁用。 */
export const PRODUCT_STAR_PREVIEW_DEFAULTS: ProductStarPreviewValues = {
  consistencyCheckInterval: STAR_INTERVAL.default,
  exposureStrategy: StarExposureStrategy.RANDOM,
}

/** 门店版本化表单：statusOpen 合同锁定 true，曝光策略固定 random，与后端 AdStarAlgorithmParams 校验一致。 */
export interface StoreStarPreviewValues {
  name?: string
  brand?: AppType
  consistencyCheckInterval?: number | null
  statusOpen: true
  statusRest: boolean
  statusOverwhelmed: boolean
  statusClosed: boolean
  merchantExposureStrategy: 'random'
}
export const STORE_STAR_PREVIEW_DEFAULTS: StoreStarPreviewValues = {
  consistencyCheckInterval: STAR_INTERVAL.default,
  statusOpen: true,
  statusRest: false,
  statusOverwhelmed: false,
  statusClosed: false,
  merchantExposureStrategy: 'random',
}
