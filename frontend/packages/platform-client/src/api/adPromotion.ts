import request, { SILENT_HEADER, isBackendUnavailable } from './request'
import { AlgorithmType } from '@mftb/contracts/recommendConstants'

/**
 * 推廣廣告（無敵星星）接口封装
 * 算法庫 / 銷售定價 / 廣告投放（庫存+下單） / 訂單查詢+退款
 */

/** 靜默請求頭：不彈全局錯誤提示，由調用方自行處理 */
const SILENT = { headers: { [SILENT_HEADER]: '1' } }

/**
 * 廣告投放 / 商家端取價上下文。
 *
 * 設置後，6 個定價列表接口會自動帶上 forSale + salesChannel，由服務端按卡片級銷售總開關過濾；
 * 銷售定價頁不設置，保持看全量（運營要能維護已停售廣告的定價）。
 */
let adSalesListContext: { salesChannel: number } | null = null

export function setAdSalesListContext(context: { salesChannel: number } | null): void {
  adSalesListContext = context
}

function withSalesContext<T extends object>(params: T): T & { forSale?: boolean; salesChannel?: number } {
  return adSalesListContext
    ? { ...params, forSale: true, salesChannel: adSalesListContext.salesChannel }
    : { ...params }
}

/** 推廣廣告統一分頁結果 */
export interface AdPageResult<T> {
  records: T[]
  total: number
}

/* ==================== 品牌映射 ==================== */

/** 後端品牌字符串: flashBee=閃蜂 mFood=M美食 */
export type AdBrand = 'flashBee' | 'mFood'

/** 前端 AppType: 1=閃蜂 2=M美食 */
export function appTypeToBrand(appType: number | undefined | null): AdBrand | undefined {
  if (appType === 1) return 'flashBee'
  if (appType === 2) return 'mFood'
  return undefined
}

/** 後端品牌字符串 → 前端 AppType */
export function brandToAppType(brand?: string | null): number | undefined {
  if (brand === 'flashBee') return 1
  if (brand === 'mFood') return 2
  return undefined
}

/* ==================== 算法庫 ==================== */

/** 算法記錄（與後端 AdAlgorithmVO 對齊） */
export interface AdAlgorithm {
  id?: number
  algoCode: string
  algoName: string
  /** 算法類型: 1=無敵星星 */
  algoType: number
  brand?: AdBrand | string
  /** 業務頻道: 1=大首頁 2=外賣頻道 3=超市百貨 4=團購到店 */
  channel?: number
  /** 投放界面: 1=大首頁-Feed 2=外賣頻道-Feed 3=超市頻道-Feed 4=團購頻道-Feed */
  placementInterface?: number
  slotCount?: number
  /** 差異化參數 JSON 字符串 */
  params?: string
  /** 服務狀態: 1=啟用 2=停用 */
  status?: number
  remark?: string
  updatedBy?: string
  createdAt?: string
  updatedAt?: string
}

/** 算法新增/編輯請求 */
export interface AdAlgorithmRequest {
  algoName: string
  algoType: number
  brand?: string
  channel?: number
  placementInterface?: number
  slotCount?: number
  /** 各算法差異化參數（整體 JSON 對象） */
  params?: Record<string, unknown>
  status?: number
  remark?: string
}

/** 算法列表查詢參數 */
export interface AdAlgorithmQuery {
  page?: number
  size?: number
  algoType?: number
  brand?: string
  channel?: number
  status?: number
  keyword?: string
  /** 銷售菜單場景: 傳入後過濾掉對該門店屏蔽的算法 */
  storeCode?: string
  /** 銷售菜單場景: true 時僅返回有啟用定價的算法 */
  hasPricing?: boolean
  /**
   * 旧字段：同一個參數名在投流與星星/盤活/人氣/金字招牌上的頻道枚舉域不同
   *（投流 pricing listActiveChannels 返 bizChannel 1/2/3，星星返 RecommendChannel 2/3/4），
   * 同一次查询无法兼顾。新代码请优先使用 {@link pricingBizChannel}/{@link pricingRecommendChannel}。
   */
  pricingChannel?: number
  /** 投流業務頻道（bizChannel 域）：1=美食外賣 2=超市百貨 3=團購到店；仅对 type15 生效。 */
  pricingBizChannel?: number
  /** 推薦頻道（RecommendChannel 域）：2=外賣 3=超市 4=團購；对星星/盘活/人氣/金字招牌同域，与 {@link pricingBizChannel} 同传时以本字段为准。 */
  pricingRecommendChannel?: number
  /** 推廣對象：1=門店 2=商品；不傳時舊消費者默認不含商品 */
  targetType?: number
  /** 業務適用範圍：1=外賣到家 2=團購到店（與歷史 channel 字段獨立） */
  businessType?: number
  /** 交互式推薦外賣子頻道；僅 type17 + businessType=1 使用。 */
  bizChannel?: 'food' | 'supermarket'
  /** 相似推薦場景；僅 type17 使用，過濾在服務端分頁前完成。 */
  scene?: number
  /** 調用用途：library=算法庫 / scenario=場景引用 / slot=基礎坑位 / sales=銷售；舊消費者不傳則不返回 type17 */
  usage?: 'library' | 'scenario' | 'slot' | 'sales'
  code?: string
  name?: string
  updatedBy?: string
  updatedFrom?: string
  updatedTo?: string
}

/** 算法分頁查詢 */
export function fetchAdAlgorithms(params: AdAlgorithmQuery) {
  return request.get<unknown, AdPageResult<AdAlgorithm>>('/ad/algorithms', { params, ...SILENT })
}

/**
 * 某算法類型下「已配置啟用中定價」的業務頻道列表（購買頁「品牌→頻→算法」級聯）。
 * <p>真值來自各定價表；算法自身的 channel 字段存量大量為空，不能當數據源。
 * 後端不可用或該類型無頻道維度（如新店廣告）時返回空數組。
 */
export async function fetchAdPricingChannels(algoType: number, brand?: string): Promise<number[]> {
  try {
    return await request.get<unknown, number[]>('/ad/algorithms/channels', { params: { algoType, brand }, ...SILENT })
  } catch (err) {
    if (isBackendUnavailable(err)) return []
    throw err
  }
}

/** 算法詳情 */
export function fetchAdAlgorithmDetail(id: number) {
  return request.get<unknown, AdAlgorithm>(`/ad/algorithms/${id}`, SILENT)
}

/** 按算法ID（algoCode）獲取算法名稱與狀態；不存在時拋錯 */
export function fetchAdAlgorithmByCode(algoCode: string) {
  return request.get<unknown, AdAlgorithm>(`/ad/algorithms/by-code/${encodeURIComponent(algoCode)}`, SILENT)
}

/** 新增算法 */
export function createAdAlgorithm(data: AdAlgorithmRequest) {
  return request.post<unknown, AdAlgorithm>('/ad/algorithms', data, SILENT)
}

/** 編輯算法 */
export function updateAdAlgorithm(id: number, data: AdAlgorithmRequest) {
  return request.put<unknown, AdAlgorithm>(`/ad/algorithms/${id}`, data, SILENT)
}

/** 交互式推荐按业务保存配置 */
export interface AdAlgorithmBusinessConfigRequest {
  businessType: 1 | 2
  expectedUpdatedAt?: string | null
  config: Record<string, unknown>
}

/** 按业务保存交互式推荐配置，服务端只更新当前记录的唯一业务块 */
export function updateAdAlgorithmBusinessConfig(id: number, data: AdAlgorithmBusinessConfigRequest) {
  return request.put<unknown, AdAlgorithm>(`/ad/algorithms/${id}/business-config`, data, SILENT)
}

/** 算法启用/停用 */
export function updateAdAlgorithmStatus(id: number, status: number) {
  return request.put<unknown, void>(`/ad/algorithms/${id}/status`, { status }, SILENT)
}

/** 刪除算法 */
export function deleteAdAlgorithm(id: number) {
  return request.delete<unknown, void>(`/ad/algorithms/${id}`, SILENT)
}

/** 瀑布流引用信息 */
export interface WaterfallReference {
  strategyCode: string
  strategyName: string
  slotPosition: number | null
  /** slot=坑位 / natural=自然兜底 / similar=相似推薦場景綁定 */
  refType?: 'slot' | 'natural' | 'similar'
}

/** 算法不可變版本（相似推薦引擎發布快照） */
export interface AlgorithmRevision {
  id: number
  algorithmId: number
  revision: number
  schemaVersion: number
  params: Record<string, unknown>
  contentHash: string
  createdBy?: string
  createdAt?: string
  algorithmName?: string
  brand?: string
}

/** 發布不可變版本請求 */
export interface RevisionPublishRequest { expectedRevision?: number | null }

/** 瀑布流相似推薦場景綁定視圖 */
export interface WaterfallRecommendation {
  configured: boolean
  id?: number
  waterfallId: number
  sceneCode: number
  algorithmId?: number
  algorithmRevisionId?: number
  revisionNo?: number
  algorithmName?: string
  enabled: number
  candidateScope: number
  businessType?: number
  bizChannel?: number
  contentType?: number
  version: number
  trafficAlgorithmIds: number[]
  updatedBy?: string
  updatedAt?: string
}

/** 瀑布流相似推薦場景綁定請求 */
export interface WaterfallRecommendationRequest {
  sceneCode: number
  algorithmRevisionId?: number | null
  /** 绑定简化（2026-11-25）：只传算法实例，服务端解析其最新已发布版本；停用/清空时两者都不传 */
  algorithmId?: number | null
  enabled: number
  candidateScope: number
  businessType: number
  bizChannel: number
  /** 展示维度：1=门店 2=商品；旧客户端可缺省，由服务端从瀑布流推导 */
  contentType?: number
  trafficAlgorithmIds?: number[]
  expectedVersion?: number | null
}

/** 算法不可變版本列表（倒序） */
export function fetchAdAlgorithmRevisions(algorithmId: number) {
  return request.get<unknown, AlgorithmRevision[]>(`/ad/algorithms/${algorithmId}/revisions`, SILENT)
}

/** 發布算法不可變版本（expectedRevision 衝突返回 409） */
export function publishAdAlgorithmRevision(algorithmId: number, data: RevisionPublishRequest) {
  return request.post<unknown, AlgorithmRevision>(`/ad/algorithms/${algorithmId}/revisions`, data, SILENT)
}

/** 瀑布流相似推薦場景綁定（未配置時 configured=false） */
export function fetchWaterfallRecommendation(waterfallId: number) {
  return request.get<unknown, WaterfallRecommendation>(`/ad/waterfall/${waterfallId}/recommendation`, SILENT)
}

/** 更新瀑布流相似推薦場景綁定與允許投流集合 */
export function updateWaterfallRecommendation(waterfallId: number, data: WaterfallRecommendationRequest) {
  return request.put<unknown, WaterfallRecommendation>(`/ad/waterfall/${waterfallId}/recommendation`, data, SILENT)
}

/** 查詢引用該算法的瀑布流配置列表 */
export function fetchAlgorithmWaterfallReferences(algoId: number) {
  return request.get<unknown, WaterfallReference[]>(`/ad/algorithms/${algoId}/waterfall-references`, SILENT)
}

/* ==================== 銷售定價（無敵星星計價） ==================== */

/** 商圈日單價條目 */
export interface AdRegionPrice {
  id?: number
  /** 商圈: 1=黑沙環區 ... 11=黑沙灘區 */
  region: number
  /** 該商圈日單價（MOP） */
  dailyPrice: number
  /** 每天銷售個數（庫存），缺省 1 = 獨家占 */
  dailySalesLimit?: number
}

