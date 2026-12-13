import request from './request'
import type { OptionItem } from './types'

/** 门店已绑定的BD（含员工部门/职位/职级） */
export interface StoreBdItem {
  /** 绑定记录ID */
  id: number
  /** BD员工工号 */
  bdEmpId: string
  /** BD员工姓名 */
  bdName?: string
  /** 所在部门 */
  department?: string
  /** 职位 */
  position?: string
  /** 职级 (如 M3 / T5 / P2) */
  jobLevel?: string
}

/** 门店信息 */
export interface StoreItem {
  id: number
  groupId: number
  groupCode: string
  groupName: string
  storeCode: string
  storeName: string
  brand?: string
  bizType?: string
  bizChannel?: string
  loginAccount?: string
  /** 所在区域/商圈: 1=黑沙环区 … 11=黑沙滩区（盘活复苏按商圈售卖时跟随门店） */
  region?: number | null
  /** 门店品类编码（字典见 constants/storeCategory，如 hotpot=火鍋；金字招牌「{品類}」文案取此值） */
  category?: string | null
  /** 门店品类名称（后端按字典翻译，未配置品类时为 null） */
  categoryName?: string | null
  /** 门店地址（用户手动输入） */
  address?: string
  /** 主营时段码值：1=早餐 2=午餐 3=下午茶 4=晚餐 5=宵夜（仅美食外卖门店有值） */
  mainPeriod?: number | null
  /** 辅营时段码值（1~2 个，不可与主营重复；仅美食外卖门店有值） */
  secondaryPeriods?: number[]
  /** 门店分组（平台运营分组 A~F） */
  storeGroup?: string | null
  /** 门店币种：MOP=澳門幣 / HKD=港幣 / CNY=人民幣 */
  currency?: string | null
  /** 老闆聯繫電話 */
  bossPhone?: string
  /** 經度（-180 ~ 180） */
  longitude?: number | null
  /** 緯度（-90 ~ 90） */
  latitude?: number | null
  /** 衞生署編號 */
  hygieneNo?: string
  /** 登記證編號 */
  regCertNo?: string
  /** 納税人編號 */
  taxpayerNo?: string
  /** 入驻状态：1=已入驻 2=未入驻 */
  settleStatus?: number
  /** 入驻联系人 */
  settleContact?: string
  /** 入驻备注 / 跟进记录 */
  settleRemark?: string
  /** 入驻或最近跟进操作人 */
  settleOperator?: string
  /** 入驻或最近跟进时间 */
  settleAt?: string
  /** 门店状态：1=正常 2=已关闭（是否仍在合作，与当天是否营业无关） */
  storeStatus?: number
  /** 营业状态：1=营业中 2=休息中 */
  businessStatus?: number
  /** 近7天客单价（到家订单金额均值；无单为 null，不按 0 展示） */
  avgTicket7d?: number | null
  /** 最新合同编号 */
  contractNo?: string | null
  /** 合同期（yyyy-MM-dd ~ yyyy-MM-dd） */
  contractPeriod?: string | null
  /** 签约状态：1=已签约（存在生效中合同） 2=未签约 */
  signStatus?: number
  /** 自定義商圈ID（團購到店视图；与 region 表示的行政商圈并存） */
  customDistrictId?: number | null
  /** 自定義商圈名称 */
  customDistrictName?: string | null
  /** 團購門店分類ID */
  groupbuyCategoryId?: number | null
  /** 團購門店分類路径（美食 / 火鍋 / 廣東打邊爐） */
  groupbuyCategoryName?: string | null
  /** 門店等級：1~5 */
  storeLevel?: number
  /** 服務設施ID */
  facilityIds?: number[]
  /** 服務設施名称 */
  facilityNames?: string[]
  /** 套餐默認有效期（天） */
  packageExpireDays?: number | null
  /** 已绑定的BD列表（一家门店可绑定多个） */
  bdList?: StoreBdItem[]
  updatedBy?: string
  createdAt?: string
  updatedAt?: string
}

/** 门店分页结果 */
export interface StorePageResult {
  records: StoreItem[]
  total: number
}

/** 门店新增/编辑请求（门店ID 由后端自增生成，不可提交） */
export interface StorePayload {
  groupId: number
  storeName: string
  brand?: string
  bizType?: string
  bizChannel?: string
  loginAccount?: string
  /** 所在区域/商圈 */
  region?: number | null
  /** 门店品类编码（可空，空则标签文案不带品类） */
  category?: string | null
  /** 门店地址 */
  address?: string
  /** 主营时段码值：1=早餐 2=午餐 3=下午茶 4=晚餐 5=宵夜（仅美食外卖门店可填） */
  mainPeriod?: number | null
  /** 辅营时段码值（1~2 个，不可与主营重复；仅美食外卖门店可填） */
  secondaryPeriods?: number[]
  /** 门店分组（A~F；可空） */
  storeGroup?: string | null
  /** 门店币种：MOP/HKD/CNY；可空 */
  currency?: string | null
  /** 老闆聯繫電話 */
  bossPhone?: string
  /** 經度（-180 ~ 180；可空） */
  longitude?: number | null
  /** 緯度（-90 ~ 90；可空） */
  latitude?: number | null
  /** 衞生署編號 */
  hygieneNo?: string
  /** 登記證編號 */
  regCertNo?: string
  /** 納税人編號 */
  taxpayerNo?: string
  /** 入驻状态：1=已入驻 2=未入驻；不传则不改状态也不写操作人/时间 */
  settleStatus?: number
  /** 入驻联系人 */
  settleContact?: string
  /** 入驻备注 / 跟进记录 */
  settleRemark?: string
  /** 门店状态：1=正常 2=已关闭；不传则保持原值 */
  storeStatus?: number
  /** 营业状态：1=营业中 2=休息中；不传则保持原值 */
  businessStatus?: number
  /** 自定義商圈（必须存在于 biz_groupbuy_district 且启用中） */
  customDistrictId?: number | null
  /** 團購門店分類（只能挂末级） */
  groupbuyCategoryId?: number | null
  /** 門店等級：1~5 */
  storeLevel?: number
  /** 服務設施ID（不得重复） */
  facilityIds?: number[]
  /** 套餐默認有效期（天） */
  packageExpireDays?: number | null
}

