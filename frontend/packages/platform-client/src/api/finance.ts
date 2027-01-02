import request, { SILENT_HEADER } from './request'
import type { MoneyView } from '@mftb/contracts/money'
import { parseMoneyView } from '../utils/money'
const BILLING_V2 = { headers: { [SILENT_HEADER]: '1', 'X-Billing-Contract': '2' } }

/**
 * 財務管理接口封装（推廣金賬戶 / 審批中心 / 批次 / 明細 / 充消對賬 / 欠款對賬）
 *
 * 字段命名與前端表格 dataIndex 完全一致（groupId/storeId 等），後端 VO 已做好映射。
 */

/** 靜默請求頭：不彈全局錯誤提示，由調用方自行處理 */
const SILENT = { headers: { [SILENT_HEADER]: '1' } }

/** 財務模塊統一分頁結果 */
export interface FinPageResult<T> {
  records: T[]
  total: number
}

/* ==================== 推廣金賬戶 ==================== */

/** 推廣金賬戶 */
export interface FinAccount {
  id?: number
  groupId: string
  groupName: string
  brand: string
  virtualBalance: number
  actualBalance: number
  currencyCode?: string
  money?: MoneyView
  /** normal=正常 | frozen=凍結 | mergeFrozen=合併凍結 */
  status: string
  updatedBy?: string
  updatedAt?: string
}

/** 賬戶列表查詢參數 */
export interface FinAccountQuery {
  page?: number
  size?: number
  groupId?: string
  groupName?: string
  brand?: string
  status?: string
  currencyCode?: string
}

/** 显式币种读取必须核验每行钱包快照；旧消费者保持原请求兼容。 */
export function parseFinAccounts(value: unknown, currencyCode: string): FinPageResult<FinAccount> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('FIN_ACCOUNTS_INVALID')
  const page = value as Record<string, unknown>
  if (!Array.isArray(page.records) || !Number.isSafeInteger(page.total) || Number(page.total) < 0) throw new Error('FIN_ACCOUNTS_INVALID')
  const records = page.records.map(value => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('FIN_ACCOUNTS_INVALID')
    const row = value as Record<string, unknown>
    if (row.currencyCode !== currencyCode || typeof row.groupId !== 'string' || typeof row.brand !== 'string'
      || typeof row.groupName !== 'string' || typeof row.status !== 'string') throw new Error('FIN_ACCOUNTS_INVALID')
    return { ...row, money: parseMoneyView(row.money, currencyCode) } as unknown as FinAccount
  })
  return { records, total: page.total as number }
}
/** 賬戶餘額分頁查詢 */
export async function fetchFinAccounts(params: FinAccountQuery, signal?: AbortSignal) {
  const result = await request.get<unknown, FinPageResult<FinAccount>>('/fin/accounts', { params, signal, ...SILENT })
  return params.currencyCode ? parseFinAccounts(result, params.currencyCode) : result
}

/** 下單頁推廣金餘額（單個集團 + 單個品牌） */
export interface FinAccountBalance {
  groupId: string
  brand?: string
  /** 賬戶記錄是否存在：false = 尚未產生充值/轉入記錄，餘額按 0 呈現（與後端下單校驗口徑一致） */
  exists: boolean
  virtualBalance: number
  /**
   * 实收账户余额（充值时实际支付且尚未消耗的部分），与「账户余额」列表同字段同口径。
   * 旧后端未下发时为 undefined —— 调用方必须按「口径不可用」处理，不能当成 0 实收／全额赠送。
   */
  actualBalance?: number
  /** normal/frozen/mergeFrozen/cancelled；無賬戶記錄時為 null */
  status?: string
}

/**
 * 通用的「实收／赠送」拆分（口径单一真源，钱包与区间流水共用）。
 *
 * 规则来自充值链路本身：虚拟账户充值记满额、实收账户充值只记实付部分，
 * 两者之差（充值页的「赠送金额」）就是赠送额度；消耗按充值批次的实收比例同步扣两侧，
 * 所以剩余侧同样满足「虚拟 − 实收 = 赠送」，区间入账侧也一样。
 *
 * @returns 任一金额不可解析时返回 null，调用方显示 `--`（不把「取不到」画成 0 实收／全额赠送）
 */
