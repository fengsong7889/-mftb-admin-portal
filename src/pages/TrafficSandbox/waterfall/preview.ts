/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/** 界面确认阶段的固定展示快照，不执行算法、不读取正式策略或真实订单。 */
import type { WaterfallBusinessType } from '@mftb/contracts/waterfallTypes'

export const PREVIEW_NOTICE = '界面預覽 · 配置、商家、廣告與結果均為固定展示樣例，尚未接入已保存配置及規則計算，不是實際投放憑證。'
export const POINTS = {
  macau: { name: '澳門示例點', lat: 22.1987, lng: 113.5495 },
  taipa: { name: '氹仔示例點', lat: 22.1548, lng: 113.556 },
} as const
export type PreviewPoint = keyof typeof POINTS
export type ResultSource = 'star' | 'natural' | 'fallback' | 'empty'
export type CandidateState = 'selected' | 'notSelected' | 'expired' | 'outside' | 'used'

export const PURCHASE_STATUS = {
  active: '投放中',
  pending: '未開始',
  ended: '已結束',
  expired: '已失效',
  cancelled: '已取消',
} as const
export type PurchaseStatus = typeof PURCHASE_STATUS[keyof typeof PURCHASE_STATUS]
export interface PurchasePreview {
  orderNo: string
  adType: string
  algorithmCode: string
  purchasedAt: string
  status: PurchaseStatus
}
/** 商业行为唯一口径：只有当前仍生效/进行中的订单才允许进入列表与展开面板。 */
export const isActivePurchase = (purchase: PurchasePreview) => purchase.status === PURCHASE_STATUS.active
export const activePurchases = (purchases: PurchasePreview[] = []) => purchases.filter(isActivePurchase)
export interface CandidatePreview {
  id: string
  name: string
  state: CandidateState
  distance: string
  reason: string
  /** 自然池才有分；星星随机抽样不产生分数，缺省即"不适用"。 */
  score?: number | null
  /** 商家自然流量综合分：与本次坑位来源无关，用于列表独立展示。 */
  organicScore?: number | null
  /** 商家购买的定价广告；列表只展示与当前瀑布流已配置算法对应的记录。 */
  purchases?: PurchasePreview[]
}
export interface SlotPreview {
  position: number
  displayPosition: number | null
  merchantId: string | null
  merchantName: string | null
  productId?: string
  productName?: string
  source: ResultSource
  plannedId: string
  plannedName: string
  actualId: string | null
  actualName: string | null
  ruleCode: string
  reason: string
  score: number | null
  organicScore: number | null
  distance: string
  purchased: boolean | null
  advertising: string
  remaining: string
  scoreParts?: { name: string; value: number; explanation: string }[]
  /** 自然补位 / 缺位时说明"原广告来源为什么不足"。 */
  adShortage?: string
}
export interface StrategyPreview {
  id: string
  name: string
  business: WaterfallBusinessType
  channel: string
  content: 'store' | 'product'
  point: PreviewPoint
  natural: boolean
  poolCount: number
  selectedCount: number
  conclusion: string
  candidates: CandidatePreview[]
  naturalCandidates: CandidatePreview[]
  configuredAlgorithms: { id: string; name: string }[]
  slots: SlotPreview[]
}
export const SOURCE_LABEL: Record<ResultSource, string> = {
  star: '星星隨機入選', natural: '自然流量', fallback: '自然補位', empty: '未填充',
}
export const SOURCE_COLOR: Record<ResultSource, string> = {
  star: 'orange', natural: 'green', fallback: 'blue', empty: 'default',
}
export const CANDIDATE_LABEL: Record<CandidateState, string> = {
  selected: '本批已入選', notSelected: '合格未抽中', expired: '權益已過期', outside: '位置不符', used: '本批已展示',
}

const STAR = { id: 'UI-STAR', name: '無敵星星' }
const ORGANIC = { id: 'UI-ORGANIC', name: '自然流量' }
const starPurchases = (prefix: string, activeCount: number, inactiveCount = 0): PurchasePreview[] => Array.from({ length: activeCount + inactiveCount }, (_, index) => ({
  orderNo: `MOCK-${prefix}-${String(index + 1).padStart(3, '0')}`,
  adType: STAR.name,
  algorithmCode: STAR.id,
  purchasedAt: `2026-12-${String(index + 1).padStart(2, '0')} 10:00`,
  status: index < activeCount ? PURCHASE_STATUS.active : index % 2 === 0 ? PURCHASE_STATUS.ended : PURCHASE_STATUS.expired,
}))

