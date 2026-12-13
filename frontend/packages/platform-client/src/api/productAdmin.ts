/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 团购商品主数据 API（「到店業務(團購) > 商品管理」菜单真源）
 *
 * 商品ID（productCode）由服务端 BizSeqService 发号：TG + YYYYMMDD + 8位日流水；
 * 创建/编辑请求不接收 productCode、集团与品牌——归属由可售门店绑定在服务端反推。
 * 商品推广目录（/groupbuy/catalog）与本模块读写同一张 biz_groupbuy_product 表。
 */
import request from './request'

/** 商品可售（适用）门店引用 */
export interface ProductStoreRef {
  storeId: number
  storeCode: string
  storeName: string
}

/** 商品类目树节点（启用中扁平列表，前端按 parentId 建树；最多三级） */
export interface GroupbuyCategoryVO {
  id: number
  categoryCode: string
  categoryName: string
  /** 父类目ID（0=顶层） */
  parentId: number
  /** 层级 1..3 */
  level: number
  sortOrder: number
  status: number
}

/** 商品列表/详情视图（与后端 GroupbuyProductDTOs.ProductVO 对齐） */
export interface ProductAdminVO {
  id: number
  productCode: string
  productName: string
  /** 品牌（可售门店反推，逗号分隔；未绑定为 null） */
  brand?: string | null
  groupCode?: string | null
  groupName?: string | null
  categoryCode?: string | null
  categoryName?: string | null
  productType?: string | null
  /** 上架状态: 1=上架 0=下架 */
  enabled: number
  saleStartDate?: string | null
  saleEndDate?: string | null
  specCount: number
  totalStock?: number | null
  remainingStock?: number | null
  dailyStock?: number | null
  remainingDailyStock?: number | null
  /** 用户侧可售状态: 1=可购买 0=不可购买 */
  userSellable: number
  /** 销售状态: not_started/on/off */
  saleStatus: string
  originPrice?: number | null
  costPrice?: number | null
  price: number
  pointsConfig?: string | null
  commissionConfig?: string | null
  image?: string | null
  /** 積分抵扣模板ID（商家中台批次3 团购侧） */
  pointsTemplateId?: number | null
  /** 商品標籤ID（商家中台批次3） */
  tagIds?: number[]
  monthlySales?: number | null
  stores: ProductStoreRef[]
  updatedBy?: string | null
  updatedAt?: string | null
}

/** 新增/编辑请求（不含 productCode/brand/groupCode，服务端裁决） */
export interface ProductAdminRequest {
  productName: string
  categoryCode?: string | null
  categoryName?: string | null
  productType?: string | null
  enabled?: number | null
  saleStartDate?: string | null
  saleEndDate?: string | null
  specCount?: number | null
  totalStock?: number | null
  remainingStock?: number | null
  dailyStock?: number | null
  remainingDailyStock?: number | null
  userSellable?: number | null
  saleStatus?: string | null
  originPrice?: number | null
  costPrice?: number | null
  price: number
  pointsConfig?: string | null
  commissionConfig?: string | null
  image?: string | null
  /** 積分抵扣模板ID；服务端会同时把模板名刷进 pointsConfig 快照 */
  pointsTemplateId?: number | null
  /** 商品標籤ID（不得重复，且均必须存在） */
  tagIds?: number[]
}

/** 列表查询参数 */
export interface ProductQuery {
  brand?: string
  groupCode?: string
  storeCode?: string
  keyword?: string
  categoryCode?: string
  /** 上架状态: 1=上架 0=下架 */
  listed?: number
  saleStatus?: string
  /** 销售日期区间（YYYY-MM-DD，按重叠匹配） */
  saleDateFrom?: string
  saleDateTo?: string
  page?: number
  size?: number
}

/** 分页结果 */
export interface ProductPageResult {
  records: ProductAdminVO[]
  total: number
}

/** 商品分页列表 */
export async function fetchProducts(params: ProductQuery): Promise<ProductPageResult> {
  return request.get<unknown, ProductPageResult>('/groupbuy/products', { params })
}

/** 新增商品（服务端发号） */
export async function createProduct(payload: ProductAdminRequest): Promise<ProductAdminVO> {
  return request.post<unknown, ProductAdminVO>('/groupbuy/products', payload)
}

/** 编辑商品（productCode 不可变） */
export async function updateProduct(id: number, payload: ProductAdminRequest): Promise<ProductAdminVO> {
  return request.put<unknown, ProductAdminVO>(`/groupbuy/products/${id}`, payload)
}

/** 删除商品（后端逻辑删除并清理门店绑定） */
export async function deleteProduct(id: number): Promise<void> {
  return request.delete<unknown, void>(`/groupbuy/products/${id}`)
}

/** 整批替换可售门店；允许跨集团，集团/品牌由服务端反推为逗号多值快照 */
export async function updateProductStores(id: number, storeIds: number[]): Promise<ProductAdminVO> {
  return request.put<unknown, ProductAdminVO>(`/groupbuy/products/${id}/stores`, { storeIds })
}

/** 启用中的商品类目树（真源 biz_groupbuy_category，取代占位预览选项） */
export async function fetchProductCategories(): Promise<GroupbuyCategoryVO[]> {
  const list = await request.get<unknown, GroupbuyCategoryVO[]>('/groupbuy/products/categories')
  return Array.isArray(list) ? list : []
}
