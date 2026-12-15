/**
 * 广告销售 / 推广销售配置 — 共享常量与工具函数
 * 被 AdSales/DateTimeGrid 与 PromotionSalesConfig/DateTimeGrid 共同使用
 */
import dayjs from 'dayjs'
import type { Dayjs } from 'dayjs'
import { Region, AlgorithmType, RecommendChannel } from '@mftb/contracts/recommendConstants'
import { BIZ_CHANNEL } from '@/constants/bizChannel'

// ─── 商圈 ────────────────────────────────────────────────────────────────────

/** 商圈列表（表格行）—— name 仅作 fallback，实际展示用组件内翻译 */
export const REGION_LIST = [
  { key: Region.KOKSAA, name: '黑沙環區' },
  { key: Region.COSTA, name: '高士德區' },
  { key: Region.SANMA, name: '新馬路區' },
  { key: Region.SANWONG, name: '新皇朝區' },
  { key: Region.HKM, name: '港珠澳區' },
  { key: Region.FAHUA, name: '花城市區' },
  { key: Region.AIRPORT, name: '北安機場' },
  { key: Region.LHOTEL, name: '左酒店區' },
  { key: Region.RHOTEL, name: '右酒店區' },
  { key: Region.UM, name: '澳大專區' },
  { key: Region.HACS, name: '黑沙灘區' },
  // 珠海區域
  { key: Region.GONGBEI, name: '拱北區域' },
  { key: Region.HENGQIN, name: '橫琴區域' },
]

// ─── 品牌映射 ─────────────────────────────────────────────────────────────────

/** 后端品牌 → 前端品牌值（flashBee=閃蜂 mFood=mFood） */
export const BACKEND_TO_UI_BRAND: Record<string, string> = { flashBee: 'shanfeng', mFood: 'mfood' }
/** 前端品牌值 → 后端品牌 */
export const UI_TO_BACKEND_BRAND: Record<string, string> = { shanfeng: 'flashBee', mfood: 'mFood' }

// ─── 业务 Tab 的频道集合 ──────────────────────────────────────────────────────

/**
 * 广告销售两个 Tab 的库存/卡片候选频道（大首页是两个 Tab 共用的展示位，历史 mock 库存仍包含它）。
 * <p>
 * 注意：它不等于无敌星星的「業務頻道」下拉口径，后者见下方 DELIVERY_STAR_CHANNELS。
 */
export const DELIVERY_TAB_CHANNELS: number[] = [RecommendChannel.HOME, RecommendChannel.DELIVERY, RecommendChannel.SUPERMARKET]
export const GROUP_BUY_TAB_CHANNELS: number[] = [RecommendChannel.HOME, RecommendChannel.GROUP_BUY]

/**
 * 无敌星星「業務頻道」下拉的 Tab 归属集合（用户口径 2026-12-03）：
 * 美食外賣 Tab 只给美食外賣 + 超市百货，团购到店 Tab 只给团购到店。
 * <p>
 * 频道候选真源是不区分 Tab 的「算法×頻道」定价表，不收窄就会把另一个业务场景的频道递进来，
 * 选了只会拿到空算法列表（大首页属于库存展示位口径，不作为星星售卖频道候选）。
 */
export const DELIVERY_STAR_CHANNELS: number[] = [RecommendChannel.DELIVERY, RecommendChannel.SUPERMARKET]
export const GROUP_BUY_STAR_CHANNELS: number[] = [RecommendChannel.GROUP_BUY]

/**
 * 購買頁「業務頻道」下拉的完整候選（2026-12-15 用戶口徑）。
 * <p>
 * 頻道候選不再按定價表收窄：品牌沒有配置定價時頻道也必須可選，
 * 否則「業務頻道 + 廣告名稱」兩個下拉同時灰掉，用戶會誤判成系統故障；
 * 「該頻道沒有定價」改由廣告名稱下拉的空態文案承擔（見 components/NoPricingOption）。
 * <p>
 * 候選真源 = 該廣告類型在「銷售定價」表單可配置的頻道（見 WaterfallAdd/*Pricing.tsx 的 channelOptions），
 * 再與入口傳入的 allowedChannels 取交集（外賣到家 Tab 仍堅決不給團購到店）。
 * <p>
 * 適用：無敵星星（未傳 allowedChannels 時）、人氣商家、金字招牌、時段推薦。
 */