/** 計價配置（與後端 AdPricingStarVO 對齊） */
export interface AdPricingStar {
  id?: number
  /** 定價編號（按編號生成規則 config_pricing_star 生成，如 DJWD20260812000） */
  pricingNo?: string
  algoId: number
  algoName?: string
  /** 廣告名稱（運營自擬，供購買頁選方案；純展示，不參與金額與唯一性判定） */
  adName?: string
  /** 活動示例圖 object_key */
  exampleImg?: string | null
  brand?: AdBrand | string
  channel?: number
  /** 推廣對象快照: 1=門店 2=商品（後端保存時從星星算法協議推导） */
  targetType?: number
  /** 預售天數（今天起 N 天可售） */
  presaleDays: number
  /** 退款開關: 1=允許退款 2=不允許 */
  refundEnabled?: number
  /** 退款範圍:1=僅推廣前可退 2=推廣前與推廣中均可退;缺省=舊語義(全程逐日梯度) */
  refundScope?: 1 | 2 | null
  /** 推廣中退款剩餘量門檻(天/時段/曝光);缺省=1 */
  minRemainUnits?: number | null
  /** 推廣中未消耗付費本金扣費比例 0-100;缺省=0 */
  inProgressFeePercent?: number | null
  /** 區域限制:1=澳門與氹仔跨區不可見不可購 2=不限制;缺省=不限制 */
  areaRestrictionEnabled?: 1 | 2 | null
  /** 多時段梯度折扣 JSON 字符串，如 [{"minSlots":3,"discount":95}] */
  discountTiers?: string
  /** 取消扣費梯度 JSON 字符串，如 [{"remainDays":0,"ratio":100}] */
  cancelFeeTiers?: string
  /** 屏蔽商家開關: 1=啟用 2=關閉 */
  blockMerchant?: number
  /** 屏蔽商家列表 JSON 字符串 */
  blockList?: string
  /** 可售時段 JSON 數組字符串（空或含 fullDay 表示全部時段） */
  sellTimeSlots?: string
  /** 時段折扣配置 JSON 數組字符串（分商圈，百分比記法） */
  slotDiscounts?: string
  /** 服務狀態: 1=啟用 2=停用 */
  status?: number
  /**
   * 关联算法不可售原因码（后端返回码、前端翻译；缺省即可售）。
   * 定价开关与算法可售前提是两个维度，列表靠它解释「状态是启用、购买页选不到」。
   */
  saleBlockReason?: string
  remark?: string
  updatedBy?: string
  createdAt?: string
  updatedAt?: string
  /** 分商圈日單價 */
  regionPrices?: AdRegionPrice[]
}

/** 計價配置新增/編輯請求 */
export interface AdPricingStarRequest {
  algoId: number
  /** 廣告名稱（運營自擬，供購買頁選方案） */
  adName?: string
  /** 活動示例圖 object_key */
  exampleImg?: string | null
  brand?: string
  channel?: number
  presaleDays: number
  refundEnabled?: number
  /** 退款範圍:1=僅推廣前可退 2=推廣前與推廣中均可退;缺省=舊語義(全程逐日梯度) */
  refundScope?: 1 | 2 | null
  /** 推廣中退款剩餘量門檻(天/時段/曝光);缺省=1 */
  minRemainUnits?: number | null
  /** 推廣中未消耗付費本金扣費比例 0-100;缺省=0 */
  inProgressFeePercent?: number | null
  /** 區域限制:1=澳門與氹仔跨區不可見不可購 2=不限制;缺省=不限制 */
  areaRestrictionEnabled?: 1 | 2 | null
  /** 多時段梯度折扣: [{"minSlots":3,"discount":95},{"minSlots":5,"discount":90}] */
  discountTiers?: Record<string, unknown>[]
  /** 取消扣費梯度: [{"remainDays":0,"ratio":100},{"remainDays":3,"ratio":80}] */
  cancelFeeTiers?: Record<string, unknown>[]
  blockMerchant?: number
  blockList?: Record<string, unknown>[]
  /** 可售時段: ["breakfast","lunch"] 等; 空或含 fullDay 表示全部時段 */
  sellTimeSlots?: string[]
  /** 分商圈時段折扣配置（整體替換，百分比記法: 80=8折） */
  slotDiscounts?: AdRegionSlotDiscount[]
  status?: number
  remark?: string
  /** 分商圈日單價配置（整體替換） */
  regionPrices?: AdRegionPrice[]
}

/** 商圈時段折扣（百分比記法: 80 = 8折） */
export interface AdRegionSlotDiscount {
  region: number
  /** 全時段折扣（購買當天全部 5 個時段時適用） */
  fullDay?: number
  breakfast?: number
  lunch?: number
  afternoon?: number
  dinner?: number
  supper?: number
  /** 限時打折開關（僅持久化展示用） */
  limitedTime?: boolean
  startDate?: string
  endDate?: string
}

/** 計價配置查詢參數 */
export interface AdPricingStarQuery {
  page?: number
  size?: number
  algoId?: number
  brand?: string
  status?: number
  /** 展示頻道（RecommendChannel）：4=團購到店；分欄查看時避免混入其他頻道 */
  channel?: number
  /** 推廣對象快照：1=門店（含改造前 NULL 存量）2=商品；不傳返回全部 */
  targetType?: number
}

/** 計價配置分頁查詢 */
export function fetchAdPricingList(params: AdPricingStarQuery) {
  return request.get<unknown, AdPageResult<AdPricingStar>>('/ad/pricing/star', { params: withSalesContext(params), ...SILENT })
}

/** 計價配置詳情 */
export function fetchAdPricingDetail(id: number) {
  return request.get<unknown, AdPricingStar>(`/ad/pricing/star/${id}`, SILENT)
}

/** 按算法查詢啟用中的計價配置 */
export function fetchAdPricingActive(algoId: number) {
  return request.get<unknown, AdPricingStar>('/ad/pricing/star/active', { params: { algoId }, ...SILENT })
}

/** 新增計價配置 */
export function createAdPricing(data: AdPricingStarRequest) {
  return request.post<unknown, AdPricingStar>('/ad/pricing/star', data, SILENT)
}

/** 編輯計價配置 */
export function updateAdPricing(id: number, data: AdPricingStarRequest) {
  return request.put<unknown, AdPricingStar>(`/ad/pricing/star/${id}`, data, SILENT)
}

/** 計價配置啟用/停用 */
export function updateAdPricingStatus(id: number, status: number) {
  return request.put<unknown, void>(`/ad/pricing/star/${id}/status`, { status }, SILENT)
}

/** 刪除計價配置 */
export function deleteAdPricing(id: number) {
  return request.delete<unknown, void>(`/ad/pricing/star/${id}`, SILENT)
}

/* ==================== 廣告投放（庫存 + 下單） ==================== */

/** 餐段時段: breakfast=早餐 lunch=午餐 afternoon=下午茶 dinner=晚餐 supper=宵夜 */
export type AdMealSlot = 'breakfast' | 'lunch' | 'afternoon' | 'dinner' | 'supper'

/** 可售格子（商圈 x 日期 x 餐段） */
export interface AdInventoryCell {
  /** 投放日期 YYYY-MM-DD */
  bizDate: string
  region: number
  mealSlot: AdMealSlot
  /** 格子單價（商圈日單價 / 5） */
  cellPrice: number
  /** 每天銷售個數（庫存），缺省 1 = 獨家占 */
  salesLimit?: number
  /** 剩余可售個數 */
  remaining?: number
  /** 格子狀態: available=可購買 soldOut=已售罄 unavailable=不可售 upcoming=待開售 */
  status: 'available' | 'soldOut' | 'unavailable' | 'upcoming'
}

/** 庫存查詢結果 */
export interface AdInventoryVO {
  algoId: number
  presaleDays: number
  /** 多時段梯度折扣 JSON 字符串（前端展示折扣規則） */
  discountTiers?: string
  /** 分商圈時段折扣配置 JSON 字符串（前端預覽折後價） */
  slotDiscounts?: string
  cells: AdInventoryCell[]
}

/** 查詢可購買格子（storeCode/groupCode 用於屏蔽商家攔截） */
export function fetchAdInventory(algoId: number, storeCode?: string, groupCode?: string, channel?: number, pricingId?: number) {
  return request.get<unknown, AdInventoryVO>('/ad/sales/star/inventory', { params: { algoId, storeCode, groupCode, channel, pricingId }, ...SILENT })
}

/** 下單請求（從推廣金賬戶扣款） */
export interface AdStarOrderRequest {
  algoId: number
  /** 定價ID（購買頁按廣告名稱選方案時傳；不傳則後端回落「算法+頻道取啟用中定價」） */
  pricingId?: number
  /** 購買集團ID（關聯推廣金賬戶） */
  groupCode: string
  storeCode?: string
  bdEmpId?: string
  /** 業務頻道：定價按「算法×頻道」配置，不傳则後端退回「取最新一條」的旧口径 */
  channel?: number
  /** 團購商品編碼：商品星星下單必填，門店訂單禁傳 */
  productId?: string
  /** 團購商品名稱快照（僅商品訂單；服务端一律按目录表覆盖，不信任前端） */
  productName?: string
  /** 多商品子行（仅商品星星）：一行 = 一个商品 + 它的格子；与顶层 productId 二选一，items 请求需同时携带扁平化 cells */
  items?: { productId: string; productName?: string; cells: { bizDate: string; region: number; mealSlot: string }[] }[]
  remark?: string
  /** 選購的格子列表（組合商圈在前端拆解後傳入；门店與商品維度均為實際餐段標識，存量商品訂單的 fullDay 僅後端兼容讀取） */
  cells: { bizDate: string; region: number; mealSlot: string }[]
}

/** 提交訂單並從推廣金賬戶扣款 */
export function placeAdStarOrder(data: AdStarOrderRequest) {
  return request.post<unknown, AdOrder>('/ad/sales/star/order', data, SILENT)
}

/** 加購鎖定格子 60 秒（其它商家看到已售罄，到期自動釋放） */
export function lockAdCells(data: AdStarOrderRequest) {
  return request.post<unknown, void>('/ad/sales/star/lock', data, SILENT)
}

/** 釋放加購鎖（移除購物車/取消時調用） */
export function unlockAdCells(data: AdStarOrderRequest) {
  return request.post<unknown, void>('/ad/sales/star/unlock', data, SILENT)
}

/* ==================== 訂單查詢 + 退款 ==================== */

/** 餐段時段 key → 展示時間段（與演示數據樣式對齊） */
export const MEAL_SLOT_TIME_LABEL: Record<string, string> = {
  breakfast: '07:00-10:00',
  lunch: '11:00-14:00',
  afternoon: '14:00-17:00',
  dinner: '17:00-21:00',
  supper: '21:00-02:00',
}

/** 按(商圈,日期)分组的购买时段 */
export interface DateSlotGroup {
  region: number
  date: string
  slots: string[]
}

/** 按标签分组的购买日期（金字招牌） */
export interface LabelDateGroup {
  label: string
  /** 場景: all_macau=全澳對比, all_macau_category=全澳品類對比, district=商圈對比, district_category=商圈品類對比, null/undefined=統計類 */
  scenario?: string | null
  dates: string[]
}

