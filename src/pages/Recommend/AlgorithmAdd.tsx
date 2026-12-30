import { lazy, Suspense, useState, useEffect, useRef, useMemo } from 'react'
import type { CSSProperties } from 'react'
import { useTranslation } from 'react-i18next'
import { Alert, Button, Form, Input, Select, message, Checkbox, InputNumber, Modal, Table, Popover, Tooltip, Switch, Spin, Result } from 'antd'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowLeftOutlined, SaveOutlined, AppstoreOutlined, PlusOutlined, DeleteOutlined, QuestionCircleOutlined, ShopOutlined } from '@ant-design/icons'
import AlgorithmSection from './AlgorithmForm/AlgorithmSection'
import MerchantStatusFields, { ConsistencyCheckField } from './AlgorithmForm/MerchantStatusFields'
import { RandomExposureTrial, RoundRobinTrial } from './AlgorithmForm/ExposureTrials'
import { AlgorithmType, AppType, APP_OPTIONS } from '@mftb/contracts/recommendConstants'
import dayjs from 'dayjs'
import { fetchAdAlgorithmDetail, createAdAlgorithm, updateAdAlgorithm, appTypeToBrand, brandToAppType, type AdAlgorithmRequest } from '@/api/adPromotion'
import OrganicTrafficScoreConfig from './OrganicTrafficScoreConfig'
import GroupBuyOrganicScoreConfig from './GroupBuyOrganicScoreConfig'
import TrafficAlgorithmConfig from './TrafficAlgorithmConfig'
import GroupBuyStarConfig from './GroupBuyStarConfig'
import GroupBuyStarStoreConfig from './GroupBuyStarConfig/StoreConfig'
import SimilarRecommendationConfig from './SimilarRecommendationConfig'
import { SIMILAR_PREVIEW_TYPE } from './SimilarRecommendationConfig/prototype'
import useTrafficAlgorithmForm from './TrafficAlgorithmConfig/useTrafficAlgorithmForm'
import { TRAFFIC_DEFAULTS, type TrafficAlgorithmValues } from './TrafficAlgorithmConfig/config'
import PopularLayoutPreviewModal from '@/components/PopularLayoutPreviewModal'
import DetailPageHeader from '@/components/DetailPageHeader'
import HelpPopover from '@/components/HelpPopover'
import {
  SIGNBOARD_SCENARIOS,
  formatSignboardPeopleCount,
  signboardScenarioMeta,
  type SignboardScenarioKey,
} from './signboardLabels'
import './WeightSlider.css'

const TrafficPanorama = lazy(() => import('./TrafficAlgorithmConfig/TrafficPanorama'))

/** 業務頻道不在本表单收集：算法只负责计分参数，「哪个业务频道用这条算法」是在「瀑布流策略」
 * 配置时把算法归类到具体频道的——同一條算法可被不同频道的瀑布流引用，因此算法上的單值頻道字段
 * 不能當业务真值（後端 channel 列仅保留兼容存量，本表单不再读写）。*/

/** 广告类型标签映射 - 使用 i18n key */
const TYPE_LABEL_KEY: Record<number, string> = {
  [AlgorithmType.INVINCIBLE_STAR]: 'recommend.algoInvincibleStar',
  [AlgorithmType.NEW_STORE_AD]: 'recommend.algoNewStoreAd',
  [AlgorithmType.HOT_REVIVE_AD]: 'recommend.algoHotReviveAd',
  [AlgorithmType.EXCLUSIVE_MERCHANT]: 'recommend.algoExclusiveMerchant',
  [AlgorithmType.TRAFFIC_AD]: 'recommend.algoTrafficAd',
  [AlgorithmType.GUESS_YOU_LIKE]: 'recommend.algoGuessYouLike',
  [AlgorithmType.ORGANIC_TRAFFIC]: 'recommend.algoOrganicTraffic',
  [AlgorithmType.POPULAR_MERCHANT_KA]: 'recommend.algoPopularMerchant',
  [AlgorithmType.BRAND_MERCHANT]: 'recommend.algoBrandMerchant',
  [AlgorithmType.GOLDEN_SIGNBOARD]: 'recommend.algoGoldenSignboard',
  [AlgorithmType.TIME_SLOT_AD]: 'recommend.algoTimeSlotAd',
}

const TYPE_ICON: Record<number, string> = {
  [AlgorithmType.INVINCIBLE_STAR]: '⭐',
  [AlgorithmType.NEW_STORE_AD]: '🏪',
  [AlgorithmType.HOT_REVIVE_AD]: '🔥',
  [AlgorithmType.EXCLUSIVE_MERCHANT]: '👑',
  [AlgorithmType.TRAFFIC_AD]: '📊',
  [AlgorithmType.GUESS_YOU_LIKE]: '💡',
  [AlgorithmType.ORGANIC_TRAFFIC]: '🌿',
  [AlgorithmType.POPULAR_MERCHANT_KA]: '🏆',
  [AlgorithmType.BRAND_MERCHANT]: '💎',
  [AlgorithmType.GOLDEN_SIGNBOARD]: '🏅',
  [AlgorithmType.TIME_SLOT_AD]: '⏰',
}

/** 店鋪等級配置（聯盟商家保障單量 / 品牌商家保障流量共用）：等級 / 標籤 / 標籤色 / 默認值 */
const STORE_LEVEL_BLOCK_OPTIONS = [
  { level: 'KA', labelKey: 'recommend.storeLevelKa', color: '#F5222D', defaultOrders: 30 },
  { level: 'RECHARGE', labelKey: 'recommend.storeLevelRecharge', color: '#FAAD14', defaultOrders: 25 },
  { level: 'A', labelKey: 'recommend.storeLevelA', color: '#E8720C', defaultOrders: 20 },
  { level: 'B', labelKey: 'recommend.storeLevelB', color: '#1890FF', defaultOrders: 15 },
  { level: 'C', labelKey: 'recommend.storeLevelC', color: '#52C41A', defaultOrders: 10 },
  { level: 'D', labelKey: 'recommend.storeLevelD', color: '#722ED1', defaultOrders: 8 },
  { level: 'E', labelKey: 'recommend.storeLevelE', color: '#13C2C2', defaultOrders: 5 },
]

/** 保障閾值清洗：只保留已登記的店鋪等級鍵、值取正整數，避免髒值隨 params 落庫 */
function normalizeLevelMap(raw: unknown): Record<string, number> {
  const normalized: Record<string, number> = {}
  if (!raw || typeof raw !== 'object') return normalized
  const source = raw as Record<string, unknown>
  for (const { level } of STORE_LEVEL_BLOCK_OPTIONS) {
    const value = Number(source[level])
    if (Number.isFinite(value) && value >= 1) normalized[level] = Math.floor(value)
  }
  return normalized
}

export default function AlgorithmAdd() {
  const [searchParams] = useSearchParams()
  // 同一路由切换页签不会自动卸载页面，按类型、记录及模式隔离整个表单状态。
  const pageKey = JSON.stringify(['type', 'id', 'mode', 'tab', 'target'].map(param => searchParams.get(param) || ''))
  const navigate = useNavigate()
  const { t } = useTranslation()
  const target = searchParams.get('target')
  const isGroupBuyStar = Number(searchParams.get('type')) === AlgorithmType.INVINCIBLE_STAR && searchParams.get('tab') === 'groupBuy'
  const isGroupBuyOrganic = Number(searchParams.get('type')) === AlgorithmType.ORGANIC_TRAFFIC && searchParams.get('tab') === 'groupBuy'
  /** 团购到店·投流广告：与星星/自然同层开放门店/商品双对象（批次 2 后接）。 */
  const isGroupBuyTraffic = Number(searchParams.get('type')) === AlgorithmType.TRAFFIC_AD && searchParams.get('tab') === 'groupBuy'
  const invalidTarget = (target !== null && target !== 'store' && target !== 'product') || (target === 'product' && !(isGroupBuyStar || isGroupBuyOrganic || isGroupBuyTraffic))
  const productListPath = `/promotion-algorithm?type=${AlgorithmType.INVINCIBLE_STAR}&tab=groupBuy&target=product`
  // 仅拒绝非法对象组合；商品记录的新增/编辑/详情已接入真实读写。
  if (invalidTarget) {
    return <div className="content-area"><Result status="warning"
      title={t('algorithm.invalidTargetTitle')}
      subTitle={t('algorithm.invalidTargetSub')}
      extra={<Button onClick={() => navigate('/promotion-algorithm')}>{t('common:back')}</Button>} /></div>
  }
  if (Number(searchParams.get('type')) === SIMILAR_PREVIEW_TYPE) {
    return <SimilarRecommendationConfig searchParams={searchParams} />
  }
  if (target === 'product' && isGroupBuyStar) {
    const editParams = new URLSearchParams(searchParams)
    editParams.delete('mode')
    return <GroupBuyStarConfig key={pageKey} algorithmId={searchParams.get('id') || ''}
      initialReadOnly={searchParams.get('mode') === 'detail'}
      onBack={() => navigate(productListPath)} onSaved={() => navigate(productListPath)}
      onEdit={() => navigate(`/promotion-algorithm-add?${editParams.toString()}`)} />
  }
  // 2026-11-30 门店算法版本化：团购星星门店（含无 target 旧链接）统一走 storeRules 表单；
  // 业务线归属由 params 协议声明，后端镜像遗留 channel 列，前端不再提交 channel。
  if (isGroupBuyStar) {
    const storeListPath = `/promotion-algorithm?type=${AlgorithmType.INVINCIBLE_STAR}&tab=groupBuy&target=store`
    const editParams = new URLSearchParams(searchParams)
    editParams.delete('mode')
    editParams.set('target', 'store')
    return <GroupBuyStarStoreConfig key={pageKey} algorithmId={searchParams.get('id') || ''}
      initialReadOnly={searchParams.get('mode') === 'detail'}
      onBack={() => navigate(storeListPath)} onSaved={() => navigate(storeListPath)}
      onEdit={() => navigate(`/promotion-algorithm-add?${editParams.toString()}`)} />
  }
  return <AlgorithmAddForm key={pageKey} searchParams={searchParams} />
}