export function splitActualGift(virtual: unknown, actual: unknown): { actual: number; gift: number } | null {
  if (actual == null) return null
  const virtualValue = Number(virtual)
  const actualValue = Number(actual)
  if (!Number.isFinite(virtualValue) || !Number.isFinite(actualValue)) return null
  // 正常记账下实收不会超过虚拟总额（充值实收≤虚拟、消耗按同批次比例扣减）；
  // 人工修账造成倒挂时赠送按 0 呈现，不给商户看负数额度，差额由财务对账排查。
  return { actual: actualValue, gift: Math.round(Math.max(0, virtualValue - actualValue) * 100) / 100 }
}

/**
 * 钱包「实收／赠送」拆分口径（对应财务结算系统 > 账户余额的两列）。
 *
 * <p>商家侧展示（推廣金明細的品牌总额卡与分品牌入賬/支出行、APP 账户明细屏）
 * 都走 splitActualGift，避免各自写减数后口径漂移。
 */
export function splitWalletBalance(balance: FinAccountBalance | null | undefined): { actual: number; gift: number } | null {
  return balance ? splitActualGift(balance.virtualBalance, balance.actualBalance) : null
}

/**
 * 查詢單個集團+品牌的推廣金餘額（購買廣告頁專用，對應後端 /fin/accounts/balance）。
 * <p>靜默請求，無權限/無數據權限/後端不可用一律返回 null —— 調用方據此顯示 '--'，
 * 不得當成「餘額為 0」而阻擋下單（真實扣款由後端下單鏈路 requireSufficientBalance 兜底）。
 */
export function fetchFinAccountBalance(groupId?: string | null, brand?: string | null): Promise<FinAccountBalance | null> {
  if (!groupId || !brand) return Promise.resolve(null)
  return request
    .get<unknown, FinAccountBalance>('/fin/accounts/balance', { params: { groupId, brand }, ...SILENT })
    .catch(() => null)
}

/** 凍結賬戶（賬戶按集團+品牌隔離） */
export function freezeFinAccount(groupId: string, brand: string, currencyCode?: string) {
  return request.put<unknown, void>(`/fin/accounts/${encodeURIComponent(groupId)}/freeze`, null,
    { params: { brand, ...(currencyCode ? { currencyCode } : {}) }, ...(currencyCode ? BILLING_V2 : SILENT) })
}

/** 解凍賬戶（賬戶按集團+品牌隔離） */
export function unfreezeFinAccount(groupId: string, brand: string, currencyCode?: string) {
  return request.put<unknown, void>(`/fin/accounts/${encodeURIComponent(groupId)}/unfreeze`, null,
    { params: { brand, ...(currencyCode ? { currencyCode } : {}) }, ...(currencyCode ? BILLING_V2 : SILENT) })
}

/* ==================== 審批流程 ==================== */

/** 審批流程記錄（字段與 approvalStore.ApprovalRecord 對齊） */
export interface FinApproval {
  id?: number
  groupId: string
  groupName: string
  brand: string
  flowNo: string
  /** recharge | transfer | deduct | merge */
  approvalType: string
  applicant: string
  applyTime: string
  bizApprover: string
  bizApproveTime: string
  bizApproveStatus: string
  opsApprover: string
  opsApproveTime: string
  opsApproveStatus: string
  finApprover: string
  finApproveTime: string
  finApproveStatus: string
  /** pending | approved | rejected | cancelled */
  flowStatus: string
  rejectReason: string
  extra?: Record<string, unknown>
  /** 动态审批节点实例列表 */
  approvalNodes?: ApprovalNodeInstance[]
}

/** 审批人实例 */
export interface ApproverInstance {
  userId: number
  name: string
  /** pending | approved | rejected | skipped */
  status: string
  time: string | null
}

/** 审批节点实例 */
export interface ApprovalNodeInstance {
  nodeId: string
  nodeName: string
  /** any | all */
  approvalRule: string
  approvers: ApproverInstance[]
}

/** 審批中心查詢參數 */
export interface FinApprovalQuery {
  page?: number
  size?: number
  groupId?: string
  groupName?: string
  brand?: string
  flowNo?: string
  approvalType?: string
  applicant?: string
  flowStatus?: string
  /** 當前待審節點 business | operation | finance */
  currentNode?: string
  /** 審批人（三節點任一匹配） */
  approver?: string
  /** 申請時間起 YYYY-MM-DD */
  applyFrom?: string
  /** 申請時間止 YYYY-MM-DD（含當日全天） */
  applyTo?: string
}

