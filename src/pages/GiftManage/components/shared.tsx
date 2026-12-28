/**
 * GiftManage 共享工具 —— GiftConsumeDetail 與 GiftDetail 的公共邏輯
 */
import { useState, useEffect, type ReactNode } from 'react'
import { Space, Tabs, Tag, message } from 'antd'
import type { TablePaginationConfig } from 'antd'
import { useTranslation } from 'react-i18next'
import BrandTag from '@/components/BrandTag'
import { GIFT_BUSINESS, GROUP_BUY_GIFTABLE_AD_TYPES, giftableAdTypesOfBusiness } from '../../_shared/ad-promotion/adPromotionConstants'
import { BRAND_OPTIONS_WITH_ALL as brandOptions } from '@/constants/brand'
import type { MerchantGroupItem } from '@/api/merchantGroup'
import { fetchAllMerchantGroups } from '@/api/merchantGroup'
import type { StoreItem } from '@/api/store'
import { fetchStoresByGroup } from '@/api/store'

/* ──────────── 常量 ──────────── */

/**
 * 廣告類型顏色映射。
 * 鍵為後端存儲的廣告類型代碼，exclusive/gold/ka 為歷史代碼（僅用於存量數據渲染兜底）。
 */
export const adTypeColorMap: Record<string, string> = {
  new_store: '#52C41A',
  revival: '#E8720C',
  exclusive: '#722ED1',
  gold: '#FAAD14',
  popular_merchant: '#1890FF',
  golden_signboard: '#D48806',
  traffic_ad: '#13C2C2',
}

export const tradeTypeColorMap: Record<string, string> = {
  ad_purchase: 'orange',
  ad_refund: 'green',
  manual_deduct: 'red',
  auto_expire: 'default',
}

/* ──────────── 選項 / 映射工廠 ──────────── */

type TFn = (key: string) => string

/**
 * 可贈送的廣告類型選項（新增贈送表單、列表篩選共用）。
 * 必須與後端 BizSeqService.giftRuleKey 支持的類型一一對應，否則選了就無法生成贈送ID。
 */
export const createGiftAdTypeOptions = (t: TFn) => [
  { label: t('adTypeNewStore'), value: 'new_store' },
  { label: t('adTypeRevival'), value: 'revival' },
  { label: t('adTypePopularMerchant'), value: 'popular_merchant' },
  { label: t('adTypeGoldenSignboard'), value: 'golden_signboard' },
  { label: t('adTypeTrafficAd'), value: 'traffic_ad' },
]

/** 廣告類型代碼 → 顯示名（含歷史代碼 exclusive/gold/ka，保證存量數據不退化為原始碼） */
export const createAdTypeMap = (t: TFn): Record<string, string> => ({
  new_store: t('adTypeNewStore'),
  revival: t('adTypeRevival'),
  exclusive: t('adTypeExclusive'),
  gold: t('adTypeGold'),
  popular_merchant: t('adTypePopularMerchant'),
  golden_signboard: t('adTypeGoldenSignboard'),
  traffic_ad: t('adTypeTrafficAd'),
  ka: t('adTypePopularMerchant'),
})

export const createTradeTypeOptions = (t: TFn) => [
  { label: t('common:all'), value: '' },
  { label: t('tradeTypePurchase'), value: 'ad_purchase' },
  { label: t('tradeTypeRefund'), value: 'ad_refund' },
  { label: t('tradeTypeDeduct'), value: 'manual_deduct' },
  { label: t('tradeTypeExpire'), value: 'auto_expire' },
]

export const createTradeTypeMap = (t: TFn): Record<string, string> => ({
  ad_purchase: t('tradeTypePurchase'),
  ad_refund: t('tradeTypeRefund'),
  manual_deduct: t('tradeTypeDeduct'),
  auto_expire: t('tradeTypeExpire'),
})

export { brandOptions }

/* ──────────── 業務分類（外賣到家 / 團購到店） ──────────── */

/**
 * 业务分类 Tab：与销售定价 / 算法库同一口径（URL `?biz=delivery|groupBuy`）。
 * 存储值与瀑布流 `business_type` 对齐：1=外卖到家 2=团购到店。
 */
export type GiftBusinessTab = 'delivery' | 'groupBuy'
/** 取值真源在 _shared/ad-promotion（后台与商家端共用），本处只保留 Tab 形态的别名 */
export type GiftBusinessValue = typeof GIFT_BUSINESS[keyof typeof GIFT_BUSINESS]

export const GIFT_BUSINESS_VALUE: Record<GiftBusinessTab, GiftBusinessValue> = {
  delivery: GIFT_BUSINESS.DELIVERY,
  groupBuy: GIFT_BUSINESS.GROUP_BUY,
}

/** 解析 URL 上的业务分类：非法值回落外卖，避免手改地址把页面打成空白 */
export const parseGiftBusinessTab = (raw: string | null | undefined): GiftBusinessTab =>
  raw === 'groupBuy' ? 'groupBuy' : 'delivery'

/**
 * 读取记录的业务分类。
 * <p>存量赠送记录尚未落业务列，一律按外卖到家回落（与瀑布流拆分同规则）；
 * 后端按业务切片落地后，本回落只用于兜住脏数据，不再承担主要口径。
 */
