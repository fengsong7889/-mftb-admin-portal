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
  /** 业务分类：1=外卖到家 2=团购到店（与瀑布流 business_type 同口径；后端落列前旧响应为空，读侧按外卖回落） */
  businessType?: number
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
  /** 业务分类：1=外卖到家 2=团购到店；赠送额度按业务分别入账，下单抵扣只认同业务的批次 */
  businessType?: number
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
  /** 业务分类快照（1=外卖到家 2=团购到店），随来源记录一并落流水 */
  businessType?: number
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
  businessType?: number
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

/** 指定门店+广告类型的逐笔赠送记录（赠送明细页）；businessType 不传为不限业务 */
export async function fetchGiftRecordsByStore(params: { storeId: number; adType: string; businessType?: number }) {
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

/**
 * 可用赠送天数合计（广告投放下单前展示抵扣余额；后端不可用时返回 0，不降级 Mock）。
 * <p>businessType 决定取哪一侧额度：1=外卖到家（到家商户通）、2=团购到店（到店商户通），不传按外卖回落。
 */
export async function fetchGiftAvailableDays(storeId: number, adType: string, businessType?: number): Promise<number> {
  try {
    return await request.get<unknown, number>('/gifts/available-days', { params: { storeId, adType, businessType }, ...SILENT })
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

/**
 * 门店可用赠送汇总；后端不可用时返回 null，首页显示未知而非伪造零。
 * <p>businessType 必传：商家端两个入口各自只读本业务额度，不传则跨业务合计。
 */
export async function fetchGiftAvailableSummary(storeId: number, businessType?: number): Promise<GiftAvailableSummary | null> {
  try {
    return await request.get<unknown, GiftAvailableSummary>('/gifts/available-summary', { params: { storeId, businessType }, ...SILENT })
  } catch (err) {
    if (isBackendUnavailable(err)) return null
    throw err
  }
}

/**
 * 集团+品牌可用赠送汇总（门店推广顶部指标模块与赠送明细）：
 * storeId 传值时只合计该门店（赠送按门店发放），不传时后端按授权门店收敛合计；
 * 后端不可用时返回 null，指标显示未知而非伪造零。
 * <p>businessType 必传时两侧频道额度各自独立，与门店级汇总同口径。
 */
export async function fetchGiftBrandSummary(groupId: string, brand: string, businessType?: number, storeId?: number): Promise<GiftAvailableSummary | null> {
  try {
    return await request.get<unknown, GiftAvailableSummary>('/gifts/available-summary-brand', { params: { groupId, brand, businessType, storeId }, ...SILENT })
  } catch (err) {
    if (isBackendUnavailable(err)) return null
    throw err
  }
}

export interface MerchantGiftLedgerItem {
  id: number
  kind: 'incoming' | 'consume'
  date: string
  adType: string
  unit: 'day' | 'exposure'
  change: number
  remaining: number | null
  giftId: string
  orderNo?: string
  tradeType?: string
  remark?: string
  /** 商家端列表展示字段：集團/門店雙行 + 品牌 BrandTag */
  groupCode?: string | null
  groupName?: string | null
  storeCode?: string | null
  storeName?: string | null
  brand?: string | null
}

export interface MerchantGiftLedgerQuery {
  storeId: number
  businessType: number
  /** 品牌筛选：赠送按品牌入账，不传为跨品牌合计 */
  brand?: string
  adType?: string
  tradeType?: string
  startDate?: string
  endDate?: string
  page?: number
  size?: number
}

/** 商家赠送账本的「当前筛选口径」汇总：天数与曝光分列，不跨单位相加。 */
export interface MerchantGiftLedgerSummary {
  count: number
  dayIn: number
  dayOut: number
  exposureIn: number
  exposureOut: number
}

export interface MerchantGiftLedgerPage {
  records: MerchantGiftLedgerItem[]
  total: number
  summary: MerchantGiftLedgerSummary
}

/** 商家 PC 赠送账本；到账与消费由服务端合并分页，频道固定且受门店范围校验。 */
export async function fetchMerchantGiftLedger(params: MerchantGiftLedgerQuery) {
  return request.get<unknown, MerchantGiftLedgerPage>('/gifts/merchant-ledger', { params, ...SILENT })
}

/** 消费明细列表；tradeTypes 支持逗号分隔多类型精确筛选 */
export async function fetchGiftConsume(params: {
  page?: number; size?: number; groupId?: number; storeId?: number; brand?: string
  adType?: string; tradeType?: string; tradeTypes?: string; giftId?: string; orderNo?: string
  algorithmId?: string; startDate?: string; endDate?: string; businessType?: number
}) {
  try {
    return await request.get<unknown, GiftConsumePageResult>('/gifts/consume', { params, ...SILENT })
  } catch (err) {
    if (isBackendUnavailable(err)) return { records: [], total: 0 }
    throw err
  }
}
