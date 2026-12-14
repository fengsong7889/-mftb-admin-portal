/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */

/**
 * 商家端 APP 首页 · 广告目录的展示口径（纯逻辑，不含组件）
 *
 * 单独成文件的原因：组件文件混导出常量会触发 react-refresh/only-export-components，
 * 破坏 Fast Refresh；卡片展示规则需要被首页与后续订单筛选共用。
 *
 * 三条口径均指向后台既有真源，不在 APP 侧另立副本：
 * - 可购买类型全集 = RECOMMEND_TYPE_CONFIGS 中 enabled=true 的项（联盟商家 enabled=false 不出现）
 * - 图标 = AD_TYPE_ICON；配色 = HERO_CARD_STYLES 渐变（与算法库/广告销售/销售定价同源）
 * - 团购频道的类型白名单 = GROUP_BUY_CARD_TYPES（盘活复苏团购入口 2026-11-18 已下线，不得加回）
 */
import { AlgorithmType } from '@mftb/contracts/recommendConstants'
import { RECOMMEND_TYPE_CONFIGS } from '../_shared/ad-promotion/types'
import { AD_TYPE_ICON, HERO_CARD_STYLES } from '../_shared/ad-promotion/heroCardStyles'
import { GROUP_BUY_CARD_TYPES } from '../_shared/ad-promotion/adPromotionConstants'

/** 业务频道（次级筛选）：1=外賣到家 2=團購到店，对应 AdAlgorithmQuery.businessType */
export type MerchantChannel = 1 | 2

export const CHANNEL_OPTIONS: { value: MerchantChannel; label: string; icon: string }[] = [
  { value: 1, label: '外賣到家', icon: '🛵' },
  { value: 2, label: '團購到店', icon: '🏪' },
]

/** 团购频道的推广对象（后台 AdSales 的 groupBuyStarTarget 同口径） */
export type GroupBuyTarget = 'store' | 'product'

export const TARGET_OPTIONS: { value: GroupBuyTarget; label: string }[] = [
  { value: 'store', label: '門店推廣' },
  { value: 'product', label: '商品推廣' },
]

/** 可购买类型全集（按后台卡片顺序），联盟商家等 enabled=false 的类型被排除 */
export const PURCHASABLE_TYPES: AlgorithmType[] = RECOMMEND_TYPE_CONFIGS
  .filter((c) => c.enabled)
  .map((c) => c.type)

/**
 * 投流广告占位口径（2026-12-13 用户拍板：卡片置灰 + 待接入标签）。
 * 后端不存在 /ad/sales/traffic/order 端点，后台订单写 localStorage（traffic-package-orders），
 * 因此 APP 侧不得生成任何投流订单，也不得伪造余额扣减或推广数据。
 */
export const PENDING_BACKEND_TYPES: AlgorithmType[] = [AlgorithmType.TRAFFIC_AD]

export function isPendingBackend(type: number): boolean {
  return PENDING_BACKEND_TYPES.includes(type as AlgorithmType)
}

/** 该类型在当前业务频道下是否提供入口（团购仅星星与投流） */
export function isTypeInChannel(type: number, channel: MerchantChannel): boolean {
  if (channel === 2) return GROUP_BUY_CARD_TYPES.includes(type as AlgorithmType)
  return PURCHASABLE_TYPES.includes(type as AlgorithmType)
}

/** 类型展示名：沿用后台 RECOMMEND_TYPE_CONFIGS.name（业务名，路由与订单筛选同源） */
export function adTypeName(type: number): string {
  return RECOMMEND_TYPE_CONFIGS.find((c) => c.type === type)?.name ?? `類型 ${type}`
}

/** 类型图标：全局唯一 emoji 源，禁止在 APP 侧另写一套 */
export function adTypeIcon(type: number): string {
  return AD_TYPE_ICON[type as AlgorithmType] ?? '🔆'
}

/** 卡片渐变底：与后台 hero 卡同一份色板（一卡一色相，看色识广告） */
export function adTypeGradient(type: number): string | undefined {
  return HERO_CARD_STYLES[type as AlgorithmType]?.gradient
}

/** 类型在卡片列表中的排序权重（跟随后台卡片顺序，未登记的类型排最后） */
export function adTypeOrder(type: number): number {
  const idx = PURCHASABLE_TYPES.indexOf(type as AlgorithmType)
  return idx === -1 ? PURCHASABLE_TYPES.length : idx
}