export const PURCHASE_CHANNELS_WITH_GROUP_BUY: number[] = [
  RecommendChannel.DELIVERY, RecommendChannel.SUPERMARKET, RecommendChannel.GROUP_BUY,
]
/** 盤活復蘇：定價表單只開放美食外賣 + 超市百貨（團購到店入口已下線） */
export const REVIVE_PURCHASE_CHANNELS: number[] = [RecommendChannel.DELIVERY, RecommendChannel.SUPERMARKET]

/**
 * 投流廣告「業務頻道」下拉的 Tab 歸屬集合（用戶口徑 2026-12-13：外賣到家 Tab 堅決不允許選團購到店）。
 * <p>
 * 碼值域與無敵星星不同：投流定價表 biz_ad_pricing_traffic.bizChannel 用業務頻道碼
 * （1=美食外賣 2=超市百貨 3=團購到店），購買頁的頻道候選也來自這張表，
 * 因此不能沿用 DELIVERY_STAR_CHANNELS（那是推薦頻道碼值域 2/3/4）。
 */
export const DELIVERY_TRAFFIC_BIZ_CHANNELS: number[] = [Number(BIZ_CHANNEL.FOOD_DELIVERY), Number(BIZ_CHANNEL.SUPERMARKET)]
export const GROUP_BUY_TRAFFIC_BIZ_CHANNELS: number[] = [Number(BIZ_CHANNEL.GROUP_BUY)]
/** 投流廣告業務頻道完整候選（未傳 allowedChannels 時的回落口徑，與定價表單可配置範圍一致） */
export const ALL_TRAFFIC_BIZ_CHANNELS: number[] = [
  Number(BIZ_CHANNEL.FOOD_DELIVERY), Number(BIZ_CHANNEL.SUPERMARKET), Number(BIZ_CHANNEL.GROUP_BUY),
]

/** 广告销售入口的两个业务 Tab */
export type AdSalesTab = 'delivery' | 'groupBuy'

/** 当前 Tab 对应的订单频道范围（复用星星售卖频道口径，两个 Tab 不重叠） */
export function tabOrderChannels(tab: AdSalesTab): number[] {
  return tab === 'groupBuy' ? GROUP_BUY_STAR_CHANNELS : DELIVERY_STAR_CHANNELS
}

/**
 * 广告销售 → 推广订单管理页的跳转地址（2026-12-04 用户口径）。
 * <p>
 * 两个 Tab 共用同一份订单列表，不带频道范围就会互相串台（团购入口看到全量外卖单）；
 * `tab` 一并回传，列表里点「購買廣告」才能回到进入时的那个 Tab。
 * 后端 `channels` 接收逗号串，含美食外賣(2) 时一并放行频道为空的存量单。
 */
export function buildAdSalesOrderUrl(typeName: string, tab: AdSalesTab): string {
  const params = new URLSearchParams({
    type: typeName,
    from: 'ad-sales',
    channels: tabOrderChannels(tab).join(','),
    tab,
  })
  return `/promotion-order-manage?${params.toString()}`
}

// ─── Mock 店铺 ────────────────────────────────────────────────────────────────

export interface MockStore {
  id: string
  name: string
  bd: string
  bdName: string
}

