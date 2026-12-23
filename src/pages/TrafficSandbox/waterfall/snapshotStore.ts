/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import type { InsightConfig, InsightRun, InsightSource } from '@mftb/contracts/waterfallInsight'
import type { WaterfallBusinessType } from '@mftb/contracts/waterfallTypes'
import { INSIGHT_SAMPLE_POINTS } from './mockDataset'
import { registerSessionCleaner } from '@/utils/sessionCaches'

export interface InsightView {
  configKey: string
  latitude: number | null
  longitude: number | null
  runId: string | null
  keyword: string
  source: InsightSource | 'all'
  positionMin: number | null
  positionMax: number | null
  page: number
  size: number
  batch: number
}
export interface InsightSession { views: Record<WaterfallBusinessType, InsightView>; runs: Map<string, InsightRun>; configs: Record<WaterfallBusinessType, InsightConfig[]> }
let ownerKey: string | null = null
let session: InsightSession | null = null
const emptyView = (business: WaterfallBusinessType): InsightView => ({ configKey: '', latitude: INSIGHT_SAMPLE_POINTS[business === 'delivery' ? 0 : 1].latitude,
  longitude: INSIGHT_SAMPLE_POINTS[business === 'delivery' ? 0 : 1].longitude, runId: null, keyword: '', source: 'all', positionMin: null, positionMax: null, page: 1, size: 20, batch: 0 })
export function insightSession(owner: string): InsightSession {
  if (!session || ownerKey !== owner) { ownerKey = owner; session = { views: { delivery: emptyView('delivery'), groupBuy: emptyView('groupBuy') }, runs: new Map(), configs: { delivery: [], groupBuy: [] } } }
  return session
}
export function saveInsightRun(owner: string, run: InsightRun): void {
  const current = insightSession(owner)
  current.runs.set(run.id, structuredClone(run))
  if (current.runs.size > 12) {
    const oldest = [...current.runs.keys()].find(id => id !== run.id && !Object.values(current.views).some(view => view.runId === id))
    if (oldest) current.runs.delete(oldest)
  }
}
export function readInsightRun(owner: string, id: string): InsightRun | null {
  const run = insightSession(owner).runs.get(id)
  return run ? structuredClone(run) : null
}
/** 登出不保留敏感诊断快照；不写 URL、localStorage 或 sessionStorage。 */
export function clearInsightSnapshots(): void { session = null; ownerKey = null }
registerSessionCleaner(clearInsightSnapshots)