/** 審批通過結果 */
export interface FinApproveResult {
  /** 本次通過的節點名稱 */
  nodeName: string
  /** 是否三級審批全部通過（已生成批次與明細） */
  finished: boolean
  /** 下一待審節點名稱 */
  nextNode?: string
}

/** 門店金額明細（充值營業額扣款門店 / 合併欠款償還門店） */
export interface FinStoreAmount {
  storeId: string
  storeLabel?: string
  bd?: string
  amount: number
}

/** 推廣金充值申請 */
export interface RechargeApplyPayload {
  groupId: string
  groupName: string
  brand: string
  businessType?: string
  businessChannelLabel?: string
  /** 是否實收充值 */
  isActual?: boolean
  /** bank=銀行收款 | revenue=營業額支付 | mixed=混合支付 */
  payMethod?: string
  virtualAmount: number
  actualTotal?: number
  discountAmount?: number
  bankAmount?: number
  revenueAmount?: number
  deductStores?: FinStoreAmount[]
  bd?: string
  remark?: string
}

/** 推廣金轉賬申請 */
export interface TransferApplyPayload {
  fromGroupId: string
  fromGroupName: string
  brand: string
  toGroupId: string
  toGroupName: string
  transferAmount: number
  remark?: string
}

/** 推廣金扣款申請 */
export interface DeductApplyPayload {
  groupId: string
  groupName: string
  brand: string
  /** account=賬戶扣款 | consume=消費扣款 | batch=充值批次扣款 */
  deductMethod?: string
  deductAmount: number
  virtualBalance?: number
  consumeChannel?: string
  consumeStore?: string
  consumeType?: string
  consumeBd?: string
  batchNo?: string
  batchDeductible?: number
  batchSettlement?: string
  remark?: string
}

/** 商戶合併申請 */
export interface MergeApplyPayload {
  sourceGroupId: string
  sourceGroupName: string
  brand: string
  sourceVirtualBalance?: number
  sourceDebtAmount?: number
  targetGroupId: string
  targetGroupName: string
  repayStores?: FinStoreAmount[]
  remark?: string
}

/** 審批中心分頁查詢 */
export function fetchFinApprovals(params: FinApprovalQuery) {
  return request.get<unknown, FinPageResult<FinApproval>>('/fin/approvals', { params, ...SILENT })
}

/** 審批詳情 */
export function fetchFinApprovalDetail(flowNo: string) {
  return request.get<unknown, FinApproval>(`/fin/approvals/${flowNo}`, SILENT)
}

/** 提交充值申請，返回流程編號 */
export function submitRechargeApply(data: RechargeApplyPayload) {
  return request.post<unknown, string>('/fin/approvals/recharge', data, SILENT)
}

/** 提交轉賬申請，返回流程編號 */
export function submitTransferApply(data: TransferApplyPayload) {
  return request.post<unknown, string>('/fin/approvals/transfer', data, SILENT)
}

/** 提交扣款申請，返回流程編號 */
export function submitDeductApply(data: DeductApplyPayload) {
  return request.post<unknown, string>('/fin/approvals/deduct', data, SILENT)
}

/** 提交商戶合併申請，返回流程編號 */
export function submitMergeApply(data: MergeApplyPayload) {
  return request.post<unknown, string>('/fin/approvals/merge', data, SILENT)
}

/** 審批通過當前節點（財務節點通過後自動生成批次/明細/欠款單並更新餘額） */
export function approveFinApproval(flowNo: string) {
  return request.post<unknown, FinApproveResult>(`/fin/approvals/${flowNo}/approve`, null, SILENT)
}

/** 駁回當前節點 */
export function rejectFinApproval(flowNo: string, reason: string) {
  return request.post<unknown, void>(`/fin/approvals/${flowNo}/reject`, { reason }, SILENT)
}

/** 撤銷申請（僅審批中可撤銷） */
export function cancelFinApproval(flowNo: string) {
  return request.post<unknown, void>(`/fin/approvals/${flowNo}/cancel`, null, SILENT)
}

/* ==================== 批次 ==================== */

