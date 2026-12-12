/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 商家中台系统 · 第一阶段界面演示 Mock 数据
 * 商家入駐 / 未入駐商家 / 商家意見 / 集團權限 仍为演示数据（后续切片接入后端）；
 * 品牌庫与合同台账已接入真实接口，对应 Mock 已删除。
 */

/** 商家入駐条目（对应源系统「商家入駐」） */
export interface SettleMockItem {
  id: number
  /** 所屬品牌 */
  brand: string
  /** 業務頻道 */
  bizChannel: string
  /** 聯繫人 */
  contactName: string
  /** 聯繫電話 */
  contactPhone: string
  /** 門店名 */
  storeName: string
  /** 門店地址 */
  storeAddress: string
  /** 狀態（已入駐） */
  status: string
  /** 備註 */
  remark: string
  /** 操作人 */
  operator: string
  /** 操作時間 */
  operatedAt: string
}

export const MOCK_SETTLEMENTS: SettleMockItem[] = [
  {
    id: 1, brand: 'mFood', bizChannel: '美食外送', contactName: '陳志明', contactPhone: '853-6612 3388',
    storeName: '海灣茶餐廳（氹仔店）', storeAddress: '澳門氹仔舊城區地堡街 88 號', status: '已入駐',
    remark: '資料齊全，已簽合同', operator: '運營專員', operatedAt: '2026-06-01 10:20:00',
  },
  {
    id: 2, brand: '閃蜂', bizChannel: '團購到店', contactName: '李嘉欣', contactPhone: '853-6620 9911',
    storeName: '金牌燒味（新馬路店）', storeAddress: '澳門新馬路 120 號地下', status: '已入駐',
    remark: '待補登記證編號', operator: '運營主管', operatedAt: '2026-06-03 15:05:00',
  },
  {
    id: 3, brand: 'mFood', bizChannel: '超市百貨', contactName: '黃偉強', contactPhone: '853-6633 7722',
    storeName: '海灣手信（機場店）', storeAddress: '澳門國際機場客運大樓 1 層', status: '已入駐',
    remark: '機場店需額外牌照備案', operator: '運營專員', operatedAt: '2026-09-18 09:40:00',
  },
  {
    id: 4, brand: '金牌燒味', bizChannel: '美食外送、團購到店', contactName: '張美玲', contactPhone: '853-6688 5520',
    storeName: '金牌燒味（路環店）', storeAddress: '澳門路環市區海邊馬路 16 號', status: '已入駐',
    remark: '雙業務開通', operator: '運營主管', operatedAt: '2026-10-02 11:30:00',
  },
]

/** 未入駐商家条目（对应源系统「未入駐商家」） */
export interface UnsettledMockItem {
  id: number
  /** 集團ID */
  groupCode: string
  /** 集團名稱 */
  groupName: string
  /** 門店ID */
  storeCode: string
  /** 門店名稱 */
  storeName: string
  /** 所屬品牌 */
  brand: string
}

export const MOCK_UNSETTLED: UnsettledMockItem[] = [
  { id: 1, groupCode: 'GP20260001', groupName: '海灣餐飲集團', storeCode: 'ST20260011', storeName: '海灣茶餐廳（官也街店）', brand: 'mFood' },
  { id: 2, groupCode: 'GP20260001', groupName: '海灣餐飲集團', storeCode: 'ST20260012', storeName: '海灣茶餐廳（黑沙環店）', brand: '閃蜂' },
  { id: 3, groupCode: 'GP20260002', groupName: '金牌燒味集團', storeCode: 'ST20260021', storeName: '金牌燒味（議事亭店）', brand: '金牌燒味' },
  { id: 4, groupCode: 'GP20260003', groupName: '海灣手信集團', storeCode: 'ST20260031', storeName: '海灣手信（關閘店）', brand: '海灣手信' },
]

/** 商家意見条目（对应源系统「商家意見」） */
export interface FeedbackMockItem {
  id: number
  /** 集團ID */
  groupCode: string
  /** 集團名稱 */
  groupName: string
  /** 門店ID */
  storeCode: string
  /** 門店名稱 */
  storeName: string
  /** 所屬品牌 */
  brand: string
  /** 業務類型 */
  bizType: string
  /** 問題類型 */
  issueType: string
  /** 問題描述 */
  description: string
  /** 登錄端口 */
  loginPort: string
  /** app版本 */
  appVersion: string
  /** 聯繫人 */
  contactName: string
  /** 用户電話 */
  userPhone: string
  /** 狀態 */
  status: 'pending' | 'handled'
  /** 反饋時間 */
  feedbackAt: string
  /** 處理人（已處理時） */
  handledBy?: string
  /** 處理時間（已處理時） */
  handledAt?: string
}

