/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import request from './request'

/** 业务频道：1=美食外送 2=超市百货 3=团购到店（与 biz_store.biz_channel 同码值） */
export const DELIVERY_CHANNEL = {
  FOOD: 1,
  MARKET: 2,
} as const

/** 分类域：1=商品平台分类 2=门店营业品类（两棵树共用一张表，靠 scope 分流） */
export const CATEGORY_SCOPE = {
  PRODUCT: 1,
  STORE: 2,
} as const

/** 商品上下架：1=上架 2=下架 */
export const SHELF_STATUS = { ON: 1, OFF: 2 } as const
/** 商品审核状态：1=待审核 2=通过 3=驳回 */
export const AUDIT_STATUS = { PENDING: 1, PASSED: 2, REJECTED: 3 } as const
/** 规格类别：1=規格 2=屬性 */
export const SPEC_KIND = { SPEC: 1, ATTRIBUTE: 2 } as const
/** 通用状态：1=启用/显示 2=停用/隐藏 */
export const DICT_STATUS = { ENABLED: 1, DISABLED: 2 } as const
/** 订单状态：1=待接单 2=配送中 3=已完成 4=已取消 */
export const ORDER_STATUS = { PENDING: 1, DELIVERING: 2, FINISHED: 3, CANCELLED: 4 } as const
/** 售后状态：0=无 1=退款中 2=已退款 3=退款拒绝 */
export const AFTER_SALE_STATUS = { NONE: 0, REFUNDING: 1, REFUNDED: 2, REJECTED: 3 } as const
/** 退款类型：1=全额 2=部分 */
export const REFUND_TYPE = { FULL: 1, PARTIAL: 2 } as const
/** 退款责任归属：1=商家 2=平台 3=用户 */
export const REFUND_LIABILITY = { MERCHANT: 1, PLATFORM: 2, USER: 3 } as const
/** 退款到账状态：1=處理中 2=已到賬 3=到賬失敗 */
export const REFUND_ARRIVAL = { PROCESSING: 1, ARRIVED: 2, FAILED: 3 } as const
/** 配送方式：1=商家自送 2=平台配送 3=用户自取 */
export const DELIVERY_MODE = { SELF: 1, PLATFORM: 2, PICKUP: 3 } as const

/** 分类树节点 */
export interface DeliveryCategoryItem {
  id: number
  scope: number
  channel: number
  parentId?: number
  parentName?: string
  level: number
  name: string
  nameEn?: string
  icon?: string
  sortOrder?: number
  status: number
  childCount: number
  productCount: number
  updatedAt?: string
}

/** 分类新增/编辑入参 */
export interface DeliveryCategoryPayload {
  scope?: number
  channel?: number
  parentId?: number | null
  name: string
  nameEn?: string
  icon?: string
  sortOrder?: number
  status?: number
}

/** 商品标签 */
export interface DeliveryTagItem {
  id: number
  nameZh: string
  nameEn?: string
  borderColor?: string
  textColor?: string
  sortOrder?: number
  status: number
  productCount: number
  updatedAt?: string
}

export interface DeliveryTagPayload {
  nameZh: string
  nameEn?: string
  borderColor?: string
  textColor?: string
  sortOrder?: number
  status?: number
}

/** 商品参数 */
export interface DeliveryParamItem {
  id: number
  name: string
  options?: string[]
  sortOrder?: number
  required?: number
  searchable?: number
  status: number
  updatedAt?: string
}

export interface DeliveryParamPayload {
  name: string
  options?: string[]
  sortOrder?: number
  required?: number
  searchable?: number
  status?: number
}

/** 商品规格/属性 */
export interface DeliverySpec {
  kind: number
  name: string
  values: string[]
}

/** 商品 */
export interface DeliveryProductItem {
  id: number
  storeId: number
  storeCode?: string
  storeName?: string
  groupId?: number
  groupCode?: string
  groupName?: string
  channel: number
  productName: string
  productNameEn?: string
  productType: number
  categoryId?: number
  categoryName?: string
  price: number
  mealFee?: number
  stock: number
  shelfStatus: number
  shelfMode?: number
  auditStatus: number
  saleStartTime?: string
  saleEndTime?: string
  soldOut?: boolean
  sellable?: boolean
  tags?: DeliveryTagItem[]
  specs?: DeliverySpec[]
  updatedBy?: string
  updatedAt?: string
}

export interface DeliveryProductPayload {
  storeId: number
  channel?: number
  productName: string
  productNameEn?: string
  productType?: number
  categoryId?: number | null
  price: number
  mealFee?: number
  stock?: number
  shelfMode?: number
  saleStartTime?: string
  saleEndTime?: string
  tagIds?: number[]
  specs?: DeliverySpec[]
}

export interface DeliveryProductQuery {
  page?: number
  size?: number
  channel?: number
  keyword?: string
  storeKeyword?: string
  attributeName?: string
  specName?: string
  categoryId?: number
  shelfStatus?: number
  auditStatus?: number
}

