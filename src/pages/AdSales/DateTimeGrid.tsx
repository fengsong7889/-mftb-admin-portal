import { useState, useMemo, useEffect, useRef, useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { Card, Tag, Space, message, Empty, Button, Table, Select, Modal, Form, Popconfirm, Segmented } from 'antd'
import {
  CalendarOutlined,
  ShopOutlined,
  SearchOutlined,
  ReloadOutlined,
  ShoppingCartOutlined,
  DeleteOutlined,
} from '@ant-design/icons'
import { useNavigate } from 'react-router-dom'
import dayjs from 'dayjs'
import type { Dayjs } from 'dayjs'
import {
  calcSlotPrice,
  getNoDiscountSlotsByRow,
  type InventoryItem,
  RECOMMEND_TYPE_CONFIGS,
} from './types'
import { Region, AlgorithmType, RecommendChannel } from '@mftb/contracts/recommendConstants'
import { AdBusinessType, StarTarget } from '@mftb/contracts/starAlgorithm'
import GradientDiscountBanner from './GradientDiscountBanner'
import AdRefundEntry from '../_shared/ad-promotion/AdRefundEntry'
import AdRefundNotice from '../_shared/ad-promotion/AdRefundNotice'
import { getSystemRuleValue } from '@/hooks/useSystemRules'
import { MEAL_SLOT_KEYS, MEAL_SLOT_CELL_INDEXES, getMealSlotWindow } from '../_shared/ad-promotion/mealSlotWindows'
import { isPricingBlockedForStore } from '../_shared/ad-promotion/pricingBlockFilter'
import {
  fetchAdAlgorithms,
  fetchAdInventory,
  fetchAdPricingActive,
  fetchAdPricingList,
  placeAdStarOrder,
  lockAdCells,
  unlockAdCells,
  type AdInventoryCell,
  type AdInventoryVO,
} from '@/api/adPromotion'
import { fetchStores, fetchStoreBdOptions, type StoreItem } from '@/api/store'
import { fetchCatalogGroups, type WaterfallCatalogItem } from '@/api/waterfallCatalog'
import ProductPickerModal, { MAX_SELECTED_PRODUCTS } from './ProductPickerModal'
import TruncatedText from './TruncatedText'
import { ProductStorePanel } from './ProductStoreSummary'
import { summarizeStoreGroups } from './productStoreGroups'
import { fetchFinAccountBalance } from '@/api/finance'
import {
  REGION_LIST,
  BACKEND_TO_UI_BRAND,
  UI_TO_BACKEND_BRAND,
  DEFAULT_MULTI_SLOT_DISCOUNT_TIERS,
  PRESALE_OPEN_HOUR,
  PURCHASE_CHANNELS_WITH_GROUP_BUY,
  getSellableDays,
  isPresaleDate,
  getPresaleOpenTime,
  parseDiscountTiers,
} from '../_shared/ad-promotion/gridConstants'
import NoPricingOption from '../_shared/ad-promotion/components/NoPricingOption'
import DateStrip from '../_shared/ad-promotion/DateStrip'
import BatchDateAddModal from '../_shared/ad-promotion/BatchDateAddModal'
import { useDateTimeGridCommon, type GridCartItem } from '../_shared/ad-promotion/useDateTimeGridCommon'
import { readWeekdayFull, readWeekdayShort } from '../_shared/ad-promotion/weekdayLabels'
import { MonthTabBar } from './components/pickerShared'
import {
  ConflictModal,
  SuccessModal,
  SoldOutModal,
  PresaleInfoModal,
} from '../_shared/ad-promotion/GridModals'

// 商品推广画笔式投放文案已接入 adSales 命名空间：
// brushHintLine / brushGateLine / brushGateTag / brushReassigned / multiProductNote（繁中真源→gen-zhcn→sync-backend）

// 第一阶段临时文案：第二阶段替换为 adSales i18n 键并同步繁中/简中/英文。
const PRODUCT_GROUP_LABEL = '集團名稱'

// 使用共享的 GridCartItem 类型，mealSlotKey 在 AdSales 中始终提供
type CartItem = GridCartItem

/** 组合商圈接口 */
interface RegionCombination {
  id: number
  name: string
  regions: Region[]
  hasDiscount: boolean  // 是否有折扣
}

/** Mock数据 - 组合商圈 */
const _MOCK_REGION_COMBINATIONS: RegionCombination[] = [
  {
    id: 1,
    name: '澳門區域組合',
    regions: [Region.KOKSAA, Region.COSTA, Region.SANMA, Region.SANWONG, Region.HKM],
    hasDiscount: true,
  },
  {
    id: 2,
    name: '氹仔區域組合',
    regions: [Region.FAHUA, Region.AIRPORT, Region.LHOTEL, Region.RHOTEL, Region.UM, Region.HACS],
    hasDiscount: true,
  },
  {
    id: 3,
    name: '全區域組合',
    regions: [Region.KOKSAA, Region.COSTA, Region.SANMA, Region.SANWONG, Region.HKM, Region.FAHUA, Region.AIRPORT, Region.LHOTEL, Region.RHOTEL, Region.UM, Region.HACS],
    hasDiscount: false,
  },
]

interface DateTimeGridProps {
  inventoryItem: InventoryItem
  storeMode?: boolean
  /** 锁定业务频道（团购到店=4）：隐藏频道下拉，算法候选与取价均按该频道切片 */
  fixedChannel?: number
  /** 商品推广购买模式：选集团+商品替代选门店，从集团推广金账户扣款（团购到店专用） */
  productMode?: boolean
  /**
   * 按天售卖模式（团购到店无敌星星）：格子表不拆餐段，每格=1个商圈×1天，
   * 下单 mealSlot='fullDay'，库存聚合 5 个餐段取最差状态与总价。
   */
  dayMode?: boolean
  /**
   * 本 Tab 可用的業務頻道集合（外卖到家 Tab 传 DELIVERY_TAB_CHANNELS）。
   * 频道候选真源是不区分 Tab 的定价表，不收窄就会把团购到店递进外卖 Tab 的下拉；
   * 未传时保持原行为（团购两个子页由 fixedChannel 锁定，本来就不走频道候选查询）。
   */
  allowedChannels?: number[]
  /**
   * 本入口的「查看訂單」跳转地址（由广告销售页按当前 Tab 带上频道范围）。
   * 未传时保持旧行为（店鋪推廣入口不分流），否则团购/外卖两个 Tab 会看到同一份全量订单。
   */
  viewOrdersUrl?: string
}

/** 算法 → 品牌映射（选择算法后自动带出品牌） */
const _ALGORITHM_BRAND_MAP: Record<string, string> = {
  invincible_star: 'shanfeng',
  new_store_ad: 'mfood',
  hot_revive: 'shanfeng',
  exclusive_merchant: 'mfood',
  traffic_ad: 'shanfeng',
  guess_you_like: 'shanfeng',
  organic_traffic: 'mfood',
  search_algo: 'shanfeng',
}

/** Mock数据 - 算法退款配置（对应销售定价中的退款开关） */
const ALGORITHM_REFUND_CONFIG: Record<string, boolean> = {
  invincible_star: true,   // 无敌星星：允许退款
  new_store_ad: false,     // 新店广告：不允许退款
  hot_revive: true,        // 盘活复苏：允许退款
  exclusive_merchant: false, // 联盟商家：不允许退款
  traffic_ad: true,        // 流量广告：允许退款
  guess_you_like: false,   // 猜你喜欢：不允许退款
  organic_traffic: true,   // 自然流量：允许退款
  search_algo: true,       // 搜索算法：允许退款
}

// MEAL_TIME_SLOTS 定义移入组件内部以使用 t() 翻譯 labels
// 在组件内部通过 useMemo 创建

/** 时段锁定时长（秒），从规则配置动态读取 */
const DEFAULT_LOCK_SECONDS = 60

export default function DateTimeGrid({ inventoryItem, storeMode, fixedChannel, productMode, dayMode, allowedChannels, viewOrdersUrl }: DateTimeGridProps) {
  const { t } = useTranslation('adSales')
  const { t: tr } = useTranslation()
  const navigate = useNavigate()
  // 从规则配置动态读取锁定时长
  const LOCK_DURATION_SECONDS = getSystemRuleValue<number>('ad_click_cart_lock_seconds') || DEFAULT_LOCK_SECONDS
  const LOCK_DURATION_MS = LOCK_DURATION_SECONDS * 1000
  // 时段定义（含翻译）：时间窗取规则中心统一口径；格子索引是后端库存匹配键，不由时间窗推导
  // dayMode 时返回单个虚拟「全天」段，覆盖所有 48 个半小时格子索引，使现有渲染代码自然只输出 1 列
  const MEAL_TIME_SLOTS = useMemo(() => {
    if (dayMode) return [{
      key: 'fullDay',
      label: '全天',
      timeRange: '00:00-24:00',
      startHour: 0,
      slots: Array.from({ length: 48 }, (_, i) => i),
    }]
    return MEAL_SLOT_KEYS.map(key => {
      const w = getMealSlotWindow(key)
      return {
        key,
        label: t(key),
        timeRange: `${w.startLabel}-${w.endLabel}`,
        startHour: Math.floor(w.startMin / 60),
        slots: MEAL_SLOT_CELL_INDEXES[key],
      }
    })
  }, [t, dayMode])

  // 星期标签（含翻译）
  const WEEKDAY_LABELS = readWeekdayFull(t)

  // 商圈名称翻译映射
  const REGION_NAME_MAP: Record<number, string> = useMemo(() => ({
    [Region.KOKSAA]: t('regionKOKSAA'),
    [Region.COSTA]: t('regionCOSTA'),
    [Region.SANMA]: t('regionSANMA'),
    [Region.SANWONG]: t('regionSANWONG'),
    [Region.HKM]: t('regionHKM'),
    [Region.FAHUA]: t('regionFAHUA'),
    [Region.AIRPORT]: t('regionAIRPORT'),
    [Region.LHOTEL]: t('regionLHOTEL'),
    [Region.RHOTEL]: t('regionRHOTEL'),
    [Region.UM]: t('regionUM'),
    [Region.HACS]: t('regionHACS'),
    [Region.GONGBEI]: t('regionGONGBEI'),
    [Region.HENGQIN]: t('regionHENGQIN'),
  }), [t])

  // 翻译后的商圈列表
  const translatedRegionList = useMemo(() =>
    REGION_LIST.map(r => ({ ...r, name: REGION_NAME_MAP[Number(r.key)] || r.name })),
  [REGION_NAME_MAP])



  // ===== 真实接口接线 =====
  // 方案下拉（無敵星星按廣告名稱選定價，value=定價ID）
  const [algorithmOptions, setAlgorithmOptions] = useState<Array<{ label: string; value: string }>>([])
  const [algorithmMetaMap, setAlgorithmMetaMap] = useState<Record<string, { apiId: number; pricingId?: number; refundEnabled?: number; cancelFeeTiers?: string }>>({})
  const [_algorithmBrandOverrides, setAlgorithmBrandOverrides] = useState<Record<string, string>>({})
  // 门店下拉（真实门店，value=storeCode）
  const [storeOptions, setStoreOptions] = useState<Array<{ label: string; value: string }>>([])
  const [storeMap, setStoreMap] = useState<Record<string, StoreItem>>({})
  const [bdOptions, setBdOptions] = useState<Array<{ label: string; value: string }>>([])
  // 真实库存（查询后加载：格子售罄状态 + 预售窗口 + 折扣梯度）
  const [inventoryData, setInventoryData] = useState<AdInventoryVO | null>(null)
  const [batchRegions, setBatchRegions] = useState<string[]>([])
  const [batchMeals, setBatchMeals] = useState<string[]>([])

  // 可售天数（AdSales 使用真实预售天数）
  const sellableDays = inventoryData ? inventoryData.presaleDays : getSellableDays(inventoryItem.algorithmType)

  // 生成所有日期列表（从当天开始，不展示已过去的日期）
  const allDates = useMemo(() => {
    const availableStart = dayjs(inventoryItem.availableStartDate)
    const today = dayjs().startOf('day')
    // 起始日期取当天和可购买起始日期的较晚者
    const startDate = today.isAfter(availableStart) ? today : availableStart
    // 真实库存：预售窗口 + 7 天待开售展示；否则用库存项的可购窗口
    const endDate = inventoryData
      ? today.add(inventoryData.presaleDays + 6, 'day')
      : dayjs(inventoryItem.availableEndDate)
    const dates: Dayjs[] = []
    
    let current = startDate
    while (current <= endDate) {
      dates.push(current)
      current = current.add(1, 'day')
    }
    return dates
  }, [inventoryItem.availableStartDate, inventoryItem.availableEndDate, inventoryData])

  // 使用共享 hook 管理状态和逻辑
  const common = useDateTimeGridCommon({
    lockDurationSeconds: LOCK_DURATION_SECONDS,
    sellableDays,
    mealTimeSlots: MEAL_TIME_SLOTS,
    translatedRegionList,
    multiSlotTiers: [],
    allDates,
  })

  // 解构常用值
  const {
    selectedDates, setSelectedDates, setActiveDate, hoveredDate, setHoveredDate,
    selectedCells, setSelectedCells,
    cartItems, setCartItems, hasCartItems,
    currentPage, setCurrentPage, pageSize, totalPages, dateList,
    isPaymentModalVisible, setIsPaymentModalVisible,
    isSuccessModalVisible, setIsSuccessModalVisible,
    isSoldOutModalVisible, setIsSoldOutModalVisible,
    soldOutDetails, setSoldOutDetails,
    isConflictModalVisible, setIsConflictModalVisible,
    pendingAction, setPendingAction,
    presaleInfo, setPresaleInfo,
    searchBrand, setSearchBrand,
    searchAlgorithm, setSearchAlgorithm,
    searchStoreName, setSearchStoreName,
    searchBD, setSearchBD,
    hasSearched, setHasSearched,
    currentTime,
    handleDateClick, handleConfirmSwitch, handleCancelSwitch, autoSelectFirstDate,
  } = common

  /** 業務頻道（品牌 → 頻道 → 算法）：無敵星星定價按「算法×頻道」配置；fixedChannel 時鎖定不可改 */
  const [searchChannel, setSearchChannel] = useState<number | null>(fixedChannel ?? null)
  /**
   * 頻道候選 = 本入口允許的全部頻道，不再按定價表收窄（2026-12-15 用戶口徑）。
   * 品牌沒有配置定價時頻道也必須可選，否則「業務頻道 + 廣告名稱」同時灰掉會被誤判成系統故障；
   * 「該頻道沒有定價」改由廣告名稱下拉的空態文案承擔。
   */
  const allowedChannelCodes = useMemo(
    () => (fixedChannel != null ? [fixedChannel] : (allowedChannels ?? PURCHASE_CHANNELS_WITH_GROUP_BUY)),
    [fixedChannel, allowedChannels],
  )

  /* 商品推广模式：集团 → 商品池 → 当前画笔商品；集团候选只走真实目录接口，无 Mock 兖底。 */
  const [catalogGroups, setCatalogGroups] = useState<Array<{ groupCode: string; groupName: string }>>([])
  const [searchGroup, setSearchGroup] = useState<string | null>(null)
  const [selectedProducts, setSelectedProducts] = useState<WaterfallCatalogItem[]>([])
  const [activeProductId, setActiveProductId] = useState<string | null>(null)
  const [productPickerOpen, setProductPickerOpen] = useState(false)
  
  /* dayMode 日历状态：当前商圈 + 月份导航 */
  const [dayActiveRegion, setDayActiveRegion] = useState<string | number | null>(null)
  const [dayCurrentMonth, setDayCurrentMonth] = useState<Dayjs>(dayjs().startOf('month'))
  const [dayMonthPage, setDayMonthPage] = useState(0)
  const searchProduct = useMemo(
    () => selectedProducts.find(item => item.id === activeProductId) ?? null,
    [selectedProducts, activeProductId],
  )
  const inUseProductIds = useMemo(
    () => Array.from(new Set([
      ...selectedCells.map(cell => cell.productId),
      ...cartItems.map(item => item.storeId),
    ].filter((id): id is string => Boolean(id)))),
    [selectedCells, cartItems],
  )

  const activeDate = common.activeDate
  const activeDateStr = common.activeDateStr

  const [_currentAlgorithmRefundEnabled, setCurrentAlgorithmRefundEnabled] = useState<boolean | null>(null)
  // 退款提示与下单按同一定价ID取值，避免同算法多定价时读取另一方案的开关。
  const refundPricing = searchAlgorithm ? algorithmMetaMap[searchAlgorithm] : undefined

  // 真实算法下拉（無敵星星加载真实算法库数据，value=算法ID）
  // 品牌变更时重新加载算法列表；选择门店后过滤掉对该商家屏蔽的算法
  useEffect(() => {
    if (inventoryItem.algorithmType !== AlgorithmType.INVINCIBLE_STAR) return
    if (!searchBrand) {
      setAlgorithmOptions([])
      setAlgorithmMetaMap({})
      setAlgorithmBrandOverrides({})
      return
    }
    const backendBrand = UI_TO_BACKEND_BRAND[searchBrand]
    // 按 Tab 收窄时，频道是算法查询的必要前提：不选频道就等于不带 pricingChannel，
    // 后端会把该品牌任意频道的星星算法都放进来（团购算法会串进外卖 Tab）。
    if (allowedChannels && searchChannel == null) {
      setAlgorithmOptions([])
      setAlgorithmMetaMap({})
      setAlgorithmBrandOverrides({})
      setSearchAlgorithm(null)
      return
    }
    // 購買頁改按廣告名稱選方案：候選來自定價表（同一算法同頻道可并存多條啟用定價，按算法選會分不清）
    fetchAdPricingList({
      page: 1, size: 200, brand: backendBrand, status: 1,
      channel: searchChannel ?? undefined,
      // 团购到店按推广对象切片：商品模式只列商品定价；门店模式只列门店定价
      ...(productMode
        ? { targetType: StarTarget.PRODUCT }
        : fixedChannel === RecommendChannel.GROUP_BUY ? { targetType: StarTarget.STORE } : {}),
    })
    .then(res => {
      if (!res) return
      const meta: Record<string, { apiId: number; pricingId?: number; refundEnabled?: number; cancelFeeTiers?: string }> = {}
      const brandOverrides: Record<string, string> = {}
      // 屏蔽商家跟隨定價走：A 定價屏蔽了該門店就選不到 A，B 定價沒屏蔽就選得到 B
      const currentStore = productMode ? undefined : (searchStoreName ? storeMap[searchStoreName] : undefined)
      const options = (res.records ?? [])
        .filter(p => !isPricingBlockedForStore(p, currentStore))
        .map(p => {
          const value = String(p.id)
          meta[value] = { apiId: p.algoId, pricingId: p.id, refundEnabled: p.refundEnabled, cancelFeeTiers: p.cancelFeeTiers }
          const uiBrand = BACKEND_TO_UI_BRAND[p.brand || '']
          if (uiBrand) brandOverrides[value] = uiBrand
          // 廣告名稱後追加定價編號；存量行無廣告名稱時回落算法名稱
          const name = p.adName || p.algoName || '-'
          return { label: p.pricingNo ? `${name}(${p.pricingNo})` : name, value }
        })
      setAlgorithmOptions(options)
      setAlgorithmMetaMap(meta)
      setAlgorithmBrandOverrides(brandOverrides)
      // 当前选中的方案被过滤掉时，清空选择并提示
      if (searchAlgorithm && !options.some(o => o.value === searchAlgorithm)) {
        setSearchAlgorithm(null)
        message.warning(t('algorithmBlocked'))
      }
    }).catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchBrand, searchStoreName, searchChannel, productMode, fixedChannel, allowedChannels])

  /* 頻道失效時重置；只剩唯一候選時自動帶出 */
  useEffect(() => {
    if (searchChannel != null && !allowedChannelCodes.includes(searchChannel)) setSearchChannel(null)
    if (searchChannel == null && allowedChannelCodes.length === 1) setSearchChannel(allowedChannelCodes[0])
  }, [allowedChannelCodes, searchChannel])

  const channelSelectOptions = useMemo(() => allowedChannelCodes.map(code => ({
    label: code === RecommendChannel.SUPERMARKET ? tr('recommend.channelSupermarket')
      : code === RecommendChannel.GROUP_BUY ? tr('recommend.channelGroupBuy')
        : code === RecommendChannel.HOME ? tr('recommend.channelHome')
          : tr('recommend.channelDelivery'),
    value: code,
  })), [allowedChannelCodes, tr])

  // 真实门店下拉：加载门店列表（含集团编码与已绑定BD），选择品牌后按品牌过滤；商品模式不选门店
  useEffect(() => {
    if (productMode) return
    const backendBrand = searchBrand ? UI_TO_BACKEND_BRAND[searchBrand] : undefined
    fetchStores({ page: 1, size: 500 })
      .then(res => {
        const stores = (res.records ?? []).filter(s => {
          if (!backendBrand) return true
          // 未配置品牌的门店不隐藏，避免门店数据缺失导致无法查询
          if (!s.brand) return true
          return s.brand.split(',').some(b => b.trim() === backendBrand)
        })
        const map: Record<string, StoreItem> = {}
        const options = stores.map(s => {
          map[s.storeCode] = s
          return { label: `${s.storeName}（ID：${s.storeCode}）`, value: s.storeCode }
        })
        setStoreOptions(options)
        setStoreMap(map)
      })
      .catch(() => { /* 静默：下拉保持为空，查询时会提示先选择门店 */ })
  }, [searchBrand, productMode])

  /* 商品模式：品牌变更后加载真实集团候选，并清空集团、商品池与当前画笔。 */
  useEffect(() => {
    if (!productMode) return
    setSearchGroup(null)
    setSelectedProducts([])
    setActiveProductId(null)
    setProductPickerOpen(false)
    setCatalogGroups([])
    if (!searchBrand) return
    let active = true
    fetchCatalogGroups({ contentType: 'product', brand: UI_TO_BACKEND_BRAND[searchBrand], channel: 'groupBuy' })
      .then(list => { if (active) setCatalogGroups(list) })
      .catch(() => { if (active) setCatalogGroups([]) })
    return () => { active = false }
  }, [productMode, searchBrand])

  /* 商品模式：集团选定后加载该集团下所有门店已绑定的 BD，作为查询归属条件。 */
  useEffect(() => {
    if (!productMode) return
    setBdOptions([])
    setSearchBD(null)
    if (!searchGroup) return
    let active = true
    fetchStoreBdOptions(searchGroup)
      .then(list => {
        if (!active) return
        setBdOptions((list ?? []).map(item => ({ label: item.label || item.value, value: item.value })))
      })
      .catch(() => { if (active) setBdOptions([]) })
    return () => { active = false }
  }, [productMode, searchGroup, setSearchBD])

  // 品牌切换后已选门店不在当前品牌门店范围内时清空（含带出的BD）
  useEffect(() => {
    if (!searchStoreName || Object.keys(storeMap).length === 0) return
    if (!storeMap[searchStoreName]) {
      setSearchStoreName(null)
      setSearchBD(null)
      setBdOptions([])
    }
  }, [storeMap, searchStoreName, setSearchStoreName, setSearchBD])

  // AdSales 特定：自动释放过期锁定时的额外逻辑（关闭支付弹窗、刷新库存）
  useEffect(() => {
    const expiredItems = cartItems.filter(item => Date.now() - item.lockTime >= LOCK_DURATION_MS)
    if (expiredItems.length > 0 && isPaymentModalVisible) {
      setIsPaymentModalVisible(false)
      const apiId = searchAlgorithm ? algorithmMetaMap[searchAlgorithm]?.apiId : undefined
      const store = searchStoreName ? storeMap[searchStoreName] : undefined
      const groupCode = productMode ? searchGroup : store?.groupCode
      if (apiId && groupCode) {
        fetchAdInventory(apiId, productMode ? undefined : store?.storeCode, groupCode, searchChannel ?? undefined, searchAlgorithm ? algorithmMetaMap[searchAlgorithm]?.pricingId : undefined).then(setInventoryData).catch(() => {})
        loadMerchantBalance(groupCode, searchBrand)
      }
    }
  }, [cartItems, isPaymentModalVisible, searchAlgorithm, searchStoreName, searchBrand, searchChannel, productMode, searchGroup])
  // 多时段折扣梯度（默认演示配置，查询后由定价配置覆盖）—— label 由翻译生成
  const [multiSlotTiers, setMultiSlotTiers] = useState(() =>
    DEFAULT_MULTI_SLOT_DISCOUNT_TIERS.map(tier => ({ ...tier, label: `${tier.discount > 10 ? tier.discount / 10 : tier.discount}${t('discountUnit')}` }))
  )
  const [lastPaidAmount, setLastPaidAmount] = useState(0)
  const [paying, setPaying] = useState(false)

  // 可售天数：真实库存以预售天数为准，否则盘活复苏 180 天、其他 12 天



  // 真实格子索引：date|region|mealSlot → 格子
  const realCellMap = useMemo(() => {
    const map: Record<string, AdInventoryCell> = {}
    inventoryData?.cells.forEach(c => { map[`${c.bizDate}|${c.region}|${c.mealSlot}`] = c })
    return map
  }, [inventoryData])
  /**
   * 取单格数据。dayMode 时聚合 5 个真实餐段为 1 个「全天」格：
   * - status: 任一 unavailable → unavailable; 全 soldOut → soldOut; 任一 available → available; 否则 unavailable
   * - cellPrice: 各段求和（即商圈日单价）
   * - remaining: 各段取最小（最悲观库存）
   */
  const getRealCell = (dateStr: string, regionKey: Region | string, mealSlotKey: string) => {
    if (!dayMode) return realCellMap[`${dateStr}|${Number(regionKey)}|${mealSlotKey}`]
    // dayMode 聚合：查询后端 5 个真实餐段并合并为虚拟「全天」格
    const realSlots = MEAL_SLOT_KEYS as readonly string[]
    const cells = realSlots.map(k => realCellMap[`${dateStr}|${Number(regionKey)}|${k}`]).filter(Boolean) as AdInventoryCell[]
    if (cells.length === 0) return undefined
    const allSoldOut = cells.every(c => c.status === 'soldOut')
    const anyAvailable = cells.some(c => c.status === 'available')
    const status: AdInventoryCell['status'] = allSoldOut ? 'soldOut' : anyAvailable ? 'available' : 'unavailable'
    const totalPrice = cells.reduce((s, c) => s + (c.cellPrice ?? 0), 0)
    const minRemaining = Math.min(...cells.map(c => c.remaining ?? 0))
    return { bizDate: dateStr, region: Number(regionKey), mealSlot: 'fullDay' as AdInventoryCell['mealSlot'], cellPrice: totalPrice, status, remaining: minRemaining, salesLimit: Math.min(...cells.map(c => c.salesLimit ?? 999)) } as AdInventoryCell
  }

  // 规则2：只展示定价配置了的商圈，未配置的商圈行直接不展示
  const visibleRegionList = useMemo(() => {
    if (!inventoryData) return translatedRegionList
    const configured = new Set(inventoryData.cells.map(c => Number(c.region)))
    const filtered = translatedRegionList.filter(r => configured.has(Number(r.key)))
    return filtered.length > 0 ? filtered : translatedRegionList
  }, [inventoryData, translatedRegionList])

  /* ========== dayMode 日历计算 ========== */
  // 默认选中第一个商圈
  useEffect(() => {
    if (dayMode && visibleRegionList.length > 0 && dayActiveRegion == null) {
      setDayActiveRegion(visibleRegionList[0].key)
    }
  }, [dayMode, visibleRegionList, dayActiveRegion])

  // 月份列表（与 DayPicker 同口径：从当月开始，覆盖 sellableDays 范围，强制补足 6 个）
  const dayVisibleMonths = useMemo(() => {
    if (!dayMode) return []
    const months: Dayjs[] = []
    const start = dayjs().startOf('month')
    const end = dayjs().add(sellableDays, 'day').startOf('month')
    let cur = start
    while (cur.isBefore(end) || cur.isSame(end, 'month')) {
      months.push(cur)
      cur = cur.add(1, 'month')
    }
    // 补足至少 6 个月（与人气商家同口径）
    while (months.length < 6) {
      months.push(cur)
      cur = cur.add(1, 'month')
    }
    return months
  }, [dayMode, sellableDays])

  const MONTHS_PER_PAGE = 6
  const dayPageMonths = useMemo(() => {
    if (!dayMode) return []
    return dayVisibleMonths.slice(dayMonthPage * MONTHS_PER_PAGE, (dayMonthPage + 1) * MONTHS_PER_PAGE)
  }, [dayMode, dayVisibleMonths, dayMonthPage])
  const dayMonthPageCount = Math.max(1, Math.ceil(dayVisibleMonths.length / MONTHS_PER_PAGE))

  // 当前月日历网格（7列×N行）
  const dayCalendarGrid = useMemo(() => {
    if (!dayMode) return []
    const firstDay = dayCurrentMonth.startOf('month')
    const lastDay = dayCurrentMonth.endOf('month')
    // 周一开始（与 DayPicker 一致）
    const startOffset = (firstDay.day() + 6) % 7
    const totalDays = lastDay.date()
    const weeks: (Dayjs | null)[][] = []
    let day = 1 - startOffset
    while (day <= totalDays) {
      const week: (Dayjs | null)[] = []
      for (let i = 0; i < 7; i++) {
        if (day >= 1 && day <= totalDays) {
          week.push(dayCurrentMonth.date(day))
        } else {
          week.push(null)
        }
        day++
      }
      weeks.push(week)
    }
    return weeks
  }, [dayMode, dayCurrentMonth])

  const DAY_WEEKDAY_LABELS = readWeekdayShort(t)

  // 日历格状态计算
  const getDayCellStyle = (date: Dayjs | null) => {
    if (!date) return { background: 'transparent', cursor: 'default', border: 'none', color: '#bfbfbf' }
    const dateStr = date.format('YYYY-MM-DD')
    const region = dayActiveRegion
    if (!region) return { background: '#f5f5f5', cursor: 'not-allowed', border: '1px solid #e8e8e8', color: '#bfbfbf' }
    const cell = getRealCell(dateStr, region, 'fullDay')
    const isPast = date.isBefore(dayjs(), 'day')
    const isPresale = isPresaleDate(date, sellableDays)
    const isSelected = selectedCells.some(c => c.date === dateStr && Number(c.regionKey) === Number(region) && c.mealSlotKey === 'fullDay')
    const inCart = cartItems.some(i => i.date === dateStr && Number(i.region) === Number(region) && i.mealSlotKey === 'fullDay')
    if (isPast || !cell) return { background: '#f5f5f5', cursor: 'not-allowed', border: '1px solid #e8e8e8', color: '#bfbfbf' }
    if (isPresale) return { background: '#fffbe6', cursor: 'not-allowed', border: '1px solid #ffe58f', color: '#d48806' }
    if (inCart) return { background: '#f9f0ff', cursor: 'default', border: '1px solid #d3adf7', color: '#722ed1' }
    if (isSelected) return { background: '#f6ffed', cursor: 'pointer', border: '2px solid #52c41a', color: '#389e0d' }
    if (cell.status === 'soldOut') return { background: '#fff2f0', cursor: 'not-allowed', border: '1px solid #ffccc7', color: '#bfbfbf' }
    if (cell.status === 'available') return { background: '#fff', cursor: 'pointer', border: '1px solid #e8e8e8', color: '#262626' }
    return { background: '#f5f5f5', cursor: 'not-allowed', border: '1px solid #e8e8e8', color: '#bfbfbf' }
  }

  // 日历格点击
  const handleDayCellClick = (date: Dayjs | null) => {
    if (!date || !dayActiveRegion) return
    const dateStr = date.format('YYYY-MM-DD')
    const isPast = date.isBefore(dayjs(), 'day')
    const isPresale = isPresaleDate(date, sellableDays)
    const cell = getRealCell(dateStr, dayActiveRegion, 'fullDay')
    if (isPast || isPresale || !cell || cell.status !== 'available') {
      message.info(t('dateNotForSale'))
      return
    }
    // 检查购物车是否已有该格
    const inCart = cartItems.some(i => i.date === dateStr && Number(i.region) === Number(dayActiveRegion) && i.mealSlotKey === 'fullDay')
    if (inCart) { message.info(t('alreadyInCart')); return }
    // 切换选中
    const existing = selectedCells.find(c => c.date === dateStr && Number(c.regionKey) === Number(dayActiveRegion) && c.mealSlotKey === 'fullDay')
    if (existing) {
      setSelectedCells(prev => prev.filter(c => !(c.date === dateStr && Number(c.regionKey) === Number(dayActiveRegion) && c.mealSlotKey === 'fullDay')))
    } else {
      setSelectedCells(prev => [...prev, { date: dateStr, regionKey: dayActiveRegion, mealSlotKey: 'fullDay',
        ...(productMode && searchProduct ? { productId: searchProduct.id, productName: searchProduct.name } : {}) }])
    }
  }

  // 日历格价格/状态信息
  const getDayCellInfo = (date: Dayjs | null) => {
    if (!date || !dayActiveRegion) return null
    const dateStr = date.format('YYYY-MM-DD')
    const cell = getRealCell(dateStr, dayActiveRegion, 'fullDay')
    if (!cell) return null
    const isPresale = isPresaleDate(date, sellableDays)
    const isSelected = selectedCells.some(c => c.date === dateStr && Number(c.regionKey) === Number(dayActiveRegion) && c.mealSlotKey === 'fullDay')
    const inCart = cartItems.some(i => i.date === dateStr && Number(i.region) === Number(dayActiveRegion) && i.mealSlotKey === 'fullDay')
    return { cell, isPresale, isSelected, inCart, dateStr }
  }

  // 时段折扣配置（分商圈，百分比记法: 80=8折）
  const slotDiscountMap = useMemo(() => {
    const map: Record<number, Record<string, number>> = {}
    if (!inventoryData?.slotDiscounts) return map
    try {
      const list = JSON.parse(inventoryData.slotDiscounts) as Array<Record<string, unknown>>
      list.forEach(e => {
        const region = Number(e.region)
        if (!Number.isFinite(region)) return
        const entry: Record<string, number> = {}
        ;['fullDay', 'breakfast', 'lunch', 'afternoon', 'dinner', 'supper'].forEach(k => {
          if (typeof e[k] === 'number') entry[k] = e[k] as number
        })
        map[region] = entry
      })
    } catch { /* 解析失败忽略 */ }
    return map
  }, [inventoryData])

  // 时段折扣因子：集齐当天全部 5 个时段 → 全时段折扣；否则 → 单独时段折扣
  const slotDiscountFactor = (regionKey: Region | string, mealSlotKey: string, fullDayCovered: boolean): number => {
    const entry = slotDiscountMap[Number(regionKey)]
    if (!entry) return 100
    const factor = entry[fullDayCovered ? 'fullDay' : mealSlotKey]
    return factor != null && factor > 0 ? factor : 100
  }

  // 购物车时段折扣后单价（同日期同商圈集齐 5 段时按全时段折扣）
  const cartSlotDiscountedPrice = (item: CartItem): number => {
    // 全天折扣判定口径（D3，与后端同源）：商品模式按「商品×商圈×日」集齐5段；门店模式按「商圈×日」
    const covered = new Set(cartItems
      .filter(i => i.date === item.date && i.region === item.region && (!productMode || i.storeId === item.storeId))
      .map(i => i.mealSlotKey))
    const fullDayCovered = MEAL_TIME_SLOTS.every(m => covered.has(m.key))
    return Math.round(item.originalPrice * slotDiscountFactor(item.region, item.mealSlotKey || '', fullDayCovered)) / 100
  }

  // 购物车结算：先时段折扣，再按总时段个数梯度折上折（与后端计价一致）
  const computeCartSettlement = () => {
    const totalOriginal = Math.round(cartItems.reduce((s, i) => s + i.originalPrice, 0) * 100) / 100
    const slotDiscounted = Math.round(cartItems.reduce((s, i) => s + cartSlotDiscountedPrice(i), 0) * 100) / 100
    let tier: { minSlots: number; discount: number } | null = null
    for (const t of multiSlotTiers) {
      if (cartItems.length >= t.minSlots) { tier = t; break }
    }
    const totalFinal = tier ? Math.round(slotDiscounted * tier.discount) / 100 : slotDiscounted
    return { totalOriginal, slotDiscounted, slotDiscountAmount: Math.round((totalOriginal - slotDiscounted) * 100) / 100, tier, totalFinal }
  }

  // 查询推广金账户余额（集团+品牌）：取不到一律置 null 展示 '--', 不再保留演示余额以免误读
  const loadMerchantBalance = (groupCode?: string, uiBrand?: string | null) => {
    const backendBrand = uiBrand ? UI_TO_BACKEND_BRAND[uiBrand] : undefined
    if (!groupCode || !backendBrand) return
    fetchFinAccountBalance(groupCode, backendBrand)
      .then(bal => setMerchantBalance(bal ? Number(bal.virtualBalance) : null))
  }

  // 算法变更时刷新退款开关与折扣梯度（来自启用中的定价配置）
  const applyAlgorithmMeta = (value: string | null) => {
    const apiId = value ? algorithmMetaMap[value]?.apiId : undefined
    if (apiId) {
      fetchAdPricingActive(apiId)
        .then(p => {
          if (!p) return
          setCurrentAlgorithmRefundEnabled(p.refundEnabled === 1)
          const tiers = parseDiscountTiers(p.discountTiers)
          if (tiers.length > 0) setMultiSlotTiers(tiers)
        })
        .catch(() => {})
    } else {
      setCurrentAlgorithmRefundEnabled(value ? (ALGORITHM_REFUND_CONFIG[value] ?? null) : null)
    }
  }

  // 门店变更时带出归属BD（真实门店已绑定的BD列表）
  const applyStoreBd = (value: string | null) => {
    const bdList = value ? (storeMap[value]?.bdList ?? []) : []
    setBdOptions(bdList.map(bd => ({ label: bd.bdName || bd.bdEmpId, value: bd.bdEmpId })))
    setSearchBD(bdList[0]?.bdEmpId ?? null)
  }

  // 取算法对应的品牌（真实算法优先，其次 mock 映射）——目前未使用，保留供后续扩展
  // const getAlgorithmBrand = (value: string | null) =>
  //   value ? (algorithmBrandOverrides[value] ?? ALGORITHM_BRAND_MAP[value]) : undefined

  // 品牌变更处理：清空已选算法，按品牌重新加载算法列表（锁定频道保持不变）
  const handleBrandChange = (value: string | null) => {
    setSearchBrand(value)
    setSearchAlgorithm(null)
    setSearchChannel(fixedChannel ?? null)
    setAlgorithmOptions([])
    applyAlgorithmMeta(null)
  }

  /** 頻道變更：重算算法候选並清空已選（不同頻道的定價屬於不同算法配置集） */
  const handleChannelChange = (value: number | null) => {
    const apply = () => {
      setSearchChannel(value)
      setSearchAlgorithm(null)
      applyAlgorithmMeta(null)
      setAlgorithmOptions([])
    }
    if (hasCartItems && value !== searchChannel) {
      setPendingAction(apply)
      setIsConflictModalVisible(true)
      return
    }
    apply()
  }

  // 算法名称变更处理：检查购物车冲突（品牌已由用户预先选择）
  const handleAlgorithmChange = (value: string | null) => {
    // 更新退款配置状态（真实算法异步从定价配置加载）
    applyAlgorithmMeta(value)
    if (hasCartItems && value !== searchAlgorithm) {
      setPendingAction(() => {
        setSearchAlgorithm(value)
      })
      setIsConflictModalVisible(true)
      return
    }
    setSearchAlgorithm(value)
  }

  // 门店名称变更处理：自动带出BD，并检查购物车冲突
  const handleStoreChange = (value: string | null) => {
    if (hasCartItems && value !== searchStoreName) {
      setPendingAction(() => {
        setSearchStoreName(value)
        // 自动带出BD
        applyStoreBd(value)
      })
      setIsConflictModalVisible(true)
      return
    }
    setSearchStoreName(value)
    // 自动带出BD
    applyStoreBd(value)
  }

  // 商品模式：集团变更清空商品池与当前画笔，由弹窗按新集团重新加载可售商品
  const handleGroupChange = (value: string | null) => {
    const apply = () => {
      setSearchGroup(value)
      setSelectedProducts([])
      setActiveProductId(null)
      setProductPickerOpen(false)
      setSearchBD(null)
      setBdOptions([])
    }
    if (hasCartItems && value !== searchGroup) {
      setPendingAction(apply)
      setIsConflictModalVisible(true)
      return
    }
    apply()
  }

  // 商品模式：在当前已选商品池中切换画笔；不清购物车与已选格
  const handleProductChange = (value: string | null) => {
    setActiveProductId(value)
  }

  const handleProductsConfirm = (items: WaterfallCatalogItem[]) => {
    const limited = items.slice(0, MAX_SELECTED_PRODUCTS)
    if (items.length > MAX_SELECTED_PRODUCTS) message.warning(`单批最多选择 ${MAX_SELECTED_PRODUCTS} 个商品`)
    setSelectedProducts(limited)
    setActiveProductId(prev => limited.some(item => item.id === prev) ? prev : (limited[0]?.id ?? null))
    setProductPickerOpen(false)
  }

  const handleRemoveProduct = (productId: string) => {
    const nextProducts = selectedProducts.filter(item => item.id !== productId)
    const removedCartItems = cartItems.filter(item => item.storeId === productId)
    setSelectedProducts(nextProducts)
    setSelectedCells(prev => prev.filter(cell => cell.productId !== productId))
    setCartItems(prev => prev.filter(item => item.storeId !== productId))
    if (activeProductId === productId) setActiveProductId(nextProducts[0]?.id ?? null)

    // 已加购商品移除时同步释放对应格子锁，避免其他商家继续看到无效占用。
    const apiId = searchAlgorithm ? algorithmMetaMap[searchAlgorithm]?.apiId : undefined
    const groupCode = productMode ? searchGroup ?? undefined : (searchStoreName ? storeMap[searchStoreName]?.groupCode : undefined)
    if (apiId && groupCode) {
      removedCartItems.forEach(record => {
        unlockAdCells({
          algoId: apiId,
          groupCode,
          storeCode: productMode ? undefined : searchStoreName ?? undefined,
          channel: searchChannel ?? undefined,
          productId,
          cells: [{ bizDate: record.date, region: Number(record.region), mealSlot: record.mealSlotKey || '' }],
        }).catch(() => {})
      })
      if (removedCartItems.length > 0) {
        fetchAdInventory(apiId, productMode ? undefined : searchStoreName ?? undefined, groupCode, searchChannel ?? undefined, searchAlgorithm ? algorithmMetaMap[searchAlgorithm]?.pricingId : undefined)
          .then(setInventoryData)
          .catch(() => {})
      }
    }
  }

  // 批量按日期×商圈×時段逐格追加，不改派已選商品、不降級為演示庫存。
  const batchTargetRegions = visibleRegionList.filter(region => batchRegions.includes(String(region.key)))
  const batchTargetMeals = MEAL_TIME_SLOTS.filter(meal => batchMeals.includes(meal.key))
  const isBatchCellAvailable = (date: string, region: typeof visibleRegionList[number], meal: typeof MEAL_TIME_SLOTS[number]) => {
    const cell = getRealCell(date, region.key, meal.key)
    return !!inventoryData && !!cell && cell.status === 'available' && (cell.remaining ?? 0) > 0
      && !dayjs(date).isBefore(dayjs(), 'day') && !isPresaleDate(dayjs(date), sellableDays)
      && !cartItems.some(item => item.date === date && Number(item.region) === Number(region.key)
        && meal.slots.some(slot => item.timeSlots.includes(slot)))
  }
  const handleBatchAdd = (dates: string[]) => {
    if (!inventoryData || (productMode && !searchProduct)) return false
    const additions: typeof selectedCells = []
    let skipped = 0
    for (const date of dates) {
      for (const region of batchTargetRegions) {
        for (const meal of batchTargetMeals) {
          if (!isBatchCellAvailable(date, region, meal)) { skipped++; continue }
          if (selectedCells.some(cell => cell.date === date && Number(cell.regionKey) === Number(region.key) && cell.mealSlotKey === meal.key)) continue
          additions.push({ date, regionKey: region.key, mealSlotKey: meal.key,
            ...(productMode && searchProduct ? { productId: searchProduct.id, productName: searchProduct.name } : {}) })
        }
      }
    }
    if (!additions.length) { message.info('沒有可新增的日期時段格子'); return false }
    setSelectedCells(current => [...current, ...additions.filter(addition => !current.some(cell => cell.date === addition.date
      && Number(cell.regionKey) === Number(addition.regionKey) && cell.mealSlotKey === addition.mealSlotKey))])
    const firstDate = dayjs(additions[0].date)
    setActiveDate(firstDate)
    setSelectedDates([firstDate])
    const dateIndex = allDates.findIndex(date => date.isSame(firstDate, 'day'))
    if (dateIndex >= 0) setCurrentPage(Math.floor(dateIndex / pageSize) + 1)
    message.success(`已添加 ${additions.length} 個格子${skipped ? `，跳過 ${skipped} 個不可選格子` : ''}`)
  }

  // 商品模式画笔式投放：点可售格 = 盖上当前商品；同商品再点 = 取消；切换商品后点已选格 = 改派
  // 门槛：必须先查询确认一个商品，才能选择商圈×时段
  const handleBrushCellClick = (date: Dayjs, mealSlot: typeof MEAL_TIME_SLOTS[0], regionKey: Region | string) => {
    const prod = searchProduct
    if (!prod) { message.warning(t('productRequired')); return }
    const dateStr = date.format('YYYY-MM-DD')
    setActiveDate(date)
    const existing = selectedCells.find(c => c.date === dateStr && c.regionKey === regionKey && c.mealSlotKey === mealSlot.key)
    if (existing && existing.productId === prod.id) {
      setSelectedCells(prev => prev.filter(c => !(c.date === dateStr && c.regionKey === regionKey && c.mealSlotKey === mealSlot.key)))
      return
    }
    if (existing) {
      const prevName = existing.productName || ''
      setSelectedCells(prev => prev.map(c => (c.date === dateStr && c.regionKey === regionKey && c.mealSlotKey === mealSlot.key)
        ? { ...c, productId: prod.id, productName: prod.name }
        : c))
      message.info(t('brushReassigned', { from: prevName, to: prod.name }))
      return
    }
    setSelectedCells(prev => [...prev, { date: dateStr, regionKey, mealSlotKey: mealSlot.key, productId: prod.id, productName: prod.name }])
  }


  // 查询：必须选择算法名称（品牌已自动带出）；门店模式选门店，商品模式选集团+商品
  const handleSearch = async () => {
    if (!searchAlgorithm) { message.warning(t('adSales.selectAlgoName')); return }
    if (!searchBrand) { message.warning(t('adSales.selectBrand')); return }
    if (searchChannel == null) { message.warning(t('channelRequired')); return }
    if (productMode) {
      if (!searchGroup) { message.warning(t('selectGroupFirst')); return }
    } else if (!searchStoreName) { message.warning(t('adSales.selectStoreName')); return }
    // 真实算法：加载库存（售罄状态 + 预售窗口 + 折扣梯度；携带门店/集团编码供屏蔽商家拦截）
    const apiId = algorithmMetaMap[searchAlgorithm]?.apiId
    const store = productMode ? undefined : (searchStoreName ? storeMap[searchStoreName] : undefined)
    const groupCode = productMode ? searchGroup ?? undefined : store?.groupCode
    if (apiId) {
      try {
        const inv = await fetchAdInventory(apiId, productMode ? undefined : store?.storeCode, groupCode, searchChannel ?? undefined, algorithmMetaMap[searchAlgorithm]?.pricingId).catch(() => null)
        if (inv) {
          setInventoryData(inv)
          const tiers = parseDiscountTiers(inv.discountTiers)
          if (tiers.length > 0) setMultiSlotTiers(tiers)
        } else {
          // 后端不可用：降级为演示库存
          setInventoryData(null)
        }
      } catch (err) {
        message.error((err as Error).message || '庫存查詢失敗')
        setInventoryData(null)
        return
      }
    } else {
      setInventoryData(null)
    }
    // 推广金余额（集团+品牌）
    loadMerchantBalance(groupCode, searchBrand)
    setHasSearched(true)
    // 自动选中第一个可用日期
    if (allDates.length > 0) {
      setSelectedDates([allDates[0]])
      setActiveDate(allDates[0])
      setSelectedCells([])
    }
  }

  // 重置查询条件（锁定频道保持不变）
  const handleReset = () => {
    setSearchBrand(null)
    setSearchAlgorithm(null)
    setSearchChannel(fixedChannel ?? null)
    setSearchStoreName(null)
    setSearchBD(null)
    setSearchGroup(null)
    setSelectedProducts([])
    setActiveProductId(null)
    setProductPickerOpen(false)
    setHasSearched(false)
    setInventoryData(null)
    setAlgorithmOptions([])
    setBdOptions([])
  }
  
  // 商家推廣金餘額：null = 尚未取到（未選門店/無權限/後端不可用），展示 '--'
  const [merchantBalance, setMerchantBalance] = useState<number | null>(null)

  // 点击订单支付
  const handlePayment = () => {
    setIsPaymentModalVisible(true)
  }

  // 购物车行按商品分组为 API items 子行（一格一商品由服务端跨行互斥裁决）
  const groupCartItemsForApi = (items: CartItem[]) => {
    const map = new Map<string, { productId: string; productName: string; cells: { bizDate: string; region: number; mealSlot: string }[] }>()
    items.forEach(item => {
      const pid = item.storeId || ''
      const entry = map.get(pid) ?? { productId: pid, productName: item.storeName, cells: [] }
      entry.cells.push({ bizDate: item.date, region: Number(item.region), mealSlot: item.mealSlotKey || '' })
      map.set(pid, entry)
    })
    return [...map.values()]
  }

  // 确认支付
  const handleConfirmPayment = async () => {
    const apiId = searchAlgorithm ? algorithmMetaMap[searchAlgorithm]?.apiId : undefined
    const store = productMode ? undefined : (searchStoreName ? storeMap[searchStoreName] : undefined)
    const groupCode = productMode ? searchGroup ?? undefined : store?.groupCode
    // 真實下單：調用後端接口從推廣金賬戶扣款（商品模式不选门店，订单归属集团+商品）
    if (apiId && groupCode && inventoryData) {
      setPaying(true)
      try {
        // 商品模式批量購買：一次請求携带 items 商品子行，服务端生成一个主订单（归属下沉明细）；门店模式仍单单
        const itemsPayload = productMode ? groupCartItemsForApi(cartItems) : undefined
        const order = await placeAdStarOrder({
          algoId: apiId,
          pricingId: searchAlgorithm ? algorithmMetaMap[searchAlgorithm]?.pricingId : undefined,
          groupCode,
          storeCode: productMode ? undefined : store?.storeCode,
          bdEmpId: searchBD || undefined,
          channel: searchChannel ?? undefined,
          ...(productMode && itemsPayload
            ? { items: itemsPayload }
            : { productId: searchProduct?.id, productName: searchProduct?.name }),
          cells: cartItems.map(item => ({ bizDate: item.date, region: Number(item.region), mealSlot: item.mealSlotKey || '' })),
        })
        setIsPaymentModalVisible(false)
        setCartItems([])
        setLastPaidAmount(order.actualAmount)
        setIsSuccessModalVisible(true)
        // 刷新庫存（已購格子變為售罄）與推廣金餘額
        fetchAdInventory(apiId, productMode ? undefined : store?.storeCode, groupCode, searchChannel ?? undefined).then(setInventoryData).catch(() => {})
        loadMerchantBalance(groupCode, searchBrand)
      } catch (err) {
        const errMsg = (err as Error).message || '下單失敗，請稍後再試'
        message.error(errMsg)
        // 下單失敗（如歸屬校驗/額度不足/格子售罄）：關閉彈窗，保留購物車讓用戶自行刪減，刷新庫存與餘額
        setIsPaymentModalVisible(false)
        fetchAdInventory(apiId, productMode ? undefined : store?.storeCode, groupCode, searchChannel ?? undefined).then(setInventoryData).catch(() => {})
        loadMerchantBalance(groupCode, searchBrand)
      } finally {
        setPaying(false)
      }
      return
    }

    // Mock 流程：本地计算含折扣的总价
    const grouped: Record<string, CartItem[]> = {}
    cartItems.forEach(item => {
      if (!grouped[item.date]) grouped[item.date] = []
      grouped[item.date].push(item)
    })
    let totalAmount = 0
    Object.entries(grouped).forEach(([dateStr, items]) => {
      const subtotal = items.reduce((sum, item) => sum + item.salePrice, 0)
      const discount = getDateDiscount(dateStr)
      totalAmount += discount ? Math.round(subtotal * discount.discount / 100) : subtotal
    })
    
    // 扣除推广金余额（尚未取到余额时保持 null，不用假数据做减法）
    setMerchantBalance(prev => (prev == null ? null : prev - totalAmount))
    setLastPaidAmount(totalAmount)
    
    // 关闭支付弹窗
    setIsPaymentModalVisible(false)
    
    // 清空购物车
    setCartItems([])
    
    // 显示成功弹窗
    setIsSuccessModalVisible(true)
  }

  // 查看订单
  const handleViewOrder = () => {
    setIsSuccessModalVisible(false)
    const typeName = RECOMMEND_TYPE_CONFIGS.find(c => c.type === inventoryItem.algorithmType)?.name || ''
    navigate(viewOrdersUrl || `/promotion-order-manage?type=${encodeURIComponent(typeName)}&from=ad-sales`)
  }

  // 继续购买
  const handleContinuePurchase = () => {
    setIsSuccessModalVisible(false)
    message.success(t('adSales.continueBuy'))
  }




  // 单个时段价格（使用固定总时段数48，不随选择变化）
  const _slotPrice = useMemo(() => {
    // 固定使用48个时段作为基准（去除凌晨0-6点的12个不可售时段，实际36个）
    const totalAvailableSlots = 36
    return calcSlotPrice(inventoryItem.dailyPrice, totalAvailableSlots)
  }, [inventoryItem.dailyPrice])

  // 检查某个日期的某个时段是否已被加购到购物车
  const isMealSlotLocked = (date: Dayjs, mealSlot: typeof MEAL_TIME_SLOTS[0]) => {
    const dateStr = date.format('YYYY-MM-DD')
    return cartItems.some(item => 
      item.date === dateStr && 
      mealSlot.slots.some(slotIndex => item.timeSlots.includes(slotIndex))
    )
  }

  // 获取某个日期某时段的综合状态
  const getMealSlotStatus = (date: Dayjs, mealSlot: typeof MEAL_TIME_SLOTS[0], regionKey?: Region | string) => {
    const dateStr = date.format('YYYY-MM-DD')

    // 规则5：当天已过时段开始时间，该时段不可售
    if (dateStr === dayjs().format('YYYY-MM-DD') && new Date(currentTime).getHours() >= mealSlot.startHour) {
      return { status: 'unavailable' as const, availableSlots: 0, totalSlots: mealSlot.slots.length }
    }

    // 检查是否已被锁定（已加购到购物车）
    const locked = isMealSlotLocked(date, mealSlot)
    
    // 真实库存模式：以接口返回的格子状态为准（独家占，整段可售/售罄）
    if (inventoryData && regionKey !== undefined) {
      const cell = getRealCell(dateStr, regionKey, mealSlot.key)
      if (locked) {
        return { status: 'locked' as const, availableSlots: mealSlot.slots.length, totalSlots: mealSlot.slots.length }
      }
      if (cell?.status === 'available') {
        return { status: 'available' as const, availableSlots: mealSlot.slots.length, totalSlots: mealSlot.slots.length }
      }
      if (cell?.status === 'soldOut') {
        return { status: 'soldOut' as const, availableSlots: 0, totalSlots: mealSlot.slots.length }
      }
      return { status: 'unavailable' as const, availableSlots: 0, totalSlots: mealSlot.slots.length }
    }
    
    // 无真实库存数据时一律显示不可售，不再使用演示数据
    return { status: 'unavailable' as const, availableSlots: 0, totalSlots: mealSlot.slots.length }
  }

  // 计算时段总价
  const _getMealSlotPrice = (mealSlot: typeof MEAL_TIME_SLOTS[0], availableSlots: number) => {
    // 使用固定总时段数36计算单价
    const totalAvailableSlots = 36
    const pricePerSlot = calcSlotPrice(inventoryItem.dailyPrice, totalAvailableSlots)
    return pricePerSlot * availableSlots
  }


  // 计算某日期下的折扣（按格子数，每个格子=1个时段）
  const getDateDiscount = (dateStr: string) => {
    const dateItems = cartItems.filter(item => item.date === dateStr)
    const totalSlots = dateItems.length  // 每个 cartItem 代表一个格子（商圈×餐段）
    for (const tier of multiSlotTiers) {
      if (totalSlots >= tier.minSlots) return tier
    }
    return null
  }

  // 点击时段格子（多选切换，带日期）
  const handleMealSlotClick = (date: Dayjs, mealSlot: typeof MEAL_TIME_SLOTS[0], regionKey: Region | string) => {
    const status = getMealSlotStatus(date, mealSlot, regionKey)
    if (status.status !== 'available') {
      message.info(t('dateNotForSale'))
      return
    }
    const dateStr = date.format('YYYY-MM-DD')
    setActiveDate(date)
    setSelectedCells(prev => {
      const exists = prev.some(c => c.date === dateStr && c.regionKey === regionKey && c.mealSlotKey === mealSlot.key)
      if (exists) return prev.filter(c => !(c.date === dateStr && c.regionKey === regionKey && c.mealSlotKey === mealSlot.key))
      return [...prev, { date: dateStr, regionKey, mealSlotKey: mealSlot.key }]
    })
  }

  return (
    <div>
      {/* 查询区域 - 始终显示 */}
      <div className="search-section" style={{ marginBottom: 16 }}>
          <Form layout="inline" style={{ display: 'grid', gridTemplateColumns: storeMode ? 'repeat(2, 1fr)' : 'repeat(4, 1fr)', gap: '16px 12px' }}>
            <Form.Item label={t('brandLabel')}>
              <Select
                placeholder={t('brandAutoHint')}
                value={searchBrand}
                onChange={handleBrandChange}
                allowClear
                options={[
                  { label: t('flashBee'), value: 'shanfeng' },
                  { label: 'mFood', value: 'mfood' },
                ]}
              />
            </Form.Item>
            {fixedChannel == null && (
              <Form.Item label={t('channelLabel')}>
                <Select
                  placeholder={searchBrand ? t('channelLabel') : t('selectBrandFirst')}
                  value={searchChannel}
                  onChange={handleChannelChange}
                  allowClear
                  options={channelSelectOptions}
                  disabled={!searchBrand}
                />
              </Form.Item>
            )}
            <Form.Item label={t('adNameLabel')}>
              <Select
                placeholder={searchBrand ? t('trafficAdNameSelectPlaceholder') : t('selectBrandFirst')}
                value={searchAlgorithm}
                onChange={handleAlgorithmChange}
                allowClear
                showSearch
                optionFilterProp="label"
                options={algorithmOptions}
                disabled={!searchBrand || searchChannel == null}
                notFoundContent={<NoPricingOption channelSelected={searchChannel != null} />}
              />
            </Form.Item>
            {productMode && (
              <Form.Item label={PRODUCT_GROUP_LABEL}>
                <Select
                  aria-label={PRODUCT_GROUP_LABEL}
                  placeholder={searchBrand ? t('groupSelectPh') : t('selectBrandFirst')}
                  value={searchGroup}
                  onChange={handleGroupChange}
                  allowClear
                  showSearch
                  optionFilterProp="label"
                  disabled={!searchBrand}
                  options={catalogGroups.map(g => ({ label: `${g.groupName}（${g.groupCode}）`, value: g.groupCode }))}
                  notFoundContent={t('groupSearchEmpty')}
                />
              </Form.Item>
            )}
            {!storeMode && !productMode && (
              <Form.Item label={t('storeNameLabel')}>
                <Select
                  placeholder={t('storeSearchHint')}
                  value={searchStoreName}
                  onChange={handleStoreChange}
                  allowClear
                  showSearch
                  optionFilterProp="label"
                  options={storeOptions}
                />
              </Form.Item>
            )}
            {!storeMode && (
              <Form.Item label={t('bdLabel')}>
                <Select
                  placeholder={productMode ? (searchGroup ? '请选择归属BD' : '请先选择集团') : t('bdAutoHint')}
                  value={searchBD}
                  onChange={(v) => setSearchBD(v)}
                  allowClear
                  showSearch
                  filterOption={(input, option) => {
                    const keyword = input.toLowerCase()
                    const label = (option?.label ?? '').toString().toLowerCase()
                    return label.includes(keyword)
                  }}
                  options={bdOptions}
                  disabled={productMode && !searchGroup}
                />
              </Form.Item>
            )}
            <Form.Item>
              <div className="search-actions">
                <Button type="primary" icon={<SearchOutlined />} onClick={handleSearch}>{t('searchQuery')}</Button>
                <Button icon={<ReloadOutlined />} onClick={handleReset}>{t('common:reset')}</Button>
              </div>
            </Form.Item>
          </Form>
      </div>

      {/* 购物车冲突提醒弹窗 */}
      <ConflictModal
        visible={isConflictModalVisible}
        onConfirm={handleConfirmSwitch}
        onCancel={handleCancelSwitch}
      />

      {productMode && (
        <ProductPickerModal
          open={productPickerOpen}
          brand={searchBrand ? UI_TO_BACKEND_BRAND[searchBrand] : undefined}
          groupCode={searchGroup ?? undefined}
          selected={selectedProducts}
          lockedIds={inUseProductIds}
          onCancel={() => setProductPickerOpen(false)}
          onConfirm={handleProductsConfirm}
        />
      )}

      {/* 商品模式：已选商品池 + 当前画笔；必须先选商品才能选商圈×时段 */}
      {productMode && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: '10px 16px', marginBottom: 16, background: 'var(--surface-2)', border: '1px solid var(--border-3)', borderRadius: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 13, fontWeight: 600 }}>{t('choosePromoProduct')}：</span>
            <Button disabled={!searchBrand || !searchGroup} onClick={() => setProductPickerOpen(true)}>
              选择推广商品（已选 {selectedProducts.length}/{MAX_SELECTED_PRODUCTS}）
            </Button>
            {searchProduct && <span style={{ fontSize: 12, color: 'var(--text-3)' }}>{t('storePresetTag')}</span>}
            {searchProduct && <span style={{ fontSize: 12, color: 'var(--warning-deep)' }}>{t('brushHintLine')}</span>}
          </div>
          {selectedProducts.length > 0 && (
            <div style={{ overflowX: 'auto', paddingBottom: 4 }}>
              <div style={{ display: 'flex', gap: 8, width: 'max-content' }}>
                {selectedProducts.map(item => {
                  const active = item.id === activeProductId
                  const inUse = inUseProductIds.includes(item.id)
                  // 卡片与弹窗表格同一口径：适用门店分属多个集团才打跨集团标签
                  const cardStores = item.applicableStores ?? []
                  const storeGroups = summarizeStoreGroups(cardStores)
                  return <div
                    key={item.id}
                    role="button"
                    tabIndex={0}
                    aria-pressed={active}
                    aria-label={`${item.name}${active ? '，当前画笔' : ''}`}
                    onClick={() => handleProductChange(item.id)}
                    onKeyDown={event => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault()
                        handleProductChange(item.id)
                      }
                    }}
                    style={{
                      width: 220,
                      flexShrink: 0,
                      padding: 10,
                      borderRadius: 8,
                      cursor: 'pointer',
                      border: active ? '2px solid var(--brand)' : '1px solid var(--border-3)',
                      background: active ? 'var(--brand-soft)' : 'var(--surface-1)',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span style={{ fontSize: 22, lineHeight: 1 }}>{item.image || '🛍️'}</span>
                      <TruncatedText text={item.name} style={{ flex: 1, minWidth: 0, fontSize: 13, fontWeight: active ? 700 : 600 }} />
                      <Popconfirm
                        title={inUse ? '移除商品并同时清除已投放格子？' : '确认移除该商品？'}
                        okText="确认移除"
                        cancelText="取消"
                        onConfirm={() => handleRemoveProduct(item.id)}
                      >
                        <Button danger size="small" icon={<DeleteOutlined />}
                          onClick={event => event.stopPropagation()}
                          onKeyDown={event => event.stopPropagation()} />
                      </Popconfirm>
                    </div>
                    <div style={{ marginTop: 8, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--brand)', wordBreak: 'break-all' }}>{item.id}</span>
                      <span style={{ fontSize: 17, fontWeight: 700, color: 'var(--brand)', whiteSpace: 'nowrap' }}>MOP {item.price ?? '--'}</span>
                    </div>
                    {/* 跨集团商品在卡片上同样标识：选完商品后用户只看得到卡片，不该再回弹窗才能发现核销范围跨了集团 */}
                    {storeGroups.crossGroup && (
                      <div style={{ marginTop: 6, display: 'flex', alignItems: 'center', gap: 4, minWidth: 0 }}>
                        <Tag color="orange" style={{ marginInlineEnd: 0, flexShrink: 0, fontSize: 11, lineHeight: '18px', padding: '0 6px' }}>{t('crossGroupTag')}</Tag>
                        <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 11, color: 'var(--text-3)' }}>
                          {storeGroups.groupLabels.join('、')}
                        </span>
                        {/* 卡片上一家门店都没展开，所以 +N 取全量家数；面板与表格同一组件（按集团分段列全部门店） */}
                        <ProductStorePanel stores={cardStores} hiddenCount={cardStores.length} placement="bottomLeft" />
                      </div>
                    )}
                  </div>
                })}
              </div>
            </div>
          )}
          {!searchProduct && <span style={{ fontSize: 12, color: 'var(--warning-deep)' }}>{t('brushGateLine')}</span>}
        </div>
      )}

      {!hasSearched ? (
        <Card bodyStyle={{ padding: '48px 24px' }}>
          <Empty description={productMode ? t('selectGroupProductFirst') : t('searchFirstHint')} image={Empty.PRESENTED_IMAGE_SIMPLE} />
        </Card>
      ) : (
      <>
      {/* 梯度折扣横幅：展示算法配置的多时段折扣规则；dayMode 时隐藏（无餐段维度） */}
      {!dayMode && (
      <GradientDiscountBanner
        tiers={multiSlotTiers.map(t => ({ threshold: t.minSlots, discount: t.discount }))}
        unitLabel={t('unitSlotBanner')}
        scopeLabel={t('scopeSingleDay')}
        currentCount={activeDate ? cartItems.filter(i => i.date === activeDateStr).length + selectedCells.filter(c => c.date === activeDateStr).length : 0}
      />
      )}
      <div style={{ display: 'flex', gap: 16 }}>
        {/* 左侧：日期×时段表格 */}
        <div style={{ flex: 1 }}>
        {/* 日期×时段表格 */}
        <Card 
          title={<Space><CalendarOutlined style={{ color: '#1890FF' }} /><span>{dayMode ? '選擇購買日期' : '選擇購買日期/時段'}</span></Space>}
          extra={<Space>{productMode && !searchProduct && hasSearched && <Tag color="orange">{t('brushGateTag')}</Tag>}<AdRefundEntry refundEnabled={refundPricing?.refundEnabled} cancelFeeTiers={refundPricing?.cancelFeeTiers} /></Space>}
          bodyStyle={{ padding: '16px 20px' }}
          style={{ flex: 1 }}
        >
          {!dayMode && (
          <DateStrip
            dateList={dateList}
            selectedDates={selectedDates}
            activeDate={activeDate}
            hoveredDate={hoveredDate}
            sellableDays={sellableDays}
            currentPage={currentPage}
            totalPages={totalPages}
            selectedCells={selectedCells}
            onDateClick={handleDateClick}
            onHover={setHoveredDate}
            onPageChange={setCurrentPage}
          />
          )}

          {!dayMode && (
          <div style={{ marginBottom: 12 }}>
            <BatchDateAddModal key={`${searchAlgorithm}:${searchStoreName}:${searchGroup}:${activeProductId}`}
              minDate={(allDates[0] ?? dayjs()).format('YYYY-MM-DD')}
              maxDate={dayjs().add(sellableDays - 1, 'day').format('YYYY-MM-DD')}
              disabled={!inventoryData || (productMode && !searchProduct)}
              confirmDisabled={!batchTargetRegions.length || (dayMode ? false : !batchTargetMeals.length)}
              isDateAvailable={date => batchTargetRegions.some(region => (dayMode ? true : batchTargetMeals.some(meal => isBatchCellAvailable(date, region, meal)))) || batchTargetRegions.some(region => dayMode && isBatchCellAvailable(date, region, MEAL_TIME_SLOTS[0]))}
              onConfirm={handleBatchAdd} onClear={() => { setBatchRegions([]); setBatchMeals([]) }}
              extra={<div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {productMode && <span>當前商品：{searchProduct?.name}</span>}
                <span>{dayMode ? '選擇投放商圈；售罄、庫存未載入及已入車日期將跳過。' : '選擇商圈與時段；售罄、庫存未載入及已入車格子將跳過。'}</span>
              </div>}
              scope={<div className="ad-batch-date-scope-controls">
                <div className="ad-batch-date-scope-row">
                  <span>商圈</span>
                  <Select mode="multiple" variant="borderless" allowClear aria-label="投放商圈" placeholder="選擇投放商圈"
                    value={batchRegions} onChange={setBatchRegions} maxTagCount={0}
                    maxTagPlaceholder={items => items.map(item => item.label).join(' · ')}
                    options={visibleRegionList.map(region => ({ value: String(region.key), label: region.name }))} />
                </div>
                {!dayMode && (
                <div className="ad-batch-date-scope-row">
                  <span>時段</span>
                  <Select mode="multiple" variant="borderless" allowClear aria-label="投放時段" placeholder="選擇投放時段"
                    value={batchMeals} onChange={setBatchMeals} maxTagCount={0}
                    maxTagPlaceholder={items => items.map(item => item.label).join(' · ')}
                    options={MEAL_TIME_SLOTS.map(meal => ({ value: meal.key, label: `${meal.label} ${meal.timeRange}` }))} />
                </div>
                )}
              </div>} />
          </div>
          )}
          {/* ========== dayMode 日历视图 ========== */}
          {dayMode ? (
            <div>
              {/* 月份导航（始终 6 列） */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 16 }}>
                <Button size="small" disabled={dayMonthPage === 0} onClick={() => setDayMonthPage(p => Math.max(0, p - 1))}>◀</Button>
                <MonthTabBar
                  months={dayPageMonths}
                  current={dayCurrentMonth}
                  isPresaleMonth={m => isPresaleDate(m.startOf('month'), sellableDays)}
                  hasSelectedDates={m => selectedCells.some(c => dayjs(c.date).format('YYYY-MM') === m.format('YYYY-MM'))}
                  onChange={m => setDayCurrentMonth(m)}
                  labelOf={m => m.format('YYYY年M月')}
                  presaleTag={t('presaleTag')}
                />
                <Button size="small" disabled={dayMonthPage >= dayMonthPageCount - 1} onClick={() => setDayMonthPage(p => Math.min(dayMonthPageCount - 1, p + 1))}>▶</Button>
              </div>
              {/* 商圈选择（左） + 批量添加（右） */}
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16, gap: 16 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 1, minWidth: 0, overflow: 'hidden' }}>
                  <span style={{ fontSize: 13, color: '#595959', flexShrink: 0 }}>投放商圈：</span>
                  <div style={{ display: 'flex', gap: 4, overflowX: 'auto', flex: 1, paddingBottom: 4 }}>
                    {visibleRegionList.map(r => {
                      const hasSelection = selectedCells.some(c => Number(c.regionKey) === Number(r.key))
                      const isActive = dayActiveRegion != null && Number(dayActiveRegion) === Number(r.key)
                      return (
                        <Button
                          key={r.key}
                          size="small"
                          type={isActive ? 'primary' : 'default'}
                          style={{
                            flexShrink: 0, borderRadius: 6,
                            ...(isActive
                              ? { background: '#E8720C', borderColor: '#E8720C' }
                              : hasSelection
                                ? { background: '#fff7e6', borderColor: '#ffd591', color: '#d46b08' }
                                : {}),
                          }}
                          onClick={() => { setDayActiveRegion(r.key); setDayCurrentMonth(dayjs().startOf('month')); setDayMonthPage(0) }}
                        >
                          {r.name}
                          {hasSelection && (
                            <span style={{ marginLeft: 4, fontSize: 10, opacity: 0.75 }}>
                              {selectedCells.filter(c => Number(c.regionKey) === Number(r.key)).length}天
                            </span>
                          )}
                        </Button>
                      )
                    })}
                  </div>
                </div>
                <div style={{ flexShrink: 0 }}>
                  <BatchDateAddModal key={`${searchAlgorithm}:${searchStoreName}:${searchGroup}:${activeProductId}:day`}
                    minDate={(allDates[0] ?? dayjs()).format('YYYY-MM-DD')}
                    maxDate={dayjs().add(sellableDays - 1, 'day').format('YYYY-MM-DD')}
                    disabled={!inventoryData || (productMode && !searchProduct)}
                    confirmDisabled={!dayActiveRegion}
                    isDateAvailable={date => {
                      if (!dayActiveRegion) return false
                      const cell = getRealCell(date, dayActiveRegion, 'fullDay')
                      return !!cell && cell.status === 'available' && (cell.remaining ?? 0) > 0
                        && !dayjs(date).isBefore(dayjs(), 'day') && !isPresaleDate(dayjs(date), sellableDays)
                        && !selectedCells.some(c => c.date === date && Number(c.regionKey) === Number(dayActiveRegion) && c.mealSlotKey === 'fullDay')
                        && !cartItems.some(i => i.date === date && Number(i.region) === Number(dayActiveRegion) && i.mealSlotKey === 'fullDay')
                    }}
                    onConfirm={(dates) => {
                      if (!dayActiveRegion) return false
                      const additions = dates.filter(d => {
                        const cell = getRealCell(d, dayActiveRegion, 'fullDay')
                        return !!cell && cell.status === 'available' && (cell.remaining ?? 0) > 0
                          && !selectedCells.some(c => c.date === d && Number(c.regionKey) === Number(dayActiveRegion) && c.mealSlotKey === 'fullDay')
                      })
                      if (!additions.length) return false
                      setSelectedCells(prev => [...prev, ...additions.map(d => ({
                        date: d, regionKey: dayActiveRegion, mealSlotKey: 'fullDay',
                        ...(productMode && searchProduct ? { productId: searchProduct.id, productName: searchProduct.name } : {}),
                      }))])
                      return true
                    }}
                    onClear={() => {}}
                    extra={<span>售罄、庫存未載入及已選日期自動跳過。</span>}
                  />
                </div>
              </div>
              {/* 日历网格 */}
              <div style={{ border: '1px solid #f0f0f0', borderRadius: 8, overflow: 'hidden' }}>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', background: '#FAFAFA', borderBottom: '1px solid #f0f0f0' }}>
                  {DAY_WEEKDAY_LABELS.map((label, index) => (
                    <div key={label} style={{ padding: '8px 0', textAlign: 'center', fontWeight: 600, fontSize: 12, color: index === 0 || index === 6 ? '#FA8C16' : '#595959' }}>
                      {label}
                    </div>
                  ))}
                </div>
                {dayCalendarGrid.map((week, weekIndex) => (
                  <div key={weekIndex} style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)' }}>
                    {week.map((date, dayIndex) => {
                      const style = getDayCellStyle(date)
                      const info = getDayCellInfo(date)
                      const isToday = date?.isSame(dayjs(), 'day')
                      return (
                        <div key={`${weekIndex}-${dayIndex}`} onClick={() => handleDayCellClick(date)}
                          style={{ minHeight: 64, margin: 2, borderRadius: 6, padding: '4px 2px', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 1, ...style, transition: 'all 0.2s' }}>
                          {date ? (
                            <>
                              <span style={{ fontSize: 14, fontWeight: info?.isSelected ? 700 : isToday ? 600 : 400, lineHeight: 1.2 }}>
                                {date.date()}
                                {isToday && !info?.isSelected && <span style={{ display: 'block', width: 4, height: 4, borderRadius: '50%', background: '#1890ff', margin: '0 auto' }} />}
                              </span>
                              {info?.isPresale && <span style={{ fontSize: 9, color: '#d48806', border: '1px solid #ffe58f', borderRadius: 3, padding: '0 3px', background: '#fffbe6' }}>{t('presaleTag')}</span>}
                              {info?.inCart && <span style={{ fontSize: 9, color: '#722ed1' }}>{t('lockedTag')}</span>}
                              {info && !info.isPresale && !info.inCart && info.cell.status === 'soldOut' && <span style={{ fontSize: 9, color: '#bfbfbf' }}>{t('soldOutTag')}</span>}
                              {info && !info.isPresale && !info.inCart && info.cell.status === 'available' && (
                                <>
                                  <span style={{ fontSize: 9, color: info.isSelected ? '#E8720C' : '#52c41a', fontWeight: info.isSelected ? 600 : 400 }}>
                                    {info.isSelected ? t('selectedTag') : t('availableTag')}
                                  </span>
                                  <span style={{ fontSize: 10, color: '#ff4d4f', fontWeight: 500 }}>MOP {info.cell.cellPrice}</span>
                                  <span style={{ fontSize: 9, color: (info.cell.remaining ?? 0) <= 1 ? '#ff4d4f' : '#8c8c8c' }}>{t('inventoryLabel')}：{info.cell.remaining}</span>
                                </>
                              )}
                            </>
                          ) : null}
                        </div>
                      )
                    })}
                  </div>
                ))}
              </div>
            </div>
          ) : (
          /* ========== 时段模式表格（原逻辑） ========== */
          <>
        {!activeDate ? (
          <div style={{ padding: '48px 24px', textAlign: 'center' }}>
            <Empty description={t('selectDateHint')} image={Empty.PRESENTED_IMAGE_SIMPLE} />
          </div>
        ) : (
          <div>
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            {/* 表头 */}
            <thead>
              <tr style={{ background: '#f5f5f5' }}>
                <th style={{ 
                  padding: '12px 8px', 
                  border: '1px solid #e8e8e8',
                  fontWeight: 600,
                  color: '#333',
                  width: 120,
                }}>
                  商圈
                </th>
                {MEAL_TIME_SLOTS.map(meal => (
                  <th 
                    key={meal.key}
                    style={{ 
                      padding: '12px 8px', 
                      border: '1px solid #e8e8e8',
                      fontWeight: 600,
                      color: '#333',
                      minWidth: 120,
                    }}
                  >
                    <div>{meal.label}</div>
                    <div style={{ fontSize: 11, color: '#8c8c8c', marginTop: 2 }}>{meal.timeRange}</div>
                  </th>
                ))}
              </tr>
            </thead>

            {/* 数据行 - 商圈为行 */}
            <tbody>
              {visibleRegionList.map(region => {
                return (
                  <tr key={region.key}>
                    {/* 商圈名称列 */}
                    <td style={{ 
                      padding: '10px 8px', 
                      border: '1px solid #e8e8e8',
                      textAlign: 'center',
                      fontWeight: 600,
                      color: '#333',
                      background: '#fafafa',
                    }}>
                      <div style={{ fontSize: 13 }}>{region.name}</div>
                    </td>

                    {/* 时段列 */}
                    {MEAL_TIME_SLOTS.map(meal => {
                      const isLocked = cartItems.some(item => 
                        item.date === activeDateStr && 
                        item.region === region.key &&
                        meal.slots.some(slotIndex => item.timeSlots.includes(slotIndex))
                      )
                      
                      // 获取锁定的购物车项以计算倒计时
                      const lockedCartItem = cartItems.find(item => 
                        item.date === activeDateStr && 
                        item.region === region.key &&
                        meal.slots.some(slotIndex => item.timeSlots.includes(slotIndex))
                      )
                      const remainingSeconds = lockedCartItem 
                        ? Math.max(0, LOCK_DURATION_SECONDS - Math.floor((currentTime - lockedCartItem.lockTime) / 1000))
                        : 0
                      
                      const realCell = inventoryData ? getRealCell(activeDateStr, region.key, meal.key) : undefined
                      let status: 'available' | 'soldOut' | 'unavailable' | 'locked'
                      let price: number
                      
                      if (realCell) {
                        // 真實庫存：獨家占，整格可售/售罄，格價=商圈日價/5
                        price = realCell.cellPrice
                        if (isLocked) {
                          status = 'locked'
                        } else if (realCell.status === 'soldOut') {
                          status = 'soldOut'
                        } else if (realCell.status === 'available') {
                          status = 'available'
                        } else {
                          status = 'unavailable'
                        }
                      } else {
                        // 无真实库存数据时一律显示不可售，不再使用演示数据
                        status = 'unavailable'
                        price = 0
                      }
                      const selectedCell = selectedCells.find(c => c.date === activeDateStr && c.regionKey === region.key && c.mealSlotKey === meal.key)
                      const isSelected = !!selectedCell
                      const isAvailable = status === 'available'
                      const isSoldOut = status === 'soldOut'
                      const isLockedStatus = status === 'locked'
                      
                      const noDiscountSlots = getNoDiscountSlotsByRow(activeDateStr)
                      const hasNoDiscount = realCell ? true : meal.slots.some(slotIndex => noDiscountSlots.includes(slotIndex))
                      
                      // 库存数量：真实模式取后端返回的 remaining，Mock 模式按 hash 生成
                      const displayInventory = realCell ? (realCell.remaining ?? 1) : ((Number(region.key) * 7 + meal.slots[0] * 13) % 20) + 3
                      
                      return (
                        <td 
                          key={meal.key}
                          onClick={() => {
                            if (isAvailable) {
                              if (productMode) handleBrushCellClick(activeDate, meal, region.key)
                              else handleMealSlotClick(activeDate, meal, region.key)
                            } else {
                              message.info(t('dateNotForSale'))
                            }
                          }}
                          style={{ 
                            padding: '6px 4px', 
                            textAlign: 'center',
                            cursor: isAvailable ? 'pointer' : 'not-allowed',
                            background: isSelected ? '#f6ffed' : 
                                       isLockedStatus ? '#f9f0ff' :
                                       isSoldOut ? '#fff2f0' : 
                                       !isAvailable ? '#f5f5f5' : '#fff',
                            border: isSelected ? '2px solid #52c41a' : 
                                    isLockedStatus ? '1px solid #d3adf7' : 
                                    isSoldOut ? '1px solid #ffccc7' :
                                    '1px solid #e8e8e8',
                            transition: 'all 0.2s',
                            opacity: !isAvailable && !isLockedStatus && !isSoldOut ? 0.6 : 1,
                          }}
                        >
                          {/* 状态标签 */}
                          <div style={{ marginBottom: 2, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 4 }}>
                            {status === 'available' && (
                              isSelected
                                ? <Tag color="#E8720C" style={{ fontSize: 10, padding: '0 3px', lineHeight: '16px' }}>{t('selectedTag')}</Tag>
                                : <Tag color="success" style={{ fontSize: 10, padding: '0 3px', lineHeight: '16px' }}>{t('availableTag')}</Tag>
                            )}
                            {status === 'locked' && (
                              <>
                                <Tag color="#722ed1" style={{ fontSize: 10, padding: '0 3px', lineHeight: '16px' }}>{t('lockedTag')}</Tag>
                                <span>
                                  <span style={{ fontSize: 14, fontWeight: 700, color: '#ff4d4f' }}>
                                    {remainingSeconds}
                                  </span>
                                  <span style={{ fontSize: 9, color: '#ff7875' }}>{t('secondUnit')}</span>
                                </span>
                              </>
                            )}
                            {status === 'soldOut' && (
                              <Tag color="error" style={{ fontSize: 10, padding: '0 3px', lineHeight: '16px' }}>{t('soldOutTag')}</Tag>
                            )}
                            {status === 'unavailable' && (
                              <Tag color="default" style={{ fontSize: 10, padding: '0 3px', lineHeight: '16px' }}>{t('unavailableTag')}</Tag>
                            )}
                          </div>

                          {/* 价格 */}
                          {(isAvailable || isSoldOut || isLockedStatus) && (
                            <div style={{ 
                              fontSize: 14, 
                              fontWeight: 700, 
                              color: isSoldOut ? '#bfbfbf' : isLockedStatus ? '#722ed1' : '#fa541c',
                              marginBottom: 1,
                            }}>
                              MOP {price}
                            </div>
                          )}
                          {/* 商品模式：格内展示投放商品（一格一商品；配色与购物车商品列一致）。
                              长商品名单行截断 + 悬浮全名，不能把格子撑高打乱整张格子表。 */}
                          {productMode && (isSelected || isLockedStatus) && (
                            <TruncatedText
                              text={isLockedStatus ? lockedCartItem?.storeName : selectedCell?.productName}
                              style={{ fontSize: 10, color: 'var(--purple)', maxWidth: 110, margin: '0 auto 1px' }}
                            />
                          )}
                          {/* 原价横杠 / 无折扣 */}
                          {(isAvailable || isLockedStatus) && (
                            hasNoDiscount ? (
                              <div style={{ fontSize: 10, color: '#8c8c8c', marginBottom: 1 }}>{t('noDiscount')}</div>
                            ) : (
                              <div style={{ fontSize: 10, color: '#bfbfbf', textDecoration: 'line-through', marginBottom: 1 }}>
                                MOP {inventoryItem.dailyPrice}
                              </div>
                            )
                          )}
                          {/* 库存 */}
                          {(isAvailable || isLockedStatus) && (
                            <div style={{ fontSize: 10, color: '#8c8c8c', marginBottom: 1 }}>
                              {t('inventoryLabel')}：<span style={{ color: displayInventory <= 5 ? '#ff4d4f' : '#595959', fontWeight: displayInventory <= 5 ? 600 : 400 }}>{displayInventory}</span>
                            </div>
                          )}
                          {isSoldOut && (
                            <div style={{ fontSize: 10, color: '#bfbfbf', marginBottom: 1 }}>{t('inventoryLabel')}：0</div>
                          )}
                          {!isAvailable && !isSoldOut && !isLockedStatus && (
                            <div style={{ fontSize: 11, color: '#bfbfbf', marginTop: 2 }}>--</div>
                          )}
                        </td>
                      )
                    })}
                  </tr>
                )
              })}
            </tbody>
          </table>
            </div>
          </div>
        )}
          </>
          )}
        </Card>
      </div>

      {/* 右侧：当前所选 + 已选时段 + 费用结算 */}
      <div style={{ width: 400, display: 'flex', flexDirection: 'column', gap: 16 }}>
        {/* 当前所选 - 按日期统筹展示 */}
        <Card size="small" title={<Space><CalendarOutlined /><span>{t('currentSelection')}</span></Space>}>
          {selectedCells.length > 0 ? (
            dayMode ? (
              /* dayMode：仿金字招牌风格，按商圈分组 + 按月份统计日期 */
              <div style={{ background: 'linear-gradient(135deg, #fff7e6, #fff1cc)', borderRadius: 10, padding: '14px 16px', border: '1px solid #ffe58f' }}>
                {(() => {
                  const byRegion: Record<string, { name: string; dates: string[] }> = {}
                  selectedCells.forEach(cell => {
                    const rk = String(cell.regionKey)
                    const regionName = translatedRegionList.find(r => String(r.key) === rk)?.name || rk
                    if (!byRegion[rk]) byRegion[rk] = { name: regionName, dates: [] }
                    byRegion[rk].dates.push(cell.date)
                  })
                  const entries = Object.entries(byRegion)
                  const totalDays = selectedCells.length
                  return (
                    <>
                      {entries.map(([rk, { name, dates }]) => {
                        const byMonth: Record<string, string[]> = {}
                        dates.sort().forEach(d => {
                          const m = dayjs(d).format('YYYY-MM')
                          if (!byMonth[m]) byMonth[m] = []
                          byMonth[m].push(d)
                        })
                        return (
                          <div key={rk} style={{ marginBottom: 12, background: '#fff', borderRadius: 8, padding: '12px 14px', border: '1px solid #f0f0f0', boxShadow: '0 1px 4px rgba(0,0,0,0.04)' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                              <span style={{ fontSize: 14, fontWeight: 700, color: '#d46b08' }}>🏪 {name}</span>
                              <Button type="link" size="small" danger style={{ padding: 0, fontSize: 12 }}
                                onClick={() => setSelectedCells(prev => prev.filter(c => Number(c.regionKey) !== Number(rk)))}>
                                清空
                              </Button>
                            </div>
                            {Object.entries(byMonth).map(([month, mDates]) => (
                              <div key={month} style={{ marginBottom: 10, padding: '8px 12px', background: '#f6ffed', borderRadius: 6, border: '1px solid #d9f7be' }}>
                                <div style={{ fontSize: 13, fontWeight: 600, color: '#389e0d', marginBottom: 6 }}>📅 {month}</div>
                                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                                  {mDates.map(d => (
                                    <span key={d} style={{ fontSize: 12, padding: '3px 10px', borderRadius: 6, background: '#fff', border: '1px solid #ffd591', color: '#d46b08', fontWeight: 500 }}>
                                      {dayjs(d).date()}日
                                    </span>
                                  ))}
                                </div>
                              </div>
                            ))}
                          </div>
                        )
                      })}
                      {/* 底部汇总 */}
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 14px', background: '#fffbe6', borderRadius: 8, border: '1px solid #ffe58f' }}>
                        <span style={{ fontSize: 13, color: '#595959' }}>天數合計：<b style={{ color: '#389e0d', fontSize: 16 }}>{totalDays}天</b></span>
                        <span style={{ fontSize: 12, color: '#8c8c8c' }}>享受折扣：<span style={{ color: '#bfbfbf' }}>無折扣</span></span>
                      </div>
                    </>
                  )
                })()}
                {/* dayMode 加购按钮 */}
                <Button
                  type="primary"
                  block
                  size="large"
                  onClick={() => {
                    const allItems: GridCartItem[] = []
                    selectedCells.forEach(cell => {
                      const regionName = translatedRegionList.find(r => String(r.key) === String(cell.regionKey))?.name || '-'
                      const realCell = inventoryData ? getRealCell(cell.date, cell.regionKey, 'fullDay') : undefined
                      if (!realCell || realCell.status !== 'available') return
                      allItems.push({
                        key: `${cell.date}-${cell.regionKey}-fullDay-${Date.now()}-${Math.random()}`,
                        date: cell.date,
                        region: cell.regionKey as Region,
                        regionName,
                        mealSlot: '全天',
                        mealSlotKey: 'fullDay',
                        timeSlots: Array.from({ length: 48 }, (_, i) => i),
                        salePrice: realCell.cellPrice,
                        originalPrice: realCell.cellPrice,
                        lockTime: Date.now(),
                        storeId: productMode && cell.productId ? cell.productId : '',
                        storeName: productMode && cell.productName ? cell.productName : '',
                      })
                    })
                    if (allItems.length > 0) {
                      setCartItems(prev => [...prev, ...allItems])
                      setSelectedCells([])
                      message.success(`已添加 ${allItems.length} 天到購物車`)
                    } else {
                      message.warning('沒有可加購的日期')
                    }
                  }}
                  style={{ marginTop: 14, height: 42, fontSize: 15, background: '#fa8c16', borderColor: '#fa8c16', borderRadius: 8 }}
                >
                  確認加入購物車（{selectedCells.length}天）
                </Button>
              </div>
            ) : (
            <div>
              {/* 按日期分组展示所有选中的格子 */}
              {(() => {
                // 按日期分组
                const cellsByDate: Record<string, typeof selectedCells> = {}
                selectedCells.forEach(cell => {
                  if (!cellsByDate[cell.date]) cellsByDate[cell.date] = []
                  cellsByDate[cell.date].push(cell)
                })
                const sortedDates = Object.keys(cellsByDate).sort()
                
                // 计算每个日期的预览数据
                const datePreviews: Array<{dateStr: string; items: Array<{regionKey: Region | string; regionName: string; mealSlotKey: string; mealSlotLabel: string; salePrice: number; originalPrice: number; timeSlots: number[]; productName: string}>}> = []
                
                sortedDates.forEach(dateStr => {
                  const cells = cellsByDate[dateStr]
                  const items: typeof datePreviews[0]['items'] = []
                  
                  cells.forEach(cell => {
                    const meal = MEAL_TIME_SLOTS.find(m => m.key === cell.mealSlotKey)
                    if (!meal) return
                    const regionName = REGION_LIST.find(r => r.key === cell.regionKey)?.name || '-'
                    const realCell = inventoryData ? getRealCell(dateStr, cell.regionKey, meal.key) : undefined
                    if (realCell) {
                      // 真實庫存：只預覽可售格子，價格=格子單價
                      if (realCell.status !== 'available') return
                      items.push({
                        regionKey: cell.regionKey,
                        regionName,
                        mealSlotKey: cell.mealSlotKey,
                        mealSlotLabel: meal.label,
                        salePrice: realCell.cellPrice,
                        originalPrice: realCell.cellPrice,
                        timeSlots: meal.slots,
                        productName: cell.productName || '',
                      })
                      return
                    }
                    // 无真实库存数据时不预览该格子，不再使用演示数据
                    return
                  })
                  
                  if (items.length > 0) {
                    datePreviews.push({ dateStr, items })
                  }
                })
                
                return (
                  <>
                    {datePreviews.map(({ dateStr, items }) => {
                      
                      // 按商圈分组
                      const byRegion: Record<string, typeof items> = {}
                      items.forEach(item => {
                        if (!byRegion[item.regionName]) byRegion[item.regionName] = []
                        byRegion[item.regionName].push(item)
                      })
                      
                      return (
                        <div key={dateStr} style={{ marginBottom: 12, border: '1px solid #d9f7be', borderRadius: 8, overflow: 'hidden', background: '#fcfff5' }}>
                          <div style={{ 
                            padding: '8px 12px', background: '#f6ffed', borderBottom: '1px solid #d9f7be',
                          }}>
                            <span style={{ fontSize: 13, fontWeight: 600, color: '#389e0d' }}>📅 {dateStr}</span>
                          </div>
                          <div style={{ padding: '8px 12px' }}>
                            {Object.entries(byRegion).map(([rName, rItems]) => (
                              <div key={rName} style={{ marginBottom: 6 }}>
                                <div style={{ fontSize: 12, fontWeight: 600, color: '#722ed1', marginBottom: 3 }}>
                                  <ShopOutlined style={{ marginRight: 4 }} />{rName}
                                </div>
                                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                                  {rItems.map(item => (
                                    <span key={`${item.mealSlotKey}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 3, marginRight: 6 }}>
                                      <Tag color="orange" style={{ fontSize: 11, margin: 0 }}>{item.mealSlotLabel}</Tag>
                                      {productMode && item.productName && <TruncatedText text={item.productName} style={{ fontSize: 11, color: 'var(--purple)', maxWidth: 140 }} />}
                                    </span>
                                  ))}
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )
                    })}
                    
                    {/* 多时段折扣 */}
                    <div style={{ 
                      padding: '10px 12px', borderRadius: 8, marginBottom: 12,
                      background: 'linear-gradient(135deg, #fff7e6, #fff1cc)',
                      border: '1px solid #ffe58f',
                      display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                    }}>
                      <span style={{ fontSize: 13, color: '#595959' }}>{t('multiSlotDiscount')}</span>
                      {(() => {
                        // 汇总所有日期的时段数（按格子数计算，每个格子=1个时段）
                        // 购物车已有的格子数
                        const cartCellCount = cartItems.length
                        // 当前预览的格子数
                        const previewCellCount = selectedCells.length
                        const allSlots = cartCellCount + previewCellCount
                        let discount = null
                        if (allSlots >= 3) {
                          for (const tier of multiSlotTiers) {
                            if (allSlots >= tier.minSlots) { discount = tier; break }
                          }
                        }
                        return discount ? (
                          <Tag color="orange" style={{ fontSize: 13, fontWeight: 600 }}>{discount.label}</Tag>
                        ) : (
                          <span style={{ fontSize: 13, color: '#bfbfbf' }}>{t('noDiscount')}</span>
                        )
                      })()}
                    </div>
                    
                    {/* 加购按钮 */}
                    <Button 
                      type="primary" 
                      block 
                      size="large"
                      onClick={() => {
                        // 构建所有待加购项
                        const allItems: Array<{cell: typeof selectedCells[0]; item: CartItem}> = []
                        
                        selectedCells.forEach(cell => {
                          const meal = MEAL_TIME_SLOTS.find(m => m.key === cell.mealSlotKey)
                          if (!meal) return
                          const regionName = REGION_LIST.find(r => r.key === cell.regionKey)?.name || '-'
                          const dateStr = cell.date
                          let salePrice: number
                          let originalPrice: number
                          let timeSlots: number[]
                          const realCell = inventoryData ? getRealCell(dateStr, cell.regionKey, meal.key) : undefined
                          if (realCell) {
                            // 真實庫存：只加購可售格子，價格=格子單價
                            if (realCell.status !== 'available') return
                            salePrice = realCell.cellPrice
                            originalPrice = realCell.cellPrice
                            timeSlots = meal.slots
                          } else {
                            // 无真实库存数据时不加购该格子，不再使用演示数据
                            return
                          }
                          
                          allItems.push({
                            cell,
                            item: {
                              key: `${dateStr}-${cell.regionKey}-${meal.key}-${Date.now()}-${Math.random()}`,
                              date: dateStr,
                              region: cell.regionKey as Region,
                              regionName,
                              mealSlot: meal.label,
                              mealSlotKey: meal.key,
                              timeSlots,
                              originalPrice,
                              salePrice,
                              storeId: productMode ? (cell.productId ?? '') : (searchStoreName || ''),
                              storeName: productMode ? (cell.productName ?? '') : (searchStoreName ? (storeMap[searchStoreName]?.storeName || '') : ''),
                              lockTime: Date.now(),
                            }
                          })
                        })
                        
                        if (allItems.length === 0) {
                          message.warning(t('noStockForSlot'))
                          return
                        }
                        
                        // Mock 模式：模擬提交過程中部分時段被搶購（真實模式以下單接口校驗為準）
                        let finalItems = allItems
                        if (!inventoryData && allItems.length >= 2) {
                          // 随机抽取 20%~30% 的时段售罄（至少1个）
                          const soldOutCount = Math.max(1, Math.floor(allItems.length * (0.2 + Math.random() * 0.1)))
                          const indices = [...Array(allItems.length).keys()]
                          // Fisher-Yates 洗牌
                          for (let i = indices.length - 1; i > 0; i--) {
                            const j = Math.floor(Math.random() * (i + 1));
                            [indices[i], indices[j]] = [indices[j], indices[i]]
                          }
                          const soldOutIndices = new Set(indices.slice(0, Math.min(soldOutCount, allItems.length - 1)))
                          
                          const soldOut: Array<{date: string; regionName: string; mealSlot: string}> = []
                          finalItems = allItems.filter((_, idx) => {
                            if (soldOutIndices.has(idx)) {
                              soldOut.push({
                                date: allItems[idx].item.date,
                                regionName: allItems[idx].item.regionName,
                                mealSlot: allItems[idx].item.mealSlot,
                              })
                              return false
                            }
                            return true
                          })
                          
                          if (soldOut.length > 0) {
                            setSoldOutDetails(soldOut)
                            setIsSoldOutModalVisible(true)
                          }
                        }
                        
                        if (finalItems.length > 0) {
                          // 规则4：加购时调用后端锁定格子60秒，其它商家看到已售罄，到期自动释放
                          const lockApiId = searchAlgorithm ? algorithmMetaMap[searchAlgorithm]?.apiId : undefined
                          const lockStore = productMode ? undefined : (searchStoreName ? storeMap[searchStoreName] : undefined)
                          const lockGroupCode = productMode ? searchGroup ?? undefined : lockStore?.groupCode
                          if (inventoryData && lockApiId && lockGroupCode) {
                            // 多商品批量投放：一次锁定请求携带商品子行（一格一商品由服务端跨行互斥裁决）
                            const lockItems = productMode ? groupCartItemsForApi(finalItems.map(fi => fi.item)) : undefined
                            lockAdCells({
                              algoId: lockApiId,
                              groupCode: lockGroupCode,
                              storeCode: productMode ? undefined : lockStore?.storeCode,
                              channel: searchChannel ?? undefined,
                              ...(productMode && lockItems
                                ? { items: lockItems }
                                : { productId: searchProduct?.id, productName: searchProduct?.name }),
                              cells: finalItems.map(fi => ({ bizDate: fi.item.date, region: Number(fi.item.region), mealSlot: fi.item.mealSlotKey || '' })),
                            }).catch(() => {
                              message.error(t('slotLockedByOthers'))
                              const keys = new Set(finalItems.map(fi => fi.item.key))
                              setCartItems(prev => prev.filter(item => !keys.has(item.key)))
                              fetchAdInventory(lockApiId, productMode ? undefined : lockStore?.storeCode, lockGroupCode, searchChannel ?? undefined).then(setInventoryData).catch(() => {})
                            })
                          }
                          setCartItems(prev => [...prev, ...finalItems.map(fi => fi.item)])
                        }
                        setSelectedCells([])
                      }}
                      style={{ height: 40, fontSize: 15, background: '#fa8c16', borderColor: '#fa8c16' }}
                    >
                      {t('confirmAddCart', { dates: datePreviews.length, slots: selectedCells.length })}
                    </Button>
                  </>
                )
              })()}
            </div>
            )
          ) : (
            <Empty description={t('clickSlotHint')} image={Empty.PRESENTED_IMAGE_SIMPLE} />
          )}
        </Card>

        {/* 已选商圈，时段 / 已选商圈（dayMode） */}
        <Card 
          size="small" 
          title={dayMode ? '已選商圈與日期' : t('selectedRegionSlots')}
        >
          <div style={{ 
            fontSize: 11, 
            color: '#ff4d4f', 
            marginBottom: 12,
            lineHeight: 1.4,
          }}>
            {t('lockWarning')}
          </div>
          <Table<CartItem>
            dataSource={cartItems}
            pagination={false}
            size="small"
            locale={{ emptyText: <Empty description={t('noSelectedSlots')} image={Empty.PRESENTED_IMAGE_SIMPLE} /> }}
            columns={[
              {
                title: t('cartColDate'),
                dataIndex: 'date',
                key: 'date',
                width: 110,
                render: (text: string) => (
                  <span style={{ fontSize: 12 }}>{text}</span>
                ),
              },
              {
                title: t('cartColRegion'),
                dataIndex: 'regionName',
                key: 'regionName',
                width: 70,
                render: (text: string) => (
                  <span style={{ fontSize: 12, fontWeight: 600 }}>{text}</span>
                ),
              },
              ...(productMode ? [{
                title: t('cartColProduct'),
                dataIndex: 'storeName',
                key: 'storeName',
                width: 90,
                render: (text: string) => (
                  <TruncatedText text={text} style={{ fontSize: 12, fontWeight: 600, color: '#722ed1', maxWidth: 76 }} />
                ),
              }] : []),
              ...(!dayMode ? [{
                title: t('cartColSlot'),
                dataIndex: 'mealSlot',
                key: 'mealSlot',
                width: 70,
                render: (text: string) => (
                  <span style={{ fontSize: 12, fontWeight: 600 }}>{text}</span>
                ),
              }] : []),
              {
                title: t('cartColPrice'),
                dataIndex: 'salePrice',
                key: 'salePrice',
                width: 80,
                align: 'right' as const,
                render: (price: number) => (
                  <span style={{ fontSize: 12, color: '#ff4d4f', fontWeight: 600 }}>MOP {price}</span>
                ),
              },
              {
                title: t('cartColLockTime'),
                key: 'countdown',
                width: 100,
                align: 'center' as const,
                render: (_, record) => {
                  const remaining = Math.max(0, LOCK_DURATION_SECONDS - Math.floor((currentTime - record.lockTime) / 1000))
                  if (remaining <= 0) return <span style={{ fontSize: 11, color: '#bfbfbf' }}>{t('lockReleased')}</span>
                  return (
                    <span style={{ fontSize: 12 }}>
                      <span style={{ fontWeight: 700, color: remaining <= 10 ? '#ff4d4f' : '#fa8c16' }}>{remaining}</span>
                      <span style={{ fontSize: 10, color: '#8c8c8c', marginLeft: 2 }}>{t('secondUnit')}</span>
                    </span>
                  )
                },
              },
              {
                title: t('common:action'),
                key: 'action',
                width: 60,
                align: 'center' as const,
                render: (_, record) => (
                  <Button
                    type="link"
                    size="small"
                    danger
                    
                    style={{ padding: 0, fontSize: 12 }}
                    onClick={() => {
                      // 规则4：移除购物车时释放该格子的加购锁
                      const unlockApiId = searchAlgorithm ? algorithmMetaMap[searchAlgorithm]?.apiId : undefined
                      const unlockStore = productMode ? undefined : (searchStoreName ? storeMap[searchStoreName] : undefined)
                      const unlockGroupCode = productMode ? searchGroup ?? undefined : unlockStore?.groupCode
                      if (unlockApiId && unlockGroupCode) {
                        unlockAdCells({
                          algoId: unlockApiId,
                          groupCode: unlockGroupCode,
                          storeCode: productMode ? undefined : unlockStore?.storeCode,
                          channel: searchChannel ?? undefined,
                          productId: productMode ? (record.storeId || undefined) : undefined,
                          cells: [{ bizDate: record.date, region: Number(record.region), mealSlot: record.mealSlotKey || '' }],
                        }).catch(() => {})
                      }
                      setCartItems(prev => prev.filter(item => item.key !== record.key))
                      message.success(t('removed'))
                    }}
                  >
                    {t('common:remove')}
                  </Button>
                ),
              },
            ]}
          />
        </Card>

        {/* 费用结算 */}
        <Card 
          size="small" 
          title={t('settlementTitle')}
        >
          {/* 推广金余额 */}
          <div style={{ 
            padding: '12px 16px', 
            marginBottom: 12, 
            background: 'linear-gradient(135deg, #E8720C 0%, #F39C12 100%)',
            borderRadius: 6,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}>
            <span style={{ fontSize: 13, color: '#fff', opacity: 0.9 }}>
              {t('promoBalance')}
            </span>
            <span style={{ 
              fontSize: 22, 
              fontWeight: 700, 
              color: '#fff',
            }}>
              {merchantBalance == null ? '--' : `MOP ${merchantBalance.toLocaleString()}`}
            </span>
          </div>

          {/* 價格明細（無敵星星風格：flex 左右佈局） */}
          {(() => {
            const { totalOriginal, tier, totalFinal } = computeCartSettlement()
            const totalDiscount = Math.round((totalOriginal - totalFinal) * 100) / 100
            return (
              <div style={{ background: '#fafafa', padding: 16, borderRadius: 8, marginBottom: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                  <span style={{ color: '#595959' }}>{t('orderOriginal')}：</span>
                  <span style={{ fontWeight: 600 }}>MOP {totalOriginal}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                  <span style={{ color: '#595959' }}>享受折扣：</span>
                  {tier ? (
                    <span style={{ fontWeight: 600, color: '#52C41A' }}>{tier.discount > 10 ? tier.discount / 10 : tier.discount}折</span>
                  ) : (
                    <span style={{ color: '#BFBFBF' }}>无折扣</span>
                  )}
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8, color: '#fa8c16' }}>
                  <span>{t('orderDiscount')}：</span>
                  <span style={{ fontWeight: 600 }}>-MOP {totalDiscount}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 16, color: '#ff4d4f', borderTop: '1px solid #d9d9d9', paddingTop: 8, marginTop: 8 }}>
                  <span style={{ fontWeight: 600 }}>{t('totalPayable')}：</span>
                  <span style={{ fontWeight: 700 }}>MOP {totalFinal}</span>
                </div>
              </div>
            )
          })()}
          <Button 
            type="primary"
            block 
            size="large"
            icon={<ShoppingCartOutlined />}
            disabled={cartItems.length === 0}
            onClick={handlePayment}
            style={{ 
              background: cartItems.length > 0 ? '#ff4d4f' : '#d9d9d9', 
              borderColor: cartItems.length > 0 ? '#ff4d4f' : '#d9d9d9',
              height: 44,
              fontSize: 16,
              fontWeight: 600,
            }}
          >
            {t('payButton')}
          </Button>
        </Card>
      </div>
      </div>
      </>
      )}

      {/* 支付确认弹窗 */}
      <Modal
        title={t('confirmOrder')}
        open={isPaymentModalVisible}
        onOk={handleConfirmPayment}
        onCancel={() => setIsPaymentModalVisible(false)}
        okText={t('confirmPay')}
        cancelText={t('common:cancel')}
        confirmLoading={paying}
        okButtonProps={{ style: { background: '#ff4d4f', borderColor: '#ff4d4f' } }}
        width={600}
      >
        <div style={{ maxHeight: 300, overflowY: 'auto', marginBottom: 16 }}>
          {productMode && searchGroup && (
            <div style={{ marginBottom: 12, fontSize: 13, lineHeight: 1.9 }}>
              <div>{PRODUCT_GROUP_LABEL}：{catalogGroups.find(g => g.groupCode === searchGroup)?.groupName ?? searchGroup ?? ''}</div>
              <div>{t('multiProductNote', { products: new Set(cartItems.map(i => i.storeId)).size })}</div>
            </div>
          )}
          <h4 style={{ marginBottom: 12, fontSize: 14, color: '#595959' }}>{t('purchaseDetail')}</h4>
          <table style={{ width: '100%', fontSize: 12, borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ background: '#fafafa' }}>
                <th style={{ padding: '8px', border: '1px solid #e8e8e8', textAlign: 'left' }}>{t('cartColDate')}</th>
                <th style={{ padding: '8px', border: '1px solid #e8e8e8', textAlign: 'left' }}>{t('cartColRegion')}</th>
                <th style={{ padding: '8px', border: '1px solid #e8e8e8', textAlign: 'left' }}>{t('cartColSlot')}</th>
                {productMode && <th style={{ padding: '8px', border: '1px solid #e8e8e8', textAlign: 'left' }}>{t('cartColProduct')}</th>}
                <th style={{ padding: '8px', border: '1px solid #e8e8e8', textAlign: 'right' }}>{t('cartColPrice')}</th>
              </tr>
            </thead>
            <tbody>
              {cartItems.map(item => (
                <tr key={item.key}>
                  <td style={{ padding: '8px', border: '1px solid #e8e8e8' }}>{item.date}</td>
                  <td style={{ padding: '8px', border: '1px solid #e8e8e8' }}>{item.regionName}</td>
                  <td style={{ padding: '8px', border: '1px solid #e8e8e8' }}>{item.mealSlot}</td>
                  {productMode && <td style={{ padding: '8px', border: '1px solid #e8e8e8', color: 'var(--purple)', fontWeight: 600 }}><TruncatedText text={item.storeName} style={{ maxWidth: 180 }} /></td>}
                  <td style={{ padding: '8px', border: '1px solid #e8e8e8', textAlign: 'right', color: '#ff4d4f', fontWeight: 600 }}>
                    MOP {item.salePrice}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div style={{ background: '#fafafa', padding: 16, borderRadius: 8 }}>
          {(() => {
            const s = computeCartSettlement()
            const totalDiscount = Math.round((s.totalOriginal - s.totalFinal) * 100) / 100
            return (
              <>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                  <span style={{ color: '#595959' }}>{t('orderOriginal')}：</span>
                  <span style={{ fontWeight: 600 }}>MOP {s.totalOriginal}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                  <span style={{ color: '#595959' }}>享受折扣：</span>
                  {s.tier ? (
                    <span style={{ fontWeight: 600, color: '#52C41A' }}>{s.tier.discount > 10 ? s.tier.discount / 10 : s.tier.discount}折</span>
                  ) : (
                    <span style={{ color: '#BFBFBF' }}>无折扣</span>
                  )}
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8, color: '#fa8c16' }}>
                  <span>{t('orderDiscount')}：</span>
                  <span style={{ fontWeight: 600 }}>-MOP {totalDiscount}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 16, color: '#ff4d4f', borderTop: '1px solid #d9d9d9', paddingTop: 8, marginTop: 8 }}>
                  <span style={{ fontWeight: 600 }}>{t('actualAmount')}：</span>
                  <span style={{ fontWeight: 700 }}>MOP {s.totalFinal}</span>
                </div>
              </>
            )
          })()}
        </div>
        <AdRefundNotice refundEnabled={refundPricing?.refundEnabled} cancelFeeTiers={refundPricing?.cancelFeeTiers} />
      </Modal>

      {/* 支付成功弹窗 */}
      <SuccessModal
        visible={isSuccessModalVisible}
        onClose={() => setIsSuccessModalVisible(false)}
        onViewOrder={handleViewOrder}
        onContinuePurchase={handleContinuePurchase}
        paidAmount={lastPaidAmount > 0 ? lastPaidAmount : '--'}
      />

      {/* 时段售罄提醒弹窗 */}
      <SoldOutModal
        visible={isSoldOutModalVisible}
        onClose={() => setIsSoldOutModalVisible(false)}
        details={soldOutDetails}
        lockDurationSeconds={LOCK_DURATION_SECONDS}
      />

      {/* 預售日期提醒弹窗（火车票式：提示何时開售） */}
      <PresaleInfoModal
        info={presaleInfo}
        onClose={() => setPresaleInfo(null)}
      />
    </div>
  )
}