export const MOCK_FEEDBACKS: FeedbackMockItem[] = [
  {
    id: 1, groupCode: 'GP20260001', groupName: '海灣餐飲集團', storeCode: 'ST20260001', storeName: '海灣茶餐廳（氹仔店）',
    brand: 'mFood', bizType: '美食外送', issueType: '結算對賬', description: '半月結賬單金額與訂單明細不一致，疑似漏計配送費',
    loginPort: '商家端 App', appVersion: '3.4.2', contactName: '陳志明', userPhone: '853-6612 3388',
    status: 'pending', feedbackAt: '2026-11-28 09:12:00',
  },
  {
    id: 2, groupCode: 'GP20260002', groupName: '金牌燒味集團', storeCode: 'ST20260021', storeName: '金牌燒味（新馬路店）',
    brand: '閃蜂', bizType: '團購到店', issueType: '商品上下架', description: '團購套餐上架後門店端看不到，提示審核中',
    loginPort: '商家端 Web', appVersion: '3.4.0', contactName: '李嘉欣', userPhone: '853-6620 9911',
    status: 'pending', feedbackAt: '2026-11-30 14:35:00',
  },
  {
    id: 3, groupCode: 'GP20260003', groupName: '海灣手信集團', storeCode: 'ST20260031', storeName: '海灣手信（機場店）',
    brand: 'mFood', bizType: '超市百貨', issueType: '門店資料', description: '門店營業時間修改後未同步到消費者端',
    loginPort: '商家端 App', appVersion: '3.3.8', contactName: '黃偉強', userPhone: '853-6633 7722',
    status: 'handled', feedbackAt: '2026-11-20 16:20:00', handledBy: '運營專員', handledAt: '2026-11-21 10:05:00',
  },
  {
    id: 4, groupCode: 'GP20260001', groupName: '海灣餐飲集團', storeCode: 'ST20260002', storeName: '海灣茶餐廳（路環店）',
    brand: '閃蜂', bizType: '團購到店', issueType: '核銷', description: '核銷碼掃描後提示已使用，但顧客未到店',
    loginPort: '商家端 App', appVersion: '3.4.2', contactName: '張美玲', userPhone: '853-6688 5520',
    status: 'handled', feedbackAt: '2026-11-25 11:48:00', handledBy: '運營主管', handledAt: '2026-11-25 15:30:00',
  },
]

/** 商家意見狀態 → 展示文案 */
export const FEEDBACK_STATUS_TEXT: Record<FeedbackMockItem['status'], string> = {
  pending: '待處理',
  handled: '已處理',
}

/** 集團權限（運營主管）角色条目 */
export interface RoleMockItem {
  id: number
  /** 角色名稱 */
  roleName: string
  /** 創建時間 */
  createdAt: string
  /** 關聯人數 */
  userCount: number
  /** 默認授權 */
  defaultAuth: string
  /** 狀態 */
  status: 'enabled' | 'disabled'
  /** 描述 */
  description: string
}

export const MOCK_ROLES: RoleMockItem[] = [
  { id: 1, roleName: '集團運營主管', createdAt: '2026-06-01 10:00:00', userCount: 6, defaultAuth: '集團管理 / 門店管理 / 合同管理', status: 'enabled', description: '集團側全量運營權限，可管理門店與合同' },
  { id: 2, roleName: '門店店长', createdAt: '2026-06-01 10:05:00', userCount: 18, defaultAuth: '門店基礎信息管理', status: 'enabled', description: '僅可維護本門店基礎信息' },
  { id: 3, roleName: '財務對賬專員', createdAt: '2026-08-12 09:30:00', userCount: 4, defaultAuth: '合同管理（只讀）', status: 'enabled', description: '查看合同與結算對賬，不可終止合同' },
  { id: 4, roleName: '品牌運營專員', createdAt: '2026-09-20 14:15:00', userCount: 2, defaultAuth: '集團門店品牌庫管理', status: 'disabled', description: '歷史角色，已停用' },
]

/** 集團權限角色狀態 → 展示文案 */
export const ROLE_STATUS_TEXT: Record<RoleMockItem['status'], string> = {
  enabled: '啓用',
  disabled: '停用',
}
