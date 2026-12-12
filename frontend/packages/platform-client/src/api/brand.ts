/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import request from './request'

/** 品牌状态（后端整型存储，前端常量对象） */
export const BRAND_STATUS = {
  ENABLED: 1,
  DISABLED: 2,
} as const

/** 品牌状态 → 展示文案 */
export const BRAND_STATUS_TEXT: Record<number, string> = {
  [BRAND_STATUS.ENABLED]: '啓用',
  [BRAND_STATUS.DISABLED]: '停用',
}

/** 品牌库条目 */
export interface BrandItem {
  id: number
  /** 品牌码值（与门店 brand 字段一致；创建后不可修改） */
  brandCode: string
  brandName: string
  brandNameEn?: string | null
  /** 状态：1=启用 2=停用 */
  status: number
  /** 关联门店数 */
  storeCount: number
  updatedBy?: string
  createdAt?: string
  updatedAt?: string
}

/** 品牌分页结果 */
export interface BrandPageResult {
  records: BrandItem[]
  total: number
}

/** 品牌新增/编辑请求 */
export interface BrandPayload {
  brandCode: string
  brandName: string
  brandNameEn?: string | null
  status?: number
}

/** 品牌列表查询参数 */
export interface BrandQueryParams {
  page?: number
  size?: number
  /** 品牌名称/英文名/码值 */
  keyword?: string
  status?: number
}

/** 分页查询品牌 */
export async function fetchBrands(params: BrandQueryParams) {
  return request.get<unknown, BrandPageResult>('/brands', { params })
}

/** 新增品牌 */
export async function createBrand(data: BrandPayload) {
  return request.post<unknown, BrandItem>('/brands', data)
}

/** 编辑品牌（品牌码值不可修改） */
export async function updateBrand(id: number, data: BrandPayload) {
  return request.put<unknown, BrandItem>(`/brands/${id}`, data)
}

/** 删除品牌（存在关联门店时后端拒绝） */
export async function deleteBrand(id: number) {
  return request.delete<unknown, void>(`/brands/${id}`)
}
