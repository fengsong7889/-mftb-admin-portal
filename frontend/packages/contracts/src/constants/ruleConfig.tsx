/**
 * 通用系統規則配置定義
 *
 * 所有業務規則集中在此定義，UI 從配置自動渲染。
 * 新增/修改規則只需改動本文件，無需改動頁面組件。
 */
import {
  ShoppingCartOutlined,
  GiftOutlined,
  SafetyCertificateOutlined,
  OrderedListOutlined,
  ThunderboltOutlined,
  ClockCircleOutlined,
} from '@ant-design/icons'
import type { ReactNode } from 'react'

/* ==================== 類型定義 ==================== */

export type RuleValueType = 'switch' | 'number' | 'select' | 'text' | 'table'

export interface RuleItem {
  /** 唯一標識 */
  key: string
  /** 顯示名稱 */
  label: string
  /** 規則說明 */
  description?: string
  /** 控件類型 */
  type: RuleValueType
  /** 當前值（運行時由 Hook 注入） */
  value: unknown
  /** 默認值 */
  defaultValue: unknown
  /** 單位（如「天」「元」「次」） */
  unit?: string
  /** number 類型最小值 */
  min?: number
  /** number 類型最大值 */
  max?: number
  /** select 類型選項 */
  options?: { label: string; value: string | number }[]
  /** 子分組（用於在分組內再按維度歸類，如廣告類型） */
  subGroup?: string
  /** 互斥分組（同組內只能開啟一個 switch，開啟一個自動關閉其它） */
  mutexGroup?: string
  /** 備註（用於 table 類型的補充說明） */
  remark?: string
  /** 日期格式（用於 table 類型的編號規則：'YYYYMMDD' | 'YYMM' | ''） */
  dateFormat?: string
  /** 觸發菜單（用於 table 類型的編號規則，展示該業務在哪個菜單觸發） */
  menu?: string
  /**
   * 序号起始口径（用於編號生成規則）：1=首號即 0…01；0/undefined=表內從 1 計數但編号從 0000 起。
   * <p>示例必须按它算：BizSeqService 对 seq_start=1 直接用表内值，不反映进来就会把
   * 「每日從 01 起」的 XQSP 展成 00，让配置页与实际发号对不上。
   */
  seqStart?: number
}

/**
 * 编号首号示例（由前缀 / 日期格式 / 序号位数 / 起始口径推导）。
 *
 * <p>为什么不是统一补零：{@code BizSeqService} 的口径是 seq_start=0 时表内从 1 计数但编号
 * 从 0000 起；seq_start=1 时直接用表内值，首号就是 0…01。一律补零会把 XQSP 这种
 * 「每日從 01 起」的规则展成 00，让「編號生成規則」页与实际发号两套口径。
 *
 * <p>位数是**最少**位数：超过 99/9999 时自然扩位，不截断也不循环复用，所这里用 padStart
 * 而不是固定截位。
 *
 * @param prefix   编号前缀；'-' 表示人工编码等不适用场景，返回空串
 * @param dateFormat YYYYMMDD / YYYYMM / YYMM / 空=无日期维度
 * @param seqLength 序号最少位数
 * @param seqStart  起始口径（1=首號 01；0/undefined=首號 00…0）
 */
export function formatSeqExample(
  prefix: string,
  dateFormat?: string,
  seqLength?: number,
  seqStart?: number,
): string {
  if (prefix === '-') return ''
  const first = seqStart != null && seqStart >= 1 ? seqStart : 0
  const seq = seqLength ? String(first).padStart(seqLength, '0') : '0000'
  const datePart = dateFormat === 'YYYYMMDD' ? '20260812'
    : dateFormat === 'YYYYMM' ? '202608'
    : dateFormat === 'YYMM' ? '2608'
    : ''
  return `${prefix}${datePart}${seq}`
}

export interface RuleGroup {
  /** 分組標識 */
  key: string
  /** 分組標題 */
  title: string
  /** 分組圖標 */
  icon: ReactNode
  /** 主題色 */
  color: string
  /** 分組說明 */
  description: string
  /** 規則列表 */
  rules: RuleItem[]
  /** 渲染類型（默認逐行渲染，table 為表格展示） */
  type?: RuleValueType
}

/* ==================== 默認規則定義 ==================== */

/** 生成某廣告類型的 4 個互斥支付方式規則（同類型內互斥） */
function paymentModeRules(subGroup: string): RuleItem[] {
  const mutex = `payment_mode_${subGroup}`
  return [
    {
      key: `payment_${subGroup}_promo_only`,
      label: '僅支持推廣金支付',
      description: '開啟後，訂單結算只展示推廣金模塊',
      type: 'switch', value: false, defaultValue: false, mutexGroup: mutex, subGroup,
    },
    {
      key: `payment_${subGroup}_gift_only`,
      label: '僅支持贈送天數支付',
      description: '開啟後，訂單結算只展示贈送天數模塊',
      type: 'switch', value: false, defaultValue: false, mutexGroup: mutex, subGroup,
    },
    {
      key: `payment_${subGroup}_mixed`,
      label: '支持混合支付',
      description: '開啟後，推廣金與贈送天數兩個模塊都展示',
      type: 'switch', value: true, defaultValue: true, mutexGroup: mutex, subGroup,
    },
    {
      key: `payment_${subGroup}_switchable`,
      label: '支持切換推廣金和贈送天數支付',
      description: '開啟後，用戶可自己切換選擇其中一種來支付',
      type: 'switch', value: false, defaultValue: false, mutexGroup: mutex, subGroup,
    },
  ]
}

