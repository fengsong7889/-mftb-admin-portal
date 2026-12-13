/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import request from './request'
import type { ProductAdminRequest, ProductAdminVO, ProductPageResult, ProductQuery } from './productAdmin'

/**
 * 團購到店「商品管理域」接口（商家中台批次3）
 * <p>商品本体的形状与广告侧完全同源（同一张 biz_groupbuy_product），只是权限锚点不同：
 * 广告侧走 /groupbuy/products（flash-sale-register），团购侧走 /groupbuy/manage/*（groupbuy-product-list）。
 */

/** 商品类型（与后端 PRODUCT_TYPES 白名单一致） */
export const GB_PRODUCT_TYPES = [
  { value: 'meal', labelKey: 'typeMeal' },
  { value: 'physical', labelKey: 'typePhysical' },
  { value: 'times_card', labelKey: 'typeTimesCard' },
  { value: 'voucher', labelKey: 'typeVoucher' },
  { value: 'reservation', labelKey: 'typeReservation' },
] as const

/** 销售状态（与后端 SALE_STATUSES 白名单一致） */
export const GB_SALE_STATUSES = [
  { value: 'not_started', labelKey: 'saleStatusNotStarted' },
  { value: 'on', labelKey: 'saleStatusOn' },
  { value: 'off', labelKey: 'saleStatusOff' },
] as const

/** 上架状态：1=上架 0=下架（沿用存量商品表语义，不是本批新建表的 1/2） */
export const GB_LISTED = { ON: 1, OFF: 0 } as const
/** 商品分类状态：1=启用 0=停用（存量约定） */
export const GB_CATEGORY_STATUS = { ENABLED: 1, DISABLED: 0 } as const
/** 标签/模板状态：1=启用 2=停用（本批新建表） */
export const GB_DICT_STATUS = { ENABLED: 1, DISABLED: 2 } as const

/** 商品列表行：商品本体 + 团购侧补名 */
export interface GroupbuyProductRow {
  product: ProductAdminVO
  tagNames: string[]
  pointsTemplateName?: string | null
}

/** 商品分类节点（后端已按 parentId 建树；搜索态为平铺） */
export interface GroupbuyProductCategoryNode {
  id: number
  categoryCode: string
  categoryName: string
  parentId: number | null
  level: number
  sortOrder: number
  status: number
  imageZh?: string | null
  imageEn?: string | null
  childCount: number
  createdAt?: string
  updatedAt?: string
  children?: GroupbuyProductCategoryNode[]
}

export interface GroupbuyProductCategoryPayload {
  parentId?: number | null
  categoryName: string
  imageZh?: string
  imageEn?: string
  sortOrder?: number
  status?: number
}

export interface GroupbuyProductTag {
  id: number
  nameZh: string
  nameEn?: string | null
  bgColor?: string | null
  textColor?: string | null
  sortOrder?: number
  status: number
  productCount?: number
  updatedAt?: string
}

export interface GroupbuyProductTagPayload {
  nameZh: string
  nameEn?: string
  bgColor?: string
  textColor?: string
  sortOrder?: number
  status?: number
}

export interface GroupbuyPointsTemplate {
  id: number
  templateName: string
  deductRatio: number
  subsidyCap: number
  status: number
  productCount?: number
  createdAt?: string
  updatedAt?: string
}

export interface GroupbuyPointsTemplatePayload {
  templateName: string
  deductRatio: number
  subsidyCap: number
  status?: number
}

