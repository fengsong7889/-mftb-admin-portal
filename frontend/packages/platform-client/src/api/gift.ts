import request, { SILENT_HEADER, isBackendUnavailable } from './request'

/** 赠送记录 */
export interface GiftRecordItem {
  id: number
  giftId: string
  groupId: number
  /** 集团业务编号（如 JT000001，实时关联集团表） */
  groupCode?: string
  groupName: string
  storeId: number
  /** 门店业务编号（如 MD000001，实时关联门店表） */
  storeCode?: string
  storeName: string
  brand: string
  adType: string
  totalDays: number
  validDays: number
  usedDays: number
  remainingDays: number
  /** 聚合行数：同一门店+广告类型下的赠送记录笔数（列表聚合行） */
  recordCount?: number
  giftDate?: string
  expireDate?: string
  status: number
  reason: string
  credentials: string[]
  approvalNo?: string
  applicant?: string
  applyTime?: string
  approvalStatus: number
  createdAt?: string
}

/** 赠送记录分页结果 */
export interface GiftRecordPageResult {
  records: GiftRecordItem[]
  total: number
}

/** 赠送申请请求 */
export interface GiftRecordPayload {
  groupId: number
  storeId: number
  brand: string
  adType: string
  giftDays: number
  validDays: number
  reason: string
  credentials?: string[]
  /** 审批流程编号（赠送审批通过后随记录写入） */
  approvalNo?: string
}

/** 赠送申请提交结果：需审批时只有流程号，额度在末节点通过后由后端入账 */
export interface GiftApplyResult {
  needApproval: boolean
  flowNo?: string
  giftId?: string
  recordId?: number
}

/** 扣除天数请求 */
export interface GiftDeductPayload {
  deductDays: number
  reason?: string
}

/** 消费流水 */
export interface GiftConsumeItem {
  id: number
  giftRecordId: number
  giftId: string
  groupId: number
  /** 集团业务编号（如 JT000001，实时关联集团表） */
  groupCode?: string
  groupName: string
  storeId: number
  /** 门店业务编号（如 MD000001，实时关联门店表） */
  storeCode?: string
  storeName: string
  brand: string
  adType: string
  tradeType: string
  balanceChange: number
  changeDate: string
  algorithmId: string
  algorithmName: string
  orderNo: string
  remainingDays: number
  remark: string
  createdAt: string
}

/** 消费流水分页结果 */
export interface GiftConsumePageResult {
  records: GiftConsumeItem[]
  total: number
}

/** 静默请求头：后端不可用时不弹全局错误提示 */
const SILENT = { headers: { [SILENT_HEADER]: '1' } }

/** 推广赠送列表 */
export async function fetchGiftRecords(params: {
  page?: number; size?: number; groupId?: number; storeId?: number; brand?: string; adType?: string
}) {
  try {
    return await request.get<unknown, GiftRecordPageResult>('/gifts', { params, ...SILENT })
  } catch (err) {
    if (isBackendUnavailable(err)) return { records: [], total: 0 }
    throw err
  }
}

/** 新增赠送申请（提交即入账，仅适用于后端判定无需审批的广告类型） */
export async function createGiftRecord(data: GiftRecordPayload) {
  return request.post<unknown, GiftRecordItem>('/gifts', data)
}

/**
 * 提交赠送申请（「新增赠送」界面的唯一提交入口）。
 * <p>静默请求：失败由调用方自己弹错误（避免全局 toast 与页面 toast 双弹），
 * 但绝不降级 localStorage。
 */
export async function applyGiftRecord(data: GiftRecordPayload) {
  return request.post<unknown, GiftApplyResult>('/gifts/approvals', data, SILENT)
}

/** 赠送明细详情 */
export async function fetchGiftRecordDetail(id: number) {
  return request.get<unknown, GiftRecordItem>(`/gifts/${id}`)
}

/** 指定门店+广告类型的逐笔赠送记录（赠送明细页） */
export async function fetchGiftRecordsByStore(params: { storeId: number; adType: string }) {
  try {
    return await request.get<unknown, GiftRecordItem[]>('/gifts/records', { params, ...SILENT })
  } catch (err) {
    if (isBackendUnavailable(err)) return []
    throw err
  }
}

/** 扣除赠送天数 */
export async function deductGiftDays(id: number, data: GiftDeductPayload) {
  return request.post<unknown, void>(`/gifts/${id}/deduct`, data)
}

/** 可用赠送天数合计（广告销售下单前展示抵扣余额；后端不可用时返回 0，不降级 Mock） */
export async function fetchGiftAvailableDays(storeId: number, adType: string): Promise<number> {
  try {
    return await request.get<unknown, number>('/gifts/available-days', { params: { storeId, adType }, ...SILENT })
  } catch (err) {
    if (isBackendUnavailable(err)) return 0
    throw err
  }
}

/** 门店可用赠送汇总：天数与曝光次数分单位统计，供首页展示 */
export interface GiftAvailableSummaryItem {
  adType: string
  available: number
  unit: 'day' | 'exposure'
}

export interface GiftAvailableSummary {
  totalDays: number
  totalExposures: number
  items: GiftAvailableSummaryItem[]
}

/** 门店全广告类型可用赠送汇总；后端不可用时返回 null，首页显示未知而非伪造零 */
export async function fetchGiftAvailableSummary(storeId: number): Promise<GiftAvailableSummary | null> {
  try {
    return await request.get<unknown, GiftAvailableSummary>('/gifts/available-summary', { params: { storeId }, ...SILENT })
  } catch (err) {
    if (isBackendUnavailable(err)) return null
    throw err
  }
}

/** 消费明细列表；tradeTypes 支持逗号分隔多类型精确筛选 */
export async function fetchGiftConsume(params: {
  page?: number; size?: number; groupId?: number; storeId?: number; brand?: string
  adType?: string; tradeType?: string; tradeTypes?: string; giftId?: string; orderNo?: string
  algorithmId?: string; startDate?: string; endDate?: string
}) {
  try {
    return await request.get<unknown, GiftConsumePageResult>('/gifts/consume', { params, ...SILENT })
  } catch (err) {
    if (isBackendUnavailable(err)) return { records: [], total: 0 }
    throw err
  }
}