function AlgorithmAddForm({ searchParams }: { searchParams: URLSearchParams }) {
  const { t } = useTranslation()
  const tAppOptions = useMemo(() => APP_OPTIONS.map(o => ({ label: t(o.labelKey), value: o.value })), [t])
  const navigate = useNavigate()
  const algorithmTypeParam = searchParams.get('type') || ''
  const algorithmIdParam = searchParams.get('id') || ''
  const listQuery = new URLSearchParams({ type: algorithmTypeParam })
  if (searchParams.has('tab')) listQuery.set('tab', searchParams.get('tab') === 'groupBuy' ? 'groupBuy' : 'delivery')
  // 保留完整推广对象：store/product 都要回写，否则从商品页签保存后回到列表会默认落门店。
  if (searchParams.get('target') === 'store' || searchParams.get('target') === 'product') listQuery.set('target', searchParams.get('target') as 'store' | 'product')
  const algorithmListPath = `/promotion-algorithm?${listQuery.toString()}`
  const modeParam = searchParams.get('mode') || ''
  const isDetailMode = modeParam === 'detail' // 只读详情模式
  const selectedAlgorithmType = algorithmTypeParam ? Number(algorithmTypeParam) as AlgorithmType : null
  const isEditMode = !!algorithmIdParam && !isDetailMode // 有 id 参数且非详情模式则为编辑模式
  const [form] = Form.useForm()
  const [trafficPanoramaValues, setTrafficPanoramaValues] = useState<Partial<TrafficAlgorithmValues> | null>(null)
  const merchantExposureStrategy = Form.useWatch('merchantExposureStrategy', form) // 监听曝光策略选择
  const selectedBrand = Form.useWatch('brand', form) as AppType | undefined // 监听所属品牌（部分计分项品牌专属）
  const isTrafficAlgorithm = selectedAlgorithmType === AlgorithmType.TRAFFIC_AD
  /** 团购到店自然流量：按门店/商品计分拆分，参数落 biz_ad_algorithm.params（不复用外卖全局计分） */
  const isGroupBuyOrganic = selectedAlgorithmType === AlgorithmType.ORGANIC_TRAFFIC && searchParams.get('tab') === 'groupBuy'
  const organicTarget = searchParams.get('target') === 'product' ? 2 : 1
  /**
   * 团购到店·投流广告：与星星同层同机制，需把 businessType=2 + targetType + eligibilityPolicy
   * 写入 params 协议键，后端 AdTrafficAlgorithmParams 才能拒绝跨业务/跨对象错配。
   * 外卖旧无协议 v4 记录 businessTab=delivery 时不写协议键，行为与改造前一致。
   */
  const businessTab = searchParams.get('tab') === 'groupBuy' ? 'groupBuy' : 'delivery'
  const trafficTarget = searchParams.get('target') === 'product' ? 'product' : 'store'
  const [organicScoring, setOrganicScoring] = useState<Record<string, unknown>>({})
  const [organicRevision, setOrganicRevision] = useState(0)

  // 商家维度配置（按商家维度曝光策略）
  interface DimensionItem {
    id: string
    type: string
    weight: number | undefined
  }
  const DIMENSION_OPTIONS = [
    { value: 'qualityScore', labelKey: 'recommend.dimQualityScore', descKey: 'recommend.dimQualityScoreDesc' },
    { value: 'orderCompletion', labelKey: 'recommend.dimOrderCompletion', descKey: 'recommend.dimOrderCompletionDesc' },
    { value: 'newMerchant', labelKey: 'recommend.dimNewMerchant', descKey: 'recommend.dimNewMerchantDesc' },
    { value: 'distance', labelKey: 'recommend.dimDistance', descKey: 'recommend.dimDistanceDesc' },
  ]
  const [dimensionItems, setDimensionItems] = useState<DimensionItem[]>([])
  const [selectedDimension, setSelectedDimension] = useState<string | undefined>(undefined)
  const [orderCompletionDays, setOrderCompletionDays] = useState(30) // 订单完成率天数
  const [tooltipVisible, setTooltipVisible] = useState<Record<string, boolean>>({})
  const hideTimerRef = useRef<Record<string, NodeJS.Timeout>>({})
  const [presaleMode, _setPresaleMode] = useState(true) // false: 固定, true: 滚动
  const [continuousPurchase, _setContinuousPurchase] = useState(false) // false: 不支持, true: 支持
  const [merchantLimit, _setMerchantLimit] = useState(false) // false: 不限制, true: 限制
  const [selectedMerchants, setSelectedMerchants] = useState<string[]>([])
  // 盘活复苏 - 配送范围计算（5 个固定参数：专送/快送/远程/跨桥/自取）
  const [reviveDeliveryRange, setReviveDeliveryRange] = useState<string[]>([])
  const [merchantModalVisible, setMerchantModalVisible] = useState(false)
  const [regionLimit, _setRegionLimit] = useState(true) // false: 不限制, true: 限制
  const [selectedRegions, _setSelectedRegions] = useState<string[]>([])
  const [_isEditing, setIsEditing] = useState(isEditMode && !isDetailMode) // 编辑模式（详情模式下不可编辑）
  const [algoDetailData, setAlgoDetailData] = useState<{ updatedBy?: string; updatedAt?: string } | null>(null) // 详情模式操作记录数据
  const trafficForm = useTrafficAlgorithmForm({
    enabled: isTrafficAlgorithm, algorithmId: algorithmIdParam, readOnly: isDetailMode, form,
    // 团购投流需把业务线+推广对象写入 params 协议键；外卖保持旧行为不写。
    businessType: businessTab === 'groupBuy' ? 'groupBuy' : 'delivery',
    targetType: trafficTarget,
    onLoaded: setAlgoDetailData,
    onSaved: () => navigate(algorithmListPath),
  })

  /** 金字招牌 - 資格條件（同一場景/統計類標籤內多條件以且/或組合） */
  interface QualificationCondition {
    id: number
    metric: string
    scope: string
    comparison: string
    value: number | undefined
    period?: number  // 顾客数专用：统计周期（天）
    nextOperator: 'and' | 'or'  // 與下一個條件的關係
  }
  /** 金字招牌 - 對比場景：全澳 / 全澳品類 / 商圈 / 商圈品類 */
  type SignboardScenario = SignboardScenarioKey
  /** 場景配置（啟用開關 + 條件列表） */
  interface ScenarioConfig { enabled: boolean; conditions: QualificationCondition[] }
  let condIdSeed = Date.now() + 10000
  /** 標籤類型選項 */
  const SIGNBOARD_LABEL_OPTIONS = [
    { value: 'hot', label: '熱門', icon: '🔥' },
    { value: 'popular', label: '人氣', icon: '👑' },
    { value: 'sales', label: '銷量', icon: '📈' },
    { value: 'rating', label: '好評', icon: '⭐' },
    { value: 'repurchase', label: '復購', icon: '🔄' },
    { value: 'favorites', label: '收藏', icon: '❤️' },
    { value: 'customers', label: '顧客數', icon: '👥' },
  ] as const
  /** 對比類標籤：按四個場景配置；統計類標籤：全量數據門檻，不劃分場景 */
  const COMPARISON_LABELS = ['hot', 'popular', 'sales', 'rating', 'repurchase']
  const AGGREGATE_LABELS = ['favorites', 'customers']
  /** 標籤對應必選指標（新增條件時默認跟隨） */
  const SIGNBOARD_REQUIRED_METRIC: Record<string, string> = {
    sales: 'monthlyOrders',
    rating: 'monthlyRating',
    repurchase: 'monthlyRepurchase',
    favorites: 'storeFavorites',
    customers: 'monthlyCustomers',
  }
  const METRIC_OPTIONS = [
    { label: '月訂單量', value: 'monthlyOrders' },
    { label: '月復購率', value: 'monthlyRepurchase' },
    { label: '月好評率', value: 'monthlyRating' },
    { label: '月訪問量', value: 'monthlyVisits' },
    { label: '門店收藏', value: 'storeFavorites' },
    { label: '顧客數', value: 'monthlyCustomers' },
  ]
  const SCOPE_OPTIONS = [
    { label: '全澳商家', value: 'allMerchants' },
    { label: '商圈商家', value: 'districtMerchants' },
    { label: '全澳-品類商家', value: 'macauCategoryMerchants' },
    { label: '商圈-品類商家', value: 'districtCategoryMerchants' },
  ]
  /** 場景限定範圍：範圍由場景本身决定，不再作爲條件級下拉項。 */
  const scenarioScope = (scenario: SignboardScenario): string => signboardScenarioMeta(scenario)?.scope ?? 'allMerchants'
  const scenarioKeyForScope = (scope?: string): SignboardScenario => {
    if (scope === 'macauCategoryMerchants') return 'allMacauCategory'
    if (scope === 'districtCategoryMerchants') return 'districtCategory'
    if (scope === 'districtMerchants') return 'district'
    return 'allMacau'
  }
  const emptyScenarioConfigs = (): Record<SignboardScenario, ScenarioConfig> => {
    const init = {} as Record<SignboardScenario, ScenarioConfig>
    SIGNBOARD_SCENARIOS.forEach(def => { init[def.key] = { enabled: false, conditions: [] } })
    return init
  }
  const createCondition = (metric = 'monthlyVisits', scope = 'allMerchants'): QualificationCondition => ({
    id: condIdSeed++, metric, scope,
    comparison: (metric === 'storeFavorites' || metric === 'monthlyCustomers') ? 'threshold' : 'percentage',
    value: undefined, nextOperator: 'and',
  })
  /** 對比類標籤：每個標籤四個場景，各場景獨立啟用與配置 */
  const [scenarioConfigs, setScenarioConfigs] = useState<Record<string, Record<SignboardScenario, ScenarioConfig>>>(() => {
    const init: Record<string, Record<SignboardScenario, ScenarioConfig>> = {}
    COMPARISON_LABELS.forEach(label => {
      init[label] = emptyScenarioConfigs()
    })
    return init
  })
  /** 統計類標籤（收藏/顧客數）：全量數據門檻條件列表 */
  const [aggregateConditions, setAggregateConditions] = useState<Record<string, QualificationCondition[]>>(() => ({
    favorites: [createCondition('storeFavorites')],
    customers: [createCondition('monthlyCustomers')],
  }))
  const [activeSignboardTab, setActiveSignboardTab] = useState<string>('hot')
  /** 金字招牌场景编辑 UI 状态：仅切换地理范围；子场景各自独立配置并同时展示。 */
  const [activeScenarioGroup, setActiveScenarioGroup] = useState<'allMacau' | 'district'>('allMacau')
  /** 各標籤是否啟用（開關控制，關閉則定價頁不展示該標籤） */
  const [signboardEnabledLabels, setSignboardEnabledLabels] = useState<Record<string, boolean>>(() => {
    const init: Record<string, boolean> = {}
    SIGNBOARD_LABEL_OPTIONS.forEach(opt => { init[opt.value] = false })
    return init
  })
  /** 切換指標時自動適配比較方式（收藏/顧客數→門檻，其它→百分比） */
  const metricChangePatch = (metric: string): Partial<QualificationCondition> => ({
    metric,
    comparison: (metric === 'storeFavorites' || metric === 'monthlyCustomers') ? 'threshold' : 'percentage',
  })
  /** 場景：更新條件 */
  const updateScenarioCondition = (label: string, scenario: SignboardScenario, condId: number, patch: Partial<QualificationCondition>) => {
    setScenarioConfigs(prev => ({
      ...prev,
      [label]: {
        ...prev[label],
        [scenario]: { ...prev[label][scenario], conditions: prev[label][scenario].conditions.map(c => c.id === condId ? { ...c, ...patch } : c) },
      },
    }))
    // 設置條件值時自動啟用場景和標籤
    if (patch.value !== undefined && patch.value !== null) {
      setScenarioConfigs(prev => ({
        ...prev,
        [label]: {
          ...prev[label],
          [scenario]: { ...prev[label][scenario], enabled: true },
        },
      }))
      setSignboardEnabledLabels(prev => ({ ...prev, [label]: true }))
    }
  }
  /** 場景：添加條件（指標跟隨標籤綁定，範圍跟隨場景默認） */
  const addScenarioCondition = (label: string, scenario: SignboardScenario) => {
    const metric = SIGNBOARD_REQUIRED_METRIC[label] || 'monthlyVisits'
    setScenarioConfigs(prev => ({
      ...prev,
      [label]: {
        ...prev[label],
        [scenario]: { ...prev[label][scenario], conditions: [...prev[label][scenario].conditions, createCondition(metric, scenarioScope(scenario))] },
      },
    }))
  }
  /** 場景：刪除條件（每個場景至少保留一個條件） */
  const removeScenarioCondition = (label: string, scenario: SignboardScenario, condId: number) => {
    setScenarioConfigs(prev => {
      const list = prev[label][scenario].conditions
      if (list.length <= 1) return prev
      return { ...prev, [label]: { ...prev[label], [scenario]: { ...prev[label][scenario], conditions: list.filter(c => c.id !== condId) } } }
    })
  }
  /** 場景：啟用開關（首次啟用自動補條件；自動聯動標籤啟用/禁用） */
  const toggleScenarioEnabled = (label: string, scenario: SignboardScenario, checked: boolean) => {
    setScenarioConfigs(prev => {
      const sc = prev[label][scenario]
      const conditions = checked && sc.conditions.length === 0
        ? [createCondition(SIGNBOARD_REQUIRED_METRIC[label] || 'monthlyVisits', scenarioScope(scenario))]
        : sc.conditions
      return { ...prev, [label]: { ...prev[label], [scenario]: { enabled: checked, conditions } } }
    })
    // 自動聯動：開啟場景時自動啟用標籤；關閉時若所有場景均關閉則停用標籤
    if (checked) {
      setSignboardEnabledLabels(prev => ({ ...prev, [label]: true }))
    } else {
      setScenarioConfigs(prev2 => {
        const anyOn = SIGNBOARD_SCENARIOS.some(d => d.key !== scenario && prev2[label][d.key].enabled)
        if (!anyOn) setSignboardEnabledLabels(prev3 => ({ ...prev3, [label]: false }))
        return prev2
      })
    }
  }
  /** 統計類標籤：更新條件 */
  const updateAggregateCondition = (condId: number, patch: Partial<QualificationCondition>) => {
    setAggregateConditions(prev => ({
      ...prev,
      [activeSignboardTab]: (prev[activeSignboardTab] || []).map(c => c.id === condId ? { ...c, ...patch } : c),
    }))
    // 設置條件值時自動啟用標籤（統計類無場景開關，需自動聯動）
    if (patch.value !== undefined && patch.value !== null) {
      setSignboardEnabledLabels(prev => ({ ...prev, [activeSignboardTab]: true }))
    }
  }
  /** 統計類標籤：添加條件 */
  const addAggregateCondition = () => {
    const metric = SIGNBOARD_REQUIRED_METRIC[activeSignboardTab] || 'storeFavorites'
    setAggregateConditions(prev => ({
      ...prev,
      [activeSignboardTab]: [...(prev[activeSignboardTab] || []), createCondition(metric)],
    }))
  }
  /** 統計類標籤：刪除條件（至少保留一個） */
  const removeAggregateCondition = (condId: number) => {
    setAggregateConditions(prev => {
      const list = prev[activeSignboardTab] || []
      if (list.length <= 1) return prev
      return { ...prev, [activeSignboardTab]: list.filter(c => c.id !== condId) }
    })
  }
  /** 範圍 → 地區（解析後，用於預覽文案） */
  const getRegion = (scope: string): string =>
    scope === 'districtMerchants' || scope === 'districtCategoryMerchants' ? '高仕德' : '全澳'
  /** 範圍 → 品類佔位符 */
  const getCategoryPlaceholder = (scope: string): string =>
    scope === 'macauCategoryMerchants' || scope === 'districtCategoryMerchants' ? '{品類}' : ''
  /** 標籤 → 預覽展示文案 */
  const getLabelPreviewText = (labelType: string): string => {
    switch (labelType) {
      case 'repurchase': return '回頭率超高'
      default: return SIGNBOARD_LABEL_OPTIONS.find(o => o.value === labelType)?.label || ''
    }
  }
  /** 標籤 → 是否帶「店鋪」後綴 */
  const hasShopSuffix = (labelType: string): boolean =>
    ['hot', 'popular', 'rating', 'repurchase'].includes(labelType)
  /** 標籤 → 文案規則模板（展示文案組成結構） */
  const getLabelRuleTemplate = (labelType: string): string => {
    const labelText = getLabelPreviewText(labelType)
    if (COMPARISON_LABELS.includes(labelType)) {
      if (labelType === 'sales') return `全澳/商圈 + {品類} + ${labelText} + {排名/百分比}`
      return `全澳/商圈 + {品類} + ${labelText} + 店鋪`
    }
    if (labelType === 'favorites') return `{人數} + 收藏 + 好店`
    if (labelType === 'customers') return `近期 + {人數} + 下單`
    return labelText
  }
  /** 生成單個獨立條件的預覽文案 */
  const generatePreviewForCondition = (labelType: string, cond: QualificationCondition): string => {
    const region = getRegion(cond.scope)
    const category = getCategoryPlaceholder(cond.scope)
    const labelText = getLabelPreviewText(labelType)
    const suffix = hasShopSuffix(labelType) ? '店鋪' : ''
    // 收藏：{人數}人收藏好店
    if (labelType === 'favorites') {
      if (cond.metric === 'storeFavorites' && cond.value) return `${formatSignboardPeopleCount(cond.value)}人收藏好店`
      return `${labelText}好店`
    }
    // 顧客數：近期{人數}人下單（人數格式化與收藏一致：10→10、100→百、1000→千）
    if (labelType === 'customers') {
      if (cond.metric === 'monthlyCustomers' && cond.value) return `近期${formatSignboardPeopleCount(cond.value)}人下單`
      return `近期${labelText}`
    }
    // 銷量：全澳/商圈+{品類}+銷量+{排名/百分比}
    if (labelType === 'sales' && cond.value) {
      const rankText = cond.comparison === 'ranking' ? `第${cond.value}名` : `前${cond.value}%`
      // 不加中間點，與售賣側選購卡、APP 端實際文案（如「全澳西餐銷量第1名」）保持一致
      return `${region}${category}${labelText}${rankText}`
    }
    // 熱門/人氣/好評/復購：全澳/商圈+{品類}+標籤+店鋪
    return `${region}${category}${labelText}${suffix}`
  }
  /** 場景預覽文案：按場景首個條件生成（場景內 scope 同系） */
  const generateScenarioPreview = (labelType: string, conditions: QualificationCondition[]): string => {
    const first = conditions[0]
    if (!first) return '—'
    return generatePreviewForCondition(labelType, first)
  }
  /** 標籤是否「已配置」（啟用且所有已開啟場景/條件均已填寫有效數值） */
  const isLabelConfigured = (labelType: string): boolean => {
    if (!(signboardEnabledLabels[labelType] ?? false)) return false
    const allHaveValue = (list: QualificationCondition[]) => list.length > 0 && list.every(c => c.value !== undefined && c.value !== null)
    if (COMPARISON_LABELS.includes(labelType)) {
      const sc = scenarioConfigs[labelType]
      if (!sc) return false
      const enabledDefs = SIGNBOARD_SCENARIOS.filter(d => sc[d.key].enabled)
      return enabledDefs.length > 0 && enabledDefs.every(d => allHaveValue(sc[d.key].conditions))
    }
    return allHaveValue(aggregateConditions[labelType] || [])
  }

  /** 人氣商家 - 展示佈局類型 */
  type PopularLayoutType = 'small' | 'grid' | 'carousel'
  const POPULAR_LAYOUT_OPTIONS: { value: PopularLayoutType; labelKey: string; icon: string; color: string; descKey: string }[] = [
    { value: 'small', labelKey: 'recommend.layoutSmall', icon: '📱', color: '#1890FF', descKey: 'recommend.layoutSmall' },
    { value: 'grid', labelKey: 'recommend.layoutGrid', icon: '🖼️', color: '#52C41A', descKey: 'recommend.layoutGridDesc' },
    { value: 'carousel', labelKey: 'recommend.layoutCarousel', icon: '🎠', color: '#722ED1', descKey: 'recommend.layoutCarouselDesc' },
  ]
  /** 人氣商家 - 展示樣式配置 */
  type LayoutMode = 'manual' | 'auto'
  interface ManualRule { id: number; position: number; layout: PopularLayoutType }
  let ruleIdSeed = Date.now()
  const [layoutMode, setLayoutMode] = useState<LayoutMode>('manual')
  // 指定模式：指定第幾個商家用什么樣式，未指定的默認小圖
  const [manualRules, setManualRules] = useState<ManualRule[]>([
    { id: ruleIdSeed++, position: 4, layout: 'grid' },
    { id: ruleIdSeed++, position: 7, layout: 'carousel' },
  ])
  // 系統計算模式：有序閉環循環（A→間隔x→B→間隔y→C→間隔z→回到A）
  interface AutoLayoutItem { id: number; type: PopularLayoutType; interval: number }
  const [autoLayouts, setAutoLayouts] = useState<AutoLayoutItem[]>([
    { id: ruleIdSeed++, type: 'grid', interval: 3 },
    { id: ruleIdSeed++, type: 'carousel', interval: 4 },
  ])
  /** 可用的大圖樣式（排除小圖） */
  const bigLayoutOptions = POPULAR_LAYOUT_OPTIONS.filter(o => o.value !== 'small')
  // 新店广告 - 波浪计算配置（周期/间隔为默认值，后续如需调整仅改以下常量）
  /** 新店週期默認天數 */
  const NEW_STORE_CYCLE_DAYS = 60
  /** 波浪間隔（天）：每 N 天切換一次配送範圍 */
  const WAVE_INTERVAL_DAYS = 5
  /** 配送範圍選項 */
  const WAVE_RANGE_OPTIONS = [
    { value: 'short', labelKey: 'recommend.waveShort' },
    { value: 'medium', labelKey: 'recommend.waveMedium' },
    { value: 'long', labelKey: 'recommend.waveLong' },
  ]

  interface WaveNode {
    day: number
    ranges: string[] // ['short','medium','long']
  }

  // 按周期与间隔生成剩余天数节点：60, 55, ..., 5
  const buildWaveNodes = (): WaveNode[] => {
    const nodes: WaveNode[] = []
    for (let d = NEW_STORE_CYCLE_DAYS; d > 0; d -= WAVE_INTERVAL_DAYS) {
      nodes.push({ day: d, ranges: [] })
    }
    return nodes
  }
  const [waveNodes, setWaveNodes] = useState<WaveNode[]>(buildWaveNodes)

  // 单元格勾选：切换某节点的某个配送范围
  const handleToggleWaveCell = (idx: number, range: string, checked: boolean) => {
    setWaveNodes(prev => prev.map((n, i) => {
      if (i !== idx) return n
      return { ...n, ranges: checked ? [...n.ranges, range] : n.ranges.filter(r => r !== range) }
    }))
  }

  // 清空全部勾选
  const handleClearWaveNodes = () => {
    setWaveNodes(prev => prev.map(n => ({ ...n, ranges: [] })))
  }

  // 编辑模式或详情模式下加载默认数据
  useEffect(() => {
    if (!algorithmIdParam || isTrafficAlgorithm) return
    let active = true
    fetchAdAlgorithmDetail(Number(algorithmIdParam))
      .then(detail => {
        if (!active) return
        setAlgoDetailData({ updatedBy: detail.updatedBy, updatedAt: detail.updatedAt })
        form.setFieldsValue({
          name: detail.algoName,
          brand: brandToAppType(detail.brand),
        })
        // 解析 params JSON 字符串，回填算法特有参数
        if (detail.params) {
          try {
            const p = typeof detail.params === 'string' ? JSON.parse(detail.params) : detail.params
            // 团购自然流量：回填本算法独立的 scoring 与并发版本 revision（外卖旧自然无协议不回填，走全局链路）
            if (isGroupBuyOrganic) {
              setOrganicScoring(p.scoring && typeof p.scoring === 'object' ? p.scoring : {})
              setOrganicRevision(typeof p.revision === 'number' ? p.revision : 0)
            }
            // 人气商家：回填展示布局配置
            if (p.layoutMode) {
              setLayoutMode(p.layoutMode as LayoutMode)
            }
            if (Array.isArray(p.manualRules) && p.manualRules.length > 0) {
              setManualRules(p.manualRules.map((r: ManualRule) => ({ ...r, id: ruleIdSeed++ })))
            }
            if (Array.isArray(p.autoLayouts) && p.autoLayouts.length > 0) {
              setAutoLayouts(p.autoLayouts.map((r: AutoLayoutItem) => ({ ...r, id: ruleIdSeed++ })))
            }
            // 兼容旧格式
            if (!p.layoutMode && Array.isArray(p.layoutSequence) && p.layoutSequence.length > 0) {
              setLayoutMode('manual')
              const rules: ManualRule[] = p.layoutSequence.map((t: PopularLayoutType, i: number) => t !== 'small' ? { id: ruleIdSeed++, position: i + 1, layout: t } : null).filter(Boolean) as ManualRule[]
              setManualRules(rules)
            }
            // 回填数据一致性校验定时器
            if (p.consistencyCheckInterval) {
              form.setFieldsValue({ consistencyCheckInterval: p.consistencyCheckInterval })
            }
            // 回填商家状态计算
            if (p.statusOpen !== undefined) form.setFieldsValue({ statusOpen: p.statusOpen })
            if (p.statusRest !== undefined) form.setFieldsValue({ statusRest: p.statusRest })
            if (p.statusOverwhelmed !== undefined) form.setFieldsValue({ statusOverwhelmed: p.statusOverwhelmed })
            if (p.statusClosed !== undefined) form.setFieldsValue({ statusClosed: p.statusClosed })
                        if (p.statusClosedReservation !== undefined) form.setFieldsValue({ statusClosedReservation: p.statusClosedReservation })
            // 保障閾值回填（聯盟商家保障單量 / 品牌商家保障流量）
            if (p.levelBlockOrders && typeof p.levelBlockOrders === 'object') {
              form.setFieldsValue({ levelBlockOrders: normalizeLevelMap(p.levelBlockOrders) })
            }
            if (p.brandLevelTraffic && typeof p.brandLevelTraffic === 'object') {
              form.setFieldsValue({ brandLevelTraffic: normalizeLevelMap(p.brandLevelTraffic) })
            }
            // 金字招牌：回填招牌標籤條件配置（新結構 scenarios；舊結構 conditions 按範圍拆入場景）
            if (Array.isArray(p.signboardItems) && p.signboardItems.length > 0) {
              const restoredEnabled: Record<string, boolean> = {}
              SIGNBOARD_LABEL_OPTIONS.forEach(opt => { restoredEnabled[opt.value] = false })
              const restoredScenarios: Record<string, Record<SignboardScenario, ScenarioConfig>> = {}
              COMPARISON_LABELS.forEach(label => {
                restoredScenarios[label] = emptyScenarioConfigs()
              })
              const restoredAggregate: Record<string, QualificationCondition[]> = {}
              const mapRawCond = (c: {
                qualificationMetric?: string
                qualificationScope?: string
                qualificationComparison?: string
                qualificationValue?: number
                qualificationPeriod?: number
                nextOperator?: string
              }): QualificationCondition => ({
                id: condIdSeed++,
                metric: c.qualificationMetric || 'monthlyVisits',
                scope: c.qualificationScope || 'allMerchants',
                comparison: c.qualificationComparison || 'percentage',
                value: c.qualificationValue,
                period: c.qualificationPeriod,
                nextOperator: (c.nextOperator === 'or' ? 'or' : 'and') as 'and' | 'or',
              })
              const assignScenarioConditions = (label: string, scenario: SignboardScenario, conditions: QualificationCondition[], enabled: boolean) => {
                if (conditions.length === 0) return
                const target = restoredScenarios[label][scenario]
                target.enabled = target.enabled || enabled
                target.conditions = conditions.map(cond => ({ ...cond, scope: scenarioScope(scenario) }))
              }
              for (const item of p.signboardItems) {
                if (!item.labelType) continue
                if (COMPARISON_LABELS.includes(item.labelType)) {
                  if (item.scenarios && typeof item.scenarios === 'object') {
                    SIGNBOARD_SCENARIOS.forEach(def => {
                      const raw = item.scenarios[def.key]
                      if (!raw || !Array.isArray(raw.conditions)) return
                      const conditions = raw.conditions.map(mapRawCond)
                      if (def.key === 'allMacau' || def.key === 'district') {
                        // 旧兩場景配置按條件範圍拆分，避免全澳/品類與商圈/品類互相覆蓋。
                        const grouped = new Map<SignboardScenario, QualificationCondition[]>()
                        conditions.forEach((cond: QualificationCondition) => {
                          const key = scenarioKeyForScope(cond.scope)
                          grouped.set(key, [...(grouped.get(key) ?? []), cond])
                        })
                        grouped.forEach((groupConditions, key) => assignScenarioConditions(item.labelType, key, groupConditions, raw.enabled === true))
                      } else {
                        assignScenarioConditions(item.labelType, def.key, conditions, raw.enabled === true)
                      }
                    })
                  } else if (Array.isArray(item.conditions)) {
                    // 更早的 conditions 結構直接按範圍拆入四個場景。
                    const grouped = new Map<SignboardScenario, QualificationCondition[]>()
                    item.conditions.map(mapRawCond).forEach((cond: QualificationCondition) => {
                      const key = scenarioKeyForScope(cond.scope)
                      grouped.set(key, [...(grouped.get(key) ?? []), cond])
                    })
                    grouped.forEach((conditions, key) => assignScenarioConditions(item.labelType, key, conditions, true))
                  }
                } else if (Array.isArray(item.conditions)) {
                  restoredAggregate[item.labelType] = item.conditions.map(mapRawCond)
                }
                // 啟用狀態（兼容舊數據：無 enabled 字段時以已配置條件為依據）
                const fallbackEnabled = COMPARISON_LABELS.includes(item.labelType)
                  ? SIGNBOARD_SCENARIOS.some(def => restoredScenarios[item.labelType][def.key].enabled)
                  : (restoredAggregate[item.labelType]?.length ?? 0) > 0
                restoredEnabled[item.labelType] = item.enabled === true || (item.enabled === undefined && fallbackEnabled)
              }
              setSignboardEnabledLabels(restoredEnabled)
              setScenarioConfigs(restoredScenarios)
              setAggregateConditions(prev => ({ ...prev, ...restoredAggregate }))
            }
          } catch { /* params 解析失敗保持默認值 */ }
        }
      })
      .catch(() => { /* 静默请求：错误不阻断页面 */ })
    return () => { active = false }
  }, [algorithmIdParam, form, isTrafficAlgorithm, isGroupBuyOrganic])

  // 返回算法列表页
  const handleBack = () => {
    navigate(algorithmListPath)
  }

  // 进入编辑模式
  const _handleEdit = () => {
    setIsEditing(true)
  }

  // 取消编辑
  const _handleCancelEdit = () => {
    setIsEditing(false)
    form.resetFields()
  }

  // 打开商家选择弹窗
  const _handleOpenMerchantModal = () => {
    setMerchantModalVisible(true)
  }

  // 关闭商家选择弹窗
  const handleCloseMerchantModal = () => {
    setMerchantModalVisible(false)
  }

  // 确认选择商家
  const handleConfirmMerchants = () => {
    form.setFieldsValue({ merchants: selectedMerchants })
    setMerchantModalVisible(false)
    message.success(t('recommend.selectedMerchants', { count: selectedMerchants.length }))
  }

  // 商家选择表格列
  const merchantColumns = [
    { title: t('recommend.merchantIdCol'), dataIndex: 'id', key: 'id', width: 100 },
    { title: t('recommend.merchantNameCol'), dataIndex: 'name', key: 'name', width: 200 },
    { title: t('common:brand'), dataIndex: 'brand', key: 'brand', width: 120 },
    { title: t('common:colTradeType'), dataIndex: 'businessType', key: 'businessType', width: 120 },
  ]

  // Mock商家数据
  const mockMerchants = [
    { id: 'M001', name: '澳門茶餐廳', brand: '閃蜂', businessType: '外賣到家' },
    { id: 'M002', name: '葡撻專門店', brand: '閃蜂', businessType: '團購到店' },
    { id: 'M003', name: '海鲜美食坊', brand: 'mFood', businessType: '外賣到家' },
    { id: 'M004', name: '日式拉面屋', brand: '閃蜂', businessType: '外賣到家' },
    { id: 'M005', name: '泰式料理', brand: 'mFood', businessType: '團購到店' },
    { id: 'M006', name: '美式漢堡', brand: '閃蜂', businessType: '外賣到家' },
    { id: 'M007', name: '意大利麵館', brand: 'mFood', businessType: '外賣到家' },
    { id: 'M008', name: '法式甜品店', brand: '閃蜂', businessType: '團購到店' },
  ]

  // 提交表单（新增/编辑写入后端，后端不可用时降级为本地提示）
  const handleSubmit = async () => {
    if (isTrafficAlgorithm) {
      await trafficForm.handleSave()
      return
    }
    try {
      const values = await form.validateFields()
      // 团购自然流量：维度与独立计分落 params，走算法新增/更新接口（不写外卖全局计分）
      if (isGroupBuyOrganic) {
        const payload: AdAlgorithmRequest = {
          algoName: values.name,
          algoType: AlgorithmType.ORGANIC_TRAFFIC,
          brand: appTypeToBrand(values.brand),
          params: {
            schemaVersion: 1,
            targetType: organicTarget,
            applicableBusinessTypes: [2],
            revision: isEditMode ? organicRevision : 0,
            scoring: organicScoring,
          },
        }
        if (isEditMode) await updateAdAlgorithm(Number(algorithmIdParam), payload)
        else await createAdAlgorithm(payload)
        message.success(isEditMode ? t('recommend.algoUpdateSuccess') : t('recommend.algoAddSuccess'))
        setIsEditing(false)
        navigate(algorithmListPath)
        return
      }
      // 人气商家：校验
      if (Number(algorithmTypeParam) === AlgorithmType.POPULAR_MERCHANT_KA && layoutMode === 'manual' && manualRules.some(r => r.position < 1)) {
        message.error(t('recommend.merchantPosMin'))
        return
      }
      // 金字招牌：对比类标签的场景 Switch 一旦开启，必须完成资格条件配置（所有条件均需填写数值）
      if (selectedAlgorithmType === AlgorithmType.GOLDEN_SIGNBOARD) {
        for (const opt of SIGNBOARD_LABEL_OPTIONS) {
          if (!COMPARISON_LABELS.includes(opt.value)) continue
          const sc = scenarioConfigs[opt.value]
          for (const def of SIGNBOARD_SCENARIOS) {
            const cfg = sc[def.key]
            const notConfigured = cfg.conditions.length === 0
              || cfg.conditions.some(c => c.value === undefined || c.value === null)
            if (cfg.enabled && notConfigured) {
              message.error(`「${opt.label}」標籤的「${def.label}」場景已開啟，請完成資格條件配置後再保存`)
              setActiveSignboardTab(opt.value)
              return
            }
          }
        }
      }
      const payload: AdAlgorithmRequest = {
        algoName: values.name,
        algoType: Number(algorithmTypeParam),
        brand: appTypeToBrand(values.brand),
        params: {
          presaleMode,
          continuousPurchase,
          merchantLimit,
          merchants: selectedMerchants,
          regionLimit,
          regions: selectedRegions,
          merchantExposureStrategy: values.merchantExposureStrategy,
          ...(selectedAlgorithmType === AlgorithmType.POPULAR_MERCHANT_KA ? {
            layoutMode,
            manualRules: layoutMode === 'manual' ? manualRules.map(({ position, layout }) => ({ position, layout })) : [],
            autoLayouts: layoutMode === 'auto' ? autoLayouts.map(({ type, interval }) => ({ type, interval })) : [],
          } : selectedAlgorithmType === AlgorithmType.GOLDEN_SIGNBOARD ? {
            signboardItems: SIGNBOARD_LABEL_OPTIONS.map(opt => {
              const labelEnabled = signboardEnabledLabels[opt.value] ?? false
              const condToPayload = ({ metric, scope, comparison, value, period, nextOperator }: QualificationCondition) => ({
                qualificationMetric: metric,
                qualificationScope: scope,
                qualificationComparison: comparison,
                qualificationValue: value,
                qualificationPeriod: period,
                nextOperator,
              })
              if (COMPARISON_LABELS.includes(opt.value)) {
                // 對比類標籤：輸出四個獨立場景，範圍由場景固定。
                const sc = scenarioConfigs[opt.value]
                return {
                  labelType: opt.value,
                  enabled: labelEnabled && SIGNBOARD_SCENARIOS.some(def => sc[def.key].enabled),
                  scenarios: Object.fromEntries(SIGNBOARD_SCENARIOS.map(def => [def.key, {
                    enabled: sc[def.key].enabled,
                    conditions: sc[def.key].conditions.map(cond => ({ ...condToPayload(cond), qualificationScope: def.scope })),
                  }])),
                }
              }
              // 統計類標籤：全量數據門檻條件
              return {
                labelType: opt.value,
                enabled: labelEnabled,
                conditions: (aggregateConditions[opt.value] || []).map(condToPayload),
              }
            }),
          } : {
            // 非人氣商家/金字招牌：商家資格與展示狀態 + 數據一致性校驗定時器
            consistencyCheckInterval: values.consistencyCheckInterval,
            // 營業中強制納入；休息打烊·不接收預定強制排除（頁面只讀，不接受寫入）。
            statusOpen: true,
            statusRest: values.statusRest ?? false,
            statusOverwhelmed: values.statusOverwhelmed ?? false,
            statusClosed: false,
            statusClosedReservation: values.statusClosedReservation ?? false,
            // 聯盟商家保障單量 / 品牌商家(KA)保障流量隨 params 落庫；後端對這兩類型為透傳，不得混入星星協議鍵
            ...(selectedAlgorithmType === AlgorithmType.EXCLUSIVE_MERCHANT
              ? { levelBlockOrders: normalizeLevelMap(values.levelBlockOrders) }
              : selectedAlgorithmType === AlgorithmType.BRAND_MERCHANT
                ? { brandLevelTraffic: normalizeLevelMap(values.brandLevelTraffic) }
                : {}),
          }),
        },
      }
      if (isEditMode) {
        await updateAdAlgorithm(Number(algorithmIdParam), payload)
      } else {
        await createAdAlgorithm(payload)
      }
      message.success(isEditMode ? t('recommend.algoUpdateSuccess') : t('recommend.algoAddSuccess'))
      setIsEditing(false)
      navigate(algorithmListPath)
    } catch (error) {
      // 表单校验失败不提示（antd 已标红），接口业务错误提示后端返回信息
      if (error instanceof Error) {
        message.error(error.message || t('recommend.saveFailed'))
      }
    }
  }

  return (
    <>
    {trafficPanoramaValues && <Suspense fallback={<div className="content-area" role="status"><Spin /> {t('recommend.trafficPanorama.ui.loading')}</div>}>
      <TrafficPanorama values={trafficPanoramaValues}
        sourceLabel={isDetailMode ? t('recommend.trafficPanorama.ui.sourceDetail') : t('recommend.trafficPanorama.ui.sourceDraft')}
        onBack={() => setTrafficPanoramaValues(null)} />
    </Suspense>}
    {/* 全景开启时仅隐藏表单，不卸载字段，返回后保留未保存输入与校验状态。 */}
    <div className={`content-area algorithm-form-page${isDetailMode ? ' algorithm-form-page--detail' : ''}`}
      style={trafficPanoramaValues ? { display: 'none' } : undefined}>
      {/* 页面头部：详情模式走全局详情规范（紫条+橙返回+权限门控紫编辑），新增/编辑模式保留橙色头部 */}
      {isDetailMode ? (
        <DetailPageHeader
          title={t('recommend.algoDetail')}
          tags={selectedAlgorithmType ? (
            <span style={{ fontSize: 14, color: 'var(--text-2)', whiteSpace: 'nowrap' }}>
              {TYPE_ICON[selectedAlgorithmType]} {t(TYPE_LABEL_KEY[selectedAlgorithmType])}
            </span>
          ) : undefined}
          onBack={handleBack}
          onEdit={() => {
            const p = new URLSearchParams(searchParams)
            p.delete('mode')
            navigate(`/promotion-algorithm-add?${p.toString()}`)
          }}
          menuKey="promotion-algorithm"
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
              }}>{t('common:back')}</Button>
            <div style={{ width: 1, height: 20, background: '#E8E8E8' }} />
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: 'var(--info)' }}>
                {isEditMode ? t('recommend.editAlgo') : t('recommend.addAlgo')}
              </h2>
              {selectedAlgorithmType && (
                <span style={{ fontSize: 14, color: 'var(--text-2)' }}>
                  {TYPE_ICON[selectedAlgorithmType]} {t(TYPE_LABEL_KEY[selectedAlgorithmType])}
                </span>
              )}
            </div>
          </div>
        </div>
      </div>
      )}

      {isTrafficAlgorithm && trafficForm.loadState === 'error' && (
        <Alert type="error" showIcon style={{ marginBottom: 16 }}
          message="投流配置加载失败，已禁止保存，避免覆盖原配置"
          description={trafficForm.loadError}
          action={<Button onClick={trafficForm.retry}>重试</Button>}
        />
      )}
      {isTrafficAlgorithm && trafficForm.loadState === 'loading' && (
        <div role="status" style={{ padding: 16 }}><Spin size="small" /> 正在加载投流配置…</div>
      )}
      <Form
        form={form}
        layout="vertical"
        disabled={isDetailMode || (isTrafficAlgorithm && (trafficForm.loadState !== 'ready' || trafficForm.saving))}
        onValuesChange={isTrafficAlgorithm ? trafficForm.clearErrors : undefined}
        initialValues={{
          presaleMode: 'rolling',
          continuousPurchase: 'notSupport',
          merchantLimit: 'unlimited',
          regionLimit: 'limited',
          merchantExposureStrategy: 'random',
          ...(isTrafficAlgorithm ? TRAFFIC_DEFAULTS : {}),
        }}
      >
      {/* 算法基础定义区域：全广告类型统一模块名；i18n 键待第二阶段补齐（recommend.basicAttributes）。 */}
      <AlgorithmSection title="基礎信息" icon={<AppstoreOutlined />} tone="info">
        <div className="algorithm-fields">
          <Form.Item
            label={t('recommend.algoName')}
            name="name"
            rules={[{ required: true, message: t('recommend.algoNamePh') }]}
            style={{ marginBottom: 0 }}
          >
            <Input placeholder={t('recommend.algoNamePh')} />
          </Form.Item>

          <Form.Item
            label={t('common:brand')}
            name="brand"
            rules={[{ required: true, message: t('common:selectBrand') }]}
            style={{ marginBottom: 0 }}
          >
            <Select
              placeholder={t('common:selectBrand')}
              options={tAppOptions}
              disabled={isEditMode || isDetailMode}
            />
          </Form.Item>
        </div>
      </AlgorithmSection>

      {/* 算法参数区域 */}
      {isTrafficAlgorithm ? (
        <TrafficAlgorithmConfig form={form} readOnly={isDetailMode} errors={trafficForm.errors}
          businessTab={businessTab} target={trafficTarget}
          onPanorama={trafficForm.loadState === 'ready' ? setTrafficPanoramaValues : undefined} />
      ) : selectedAlgorithmType === AlgorithmType.ORGANIC_TRAFFIC ? (
        /* 外卖自然流量沿用全局 4 维度评分；团购自然流量使用本算法独立计分（编辑器分步接入，本步先落维度与业务范围） */
        isGroupBuyOrganic ? (
          <AlgorithmSection title={t('algorithm.organicScoringSection')} icon={<AppstoreOutlined />} tone="strategy" readOnly={isDetailMode}>
            {/* 门店与商品复用界面但使用独立目录；切换对象时重建编辑器，不复用未保存的面板草稿。 */}
            <GroupBuyOrganicScoreConfig key={organicTarget} target={organicTarget === 2 ? 'product' : 'store'}
              readOnly={isDetailMode} value={organicScoring} onChange={setOrganicScoring} />
          </AlgorithmSection>
        ) : (
          <OrganicTrafficScoreConfig readOnly={isDetailMode} brand={selectedBrand} />
        )
      ) : (selectedAlgorithmType === AlgorithmType.INVINCIBLE_STAR || selectedAlgorithmType === AlgorithmType.HOT_REVIVE_AD || selectedAlgorithmType === AlgorithmType.NEW_STORE_AD || selectedAlgorithmType === AlgorithmType.EXCLUSIVE_MERCHANT || selectedAlgorithmType === AlgorithmType.POPULAR_MERCHANT_KA || selectedAlgorithmType === AlgorithmType.BRAND_MERCHANT || selectedAlgorithmType === AlgorithmType.GUESS_YOU_LIKE || selectedAlgorithmType === AlgorithmType.GOLDEN_SIGNBOARD) ? (
        <div className="algorithm-form__parameters">


          {/* ===== 人氣商家：商家展示樣式 + 數據一致性校驗 ===== */}
          {selectedAlgorithmType === AlgorithmType.POPULAR_MERCHANT_KA && (
            <>
            {/* 數據一致性校驗定時器 */}
            <AlgorithmSection title={t('recommend.verifyDataConsistency')}>
              <ConsistencyCheckField readOnly={isDetailMode} initialValue={5} />
            </AlgorithmSection>
            {/* 商家展示樣式配置 */}
            <AlgorithmSection title={t('recommend.merchantDisplayStyle')} icon={<AppstoreOutlined />} extra={<PopularLayoutPreviewModal />}>
              <p className="algorithm-form__hint">{t('recommend:merchantDisplayStyleHint')}</p>

              {/* 模式切換 */}
              <div style={{ display: 'flex', gap: 0, marginBottom: 14 }}>
                {([
                  { value: 'manual' as LayoutMode, labelKey: 'recommend:manualMode', descKey: 'recommend:manualModeDesc' },
                  { value: 'auto' as LayoutMode, labelKey: 'recommend:autoMode', descKey: 'recommend:autoModeDesc' },
                ]).map(m => (
                  <div key={m.value}
                    onClick={() => !isDetailMode && setLayoutMode(m.value)}
                    style={{
                      flex: 1, padding: '10px 14px', borderRadius: 8, cursor: isDetailMode ? 'default' : 'pointer',
                      border: layoutMode === m.value ? '1px solid var(--success)' : '1px solid var(--border-2)',
                      background: layoutMode === m.value ? 'var(--success-soft)' : 'var(--surface-3)',
                      transition: 'all 0.2s',
                    }}>
                    <div style={{ fontSize: 13, fontWeight: 600, color: layoutMode === m.value ? 'var(--success)' : 'var(--text-2)' }}>{t(m.labelKey)}</div>
                    <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 2 }}>{t(m.descKey)}</div>
                  </div>
                ))}
              </div>

              {/* ===== 指定模式 ===== */}
              {layoutMode === 'manual' && (
                <div style={{ background: 'var(--surface-3)', borderRadius: 8, border: '1px solid var(--border-2)', padding: '14px 16px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
                    <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-2)' }}>{t('recommend:manualRuleHint')}</span>
                    {!isDetailMode && (
                      <Button type="dashed" size="small" icon={<PlusOutlined style={{ fontSize: 11 }} />}
                        onClick={() => setManualRules(prev => [...prev, { id: ruleIdSeed++, position: 1, layout: 'grid' }])}
                        style={{ fontSize: 12, borderRadius: 4 }}
                      >{t('recommend:addRule')}</Button>
                    )}
                  </div>
                  {manualRules.length === 0 ? (
                    <div style={{ textAlign: 'center', padding: '16px 0', color: 'var(--text-4)', fontSize: 13 }}>
                      {t('recommend:noRulesSet')}
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {manualRules.map((rule) => (
                        <div key={rule.id} style={{
                          display: 'flex', alignItems: 'center', gap: 8,
                          background: 'var(--surface-2)', borderRadius: 6, padding: '8px 12px', border: '1px solid var(--border-2)',
                        }}>
                          <span style={{ fontSize: 13, color: 'var(--text-2)' }}>{t('recommend:nthMerchant')}</span>
                          <InputNumber min={1} max={999} value={rule.position} disabled={isDetailMode}
                            onChange={v => v && setManualRules(prev => prev.map(r => r.id === rule.id ? { ...r, position: v } : r))}
                            style={{ width: 60 }} size="small" />
                          <span style={{ fontSize: 13, color: 'var(--text-2)' }}>{t('recommend:merchantDisplay')}</span>
                          <Select value={rule.layout} disabled={isDetailMode} style={{ width: 170 }} size="small"
                            onChange={v => setManualRules(prev => prev.map(r => r.id === rule.id ? { ...r, layout: v } : r))}
                            options={POPULAR_LAYOUT_OPTIONS.filter(o => o.value !== 'small').map(o => ({ label: `${o.icon} ${t(o.labelKey)}`, value: o.value }))}
                          />
                          {!isDetailMode && (
                            <Button type="text" size="small" danger
                              onClick={() => setManualRules(prev => prev.filter(r => r.id !== rule.id))}
                              style={{ marginLeft: 'auto', width: 26, height: 26, padding: 0, borderRadius: 6, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12 }}
                            ><DeleteOutlined /></Button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* ===== 系統計算模式：有序閉環循環 ===== */}
              {layoutMode === 'auto' && (
                <div style={{ background: 'var(--surface-3)', borderRadius: 8, border: '1px solid var(--border-2)', padding: '14px 16px' }}>
                  <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-2)', marginBottom: 10, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <span>{t('recommend:cycleChainHint')}</span>
                    {!isDetailMode && (
                      <Button type="dashed" size="small" icon={<PlusOutlined style={{ fontSize: 11 }} />}
                        onClick={() => {
                          const used = new Set(autoLayouts.map(a => a.type))
                          const next = bigLayoutOptions.find(o => !used.has(o.value))
                          if (next) setAutoLayouts(prev => [...prev, { id: ruleIdSeed++, type: next.value, interval: 3 }])
                        }}
                        disabled={autoLayouts.length >= bigLayoutOptions.length}
                        style={{ fontSize: 12, borderRadius: 4 }}
                      >{t('recommend:addStyle')}</Button>
                    )}
                  </div>

                  {autoLayouts.length === 0 ? (
                    <div style={{ textAlign: 'center', padding: '16px 0', color: 'var(--text-4)', fontSize: 13 }}>
                      {t('recommend:noStylesAdded')}
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 0 }}>
                      {autoLayouts.map((item, idx) => {
                        const opt = POPULAR_LAYOUT_OPTIONS.find(o => o.value === item.type)!
                        return (
                          <div key={item.id}>
                            {/* 連接線 */}
                            {idx > 0 && (
                              <div style={{ display: 'flex', alignItems: 'center', paddingLeft: 20, height: 18 }}>
                                <div style={{ width: 1, height: '100%', background: '#d9d9d9' }} />
                              </div>
                            )}
                            <div style={{
                              display: 'flex', alignItems: 'center', gap: 10,
                              background: 'var(--surface-2)', borderRadius: 8, padding: '10px 14px',
                              border: `1px solid ${opt.color}33`,
                            }}>
                              {/* 序號 */}
                              <div style={{
                                width: 24, height: 24, borderRadius: '50%', flexShrink: 0,
                                background: opt.color, color: '#fff',
                                display: 'flex', alignItems: 'center', justifyContent: 'center',
                                fontSize: 12, fontWeight: 700,
                              }}>{idx + 1}</div>
                              {/* 樣式選擇 */}
                              <Select value={item.type} disabled={isDetailMode} style={{ width: 170 }} size="small"
                                onChange={v => setAutoLayouts(prev => prev.map(a => a.id === item.id ? { ...a, type: v } : a))}
                                options={bigLayoutOptions.map(o => ({ label: `${o.icon} ${t(o.labelKey)}`, value: o.value }))}
                              />
                              <span style={{ fontSize: 13, color: 'var(--text-2)' }}>{t('recommend:afterAppear')}</span>
                              <InputNumber min={1} max={999} value={item.interval} disabled={isDetailMode}
                                onChange={v => v && setAutoLayouts(prev => prev.map(a => a.id === item.id ? { ...a, interval: v } : a))}
                                style={{ width: 60 }} size="small" />
                              <span style={{ fontSize: 13, color: 'var(--text-2)' }}>{t('recommend:merchantsBeforeNext')}</span>
                              {!isDetailMode && (
                                <Button type="text" size="small" danger
                                  onClick={() => setAutoLayouts(prev => prev.filter(a => a.id !== item.id))}
                                  style={{ marginLeft: 'auto', width: 26, height: 26, padding: 0, borderRadius: 6, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12 }}
                                ><DeleteOutlined /></Button>
                              )}
                            </div>
                          </div>
                        )
                      })}
                      {/* 閉環指示 */}
                      {autoLayouts.length > 1 && (
                        <>
                          <div style={{ display: 'flex', alignItems: 'center', paddingLeft: 20, height: 18 }}>
                            <div style={{ width: 1, height: '100%', background: '#d9d9d9' }} />
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, paddingLeft: 4, fontSize: 12, color: 'var(--text-3)', fontStyle: 'italic' }}>
                            <span style={{ fontSize: 14 }}>↻</span>
                            {t('recommend:cycleLoopHint', { count: autoLayouts.length + 1, total: autoLayouts.reduce((s, a) => s + a.interval, 0) })}
                          </div>
                        </>
                      )}
                    </div>
                  )}
                </div>
              )}
            </AlgorithmSection>
            </>
          )}

          {/* ===== 金字招牌：標籤配置（固定 7 個標籤 Tab + 各標籤獨立條件） ===== */}
          {selectedAlgorithmType === AlgorithmType.GOLDEN_SIGNBOARD && (
            <AlgorithmSection title={t('recommend.algoParams')}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14 }}>
              <div style={{ width: 6, height: 6, borderRadius: '50%', background: 'var(--brand)' }} />
              <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-1)' }}>招牌標籤配置</span>
              <HelpPopover
                ariaLabel="金字招牌標籤配置與全量文案說明"
                title="📝 標籤配置與全量文案"
                placement="right"
                width={720}
                content={
                  <div style={{ fontSize: 12, lineHeight: 1.9, maxHeight: '62vh', overflowY: 'auto', paddingRight: 4 }}>
                    <div style={{ fontWeight: 600, marginBottom: 4, color: 'var(--brand)' }}>🔑 標籤分類與場景：</div>
                    <div style={{ color: 'var(--text-2)', marginBottom: 10 }}>
                      對比類標籤（熱門/人氣/銷量/好評/復購）：每個標籤可同時配置「全澳對比」「全澳品類對比」「商圈對比」「商圈品類對比」四個場景<br />
                      ・各場景獨立啟用，場景內支持多條件組合（且/或關係）<br />
                      ・場景決定對比範圍，同一標籤的不同場景在購買時互斥<br />
                      ・商家只能購買達到條件的場景標籤<br />
                      統計類標籤（收藏/顧客數）：統計全量數據門檻，不劃分場景
                    </div>
                    <SignboardCopyReference />
                    <div style={{ fontWeight: 600, marginTop: 10, marginBottom: 4, color: 'var(--text-1)' }}>💡 人數說明：</div>
                    <div style={{ color: 'var(--text-2)' }}>
                      ❤️ 收藏 和 👥 顧客數 文案中展示的{`{人數}`}是店鋪實際數據，配置的資格條件僅為門檻值（如配置 ≥1000人，實際展示該店鋪真實的收藏/顧客人數）
                    </div>
                    <div style={{ fontWeight: 600, marginTop: 8, marginBottom: 4, color: 'var(--text-1)' }}>📊 數據來源：</div>
                    <div style={{ color: 'var(--text-2)' }}>
                      📈 月訂單量、月訪問量、月復購率、月好評率 → 取上月統計<br />
                      ❤️ 門店收藏 → 累積數據（實時累計）<br />
                      👥 顧客數 → 基於昨天最新數據，每一天都會重新計算
                    </div>
                  </div>
                }
              />
              <span style={{ fontSize: 12, color: 'var(--text-3)' }}>點擊標籤直接配置，開啟場景即自動啟用</span>
            </div>

            {/* 標籤 Tab 欄：對比類標籤（按場景配置） + 統計類標籤（全量門檻） */}
            {(() => {
              const renderTab = (opt: typeof SIGNBOARD_LABEL_OPTIONS[number]) => {
                const isActive = activeSignboardTab === opt.value
                const isEnabled = signboardEnabledLabels[opt.value] ?? false
                const configured = isLabelConfigured(opt.value)
                return (
                  <button key={opt.value} type="button" className="algorithm-form__choice"
                    aria-pressed={isActive} onClick={() => setActiveSignboardTab(opt.value)}
                    style={{
                      padding: '6px 14px', borderRadius: 6, cursor: 'pointer',
                      border: '1px solid',
                      borderColor: isActive ? 'var(--brand)' : 'var(--border-2)',
                      background: isActive ? 'var(--warning-soft)' : 'var(--surface-2)',
                      boxShadow: isActive ? '0 0 0 1px var(--brand)' : 'none',
                      transition: 'all 0.2s', display: 'flex', alignItems: 'center', gap: 5,
                      opacity: isEnabled ? 1 : 0.5,
                    }}>
                    <span style={{ fontSize: 14 }}>{opt.icon}</span>
                    <span style={{ fontSize: 12, fontWeight: isActive ? 600 : 400, color: isActive ? 'var(--brand)' : 'var(--text-2)' }}>{opt.label}</span>
                    {configured && <span style={{ fontSize: 10, color: '#fff', background: '#52C41A', borderRadius: 3, padding: '0 4px', lineHeight: '16px', fontWeight: 600 }}>已配置</span>}
                  </button>
                )
              }
              return (
                <div style={{ marginBottom: 16 }}>
                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
                    <span style={{ fontSize: 12, color: 'var(--text-3)', lineHeight: '30px', flexShrink: 0 }}>對比類標籤</span>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', flex: 1 }}>
                      {SIGNBOARD_LABEL_OPTIONS.filter(o => COMPARISON_LABELS.includes(o.value)).map(renderTab)}
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10, marginTop: 8 }}>
                    <span style={{ fontSize: 12, color: 'var(--text-3)', lineHeight: '30px', flexShrink: 0 }}>統計類標籤</span>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', flex: 1 }}>
                      {SIGNBOARD_LABEL_OPTIONS.filter(o => AGGREGATE_LABELS.includes(o.value)).map(renderTab)}
                    </div>
                  </div>
                </div>
              )
            })()}

            {/* 當前標籤的條件編輯區：對比類→四場景；統計類→全量門檻 */}
            {(() => {
              const activeLabelCfg = SIGNBOARD_LABEL_OPTIONS.find(o => o.value === activeSignboardTab)
              const isComparison = COMPARISON_LABELS.includes(activeSignboardTab)
              /** 條件列表渲染：條件行 + 且/或切換 + 添加按鈕（場景/統計類共用） */
              const renderConditionList = (opts: {
                conditions: QualificationCondition[]
                scenario?: SignboardScenario  // 對比類場景（限定範圍枚舉）；undefined = 統計類門檻樣式
                onUpdate: (condId: number, patch: Partial<QualificationCondition>) => void
                onRemove: (condId: number) => void
                onAdd: () => void
                showAddButton?: boolean  // 是否顯示「添加條件」按鈕，統計類標籤設為 false
              }) => {
                const scenarioKey = opts.scenario
                const scopeOptions = scenarioKey ? SCOPE_OPTIONS.find(o => o.value === scenarioScope(scenarioKey)) : undefined
                const showAdd = opts.showAddButton ?? true
                return (
                  <>
                    {opts.conditions.map((cond, condIdx) => (
                      <div key={cond.id}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <span style={{ fontSize: 12, color: 'var(--text-3)', minWidth: 46, flexShrink: 0 }}>條件{condIdx + 1}</span>
                          {opts.scenario ? (
                            <>
                              {isDetailMode ? (
                                <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-1)' }}>{METRIC_OPTIONS.find(m => m.value === cond.metric)?.label || cond.metric}</span>
                              ) : (
                                <Select value={cond.metric} onChange={v => opts.onUpdate(cond.id, metricChangePatch(v))}
                                  style={{ width: 120 }} options={METRIC_OPTIONS} />
                              )}
                              <span style={{ fontSize: 13, color: 'var(--text-2)' }}>超過</span>
                              {isDetailMode ? (
                                <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-2)' }}>{SCOPE_OPTIONS.find(o => o.value === cond.scope)?.label || cond.scope}</span>
                              ) : (
                                <span style={{ display: 'inline-flex', alignItems: 'center', minWidth: 150, padding: '4px 11px', border: '1px solid var(--border-2)', borderRadius: 6, background: 'var(--surface-1)', color: 'var(--text-2)', fontSize: 13 }}>
                                  {scopeOptions?.label || scenarioScope(opts.scenario)}
                                </span>
                              )}
                              {isDetailMode ? (
                                <>
                                  <span style={{ fontSize: 13, color: 'var(--text-2)' }}>前</span>
                                  <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-1)' }}>{cond.value ?? '-'}</span>
                                  <span style={{ fontSize: 13, color: 'var(--text-2)' }}>{cond.comparison === 'percentage' ? '%' : '名'}的商家</span>
                                </>
                              ) : (
                                <>
                                  <Select value={cond.comparison} onChange={v => opts.onUpdate(cond.id, { comparison: v })}
                                    style={{ width: 110 }}
                                    options={[{ label: '百分比', value: 'percentage' }, { label: '排名', value: 'ranking' }]} />
                                  <span style={{ fontSize: 13, color: 'var(--text-2)' }}>前</span>
                                  <InputNumber value={cond.value}
                                    onChange={v => opts.onUpdate(cond.id, { value: v ?? undefined })}
                                    min={1}
                                    max={cond.comparison === 'percentage' ? 100 : 9999}
                                    placeholder="數值"
                                    addonAfter={cond.comparison === 'percentage' ? '%' : '名'}
                                    style={{ width: 150 }} />
                                  <span style={{ fontSize: 13, color: 'var(--text-2)' }}>的商家</span>
                                </>
                              )}
                            </>
                          ) : (
                            <>
                              {/* 統計類：固定指標 + 門檻樣式 */}
                              <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-1)' }}>{METRIC_OPTIONS.find(m => m.value === cond.metric)?.label || cond.metric}</span>
                              {cond.metric === 'monthlyCustomers' && (
                                <>
                                  <span style={{ fontSize: 13, color: 'var(--text-2)' }}>統計週期 近</span>
                                  {isDetailMode ? (
                                    <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-1)' }}>{cond.period ?? '-'}</span>
                                  ) : (
                                    <InputNumber value={cond.period}
                                      onChange={v => opts.onUpdate(cond.id, { period: v ?? undefined })}
                                      min={1} placeholder="天數"
                                      addonAfter="天" style={{ width: 130 }} />
                                  )}
                                  <span style={{ fontSize: 13, color: 'var(--text-2)' }}>天，</span>
                                </>
                              )}
                              <span style={{ fontSize: 13, color: 'var(--text-2)' }}>人數 ≥</span>
                              {isDetailMode ? (
                                <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-1)' }}>{cond.value ?? '-'}</span>
                              ) : (
                                <InputNumber value={cond.value}
                                  onChange={v => opts.onUpdate(cond.id, { value: v ?? undefined })}
                                  min={1} placeholder="人數"
                                  addonAfter="人" style={{ width: 150 }} />
                              )}
                              <span style={{ fontSize: 13, color: 'var(--text-2)' }}>人</span>
                            </>
                          )}
                          {!isDetailMode && (
                            <Tooltip title={opts.conditions.length <= 1 ? '至少保留一個條件' : undefined}>
                              <Button type="link" danger size="small" style={{ padding: '0 4px', fontSize: 12 }}
                                disabled={opts.conditions.length <= 1}
                                onClick={() => opts.onRemove(cond.id)}>刪除</Button>
                            </Tooltip>
                          )}
                        </div>

                        {condIdx < opts.conditions.length - 1 && (
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8, margin: '8px 0 8px 46px' }}>
                            <div style={{ width: 20, borderTop: '1px dashed var(--border-3)' }} />
                            <Tooltip title="點擊切換條件關係：且↔或">
                              <div
                                onClick={() => !isDetailMode && opts.onUpdate(cond.id, { nextOperator: cond.nextOperator === 'and' ? 'or' : 'and' })}
                                style={{
                                  padding: '2px 12px', borderRadius: 12, fontSize: 12, fontWeight: 600,
                                  cursor: isDetailMode ? 'default' : 'pointer',
                                  transition: 'all 0.2s',
                                  background: cond.nextOperator === 'or' ? 'var(--info-soft)' : 'var(--success-soft)',
                                  color: cond.nextOperator === 'or' ? 'var(--info)' : 'var(--success)',
                                  border: cond.nextOperator === 'or' ? '1px solid var(--info-border)' : '1px solid var(--success-border)',
                                }}>
                                {cond.nextOperator === 'or' ? '或' : '且'}
                              </div>
                            </Tooltip>
                            <div style={{ flex: 1, borderTop: '1px dashed var(--border-3)' }} />
                          </div>
                        )}
                      </div>
                    ))}
                    {!isDetailMode && showAdd && (
                      <Button type="dashed" icon={<PlusOutlined />} onClick={opts.onAdd}
                        style={{ marginTop: 12, width: '100%', fontSize: 13, borderRadius: 6, color: 'var(--brand)', borderColor: 'var(--brand)' }}>
                        添加條件
                      </Button>
                    )}
                  </>
                )
              }

              /* ===== 對比類標籤：地理範圍 → 商家/品類子場景 ===== */
              if (isComparison) {
                const sc = scenarioConfigs[activeSignboardTab]
                const scenarioGroups = [
                  { key: 'allMacau', label: '全澳範圍', icon: '🌏', desc: '與全澳商家比較', scenarios: ['allMacau', 'allMacauCategory'] },
                  { key: 'district', label: '商圈範圍', icon: '🏙️', desc: '與門店所在商圈商家比較', scenarios: ['district', 'districtCategory'] },
                ] as const
                const activeGroup = scenarioGroups.find(group => group.key === activeScenarioGroup) ?? scenarioGroups[0]
                const sceneCopy: Record<SignboardScenario, { title: string; desc: string; level: string }> = {
                  allMacau: { title: '全澳商家對比', desc: '全澳範圍內不限品類的所有商家排名', level: '基礎場景' },
                  allMacauCategory: { title: '全澳品類對比', desc: '全澳範圍內限定同一品類的商家排名', level: '品類細分' },
                  district: { title: '商圈商家對比', desc: '門店所在商圈內不限品類的所有商家排名', level: '基礎場景' },
                  districtCategory: { title: '商圈品類對比', desc: '門店所在商圈內限定同一品類的商家排名', level: '品類細分' },
                }
                const sceneState = (key: SignboardScenario) => {
                  const cfg = sc[key]
                  const configured = cfg.conditions.length > 0 && cfg.conditions.every(cond => cond.value !== undefined && cond.value !== null)
                  return {
                    cfg,
                    configured,
                    statusText: !cfg.enabled ? '未啟用' : configured ? '已配置' : '待配置',
                    statusColor: !cfg.enabled ? 'var(--text-3)' : configured ? 'var(--success)' : 'var(--danger)',
                  }
                }
                return (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                      <div>
                        <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-1)' }}>對比範圍</div>
                        <div style={{ marginTop: 3, fontSize: 12, color: 'var(--text-3)' }}>先選擇地理範圍，再配置商家對比或品類對比。</div>
                      </div>
                      <span style={{ padding: '2px 8px', borderRadius: 10, background: 'var(--surface-1)', color: 'var(--text-3)', fontSize: 11 }}>同標籤的不同場景在購買時互斥</span>
                    </div>

                    <div role="tablist" aria-label="選擇地理範圍" style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8, padding: 4, border: '1px solid var(--border-2)', borderRadius: 10, background: 'var(--surface-1)' }}>
                      {scenarioGroups.map(group => {
                        const active = group.key === activeGroup.key
                        const enabledCount = group.scenarios.filter(key => sc[key].enabled).length
                        const conditionCount = group.scenarios.reduce((sum, key) => sum + sc[key].conditions.length, 0)
                        return (
                          <button key={group.key} type="button" role="tab" aria-selected={active}
                            onClick={() => setActiveScenarioGroup(group.key)}
                            style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, padding: '10px 12px', border: `1px solid ${active ? 'var(--brand)' : 'transparent'}`, borderRadius: 8, background: active ? 'var(--surface-2)' : 'transparent', color: 'var(--text-1)', textAlign: 'left', cursor: 'pointer', boxShadow: active ? '0 2px 8px rgba(232, 114, 12, 0.10)' : 'none', transition: 'all 0.2s' }}>
                            <span style={{ display: 'flex', flex: 'none', alignItems: 'center', justifyContent: 'center', width: 30, height: 30, borderRadius: 7, background: active ? 'var(--warning-soft)' : 'var(--surface-3)', fontSize: 15 }}>{group.icon}</span>
                            <span style={{ display: 'flex', minWidth: 0, flex: 1, flexDirection: 'column', gap: 2 }}>
                              <span style={{ fontSize: 13, fontWeight: active ? 700 : 600, color: active ? 'var(--brand)' : 'var(--text-1)' }}>{group.label}</span>
                              <span style={{ overflow: 'hidden', color: 'var(--text-3)', fontSize: 11, textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{group.desc}</span>
                            </span>
                            <span style={{ display: 'flex', flex: 'none', flexDirection: 'column', alignItems: 'flex-end', gap: 2, color: 'var(--text-3)', fontSize: 10 }}>
                              <span>{enabledCount}/2 已啟用</span>
                              <span>{conditionCount} 個條件</span>
                            </span>
                          </button>
                        )
                      })}
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-1)' }}>{activeGroup.label} · 子場景</span>
                      <span style={{ flex: 1, height: 1, background: 'var(--border-2)' }} />
                      <span style={{ color: 'var(--text-3)', fontSize: 11 }}>品類對比是商家對比的細分子集</span>
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                      {activeGroup.scenarios.map(key => {
                        const def = SIGNBOARD_SCENARIOS.find(item => item.key === key)!
                        const copy = sceneCopy[key]
                        const state = sceneState(key)
                        return (
                          <div key={key} style={{ overflow: 'hidden', border: '1px solid var(--border-3)', borderLeft: `3px solid ${def.color}`, borderRadius: 10, background: 'var(--surface-2)', boxShadow: '0 2px 8px rgba(0, 0, 0, 0.03)' }}>
                            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10, padding: '14px 16px' }}>
                              <span style={{ display: 'flex', flex: 'none', alignItems: 'center', justifyContent: 'center', width: 30, height: 30, borderRadius: 7, background: def.bg, color: def.color, fontSize: 15 }}>{def.icon}</span>
                              <div style={{ minWidth: 0, flex: 1 }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                  <span style={{ color: 'var(--text-1)', fontSize: 14, fontWeight: 700 }}>{copy.title}</span>
                                  <span style={{ padding: '1px 6px', borderRadius: 8, background: key.includes('Category') ? 'var(--info-soft)' : 'var(--surface-1)', color: key.includes('Category') ? 'var(--info)' : 'var(--text-3)', fontSize: 10 }}>{copy.level}</span>
                                  <span style={{ padding: '1px 7px', borderRadius: 10, background: 'var(--surface-1)', color: 'var(--text-2)', fontSize: 11 }}>{state.cfg.conditions.length} 個條件</span>
                                  <span style={{ color: state.statusColor, fontSize: 11, fontWeight: 600 }}>{state.statusText}</span>
                                </div>
                                <div style={{ marginTop: 3, color: 'var(--text-3)', fontSize: 12, lineHeight: 1.6 }}>{copy.desc}</div>
                              </div>
                              {!isDetailMode && (
                                <Switch size="small" checked={state.cfg.enabled}
                                  onChange={checked => toggleScenarioEnabled(activeSignboardTab, key, checked)} />
                              )}
                            </div>

                            {state.cfg.enabled ? (
                              <div style={{ padding: '14px 16px 16px', borderTop: '1px solid var(--border-2)' }}>
                                {renderConditionList({
                                  conditions: state.cfg.conditions,
                                  scenario: key,
                                  onUpdate: (condId, patch) => updateScenarioCondition(activeSignboardTab, key, condId, patch),
                                  onRemove: condId => removeScenarioCondition(activeSignboardTab, key, condId),
                                  onAdd: () => addScenarioCondition(activeSignboardTab, key),
                                })}
                                <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 10, flexWrap: 'wrap' }}>
                                  <span style={{ fontSize: 12, color: 'var(--text-3)', flexShrink: 0 }}>文案規則：</span>
                                  <span style={{ fontSize: 11, color: 'var(--text-2)', background: 'var(--surface-1)', padding: '1px 8px', borderRadius: 4, border: '1px solid var(--border-3)', fontFamily: 'monospace' }}>
                                    {getLabelRuleTemplate(activeSignboardTab)}
                                  </span>
                                  <span style={{ fontSize: 12, color: 'var(--text-3)', flexShrink: 0 }}>預覽：</span>
                                  <span style={{ fontSize: 13, fontWeight: 600, color: def.color, background: def.bg, padding: '2px 10px', borderRadius: 6, border: `1px solid ${def.border}` }}>
                                    {generateScenarioPreview(activeSignboardTab, state.cfg.conditions)}
                                  </span>
                                </div>
                              </div>
                            ) : (
                              <div style={{ padding: '12px 16px', borderTop: '1px solid var(--border-2)', color: 'var(--text-4)', fontSize: 12 }}>
                                開啟後可配置「{copy.title}」資格條件。
                              </div>
                            )}
                          </div>
                        )
                      })}
                    </div>
                  </div>
                )
              }

              /* ===== 統計類標籤（收藏/顧客數）：全量數據門檻 ===== */
              const conditions = aggregateConditions[activeSignboardTab] || []
              return (
                <div style={{ border: '1px solid var(--border-3)', borderRadius: 8, background: 'var(--surface-2)', padding: '16px 20px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
                    <span style={{ fontSize: 14 }}>{activeLabelCfg?.icon}</span>
                    <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-1)' }}>{activeLabelCfg?.label}</span>
                    <span style={{ fontSize: 12, color: 'var(--text-3)' }}>統計全量數據門檻，不區分全澳/商圈</span>
                  </div>
                  {renderConditionList({
                    conditions,
                    onUpdate: updateAggregateCondition,
                    onRemove: removeAggregateCondition,
                    onAdd: addAggregateCondition,
                    showAddButton: false,
                  })}
                  {/* 文案規則 + 預覽文案 */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 10, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 12, color: 'var(--text-3)', flexShrink: 0 }}>文案規則：</span>
                    <span style={{ fontSize: 11, color: 'var(--text-2)', background: 'var(--surface-1)', padding: '1px 8px', borderRadius: 4, border: '1px solid var(--border-3)', fontFamily: 'monospace' }}>
                      {getLabelRuleTemplate(activeSignboardTab)}
                    </span>
                    <span style={{ fontSize: 12, color: 'var(--text-3)', flexShrink: 0 }}>預覽：</span>
                    <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--brand)', background: 'var(--warning-soft)', padding: '2px 10px', borderRadius: 6, border: '1px solid rgba(232,114,12,0.15)' }}>
                      {conditions[0] ? generatePreviewForCondition(activeSignboardTab, conditions[0]) : '—'}
                    </span>
                  </div>
                </div>
              )
            })()}
            </AlgorithmSection>
          )}

          {/* ===== 其他算法：商家資格與展示狀態 + 數據一致性校驗 ===== */}
          {selectedAlgorithmType !== AlgorithmType.POPULAR_MERCHANT_KA && selectedAlgorithmType !== AlgorithmType.GOLDEN_SIGNBOARD && (
            <AlgorithmSection title={t('recommend.merchantQualificationTitle', { defaultValue: '商家资格与展示状态' })} icon={<ShopOutlined />} tone="info"
              extra={<span style={{ color: 'var(--text-3)', fontSize: 12 }}>{t('recommend.merchantQualificationHint', { defaultValue: '按状态控制可推荐商家；强制状态不可开启。当前记录配置意图，执行端待接入。' })}</span>}>
              <MerchantStatusFields readOnly={isDetailMode} initializeOpen />
              <ConsistencyCheckField readOnly={isDetailMode} />
            </AlgorithmSection>
          )}

          {/* ===== 猜你喜歡：用戶興趣得分規則 ===== */}
          {selectedAlgorithmType === AlgorithmType.GUESS_YOU_LIKE && (
            <AlgorithmSection title={t('recommend:userInterestScoreRules')}>
              <div style={{ fontSize: 12, color: 'var(--text-3)', marginBottom: 14 }}>
                {t('recommend:userInterestScoreHint')}
              </div>
          
              <div className="algorithm-fields">
                <Form.Item name="favoriteScore" label={t('recommend:favoriteStoreScore')} initialValue={5}>
                  <InputNumber min={1} max={100} precision={0} suffix={t('recommend:scoreUnit')} disabled />
                </Form.Item>
                <Form.Item name="orderScore" label={t('recommend:orderStoreScore')} initialValue={10}>
                  <InputNumber min={1} max={100} precision={0} suffix={t('recommend:scoreUnit')} disabled />
                </Form.Item>
                <Form.Item name="scoreValidDays" label={t('recommend:scoreValidDaysLabel')} initialValue={30}
                  rules={[{ required: true, message: t('recommend:inputRequired') }]} extra={t('recommend:scoreValidHint')}>
                  <InputNumber min={1} max={365} precision={0} suffix={t('recommend:dayUnit')} disabled={isDetailMode} />
                </Form.Item>
              </div>
              <p className="algorithm-form__hint">{t('recommend:dataSourceBizConfig')}</p>
            </AlgorithmSection>
          )}

          {/* ===== 猜你喜歡：推送規則 ===== */}
          {selectedAlgorithmType === AlgorithmType.GUESS_YOU_LIKE && (
            <AlgorithmSection title={t('recommend:pushRules')}>
              <div style={{ fontSize: 12, color: 'var(--text-3)', marginBottom: 14 }}>
                {t('recommend:pushRulesHint')}
              </div>
              <div className="algorithm-fields algorithm-fields--compact">
                <Form.Item name="pushThreshold" label={t('recommend:pushThresholdLabel')} initialValue={5}
                  rules={[{ required: true, message: t('recommend:inputRequired') }]} extra={t('recommend:pushToWaterfall')}>
                  <InputNumber min={1} max={9999} precision={0} suffix={t('recommend:scoreUnit')} disabled={isDetailMode} />
                </Form.Item>
              </div>
              <p className="algorithm-form__hint">{t('recommend:belowThresholdHint')}</p>
            </AlgorithmSection>
          )}

          {/* ===== 猜你喜歡：算法策略（三種曝光方案可選） ===== */}
          {selectedAlgorithmType === AlgorithmType.GUESS_YOU_LIKE && (
            <AlgorithmSection title={t('recommend:algoStrategy')}>
              <div>
                <div className="algorithm-fields algorithm-fields--compact">
                  <Form.Item name="merchantExposureStrategy" label={t('recommend:merchantExposureLabel')}>
                    <Select
                      placeholder={t('recommend:selectPlaceholder')}
                      style={{ width: '100%', maxWidth: 360 }}
                      options={[
                        { label: t('recommend:roundRobinCalc'), value: 'random' },
                      ]}
                      disabled
                    />
                  </Form.Item>
                </div>

                {/* 輪詢計算說明 */}
                {merchantExposureStrategy === 'random' && (
                  <div className="algorithm-form__note">
                    <span style={{ fontSize: 13, color: 'var(--text-2)', lineHeight: '22px' }}>
                      {t('recommend:roundRobinStrategyDesc')}
                    </span>
                  </div>
                )}

                {/* 轮询计算口径与试算：合并为单一入口，按钮自动落到本模块标题行。 */}
                <RoundRobinTrial />
              </div>
            </AlgorithmSection>
          )}

          {/* 波浪計算（僅新店廣告） */}
          {selectedAlgorithmType === AlgorithmType.NEW_STORE_AD && (
            <div style={{ marginBottom: 16 }}>
              {/* 策略类型模块区域 */}
              <AlgorithmSection title={t('recommend:waveStrategyType')} extra={t('recommend:newStoreWaveWarning')}>

                {/* 默認參數說明 + 清空操作（緊鄰說明文字，便於發現） */}
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 13, color: 'var(--text-2)' }}>
                    {t('recommend:newStoreCycleDesc', { days: NEW_STORE_CYCLE_DAYS, interval: WAVE_INTERVAL_DAYS, nodes: waveNodes.length })}
                  </span>
                  <Button size="small" danger disabled={isDetailMode} onClick={handleClearWaveNodes}>{t('recommend:clearAll')}</Button>
                </div>

                {/* 波浪節點勾選矩陣：緊湊固定列寬 */}
                <div style={{ border: '1px solid var(--border-3)', borderRadius: 8, overflow: 'hidden', background: 'var(--surface-2)', width: 'fit-content' }}>
                  <div style={{
                    display: 'grid',
                    gridTemplateColumns: '90px repeat(3, 96px)',
                    background: 'var(--info-hover-tint)', borderBottom: '1px solid var(--info-hover-border)',
                    padding: '8px 16px', alignItems: 'center',
                  }}>
                    <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--info)' }}>{t('recommend:remainingDays')}</span>
                    {WAVE_RANGE_OPTIONS.map(opt => (
                      <span key={opt.value} style={{ fontSize: 13, fontWeight: 600, color: 'var(--info)', textAlign: 'center' }}>{t(opt.labelKey)}</span>
                    ))}
                  </div>
                  <div style={{ maxHeight: 360, overflowY: 'auto' }}>
                    {waveNodes.map((node, idx) => (
                      <div key={node.day} style={{
                        display: 'grid',
                        gridTemplateColumns: '90px repeat(3, 96px)',
                        padding: '6px 16px', alignItems: 'center',
                        borderBottom: idx < waveNodes.length - 1 ? '1px solid var(--border-2)' : 'none',
                        background: node.ranges.length > 0 ? '#fffcf5' : (idx % 2 === 0 ? 'var(--surface-2)' : 'var(--surface-3)'),
                        transition: 'background 0.2s',
                      }}>
                        <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-1)' }}>{node.day} {t('recommend:dayUnit')}</span>
                        {WAVE_RANGE_OPTIONS.map(opt => (
                          <div key={opt.value} style={{ textAlign: 'center' }}>
                            <Checkbox
                              checked={node.ranges.includes(opt.value)}
                              disabled={isDetailMode}
                              onChange={(e) => handleToggleWaveCell(idx, opt.value, e.target.checked)}
                            />
                          </div>
                        ))}
                      </div>
                    ))}
                  </div>
                </div>
                <div style={{ marginTop: 8, fontSize: 12, color: 'var(--text-3)' }}>
                  {t('recommend:waveHint')}
                </div>
              </AlgorithmSection>
            </div>
          )}

          {/* 配送範圍計算（僅盤活復蘇） - 5 個固定參數：專送/快送/遠程/跨橋/自取 */}
          {selectedAlgorithmType === AlgorithmType.HOT_REVIVE_AD && (
            <AlgorithmSection title={t('recommend:deliveryRangeCalc')}>
              <Checkbox.Group
                options={[
                  { label: t('recommend:rangeDedicated'), value: 'dedicated' },
                  { label: t('recommend:rangeFast'), value: 'fast' },
                  { label: t('recommend:rangeLong'), value: 'long' },
                  { label: t('recommend:crossBridge'), value: 'cross_bridge' },
                  { label: t('recommend:rangeSelfPickup'), value: 'self_pickup' },
                ]}
                value={reviveDeliveryRange}
                disabled={isDetailMode}
                onChange={(vals) => setReviveDeliveryRange(vals as string[])}
              />
            </AlgorithmSection>
          )}

          {/* 區域商家展示限制（盤活復蘇 / 無敵星星） */}
          {(selectedAlgorithmType === AlgorithmType.HOT_REVIVE_AD || selectedAlgorithmType === AlgorithmType.INVINCIBLE_STAR) && (
            /* 盤活復蘇/無敵星星：區域商家展示限制 */
              <AlgorithmSection title={t('recommend:algoStrategy')}>
                  <div>
                    <div className="algorithm-fields algorithm-fields--compact">
                      <Form.Item name="merchantExposureStrategy" label={t('recommend:merchantExposureLabel')}>
                        <Select
                          placeholder={t('recommend:selectPlaceholder')}
                          style={{ width: '100%', maxWidth: 360 }}
                          options={selectedAlgorithmType === AlgorithmType.INVINCIBLE_STAR ? [
                            { label: t('recommend:randomCalc'), value: 'random' },
                          ] : selectedAlgorithmType === AlgorithmType.HOT_REVIVE_AD ? [
                            { label: t('recommend:roundRobinCalc'), value: 'random' },
                          ] : [
                            { label: t('recommend:dimensionCalc'), value: 'merchant' },
                            { label: t('recommend:roundRobinCalc'), value: 'random' },
                          ]}
                          disabled={isDetailMode || selectedAlgorithmType === AlgorithmType.INVINCIBLE_STAR || selectedAlgorithmType === AlgorithmType.HOT_REVIVE_AD}
                        />
                      </Form.Item>
                    </div>

                      {/* 按轮询维度配置 */}
                      {merchantExposureStrategy === 'random' && (
                        <div className="algorithm-form__note">
                          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
                            <span style={{ fontSize: 13, color: 'var(--text-2)', lineHeight: '22px' }}>
                              {selectedAlgorithmType === AlgorithmType.INVINCIBLE_STAR
                                ? t('recommend:randomStrategyDesc')
                                : t('recommend:roundRobinStrategyDesc')}
                            </span>
                          </div>
                        </div>
                      )}

                      {/* 商家曝光策略无打分公式：合并为单一「算法口径与试算」入口（左公式与口径，右参数代入验算）。 */}
                      {selectedAlgorithmType === AlgorithmType.INVINCIBLE_STAR && <RandomExposureTrial />}
                      {selectedAlgorithmType === AlgorithmType.HOT_REVIVE_AD && <RoundRobinTrial />}

                      {/* 按商家维度配置 */}
                      {merchantExposureStrategy === 'merchant' && (
                        <div style={{ marginTop: 16, padding: '12px 16px', background: 'var(--surface-2)', border: '1px solid var(--border-3)', borderRadius: 6 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12 }}>
                            <span style={{ fontSize: 13, color: 'var(--text-2)', whiteSpace: 'nowrap' }}>
                              <span style={{ color: 'var(--info)', fontWeight: 600 }}>*</span> {t('recommend:dimensionLabel')}
                            </span>
                            {dimensionItems.length < DIMENSION_OPTIONS.length && (
                              <>
                                <Select
                                  placeholder={t('recommend:selectDimension')}
                                  style={{ width: 140, height: 28 }}
                                  size="small"
                                  value={selectedDimension}
                                  onChange={(val) => setSelectedDimension(val)}
                                  options={DIMENSION_OPTIONS.filter(o => !dimensionItems.find(d => d.type === o.value))}
                                  disabled={isDetailMode}
                                />
                                <Button
                                  type="dashed"
                                  size="small"
                                  icon={<PlusOutlined />}
                                  disabled={isDetailMode || !selectedDimension}
                                  onClick={() => {
                                    if (selectedDimension) {
                                      setDimensionItems([...dimensionItems, { id: Date.now().toString(), type: selectedDimension, weight: undefined }])
                                      setSelectedDimension(undefined)
                                    }
                                  }}
                                >
                                  {t('recommend:addDimension')}
                                </Button>
                                <span style={{ fontSize: 12, color: 'var(--text-3)', whiteSpace: 'nowrap' }}>{t('recommend:dimensionHint')}</span>
                              </>
                            )}
                          </div>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                            {dimensionItems.map((item, index) => {
                              const opt = DIMENSION_OPTIONS.find(o => o.value === item.type)
                              return (
                                <div key={item.id} style={{ display: 'flex', flexDirection: 'column', gap: 8, position: 'relative', padding: '10px 12px', background: 'var(--surface-3)', border: '1px solid var(--border-2)', borderRadius: 6 }}>
                                  {/* 第一行：参数名 + 描述 + 删除 */}
                                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                    <span style={{ fontSize: 13, color: 'var(--text-2)', fontWeight: 500, whiteSpace: 'nowrap' }}>{opt ? t(opt.labelKey) : ''}</span>
                                    {item.type === 'orderCompletion' ? (
                                      <span style={{ fontSize: 13, color: 'var(--text-3)', display: 'flex', alignItems: 'center', gap: 4 }}>
                                        {t('recommend:recentPrefix')}
                                        <InputNumber
                                          min={1}
                                          max={365}
                                          value={orderCompletionDays}
                                          onChange={(val) => setOrderCompletionDays(val ?? 30)}
                                          style={{ width: 64 }}
                                          size="small"
                                          disabled={isDetailMode}
                                        />
                                        {t('recommend:orderCompletionRatio')}
                                        <Popover
                                          trigger="click"
                                          placement="right"
                                          title={<span style={{ fontWeight: 600, color: 'var(--success)' }}>{t('recommend:bayesianTitle')}</span>}
                                          content={
                                            <div style={{ maxWidth: 280, fontSize: 12, lineHeight: '20px' }}>
                                              <div style={{ marginBottom: 6 }}>
                                                <strong>{t('recommend:bayesianFormula')}</strong> = (完成單數 + α) / (總單數 + β)
                                              </div>
                                              <div style={{ color: 'var(--text-2)' }}>
                                                {t('recommend:bayesianAlpha')}
                                                <br />
                                                {t('recommend:bayesianBeta')}
                                                <br />
                                                {t('recommend:bayesianEffect')}
                                                <br />
                                                {t('recommend:bayesianLargeVolume')}
                                              </div>
                                              <div style={{ marginTop: 8, padding: '6px 8px', background: 'var(--success-soft)', borderRadius: 4, color: 'var(--text-3)', fontSize: 11 }}>
                                                {t('recommend:bayesianExample1')}
                                                <br />
                                                {t('recommend:bayesianExample2')}
                                              </div>
                                            </div>
                                          }
                                        >
                                          <QuestionCircleOutlined style={{ color: 'var(--info)', cursor: 'pointer', fontSize: 14 }} />
                                        </Popover>
                                      </span>
                                    ) : item.type === 'distance' ? (
                                      <span style={{ fontSize: 13, color: 'var(--text-3)', display: 'flex', alignItems: 'center', gap: 4 }}>
                                        {opt ? t(opt.descKey) : ''}
                                        <Popover
                                          trigger="click"
                                          placement="right"
                                          title={<span style={{ fontWeight: 600, color: 'var(--purple)' }}>{t('recommend:distanceDecayTitle')}</span>}
                                          content={
                                            <div style={{ maxWidth: 280, fontSize: 12, lineHeight: '20px' }}>
                                              <div style={{ marginBottom: 6 }}>
                                                <strong>{t('recommend:distanceFormula')}</strong> = e<sup>-0.1 × 距離(km)</sup>
                                              </div>
                                              <div style={{ color: 'var(--text-2)' }}>
                                                {t('recommend:distanceNear')}
                                                <br />
                                                {t('recommend:distanceFar')}
                                                <br />
                                                {t('recommend:distanceCoeff')}
                                              </div>
                                              <div style={{ marginTop: 8, padding: '6px 8px', background: 'var(--purple-soft)', borderRadius: 4, color: 'var(--text-3)', fontSize: 11 }}>
                                                1km → 0.90 &nbsp; 3km → 0.74 &nbsp; 5km → 0.61
                                                <br />
                                                8km → 0.45 &nbsp; 15km → 0.22 &nbsp; 30km → 0.05
                                              </div>
                                            </div>
                                          }
                                        >
                                          <QuestionCircleOutlined style={{ color: 'var(--purple)', cursor: 'pointer', fontSize: 14 }} />
                                        </Popover>
                                      </span>
                                    ) : (
                                      <span style={{ fontSize: 13, color: 'var(--text-3)' }}>({opt ? t(opt.descKey) : ''})</span>
                                    )}
                                    {!isDetailMode && (
                                      <DeleteOutlined
                                        style={{ color: 'var(--danger)', fontSize: 16, cursor: 'pointer' }}
                                        onClick={() => setDimensionItems(dimensionItems.filter((_, i) => i !== index))}
                                      />
                                    )}
                                  </div>
                                  {/* 第二行：权重滑块 */}
                                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, paddingLeft: 0 }}>
                                    <span style={{ fontSize: 13, color: 'var(--text-2)', whiteSpace: 'nowrap' }}>{t('recommend:weightLabel')}</span>
                                    <div className="ws-wrapper">
                                      {/* 原生滑块 + 气泡 */}
                                      <div className="ws-slider-box">
                                        {/* 气泡 - 绝对定位在滑块上方 */}
                                        <div className="ws-tooltip" style={{ left: `${((item.weight ?? 1) - 1) / 9 * 100}%`, opacity: tooltipVisible[item.id] ? 1 : 0, transition: 'opacity 0.25s ease, left 0.25s ease-out', pointerEvents: 'none' }}>
                                          <div className="ws-tooltip-box">{item.weight ?? 1}</div>
                                          <div className="ws-tooltip-arrow" />
                                        </div>
                                        <div className="ws-rail">
                                          <div className="ws-fill" style={{ width: `${((item.weight ?? 1) - 1) / 9 * 100}%` }} />
                                        </div>
                                        <input
                                          type="range"
                                          className="ws-input"
                                          min={1}
                                          max={10}
                                          value={item.weight ?? 1}
                                          disabled={isDetailMode}
                                          onMouseDown={() => {
                                            if (hideTimerRef.current[item.id]) clearTimeout(hideTimerRef.current[item.id])
                                            setTooltipVisible(prev => ({ ...prev, [item.id]: true }))
                                          }}
                                          onMouseUp={() => {
                                            hideTimerRef.current[item.id] = setTimeout(() => {
                                              setTooltipVisible(prev => ({ ...prev, [item.id]: false }))
                                            }, 2000)
                                          }}
                                          onTouchStart={() => {
                                            if (hideTimerRef.current[item.id]) clearTimeout(hideTimerRef.current[item.id])
                                            setTooltipVisible(prev => ({ ...prev, [item.id]: true }))
                                          }}
                                          onTouchEnd={() => {
                                            hideTimerRef.current[item.id] = setTimeout(() => {
                                              setTooltipVisible(prev => ({ ...prev, [item.id]: false }))
                                            }, 2000)
                                          }}
                                          onChange={(e) => {
                                            const val = Number(e.target.value)
                                            const newItems = [...dimensionItems]
                                            newItems[index].weight = val
                                            setDimensionItems(newItems)
                                          }}
                                        />
                                      </div>
                                      {/* 刻度 */}
                                      <div className="ws-ticks">
                                        {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(n => (
                                          <div key={n} className="ws-tick">
                                            <div className={`ws-tick-bar ${n <= (item.weight ?? 1) ? 'on' : ''}`} />
                                            <span className={`ws-tick-num ${n === (item.weight ?? 1) ? 'on' : ''}`}>{n}</span>
                                          </div>
                                        ))}
                                      </div>
                                    </div>
                                  </div>
                                </div>
                              )
                            })}
                          </div>

                          {/* 计算公式 */}
                          <div style={{ marginTop: 16, padding: '10px 12px', background: '#f9f9f9', border: '1px solid #e8e8e8', borderRadius: 4, fontSize: 12, color: 'var(--text-2)', lineHeight: '20px' }}>
                            <div style={{ display: 'flex', gap: 24, marginBottom: 12 }}>
                              <div style={{ flex: 1 }}>
                                <div style={{ fontWeight: 600, marginBottom: 4, color: 'var(--info)' }}>{t('recommend:calcFormula')}</div>
                                <div>{t('recommend:finalScoreFormula')}</div>
                                <div style={{ marginTop: 4, color: 'var(--text-3)' }}>{t('recommend:supportScoreFormula')}</div>
                              </div>
                              <div style={{ flex: 1, borderLeft: '1px solid #e8e8e8', paddingLeft: 16 }}>
                                <div style={{ fontWeight: 600, marginBottom: 4, color: 'var(--success)' }}>{t('recommend:exampleTitle')}</div>
                                <div style={{ marginBottom: 8 }}>{t('recommend:exampleWeight')}</div>
                                <div style={{ display: 'flex', gap: 16 }}>
                                  <div style={{ flex: 1 }}>
                                    <div>{t('recommend:merchantA')}</div>
                                    <div style={{ color: 'var(--text-3)' }}>{t('recommend:merchantARate')}</div>
                                    <div style={{ color: 'var(--text-3)' }}>{t('recommend:merchantAScore')} <span style={{ color: 'var(--info)', fontWeight: 600 }}>9.58</span></div>
                                  </div>
                                  <div style={{ flex: 1 }}>
                                    <div>{t('recommend:merchantB')}</div>
                                    <div style={{ color: 'var(--text-3)' }}>{t('recommend:merchantBRate')}</div>
                                    <div style={{ color: 'var(--text-3)' }}>{t('recommend:merchantBScore')} <span style={{ color: 'var(--info)', fontWeight: 600 }}>7.7</span></div>
                                  </div>
                                </div>
                              </div>
                            </div>

                            {/* 曝光分配策略 */}
                            <div style={{ padding: '10px 12px', background: 'var(--warning-soft)', border: '1px solid var(--warning-border)', borderRadius: 4 }}>
                              <div style={{ fontWeight: 600, marginBottom: 8, color: 'var(--warning-deep)', fontSize: 12 }}>
                                {t('recommend:exposureStrategyTitle')}
                              </div>
                              <div style={{ fontSize: 12, color: 'var(--text-2)', marginBottom: 8 }}>
                                {t('recommend:exposureStrategyDesc')}
                              </div>
                              <div style={{ padding: '8px 10px', background: 'var(--surface-2)', border: '1px solid #e8e8e8', borderRadius: 4 }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                                  <span style={{ fontWeight: 600, color: 'var(--warning-deep)', fontSize: 12 }}>{t('recommend:allocationFormula')}</span>
                                  <span style={{ fontFamily: 'monospace', fontSize: 12 }}>P(商家i) = score_i / Σ(所有商家得分)</span>
                                  <Popover
                                    trigger="click"
                                    placement="right"
                                    title={<span style={{ fontWeight: 600, color: 'var(--warning-deep)' }}>{t('recommend:allocationExampleTitle')}</span>}
                                    content={
                                      <div style={{ maxWidth: 320, fontSize: 12 }}>
                                        <div style={{ color: 'var(--text-2)', marginBottom: 8 }}>
                                          {t('recommend:allocationExample5')}
                                        </div>
                                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
                                          {[
                                            { name: 'C', score: 10, color: '#1890ff' },
                                            { name: 'E', score: 9.5, color: '#722ed1' },
                                            { name: 'B', score: 7, color: '#52c41a' },
                                            { name: 'A', score: 6, color: '#fa8c16' },
                                            { name: 'D', score: 5, color: '#eb2f96' },
                                          ].map(m => (
                                            <div key={m.name} style={{ flex: '1 1 70px', padding: '4px 6px', background: 'var(--surface-3)', borderRadius: 4, border: '1px solid var(--border-2)', textAlign: 'center' }}>
                                              <div style={{ fontWeight: 600, color: m.color, fontSize: 12 }}>{t('recommend:merchantLabel')}{m.name}</div>
                                              <div style={{ fontSize: 10, color: 'var(--text-3)' }}>{t('recommend:scoreLabel')} {m.score}</div>
                                              <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-2)' }}>{(m.score / 37.5 * 100).toFixed(1)}%</div>
                                            </div>
                                          ))}
                                        </div>
                                        <div style={{ fontSize: 11, color: 'var(--text-3)', lineHeight: '18px', padding: '4px 6px', background: 'var(--success-soft)', borderRadius: 4 }}>
                                          {t('recommend:longTermEffect')}
                                        </div>
                                      </div>
                                    }
                                  >
                                    <QuestionCircleOutlined style={{ color: 'var(--warning-deep)', cursor: 'pointer', fontSize: 13 }} />
                                  </Popover>
                                </div>
                              </div>
                            </div>
                          </div>
                        </div>
                      )}
                  </div>
              </AlgorithmSection>
          )}

          {/* ===== 聯盟商家：計算訂單類型（獨立模塊） ===== */}
          {selectedAlgorithmType === AlgorithmType.EXCLUSIVE_MERCHANT && (
            <AlgorithmSection title={t('recommend:storeLevelBlockOrders')} icon={<ShopOutlined />}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 13, color: 'var(--text-2)', minWidth: 96, textAlign: 'right', flexShrink: 0 }}>{t('recommend:calcOrderType')}</span>
                <Form.Item name="orderTypeDelivery" noStyle valuePropName="checked">
                  <Checkbox disabled={isDetailMode}>{t('recommend:deliveryOrder')}</Checkbox>
                </Form.Item>
                <Form.Item name="orderTypePickup" noStyle valuePropName="checked">
                  <Checkbox disabled={isDetailMode}>{t('recommend:pickupOrder')}</Checkbox>
                </Form.Item>
                <span style={{ fontSize: 12, color: 'var(--text-3)' }}>
                  {t('recommend:orderTypeHint')}
                </span>
              </div>
              {/* 店鋪等級保障單量配置（樣式與品牌商家店鋪等級配置保持一致） */}
              <div>
                <div style={{ fontSize: 12, color: 'var(--text-3)', marginBottom: 12 }}>
                  {t('recommend:storeLevelBlockHint')}
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: 12 }}>
                  {STORE_LEVEL_BLOCK_OPTIONS.map(({ level, labelKey, color, defaultOrders }) => (
                    <div key={level} style={{
                      background: 'var(--surface-2)',
                      border: `1px solid ${color}33`,
                      borderTop: `3px solid ${color}`,
                      borderRadius: 8,
                      padding: '12px 12px 14px',
                      textAlign: 'center',
                      boxShadow: '0 2px 8px rgba(0,0,0,0.04)',
                    }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 10 }}>
                        <span style={{
                          padding: '0 12px', height: 24, lineHeight: '24px', borderRadius: 12,
                          fontSize: 13, fontWeight: 700, color: '#fff',
                          background: color, display: 'inline-block', whiteSpace: 'nowrap',
                        }}>{t(labelKey)}</span>
                      </div>
                      <Form.Item name={['levelBlockOrders', level]} noStyle initialValue={defaultOrders}>
                        <InputNumber
                          min={1}
                          precision={0}
                          style={{ width: '100%' }}
                          suffix={t('recommend:unitOrder')}
                          disabled={isDetailMode}
                        />
                      </Form.Item>
                    </div>
                  ))}
                </div>
              </div>
            </AlgorithmSection>
          )}

          {/* ===== 聯盟商家：算法策略（獨立模塊，與盤活復蘇/無敵星星互不影響） ===== */}
          {selectedAlgorithmType === AlgorithmType.EXCLUSIVE_MERCHANT && (
              <AlgorithmSection title={t('recommend:algoStrategy')}>
                  <div>
                    <div className="algorithm-fields algorithm-fields--compact">
                      <Form.Item name="merchantExposureStrategy" label={t('recommend:merchantExposureLabel')}>
                        <Select
                          placeholder={t('recommend:selectPlaceholder')}
                          style={{ width: '100%', maxWidth: 360 }}
                          options={[
                            { label: t('recommend:roundRobinCalc'), value: 'random' },
                          ]}
                          disabled
                        />
                      </Form.Item>
                    </div>

                      {/* 按轮询维度配置 */}
                      {merchantExposureStrategy === 'random' && (
                        <div className="algorithm-form__note">
                          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
                            <span style={{ fontSize: 13, color: 'var(--text-2)', lineHeight: '22px' }}>
                              {t('recommend:roundRobinStrategyDesc')}
                            </span>
                          </div>
                        </div>
                      )}
                      {/* 轮询计算口径与试算：合并为单一入口，按钮自动落到本模块标题行。 */}
                      <RoundRobinTrial />
                  </div>
              </AlgorithmSection>
          )}

          {/* ===== 品牌商家(KA)：流量曝光保障（獨立模塊，互不影響） ===== */}
          {selectedAlgorithmType === AlgorithmType.BRAND_MERCHANT && (
            <AlgorithmSection title={t('recommend:storeLevelTraffic')} icon={<ShopOutlined />} extra={t('recommend:byStoreLevelConfig')}>
              <div>
                <div className="algorithm-form__hint">
                  {t('recommend:storeLevelTrafficHint')}
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: 12 }}>
                  {STORE_LEVEL_BLOCK_OPTIONS.map(({ level, labelKey, color, defaultOrders }) => (
                    <div key={level} style={{
                      background: 'var(--surface-2)',
                      border: `1px solid ${color}33`,
                      borderTop: `3px solid ${color}`,
                      borderRadius: 8,
                      padding: '12px 12px 14px',
                      textAlign: 'center',
                      boxShadow: '0 2px 8px rgba(0,0,0,0.04)',
                    }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 10 }}>
                        <span style={{
                          padding: '0 12px', height: 24, lineHeight: '24px', borderRadius: 12,
                          fontSize: 13, fontWeight: 700, color: '#fff',
                          background: color, display: 'inline-block', whiteSpace: 'nowrap',
                        }}>{t(labelKey)}</span>
                      </div>
                      <Form.Item name={['brandLevelTraffic', level]} noStyle initialValue={defaultOrders * 100}>
                        <InputNumber
                          min={1}
                          precision={0}
                          style={{ width: '100%' }}
                          suffix={t('recommend:unitTimes')}
                          disabled={isDetailMode}
                        />
                      </Form.Item>
                    </div>
                  ))}
                </div>
              </div>
            </AlgorithmSection>
          )}

          {/* ===== 品牌商家(KA)：算法策略（獨立模塊，複製自聯盟商家，互不影響） ===== */}
          {selectedAlgorithmType === AlgorithmType.BRAND_MERCHANT && (
              <AlgorithmSection title={t('recommend:algoStrategy')}>
                  <div>
                    <div className="algorithm-fields algorithm-fields--compact">
                      <Form.Item name="merchantExposureStrategy" label={t('recommend:merchantExposureLabel')}>
                        <Select
                          placeholder={t('recommend:selectPlaceholder')}
                          style={{ width: '100%', maxWidth: 360 }}
                          options={[
                            { label: t('recommend:roundRobinCalc'), value: 'random' },
                          ]}
                          disabled
                        />
                      </Form.Item>
                    </div>

                      {/* 按轮询维度配置 */}
                      {merchantExposureStrategy === 'random' && (
                        <div className="algorithm-form__note">
                          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
                            <span style={{ fontSize: 13, color: 'var(--text-2)', lineHeight: '22px' }}>
                              {t('recommend:roundRobinStrategyDesc')}
                            </span>
                          </div>
                        </div>
                      )}
                      {/* 轮询计算口径与试算：合并为单一入口，按钮自动落到本模块标题行。 */}
                      <RoundRobinTrial />
                  </div>
              </AlgorithmSection>
          )}

          {/* ===== 人氣商家：算法策略（僅輪詢計算） ===== */}
          {selectedAlgorithmType === AlgorithmType.POPULAR_MERCHANT_KA && (
              <AlgorithmSection title={t('recommend:algoStrategy')}>
                  <div>
                    <div className="algorithm-fields algorithm-fields--compact">
                      <Form.Item name="merchantExposureStrategy" label={t('recommend:bigSmallStrategy')}>
                        <Select
                          placeholder={t('recommend:selectPlaceholder')}
                          style={{ width: '100%', maxWidth: 360 }}
                          options={[
                            { label: t('recommend:roundRobinCalc'), value: 'random' },
                          ]}
                          disabled={isDetailMode}
                        />
                      </Form.Item>
                    </div>

                      {/* 按轮询维度配置 */}
                      {merchantExposureStrategy === 'random' && (
                        <div className="algorithm-form__note">
                          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
                            <span style={{ fontSize: 13, color: 'var(--text-2)', lineHeight: '22px' }}>
                              {t('recommend:roundRobinStrategyDesc')}
                            </span>
                          </div>
                        </div>
                      )}
                  </div>
              </AlgorithmSection>
          )}

          {/* 新店廣告：算法策略（波浪計算 + 輪詢曝光） */}
          {selectedAlgorithmType === AlgorithmType.NEW_STORE_AD && (
            <AlgorithmSection title={t('recommend:algoStrategy')}>
              <div>
                {/* 商家曝光策略 */}
                <div className="algorithm-fields algorithm-fields--compact">
                  <Form.Item label={t('recommend:merchantExposureLabel')}>
                    <Select value="roundRobin" options={[{ label: t('recommend:roundRobinCalc'), value: 'roundRobin' }]} disabled />
                  </Form.Item>
                </div>

                {/* 輪詢說明 */}
                <div className="algorithm-form__note">
                  <span style={{ fontSize: 13, color: 'var(--text-2)', lineHeight: '22px' }}>
                    {t('recommend:newStoreRoundRobinDesc')}
                  </span>
                </div>
                {/* 轮询计算口径与试算：合并为单一入口，按钮自动落到本模块标题行。 */}
                <RoundRobinTrial />
              </div>
            </AlgorithmSection>
          )}

        </div>
      ) : selectedAlgorithmType ? (
        /* 其它算法类型：显示提示 */
        <div className="algorithm-section">
          <div style={{ 
            textAlign: 'center', 
            padding: '60px 20px',
            color: 'var(--text-3)'
          }}>
            <div style={{ fontSize: 48, marginBottom: 16 }}>⚙️</div>
            <div style={{ fontSize: 16, fontWeight: 500, marginBottom: 8 }}>
              {t('recommend:noParamConfig')}
            </div>
            <div style={{ fontSize: 14 }}>
              {t('recommend:noParamConfigHint')}
            </div>
          </div>
        </div>
      ) : (
        /* 未选择算法类型：显示提示 */
        <div className="algorithm-section">
          <div style={{ 
            textAlign: 'center', 
            padding: '60px 20px',
            color: 'var(--text-2)'
          }}>
            <div style={{ fontSize: 48, marginBottom: 16 }}>👆</div>
            <div style={{ fontSize: 16, fontWeight: 500, marginBottom: 8, color: 'var(--info)' }}>
              {t('recommend:selectAdTypeFirst')}
            </div>
            <div style={{ fontSize: 14 }}>
              {t('recommend:selectAdTypeHint')}
            </div>
          </div>
        </div>
      )}

      </Form>

      {/* 操作记录（仅详情模式） */}
      {isDetailMode && (
        <div className="algorithm-form__footer">
          <span>最后更新人：<b>{algoDetailData?.updatedBy || '-'}</b></span>
          <span>最后更新时间：<b>{algoDetailData?.updatedAt ? dayjs(algoDetailData.updatedAt).format('YYYY-MM-DD HH:mm:ss') : '-'}</b></span>
        </div>
      )}

      {/* 底部操作按鈕（取消/保存） */}
      {selectedAlgorithmType && !isDetailMode && (
        <div className="form-footer">
          <Button onClick={handleBack}>{t('common:cancel')}</Button>
          <Button
            type="primary"
            icon={<SaveOutlined />}
            onClick={handleSubmit}
            loading={isTrafficAlgorithm && trafficForm.saving}
            disabled={isTrafficAlgorithm && trafficForm.loadState !== 'ready'}
          >
            {t('common:save')}
          </Button>
        </div>
      )}

      {/* 商家选择弹窗 */}
      <Modal
        title={t('recommend:selectMerchant')}
        open={merchantModalVisible}
        onOk={handleConfirmMerchants}
        onCancel={handleCloseMerchantModal}
        width={900}
        okText={t('recommend:confirmSelect')}
        cancelText={t('common:cancel')}
      >
        <Table
          rowKey="id"
          columns={merchantColumns}
          dataSource={mockMerchants}
          rowSelection={{
            selectedRowKeys: selectedMerchants,
            onChange: (selectedRowKeys: React.Key[]) => {
              setSelectedMerchants(selectedRowKeys as string[])
            },
          }}
          pagination={{
            pageSize: 10,
            showTotal: (total) => t('common:total', { count: total }),
          }}
        />
      </Modal>
    </div>
    </>
  )
}

