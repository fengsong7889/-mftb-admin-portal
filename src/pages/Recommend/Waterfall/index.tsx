import { useState, useMemo, useEffect, useCallback } from 'react'
import { Button, Space, Table, Tag, Badge, Input, Select, Form, Modal, message, InputNumber, Switch, Descriptions, Divider, Card, Checkbox, Alert, Tabs } from 'antd'
import type { ColumnsType } from 'antd/es/table'
import dayjs from 'dayjs'
import BrandTag from '@/components/BrandTag'
import { PlusOutlined, SearchOutlined, ReloadOutlined, ArrowLeftOutlined, WalletOutlined, ExportOutlined } from '@ant-design/icons'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/contexts/AuthContext'
import { exportToCSV } from '@/utils/exportCSV'
import { 
  AppType, 
  RecommendChannel, 
  AlgorithmType,
  ServiceStatus,
  APP_OPTIONS,
  SERVICE_STATUS_OPTIONS,
  ALGORITHM_TYPE_OPTIONS,
  REGION_OPTIONS,
  REGION_LABEL_KEY,
  ALGO_CARD_COLOR_MAP,
} from '@mftb/contracts/recommendConstants'
import { StarTarget } from '@mftb/contracts/starAlgorithm'
import type { WaterfallSlotConfig } from '../types'
import { fetchAdPricingList, updateAdPricingStatus, deleteAdPricing, fetchAdRevivePricingList, updateAdRevivePricingStatus, deleteAdRevivePricing, fetchAdHotPricingList, updateAdHotPricingStatus, deleteAdHotPricing, updateAdSignboardPricingStatus, deleteAdSignboardPricing, fetchAdSignboardPricingList, fetchAdTrafficPricingList, updateAdTrafficPricingStatus, deleteAdTrafficPricing, fetchAdTimeSlotPricingList, updateAdTimeSlotPricingStatus, deleteAdTimeSlotPricing, fetchAdAlgorithms, brandToAppType, type AdPricingStar, type AdPricingHot, type AdPricingTraffic, type AdPricingTimeSlot, type AdAlgorithm } from '@/api/adPromotion'
import { useColumnConfig } from '@/hooks/useColumnConfig'
import { useCardOrder } from '@/hooks/useCardOrder'
import { HERO_CARD_STYLES, renderHeroMark, AD_TYPE_ICON } from '../../_shared/ad-promotion/heroCardStyles'
import AdPromotionDescription from '../../_shared/ad-promotion/AdPromotionDescription'
import { TIME_SLOT_AD_LABEL_KEY } from '../../_shared/ad-promotion/types'

/** 投流廣告：後端業務頻道碼(1/2/3) → 列表行業務頻道值 */
const TRAFFIC_CODE_TO_BIZ: Record<number, string> = {
  1: 'food',
  2: 'supermarket',
  3: 'groupBuy',
}
/** 投流廣告：後端業務頻道碼 → 展示頁面（與列表行業務頻道同義，供列表篩選複用） */
const TRAFFIC_CODE_TO_CHANNEL: Record<number, RecommendChannel> = {
  1: RecommendChannel.DELIVERY,
  2: RecommendChannel.SUPERMARKET,
  3: RecommendChannel.GROUP_BUY,
}

/** 各業務類型（tab）對應的廣告類型列表 */
const TAB_ALGORITHM_MAP: Record<string, AlgorithmType[]> = {
  delivery: [
    AlgorithmType.INVINCIBLE_STAR,
    AlgorithmType.HOT_REVIVE_AD,
    AlgorithmType.POPULAR_MERCHANT_KA,
    AlgorithmType.TRAFFIC_AD,
    AlgorithmType.GOLDEN_SIGNBOARD,
    AlgorithmType.TIME_SLOT_AD,
  ],
  groupBuy: [
    AlgorithmType.INVINCIBLE_STAR,
    AlgorithmType.TRAFFIC_AD,
  ],
}

// 注：团购到店的盤活復甦入口已下线（2026-11-18 用户拍板），不要把 HOT_REVIVE_AD 加回此数组；
// 投流广告按同日用户要求加入团购 tab（与算法库/广告销售同口径）。

/** 各業務類型（tab）對應的業務频道：外賣到家=美食外賣+超市百貨，團購到店=團購到店 */
const TAB_BIZ_CHANNELS: Record<string, string[]> = {
  delivery: ['food', 'supermarket'],
  groupBuy: ['groupBuy'],
}

const _CHANNEL_TO_BIZ: Record<number, string> = {
  [RecommendChannel.DELIVERY]: 'food',
  [RecommendChannel.SUPERMARKET]: 'supermarket',
  [RecommendChannel.GROUP_BUY]: 'groupBuy',
}

const ALGORITHM_TYPE_COLOR: Record<AlgorithmType, string> = {
  [AlgorithmType.INVINCIBLE_STAR]: 'gold',
  [AlgorithmType.NEW_STORE_AD]: 'green',
  [AlgorithmType.HOT_REVIVE_AD]: 'volcano',
  [AlgorithmType.EXCLUSIVE_MERCHANT]: 'purple',
  [AlgorithmType.POPULAR_MERCHANT_KA]: 'geekblue',
  [AlgorithmType.TRAFFIC_AD]: 'cyan',
  [AlgorithmType.GUESS_YOU_LIKE]: 'blue',
  [AlgorithmType.ORGANIC_TRAFFIC]: 'lime',
  [AlgorithmType.BRAND_MERCHANT]: 'orange',
  [AlgorithmType.GOLD_AD]: 'gold',
  [AlgorithmType.GOLDEN_SIGNBOARD]: 'gold',
  [AlgorithmType.PRODUCT_PROMO]: 'red',
  [AlgorithmType.TIME_SLOT_AD]: 'gold',
}

/** 投流廣告計價配置 → 定價列表行（業務頻道來自 bizChannel 而非展示頁面 channel） */
const toTrafficPricingRow = (vo: AdPricingTraffic): WaterfallSlotConfig => {
  const code = vo.bizChannel ?? 1
  return {
    id: -(vo.id ?? 0),
    adId: `TL${String(vo.id ?? 0).padStart(6, '0')}`,
    pricingNo: vo.pricingNo,
    promotionName: vo.algoName || '-',
    app: (brandToAppType(vo.brand) ?? AppType.SHANFENG) as AppType,
    channel: (TRAFFIC_CODE_TO_CHANNEL[code] ?? RecommendChannel.DELIVERY) as RecommendChannel,
    bizChannel: TRAFFIC_CODE_TO_BIZ[code] ?? 'food',
    slotPosition: 0,
    algorithmId: vo.algoId,
    algorithmName: vo.algoName || '-',
    algorithmType: AlgorithmType.TRAFFIC_AD,
    merchantLimit: 'unlimited',
    regionLimit: 'unlimited',
    status: (vo.status ?? ServiceStatus.ENABLED) as ServiceStatus,
    updatedBy: vo.updatedBy || '-',
    updatedAt: vo.updatedAt ? dayjs(vo.updatedAt).format('YYYY-MM-DD HH:mm:ss') : '-',
    createdAt: vo.createdAt ? dayjs(vo.createdAt).format('YYYY-MM-DD HH:mm:ss') : '-',
    source: 'api',
  }
}

