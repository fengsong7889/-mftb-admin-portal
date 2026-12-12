/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import request from './request'

/** 合同状态（后端整型存储，前端常量对象） */
export const CONTRACT_STATUS = {
  ACTIVE: 1,
  EXPIRED: 2,
  TERMINATED: 3,
} as const

/** 合同状态 → 展示文案 */
export const CONTRACT_STATUS_TEXT: Record<number, string> = {
  [CONTRACT_STATUS.ACTIVE]: '生效中',
  [CONTRACT_STATUS.EXPIRED]: '已過期',
  [CONTRACT_STATUS.TERMINATED]: '已終止',
}

/** 货币选项（与后端白名单一致） */
export const CONTRACT_CURRENCY_OPTIONS = [
  { label: '澳門幣($)', value: 'MOP' },
  { label: '港幣($)', value: 'HKD' },
  { label: '人民幣(￥)', value: 'CNY' },
]

/** 结算方式选项（与后端白名单一致） */
export const CONTRACT_SETTLEMENT_OPTIONS = [
  { label: '支票結算', value: '支票結算' },
  { label: '現金結算', value: '現金結算' },
]

/** 对账周期选项（与后端白名单一致） */
export const CONTRACT_RECONCILE_OPTIONS = [
  { label: '半月結', value: '半月結' },
  { label: '月結', value: '月結' },
]

/** 合同历史活动条目 */
export interface ContractActivityItem {
  id: number
  actor?: string
  action: string
  note?: string
  createdAt?: string
}

/** 合同审核记录条目 */
export interface ContractAuditItem {
  id: number
  node: string
  auditor?: string
  result?: string
  createdAt?: string
}

/** 合同台账条目 */
export interface MerchantContractItem {
  id: number
  contractNo: string
  groupId: number
  groupCode?: string
  groupName?: string
  storeId?: number | null
  storeCode?: string | null
  storeName?: string | null
  brand?: string
  bizType?: string
  settlement?: string
  currency?: string
  reconcileCycle?: string
  commissionPlan?: string
  useTemplate: boolean
  auditNode?: string
  /** 状态：1=生效中 2=已过期 3=已终止 */
  status: number
  periodStart?: string
  periodEnd?: string
  updatedBy?: string
  createdAt?: string
  updatedAt?: string
  /** 历史活动（仅详情接口返回） */
  history?: ContractActivityItem[]
  /** 审核记录（仅详情接口返回） */
  auditRecords?: ContractAuditItem[]
}

/** 合同分页结果 */
export interface MerchantContractPageResult {
  records: MerchantContractItem[]
  total: number
}

/** 合同新增请求（合同编号由后端生成） */
export interface MerchantContractPayload {
  groupId: number
  storeId?: number | null
  brand?: string
  bizType?: string
  settlement?: string
  currency?: string
  reconcileCycle?: string
  commissionPlan?: string
  useTemplate?: boolean
  auditNode?: string
  /** YYYY-MM-DD */
  periodStart: string
  /** YYYY-MM-DD */
  periodEnd: string
}

/** 合同列表查询参数 */
export interface MerchantContractQueryParams {
  page?: number
  size?: number
  /** 合同编号 / 集团名称 / 门店名称 */
  keyword?: string
  status?: number
}

/** 合同统计（口径跟随关键字条件） */
export interface MerchantContractStats {
  total: number
  active: number
  expired: number
  terminated: number
}

/** 分页查询合同 */
export async function fetchMerchantContracts(params: MerchantContractQueryParams) {
  return request.get<unknown, MerchantContractPageResult>('/merchant-contracts', { params })
}

/** 合同统计（列表页统计卡片用；口径只跟随关键字条件） */
export async function fetchMerchantContractStats(params: { keyword?: string }) {
  return request.get<unknown, MerchantContractStats>('/merchant-contracts/stats', { params })
}

/** 查询合同详情（含历史活动与审核记录） */
export async function fetchMerchantContract(id: number) {
  return request.get<unknown, MerchantContractItem>(`/merchant-contracts/${id}`)
}

/** 新增合同 */
export async function createMerchantContract(data: MerchantContractPayload) {
  return request.post<unknown, MerchantContractItem>('/merchant-contracts', data)
}

/** 终止合同（仅生效中可终止） */
export async function terminateMerchantContract(id: number) {
  return request.post<unknown, MerchantContractItem>(`/merchant-contracts/${id}/terminate`)
}