/** 交易批次 */
export interface FinBatch {
  id?: number
  groupId: string
  groupName: string
  brand: string
  /** recharge | transfer | deduct | merge */
  batchType: string
  batchNo: string
  flowNo: string
  tradeTime: string
  /** 是 | 否 | -- */
  isActual: string
  virtualAmount: number | null
  actualAmount: number | null
  discountAmount: number | null
  applicant: string
  bd: string
  remark: string
  /** 批次明細頁展示的擴展數據 */
  extra?: Record<string, unknown>
}

/** 批次查詢參數 */
export interface FinBatchQuery {
  page?: number
  size?: number
  groupId?: string
  groupName?: string
  brand?: string
  batchType?: string
  batchNo?: string
  flowNo?: string
  isActual?: string
  applicant?: string
  bd?: string
  /** 交易時間起 YYYY-MM-DD */
  tradeFrom?: string
  /** 交易時間止 YYYY-MM-DD（含當日全天） */
  tradeTo?: string
}

/** 批次分頁查詢 */
export function fetchFinBatches(params: FinBatchQuery) {
  return request.get<unknown, FinPageResult<FinBatch>>('/fin/batches', { params, ...SILENT })
}

/** 批次詳情（轉賬/合併雙方共享批次號時用 groupId 定位具體一方） */
export function fetchFinBatchDetail(batchNo: string, groupId?: string) {
  return request.get<unknown, FinBatch>(`/fin/batches/${batchNo}`, { params: { groupId }, ...SILENT })
}

/* ==================== 交易明細 ==================== */

/** 交易明細 */
export interface FinDetail {
  id?: number
  detailId: string
  groupId: string
  groupName: string
  brand: string
  storeId: string
  storeName: string
  channel: string
  /** 充值 | 扣款 | 消費 | 轉入 | 轉出 */
  tradeType: string
  changeType: string
  tradeTime: string
  virtualChange: number
  actualChange: number | null
  batchNo: string
  flowNo: string
  bd: string
  remark: string
}

/** 明細查詢參數 */
export interface FinDetailQuery {
  page?: number
  size?: number
  groupId?: string
  groupName?: string
  brand?: string
  storeId?: string
  storeName?: string
  channel?: string
  tradeType?: string
  changeType?: string
  /** 扣款方式：consume / batch / account */
  deductMethod?: 'consume' | 'batch' | 'account'
  batchNo?: string
  flowNo?: string
  detailId?: string
  /** 交易時間起 YYYY-MM-DD */
  tradeFrom?: string
  /** 交易時間止 YYYY-MM-DD（含當日全天） */
  tradeTo?: string
}

/** 明細分頁查詢 */
export function fetchFinDetails(params: FinDetailQuery) {
  return request.get<unknown, FinPageResult<FinDetail>>('/fin/details', { params, ...SILENT })
}

/**
 * 商家推广金流水的「当前筛选口径」汇总：与表格共用同一组过滤条件，
 * 统计卡片直接取这里，禁止另发一次不带条件的统计请求。
 */
export interface FinMerchantDetailSummary {
  count: number
  virtualIn: number
  /**
   * 筛选区间内的实收到账合计（与 virtualIn 同口径、同批行）；赠送入账 = virtualIn − actualIn。
   * 旧后端未下发时为 undefined —— 调用方按「口径不可用」显示 --，不得当成全额赠送。
   */
  actualIn?: number
  virtualOut: number
  /** 筛选区间内的实收扣减合计（virtualOut 同批行）；赠送支出 = virtualOut − actualOut */
  actualOut?: number
  /** 分品牌明细（閃蜂 / mFood 各自的入账与支出）；旧后端未下发时为 undefined */
  byBrand?: FinMerchantDetailBrandSummary[]
}

/** 单个品牌在当前筛选口径下的入账/支出与其中的实收部分（服务端 GROUP BY brand 一次聚合） */
export interface FinMerchantDetailBrandSummary {
  brand: string
  virtualIn: number
  actualIn?: number
  virtualOut: number
  actualOut?: number
}

export interface FinMerchantDetailPage {
  records: FinDetail[]
  total: number
  summary: FinMerchantDetailSummary
}