const abundant: CandidatePreview[] = [
  { id: 'MOCK-A', name: '海風小館', state: 'selected', distance: '0.40 km', reason: '合格，固定樣例抽樣序列第 3 位；填入第 3 坑位。', organicScore: 160, purchases: starPurchases('A', 1, 1) },
  { id: 'MOCK-B', name: '巷口茶記', state: 'notSelected', distance: '0.70 km', reason: '合格，但本批 5 選 3 未抽中；不是低分或低價。', organicScore: 149, purchases: starPurchases('B', 2, 1) },
  { id: 'MOCK-C', name: '晨光烘焙', state: 'selected', distance: '0.90 km', reason: '合格，固定樣例抽樣序列第 2 位；填入第 2 坑位。', organicScore: 172, purchases: starPurchases('C', 5, 2) },
  { id: 'MOCK-D', name: '暖心飯堂', state: 'notSelected', distance: '1.20 km', reason: '合格，本批未抽中；購買的星星權益仍有效。', organicScore: 143, purchases: starPurchases('D', 1, 1) },
  { id: 'MOCK-E', name: '南岸咖啡', state: 'selected', distance: '0.30 km', reason: '合格，固定樣例抽樣序列第 1 位；填入第 1 坑位。', organicScore: 165, purchases: starPurchases('E', 3, 2) },
]
/**
 * 自然流量候选池：与星星池分开存放。
 * 业务人员常把"自然补位"误当成"广告没投够"，必须能同时看到两个池子各自的依据。
 */