/** 订单 */
export interface DeliveryOrderItem {
  id: number
  orderNo: string
  orderSeq?: string
  groupId?: number
  groupCode?: string
  groupName?: string
  storeId?: number
  storeCode?: string
  storeName?: string
  channel: number
  brand?: string
  preOrder?: number
  userPhone?: string
  orderedAt?: string
  finishedAt?: string
  amount: number
  merchantDiscount?: number
  platformDiscount?: number
  deliveryFee?: number
  freeDeliveryFee?: number
  deliveryMode?: number
  deliveryType?: number
  acceptedAt?: string
  readyAt?: string
  readyOvertimeMinutes?: number
  finishOvertimeMinutes?: number
  orderStatus: number
  afterSaleStatus: number
  refundNo?: string
}

export interface DeliveryOrderQuery {
  page?: number
  size?: number
  channel?: number
  orderNo?: string
  orderSeq?: string
  userPhone?: string
  groupKeyword?: string
  storeKeyword?: string
  orderStatus?: number
  afterSaleStatus?: number
  orderedFrom?: string
  orderedTo?: string
}

/** 退款单 */
export interface DeliveryRefundItem {
  id: number
  refundNo: string
  orderId?: number
  orderNo?: string
  groupCode?: string
  groupName?: string
  storeCode?: string
  storeName?: string
  channel: number
  refundType: number
  refundReason?: string
  refundAmount: number
  arrivalStatus: number
  appliedAt?: string
  finishedAt?: string
  processLog?: { actor?: string, action?: string, note?: string, at?: string }[]
}

export interface DeliveryRefundQuery {
  page?: number
  size?: number
  channel?: number
  keyword?: string
  appliedFrom?: string
  appliedTo?: string
}

/** 退款理由配置 */
export interface DeliveryRefundReasonItem {
  id: number
  reasonZh: string
  reasonEn?: string
  liability: number
  refundType: number
  sortOrder?: number
  status: number
  updatedBy?: string
  updatedAt?: string
}

export interface DeliveryRefundReasonPayload {
  reasonZh: string
  reasonEn?: string
  liability?: number
  refundType?: number
  sortOrder?: number
  status?: number
}

export interface DeliveryPageResult<T> {
  records: T[]
  total: number
}

/** 分类树参数（两棵树共用一套接口，靠 scope 分流） */
export interface DeliveryCategoryQuery {
  channel?: number
  parentId?: number
  keyword?: string
}

/**
 * 频道 → 接口前缀。
 * <p>超市百货走 `/supermarket`（自己的菜单锚点），美食外送走 `/delivery`：同一批表、两个权限面。
 * 分开是为了不能让「授予超市查看权」顺带拿到外卖商品的改删权。
 * <p>写成单一入口而不是另复制一份 supermarket 客户端：复制等于两套取数与筛选口径各自漂移。
 */
function apiBase(channel?: number) {
  return channel === DELIVERY_CHANNEL.MARKET ? '/supermarket' : '/delivery'
}

async function fetchCategories(path: string, params?: DeliveryCategoryQuery) {
  return request.get<unknown, DeliveryCategoryItem[]>(path, { params })
}

async function createCategory(path: string, payload: DeliveryCategoryPayload) {
  return request.post<unknown, DeliveryCategoryItem>(path, payload)
}

async function updateCategory(path: string, id: number, payload: DeliveryCategoryPayload) {
  return request.put<unknown, DeliveryCategoryItem>(`${path}/${id}`, payload)
}

async function deleteCategory(path: string, id: number) {
  return request.delete<unknown, void>(`${path}/${id}`)
}

/** 商品平台分類（锚点 delivery-product-category / supermarket-product-category） */
export const productCategoryApi = {
  list: (params?: DeliveryCategoryQuery) =>
    fetchCategories(`${apiBase(params?.channel)}/product-categories`, params),
  create: (payload: DeliveryCategoryPayload) =>
    createCategory(`${apiBase(payload.channel)}/product-categories`, payload),
  update: (id: number, payload: DeliveryCategoryPayload) =>
    updateCategory(`${apiBase(payload.channel)}/product-categories`, id, payload),
  remove: (id: number, channel?: number) => deleteCategory(`${apiBase(channel)}/product-categories`, id),
}

/** 門店營業品類（锚点 delivery-store-category / supermarket-store-category） */
export const storeCategoryApi = {
  list: (params?: DeliveryCategoryQuery) =>
    fetchCategories(`${apiBase(params?.channel)}/store-categories`, params),
  create: (payload: DeliveryCategoryPayload) =>
    createCategory(`${apiBase(payload.channel)}/store-categories`, payload),
  update: (id: number, payload: DeliveryCategoryPayload) =>
    updateCategory(`${apiBase(payload.channel)}/store-categories`, id, payload),
  remove: (id: number, channel?: number) => deleteCategory(`${apiBase(channel)}/store-categories`, id),
}