/** 商家 PC 只读钱包明细；后端按集团、币种与当前会话范围强制收敛；brand 不传＝全部（商家会话收窄到关联品牌）。 */
export function fetchMerchantFinDetails(params: FinDetailQuery & { groupId: string; brand?: string; currencyCode: string }) {
  return request.get<unknown, FinMerchantDetailPage>('/fin/merchant/details', { params, ...SILENT })
}

/* ==================== 充消對賬 ==================== */

/** 充消對賬日報行（按集團按日聚合） */
export interface FinReconcileRow {
  date: string
  groupId: string
  groupName: string
  brand: string
  initVirtual: number
  initActual: number
  virtualRecharge: number
  actualRecharge: number
  bankReceipt: number
  revenuePayment: number
  consumeTotal: number
  deductVirtual: number
  deductActual: number
  virtualTransferIn: number
  actualTransferIn: number
  virtualTransferOut: number
  actualTransferOut: number
  virtualNet: number
  actualNet: number
  endVirtual: number
  endActual: number
}

/** 充消對賬合計（期初取週期首日、期末取週期末日，其餘為區間合計） */
export type FinReconcileSummary = Omit<FinReconcileRow, 'date' | 'groupId' | 'groupName' | 'brand'>

/** 充消對賬查詢結果 */
export interface FinReconcileResult {
  records: FinReconcileRow[]
  total: number
  summary: FinReconcileSummary
}

/** 充消對賬查詢參數 */
export interface FinReconcileQuery {
  page?: number
  size?: number
  groupId?: string
  groupName?: string
  brand?: string
  /** 統計起始日 YYYY-MM-DD */
  startDate?: string
  /** 統計結束日 YYYY-MM-DD */
  endDate?: string
}

/** 充消對賬查詢 */
export function fetchFinWriteoffReconcile(params: FinReconcileQuery) {
  return request.get<unknown, FinReconcileResult>('/fin/reconcile/writeoff', { params, ...SILENT })
}

/* ==================== 欠款對賬 ==================== */

/** 還款明細 */
export interface FinDebtRepayment {
  id?: number
  billNo?: string
  date: string
  /** 推廣金扣款 | 營業額扣款 | 對公轉賬 | 轉移結算 */
  channel: string
  amount: number
  remark: string
  operator: string
  operateTime: string
  /** 系統生成的轉移結算記錄不可刪除 */
  canDelete: boolean
}

/** 欠款單 */
export interface FinDebtBill {
  id?: number
  billNo: string
  groupId: string
  groupName: string
  brand: string
  storeId: string
  storeName: string
  channel: string
  bd: string
  /** recharge=充值營業額扣款 | merge=合併欠款轉入 */
  source: string
  loanDate: string
  batchNo: string
  flowNo: string
  debtTotal: number
  paidAmount: number
  remainAmount: number
  /** unsettled=未結清 | settled=已結清 | transferred=已轉結 */
  status: string
  repayments?: FinDebtRepayment[]
}

/** 品牌待還統計（僅統計未結清賬單的剩餘待還） */
export interface FinDebtBrandStats {
  shanfeng: { amount: number; count: number }
  mfood: { amount: number; count: number }
}

/** 欠款單分頁結果 */
export interface FinDebtPageResult {
  records: FinDebtBill[]
  total: number
  brandStats: FinDebtBrandStats
}

/** 欠款單查詢參數 */
export interface FinDebtQuery {
  page?: number
  size?: number
  groupId?: string
  groupName?: string
  storeName?: string
  brand?: string
  billNo?: string
  batchNo?: string
  flowNo?: string
  status?: string
  source?: string
  channel?: string
  /** 借款日期起 YYYY-MM-DD */
  loanFrom?: string
  /** 借款日期止 YYYY-MM-DD */
  loanTo?: string
}

/** 新增扣款（還款）請求 */
export interface DebtRepaymentPayload {
  /** 扣款日期 YYYY-MM-DD，不傳默認當天 */
  date?: string
  channel: string
  amount: number
  remark?: string
}

/** 欠款單分頁查詢（含品牌待還統計） */
export function fetchFinDebts(params: FinDebtQuery) {
  return request.get<unknown, FinDebtPageResult>('/fin/debts', { params, ...SILENT })
}

/** 欠款單詳情（含還款明細） */
export function fetchFinDebtDetail(billNo: string) {
  return request.get<unknown, FinDebtBill>(`/fin/debts/${billNo}`, SILENT)
}