/** 對照表單元格樣式（只取設計令牌色值，不新增色） */
const COPY_TH_STYLE: CSSProperties = { border: '1px solid #F0F0F0', background: '#FAFAFA', color: '#262626', fontWeight: 600, padding: '4px 8px', textAlign: 'left', whiteSpace: 'nowrap' }
const COPY_TD_STYLE: CSSProperties = { border: '1px solid #F0F0F0', color: '#595959', padding: '4px 8px', textAlign: 'left', verticalAlign: 'top' }
const COPY_TD_LABEL_STYLE: CSSProperties = { ...COPY_TD_STYLE, color: '#262626', whiteSpace: 'nowrap' }

const SIGNBOARD_COPY_HEADERS = ['標籤', '全澳商家', '全澳-品類商家', '商圈商家', '商圈-品類商家']

/** 對比類：場景 × 是否限定品類共 4 種範圍；銷量按排名/百分比拆兩行（第1名、前10% 為示例值） */
const SIGNBOARD_COPY_ROWS: string[][] = [
  ['🔥 熱門', '全澳熱門店鋪', '全澳{品類}熱門店鋪', '高仕德熱門店鋪', '高仕德{品類}熱門店鋪'],
  ['👑 人氣', '全澳人氣店鋪', '全澳{品類}人氣店鋪', '高仕德人氣店鋪', '高仕德{品類}人氣店鋪'],
  ['📈 銷量·排名', '全澳銷量第1名', '全澳{品類}銷量第1名', '高仕德銷量第1名', '高仕德{品類}銷量第1名'],
  ['📈 銷量·百分比', '全澳銷量前10%', '全澳{品類}銷量前10%', '高仕德銷量前10%', '高仕德{品類}銷量前10%'],
  ['⭐ 好評', '全澳好評店鋪', '全澳{品類}好評店鋪', '高仕德好評店鋪', '高仕德{品類}好評店鋪'],
  ['🔄 復購', '全澳回頭率超高店鋪', '全澳{品類}回頭率超高店鋪', '高仕德回頭率超高店鋪', '高仕德{品類}回頭率超高店鋪'],
]

