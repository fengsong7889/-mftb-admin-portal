import { useState, useEffect, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Form, Input, InputNumber, Radio, Select, Space, message, Divider, Tag, DatePicker, Switch, Modal, Checkbox, Table, Tree, Upload, Result } from 'antd'
import type { UploadFile } from 'antd/es/upload/interface'
import {
  ArrowLeftOutlined,
  SaveOutlined,
  PlusOutlined,
  DeleteFilled,
  FileTextOutlined,
  DownOutlined,
  ShopOutlined,
  PictureOutlined,
  BarChartOutlined,
  FundOutlined,
  EditOutlined,
} from '@ant-design/icons'
import { useNavigate, useSearchParams } from 'react-router-dom'
import DetailPageHeader from '@/components/DetailPageHeader'
import { MapContainer, TileLayer, useMap } from 'react-leaflet'
import 'leaflet/dist/leaflet.css'
import { 
  AppType, 
  RecommendChannel, 
  AlgorithmType,
  Region,
  ServiceStatus,
  APP_OPTIONS,
  REGION_LABEL_KEY,
  REGION_TREE_DATA,
  AREA_TO_REGIONS,
  ALGORITHM_TYPE_OPTIONS,
} from '@mftb/contracts/recommendConstants'
import { AdBusinessType, StarTarget } from '@mftb/contracts/starAlgorithm'
import dayjs from 'dayjs'
import PopularSkinPricing from './PopularSkinPricing'
import PopularSkinPricingGb from './PopularSkinPricingGb'
import GoldenSignboardPricing from './GoldenSignboardPricing'
import TrafficPackagePricing from './TrafficPackagePricing'
import TimeSlotAdPricing from './TimeSlotAdPricing'
import TierAddButton from './TierAddButton'
import AdRefundConfigCard, { createDefaultRefundPolicy, type RefundPolicyDraft } from './components/AdRefundConfigCard'
import PricingExampleImageUpload from '../../_shared/ad-promotion/PricingExampleImageUpload'
import { fetchAdAlgorithms, fetchAdPricingDetail, createAdPricing, updateAdPricing, fetchAdRevivePricingDetail, createAdRevivePricing, updateAdRevivePricing, appTypeToBrand, brandToAppType, type AdPricingStarRequest, type AdPricingReviveRequest } from '@/api/adPromotion'
import { fetchStores } from '@/api/store'
import { fetchAllMerchantGroups, type MerchantGroupItem } from '@/api/merchantGroup'

/**
 * 新增定价被后端存为停用时的提示。
 * 2026-12-13 多版本规则：同一算法在同一频道允许多条定价，但同时只能一条启用；
 * 已有启用中的定价时，新增的那条会被后端置为停用，必须明确告知操作人，
 * 否则他会以为保存失败或以为已生效。
 */
const PENDING_PRICING_HINT = '已保存為停用狀態：該算法在此頻道已有一條啟用中的定價，啟用本條後才會生效'

