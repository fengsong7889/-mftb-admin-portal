/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { AlgorithmType } from '@mftb/contracts/recommendConstants'
import type { InsightAlgorithm, InsightConfig, InsightEntity, InsightEntitlement, InsightPoint } from '@mftb/contracts/waterfallInsight'

export const INSIGHT_SAMPLE_POINTS = [
  { id: 'macau', name: '澳門示例點', latitude: 22.1987, longitude: 113.5495, coordinateSystem: 'WGS84' as const },
  { id: 'taipa', name: '氹仔示例點', latitude: 22.1548, longitude: 113.556, coordinateSystem: 'WGS84' as const },
]
/** 商家和指标固定在地理数据集，结果随实际输入与配置计算；不接受坑位或分数覆写。 */
export function createMockDataset(config: InsightConfig, algorithms: InsightAlgorithm[], evaluatedAt: string): InsightEntity[] {
  if (!config.channel) throw new Error('INSIGHT_CHANNEL_MISSING')
  const channel = config.channel
  const prefix = `MOCK-${config.business}-${config.brand}-${channel}`
  const names = ['海風小館', '巷口茶記', '晨光烘焙', '暖心飯堂', '南岸咖啡', '一碗麵家', '小島甜品']
  const now = Date.parse(evaluatedAt)
  if (!Number.isFinite(now)) throw new Error('INSIGHT_INVALID_TIME')
  const start = new Date(now - 3600_000).toISOString()
  const end = new Date(now + 3600_000).toISOString()
  const fixed = config.displayMode === 'custom' ? config.fixedSlots.filter(item => item.status === 1) : []
  const rows = Array.from({ length: fixed.length || 80 }, (_, index): InsightEntity => {
    // 0–4 为澳门五家星星，5 为氹仔唯一星星，其余提供自然供给与资格反例。
    const center = INSIGHT_SAMPLE_POINTS[index === 5 || (index >= 20 && index < 40) ? 1 : 0]
    const point: InsightPoint = { latitude: center.latitude + (index % 6) * 0.0005, longitude: center.longitude + (index % 5) * 0.0004, coordinateSystem: 'WGS84' }
    const id = fixed[index]?.itemId ?? `${prefix}-${String(index + 1).padStart(3, '0')}`
    const merchantId = config.content === 'product' ? `${prefix}-STORE-${Math.floor(index / 2) + 1}` : id
    const entitlements: InsightEntitlement[] = []
    for (const algorithm of algorithms) {
      if (algorithm.type === AlgorithmType.ORGANIC_TRAFFIC) continue
      const paid = algorithm.type === AlgorithmType.INVINCIBLE_STAR ? index <= 5 || index >= 76 : index % 3 === 0
      if (!paid) continue
      entitlements.push({ id: `MOCK-ORDER-${id}-${algorithm.code}`, algorithmCode: algorithm.code, algorithmType: algorithm.type,
        business: config.business, brand: config.brand, channel, targetId: id, startsAt: index === 77 ? new Date(now + 3600_000).toISOString() : start,
        endsAt: index === 76 ? new Date(now - 60_000).toISOString() : index === 77 ? new Date(now + 7200_000).toISOString() : end, windows: index < 76 ? [{ startsAt: start, endsAt: end }] : [],
        status: index === 78 ? 'refunded' : index === 79 ? 'cancelled' : 'paid',
        purchasedImpressions: algorithm.type === AlgorithmType.TRAFFIC_AD ? 1000 : null,
        consumedImpressions: algorithm.type === AlgorithmType.TRAFFIC_AD ? index === 75 ? 1000 : index * 10 : null, source: 'mock' })
    }
    const categoryIds = config.categoryIds.length ? [config.categoryIds[index % config.categoryIds.length]] : ['MOCK-FOOD']
    return { id, merchantId, merchantName: fixed[index]?.itemName ?? `${names[index % names.length]} · 演示${index + 1}`,
      productName: config.content === 'product' ? fixed[index]?.itemName ?? `演示商品 ${index + 1}` : null,
      business: config.business, brand: config.brand, channel, content: config.content,
      point: index === 74 ? null : point, redeemStores: config.content === 'product' ? [{ id: merchantId, name: `演示核銷門店 ${Math.floor(index / 2) + 1}`, point: index === 74 ? null : point }] : [],
      deliveryRadiusKm: 2, region: center.id, categoryIds: index === 73 ? ['MOCK-OUTSIDE-CATEGORY'] : categoryIds,
      businessStatus: index === 72 ? 'closed' : index === 71 ? 'rest' : index === 70 ? 'overwhelmed' : 'open',
      listed: index !== 69, stock: index === 68 ? 0 : 100, saleStartsAt: null, saleEndsAt: null,
      metrics: { stockKnown: true, saleWindowKnown: true, quality: 3.5 + (index % 4) * 0.5, ontimeRate: 80 + index % 21, orders: 30 + index * 2,
        cancelledOrders: index % 4, redeems: 10 + index, sales: index * 3, benchmark: 50 + index % 5 * 10,
        couponThreshold: 25 + index % 5 * 10, couponAmount: 5 + index % 7 * 2, enrolled: index % 7 !== 0,
        memberBonus: index % 4 * 10, autoAccept: index % 2 === 0, autoCorrect: index % 3 !== 0, storeLabel: 'gold', priceLevel: index % 2 ? 'parity' : 'lowest',
        newStore: index % 10 === 0, newProduct: index % 8 === 0, refundPolicy: index % 2 ? 'flexible' : 'nonRefundable',
        signboardLabels: ['hot'], skins: [{ displayMode: 'small', tier: 'classic' }], activities: [],
        tags: [{ label: '餐飲', score: 100 + index * 2 }], impressionCount: 0, mainPeriod: 'lunch', secondaryPeriods: ['dinner'] },
      entitlements, observedAt: evaluatedAt }
  })
  return rows
}