/** 商品（锚点 groupbuy-product-list） */
export const groupbuyProductApi = {
  list: async (params: ProductQuery): Promise<ProductPageResult & { records: GroupbuyProductRow[] }> =>
    request.get<unknown, ProductPageResult & { records: GroupbuyProductRow[] }>('/groupbuy/manage/products', { params }),
  /** 编辑回显：按ID取单个商品行 */
  get: async (id: number): Promise<GroupbuyProductRow> =>
    request.get<unknown, GroupbuyProductRow>(`/groupbuy/manage/products/${id}`),
  create: async (payload: ProductAdminRequest): Promise<GroupbuyProductRow> =>
    request.post<unknown, GroupbuyProductRow>('/groupbuy/manage/products', payload),
  update: async (id: number, payload: ProductAdminRequest): Promise<GroupbuyProductRow> =>
    request.put<unknown, GroupbuyProductRow>(`/groupbuy/manage/products/${id}`, payload),
  setListed: async (id: number, enabled: number): Promise<GroupbuyProductRow> =>
    request.patch<unknown, GroupbuyProductRow>(`/groupbuy/manage/products/${id}/listed`, null, { params: { enabled } }),
  copy: async (id: number): Promise<GroupbuyProductRow> =>
    request.post<unknown, GroupbuyProductRow>(`/groupbuy/manage/products/${id}/copy`),
  remove: async (id: number): Promise<void> =>
    request.delete<unknown, void>(`/groupbuy/manage/products/${id}`),
  bindStores: async (id: number, storeIds: number[]): Promise<GroupbuyProductRow> =>
    request.put<unknown, GroupbuyProductRow>(`/groupbuy/manage/products/${id}/stores`, storeIds),
}

/** 商品分類（锚点 groupbuy-product-category；无删除入口，源系统即「主管勿刪」） */
export const groupbuyProductCategoryApi = {
  list: async (params?: { includeDisabled?: boolean; keyword?: string }): Promise<GroupbuyProductCategoryNode[]> =>
    request.get<unknown, GroupbuyProductCategoryNode[]>('/groupbuy/manage/categories', { params }),
  create: async (payload: GroupbuyProductCategoryPayload): Promise<GroupbuyProductCategoryNode> =>
    request.post<unknown, GroupbuyProductCategoryNode>('/groupbuy/manage/categories', payload),
  update: async (id: number, payload: GroupbuyProductCategoryPayload): Promise<GroupbuyProductCategoryNode> =>
    request.put<unknown, GroupbuyProductCategoryNode>(`/groupbuy/manage/categories/${id}`, payload),
  toggle: async (id: number, status: number): Promise<GroupbuyProductCategoryNode> =>
    request.patch<unknown, GroupbuyProductCategoryNode>(`/groupbuy/manage/categories/${id}/status`, null, { params: { status } }),
}

/** 商品標籤（锚点 groupbuy-product-tag） */
export const groupbuyProductTagApi = {
  list: async (keyword?: string): Promise<GroupbuyProductTag[]> =>
    request.get<unknown, GroupbuyProductTag[]>('/groupbuy/manage/tags', { params: { keyword } }),
  create: async (payload: GroupbuyProductTagPayload): Promise<GroupbuyProductTag> =>
    request.post<unknown, GroupbuyProductTag>('/groupbuy/manage/tags', payload),
  update: async (id: number, payload: GroupbuyProductTagPayload): Promise<GroupbuyProductTag> =>
    request.put<unknown, GroupbuyProductTag>(`/groupbuy/manage/tags/${id}`, payload),
  remove: async (id: number): Promise<void> =>
    request.delete<unknown, void>(`/groupbuy/manage/tags/${id}`),
}

/** 積分抵扣模板（锚点 groupbuy-points-template） */
export const groupbuyPointsTemplateApi = {
  list: async (params?: { keyword?: string; status?: number }): Promise<GroupbuyPointsTemplate[]> =>
    request.get<unknown, GroupbuyPointsTemplate[]>('/groupbuy/manage/points-templates', { params }),
  create: async (payload: GroupbuyPointsTemplatePayload): Promise<GroupbuyPointsTemplate> =>
    request.post<unknown, GroupbuyPointsTemplate>('/groupbuy/manage/points-templates', payload),
  update: async (id: number, payload: GroupbuyPointsTemplatePayload): Promise<GroupbuyPointsTemplate> =>
    request.put<unknown, GroupbuyPointsTemplate>(`/groupbuy/manage/points-templates/${id}`, payload),
  remove: async (id: number): Promise<void> =>
    request.delete<unknown, void>(`/groupbuy/manage/points-templates/${id}`),
}