/** 廣告訂單（與後端 AdOrderVO 對齊） */
export interface AdOrder {
  id?: number
  orderNo: string
  /** 算法類型: 1=無敵星星 3=盤活復蘇 */
  algoType: number
  algoId: number
  algoName: string
  /** 算法ID（如 WD00001） */
  algoCode?: string
  /** 成交定價編號快照（廣告ID） */
  pricingNo?: string
  /** 成交定價的廣告名稱快照（改名不改歷史；存量訂單為空） */
  adName?: string
  brand?: string
  channel?: number
  groupCode: string
  groupName?: string
  storeCode?: string
  storeName?: string
  /** 推廣對象快照: 1=門店 2=商品 */
  targetType?: number
  /** 團購商品編碼快照（僅商品訂單） */
  productId?: string
  /** 團購商品名稱快照（僅商品訂單；多商品訂單為空，配合 productCount 展示） */
  productName?: string
  /** 商品子行數量（多商品訂單≥2；單商品/門店訂單為 null） */
  productCount?: number | null
  /**
   * 逐商品摘要（僅訂單列表的團購商品訂單下發）。
   * 多商品訂單主表商品列為空，沒有這個欄位列表就無法還原本單推了哪些商品。
   */
  productSummaries?: AdOrderProductSummary[] | null
  bdEmpId?: string
  /** 下单人类型: 1=商家 2=业务人员 */
  operatorType?: number
  operatorId?: string
  operatorName?: string
  /** 所属商圈（明细去重聚合） */
  regions?: number[]
  /** 门店地址（来自 biz_store.address，门店自身地址） */
  storeAddress?: string
  /** 购买时段（明细去重聚合, breakfast/lunch/afternoon/dinner/supper） */
  mealSlots?: string[]
  /** 按日期分组的购买时段（無敵星星：每个日期对应的时段列表） */
  dateSlots?: DateSlotGroup[]
  itemCount?: number
  originalAmount: number
  /** 投流廣告：購買方式（tier=預設檔位 custom=自定義數量） */
  trafficMode?: string | null
  /** 投流廣告：流量包名稱 */
  trafficPackageName?: string | null
  /** 投流廣告：購買曝光次數 */
  trafficImpressions?: number | null
  discountAmount: number
  actualAmount: number
  refundAmount: number
  /** 退款退回贈送天數（盤活復蘇/無敵星星：贈送或混合支付退款時退回的天數） */
  refundGiftDays?: number | null
  /** 贈送天數抵扣快照 */
  giftDays?: number | null
  /** 贈送抵扣金額快照 */
  giftAmount?: number | null
  /** 退款开关快照: 1=允许退款 2=不允许（下单时从计价配置快照） */
  refundEnabled?: number | null
  /** 訂單狀態: 1=待推廣 2=推廣中 3=已推廣 4=已退款 5=已取消 */
  status: number
  /** 购买日期列表（盤活復蘇按天售賣，明细日期去重排序） */
  purchaseDays?: string[]
  /** 购买皮肤列表（人氣商家明细 skin_name 去重排序） */
  skinNames?: string[]
  /** 皮膚等級列表（人氣商家：根據 skin_name 查定價配置 tier 去重排序） */
  skinTiers?: string[]
  /** 按标签分组的购买日期（金字招牌：每个标签对应的日期列表） */
  labelDates?: LabelDateGroup[]
  /** 後端 LocalDateTime 統一序列化為毫秒時間戳，保留字符串兼容 */
  orderTime?: string | number
  payTime?: string | number
  flowNo?: string
  remark?: string
  createdAt?: string
}

/** 訂單明細行（商圈 x 日期 x 餐段；盤活復蘇無 mealSlot；人氣商家有 skinName） */
export interface AdOrderItem {
  id?: number
  bizDate: string
  region: number
  /** 餐段時段；盤活復蘇按天售賣時為空 */
  mealSlot?: string | null
  /** 皮膚名稱（人氣商家明細） */
  skinName?: string | null
  originalPrice: number
  /** 折後實付分攤價 */
  salePrice: number
  refundPrice?: number | null
  /** 團購商品歸屬快照（多商品訂單按行；存量行空，後端詳情已回退主表） */
  productId?: string | null
  productName?: string | null
  /** 投放狀態: 1=待投放 2=已投放 3=已退款 */
  deliveryStatus: number
  /** 流量包名稱（投流廣告明細） */
  packageName?: string | null
  /** 購買曝光次數（投流廣告明細） */
  impressions?: number | null
  /** 已消耗曝光次數（投流廣告明細，APP 回寫） */
  consumedImpressions?: number | null
  /** 實際單價（投流廣告：實付 ÷ 曝光） */
  unitPrice?: number | null
  /** 投流時段：business=主營時段投流 allday=全天投流 */
  deliverySlot?: string | null
  /** 起投日（預約起投；為空表示購買即投） */
  trafficStartDate?: string | null
  /** 精确起投时刻，服务端按澳门时间转换为毫秒时间戳；旧订单为空。 */
  trafficStartAt?: number | null
}

/** 服务端按成交定价快照与真实明细计算的只读退款预估，不回查当前定价。 */
export interface AdRefundPreview {
  mode: 'scheduled' | 'traffic' | 'newStore'
  currencyCode?: string | null
  refundEnabled?: number | null
  rulesAvailable: boolean
  canSubmit: boolean
  reason?: string | null
  cancelFeeTiers?: string | null
  refundFeePercent?: number | null
  paidAmount: number
  baseAmount: number
  discountAdjustmentAmount: number
  feeAmount: number
  refundAmount: number
  /** 多档订单为空，必须展示逐日各档说明。 */
  feePercent?: number | null
  remainDays?: number | null
  lines: Array<{ bizDate: string; remainDays: number; feePercent: number; itemCount: number; baseAmount: number; refundAmount: number }>
  generatedAt?: string | number
}

/** 訂單詳情（含明細） */
export interface AdOrderDetail extends AdOrder {
  refundPreview?: AdRefundPreview
  /** 服务端按真实消费明细裁决的退款预估；不采用推广效果 Mock。 */
  trafficRefundPreview?: {
    purchased: number; consumed: number; remaining: number; unitPrice: number
    feePercent: number; grossRefund: number; feeAmount: number; refundAmount: number; allowRefund: boolean
  }
  items: AdOrderItem[]
  /** 推廣商品行（僅商品訂單）：按商品歸屬匯總格子數/金額與可核銷門店 */
  products?: AdOrderProductLine[]
}

/** 共享快照路径，服务端保存并对账，前端不得重新随机生成。 */
export interface AdPromotionPathRow {
  waterfallId: string; strategyCode: string; strategyName: string; impressions: number; clicks: number
}
export interface AdPromotionPathData {
  rows: AdPromotionPathRow[]; totalImpressions: number; totalClicks: number
  unattributedImpressions: number; unattributedClicks: number
}
export interface AdPromotionRecord {
  recordKey: string; date: string; regionCode?: number; region?: string; slot?: string
  productId?: string; productName?: string; labelName?: string; scenario?: string | null
  skinName?: string; packageName?: string; impressions: number; clicks: number; clickRate: number
  consumedAmount?: number; paths: AdPromotionPathData
}
export interface AdOrderPromotionReport {
  orderNo: string; algoType: number; adName?: string; pricingNo?: string; brand?: string
  channel?: number; storeName?: string; source: 'MOCK' | 'REAL' | 'EMPTY'; dataVersion: number
  generatedAt?: number
  summary: {
    totalImpressions: number; totalClicks: number; promotionDays: number; promotionSlots: number
    averageClickRate: number; purchasedImpressions?: number; consumedImpressions?: number; remainingImpressions?: number
  }
  records: AdPromotionRecord[]
}

/** 訂單詳情裡的推廣商品行 */
export interface AdOrderProductLine {
  productId: string
  /** 商品名稱成交快照（目錄改名不追改） */
  productName?: string | null
  /** 購買格子數 */
  cellCount: number
  /** 該商品實付分攤金額合計 */
  amount?: number | null
  /** 仍在投放的格子數（已退款行不計） */
  activeCount: number
  /** 仅此商品行的退款预估（包含移除商品后折扣跌档差额）。 */
  refundPreview?: AdRefundPreview
  /** 可售（核銷）門店全量，與購買頁同口徑；跨集團商品的門店分屬多個集團 */
  stores?: AdOrderStoreRef[]
}

/** 商品可核銷門店引用（對齊後端 GroupbuyProductVO.StoreRef） */
export interface AdOrderStoreRef {
  storeCode?: string | null
  storeName?: string | null
  groupCode?: string | null
  groupName?: string | null
}

/**
 * 訂單列表的逐商品摘要（對齊後端 AdOrderVO.ProductSummary）。
 * <p>不帶 cellCount/amount：列表只用於展示，部分退款的逐格重算裁決只認詳情。
 */
export interface AdOrderProductSummary {
  productId: string
  /** 商品名稱成交快照（目錄改名不追改） */
  productName?: string | null
  /**
   * 當前適用門店（商品-門店綁定表，非成交時範圍快照）。
   * <p>null=目錄已查不到該商品（適用範圍不可用）；[]=商品存在但未配綁定。兩者不能合一。
   */
  stores?: AdOrderStoreRef[] | null
}

/** 訂單列表「推廣商品」下拉候選（來源為可見訂單的商品快照，非當前目錄） */
export interface AdOrderProductOption {
  productId: string
  productName?: string | null
}

/** 訂單查詢參數 */
export interface AdOrderQuery {
  page?: number
  size?: number
  orderNo?: string
  algoType?: number
  groupCode?: string
  /** 門店：匹配訂單自身門店或商品適用門店（團購到店商品訂單不選門店） */
  storeCode?: string
  /** 推廣對象篩選: 1=門店 2=商品 */
  targetType?: number
  /** 商品編碼精確匹配（商品訂單：主表快照與明細行歸屬任一命中） */
  productId?: string
  /**
   * 業務頻道範圍（廣告投放入口 Tab 分流），逗號串如 "2,3"。
   * 含美食外賣(2) 時後端一併放行頻道為空的存量單。
   */
  channels?: string
  /** 品牌快照；商家 APP 必傳，後端仍會按數據範圍兜底校驗 */
  brand?: string
  /** 推廣階段：active=待推廣+推廣中，history=已完成+已退款/存量取消 */
  promotionPhase?: 'active' | 'history'
  status?: number
  /** 下單時間起 YYYY-MM-DD */
  startDate?: string
  /** 下單時間止 YYYY-MM-DD */
  endDate?: string
}

/** 訂單分頁查詢 */
export function fetchAdOrders(params: AdOrderQuery) {
  return request.get<unknown, AdPageResult<AdOrder>>('/ad/orders', { params, ...SILENT })
}

/** 推廣記錄摘要 */
export interface AdOrderSummary {
  active: number
  history: number
  pending: number
  promoting: number
  completed: number
  refunded: number
}

/** 推廣記錄摘要查詢 */
export function fetchAdOrderSummary(params: {
  groupCode?: string | null
  storeCode?: string | null
  brand?: string | null
  algoType?: number
  channels?: string
  startDate?: string
  endDate?: string
}) {
  return request.get<unknown, AdOrderSummary>('/ad/orders/summary', { params, ...SILENT })
}

/** 商品候選查詢參數（只供訂單列表的「推廣商品」下拉） */
export interface AdOrderProductOptionQuery {
  /** 商品編號/名稱模糊匹配（都支持：歷史單可能只记得其中一个） */
  keyword?: string
  page?: number
  /** 預設 30，後端上限 50 */
  size?: number
  algoType?: number
  groupCode?: string
  storeCode?: string
  /** 業務頻道範圍，與列表同一入口分流（逗號串如 "4"） */
  channels?: string
}

/**
 * 訂單列表「推廣商品」候選：取可見訂單的商品快照，不是团购目录。
 * <p>不能用目录接口充：目录里已下架/已删除的商品仍大量存在于历史订单，按目录候选
 * 会让用户根本选不到要找的那个商品。
 */
export function fetchAdOrderProductOptions(params: AdOrderProductOptionQuery) {
  return request.get<unknown, AdPageResult<AdOrderProductOption>>('/ad/orders/product-options', {
    params,
    ...SILENT,
  })
}

/** 訂單詳情（含明細） */
export function fetchAdOrderDetail(orderNo: string) {
  return request.get<unknown, AdOrderDetail>(`/ad/orders/${orderNo}`, SILENT)
}