/** 解析 JSON 數組字符串（折扣/扣費梯度），失敗返回空數組 */
function parseJsonList(json?: string): Record<string, unknown>[] {
  if (!json) return []
  try {
    const parsed = JSON.parse(json)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

/** 算法类型图标 */
const TYPE_ICON: Record<number, string> = {
  [AlgorithmType.INVINCIBLE_STAR]: '⭐',
  [AlgorithmType.NEW_STORE_AD]: '🏪',
  [AlgorithmType.HOT_REVIVE_AD]: '🔥',
  [AlgorithmType.EXCLUSIVE_MERCHANT]: '👑',
  [AlgorithmType.TRAFFIC_AD]: '📊',
  [AlgorithmType.GUESS_YOU_LIKE]: '💡',
  [AlgorithmType.ORGANIC_TRAFFIC]: '🌿',
}

// 可選算法列表（從後端算法庫動態加載，不再使用本地 Mock）


// 业务频道 → 展示页面选项映射
const _CHANNEL_PAGE_OPTIONS: Record<number, { label: string; value: string }[]> = {
  [RecommendChannel.DELIVERY]: [
    { label: '大首頁-Feed', value: 'home' },
    { label: '外賣頻道-Feed', value: 'delivery' },
  ],
  [RecommendChannel.SUPERMARKET]: [
    { label: '大首頁-Feed', value: 'home' },
    { label: '超市頻道-Feed', value: 'supermarket' },
  ],
  [RecommendChannel.GROUP_BUY]: [
    { label: '大首頁-Feed', value: 'home' },
    { label: '團購頻道-Feed', value: 'groupBuy' },
  ],
}

// 时段枚举
const TIME_SLOTS = [
  { key: 'fullDay', labelKey: 'recommend.fullDaySlot' },
  { key: 'breakfast', labelKey: 'recommend.breakfastSlot' },
  { key: 'lunch', labelKey: 'recommend.lunchSlot' },
  { key: 'afternoon', labelKey: 'recommend.afternoonTeaSlot' },
  { key: 'dinner', labelKey: 'recommend.dinnerSlot' },
  { key: 'night', labelKey: 'recommend.lateNightSlot' },
]

const INVENTORY_TIME_SLOTS = TIME_SLOTS.filter(slot => slot.key !== 'fullDay')
type InventoryMode = 'common' | 'slot'
const createSlotSalesLimits = (limit: number): Record<string, number | undefined> =>
  INVENTORY_TIME_SLOTS.reduce<Record<string, number | undefined>>((limits, slot) => {
    limits[slot.key] = limit
    return limits
  }, {})

// 商圈选择树形数据：在组件内翻译 titleKey

// 区域计价配置接口
interface RegionPricingConfig {
  region: Region
  regionLabel: string // 显示名称（区域或商圈名称）
  pricing: Record<string, number | undefined>
  discountEnabled: boolean
  discounts: Record<string, number | undefined>
  limitedTimeDiscount: boolean // 限时折扣开关
  discountDateRange?: [dayjs.Dayjs, dayjs.Dayjs] // 限时折扣日期周期
  dailySalesLimit: number // 统一库存：每时段可售个数
  inventoryMode: InventoryMode
  slotSalesLimits: Record<string, number | undefined>
}

// 梯度配置接口
interface TimeSlotGradient {
  count: number | undefined
  discount: number | undefined
}

// 商家接口
interface Merchant {
  id: string
  groupId: string
  groupName: string
  storeId: string
  storeName: string
}

/**
 * 地圖尺寸修復器（解決 Leaflet 放在 Modal 彈窗中的灰屏 / 只加載左上角瓦片問題）
 * - active 變為 true（彈窗打開）後，等待彈窗動畫結束再 invalidateSize 重新測量容器尺寸
 * - 同時移除 Leaflet 前綴署名，底部僅保留「高德地图」
 */
function MapResizer({ active }: { active: boolean }) {
  const map = useMap()
  useEffect(() => {
    // 只保留高德地图署名，移除 Leaflet 前綴
    map.attributionControl.setPrefix(false)
    if (!active) return
    // 彈窗有展開動畫，延遲重新計算尺寸並定位到澳門/珠海
    const timer = setTimeout(() => {
      map.invalidateSize()
      map.setView([22.1987, 113.5439], 12)
    }, 300)
    return () => clearTimeout(timer)
  }, [active, map])
  return null
}

export default function WaterfallAdd() {
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const { t } = useTranslation()
  const typeParam = searchParams.get('type')
  const target = searchParams.get('target')
  const isGroupBuyStar = searchParams.get('module') === 'groupBuy' && Number(typeParam) === AlgorithmType.INVINCIBLE_STAR
  const invalidTarget = (target !== null && target !== 'store' && target !== 'product') || (target === 'product' && !isGroupBuyStar)
  const pageKey = JSON.stringify(['type', 'module', 'target', 'id', 'mode'].map(key => searchParams.get(key)))
  if (invalidTarget) {
    return <div className="content-area"><Result status="warning"
      title={t('recommend.invalidStarTargetTitle')}
      subTitle={t('recommend.invalidStarTargetSubTitle')}
      extra={<Button onClick={() => navigate('/promotion-waterfall?module=groupBuy')}>{t('common:back')}</Button>} /></div>
  }
  // 人氣商家：獨立的皮膚定價界面（賣皮膚模式，上傳皮膚樣式並配售價）；團購到店走獨立副本，兩側各自維護
  if (typeParam && Number(typeParam) === AlgorithmType.POPULAR_MERCHANT_KA) {
    return searchParams.get('module') === 'groupBuy' ? <PopularSkinPricingGb /> : <PopularSkinPricing />
  }
  // 金字招牌：基礎信息同人氣商家
  if (typeParam && Number(typeParam) === AlgorithmType.GOLDEN_SIGNBOARD) {
    return <GoldenSignboardPricing />
  }
  // 投流廣告：流量包定價配置（預設檔位 + 階梯單價，按業務頻道配置）
  if (typeParam && Number(typeParam) === AlgorithmType.TRAFFIC_AD) {
    return <TrafficPackagePricing />
  }
  // 時段推薦：按時段（早/午/下午茶/晚/宵夜 + 自定義）分別定價
  if (typeParam && Number(typeParam) === AlgorithmType.TIME_SLOT_AD) {
    return <TimeSlotAdPricing />
  }
  return <WaterfallAddGeneral key={pageKey} />
}

/** 通用銷售定價表單（無敵星星/盤活復蘇等） */
function WaterfallAddGeneral() {
  const { t } = useTranslation()

  /** 翻譯後的商圈樹形數據 */
  const regionTreeData = useMemo(() => REGION_TREE_DATA.map(area => ({
    key: String(area.value),
    title: t(area.titleKey),
    value: area.value as string | number,
    children: (area.children ?? []).map(c => ({ key: String(c.value), title: t(c.titleKey), value: c.value as string | number })),
  })), [t])

  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const urlAlgorithmType = searchParams.get('type') ? Number(searchParams.get('type')) as AlgorithmType : null
  const urlModule = searchParams.get('module') || 'delivery' // 'delivery' = 外賣到家, 'groupBuy' = 團購到店
  const urlId = searchParams.get('id') || ''
  const modeParam = searchParams.get('mode') || ''
  const isDetailMode = modeParam === 'detail' // 只读详情模式
  const isEditMode = !!urlId && !isDetailMode // 有 id 且非详情模式则为编辑模式
  const [form] = Form.useForm()
  const [loading, setLoading] = useState(false)
  const [waterfallDetailData, setWaterfallDetailData] = useState<{ updatedBy?: string; updatedAt?: string } | null>(null) // 详情模式操作记录数据

  const tAppOptions = useMemo(() => APP_OPTIONS.map(o => ({ label: t(o.labelKey), value: o.value })), [t])

  // 基础信息
  const [selectedApp, setSelectedApp] = useState<AppType | undefined>(undefined)
  const initialGroupBuyStar = urlModule === 'groupBuy' && urlAlgorithmType === AlgorithmType.INVINCIBLE_STAR
  const [selectedChannel, setSelectedChannel] = useState<RecommendChannel | undefined>(initialGroupBuyStar ? RecommendChannel.GROUP_BUY : undefined)
  const [selectedAlgorithmType, setSelectedAlgorithmType] = useState<AlgorithmType | undefined>(urlAlgorithmType ?? undefined)
  // 新增由列表对象 Tab 带入；编辑和详情仍由服务器的推广对象快照回填。
  const [starTarget, setStarTarget] = useState<number>(initialGroupBuyStar && searchParams.get('target') === 'product' ? StarTarget.PRODUCT : StarTarget.STORE)

  // 取消扣费规则配置
  const [cancelFeeRules, setCancelFeeRules] = useState<{ id: number; maxDays: number; feePercent: number }[]>([
    { id: 1, maxDays: 1, feePercent: 100 },
    { id: 2, maxDays: 3, feePercent: 80 },
  ])

  // 退款开关
  const [refundEnabled, setRefundEnabled] = useState(false)
  // 新规则仅保留为界面草稿；按广告类型隔离，不改变当前保存请求与历史订单规则。
  const [refundPolicyDrafts, setRefundPolicyDrafts] = useState<Record<'star' | 'revive', RefundPolicyDraft>>(() => ({
    star: createDefaultRefundPolicy('star'),
    revive: createDefaultRefundPolicy('revive'),
  }))
  
  // 广告位选择（已移除展示位置）
  const [selectedAlgorithmInfo, setSelectedAlgorithmInfo] = useState<{ id: number; name: string } | null>(null)

  // 可选算法列表（从后端算法库动态加载）
  const [algorithmSelectOptions, setAlgorithmSelectOptions] = useState<{ id: number; name: string; code?: string; app: AppType; algoType?: number }[]>([])
  
  // 区域计价配置
  const [selectedRegions, setSelectedRegions] = useState<Region[]>([])
  const [regionPricingConfigs, setRegionPricingConfigs] = useState<RegionPricingConfig[]>([])
  const [_newRegionSelect, _setNewRegionSelect] = useState<Region | undefined>(undefined) // 新增区域选择器
  
  // 商圈选择弹窗
  const [regionSelectModalVisible, setRegionSelectModalVisible] = useState(false)
  const [selectedRegionNode, setSelectedRegionNode] = useState<{ key: string; value: string | number; title: string; level: number } | null>(null)
  const [replacingRegion, setReplacingRegion] = useState<Region | null>(null) // 正在更换的商圈
  

  const [status, setStatus] = useState<ServiceStatus>(ServiceStatus.ENABLED)
  
  // 推广图片
  const [coverFileList, setCoverFileList] = useState<UploadFile[]>([])
  const [detailFileList, setDetailFileList] = useState<UploadFile[]>([])
  const [promoFileList, setPromoFileList] = useState<UploadFile[]>([])
  
  // 算法规则弹窗
  const [algorithmRuleModalVisible, setAlgorithmRuleModalVisible] = useState(false)
  
  // 时段个数折扣 - 梯度配置
  const [gradients, setGradients] = useState<TimeSlotGradient[]>([])
  const [gradientEnabled, setGradientEnabled] = useState(false) // 梯度配置开关
  
  // 销售策略（仅无敌星星）
  const [presaleDays, setPresaleDays] = useState<number>(7) // 预售天数
  const [merchantLimit, setMerchantLimit] = useState(false) // 商家限制
  const [selectedMerchants, setSelectedMerchants] = useState<Merchant[]>([]) // 选择的商家
  // 商品推广的屏蔽主体是集团：订单归属「集团+商品」且不选门店，按门店屏蔽永远命中不了服务端校验
  const [blockedGroups, setBlockedGroups] = useState<{ groupId: string; groupName: string }[]>([])
  const [onlySellTimeSlots, setOnlySellTimeSlots] = useState<string[]>(['fullDay']) // 只销售时段
  // 第一阶段仅新增配置交互，默认不限制；不写入旧保存请求或改变真实购前过滤。
  const [restrictCrossAreaPurchase, setRestrictCrossAreaPurchase] = useState(false)
  
  // 商家选择弹窗
  const [merchantModalVisible, setMerchantModalVisible] = useState(false)
  // 集团选择弹窗：与商家选择同一套交互（搜索 + 表格多选 + 已选提示 + 确认选择）
  const [groupModalVisible, setGroupModalVisible] = useState(false)
  const [tempSelectedGroups, setTempSelectedGroups] = useState<{ groupId: string; groupName: string }[]>([])
  const [groupSearchForm] = Form.useForm()
  const [groupSearchValues, setGroupSearchValues] = useState<Record<string, string>>({})
  const [merchantSearchForm] = Form.useForm()
  const [tempSelectedMerchants, setTempSelectedMerchants] = useState<Merchant[]>([]) // 弹窗临时选择
  const [merchantSearchValues, setMerchantSearchValues] = useState<Record<string, string>>({}) // 已应用的搜索条件
  // 屏蔽商家可选列表：使用数据库真实门店数据（非演示数据）
  const [dbMerchants, setDbMerchants] = useState<Merchant[]>([])
  useEffect(() => {
    fetchStores({ page: 1, size: 500 }).then(res => {
      setDbMerchants(res.records.map(s => ({
        id: s.storeCode,
        groupId: s.groupCode,
        groupName: s.groupName,
        storeId: s.storeCode,
        storeName: s.storeName,
      })))
    }).catch(() => { /* 静默请求：错误不阻断页面 */ })
  }, [])
  
  // 盘活复苏 - 按天定价配置
  const [_dailyPrice, _setDailyPrice] = useState<number | undefined>(undefined)
  
  // 显示广告位的条件（已移除廣告位選擇）
  
  // 廣告類型爲其它條件時顯示暫未開通提示
  const showNotAvailable = false
  
  // 是否为盤活復蘇算法类型
  const isReviveAlgorithm = selectedAlgorithmType === AlgorithmType.HOT_REVIVE_AD
  // 无敌星星支持统一/分时段库存；盘活复苏继续保持按天库存
  const supportsSlotInventory = selectedAlgorithmType === AlgorithmType.INVINCIBLE_STAR

  /** 兼容没有 module 的旧详情链接，加载后以定价实际频道恢复团购展示。 */
  const isGroupBuyStarPricing = selectedAlgorithmType === AlgorithmType.INVINCIBLE_STAR &&
    (urlModule === 'groupBuy' || selectedChannel === RecommendChannel.GROUP_BUY)
  /** 商品维度：与门店一致支持分时段售卖（商圈×日期×餐段），不选门店；屏蔽主体按集团 */
  const isProductStarPricing = isGroupBuyStarPricing && starTarget === StarTarget.PRODUCT

  // 根据模块过滤业务频道选项（团购星星以频道回填识别，兼容无 module 的旧详情链接）
  const channelOptions = isGroupBuyStarPricing
    ? [{ label: t('recommend.channelGroupBuyName'), value: RecommendChannel.GROUP_BUY }]
    : [
        { label: t('recommend.channelDeliveryName'), value: RecommendChannel.DELIVERY },
        { label: t('recommend.channelSupermarketName'), value: RecommendChannel.SUPERMARKET },
      ]

  // 無敵星星/盤活復甦不展示「推廣圖片」卡片：定價表單不再放圖片，素材統一在卡片「廣告設置」維護
  const isSingleImageType =
    selectedAlgorithmType === AlgorithmType.INVINCIBLE_STAR ||
    selectedAlgorithmType === AlgorithmType.HOT_REVIVE_AD

  // 从 URL 参数初始化表单
  useEffect(() => {
    if (urlAlgorithmType) {
      form.setFieldsValue({ algorithmType: urlAlgorithmType })
    }
  }, [urlAlgorithmType, form])

  /** 加载启用中的算法库，按当前广告类型过滤 */
  useEffect(() => {
    const fetchParams: Record<string, unknown> = { page: 1, size: 200, status: ServiceStatus.ENABLED }
    // 按当前广告类型过滤，确保只能选择对应类型的算法
    if (urlAlgorithmType) {
      fetchParams.algoType = urlAlgorithmType
    }
    if (isGroupBuyStarPricing) {
      // 团购星星定价的算法候选与算法库子 Tab 同源：门店只列门店算法、商品只列商品算法。
      // 商品记录必须显式声明对象（不传 targetType 的旧口径后端默认不返回商品）。
      fetchParams.businessType = AdBusinessType.GROUP_BUY
      fetchParams.targetType = starTarget
    } else if (urlAlgorithmType === AlgorithmType.INVINCIBLE_STAR || urlAlgorithmType === AlgorithmType.HOT_REVIVE_AD) {
      // 外卖到家侧同样按业务范围取数，避免团购到店专用算法混进外卖定价候选
      // （后端对无协议的存量记录按「频道≠团购到店或频道为空」兼容，不会因此变空）。
      fetchParams.businessType = AdBusinessType.DELIVERY
    }
    fetchAdAlgorithms(fetchParams as Parameters<typeof fetchAdAlgorithms>[0])
      .then(res => {
        // 过滤系统预置算法（SQL seed）及金字招牌（只需标签，不需坑位配置；algoCode 前缀 SFJZ 兜底过滤）
        const opts = (res.records ?? []).filter(a => a.updatedBy !== '系統' && !a.algoCode?.startsWith('SFJZ')).map(a => ({
          id: a.id ?? 0,
          name: a.algoName,
          code: a.algoCode,
          algoType: a.algoType,
          app: (brandToAppType(a.brand) ?? AppType.SHANFENG) as AppType,
        }))
        // 编辑/详情的已绑算法可能已停用或不在当前对象池，补进候选避免下拉只显示 ID。
        setAlgorithmSelectOptions(opts)
      })
      .catch(() => { /* 静默请求：错误不阻断页面 */ })
  }, [urlAlgorithmType, isGroupBuyStarPricing, starTarget])

  /** 下拉展示用的候选：在当前对象池基础上补齐已绑算法（只读回填需要显示名称） */
  const starAlgorithmOptions = useMemo(() => {
    const bound = selectedAlgorithmInfo
    if (!bound || algorithmSelectOptions.some(o => o.id === bound.id)) return algorithmSelectOptions
    return [...algorithmSelectOptions, { id: bound.id, name: bound.name, app: selectedApp ?? AppType.SHANFENG }]
  }, [algorithmSelectOptions, selectedAlgorithmInfo, selectedApp])

  // 编辑/详情模式下加载数据
  useEffect(() => {
    if (!urlId) return
    const algoType = urlAlgorithmType ?? AlgorithmType.INVINCIBLE_STAR
    if (algoType === AlgorithmType.HOT_REVIVE_AD) {
      // 盤活復蘇：加载 revive 计价配置回填
      ;(async () => {
        try {
          const detail = await fetchAdRevivePricingDetail(Number(urlId))
          setWaterfallDetailData({ updatedBy: detail.updatedBy, updatedAt: detail.updatedAt })
          const app = (brandToAppType(detail.brand) ?? AppType.SHANFENG) as AppType
          form.setFieldsValue({
            algorithmId: detail.algoId,
            adName: detail.adName,
            exampleImg: detail.exampleImg,
            app,
            channel: detail.channel,
          })
          setSelectedApp(app)
          setSelectedChannel((detail.channel ?? RecommendChannel.DELIVERY) as RecommendChannel)
          setSelectedAlgorithmType(AlgorithmType.HOT_REVIVE_AD)
          setSelectedAlgorithmInfo({ id: detail.algoId, name: detail.algoName || '' })
          setPresaleDays(detail.presaleDays ?? 180)
          setRefundEnabled(detail.refundEnabled === 1)
          setRefundPolicyDrafts(prev => ({ ...prev, revive: { ...prev.revive,
            inProgressRefundEnabled: detail.refundScope == null ? true : detail.refundScope === 2,
            minRemainUnits: detail.minRemainUnits ?? prev.revive.minRemainUnits,
            inProgressFeePercent: detail.inProgressFeePercent ?? prev.revive.inProgressFeePercent } }))
          setStatus((detail.status ?? ServiceStatus.ENABLED) as ServiceStatus)
          // 多天梯度折扣（后端百分比记法 → 前端「折」记法: 90=9折）
          const tiers = parseJsonList(detail.discountTiers)
          setGradients(tiers.map(t => ({ count: Number(t.minDays) || undefined, discount: (Number(t.discount) || 0) / 10 })))
          setGradientEnabled(tiers.length > 0)
          // 屏蔽商家回填
          setMerchantLimit(detail.blockMerchant === 1)
          setSelectedMerchants(parseJsonList(detail.blockList).map(b => ({
            id: String(b.storeCode ?? ''),
            groupId: String(b.groupCode ?? ''),
            groupName: String(b.groupName ?? ''),
            storeId: String(b.storeCode ?? ''),
            storeName: String(b.storeName ?? ''),
          })).filter(m => m.storeId))
          // 取消扣费梯度
          const fees = parseJsonList(detail.cancelFeeTiers)
          if (fees.length > 0) {
            setCancelFeeRules(fees.map((f, i) => ({ id: i + 1, maxDays: Number(f.remainDays) || 0, feePercent: Number(f.ratio) || 0 })))
          }
          // 分商圈日单价（每日销售个数=库存回填）
          const configs: RegionPricingConfig[] = (detail.regionPrices ?? []).map(rp => {
            const price = Number(rp.dailyPrice) || 0
            return {
              region: rp.region as Region,
              regionLabel: (REGION_LABEL_KEY[rp.region as number] ? t(REGION_LABEL_KEY[rp.region as number]) : String(rp.region)),
              pricing: { fullDay: price, breakfast: price / 5, lunch: price / 5, afternoon: price / 5, dinner: price / 5, night: price / 5 },
              discountEnabled: false,
              discounts: {},
              limitedTimeDiscount: false,
              discountDateRange: undefined,
              dailySalesLimit: rp.dailySalesLimit ?? 2,
              inventoryMode: 'common',
              slotSalesLimits: createSlotSalesLimits(rp.dailySalesLimit ?? 2),
            }
          })
          // 盘活复苏日折扣回填（新需求 2026-12-26）：后端百分比 → 前端「折」记法；无记录时保持关闭
          const reviveSdByRegion = new Map<number, Record<string, unknown>>()
          parseJsonList(detail.slotDiscounts).forEach(sd => {
            const region = Number(sd.region)
            if (Number.isFinite(region)) reviveSdByRegion.set(region, sd)
          })
          const reviveToZhe = (v: unknown) => (v == null ? undefined : Math.round((Number(v) / 10) * 10) / 10)
          const reviveConfigs = configs.map(c => {
            const sd = reviveSdByRegion.get(Number(c.region))
            if (!sd) return c
            return {
              ...c,
              discountEnabled: true,
              discounts: { fullDay: reviveToZhe(sd.fullDay) },
              limitedTimeDiscount: Boolean(sd.limitedTime),
              discountDateRange: sd.startDate && sd.endDate
                ? [dayjs(String(sd.startDate)), dayjs(String(sd.endDate))] as [dayjs.Dayjs, dayjs.Dayjs]
                : undefined,
            }
          })
          setSelectedRegions(reviveConfigs.map(c => c.region))
          setRegionPricingConfigs(reviveConfigs)
        } catch { /* 静默请求 */ }
      })()
      return
    }
    const isStar = algoType === AlgorithmType.INVINCIBLE_STAR
    if (!isStar) return
    ;(async () => {
      try {
        const detail = await fetchAdPricingDetail(Number(urlId))
        setWaterfallDetailData({ updatedBy: detail.updatedBy, updatedAt: detail.updatedAt })
        const app = (brandToAppType(detail.brand) ?? AppType.SHANFENG) as AppType
        form.setFieldsValue({
          algorithmId: detail.algoId,
          adName: detail.adName,
          exampleImg: detail.exampleImg,
          app,
          channel: detail.channel,
        })
        setSelectedApp(app)
        setSelectedChannel((detail.channel ?? RecommendChannel.DELIVERY) as RecommendChannel)
        setSelectedAlgorithmType(AlgorithmType.INVINCIBLE_STAR)
        setSelectedAlgorithmInfo({ id: detail.algoId, name: detail.algoName || '' })
        // 推广对象快照驱动切换（后端 target_type；存量记录恒为门店），编辑/详情下切换器锁定
        setStarTarget(detail.targetType === StarTarget.PRODUCT ? StarTarget.PRODUCT : StarTarget.STORE)
        setPresaleDays(detail.presaleDays ?? 7)
        setRefundEnabled(detail.refundEnabled === 1)
        setRefundPolicyDrafts(prev => ({ ...prev, star: { ...prev.star,
          inProgressRefundEnabled: detail.refundScope == null ? true : detail.refundScope === 2,
          minRemainUnits: detail.minRemainUnits ?? prev.star.minRemainUnits,
          inProgressFeePercent: detail.inProgressFeePercent ?? prev.star.inProgressFeePercent } }))
        setRestrictCrossAreaPurchase(detail.areaRestrictionEnabled === 1)
        setStatus((detail.status ?? ServiceStatus.ENABLED) as ServiceStatus)
        // 多时段梯度折扣（后端百分比记法 → 前端「折」记法: 90=9折）
        const tiers = parseJsonList(detail.discountTiers)
        setGradients(tiers.map(t => ({ count: Number(t.minSlots) || undefined, discount: (Number(t.discount) || 0) / 10 })))
        setGradientEnabled(tiers.length > 0)
        // 屏蔽商家回填
        setMerchantLimit(detail.blockMerchant === 1)
        setSelectedMerchants(parseJsonList(detail.blockList).map(b => ({
          id: String(b.storeCode ?? ''),
          groupId: String(b.groupCode ?? ''),
          groupName: String(b.groupName ?? ''),
          storeId: String(b.storeCode ?? ''),
          storeName: String(b.storeName ?? ''),
        })).filter(m => m.storeId))
        // 商品维度名单按集团屏蔽。存量记录若曾配过门店名单，这里一律读回为空：
        // 门店名单里也带 groupCode，直接沿用会把「拦一家店」静默放大成「拦整个集团」，属未经确认的行为变更。
        setBlockedGroups(detail.targetType === StarTarget.PRODUCT
          ? parseJsonList(detail.blockList)
              .filter(b => !String(b.storeCode ?? ''))
              .map(b => ({ groupId: String(b.groupCode ?? ''), groupName: String(b.groupName ?? '') }))
              .filter(g => g.groupId)
          : [])
        // 可售时段回填（后端 supper → 前端 night；空或含 fullDay → 全部时段）
        const sellSlots = parseJsonList(detail.sellTimeSlots).map(s => String(s)).map(s => s === 'supper' ? 'night' : s)
        setOnlySellTimeSlots(sellSlots.length > 0 ? sellSlots : ['fullDay'])
        // 取消扣费梯度
        const fees = parseJsonList(detail.cancelFeeTiers)
        if (fees.length > 0) {
          setCancelFeeRules(fees.map((f, i) => ({ id: i + 1, maxDays: Number(f.remainDays) || 0, feePercent: Number(f.ratio) || 0 })))
        }
        // 分商圈日单价（按 5 餐段拆分展示；统一库存回填）
        const configs: RegionPricingConfig[] = (detail.regionPrices ?? []).map(rp => {
          const price = Number(rp.dailyPrice) || 0
          return {
            region: rp.region as Region,
            regionLabel: (REGION_LABEL_KEY[rp.region as number] ? t(REGION_LABEL_KEY[rp.region as number]) : String(rp.region)),
            pricing: { fullDay: price, breakfast: price / 5, lunch: price / 5, afternoon: price / 5, dinner: price / 5, night: price / 5 },
            discountEnabled: false,
            discounts: {},
            limitedTimeDiscount: false,
            discountDateRange: undefined,
            dailySalesLimit: rp.dailySalesLimit ?? 2,
            inventoryMode: 'common',
            slotSalesLimits: createSlotSalesLimits(rp.dailySalesLimit ?? 2),
          }
        })
        // 时段折扣配置回填（后端百分比 → 前端「折」记法）
        const sdByRegion = new Map<number, Record<string, unknown>>()
        parseJsonList(detail.slotDiscounts).forEach(sd => {
          const region = Number(sd.region)
          if (Number.isFinite(region)) sdByRegion.set(region, sd)
        })
        const toZhe = (v: unknown) => (v == null ? undefined : Math.round((Number(v) / 10) * 10) / 10)
        const finalConfigs = configs.map(c => {
          const sd = sdByRegion.get(Number(c.region))
          if (!sd) return c
          return {
            ...c,
            discountEnabled: true,
            discounts: {
              fullDay: toZhe(sd.fullDay),
              breakfast: toZhe(sd.breakfast),
              lunch: toZhe(sd.lunch),
              afternoon: toZhe(sd.afternoon),
              dinner: toZhe(sd.dinner),
              night: toZhe(sd.supper),
            },
            limitedTimeDiscount: Boolean(sd.limitedTime),
            discountDateRange: sd.startDate && sd.endDate
              ? [dayjs(String(sd.startDate)), dayjs(String(sd.endDate))] as [dayjs.Dayjs, dayjs.Dayjs]
              : undefined,
          }
        })
        setSelectedRegions(finalConfigs.map(c => c.region))
        setRegionPricingConfigs(finalConfigs)
      } catch { /* 静默请求 */ }
    })()
  }, [urlId, urlAlgorithmType, form])

  // 自定义美化 Switch
  const _CustomSwitch = ({
    checked,
    onChange,
    leftText,
    rightText,
    leftColor = '#ff4d4f',
    rightColor = '#1890ff',
  }: {
    checked?: boolean
    onChange?: (checked: boolean) => void
    leftText: string
    rightText: string
    leftColor?: string
    rightColor?: string
  }) => {
    const isChecked = checked ?? false
    return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
      <span
        style={{
          fontSize: 14,
          fontWeight: isChecked ? 400 : 600,
          color: isChecked ? 'var(--text-3)' : 'var(--info)',
          transition: 'all 0.3s ease',
          minWidth: 36,
          textAlign: 'right',
        }}
      >
        {leftText}
      </span>

      <div
        style={{
          position: 'relative',
          width: 72,
          height: 28,
          borderRadius: 999,
          background: isChecked ? rightColor : leftColor,
          cursor: 'pointer',
          userSelect: 'none',
          transition: 'background 0.3s ease',
          boxShadow: 'inset 0 2px 6px rgba(0,0,0,0.12)',
        }}
        onClick={() => onChange && onChange(!isChecked)}
      >
        <div
          style={{
            position: 'absolute',
            top: 3,
            left: 3,
            width: 22,
            height: 22,
            background: 'var(--surface-2)',
            borderRadius: '50%',
            boxShadow: '0 2px 6px rgba(0,0,0,0.18)',
            transform: isChecked ? 'translateX(44px)' : 'translateX(0)',
            transition: 'transform 0.35s cubic-bezier(0.34, 1.56, 0.64, 1)',
          }}
        />
      </div>

      <span
        style={{
          fontSize: 14,
          fontWeight: isChecked ? 600 : 400,
          color: isChecked ? 'var(--info)' : 'var(--text-3)',
          transition: 'all 0.3s ease',
          minWidth: 36,
          textAlign: 'left',
        }}
      >
        {rightText}
      </span>
    </div>
  )
}




  // 添加区域计价配置
  const handleAddRegionConfig = (region: Region, label: string) => {
    if (regionPricingConfigs.find(c => c.region === region)) {
      message.warning(t('recommend.districtAlreadyAdded'))
      return
    }
    
    const newConfig: RegionPricingConfig = {
      region,
      regionLabel: label,
      pricing: {},
      discountEnabled: false,
      discounts: {},
      limitedTimeDiscount: false,
      discountDateRange: undefined,
      dailySalesLimit: 2,
      inventoryMode: 'common',
      slotSalesLimits: createSlotSalesLimits(2),
    }
    setRegionPricingConfigs([...regionPricingConfigs, newConfig])
    setSelectedRegions([...selectedRegions, region])
  }

  // 删除区域计价配置
  const handleRemoveRegionConfig = (region: Region) => {
    if (regionPricingConfigs.length === 1) {
      Modal.confirm({
        className: 'custom-confirm-modal',
        icon: <div className="confirm-icon-wrapper"><span className="confirm-icon-text">!</span></div>,
        title: t('recommend.confirmDeleteTitle'),
        content: t('recommend.confirmDeleteLastDistrict'),
        okText: t('recommend.confirmDeleteBtn'),
        cancelText: t('common:cancel'),
        okButtonProps: { danger: true },
        onOk: () => {
          setRegionPricingConfigs([])
          setSelectedRegions([])
        },
      })
      return
    }
    setRegionPricingConfigs(regionPricingConfigs.filter(c => c.region !== region))
    setSelectedRegions(selectedRegions.filter(r => r !== region))
  }

  // 更换商圈
  const handleReplaceRegion = (oldRegion: Region) => {
    setSelectedRegionNode(null)
    // 记录当前正在更换的商圈
    setReplacingRegion(oldRegion)
    setRegionSelectModalVisible(true)
  }

  // 更新区域计价
  const handleUpdateRegionPricing = (region: Region, slotKey: string, value: number | null) => {
    setRegionPricingConfigs(configs => 
      configs.map(config => {
        if (config.region === region) {
          return {
            ...config,
            pricing: { ...config.pricing, [slotKey]: value ?? undefined }
          }
        }
        return config
      })
    )
  }

  // 更新区域折扣
  const handleUpdateRegionDiscount = (region: Region, slotKey: string, value: number | null) => {
    setRegionPricingConfigs(configs => 
      configs.map(config => {
        if (config.region === region) {
          return {
            ...config,
            discounts: { ...config.discounts, [slotKey]: value ?? undefined }
          }
        }
        return config
      })
    )
  }

  // 切换区域折扣开关
  const handleToggleRegionDiscount = (region: Region, enabled: boolean) => {
    setRegionPricingConfigs(configs => 
      configs.map(config => {
        if (config.region === region) {
          return { ...config, discountEnabled: enabled }
        }
        return config
      })
    )
  }

  // 切换限时折扣开关
  const handleToggleLimitedTimeDiscount = (region: Region, enabled: boolean) => {
    setRegionPricingConfigs(configs => 
      configs.map(config => {
        if (config.region === region) {
          return { 
            ...config, 
            limitedTimeDiscount: enabled,
            // 如果关闭限时折扣，清空日期范围
            discountDateRange: enabled ? config.discountDateRange : undefined
          }
        }
        return config
      })
    )
  }

  // 更新限时折扣日期范围
  const handleUpdateDiscountDateRange = (region: Region, dates: [dayjs.Dayjs, dayjs.Dayjs] | null) => {
    setRegionPricingConfigs(configs => 
      configs.map(config => {
        if (config.region === region) {
          return { ...config, discountDateRange: dates ?? undefined }
        }
        return config
      })
    )
  }

  // 更新统一库存
  const handleUpdateRegionDailySalesLimit = (region: Region, value: number | null) => {
    setRegionPricingConfigs(configs =>
      configs.map(config => {
        if (config.region === region) {
          const nextLimit = value ?? 2
          return {
            ...config,
            dailySalesLimit: nextLimit,
            ...(config.inventoryMode === 'common' ? { slotSalesLimits: createSlotSalesLimits(nextLimit) } : {}),
          }
        }
        return config
      })
    )
  }

  // 切换统一/分时段库存模式
  const handleUpdateRegionInventoryMode = (region: Region, mode: InventoryMode) => {
    setRegionPricingConfigs(configs =>
      configs.map(config => config.region === region ? { ...config, inventoryMode: mode } : config)
    )
  }

  // 更新分时段库存
  const handleUpdateRegionSlotSalesLimit = (region: Region, slotKey: string, value: number | null) => {
    setRegionPricingConfigs(configs =>
      configs.map(config => {
        if (config.region === region) {
          return {
            ...config,
            slotSalesLimits: { ...config.slotSalesLimits, [slotKey]: value ?? 2 },
          }
        }
        return config
      })
    )
  }

  // 添加梯度
  const handleAddGradient = () => {
    setGradients([...gradients, { count: undefined, discount: undefined }])
  }

  // 删除梯度
  const handleRemoveGradient = (index: number) => {
    setGradients(gradients.filter((_, i) => i !== index))
  }

  // 更新梯度
  const handleUpdateGradient = (index: number, field: 'count' | 'discount', value: number | null) => {
    setGradients(gradients.map((g, i) => {
      if (i === index) {
        return { ...g, [field]: value ?? 0 }
      }
      return g
    }))
  }

  // 返回、取消和保存成功共用上下文，商品定价不会退回门店或外卖列表。
  const handleBack = () => {
    const type = urlAlgorithmType ?? selectedAlgorithmType
    const params = new URLSearchParams({ module: isGroupBuyStarPricing ? 'groupBuy' : urlModule })
    if (type != null) params.set('type', String(type))
    if (isGroupBuyStarPricing) params.set('target', starTarget === StarTarget.PRODUCT ? 'product' : 'store')
    navigate(`/promotion-waterfall?${params.toString()}`)
  }

  // 提交表单（无敌星星写入后端计价配置，后端不可用时降级为本地提示）
  const handleSubmit = async () => {
    try {
      const values = await form.validateFields()
      setLoading(true)

      if (selectedAlgorithmType === AlgorithmType.INVINCIBLE_STAR) {
        const algoId = (selectedAlgorithmInfo?.id ?? values.algorithmId) as number | undefined
        if (!algoId) {
          message.error(t('recommend.selectAlgo'))
          return
        }
        const payload: AdPricingStarRequest = {
          algoId,
          adName: values.adName,
          exampleImg: values.exampleImg,
          brand: appTypeToBrand(selectedApp),
          channel: selectedChannel,
          presaleDays,
          refundEnabled: refundEnabled ? 1 : 2,
          refundScope: (refundPolicyDrafts.star.inProgressRefundEnabled ? 2 : 1) as 1 | 2,
          minRemainUnits: refundPolicyDrafts.star.minRemainUnits,
          inProgressFeePercent: refundPolicyDrafts.star.inProgressFeePercent,
          areaRestrictionEnabled: (restrictCrossAreaPurchase ? 1 : 2) as 1 | 2,
          // 「折」记法 → 后端百分比记法（6折 = 60，支持2位小数）；商品与门店同口径支持多时段梯度。
          // 团购到店无时段、梯度按购买天数计，但阈值键仍统一写 minSlots（其值承载天数），
          // 与本页第512行回填、后端 AdPricingStarServiceImpl 落库、AdSalesStarServiceImpl.matchDiscountTier、APP parseDiscountTiers 全链路同键，避免写读键名分叉。
          discountTiers: gradientEnabled
            ? gradients
              .filter(g => g.count && g.discount)
              .map(g => ({
                minSlots: g.count!,
                discount: Math.round(g.discount! * 100) / 10,
              }))
            : [],
          cancelFeeTiers: cancelFeeRules.map(r => ({ remainDays: r.maxDays, ratio: r.feePercent })),
          // 屏蔽主体（规则6）：门店维度按门店屏蔽，商品维度按集团屏蔽；开关+名单落库，销售端据此拦截
          blockMerchant: merchantLimit ? 1 : 2,
          blockList: !merchantLimit ? [] : isProductStarPricing
            ? blockedGroups.map(g => ({ groupCode: g.groupId, groupName: g.groupName }))
            : selectedMerchants.map(m => ({ storeCode: m.storeId, storeName: m.storeName, groupCode: m.groupId, groupName: m.groupName })),
          // 可售时段（规则7）：前端 night ↔ 后端 supper；商品与门店同口径读勾选配置；团购到店无时段，固定写 fullDay
          sellTimeSlots: isGroupBuyStarPricing ? ['fullDay'] : onlySellTimeSlots.map(s => s === 'night' ? 'supper' : s),
          // 时段折扣配置（分商圈落库，前端「折」记法 → 后端百分比记法: 8折=80）；
          // 团购星星只写 fullDay 字段（日折扣），外卖星星写 5 个餐段，商品与门店同口径提交
          slotDiscounts: regionPricingConfigs
            .filter(c => c.discountEnabled)
            .map(c => {
              const toPercent = (v: number | undefined) => (v != null ? Math.round(v * 10) : undefined)
              const base = {
                region: c.region,
                fullDay: toPercent(c.discounts.fullDay),
                limitedTime: c.limitedTimeDiscount || undefined,
                startDate: c.limitedTimeDiscount && c.discountDateRange?.[0] ? c.discountDateRange[0].format('YYYY-MM-DD') : undefined,
                endDate: c.limitedTimeDiscount && c.discountDateRange?.[1] ? c.discountDateRange[1].format('YYYY-MM-DD') : undefined,
              }
              if (isGroupBuyStarPricing) return base
              return {
                ...base,
                breakfast: toPercent(c.discounts.breakfast),
                lunch: toPercent(c.discounts.lunch),
                afternoon: toPercent(c.discounts.afternoon),
                dinner: toPercent(c.discounts.dinner),
                supper: toPercent(c.discounts.night),
              }
            }),
          status,
          regionPrices: regionPricingConfigs.map(c => {
            const slots = ['breakfast', 'lunch', 'afternoon', 'dinner', 'night']
            const sum = slots.reduce((acc, k) => acc + (c.pricing[k] ?? 0), 0)
            return { region: c.region, dailyPrice: c.pricing.fullDay ?? sum, dailySalesLimit: c.dailySalesLimit }
          }),
        }
        if (isEditMode) {
          await updateAdPricing(Number(urlId), payload)
          message.success(t('recommend.pricingUpdated'))
        } else {
          const created = await createAdPricing(payload)
          // 同算法同频道已有一条启用中的定价时，后端会把新增的存为停用（多版本规则），必须明确告知
          if (created?.status === 2) {
            message.warning(PENDING_PRICING_HINT)
          } else {
            message.success(t('recommend.pricingSaved'))
          }
        }
        handleBack()
        return
      }

      if (selectedAlgorithmType === AlgorithmType.HOT_REVIVE_AD) {
        const algoId = (selectedAlgorithmInfo?.id ?? values.algorithmId) as number | undefined
        if (!algoId) {
          message.error(t('recommend.selectAlgo'))
          return
        }
        const payload: AdPricingReviveRequest = {
          algoId,
          adName: values.adName,
          exampleImg: values.exampleImg,
          brand: appTypeToBrand(selectedApp),
          channel: selectedChannel,
          presaleDays,
          refundEnabled: refundEnabled ? 1 : 2,
          refundScope: (refundPolicyDrafts.revive.inProgressRefundEnabled ? 2 : 1) as 1 | 2,
          minRemainUnits: refundPolicyDrafts.revive.minRemainUnits,
          inProgressFeePercent: refundPolicyDrafts.revive.inProgressFeePercent,
          // 多天梯度折扣：「折」记法 → 后端百分比记法（95折 = 95，支持2位小数）
          discountTiers: gradientEnabled
            ? gradients.filter(g => g.count && g.discount).map(g => ({ minDays: g.count!, discount: Math.round(g.discount! * 100) / 10 }))
            : [],
          cancelFeeTiers: cancelFeeRules.map(r => ({ remainDays: r.maxDays, ratio: r.feePercent })),
          // 屏蔽商家：开关+名单落库，销售端据此拦截
          blockMerchant: merchantLimit ? 1 : 2,
          blockList: merchantLimit
            ? selectedMerchants.map(m => ({ storeCode: m.storeId, storeName: m.storeName, groupCode: m.groupId, groupName: m.groupName }))
            : [],
          status,
          regionPrices: regionPricingConfigs.map(c => {
            const slots = ['breakfast', 'lunch', 'afternoon', 'dinner', 'night']
            const sum = slots.reduce((acc, k) => acc + (c.pricing[k] ?? 0), 0)
            return { region: c.region, dailyPrice: c.pricing.fullDay ?? sum, dailySalesLimit: c.dailySalesLimit }
          }),
          // 分商圈日折扣（新需求 2026-12-26）：盘活复苏仅写 fullDay/limitedTime/startDate/endDate，餐段字段不写
          slotDiscounts: regionPricingConfigs
            .filter(c => c.discountEnabled)
            .map(c => {
              const toPercent = (v: number | undefined) => (v != null ? Math.round(v * 10) : undefined)
              return {
                region: c.region,
                fullDay: toPercent(c.discounts.fullDay),
                limitedTime: c.limitedTimeDiscount || undefined,
                startDate: c.limitedTimeDiscount && c.discountDateRange?.[0] ? c.discountDateRange[0].format('YYYY-MM-DD') : undefined,
                endDate: c.limitedTimeDiscount && c.discountDateRange?.[1] ? c.discountDateRange[1].format('YYYY-MM-DD') : undefined,
              }
            }),
        }
        if (isEditMode) {
          await updateAdRevivePricing(Number(urlId), payload)
          message.success(t('recommend.pricingUpdated'))
        } else {
          const created = await createAdRevivePricing(payload)
          if (created?.status === 2) {
            message.warning(PENDING_PRICING_HINT)
          } else {
            message.success(t('recommend.pricingSaved'))
          }
        }
        navigate(`/promotion-waterfall?type=${AlgorithmType.HOT_REVIVE_AD}`)
        return
      }

      const _submitData = {
        app: selectedApp,
        channel: selectedChannel,
        algorithmType: selectedAlgorithmType,
        slotPosition: undefined,
        algorithmId: selectedAlgorithmInfo?.id,
        algorithmName: selectedAlgorithmInfo?.name,
        regions: regionPricingConfigs.map(c => ({
          region: c.region,
          pricing: c.pricing,
          discountEnabled: c.discountEnabled,
          discounts: c.discountEnabled ? c.discounts : undefined,
          dailySalesLimit: c.dailySalesLimit,
        })),
        gradients,
        status,
      }

      message.success(t('recommend.addSuccessMsg'))
      navigate(`/promotion-waterfall?type=${selectedAlgorithmType}`)
    } catch (error) {
      // 表单校验失败不提示（antd 已标红），接口业务错误提示后端返回信息
      if (error instanceof Error) {
        message.error(error.message || t('recommend.saveFailed'))
      }
    } finally {
      setLoading(false)
    }
  }

  // 商家搜索过滤（支持集团ID/名称合并搜索、门店ID/名称合并搜索）
  const filteredMerchants = useMemo(() => {
    return dbMerchants.filter(m => {
      if (merchantSearchValues.groupKeyword) {
        const kw = merchantSearchValues.groupKeyword.toLowerCase()
        if (!m.groupId.toLowerCase().includes(kw) && !m.groupName.toLowerCase().includes(kw)) return false
      }
      if (merchantSearchValues.storeKeyword) {
        const kw = merchantSearchValues.storeKeyword.toLowerCase()
        if (!m.storeId.toLowerCase().includes(kw) && !m.storeName.toLowerCase().includes(kw)) return false
      }
      return true
    })
  }, [merchantSearchValues, dbMerchants])

  // 集团下拉选项（去重）
  const groupOptions = useMemo(() => {
    const map = new Map<string, { label: string; value: string }>()
    dbMerchants.forEach(m => {
      if (!map.has(m.groupId)) {
        map.set(m.groupId, { label: `${m.groupId} - ${m.groupName}`, value: m.groupId })
      }
    })
    return Array.from(map.values())
  }, [dbMerchants])

  /**
   * 屏蔽集团候选：取集团主档（/merchant-groups/all）。
   * 不能只用「前 500 家门店去重出的集团」——门店超过取数上限会漏集团，
   * 而且集团可能还没有任何门店记录，那样就永远屏蔽不到它。门店目录仅作降级兜底。
   */
  const [merchantGroups, setMerchantGroups] = useState<MerchantGroupItem[]>([])
  useEffect(() => {
    if (!isGroupBuyStarPricing) return
    let active = true
    fetchAllMerchantGroups()
      .then(rows => { if (active) setMerchantGroups(rows) })
      .catch(() => { /* 静默请求：失败降级到门店目录去重的集团，不阻断表单 */ })
    return () => { active = false }
  }, [isGroupBuyStarPricing])

  /** 集团主档下拉项；主档不可用时退回门店目录去重结果 */
  const blockedGroupOptions = useMemo(() => {
    if (merchantGroups.length > 0) return merchantGroups.map(g => ({ label: `${g.groupCode} - ${g.groupName}`, value: g.groupCode }))
    return groupOptions
  }, [merchantGroups, groupOptions])

  /** 弹窗列表：按集团ID/名称模糊过滤，口径与商家弹窗一致 */
  const filteredGroups = useMemo(() => {
    const kw = (groupSearchValues.groupKeyword ?? '').toLowerCase()
    if (!kw) return merchantGroups
    return merchantGroups.filter(g => g.groupCode.toLowerCase().includes(kw) || g.groupName.toLowerCase().includes(kw))
  }, [merchantGroups, groupSearchValues])

  const handleOpenGroupModal = () => {
    setTempSelectedGroups([...blockedGroups])
    groupSearchForm.resetFields()
    setGroupSearchValues({})
    setGroupModalVisible(true)
  }

  const handleConfirmGroups = () => {
    setBlockedGroups(tempSelectedGroups)
    setGroupModalVisible(false)
    message.success(t('recommend.groupsSelectedCount', { count: tempSelectedGroups.length }))
  }

  const handleGroupSearch = () => setGroupSearchValues(groupSearchForm.getFieldsValue() || {})

  const handleGroupSearchReset = () => {
    groupSearchForm.resetFields()
    setGroupSearchValues({})
  }

  const handleRemoveGroup = (groupId: string) => {
    setBlockedGroups(prev => prev.filter(g => g.groupId !== groupId))
    setTempSelectedGroups(prev => prev.filter(g => g.groupId !== groupId))
  }

  // 门店下拉选项（去重）
  const storeOptions = useMemo(() => {
    const map = new Map<string, { label: string; value: string }>()
    dbMerchants.forEach(m => {
      if (!map.has(m.storeId)) {
        map.set(m.storeId, { label: `${m.storeId} - ${m.storeName}`, value: m.storeId })
      }
    })
    return Array.from(map.values())
  }, [dbMerchants])

  // 商家搜索
  const handleMerchantSearch = () => {
    const values = merchantSearchForm.getFieldsValue() || {}
    setMerchantSearchValues(values)
  }

  // 商家搜索重置
  const handleMerchantSearchReset = () => {
    merchantSearchForm.resetFields()
    setMerchantSearchValues({})
  }

  // 打开商家选择弹窗
  const handleOpenMerchantModal = () => {
    setTempSelectedMerchants([...selectedMerchants])
    merchantSearchForm.resetFields()
    setMerchantModalVisible(true)
  }

  // 确认选择商家
  const handleConfirmMerchants = () => {
    setSelectedMerchants(tempSelectedMerchants)
    setMerchantModalVisible(false)
    message.success(t('recommend.merchantsSelectedCount', { count: tempSelectedMerchants.length }))
  }

  // 删除已选商家
  const handleRemoveMerchant = (merchantId: string) => {
    setSelectedMerchants(selectedMerchants.filter(m => m.id !== merchantId))
  }

  return (
    <div className="content-area">
      {/* 顶部标题栏：详情模式走全局详情规范（紫条+橙返回+权限门控紫编辑），新增/编辑模式保留橙色头部 */}
      {isDetailMode ? (
        <DetailPageHeader
          title={t('recommend.pricingDetailTitle')}
          tags={urlAlgorithmType != null && (
            <span style={{ fontSize: 14, color: 'var(--text-2)' }}>
              {TYPE_ICON[urlAlgorithmType]} {(ALGORITHM_TYPE_OPTIONS.find(o => o.value === urlAlgorithmType)?.labelKey ? t(ALGORITHM_TYPE_OPTIONS.find(o => o.value === urlAlgorithmType)!.labelKey) : '')}
              {isGroupBuyStarPricing && <> · {isProductStarPricing ? '商品定價' : '門店定價'}</>}
            </span>
          )}
          onBack={handleBack}
          onEdit={() => {
            const p = new URLSearchParams(searchParams)
            p.delete('mode')
            if (isGroupBuyStarPricing) {
              p.set('module', 'groupBuy')
              p.set('type', String(AlgorithmType.INVINCIBLE_STAR))
              p.set('target', starTarget === StarTarget.PRODUCT ? 'product' : 'store')
            }
            navigate(`/promotion-waterfall-add?${p.toString()}`)
          }}
          menuKey="promotion-waterfall"
        />
      ) : (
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
            <Button type="primary" icon={<ArrowLeftOutlined />} onClick={handleBack}
              style={{
                backgroundColor: 'var(--brand)', borderColor: 'var(--brand)',
                borderRadius: 8, height: 36, padding: '0 16px',
                display: 'flex', alignItems: 'center', gap: 6,
                boxShadow: '0 2px 6px rgba(232,114,12,0.25)',
                transition: 'all 0.25s cubic-bezier(0.4, 0, 0.2, 1)',
              }}
            >{t('common:back')}</Button>
            <div style={{ width: 1, height: 20, background: '#E8E8E8' }} />
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: 'var(--info)' }}>
                {isEditMode ? t('recommend.editPricingTitle') : t('recommend.addPricingTitle')}
              </h2>
              {urlAlgorithmType != null && (
                <span style={{ fontSize: 14, color: 'var(--text-2)' }}>
                  {TYPE_ICON[urlAlgorithmType]} {(ALGORITHM_TYPE_OPTIONS.find(o => o.value === urlAlgorithmType)?.labelKey ? t(ALGORITHM_TYPE_OPTIONS.find(o => o.value === urlAlgorithmType)!.labelKey) : '')}
                  {isGroupBuyStarPricing && <> · {isProductStarPricing ? '商品定價' : '門店定價'}</>}
                </span>
              )}
            </div>
          </div>
        </div>
      </div>
      )}

      {/* 表单内容区域 */}
      <div style={{ padding: 0 }}>
        <Form form={form} layout="vertical" disabled={isDetailMode}
          initialValues={{ channel: initialGroupBuyStar ? RecommendChannel.GROUP_BUY : undefined }}>
          {/* 基础信息 */}
          <div style={{ border: '1px solid var(--border-3)', borderRadius: 8, background: 'var(--surface-2)', padding: '20px 24px', marginBottom: 16, boxShadow: '0 2px 8px rgba(0,0,0,0.04)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 20 }}>
              <div style={{ width: 28, height: 28, borderRadius: 6, background: 'var(--info-soft)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <ShopOutlined style={{ fontSize: 14, color: 'var(--info)' }} />
              </div>
              <span style={{ fontSize: 15, fontWeight: 600, color: 'var(--text-1)' }}>{t('recommend.basicInfo')}</span>
              <div style={{ flex: 1, height: 1, background: '#f0f0f0', marginLeft: 8 }} />
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 16 }}>
              <Form.Item 
                label={t('common:brand')} 
                name="app" 
                rules={[{ required: true, message: t('common:selectBrand') }]}
              >
                <Select 
                  disabled={isEditMode || isDetailMode}
                  placeholder={t('common:selectBrand')} 
                  options={tAppOptions}
                  onChange={(value) => {
                    setSelectedApp(value)
                    // 切換品牌後清空已選算法，需重新選擇該品牌下的算法
                    form.setFieldsValue({ algorithmId: undefined })
                    setSelectedAlgorithmInfo(null)
                  }}
                />
              </Form.Item>

              <Form.Item 
                label={t('recommend.algoName')}
                name="algorithmId" 
                rules={[{ required: true, message: t('recommend.selectAlgo') }]}
              >
                <Select 
                  disabled={isEditMode || isDetailMode || !selectedApp}
                  placeholder={selectedApp ? t('recommend.selectAlgo') : t('recommend.selectBrandFirst')}
                  showSearch
                  optionFilterProp="label"
                  options={starAlgorithmOptions
                    .filter(alg => !selectedApp || alg.app === selectedApp)
                    .map(alg => ({
                      label: alg.code ? `${alg.name}(${alg.code})` : alg.name,
                      value: alg.id,
                    }))}
                  onChange={(value) => {
                    // 記錄選中算法信息
                    const selectedAlg = starAlgorithmOptions.find(alg => alg.id === value)
                    if (selectedAlg) {
                      setSelectedAlgorithmInfo({ id: selectedAlg.id, name: selectedAlg.name })
                    }
                  }}
                  notFoundContent={isGroupBuyStarPricing
                    ? t('recommend.starAlgoEmptyForTarget', { target: isProductStarPricing ? '商品算法' : '門店算法' })
                    : undefined}
                />
              </Form.Item>

              {/* 廣告名稱：同一算法可配多條定價，購買頁按這個選方案，運營自擬 */}
              <Form.Item
                label={t('recommend.adName')}
                name="adName"
                rules={[{ required: true, message: t('recommend.adNameRequired') }]}
              >
                <Input placeholder={t('recommend.adNamePlaceholder')} maxLength={128} disabled={isDetailMode} />
              </Form.Item>

              <Form.Item 
                label={t('common:channel')} 
                name="channel" 
                rules={[{ required: true, message: t('common:selectChannel') }]}
              >
                <Select 
                  disabled={isEditMode || isDetailMode}
                  placeholder={t('common:selectChannel')} 
                  options={channelOptions}
                  onChange={(value) => {
                    setSelectedChannel(value)
                    // 切换頻道时重置展示页面
                    form.setFieldsValue({ algorithmLandingPage: undefined })
                  }}
                />
              </Form.Item>
              <Form.Item
                label={t('recommend.adDisplay.exampleImgLabel')}
                name="exampleImg"
              >
                <PricingExampleImageUpload disabled={isDetailMode} />
              </Form.Item>
            </div>
          </div>

          {/* 推廣圖片（僅非單圖類型顯示；圖片素材已統一在卡片「廣告設置」維護） */}
          {!isSingleImageType && (
          <div style={{ border: '1px solid var(--border-3)', borderRadius: 8, background: 'var(--surface-2)', padding: '20px 24px', marginBottom: 16, boxShadow: '0 2px 8px rgba(0,0,0,0.04)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 20 }}>
              <div style={{ width: 28, height: 28, borderRadius: 6, background: 'var(--success-soft)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <PictureOutlined style={{ fontSize: 14, color: 'var(--success)' }} />
              </div>
              <span style={{ fontSize: 15, fontWeight: 600, color: 'var(--text-1)' }}>{t('recommend.promoImage')}</span>
              <div style={{ flex: 1, height: 1, background: '#f0f0f0', marginLeft: 8 }} />
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 24 }}>
              <Form.Item label={t('recommend.detailImage')}>
                <Upload
                  listType="picture-card"
                  fileList={coverFileList}
                  onChange={({ fileList }) => setCoverFileList(fileList)}
                  beforeUpload={() => false}
                >
                  {coverFileList.length < 1 && (
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
                      <PlusOutlined style={{ fontSize: 20 }} />
                      <span style={{ fontSize: 12, color: 'var(--text-3)' }}>{t('recommend.uploadDetailImage')}</span>
                    </div>
                  )}
                </Upload>
              </Form.Item>
              <Form.Item label={t('recommend.detailImage')}>
                <Upload
                  listType="picture-card"
                  fileList={detailFileList}
                  onChange={({ fileList }) => setDetailFileList(fileList)}
                  beforeUpload={() => false}
                >
                  {detailFileList.length < 1 && (
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
                      <PlusOutlined style={{ fontSize: 20 }} />
                      <span style={{ fontSize: 12, color: 'var(--text-3)' }}>{t('recommend.uploadDetailImage')}</span>
                    </div>
                  )}
                </Upload>
              </Form.Item>
              <Form.Item label={t('recommend.promoImageLabel')}>
                <Upload
                  listType="picture-card"
                  fileList={promoFileList}
                  onChange={({ fileList }) => setPromoFileList(fileList)}
                  beforeUpload={() => false}
                >
                  {promoFileList.length < 1 && (
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
                      <PlusOutlined style={{ fontSize: 20 }} />
                      <span style={{ fontSize: 12, color: 'var(--text-3)' }}>{t('recommend.uploadPromoImage')}</span>
                    </div>
                  )}
                </Upload>
              </Form.Item>
            </div>
          </div>
          )}

          {/* 销售策略（无敌星星 + 盘活复苏） */}
          {(
            <div style={{ border: '1px solid var(--border-3)', borderRadius: 8, background: 'var(--surface-2)', padding: '20px 24px', marginBottom: 16, boxShadow: '0 2px 8px rgba(0,0,0,0.04)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 20 }}>
                <div style={{ width: 28, height: 28, borderRadius: 6, background: 'var(--warning-soft)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <BarChartOutlined style={{ fontSize: 14, color: 'var(--warning)' }} />
                </div>
                <span style={{ fontSize: 15, fontWeight: 600, color: 'var(--text-1)' }}>{t('recommend.salesStrategy')}</span>
                <Tag color="orange" style={{ marginLeft: 4, fontSize: 11 }}>{t('recommend.strategyConfigTag')}</Tag>
                <div style={{ flex: 1, height: 1, background: '#f0f0f0', marginLeft: 8 }} />
              </div>
              {/* 预售天数 */}
              <div style={{ display: 'flex', gap: 16, marginBottom: 16 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                  <span style={{ fontSize: 13, color: 'var(--text-2)', minWidth: 80 }}>{t('recommend.preSaleDaysLabel')}</span>
                  <InputNumber
                    min={1}
                    max={90}
                    value={presaleDays}
                    onChange={(value) => setPresaleDays(value || 7)}
                    addonAfter={t('recommend.dayAddon')}
                    style={{ width: 160 }}
                  />
                  <span style={{ fontSize: 12, color: 'var(--text-3)', marginLeft: 8 }}>
                    {t('recommend.preSaleDaysTipDynamic', { days: presaleDays })}
                  </span>
                </div>
              </div>

              {/* 屏蔽主体：门店维度按门店屏蔽；商品维度订单归属「集团+商品」且不选门店，只有集团键能命中服务端校验 */}
              <div style={{ display: 'flex', gap: 16, marginBottom: 16, alignItems: 'center' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 200 }}>
                  <span style={{ fontSize: 13, color: 'var(--text-2)', minWidth: 80 }}>{t(isProductStarPricing ? 'recommend.blockGroupsLabel' : 'recommend.blockMerchantsLabel')}</span>
                  <Switch 
                    checked={merchantLimit}
                    onChange={(checked) => setMerchantLimit(checked)}
                    checkedChildren={t('recommend.blockOn')}
                    unCheckedChildren={t('recommend.blockOff')}
                  />
                </div>
                {merchantLimit && isProductStarPricing && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <Button
                      icon={<PlusOutlined />}
                      onClick={handleOpenGroupModal}
                      type={blockedGroups.length > 0 ? 'default' : 'default'}
                    >
                      {blockedGroups.length > 0 ? t('recommend.manageGroups') : t('recommend.selectGroup')}
                    </Button>
                    {blockedGroups.length > 0 && (
                      <Space size={4} wrap>
                        {blockedGroups.slice(0, 3).map(g => (
                          <Tag
                            key={g.groupId}
                            color="blue"
                            closable
                            onClose={(e) => { e.preventDefault(); handleRemoveGroup(g.groupId) }}
                            style={{ margin: 0 }}
                          >
                            {g.groupName}
                          </Tag>
                        ))}
                        {blockedGroups.length > 3 && (
                          <Tag color="blue" style={{ margin: 0, cursor: 'pointer' }} onClick={handleOpenGroupModal}>
                            +{blockedGroups.length - 3} {t('recommend.moreCount', { count: blockedGroups.length - 3 })}
                          </Tag>
                        )}
                      </Space>
                    )}
                  </div>
                )}
                {merchantLimit && !isProductStarPricing && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <Button 
                      icon={<PlusOutlined />} 
                      onClick={handleOpenMerchantModal}
                      type={selectedMerchants.length > 0 ? 'default' : 'default'}
                    >
                      {selectedMerchants.length > 0 ? t('recommend.manageMerchants') : t('recommend.selectMerchant')}
                    </Button>
                    {selectedMerchants.length > 0 && (
                      <Space size={4} wrap>
                        {selectedMerchants.slice(0, 3).map(m => (
                          <Tag 
                            key={m.id} 
                            color="blue" 
                            closable 
                            onClose={(e) => { e.preventDefault(); handleRemoveMerchant(m.id) }}
                            style={{ margin: 0 }}
                          >
                            {m.storeName}
                          </Tag>
                        ))}
                        {selectedMerchants.length > 3 && (
                          <Tag color="blue" style={{ margin: 0, cursor: 'pointer' }} onClick={handleOpenMerchantModal}>
                            +{selectedMerchants.length - 3} {t('recommend.moreCount', { count: selectedMerchants.length - 3 })}
                          </Tag>
                        )}
                      </Space>
                    )}
                  </div>
                )}
                <span style={{ fontSize: 12, color: 'var(--text-3)' }}>
                  {t(isProductStarPricing ? 'recommend.blockGroupsTip' : 'recommend.blockMerchantTip')}
                </span>
              </div>

              {/* 按门店所属大区限制，仅门店维度可配置；商品推广不绑定单一门店，团购到店商品不存在区域限制。 */}
              {supportsSlotInventory && !isProductStarPricing && (
                <div style={{ display: 'flex', gap: 16, marginBottom: 16, alignItems: 'center' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 200 }}>
                    <span style={{ fontSize: 13, color: 'var(--text-2)', minWidth: 80 }}>區域限制:</span>
                    <Switch
                      checked={restrictCrossAreaPurchase}
                      disabled={isDetailMode}
                      checkedChildren="開啟"
                      unCheckedChildren="關閉"
                      aria-label="區域限制"
                      onChange={setRestrictCrossAreaPurchase}
                    />
                  </div>
                  <span style={{ fontSize: 12, color: 'var(--text-3)' }}>
                    {'開啟後，澳門區域商家不可購買氹仔區域廣告，反之亦然；關閉後不限制。'}
                  </span>
                </div>
              )}

              {/* 可售时段（美食外卖无敌星星门店维度可配；团购到店无敌星星门店/商品均无时段规则，不展示） */}
              {!isReviveAlgorithm && !isGroupBuyStarPricing && (
              <div style={{ display: 'flex', gap: 16 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 200 }}>
                  <span style={{ fontSize: 13, color: 'var(--text-2)', minWidth: 80 }}>{t('recommend.sellableTimeSlots')}</span>
                  <Switch 
                    checked={!onlySellTimeSlots.includes('fullDay')}
                    onChange={(checked) => {
                      if (checked) {
                        // 指定：清空选择，让用户自己勾选
                        setOnlySellTimeSlots([])
                      } else {
                        // 全部
                        setOnlySellTimeSlots(['fullDay'])
                      }
                    }}
                    checkedChildren={t('recommend.designate')}
                    unCheckedChildren={t('recommend.allTimeSlots')}
                  />
                </div>
                {/* 指定时显示5个时段勾选 */}
                {!onlySellTimeSlots.includes('fullDay') && (
                  <div style={{ flex: 1, display: 'flex', alignItems: 'center', gap: 16, padding: 12, background: 'var(--success-soft)', borderRadius: 6, border: '1px solid var(--success-border)' }}>
                    {TIME_SLOTS.filter(s => s.key !== 'fullDay').map(slot => (
                      <Checkbox
                        key={slot.key}
                        checked={onlySellTimeSlots.includes(slot.key)}
                        onChange={(e) => {
                          let next: string[]
                          if (e.target.checked) {
                            next = [...onlySellTimeSlots, slot.key]
                          } else {
                            next = onlySellTimeSlots.filter(k => k !== slot.key)
                          }
                          // 勾选全部 5 个时段时自动切换为「全部」模式
                          const allSlotKeys = TIME_SLOTS.filter(s => s.key !== 'fullDay').map(s => s.key)
                          if (allSlotKeys.every(k => next.includes(k))) {
                            setOnlySellTimeSlots(['fullDay'])
                          } else {
                            setOnlySellTimeSlots(next)
                          }
                        }}
                      >
                        {t(slot.labelKey)}
                      </Checkbox>
                    ))}
                  </div>
                )}
              </div>
              )}
            </div>
          )}
          {showNotAvailable && (
            <div style={{ border: '1px solid var(--border-3)', borderRadius: 8, background: 'var(--surface-2)', padding: '20px 24px', marginBottom: 16, boxShadow: '0 2px 8px rgba(0,0,0,0.04)' }}>
              <div style={{ textAlign: 'center', padding: '32px 0', color: 'var(--text-3)' }}>
                <div style={{ fontSize: 32, marginBottom: 12 }}>🚧</div>
                <div style={{ fontSize: 15, fontWeight: 500, color: 'var(--text-2)', marginBottom: 6 }}>
                  {t('recommend.notAvailableTitle')}
                </div>
                <div style={{ fontSize: 13 }}>
                  {t('recommend.notAvailableHint')}
                </div>
              </div>
            </div>
          )}


          {/* 区域计价配置 - 无敌星星和盘活复苏都显示 */}
            <div style={{ border: '1px solid var(--border-3)', borderRadius: 8, background: 'var(--surface-2)', padding: '20px 24px', marginBottom: 16, boxShadow: '0 2px 8px rgba(0,0,0,0.04)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 20 }}>
                <div style={{ width: 28, height: 28, borderRadius: 6, background: 'var(--purple-soft)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <FundOutlined style={{ fontSize: 14, color: 'var(--purple)' }} />
                </div>
                <span style={{ fontSize: 15, fontWeight: 600, color: 'var(--text-1)' }}>{t('recommend.districtPricingConfig')}</span>
                <Tag color="purple" style={{ marginLeft: 4, fontSize: 11 }}>{t('recommend.zonePricingTag')}</Tag>
                <div style={{ flex: 1, height: 1, background: '#f0f0f0', marginLeft: 8 }} />
                <Button 
                  type="primary" 
                  size="small"
                  icon={<PlusOutlined />}
                  onClick={() => {
                    setSelectedRegionNode(null)
                    setRegionSelectModalVisible(true)
                  }}
                  style={{ borderRadius: 6 }}
                >
                  {t('recommend.selectDistrictBtn')}
                </Button>
              </div>
              {regionPricingConfigs.length === 0 ? (
                <div style={{ textAlign: 'center', padding: 40, color: 'var(--text-3)', fontSize: 13 }}>
                  {t('recommend.districtEmptyHint')}
                </div>
              ) : (
                <>
              {/* 每个区域的计价配置 */}
              {regionPricingConfigs.map((config, index) => (
                <div key={config.region} style={{ marginBottom: index < regionPricingConfigs.length - 1 ? 24 : 0, padding: 16, background: 'var(--surface-3)', borderRadius: 6 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                      <Tag color="cyan" style={{ fontSize: 14, padding: '4px 12px' }}>
                        {config.regionLabel}
                      </Tag>
                      {/* 团购到店无敌星星无餐段概念，不展示库存模式切换，只配每日可售个数 */}
                      {(!supportsSlotInventory || isGroupBuyStarPricing) && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <span style={{ fontSize: 13, color: 'var(--text-2)' }}>{t('recommend.dailySalesCount')}</span>
                          <InputNumber
                            min={1}
                            max={999}
                            value={config.dailySalesLimit}
                            onChange={(value) => handleUpdateRegionDailySalesLimit(config.region, value)}
                            addonAfter={t('recommend.dailySalesUnit')}
                            style={{ width: 140 }}
                          />
                          <span style={{ fontSize: 12, color: 'var(--text-3)' }}>
                            {isProductStarPricing
                              ? t('recommend.productDailySalesLimitHint', { count: config.dailySalesLimit })
                              : t('recommend.dailySalesHint', { count: config.dailySalesLimit })}
                          </span>
                        </div>
                      )}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <Button
                        type="text"
                        icon={<EditOutlined style={{ fontSize: 14, color: 'var(--info)' }} />}
                        onClick={() => handleReplaceRegion(config.region)}
                        style={{ fontSize: 12, color: 'var(--info)', padding: '2px 6px' }}
                      >
                        {t('recommend.replace')}
                      </Button>
                      <Button 
                        type="text" 
                        danger 
                        icon={<DeleteFilled style={{ fontSize: 14 }} />}
                        onClick={() => handleRemoveRegionConfig(config.region)}
                        style={{ fontSize: 12, padding: '2px 6px' }}
                      >
                        {t('common:delete')}
                      </Button>
                    </div>
                  </div>

                  {supportsSlotInventory && !isGroupBuyStarPricing && (
                    <div style={{ marginBottom: 12, padding: '10px 12px', background: 'var(--surface-2)', borderRadius: 6, border: '1px solid var(--border-3)' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 10 }}>
                        <span style={{ fontSize: 13, color: 'var(--text-2)' }}>庫存模式</span>
                        <Radio.Group
                          value={config.inventoryMode}
                          onChange={event => handleUpdateRegionInventoryMode(config.region, event.target.value as InventoryMode)}
                          disabled={isDetailMode}
                        >
                          <Radio.Button value="common">統一庫存</Radio.Button>
                          <Radio.Button value="slot">獨立庫存</Radio.Button>
                        </Radio.Group>
                        <span style={{ fontSize: 12, color: 'var(--text-3)' }}>
                          {config.inventoryMode === 'common' ? '五個餐段使用同一庫存' : '各餐段獨立計算庫存'}；購買全天將同時扣減五個餐段
                        </span>
                      </div>
                      {config.inventoryMode === 'common' ? (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <span style={{ fontSize: 13, color: 'var(--text-2)' }}>每時段可售</span>
                          <InputNumber
                            min={1}
                            max={999}
                            value={config.dailySalesLimit}
                            onChange={(value) => handleUpdateRegionDailySalesLimit(config.region, value)}
                            addonAfter={t('recommend.dailySalesUnit')}
                            style={{ width: 140 }}
                          />
                          <span style={{ fontSize: 12, color: 'var(--text-3)' }}>
                            {isProductStarPricing ? '按商品數計算' : '按商家數計算'}
                          </span>
                        </div>
                      ) : (
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, minmax(120px, 1fr))', gap: 12 }}>
                          {INVENTORY_TIME_SLOTS.map(slot => (
                            <Form.Item
                              key={slot.key}
                              label={t(slot.labelKey)}
                              style={{ marginBottom: 0 }}
                            >
                              <InputNumber
                                min={1}
                                max={999}
                                value={config.slotSalesLimits[slot.key]}
                                onChange={(value) => handleUpdateRegionSlotSalesLimit(config.region, slot.key, value)}
                                addonAfter={t('recommend.dailySalesUnit')}
                                style={{ width: '100%' }}
                              />
                            </Form.Item>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* 时段售价 / 按天售价；门店与商品星星统一按时段计价，盘活复苏与团购到店无敌星星保持按天计价（团购无时段） */}
                  {!isReviveAlgorithm && !isGroupBuyStarPricing && (
                    // 無敵星星（门店/商品）：按时段计价（指定时段模式下只展示已勾选的时段）
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12, marginBottom: 12 }}>
                      {TIME_SLOTS.filter(slot => {
                        // 全部时段模式：展示所有时段
                        if (onlySellTimeSlots.includes('fullDay')) return true
                        // 指定时段模式：只展示已勾选的时段
                        return onlySellTimeSlots.includes(slot.key)
                      }).map(slot => (
                        <Form.Item
                          key={slot.key}
                          label={`${t(slot.labelKey)}${t('recommend.slotPriceSuffix')}`}
                          style={{ marginBottom: 0 }}
                        >
                          <InputNumber
                            min={0}
                            precision={2}
                            placeholder={t('recommend.slotPricePh', { slot: t(slot.labelKey) })}
                            style={{ width: '100%' }}
                            addonAfter="MOP"
                            value={config.pricing[slot.key]}
                            onChange={(value) => handleUpdateRegionPricing(config.region, slot.key, value)}
                          />
                        </Form.Item>
                      ))}
                    </div>
                  )}

                  {/* 折扣開關 - 外賣無敵星星：時段折扣（5 個餐段）；團購無敵星星 / 盤活復甦：日折扣（整天） */}
                  {
                    // isDayDiscount 判定：团购星星与盘活复苏采用日粒度，外卖星星保留餐段粒度
                    (() => {
                      const isDayDiscount = isGroupBuyStarPricing || isReviveAlgorithm
                      return (
                    <>
                  {/* 每天售價 - 日模式：放在開關行上方，單獨一行 */}
                  {isDayDiscount && (
                    <Form.Item
                      label={t('recommend.dailyPriceLabel')}
                      style={{ maxWidth: 400, marginBottom: 16 }}
                    >
                      <InputNumber
                        min={0}
                        precision={2}
                        placeholder={t('recommend.dailyPricePh')}
                        style={{ width: '100%' }}
                        addonAfter={t('recommend.mopPerDay')}
                        value={config.pricing['fullDay']}
                        onChange={(value) => handleUpdateRegionPricing(config.region, 'fullDay', value)}
                      />
                    </Form.Item>
                  )}
                  <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', columnGap: 24, rowGap: 12, marginTop: isDayDiscount ? 0 : 20, marginBottom: config.discountEnabled ? 16 : 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span style={{ fontSize: 13, color: 'var(--text-2)' }}>{isDayDiscount ? '日折扣' : t('recommend.slotDiscountConfig')}</span>
                      <Switch
                        checked={config.discountEnabled}
                        onChange={(checked) => handleToggleRegionDiscount(config.region, checked)}
                        size="small"
                      />
                      <span style={{ fontSize: 12, color: 'var(--text-3)' }}>
                        {isDayDiscount ? '開啟後可為本商圈設定整天折扣，支持限定時段或長期生效' : t('recommend.slotDiscountHint')}
                      </span>
                    </div>
                    {/* 限时折扣开关 */}
                    {config.discountEnabled && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span style={{ fontSize: 13, color: 'var(--text-2)' }}>{t('recommend.limitedTimeDiscountLabel')}</span>
                        <Switch 
                          checked={config.limitedTimeDiscount} 
                          onChange={(checked) => handleToggleLimitedTimeDiscount(config.region, checked)}
                          size="small"
                        />
                        <span style={{ fontSize: 12, color: 'var(--text-3)' }}>
                          {config.limitedTimeDiscount ? t('recommend.executeInPeriod') : t('adSales.trafficDiscountUnlimited')}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* 折扣配置：日模式 → 折扣周期/日折扣 水平排列；时段模式 → 5 个餐段网格 */}
                  {isDayDiscount ? (
                    <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap', alignItems: 'flex-start' }}>
                      {/* 折扣周期（仅开启限时折扣时显示） */}
                      {config.discountEnabled && config.limitedTimeDiscount && (
                        <Form.Item
                          label={t('recommend.discountPeriod')}
                          style={{ flex: '1 1 240px', maxWidth: 400, minWidth: 240, marginBottom: 0 }}
                        >
                          <DatePicker.RangePicker
                            style={{ width: '100%' }}
                            placeholder={[t('common:startDate'), t('common:endDate')]}
                            value={config.discountDateRange}
                            onChange={(dates) => handleUpdateDiscountDateRange(config.region, dates as [dayjs.Dayjs, dayjs.Dayjs] | null)}
                          />
                        </Form.Item>
                      )}
                      {/* 日折扣（仅开启折扣时显示） */}
                      {config.discountEnabled && (
                        <Form.Item
                          label="日折扣"
                          style={{ flex: '1 1 240px', maxWidth: 400, minWidth: 240, marginBottom: 0 }}
                        >
                          {isDetailMode && (config.discounts.fullDay === null || config.discounts.fullDay === undefined) ? (
                            <div style={{ height: 32, display: 'flex', alignItems: 'center', padding: '0 11px', background: 'var(--surface-3)', border: '1px solid var(--border-3)', borderRadius: 6, color: 'var(--text-3)' }}>{t('recommend.noDiscount')}</div>
                          ) : (
                            <InputNumber
                              min={1}
                              max={100}
                              placeholder="例：輸入 8 即 8 折"
                              style={{ width: '100%' }}
                              addonAfter={t('recommend.zheUnit')}
                              value={config.discounts.fullDay}
                              onChange={(value) => handleUpdateRegionDiscount(config.region, 'fullDay', value)}
                            />
                          )}
                        </Form.Item>
                      )}
                    </div>
                  ) : (
                    <>

                      {/* 限時折扣日期週期 - 時段模式保持 3 列網格 */}
                      {config.discountEnabled && config.limitedTimeDiscount && (
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12, marginBottom: 16 }}>
                          <Form.Item
                            label={t('recommend.discountPeriod')}
                            style={{ marginBottom: 0 }}
                          >
                            <DatePicker.RangePicker
                              style={{ width: '100%' }}
                              placeholder={[t('common:startDate'), t('common:endDate')]}
                              value={config.discountDateRange}
                              onChange={(dates) => handleUpdateDiscountDateRange(config.region, dates as [dayjs.Dayjs, dayjs.Dayjs] | null)}
                            />
                          </Form.Item>
                        </div>
                      )}

                      {config.discountEnabled && (
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12 }}>
                      {TIME_SLOTS.filter(slot => {
                        // 全部时段模式：展示所有时段折扣
                        if (onlySellTimeSlots.includes('fullDay')) return true
                        // 指定时段模式：只展示已勾选的时段折扣
                        return onlySellTimeSlots.includes(slot.key)
                      }).map(slot => {
                        const discountValue = config.discounts[slot.key]
                        return (
                        <Form.Item
                          key={slot.key}
                          label={`${t(slot.labelKey)}${t('recommend.zheUnit')}`}
                          style={{ marginBottom: 0 }}
                        >
                          {isDetailMode && (discountValue === null || discountValue === undefined) ? (
                            <div style={{ height: 32, display: 'flex', alignItems: 'center', padding: '0 11px', background: 'var(--surface-3)', border: '1px solid var(--border-3)', borderRadius: 6, color: 'var(--text-3)' }}>{t('recommend.noDiscount')}</div>
                          ) : (
                            <InputNumber
                              min={1}
                              max={100}
                              placeholder={t('recommend.slotDiscountPh', { slot: t(slot.labelKey) })}
                              style={{ width: '100%' }}
                              addonAfter={t('recommend.zheUnit')}
                              value={discountValue}
                              onChange={(value) => handleUpdateRegionDiscount(config.region, slot.key, value)}
                            />
                          )}
                        </Form.Item>
                        )
                      })}
                    </div>
                      )}
                    </>
                  )}
                    </>
                      )
                    })()
                  }
                </div>
              ))}
              </>
              )}
            </div>

          {/* 盘活复苏 - 梯度折扣配置（选择商圈后才展示） */}
          {isReviveAlgorithm && regionPricingConfigs.length > 0 && (
            <div style={{ border: '1px solid var(--border-3)', borderRadius: 8, background: 'var(--surface-2)', padding: '20px 24px', marginBottom: 16, boxShadow: '0 2px 8px rgba(0,0,0,0.04)' }}>
              {/* 购买多天折扣配置（梯度） */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 16 }}>
                <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-1)' }}>{t('recommend.multiDayDiscount')}</span>
                <Switch 
                  checked={gradientEnabled}
                  onChange={(checked) => {
                    setGradientEnabled(checked)
                    if (checked && gradients.length === 0) {
                      setGradients([{ count: undefined, discount: undefined }])
                    }
                  }}
                  size="small"
                />
                <span style={{ fontSize: 12, color: 'var(--text-3)' }}>{t('recommend.matchDiscountTip')}</span>
              </div>
              {gradientEnabled && (
                gradients.length === 0 ? (
                  <div style={{ textAlign: 'center', padding: 24, color: 'var(--text-3)', fontSize: 13 }}>
                    {t('recommend.noGradientConfig')}
                  </div>
                ) : (
                  <Space direction="vertical" size={12} style={{ width: '100%' }}>
                  {gradients.map((gradient, index) => (
                    <div key={index} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: 12, background: 'var(--surface-3)', borderRadius: 6 }}>
                      <Tag color="blue">{t('recommend.gradientN', { index: index + 1 })}</Tag>
                      <span style={{ fontSize: 13, color: 'var(--text-2)' }}>{t('recommend.purchaseDaysGe')}</span>
                      <InputNumber
                        min={1}
                        max={9999}
                        placeholder={t('recommend.daysPlaceholder')}
                        style={{ width: 110 }}
                        value={gradient.count || undefined}
                        onChange={(value) => handleUpdateGradient(index, 'count', value)}
                      />
                      <span style={{ fontSize: 13, color: 'var(--text-2)' }}>{t('recommend.dayUnit')}{t('recommend.correspondingDiscount')}</span>
                      <InputNumber
                        min={0.01}
                        max={10}
                        precision={2}
                        placeholder={t('recommend.discountPlaceholder')}
                        style={{ width: 120 }}
                        addonAfter={t('recommend.zheUnit')}
                        value={gradient.discount || undefined}
                        onChange={(value) => handleUpdateGradient(index, 'discount', value)}
                      />
                      <Button 
                        type="text" 
                        danger 
                        icon={<DeleteFilled style={{ fontSize: 16 }} />}
                        onClick={() => handleRemoveGradient(index)}
                      />
                    </div>
                  ))}
                </Space>
                )
              )}
              {gradientEnabled && !isDetailMode && (
                <TierAddButton onClick={handleAddGradient}>
                  {t('recommend.addGradient')}
                </TierAddButton>
              )}
            </div>
          )}

          {/* 梯度折扣：外卖无敌星星按「时段个数」，团购到店无敌星星按「购买天数」（无餐段拆分） */}
          {!isReviveAlgorithm && selectedRegions.length > 0 && (
            <div style={{ border: '1px solid var(--border-3)', borderRadius: 8, background: 'var(--surface-2)', padding: '20px 24px', marginBottom: 16, boxShadow: '0 2px 8px rgba(0,0,0,0.04)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 20 }}>
                <div style={{ width: 28, height: 28, borderRadius: 6, background: '#e6fffb', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <BarChartOutlined style={{ fontSize: 14, color: '#13c2c2' }} />
                </div>
                <span style={{ fontSize: 15, fontWeight: 600, color: 'var(--text-1)' }}>
                  {isGroupBuyStarPricing
                    ? t('recommend.multiDayDiscount')
                    : t('recommend.slotCountDiscountTitle')}
                </span>
                <div style={{ flex: 1, height: 1, background: '#f0f0f0', marginLeft: 8 }} />
                <Switch 
                  checked={gradientEnabled}
                  onChange={(checked) => {
                    setGradientEnabled(checked)
                    if (checked && gradients.length === 0) {
                      setGradients([{ count: undefined, discount: undefined }])
                    }
                  }}
                  size="small"
                />
                <span style={{ fontSize: 12, color: 'var(--text-3)' }}>
                  {isGroupBuyStarPricing
                    ? t('recommend.matchDiscountTip')
                    : t('recommend.slotCountDiscountHint')}
                </span>
              </div>
              {gradientEnabled ? (
                gradients.length === 0 ? (
                  <div style={{ textAlign: 'center', padding: 24, color: 'var(--text-3)', fontSize: 13 }}>
                    {t('recommend.noGradientConfig')}
                  </div>
                ) : (
                  <Space direction="vertical" size={12} style={{ width: '100%' }}>
                  {gradients.map((gradient, index) => (
                    <div key={index} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: 12, background: 'var(--surface-3)', borderRadius: 6 }}>
                      <Tag color="blue">{t('recommend.gradientN', { index: index + 1 })}</Tag>
                      <span style={{ fontSize: 13, color: 'var(--text-2)' }}>
                        {isGroupBuyStarPricing ? t('recommend.purchaseDaysGe') : t('recommend.slotCountGe')}
                      </span>
                      <InputNumber
                        min={1}
                        max={9999}
                        placeholder={t('recommend.daysPlaceholder')}
                        style={{ width: 110 }}
                        value={gradient.count || undefined}
                        onChange={(value) => handleUpdateGradient(index, 'count', value)}
                      />
                      <span style={{ fontSize: 13, color: 'var(--text-2)' }}>
                        {isGroupBuyStarPricing ? t('recommend.dayUnit') : t('recommend.slotCountUnit')}{t('recommend.correspondingDiscount')}
                      </span>
                      <InputNumber
                        min={0.01}
                        max={10}
                        precision={2}
                        placeholder={t('recommend.discountPlaceholder')}
                        style={{ width: 120 }}
                        addonAfter={t('recommend.zheUnit')}
                        value={gradient.discount || undefined}
                        onChange={(value) => handleUpdateGradient(index, 'discount', value)}
                      />
                      <Button 
                        type="text" 
                        danger 
                        icon={<DeleteFilled style={{ fontSize: 16 }} />}
                        onClick={() => handleRemoveGradient(index)}
                      />
                    </div>
                  ))}
                </Space>
                )
              ) : null}
              {gradientEnabled && !isDetailMode && (
                <TierAddButton onClick={handleAddGradient}>
                  {t('recommend.addGradient')}
                </TierAddButton>
              )}
            </div>
          )}

          {/* 商圈选择弹窗 */}
          <Modal
            title={replacingRegion ? t('recommend.replaceDistrict') : t('recommend.selectDistrictTitle')}
            open={regionSelectModalVisible}
            onCancel={() => { setRegionSelectModalVisible(false); setReplacingRegion(null) }}
            onOk={() => {
              if (!selectedRegionNode) {
                message.warning(t('recommend.selectRegionWarning'))
                return
              }
              // 商圈节点 value 即 Region 枚举值（全局统一数据）；选区域（父节点）时取其首个子商圈
              let regionValue: Region
              if (typeof selectedRegionNode.value === 'number') {
                regionValue = selectedRegionNode.value as Region
              } else {
                const first = AREA_TO_REGIONS[selectedRegionNode.value]?.[0]
                if (!first) {
                  message.warning(t('recommend.regionUnrecognized'))
                  return
                }
                regionValue = first
              }
              
              // 更换商圈模式
              if (replacingRegion) {
                if (regionPricingConfigs.find(c => c.region === regionValue && c.region !== replacingRegion)) {
                  message.warning(t('recommend.districtAlreadyAdded'))
                  return
                }
                setRegionPricingConfigs(configs => configs.map(c => 
                  c.region === replacingRegion 
                    ? { ...c, region: regionValue, regionLabel: selectedRegionNode.title }
                    : c
                ))
                setSelectedRegions(regions => regions.map(r => r === replacingRegion ? regionValue : r))
                setReplacingRegion(null)
                setRegionSelectModalVisible(false)
                message.success(t('recommend.districtReplaced'))
                return
              }
              
              if (regionPricingConfigs.find(c => c.region === regionValue)) {
                message.warning(t('recommend.districtAlreadyAdded'))
                return
              }
              handleAddRegionConfig(regionValue, selectedRegionNode.title)
              setRegionSelectModalVisible(false)
            }}
            okText={t('common:confirm')}
            cancelText={t('common:cancel')}
            width={800}
          >
            <div style={{ display: 'flex', gap: 16, padding: '8px 0' }}>
              {/* 左侧树形结构 */}
              <div style={{ width: 240, flexShrink: 0 }}>
                <div style={{ marginBottom: 8, fontSize: 13, color: 'var(--text-3)' }}>
                  {t('recommend.selectRegionOrDistrict')}
                </div>
                <Tree
                  treeData={regionTreeData}
                  defaultExpandAll
                  showIcon={false}
                  switcherIcon={<DownOutlined />}
                  selectedKeys={selectedRegionNode ? [selectedRegionNode.key] : []}
                  onSelect={(keys, info) => {
                    setSelectedRegionNode({
                      key: keys[0] as string,
                      value: (info.node as { value?: string | number }).value ?? keys[0] as string,
                      title: info.node.title as string,
                      level: info.node.children ? 1 : 2,
                    })
                  }}
                  style={{ padding: 12, background: 'var(--surface-3)', borderRadius: 6, border: '1px solid var(--border-2)', minHeight: 520 }}
                />
                {selectedRegionNode && (
                  <div style={{ marginTop: 8, padding: '8px 12px', background: 'var(--success-soft)', border: '1px solid var(--success-border)', borderRadius: 6 }}>
                    <span style={{ fontSize: 12, color: 'var(--text-2)' }}>{t('recommend.selectedLabel')}</span>
                    <Tag color="green">{selectedRegionNode.title}</Tag>
                    <span style={{ fontSize: 12, color: 'var(--text-3)' }}>({selectedRegionNode.level === 1 ? t('recommend.regionLabel') : t('recommend.districtLabel')})</span>
                  </div>
                )}
              </div>
              {/* 右侧地图区域 */}
              <div style={{ flex: 1, borderRadius: 6, overflow: 'hidden', border: '1px solid var(--border-2)', minHeight: 520, height: 520 }}>
                <MapContainer
                  center={[22.1987, 113.5439]}
                  zoom={12}
                  style={{ height: '100%', width: '100%' }}
                  preferCanvas
                >
                  <TileLayer
                    attribution='&copy; <a href="https://www.amap.com/">高德地图</a>'
                    url="https://webrd0{s}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8&x={x}&y={y}&z={z}"
                    subdomains="1234"
                    updateWhenIdle={false}
                    keepBuffer={4}
                  />
                  <MapResizer active={regionSelectModalVisible} />
                </MapContainer>
              </div>
            </div>
          </Modal>


        </Form>
      </div>

      {/* 退款规则：推广前逐格扣费，推广中新参数为独立界面草稿。 */}
      <AdRefundConfigCard
        preset={isReviveAlgorithm ? 'revive' : 'star'}
        refundEnabled={refundEnabled}
        onRefundEnabledChange={setRefundEnabled}
        preStartRules={cancelFeeRules}
        onPreStartRulesChange={setCancelFeeRules}
        policy={refundPolicyDrafts[isReviveAlgorithm ? 'revive' : 'star']}
        onPolicyChange={next => setRefundPolicyDrafts(prev => ({
          ...prev, [isReviveAlgorithm ? 'revive' : 'star']: next,
        }))}
        hasDiscount={gradientEnabled || regionPricingConfigs.some(config => config.discountEnabled)}
        disabled={isDetailMode}
      />

      {/* 狀態設置 */}
      <div style={{ border: '1px solid var(--border-3)', borderRadius: 8, background: 'var(--surface-2)', padding: '20px 24px', marginBottom: 16, boxShadow: '0 2px 8px rgba(0,0,0,0.04)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 16 }}>
          <span style={{ fontSize: 15, fontWeight: 600, color: 'var(--text-1)' }}>{t('recommend.statusSetting')}</span>
          <div style={{ flex: 1, height: 1, background: '#f0f0f0', marginLeft: 8 }} />
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: 13, color: 'var(--text-2)' }}>{t('recommend.statusLabelColon')}</span>
          <Switch
            checked={status === ServiceStatus.ENABLED}
            disabled={isDetailMode}
            onChange={(checked) => setStatus(checked ? ServiceStatus.ENABLED : ServiceStatus.DISABLED)}
            checkedChildren={t('recommend.enableLabel')}
            unCheckedChildren={t('recommend.disableLabel')}
          />
          <span style={{ fontSize: 12, color: 'var(--text-3)' }}>{t('recommend.disablePricingHint')}</span>
        </div>
      </div>

      {/* 操作记录（仅详情模式） */}
      {isDetailMode && (
        <div style={{ border: '1px solid var(--border-3)', borderRadius: 8, background: 'var(--surface-2)', padding: '16px 20px', marginBottom: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
            <div style={{ width: 28, height: 28, borderRadius: 6, background: 'var(--surface-1)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <EditOutlined style={{ fontSize: 14, color: 'var(--text-2)' }} />
            </div>
            <span style={{ fontSize: 15, fontWeight: 600, color: 'var(--text-1)' }}>操作记录</span>
            <div style={{ flex: 1, height: 1, background: '#f0f0f0', marginLeft: 8 }} />
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', rowGap: 16, columnGap: 24 }}>
            <div style={{ display: 'flex', alignItems: 'baseline' }}>
              <span style={{ fontSize: 14, color: 'var(--text-3)', flexShrink: 0, minWidth: 80 }}>最后更新人：</span>
              <span style={{ fontSize: 14, color: 'var(--text-1)' }}>{waterfallDetailData?.updatedBy || '-'}</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'baseline' }}>
              <span style={{ fontSize: 14, color: 'var(--text-3)', flexShrink: 0, minWidth: 80 }}>最后更新时间：</span>
              <span style={{ fontSize: 14, color: 'var(--text-1)' }}>{waterfallDetailData?.updatedAt ? dayjs(waterfallDetailData.updatedAt).format('YYYY-MM-DD HH:mm:ss') : '-'}</span>
            </div>
          </div>
        </div>
      )}

      {/* 底部操作按钮 - 固定（取消/保存） */}
      {!isDetailMode && (
      <div className="form-footer">
        <Button onClick={handleBack}>
          {t('common:cancel')}
        </Button>
        <Button
          type="primary"
          icon={<SaveOutlined />}
          onClick={handleSubmit}
          loading={loading}
        >
          {t('common:save')}
        </Button>
      </div>
      )}

      {/* 算法规则弹窗 */}
      <Modal
        title={
          <Space>
            <FileTextOutlined />
            <span>{t('recommend.algoRuleConfig')}</span>
          </Space>
        }
        open={algorithmRuleModalVisible}
        onCancel={() => setAlgorithmRuleModalVisible(false)}
        footer={[
          <Button key="close" onClick={() => setAlgorithmRuleModalVisible(false)}>
            {t('common:close')}
          </Button>
        ]}
        width={800}
      >
        {selectedAlgorithmInfo && (
          <div>
            <div style={{ marginBottom: 16, padding: 12, background: 'var(--success-soft)', borderRadius: 6 }}>
              <Space>
                <span style={{ color: 'var(--text-3)' }}>{t('recommend.algoIdLabel')}</span>
                <code style={{ background: 'var(--surface-2)', padding: '2px 8px', borderRadius: 4 }}>
                  {String(selectedAlgorithmInfo.id).padStart(6, '0')}
                </code>
                <span style={{ color: 'var(--text-3)', marginLeft: 16 }}>{t('recommend.algoNameLabelColon')}</span>
                <strong>{selectedAlgorithmInfo.name}</strong>
              </Space>
            </div>

            <Divider style={{ margin: '16px 0' }} />

            <h4 style={{ marginBottom: 12 }}>{t('recommend.ruleParamConfig')}</h4>
            <div style={{ background: 'var(--surface-3)', padding: 16, borderRadius: 6 }}>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr style={{ background: 'var(--surface-2)', borderBottom: '2px solid var(--border-1)' }}>
                    <th style={{ padding: '8px 12px', textAlign: 'left', fontSize: 13 }}>{t('recommend.paramNameCol')}</th>
                    <th style={{ padding: '8px 12px', textAlign: 'left', fontSize: 13 }}>{t('recommend.paramValueCol')}</th>
                    <th style={{ padding: '8px 12px', textAlign: 'left', fontSize: 13 }}>{t('recommend.descCol')}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr style={{ borderBottom: '1px solid var(--border-2)' }}>
                    <td style={{ padding: '8px 12px', fontSize: 13 }}>{t('recommend.matchStrategyRow')}</td>
                    <td style={{ padding: '8px 12px', fontSize: 13 }}><code>weighted_score</code></td>
                    <td style={{ padding: '8px 12px', fontSize: 13, color: 'var(--text-3)' }}>{t('recommend.weightedScoreMatch')}</td>
                  </tr>
                  <tr style={{ borderBottom: '1px solid var(--border-2)' }}>
                    <td style={{ padding: '8px 12px', fontSize: 13 }}>{t('recommend.recallCountRow')}</td>
                    <td style={{ padding: '8px 12px', fontSize: 13 }}><code>100</code></td>
                    <td style={{ padding: '8px 12px', fontSize: 13, color: 'var(--text-3)' }}>{t('recommend.initialRecallItems')}</td>
                  </tr>
                  <tr style={{ borderBottom: '1px solid var(--border-2)' }}>
                    <td style={{ padding: '8px 12px', fontSize: 13 }}>{t('recommend.fineRankThresholdRow')}</td>
                    <td style={{ padding: '8px 12px', fontSize: 13 }}><code>0.75</code></td>
                    <td style={{ padding: '8px 12px', fontSize: 13, color: 'var(--text-3)' }}>{t('recommend.fineRankFilterThreshold')}</td>
                  </tr>
                  <tr style={{ borderBottom: '1px solid var(--border-2)' }}>
                    <td style={{ padding: '8px 12px', fontSize: 13 }}>{t('recommend.rerankStrategyRow')}</td>
                    <td style={{ padding: '8px 12px', fontSize: 13 }}><code>diversity_boost</code></td>
                    <td style={{ padding: '8px 12px', fontSize: 13, color: 'var(--text-3)' }}>{t('recommend.diversityBoostRerank')}</td>
                  </tr>
                  <tr>
                    <td style={{ padding: '8px 12px', fontSize: 13 }}>{t('recommend.scatterRuleRow')}</td>
                    <td style={{ padding: '8px 12px', fontSize: 13 }}><code>category_interval=3</code></td>
                    <td style={{ padding: '8px 12px', fontSize: 13, color: 'var(--text-3)' }}>{t('recommend.categoryInterval3')}</td>
                  </tr>
                </tbody>
              </table>
            </div>

            <Divider style={{ margin: '16px 0' }} />

            <h4 style={{ marginBottom: 12 }}>{t('recommend.weightConfigTitle')}</h4>
            <div style={{ background: 'var(--surface-3)', padding: 16, borderRadius: 6 }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 12 }}>
                <div style={{ padding: 12, background: 'var(--surface-2)', borderRadius: 8 }}>
                  <div style={{ fontSize: 12, color: 'var(--text-3)', marginBottom: 4 }}>{t('recommend.salesWeight')}</div>
                  <div style={{ fontSize: 18, fontWeight: 600, color: 'var(--info)' }}>0.35</div>
                </div>
                <div style={{ padding: 12, background: 'var(--surface-2)', borderRadius: 8 }}>
                  <div style={{ fontSize: 12, color: 'var(--text-3)', marginBottom: 4 }}>{t('recommend.ratingWeight')}</div>
                  <div style={{ fontSize: 18, fontWeight: 600, color: 'var(--success)' }}>0.25</div>
                </div>
                <div style={{ padding: 12, background: 'var(--surface-2)', borderRadius: 4 }}>
                  <div style={{ fontSize: 12, color: 'var(--text-3)', marginBottom: 4 }}>{t('recommend.distanceWeight')}</div>
                  <div style={{ fontSize: 18, fontWeight: 600, color: '#faad14' }}>0.20</div>
                </div>
                <div style={{ padding: 12, background: 'var(--surface-2)', borderRadius: 4 }}>
                  <div style={{ fontSize: 12, color: 'var(--text-3)', marginBottom: 4 }}>{t('recommend.conversionWeight')}</div>
                  <div style={{ fontSize: 18, fontWeight: 600, color: '#f5222d' }}>0.20</div>
                </div>
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* 商家选择弹窗 */}
      <Modal
        title={
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div style={{ width: 24, height: 24, borderRadius: 6, background: 'var(--info-soft)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <ShopOutlined style={{ fontSize: 12, color: 'var(--info)' }} />
            </div>
            <span style={{ fontSize: 16, fontWeight: 600, color: 'var(--info)' }}>{t('recommend.selectBlockMerchant')}</span>
          </div>
        }
        open={merchantModalVisible}
        onCancel={() => setMerchantModalVisible(false)}
        width={800}
        onOk={handleConfirmMerchants}
        okText={t('recommend.confirmSelectMerchants')}
        cancelText={t('common:cancel')}
        destroyOnClose
      >
        {/* 查询条件 */}
        <div className="search-section">
          <Form form={merchantSearchForm} layout="inline" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
            <Form.Item label={t('recommend.groupLabel')} name="groupKeyword">
              <Select
                showSearch
                allowClear
                placeholder={t('recommend.groupSearchPh')}
                options={groupOptions}
                filterOption={(input, option) =>
                  (option?.label ?? '').toLowerCase().includes(input.toLowerCase())
                }
              />
            </Form.Item>
            <Form.Item label={t('recommend.storeLabel')} name="storeKeyword">
              <Select
                showSearch
                allowClear
                placeholder={t('recommend.storeSearchPh')}
                options={storeOptions}
                filterOption={(input, option) =>
                  (option?.label ?? '').toLowerCase().includes(input.toLowerCase())
                }
              />
            </Form.Item>
            <Form.Item>
              <div className="search-actions">
                <Button type="primary" onClick={handleMerchantSearch}>{t('common:search')}</Button>
                <Button onClick={handleMerchantSearchReset}>{t('common:reset')}</Button>
              </div>
            </Form.Item>
          </Form>
        </div>

        {/* 已选提示 */}
        {tempSelectedMerchants.length > 0 && (
          <div style={{ marginBottom: 12, padding: '6px 12px', background: 'var(--success-soft)', borderRadius: 6, border: '1px solid var(--success-border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: 12, color: 'var(--success)', fontWeight: 500 }}>
              {t('recommend.merchantsSelectedCount', { count: tempSelectedMerchants.length })}
            </span>
            <Space size={4} wrap>
              {tempSelectedMerchants.slice(0, 5).map(m => (
                <Tag 
                  key={m.id} 
                  color="blue" 
                  closable 
                  onClose={(e) => { e.preventDefault(); setTempSelectedMerchants(tempSelectedMerchants.filter(s => s.id !== m.id)) }}
                  style={{ margin: 0 }}
                >
                  {m.storeName}
                </Tag>
              ))}
              {tempSelectedMerchants.length > 5 && (
                <Tag color="blue" style={{ margin: 0 }}>+{tempSelectedMerchants.length - 5} {t('recommend.moreCount', { count: tempSelectedMerchants.length - 5 })}</Tag>
              )}
            </Space>
          </div>
        )}

        {/* 商家列表 */}
        <Table
          rowKey="id"
          dataSource={filteredMerchants}
          pagination={{
            pageSize: 10,
            showSizeChanger: true,
            pageSizeOptions: ['10', '20', '50'],
            showTotal: (total) => t('common:total', { count: total }),
            size: 'small',
          }}
          size="small"
          scroll={{ y: 360 }}
          rowSelection={{
            type: 'checkbox',
            selectedRowKeys: tempSelectedMerchants.map(m => m.id),
            preserveSelectedRowKeys: true,
            onChange: (selectedRowKeys, selectedRows) => {
              // preserveSelectedRowKeys 会保留所有页的选择，selectedRows 包含所有已选数据
              setTempSelectedMerchants(selectedRows.filter(Boolean))
            },
          }}
          columns={[
            {
              title: t('common:colGroupId'),
              dataIndex: 'groupId',
              key: 'groupId',
              width: 100,
            },
            {
              title: t('common:colGroupName'),
              dataIndex: 'groupName',
              key: 'groupName',
              width: 140,
            },
            {
              title: t('common:colStoreId'),
              dataIndex: 'storeId',
              key: 'storeId',
              width: 100,
            },
            {
              title: t('common:colStoreName'),
              dataIndex: 'storeName',
              key: 'storeName',
            },
          ]}
        />
      </Modal>

      {/* 集团选择弹窗：与商家选择弹窗同一套交互（搜索 + 已选提示 + 表格多选 + 确认选择） */}
      <Modal
        title={
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div style={{ width: 24, height: 24, borderRadius: 6, background: 'var(--info-soft)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <ShopOutlined style={{ fontSize: 12, color: 'var(--info)' }} />
            </div>
            <span style={{ fontSize: 16, fontWeight: 600, color: 'var(--info)' }}>{t('recommend.selectBlockGroup')}</span>
          </div>
        }
        open={groupModalVisible}
        onCancel={() => setGroupModalVisible(false)}
        width={800}
        onOk={handleConfirmGroups}
        okText={t('recommend.confirmSelectMerchants')}
        cancelText={t('common:cancel')}
        destroyOnClose
      >
        {/* 查询条件 */}
        <div className="search-section">
          <Form form={groupSearchForm} layout="inline" style={{ gridTemplateColumns: 'repeat(2, 1fr)' }}>
            <Form.Item label={t('recommend.groupLabel')} name="groupKeyword">
              <Select
                showSearch
                allowClear
                placeholder={t('recommend.groupSearchPh')}
                options={blockedGroupOptions}
                filterOption={(input, option) =>
                  (option?.label ?? '').toLowerCase().includes(input.toLowerCase())
                }
              />
            </Form.Item>
            <Form.Item>
              <div className="search-actions">
                <Button type="primary" onClick={handleGroupSearch}>{t('common:search')}</Button>
                <Button onClick={handleGroupSearchReset}>{t('common:reset')}</Button>
              </div>
            </Form.Item>
          </Form>
        </div>

        {/* 已选提示 */}
        {tempSelectedGroups.length > 0 && (
          <div style={{ marginBottom: 12, padding: '6px 12px', background: 'var(--success-soft)', borderRadius: 6, border: '1px solid var(--success-border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: 12, color: 'var(--success)', fontWeight: 500 }}>
              {t('recommend.groupsSelectedCount', { count: tempSelectedGroups.length })}
            </span>
            <Space size={4} wrap>
              {tempSelectedGroups.slice(0, 5).map(g => (
                <Tag
                  key={g.groupId}
                  color="blue"
                  closable
                  onClose={(e) => { e.preventDefault(); handleRemoveGroup(g.groupId) }}
                  style={{ margin: 0 }}
                >
                  {g.groupName}
                </Tag>
              ))}
              {tempSelectedGroups.length > 5 && (
                <Tag color="blue" style={{ margin: 0 }}>+{tempSelectedGroups.length - 5} {t('recommend.moreCount', { count: tempSelectedGroups.length - 5 })}</Tag>
              )}
            </Space>
          </div>
        )}

        {/* 集团列表 */}
        <Table
          rowKey="groupCode"
          dataSource={filteredGroups}
          pagination={{
            pageSize: 10,
            showSizeChanger: true,
            pageSizeOptions: ['10', '20', '50'],
            showTotal: (total) => t('common:total', { count: total }),
            size: 'small',
          }}
          size="small"
          scroll={{ y: 360 }}
          rowSelection={{
            type: 'checkbox',
            selectedRowKeys: tempSelectedGroups.map(g => g.groupId),
            preserveSelectedRowKeys: true,
            onChange: (keys, rows) => {
              // 与商家弹窗一致：跨页保留已选；名称优先取本次行数据，缺失时回落既有快照或集团 ID
              const known = new Map((rows as MerchantGroupItem[]).filter(Boolean).map(r => [r.groupCode, r.groupName]))
              setTempSelectedGroups((keys as (string | number)[]).map(String).map(key => ({
                groupId: key,
                groupName: known.get(key) ?? tempSelectedGroups.find(g => g.groupId === key)?.groupName ?? key,
              })))
            },
          }}
          columns={[
            { title: t('common:colGroupId'), dataIndex: 'groupCode', key: 'groupCode', width: 140 },
            { title: t('common:colGroupName'), dataIndex: 'groupName', key: 'groupName' },
            { title: t('recommend.groupStoreCountCol'), dataIndex: 'storeCount', key: 'storeCount', width: 120 },
          ]}
        />
      </Modal>

    </div>
  )
}