/**
 * 餐段時段時間窗（全系統公共配置，不屬於廣告域）。
 * <p>
 * 廣告購買與推廣狀態判定、商家主營時段等所有涉及時段的地方都讀這裡；
 * 改這裡等於改全系統時段口徑，後端訂單狀態判定需同步（第二階段）。
 * 值格式 HH:mm-HH:mm，跨零點寫成 21:00-05:00。
 */
const MEAL_SLOT_RULES: RuleItem[] = [
  { key: 'meal_slot_breakfast_range', label: '早餐時段', description: '全系統時段顯示與推廣狀態判定都取此值；格式 HH:mm-HH:mm', type: 'text', value: '06:00-10:00', defaultValue: '06:00-10:00' },
  { key: 'meal_slot_lunch_range', label: '午餐時段', description: '全系統時段顯示與推廣狀態判定都取此值；格式 HH:mm-HH:mm', type: 'text', value: '10:00-13:00', defaultValue: '10:00-13:00' },
  { key: 'meal_slot_afternoon_range', label: '下午茶時段', description: '全系統時段顯示與推廣狀態判定都取此值；格式 HH:mm-HH:mm', type: 'text', value: '13:00-17:00', defaultValue: '13:00-17:00' },
  { key: 'meal_slot_dinner_range', label: '晚餐時段', description: '全系統時段顯示與推廣狀態判定都取此值；格式 HH:mm-HH:mm', type: 'text', value: '17:00-21:00', defaultValue: '17:00-21:00' },
  { key: 'meal_slot_supper_range', label: '宵夜時段', description: '全系統時段顯示與推廣狀態判定都取此值；格式 HH:mm-HH:mm（跨零點寫 21:00-05:00）', type: 'text', value: '21:00-24:00', defaultValue: '21:00-24:00' },
]

/** 廣告銷售規則（支付方式按廣告類型獨立配置） */
const AD_SALES_RULES: RuleItem[] = [
  ...paymentModeRules('revival'),
  ...paymentModeRules('popular_merchant'),
  ...paymentModeRules('golden_signboard'),
  ...paymentModeRules('traffic_ad'),
  {
    key: 'payment_traffic_gift_day_value',
    label: '投流廣告贈送曝光次數抵扣單價',
    description: '投流廣告按曝光計價：1 個贈送名額 = 1 次曝光，此單價僅作後端兜底折算，實際抵扣以訂單曝光折算單價為準',
    type: 'number',
    value: 0.05,
    defaultValue: 0.05,
    unit: 'MOP/次',
    min: 0,
    max: 100,
    subGroup: 'traffic_ad',
  },
  {
    key: 'ad_click_cart_lock_seconds',
    label: '廣告點擊加購鎖定時長',
    description: '廣告銷售所有廣告點擊加購後鎖定的秒數，鎖定期間內不可重複加購',
    type: 'number',
    value: 60,
    defaultValue: 60,
    unit: '秒',
    min: 1,
    max: 3600,
  },
]

/** 贈送管理規則（按廣告類型獨立配置） */
const GIFT_MANAGEMENT_RULES: RuleItem[] = [
  /* ── 到期提醒（全局） ── */
  {
    key: 'gift_expire_remind_days',
    label: '到期提醒天數',
    description: '距離贈送到期≤此天數時，在贈送明細頁顯示紅色脈沖提醒',
    type: 'number',
    value: 15,
    defaultValue: 15,
    unit: '天',
    min: 1,
    max: 90,
  },
  {
    key: 'gift_expire_remind_frequency',
    label: '到期提醒頻率',
    description: '梯度提醒天數，以逗號分隔。例如：15,7,1 表示距離到期前 15、7、1 天各推送一次消息到系統鈴鐺',
    type: 'text',
    value: '15,7,1',
    defaultValue: '15,7,1',
  },
  /* ── 新店廣告 ── */
  {
    key: 'gift_limit_new_store',
    label: '限制天數',
    description: '新店廣告單次贈送最多天數，0 = 不限',
    type: 'number',
    value: 30,
    defaultValue: 30,
    unit: '天',
    min: 0,
    max: 365,
    subGroup: 'new_store',
  },
  {
    key: 'gift_approval_new_store',
    label: '是否需要審批',
    description: '新店廣告贈送是否需上級審批後生效',
    type: 'switch',
    value: true,
    defaultValue: true,
    subGroup: 'new_store',
  },
  /* ── 盤活復蘇 ── */
  {
    key: 'gift_limit_revival',
    label: '限制天數',
    description: '盤活復蘇單次贈送最多天數，0 = 不限',
    type: 'number',
    value: 30,
    defaultValue: 30,
    unit: '天',
    min: 0,
    max: 365,
    subGroup: 'revival',
  },
  {
    key: 'gift_approval_revival',
    label: '是否需要審批',
    description: '盤活復蘇贈送是否需上級審批後生效',
    type: 'switch',
    value: true,
    defaultValue: true,
    subGroup: 'revival',
  },
  /* ── 人氣商家 ── */
  {
    key: 'gift_limit_popular_merchant',
    label: '限制天數',
    description: '人氣商家單次贈送最多天數，0 = 不限',
    type: 'number',
    value: 30,
    defaultValue: 30,
    unit: '天',
    min: 0,
    max: 365,
    subGroup: 'popular_merchant',
  },
  {
    key: 'gift_approval_popular_merchant',
    label: '是否需要審批',
    description: '人氣商家贈送是否需上級審批後生效',
    type: 'switch',
    value: true,
    defaultValue: true,
    subGroup: 'popular_merchant',
  },
  /* ── 金字招牌 ── */
  {
    key: 'gift_limit_golden_signboard',
    label: '限制天數',
    description: '金字招牌單次贈送最多天數，0 = 不限',
    type: 'number',
    value: 30,
    defaultValue: 30,
    unit: '天',
    min: 0,
    max: 365,
    subGroup: 'golden_signboard',
  },
  {
    key: 'gift_approval_golden_signboard',
    label: '是否需要審批',
    description: '金字招牌贈送是否需上級審批後生效',
    type: 'switch',
    value: true,
    defaultValue: true,
    subGroup: 'golden_signboard',
  },
  /* ── 投流廣告 ── */
  {
    key: 'gift_limit_traffic_ad',
    label: '限制曝光次數',
    description: '投流廣告單次贈送最多曝光次數，0 = 不限',
    type: 'number',
    value: 100000,
    defaultValue: 100000,
    unit: '次',
    min: 0,
    max: 10000000,
    subGroup: 'traffic_ad',
  },
  {
    key: 'gift_approval_traffic_ad',
    label: '是否需要審批',
    description: '投流廣告贈送是否需上級審批後生效',
    type: 'switch',
    value: true,
    defaultValue: true,
    subGroup: 'traffic_ad',
  },
]