/** 時段推薦計價配置 → 定價列表行（無算法，名稱取 algoName；algorithmId 以 0 佔位） */
const toTimeSlotPricingRow = (vo: AdPricingTimeSlot): WaterfallSlotConfig => ({
  id: -(vo.id ?? 0),
  adId: `TS${String(vo.id ?? 0).padStart(6, '0')}`,
  pricingNo: vo.pricingNo,
  promotionName: vo.algoName || '-',
  app: (brandToAppType(vo.brand) ?? AppType.SHANFENG) as AppType,
  channel: (vo.channel ?? RecommendChannel.DELIVERY) as RecommendChannel,
  bizChannel: vo.channel === RecommendChannel.GROUP_BUY ? 'groupBuy' : vo.channel === RecommendChannel.SUPERMARKET ? 'supermarket' : 'food',
  slotPosition: 0,
  algorithmId: vo.algoId ?? 0,
  algorithmName: vo.algoName || '-',
  algorithmType: AlgorithmType.TIME_SLOT_AD,
  merchantLimit: 'unlimited',
  regionLimit: 'unlimited',
  status: (vo.status ?? ServiceStatus.ENABLED) as ServiceStatus,
  updatedBy: vo.updatedBy || '-',
  updatedAt: vo.updatedAt ? dayjs(vo.updatedAt).format('YYYY-MM-DD HH:mm:ss') : '-',
  createdAt: vo.createdAt ? dayjs(vo.createdAt).format('YYYY-MM-DD HH:mm:ss') : '-',
  source: 'api',
})

/**
 * 绑定失配原因码 → 文案（表格列与导出共用一份映射，避免两处口径分叉）。
 * 码由服务端裁决，前端不自己推断算法状态；键全部写成静态 t() 调用，否则 i18n 门禁查不到。
 * <p>
 * 2026-12-03 定版：算法停用/已删除不再是不可售原因，只保留"绑定本身坏了"的三类失配。
 */
const saleStatusText = (t: (key: string) => string, reason?: string): string => {
  if (!reason) return t('waterfall.saleStatusAvailable')
  if (reason === 'ALGORITHM_TYPE_MISMATCH') return t('waterfall.saleBlockAlgorithmTypeMismatch')
  if (reason === 'ALGORITHM_BRAND_MISMATCH') return t('waterfall.saleBlockAlgorithmBrandMismatch')
  return t('waterfall.saleBlockAlgorithmMissing')
}

/** 後端計價配置 → 定價列表行（按來源設置算法類型） */
const toPricingRow = (vo: AdPricingStar, algoType: AlgorithmType): WaterfallSlotConfig => ({
  id: -(vo.id ?? 0),
  adId: `${algoType === AlgorithmType.HOT_REVIVE_AD ? 'RV' : algoType === AlgorithmType.POPULAR_MERCHANT_KA ? 'HT' : algoType === AlgorithmType.GOLDEN_SIGNBOARD ? 'ZP' : 'PR'}${String(vo.id ?? 0).padStart(6, '0')}`,
  pricingNo: vo.pricingNo,
  promotionName: vo.algoName || '-',
  app: (brandToAppType(vo.brand) ?? AppType.SHANFENG) as AppType,
  channel: (vo.channel ?? RecommendChannel.DELIVERY) as RecommendChannel,
  bizChannel: vo.channel === RecommendChannel.GROUP_BUY ? 'groupBuy' : vo.channel === RecommendChannel.SUPERMARKET ? 'supermarket' : 'food',
  slotPosition: 0,
  algorithmId: vo.algoId,
  algorithmName: vo.algoName || '-',
  algorithmType: algoType,
  // 星星/盘活等同源 VO 的推广对象快照；列表只对商品星星加标签，门店不加（存量外卖行保持无标签）
  starTargetType: algoType === AlgorithmType.INVINCIBLE_STAR ? vo.targetType : undefined,
  // 服务端裁决的可售原因码：前端不自己推断算法状态，只负责把码翻译给人看
  saleBlockReason: vo.saleBlockReason,
  merchantLimit: 'unlimited',
  regionLimit: 'unlimited',
  status: (vo.status ?? ServiceStatus.ENABLED) as ServiceStatus,
  updatedBy: vo.updatedBy || '-',
  updatedAt: vo.updatedAt ? dayjs(vo.updatedAt).format('YYYY-MM-DD HH:mm:ss') : '-',
  createdAt: vo.createdAt ? dayjs(vo.createdAt).format('YYYY-MM-DD HH:mm:ss') : '-',
  source: 'api',
})

