/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 商家数据授权 API（商家权限配置 · 商家角色 → 集团 → 门店）。
 * <p>独立锚点 merchant-data-auth：与商家角色管理/商家授权中心分开，
 * 只被授了数据授权的人拿不到角色 CRUD 与菜单授权面。
 */
import request from './request'
import type { MerchantRoleItem } from './merchantRole'

/** 某商家角色当前的数据授权 */
export interface MerchantDataAuthItem {
  roleId: number
  roleName?: string
  description?: string
  /** 绑定该角色的商家员工账号数 */
  userCount?: number
  /** 最后更新人 */
  updatedBy?: string
  /** 最后更新时间（yyyy-MM-dd HH:mm:ss） */
  updatedAt?: string
  /** 当前已授权的全部集团（多于 1 个时界面需提示：保存只保留所选一个） */
  groupCodes: string[]
  groupNames: string[]
  /** 当前已授权门店；为空表示回退为已授权集团下的全部门店 */
  storeCodes: string[]
  storeNames: string[]
}

/** 保存请求（整集合替换） */
export interface MerchantDataAuthPayload {
  groupCode: string
  storeCodes: string[]
}

/** 集团下拉选项 */
export interface MerchantDataAuthGroupOption {
  groupCode: string
  groupName: string
}

/** 门店下拉选项（只来自所选集团） */
export interface MerchantDataAuthStoreOption {
  storeCode: string
  storeName: string
}

/** 商家角色下拉（启用中的集團側角色） */
export function fetchMerchantDataAuthRoles() {
  return request.get<unknown, MerchantRoleItem[]>('/merchant-data-authorizations/roles')
}

/** 列表：全部启用中的商家角色及其数据授权（含员工人数与最后更新信息） */
export function fetchMerchantDataAuthList() {
  return request.get<unknown, MerchantDataAuthItem[]>('/merchant-data-authorizations')
}

/** 集团下拉选项 */
export function fetchMerchantDataAuthGroups() {
  return request.get<unknown, MerchantDataAuthGroupOption[]>('/merchant-data-authorizations/groups')
}

/** 门店下拉选项（只返回该集团下的门店） */
export function fetchMerchantDataAuthStoreOptions(groupCode: string) {
  return request.get<unknown, MerchantDataAuthStoreOption[]>('/merchant-data-authorizations/store-options', {
    params: { groupCode },
  })
}

/** 读取某商家角色当前的数据授权 */
export function fetchMerchantDataAuth(roleId: number) {
  return request.get<unknown, MerchantDataAuthItem>(`/merchant-data-authorizations/${roleId}`)
}

/** 保存某商家角色的数据授权（整集合替换） */
export function saveMerchantDataAuth(roleId: number, payload: MerchantDataAuthPayload) {
  return request.put<unknown, MerchantDataAuthItem>(`/merchant-data-authorizations/${roleId}`, payload)
}