/** 系統安全規則（管理員配置） */
const SYSTEM_SECURITY_RULES: RuleItem[] = [
  {
    key: 'session_idle_timeout_minutes',
    label: '空閒超時自動退出',
    description: '系統無任何操作超過設定時長後，將自動強制退出登錄',
    type: 'select',
    value: 60,
    defaultValue: 60,
    unit: '分鐘',
    options: [
      { label: '15 分鐘', value: 15 },
      { label: '30 分鐘', value: 30 },
      { label: '1 小時', value: 60 },
      { label: '2 小時', value: 120 },
      { label: '3 小時', value: 180 },
      { label: '6 小時', value: 360 },
      { label: '8 小時', value: 480 },
    ],
  },
]

/** 算法配置規則（控制算法參數模塊的顯示/隱藏） */
const ALGORITHM_CONFIG_RULES: RuleItem[] = [
  {
    key: 'organic_traffic_show_dimension_weight',
    label: '自然流量 — 維度權重與計算配置',
    description: '關閉後，自然流量算法參數頁面將隱藏維度權重統計卡與維度權重配置區，僅展示商業維度、店鋪維度、平台維度三個維度的評分項配置',
    type: 'switch',
    value: true,
    defaultValue: true,
  },
]

/* ==================== 分組配置 ==================== */

