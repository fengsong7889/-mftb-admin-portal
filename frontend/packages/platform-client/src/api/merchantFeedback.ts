/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import request from './request'

/** 商家意見處理狀態（后端整型存储，前端常量对象） */
export const FEEDBACK_STATUS = {
  PENDING: 1,
  HANDLED: 2,
} as const

/** 登錄端口（后端整型存储） */
export const FEEDBACK_LOGIN_PORT = {
  APP: 1,
  WEB: 2,
} as const

/**
 * 狀態 / 端口 → i18n key。
 * <p>这里存 key 而不是文案：模块级常量拿不到 {@code t()}，直接写中文会绕过翻译。
 */
export const FEEDBACK_STATUS_LABEL_KEY: Record<number, string> = {
  [FEEDBACK_STATUS.PENDING]: 'statusPending',
  [FEEDBACK_STATUS.HANDLED]: 'statusHandled',
}

export const FEEDBACK_LOGIN_PORT_LABEL_KEY: Record<number, string> = {
  [FEEDBACK_LOGIN_PORT.APP]: 'loginPortApp',
  [FEEDBACK_LOGIN_PORT.WEB]: 'loginPortWeb',
}

/** 商家意見条目 */
export interface MerchantFeedbackItem {
  id: number
  groupId?: number
  /** 集團ID（集团编码） */
  groupCode?: string
  /** 集團名稱 */
  groupName?: string
  storeId?: number
  /** 門店ID（门店编码） */
  storeCode?: string
  /** 門店名稱 */
  storeName?: string
  /** 所屬品牌码值快照 */
  brand?: string
  /** 業務類型码值快照 */
  bizType?: string
  /** 問題類型 */
  issueType?: string
  /** 問題描述 */
  description?: string
  /** 登錄端口：1=商家端 App 2=商家端 Web */
  loginPort?: number
  /** app版本 */
  appVersion?: string
  /** 聯繫人 */
  contactName?: string
  /** 用户電話 */
  userPhone?: string
  /** 狀態：1=待处理 2=已处理 */
  status: number
  /** 反饋時間（后端格式化为 yyyy-MM-dd HH:mm:ss） */
  feedbackAt?: string
  /** 處理人 */
  handledBy?: string
  /** 處理時間 */
  handledAt?: string
}

/** 分页结果 */
export interface MerchantFeedbackPageResult {
  records: MerchantFeedbackItem[]
  total: number
}

/** 列表查询条件（与源系统 6 项筛选一一对应） */
export interface MerchantFeedbackQueryParams {
  page?: number
  size?: number
  /** 反饋時間起（yyyy-MM-dd） */
  feedbackFrom?: string
  /** 反饋時間迄（yyyy-MM-dd） */
  feedbackTo?: string
  /** 門店ID */
  storeCode?: string
  /** 門店名稱 */
  storeName?: string
  /** 所屬集團 */
  groupKeyword?: string
  /** 關鍵字：問題描述/類型/聯繫人/電話 */
  keyword?: string
  /** 登錄端口 */
  loginPort?: number
}

/** 分页查询商家意見 */
export async function fetchMerchantFeedbacks(params: MerchantFeedbackQueryParams) {
  return request.get<unknown, MerchantFeedbackPageResult>('/merchant-feedbacks', { params })
}

/** 查询商家意見详情 */
export async function fetchMerchantFeedback(id: number) {
  return request.get<unknown, MerchantFeedbackItem>(`/merchant-feedbacks/${id}`)
}

/** 标记已处理（处理人与处理时间由服务端写入） */
export async function markMerchantFeedbackHandled(id: number) {
  return request.post<unknown, MerchantFeedbackItem>(`/merchant-feedbacks/${id}/handle`)
}
