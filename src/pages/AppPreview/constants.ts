/**
 * 移动 APP 原型 · 共享常量与视图模型
 *
 * 本模块只服务于 /app-preview 原型外壳，不复用后台业务页的类型耦合。
 * 品牌 / 区域 / 餐段口径与后台 `AdSales` 保持一致，保证同一批真实接口数据在
 * 移动端渲染出的语义与桌面端一致（下单请求体可直接被后端接受）。
 *
 * 界面文案第一阶段临时硬编码繁中（与后台默认语言一致），待 i18n 解耦后统一替换为 t() 调用。
 *
 * 2026-12-13：原硬编码的 MOBILE_PRODUCTS 首页广告入口表已删除——首页改由真实算法驱动
 * （见 MerchantHome.tsx：status=1 + hasPricing）。旧表还把投流广告误标为 algoType=6
 * （6 是猜你喜欢，投流真值为 15）、图标与后台 AD_TYPE_ICON 不一致，保留会继续误导下单。
 */
import { REGION_LIST } from '../_shared/ad-promotion/gridConstants'
import { MEAL_SLOT_TIME_LABEL } from '@/api/adPromotion'

/** 品牌 UI 值（与 gridConstants 的 UI_TO_BACKEND_BRAND 键一致） */
export type MobileBrand = 'shanfeng' | 'mfood'

/** 品牌下拉（真实下单需要按品牌过滤门店与算法） */
export const BRAND_OPTIONS: { value: MobileBrand; label: string; short: string }[] = [
  { value: 'shanfeng', label: '閃蜂', short: '閃' },
  { value: 'mfood', label: 'mFood', short: 'M' },
]

/** 餐段展示顺序（无敌星星按 商圈 × 日期 × 餐段 售卖） */
export const MEAL_SLOT_ORDER = ['breakfast', 'lunch', 'afternoon', 'dinner', 'supper'] as const

/** 餐段名称（繁中） */
export const MEAL_SLOT_NAME: Record<string, string> = {
  breakfast: '早餐',
  lunch: '午餐',
  afternoon: '下午茶',
  dinner: '晚餐',
  supper: '宵夜',
}

/** 餐段 key → 「名称 时间段」组合标签 */
export function mealSlotLabel(slot: string): string {
  const name = MEAL_SLOT_NAME[slot] || slot
  const time = MEAL_SLOT_TIME_LABEL[slot] || ''
  return time ? `${name} ${time}` : name
}

/** 商圈编号 → 名称（来源后台 REGION_LIST，保证与桌面端同一口径） */
export const REGION_NAME_MAP: Record<number, string> = Object.fromEntries(
  REGION_LIST.map((r) => [Number(r.key), r.name]),
)

/** 商圈名称（找不到时回退为「商圈{编号}」，避免门店数据缺失导致界面空白） */
export function regionName(region: number): string {
  return REGION_NAME_MAP[region] || `商圈${region}`
}

/** 订单状态：1=待推廣 2=推廣中 3=已完成 4=已退款 5=存量取消记录统一按已退款展示 */
export const ORDER_STATUS_NAME: Record<number, string> = {
  1: '待推廣',
  2: '推廣中',
  3: '已完成',
  4: '已退款',
  5: '已退款',
}

/** 直接读取后端有效状态，文案与后台订单详情一致，不将取消展示成退款。 */
export const ORDER_STATUS_LABEL_KEY: Record<number, string> = {
  1: 'promotionOrderManage.statusPending',
  2: 'promotionOrderManage.statusPromoting',
  3: 'promotionOrderManage.statusCompleted',
  4: 'promotionOrderManage.statusRefunded',
  5: 'promotionOrderManage.statusCancelled',
}

/** 订单状态语义色（复用 §A.1 设计令牌，不新增色值） */
export const ORDER_STATUS_COLOR: Record<number, { fg: string; bg: string }> = {
  1: { fg: '#FAAD14', bg: '#FFFBE6' },
  2: { fg: '#52C41A', bg: '#F6FFED' },
  3: { fg: '#1890FF', bg: '#E6F7FF' },
  4: { fg: '#FF4D4F', bg: '#FFEBEE' },
  5: { fg: '#FF4D4F', bg: '#FFEBEE' },
}