/** 商品標籤 */
export async function fetchDeliveryTags(keyword?: string) {
  return request.get<unknown, DeliveryTagItem[]>('/delivery/product-tags', { params: { keyword } })
}

export async function createDeliveryTag(payload: DeliveryTagPayload) {
  return request.post<unknown, DeliveryTagItem>('/delivery/product-tags', payload)
}

export async function updateDeliveryTag(id: number, payload: DeliveryTagPayload) {
  return request.put<unknown, DeliveryTagItem>(`/delivery/product-tags/${id}`, payload)
}

export async function deleteDeliveryTag(id: number) {
  return request.delete<unknown, void>(`/delivery/product-tags/${id}`)
}

/** 商品參數 */
export async function fetchDeliveryParams(keyword?: string) {
  return request.get<unknown, DeliveryParamItem[]>('/delivery/product-params', { params: { keyword } })
}

export async function createDeliveryParam(payload: DeliveryParamPayload) {
  return request.post<unknown, DeliveryParamItem>('/delivery/product-params', payload)
}

export async function updateDeliveryParam(id: number, payload: DeliveryParamPayload) {
  return request.put<unknown, DeliveryParamItem>(`/delivery/product-params/${id}`, payload)
}

export async function deleteDeliveryParam(id: number) {
  return request.delete<unknown, void>(`/delivery/product-params/${id}`)
}

/** 商品（频道决定权限锚点：外卖 /delivery、超市 /supermarket） */
export async function fetchDeliveryProducts(params: DeliveryProductQuery) {
  return request.get<unknown, DeliveryPageResult<DeliveryProductItem>>(`${apiBase(params.channel)}/products`, { params })
}

export async function fetchDeliveryProduct(id: number, channel?: number) {
  return request.get<unknown, DeliveryProductItem>(`${apiBase(channel)}/products/${id}`)
}

export async function createDeliveryProduct(payload: DeliveryProductPayload) {
  return request.post<unknown, DeliveryProductItem>(`${apiBase(payload.channel)}/products`, payload)
}

export async function updateDeliveryProduct(id: number, payload: DeliveryProductPayload) {
  return request.put<unknown, DeliveryProductItem>(`${apiBase(payload.channel)}/products/${id}`, payload)
}

export async function setDeliveryProductShelf(id: number, shelfStatus: number, channel?: number) {
  return request.put<unknown, DeliveryProductItem>(`${apiBase(channel)}/products/${id}/shelf`, null, { params: { shelfStatus } })
}

/**
 * 审核：只有外卖（到家域治理）锚点提供。
 * <p>超市入口不给审核动作：审核是平台侧治理动作，与频道无关，重复一份会让同一商品有两个审核入口。
 */
export async function auditDeliveryProduct(id: number, auditStatus: number) {
  return request.put<unknown, DeliveryProductItem>(`/delivery/products/${id}/audit`, null, { params: { auditStatus } })
}

export async function deleteDeliveryProduct(id: number, channel?: number) {
  return request.delete<unknown, void>(`${apiBase(channel)}/products/${id}`)
}

/** 訂單台账 */
export async function fetchDeliveryOrders(params: DeliveryOrderQuery) {
  return request.get<unknown, DeliveryPageResult<DeliveryOrderItem>>(`${apiBase(params.channel)}/orders`, { params })
}

export async function fetchDeliveryOrder(id: number, channel?: number) {
  return request.get<unknown, DeliveryOrderItem>(`${apiBase(channel)}/orders/${id}`)
}

/** 退款單台账 */
export async function fetchDeliveryRefunds(params: DeliveryRefundQuery) {
  return request.get<unknown, DeliveryPageResult<DeliveryRefundItem>>(`${apiBase(params.channel)}/refunds`, { params })
}

export async function fetchDeliveryRefund(id: number, channel?: number) {
  return request.get<unknown, DeliveryRefundItem>(`${apiBase(channel)}/refunds/${id}`)
}

/** 退款理由配置 */
export async function fetchDeliveryRefundReasons(keyword?: string) {
  return request.get<unknown, DeliveryRefundReasonItem[]>('/delivery/refund-reasons', { params: { keyword } })
}

export async function createDeliveryRefundReason(payload: DeliveryRefundReasonPayload) {
  return request.post<unknown, DeliveryRefundReasonItem>('/delivery/refund-reasons', payload)
}

export async function updateDeliveryRefundReason(id: number, payload: DeliveryRefundReasonPayload) {
  return request.put<unknown, DeliveryRefundReasonItem>(`/delivery/refund-reasons/${id}`, payload)
}

export async function setDeliveryRefundReasonStatus(id: number, status: number) {
  return request.put<unknown, DeliveryRefundReasonItem>(`/delivery/refund-reasons/${id}/status`, null, { params: { status } })
}

export async function deleteDeliveryRefundReason(id: number) {
  return request.delete<unknown, void>(`/delivery/refund-reasons/${id}`)
}