/** 統計類：無場景，按人數檔位格式化（1~9 原值、10~99 取起始整十、100+ 中文大數） */
const SIGNBOARD_COUNT_ROWS: string[][] = [
  ['1~9', '5人收藏好店', '近期5人下單'],
  ['10~99', '10人收藏好店（15→10、29→20）', '近期10人下單（15→10、29→20）'],
  ['100~999', '百人收藏好店', '近期百人下單'],
  ['1,000~9,999', '千人收藏好店', '近期千人下單'],
  ['10,000~99,999', '萬人收藏好店', '近期萬人下單'],
  ['100,000~999,999', '十萬人收藏好店', '近期十萬人下單'],
  ['1,000,000~9,999,999', '百萬人收藏好店', '近期百萬人下單'],
  ['≥10,000,000', '千萬人收藏好店', '近期千萬人下單'],
]

/**
 * 金字招牌全量文案對照表（說明彈層內使用）。
 * 與 generatePreviewForCondition 同源：改文案規則時必須同步本表，
 * 避免「配置頁預覽」與「說明對照表」兩處口徑不一致。
 */
function SignboardCopyReference() {
  return (
    <div>
      <div style={{ fontWeight: 600, marginBottom: 4, color: 'var(--text-1)' }}>📋 對比類全量文案（5 個標籤 / 24 條）：</div>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12, marginBottom: 4 }}>
        <thead>
          <tr>{SIGNBOARD_COPY_HEADERS.map(header => <th key={header} style={COPY_TH_STYLE}>{header}</th>)}</tr>
        </thead>
        <tbody>
          {SIGNBOARD_COPY_ROWS.map(row => (
            <tr key={row[0]}>
              {row.map((cell, i) => <td key={i} style={i === 0 ? COPY_TD_LABEL_STYLE : COPY_TD_STYLE}>{cell}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
      <div style={{ color: 'var(--text-3)', marginBottom: 10 }}>
        商圈列以「高仕德」為示例，實際顯示門店所在商圈名；{`{品類}`} 在配置頁為佔位符，實際顯示門店品類（如 火鍋）；第1名/前10% 為示例，實際取配置的排名或百分比。
      </div>

      <div style={{ fontWeight: 600, marginBottom: 4, color: 'var(--text-1)' }}>📋 統計類全量文案（按人數檔位）：</div>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12, marginBottom: 4 }}>
        <thead>
          <tr>{['配置門檻（人）', '❤️ 收藏', '👥 顧客數'].map(header => <th key={header} style={COPY_TH_STYLE}>{header}</th>)}</tr>
        </thead>
        <tbody>
          {SIGNBOARD_COUNT_ROWS.map(row => (
            <tr key={row[0]}>
              {row.map((cell, i) => <td key={i} style={i === 0 ? COPY_TD_LABEL_STYLE : COPY_TD_STYLE}>{cell}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
      <div style={{ color: 'var(--text-3)' }}>「5」代表 1~9 檔的任意值；10~99 檔取起始整十（15→10、29→20）。</div>
    </div>
  )
}
