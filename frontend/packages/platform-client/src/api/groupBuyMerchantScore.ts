/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import type { ServiceStatus } from '@mftb/contracts/recommendConstants'
import request, { SILENT_HEADER } from './request'

export const GROUP_BUY_SCORE_BRANDS = ['flashBee', 'mFood'] as const
export type GroupBuyScoreBrand = typeof GROUP_BUY_SCORE_BRANDS[number]
export interface GroupBuyScoreRuleStatus { id: string; name: string; status: ServiceStatus }
export interface GroupBuyScoreAlgorithm {
  code: string; name: string; brand: GroupBuyScoreBrand; revision: number | null; updatedAt: string | number | null; rules: GroupBuyScoreRuleStatus[]
}
export interface GroupBuyScoreWaterfall {
  code: string; name: string; brand: GroupBuyScoreBrand; algorithmCode: string | null; status: ServiceStatus | null
}
export interface GroupBuyScoreStoreRef {
  code: string; name: string; groupCode: string | null; groupName: string | null; region: number | null;
  districtId: number | null; districtName: string | null; businessStatus: number | null
}
export interface GroupBuyScoreObject {
  code: string; name: string; category: string | null; stores: GroupBuyScoreStoreRef[];
  listed: number | null; updatedAt: string | number | null
}

interface ScoreResources {
  algorithms: GroupBuyScoreAlgorithm
  waterfalls: GroupBuyScoreWaterfall
  objects: GroupBuyScoreObject
}
interface ScorePage<T> { records: T[]; total: number }
interface ScorePageQuery { brand: GroupBuyScoreBrand; targetType: 1 | 2; page: number; size: number }

export function fetchGroupBuyScorePage<K extends keyof ScoreResources>(resource: K, params: ScorePageQuery, signal: AbortSignal) {
  return request.get<unknown, ScorePage<ScoreResources[K]>>(`/ad/merchant-score/group-buy/${resource}`, {
    params, signal, headers: { [SILENT_HEADER]: '1' },
  })
}
