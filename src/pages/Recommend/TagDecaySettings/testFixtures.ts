/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
import type { TagPolicyV2 } from '@/api/tagDecay'

/** 测试固定服务端快照，不依赖浏览器缓存或真实 API。 */
export function policyFixture(): TagPolicyV2 {
  return {
    schemaVersion: 2, revision: 1, updatedBy: 'test-operator', updatedAt: '2026-12-06T00:00:00Z',
    values: {
      merchantDecayDays: 7, merchantDecayPoints: 1, merchantTagIdleClearDays: 30,
      userDecayDays: 14, userDecayPoints: 1, userTagIdleClearDays: 30,
      merchantSaturationCap: 50000, userSaturationCap: 1000,
    },
    channelOverrides: {},
    scoringValues: { merchantOrderItemPoints: 1, userOrderProductPoints: 1, userFavoriteMerchantTagPoints: 1 },
    channelScoringOverrides: {},
  }
}
