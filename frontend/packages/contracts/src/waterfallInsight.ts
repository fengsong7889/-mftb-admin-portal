/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import type { WaterfallBusinessType, WaterfallContentType, WaterfallDisplayCategoryMode, WaterfallSortMode } from './waterfallTypes'

export const INSIGHT_LIMITS = { batchSize: 20, maxPosition: 500, maxCandidates: 1000 } as const
export type InsightChannel = 'food' | 'supermarket' | 'groupBuy'
export type InsightSource = 'star' | 'paid' | 'natural' | 'fallback' | 'refill' | 'custom' | 'empty'
export type InsightOutcome = 'pass' | 'fail' | 'missing' | 'unsupported' | 'disabled' | 'notExecuted'
export type InsightStatus = 'complete' | 'partial' | 'failed'
export type InsightStage = 'recall' | 'qualification' | 'ranking' | 'allocation' | 'result'
export interface InsightPoint { latitude: number; longitude: number; coordinateSystem: 'WGS84' }
export interface InsightRuleBinding {
  id: string
  name: string
  business: WaterfallBusinessType
  channel: InsightChannel
  source: 'local' | 'server'
  status: number
  updatedAt: string | null
  productOrder: number[]
  positionPriority: 'slot' | 'product'
  refillPolicy: 'ad_then_natural' | 'natural_then_ad' | 'ad_only' | 'natural_only'
}
export interface InsightConfig {
  key: string
  serverId: number | null
  source: 'server' | 'local'
  name: string
  code: string | null
  business: WaterfallBusinessType
  brand: string
  channel: InsightChannel | null
  content: WaterfallContentType
  displayMode: WaterfallDisplayCategoryMode
  layoutColumns: 1 | 2
  status: number
  filterDislike: boolean
  naturalAlgorithmCode: string | null
  slots: { position: number; algorithmCode: string; status: number }[]
  fixedSlots: { position: number; itemId: string; itemName: string; status: number }[]
  categoryIds: string[]
  sortMode: WaterfallSortMode | null
  binding: InsightRuleBinding | null
  updatedAt: string | null
  updatedBy: string | null
  contentHash: string
}
export interface InsightScoreRule {
  id: string
  name: string
  dimension: number
  mode: number
  status: number
  score: number | null
  params: Record<string, unknown>
}
export interface InsightAlgorithm {
  code: string
  name: string
  type: number
  brand: string
  business: WaterfallBusinessType | null
  content: WaterfallContentType
  status: number
  params: Record<string, unknown>
  rules: InsightScoreRule[]
  revision: number | null
  updatedAt: string | null
  contentHash: string
}
export interface InsightEntitlement {
  id: string
  algorithmCode: string
  algorithmType: number
  business: WaterfallBusinessType
  brand: string
  channel: InsightChannel
  targetId: string
  startsAt: string
  endsAt: string | null
  windows: { startsAt: string; endsAt: string }[]
  status: 'paid' | 'refunded' | 'cancelled'
  purchasedImpressions: number | null
  consumedImpressions: number | null
  source: 'mock' | 'real'
}
export interface InsightEntity {
  id: string
  merchantId: string
  merchantName: string
  productName: string | null
  business: WaterfallBusinessType
  brand: string
  channel: InsightChannel
  content: WaterfallContentType
  point: InsightPoint | null
  redeemStores: { id: string; name: string; point: InsightPoint | null }[]
  deliveryRadiusKm: number | null
  region: string | null
  categoryIds: string[]
  businessStatus: 'open' | 'rest' | 'overwhelmed' | 'closedReservation' | 'closed' | 'unavailable'
  listed: boolean
  stock: number | null
  saleStartsAt: string | null
  saleEndsAt: string | null
  metrics: Record<string, unknown>
  entitlements: InsightEntitlement[]
  observedAt: string
}
export interface InsightEvidence {
  id: string
  name: string
  source: 'algorithm' | 'binding' | 'platform' | 'metric'
  version: string | null
  condition: string
  expected: unknown
  actual: unknown
  outcome: InsightOutcome
  score: number | null
  explanation: string
}
export interface InsightCandidate {
  entity: InsightEntity
  distanceKm: number | null
  merchantId: string
  merchantName: string
  outcome: InsightOutcome
  reasonCode: string
  score: number | null
  scoreBasis: string
  scoreParts: { dimension: number; score: number | null }[]
  evidence: InsightEvidence[]
  selectedPosition: number | null
  order: number | null
}
export interface InsightPool {
  algorithmCode: string
  mode: 'random' | 'roundRobin' | 'score' | 'unavailable'
  status: InsightStatus
  candidates: InsightCandidate[]
  orderedEntityIds: string[]
  selectedEntityIds: string[]
  eligibleCount: number
  requestedSlots: number
  selectionProbability: number | null
}
export interface InsightSlot {
  position: number
  displayPosition: number | null
  plannedAlgorithmCode: string | null
  actualAlgorithmCode: string | null
  source: InsightSource
  candidate: InsightCandidate | null
  ruleId: string
  reasonCode: string
  reason: string
  evidence: InsightEvidence[]
  status: InsightStatus
}
export interface InsightBatch {
  index: number
  startPosition: number
  endPosition: number
  slots: InsightSlot[]
  pools: InsightPool[]
  status: InsightStatus
  nextCursor: string | null
}
export interface InsightRun {
  id: string
  dataSource: 'mock' | 'real'
  evaluationTime: string
  dataAsOf: string
  timeZone: string
  seed: number
  point: InsightPoint
  config: InsightConfig
  algorithms: InsightAlgorithm[]
  entities: InsightEntity[]
  status: InsightStatus
  batches: InsightBatch[]
  usedMerchantIds: string[]
  rotationQueues: Record<string, string[]>
  excludedMerchantIds: string[]
  userTags: { label: string; score: number }[]
  mealWindows: { key: string; startMin: number; endMin: number }[]
  createdAt: string
  nextPosition: number
  nextDisplayPosition: number
  diagnostics: string[]
}
export interface InsightCreateInput { config: InsightConfig; algorithms: InsightAlgorithm[]; entities: InsightEntity[]; point: InsightPoint; evaluationTime: string; seed: number; id: string; dataSource: 'mock' | 'real'; excludedMerchantIds?: string[]; userTags?: { label: string; score: number }[]; mealWindows?: { key: string; startMin: number; endMin: number }[] }
