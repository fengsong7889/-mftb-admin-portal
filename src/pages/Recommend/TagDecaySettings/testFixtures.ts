/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」的组成部分，属专有代码。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import type { TagPolicyV3 } from '@/api/tagDecay'

/** 测试固定服务端快照：三个业务各一套完整参数，不依赖浏览器缓存或真实 API。 */
export function policyFixture(): TagPolicyV3 {
  const values = {
    merchantDecayDays: 7, merchantDecayPoints: 1, merchantTagIdleClearDays: 30,
    userDecayDays: 14, userDecayPoints: 1, userTagIdleClearDays: 30,
    merchantSaturationCap: 50000, userSaturationCap: 1000,
  }
  const scoring = { merchantOrderItemPoints: 1, userOrderProductPoints: 1, userFavoriteMerchantTagPoints: 1, userOrderTagCapLimit: null }
  return {
    schemaVersion: 3, revision: 1, updatedBy: 'test-operator', updatedAt: '2026-12-06T00:00:00Z',
    channelValues: { 1: { ...values }, 2: { ...values }, 3: { ...values } },
    channelScoring: { 1: { ...scoring }, 2: { ...scoring }, 3: { ...scoring } },
  }
}