const naturalPool: CandidatePreview[] = [
  { id: 'MOCK-F', name: '一碗麵家', state: 'selected', distance: '0.60 km', reason: '自然池綜合分 177 最高，且本坑位尚未展示；按分數入選。', score: 177, organicScore: 177, purchases: starPurchases('F', 2, 1) },
  { id: 'MOCK-G', name: '小島甜品', state: 'selected', distance: '1.80 km', reason: '自然池綜合分 171 次高，與前一坑位不是同一履約門店。', score: 171, organicScore: 171, purchases: starPurchases('G', 1, 1) },
  { id: 'MOCK-H', name: '長記麵家', state: 'notSelected', distance: '2.40 km', reason: '自然池綜合分 158，排在本次入選商家之後；不是資格問題。', score: 158, organicScore: 158, purchases: [] },
  { id: 'MOCK-I', name: '新橋冰室', state: 'notSelected', distance: '3.10 km', reason: '自然池綜合分 152，本次未被選中；分數低於入選商家。', score: 152, organicScore: 152, purchases: [] },
]
const scarceNaturalPool: CandidatePreview[] = naturalPool.slice(0, 2)
const groupNaturalPool: CandidatePreview[] = naturalPool.map(candidate => ({ ...candidate, id: `GB-${candidate.id}`, purchases: candidate.purchases?.map(purchase => ({ ...purchase, orderNo: `GB-${purchase.orderNo}` })) }))
const scarce: CandidatePreview[] = [
  { id: 'MOCK-A', name: '海風小館', state: 'selected', distance: '0.40 km', reason: '唯一合格星星候選，填入第 1 坑位。', organicScore: 160, purchases: starPurchases('A', 1, 1) },
  { id: 'MOCK-B', name: '巷口茶記', state: 'expired', distance: '0.70 km', reason: '星星權益已過期，不進入合格候選池。', organicScore: 149, purchases: [] },
  { id: 'MOCK-C', name: '晨光烘焙', state: 'outside', distance: '4.90 km', reason: '示例位置不在允許展示範圍，不參與抽樣。', organicScore: 172, purchases: [] },
]
const starRows: SlotPreview[] = [
  { position: 1, displayPosition: 1, merchantId: 'MOCK-E', merchantName: '南岸咖啡', source: 'star', plannedId: STAR.id, plannedName: STAR.name, actualId: STAR.id, actualName: STAR.name, ruleCode: 'UI-STAR-RANDOM', reason: '5 家均符合展示條件，本批隨機選出 3 家；此商家在樣例抽樣序列第 1 位。', score: null, organicScore: 165, distance: '0.30 km', purchased: true, advertising: '無敵星星 · 投放中', remaining: '1 小時（示例）' },
  { position: 2, displayPosition: 2, merchantId: 'MOCK-C', merchantName: '晨光烘焙', source: 'star', plannedId: STAR.id, plannedName: STAR.name, actualId: STAR.id, actualName: STAR.name, ruleCode: 'UI-STAR-RANDOM', reason: '本批隨機抽中，按同一抽樣序列填入第 2 位；不按購買金額比較。', score: null, organicScore: 172, distance: '0.90 km', purchased: true, advertising: '無敵星星 · 投放中', remaining: '1 小時（示例）' },
  { position: 3, displayPosition: 3, merchantId: 'MOCK-A', merchantName: '海風小館', source: 'star', plannedId: STAR.id, plannedName: STAR.name, actualId: STAR.id, actualName: STAR.name, ruleCode: 'UI-STAR-RANDOM', reason: '本批隨機抽中，與前兩位商家不重複；自然分不影響此星星位。', score: null, organicScore: 160, distance: '0.40 km', purchased: true, advertising: '無敵星星 · 投放中', remaining: '1 小時（示例）' },
]
const naturalRows: SlotPreview[] = [
  { position: 4, displayPosition: 4, merchantId: 'MOCK-F', merchantName: '一碗麵家', source: 'natural', plannedId: ORGANIC.id, plannedName: ORGANIC.name, actualId: ORGANIC.id, actualName: ORGANIC.name, ruleCode: 'UI-ORGANIC-SCORE', reason: '此位置未配置廣告，使用自然算法；跳過已展示商家後，樣例自然池得分最高。', score: 177, organicScore: 177, distance: '0.60 km', purchased: false, advertising: '未購買廣告', remaining: '不適用', scoreParts: [{ name: '商業維度', value: 50, explanation: '固定展示分項，非正式活動匹配。' }, { name: '店鋪維度', value: 30, explanation: '固定展示分項，非真實營業指標。' }, { name: '平台維度', value: 97, explanation: '距離樣例：max(0, 100 − 5 × 0.60) = 97。' }] },
  { position: 5, displayPosition: 5, merchantId: 'MOCK-G', merchantName: '小島甜品', source: 'natural', plannedId: ORGANIC.id, plannedName: ORGANIC.name, actualId: ORGANIC.id, actualName: ORGANIC.name, ruleCode: 'UI-ORGANIC-SCORE', reason: '未重複展示，樣例自然池下一名；買過其他廣告不改變本次自然來源。', score: 171, organicScore: 171, distance: '1.80 km', purchased: true, advertising: '時段推薦 · 待開始', remaining: '尚未開始（示例）', scoreParts: [{ name: '商業維度', value: 50, explanation: '固定展示分項。' }, { name: '店鋪維度', value: 30, explanation: '固定展示分項。' }, { name: '平台維度', value: 91, explanation: '距離樣例：max(0, 100 − 5 × 1.80) = 91。' }] },
]
const scarceRows: SlotPreview[] = [
  { ...starRows[2], position: 1, displayPosition: 1, reason: '星星池只有 1 家合格商家，填入最前面的星星坑位。' },
  { ...naturalRows[0], position: 2, displayPosition: 2, plannedId: STAR.id, plannedName: STAR.name, source: 'fallback', ruleCode: 'UI-WF-FALLBACK', reason: '星星合格池已用完；按自然兜底，取尚未展示的最高分合格商家。', adShortage: '星星合格池只有 1 家，已在第 1 位展示；本坑位沒有更多合格星星商家。' },
  { ...naturalRows[1], position: 3, displayPosition: 3, plannedId: STAR.id, plannedName: STAR.name, source: 'fallback', ruleCode: 'UI-WF-FALLBACK', reason: '星星候選不足，自然池遞補下一名；此商家買過其他廣告，但主來源仍是自然。', adShortage: '星星合格池已用盡；本坑位改由自然流量遞補下一名。' },
]
const emptyRows: SlotPreview[] = [1, 2].map<SlotPreview>(index => ({ position: index + 1, displayPosition: null, merchantId: null, merchantName: null, source: 'empty', plannedId: STAR.id, plannedName: STAR.name, actualId: null, actualName: null, ruleCode: 'UI-WF-NO-FALLBACK', reason: '唯一合格星星商家已在第 1 位展示，且此配置示例未配置自然兜底；不重複商家湊滿。', score: null, organicScore: null, distance: '—', purchased: null, advertising: '無展示商家', remaining: '不適用', adShortage: '唯一合格星星商家已在第 1 位展示；此配置示例未配置自然兜底，沒有其他合格候選。' }))

const groupCandidates = scarce.map(candidate => ({ ...candidate, id: `GB-${candidate.id}`, purchases: candidate.purchases?.map(purchase => ({ ...purchase, orderNo: `GB-${purchase.orderNo}` })) }))
const groupSlots = scarceRows.map(slot => ({ ...slot, merchantId: slot.merchantId ? `GB-${slot.merchantId}` : null }))