/** 两端唯一推广效果数据源，身份与效果均由服务端校验。 */
export async function fetchAdOrderPromotionData(orderNo: string): Promise<AdOrderPromotionReport> {
  const report = await request.get<unknown, AdOrderPromotionReport>(`/ad/orders/${encodeURIComponent(orderNo)}/promotion-data`, SILENT)
  const count = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
  const rate = (value: number) => Number.isFinite(value) && value >= 0 && value <= 100
  if (!report || report.orderNo !== orderNo || !['MOCK', 'REAL', 'EMPTY'].includes(report.source)
    || !Number.isInteger(report.algoType) || !count(report.dataVersion)
    || (report.source !== 'EMPTY' && report.dataVersion === 0) || !report.summary || !Array.isArray(report.records)
    || !count(report.summary.totalImpressions) || !count(report.summary.totalClicks)
    || report.summary.totalClicks > report.summary.totalImpressions
    || !count(report.summary.promotionDays) || !count(report.summary.promotionSlots)
    || !rate(report.summary.averageClickRate)
    || report.records.some(r => !r || typeof r.recordKey !== 'string' || !r.recordKey || typeof r.date !== 'string'
      || !count(r.impressions) || !count(r.clicks) || r.clicks > r.impressions || !rate(r.clickRate)
      || (r.consumedAmount != null && (!Number.isFinite(r.consumedAmount) || r.consumedAmount < 0))
      || !r.paths || !Array.isArray(r.paths.rows)
      || !count(r.paths.totalImpressions) || !count(r.paths.totalClicks)
      || r.paths.totalImpressions !== r.impressions || r.paths.totalClicks !== r.clicks
      || !count(r.paths.unattributedImpressions) || !count(r.paths.unattributedClicks)
      || r.paths.unattributedClicks > r.paths.unattributedImpressions
      || r.paths.rows.some(p => !p || typeof p.waterfallId !== 'string' || !p.waterfallId
        || typeof p.strategyCode !== 'string' || typeof p.strategyName !== 'string'
        || !count(p.impressions) || !count(p.clicks) || p.clicks > p.impressions)
      || new Set(r.paths.rows.map(p => p.waterfallId)).size !== r.paths.rows.length
      || r.paths.rows.reduce((sum, p) => sum + p.impressions, r.paths.unattributedImpressions) !== r.impressions
      || r.paths.rows.reduce((sum, p) => sum + p.clicks, r.paths.unattributedClicks) !== r.clicks)
    || new Set(report.records.map(r => r.recordKey)).size !== report.records.length
    || report.records.reduce((sum, r) => sum + r.impressions, 0) !== report.summary.totalImpressions
    || report.records.reduce((sum, r) => sum + r.clicks, 0) !== report.summary.totalClicks) {
    throw new Error('推廣數據格式不完整')
  }
  if (report.algoType === AlgorithmType.TRAFFIC_AD) {
    const { purchasedImpressions, consumedImpressions, remainingImpressions } = report.summary
    if (!count(purchasedImpressions) || !count(consumedImpressions) || !count(remainingImpressions)
      || consumedImpressions > purchasedImpressions || consumedImpressions !== report.summary.totalImpressions
      || remainingImpressions !== purchasedImpressions - consumedImpressions) throw new Error('推廣曝光數據不一致')
  }
  return report
}

/** 退款（按取消扣费梯度計算後回補推廣金賬戶） */
export function refundAdOrder(orderNo: string) {
  return request.post<unknown, AdOrderDetail>(`/ad/orders/${orderNo}/refund`, null, SILENT)
}

/** 按商品行部分退款（多商品訂單）：後端按剩餘格子重算裁決，跌檔差額由退款方承擔 */
export function refundAdOrderProduct(orderNo: string, productId: string) {
  return request.post<unknown, AdOrderDetail>(`/ad/orders/${orderNo}/refund-product`, null, {
    ...SILENT,
    params: { productId },
  })
}

/** 取消訂單（狀態變為已取消，釋放格子並回補推廣金） */
export function cancelAdOrder(orderNo: string) {
  return request.post<unknown, AdOrderDetail>(`/ad/orders/${orderNo}/cancel`, null, SILENT)
}

/* ==================== 銷售定價（盤活復蘇計價） ==================== */

/** 盤活復蘇計價配置（與後端 AdPricingReviveVO 對齊） */
export interface AdPricingRevive {
  id?: number
  /** 定價編號（按編號生成規則 config_pricing_revive 生成，如 DJPH20260812000） */
  pricingNo?: string
  algoId: number
  algoName?: string
  /** 廣告名稱（運營自擬，供購買頁選方案；純展示，不參與金額與唯一性判定） */
  adName?: string
  /** 活動示例圖 object_key */
  exampleImg?: string | null
  brand?: AdBrand | string
  channel?: number
  /** 預售天數（今天起 N 天可售），默認 180 */
  presaleDays: number
  /** 退款開關: 1=允許退款 2=不允許 */
  refundEnabled?: number
  /** 退款範圍:1=僅推廣前可退 2=推廣前與推廣中均可退;缺省=舊語義(全程逐日梯度) */
  refundScope?: 1 | 2 | null
  /** 推廣中退款剩餘量門檻(天/時段/曝光);缺省=1 */
  minRemainUnits?: number | null
  /** 推廣中未消耗付費本金扣費比例 0-100;缺省=0 */
  inProgressFeePercent?: number | null
  /** 多天梯度折扣 JSON 字符串，如 [{"minDays":3,"discount":95}] */
  discountTiers?: string
  /** 取消扣費梯度 JSON 字符串 */
  cancelFeeTiers?: string
  /** 屏蔽商家開關: 1=啟用 2=關閉 */
  blockMerchant?: number
  /** 屏蔽商家列表 JSON 字符串 */
  blockList?: string
  /** 服務狀態: 1=啟用 2=停用 */
  status?: number
  /** 关联算法不可售原因码（后端返回码、前端翻译；缺省即可售） */
  saleBlockReason?: string
  remark?: string
  updatedBy?: string
  createdAt?: string
  updatedAt?: string
  /** 分商圈計價（含每日銷售個數=庫存） */
  regionPrices?: AdRegionPrice[]
  /** 分商圈日折扣 JSON 字符串（仅 fullDay/limitedTime/startDate/endDate），新需求 2026-12-26 */
  slotDiscounts?: string
}

/** 盤活復蘇計價配置新增/編輯請求 */
export interface AdPricingReviveRequest {
  algoId: number
  /** 廣告名稱（運營自擬，供購買頁選方案） */
  adName?: string
  /** 活動示例圖 object_key */
  exampleImg?: string | null
  brand?: string
  channel?: number
  presaleDays: number
  refundEnabled?: number
  /** 退款範圍:1=僅推廣前可退 2=推廣前與推廣中均可退;缺省=舊語義(全程逐日梯度) */
  refundScope?: 1 | 2 | null
  /** 推廣中退款剩餘量門檻(天/時段/曝光);缺省=1 */
  minRemainUnits?: number | null
  /** 推廣中未消耗付費本金扣費比例 0-100;缺省=0 */
  inProgressFeePercent?: number | null
  /** 多天梯度折扣: [{"minDays":3,"discount":95}] */
  discountTiers?: Record<string, unknown>[]
  /** 取消扣費梯度: [{"remainDays":0,"ratio":100}] */
  cancelFeeTiers?: Record<string, unknown>[]
  blockMerchant?: number
  blockList?: Record<string, unknown>[]
  status?: number
  remark?: string
  /** 分商圈計價配置（整體替換） */
  regionPrices?: AdRegionPrice[]
  /** 分商圈日折扣配置（仅使用 fullDay/limitedTime/startDate/endDate 字段，餐段字段不写），新需求 2026-12-26 */
  slotDiscounts?: AdRegionSlotDiscount[]
}

/** 盤活復蘇計價配置查詢參數 */
export interface AdPricingReviveQuery {
  page?: number
  size?: number
  algoId?: number
  brand?: string
  status?: number
}

/** 盤活復蘇計價配置分頁查詢 */
export function fetchAdRevivePricingList(params: AdPricingReviveQuery) {
  return request.get<unknown, AdPageResult<AdPricingRevive>>('/ad/pricing/revive', { params: withSalesContext(params), ...SILENT })
}

/** 盤活復蘇計價配置詳情 */
export function fetchAdRevivePricingDetail(id: number) {
  return request.get<unknown, AdPricingRevive>(`/ad/pricing/revive/${id}`, SILENT)
}

/** 按算法查詢啟用中的盤活復蘇計價配置 */
export function fetchAdRevivePricingActive(algoId: number) {
  return request.get<unknown, AdPricingRevive>('/ad/pricing/revive/active', { params: { algoId }, ...SILENT })
}

/** 新增盤活復蘇計價配置 */
export function createAdRevivePricing(data: AdPricingReviveRequest) {
  return request.post<unknown, AdPricingRevive>('/ad/pricing/revive', data, SILENT)
}

/** 編輯盤活復蘇計價配置 */
export function updateAdRevivePricing(id: number, data: AdPricingReviveRequest) {
  return request.put<unknown, AdPricingRevive>(`/ad/pricing/revive/${id}`, data, SILENT)
}

/** 盤活復蘇計價配置啟用/停用 */
export function updateAdRevivePricingStatus(id: number, status: number) {
  return request.put<unknown, void>(`/ad/pricing/revive/${id}/status`, { status }, SILENT)
}

/** 刪除盤活復蘇計價配置 */
export function deleteAdRevivePricing(id: number) {
  return request.delete<unknown, void>(`/ad/pricing/revive/${id}`, SILENT)
}

/* ==================== 廣告投放（盤活復蘇: 庫存 + 下單） ==================== */

/** 盤活復蘇可售格子（商圈 x 日期） */
export interface AdReviveInventoryCell {
  /** 投放日期 YYYY-MM-DD */
  bizDate: string
  region: number
  /** 日單價（商圈日單價） */
  dailyPrice: number
  /** 每天銷售個數（庫存） */
  salesLimit: number
  /** 剩余可售個數 */
  remaining: number
  /** 格子狀態: available=可購買 soldOut=已售罄 */
  status: 'available' | 'soldOut'
}

/** 盤活復蘇庫存查詢結果 */
export interface AdReviveInventoryVO {
  algoId: number
  presaleDays: number
  /** 多天梯度折扣 JSON 字符串（前端展示折扣規則） */
  discountTiers?: string
  /** 退款開關: 1=允許退款 2=不允許 */
  refundEnabled?: number
  cells: AdReviveInventoryCell[]
}

/** 查詢盤活復蘇可購買格子 */
export function fetchAdReviveInventory(algoId: number, storeCode?: string, groupCode?: string, channel?: number, pricingId?: number) {
  return request.get<unknown, AdReviveInventoryVO>('/ad/sales/revive/inventory', { params: { algoId, storeCode, groupCode, channel, pricingId }, ...SILENT })
}

/** 盤活復蘇下單請求（從推廣金賬戶扣款，支持贈送天數抵扣） */
export interface AdReviveOrderRequest {
  algoId: number
  /** 定價ID（購買頁按廣告名稱選方案時傳；不傳則後端回落「算法+頻道取啟用中定價」） */
  pricingId?: number
  groupCode: string
  storeCode?: string
  bdEmpId?: string
  /** 業務頻道：定價按「算法×頻道」配置，不傳则後端退回「取最新一條」的旧口径 */
  channel?: number
  remark?: string
  /** 贈送天數抵扣（來自贈送管理發放的余額） */
  giftDays?: number
  /** 選購的格子列表（商圈 x 日期） */
  cells: { bizDate: string; region: number }[]
}

/** 提交盤活復蘇訂單並從推廣金賬戶扣款 */
export function placeAdReviveOrder(data: AdReviveOrderRequest) {
  return request.post<unknown, AdOrder>('/ad/sales/revive/order', data, SILENT)
}

/** 盤活復蘇加購鎖定格子 60 秒 */
export function lockAdReviveCells(data: AdReviveOrderRequest) {
  return request.post<unknown, void>('/ad/sales/revive/lock', data, SILENT)
}

/** 釋放盤活復蘇加購鎖 */
export function unlockAdReviveCells(data: AdReviveOrderRequest) {
  return request.post<unknown, void>('/ad/sales/revive/unlock', data, SILENT)
}