/** 门店列表查询参数 */
export interface StoreQueryParams {
  page?: number
  size?: number
  /** 所属集团主键（精确匹配） */
  groupId?: number
  /** 所属集团ID/名称 */
  groupKeyword?: string
  /** 门店ID/名称 */
  keyword?: string
  /** 资产品牌 */
  brand?: string
  /** 入驻状态：1=已入驻 2=未入驻 */
  settleStatus?: number
  /** 业务频道（历史模糊匹配参数，保留兼容） */
  bizChannel?: string
  /** 主营业务类型（精确）：delivery＝含到家业务；groupBuy＝含到店业务；superMarket＝仅超市百貨频道 */
  bizType?: 'delivery' | 'groupBuy' | 'superMarket'
  /** 最后更新人 */
  updatedBy?: string
  /** 最后更新时间-开始日期 YYYY-MM-DD */
  updatedFrom?: string
  /** 最后更新时间-结束日期 YYYY-MM-DD */
  updatedTo?: string
  /** 创建时间-开始日期 YYYY-MM-DD */
  createdFrom?: string
  /** 创建时间-结束日期 YYYY-MM-DD */
  createdTo?: string
}

/** 分页查询门店 */
export async function fetchStores(params: StoreQueryParams) {
  return request.get<unknown, StorePageResult>('/stores', { params })
}

/** 按集团ID查询门店（下拉选项用） */
export async function fetchStoresByGroup(groupId: number) {
  return request.get<unknown, StoreItem[]>(`/stores/by-group/${groupId}`)
}

/** 按集团编码+品牌查询门店（充值扣款门店下拉用） */
export async function fetchStoresByGroupCode(groupCode: string, brand?: string) {
  return request.get<unknown, OptionItem[]>('/stores/by-group-code', { params: { groupCode, brand } })
}

/** 门店ID/名称搜索下拉选项（选项值为门店ID） */
export async function fetchStoreOptions(keyword: string) {
  return request.get<unknown, OptionItem[]>('/stores/options', { params: { keyword } })
}

/** 门店最后更新人搜索下拉选项 */
export async function fetchStoreUpdatedByOptions(keyword: string) {
  return request.get<unknown, OptionItem[]>('/stores/updated-by-options', { params: { keyword } })
}

/** 新增门店 */
export async function createStore(data: StorePayload) {
  return request.post<unknown, StoreItem>('/stores', data)
}

/** 编辑门店 */
export async function updateStore(id: number, data: StorePayload) {
  return request.put<unknown, StoreItem>(`/stores/${id}`, data)
}

/** 删除门店 */
export async function deleteStore(id: number) {
  return request.delete<unknown, void>(`/stores/${id}`)
}

/** 查询门店已绑定的BD列表（含部门/职位/职级） */
export async function fetchStoreBds(storeId: number) {
  return request.get<unknown, StoreBdItem[]>(`/stores/${storeId}/bds`)
}

/** 新增绑定BD */
export async function addStoreBd(storeId: number, bdEmpId: string) {
  return request.post<unknown, StoreBdItem>(`/stores/${storeId}/bds`, { bdEmpId })
}

/** 解除绑定BD */
export async function removeStoreBd(storeId: number, bindId: number) {
  return request.delete<unknown, void>(`/stores/${storeId}/bds/${bindId}`)
}

/** 按集团ID（group_code）查询集团下门店已绑定的BD选项 */
export async function fetchStoreBdOptions(groupCode: string) {
  return request.get<unknown, OptionItem[]>('/stores/bd-options', { params: { groupCode } })
}

/* ==================== 門店金字招牌數據配置 ==================== */

/** 門店金字招牌數據配置 */
export interface StoreDataConfigPayload {
  /** 月訂單數 */
  monthlyOrders?: number
  /** 月復購訂單數據 */
  monthlyRepurchaseOrders?: number
  /** 月好評訂單數據 */
  monthlyPositiveOrders?: number
  /** 月訪問量 */
  monthlyVisits?: number
  /** 門店收藏數 */
  storeFavorites?: number
  /** 顧客數 */
  monthlyCustomers?: number
}

/** 查詢門店金字招牌數據配置 */
export async function fetchStoreDataConfig(storeId: number) {
  return request.get<unknown, StoreDataConfigPayload>(`/stores/${storeId}/data-config`)
}

/** 保存門店金字招牌數據配置 */
export async function updateStoreDataConfig(storeId: number, data: StoreDataConfigPayload) {
  return request.put<unknown, void>(`/stores/${storeId}/data-config`, data)
}
