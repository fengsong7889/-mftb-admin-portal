/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import request from './request'

/**
 * 團購到店「订单中心」接口（商家中台批次 3C）
 * <p>四个台账只读：本文件不提供任何写台账的函数——能力不存在比调用被拒更可靠。
 * 唯一可写的是评价高频词。
 */

/** 统计卡片数据（键由后端固定，值统一为数字：计数是整数，金额/均分带小数） */
export type LedgerStats = Record<string, number>

/** 台账分页：records + total + stats，stats 与列表同一份过滤条件（§E.8） */
export interface GroupbuyLedgerPage<T> {
  records: T[]
  total: number
  stats?: LedgerStats
}

/** 訂單狀態：1=待付款 2=已支付 3=已完成 4=退款中 5=已退款 6=已取消 */
export const GB_ORDER_STATUS = [
  { value: 1, labelKey: 'orderStatusPending' },
  { value: 2, labelKey: 'orderStatusPaid' },
  { value: 3, labelKey: 'orderStatusFinished' },
  { value: 4, labelKey: 'orderStatusRefunding' },
  { value: 5, labelKey: 'orderStatusRefunded' },
  { value: 6, labelKey: 'orderStatusCancelled' },
] as const

/** 活動類型：1=团购 2=秒杀 3=预售 */
export const GB_ACTIVITY_TYPES = [
  { value: 1, labelKey: 'activityTypeGroupbuy' },
  { value: 2, labelKey: 'activityTypeFlash' },
  { value: 3, labelKey: 'activityTypePresale' },
] as const

/** 核銷碼狀態：1=未核銷 2=已核銷 3=已過期 4=已退款 */
export const GB_CODE_STATUS = [
  { value: 1, labelKey: 'codeStatusUnused' },
  { value: 2, labelKey: 'codeStatusUsed' },
  { value: 3, labelKey: 'codeStatusExpired' },
  { value: 4, labelKey: 'codeStatusRefunded' },
] as const

/** 券碼類型：1=套餐券 2=代金券 3=次卡 4=預約券 */
export const GB_CODE_TYPES = [
  { value: 1, labelKey: 'codeTypePackage' },
  { value: 2, labelKey: 'codeTypeVoucher' },
  { value: 3, labelKey: 'codeTypeTimesCard' },
  { value: 4, labelKey: 'codeTypeAppointment' },
] as const

/** 預約單狀態：1=待確認 2=已確認 3=已完成 4=已取消 */
export const GB_APPOINT_STATUS = [
  { value: 1, labelKey: 'appointStatusPending' },
  { value: 2, labelKey: 'appointStatusConfirmed' },
  { value: 3, labelKey: 'appointStatusFinished' },
  { value: 4, labelKey: 'appointStatusCancelled' },
] as const

/** 評價來源：1=用户评价 2=系统邀请 */
export const GB_REVIEW_SOURCE = [
  { value: 1, labelKey: 'reviewSourceUser' },
  { value: 2, labelKey: 'reviewSourceSystem' },
] as const

/** 高频词状态：1=启用 2=停用（本批新建表口径，与商品分类的 1/0 不同） */
export const GB_KEYWORD_STATUS = { ENABLED: 1, DISABLED: 2 } as const

/** 是否位（是/否筛选统一用它） */
export const GB_YES_NO = { YES: 1, NO: 0 } as const

// ---------------- 訂單 ----------------

export interface GroupbuyOrderQuery {
  orderNo?: string
  product?: string
  verifyCode?: string
  groupName?: string
  orderStatus?: number
  activityType?: number
  payChannel?: string
  dateFrom?: string
  dateTo?: string
  page?: number
  pageSize?: number
}

export interface GroupbuyOrderRecord {
  id: number
  orderNo: string
  orderStatus?: number
  activityType?: number
  groupCode?: string
  groupName?: string
  brand?: string
  productId?: number
  productCode?: string
  productName?: string
  productType?: string
  categoryName?: string
  salePlatform?: string
  payChannel?: string
  userPhone?: string
  userNickname?: string
  goodsAmount?: number
  orderAmount?: number
  pointsDeduct?: number
  pointsAmount?: number
  platformSubsidy?: number
  userPaid?: number
  orderedAt?: string
  finishedAt?: string
  verifyCodes?: string[]
}

// ---------------- 核銷碼 ----------------

export interface GroupbuyVerificationQuery {
  verifyCode?: string
  orderNo?: string
  product?: string
  codeStatus?: number
  codeType?: number
  thirdParty?: number
  dateFrom?: string
  dateTo?: string
  page?: number
  pageSize?: number
}

export interface GroupbuyVerificationRecord {
  id: number
  verifyCode: string
  codeStatus?: number
  codeType?: number
  recordNo?: string
  thirdParty?: number
  revoked?: number
  verifyCount?: number
  orderNo?: string
  /** 核銷門店（業務系統回傳；無歸屬為空——該核銷不計入門店級核銷梯度） */
  storeId?: number
  storeName?: string
  groupName?: string
  brand?: string
  productCode?: string
  productName?: string
  productType?: string
  categoryName?: string
  activityType?: number
  saleChannel?: string
  payChannel?: string
  userPhone?: string
  userNickname?: string
  orderAmount?: number
  userPaid?: number
  validStart?: string
  validEnd?: string
  verifiedAt?: string
  orderedAt?: string
  appointmentStatus?: number | null
}