/* ==================== 廣告投放（新店廣告: 贈送天數查詢 + 下單） ==================== */

/** 新店廣告庫存（贈送天數余額）查詢結果 */
export interface AdNewStoreInventoryVO {
  algoId: number
  algoName: string
  brand: string
  storeCode: string
  storeName: string
  totalGiftDays: number
  usedGiftDays: number
  remainingGiftDays: number
  expireDate: string
}

/** 新店廣告下單請求（贈送天數全額抵扣，實付 $0） */
export interface AdNewStoreOrderRequest {
  algoId: number
  groupCode: string
  storeCode: string
  bdEmpId?: string
  remark?: string
  giftDays: number
  cells: { bizDate: string }[]
}

/** 查詢新店廣告贈送天數余額 */
export function fetchAdNewStoreInventory(algoId: number, storeCode: string) {
  return request.get<unknown, AdNewStoreInventoryVO>("/ad/sales/newstore/inventory", { params: { algoId, storeCode }, ...SILENT })
}

/** 提交新店廣告訂單（贈送天數全額抵扣） */
export function placeAdNewStoreOrder(data: AdNewStoreOrderRequest) {
  return request.post<unknown, AdOrder>("/ad/sales/newstore/order", data, SILENT)
}

/* ==================== 銷售定價（人氣商家計價） ==================== */

export type HotDiscountMode = 'shared' | 'independent'
export type HotDisplayMode = 'small' | 'large'

/** 折扣接口统一使用百分比：80 表示8折。 */
export interface AdDiscountTier { minDays: number; discount: number }
export interface HotDiscountFields {
  discountEnabled?: boolean | null
  discountMode?: HotDiscountMode | null
  smallDiscountTiers?: string | null
  largeDiscountTiers?: string | null
}

/** 人氣商家皮膚計價條目（與後端 SkinPriceItem 對齊） */
export interface AdHotSkinPrice {
  id?: number
  templateKey?: string | null
  displayMode?: HotDisplayMode | null
  /** 皮膚名稱 */
  skinName: string
  /** 皮膚日單價（MOP） */
  price: number
  /** 邊框方式: none=無邊框 color=選擇邊框顏色 image=上傳邊框圖 */
  borderType?: string
  /** 邊框顏色(HEX, borderType=color 時生效) */
  borderColor?: string
  /** 漸變方式: none=無漸變 color=選擇漸變色 */
  gradientType?: string
  /** 漸變顏色(HEX, gradientType=color 時生效) */
  gradientColor?: string
  /** 菜品展示佈局: grid=大圖拼列 carousel=階梯輪播（單選） */
  dishLayout?: string
  /** 皮膚段位: classic=經典 premium=精選 flagship=旗艦 ultimate=至尊 */
  tier?: string
}

/** 人氣商家計價配置（與後端 AdPricingHotVO 對齊） */
export interface AdPricingHot extends HotDiscountFields {
  id?: number
  /** 定價編號（按編號生成規則 config_pricing_hot 生成，如 DJRQ20260812000） */
  pricingNo?: string
  algoId: number
  algoName?: string
  /** 廣告名稱（運營自擬，供購買頁選方案；人氣商家的唯一名稱口徑，必填） */
  adName?: string
  /** 活動示例圖 object_key */
  exampleImg?: string | null
  brand?: AdBrand | string
  channel?: number
  /** 預售天數（今天起 N 天可售），默認 30 */
  presaleDays: number
  /** 贈送天數每日現金價值（MOP），用於人氣商家贈送天數抵扣計算 */
  giftCashValue?: number
  /** 退款開關: 1=允許退款 2=不允許 */
  refundEnabled?: number
  /** 退款範圍:1=僅推廣前可退 2=推廣前與推廣中均可退;缺省=舊語義(全程逐日梯度) */
  refundScope?: 1 | 2 | null
  /** 推廣中退款剩餘量門檻(天/時段/曝光);缺省=1 */
  minRemainUnits?: number | null
  /** 推廣中未消耗付費本金扣費比例 0-100;缺省=0 */
  inProgressFeePercent?: number | null
  /** 多格梯度折扣 JSON 字符串，如 [{"minDays":3,"discount":95}] */
  discountTiers?: string
  /** 取消扣費梯度 JSON 字符串 */
  cancelFeeTiers?: string
  /** 屏蔽商家開關: 1=啟用 2=關閉 */
  blockMerchant?: number
  /** 屏蔽商家列表 JSON 字符串 */
  blockList?: string
  /** 服務狀態: 1=啟用 2=停用 */
  status?: number
  remark?: string
  updatedBy?: string
  createdAt?: string
  updatedAt?: string
  /** 皮膚計價明細 */
  skins?: AdHotSkinPrice[]
}

/** 人氣商家計價配置新增/編輯請求 */
export interface AdPricingHotRequest {
  algoId?: number
  algoName?: string
  /** 廣告名稱（運營自擬；人氣商家的唯一名稱口徑，必填） */
  adName?: string
  /** 活動示例圖 object_key */
  exampleImg?: string | null
  brand?: string
  channel?: number
  presaleDays: number
  /** 贈送天數每日現金價值（MOP） */
  giftCashValue?: number
  refundEnabled?: number
  /** 退款範圍:1=僅推廣前可退 2=推廣前與推廣中均可退;缺省=舊語義(全程逐日梯度) */
  refundScope?: 1 | 2 | null
  /** 推廣中退款剩餘量門檻(天/時段/曝光);缺省=1 */
  minRemainUnits?: number | null
  /** 推廣中未消耗付費本金扣費比例 0-100;缺省=0 */
  inProgressFeePercent?: number | null
  /** 多格梯度折扣: [{"minDays":3,"discount":95}] */
  discountTiers?: AdDiscountTier[]
  discountEnabled?: boolean
  discountMode?: HotDiscountMode
  smallDiscountTiers?: AdDiscountTier[] | null
  largeDiscountTiers?: AdDiscountTier[] | null
  /** 取消扣費梯度: [{"remainDays":0,"ratio":100}] */
  cancelFeeTiers?: Record<string, unknown>[]
  blockMerchant?: number
  blockList?: Record<string, unknown>[]
  status?: number
  remark?: string
  /** 皮膚計價配置（整體替換） */
  skins: AdHotSkinPrice[]
}

/** 人氣商家計價配置查詢參數 */
export interface AdPricingHotQuery {
  page?: number
  size?: number
  algoId?: number
  brand?: string
  status?: number
  /** 業務頻道（RecommendChannel 編碼）：團購到店與外賣到店同表按頻道隔離，不傳則返回全部頻道 */
  channel?: number
}

/** 人氣商家計價配置分頁查詢 */
export function fetchAdHotPricingList(params: AdPricingHotQuery) {
  return request.get<unknown, AdPageResult<AdPricingHot>>('/ad/pricing/hot', { params: withSalesContext(params), ...SILENT })
}

/** 人氣商家計價配置詳情 */
export function fetchAdHotPricingDetail(id: number) {
  return request.get<unknown, AdPricingHot>(`/ad/pricing/hot/${id}`, SILENT)
}

/** 按算法查詢啟用中的人氣商家計價配置 */
export function fetchAdHotPricingActive(algoId: number) {
  return request.get<unknown, AdPricingHot>('/ad/pricing/hot/active', { params: { algoId }, ...SILENT })
}

/** 新增人氣商家計價配置 */
export function createAdHotPricing(data: AdPricingHotRequest) {
  return request.post<unknown, AdPricingHot>('/ad/pricing/hot', data, SILENT)
}

/** 編輯人氣商家計價配置 */
export function updateAdHotPricing(id: number, data: AdPricingHotRequest) {
  return request.put<unknown, AdPricingHot>(`/ad/pricing/hot/${id}`, data, SILENT)
}

/** 人氣商家計價配置啟用/停用 */
export function updateAdHotPricingStatus(id: number, status: number) {
  return request.put<unknown, void>(`/ad/pricing/hot/${id}/status`, { status }, SILENT)
}

/** 刪除人氣商家計價配置 */
export function deleteAdHotPricing(id: number) {
  return request.delete<unknown, void>(`/ad/pricing/hot/${id}`, SILENT)
}

/* ==================== 廣告投放（人氣商家: 庫存 + 下單） ==================== */

/** 人氣商家可售格子（皮膚 x 日期） */
export interface AdHotInventoryCell {
  templateKey?: string | null
  displayMode?: HotDisplayMode | null
  /** 投放日期 YYYY-MM-DD */
  bizDate: string
  /** 皮膚名稱 */
  skinName: string
  /** 皮膚日單價 */
  price: number
  /** 邊框方式: none=無邊框 color=選擇邊框顏色 image=上傳邊框圖 */
  borderType?: string
  /** 邊框顏色(HEX, borderType= color 時生效) */
  borderColor?: string
  /** 漸變方式: none=無漸變 color=選擇漸變色 */
  gradientType?: string
  /** 漸變顏色(HEX, gradientType=color 時生效) */
  gradientColor?: string
  /** 皮膚段位: classic=經典 premium=精選 flagship=旗艦 ultimate=至尊 */
  tier?: string
  /** 菜品展示佈局: grid=大圖拼列 carousel=階梯輪播 */
  dishLayout?: string
  /** 格子狀態: available=可購買 purchased=本商家已購買 */
  status: 'available' | 'purchased'
}

/** 人氣商家庫存查詢結果 */
export interface AdHotInventoryVO extends HotDiscountFields {
  algoId: number
  presaleDays: number
  /** 贈送天數每日現金價值（MOP），從定價配置穿透 */
  giftCashValue?: number
  /** 多格梯度折扣 JSON 字符串 */
  discountTiers?: string
  /** 退款開關: 1=允許退款 2=不允許 */
  refundEnabled?: number
  /** 皮膚銷量統計: 皮膚名稱 → 售出的訂單數 */
  skinSoldCounts?: Record<string, number>
  cells: AdHotInventoryCell[]
}

/**
 * 查詢人氣商家可購買格子（皮膚 x 日期）。
 * @param algoId 传的是**定價配置ID**（biz_ad_pricing_hot.id），后端参数名仍沿用 algoId（历史契约，与投流广告同口径）
 */
export function fetchAdHotInventory(algoId: number, storeCode?: string, groupCode?: string) {
  return request.get<unknown, AdHotInventoryVO>('/ad/sales/hot/inventory', { params: { algoId, storeCode, groupCode }, ...SILENT })
}

/** 人氣商家下單請求（從推廣金賬戶扣款） */
export interface AdHotOrderRequest {
  expectedAmount?: number
  /** **定價配置ID**（biz_ad_pricing_hot.id），下单后写入订单 algo_id */
  algoId: number
  groupCode: string
  storeCode?: string
  bdEmpId?: string
  remark?: string
  /** 贈送天數抵扣（來自贈送管理發放的余額） */
  giftDays?: number
  /** 選購的格子列表（皮膚 x 日期） */
  cells: { bizDate: string; skinName: string }[]
}

export interface AdHotQuote {
  pricingId: number
  skinName: string
  displayMode?: HotDisplayMode | null
  days: number
  discountSource: 'none' | 'shared' | HotDisplayMode
  matchedMinDays: number | null
  discountPercent: number
  unitPrice: number
  originalAmount: number
  discountedAmount: number
  giftDays: number
  giftAmount: number
  actualAmount: number
}

/** 只读试算，取消过期请求不影响订单与余额。 */
export function fetchAdHotQuote(data: AdHotOrderRequest, signal?: AbortSignal) {
  return request.post<unknown, AdHotQuote>('/ad/sales/hot/quote', data, { ...SILENT, signal })
}

/** 提交人氣商家訂單並從推廣金賬戶扣款 */
export function placeAdHotOrder(data: AdHotOrderRequest) {
  return request.post<unknown, AdOrder>('/ad/sales/hot/order', data, SILENT)
}

