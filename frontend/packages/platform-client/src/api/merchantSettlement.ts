/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import request from './request'

/** 入驻状态（后端整型存储，前端常量对象；真源 SettleStatus.java） */
export const SETTLE_STATUS = {
  SETTLED: 1,
  UNSETTLED: 2,
  /** 申請中：商家端 APP 免登提交的入驻申请，等运营在本菜单跟进 */
  APPLYING: 3,
} as const

/** 入驻状态 → 展示文案 */
export const SETTLE_STATUS_TEXT: Record<number, string> = {
  [SETTLE_STATUS.SETTLED]: '已入駐',
  [SETTLE_STATUS.UNSETTLED]: '未入駐',
  [SETTLE_STATUS.APPLYING]: '申請中',
}

/** 商家入驻视图条目（由门店派生） */
export interface MerchantSettlementItem {
  storeId: number
  storeCode?: string
  storeName?: string
  groupId?: number
  groupCode?: string
  groupName?: string
  /** 品牌码值，逗号分隔 */
  brand?: string
  /** 业务频道码值，逗号分隔 */
  bizChannel?: string
  contact?: string
  contactPhone?: string
  address?: string
  settleStatus: number
  remark?: string
  operator?: string
  operatedAt?: string
}

/** 分页结果 */
export interface MerchantSettlementPageResult {
  records: MerchantSettlementItem[]
  total: number
}

/** 已入驻门店查询参数（商家入駐菜单：收已入驻 + 申請中） */
export interface SettledQueryParams {
  page?: number
  size?: number
  /** 店鋪名稱（門店名稱/ID） */
  keyword?: string
  /** 聯繫人（联系人或联系电话） */
  contact?: string
}

/** 未入驻门店查询参数（未入駐商家菜单） */
export interface UnsettledQueryParams {
  page?: number
  size?: number
  /** 門店名稱 / 門店ID */
  keyword?: string
  /** 所屬集團名稱 */
  groupKeyword?: string
}

/** 分页查询已入驻门店 */
export async function fetchSettledStores(params: SettledQueryParams) {
  return request.get<unknown, MerchantSettlementPageResult>('/merchant-settlements', { params })
}

/** 记录跟进（写备注、操作人与时间） */
export async function followSettlement(storeId: number, remark: string) {
  return request.post<unknown, MerchantSettlementItem>(`/merchant-settlements/${storeId}/follow`, { remark })
}

/** 分页查询未入驻门店 */
export async function fetchUnsettledStores(params: UnsettledQueryParams) {
  return request.get<unknown, MerchantSettlementPageResult>('/merchant-unsettled', { params })
}

/** 标记已入驻 */
export async function settleStore(storeId: number) {
  return request.post<unknown, MerchantSettlementItem>(`/merchant-unsettled/${storeId}/settle`)
}

/** 删除未入驻门店 */
export async function deleteUnsettledStore(storeId: number) {
  return request.delete<unknown, void>(`/merchant-unsettled/${storeId}`)
}