/** 新增扣款（還款記錄） */
export function addFinDebtRepayment(billNo: string, data: DebtRepaymentPayload) {
  return request.post<unknown, void>(`/fin/debts/${billNo}/repayments`, data, SILENT)
}

/** 刪除還款記錄 */
export function deleteFinDebtRepayment(id: number) {
  return request.delete<unknown, void>(`/fin/debts/repayments/${id}`, SILENT)
}

/* ==================== 消費風控 ==================== */

/** 風控模式: repay=還款釋放 | monthly=每月比例釋放 */
export type FinRiskMode = 'repay' | 'monthly'

/** 消費風控列表行 */
export interface FinRiskRow {
  groupId: string
  groupName: string
  brand: string
  /** 未結清欠款合計 */
  unsettledDebt: number
  /** 累計已付金額（全額池 + 分期已付） */
  paidPool: number
  /** 累計已消費（廣告消費 + 消費扣款 - 退款） */
  totalConsumed: number
  /** 當月釋放額度（monthly=Σ批次未付×比例；repay=0） */
  monthlyRelease: number
  /** 當前可用額度（null/undefined=不限額；後端 Jackson non_null 會省略 null 字段） */
  availableAmount: number | null | undefined
  /** 是否受限額管控 */
  limited: boolean
  /** 登記狀態: enabled=啟用 disabled=停用 */
  status: string
  /** 風控模式: repay=還款釋放 monthly=每月比例釋放 */
  releaseMode: string
  /** 每月釋放比例（小數） */
  monthlyReleaseRatio?: number | null
  /** 賬戶狀態（與賬戶餘額菜單同步）: normal / frozen / mergeFrozen / cancelled */
  accountStatus: string
  remark?: string | null
  updatedBy?: string | null
  updatedAt?: string | null
}

/** 消費風控列表查詢參數 */
export interface FinRiskQuery {
  page?: number
  size?: number
  groupId?: string
  groupName?: string
  brand?: string
  /** 風控模式: repay / monthly */
  releaseMode?: string
  /** 賬戶狀態: normal / frozen / mergeFrozen / cancelled */
  accountStatus?: string
  /** 最後更新人（模糊） */
  updatedBy?: string
  /** 最後更新時間起 YYYY-MM-DD */
  updatedFrom?: string
  /** 最後更新時間止 YYYY-MM-DD */
  updatedTo?: string
}

/** 風控配置保存請求 */
export interface FinRiskConfigPayload {
  groupId: string
  groupName: string
  brand: string
  /** 風控模式: repay=還款釋放 monthly=每月比例釋放 */
  releaseMode?: string
  /** 每月釋放比例（小數，如 0.1=10%/月） */
  monthlyReleaseRatio?: number | null
  remark?: string
}

/** 轉賬會觸碰的欠款批次 */
export interface FinTransferBlock {
  batchNo: string
  unsettledAmount: number
}

/** 消費風控分頁查詢 */
export function fetchFinRiskPage(params: FinRiskQuery) {
  return request.get<unknown, FinPageResult<FinRiskRow>>('/fin/risk', { params, ...SILENT })
}

/** 保存風控配置（新增默認啟用） */
export function saveFinRiskConfig(payload: FinRiskConfigPayload) {
  return request.put<unknown, void>('/fin/risk/config', payload, SILENT)
}

/** 單集團風控配置與額度明細（配置彈窗/扣款頁可用額度提示） */
export function fetchFinRiskConfig(groupId: string, brand: string) {
  return request.get<unknown, FinRiskRow>('/fin/risk/config', { params: { groupId, brand }, ...SILENT })
}

/** 啟用/停用風控登記（停用後不限制消費） */
export function saveFinRiskStatus(groupId: string, brand: string, status: string) {
  return request.put<unknown, void>('/fin/risk/config/status', null, { params: { groupId, brand, status }, ...SILENT })
}

/** 轉賬欠款批次檢查（返回會觸碰的欠款批次，空數組=放行） */
export function checkFinTransferBatches(groupId: string, amount: number) {
  return request.get<unknown, FinTransferBlock[]>('/fin/risk/transfer-check', { params: { groupId, amount }, ...SILENT })
}