/**
 * v2 人氣商家交易請求：報價斷言與冪等鍵由服務端二次校驗，前端不得據此代替扣款校驗。
 * 人氣商家的 algoId 即定價配置ID，故 pricingId 必須與其一致（服務端 PRICING_ID_MISMATCH 攔截）。
 */
export interface AdHotTradeRequest extends Omit<AdHotOrderRequest, 'expectedAmount'> {
  brand?: string
  territoryCode?: string
  expectedCurrencyCode?: string
  expectedContextVersion?: string
  clientRequestId?: string
  quotedPricingFingerprint?: string
  expectedAmount?: string
}

/** 人氣商家 - v2 只讀報價（服務端生成指紋與權威金額） */
export function quoteAdHotOrder(data: AdHotTradeRequest, signal?: AbortSignal) {
  return request.post<unknown, AdBillingQuote>('/ad/sales/hot/quote', data, {
    headers: { [SILENT_HEADER]: '1', 'X-Billing-Contract': '2' },
    signal,
  })
}

/** 人氣商家 - v2 冪等下單（必須帶報價指紋、確認金額與 clientRequestId） */
export function placeAdHotOrderV2(data: AdHotTradeRequest) {
  return request.post<unknown, AdOrder>('/ad/sales/hot/order', data, {
    headers: { [SILENT_HEADER]: '1', 'X-Billing-Contract': '2' },
  })
}

/* ==================== 瀑布流策略 ==================== */

/**
 * 瀑布流策略（與後端 AdWaterfallVO 對齊）
 * id 即配置ID，APP 按該 ID 引用本條配置渲染瀑布流：
 * 已配置坑位讀取對應算法數據，未配置坑位統一讀取自然流量兜底算法數據
 */
export interface WaterfallStrategy {
  id?: number
  /** 策略编号（按编号生成规则 config_waterfall 生成，如 PB20260812000） */
  strategyCode?: string
  strategyName: string
  brand?: AdBrand | string
  /** 自然流量兜底算法编码（未配置坑位讀取該算法數據） */
  naturalAlgoId?: string | null
  naturalAlgoName?: string
  /** 業務線: 1=外賣到家 2=團購到店（後端列默認 1，語義對齊 starAlgorithm.AdBusinessType） */
  businessType?: number
  /** 展示維度: 1=門店 2=商品（僅團購到店可為 2） */
  contentType?: number
  /** 展示類目來源: algorithm/category/custom */
  displayCategoryMode?: string | null
  /** 展示佈局: 1=單列 2=雙列 */
  layoutColumns?: number
  /** 業務頻道: food/supermarket（外賣）；groupBuy（團購） */
  bizChannel?: string | null
  /** 類目候選排序: score/sales/distance/random */
  sortMode?: string | null
  /** 類目兜底ID列表（後端 JSON 列解析） */
  fallbackCategoryIds?: string[] | null
  /** 固定展示內容坑位（custom 模式，後端 JSON 列解析） */
  fixedSlots?: WaterfallFixedSlotItem[] | null
  /** 過濾用戶不喜歡: 1=開啟 2=關閉 */
  filterDislike?: number
  /** 服務狀態: 1=啟用 2=停用 */
  status?: number
  remark?: string
  updatedBy?: string
  createdAt?: string
  updatedAt?: string
  /** 坑位明細（按坑位序號升序） */
  slots?: WaterfallSlotItem[]
}

/** 坑位明細條目（一個坑位只能展示一種算法） */
export interface WaterfallSlotItem {
  id?: number
  /** 坑位序號（從1開始） */
  slotPosition: number
  algoId: string
  algoName?: string
  /** 算法類型快照: 1=無敵星星 2=新店廣告 3=盤活復蘇 ... */
  algoType?: number
  /** 坑位狀態: 1=啟用 2=停用 */
  status?: number
}

/** 固定展示內容坑位條目（custom 模式；內容為外部目錄資源） */
export interface WaterfallFixedSlotItem {
  slotPosition: number
  itemId: string
  itemName: string
  categoryId?: string | null
  categoryName?: string | null
  /** 剩餘庫存快照（僅商品；null=不限） */
  stock?: number | null
  status?: number
}

/** 瀑布流策略新增/編輯請求（坑位明細與固定內容整體替換） */
export interface WaterfallStrategyRequest {
  strategyName: string
  brand?: string
  naturalAlgoId?: string | null
  filterDislike?: number
  status?: number
  remark?: string
  slots?: { slotPosition: number; algoId: string; status?: number }[]
  /** 業務線: 1=外賣(默認) 2=團購到店 */
  businessType?: number
  /** 展示維度: 1=門店(默認) 2=商品 */
  contentType?: number
  displayCategoryMode?: string | null
  layoutColumns?: number
  bizChannel?: string | null
  sortMode?: string | null
  fallbackCategoryIds?: string[]
  fixedSlots?: { slotPosition: number; itemId: string; itemName: string; categoryId?: string; categoryName?: string; stock?: number; status?: number }[]
}

/** 瀑布流策略查詢參數 */
export interface WaterfallQuery {
  page?: number
  size?: number
  /** 配置ID（数据库主键） */
  id?: number
  /** 策略编号（如 PB20260812000） */
  strategyCode?: string
  strategyName?: string
  brand?: string
  status?: number
  /** 業務線過濾: 1=外賣 2=團購；後端分頁前過濾 */
  businessType?: number
  /** 按算法過濾（包含該算法的策略） */
  algoId?: number
  /** 最後更新人（模糊匹配） */
  updatedBy?: string
  /** 最後更新時間起（YYYY-MM-DD HH:mm:ss） */
  updatedAtStart?: string
  /** 最後更新時間止（YYYY-MM-DD HH:mm:ss） */
  updatedAtEnd?: string
}

/** 策略分頁查詢 */
export function fetchWaterfallList(params: WaterfallQuery) {
  return request.get<unknown, AdPageResult<WaterfallStrategy>>('/ad/waterfall', { params, ...SILENT })
}

/** 策略詳情（含坑位明細 + 自然流量兜底算法） */
export function fetchWaterfallDetail(id: number) {
  return request.get<unknown, WaterfallStrategy>(`/ad/waterfall/${id}`, SILENT)
}

/** 新增策略 */
export function createWaterfall(data: WaterfallStrategyRequest) {
  return request.post<unknown, WaterfallStrategy>('/ad/waterfall', data, SILENT)
}

/** 編輯策略 */
export function updateWaterfall(id: number, data: WaterfallStrategyRequest) {
  return request.put<unknown, WaterfallStrategy>(`/ad/waterfall/${id}`, data, SILENT)
}

/** 策略啟用/停用 */
export function updateWaterfallStatus(id: number, status: number) {
  return request.put<unknown, void>(`/ad/waterfall/${id}/status`, { status }, SILENT)
}

/** 刪除策略 */
export function deleteWaterfall(id: number) {
  return request.delete<unknown, void>(`/ad/waterfall/${id}`, SILENT)
}

/* ==================== 廣告投放（金字招牌: 定價） ==================== */

/** 金字招牌標籤計價條目 */
export interface SignboardLabelPrice {
  id?: number
  labelType: string
  /** 場景：all_macau / all_macau_category / district / district_category / null（統計類無場景） */
  scenario?: string | null
  enabled: boolean
  price?: number
  discountTiers?: string | null
}

/** 金字招牌計價配置（與後端 AdPricingSignboardVO 對齊） */
export interface AdPricingSignboard {
  id?: number
  pricingNo?: string
  algoId: number
  /** 绑定算法业务编号，由定价接口直接返回，不依赖算法列表分页。 */
  algoCode?: string
  algoName?: string
  /** 廣告名稱（運營自擬，供購買頁選方案；純展示，不參與金額與唯一性判定） */
  adName?: string
  /** 活動示例圖 object_key */
  exampleImg?: string | null
  brand?: string
  channel?: number
  presaleDays?: number
  refundEnabled?: number
  /** 退款範圍:1=僅推廣前可退 2=推廣前與推廣中均可退;缺省=舊語義(全程逐日梯度) */
  refundScope?: 1 | 2 | null
  /** 推廣中退款剩餘量門檻(天/時段/曝光);缺省=1 */
  minRemainUnits?: number | null
  /** 推廣中未消耗付費本金扣費比例 0-100;缺省=0 */
  inProgressFeePercent?: number | null
  cancelFeeTiers?: string | null
  /** 折扣模式: global/local */
  discountMode?: string | null
  /** 全局折扣梯度 JSON */
  globalDiscountTiers?: string | null
  status?: number
  /** 关联算法不可售原因码（后端返回码、前端翻译；缺省即可售） */
  saleBlockReason?: string
  remark?: string
  updatedBy?: string
  createdAt?: string
  updatedAt?: string
  signboardItems?: SignboardLabelPrice[]
}

export interface AdPricingSignboardRequest {
  algoId: number
  algoName?: string
  /** 廣告名稱（運營自擬，供購買頁選方案） */
  adName?: string
  /** 活動示例圖 object_key */
  exampleImg?: string | null
  brand?: string
  channel?: number
  presaleDays: number
  refundEnabled?: number
  /** 退款範圍:1=僅推廣前可退 2=推廣前與推廣中均可退;缺省=舊語義(全程逐日梯度) */
  refundScope?: 1 | 2 | null
  /** 推廣中退款剩餘量門檻(天/時段/曝光);缺省=1 */
  minRemainUnits?: number | null
  /** 推廣中未消耗付費本金扣費比例 0-100;缺省=0 */
  inProgressFeePercent?: number | null
  cancelFeeTiers?: { remainDays: number; ratio: number }[]
  /** 折扣模式: global=全局折扣 local=局部折扣 */
  discountMode?: string
  /** 全局折扣梯度 */
  globalDiscountTiers?: { minDays: number; discount: number }[]
  status?: number
  remark?: string
  signboardItems: {
    labelType: string
    /** 場景：all_macau / all_macau_category / district / district_category / null（統計類不傳） */
    scenario?: string | null
    enabled: boolean
    price?: number
    discountTiers?: { minDays: number; discount: number }[]
  }[]
}

export interface AdPricingSignboardQuery {
  page?: number
  size?: number
  algoId?: number
  brand?: string
  status?: number
}

/** 金字招牌計價配置分頁查詢 */
export function fetchAdSignboardPricingList(params: AdPricingSignboardQuery) {
  return request.get<unknown, AdPageResult<AdPricingSignboard>>('/ad/pricing/signboard', { params: withSalesContext(params), ...SILENT })
}

/** 金字招牌計價配置詳情 */
export function fetchAdSignboardPricingDetail(id: number) {
  return request.get<unknown, AdPricingSignboard>(`/ad/pricing/signboard/${id}`, SILENT)
}

/** 按算法查詢啟用中的金字招牌計價配置 */
export function fetchAdSignboardPricingActive(algoId: number) {
  return request.get<unknown, AdPricingSignboard>('/ad/pricing/signboard/active', { params: { algoId }, ...SILENT })
}

/** 新增金字招牌計價配置 */
export function createAdSignboardPricing(data: AdPricingSignboardRequest) {
  return request.post<unknown, AdPricingSignboard>('/ad/pricing/signboard', data, SILENT)
}

/** 編輯金字拑招牌計價配置 */
export function updateAdSignboardPricing(id: number, data: AdPricingSignboardRequest) {
  return request.put<unknown, AdPricingSignboard>(`/ad/pricing/signboard/${id}`, data, SILENT)
}

/** 金字招牌計價配置啟用/停用 */
export function updateAdSignboardPricingStatus(id: number, status: number) {
  return request.put<unknown, void>(`/ad/pricing/signboard/${id}/status`, { status }, SILENT)
}

/** 刪除金字招牌計價配置 */
export function deleteAdSignboardPricing(id: number) {
  return request.delete<unknown, void>(`/ad/pricing/signboard/${id}`, SILENT)
}

