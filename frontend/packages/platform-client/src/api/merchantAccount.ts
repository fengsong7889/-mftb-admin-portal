/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 商家員工帳號 API（批次6 第二步 S3a）。
 * <p>出参类型里没有口令散列：后端 VO 根本不带该字段，前端也就无从拿到。
 */
import request from './request'

/** 帳號狀態：1=啟用 2=凍結登錄 */
export const MERCHANT_ACCOUNT_STATUS = {
  ENABLED: 1,
  FROZEN: 2,
} as const

export interface MerchantAccountItem {
  id: number
  groupId: number
  groupName?: string
  name: string
  phone?: string
  loginAccount: string
  roleId: number
  roleName?: string
  status: number
  storeIds: number[]
  storeNames: string[]
  remark?: string
  lastLoginAt?: string
  createdAt?: string
}

export interface MerchantAccountPageResult {
  records: MerchantAccountItem[]
  total: number
}

export interface MerchantAccountQuery {
  name?: string
  loginAccount?: string
  storeName?: string
  roleName?: string
  status?: number
  groupId?: number
  page: number
  pageSize: number
}

export interface MerchantAccountPayload {
  groupId: number
  name: string
  phone?: string
  loginAccount: string
  /** 僅新增必填；編輯留空表示不改口令 */
  password?: string
  roleId: number
  storeIds?: number[]
  status?: number
  remark?: string
}

/** 分页查询 */
export async function fetchMerchantAccounts(params: MerchantAccountQuery) {
  return request.get<unknown, MerchantAccountPageResult>('/merchant-accounts', { params })
}

export async function fetchMerchantAccount(id: number) {
  return request.get<unknown, MerchantAccountItem>(`/merchant-accounts/${id}`)
}

/** 創建帳號 */
export async function createMerchantAccount(payload: MerchantAccountPayload) {
  return request.post<unknown, MerchantAccountItem>('/merchant-accounts', payload)
}

export async function updateMerchantAccount(id: number, payload: MerchantAccountPayload) {
  return request.put<unknown, MerchantAccountItem>(`/merchant-accounts/${id}`, payload)
}

/** 凍結登錄 / 啟用 */
export async function updateMerchantAccountStatus(id: number, status: number) {
  return request.put<unknown, MerchantAccountItem>(`/merchant-accounts/${id}/status`, null, {
    params: { status },
  })
}

/** 运营代改口令（不回显旧口令） */
export async function resetMerchantAccountPassword(id: number, password: string) {
  return request.put<unknown, void>(`/merchant-accounts/${id}/password`, { password })
}

export async function deleteMerchantAccount(id: number) {
  return request.delete<unknown, void>(`/merchant-accounts/${id}`)
}