export default function Waterfall() {
  const navigate = useNavigate()
  const { t } = useTranslation()
  const { hasPermission } = useAuth()
  const [searchParams, setSearchParams] = useSearchParams()
  const bizTypeTab = searchParams.get('module') === 'groupBuy' ? 'groupBuy' : 'delivery'
  const urlType = searchParams.get('type') ? Number(searchParams.get('type')) as AlgorithmType : null
  const selectedAlgorithmType = urlType != null && TAB_ALGORITHM_MAP[bizTypeTab].includes(urlType) ? urlType : null
  const isGroupBuyStar = bizTypeTab === 'groupBuy' && selectedAlgorithmType === AlgorithmType.INVINCIBLE_STAR
  const targetTab = isGroupBuyStar && searchParams.get('target') === 'product' ? 'product' : 'store'
  const [searchForm] = Form.useForm()
  const [dataList, setDataList] = useState<WaterfallSlotConfig[]>([])
  /** 团购到店·无敌星星的定价行：由服务端按「頻道+推廣對象」切片，独立于六路合并的 dataList */
  const [groupBuyStarRows, setGroupBuyStarRows] = useState<WaterfallSlotConfig[]>([])
  const [searchValues, setSearchValues] = useState<Record<string, unknown>>({})
  const [pagination, setPagination] = useState({ page: 1, size: 10 })

  // URL 保存业务、广告类型和推广对象，返回、刷新及浏览器前后退不再落回外卖。
  useEffect(() => {
    searchForm.resetFields()
    setSearchValues({})
    setPagination(prev => ({ ...prev, page: 1 }))
  }, [bizTypeTab, selectedAlgorithmType, targetTab, searchForm])

  // 团购星星取服务端切片的行，其余沿用六路合并结果；客户端再过滤一次作为防御（接口未升级时也不会混排）。
  const scopedData = useMemo(() => {
    const base = isGroupBuyStar ? groupBuyStarRows : dataList
    const allowed = TAB_BIZ_CHANNELS[bizTypeTab]
    return base.filter(item =>
      (selectedAlgorithmType == null || item.algorithmType === selectedAlgorithmType) &&
      allowed.includes(item.bizChannel ?? '') &&
      (!isGroupBuyStar || (item.starTargetType ?? StarTarget.STORE) ===
        (targetTab === 'product' ? StarTarget.PRODUCT : StarTarget.STORE))
    )
  }, [dataList, groupBuyStarRows, bizTypeTab, selectedAlgorithmType, isGroupBuyStar, targetTab])
  const [modalVisible, setModalVisible] = useState(false)
  const [detailVisible, setDetailVisible] = useState(false)
  const [editingRecord, setEditingRecord] = useState<WaterfallSlotConfig | null>(null)
  const [viewingRecord, setViewingRecord] = useState<WaterfallSlotConfig | null>(null)
  const [form] = Form.useForm()

  // 卡片拖拽排序（順序持久化到數據庫 + localStorage，每個 Tab 獨立保存）
  const deliveryCardOrder = useCardOrder('waterfall-card-order-delivery', TAB_ALGORITHM_MAP.delivery, 'waterfall')
  const groupBuyCardOrder = useCardOrder('waterfall-card-order-groupBuy', TAB_ALGORITHM_MAP.groupBuy, 'waterfall')

  /** 广告类型卡片配置（依赖 t，定义在组件内以便响应语言切换） */
  const ALGORITHM_TYPE_CARDS: { type: AlgorithmType; icon: string }[] = [
    AlgorithmType.INVINCIBLE_STAR, AlgorithmType.HOT_REVIVE_AD, AlgorithmType.POPULAR_MERCHANT_KA,
    AlgorithmType.TRAFFIC_AD, AlgorithmType.GOLDEN_SIGNBOARD, AlgorithmType.TIME_SLOT_AD,
  ].map(type => ({ type, icon: AD_TYPE_ICON[type] ?? '' }))

  /** 算法类型标签映射（复用 algorithm 命名空间，依赖 t，定义在组件内以便响应语言切换） */
  const ALGORITHM_TYPE_LABEL: Record<AlgorithmType, string> = {
    [AlgorithmType.INVINCIBLE_STAR]: t('algorithm.typeInvincibleStar'),
    [AlgorithmType.NEW_STORE_AD]: t('algorithm.typeNewStore'),
    [AlgorithmType.HOT_REVIVE_AD]: t('algorithm.typeHotRevive'),
    [AlgorithmType.EXCLUSIVE_MERCHANT]: t('algorithm.typeExclusiveMerchant'),
    [AlgorithmType.POPULAR_MERCHANT_KA]: t('algorithm.typePopularMerchant'),
    [AlgorithmType.TRAFFIC_AD]: t('algorithm.typeTraffic'),
    [AlgorithmType.GUESS_YOU_LIKE]: t('algorithm.typeGuessYouLike'),
    [AlgorithmType.ORGANIC_TRAFFIC]: t('algorithm.typeOrganicTraffic'),
    [AlgorithmType.BRAND_MERCHANT]: t('algorithm.typeBrandMerchant'),
    [AlgorithmType.GOLD_AD]: t('algorithm.typeGoldAd'),
    [AlgorithmType.GOLDEN_SIGNBOARD]: t('algorithm.typeGoldenSignboard'),
    [AlgorithmType.PRODUCT_PROMO]: t('algorithm.typeProductPromo'),
    [AlgorithmType.TIME_SLOT_AD]: t(TIME_SLOT_AD_LABEL_KEY),
  }

  /** 展示頁面映射（依赖 t，定义在组件内以便响应语言切换） */
  const CHANNEL_LABEL: Record<RecommendChannel, string> = {
    [RecommendChannel.HOME]: t('waterfall.chHome'),
    [RecommendChannel.DELIVERY]: t('waterfall.chDelivery'),
    [RecommendChannel.SUPERMARKET]: t('waterfall.chSupermarket'),
    [RecommendChannel.GROUP_BUY]: t('waterfall.chGroupBuy'),
  }
  /** 展示頁面選項（與廣告銷售一致） */
  const CHANNEL_OPTIONS = [
    { label: t('waterfall.chHome'), value: RecommendChannel.HOME },
    { label: t('waterfall.chDelivery'), value: RecommendChannel.DELIVERY },
    { label: t('waterfall.chSupermarket'), value: RecommendChannel.SUPERMARKET },
    { label: t('waterfall.chGroupBuy'), value: RecommendChannel.GROUP_BUY },
  ]
  /** 業務頻道映射（依赖 t，定义在组件内以便响应语言切换） */
  const BIZ_CHANNEL_LABEL: Record<string, string> = {
    food: t('waterfall.bizFood'),
    supermarket: t('waterfall.bizSupermarket'),
    groupBuy: t('waterfall.bizGroupBuy'),
  }
  const BIZ_CHANNEL_OPTIONS = [
    { label: t('waterfall.bizFood'), value: 'food' },
    { label: t('waterfall.bizSupermarket'), value: 'supermarket' },
    { label: t('waterfall.bizGroupBuy'), value: 'groupBuy' },
  ]

  /** 翻譯後的常量選項（constants.ts 使用 labelKey） */
  const tAppOptions = useMemo(() => APP_OPTIONS.map(o => ({ label: t(o.labelKey), value: o.value })), [t])
  const tServiceStatusOptions = useMemo(() => SERVICE_STATUS_OPTIONS.map(o => ({ label: t(o.labelKey), value: o.value })), [t])
  const tAlgorithmTypeOptions = useMemo(() => ALGORITHM_TYPE_OPTIONS.map(o => ({ label: t(o.labelKey), value: o.value })), [t])
  const tRegionOptions = useMemo(() => REGION_OPTIONS.map(o => ({ label: t(o.labelKey), value: o.value })), [t])

  /** 加载定价列表（无敌星星 + 盘活复苏 + 人气商家 + 金字招牌 + 投流广告 + 时段推荐广告六路并行拉取后合并）+ 算法列表 */
  useEffect(() => {
    let mounted = true
    Promise.all([
      fetchAdPricingList({ page: 1, size: 200 }).catch(() => ({ records: [] as AdPricingStar[], total: 0 })),
      fetchAdRevivePricingList({ page: 1, size: 200 }).catch(() => ({ records: [] as AdPricingStar[], total: 0 })),
      fetchAdHotPricingList({ page: 1, size: 200 }).catch(() => ({ records: [] as AdPricingHot[], total: 0 })),
      fetchAdSignboardPricingList({ page: 1, size: 200 }).catch(() => ({ records: [] as AdPricingStar[], total: 0 })),
      fetchAdTrafficPricingList({ page: 1, size: 200 }).catch(() => ({ records: [] as AdPricingTraffic[], total: 0 })),
      fetchAdTimeSlotPricingList({ page: 1, size: 200 }).catch(() => ({ records: [] as AdPricingTimeSlot[], total: 0 })),
      fetchAdAlgorithms({ page: 1, size: 500 }).catch(() => ({ records: [] as AdAlgorithm[], total: 0 })),
    ])
      .then(([starRes, reviveRes, hotRes, signboardRes, trafficRes, timeSlotRes, algoRes]) => {
        if (!mounted) return
        const list = [
          ...(starRes.records ?? []).map(vo => toPricingRow(vo, AlgorithmType.INVINCIBLE_STAR)),
          ...(reviveRes.records ?? []).map(vo => toPricingRow(vo, AlgorithmType.HOT_REVIVE_AD)),
          ...(hotRes.records ?? []).map(vo => toPricingRow(vo as unknown as AdPricingStar, AlgorithmType.POPULAR_MERCHANT_KA)),
          ...(signboardRes.records ?? []).map(vo => toPricingRow({ ...vo, presaleDays: vo.presaleDays ?? 0 } as AdPricingStar, AlgorithmType.GOLDEN_SIGNBOARD)),
          ...(trafficRes.records ?? []).map(toTrafficPricingRow),
          ...(timeSlotRes.records ?? []).map(toTimeSlotPricingRow),
        ]
        setDataList(list)
        // 缓存全量算法列表（排除金字招牌，只需标签不需坑位配置；algoCode 前缀 SFJZ 兜底过滤）
        setAllAlgorithms((algoRes.records ?? []).filter(a => !a.algoCode?.startsWith('SFJZ')))
      })
    return () => { mounted = false }
  }, [])

  // 团购星星定价的行由服务端按频道+推广对象切片，避免前端 200 条上限把另一类记录挤掉
  const reloadGroupBuyStarRows = useCallback(() => {
    fetchAdPricingList({
      page: 1, size: 500,
      channel: RecommendChannel.GROUP_BUY,
      targetType: targetTab === 'product' ? StarTarget.PRODUCT : StarTarget.STORE,
    })
      .then(res => setGroupBuyStarRows((res.records ?? []).map(vo => toPricingRow(vo, AlgorithmType.INVINCIBLE_STAR))))
      .catch(() => { /* 静默请求：失败保留上一次结果，错误由统一拦截器提示 */ })
  }, [targetTab])

  useEffect(() => {
    if (!isGroupBuyStar) { setGroupBuyStarRows([]); return }
    reloadGroupBuyStarRows()
  }, [isGroupBuyStar, reloadGroupBuyStarRows])

  // 业务频道选项（根据业务类型过滤）
  const bizChannelOptions = useMemo(() => {
    if (bizTypeTab === 'groupBuy') {
      return BIZ_CHANNEL_OPTIONS.filter(opt => opt.value === 'groupBuy')
    }
    return BIZ_CHANNEL_OPTIONS.filter(opt => opt.value !== 'groupBuy')
  }, [bizTypeTab])

  // 点击卡片进入列表，团购星星默认进入门店推广。
  const handleSelectType = (type: AlgorithmType) => {
    setSearchParams({ module: bizTypeTab, type: String(type),
      ...(bizTypeTab === 'groupBuy' && type === AlgorithmType.INVINCIBLE_STAR ? { target: 'store' } : {}) })
  }

  const handleBackToCards = () => setSearchParams({ module: bizTypeTab })

  const handleTargetChange = (target: string) => {
    if (target !== 'store' && target !== 'product') return
    setSearchParams({ module: bizTypeTab, type: String(AlgorithmType.INVINCIBLE_STAR), target })
  }

  const pricingFormPath = (record?: WaterfallSlotConfig, detail = false) => {
    const params = new URLSearchParams({ type: String(selectedAlgorithmType), module: bizTypeTab })
    if (isGroupBuyStar) {
      params.set('target', record ? (record.starTargetType === StarTarget.PRODUCT ? 'product' : 'store') : targetTab)
    }
    if (record) params.set('id', String(record.source === 'api' ? -record.id : record.id))
    if (detail) params.set('mode', 'detail')
    return `/promotion-waterfall-add?${params.toString()}`
  }
  
  // 算法选择相关状态
  const [algorithmType, setAlgorithmType] = useState<AlgorithmType | undefined>(undefined)
  const [allAlgorithms, setAllAlgorithms] = useState<AdAlgorithm[]>([])
  const [algorithmOptions, setAlgorithmOptions] = useState<AdAlgorithm[]>([])
  const [continuousPurchase, setContinuousPurchase] = useState<string>('notSupport')
  const [merchantLimit, _setMerchantLimit] = useState<'limited' | 'unlimited'>('unlimited')
  const [selectedMerchants, setSelectedMerchants] = useState<number[]>([])
  const [merchantModalVisible, setMerchantModalVisible] = useState(false)
  const [regionLimit, _setRegionLimit] = useState<'limited' | 'unlimited'>('unlimited')
  
  // 搜索只作用于当前业务和推广对象，不在重置后混回另一类定价。
  const filteredData = useMemo(() => {
    const values = searchValues
    let result = scopedData
    
    // 配置ID搜索（按定價編號 pricingNo 模糊匹配）
    if (values.adId) {
      result = result.filter(item => item.pricingNo?.includes(String(values.adId)))
    }
    
    // 瀑布流名称搜索
    if (values.promotionName) {
      result = result.filter(item => item.promotionName?.includes(String(values.promotionName)))
    }
    
    // 業務频道搜索
    if (values.bizChannel !== undefined && values.bizChannel !== null) {
      result = result.filter(item => item.bizChannel === values.bizChannel)
    }
    
    // 所属品牌搜索
    if (values.app !== undefined && values.app !== null) {
      result = result.filter(item => item.app === values.app)
    }
    
    // 状态搜索
    if (values.status !== undefined && values.status !== null) {
      result = result.filter(item => item.status === values.status)
    }
    
    return result
  }, [scopedData, searchValues])

  const handleSearch = (values: Record<string, unknown>) => {
    setSearchValues(values)
    setPagination(prev => ({ ...prev, page: 1 }))
  }

  // 弹窗中选算法后自动带出品牌
  const [modalAlgoBrand, setModalAlgoBrand] = useState<string | undefined>(undefined)

  // 重置搜索
  const handleReset = () => {
    searchForm.resetFields()
    setSearchValues({})
    setPagination(prev => ({ ...prev, page: 1 }))
  }

  // 导出当前筛选结果全量（非当前页），列固定不跟随列显隐配置，保证跨人对账一致。
  const handleExport = () => {
    if (!filteredData.length) { message.warning(t('common:noDataToExport')); return }
    const appLabel = new Map(tAppOptions.map(o => [o.value, o.label]))
    exportToCSV(
      t('waterfall.pricingExportFileName', {
        type: ALGORITHM_TYPE_LABEL[selectedAlgorithmType as AlgorithmType],
        channel: BIZ_CHANNEL_LABEL[bizTypeTab] ?? bizTypeTab,
      }),
      [
        { title: t('waterfall.colConfigId'), dataIndex: 'pricingNo' },
        { title: t('waterfall.colAlgorithmName'), dataIndex: 'algorithmName' },
        { title: t('recommend.targetObjectLabel'), dataIndex: 'starTargetType', render: (v: unknown) => (v === StarTarget.PRODUCT ? t('recommend.starPricingProductTab') : t('recommend.starPricingStoreTab')) },
        { title: t('common.colBrand'), dataIndex: 'app', render: (v: AppType) => appLabel.get(v) ?? String(v) },
        { title: t('waterfall.colBizChannel'), dataIndex: 'bizChannel', render: (v: string) => BIZ_CHANNEL_LABEL[v] ?? v },
        { title: t('common.colStatus'), dataIndex: 'status', render: (v: ServiceStatus) => (v === ServiceStatus.ENABLED ? t('common.enable') : t('common.disable')) },
        { title: t('waterfall.colSaleStatus'), dataIndex: 'saleBlockReason', render: (v: string | undefined, r: WaterfallSlotConfig) => (r.status !== ServiceStatus.ENABLED ? t('waterfall.saleStatusPricingDisabled') : saleStatusText(t, v)) },
        { title: t('waterfall.colLastUpdater'), dataIndex: 'updatedBy' },
        { title: t('waterfall.colLastUpdateTime'), dataIndex: 'updatedAt' },
      ],
      filteredData,
    )
    message.success(t('common:exportSuccess', { count: filteredData.length }))
  }

  // 算法类型变化
  const handleAlgorithmTypeChange = (type: AlgorithmType) => {
    setAlgorithmType(type)
    const availableAlgorithms = allAlgorithms.filter(
      alg => alg.algoType === type && alg.status === ServiceStatus.ENABLED
    )
    setAlgorithmOptions(availableAlgorithms)
    form.setFieldsValue({ algorithmId: undefined })
  }

  // 算法选择变化
  const handleAlgorithmChange = (algorithmId: number) => {
    const selectedAlgorithm = allAlgorithms.find(alg => alg.id === algorithmId)
    if (selectedAlgorithm) {
      form.setFieldsValue({
        algorithmName: selectedAlgorithm.algoName,
        algorithmType: selectedAlgorithm.algoType,
      })
      setModalAlgoBrand(selectedAlgorithm.brand as string | undefined)
      // TODO: 从算法配置中加载continuousPurchase等参数默认值
      setContinuousPurchase('notSupport')
    }
  }

  // 新增/编辑
  const handleSubmit = async () => {
    try {
      const _values = await form.validateFields()
      message.success(editingRecord ? t('waterfall.editSuccess') : t('waterfall.addSuccess'))
      setModalVisible(false)
      form.resetFields()
      setEditingRecord(null)
      setAlgorithmType(undefined)
      setAlgorithmOptions([])
      setModalAlgoBrand(undefined)
    } catch (error) {
      console.error('表单验证失败:', error)
    }
  }

  // 删除
  const handleDelete = (record: WaterfallSlotConfig) => {
    Modal.confirm({
      className: 'custom-confirm-modal',
      icon: <div className="confirm-icon-wrapper"><span className="confirm-icon-text">!</span></div>,
      title: t('common.confirmDelete'),
      content: t('waterfall.confirmDeleteContent', { name: record.promotionName || `${t('waterfall.slotPositionPrefix')}${record.slotPosition}` }),
      okText: t('common.confirm'),
      cancelText: t('common.cancel'),
      okButtonProps: { danger: true },
      onOk: async () => {
        if (record.source === 'api') {
          try {
            if (record.algorithmType === AlgorithmType.HOT_REVIVE_AD) {
              await deleteAdRevivePricing(-record.id)
            } else if (record.algorithmType === AlgorithmType.POPULAR_MERCHANT_KA) {
              await deleteAdHotPricing(-record.id)
            } else if (record.algorithmType === AlgorithmType.GOLDEN_SIGNBOARD) {
              await deleteAdSignboardPricing(-record.id)
            } else if (record.algorithmType === AlgorithmType.TRAFFIC_AD) {
              await deleteAdTrafficPricing(-record.id)
            } else if (record.algorithmType === AlgorithmType.TIME_SLOT_AD) {
              await deleteAdTimeSlotPricing(-record.id)
            } else {
              await deleteAdPricing(-record.id)
            }
          } catch (err) {
            message.error((err as Error).message || t('waterfall.deleteFailed'))
            return
          }
          setDataList(prev => prev.filter(item => item.id !== record.id))
          // 团购星星的行由服务端切片持有，本地剔除不会生效，必须重新取一次
          if (isGroupBuyStar) reloadGroupBuyStarRows()
        }
        message.success(t('common.deleteSuccess'))
      },
    })
  }

  // 切换状态（启用/停用）
  const handleToggleStatus = (record: WaterfallSlotConfig) => {
    const newStatus = record.status === ServiceStatus.ENABLED ? ServiceStatus.DISABLED : ServiceStatus.ENABLED
    const actionText = newStatus === ServiceStatus.ENABLED ? t('common.enable') : t('common.disable')

    Modal.confirm({
      className: 'custom-confirm-modal',
      icon: <div className="confirm-icon-wrapper"><span className="confirm-icon-text">!</span></div>,
      title: t('waterfall.confirmToggleTitle', { action: actionText }),
      content: t('waterfall.confirmToggleContent', { action: actionText, name: record.promotionName || `${t('waterfall.slotPositionPrefix')}${record.slotPosition}` }),
      okText: t('common.confirm'),
      cancelText: t('common.cancel'),
      onOk: async () => {
        if (record.source === 'api') {
          try {
            if (record.algorithmType === AlgorithmType.HOT_REVIVE_AD) {
              await updateAdRevivePricingStatus(-record.id, newStatus)
            } else if (record.algorithmType === AlgorithmType.POPULAR_MERCHANT_KA) {
              await updateAdHotPricingStatus(-record.id, newStatus)
            } else if (record.algorithmType === AlgorithmType.GOLDEN_SIGNBOARD) {
              await updateAdSignboardPricingStatus(-record.id, newStatus)
            } else if (record.algorithmType === AlgorithmType.TRAFFIC_AD) {
              await updateAdTrafficPricingStatus(-record.id, newStatus)
            } else if (record.algorithmType === AlgorithmType.TIME_SLOT_AD) {
              await updateAdTimeSlotPricingStatus(-record.id, newStatus)
            } else {
              await updateAdPricingStatus(-record.id, newStatus)
            }
          } catch (err) {
            message.error((err as Error).message || t('waterfall.toggleFailed', { action: actionText }))
            return
          }
          setDataList(prev => prev.map(item => item.id === record.id ? { ...item, status: newStatus } : item))
          setGroupBuyStarRows(prev => prev.map(item => item.id === record.id ? { ...item, status: newStatus } : item))
        }
        message.success(t('waterfall.toggleSuccess', { action: actionText }))
      },
    })
  }

  /** 列配置元数据 */
  const columnMeta = useMemo(() => [
    { key: 'pricingNo', title: t('waterfall.colConfigId') },
    { key: 'promotionName', title: selectedAlgorithmType === AlgorithmType.POPULAR_MERCHANT_KA ? '人氣商家名稱' : selectedAlgorithmType === AlgorithmType.TIME_SLOT_AD ? '時段推薦名稱' : t('waterfall.colAlgorithmName') },
    { key: 'app', title: t('common.colBrand') },
    { key: 'bizChannel', title: t('waterfall.colBizChannel') },
    { key: 'status', title: t('common.colStatus') },
    { key: 'saleStatus', title: t('waterfall.colSaleStatus') },
    { key: 'updatedBy', title: t('waterfall.colLastUpdater') },
    { key: 'updatedAt', title: t('waterfall.colLastUpdateTime') },
    { key: 'action', title: t('common.colAction') },
  ], [t, selectedAlgorithmType])

  const { configComponent, applyConfig } = useColumnConfig('waterfall', columnMeta, [
    { key: 'action', visible: true, locked: 'tail' as const },
  ])

  // 完整列定义（带自定义渲染）
  const columns: ColumnsType<WaterfallSlotConfig> = [
    { 
      title: t('waterfall.colConfigId'),
      dataIndex: 'pricingNo',
      key: 'pricingNo',
      width: 180,
      render: (text: string) => <Tag color="blue">{text || '-'}</Tag>,
    },
    { 
      title: selectedAlgorithmType === AlgorithmType.POPULAR_MERCHANT_KA ? '人氣商家名稱' : selectedAlgorithmType === AlgorithmType.TIME_SLOT_AD ? '時段推薦名稱' : t('waterfall.colAlgorithmName'),
      dataIndex: 'promotionName',
      key: 'promotionName',
      width: 200,
      render: (text: string, record) => (
        <Space size={6}>
          <strong>{text}</strong>
          {record.algorithmType === AlgorithmType.INVINCIBLE_STAR && record.starTargetType === 2 && (
            <Tag color="geekblue">{t('promotionSlotConfig:contentTypeProduct')}</Tag>
          )}
        </Space>
      ),
    },
    { 
      title: t('common.colBrand'), 
      dataIndex: 'app', 
      key: 'app', 
      width: 100,
      render: (v: AppType) => (
        <BrandTag value={v} />
      ),
    },
    {
      title: t('waterfall.colBizChannel'),
      dataIndex: 'bizChannel',
      key: 'bizChannel',
      width: 120,
      render: (v: string) => (
        <Tag color={v === 'food' ? 'orange' : v === 'supermarket' ? 'cyan' : 'purple'}>
          {BIZ_CHANNEL_LABEL[v] || v}
        </Tag>
      ),
    },
    {
      title: t('common.colStatus'),
      dataIndex: 'status',
      key: 'status',
      width: 100,
      render: (_: unknown, record: WaterfallSlotConfig) => (
        <Switch
          checked={record.status === ServiceStatus.ENABLED}
          checkedChildren={t('common.enable')}
          unCheckedChildren={t('common.disable')}
          onChange={() => handleToggleStatus(record)}
        />
      ),
    },
    {
      title: t('waterfall.colSaleStatus'),
      dataIndex: 'saleBlockReason',
      key: 'saleStatus',
      width: 200,
      // 定价开关就是可购依据（2026-12-03 定版）：算法停用/删除不再影响售卖，
      // 本列只在"绑定坏了"时报警（类型/品牌失配、指向不存在的算法）。
      render: (reason: string | undefined, record: WaterfallSlotConfig) => {
        if (record.status !== ServiceStatus.ENABLED) return <Tag>{t('waterfall.saleStatusPricingDisabled')}</Tag>
        return <Tag color={reason ? 'orange' : 'green'}>{saleStatusText(t, reason)}</Tag>
      },
    },
    {
      title: t('waterfall.colLastUpdater'),
      dataIndex: 'updatedBy',
      key: 'updatedBy',
      width: 120,
      render: (v: string) => (
        <span style={{ whiteSpace: 'nowrap' }}>{v}</span>
      ),
    },
    {
      title: t('waterfall.colLastUpdateTime'),
      dataIndex: 'updatedAt',
      key: 'updatedAt',
      width: 180,
      render: (v: string) => (
        <span style={{ whiteSpace: 'nowrap' }}>{v}</span>
      ),
    },
    {
      title: t('common.colAction'),
      key: 'action',
      width: 140,
      fixed: 'right' as const,
      render: (_, record) => (
        <Space size={0} split={<span className="action-split">|</span>}>
          <Button 
            type="link" 
            size="small" 
            onClick={() => navigate(pricingFormPath(record, true))}
          >
            {t('common.detail')}
          </Button>
          <Button 
            type="link" 
            size="small" 
            onClick={() => navigate(pricingFormPath(record))}
          >
            {t('common.edit')}
          </Button>
          <Button 
            type="link" 
            size="small" 
            danger
            onClick={() => handleDelete(record)}
          >
            {t('common.delete')}
          </Button>
        </Space>
      ),
    },
  ]

  // ===== 卡片选择主界面 =====
  if (selectedAlgorithmType === null) {
    return (
      <div className="content-area">
        <div style={{
          position: 'relative', background: 'var(--surface-2)', marginBottom: 16,
          borderRadius: 12, boxShadow: '0 2px 12px rgba(0,0,0,0.06)',
          overflow: 'hidden',
        }}>
          <div style={{
            height: 3, background: 'linear-gradient(90deg, #E8720C, #F59432, #FFB347, #F59432, #E8720C)',
            backgroundSize: '200% 100%', animation: 'headerGradientShift 4s ease infinite',
          }} />
          <div style={{
            padding: '16px 24px', display: 'flex', alignItems: 'center',
            justifyContent: 'space-between', animation: 'headerFadeSlideIn 0.5s ease',
          }}>
            <div>
              <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: 'var(--info)' }}>
                <WalletOutlined style={{ marginRight: 8 }} />
                {t('waterfall.salesPricing')}
              </h2>
              <p style={{ margin: '6px 0 0', color: 'var(--text-3)', fontSize: 12 }}>
                {t('waterfall.salesPricingDesc')}
              </p>
            </div>
          </div>
        </div>

        <Card style={{ marginBottom: 16 }} bodyStyle={{ padding: '5px 24px' }}>
          <Tabs
            activeKey={bizTypeTab}
            onChange={(key) => setSearchParams({ module: key })}
            items={['delivery', 'groupBuy'].map(tabKey => ({
              key: tabKey,
              label: tabKey === 'delivery' ? t('waterfall.bizDelivery') : t('waterfall.bizGroupBuy'),
              children: (
                <div className="algo-card-stage" style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))',
                  gap: 16,
                }}>
                  {(tabKey === 'delivery' ? deliveryCardOrder : groupBuyCardOrder).sortCards(
                    ALGORITHM_TYPE_CARDS.filter(card => TAB_ALGORITHM_MAP[tabKey].includes(card.type)),
                    card => card.type,
                  ).map(card => {
                      const cardOrder = tabKey === 'delivery' ? deliveryCardOrder : groupBuyCardOrder
                      const enabled = card.type === AlgorithmType.INVINCIBLE_STAR || card.type === AlgorithmType.HOT_REVIVE_AD || card.type === AlgorithmType.POPULAR_MERCHANT_KA || card.type === AlgorithmType.GOLDEN_SIGNBOARD || card.type === AlgorithmType.TRAFFIC_AD || card.type === AlgorithmType.TIME_SLOT_AD
                      /** hero 款：与算法库/广告销售共用同一套渐变/徽记；按钮保持本菜单自身的 查看/調整定價 */
                      const hero = HERO_CARD_STYLES[card.type]
                      return (
                        <div
                          key={card.type}
                          className={`algo-card-wrapper${hero ? ` algo-card-hero algo-card-hero--${hero.variant}` : ` algo-card-wrapper--${ALGO_CARD_COLOR_MAP[card.type]}`}${!enabled ? ' disabled' : ''}`}
                          onClick={() => enabled && handleSelectType(card.type)}
                          {...cardOrder.getDragProps(card.type)}
                        >
                          <div className="algo-card-inner" style={hero ? { background: hero.gradient } : undefined}>
                            <div className="algo-card-icon">{hero ? renderHeroMark(card.type) : card.icon}</div>
                            <h3 className="algo-card-title">{ALGORITHM_TYPE_LABEL[card.type]}</h3>
                            <AdPromotionDescription type={card.type} />
                            <div className="algo-card-tag">
                              {enabled ? (
                                <Tag color="blue">{t('waterfall.viewAdjustPricing')}</Tag>
                              ) : (
                                <Tag color="default">{t('waterfall.comingSoon')}</Tag>
                              )}
                            </div>
                          </div>
                        </div>
                      )
                    })}
                </div>
              ),
            }))}
          />
        </Card>
      </div>
    )
  }

  // ===== 列表视图 =====
  return (
    <div className="content-area">
      {/* 标题区域 */}
      <div style={{
        position: 'relative', background: 'var(--surface-2)', marginBottom: 16,
        borderRadius: 12, boxShadow: '0 2px 12px rgba(0,0,0,0.06)',
        overflow: 'hidden',
      }}>
        <div style={{
          height: 3, background: 'linear-gradient(90deg, #E8720C, #F59432, #FFB347, #F59432, #E8720C)',
          backgroundSize: '200% 100%', animation: 'headerGradientShift 4s ease infinite',
        }} />
        <div style={{
          padding: '16px 24px', display: 'flex', alignItems: 'center',
          justifyContent: 'space-between', animation: 'headerFadeSlideIn 0.5s ease',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
            <Button type="primary" icon={<ArrowLeftOutlined />}
              onClick={handleBackToCards}
              style={{
                backgroundColor: 'var(--brand)', borderColor: 'var(--brand)',
                borderRadius: 8, height: 36, padding: '0 16px',
                display: 'flex', alignItems: 'center', gap: 6,
                boxShadow: '0 2px 6px rgba(232,114,12,0.25)',
                transition: 'all 0.25s cubic-bezier(0.4, 0, 0.2, 1)',
              }}
            >{t('common.back')}</Button>
            <div style={{ width: 1, height: 20, background: '#E8E8E8' }} />
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: 'var(--info)' }}>{t('waterfall.pricingList')}</h2>
              {selectedAlgorithmType != null && (
                <span style={{ fontSize: 14, color: 'var(--text-2)' }}>
                  {ALGORITHM_TYPE_CARDS.find(c => c.type === selectedAlgorithmType)?.icon} {ALGORITHM_TYPE_LABEL[selectedAlgorithmType]}
                </span>
              )}
            </div>
          </div>
        </div>
      </div>

      {isGroupBuyStar && (
        <Tabs
          activeKey={targetTab}
          onChange={handleTargetChange}
          items={[
            { key: 'store', label: t('recommend.starPricingStoreTab') },
            { key: 'product', label: t('recommend.starPricingProductTab') },
          ]}
        />
      )}

      {/* 查询区域 */}
      <div className="search-section">
        <Form layout="inline" form={searchForm} onFinish={handleSearch}>
          <Form.Item label={t('waterfall.colConfigId')} name="adId">
            <Input placeholder={t('waterfall.placeholderConfigId')} allowClear />
          </Form.Item>
          <Form.Item label={selectedAlgorithmType === AlgorithmType.POPULAR_MERCHANT_KA ? '人氣商家名稱' : selectedAlgorithmType === AlgorithmType.TIME_SLOT_AD ? '時段推薦名稱' : t('waterfall.colAlgorithmName')} name="promotionName">
            <Select 
              placeholder={t('waterfall.placeholderSearch')} 
              allowClear
              showSearch
              optionFilterProp="label"
              options={isGroupBuyStar
                ? [...new Set(scopedData.map(item => item.algorithmName).filter(Boolean))].map(name => ({ label: name, value: name }))
                : allAlgorithms.map(a => ({ label: a.algoName, value: a.algoName }))}
            />
          </Form.Item>
          <Form.Item label={t('waterfall.colBizChannel')} name="bizChannel">
            <Select placeholder={t('common.all')} options={bizChannelOptions} allowClear />
          </Form.Item>
          <Form.Item label={t('common.colBrand')} name="app">
            <Select placeholder={t('common.all')} options={tAppOptions} allowClear />
          </Form.Item>
          <Form.Item label={t('common.colStatus')} name="status">
            <Select placeholder={t('common.all')} options={tServiceStatusOptions} allowClear />
          </Form.Item>
          <Form.Item>
            <div className="search-actions">
              <Button type="primary" htmlType="submit" icon={<SearchOutlined />}>{t('common.search')}</Button>
              <Button onClick={handleReset} icon={<ReloadOutlined />}>{t('common.reset')}</Button>
            </div>
          </Form.Item>
        </Form>
      </div>

      {/* 功能区域 */}
      <div className="action-section">
        <div className="action-section-left">
          {hasPermission('promotion-waterfall:export') && (
            <Button className="btn-export" icon={<ExportOutlined />} disabled={!filteredData.length} onClick={handleExport}>
              {t('common.export')}
            </Button>
          )}
        </div>
        <div className="action-section-right">
          <Button 
            type="primary" 
            icon={<PlusOutlined />}
            onClick={() => navigate(pricingFormPath())}
          >
            {t('common.add')}
          </Button>
          {configComponent}
        </div>
      </div>

      {/* 列表区域 */}
      <div className="table-section">
        <Table<WaterfallSlotConfig>
          rowKey="id"
          columns={applyConfig(columns)}
          dataSource={filteredData}
          scroll={{ x: 1300 }}
          pagination={{
            current: pagination.page,
            pageSize: pagination.size,
            showTotal: (total) => t('common.total', { count: total }),
            showSizeChanger: true,
            pageSizeOptions: ['10', '20', '50', '100'],
            showQuickJumper: true,
            onChange: (page, size) => setPagination({ page: size !== pagination.size ? 1 : page, size }),
          }}
        />
      </div>

      {/* 新增/编辑弹窗 */}
      <Modal
        title={editingRecord ? t('waterfall.editSlotConfig') : t('waterfall.addSlotConfig')}
        open={modalVisible}
        onOk={handleSubmit}
        onCancel={() => {
          setModalVisible(false)
          form.resetFields()
          setEditingRecord(null)
          setAlgorithmType(undefined)
          setAlgorithmOptions([])
          setModalAlgoBrand(undefined)
        }}
        width={1100}
        okText={t('common.confirm')}
        cancelText={t('common.cancel')}
      >
        <Form form={form} layout="vertical" style={{ marginTop: 24 }}>
          {/* 基础信息区 */}
          <Card title={t('waterfall.basicInfo')} size="small" style={{ marginBottom: 16 }}>
            <Form.Item 
              label={t('common.colBrand')} 
              name="app" 
              rules={[{ required: true, message: t('waterfall.brandRequired') }]}
            >
              <Select placeholder={t('waterfall.selectPlaceholder')} options={APP_OPTIONS} />
            </Form.Item>

            <Form.Item 
              label={t('waterfall.placementPage')} 
              name="channel" 
              rules={[{ required: true, message: t('waterfall.placementRequired') }]}
            >
              <Select placeholder={t('waterfall.selectPlaceholder')} options={CHANNEL_OPTIONS} />
            </Form.Item>

            <Form.Item 
              label={t('waterfall.adType')} 
              rules={[{ required: true, message: t('waterfall.adTypeRequired') }]}
            >
              <Select 
                placeholder={t('waterfall.selectAdTypePlaceholder')} 
                options={tAlgorithmTypeOptions}
                onChange={handleAlgorithmTypeChange}
                value={algorithmType}
              />
            </Form.Item>

            <Form.Item 
              label={t('waterfall.colAlgorithmName')} 
              name="algorithmId"
              rules={[{ required: true, message: t('waterfall.algorithmRequired') }]}
            >
              <Select 
                placeholder={t('waterfall.selectAlgorithmFirst')} 
                options={algorithmOptions.map(alg => ({ label: alg.algoName, value: alg.id }))}
                onChange={handleAlgorithmChange}
                disabled={!algorithmType}
              />
            </Form.Item>

            <Form.Item 
              label={t('waterfall.adType')}
              name="algorithmType"
            >
              <Input 
                placeholder={t('waterfall.autoShowAfterSelect')} 
                disabled 
                suffix={
                  (() => {
                    const algorithmType = form.getFieldValue('algorithmType') as AlgorithmType | undefined
                    return algorithmType ? (
                      <Tag color={ALGORITHM_TYPE_COLOR[algorithmType]}>
                        {ALGORITHM_TYPE_LABEL[algorithmType]}
                      </Tag>
                    ) : null
                  })()
                }
              />
            </Form.Item>

            <Form.Item label={t('common.colBrand')}>
              {modalAlgoBrand ? (
                <BrandTag value={modalAlgoBrand} />
              ) : (
                <span style={{ color: 'var(--text-4)' }}>{t('waterfall.selectAlgorithmNameFirst')}</span>
              )}
            </Form.Item>
          </Card>

          {/* 关键参数调整区 */}
          <Card title={t('waterfall.slotParamsConfig')} size="small" style={{ marginBottom: 16 }}>
            <Alert
              message={t('waterfall.tipTitle')}
              description={t('waterfall.slotParamsTip')}
              type="warning"
              showIcon
              style={{ marginBottom: 16 }}
            />

            {/* 购买上限/间隔天数 */}
            {continuousPurchase === 'support' && (
              <Form.Item 
                label={t('waterfall.purchaseLimit')} 
                name="purchaseLimit"
                rules={[{ required: true, message: t('waterfall.purchaseLimitRule') }]}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={{ color: 'var(--text-2)', fontWeight: 500 }}>{t('waterfall.within')}</span>
                  <InputNumber min={1} max={365} placeholder={t('waterfall.daysPlaceholder')} style={{ width: 100 }} />
                  <span style={{ color: 'var(--text-2)', fontWeight: 500 }}>{t('waterfall.daysInMaxBuy')}</span>
                  <InputNumber min={1} max={100} placeholder={t('waterfall.quantity')} style={{ width: 100 }} />
                  <span style={{ color: 'var(--text-2)', fontWeight: 500 }}>{t('waterfall.slotsUnit')}</span>
                </div>
              </Form.Item>
            )}

            {continuousPurchase === 'notSupport' && (
              <Form.Item 
                label={t('waterfall.intervalDays')} 
                name="purchaseInterval"
                rules={[{ required: true, message: t('waterfall.intervalDaysRule') }]}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={{ color: 'var(--text-2)', fontWeight: 500 }}>{t('waterfall.interval')}</span>
                  <InputNumber min={1} max={365} placeholder={t('waterfall.daysPlaceholder')} style={{ width: 100 }} />
                  <span style={{ color: 'var(--text-2)', fontWeight: 500 }}>{t('waterfall.daysCanBuy')}</span>
                </div>
              </Form.Item>
            )}

            {/* 商家限制 */}
            <Form.Item 
              label={t('waterfall.merchantLimit')} 
              name="merchantLimit"
              valuePropName="checked"
              getValueFromEvent={(checked) => checked ? 'unlimited' : 'limited'}
              getValueProps={(value) => ({ checked: value === 'unlimited' })}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
                <Switch 
                  checkedChildren={t('waterfall.unlimited')} 
                  unCheckedChildren={t('waterfall.limited')}
                  defaultChecked
                />
                {merchantLimit === 'limited' && (
                  <Button 
                    size="small"
                    onClick={() => setMerchantModalVisible(true)}
                  >
                    {t('waterfall.selectMerchants')}
                  </Button>
                )}
              </div>
            </Form.Item>

            {/* 销售区域 */}
            <Form.Item 
              label={t('waterfall.salesRegion')} 
              name="regionLimit"
              valuePropName="checked"
              getValueFromEvent={(checked) => checked ? 'unlimited' : 'limited'}
              getValueProps={(value) => ({ checked: value === 'unlimited' })}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
                <Switch 
                  checkedChildren={t('waterfall.unlimited')} 
                  unCheckedChildren={t('waterfall.limited')}
                  defaultChecked
                />
                {regionLimit === 'limited' && (
                  <Checkbox.Group options={tRegionOptions} />
                )}
              </div>
            </Form.Item>
          </Card>

          {/* 状态区 */}
          <Form.Item 
            label={t('common.colStatus')} 
            name="status" 
            valuePropName="checked"
            getValueFromEvent={(checked) => checked ? ServiceStatus.ENABLED : ServiceStatus.DISABLED}
            getValueProps={(value) => ({ checked: value === ServiceStatus.ENABLED })}
          >
            <Switch checkedChildren={t('common.enable')} unCheckedChildren={t('common.disable')} defaultChecked />
          </Form.Item>
        </Form>
      </Modal>

      {/* 商家选择弹窗 */}
      <Modal
        title={t('waterfall.selectMerchants')}
        open={merchantModalVisible}
        onOk={() => {
          setMerchantModalVisible(false)
          form.setFieldsValue({ merchantIds: selectedMerchants })
        }}
        onCancel={() => setMerchantModalVisible(false)}
        width={800}
      >
        <div style={{ padding: '16px 0' }}>
          <Alert
            message={t('waterfall.selectMerchantTip')}
            type="info"
            showIcon
            style={{ marginBottom: 16 }}
          />
          <Table
            rowKey="id"
            columns={[
              { title: t('waterfall.colMerchantId'), dataIndex: 'id', width: 100 },
              { title: t('waterfall.colMerchantName'), dataIndex: 'name' },
              { title: t('waterfall.colRegion'), dataIndex: 'region' },
            ]}
            dataSource={[
              { id: 101, name: '商家A', region: '澳門' },
              { id: 102, name: '商家B', region: '氹仔' },
              { id: 103, name: '商家C', region: '珠海' },
            ]}
            rowSelection={{
              type: 'checkbox',
              selectedRowKeys: selectedMerchants,
              onChange: (selectedRowKeys) => setSelectedMerchants(selectedRowKeys as number[]),
            }}
            pagination={{ pageSize: 10 }}
          />
        </div>
      </Modal>

      {/* 查看详情弹窗 */}
      <Modal
        title={t('waterfall.configDetail')}
        open={detailVisible}
        onCancel={() => {
          setDetailVisible(false)
          setViewingRecord(null)
        }}
        footer={[
          <Button key="close" onClick={() => {
            setDetailVisible(false)
            setViewingRecord(null)
          }}>
            {t('common.close')}
          </Button>,
        ]}
        width={800}
      >
        {viewingRecord && (
          <>
            <Descriptions bordered column={2} size="small">
              <Descriptions.Item label={t('common.colBrand')} span={2}>
                <BrandTag value={viewingRecord.app} />
              </Descriptions.Item>
              <Descriptions.Item label={t('waterfall.placementPage')}>
                {CHANNEL_LABEL[viewingRecord.channel]}
              </Descriptions.Item>
              <Descriptions.Item label={viewingRecord.algorithmType === AlgorithmType.POPULAR_MERCHANT_KA ? '人氣商家名稱' : viewingRecord.algorithmType === AlgorithmType.TIME_SLOT_AD ? '時段推薦名稱' : t('waterfall.colAlgorithmName')} span={2}>
                <strong>{viewingRecord.algorithmName}</strong>
              </Descriptions.Item>
              <Descriptions.Item label={t('waterfall.adType')}>
                <Tag color={ALGORITHM_TYPE_COLOR[viewingRecord.algorithmType]}>
                  {ALGORITHM_TYPE_LABEL[viewingRecord.algorithmType]}
                </Tag>
              </Descriptions.Item>
              <Descriptions.Item label={t('algorithm.colAlgorithmId')}>
                <code style={{ background: 'var(--surface-1)', padding: '2px 6px', borderRadius: 4 }}>
                  {String(viewingRecord.algorithmId).padStart(6, '0')}
                </code>
              </Descriptions.Item>
              <Descriptions.Item label={t('common.colStatus')} span={2}>
                <Badge
                  status={viewingRecord.status === ServiceStatus.ENABLED ? 'success' : 'default'}
                  text={viewingRecord.status === ServiceStatus.ENABLED ? t('common.enable') : t('common.disable')}
                />
              </Descriptions.Item>
            </Descriptions>

            <Divider orientation="left">{t('waterfall.keyParamsConfig')}</Divider>
            <Card size="small">
              <Descriptions column={1} size="small">
                {viewingRecord.purchaseLimit && (
                  <Descriptions.Item label={t('waterfall.purchaseLimit')}>
                    {t('waterfall.purchaseLimitDesc', { days: viewingRecord.purchaseLimit.days, quantity: viewingRecord.purchaseLimit.quantity })}
                  </Descriptions.Item>
                )}
                {viewingRecord.purchaseInterval && (
                  <Descriptions.Item label={t('waterfall.intervalDays')}>
                    {t('waterfall.intervalDaysDesc', { days: viewingRecord.purchaseInterval })}
                  </Descriptions.Item>
                )}
                <Descriptions.Item label={t('waterfall.merchantLimit')}>
                  <Tag color={viewingRecord.merchantLimit === 'limited' ? 'red' : 'green'}>
                    {viewingRecord.merchantLimit === 'limited' ? t('waterfall.limitedMerchants', { count: viewingRecord.merchantIds?.length || 0 }) : t('waterfall.unlimited')}
                  </Tag>
                  {viewingRecord.merchantLimit === 'limited' && viewingRecord.merchantIds && viewingRecord.merchantIds.length > 0 && (
                    <div style={{ marginTop: 8 }}>
                      {t('waterfall.selectedMerchantIds')}{viewingRecord.merchantIds.join(', ')}
                    </div>
                  )}
                </Descriptions.Item>
                <Descriptions.Item label={t('waterfall.salesRegion')}>
                  <Tag color={viewingRecord.regionLimit === 'limited' ? 'red' : 'green'}>
                    {viewingRecord.regionLimit === 'limited' ? t('waterfall.limitedRegions', { count: viewingRecord.regionIds?.length || 0 }) : t('waterfall.unlimited')}
                  </Tag>
                  {viewingRecord.regionLimit === 'limited' && viewingRecord.regionIds && viewingRecord.regionIds.length > 0 && (
                    <div style={{ marginTop: 8 }}>
                      {t('waterfall.selectedRegions')}{viewingRecord.regionIds.map(id => REGION_LABEL_KEY[id] ? t(REGION_LABEL_KEY[id]) : String(id)).join(', ')}
                    </div>
                  )}
                </Descriptions.Item>
              </Descriptions>
            </Card>

            <Divider orientation="left">{t('waterfall.updateInfo')}</Divider>
            <Descriptions bordered column={2} size="small">
              <Descriptions.Item label={t('waterfall.colLastUpdater')}>
                {viewingRecord.updatedBy}
              </Descriptions.Item>
              <Descriptions.Item label={t('waterfall.colLastUpdateTime')}>
                {viewingRecord.updatedAt}
              </Descriptions.Item>
              <Descriptions.Item label={t('waterfall.createdAt')} span={2}>
                {viewingRecord.createdAt}
              </Descriptions.Item>
            </Descriptions>
          </>
        )}
      </Modal>

    </div>
  )
}