/** 默認規則分組（含默認值） */
export const DEFAULT_RULE_GROUPS: RuleGroup[] = [
  {
    key: 'ad_sales',
    title: '廣告銷售規則',
    icon: <ShoppingCartOutlined />,
    color: '#E8720C',
    description: '廣告投放與費用結算相關規則',
    rules: AD_SALES_RULES,
  },
  {
    key: 'gift_management',
    title: '贈送管理規則',
    icon: <GiftOutlined />,
    color: '#52C41A',
    description: '推廣贈送按廣告類型獨立配置上限與審批規則',
    rules: GIFT_MANAGEMENT_RULES,
  },
  {
    key: 'system_security',
    title: '系統安全規則',
    icon: <SafetyCertificateOutlined />,
    color: '#722ED1',
    description: '會話安全與空閒超時相關規則（僅管理員可配置）',
    rules: SYSTEM_SECURITY_RULES,
  },
  {
    key: 'algorithm_config',
    title: '算法配置規則',
    icon: <ThunderboltOutlined />,
    color: '#FA8C16',
    description: '控制算法參數頁面中高級配置模塊的顯示與隱藏',
    rules: ALGORITHM_CONFIG_RULES,
  },
  {
    key: 'meal_slot',
    title: '時段配置',
    icon: <ClockCircleOutlined />,
    color: '#13C2C2',
    description: '全系統餐段時段的公共配置：廣告購買與推廣狀態判定、商家主營時段等所有涉及時段的地方都讀這裡',
    rules: MEAL_SLOT_RULES,
  },
  {
    key: 'id_generation',
    title: '編號生成規則',
    icon: <OrderedListOutlined />,
    color: '#1890FF',
    description: '後端 BizSeqService 統一管理，支持調整前綴與序號規則',
    type: 'table' as RuleValueType,
    rules: [
      /* ── 商戶集團管理（原門店管理） ── */
      { key: 'merchant_group', label: '集團ID', type: 'table', value: 'JT', defaultValue: 'JT', dateFormat: '', min: 6, max: 6, unit: 'JT000001', remark: '{prefix} + {n}位自增序號（取表內最大序號+1）', menu: '商戶集團管理' },
      { key: 'store', label: '門店ID', type: 'table', value: 'MD', defaultValue: 'MD', dateFormat: '', min: 6, max: 6, unit: 'MD000001', remark: '{prefix} + {n}位固定序號（無日期維度，全局自增）', menu: '商戶集團管理' },
      /* ── 算法庫 ── */
      { key: 'algo_star', label: '無敵星星算法ID', type: 'table', value: 'SFWD', defaultValue: 'SFWD', dateFormat: 'YYYYMMDD', min: 3, max: 3, unit: 'SFWD20260812000', remark: '{prefix} + YYYYMMDD + {n}位自增序號', menu: '算法庫' },
      { key: 'algo_new_store', label: '新店廣告算法ID', type: 'table', value: 'SFXD', defaultValue: 'SFXD', dateFormat: 'YYYYMMDD', min: 3, max: 3, unit: 'SFXD20260812000', remark: '{prefix} + YYYYMMDD + {n}位自增序號', menu: '算法庫' },
      { key: 'algo_revive', label: '盤活復蘇算法ID', type: 'table', value: 'SFPH', defaultValue: 'SFPH', dateFormat: 'YYYYMMDD', min: 3, max: 3, unit: 'SFPH20260812000', remark: '{prefix} + YYYYMMDD + {n}位自增序號', menu: '算法庫' },
      { key: 'algo_traffic', label: '投流廣告算法ID', type: 'table', value: 'SFTL', defaultValue: 'SFTL', dateFormat: 'YYYYMMDD', min: 3, max: 3, unit: 'SFTL20260812000', remark: '{prefix} + YYYYMMDD + {n}位自增序號', menu: '算法庫' },
      { key: 'algo_exclusive', label: '聯盟商家算法ID', type: 'table', value: 'SFDJ', defaultValue: 'SFDJ', dateFormat: 'YYYYMMDD', min: 3, max: 3, unit: 'SFDJ20260812000', remark: '{prefix} + YYYYMMDD + {n}位自增序號', menu: '算法庫' },
      { key: 'algo_guess', label: '猜你喜歡算法ID', type: 'table', value: 'SFXH', defaultValue: 'SFXH', dateFormat: 'YYYYMMDD', min: 3, max: 3, unit: 'SFXH20260812000', remark: '{prefix} + YYYYMMDD + {n}位自增序號', menu: '算法庫' },
      { key: 'algo_organic', label: '自然流量算法ID', type: 'table', value: 'SFZR', defaultValue: 'SFZR', dateFormat: 'YYYYMMDD', min: 3, max: 3, unit: 'SFZR20260812000', remark: '{prefix} + YYYYMMDD + {n}位自增序號', menu: '算法庫' },
      { key: 'algo_brand', label: '品牌商家算法ID', type: 'table', value: 'SFPP', defaultValue: 'SFPP', dateFormat: 'YYYYMMDD', min: 3, max: 3, unit: 'SFPP20260812000', remark: '{prefix} + YYYYMMDD + {n}位自增序號', menu: '算法庫' },
      { key: 'algo_signboard', label: '金字招牌算法ID', type: 'table', value: 'SFJZ', defaultValue: 'SFJZ', dateFormat: 'YYYYMMDD', min: 3, max: 3, unit: 'SFJZ20260812000', remark: '{prefix} + YYYYMMDD + {n}位自增序號', menu: '算法庫' },
      /* ── 瀑布流配置 ── */
      { key: 'config_waterfall', label: '瀑布流策略', type: 'table', value: 'PB', defaultValue: 'PB', dateFormat: 'YYYYMMDD', min: 3, max: 3, unit: 'PB20260812000', remark: '{prefix} + YYYYMMDD + {n}位自增序號', menu: '瀑布流配置' },
      /* ── 廣告銷售 ── */
      { key: 'ad_order_star', label: '無敵星星訂單', type: 'table', value: 'DDWD', defaultValue: 'DDWD', dateFormat: 'YYYYMMDD', min: 4, max: 4, unit: 'DDWD202608120001', remark: '{prefix} + YYYYMMDD + {n}位自增序號', menu: '廣告銷售' },
      { key: 'ad_order_new_store', label: '新店廣告訂單', type: 'table', value: 'DDXD', defaultValue: 'DDXD', dateFormat: 'YYYYMMDD', min: 4, max: 4, unit: 'DDXD202608120001', remark: '{prefix} + YYYYMMDD + {n}位自增序號', menu: '廣告銷售' },
      { key: 'ad_order_revive', label: '盤活復蘇訂單', type: 'table', value: 'DDPH', defaultValue: 'DDPH', dateFormat: 'YYYYMMDD', min: 4, max: 4, unit: 'DDPH202608120001', remark: '{prefix} + YYYYMMDD + {n}位自增序號', menu: '廣告銷售' },
      { key: 'ad_order_traffic', label: '投流廣告訂單', type: 'table', value: 'DDLL', defaultValue: 'DDLL', dateFormat: 'YYYYMMDD', min: 4, max: 4, unit: 'DDLL202608120001', remark: '{prefix} + YYYYMMDD + {n}位自增序號', menu: '廣告銷售' },
      { key: 'ad_order_popular', label: '人氣商家訂單', type: 'table', value: 'DDRQ', defaultValue: 'DDRQ', dateFormat: 'YYYYMMDD', min: 4, max: 4, unit: 'DDRQ202608120001', remark: '{prefix} + YYYYMMDD + {n}位自增序號', menu: '廣告銷售' },
      { key: 'ad_order_signboard', label: '金字招牌訂單', type: 'table', value: 'DDZP', defaultValue: 'DDZP', dateFormat: 'YYYYMMDD', min: 4, max: 4, unit: 'DDZP202608120000', remark: '{prefix} + YYYYMMDD + {n}位自增序號', menu: '廣告銷售' },
      { key: 'config_pricing_star', label: '無敵星星定價', type: 'table', value: 'DJWD', defaultValue: 'DJWD', dateFormat: 'YYYYMMDD', min: 3, max: 3, unit: 'DJWD20260812000', remark: '{prefix} + YYYYMMDD + {n}位自增序號', menu: '銷售定價' },
      { key: 'config_pricing_hot', label: '人氣商家定價', type: 'table', value: 'DJRQ', defaultValue: 'DJRQ', dateFormat: 'YYYYMMDD', min: 3, max: 3, unit: 'DJRQ20260812000', remark: '{prefix} + YYYYMMDD + {n}位自增序號', menu: '銷售定價' },
      { key: 'config_pricing_revive', label: '盤活復蘇定價', type: 'table', value: 'DJPH', defaultValue: 'DJPH', dateFormat: 'YYYYMMDD', min: 3, max: 3, unit: 'DJPH20260812000', remark: '{prefix} + YYYYMMDD + {n}位自增序號', menu: '銷售定價' },
      { key: 'config_pricing_signboard', label: '金字招牌定價', type: 'table', value: 'DJZP', defaultValue: 'DJZP', dateFormat: 'YYYYMMDD', min: 3, max: 3, unit: 'DJZP20260812000', remark: '{prefix} + YYYYMMDD + {n}位自增序號', menu: '銷售定價' },
      { key: 'config_pricing_traffic', label: '投流廣告定價', type: 'table', value: 'DJTL', defaultValue: 'DJTL', dateFormat: 'YYYYMMDD', min: 3, max: 3, unit: 'DJTL20260812000', remark: '{prefix} + YYYYMMDD + {n}位自增序號', menu: '銷售定價' },
      /* ── 推廣贈送 ── */
      { key: 'gift_new_store', label: '新店廣告贈送ID', type: 'table', value: 'XDZS', defaultValue: 'XDZS', dateFormat: 'YYYYMMDD', min: 4, max: 4, unit: 'XDZS202608120000', remark: '{prefix} + YYYYMMDD + {n}位自增序號', menu: '推廣贈送' },
      { key: 'gift_popular', label: '人氣商家贈送ID', type: 'table', value: 'RQZS', defaultValue: 'RQZS', dateFormat: 'YYYYMMDD', min: 4, max: 4, unit: 'RQZS202608120000', remark: '{prefix} + YYYYMMDD + {n}位自增序號', menu: '推廣贈送' },
      { key: 'gift_revive', label: '盤活復蘇贈送ID', type: 'table', value: 'PHZS', defaultValue: 'PHZS', dateFormat: 'YYYYMMDD', min: 4, max: 4, unit: 'PHZS202608120000', remark: '{prefix} + YYYYMMDD + {n}位自增序號', menu: '推廣贈送' },
      { key: 'gift_signboard', label: '金字招牌贈送ID', type: 'table', value: 'JZZS', defaultValue: 'JZZS', dateFormat: 'YYYYMMDD', min: 4, max: 4, unit: 'JZZS202608120000', remark: '{prefix} + YYYYMMDD + {n}位自增序號', menu: '推廣贈送' },
      { key: 'gift_traffic', label: '投流廣告贈送ID', type: 'table', value: 'TLZS', defaultValue: 'TLZS', dateFormat: 'YYYYMMDD', min: 4, max: 4, unit: 'TLZS202608120000', remark: '{prefix} + YYYYMMDD + {n}位自增序號', menu: '推廣贈送' },
      /* ── 批次查詢 ── */
      { key: 'batch_recharge', label: '充值批次', type: 'table', value: 'CZPC', defaultValue: 'CZPC', dateFormat: 'YYYYMMDD', min: 4, max: 4, unit: 'CZPC202608120000', remark: '{prefix} + YYYYMMDD + {n}位自增序號', menu: '批次查詢' },
      { key: 'batch_transfer', label: '轉賬批次', type: 'table', value: 'ZZPC', defaultValue: 'ZZPC', dateFormat: 'YYYYMMDD', min: 4, max: 4, unit: 'ZZPC202608120000', remark: '{prefix} + YYYYMMDD + {n}位自增序號', menu: '批次查詢' },
      { key: 'batch_merge', label: '合併批次', type: 'table', value: 'HBPC', defaultValue: 'HBPC', dateFormat: 'YYYYMMDD', min: 4, max: 4, unit: 'HBPC202608120000', remark: '{prefix} + YYYYMMDD + {n}位自增序號', menu: '批次查詢' },
      /* ── 明細查詢 ── */
      { key: 'detail', label: '交易明細編號', type: 'table', value: 'MX', defaultValue: 'MX', dateFormat: 'YYYYMMDD', min: 6, max: 6, unit: 'MX20260812000000', remark: '{prefix} + YYYYMMDD + {n}位自增序號', menu: '明細查詢' },
      /* ── 欠款對賬 ── */
      { key: 'debt', label: '欠款單編號', type: 'table', value: 'QK', defaultValue: 'QK', dateFormat: 'YYYYMMDD', min: 5, max: 5, unit: 'QK2026081200000', remark: '{prefix} + YYYYMMDD + {n}位自增序號', menu: '欠款對賬' },
      /* ── 審批中心 ── */
      { key: 'recharge', label: '充值流程編號', type: 'table', value: 'CZ', defaultValue: 'CZ', dateFormat: 'YYYYMMDD', min: 4, max: 4, unit: 'CZ202608120000', remark: '{prefix} + YYYYMMDD + {n}位自增序號', menu: '審批中心' },
      { key: 'deduct', label: '扣款流程編號', type: 'table', value: 'KK', defaultValue: 'KK', dateFormat: 'YYYYMMDD', min: 4, max: 4, unit: 'KK202608120000', remark: '{prefix} + YYYYMMDD + {n}位自增序號', menu: '審批中心' },
      { key: 'transfer', label: '轉賬流程編號', type: 'table', value: 'ZZ', defaultValue: 'ZZ', dateFormat: 'YYYYMMDD', min: 4, max: 4, unit: 'ZZ202608120000', remark: '{prefix} + YYYYMMDD + {n}位自增序號', menu: '審批中心' },
      { key: 'merge', label: '合併流程編號', type: 'table', value: 'HB', defaultValue: 'HB', dateFormat: 'YYYYMMDD', min: 4, max: 4, unit: 'HB202608120000', remark: '{prefix} + YYYYMMDD + {n}位自增序號', menu: '審批中心' },
      { key: 'gift_approval', label: '贈送流程編號', type: 'table', value: 'ZS', defaultValue: 'ZS', dateFormat: 'YYYYMMDD', min: 4, max: 4, unit: 'ZS202608120000', remark: '{prefix} + YYYYMMDD + {n}位自增序號', menu: '審批中心' },
      { key: 'ai_access_request', label: 'AI申請流程編號', type: 'table', value: 'AI', defaultValue: 'AI', dateFormat: 'YYYYMMDD', min: 4, max: 4, unit: 'AI202608120000', remark: '{prefix} + YYYYMMDD + {n}位自增序號', menu: '審批中心' },
      { key: 'eam_purchase_request', label: '採購申請流程編號', type: 'table', value: 'CG', defaultValue: 'CG', dateFormat: 'YYYYMMDD', min: 4, max: 4, unit: 'CG202609110001', remark: '{prefix} + YYYYMMDD + {n}位自增序號', menu: '審批中心' },
      { key: 'eam_purchase_order', label: '採購訂單編號', type: 'table', value: 'DDCG', defaultValue: 'DDCG', dateFormat: 'YYYYMMDD', min: 4, max: 4, unit: 'DDCG202609140000', remark: '{prefix} + YYYYMMDD + {n}位自增序號', menu: '物資管理-採購執行' },
      { key: 'eam_inbound_batch', label: '驗收入庫批次編號', type: 'table', value: 'IB', defaultValue: 'IB', dateFormat: 'YYYYMMDD', min: 4, max: 4, unit: 'IB202609160000', remark: '{prefix} + YYYYMMDD + {n}位自增序號', menu: '物資管理-驗收入庫' },
      { key: 'eam_asset', label: '資產編號', type: 'table', value: 'TB', defaultValue: 'TB', dateFormat: '', min: 4, max: 4, unit: 'TB-ZH-0101-0001', remark: '{品牌编碼}-{倉庫编碼}-{分類碼}-{n}位分類內自增序號', menu: '物資管理-資產台賬' },
      { key: 'eam_consumable_item', label: '耗材編碼', type: 'table', value: 'HC', defaultValue: 'HC', dateFormat: '', min: 6, max: 6, unit: 'HC000001', remark: '{prefix} + {n}位數字自增（全局自增）', menu: '物資管理-耗材檔案' },
      { key: 'eam_consumable_claim', label: '耗材領用單號', type: 'table', value: 'HCLY', defaultValue: 'HCLY', dateFormat: 'YYYYMMDD', min: 4, max: 4, unit: 'HCLY202609180000', remark: '{prefix} + YYYYMMDD + {n}位自增序號', menu: '物資管理-耗材領用' },
      { key: 'eam_inventory', label: '盤點任務編號', type: 'table', value: 'PD', defaultValue: 'PD', dateFormat: 'YYYYMMDD', min: 4, max: 4, unit: 'PD202609190000', remark: '{prefix} + YYYYMMDD + {n}位自增序號', menu: '物資管理-盤點資產' },
      { key: 'eam_loss', label: '遺失編號', type: 'table', value: 'YS', defaultValue: 'YS', dateFormat: 'YYYYMMDD', min: 4, max: 4, unit: 'YS202609210000', remark: '{prefix} + YYYYMMDD + {n}位自增序號', menu: '物資管理-遺失資產' },
      { key: 'eam_scrap', label: '報廢編號', type: 'table', value: 'BF', defaultValue: 'BF', dateFormat: 'YYYYMMDD', min: 4, max: 4, unit: 'BF202609210000', remark: '{prefix} + YYYYMMDD + {n}位自增序號', menu: '物資管理-報廢資產' },
      { key: 'workflow_config', label: '流程配置ID', type: 'table', value: 'LC', defaultValue: 'LC', dateFormat: '', min: 5, max: 5, unit: 'LC00001', remark: '{prefix} + {n}位自增序號（全局自增）', menu: '審批中心' },
      /* ── 員工管理 ── */
      { key: 'employee_no', label: '工號', type: 'table', value: 'MF', defaultValue: 'MF', dateFormat: '', min: 5, max: 5, unit: 'MF00001', remark: '{prefix} + {n}位自增序號（全局自增）', menu: '員工管理' },
      /* ── 組織管理 ── */
      { key: 'dept_code', label: '部門編碼', type: 'table', value: 'BM', defaultValue: 'BM', dateFormat: '', min: 5, max: 5, unit: 'BM00001', remark: '{prefix} + {n}位自增序號（全局自增）', menu: '組織管理' },
      /* ── 職位管理 ── */
      { key: 'position_id', label: '職位ID', type: 'table', value: 'ZW', defaultValue: 'ZW', dateFormat: '', min: 5, max: 5, unit: 'ZW00001', remark: '{prefix} + {n}位自增序號（全局自增）', menu: '職位管理' },
      /* ── 模型授權管理 ── */
      { key: 'ai_dept_model_auth', label: '部門模型權控', type: 'table', value: 'BMMX', defaultValue: 'BMMX', dateFormat: 'YYYYMMDD', min: 3, max: 3, unit: 'BMMX20260812000', remark: '{prefix} + YYYYMMDD + {n}位自增序號', menu: '模型授權管理' },
      { key: 'ai_emp_pos_model_auth', label: '員工模型權控-按職位', type: 'table', value: 'ZWMX', defaultValue: 'ZWMX', dateFormat: 'YYYYMMDD', min: 3, max: 3, unit: 'ZWMX20260812000', remark: '{prefix} + YYYYMMDD + {n}位自增序號', menu: '模型授權管理' },
      { key: 'ai_emp_role_model_auth', label: '員工模型權控-按角色', type: 'table', value: 'JSMX', defaultValue: 'JSMX', dateFormat: 'YYYYMMDD', min: 3, max: 3, unit: 'JSMX20260812000', remark: '{prefix} + YYYYMMDD + {n}位自增序號', menu: '模型授權管理' },
      /* ── 配額管理 ── */
      { key: 'ai_dept_quota', label: '部門額度', type: 'table', value: 'BMED', defaultValue: 'BMED', dateFormat: 'YYYYMMDD', min: 3, max: 3, unit: 'BMED20260812000', remark: '{prefix} + YYYYMMDD + {n}位自增序號', menu: '配額管理' },
      { key: 'ai_emp_pos_quota', label: '員工額度-按職位', type: 'table', value: 'ZWED', defaultValue: 'ZWED', dateFormat: 'YYYYMM', min: 3, max: 3, unit: 'ZWED202608000', remark: '{prefix} + YYYYMM + {n}位自增序號', menu: '配額管理' },
      { key: 'ai_emp_role_quota', label: '員工額度-按角色', type: 'table', value: 'JSED', defaultValue: 'JSED', dateFormat: 'YYYYMMDD', min: 3, max: 3, unit: 'JSED20260812000', remark: '{prefix} + YYYYMMDD + {n}位自增序號', menu: '配額管理' },
      /* ── AI智能中心 ── */
      { key: 'ai_conversation', label: '對話編號', type: 'table', value: 'DH', defaultValue: 'DH', dateFormat: 'YYYYMMDD', min: 5, max: 5, unit: 'DH2026090700001', remark: '{prefix} + YYYYMMDD + {n}位自增序號', menu: 'AI智能中心' },
      /* ── 物資管理（EAM）── 基礎配置 / 供應商管理 ── */
      { key: 'eam_category_l1', label: '資產分類編碼-一級', type: 'table', value: '-', defaultValue: '-', dateFormat: '', min: 2, max: 2, unit: '01', remark: '2位數字自增，同級最大序號+1（如 01、02、03）', menu: '物資管理-基礎數據' },
      { key: 'eam_category_l2', label: '資產分類編碼-二級', type: 'table', value: '-', defaultValue: '-', dateFormat: '', min: 2, max: 2, unit: '01-01', remark: '父編碼 +「-」+ 2位數字自增（如 01-01、01-02）', menu: '物資管理-基礎數據' },
      { key: 'eam_category_l3', label: '資產分類編碼-三級', type: 'table', value: '-', defaultValue: '-', dateFormat: '', min: 2, max: 2, unit: '01-01-01', remark: '父編碼 +「-」+ 2位數字自增（如 01-01-01、01-01-02）', menu: '物資管理-基礎數據' },
      { key: 'eam_location_warehouse', label: '倉庫編碼', type: 'table', value: '', defaultValue: '', dateFormat: '', min: 1, max: 10, unit: 'M', remark: '人工手動輸入編碼（如 M、T、Z），無固定格式', menu: '物資管理-基礎數據' },
      { key: 'eam_supplier_code', label: '供應商編碼', type: 'table', value: 'CGSJ', defaultValue: 'CGSJ', dateFormat: '', min: 6, max: 6, unit: 'CGSJ000001', remark: '{prefix} + 6位數字自增（全局自增，如 CGSJ000001、CGSJ000002）', menu: '物資管理-供應商管理' },
      { key: 'eam_consumable_inbound', label: '耗材入庫單號', type: 'table', value: 'HCRK', defaultValue: 'HCRK', dateFormat: 'YYYYMMDD', min: 4, max: 4, unit: 'HCRK202609180000', remark: '{prefix} + YYYYMMDD + {n}位自增序號', menu: '物資管理-耗材入庫' },
      { key: 'eam_consumable_return', label: '耗材退料單號', type: 'table', value: 'HCTL', defaultValue: 'HCTL', dateFormat: 'YYYYMMDD', min: 4, max: 4, unit: 'HCTL202609180000', remark: '{prefix} + YYYYMMDD + {n}位自增序號', menu: '物資管理-耗材領用' },
      { key: 'eam_consumable_adjust', label: '耗材調整單號', type: 'table', value: 'HCTZ', defaultValue: 'HCTZ', dateFormat: 'YYYYMMDD', min: 4, max: 4, unit: 'HCTZ202609180000', remark: '{prefix} + YYYYMMDD + {n}位自增序號', menu: '物資管理-耗材庫存' },
      { key: 'eam_consumable_transfer', label: '耗材調撥單號', type: 'table', value: 'HCDB', defaultValue: 'HCDB', dateFormat: 'YYYYMMDD', min: 4, max: 4, unit: 'HCDB202609180000', remark: '{prefix} + YYYYMMDD + {n}位自增序號', menu: '物資管理-耗材庫存' },
      { key: 'eam_claim', label: '領用編號', type: 'table', value: 'LY', defaultValue: 'LY', dateFormat: 'YYYYMMDD', min: 4, max: 4, unit: 'LY202609170001', remark: '{prefix} + YYYYMMDD + {n}位自增序號', menu: '物資管理-領用資產' },
      { key: 'eam_return', label: '歸還編號', type: 'table', value: 'GH', defaultValue: 'GH', dateFormat: 'YYYYMMDD', min: 4, max: 4, unit: 'GH202609170001', remark: '{prefix} + YYYYMMDD + {n}位自增序號', menu: '物資管理-歸還資產' },
      { key: 'eam_borrow', label: '借用編號', type: 'table', value: 'JY', defaultValue: 'JY', dateFormat: 'YYYYMMDD', min: 4, max: 4, unit: 'JY202609170001', remark: '{prefix} + YYYYMMDD + {n}位自增序號', menu: '物資管理-借用資產' },
      { key: 'eam_compensation', label: '賠付編號', type: 'table', value: 'PF', defaultValue: 'PF', dateFormat: 'YYYYMMDD', min: 4, max: 4, unit: 'PF202609170001', remark: '{prefix} + YYYYMMDD + {n}位自增序號', menu: '物資管理-損壞賠付' },
      /* ── 產研交付（RDM）── 两条都是后端管真值，静态条目只供归类与「生成时机」说明，同 key 会被后端覆盖 */
      {
        key: 'rdm_intake_approval', label: '需求審批流程編號', type: 'table', value: 'XQSP', defaultValue: 'XQSP',
        dateFormat: 'YYYYMMDD', min: 2, max: 2, seqStart: 1, unit: 'XQSP2026101601',
        remark: '{prefix} + YYYYMMDD + 至少{n}位自增序號：每日從 01 起，超過 99 自然擴位為 100，不截斷、不循環複用。僅在需求正式提交且需要審批時為本輪生成；免審批需求不產生本編號。',
        menu: '流程審批系統－需求審批',
      },
      {
        key: 'rdm_requirement', label: '需求編號', type: 'table', value: 'XQ', defaultValue: 'XQ',
        dateFormat: 'YYYYMMDD', min: 4, max: 4, seqStart: 1, unit: 'XQ202610160001',
        remark: '{prefix} + YYYYMMDD + {n}位自增序號。生成時機：首次准入成功（審批全部通過，或服務端免審批裁決命中）時生成一次，准入前的草稿/待審批/審批駁回不預佔、不消費流水；存量已生成號碼保持不變。',
        menu: '流程審批系統－需求審批',
      },
    ],
  },
]