// ---------------- 預約單 ----------------

export interface GroupbuyAppointmentQuery {
  orderNo?: string
  verifyCode?: string
  appointName?: string
  appointPhone?: string
  storeName?: string
  appointmentStatus?: number
  dateFrom?: string
  dateTo?: string
  page?: number
  pageSize?: number
}

export interface GroupbuyAppointmentRecord {
  id: number
  orderNo?: string
  verifyCode?: string
  appointmentStatus?: number
  storeId?: number
  storeName?: string
  groupName?: string
  brand?: string
  productCode?: string
  productName?: string
  specLabel?: string
  categoryName?: string
  activityType?: number
  saleChannel?: string
  payChannel?: string
  appointName?: string
  appointPhone?: string
  appointEmail?: string
  notifyMethod?: string
  platformRemark?: string
  userRemark?: string
  orderAmount?: number
  userPaid?: number
  appointAt?: string
  orderedAt?: string
}

// ---------------- 評價 ----------------

export interface GroupbuyReviewQuery {
  orderNo?: string
  storeName?: string
  userNickname?: string
  scoreMin?: number
  scoreMax?: number
  violation?: number
  merchantReplied?: number
  dateFrom?: string
  dateTo?: string
  page?: number
  pageSize?: number
}

export interface GroupbuyReviewRecord {
  id: number
  orderNo?: string
  storeId?: number
  storeName?: string
  groupName?: string
  userPhone?: string
  userNickname?: string
  reviewSource?: number
  reviewedAt?: string
  quality?: number
  scoreTotal?: number
  scoreTaste?: number
  scoreService?: number
  scoreEnv?: number
  scorePrice?: number
  content?: string
  imageCount?: number
  violation?: number
  merchantReplied?: number
  isTop?: number
  visible?: number
  hitKeywords?: string[]
}

// ---------------- 高频词 ----------------

export interface GroupbuyKeywordRecord {
  id: number
  keyword: string
  hitCount?: number
  status?: number
  updatedBy?: string
  updatedAt?: string
}

export interface GroupbuyKeywordPayload {
  keyword: string
  status?: number
}

// ---------------- 调用 ----------------

/** 订单分页（统计口径随条件一起下发） */
export async function fetchGroupbuyOrders(query: GroupbuyOrderQuery) {
  return request.get<unknown, GroupbuyLedgerPage<GroupbuyOrderRecord>>('/groupbuy/orders', { params: query })
}

/** 订单详情（含该单全部核销码） */
export async function fetchGroupbuyOrder(id: number) {
  return request.get<unknown, GroupbuyOrderRecord>(`/groupbuy/orders/${id}`)
}

export async function fetchGroupbuyVerifications(query: GroupbuyVerificationQuery) {
  return request.get<unknown, GroupbuyLedgerPage<GroupbuyVerificationRecord>>('/groupbuy/verifications', { params: query })
}

export async function fetchGroupbuyAppointments(query: GroupbuyAppointmentQuery) {
  return request.get<unknown, GroupbuyLedgerPage<GroupbuyAppointmentRecord>>('/groupbuy/appointments', { params: query })
}

export async function fetchGroupbuyReviews(query: GroupbuyReviewQuery) {
  return request.get<unknown, GroupbuyLedgerPage<GroupbuyReviewRecord>>('/groupbuy/reviews', { params: query })
}

export async function fetchGroupbuyReview(id: number) {
  return request.get<unknown, GroupbuyReviewRecord>(`/groupbuy/reviews/${id}`)
}

export async function fetchGroupbuyKeywords(keyword?: string, status?: number) {
  return request.get<unknown, GroupbuyKeywordRecord[]>('/groupbuy/review-keywords', { params: { keyword, status } })
}

export async function createGroupbuyKeyword(payload: GroupbuyKeywordPayload) {
  return request.post<unknown, GroupbuyKeywordRecord>('/groupbuy/review-keywords', payload)
}

export async function updateGroupbuyKeyword(id: number, payload: GroupbuyKeywordPayload) {
  return request.put<unknown, GroupbuyKeywordRecord>(`/groupbuy/review-keywords/${id}`, payload)
}

/** 失效/启用：源系统列表动作叫「失效」，语义是停止参与统计而非删除历史 */
export async function setGroupbuyKeywordStatus(id: number, status: number) {
  return request.patch<unknown, GroupbuyKeywordRecord>(`/groupbuy/review-keywords/${id}/status`, null, {
    params: { status },
  })
}

export async function deleteGroupbuyKeyword(id: number) {
  return request.delete<unknown, void>(`/groupbuy/review-keywords/${id}`)
}