/** Mock数据 - 店铺列表（含BD信息） */
export const MOCK_STORES: MockStore[] = [
  { id: '10001', name: '威尼斯人酒店', bd: 'bd-001', bdName: '張偉' },
  { id: '10002', name: '皇朝廣場店', bd: 'bd-002', bdName: '李娜' },
  { id: '10003', name: '黑馬仕美食街', bd: 'bd-003', bdName: '王強' },
  { id: '10004', name: '新葡京旗艦店', bd: 'bd-001', bdName: '張偉' },
  { id: '10005', name: '官也街老店', bd: 'bd-004', bdName: '劉敏' },
]

/** 店铺下拉选项（展示ID） */
export const STORE_OPTIONS = MOCK_STORES.map(s => ({
  label: `${s.name}（ID：${s.id}）`,
  value: s.id,
  name: s.name,
  bd: s.bd,
  bdName: s.bdName,
}))

/** BD选项 */
export const BD_OPTIONS = [
  { label: '張偉', value: 'bd-001' },
  { label: '李娜', value: 'bd-002' },
  { label: '王強', value: 'bd-003' },
  { label: '劉敏', value: 'bd-004' },
]

// ─── 默认折扣梯度 ──────────────────────────────────────────────────────────────

export interface DiscountTierDef {
  minSlots: number
  discount: number
  label: string
}

/** 默认多时段折扣梯度（演示配置，真实数据由定价配置覆盖） */
export const DEFAULT_MULTI_SLOT_DISCOUNT_TIERS: Omit<DiscountTierDef, 'label'>[] = [
  { minSlots: 10, discount: 80 },
  { minSlots: 8, discount: 85 },
  { minSlots: 5, discount: 90 },
  { minSlots: 3, discount: 95 },
]

// ─── 预售 / 可售窗口 ──────────────────────────────────────────────────────────

/** 可售天数（含当天），盘活复苏用 */
export const REVIVE_SELLABLE_DAYS = 180
/** 可售天数（含当天），普通算法用 */
export const DEFAULT_SELLABLE_DAYS = 12
/** 开售时间（每日该时点放出新一天的可购买日期，火车票式） */
export const PRESALE_OPEN_HOUR = 10

/** 根据算法类型取可售天数 */
export function getSellableDays(algorithmType: AlgorithmType): number {
  return algorithmType === AlgorithmType.HOT_REVIVE_AD ? REVIVE_SELLABLE_DAYS : DEFAULT_SELLABLE_DAYS
}

/** 计算某日期相对今天的天数偏移（今天=0） */
export function getDayOffset(date: Dayjs): number {
  return date.startOf('day').diff(dayjs().startOf('day'), 'day')
}

/** 是否为待开售日期（超出可售窗口，暂不可购买） */
export function isPresaleDate(date: Dayjs, sellableDays: number): boolean {
  return getDayOffset(date) >= sellableDays
}

/** 待开售日期的开售时间（提前 sellableDays 天、于 PRESALE_OPEN_HOUR 点开售） */
export function getPresaleOpenTime(date: Dayjs, sellableDays: number): Dayjs {
  return date.startOf('day').subtract(sellableDays - 1, 'day').hour(PRESALE_OPEN_HOUR).minute(0).second(0)
}

// ─── 解析定价配置折扣梯度 ──────────────────────────────────────────────────────

/** 解析定价配置的多时段梯度折扣 JSON（后端 discount=95 表示 95 折） */
export function parseDiscountTiers(
  json?: string,
  discountUnitLabel?: string,
): DiscountTierDef[] {
  if (!json) return []
  try {
    const arr = JSON.parse(json)
    if (!Array.isArray(arr)) return []
    return (arr as Array<{ minSlots?: number; discount?: number }>)
      .filter(t => t && Number(t.minSlots) > 0 && Number(t.discount) > 0)
      .map(t => {
        const d = Number(t.discount)
        const label = d > 10 ? `${d / 10}${discountUnitLabel ?? '折'}` : `${d}${discountUnitLabel ?? '折'}`
        return { minSlots: Number(t.minSlots), discount: d, label }
      })
      .sort((a, b) => b.minSlots - a.minSlots)
  } catch {
    return []
  }
}