export const resolveGiftBusiness = (businessType?: number): GiftBusinessValue =>
  (businessType === GIFT_BUSINESS.GROUP_BUY ? GIFT_BUSINESS.GROUP_BUY : GIFT_BUSINESS.DELIVERY)

/**
 * 团购到店实际在售且可赠送的广告类型（真源在 _shared/ad-promotion，与商家端可用赠送页共用）。
 */
export const GROUP_BUY_GIFT_AD_TYPES: string[] = [...GROUP_BUY_GIFTABLE_AD_TYPES]

/** 新增赠送表单用：按业务分类收窄可赠送的广告类型 */
export const createGiftAdTypeOptionsByBusiness = (t: TFn, tab: GiftBusinessTab) => {
  const allowed = giftableAdTypesOfBusiness(GIFT_BUSINESS_VALUE[tab])
  return createGiftAdTypeOptions(t).filter(option => allowed.includes(option.value))
}

/** 列表筛选用：在按业务收窄的类型前补「全部」 */
export const createAdTypeOptionsByBusiness = (t: TFn, tab: GiftBusinessTab) => [
  { label: t('common:all'), value: '' },
  ...createGiftAdTypeOptionsByBusiness(t, tab),
]

/**
 * 赠送管理各子菜单共用的业务分类 Tab（目前接入推廣贈送与消費明細）。
 * <p>Tab 属于筛选口径而非统计卡片，按 UI 规范 §E.8 紧贴搜索区上方渲染，切换即整页换业务。
 * 專屬贈送尚未接入：它的两类算法（品牌商家 KA / 聯盟商家）只在算法库的外卖侧存在，
 * 团购开放后直接复用本组件即可（见 ExclusiveGift 内的说明）。
 */
export function GiftBusinessTabs({
  tab, onChange, extra,
}: { tab: GiftBusinessTab; onChange: (next: GiftBusinessTab) => void; extra?: ReactNode }) {
  const { t } = useTranslation()
  return (
    <Tabs
      activeKey={tab}
      onChange={key => onChange(key === 'groupBuy' ? 'groupBuy' : 'delivery')}
      tabBarExtraContent={extra}
      items={[
        { key: 'delivery', label: t('waterfall:bizDelivery') },
        { key: 'groupBuy', label: t('waterfall:bizGroupBuy') },
      ]}
    />
  )
}

/* ──────────── 集團/門店級聯加載 Hook ──────────── */

export function useGroupStoreSearch() {
  const [searchGroupId, setSearchGroupId] = useState<number | undefined>()
  const [searchStoreId, setSearchStoreId] = useState<number | undefined>()
  const [groups, setGroups] = useState<MerchantGroupItem[]>([])
  const [stores, setStores] = useState<StoreItem[]>([])

  useEffect(() => {
    fetchAllMerchantGroups()
      .then(setGroups)
      .catch(() => {})
  }, [])

  useEffect(() => {
    if (searchGroupId) {
      fetchStoresByGroup(searchGroupId)
        .then(setStores)
        .catch(() => setStores([]))
    } else {
      setStores([])
    }
    setSearchStoreId(undefined)
  }, [searchGroupId])

  return {
    searchGroupId, setSearchGroupId,
    searchStoreId, setSearchStoreId,
    groups, stores,
  }
}

/* ──────────── 通用處理函數 ──────────── */

export const createHandleTableChange = (
  setPage: (v: number) => void,
  setSize: (v: number) => void,
) => (pagination: TablePaginationConfig) => {
  setPage(pagination.current || 1)
  setSize(pagination.pageSize || 10)
}

export const createHandleExport = (t: TFn) => () => {
  message.success(t('common:exportDev'))
}

/* ──────────── 列渲染器 ──────────── */

export const renderGroupInfoColumn = (groupCode?: string, groupId?: number, groupName?: string) => (
  <Space direction="vertical" size={0}>
    <span style={{ fontSize: 12, color: '#8C8C8C' }}>{groupCode || groupId}</span>
    <span>{groupName}</span>
  </Space>
)

export const renderStoreInfoColumn = (storeCode?: string, storeId?: number, storeName?: string) => (
  <Space direction="vertical" size={0}>
    <span style={{ fontSize: 12, color: '#8C8C8C' }}>{storeCode || storeId}</span>
    <span>{storeName}</span>
  </Space>
)

export const renderBrandColumn = (brand: string) => <BrandTag value={brand} />

export const renderAdTypeColumn = (adType: string, adTypeMap: Record<string, string>) => (
  <Tag style={{
    background: `${adTypeColorMap[adType] || '#E8720C'}15`,
    color: adTypeColorMap[adType] || '#E8720C',
    border: `1px solid ${adTypeColorMap[adType] || '#E8720C'}40`,
    fontSize: 12,
    padding: '1px 8px',
    borderRadius: 4,
  }}>
    {adTypeMap[adType] || adType}
  </Tag>
)

export const renderTradeTypeColumn = (type: string, tradeTypeMap: Record<string, string>) => (
  <Tag color={tradeTypeColorMap[type] || 'default'}>
    {tradeTypeMap[type] || type}
  </Tag>
)

export const renderRemainingDaysColumn = (days: number, t: TFn) => (
  <span style={{ color: days > 0 ? '#52C41A' : '#8C8C8C', fontWeight: days > 0 ? 600 : 400 }}>
    {days} {t('dayUnit')}
  </span>
)