export const PREVIEW_STRATEGIES: StrategyPreview[] = [
  { id: 'UI-DELIVERY-A', name: '美食外賣 · 星星候選充足', business: 'delivery', channel: '美食外賣', content: 'store', point: 'macau', natural: true, poolCount: 5, selectedCount: 3, conclusion: '第 1–3 位由同一星星池隨機選 3 家；其餘位置使用自然流量。', candidates: abundant, naturalCandidates: naturalPool, configuredAlgorithms: [STAR, ORGANIC], slots: [...starRows, ...naturalRows] },
  { id: 'UI-DELIVERY-B', name: '美食外賣 · 星星不足自然補位', business: 'delivery', channel: '美食外賣', content: 'store', point: 'macau', natural: true, poolCount: 1, selectedCount: 1, conclusion: '只有 1 家合格星星商家，另外 2 個星星位置由自然流量補位。', candidates: scarce, naturalCandidates: scarceNaturalPool, configuredAlgorithms: [STAR, ORGANIC], slots: scarceRows },
  { id: 'UI-DELIVERY-C', name: '美食外賣 · 未配置自然兜底', business: 'delivery', channel: '美食外賣', content: 'store', point: 'macau', natural: false, poolCount: 1, selectedCount: 1, conclusion: '只展示唯一合格商家，其餘邏輯坑位保留缺位說明，不複製商家。', candidates: scarce, naturalCandidates: [], configuredAlgorithms: [STAR], slots: [scarceRows[0], ...emptyRows] },
  { id: 'UI-GROUP-STORE', name: '團購到店 · 門店星星與自然', business: 'groupBuy', channel: '團購到店', content: 'store', point: 'taipa', natural: true, poolCount: 1, selectedCount: 1, conclusion: '門店維度只使用本業務線的星星與自然候選；不借用外賣池。', candidates: groupCandidates, naturalCandidates: groupNaturalPool, configuredAlgorithms: [STAR, ORGANIC], slots: groupSlots },
  { id: 'UI-GROUP-PRODUCT', name: '團購到店 · 商品星星與自然', business: 'groupBuy', channel: '團購到店', content: 'product', point: 'taipa', natural: true, poolCount: 1, selectedCount: 1, conclusion: '商品維度展示商品及其履約門店，同一門店不重複占位。', candidates: groupCandidates, naturalCandidates: groupNaturalPool, configuredAlgorithms: [STAR, ORGANIC], slots: groupSlots.map((slot, index) => ({ ...slot, productId: `MOCK-P${index + 1}`, productName: ['雙人午餐套餐', '招牌湯麵套餐', '下午茶甜品組'][index] })) },
]

export interface ResultFilter {
  entityId: string | null
  /** 'all' 或当前瀑布流配置的算法名称。 */
  adType: string
  positionMin: number | null
  positionMax: number | null
}
export const emptyResultFilter = (): ResultFilter => ({ entityId: null, adType: 'all', positionMin: null, positionMax: null })
export interface PreviewView {
  configId: string
  latitude: number | null
  longitude: number | null
  entityId: string | null
  adType: string
  /** 坑位区间筛选：只筛已生成结果，保留原坑位编号，不重排。 */
  positionMin: number | null
  positionMax: number | null
  /** 点击"查询"后才应用；结果集已在内存，不需要重新请求后端。 */
  applied: ResultFilter
  page: number
  size: number
  runId: string | null
}
export interface PreviewRun {
  id: string
  strategy: StrategyPreview
  /** 本次展示样例冻结的用户位置；只用于判断条件是否已变更，不代表真实计算。 */
  point: { lat: number; lng: number }
  evaluationTime: string
  createdAt: string
}
export interface PreviewSession {
  views: Record<WaterfallBusinessType, PreviewView>
  runs: Map<string, PreviewRun>
}
let ownerKey: string | null = null
let session: PreviewSession | null = null
/** 只保存界面状态和静态样例引用；换账号即清空，不写 localStorage 或真实业务状态。 */
export function getPreviewSession(owner: string): PreviewSession {
  if (!session || ownerKey !== owner) {
    ownerKey = owner
    const view = (configId: string, point: PreviewPoint): PreviewView => ({ configId, latitude: POINTS[point].lat, longitude: POINTS[point].lng, entityId: null, adType: 'all', positionMin: null, positionMax: null, applied: emptyResultFilter(), page: 1, size: 20, runId: null })
    session = { views: { delivery: view('UI-DELIVERY-A', 'macau'), groupBuy: view('UI-GROUP-STORE', 'taipa') }, runs: new Map() }
  }
  return session
}
