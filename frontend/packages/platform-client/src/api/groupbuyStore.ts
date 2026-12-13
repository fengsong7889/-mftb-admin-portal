/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import request from './request'

/** 通用字典状态：1=启用/显示 2=停用/隐藏 */
export const GB_DICT_STATUS = { ENABLED: 1, DISABLED: 2 } as const

/** 團購門店分類（三级树，按到店业态分层） */
export interface GroupbuyCategoryItem {
  id: number
  parentId: number | null
  level: number
  nameZh: string
  nameEn?: string | null
  mapIcon?: string | null
  mapRestIcon?: string | null
  sortOrder?: number
  status: number
  /** 子分类数（后端派生，不落列） */
  childCount?: number
  createdAt?: string
  updatedAt?: string
  children?: GroupbuyCategoryItem[]
}

export interface GroupbuyCategoryPayload {
  parentId?: number | null
  nameZh: string
  nameEn?: string
  mapIcon?: string
  mapRestIcon?: string
  sortOrder?: number
  status?: number
}

/** 自定義商圈（与行政商圈 biz_store.region 并存，不是同一回事） */
export interface GroupbuyDistrictItem {
  id: number
  city: string
  nameZh: string
  nameEn?: string | null
  floors?: string | null
  mapRange?: string | null
  sortOrder?: number
  status: number
  storeCount?: number
  createdAt?: string
  updatedAt?: string
}

export interface GroupbuyDistrictPayload {
  city: string
  nameZh: string
  nameEn?: string
  floors?: string
  mapRange?: string
  sortOrder?: number
  status?: number
}

/** 門店服務設施 */
export interface GroupbuyFacilityItem {
  id: number
  nameZh: string
  nameEn?: string | null
  icon?: string | null
  sortOrder?: number
  status: number
  storeCount?: number
  updatedAt?: string
}

export interface GroupbuyFacilityPayload {
  nameZh: string
  nameEn?: string
  icon?: string
  sortOrder?: number
  status?: number
}

/** 團購退款原因 */
export interface GroupbuyRefundReasonItem {
  id: number
  nameZh: string
  nameEn?: string | null
  category?: string | null
  sortOrder?: number
  createdAt?: string
  updatedAt?: string
}

export interface GroupbuyRefundReasonPayload {
  nameZh: string
  nameEn?: string
  category?: string
  sortOrder?: number
}

/** 門店分類（锚点 groupbuy-store-category） */
export const groupbuyCategoryApi = {
  list: async (params?: { parentId?: number; keyword?: string }): Promise<GroupbuyCategoryItem[]> =>
    request.get<unknown, GroupbuyCategoryItem[]>('/groupbuy/store-categories', { params }),
  create: async (payload: GroupbuyCategoryPayload): Promise<GroupbuyCategoryItem> =>
    request.post<unknown, GroupbuyCategoryItem>('/groupbuy/store-categories', payload),
  update: async (id: number, payload: GroupbuyCategoryPayload): Promise<GroupbuyCategoryItem> =>
    request.put<unknown, GroupbuyCategoryItem>(`/groupbuy/store-categories/${id}`, payload),
  toggle: async (id: number, status: number): Promise<GroupbuyCategoryItem> =>
    request.patch<unknown, GroupbuyCategoryItem>(`/groupbuy/store-categories/${id}/status`, null, { params: { status } }),
  remove: async (id: number): Promise<void> =>
    request.delete<unknown, void>(`/groupbuy/store-categories/${id}`),
}

/** 自定義商圈（锚点 groupbuy-store-district） */
export const groupbuyDistrictApi = {
  list: async (params?: { keyword?: string; status?: number }): Promise<GroupbuyDistrictItem[]> =>
    request.get<unknown, GroupbuyDistrictItem[]>('/groupbuy/districts', { params }),
  create: async (payload: GroupbuyDistrictPayload): Promise<GroupbuyDistrictItem> =>
    request.post<unknown, GroupbuyDistrictItem>('/groupbuy/districts', payload),
  update: async (id: number, payload: GroupbuyDistrictPayload): Promise<GroupbuyDistrictItem> =>
    request.put<unknown, GroupbuyDistrictItem>(`/groupbuy/districts/${id}`, payload),
  toggle: async (id: number, status: number): Promise<GroupbuyDistrictItem> =>
    request.patch<unknown, GroupbuyDistrictItem>(`/groupbuy/districts/${id}/status`, null, { params: { status } }),
  remove: async (id: number): Promise<void> =>
    request.delete<unknown, void>(`/groupbuy/districts/${id}`),
}

/** 門店服務設施（锚点 groupbuy-store-facility） */
export const groupbuyFacilityApi = {
  list: async (keyword?: string): Promise<GroupbuyFacilityItem[]> =>
    request.get<unknown, GroupbuyFacilityItem[]>('/groupbuy/facilities', { params: { keyword } }),
  create: async (payload: GroupbuyFacilityPayload): Promise<GroupbuyFacilityItem> =>
    request.post<unknown, GroupbuyFacilityItem>('/groupbuy/facilities', payload),
  update: async (id: number, payload: GroupbuyFacilityPayload): Promise<GroupbuyFacilityItem> =>
    request.put<unknown, GroupbuyFacilityItem>(`/groupbuy/facilities/${id}`, payload),
  remove: async (id: number): Promise<void> =>
    request.delete<unknown, void>(`/groupbuy/facilities/${id}`),
}

/** 團購退款原因（锚点 groupbuy-refund-reason） */
export const groupbuyRefundReasonApi = {
  list: async (keyword?: string): Promise<GroupbuyRefundReasonItem[]> =>
    request.get<unknown, GroupbuyRefundReasonItem[]>('/groupbuy/refund-reasons', { params: { keyword } }),
  create: async (payload: GroupbuyRefundReasonPayload): Promise<GroupbuyRefundReasonItem> =>
    request.post<unknown, GroupbuyRefundReasonItem>('/groupbuy/refund-reasons', payload),
  update: async (id: number, payload: GroupbuyRefundReasonPayload): Promise<GroupbuyRefundReasonItem> =>
    request.put<unknown, GroupbuyRefundReasonItem>(`/groupbuy/refund-reasons/${id}`, payload),
  remove: async (id: number): Promise<void> =>
    request.delete<unknown, void>(`/groupbuy/refund-reasons/${id}`),
  batchRemove: async (ids: number[]): Promise<void> =>
    request.post<unknown, void>('/groupbuy/refund-reasons/batch-delete', ids),
}