/** localStorage 存儲 key */
export const SYSTEM_RULE_STORAGE_KEY = 'system_rule_config'

/** 舊版支付規則存儲 key（向後兼容） */
export const LEGACY_PAYMENT_RULE_KEY = 'payment_rule_config'

/* ==================== 規則中心菜單 ↔ 版塊映射 ==================== */

/**
 * 規則中心子菜單 menuKey → 版塊 groupKey 映射。
 * 與後端 DataInitializer v44 種子、RuleConfigKeyRegistry 歸屬保持對齊。
 */
export const RULE_MENU_TO_GROUP: Record<string, string> = {
  'rule-ad-sales': 'ad_sales',
  'rule-gift': 'gift_management',
  'rule-security': 'system_security',
  'rule-algorithm': 'algorithm_config',
  'rule-seq': 'id_generation',
  'rule-meal-slot': 'meal_slot',
}

/** 規則中心子菜單（總覽頁按此順序展示，並據用戶權限過濾） */
export const RULE_CENTER_MENU_KEYS: string[] = [
  'rule-ad-sales',
  'rule-gift',
  'rule-security',
  'rule-algorithm',
  'rule-seq',
  'rule-meal-slot',
]

/** 按子菜單 menuKey 取得對應的默認版塊定義（含默認值，未合併運行時值） */
export function getRuleGroupByMenu(menuKey: string): RuleGroup | undefined {
  const groupKey = RULE_MENU_TO_GROUP[menuKey]
  if (!groupKey) return undefined
  return DEFAULT_RULE_GROUPS.find(g => g.key === groupKey)
}