/* ==================== 投流廣告 - 計價配置（銷售定價） ==================== */

/** 投流廣告預設檔位（流量包套餐，與後端 AdPricingTrafficVO.TierItem 對齊） */
export interface AdTrafficTier {
  id?: number
  /** 檔位名稱 */
  tierName: string
  /** 曝光次數 */
  impressions: number
  /** 套餐價格（MOP） */
  price: number
  /** 有效期（天）— 已停用：流量包消耗完畢即退出 */
  validityDays?: number
  /** 是否上架: 1=上架 2=下架 */
  onSale?: number
  sort?: number
  /** 折扣開關: 1=開啟 0=關閉 */
  discountEnabled?: number
  /** 折扣（折，如 8.5 = 85折） */
  discount?: number
  /** 折扣時間模式: unlimited=不限時間 limited=限定時間 */
  discountTimeMode?: string
  /** 折扣活動開始日期 YYYY-MM-DD */
  discountStartDate?: string
  /** 折扣活動結束日期 YYYY-MM-DD */
  discountEndDate?: string
}

/** 投流廣告階梯單價行（自定義曝光數量計價，maxQty=0 表示無上限） */
export interface AdTrafficLadderRow {
  id?: number
  minQty: number
  maxQty?: number
  /** 單次曝光單價（MOP） */
  unitPrice: number
}

/** 投流廣告計價配置（與後端 AdPricingTrafficVO 對齊） */
export interface AdPricingTraffic {
  id?: number
  /** 定價編號（按編號生成規則 config_pricing_traffic 生成，如 DJTL20260812000） */
  pricingNo?: string
  algoId: number
  algoName?: string
  /** 廣告名稱（運營自擬，供購買頁選方案；純展示，不參與金額與唯一性判定） */
  adName?: string
  /** 活動示例圖 object_key */
  exampleImg?: string | null
  brand?: string
  /** 業務頻道: 1=美食外賣 2=超市百貨 3=團購到店 */
  bizChannel: number
  /**
   * 推廣對象快照: 1=門店 2=商品。服务端从关联算法协议推导写入；
   * 旧存量行默认 1=門店（迁移 410）。
   */
  targetType?: number
  /** 自定義購買最低起購量（曝光次數） */
  customMinQty?: number
  /** 自定義購買步長（曝光次數） */
  customStep?: number
  /** 退款開關: 1=允許退款 2=不允許 */
  refundEnabled?: number
  /** 退款範圍:1=僅推廣前可退 2=推廣前與推廣中均可退;缺省=舊語義(全程逐日梯度) */
  refundScope?: 1 | 2 | null
  /** 推廣中退款剩餘量門檻(天/時段/曝光);缺省=1 */
  minRemainUnits?: number | null
  /** 推廣中未消耗付費本金扣費比例 0-100;缺省=0 */
  inProgressFeePercent?: number | null
  /** 退款手續費比例（%） */
  refundFeePercent?: number
  /** 服務狀態: 1=啟用 2=停用（停用後該頻道流量包停止售賣） */
  status?: number
  /** 关联算法不可售原因码（后端返回码、前端翻译；缺省即可售） */
  saleBlockReason?: string
  remark?: string
  updatedBy?: string
  createdAt?: string
  updatedAt?: string
  tiers?: AdTrafficTier[]
  ladder?: AdTrafficLadderRow[]
}

/** 投流廣告計價配置新增/編輯請求（後端整體替換 tiers 與 ladder） */
export interface AdPricingTrafficRequest {
  algoId: number
  algoName?: string
  /** 廣告名稱（運營自擬，供購買頁選方案） */
  adName?: string
  /** 活動示例圖 object_key */
  exampleImg?: string | null
  brand?: string
  bizChannel: number
  /**
   * 推廣對象（1=門店 / 2=商品）。可空：不传时后端从关联算法协议推导；
   * 前端传了但与后端推导不一致会被直接拒绝（不信任前端传的 target）。
   */
  targetType?: number
  customMinQty?: number
  customStep?: number
  refundEnabled?: number
  /** 退款範圍:1=僅推廣前可退 2=推廣前與推廣中均可退;缺省=舊語義(全程逐日梯度) */
  refundScope?: 1 | 2 | null
  /** 推廣中退款剩餘量門檻(天/時段/曝光);缺省=1 */
  minRemainUnits?: number | null
  /** 推廣中未消耗付費本金扣費比例 0-100;缺省=0 */
  inProgressFeePercent?: number | null
  refundFeePercent?: number
  status?: number
  remark?: string
  tiers: AdTrafficTier[]
  ladder: AdTrafficLadderRow[]
}

/** 投流廣告計價配置查詢參數 */
export interface AdPricingTrafficQuery {
  page?: number
  size?: number
  algoId?: number
  brand?: string
  bizChannel?: number
  status?: number
  /**
   * 推廣對象过滤：不传同时返回門店与商品；1=門店（包含历史 target_type=NULL 行）；2=商品。
   * 团购投流销售定价页与商品侧列表必须传本字段，不能退化到同算法多目标错配。
   */
  targetType?: number
}

/** 投流廣告計價配置分頁查詢 */
/** 投流廣告下單請求（金額與抵扣全部由服務端按定價計算，不信任前端傳入金額） */
export interface AdTrafficOrderRequest {
  pricingId: number
  mode: 'tier' | 'custom'
  tierId?: number
  impressions?: number
  deliverySlot?: 'business' | 'allday'
  /** 起投日 YYYY-MM-DD（空 = 今天，即購買即投） */
  promoStartDate?: string
  /** 全天预约起投时刻（澳门时间 UTC+08:00，YYYY-MM-DDTHH:mm:ss）；须晚于当前一小时且日期与 promoStartDate 一致。 */
  promoStartAt?: string
  /** 下單入口業務線：delivery=外賣到家 groupBuy=團購到店（服務端會再按門店實際頻道裁決） */
  entryLine?: 'delivery' | 'groupBuy'
  /**
   * 推廣對象（1=門店 / 2=商品）。可空：不传时服务端按定價行 target_type 回填，
   * 传了但與定價行不一致直接拒絕（不信任前端传的 target）。
   */
  targetType?: 1 | 2
  /** 團購商品編碼（targetType=2 必填）：服务端从 biz_groupbuy_product 回取商品名称写入订单快照。 */
  productId?: string
  groupCode: string
  storeCode?: string
  bdEmpId?: string
  /** 贈送曝光次數抵扣（投流贈送名額的單位就是曝光次數） */
  giftImpressions?: number
  remark?: string
}

/**
 * 投流廣告下單（從推廣金賬戶扣款，支援贈送曝光次數抵扣）
 *
 * @param options.silent 静默标记：商家端 APP 在手机壳内自绘提示，避免全局拦截器再弹一次到壳外；
 *                       后台购买页不传，保持既有行为。
 */
export function placeAdTrafficOrder(data: AdTrafficOrderRequest, options?: { silent?: boolean }) {
  return request.post<unknown, AdOrder>('/ad/sales/traffic/order', data, options?.silent ? SILENT : undefined)
}

export function fetchAdTrafficPricingList(params: AdPricingTrafficQuery) {
  return request.get<unknown, AdPageResult<AdPricingTraffic>>('/ad/pricing/traffic', { params: withSalesContext(params), ...SILENT })
}

/**
 * 讀取廣告類型的支付方式模式（promo_only / gift_only / mixed / switchable）。
 * <p>走廣告域受限只讀端點而非 /sys-config：商家令牌的可达面不含 sys-config，
 * 直接讀會 403 後靜默降級到 localStorage，支付方式與平台配置不一致。
 */
export function fetchAdPaymentMode(adType: string): Promise<string | null> {
  return request.get<unknown, string>(`/ad/payment-mode/${encodeURIComponent(adType)}`, SILENT)
}

/** 投流廣告計價配置詳情（含預設檔位 + 階梯單價） */
export function fetchAdTrafficPricingDetail(id: number) {
  return request.get<unknown, AdPricingTraffic>(`/ad/pricing/traffic/${id}`, SILENT)
}

/** 按算法+業務頻道查詢啟用中的計價配置（購買頁載入定價用） */
export function fetchAdTrafficPricingActive(algoId: number, bizChannel?: number) {
  return request.get<unknown, AdPricingTraffic>('/ad/pricing/traffic/active', {
    params: { algoId, bizChannel },
    ...SILENT,
  })
}

/** 新增投流廣告計價配置（同一算法同一業務頻道僅一條） */
export function createAdTrafficPricing(data: AdPricingTrafficRequest) {
  return request.post<unknown, AdPricingTraffic>('/ad/pricing/traffic', data, SILENT)
}

/** 編輯投流廣告計價配置 */
export function updateAdTrafficPricing(id: number, data: AdPricingTrafficRequest) {
  return request.put<unknown, AdPricingTraffic>(`/ad/pricing/traffic/${id}`, data, SILENT)
}

/** 投流廣告計價配置啟用/停用 */
export function updateAdTrafficPricingStatus(id: number, status: number) {
  return request.put<unknown, void>(`/ad/pricing/traffic/${id}/status`, { status }, SILENT)
}

/** 刪除投流廣告計價配置 */
export function deleteAdTrafficPricing(id: number) {
  return request.delete<unknown, void>(`/ad/pricing/traffic/${id}`, SILENT)
}

/* ==================== 金字招牌 - 庫存 & 下單 ==================== */

/** 金字招牌庫存格子 */
export interface AdSignboardInventoryCell {
  bizDate: string
  labelType: string
  /** 場景（all_macau/all_macau_category/district/district_category/null） */
  scenario?: string | null
  pricePerDay: number
  status: 'available' | 'purchased'
}

/** 金字招牌標籤定價 */
export interface AdSignboardLabelPrice {
  labelType: string
  /** 場景（all_macau/all_macau_category/district/district_category/null） */
  scenario?: string | null
  enabled: number | boolean
  pricePerDay: number
  discountTiers: string | null
  /** 商家是否滿足該場景的資格條件 */
  qualified?: boolean
  /** 資格條件描述（用於前端彈窗展示） */
  conditionDesc?: string | null
  /** 本門店實際情況（排名/數值，用於前端彈窗展示） */
  actualDesc?: string | null
  /** 資格條件對比範圍（allMerchants/…CategoryMerchants）；含 Category 時標籤文案需帶品類 */
  qualificationScope?: string | null
  /** 門店品類名（如 火鍋）；門店未配置品類時為 null，文案降級為不帶品類 */
  categoryName?: string | null
  /** 統計類標籤展示用實際人數（收藏/顧客數；缺失時為 null，前端用通用示例值） */
  actualCount?: number | null
}

/** 金字招牌庫存查詢響應 */
export interface AdSignboardInventoryVO {
  algoId: number
  presaleDays: number | null
  refundEnabled: number | boolean
  cancelFeeTiers: string | null
  labels: AdSignboardLabelPrice[]
  cells: AdSignboardInventoryCell[]
}

/** 金字招牌下單請求 */
export interface AdSignboardOrderRequest {
  /** 算法库真实主键（biz_ad_algorithm.id）——与人气商家不同，金字招牌这里不是定價配置ID */
  algoId: number
  /** 定價ID（購買頁按廣告名稱選方案時傳；不傳則後端回落「算法+頻道取啟用中定價」） */
  pricingId?: number
  groupCode: string
  storeCode: string
  bdEmpId?: number | null
  /** 業務頻道：定價按「算法×頻道」配置，不傳则後端退回「取最新一條」的旧口径 */
  channel?: number
  brand?: string
  giftDays?: number
  cells: Array<{ bizDate: string; labelType: string; scenario?: string | null }>
}

/** v2 金字招牌交易請求：報價斷言與冪等鍵由服务端二次校验，前端不得据此代替扣款校验。 */
export interface AdSignboardTradeRequest extends AdSignboardOrderRequest {
  territoryCode?: string
  expectedCurrencyCode?: string
  expectedContextVersion?: string
  clientRequestId?: string
  quotedPricingFingerprint?: string
  expectedAmount?: string
}

/** v2 報價響應（金額以服务端 money 為準；數值字段僅供舊展示兼容）。 */
export interface AdBillingQuote {
  pricingId: number
  currencyCode: string
  territoryCode: string
  contextVersion: string | null
  quotedPricingFingerprint: string
  originalAmount: number
  discountedAmount: number
  giftAmount: number
  actualAmount: number
  money?: Record<string, unknown>
}

/** 金字招牌 - 庫存查詢（標籤定價 + 可售格子） */
export function fetchAdSignboardInventory(algoId: number, storeCode?: string, groupCode?: string, channel?: number, pricingId?: number) {
  return request.get<unknown, AdSignboardInventoryVO>('/ad/sales/signboard/inventory', {
    params: { algoId, storeCode, groupCode, channel, pricingId },
    ...SILENT,
  })
}

/** 金字招牌 - v2 只讀報價（服務端生成指紋與權威金額） */
export function quoteAdSignboardOrder(data: AdSignboardTradeRequest, signal?: AbortSignal) {
  return request.post<unknown, AdBillingQuote>('/ad/sales/signboard/quote', data, {
    headers: { [SILENT_HEADER]: '1', 'X-Billing-Contract': '2' },
    signal,
  })
}

/** 金字招牌 - v2 幂等下單（必須帶報價指紋、確認金額與 clientRequestId） */
export function placeAdSignboardOrderV2(data: AdSignboardTradeRequest) {
  return request.post<unknown, AdOrder>('/ad/sales/signboard/order', data, {
    headers: { [SILENT_HEADER]: '1', 'X-Billing-Contract': '2' },
  })
}

/** 金字招牌 - legacy 下單（舊調用方兼容；新交易優先使用 v2） */
export function placeAdSignboardOrder(data: AdSignboardOrderRequest) {
  return request.post<unknown, AdOrder>('/ad/sales/signboard/order', data, SILENT)
}

/* ==================== 卡片排序持久化 ==================== */

/** 获取指定菜单+Tab的卡片排序 */
export function fetchCardOrder(menuKey: string, tabKey: string) {
  return request.get<unknown, number[]>(`/card-order/${menuKey}/${tabKey}`, SILENT)
}

/** 保存指定菜单+Tab的卡片排序 */
export function saveCardOrder(menuKey: string, tabKey: string, order: number[]) {
  return request.put<unknown, void>(`/card-order/${menuKey}/${tabKey}`, { order }, SILENT)
}

/* ==================== 廣告展示配置（卡片級：廣告類型 × 頻道） ==================== */

/** 卡片級展示配置（與後端 AdDisplayConfigVO 對齊） */
export interface AdDisplayConfig {
  algoType: number
  /** 業務頻道：1=外賣到家 2=團購到店 */
  channel: number
  /** 品牌；NULL/undefined=全品牌兜底配置，flashBee/mFood=品牌覆蓋配置 */
  brand?: string | null
  /** 銷售總開關；後端未登記記錄一律回 true */
  salesEnabled: boolean
  /** 圖片只存 object_key，前端需經受控接口取字節 */
  coverImg?: string | null
  introImg?: string | null
  exampleImg?: string | null
  slogan?: string | null
  updatedBy?: string | null
  updatedAt?: string | null
}

/** 讀取某張卡片的展示配置 */
export function fetchAdDisplayConfig(algoType: number, channel: number, brand?: string | null) {
  return request.get<unknown, AdDisplayConfig>(`/ad/display-config/${algoType}/${channel}`, { params: brand ? { brand } : undefined, ...SILENT })
}

/** 按頻道列出已登記配置（未登記即視為可售，前端不需補默認） */
export function fetchAdDisplayConfigList(channel?: number, brand?: string | null) {
  return request.get<unknown, AdDisplayConfig[]>('/ad/display-config/list', { params: { channel, brand: brand || undefined }, ...SILENT })
}

/** 保存某張卡片的展示配置（總開關 / 三張圖 object_key / 宣傳語） */
export function saveAdDisplayConfig(algoType: number, channel: number, data: {
  salesEnabled: boolean
  coverImg?: string | null
  introImg?: string | null
  exampleImg?: string | null
  slogan?: string | null
}, brand?: string | null) {
  return request.put<unknown, AdDisplayConfig>(`/ad/display-config/${algoType}/${channel}`, data, { params: brand ? { brand } : undefined })
}

/** 上傳展示圖，返回 object_key（業務表只存鍵，不存外鏈） */
export function uploadAdDisplayImage(file: File) {
  const form = new FormData()
  form.append('file', file)
  return request.post<unknown, { objectKey: string }>('/ad/display-config/upload', form, {
    headers: { 'Content-Type': 'multipart/form-data' },
  })
}

/** 讀取展示圖字節（接口需鑒權，前端以 blob 渲染） */
export function fetchAdDisplayAsset(objectKey: string) {
  return request.get<unknown, Blob>('/ad/display-config/asset', { params: { key: objectKey }, responseType: 'blob' })
}

/* ==================== 時段推薦 - 計價配置（銷售定價） ==================== */

/** 時段推薦計價 - 單個時段明細（VO 回傳） */
export interface AdTimeSlotItem {
  id?: number
  slotKey: string
  slotName: string
  startTime?: string | null
  endTime?: string | null
  price?: number
  discountEnabled?: boolean
  discount?: number | null
  /** 折扣時間模式: limited=限時折扣 unlimited=長期打折 */
  discountTimeMode?: 'limited' | 'unlimited' | null
  discountStartDate?: string | null
  discountEndDate?: string | null
}

/** 時段推薦計價配置（與後端 AdPricingTimeSlotVO 對齊；商家/分類/折扣梯度/退款以 JSON 字符串回傳） */
export interface AdPricingTimeSlot {
  id?: number
  pricingNo?: string
  algoId?: number | null
  algoName?: string
  /** 廣告名稱（運營自擬；時段推薦的唯一名稱口徑，必填） */
  adName?: string
  /** 活動示例圖 object_key */
  exampleImg?: string | null
  brand?: string
  channel?: number
  presaleDays?: number
  merchantScope?: string
  allowCategories?: string | null
  whitelistMerchants?: string | null
  blacklistMerchants?: string | null
  categoryExcludeMerchants?: string | null
  daysDiscountEnabled?: number
  daysDiscountTiers?: string | null
  refundEnabled?: number
  /** 退款範圍:1=僅推廣前可退 2=推廣前與推廣中均可退;缺省=舊語義(全程逐日梯度) */
  refundScope?: 1 | 2 | null
  /** 推廣中退款剩餘量門檻(天/時段/曝光);缺省=1 */
  minRemainUnits?: number | null
  /** 推廣中未消耗付費本金扣費比例 0-100;缺省=0 */
  inProgressFeePercent?: number | null
  cancelFeeTiers?: string | null
  status?: number
  remark?: string
  updatedBy?: string
  createdAt?: string
  updatedAt?: string
  slots?: AdTimeSlotItem[]
}

/** 新增/編輯請求（商家/分類/梯度以結構化數組提交，後端序列化為 JSON） */
export interface AdPricingTimeSlotRequest {
  algoId?: number | null
  /** 歷史字段：名稱口徑已統一到 adName，前端不再傳 */
  algoName?: string
  /** 廣告名稱（運營自擬；時段推薦的唯一名稱口徑，必填） */
  adName: string
  /** 活動示例圖 object_key */
  exampleImg?: string | null
  brand?: string
  channel: number
  presaleDays: number
  merchantScope?: string
  allowCategories?: string[]
  whitelistMerchants?: Record<string, unknown>[]
  blacklistMerchants?: Record<string, unknown>[]
  categoryExcludeMerchants?: Record<string, unknown>[]
  daysDiscountEnabled?: boolean
  daysDiscountTiers?: { minDays: number; discount: number }[]
  refundEnabled?: number
  /** 退款範圍:1=僅推廣前可退 2=推廣前與推廣中均可退;缺省=舊語義(全程逐日梯度) */
  refundScope?: 1 | 2 | null
  /** 推廣中退款剩餘量門檻(天/時段/曝光);缺省=1 */
  minRemainUnits?: number | null
  /** 推廣中未消耗付費本金扣費比例 0-100;缺省=0 */
  inProgressFeePercent?: number | null
  cancelFeeTiers?: { remainDays: number; ratio: number }[]
  status?: number
  remark?: string
  slots: {
    slotKey: string
    slotName: string
    startTime?: string
    endTime?: string
    price: number
    discountEnabled?: boolean
    discount?: number
    discountTimeMode?: 'limited' | 'unlimited'
    discountStartDate?: string
    discountEndDate?: string
  }[]
}

export interface AdPricingTimeSlotQuery {
  page?: number
  size?: number
  brand?: string
  channel?: number
  status?: number
}

/** 時段推薦計價配置分頁查詢 */
export function fetchAdTimeSlotPricingList(params: AdPricingTimeSlotQuery) {
  return request.get<unknown, AdPageResult<AdPricingTimeSlot>>('/ad/pricing/timeslot', { params: withSalesContext(params), ...SILENT })
}

/** 時段推薦計價配置詳情 */
export function fetchAdTimeSlotPricingDetail(id: number) {
  return request.get<unknown, AdPricingTimeSlot>(`/ad/pricing/timeslot/${id}`, SILENT)
}

/** 新增時段推薦計價配置 */
export function createAdTimeSlotPricing(data: AdPricingTimeSlotRequest) {
  return request.post<unknown, AdPricingTimeSlot>('/ad/pricing/timeslot', data, SILENT)
}

/** 編輯時段推薦計價配置 */
export function updateAdTimeSlotPricing(id: number, data: AdPricingTimeSlotRequest) {
  return request.put<unknown, AdPricingTimeSlot>(`/ad/pricing/timeslot/${id}`, data, SILENT)
}

/** 時段推薦計價配置啟用/停用 */
export function updateAdTimeSlotPricingStatus(id: number, status: number) {
  return request.put<unknown, void>(`/ad/pricing/timeslot/${id}/status`, { status }, SILENT)
}

/** 刪除時段推薦計價配置 */
export function deleteAdTimeSlotPricing(id: number) {
  return request.delete<unknown, void>(`/ad/pricing/timeslot/${id}`, SILENT)
}

/** 查詢預售窗口內已購買（活躍訂單）的格子集合，元素格式「YYYY-MM-DD|slotKey」；選購頁加購物車前置攔截用 */
export function fetchAdTimeSlotPurchasedCells(pricingId: number, groupCode: string) {
  return request.get<unknown, string[]>('/ad/sales/timeslot/purchased-cells', { params: { pricingId, groupCode }, ...SILENT })
}

/** 時段推薦下單購物車條目：一個時段 + 其購買日期集合（同 slotKey 可多條，後端合併去重） */
export interface AdTimeSlotOrderItem {
  slotKey: string
  /** 購買日期 YYYY-MM-DD，需在預售窗口內 */
  dates: string[]
}

/** 時段推薦下單請求（後端展開為「時段 x 日期」格子逐格計價，天數折扣檔位按日期去重後天數合計匹配） */
export interface AdTimeSlotOrderRequest {
  pricingId: number
  groupCode: string
  storeCode?: string
  bdEmpId?: string
  channel?: number
  remark?: string
  giftDays?: number
  items: AdTimeSlotOrderItem[]
}

/**
 * 時段推薦下單（從推廣金賬戶扣款）
 *
 * @param options.silent 静默标记：商家端 APP 在手机壳内自绘提示；后台购买页不传，保持既有行为。
 */
export function placeAdTimeSlotOrder(data: AdTimeSlotOrderRequest, options?: { silent?: boolean }) {
  return request.post<unknown, AdOrder>('/ad/sales/timeslot/order', data, options?.silent ? SILENT : undefined)
}
