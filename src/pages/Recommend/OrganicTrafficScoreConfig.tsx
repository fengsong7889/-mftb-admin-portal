import { useState, useMemo, useEffect, useCallback } from 'react'
import DOMPurify from 'dompurify'
import { Button, Tag, Space, Modal, Form, Input, Select, InputNumber, message, Switch, Tabs, Spin, Radio, Checkbox, Table, Alert, Tooltip, Segmented, Rate } from 'antd'
import { SettingOutlined, PlusOutlined, SaveOutlined, SearchOutlined, QuestionCircleOutlined, DeleteOutlined, DownOutlined, UpOutlined, EditOutlined, ShopOutlined, LockOutlined } from '@ant-design/icons'
import { useTranslation } from 'react-i18next'
import AlgorithmSection from './AlgorithmForm/AlgorithmSection'
import ScoreRow from './AlgorithmForm/ScoreRow'
import CouponScorePanel from './CouponScorePanel'
import FreeShippingScorePanel from './FreeShippingScorePanel'
import MemberBonusScorePanel from './MemberBonusScorePanel'
import SignboardScorePanel from './SignboardScorePanel'
import StoreLabelScorePanel from './StoreLabelScorePanel'
import TimePeriodScorePanel from './TimePeriodScorePanel'
import PriceLevelScorePanel from './PriceLevelScorePanel'
import PopularSkinScorePanel from './PopularSkinScorePanel'
import DistanceDecayScorePanel, { DecayPeriodRowsEditor } from './DistanceDecayScorePanel'
import TrafficBalancePanel from './TrafficBalancePanel'
import { ServiceStatus, AppType } from '@mftb/contracts/recommendConstants'
import { getSystemRuleValue } from '@/hooks/useSystemRules'
import { getSystemConfigSilent, updateSystemConfig } from '@/api/systemConfig'
import {
  ScoreDimension, ScoreMode, TierDirection, CalcCycle,
  SCORE_DIMENSION_ICON, SCORE_DIMENSION_COLOR,
  SCORE_MODE_COLOR,
  DEFAULT_DIMENSION_WEIGHT, DIMENSION_WEIGHT_TOTAL,
  DEFAULT_ORGANIC_SCORE_RULES,
  RANGE_SCORE_KEYS,
  TIME_PERIOD_KEYS, TIME_PERIOD_LABELS,
  TIER_DIRECTION_LABEL,
  type OrganicScoreRule, type RangeScores, type TimeRangeScores, type ScoreTier, type ScoreConditionItem, type PeakTimeRange, type ActivityScoreItem, type MultiplierTier, type RegionSupportConfig, type RegionOverheatConfig, type RegionKey,
  REGION_KEYS, REGION_LABELS, REGION_COLORS,
  isCouponScoreRule,
  isSignboardScoreRule, DEFAULT_SIGNBOARD_SCORE_CONFIG,
  isPopularScoreRule, DEFAULT_POPULAR_SKIN_SCORE_CONFIG, normalizePopularSkinScoreConfig, type PopularSkinScoreConfig,
  isStoreLabelScoreRule, normalizeStoreLabelScoreConfig, normalizeOrganicRuleId,
  isTimePeriodScoreRule, normalizeTimePeriodScoreConfig, DEFAULT_TIME_PERIOD_SCORE_CONFIG,
  isPriceLevelScoreRule, DEFAULT_PRICE_LEVEL_SCORE_CONFIG, normalizePriceLevelScoreConfig,
  isDistanceDecayRule, DEFAULT_DECAY_PERIOD_CONFIG, validateDecayPeriodConfig, DECAY_DEFAULT_COEFFICIENT,
  isFreeShippingScoreRule, FREE_SHIPPING_ENROLLMENT_PREREQUISITE, normalizeFreeShippingScoreConfig,
  isMemberBonusScoreRule, normalizeMemberBonusScoreConfig,
  isOrganicRuleVisible, isProtectedOrganicRule, RETIRED_ORGANIC_RULE_IDS, DEFAULT_COUPON_SCORE_CONFIG, BUSINESS_STATE_ITEMS, isFilteredBusinessState,
  DEFAULT_ONTIME_RATE_BANDS, ONTIME_RATE_CONDITION, readOntimeRateBands, toOntimeRateConditionItems,
  STAR_TIER_MAX, STAR_TIER_STEP, STAR_TIER_CONDITION, DEFAULT_STAR_TIER_BANDS, readStarTierBands, toStarTierConditionItems,
  CANCEL_RATE_CONDITION, CANCEL_SAMPLE_CONDITION, DEFAULT_CANCEL_MIN_ORDERS, DEFAULT_CANCEL_RATE_BANDS, readCancelRateBands, readCancelMinOrders, toCancelRateConditionItems,
  AUTO_ACCEPT_DEFAULT_SCORE, MEAL_TIME_DEFAULT_SCORE, TIME_SLOT_AD_DEFAULT_SCORE, TIME_SLOT_AD_PREREQUISITE,
  normalizeTrafficBalanceConfig, type TrafficBalanceConfig, MEAL_TIME_AUTO_CORRECT_ON, MEAL_TIME_AUTO_CORRECT_OFF, isMealTimeAutoCorrectEnabled,
  DEFAULT_MEAL_TIME_QUICK_BAND, MEAL_TIME_QUICK_MAX_MINUTES_LIMIT, MEAL_TIME_QUICK_SCORE_LIMIT, isMealTimeQuickBandEnabled, type MealTimeQuickBand,
  type CouponScoreConfig, type SignboardScoreConfig, type FreeShippingScoreConfig, type MemberBonusScoreConfig, type OntimeRateBand, type StarTierBand, type CancelRateBand,
  type StoreLabelScoreConfig,
  type TimePeriodScoreConfig,
  type TimePeriodScore,
  type PriceLevelScoreConfig,
} from './organicTrafficConfig'
import {
  fetchOrganicScoreConfig, updateDimensionWeights as apiUpdateWeights,
  createOrganicRule, updateOrganicRule, toggleOrganicRuleStatus,
  deleteOrganicRule,
  type OrganicRuleVO, type OrganicRulePayload,
} from '@/api/organicScore'
import { fetchStores } from '@/api/store'
import { fetchAdAlgorithms, type AdAlgorithm } from '@/api/adPromotion'

/** 維度順序（界面展示順序） */
const DIMENSION_ORDER: ScoreDimension[] = [
  ScoreDimension.COMMERCIAL,
  ScoreDimension.STORE,
  ScoreDimension.PLATFORM,
]

/** 商业维度编号仅作界面展示；保留原业务编码，避免影响规则匹配和保存。
 * STB 展示编号：STB_02 營業狀態 2026-01 从目录退役后，后续内部编码保持不动（存量草稿/历史行仍按原 id 定位），
 * 只把展示编号往前顶一格，保证界面看到「店铺维度」行号从 01 连续到 08，无空栏；同 GroupBuyOrganicScoreConfig 的 GB_STB 顶位同口径。 */
const RULE_DISPLAY_CODES: Partial<Record<string, string>> = {
  COM_SLOT: 'COM_11',
  COM_POPULAR: 'COM_12',
  STB_03: 'STB_02',
  STB_04: 'STB_03',
  STB_05: 'STB_04',
  STB_06: 'STB_05',
  STB_07: 'STB_06',
  STB_08: 'STB_07',
  STB_09: 'STB_08',
}


/** 新增/編輯評分項的表單值 */
interface RuleFormValues {
  name: string
  description: string
  mode: ScoreMode
  score: number
  /** 前提條件描述 */
  prerequisites?: string
  /** 統計天數（可選，僅部分規則需要） */
  statDays?: number
  /** 配送範圍分層分數（僅配送範圍規則使用） */
  rangeScores?: RangeScores
  /** 梯度檔位（僅 mode=TIERED 時使用） */
  tiers?: ScoreTier[]
  /** 條件計分子項（僅 mode=CONDITIONAL 時使用） */
  conditionItems?: ScoreConditionItem[]
  /** 倍數梯度檔位（僅 mode=TIERED_MULTIPLIER 時使用） */
  multiplierTiers?: MultiplierTier[]
  /** 門檻≤客單價時固定加分（僅 COM_01 使用） */
  thresholdScore?: number
  /** 計算周期（僅 mode=TIERED 時使用） */
  calcCycle?: CalcCycle
  /** 歷史基線天數 */
  statDaysTotal?: number
  /** 近期對比天數 */
  statDaysRecent?: number
  /** 高峰時段定義 */
  peakTimeRanges?: PeakTimeRange[]
  /** 每單固定扣分 */
  deductionPerOrder?: number
  /** 衰减系数 */
  decayCoefficient?: number
  /** 配送範圍分時段計分 */
  timeRangeScores?: TimeRangeScores
  status: ServiceStatus
}

/** 判斷是否需要統計天數（訂單、好評、差評、梯度計分等時效性指標需要） */
const needsStatDays = (mode?: ScoreMode, id?: string) => {
  if (mode === ScoreMode.TIERED) return true
  if (!id) return false
  return ['PLT_03', 'STB_08'].includes(id)
}

/**
 * 店鋪綜合分檔位的星星視覺（STB_03）：分數由業務系統實時傳遞，傳入多少分就比對多少分；1 星 = 1 分且支持半星。
 * antd Rate 渲染為塊級 ul，外層 inline-flex 鎖同行；只讀展示因而顯式 disabled。
 */
function StarTierValue({ star, fontSize = 14 }: { star: number; fontSize?: number }) {
  const { t } = useTranslation()
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap' }}>
      <Rate disabled allowHalf value={star} count={STAR_TIER_MAX} style={{ fontSize, lineHeight: 1 }} />
      <span style={{ fontSize: 12, color: 'var(--text-2)', fontWeight: 600 }}>{star.toFixed(1)} {t('organicTrafficScore.scoreUnit')}</span>
    </span>
  )
}

/** PLT_03 商家扶持 - 前提條件選項（可擴展） */
const PLT_03_PREREQ_OPTIONS = [
  { value: 'FREE_SHIPPING', label: '參與減免運費' },
  { value: 'MEMBER_COUPON', label: '參與會員紅包' },
]

interface Props {
  /** 詳情模式：只讀，隱藏所有編輯入口 */
  readOnly?: boolean
  /** 所屬品牌：用於過濾品牌專屬計分項（如 MFOOD 無平台官方神券） */
  brand?: AppType
}

/**
 * API VO → 前端內部 OrganicScoreRule 轉換
 */
function voToRule(vo: OrganicRuleVO): OrganicScoreRule {
  let tiers: ScoreTier[] | undefined
  let rangeScores: RangeScores | undefined
  let conditionItems: ScoreConditionItem[] | undefined
  let peakTimeRanges: PeakTimeRange[] | undefined
  let multiplierTiers: MultiplierTier[] | undefined
  let freeShippingConfig: FreeShippingScoreConfig | undefined
  let memberBonusConfig: MemberBonusScoreConfig | undefined
  try { tiers = vo.tiers ? JSON.parse(vo.tiers) : undefined } catch { tiers = undefined }
  try { rangeScores = vo.rangeScores ? JSON.parse(vo.rangeScores) : undefined } catch { rangeScores = undefined }
  try { conditionItems = vo.conditionItems ? JSON.parse(vo.conditionItems) : undefined } catch { conditionItems = undefined }
  try { peakTimeRanges = vo.peakTimeRanges ? JSON.parse(vo.peakTimeRanges) : undefined } catch { peakTimeRanges = undefined }
  try { multiplierTiers = vo.multiplierTiers ? JSON.parse(vo.multiplierTiers) : undefined } catch { multiplierTiers = undefined }
  try { freeShippingConfig = vo.freeShippingConfig ? JSON.parse(vo.freeShippingConfig) : undefined } catch { freeShippingConfig = undefined }
  try { memberBonusConfig = vo.memberBonusConfig ? JSON.parse(vo.memberBonusConfig) : undefined } catch { memberBonusConfig = undefined }
  // 门店标签配置：后端只透传 JSON，读取时由 normalize 过滤非法行；其他计分项不写这个字段，避免污染它们自己的列
  const storeLabelConfig = vo.storeLabelConfig ? normalizeStoreLabelScoreConfig(vo.storeLabelConfig) : undefined
  // 主營時段分時段配置（STB_01）：同样只透传 JSON，不猜未写入的行该用哪些时段
  const timePeriodConfig = vo.timePeriodConfig ? normalizeTimePeriodScoreConfig(vo.timePeriodConfig) : undefined
  // 距離衰減分時段满分配置（PLT_01）：与主營時段同形状（score 语义为满分），复用 normalize 过滤非法行
  const decayPeriodConfig = vo.decayPeriodConfig ? normalizeTimePeriodScoreConfig(vo.decayPeriodConfig) : undefined
  // 全澳格價分價格檔位配置（PLT_PRICE）：与主營時段同机制，后端只透传 JSON，读取时 normalize 过滤非法行
  const priceLevelConfig = vo.priceLevelConfig ? normalizePriceLevelScoreConfig(vo.priceLevelConfig) : undefined
  // 人氣商家皮膚計分配置（COM_POPULAR）：后端只透传 JSON，读取时 normalize 过滤非法格子
  const popularSkinConfig = vo.popularSkinConfig ? normalizePopularSkinScoreConfig(vo.popularSkinConfig) : undefined
  return {
    // 舊語義編碼收编到數字編碼（STB_LABEL→STB_04、STB_ACT→STB_09）：後端遷移未生效的窗口内仍能按現行口径渲染
    id: normalizeOrganicRuleId(vo.ruleCode) ?? vo.ruleCode,
    // 寫請求另存原始編碼：展示走現行編碼，落庫走後端實際那套，两边都不会因发布顺序而坏
    sourceRuleCode: vo.ruleCode,
    dimension: vo.dimension as ScoreDimension,
    name: vo.name,
    description: vo.description,
    mode: vo.mode as ScoreMode,
    score: vo.score,
    prerequisites: vo.prerequisites || undefined,
    statDays: vo.statDays ?? undefined,
    rangeScores,
    tiers,
    conditionItems,
    multiplierTiers,
    thresholdScore: vo.thresholdScore ?? undefined,
    calcCycle: vo.calcCycle as CalcCycle | undefined,
    calcIntervalHours: vo.calcIntervalHours ?? undefined,
    statDaysTotal: vo.statDaysTotal ?? undefined,
    statDaysRecent: vo.statDaysRecent ?? undefined,
    peakTimeRanges,
    deductionPerOrder: vo.deductionPerOrder ?? undefined,
    decayCoefficient: vo.decayCoefficient ?? undefined,
    timeRangeScores: vo.timeRangeScores ? (() => { try { return JSON.parse(vo.timeRangeScores) as TimeRangeScores } catch { return undefined } })() : undefined,
    blockedMerchants: vo.blockedMerchants ? (() => { try { return JSON.parse(vo.blockedMerchants) as string[] } catch { return undefined } })() : undefined,
    regionConfigs: vo.regionConfigs ? (() => { try { return JSON.parse(vo.regionConfigs) as Record<string, RegionSupportConfig | RegionOverheatConfig> } catch { return undefined } })() : undefined,
    activityItems: vo.activityItems ? (() => { try { return JSON.parse(vo.activityItems) as ActivityScoreItem[] } catch { return undefined } })() : undefined,
    freeShippingConfig,
    memberBonusConfig,
    storeLabelConfig,
    timePeriodConfig,
    decayPeriodConfig,
    priceLevelConfig,
    popularSkinConfig,
    trafficBalanceConfig: vo.trafficBalanceConfig ? normalizeTrafficBalanceConfig(vo.trafficBalanceConfig) : undefined,
    status: vo.status as ServiceStatus,
    builtin: vo.builtin === 1,
    updatedBy: vo.updatedBy || undefined,
    updatedAt: vo.updateTime || undefined,
  }
}

/**
 * 前端合併 STO_02A/STO_02B → STB_03（店鋪綜合分 - 梯度固定加分）
 * 數據庫尚未遷移時，在加載後自動合併；STB_03 自身的新舊檔位格式收斂由 loadConfig 的保底分支負責。
 * 名稱/說明/梯度一律取 DEFAULT_ORGANIC_SCORE_RULES 模板，避免兩處口徑漂移。
 */
function mergeReviewRules(rules: OrganicScoreRule[]): OrganicScoreRule[] {
  const good = rules.find(r => r.id === 'STO_02A')
  const bad = rules.find(r => r.id === 'STO_02B')
  if (!good && !bad) return rules // 無舊拆分數據，保持現有行
  const template = DEFAULT_ORGANIC_SCORE_RULES.find(r => r.id === 'STB_03')
  if (!template) return rules
  const existing = rules.find(r => r.id === 'STB_03')
  const merged: OrganicScoreRule = {
    ...template,
    status: existing?.status || good?.status || ServiceStatus.ENABLED,
  }
  // 刪除舊的 A/B 與舊 STB_03，在原位置插入合併後的梯度配置
  const result = rules.filter(r => r.id !== 'STO_02A' && r.id !== 'STO_02B' && r.id !== 'STB_03')
  const insertIdx = rules.findIndex(r => r.id === 'STO_02A' || r.id === 'STB_03')
  result.splice(insertIdx >= 0 ? insertIdx : result.length, 0, merged)
  return result
}

/** 區域梯度配置校驗（PLT_03 / PLT_04 共用） */
function validateRegionTiers(
  tiers: ScoreTier[] | undefined,
  scoreLabel: string,
): boolean {
  if (!tiers || tiers.length === 0) {
    message.warning('請至少配置一個梯度')
    return true
  }
  for (let i = 0; i < tiers.length; i++) {
    if (!tiers[i].threshold || tiers[i].threshold <= 0) {
      message.warning(`第 ${i + 1} 個梯度請輸入訂單量閾值`)
      return true
    }
    if (tiers[i].score === undefined || tiers[i].score === null) {
      message.warning(`第 ${i + 1} 個梯度請輸入${scoreLabel}`)
      return true
    }
  }
  return false
}

/** STB_02 營業狀態的系統口徑：庫內舊文案是「按檔降權」，與墊底排序口徑衝突，因此界面固定展示本句 */
const STB02_RULE_NOTE = '營業中得滿分；休息一會、爆單暫停不參與加減分，由系統墊底排序（排在所有正常參與排序的商家之後）；休息打烊由系統直接過濾，不加載到瀑布流也不計分'

/** 規則類型標籤配置（消除渲染區重複 if-else） */
const RULE_TYPE_TAG_CONFIG: Record<string, { color: string; label: string }> = {
  COM_01: { color: 'orange', label: '倍數梯度計分' },
  COM_03: { color: SCORE_MODE_COLOR[ScoreMode.RULE_BONUS], label: '固定加分' },
  COM_04: { color: SCORE_MODE_COLOR[ScoreMode.RULE_BONUS], label: '固定加分' },
  COM_05: { color: SCORE_MODE_COLOR[ScoreMode.RULE_BONUS], label: '固定加分' },
  COM_07: { color: SCORE_MODE_COLOR[ScoreMode.RULE_BONUS], label: '固定加分' },
  COM_10: { color: SCORE_MODE_COLOR[ScoreMode.RULE_BONUS], label: '固定加分' },
  COM_SLOT: { color: SCORE_MODE_COLOR[ScoreMode.RULE_BONUS], label: '固定加分' },
  COM_POPULAR: { color: SCORE_MODE_COLOR[ScoreMode.RULE_BONUS], label: '皮膚等級計分' },
  STB_01: { color: SCORE_MODE_COLOR[ScoreMode.RULE_BONUS], label: '分時段加分' },
  PLT_02: { color: SCORE_MODE_COLOR[ScoreMode.RULE_BONUS], label: '分檔位加分' },
  STB_02: { color: 'purple', label: '四檔狀態計分' },
  STB_03: { color: 'purple', label: '分數梯度加分' },
  STB_05: { color: 'purple', label: '準時率梯度' },
  STB_06: { color: SCORE_MODE_COLOR[ScoreMode.RULE_BONUS], label: '固定加分' },
  STB_07: { color: SCORE_MODE_COLOR[ScoreMode.RULE_BONUS], label: '固定加分' },
  STB_08: { color: 'purple', label: '取消率梯度加分' },
  STB_09: { color: SCORE_MODE_COLOR[ScoreMode.RULE_BONUS], label: '固定加分' },
  PLT_01: { color: 'blue', label: '距離衰減' },
  PLT_03: { color: 'purple', label: '梯度均衡加分' },
}

/**
 * 計分項取數口径提示（只讀工具條展示）：寫清數據由業務系統怎麼傳、什麼節奏更新，
 * 避免運營把本頁當成數據源，或誤以為改完檔位就能立刻看到排名變化。
 * 值存 i18n key（不是文案）：语言切換時提示要跟隨，渲染處统一 t()。
 */
const RULE_DATA_SOURCE_HINT: Record<string, string> = {
  STB_03: 'organicTrafficScore.dataSourceStb03',
  STB_05: 'organicTrafficScore.dataSourceStb05',
  STB_09: 'organicTrafficScore.dataSourceStbAct',
  STB_04: 'organicTrafficScore.dataSourceStbLabel',
  COM_SLOT: 'organicTrafficScore.dataSourceComSlot',
}

/** 區域切換 Segmented 選項（PLT_03/PLT_04 共用，消除重複 JSX） */
const REGION_SEGMENT_OPTIONS = REGION_KEYS.map(k => ({
  value: k,
  label: (
    <span style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '2px 8px' }}>
      <span style={{ width: 8, height: 8, borderRadius: '50%', background: REGION_COLORS[k].primary, display: 'inline-block' }} />
      {REGION_LABELS[k]}
    </span>
  ),
}))

/**
 * 自然流量算法參數配置：3 個維度的商家評分規則。
 * 自然流量不售賣坑位，商家靠綜合得分高低較量排名。
 */
export default function OrganicTrafficScoreConfig({ readOnly = false, brand }: Props) {
  const { t } = useTranslation()
  const [rules, setRules] = useState<OrganicScoreRule[]>(DEFAULT_ORGANIC_SCORE_RULES)
  const [loading, setLoading] = useState(true)

  /** 從後端加載配置 */
  const loadConfig = useCallback(async () => {
    setLoading(true)
    try {
      const config = await fetchOrganicScoreConfig()
      if (config.rules.length > 0) {
        const loaded = config.rules.map(voToRule).filter(r => !RETIRED_ORGANIC_RULE_IDS.includes(r.id) && r.id !== 'COM_08' && r.id !== 'COM_11' && r.id !== 'PLT_02B' && r.id !== 'PLT_02C' && r.id !== 'PLT_02D' && r.id !== 'PLT_02E')
        // 前端保底：确保各计分项名称/维度/口径与界面一致（SQLPub 复制延迟时生效）；PLT_03 已是流量均衡，不再覆写回旧名
        loaded.forEach(r => {
          if (r.id === 'STB_03') {
            r.name = '店鋪綜合分'
            r.dimension = ScoreDimension.STORE
            // 計分口徑改為吃業務系統實時傳遞的綜合分、不再統計期間：舊行的 stat_days 不讀也不寫
            r.statDays = undefined
            // 舊「5 檔星級逐檔固定/動態加減分」口徑不再展示：庫內舊行由後端遷移 organic:stb03-star-tier-v1 整行覆寫，
            // 前端只在沒讀到梯度檔位時（如未播種的新環境）用默認檔位兌底，不渲染舊樣式
            const bands = readStarTierBands(r.conditionItems)
            r.conditionItems = toStarTierConditionItems(bands.length ? bands : DEFAULT_STAR_TIER_BANDS)
          }
          if (r.id === 'STB_05') {
            r.name = '出餐準時率'
            r.dimension = ScoreDimension.STORE
            // 統計窗口由業務系統定時任務決定，本項不再提供統計天數配置：舊行的 stat_days_total / stat_days_recent 不讀也不寫
            r.statDaysTotal = undefined
            r.statDaysRecent = undefined
            // 舊「超均值扣分」口徑不再展示：庫內舊行由後端遷移 organic:stb05-ontime-rate-v1 整行覆寫，
            // 前端只在沒讀到準時率檔位時（如未播種的新環境）用默認梯度兌底，不渲染舊樣式
            const bands = readOntimeRateBands(r.conditionItems)
            r.conditionItems = toOntimeRateConditionItems(bands.length ? bands : DEFAULT_ONTIME_RATE_BANDS)
          }
          if (r.id === 'STB_06') {
            // 口徑改造：原「拒絕接單・按次計罰扣分」更名為「自動接單・固定加分」，
            // 舊行的 stat_days / deduction_per_order 不再讀也不寫，避免後端遷移前界面殘留舊口徑
            r.name = '自動接單'
            r.mode = ScoreMode.RULE_BONUS
            r.statDays = undefined
            r.deductionPerOrder = undefined
            if (!r.score) r.score = AUTO_ACCEPT_DEFAULT_SCORE
          }
          if (r.id === 'STB_07') {
            // 口径改造：原「出餐超時・按次计罚扣分」更名为「出餐時長・固定加分」，
            // 旧行的 stat_days / deduction_per_order 不再读也不再写，避免后端迁移前界面残留旧口径
            r.name = '出餐時長'
            r.mode = ScoreMode.RULE_BONUS
            r.statDays = undefined
            r.deductionPerOrder = undefined
            if (!r.score) r.score = MEAL_TIME_DEFAULT_SCORE
            // 自动校正开关住在 prerequisites（与后端迁移播种值对齐）：旧行可能还写着按次计罚口径的前提文案，
            // 只在空值时补默认开启；停用存显式停用值，保证运营关掉的开关不会被保底重新打开
            if (!r.prerequisites) r.prerequisites = MEAL_TIME_AUTO_CORRECT_ON
            // 2026-01 新增「快速出餐固定加分」第二档：Phase 1 先只写前端草稿、Phase 2 随列落库；
            // 历史行无该字段时先给默认值 15 分 / 20 分，运营在面板里自行修改或清空
            if (r.mealTimeQuickBand === undefined) r.mealTimeQuickBand = structuredClone(DEFAULT_MEAL_TIME_QUICK_BAND)
          }
          if (r.id === 'STB_08') {
            // 口徑改造：原「取消訂單・按次計罰扣分」更名為「訂單取消率・梯度加分」，
            // 舊行的 deduction_per_order 不再讀也不寫，避免後端遷移前界面殘留舊口徑
            r.name = '訂單取消率'
            r.mode = ScoreMode.CONDITIONAL
            if (!r.statDays) r.statDays = 30
            r.deductionPerOrder = undefined
            const cancelBands = readCancelRateBands(r.conditionItems)
            r.conditionItems = toCancelRateConditionItems(
              cancelBands.length ? cancelBands : DEFAULT_CANCEL_RATE_BANDS,
              readCancelMinOrders(r.conditionItems) ?? DEFAULT_CANCEL_MIN_ORDERS,
            )
          }
          if (r.id === 'STB_01') {
            r.name = '主營時段加分'
          }
          // 原下架項「超時接單」让出 STB_09 號位後，本編碼已是內置項「活動加分」（见 organic:rename-stb-code-numeric-v1）
          if (r.id === 'STB_09') {
            r.name = '活動加分'
            r.dimension = ScoreDimension.STORE
            if (!r.activityItems) r.activityItems = []
          }
          if (r.id === 'PLT_01') {
            r.name = '距離衰減'
            if (!r.decayCoefficient) r.decayCoefficient = DECAY_DEFAULT_COEFFICIENT
            // 分時段滿分不在此注入兜底：與 STB_01 同例，由面板顯示層 ?? DEFAULT_DECAY_PERIOD_CONFIG，
            // 避免把前端默認五檔誤標成「已保存配置」
          }
          if (r.id === 'COM_01') {
            r.name = '滿額立減'
            r.dimension = ScoreDimension.COMMERCIAL
            // 滿額立減已改用券類計分 v1 面板：舊倍率梯度列（multiplierTiers / thresholdScore）僅保留讀取，
            // 不再補默認值、不再覆寫計分模式，第二階段隨遷移改為 v1 檔位列
          }
          // 減免運費本質為「報名即給分」，後端缺 prerequisites 時補默認值，看庫與界面口徑一致
          if (r.id === 'COM_02' && !r.prerequisites) {
            r.prerequisites = FREE_SHIPPING_ENROLLMENT_PREREQUISITE
          }
          // 計分項更名：後端舊名稱「新客立減」統一為「門店新客券」
          if (r.id === 'COM_04') r.name = '門店新客券'
          // 計分項更名：後端舊名稱帶「-按金額」後綴或舊品牌名，前端保底統一為新名稱
          if (r.id === 'COM_06') r.name = '平台會員紅包'
          if (r.id === 'COM_07') r.name = '平台官方神券'
          // 計分項更名：後端舊名稱（購買廣告-金字招牌 / 金字招牌(廣告)）統一為「金字招牌」
          if (r.id === 'COM_10') r.name = '金字招牌'
          // 计分项名称保底：后端尚未种子本项时，界面口径仍以模板为准
          if (r.id === 'STB_04') {
            r.name = '門店標籤'
            r.dimension = ScoreDimension.STORE
          }
          // 时段推荐：旧行分值为空（或未种子）时用默认分值兜底，界面不会出现 0 分误读
          if (r.id === 'COM_SLOT') {
            r.name = '時段推薦'
            r.dimension = ScoreDimension.COMMERCIAL
            if (!r.score) r.score = TIME_SLOT_AD_DEFAULT_SCORE
            // 本质为「购买即给分」，后端缺 prerequisites 时补默认值，看库与界面口径一致
            if (!r.prerequisites) r.prerequisites = TIME_SLOT_AD_PREREQUISITE
          }
          // 人氣商家：後端尚未種子本項時，界面口徑仍以模板為準
          if (r.id === 'COM_POPULAR') {
            r.name = '人氣商家'
            r.dimension = ScoreDimension.COMMERCIAL
          }
        })
        // 保底：模板已收但后端尚未种子的计分项，按锚点插入（只读展示不影响写库）
        const MISSING_RULE_FALLBACKS: Array<{ id: string; anchor?: string }> = [
          { id: 'STB_09' },
          { id: 'STB_04', anchor: 'STB_01' },
          { id: 'COM_SLOT', anchor: 'COM_10' },
          { id: 'COM_POPULAR', anchor: 'COM_SLOT' },
          { id: 'PLT_02', anchor: 'PLT_01' },
        ]
        MISSING_RULE_FALLBACKS.forEach(({ id, anchor }) => {
          if (loaded.some(r => r.id === id)) return
          const tpl = DEFAULT_ORGANIC_SCORE_RULES.find(r => r.id === id)
          if (!tpl) return
          const at = anchor ? loaded.findIndex(r => r.id === anchor) : -1
          loaded.splice(at >= 0 ? at + 1 : loaded.length, 0, { ...tpl })
        })
        setRules(mergeReviewRules(loaded))
      }
      if (config.dimensions.length > 0) {
        const weightMap: Record<number, number> = {}
        config.dimensions.forEach(d => { weightMap[d.dimension] = d.weight })
        setDimensionWeight(prev => ({
          ...prev,
          [ScoreDimension.COMMERCIAL]: weightMap[1] ?? prev[ScoreDimension.COMMERCIAL],
          [ScoreDimension.STORE]: weightMap[2] ?? prev[ScoreDimension.STORE],
          [ScoreDimension.PLATFORM]: weightMap[4] ?? prev[ScoreDimension.PLATFORM],
        }))
      }
    } catch {
      // 後端不可用時保持默認硬編碼數據
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { loadConfig() }, [loadConfig])

  /** 維度標籤（依賴 t，定義在組件內以便響應語言切換） */
  const DIM_LABEL: Record<ScoreDimension, string> = {
    [ScoreDimension.COMMERCIAL]: t('organicTrafficScore.dimCommercial'),
    [ScoreDimension.STORE]: t('organicTrafficScore.dimStore'),
    [ScoreDimension.PLATFORM]: t('organicTrafficScore.dimPlatform'),
  }
  /** 計分方式標籤（依賴 t） */
  const MODE_LABEL: Record<ScoreMode, string> = {
    [ScoreMode.RULE_BONUS]: t('organicTrafficScore.modeRuleBonus'),
    [ScoreMode.DECAY]: t('organicTrafficScore.modeDecay'),
    [ScoreMode.RULE_DEDUCTION]: t('organicTrafficScore.modeRuleDeduction'),
    [ScoreMode.AMOUNT_MULTIPLIER]: t('organicTrafficScore.modeAmountMultiplier'),
    [ScoreMode.TIERED]: '梯度計分',
    [ScoreMode.CONDITIONAL]: '條件計分',
    [ScoreMode.TIERED_MULTIPLIER]: '倍數梯度計分',
    [ScoreMode.COUPON_INTENSITY]: '優惠券力度計分',
  }
  /** 配送範圍分層標籤（依賴 t） */
  const RANGE_LABEL: Record<keyof RangeScores, string> = {
    short: t('organicTrafficScore.rangeShort'),
    medium: t('organicTrafficScore.rangeMedium'),
    long: t('organicTrafficScore.rangeLong'),
    crossBridge: t('organicTrafficScore.rangeCrossBridge'),
  }
  /** 計分方式選項（依賴 t） */
  const MODE_OPTIONS = [
    { label: MODE_LABEL[ScoreMode.RULE_BONUS], value: ScoreMode.RULE_BONUS },
    { label: MODE_LABEL[ScoreMode.DECAY], value: ScoreMode.DECAY },
    { label: MODE_LABEL[ScoreMode.RULE_DEDUCTION], value: ScoreMode.RULE_DEDUCTION },
    { label: MODE_LABEL[ScoreMode.AMOUNT_MULTIPLIER], value: ScoreMode.AMOUNT_MULTIPLIER },
    { label: MODE_LABEL[ScoreMode.TIERED], value: ScoreMode.TIERED },
    { label: MODE_LABEL[ScoreMode.CONDITIONAL], value: ScoreMode.CONDITIONAL },
    { label: MODE_LABEL[ScoreMode.TIERED_MULTIPLIER], value: ScoreMode.TIERED_MULTIPLIER },
  ]
  const [dimensionWeight, setDimensionWeight] = useState<Record<ScoreDimension, number>>(DEFAULT_DIMENSION_WEIGHT)
  const [savingWeights, setSavingWeights] = useState(false)

  // 維度切換與表格內篩選（避免所有維度平鋪導致頁面過長）
  const [activeDimension, setActiveDimension] = useState<ScoreDimension>(ScoreDimension.COMMERCIAL)
  const [keyword, setKeyword] = useState('')
  const [statusFilter, setStatusFilter] = useState<ServiceStatus | undefined>(undefined)
  /** 展開的規則 ID 集合（可展開列表模式） */
  const [expandedRules, setExpandedRules] = useState<Record<string, boolean>>({})
  /** 權重配置是否收起（持久化到數據庫 sys_config 表，系統級配置） */
  const WEIGHT_COLLAPSED_KEY = 'organic_traffic_weight_collapsed'
  const [weightConfigCollapsed, setWeightConfigCollapsed] = useState(false)

  /**
   * 從數據庫加載折叠狀態（靜默讀：讀不到就保持默認展開）。
   * 折疊態是 UI 偏好，不應因權限/網絡問題彈錯；早期用 getSystemConfig 會讓無 rule-algorithm 權限的
   * 算法庫用戶每次進頁都被頂一句 403 提示。
   */
  useEffect(() => {
    getSystemConfigSilent(WEIGHT_COLLAPSED_KEY)
      .then(value => setWeightConfigCollapsed(value === 'true'))
  }, [])

  /** 切换折叠狀態時同步到數據庫（失敗只降級為本次會話內生效，不打擾用戶） */
  const handleToggleWeightCollapsed = () => {
    const next = !weightConfigCollapsed
    setWeightConfigCollapsed(next)
    if (readOnly) return
    updateSystemConfig(WEIGHT_COLLAPSED_KEY, String(next)).catch(() => {
      // 折疊偏好寫不進去只影響下次進頁的默認態，本地狀態已生效
    })
  }
  /** 內聯編輯中的規則 ID 集合 */
  const [inlineEditing, setInlineEditing] = useState<Record<string, boolean>>({})
  /** 內聯編輯臨時表單值 */
  const [inlineForm, setInlineForm] = useState<Record<string, Partial<OrganicScoreRule>>>({})
  /** 券類計分 v1（COM_01/03/04/05/07）頁面草稿，按計分項獨立存放 */
  const [schemeDrafts, setSchemeDrafts] = useState<Record<string, CouponScoreConfig>>({})
  /** 金字招牌標籤計分（COM_10）頁面草稿 */
  const [signboardDrafts, setSignboardDrafts] = useState<Record<string, SignboardScoreConfig>>({})
  /** 人氣商家皮膚計分（COM_POPULAR）頁面草稿：保存中與失敗回滾用，成功後以落庫結果為準 */
  const [popularDrafts, setPopularDrafts] = useState<Record<string, { config: PopularSkinScoreConfig; description: string }>>({})
  /** 门店标签计分（STB_04）页面草稿 */
  const [storeLabelDrafts, setStoreLabelDrafts] = useState<Record<string, StoreLabelScoreConfig>>({})
  /** 主營時段分時段配置草稿（STB_01）：与門店標籤同一机制，本阶段仅页面草稿，落库随 time_period_config 列一并接 */
  const [timePeriodDrafts, setTimePeriodDrafts] = useState<Record<string, TimePeriodScoreConfig>>({})
  /** 全澳格價分檔位配置草稿（PLT_PRICE）：与主營時段同一机制，第一阶段仅页面草稿，落库随 price_level_config 列一并接（第二阶段） */
  const [priceLevelDrafts, setPriceLevelDrafts] = useState<Record<string, PriceLevelScoreConfig>>({})
  /** 新增彈窗內距離衰減分時段滿分行（PLT_01） */
  const [decayPeriodRows, setDecayPeriodRows] = useState<TimePeriodScore[]>([])
  /** 減免運費計分（COM_02）頁面草稿 */
  const [freeShippingDrafts, setFreeShippingDrafts] = useState<Record<string, FreeShippingScoreConfig>>({})
  /** 平台會員紅包計分（COM_06）頁面草稿 */
  const [memberBonusDrafts, setMemberBonusDrafts] = useState<Record<string, MemberBonusScoreConfig>>({})
  /** PLT_03 屏蔽商家輸入框臨時值 */
  const [blockedMerchantInput, setBlockedMerchantInput] = useState('')
  /** PLT_03 區域切換狀態 */
  const [plt03Region, setPlt03Region] = useState<Record<string, RegionKey>>({})
  /** PLT_04 區域切換狀態 */
  const [plt04Region, setPlt04Region] = useState<Record<string, RegionKey>>({})
  /** PLT_03 門店選擇彈窗狀態 */
  const [storeModalVisible, setStoreModalVisible] = useState(false)
  /** 門店彈窗是否為只讀模式 */
  const [storeModalReadOnly, setStoreModalReadOnly] = useState(false)
  const [storeSearchForm] = Form.useForm()
  const [tempBlockedStores, setTempBlockedStores] = useState<{ storeCode: string; storeName: string; groupCode: string; groupName: string }[]>([])
  const [dbStores, setDbStores] = useState<{ storeCode: string; storeName: string; groupCode: string; groupName: string }[]>([])
  const [storeSearchValues, setStoreSearchValues] = useState<{ groupKeyword?: string; storeKeyword?: string }>({})

  /** 加載門店數據（屏蔽商家選擇用） */
  useEffect(() => {
    fetchStores({ page: 1, size: 500 }).then(res => {
      setDbStores(res.records.map(s => ({
        storeCode: s.storeCode,
        storeName: s.storeName,
        groupCode: s.groupCode,
        groupName: s.groupName,
      })))
    }).catch(() => { /* 靜默請求 */ })
  }, [])

  /* ---- 活動加分（STB_09）相關狀態（暫對接算法庫，後續切換為系統活動） ---- */
  /** 算法庫列表（活動下拉框候選與名稱/狀態的資料源） */
  const [algoOptions, setAlgoOptions] = useState<AdAlgorithm[]>([])

  /** 加載算法庫列表 */
  useEffect(() => {
    fetchAdAlgorithms({ page: 1, size: 200 })
      .then(res => setAlgoOptions(res?.records ?? []))
      .catch(() => { /* 靜默請求 */ })
  }, [])

  /** 更新活動加分配置的某一行 */
  const updateActivityItem = (ruleId: string, index: number, patch: Partial<ActivityScoreItem>) => {
    setInlineForm(prev => {
      const rule = prev[ruleId] || {}
      const items = [...((rule.activityItems || []) as ActivityScoreItem[])]
      items[index] = { ...items[index], ...patch }
      return { ...prev, [ruleId]: { ...rule, activityItems: items } }
    })
  }

  /** 門店搜索過濾 */
  const filteredStores = useMemo(() => {
    return dbStores.filter(s => {
      if (storeSearchValues.groupKeyword) {
        const kw = storeSearchValues.groupKeyword.toLowerCase()
        if (!s.groupCode.toLowerCase().includes(kw) && !s.groupName.toLowerCase().includes(kw)) return false
      }
      if (storeSearchValues.storeKeyword) {
        const kw = storeSearchValues.storeKeyword.toLowerCase()
        if (!s.storeCode.toLowerCase().includes(kw) && !s.storeName.toLowerCase().includes(kw)) return false
      }
      return true
    })
  }, [storeSearchValues, dbStores])

  /** 門店下拉選項（去重） */
  const storeGroupOptions = useMemo(() => {
    const map = new Map<string, { label: string; value: string }>()
    dbStores.forEach(s => {
      if (!map.has(s.groupCode)) map.set(s.groupCode, { label: `${s.groupCode} - ${s.groupName}`, value: s.groupCode })
    })
    return Array.from(map.values())
  }, [dbStores])
  const storeNameOptions = useMemo(() => {
    const map = new Map<string, { label: string; value: string }>()
    dbStores.forEach(s => {
      if (!map.has(s.storeCode)) map.set(s.storeCode, { label: `${s.storeCode} - ${s.storeName}`, value: s.storeCode })
    })
    return Array.from(map.values())
  }, [dbStores])

  /** 進入內聯編輯模式 */
  const handleInlineEdit = (rule: OrganicScoreRule) => {
    setInlineEditing(prev => ({ ...prev, [rule.id]: true }))
    // STB_02「營業中」鎖定固定加分：進編輯時先歸一，避免歷史減分數據雖顯示鎖定卻原樣寫回
    const editable = rule.id === 'STB_02' && rule.conditionItems?.length
      ? {
          ...rule,
          conditionItems: rule.conditionItems.map((item, i) => i === 0 ? { ...item, condition: 'bonus' } : item),
        }
      : rule
    setInlineForm(prev => ({ ...prev, [rule.id]: { ...editable } }))
    // 自動展開詳情區
    if (!expandedRules[rule.id]) {
      setExpandedRules(prev => ({ ...prev, [rule.id]: true }))
    }
  }
  /** 取消內聯編輯 */
  const handleInlineCancel = (ruleId: string) => {
    setInlineEditing(prev => { const n = { ...prev }; delete n[ruleId]; return n })
    setInlineForm(prev => { const n = { ...prev }; delete n[ruleId]; return n })
  }
  /**
   * 前端規則對象 → 後端全量更新請求。
   * 後端 updateRule 是整行覆蓋（缺字段會被置空），因此任何「只改一個字段」的保存都必須先經此處補齊其餘字段。
   */
  const buildRulePayload = (values: Partial<OrganicScoreRule>): OrganicRulePayload => ({
    dimension: values.dimension!,
    name: values.name!,
    description: values.description!,
    mode: values.mode!,
    score: values.score,
    prerequisites: values.prerequisites,
    statDays: values.statDays,
    rangeScores: values.rangeScores ? JSON.stringify(values.rangeScores) : undefined,
    tiers: values.tiers ? JSON.stringify(values.tiers) : undefined,
    conditionItems: values.conditionItems ? JSON.stringify(values.conditionItems) : undefined,
    multiplierTiers: values.multiplierTiers ? JSON.stringify(values.multiplierTiers) : undefined,
    thresholdScore: (values as any).thresholdScore,
    calcCycle: values.calcCycle,
    calcIntervalHours: values.calcIntervalHours,
    statDaysTotal: values.statDaysTotal,
    statDaysRecent: values.statDaysRecent,
    peakTimeRanges: values.peakTimeRanges ? JSON.stringify(values.peakTimeRanges) : undefined,
    deductionPerOrder: (values as any).deductionPerOrder,
    decayCoefficient: (values as any).decayCoefficient,
    timeRangeScores: (values as any).timeRangeScores ? JSON.stringify((values as any).timeRangeScores) : undefined,
    blockedMerchants: (values as any).blockedMerchants ? JSON.stringify((values as any).blockedMerchants) : undefined,
    regionConfigs: (values as any).regionConfigs ? JSON.stringify((values as any).regionConfigs) : undefined,
    activityItems: (values as any).activityItems?.length
      ? JSON.stringify(((values as any).activityItems as ActivityScoreItem[]).map(it => ({
          activityId: it.activityId.trim(),
          activityName: algoOptions.find(a => a.algoCode === it.activityId.trim())?.algoName ?? it.activityName,
          score: it.score,
        })))
      : undefined,
    freeShippingConfig: (values as any).freeShippingConfig
      ? JSON.stringify((values as any).freeShippingConfig as FreeShippingScoreConfig)
      : undefined,
    memberBonusConfig: (values as any).memberBonusConfig
      ? JSON.stringify((values as any).memberBonusConfig as MemberBonusScoreConfig)
      : undefined,
    storeLabelConfig: (values as any).storeLabelConfig
      ? JSON.stringify((values as any).storeLabelConfig as StoreLabelScoreConfig)
      : undefined,
    timePeriodConfig: (values as any).timePeriodConfig
      ? JSON.stringify((values as any).timePeriodConfig as TimePeriodScoreConfig)
      : undefined,
    decayPeriodConfig: (values as any).decayPeriodConfig
      ? JSON.stringify((values as any).decayPeriodConfig as TimePeriodScoreConfig)
      : undefined,
    priceLevelConfig: (values as any).priceLevelConfig
      ? JSON.stringify((values as any).priceLevelConfig as PriceLevelScoreConfig)
      : undefined,
    popularSkinConfig: (values as any).popularSkinConfig
      ? JSON.stringify((values as any).popularSkinConfig as PopularSkinScoreConfig)
      : undefined,
    trafficBalanceConfig: (values as any).trafficBalanceConfig
      ? JSON.stringify((values as any).trafficBalanceConfig as TrafficBalanceConfig)
      : undefined,
    status: values.status!,
  })
  /**
   * 寫請求用的規則標識：優先取後端下發的原始 ruleCode。
   * 界面内部用收编後的數字編碼匹配模板與面板，但遷移未生效的環境库里仍是舊語義編碼，
   * 直接拿別名 PUT/toggle/delete 會命中 resolveRuleId 的「評分規則不存在」。
   * 模板保底行（後端尚未種子）沒有 sourceRuleCode，退回 id 保持原有行為。
   */
  const ruleIdentifier = (rule?: Pick<OrganicScoreRule, 'id' | 'sourceRuleCode'>) =>
    ((rule?.sourceRuleCode ?? rule?.id) ?? '') as unknown as number

  /** 保存內聯編輯 */
  const handleInlineSave = async (ruleId: string) => {
    const values = inlineForm[ruleId]
    if (!values) return
    // STB_05 準時率檔位入庫前按率降序收斂，保證消費方匹配順序與界面一致
    if (ruleId === 'STB_05' && Array.isArray((values as any).conditionItems)) {
      (values as any).conditionItems = toOntimeRateConditionItems(readOntimeRateBands((values as any).conditionItems))
    }
    // STB_03 店鋪綜合分梯度檔位入庫前按分數下界降序收斂，保證消費方匹配順序與界面一致
    if (ruleId === 'STB_03' && Array.isArray((values as any).conditionItems)) {
      (values as any).conditionItems = toStarTierConditionItems(readStarTierBands((values as any).conditionItems))
    }
    // STB_08 訂單取消率檔位入庫前按上界升序收斂（門檻項固定放末位），保證消費方匹配順序與界面一致
    if (ruleId === 'STB_08' && Array.isArray((values as any).conditionItems)) {
      (values as any).conditionItems = toCancelRateConditionItems(
        readCancelRateBands((values as any).conditionItems),
        readCancelMinOrders((values as any).conditionItems) ?? DEFAULT_CANCEL_MIN_ORDERS,
      )
    }
    // PLT_03 區域梯度配置校驗：每個區域不允許空梯度
    if (ruleId === 'PLT_03') {
      const rc = (values as any).regionConfigs as Record<string, RegionSupportConfig> | undefined
      if (rc) {
        for (const key of REGION_KEYS) {
          const region = rc[key]
          if (!region) continue
          const tiers = region.tiers || []
          if (tiers.length === 0) {
            message.warning(`${REGION_LABELS[key]}請至少配置一個梯度`)
            return
          }
          for (let i = 0; i < tiers.length; i++) {
            if (!tiers[i].threshold || tiers[i].threshold <= 0) {
              message.warning(`${REGION_LABELS[key]}第 ${i + 1} 個梯度請輸入訂單量閾值`)
              return
            }
            if (tiers[i].score === undefined || tiers[i].score === null) {
              message.warning(`${REGION_LABELS[key]}第 ${i + 1} 個梯度請輸入加分分數`)
              return
            }
          }
        }
      }
    }
    // PLT_04 梯度配置校驗：按區域校驗，不允許空值
    if (ruleId === 'PLT_04') {
      const rc = (values as any).regionConfigs as Record<string, RegionOverheatConfig> | undefined
      if (rc) {
        for (const key of REGION_KEYS) {
          const region = rc[key]
          if (!region) continue
          const tiers = region.tiers || []
          if (tiers.length === 0) {
            message.warning(`${REGION_LABELS[key]}請至少配置一個梯度`)
            return
          }
          for (let i = 0; i < tiers.length; i++) {
            if (!tiers[i].threshold || tiers[i].threshold <= 0) {
              message.warning(`${REGION_LABELS[key]}第 ${i + 1} 個梯度請輸入訂單量閾值`)
              return
            }
            if (tiers[i].score === undefined || tiers[i].score === null) {
              message.warning(`${REGION_LABELS[key]}第 ${i + 1} 個梯度請輸入減分分數`)
              return
            }
          }
        }
      } else {
        if (validateRegionTiers(values.tiers, '減分分數')) return
      }
    }
    // STB_05 出餐準時率校驗：至少一檔、率 0～100%、分值非負且隨率遞增（統計天數已取消，不再校驗）
    if (ruleId === 'STB_05') {
      const bands = readOntimeRateBands((values as any).conditionItems)
      if (!bands.length) {
        message.warning('請至少配置一個準時率檔位')
        return
      }
      if (bands.some(band => band.rate < 0 || band.rate > 100)) {
        message.warning('準時率需在 0～100% 之間')
        return
      }
      if (bands.some(band => band.score < 0)) {
        message.warning('檔位分值不得為負')
        return
      }
      // 已按率降序：率越高分值不得越低，擋住「準時率越高反而少分」的配置
      if (bands.some((band, i) => i > 0 && band.score > bands[i - 1].score)) {
        message.warning('準時率越高，分值不得越低')
        return
      }
    }
    // STB_03 店鋪綜合分校驗：至少一檔、分數 0.5～5 且為半星步長、檔位不重複、加分非負且隨分數遞增
    if (ruleId === 'STB_03') {
      const bands = readStarTierBands((values as any).conditionItems)
      if (!bands.length) {
        message.warning('請至少配置一個梯度檔位')
        return
      }
      if (bands.some(band => band.star < STAR_TIER_STEP || band.star > STAR_TIER_MAX)) {
        message.warning(`店鋪綜合分需在 ${STAR_TIER_STEP}～${STAR_TIER_MAX} 分之間`)
        return
      }
      if (bands.some(band => Math.round(band.star * 10) % Math.round(STAR_TIER_STEP * 10) !== 0)) {
        message.warning('店鋪綜合分僅支持半星（0.5 分）步長')
        return
      }
      if (new Set(bands.map(band => band.star)).size !== bands.length) {
        message.warning('同一檔位不可重複配置')
        return
      }
      if (bands.some(band => band.score < 0)) {
        message.warning('固定加分不得為負')
        return
      }
      // 已按分數降序：分數越高分值不得越低，擋住「分數越高反而少加分」的配置
      if (bands.some((band, i) => i > 0 && band.score > bands[i - 1].score)) {
        message.warning('店鋪綜合分越高，加分不得越低')
        return
      }
    }
    // STB_08 訂單取消率校驗：統計天數 + 納入門檻單量 + 至少一檔、率 0～100%、檔位不重複、加分非負且隨上界遞減
    if (ruleId === 'STB_08') {
      if (!(values as any).statDays || (values as any).statDays <= 0) {
        message.warning('請配置統計天數')
        return
      }
      const cancelMinOrders = readCancelMinOrders((values as any).conditionItems)
      if (!cancelMinOrders || cancelMinOrders <= 0) {
        message.warning('請配置納入計算的訂單量門檻')
        return
      }
      const cancelBands = readCancelRateBands((values as any).conditionItems)
      if (!cancelBands.length) {
        message.warning('請至少配置一個取消率檔位')
        return
      }
      if (cancelBands.some(band => band.maxRate < 0 || band.maxRate > 100)) {
        message.warning('取消率需在 0～100% 之間')
        return
      }
      if (new Set(cancelBands.map(band => band.maxRate)).size !== cancelBands.length) {
        message.warning('同一取消率檔位不可重複配置')
        return
      }
      if (cancelBands.some(band => band.score < 0)) {
        message.warning('固定加分不得為負')
        return
      }
      // 已按上界升序：上界越高（越寬鬆）的檔位不得給更多加分，擋住「取消率差反而多加分」的配置
      if (cancelBands.some((band, i) => i > 0 && band.score > cancelBands[i - 1].score)) {
        message.warning('取消率上界越高，加分不得越多')
        return
      }
    }
    // STB_07 出餐時長固定加分校驗：主檔分值必填且為正；「快速出餐固定加分」第二档可选，
    // 启用时 maxMinutes ≥ 1 且 score ≥ 1，两个都为空/0 视为不启用。
    if (ruleId === 'STB_07') {
      if (!(values as any).score || (values as any).score <= 0) {
        message.warning('請配置固定加分分值')
        return
      }
      const quick = (values as any).mealTimeQuickBand as MealTimeQuickBand | null | undefined
      const hasMinutes = quick && typeof quick.maxMinutes === 'number' && quick.maxMinutes > 0
      const hasScore = quick && typeof quick.score === 'number' && quick.score > 0
      if (hasMinutes !== hasScore) {
        message.warning('快速出餐固定加分需同时配置上界分钟与加分分值，或两列均留空以不启用本档')
        return
      }
      if (hasMinutes && ((quick!.maxMinutes as number) > MEAL_TIME_QUICK_MAX_MINUTES_LIMIT)) {
        message.warning(`出餐上界分钟需≤ ${MEAL_TIME_QUICK_MAX_MINUTES_LIMIT} 分鐘`)
        return
      }
      if (hasScore && ((quick!.score as number) > MEAL_TIME_QUICK_SCORE_LIMIT)) {
        message.warning(`快速出餐加分需≤ ${MEAL_TIME_QUICK_SCORE_LIMIT} 分`)
        return
      }
    }
    // PLT_01 已改走 DistanceDecayScorePanel（分時段滿分 + 單一衰減係數），內聯編輯不再承接該項
    // STB_09 活動加分校驗：每行需選到活動且加分分值 > 0，同一活動不得重複配置
    if (ruleId === 'STB_09') {
      const items: ActivityScoreItem[] = (values as any).activityItems || []
      if (items.length === 0) {
        message.warning('請至少配置一個活動')
        return
      }
      const codes = items.map(it => it.activityId?.trim() ?? '')
      if (codes.some(code => !code)) {
        message.warning(`第 ${codes.findIndex(code => !code) + 1} 行請選擇活動`)
        return
      }
      if (new Set(codes).size !== codes.length) {
        message.warning('同一活動不可重複添加，請刪除多餘行')
        return
      }
      for (let i = 0; i < items.length; i++) {
        if (!items[i].score || items[i].score <= 0) {
          message.warning(`第 ${i + 1} 行請配置活動加分分值`)
          return
        }
      }
    }
    // COM_01 已改用券類計分 v1 面板（檔位由面板自管頁面草稿），不再走內聯編輯的舊倍率梯度校驗
    const payload = buildRulePayload(values)
    try {
      const vo = await updateOrganicRule(ruleIdentifier(rules.find(r => r.id === ruleId)), payload)
      // 保留前端編輯過的前提條件（API 可能未返回該字段）
      const savedRule = voToRule(vo)
      if (values.prerequisites !== undefined) {
        savedRule.prerequisites = values.prerequisites
      }
      // 保留前端編輯過的屏蔽商家（API 可能未返回該字段）
      if ((values as any).blockedMerchants !== undefined) {
        savedRule.blockedMerchants = (values as any).blockedMerchants
      }
      // 保留前端編輯過的活動加分配置（API 可能未返回該字段）
      if ((values as any).activityItems !== undefined) {
        savedRule.activityItems = (values as any).activityItems
      }
      // 保留前端編輯過的倍數梯度配置（API 可能未返回該字段）
      if ((values as any).multiplierTiers !== undefined) {
        savedRule.multiplierTiers = (values as any).multiplierTiers
      }
      // 保留前端編輯過的門檻≤客單價加分配置（API 可能未返回該字段）
      if ((values as any).thresholdScore !== undefined) {
        savedRule.thresholdScore = (values as any).thresholdScore
      }
      // 保留前端編輯過的區域扶持配置（API 可能未返回該字段）
      if ((values as any).regionConfigs !== undefined) {
        savedRule.regionConfigs = (values as any).regionConfigs
      }
      // 保留 STB_07「快速出餐固定加分」第二档（Phase 1 前端草稿，后端列未接入前不会回传；Phase 2 随列上线后可删除本段保留）
      if ((values as any).mealTimeQuickBand !== undefined) {
        savedRule.mealTimeQuickBand = (values as any).mealTimeQuickBand
      }
      setRules(prev => prev.map(r => r.id === ruleId ? savedRule : r))
      message.success(t('organicTrafficScore.updateSuccess', { name: values.name }))
    } catch {
      setRules(prev => prev.map(r => r.id === ruleId ? { ...r, ...values } as OrganicScoreRule : r))
      message.success(t('organicTrafficScore.updateSuccess', { name: values.name }))
    }
    handleInlineCancel(ruleId)
  }

  /**
   * 面板共用的保存收尾：評分說明是規則已有字段，内容有變動才寫庫；
   * 後端 updateRule 是整行覆蓋，因此必須經 buildRulePayload 補齊全部字段。
   */
  const savePanelDescription = async (rule: OrganicScoreRule, description: string, draftLabel: string) => {
    if (description === rule.description) {
      message.info('已保存當前頁面草稿；刷新或離開頁面後不保留，未寫入後端。')
      return
    }
    try {
      const vo = await updateOrganicRule(ruleIdentifier(rule), buildRulePayload({ ...rule, description }))
      // 後端 Jackson non_null 可能省略空字段，因此僅採用 VO 實際返回的更新人與更新時間
      setRules(prev => prev.map(r => (r.id === rule.id ? {
        ...r,
        description,
        updatedBy: vo?.updatedBy ?? r.updatedBy,
        updatedAt: vo?.updateTime ?? r.updatedAt,
      } : r)))
      message.success(`評分說明已保存；${draftLabel}僅為當前頁面草稿`)
    } catch {
      message.warning('評分說明保存失敗，請重試')
    }
  }

  /** 券類計分 v1 面板保存：檔位配置只進頁面草稿，評分說明寫庫 */
  const handleSaveCouponPanel = async (rule: OrganicScoreRule, next: CouponScoreConfig, description: string) => {
    if (readOnly) return
    setSchemeDrafts(prev => ({ ...prev, [rule.id]: next }))
    await savePanelDescription(rule, description, '檔位配置')
  }

  /** 金字招牌面板保存：標籤分值只進頁面草稿（後端尚無對應列），評分說明寫庫 */
  const handleSaveSignboardPanel = async (rule: OrganicScoreRule, next: SignboardScoreConfig, description: string) => {
    if (readOnly) return
    setSignboardDrafts(prev => ({ ...prev, [rule.id]: next }))
    await savePanelDescription(rule, description, '標籤分值')
  }

  /**
   * 人氣商家面板保存（COM_POPULAR）：格子分值随规则落库（popularSkinConfig），评分说明同步写库；
   * 沿用门店标签的错误回滚口径——写库失败只回滚页面草稿，避免未落库的配置被读成已保存。
   */
  const handleSavePopularPanel = async (rule: OrganicScoreRule, next: PopularSkinScoreConfig, description: string) => {
    if (readOnly) return
    setPopularDrafts(prev => ({ ...prev, [rule.id]: { config: next, description } }))
    try {
      const vo = await updateOrganicRule(ruleIdentifier(rule),
        buildRulePayload({ ...rule, description, popularSkinConfig: next }))
      setRules(prev => prev.map(r => (r.id === rule.id ? {
        ...r,
        description,
        popularSkinConfig: next,
        updatedBy: vo?.updatedBy ?? r.updatedBy,
        updatedAt: vo?.updateTime ?? r.updatedAt,
      } : r)))
      setPopularDrafts(prev => { const n = { ...prev }; delete n[rule.id]; return n })
      message.success('人氣商家皮膚計分配置已保存')
    } catch {
      // request 層已彈錯，這裡只回滾頁面草稿，避免未落庫的配置被讀成已保存
      setPopularDrafts(prev => { const n = { ...prev }; delete n[rule.id]; return n })
    }
  }

  /** 门店标签面板保存：四选一标签分值清单随规则落库（storeLabelConfig），评分说明同步写库 */
  const handleSaveStoreLabelPanel = async (rule: OrganicScoreRule, next: StoreLabelScoreConfig, description: string) => {
    if (readOnly) return
    setStoreLabelDrafts(prev => ({ ...prev, [rule.id]: next }))
    try {
      const vo = await updateOrganicRule(ruleIdentifier(rule),
        buildRulePayload({ ...rule, description, storeLabelConfig: next }))
      setRules(prev => prev.map(r => (r.id === rule.id ? {
        ...r,
        description,
        storeLabelConfig: next,
        updatedBy: vo?.updatedBy ?? r.updatedBy,
        updatedAt: vo?.updateTime ?? r.updatedAt,
      } : r)))
      message.success('門店標籤計分配置已保存')
    } catch {
      // request 層已彈錯，這裡只回滾頁面草稿，避免未落庫的配置被讀成已保存
      setStoreLabelDrafts(prev => { const n = { ...prev }; delete n[rule.id]; return n })
    }
  }

  /**
   * 主營時段面板保存（STB_01）：与时段配置一并写库，并沿用 storeLabel 的错误回滚口径。
   * score 不再参与本项计算（迁移已置 0），因此不随面板改动；失败时只回滚页面草稿，
   * 避免未落库的配置被读成已保存。
   */
  const handleSaveTimePeriodPanel = async (rule: OrganicScoreRule, next: TimePeriodScoreConfig, description: string) => {
    if (readOnly) return
    setTimePeriodDrafts(prev => ({ ...prev, [rule.id]: next }))
    try {
      const vo = await updateOrganicRule(ruleIdentifier(rule),
        buildRulePayload({ ...rule, description, timePeriodConfig: next }))
      setRules(prev => prev.map(r => (r.id === rule.id ? {
        ...r,
        description,
        timePeriodConfig: next,
        updatedBy: vo?.updatedBy ?? r.updatedBy,
        updatedAt: vo?.updateTime ?? r.updatedAt,
      } : r)))
      message.success('主營時段分時段配置已保存')
    } catch {
      setTimePeriodDrafts(prev => { const n = { ...prev }; delete n[rule.id]; return n })
    }
  }

  /**
   * 全澳格價面板保存（PLT_PRICE）：与主營時段同机制，配置与评分说明一并写库（price_level_config 列），
   * 沿用 handleSaveTimePeriodPanel 的错误回滚口径：失败只回滚页面草稿，避免未落库的配置被读成已保存。
   * score 不参与本项计算（迁移已置 0），不随面板改动。
   */
  const handleSavePriceLevelPanel = async (rule: OrganicScoreRule, next: PriceLevelScoreConfig, description: string) => {
    if (readOnly) return
    setPriceLevelDrafts(prev => ({ ...prev, [rule.id]: next }))
    try {
      const vo = await updateOrganicRule(ruleIdentifier(rule),
        buildRulePayload({ ...rule, description, priceLevelConfig: next }))
      setRules(prev => prev.map(r => (r.id === rule.id ? {
        ...r,
        description,
        priceLevelConfig: next,
        updatedBy: vo?.updatedBy ?? r.updatedBy,
        updatedAt: vo?.updateTime ?? r.updatedAt,
      } : r)))
      message.success('全澳格價分檔位配置已保存')
    } catch {
      setPriceLevelDrafts(prev => { const n = { ...prev }; delete n[rule.id]; return n })
    }
  }

  /**
   * 距離衰減面板保存（PLT_01）：分時段满分（decay_period_config）、衰減係數與評分說明一併寫庫。
   * 失败时不更新页面状态，避免未落庫的配置被讀成已保存（request 層已彈錯）。
   */
  const handleSaveDecayPanel = async (rule: OrganicScoreRule, next: TimePeriodScoreConfig, coefficient: number, description: string) => {
    if (readOnly) return
    try {
      const vo = await updateOrganicRule(ruleIdentifier(rule),
        buildRulePayload({ ...rule, description, decayCoefficient: coefficient, decayPeriodConfig: next }))
      setRules(prev => prev.map(r => (r.id === rule.id ? {
        ...r,
        description,
        decayCoefficient: coefficient,
        decayPeriodConfig: next,
        updatedBy: vo?.updatedBy ?? r.updatedBy,
        updatedAt: vo?.updateTime ?? r.updatedAt,
      } : r)))
      message.success('距離衰減分時段满分配置已保存')
    } catch {
      // request 層已彈錯，這裡不回寫頁面狀態
    }
  }

  /**
   * 減免運費面板保存：報名分值、評分說明、門檻檔位與報名分護欄一併寫庫。
   * 報名計分是「報名即給分」的固定規則（平台活動與商家自建活動只生效一個），不提供關閉。
   */
  const handleSaveFreeShippingPanel = async (rule: OrganicScoreRule, next: FreeShippingScoreConfig, description: string) => {
    if (readOnly) return
    setFreeShippingDrafts(prev => ({ ...prev, [rule.id]: next }))
    try {
      const vo = await updateOrganicRule(ruleIdentifier(rule),
        buildRulePayload({ ...rule, description, score: next.enrollmentScore, freeShippingConfig: next }))
      setRules(prev => prev.map(r => (r.id === rule.id ? {
        ...r,
        description,
        score: next.enrollmentScore,
        freeShippingConfig: next,
        updatedBy: vo?.updatedBy ?? r.updatedBy,
        updatedAt: vo?.updateTime ?? r.updatedAt,
      } : r)))
      message.success('減免運費計分配置已保存')
    } catch {
      message.warning('保存失敗，未寫入後端，請重試')
    }
  }

  /**
   * 平台會員紅包面板保存：報名分、加碼檔位、評分說明一併寫庫。
   * 報名分寫回 score 字段作為規則分值摘要；加碼檔位存 member_bonus_config。
   */
  const handleSaveMemberBonusPanel = async (rule: OrganicScoreRule, next: MemberBonusScoreConfig, description: string) => {
    if (readOnly) return
    setMemberBonusDrafts(prev => ({ ...prev, [rule.id]: next }))
    try {
      const vo = await updateOrganicRule(ruleIdentifier(rule),
        buildRulePayload({ ...rule, description, score: next.enrollmentScore, memberBonusConfig: next }))
      setRules(prev => prev.map(r => (r.id === rule.id ? {
        ...r,
        description,
        score: next.enrollmentScore,
        memberBonusConfig: next,
        updatedBy: vo?.updatedBy ?? r.updatedBy,
        updatedAt: vo?.updateTime ?? r.updatedAt,
      } : r)))
      message.success('平台會員紅包計分配置已保存')
    } catch {
      message.warning('保存失敗，未寫入後端，請重試')
    }
  }

  // 排名規則說明彈窗
  const [ruleModalOpen, setRuleModalOpen] = useState(false)

  // 新增/編輯彈窗
  const [modalOpen, setModalOpen] = useState(false)
  const [editingRule, setEditingRule] = useState<OrganicScoreRule | null>(null)
  const [modalDimension, setModalDimension] = useState<ScoreDimension>(ScoreDimension.COMMERCIAL)
  const [ruleForm] = Form.useForm<RuleFormValues>()
  /** 監聽彈窗內計分方式，金額倍率時分值字段填倍率 */
  const ruleFormMode = Form.useWatch('mode', ruleForm)
  /** 梯度檔位本地狀態（彈窗內編輯） */
  const [tierRows, setTierRows] = useState<ScoreTier[]>([])
  /** 條件計分子項本地狀態（彈窗內編輯） */
  const [conditionRows, setConditionRows] = useState<ScoreConditionItem[]>([])
  /** 倍數梯度檔位本地狀態（彈窗內編輯） */
  const [multiplierTierRows, setMultiplierTierRows] = useState<MultiplierTier[]>([])
  /** 新增彈窗中選中的模板 ID */
  const [addTemplateId, setAddTemplateId] = useState<string | undefined>(undefined)

  /** 權重總和（用於校驗提示） */
  const weightTotal = useMemo(
    () => DIMENSION_ORDER.reduce((sum, d) => sum + (dimensionWeight[d] || 0), 0),
    [dimensionWeight],
  )

  /**
   * 占比条的归一分母：合计超过 100 时按比例压缩各段，避免溢出被裁切看不清结构；
   * 差额不由条子解释，由右上角合计徽标（绿/红）与底部规则行提示。
   */
  const weightBarScale = Math.max(weightTotal, DIMENSION_WEIGHT_TOTAL)

  /** 保存維度權重 */
  const handleSaveWeights = async () => {
    if (weightTotal !== DIMENSION_WEIGHT_TOTAL) {
      message.warning(t('organicTrafficScore.needEqual', { total: DIMENSION_WEIGHT_TOTAL }))
      return
    }
    setSavingWeights(true)
    try {
      const payload = DIMENSION_ORDER.map(d => ({ dimension: d, weight: dimensionWeight[d] }))
      await apiUpdateWeights(payload)
      message.success(t('organicTrafficScore.weightSaveSuccess'))
    } catch {
      // 後端不可用時僅提示
      message.info(t('organicTrafficScore.weightSaveLocalOnly'))
    } finally {
      setSavingWeights(false)
    }
  }

  /** 按維度取規則（已下架與當前品牌不適用的計分項不展示；流量均衡為真實 PLT_03 行，不再合成） */
  const getRules = (dimension: ScoreDimension): OrganicScoreRule[] =>
    rules.filter(r => r.dimension === dimension && isOrganicRuleVisible(r.id, brand))

  /** 按維度取規則並疊加關鍵字 / 狀態篩選 */
  const getFilteredRules = (dimension: ScoreDimension) => {
    const kw = keyword.trim().toLowerCase()
    return getRules(dimension).filter(r => {
      const matchStatus = statusFilter === undefined || r.status === statusFilter
      const matchKeyword = kw === ''
        || r.name.toLowerCase().includes(kw)
        || r.id.toLowerCase().includes(kw)
        || r.description.toLowerCase().includes(kw)
      return matchStatus && matchKeyword
    })
  }

  /** 切換維度時重置篩選條件 */
  const handleDimensionChange = (key: string) => {
    setActiveDimension(Number(key) as ScoreDimension)
    setKeyword('')
    setStatusFilter(undefined)
  }


  /** 打開新增彈窗 */
  const handleOpenAdd = (dimension: ScoreDimension) => {
    setEditingRule(null)
    setModalDimension(dimension)
    setAddTemplateId(undefined)
    ruleForm.resetFields()
    setTierRows([])
    setConditionRows([])
    setMultiplierTierRows([])
    setDecayPeriodRows([])
    setModalOpen(true)
  }

  /** 選擇模板後預填表單 */
  const handleSelectTemplate = (templateId: string) => {
    setAddTemplateId(templateId)
    const tpl = DEFAULT_ORGANIC_SCORE_RULES.find(r => r.id === templateId)
    if (!tpl) return
    ruleForm.setFieldsValue({
      name: tpl.name,
      description: tpl.description,
      mode: tpl.mode,
      score: tpl.score ?? 0,
      decayCoefficient: tpl.decayCoefficient,
      statDays: tpl.statDays,
      rangeScores: tpl.rangeScores ? { ...tpl.rangeScores } : undefined,
      status: tpl.status ?? ServiceStatus.ENABLED,
    } as any)
    // 重置梯度/條件行
    setTierRows(tpl.tiers ? [...tpl.tiers] : [])
    setConditionRows(tpl.conditionItems ? [...tpl.conditionItems] : [])
    setMultiplierTierRows(tpl.multiplierTiers ? [...tpl.multiplierTiers] : [])
    // PLT_01 分時段滿分：預填模板五檔，彈窗內可逐檔調整
    setDecayPeriodRows(tpl.decayPeriodConfig ? tpl.decayPeriodConfig.items.map(item => ({ ...item })) : [])
  }

  /** 當前選中的模板 */
  const selectedTemplate = addTemplateId ? DEFAULT_ORGANIC_SCORE_RULES.find(r => r.id === addTemplateId) : undefined
  /** 模板是否已被添加到列表 */
  const isTemplateDuplicate = addTemplateId ? rules.some(r => r.id === addTemplateId) : false
  /** 當前維度可用的模板選項（與列表同源的品牌/下架過濾） */
  const availableTemplates = DEFAULT_ORGANIC_SCORE_RULES.filter(r => r.dimension === modalDimension && isOrganicRuleVisible(r.id, brand))


  /** 保存評分項（新增或編輯） */
  const handleSaveRule = async () => {
    const values = await ruleForm.validateFields()

    // ===== 新增模式：模板校驗 =====
    if (!editingRule) {
      if (!addTemplateId) {
        message.warning('請選擇一個評分項模板')
        return
      }
      if (rules.some(r => r.id === addTemplateId)) {
        message.error('該評分項已配置，不可重複添加')
        return
      }
      const tpl = DEFAULT_ORGANIC_SCORE_RULES.find(r => r.id === addTemplateId)
      if (!tpl) {
        message.error('模板不存在，請重新選擇')
        return
      }
      // COM_01 模板新增時帶入門檻≤客單價加分默認配置
      if (tpl.id === 'COM_01') {
        ;(values as any).thresholdScore = tpl.thresholdScore
      }
      // PLT_03 模板新增時帶入區域配置
      if (tpl.id === 'PLT_03') {
        ;(values as any).regionConfigs = tpl.regionConfigs
        ;(values as any).blockedMerchants = tpl.blockedMerchants || []
      }
      // 模板特有參數校驗
      if (tpl.mode === ScoreMode.RULE_DEDUCTION) {
        if (!values.statDays || values.statDays <= 0) {
          message.warning('請配置統計天數')
          return
        }
        if (!(values as any).deductionPerOrder || (values as any).deductionPerOrder <= 0) {
          message.warning('請配置每單扣分分值')
          return
        }
      }
      if (tpl.id === 'PLT_01') {
        // 滿分已改分時段配置：逐行校驗（0～500 整數、時段不重複），衰減係數仍單一必填
        const decayError = validateDecayPeriodConfig({ items: decayPeriodRows })
        if (decayError) {
          message.warning(decayError)
          return
        }
        if (!(values as any).decayCoefficient || (values as any).decayCoefficient <= 0) {
          message.warning('請配置衰減係數')
          return
        }
      }
    }

    // 梯度計分模式時，將 tierRows 寫入 tiers
    if (values.mode === ScoreMode.TIERED) {
      if (tierRows.length === 0) {
        message.warning('請至少配置一個梯度檔位')
        return
      }
      values.tiers = [...tierRows]
    }
    // 條件計分模式時，將 conditionRows 寫入 conditionItems
    if (values.mode === ScoreMode.CONDITIONAL) {
      if (conditionRows.length === 0) {
        message.warning('請至少配置一組條件分值')
        return
      }
      values.conditionItems = [...conditionRows]
    }
    // 倍數梯度計分模式時，將 multiplierTierRows 寫入 multiplierTiers
    if (values.mode === ScoreMode.TIERED_MULTIPLIER) {
      if (multiplierTierRows.length === 0) {
        message.warning('請至少配置一個倍數梯度檔位')
        return
      }
      values.multiplierTiers = [...multiplierTierRows]
    }
    const payload = {
      dimension: editingRule ? editingRule.dimension : modalDimension,
      name: values.name,
      description: values.description,
      mode: values.mode,
      score: values.score,
      prerequisites: values.prerequisites,
      statDays: values.statDays,
      rangeScores: values.rangeScores ? JSON.stringify(values.rangeScores) : undefined,
      tiers: values.tiers ? JSON.stringify(values.tiers) : undefined,
      conditionItems: values.conditionItems ? JSON.stringify(values.conditionItems) : undefined,
      multiplierTiers: values.multiplierTiers ? JSON.stringify(values.multiplierTiers) : undefined,
      calcCycle: values.calcCycle,
      statDaysTotal: values.statDaysTotal,
      statDaysRecent: values.statDaysRecent,
      peakTimeRanges: values.peakTimeRanges ? JSON.stringify(values.peakTimeRanges) : undefined,
      deductionPerOrder: (values as any).deductionPerOrder,
      decayCoefficient: (values as any).decayCoefficient,
      // PLT_01 分時段满分：随创建一并落库（decay_period_config 列）
      decayPeriodConfig: addTemplateId === 'PLT_01' && decayPeriodRows.length
        ? JSON.stringify({ items: decayPeriodRows })
        : undefined,
      timeRangeScores: (values as any).timeRangeScores ? JSON.stringify((values as any).timeRangeScores) : undefined,
      // STB_09 活動加分：保留已有配置（彈窗路徑不編輯活動明細）
      activityItems: editingRule?.id === 'STB_09'
        ? JSON.stringify(editingRule.activityItems || [])
        : undefined,
      // COM_01 門檻≤客單價加分：新增時取模板預填值，編輯時保留已有配置
      thresholdScore: (values as any).thresholdScore ?? (editingRule?.id === 'COM_01' ? editingRule.thresholdScore : undefined),
      // PLT_03/PLT_04 區域配置：新增時取模板預填值，編輯時保留已有配置
      regionConfigs: (values as any).regionConfigs
        ? JSON.stringify((values as any).regionConfigs)
        : ((editingRule?.id === 'PLT_03' || editingRule?.id === 'PLT_04') ? JSON.stringify(editingRule.regionConfigs || {}) : undefined),
      blockedMerchants: editingRule?.id === 'PLT_03'
        ? JSON.stringify(editingRule.blockedMerchants || [])
        : undefined,
      status: values.status,
    }
    try {
      if (editingRule) {
        const vo = await updateOrganicRule(ruleIdentifier(editingRule), payload)
        setRules(prev => prev.map(r => r.id === editingRule.id ? voToRule(vo) : r))
        message.success(t('organicTrafficScore.updateSuccess', { name: values.name }))
      } else {
        const vo = await createOrganicRule(payload)
        const newRule = voToRule(vo)
        setRules(prev => [...prev, newRule])
        message.success(t('organicTrafficScore.addSuccess', { name: values.name }))
      }
      setModalOpen(false)
    } catch {
      // API 失敗時回退本地更新
      if (editingRule) {
        setRules(prev => prev.map(r => r.id === editingRule.id ? { ...r, ...values } : r))
      } else {
        // API 失敗時使用模板 ID 作為回退
        const tpl = DEFAULT_ORGANIC_SCORE_RULES.find(r => r.id === addTemplateId)
        const fallbackId = addTemplateId || `${modalDimension === ScoreDimension.COMMERCIAL ? 'COM' : modalDimension === ScoreDimension.PLATFORM ? 'PLT' : 'ST'}_CUSTOM_${Date.now()}`
        const newRule: OrganicScoreRule = {
          ...values,
          id: fallbackId,
          dimension: modalDimension,
          builtin: tpl?.builtin ?? false,
        }
        if (tpl) {
          newRule.name = tpl.name
          newRule.description = tpl.description
          newRule.mode = tpl.mode
        }
        if (fallbackId === 'PLT_01' && decayPeriodRows.length) {
          newRule.decayPeriodConfig = { items: decayPeriodRows.map(item => ({ ...item })) }
        }
        setRules(prev => [...prev, newRule])
      }
      setModalOpen(false)
    }
  }

  /** 啟用/停用評分項 */
  const handleToggleStatus = (record: OrganicScoreRule) => {
    // 系統不變量計分項（距離衰減等）不可停用：UI 已锁开关，此处为防御式兜底
    if (isProtectedOrganicRule(record.id)) return
    const newStatus = record.status === ServiceStatus.ENABLED ? ServiceStatus.DISABLED : ServiceStatus.ENABLED
    const actionText = newStatus === ServiceStatus.ENABLED ? t('common.enable') : t('common.disable')
    Modal.confirm({
      className: 'custom-confirm-modal',
      icon: <div className="confirm-icon-wrapper"><span className="confirm-icon-text">!</span></div>,
      title: t('organicTrafficScore.confirmToggle', { action: actionText }),
      content: t('organicTrafficScore.confirmToggleContent', { action: actionText, name: record.name }),
      okText: t('common.confirm'),
      cancelText: t('common.cancel'),
      onOk: async () => {
        try {
          await toggleOrganicRuleStatus(ruleIdentifier(record))
        } catch { /* 後端不可用時靜默回退 */ }
        setRules(prev => prev.map(r => r.id === record.id ? { ...r, status: newStatus } : r))
        message.success(t('organicTrafficScore.toggleSuccess', { action: actionText, name: record.name }))
      },
    })
  }

  /** 刪除自定義評分項 */
  const handleDelete = (record: OrganicScoreRule) => {
    // 系統不變量計分項（距離衰減等）不可刪除：UI 已隐藏删除入口，此处为防御式兜底
    if (isProtectedOrganicRule(record.id)) return
    Modal.confirm({
      className: 'custom-confirm-modal',
      icon: <div className="confirm-icon-wrapper"><span className="confirm-icon-text">!</span></div>,
      title: t('common.confirmDelete'),
      content: t('organicTrafficScore.confirmDeleteContent', { name: record.name }),
      okText: t('common.confirm'),
      cancelText: t('common.cancel'),
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          await deleteOrganicRule(ruleIdentifier(record))
        } catch { /* 後端不可用時靜默回退 */ }
        setRules(prev => prev.filter(r => r.id !== record.id))
        message.success(t('common.deleteSuccess'))
      },
    })
  }


  /** 渲染一組評分項：븩選工具條 + 可展開列表（參考規則配置菜單佈局） */
  const renderRulePanel = (dimension: ScoreDimension) => {
    const total = getRules(dimension)
    const data = getFilteredRules(dimension)
    // 只对店铺、平台维度的展示列表按编号自然升序排列，不改原规则状态或商业维度顺序。
    if (dimension === ScoreDimension.STORE || dimension === ScoreDimension.PLATFORM) {
      data.sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }))
    }
    const enabledCount = total.filter(r => r.status === ServiceStatus.ENABLED).length
    return (
      <>
        {/* 篩選工具條 */}
        <div className="algorithm-form__row">
          <Input
            disabled={false}
            allowClear
            value={keyword}
            prefix={<SearchOutlined style={{ color: 'var(--text-4)' }} />}
            placeholder={t('organicTrafficScore.searchPlaceholder')}
            style={{ width: 260 }}
            onChange={e => setKeyword(e.target.value)}
          />
          <Select
            disabled={false}
            allowClear
            value={statusFilter}
            placeholder={t('organicTrafficScore.allStatus')}
            style={{ width: 130 }}
            options={[
              { label: t('common.enable'), value: ServiceStatus.ENABLED },
              { label: t('common.disable'), value: ServiceStatus.DISABLED },
            ]}
            onChange={val => setStatusFilter(val)}
          />
          <span style={{ fontSize: 12, color: 'var(--text-3)' }}>
            {t('organicTrafficScore.statsTotal', { total: total.length, enabled: enabledCount })}{data.length !== total.length ? t('organicTrafficScore.statsFiltered', { count: data.length }) : ''}
          </span>
          {!readOnly && (
            <Button
              type="primary"
              icon={<PlusOutlined />}
              style={{ marginLeft: 'auto' }}
              onClick={() => handleOpenAdd(dimension)}
            >
              {t('organicTrafficScore.addConfig')}
            </Button>
          )}
        </div>

        {/* 可展開規則列表（參考規則配置菜單風格） */}
        <div style={{ border: '1px solid var(--border-2)', borderRadius: 8, overflow: 'hidden' }}>
          {data.length === 0 && (
            <div style={{ padding: 40, textAlign: 'center', color: 'var(--text-4)', fontSize: 13 }}>暫無評分項配置</div>
          )}
          {data.map((rule, idx) => {
            const isExpanded = !!expandedRules[rule.id]
            const { color: dimColor } = SCORE_DIMENSION_COLOR[dimension]
            return (
              <div key={rule.id} style={{
                borderTop: idx > 0 ? '1px solid #f5f5f5' : 'none',
                transition: 'background 0.2s',
              }}>
                {/* ── 主行（點擊展開/折疀） ── */}
                <div
                  onClick={() => setExpandedRules(prev => ({ ...prev, [rule.id]: !prev[rule.id] }))}
                  style={{
                    display: 'flex', alignItems: 'center',
                    padding: '14px 20px', cursor: 'pointer', userSelect: 'none',
                    background: isExpanded ? 'var(--surface-3)' : 'var(--surface-2)',
                  }}
                  onMouseEnter={e => { if (!isExpanded) e.currentTarget.style.background = 'var(--surface-3)' }}
                  onMouseLeave={e => { if (!isExpanded) e.currentTarget.style.background = 'var(--surface-2)' }}
                >
                  {/* 展開/折疀箭頭 */}
                  <span style={{
                    display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                    width: 20, height: 20, borderRadius: 4, marginRight: 10, flexShrink: 0,
                    background: isExpanded ? dimColor : '#E8E8E8',
                    transition: 'all 0.2s',
                  }}>
                    {isExpanded
                      ? <UpOutlined style={{ fontSize: 10, color: '#fff' }} />
                      : <DownOutlined style={{ fontSize: 10, color: 'var(--text-3)' }} />
                    }
                  </span>
                  {/* 規則ID */}
                  <Tag color="blue" style={{ fontSize: 11, margin: 0 }}>{RULE_DISPLAY_CODES[rule.id] ?? rule.id}</Tag>
                  <span style={{ width: 14, flexShrink: 0 }} />
                  {/* 規則名稱 */}
                  <Tooltip
                    title={rule.updatedBy || rule.updatedAt ? (
                      <span>
                        {rule.updatedBy && <>最後修改人：<strong>{rule.updatedBy}</strong></>}
                        {rule.updatedBy && rule.updatedAt && <span> · </span>}
                        {rule.updatedAt && <span>{rule.updatedAt}</span>}
                      </span>
                    ) : undefined}
                  >
                    <span style={{ fontWeight: 500, color: 'var(--text-1)', fontSize: 14 }}>{rule.name}</span>
                  </Tooltip>
                  {/* 右側：狀態 + 操作 */}
                  <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }}>
                    {isProtectedOrganicRule(rule.id) ? (
                      /* 系統不變量計分項（如距離衰減）：開關鎖定為啟用、無刪除入口——停用/刪除會讓瀑布流對應排序維度靜默失效 */
                      <Tooltip title={t('organicTrafficScore.protectedHint')}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                          <LockOutlined style={{ fontSize: 12, color: 'var(--text-3)' }} aria-hidden="true" />
                          <Switch checked disabled checkedChildren={t('common.enable')} unCheckedChildren={t('common.disable')} />
                        </span>
                      </Tooltip>
                    ) : (
                      <>
                        <Switch
                          checked={rule.status === ServiceStatus.ENABLED}
                          checkedChildren={t('common.enable')}
                          unCheckedChildren={t('common.disable')}
                          disabled={readOnly}
                          onChange={() => handleToggleStatus(rule)}
                        />
                        {!readOnly && (
                          <Button type="link" size="small" danger onClick={e => { e.stopPropagation(); handleDelete(rule) }}>{t('common.delete')}</Button>
                        )}
                      </>
                    )}
                  </div>
                </div>

                {/* ── 展開詳情區 ── */}
                {isExpanded && (() => {
                  const isEditingInline = !!inlineEditing[rule.id]
                  const form = inlineForm[rule.id] || rule
                  const tone = dimension === ScoreDimension.COMMERCIAL ? 'strategy' : dimension === ScoreDimension.PLATFORM ? 'advanced' : 'info'
                  if (rule.id === 'PLT_03') {
                    return <div className="algorithm-form__rule-body">
                      <TrafficBalancePanel
                        config={rule.trafficBalanceConfig ?? normalizeTrafficBalanceConfig(null)}
                        readOnly={readOnly}
                        stores={dbStores}
                        status={rule.status}
                        updatedBy={rule.updatedBy}
                        updatedAt={rule.updatedAt}
                        onSave={async (next, nextStatus) => {
                          // 整行覆盖语义：以当前行为底，只改 trafficBalanceConfig 与 status；后端会重新校验
                          const vo = await updateOrganicRule(ruleIdentifier(rule), buildRulePayload({ ...rule, trafficBalanceConfig: next, status: nextStatus }))
                          setRules(prev => prev.map(r => r.id === rule.id ? voToRule(vo) : r))
                          message.success(t('organicTrafficScore.updateSuccess', { name: vo.name }))
                        }} />
                    </div>
                  }
                  // 減免運費（COM_02）：報名分 + 人工配置的門檻分檔位
                  if (isFreeShippingScoreRule(rule.id)) {
                    const draft = freeShippingDrafts[rule.id]
                    const saved: FreeShippingScoreConfig = normalizeFreeShippingScoreConfig(rule.freeShippingConfig, rule.score)
                    return (
                      <div className="algorithm-form__rule-body">
                        <FreeShippingScorePanel
                          ruleName={rule.name}
                          config={draft ?? saved}
                          hasSavedConfig={!!rule.freeShippingConfig}
                          description={rule.description}
                          updatedBy={rule.updatedBy}
                          updatedAt={rule.updatedAt}
                          readOnly={readOnly}
                          onSave={(next, desc) => { void handleSaveFreeShippingPanel(rule, next, desc) }}
                        />
                      </div>
                    )
                  }
                  // 平台會員紅包（COM_06）：報名分 + 商家加碼梯度
                  if (isMemberBonusScoreRule(rule.id)) {
                    const draft = memberBonusDrafts[rule.id]
                    const saved: MemberBonusScoreConfig = normalizeMemberBonusScoreConfig(rule.memberBonusConfig)
                    return (
                      <div className="algorithm-form__rule-body">
                        <MemberBonusScorePanel
                          ruleName={rule.name}
                          config={draft ?? saved}
                          hasSavedConfig={!!rule.memberBonusConfig}
                          description={rule.description}
                          updatedBy={rule.updatedBy}
                          updatedAt={rule.updatedAt}
                          readOnly={readOnly}
                          onSave={(next, desc) => { void handleSaveMemberBonusPanel(rule, next, desc) }}
                        />
                      </div>
                    )
                  }
                  // 券類計分 v1：COM_01/03/04/05/07 共用「報名分＋門檻分＋力度分」面板，各自一份獨立草稿
                  if (isCouponScoreRule(rule.id)) {
                    const draft = schemeDrafts[rule.id]
                    return (
                      <div className="algorithm-form__rule-body">
                        <CouponScorePanel
                          ruleName={rule.name.replace('-按金額', '')}
                          config={draft ?? DEFAULT_COUPON_SCORE_CONFIG}
                          hasDraft={!!draft}
                          description={rule.description}
                          amountLabel={rule.id === 'COM_01' ? '立減金額' : '券面金額'}
                          updatedBy={rule.updatedBy}
                          updatedAt={rule.updatedAt}
                          readOnly={readOnly}
                          onSave={(next, desc) => { void handleSaveCouponPanel(rule, next, desc) }}
                        />
                      </div>
                    )
                  }
                  // 金字招牌（COM_10）：按商家已購買且在投放期內的標籤逐個累加計分
                  if (isSignboardScoreRule(rule.id)) {
                    const draft = signboardDrafts[rule.id]
                    return (
                      <div className="algorithm-form__rule-body">
                        <SignboardScorePanel
                          ruleName={rule.name}
                          config={draft ?? DEFAULT_SIGNBOARD_SCORE_CONFIG}
                          hasDraft={!!draft}
                          description={rule.description}
                          updatedBy={rule.updatedBy}
                          updatedAt={rule.updatedAt}
                          readOnly={readOnly}
                          onSave={(next, desc) => { void handleSaveSignboardPanel(rule, next, desc) }}
                        />
                      </div>
                    )
                  }
                  // 人氣商家（COM_POPULAR）：按當前生效訂單所持皮膚的「展示模式 × 皮膚等級」計分，命中取最高一檔不累加
                  if (isPopularScoreRule(rule.id)) {
                    const draft = popularDrafts[rule.id]
                    return (
                      <div className="algorithm-form__rule-body">
                        <PopularSkinScorePanel
                          ruleName={rule.name}
                          config={draft?.config ?? (rule.popularSkinConfig ?? DEFAULT_POPULAR_SKIN_SCORE_CONFIG)}
                          hasSavedConfig={!!rule.popularSkinConfig?.items?.length}
                          description={draft?.description ?? rule.description}
                          updatedBy={rule.updatedBy}
                          updatedAt={rule.updatedAt}
                          readOnly={readOnly}
                          onSave={(next, desc) => { void handleSavePopularPanel(rule, next, desc) }}
                        />
                      </div>
                    )
                  }
                  // 门店标签（STB_04）：按门店当前标签（独家/品牌/连锁/金牌）命中一档即停
                  if (isStoreLabelScoreRule(rule.id)) {
                    const draft = storeLabelDrafts[rule.id]
                    const saved = normalizeStoreLabelScoreConfig(rule.storeLabelConfig)
                    return (
                      <div className="algorithm-form__rule-body">
                        <StoreLabelScorePanel
                          ruleName={rule.name}
                          config={draft ?? saved}
                          hasSavedConfig={!!rule.storeLabelConfig?.items?.length}
                          description={rule.description}
                          updatedBy={rule.updatedBy}
                          updatedAt={rule.updatedAt}
                          readOnly={readOnly}
                          onSave={(next, desc) => { void handleSaveStoreLabelPanel(rule, next, desc) }}
                        />
                      </div>
                    )
                  }
                  // 主營時段（STB_01）：早餐/午餐/下午茶/晚餐/宵夜 五个时段各自独立配分，
                  // 当前时段由业务系统传入，命中一檔即停不累加；交互形式对齐門店標籤
                  if (isTimePeriodScoreRule(rule.id)) {
                    const draft = timePeriodDrafts[rule.id]
                    const saved = rule.timePeriodConfig ?? DEFAULT_TIME_PERIOD_SCORE_CONFIG
                    return (
                      <div className="algorithm-form__rule-body">
                        <TimePeriodScorePanel
                          ruleName={rule.name}
                          config={draft ?? saved}
                          hasSavedConfig={!!rule.timePeriodConfig?.items?.length}
                          description={rule.description}
                          updatedBy={rule.updatedBy}
                          updatedAt={rule.updatedAt}
                          readOnly={readOnly}
                          onSave={(next, desc) => { void handleSaveTimePeriodPanel(rule, next, desc) }}
                        />
                      </div>
                    )
                  }
                  // 全澳格價（PLT_PRICE）：至低/持平 两个价格档位各自独立配分，
                  // 当前档位由业务系统比价传入，命中一檔即停不累加；交互形式对齐主營時段
                  if (isPriceLevelScoreRule(rule.id)) {
                    const draft = priceLevelDrafts[rule.id]
                    const saved = rule.priceLevelConfig ?? DEFAULT_PRICE_LEVEL_SCORE_CONFIG
                    return (
                      <div className="algorithm-form__rule-body">
                        <PriceLevelScorePanel
                          ruleName={rule.name}
                          config={draft ?? saved}
                          hasSavedConfig={!!rule.priceLevelConfig?.items?.length}
                          description={rule.description}
                          updatedBy={rule.updatedBy}
                          updatedAt={rule.updatedAt}
                          readOnly={readOnly}
                          onSave={(next, desc) => { void handleSavePriceLevelPanel(rule, next, desc) }}
                        />
                      </div>
                    )
                  }
                  // 距離衰減（PLT_01）：滿分按五餐段獨立配置，衰減係數全局單一；
                  // 交互形式对齐主營時段面板，試算額外帶距離維度
                  if (isDistanceDecayRule(rule.id)) {
                    const saved = rule.decayPeriodConfig ?? DEFAULT_DECAY_PERIOD_CONFIG
                    return (
                      <div className="algorithm-form__rule-body">
                        <DistanceDecayScorePanel
                          ruleName={rule.name}
                          config={saved}
                          coefficient={rule.decayCoefficient ?? DECAY_DEFAULT_COEFFICIENT}
                          hasSavedConfig={!!rule.decayPeriodConfig?.items?.length}
                          description={rule.description}
                          updatedBy={rule.updatedBy}
                          updatedAt={rule.updatedAt}
                          readOnly={readOnly}
                          onSave={(next, coeff, desc) => { void handleSaveDecayPanel(rule, next, coeff, desc) }}
                        />
                      </div>
                    )
                  }
                  return (
                  <div className="algorithm-form__rule-body">
                    {/* ─ 元信息行：顯示模式展示信息 + 編輯按鈕 ── */}
                    <div className="organic-score-toolbar">
                      {!isEditingInline && (
                        <>
                          {/* 規則類型標籤（配置驅動，消除重複 if-else） */}
                          {(() => {
                            const tagEntry = RULE_TYPE_TAG_CONFIG[rule.id]
                            if (tagEntry) {
                              // COM_03~COM_10/STB_01/STB_09 根據 mode 動態切換標籤
                              const isDynamic = rule.mode === ScoreMode.AMOUNT_MULTIPLIER
                                && ['COM_03','COM_04','COM_05','COM_07','COM_10','STB_01','STB_09'].includes(rule.id)
                              return <Tag color={tagEntry.color} style={{ fontSize: 11, margin: 0 }}>{isDynamic ? '動態加分' : tagEntry.label}</Tag>
                            }
                            return (
                              <Tag color={SCORE_MODE_COLOR[rule.mode]} style={{ fontSize: 11, margin: 0 }}>
                                {MODE_LABEL[rule.mode]}
                              </Tag>
                            )
                          })()}

                          {/* 店鋪綜合分的取數來源在明細上方就說清楚，避免往下翻才能看到口徑 */}
                          {RULE_DATA_SOURCE_HINT[rule.id] && (
                            <span className="algorithm-form__hint" style={{ margin: 0 }}>{t(RULE_DATA_SOURCE_HINT[rule.id])}</span>
                          )}


                          {/* 最後更新信息 + 編輯按鈕：統一靠右成組（兩個 margin-left:auto 會把說明擠到中間） */}
                          <span style={{ marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', gap: 12, flexShrink: 0 }}>
                            {(rule.updatedBy || rule.updatedAt) && (
                              <span style={{ fontSize: 11, color: 'var(--text-3)', whiteSpace: 'nowrap' }}>
                                {rule.updatedBy && <>修改人：<span style={{ color: 'var(--text-2)' }}>{rule.updatedBy}</span></>}
                                {rule.updatedBy && rule.updatedAt && <span style={{ margin: '0 4px' }}>·</span>}
                                {rule.updatedAt && <span>{rule.updatedAt}</span>}
                              </span>
                            )}
                            {!readOnly && (
                              <Button size="small" icon={<EditOutlined />} onClick={() => handleInlineEdit(rule)}
                                style={{ borderRadius: 6, borderColor: 'var(--brand)', color: 'var(--brand)', fontSize: 12, height: 28 }}>
                                編輯
                              </Button>
                            )}
                          </span>
                        </>
                      )}
                    </div>

                    {/* ── 內容區：顯示模式 vs 編輯模式 ── */}
                    {!isEditingInline ? (
                      /* 顯示模式 */
                      <AlgorithmSection title="計分明細" icon={<SettingOutlined />} tone={tone}>
                        {!['COM_01', 'COM_SLOT', 'STB_02', 'STB_03', 'STB_05', 'STB_06', 'STB_07', 'STB_08', 'STB_09', 'PLT_01', 'PLT_03', 'PLT_04', 'PLT_02'].includes(rule.id)
                          && [ScoreMode.RULE_BONUS, ScoreMode.RULE_DEDUCTION, ScoreMode.DECAY, ScoreMode.AMOUNT_MULTIPLIER].includes(rule.mode) && (
                          <div className="organic-score-panel">
                            <ScoreRow label={rule.name} score={rule.score}
                              kind={rule.mode === ScoreMode.AMOUNT_MULTIPLIER ? 'multiplier' : rule.mode === ScoreMode.RULE_DEDUCTION ? 'deduction' : rule.mode === ScoreMode.DECAY ? 'base' : undefined}
                              hint={rule.mode === ScoreMode.AMOUNT_MULTIPLIER ? '金額 × 倍率 = 得分' : undefined} />
                          </div>
                        )}
                        {rule.mode === ScoreMode.CONDITIONAL && rule.conditionItems?.length && rule.id !== 'STB_02' && rule.id !== 'STB_03' && rule.id !== 'STB_05' && rule.id !== 'STB_08' && (
                          <div>
                            <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-1)', marginBottom: 8 }}>條件分值明細（{rule.conditionItems.length} 組）</div>
                            <div className="organic-score-panel organic-score-list">
                              {rule.conditionItems.map((item: ScoreConditionItem, i: number) => (
                                <ScoreRow key={i} index={i} label={item.condition} score={item.score} />
                              ))}
                            </div>
                          </div>
                        )}
                        {/* STB_09 活動加分配置只讀顯示：活動ID + 名稱 + 計分狀態 */}
                        {rule.id === 'STB_09' && (() => {
                          const items = rule.activityItems || []
                          return (
                            <div className="organic-score-panel">
                              {items.length === 0 ? (
                                <div style={{ fontSize: 12, color: 'var(--text-3)' }}>尚未配置活動，點擊右上角「編輯」後從下拉框選擇活動並設置固定加分</div>
                              ) : (
                                <div className="organic-score-list">
                                  {items.map((item, idx) => {
                                    const live = algoOptions.find(a => a.algoCode === item.activityId)
                                    const name = live?.algoName ?? item.activityName ?? '—'
                                    const status = live?.status
                                    return (
                                      <ScoreRow key={item.activityId || idx} index={idx} score={item.score}
                                        label={<span style={{ display: 'inline-flex', alignItems: 'baseline', gap: 6, minWidth: 0 }}>
                                          <span style={{ color: 'var(--text-1)', fontWeight: 500 }}>{name}</span>
                                          <span style={{ color: 'var(--text-3)', fontFamily: 'monospace', fontSize: 12 }}>（{item.activityId}）</span>
                                        </span>}
                                        hint={status === 1
                                          ? <Tag color="success" style={{ margin: 0 }}>{t('organicTrafficScore.activityStatusActive')}</Tag>
                                          : <Tag color={status === 2 ? 'warning' : 'default'} style={{ margin: 0 }}>{status === 2 ? t('organicTrafficScore.activityStatusExpired') : t('organicTrafficScore.activityStatusUnknown')}</Tag>} />
                                    )
                                  })}
                                </div>
                              )}
                              <div className="organic-score-note">
                                備注：活動資料由業務系統同步，只統計正常進行中的活動——已過期、已失效或未開始的活動一律不加分；店鋪報名進行中的活動即得該活動固定加分，多個活動獨立計分、可累加。
                              </div>
                            </div>
                          )
                        })()}
                        {/* STB_02 營業狀態配置只讀顯示 */}
                        {rule.id === 'STB_02' && (() => {
                          const defaultSTB02 = DEFAULT_ORGANIC_SCORE_RULES.find(r => r.id === 'STB_02')
                          const items = rule.conditionItems?.length ? rule.conditionItems : (defaultSTB02?.conditionItems || [])
                          return (
                          <div className="organic-score-panel">
                            <div className="organic-score-list">
                              {BUSINESS_STATE_ITEMS.map((item, idx) => {
                                const condItem = items[idx] || { condition: 'bonus', score: 0 }
                                // 系统过滤档不参与计分，因此不展示分值，避免被误读成“打烊只扣 N 分”
                                if (isFilteredBusinessState(item, condItem)) return (
                                  <div key={item.key} className="organic-score-row">
                                    <div className="organic-score-row__condition">
                                      <div className="organic-score-row__label">{item.label}</div>
                                    </div>
                                    <span className="organic-score-value organic-score-value--disabled">
                                      <span className="organic-score-value__badge">瀑布流</span>
                                      <span className="organic-score-value__number">直接過濾</span>
                                    </span>
                                    <div className="organic-score-row__hint">{item.desc}，系統直接過濾不加載到瀑布流，也不參與排名計分</div>
                                  </div>
                                )
                                // 墊底档不参与加减分：直接告诉业务系统如何排序，不给分值避免被误读成“休息只扣 N 分”
                                if (item.bottom) return (
                                  <div key={item.key} className="organic-score-row">
                                    <div className="organic-score-row__condition">
                                      <div className="organic-score-row__label">{item.label}</div>
                                    </div>
                                    <span className="organic-score-value organic-score-value--disabled">
                                      <span className="organic-score-value__badge">排序</span>
                                      <span className="organic-score-value__number">自動墊底</span>
                                    </span>
                                    <div className="organic-score-row__hint">
                                      {item.desc}；暫停期間不參與加減分，系統自動排在正常參與排序的商家之後
                                    </div>
                                  </div>
                                )
                                // 營業中固定為加分：歷史數據若被配成減分，界面仍按加分口徑展示，與編輯態鎖定一致
                                const isBonus = item.key === 'operating' ? true : condItem.condition !== 'deduction'
                                return <ScoreRow key={item.key} label={item.label} hint={item.desc}
                                  score={condItem.score} kind={isBonus ? 'bonus' : 'deduction'} />
                              })}
                            </div>
                          </div>
                          )
                        })()}
                        {/* STB_03 店鋪綜合分只讀顯示（梯度固定加分） */}
                        {rule.id === 'STB_03' && (() => {
                          const bands = readStarTierBands(rule.conditionItems)
                          const view = bands.length ? bands : DEFAULT_STAR_TIER_BANDS
                          const lowest = view[view.length - 1]?.star ?? 0
                          return (
                            <div className="organic-score-panel">
                              <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-1)', marginBottom: 8 }}>{t('organicTrafficScore.scoringRuleHeader')}</div>
                              <div className="organic-score-list">
                                {view.map((band, i) => (
                                  <ScoreRow key={`${band.star}-${i}`} index={i}
                                    label={<div style={{ display: 'flex', alignItems: 'center', gap: 8, whiteSpace: 'nowrap' }}>
                                      <span style={{ fontSize: 12, color: 'var(--text-2)', fontWeight: 500 }}>{t('organicTrafficScore.compositeScoreAtLeast')}</span>
                                      <StarTierValue star={band.star} />
                                    </div>}
                                    score={band.score} />
                                ))}
                              </div>
                              <div className="organic-score-note">
                                <span style={{ fontWeight: 600 }}>計分規則：</span>店鋪綜合分由業務系統實時傳遞，本項不做週期統計、以最新傳入值為準；傳入多少分就比對對應檔位加分（1 星 = 1 分，支持半星 0.5 分），按分數從高到低匹配，命中一檔即停、分數不累加，低於 {lowest} 分不加分。
                              </div>
                            </div>
                          )
                        })()}
                        {/* PLT_03 商家扶持自定義只讀顯示（區域維度） */}
                        {rule.id === 'PLT_03' && (() => {
                          const blocked = rule.blockedMerchants || []
                          const rc = (rule.regionConfigs || {}) as Record<string, RegionSupportConfig>
                          const activeRegion: RegionKey = plt03Region[rule.id] || 'MACAU'
                          const regionData = rc[activeRegion] || { prerequisites: 'UNCONDITIONAL', statDays: 30, tiers: [] }
                          const prereq = regionData.prerequisites || 'UNCONDITIONAL'
                          const isUnconditional = prereq === 'UNCONDITIONAL'
                          const selectedConditions: string[] = isUnconditional ? [] : (() => { try { return JSON.parse(prereq) } catch { return [] } })()
                          const tiers = regionData.tiers || []
                          const days = regionData.statDays || 30
                          const regionColor = REGION_COLORS[activeRegion]
                          return (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                              {/* 屏蔽商家（全局） */}
                              {blocked.length > 0 && (
                                <div style={{ padding: '8px 14px', background: 'var(--danger-callout)', borderRadius: 8, border: '1px solid var(--danger-border)', display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                                  <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--danger)', whiteSpace: 'nowrap' }}>🚫 屏蔽商家（{blocked.length} 家）</span>
                                  <span style={{ fontSize: 11, color: 'var(--text-3)' }}>全局生效，所有區域共享</span>
                                  <span style={{ display: 'inline-flex', gap: 4, flexWrap: 'wrap', alignItems: 'center' }}>
                                    {blocked.slice(0, 5).map(code => (
                                      <Tag key={code} color="error" style={{ fontSize: 11, margin: 0 }}>{code}</Tag>
                                    ))}
                                    {blocked.length > 5 && (
                                      <Tag
                                        color="error"
                                        style={{ fontSize: 11, margin: 0, cursor: 'pointer' }}
                                        onClick={() => {
                                          setStoreModalReadOnly(true)
                                          setTempBlockedStores(dbStores.filter(s => blocked.includes(s.storeCode)))
                                          storeSearchForm.resetFields()
                                          setStoreSearchValues({})
                                          setStoreModalVisible(true)
                                        }}
                                      >+{blocked.length - 5} 家</Tag>
                                    )}
                                  </span>
                                </div>
                              )}
                              {/* 區域切換 */}
                              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                                <Segmented
                                  value={activeRegion}
                                  disabled={false}
                                  onChange={val => setPlt03Region(prev => ({ ...prev, [rule.id]: val as RegionKey }))}
                                  options={REGION_SEGMENT_OPTIONS}
                                  style={{ background: '#f0f0f0' }}
                                />
                              </div>
                              {/* 區域配置卡片 */}
                              <div className="organic-score-panel">
                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10, flexWrap: 'wrap', gap: 8 }}>
                                  <div style={{ fontSize: 13, color: 'var(--text-2)' }}>
                                    <span style={{ fontWeight: 600, color: 'var(--text-1)' }}>統計週期：</span>過去 <span style={{ fontWeight: 600, color: regionColor.primary }}>{days}</span> 天
                                  </div>
                                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                                    <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--purple)' }}>前提條件：</span>
                                    {isUnconditional ? (
                                      <Tag color="green" style={{ fontSize: 12, margin: 0 }}>無條件</Tag>
                                    ) : (
                                      <span style={{ display: 'inline-flex', gap: 6 }}>
                                        {PLT_03_PREREQ_OPTIONS.filter(o => selectedConditions.includes(o.value)).map(o => (
                                          <Tag key={o.value} color="blue" style={{ fontSize: 12, margin: 0 }}>{o.label}</Tag>
                                        ))}
                                      </span>
                                    )}
                                  </div>
                                </div>
                                <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-1)', marginBottom: 8 }}>梯度配置</div>
                                <div className="organic-score-list">
                                  {tiers.map((tier, idx) => (
                                    <ScoreRow key={idx} index={idx} label={<>訂單量 ≤ <b>{tier.threshold}</b> 單</>}
                                      score={tier.score} />
                                  ))}
                                </div>
                              </div>
                            </div>
                          )
                        })()}
                        {/* PLT_04 訂單過熱調控自定義只讀顯示（區域維度） */}
                        {rule.id === 'PLT_04' && (() => {
                          const rc = (rule.regionConfigs || {}) as Record<string, RegionOverheatConfig>
                          const activeRegion: RegionKey = plt04Region[rule.id] || 'MACAU'
                          const regionData = rc[activeRegion] || { calcIntervalHours: 1, tiers: [] }
                          const tiers = regionData.tiers || []
                          const hours = regionData.calcIntervalHours ?? 1
                          const regionColor = REGION_COLORS[activeRegion]
                          return (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                              {/* 區域切換 */}
                              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                                <Segmented
                                  value={activeRegion}
                                  disabled={false}
                                  onChange={val => setPlt04Region(prev => ({ ...prev, [rule.id]: val as RegionKey }))}
                                  options={REGION_SEGMENT_OPTIONS}
                                  style={{ background: '#f0f0f0' }}
                                />
                              </div>
                              {/* 區域配置卡片 */}
                              <div className="organic-score-panel">
                                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                                  <div style={{ fontSize: 13, color: 'var(--text-2)' }}>
                                    <span style={{ fontWeight: 600, color: 'var(--text-1)' }}>監控方式：</span>
                                    <span style={{ fontWeight: 600, color: 'var(--purple)' }}>定時監控</span>
                                    <span style={{ margin: '0 4px', color: 'var(--text-3)' }}>·</span>
                                    <span>每 <span style={{ fontWeight: 600, color: regionColor.primary }}>{hours}</span> 小時校驗一次</span>
                                  </div>
                                </div>
                                <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-1)', marginBottom: 8 }}>梯度配置</div>
                                <div className="organic-score-list">
                                  {tiers.map((tier, idx) => (
                                    <ScoreRow key={idx} index={idx} label={<>訂單量 ≥ <b>{tier.threshold}</b> 單</>}
                                      score={tier.score} kind="deduction" />
                                  ))}
                                </div>
                              </div>
                            </div>
                          )
                        })()}
                        {/* STB_05 出餐準時率只讀顯示：只按準時率檔位查分，統計窗口與取數由業務系統負責 */}
                        {rule.id === 'STB_05' && (() => {
                          const bands = readOntimeRateBands(rule.conditionItems)
                          const view = bands.length ? bands : DEFAULT_ONTIME_RATE_BANDS
                          const lowest = view[view.length - 1]?.rate ?? 0
                          return (
                            <div className="organic-score-panel">
                              <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-1)', marginBottom: 8 }}>計分規則</div>
                              <div className="organic-score-list">
                                {view.map((band, i) => (
                                  <ScoreRow key={`${band.rate}-${i}`} index={i}
                                    label={<>出餐準時率 ≥ {band.rate}%</>} score={band.score} />
                                ))}
                              </div>
                              <div className="organic-score-note">
                                備注：準時率由業務系統定時任務計算後傳遞，非實時傳數，因此本項不提供統計天數；按準時率從高到低匹配，命中一檔即停、分數不累加，低於 {lowest}% 不得分
                              </div>
                            </div>
                          )
                        })()}
                        {/* STB_06 自動接單只讀顯示：「開啟自動接單」是固定前提條件（商家在店端設置），唯一可配項是加分分值 */}
                        {rule.id === 'STB_06' && (
                          <div className="organic-score-panel">
                            <div className="organic-score-list">
                              <ScoreRow
                                label={<span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, whiteSpace: 'nowrap' }}>
                                  開啟自動接單
                                  {/* 開關常開且禁用：只表達計分前提條件成立，本計分項的啟停由卡片頭部「狀態」開關負責 */}
                                  <Switch checked disabled checkedChildren="啟用" unCheckedChildren="停用" aria-label="自動接單計分前提條件" />
                                </span>}
                                score={rule.score || AUTO_ACCEPT_DEFAULT_SCORE} kind="bonus"
                                hint="商家在店端開啟自動接單即得分，未開啟不加分" />
                            </div>
                            <div className="organic-score-note">
                              備注：自動接單由商家在店端設置開啟，系統只讀取開啟狀態作為計分前提；本項為固定加分、不累加，與出餐時長 / 訂單取消率等計分規則互不影響
                            </div>
                          </div>
                        )}
                        {/* STB_07 出餐時長只讀顯示：主檔「開啟自動校正 + 固定加分」 + 2026-01 新增「快速出餐固定加分」第二檔（出餐時間 ≤ maxMinutes 分鐘再加 score 分） */}
                        {rule.id === 'STB_07' && (() => {
                          const quick = rule.mealTimeQuickBand ?? null
                          const quickOn = isMealTimeQuickBandEnabled(quick)
                          return (
                            <div className="organic-score-panel">
                              <div className="organic-score-list">
                                <ScoreRow
                                  label={<span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, whiteSpace: 'nowrap' }}>
                                    {t('organicTrafficScore.mealTimeAutoCorrectLabel')}
                                    {/* 開關常開且禁用：只表達計分前提條件成立，本計分項的啟停由卡片頭部「狀態」開關負責 */}
                                    <Switch checked={isMealTimeAutoCorrectEnabled(rule.prerequisites)}
                                      disabled
                                      checkedChildren="啟用" unCheckedChildren="停用"
                                      aria-label={t('organicTrafficScore.mealTimeAutoCorrectAria')} />
                                  </span>}
                                  score={rule.score || MEAL_TIME_DEFAULT_SCORE} kind="bonus"
                                  hint={t('organicTrafficScore.mealTimeAutoCorrectHint')} />
                                <ScoreRow
                                  index={1}
                                  label={quickOn
                                    ? <>出餐時間 ≤ <b>{quick!.maxMinutes}</b> {t('organicTrafficScore.minutesUnit', { defaultValue: '分鐘' })}</>
                                    : <>出餐時間 ≤ <span style={{ color: 'var(--text-3)' }}>未配置</span></>}
                                  score={quickOn ? quick!.score : 0}
                                  kind="bonus"
                                  enabled={quickOn}
                                  hint={t('organicTrafficScore.mealTimeQuickHint', { defaultValue: '命中本檔時在主檔固定加分之上再疊加一次固定加分，未配置不加分、不累加' })} />
                              </div>
                              <div className="organic-score-note">
                                {t('organicTrafficScore.mealTimeAutoCorrectNote')}
                              </div>
                            </div>
                          )
                        })()}
                        {/* 時段推薦（COM_SLOT）只讀顯示：一個模組一個配置，「購買時段推薦」是固定前提，唯一可配項是加分分值 */}
                        {rule.id === 'COM_SLOT' && (
                          <div className="organic-score-panel">
                            <div className="organic-score-list">
                              <ScoreRow label={TIME_SLOT_AD_PREREQUISITE} score={rule.score || TIME_SLOT_AD_DEFAULT_SCORE} kind="bonus"
                                hint={t('organicTrafficScore.timeSlotHint')} />
                            </div>
                            <div className="organic-score-note">
                              {t('organicTrafficScore.timeSlotNote')}
                            </div>
                          </div>
                        )}
                        {/* STB_08 訂單取消率只讀顯示：統計天數 + 納入單量門檻 + 取消率梯度加分 */}
                        {rule.id === 'STB_08' && (() => {
                          const days = rule.statDays || 30
                          const minOrders = readCancelMinOrders(rule.conditionItems) ?? DEFAULT_CANCEL_MIN_ORDERS
                          const bands = readCancelRateBands(rule.conditionItems)
                          const view = bands.length ? bands : DEFAULT_CANCEL_RATE_BANDS
                          const highest = view[view.length - 1]?.maxRate ?? 0
                          return (
                            <div className="organic-score-panel">
                              <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginBottom: 10, flexWrap: 'wrap' }}>
                                <div style={{ fontSize: 13, color: 'var(--text-2)' }}>
                                  <span style={{ fontWeight: 600, color: 'var(--text-1)' }}>{t('organicTrafficScore.statDays')}：</span>
                                  <span style={{ fontWeight: 600, color: 'var(--brand)' }}>{days}</span> {t('organicTrafficScore.daysUnit')}
                                </div>
                                <div style={{ fontSize: 13, color: 'var(--text-2)' }}>
                                  <span style={{ fontWeight: 600, color: 'var(--text-1)' }}>{t('organicTrafficScore.includeThresholdLabel')}：</span>
                                  統計期內 ≥ <span style={{ fontWeight: 600, color: 'var(--info)' }}>{minOrders}</span> {t('organicTrafficScore.orderUnit')}
                                </div>
                              </div>
                              <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-1)', marginBottom: 8 }}>{t('organicTrafficScore.scoringRuleHeader')}</div>
                              <div className="organic-score-list">
                                {view.map((band, i) => (
                                  <ScoreRow key={`${band.maxRate}-${i}`} index={i}
                                    label={<>{t('organicTrafficScore.cancelRateAtMost')} {band.maxRate}%</>} score={band.score} />
                                ))}
                              </div>
                              <div className="organic-score-note">
                                備注：只統計外賣單，自取單不納入計算；無論用戶取消還是商家取消，均計入取消率。統計期內單量低於 {minOrders} 單的商家不納入本項計算、不加分；達門檻者按取消率從低到高匹配，命中一檔即停、分數不累加，取消率高於 {highest}% 不加分。
                              </div>
                            </div>
                          )
                        })()}
                        {/* PLT_01 已改走 DistanceDecayScorePanel（分時段滿分 + 單一衰減係數），不再走通用只讀分支 */}
                        {rule.mode === ScoreMode.TIERED && rule.tiers?.length && rule.id !== 'PLT_03' && rule.id !== 'PLT_04' && (
                          <div>
                            <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-1)', marginBottom: 8 }}>梯度檔位明細（{rule.tiers.length} 檔）</div>
                            <div className="organic-score-panel organic-score-list">
                              {rule.tiers.map((tier: ScoreTier, i: number) => (
                                <ScoreRow key={i} index={i} score={tier.score}
                                  label={<>訂單 {TIER_DIRECTION_LABEL[tier.direction]} {tier.threshold} 單</>}
                                  hint={tier.statDays ? `統計 ${tier.statDays} 天` : undefined} />
                              ))}
                            </div>
                          </div>
                        )}
                        {rule.rangeScores && (
                          <div>
                            <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-1)', marginBottom: 8 }}>配送範圍分值</div>
                            <div className="organic-score-panel organic-score-list">
                              {RANGE_SCORE_KEYS.map(key => (
                                <ScoreRow key={key} label={RANGE_LABEL[key]} score={rule.rangeScores![key]} />
                              ))}
                            </div>
                          </div>
                        )}
                        {/* 備註（描述）放最下面；STB_02 固定展示系統口徑，避免庫內舊「按檔降權」文案與墊底排序衝突 */}
                        <div className="organic-score-note">{rule.id === 'STB_02' ? STB02_RULE_NOTE : rule.description}</div>
                      </AlgorithmSection>
                    ) : (
                      /* 編輯模式 */
                      <AlgorithmSection title="計分配置" icon={<SettingOutlined />} tone={tone}>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                        <div className="organic-score-config-grid">
                            {(rule.id !== 'COM_01' && rule.id !== 'COM_03' && rule.id !== 'COM_04' && rule.id !== 'COM_05' && rule.id !== 'COM_06' && rule.id !== 'COM_07' && rule.id !== 'COM_10' && rule.id !== 'COM_SLOT' && rule.id !== 'STB_01' && rule.id !== 'STB_02' && rule.id !== 'STB_03' && rule.id !== 'PLT_03' && rule.id !== 'PLT_04' && rule.id !== 'STB_05' && rule.id !== 'STB_06' && rule.id !== 'STB_07' && rule.id !== 'STB_08' && rule.id !== 'PLT_01' && rule.id !== 'STB_09') && (
                            <div>
                              <div style={{ fontSize: 12, color: 'var(--text-2)', marginBottom: 4 }}>前提條件</div>
                              <Input value={form.prerequisites || ''} maxLength={60} showCount allowClear
                                placeholder="填寫規則生效的前提條件"
                                onChange={e => setInlineForm(prev => ({ ...prev, [rule.id]: { ...prev[rule.id], prerequisites: e.target.value || undefined } }) as any)} />
                            </div>
                          )}
                          {/* PLT_03 區域扶持配置（屏蔽商家 + 區域切換 + 前提條件/統計天數/梯度） */}
                          {rule.id === 'PLT_03' && (() => {
                            const activeRegion: RegionKey = plt03Region[rule.id] || 'MACAU'
                            const rc: Record<string, RegionSupportConfig> = (form as any).regionConfigs || {}
                            const regionData = rc[activeRegion] || { prerequisites: 'UNCONDITIONAL', statDays: 30, tiers: [] }
                            const blocked: string[] = (form as any).blockedMerchants || []
                            const prereqVal = regionData.prerequisites || 'UNCONDITIONAL'
                            const isUnconditional = prereqVal === 'UNCONDITIONAL'
                            const selectedConds: string[] = isUnconditional ? [] : (() => { try { return JSON.parse(prereqVal) } catch { return [] } })()
                            const updateRegion = (key: RegionKey, patch: Partial<RegionSupportConfig>) => {
                              const cur = (form as any).regionConfigs || {}
                              const updated = { ...cur, [key]: { ...(cur[key] || {}), ...patch } }
                              setInlineForm(prev => ({ ...prev, [rule.id!]: { ...prev[rule.id!], regionConfigs: updated } }) as any)
                            }
                            return (
                              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                                {/* 屏蔽商家（全局） */}
                                <div style={{ padding: 12, background: 'var(--danger-callout)', borderRadius: 8, border: '1px solid var(--danger-border)' }}>
                                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: blocked.length > 0 ? 8 : 0 }}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                      <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--danger)', whiteSpace: 'nowrap' }}>🚫 屏蔽商家</span>
                                      <span style={{ fontSize: 11, color: 'var(--text-3)' }}>全局生效，所有區域共享</span>
                                    </div>
                                    <Button
                                      size="small"
                                      icon={<ShopOutlined />}
                                      onClick={() => {
                                        setStoreModalReadOnly(false)
                                        const currentBlocked = (form as any).blockedMerchants || []
                                        setTempBlockedStores(
                                          dbStores.filter(s => currentBlocked.includes(s.storeCode))
                                        )
                                        storeSearchForm.resetFields()
                                        setStoreSearchValues({})
                                        setStoreModalVisible(true)
                                      }}
                                    >選擇門店</Button>
                                  </div>
                                  {blocked.length > 0 && (
                                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                                      {blocked.slice(0, 3).map(code => (
                                        <Tag
                                          key={code}
                                          color="error"
                                          closable
                                          onClose={() => {
                                            setInlineForm(prev => ({ ...prev, [rule.id!]: { ...prev[rule.id!], blockedMerchants: blocked.filter(c => c !== code) } }) as any)
                                          }}
                                          style={{ fontSize: 11, margin: 0 }}
                                        >{code}</Tag>
                                      ))}
                                      {blocked.length > 3 && (
                                        <Tag
                                          color="error"
                                          style={{ fontSize: 11, margin: 0, cursor: 'pointer' }}
                                          onClick={() => {
                                            setStoreModalReadOnly(false)
                                            setTempBlockedStores(dbStores.filter(s => blocked.includes(s.storeCode)))
                                            storeSearchForm.resetFields()
                                            setStoreSearchValues({})
                                            setStoreModalVisible(true)
                                          }}
                                        >+{blocked.length - 3} 家</Tag>
                                      )}
                                    </div>
                                  )}
                                </div>
                                {/* 區域切換 */}
                                <Segmented
                                  value={activeRegion}
                                  disabled={false}
                                  onChange={val => setPlt03Region(prev => ({ ...prev, [rule.id]: val as RegionKey }))}
                                  options={REGION_SEGMENT_OPTIONS}
                                  style={{ background: '#f0f0f0', alignSelf: 'flex-start' }}
                                />
                                {/* 區域配置卡片 */}
                                <div className="organic-score-panel">
                                  {/* 前提條件 */}
                                  <div style={{ marginBottom: 12 }}>
                                    <div style={{ fontSize: 12, color: 'var(--text-2)', marginBottom: 8 }}>前提條件</div>
                                    <Radio.Group
                                      value={isUnconditional ? 'UNCONDITIONAL' : 'CONDITIONAL'}
                                      onChange={e => {
                                        const val = e.target.value
                                        updateRegion(activeRegion, { prerequisites: val === 'UNCONDITIONAL' ? 'UNCONDITIONAL' : '[]' })
                                      }}
                                      style={{ marginBottom: 8 }}
                                    >
                                      <Radio.Button value="UNCONDITIONAL">無條件</Radio.Button>
                                      <Radio.Button value="CONDITIONAL">指定條件</Radio.Button>
                                    </Radio.Group>
                                    {!isUnconditional && (
                                      <Checkbox.Group
                                        value={selectedConds}
                                        onChange={vals => {
                                          updateRegion(activeRegion, { prerequisites: JSON.stringify(vals) })
                                        }}
                                        style={{ display: 'flex', flexDirection: 'column', gap: 8 }}
                                      >
                                        {PLT_03_PREREQ_OPTIONS.map(o => (
                                          <Checkbox key={o.value} value={o.value}>{o.label}</Checkbox>
                                        ))}
                                      </Checkbox.Group>
                                    )}
                                  </div>
                                  {/* 統計天數 */}
                                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
                                    <span style={{ fontSize: 12, color: 'var(--text-2)', whiteSpace: 'nowrap' }}>統計天數</span>
                                    <InputNumber
                                      value={regionData.statDays ?? 30}
                                      min={1}
                                      max={365}
                                      style={{ width: 100 }}
                                      addonAfter="天"
                                      onChange={val => updateRegion(activeRegion, { statDays: val ?? 30 })}
                                    />
                                    <span style={{ fontSize: 11, color: 'var(--text-3)' }}>過去 N 天內的訂單數據</span>
                                  </div>
                                  {/* 梯度配置 */}
                                  <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-1)', marginBottom: 8 }}>梯度配置</div>
                                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                                    {(regionData.tiers || []).map((tier: ScoreTier, idx: number) => (
                                      <div key={idx} className="organic-score-edit-tier">
                                        <span style={{ fontSize: 12, color: 'var(--text-3)', minWidth: 20 }}>#{idx + 1}</span>
                                        <span style={{ fontSize: 12, color: 'var(--text-2)', whiteSpace: 'nowrap' }}>訂單量</span>
                                        <span style={{ fontSize: 13, color: 'var(--text-1)', fontWeight: 500 }}>≤</span>
                                        <InputNumber
                                          value={tier.threshold || undefined}
                                          min={0}
                                          style={{ width: 100 }}
                                          placeholder="輸入閾值"
                                          onChange={val => {
                                            const newTiers = [...(regionData.tiers || [])]
                                            newTiers[idx] = { ...newTiers[idx], threshold: val ?? 0 }
                                            updateRegion(activeRegion, { tiers: newTiers })
                                          }}
                                        />
                                        <span style={{ fontSize: 12, color: 'var(--text-2)', whiteSpace: 'nowrap' }}>單</span>
                                        <span style={{ fontSize: 12, color: 'var(--text-2)', whiteSpace: 'nowrap' }}>固定加分</span>
                                        <InputNumber
                                          value={tier.score || undefined}
                                          min={0}
                                          max={200}
                                          style={{ width: 110 }}
                                          addonAfter="分"
                                          placeholder="輸入分數"
                                          onChange={val => {
                                            const newTiers = [...(regionData.tiers || [])]
                                            newTiers[idx] = { ...newTiers[idx], score: val ?? 0 }
                                            updateRegion(activeRegion, { tiers: newTiers })
                                          }}
                                        />
                                        <Button
                                          type="text"
                                          danger
                                          size="small"
                                          icon={<DeleteOutlined />}
                                          onClick={() => {
                                            const newTiers = (regionData.tiers || []).filter((_: ScoreTier, i: number) => i !== idx)
                                            updateRegion(activeRegion, { tiers: newTiers })
                                          }}
                                          style={{ padding: '0 4px', marginLeft: 'auto' }}
                                        />
                                      </div>
                                    ))}
                                    <Button
                                      type="dashed"
                                      icon={<PlusOutlined />}
                                      onClick={() => {
                                        const currentTiers = regionData.tiers || []
                                        const newTiers: ScoreTier[] = [...currentTiers, { threshold: 0, direction: TierDirection.LESS_THAN, score: 0 }]
                                        updateRegion(activeRegion, { tiers: newTiers })
                                      }}
                                      style={{ width: '100%' }}
                                    >
                                      新增梯度
                                    </Button>
                                  </div>
                                </div>
                              </div>
                            )
                          })()}


                        </div>
                        {/* STB_02 營業狀態專屬配置 */}
                        {rule.id === 'STB_02' && (
                          <div className="organic-score-panel">
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                              {BUSINESS_STATE_ITEMS.map((item, idx) => {
                                const items = (form as any).conditionItems || []
                                const currentItem = items[idx] || { condition: '', score: 0 }
                                // 系统过滤档不计数，因此不给加/减分配置入口，避免配出“打烊只扣 N 分”的矛盾口径
                                if (isFilteredBusinessState(item, currentItem)) return (
                                  <div key={item.key} className="organic-score-edit-tier">
                                    <div>
                                      <div style={{ fontSize: 12, color: 'var(--text-1)', fontWeight: 500 }}>{item.label}</div>
                                      <div style={{ fontSize: 11, color: 'var(--text-3)' }}>{item.desc}</div>
                                    </div>
                                    <span style={{ marginLeft: 'auto', fontSize: 12, color: 'var(--text-3)' }}>由系統直接過濾，不加載到瀑布流，無需配置分值</span>
                                  </div>
                                )
                                // 墊底档不给加/减分配置入口：排序由系統統一處理，避免運營配出“休息扣 N 分”的錯誤預期
                                if (item.bottom) return (
                                  <div key={item.key} className="organic-score-edit-tier">
                                    <div>
                                      <div style={{ fontSize: 12, color: 'var(--text-1)', fontWeight: 500 }}>{item.label}</div>
                                      <div style={{ fontSize: 11, color: 'var(--text-3)' }}>{item.desc}</div>
                                    </div>
                                    <span style={{ marginLeft: 'auto', fontSize: 12, color: 'var(--text-3)' }}>系統自動墊底排序，排在正常參與排序的商家之後，無需配置加減分</span>
                                  </div>
                                )
                                // 營業中只能加分：下拉鎖定「固定加分」，不允許改成固定減分
                                const lockBonus = item.key === 'operating'
                                return (
                                  <div key={item.key} className="organic-score-edit-tier">
                                    <div>
                                      <div style={{ fontSize: 12, color: 'var(--text-1)', fontWeight: 500 }}>{item.label}</div>
                                      <div style={{ fontSize: 11, color: 'var(--text-3)' }}>{item.desc}</div>
                                    </div>
                                    <Select
                                      value={lockBonus ? 'bonus' : currentItem.condition === 'deduction' ? 'deduction' : 'bonus'}
                                      style={{ width: 110 }}
                                      disabled={lockBonus}
                                      options={[
                                        { label: <span style={{ color: 'var(--success)', fontWeight: 500 }}>固定加分</span>, value: 'bonus' },
                                        { label: <span style={{ color: 'var(--danger)', fontWeight: 500 }}>固定減分</span>, value: 'deduction' },
                                      ]}
                                      labelRender={(props) => {
                                        const isBonus = props.value === 'bonus'
                                        return <span style={{ color: isBonus ? 'var(--success)' : 'var(--danger)', fontWeight: 500 }}>{isBonus ? '固定加分' : '固定減分'}</span>
                                      }}
                                      onChange={val => {
                                        const newItems = [...(form as any).conditionItems || []]
                                        newItems[idx] = { ...currentItem, condition: val }
                                        setInlineForm(prev => ({ ...prev, [rule.id]: { ...prev[rule.id], conditionItems: newItems } }) as any)
                                      }}
                                    />
                                    <InputNumber
                                      value={currentItem.score}
                                      min={0}
                                      max={100}
                                      style={{ width: 130 }}
                                      addonAfter="分"
                                      placeholder="輸入分數"
                                      onChange={val => {
                                        const newItems = [...(form as any).conditionItems || []]
                                        newItems[idx] = { ...currentItem, score: val ?? 0 }
                                        setInlineForm(prev => ({ ...prev, [rule.id]: { ...prev[rule.id], conditionItems: newItems } }) as any)
                                      }}
                                    />
                                  </div>
                                )
                              })}
                            </div>
                          </div>
                        )}
                        {/* STB_03 店鋪綜合分專屬配置（梯度固定加分） */}
                        {rule.id === 'STB_03' && (() => {
                          const bands = readStarTierBands((form as any).conditionItems)
                          const list = bands.length ? bands : DEFAULT_STAR_TIER_BANDS
                          // 編輯中保持行序不跳（改分數時重排會丟焦點），入庫前再由 handleInlineSave 按分數降序收斂
                          const patchBands = (next: StarTierBand[]) => setInlineForm(prev => ({
                            ...prev,
                            [rule.id!]: {
                              ...prev[rule.id!],
                              conditionItems: next.map(band => ({ condition: STAR_TIER_CONDITION, star: band.star, score: band.score })),
                            },
                          }) as any)
                          const patchBand = (idx: number, patch: Partial<StarTierBand>) =>
                            patchBands(list.map((band, j) => (j === idx ? { ...band, ...patch } : band)))
                          const addBand = () => {
                            const last = list[list.length - 1]
                            patchBands([...list, {
                              star: last ? Math.max(STAR_TIER_STEP, +(last.star - STAR_TIER_STEP).toFixed(1)) : STAR_TIER_MAX,
                              score: last?.score ?? 0,
                            }])
                          }
                          return (
                            <div className="organic-score-panel">
                              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                                <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-1)' }}>{t('organicTrafficScore.tierConfig')}</span>
                                <Button size="small" type="link" icon={<PlusOutlined aria-hidden="true" />} onClick={addBand}
                                  style={{ color: 'var(--brand)' }}>{t('organicTrafficScore.addTier')}</Button>
                              </div>
                              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                                {list.map((band, idx) => (
                                  <div key={idx} className="organic-score-edit-row" style={{ flexWrap: 'wrap' }}>
                                    <span style={{ fontSize: 12, color: 'var(--text-3)', minWidth: 20 }}>#{idx + 1}</span>
                                    <span style={{ fontSize: 13, color: 'var(--text-1)', whiteSpace: 'nowrap' }}>{t('organicTrafficScore.compositeScoreAtLeast')}</span>
                                    <Rate aria-label={`第 ${idx + 1} 檔店鋪綜合分`} allowHalf value={band.star} count={STAR_TIER_MAX}
                                      style={{ fontSize: 18 }} onChange={val => patchBand(idx, { star: val > 0 ? val : STAR_TIER_STEP })} />
                                    <span style={{ fontSize: 12, color: 'var(--text-2)', fontWeight: 600 }}>{band.star.toFixed(1)} {t('organicTrafficScore.scoreUnit')}</span>
                                    <span style={{ fontSize: 12, color: 'var(--success)', fontWeight: 500, whiteSpace: 'nowrap' }}>{t('organicTrafficScore.fixedBonusLabel')}</span>
                                    <InputNumber aria-label={`第 ${idx + 1} 檔加分`} value={band.score} min={0} max={1000}
                                      style={{ width: 120 }} addonAfter={t('organicTrafficScore.scoreUnit')} placeholder={t('organicTrafficScore.scorePlaceholder')}
                                      onChange={val => patchBand(idx, { score: val ?? 0 })} />
                                    <Button aria-label={`刪除第 ${idx + 1} 檔`} size="small" type="text" danger icon={<DeleteOutlined />}
                                      disabled={list.length <= 1} style={{ marginLeft: 'auto' }}
                                      onClick={() => patchBands(list.filter((_, j) => j !== idx))} />
                                  </div>
                                ))}
                              </div>
                              <div className="organic-score-note">
                                <span style={{ fontWeight: 600 }}>計分規則：</span>店鋪綜合分由業務系統實時傳遞，本項不做週期統計、以最新傳入值為準；傳入多少分就比對對應檔位加分（1 星 = 1 分，點擊星星可選半星 0.5 分），按分數從高到低匹配，命中一檔即停、分數不累加，低於最低檔不加分。
                              </div>
                            </div>
                          )
                        })()}
                        {/* PLT_04 訂單過熱調控自定義編輯（區域維度） */}
                        {rule.id === 'PLT_04' && (() => {
                          const activeRegion: RegionKey = plt04Region[rule.id] || 'MACAU'
                          const rc: Record<string, RegionOverheatConfig> = (form as any).regionConfigs || {}
                          const regionData = rc[activeRegion] || { calcIntervalHours: 1, tiers: [] }
                          const regionColor = REGION_COLORS[activeRegion]
                          const updateRegion = (key: RegionKey, patch: Partial<RegionOverheatConfig>) => {
                            const cur = (form as any).regionConfigs || {}
                            const updated = { ...cur, [key]: { ...(cur[key] || {}), ...patch } }
                            setInlineForm(prev => ({ ...prev, [rule.id!]: { ...prev[rule.id!], regionConfigs: updated } }) as any)
                          }
                          return (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                              {/* 區域切換 */}
                              <Segmented
                                value={activeRegion}
                                onChange={val => setPlt04Region(prev => ({ ...prev, [rule.id]: val as RegionKey }))}
                                options={REGION_SEGMENT_OPTIONS}
                                style={{ background: '#f0f0f0', alignSelf: 'flex-start' }}
                              />
                              {/* 區域配置卡片 */}
                              <div className="organic-score-panel">
                                {/* 校驗間隔 */}
                                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
                                  <span style={{ fontSize: 12, color: 'var(--text-2)', whiteSpace: 'nowrap' }}>監控方式</span>
                                  <Tag color="purple" style={{ fontSize: 12, margin: 0 }}>定時監控</Tag>
                                  <span style={{ fontSize: 12, color: 'var(--text-2)', whiteSpace: 'nowrap' }}>校驗間隔</span>
                                  <InputNumber
                                    value={regionData.calcIntervalHours ?? 1}
                                    min={0.1}
                                    max={24}
                                    step={0.5}
                                    style={{ width: 120 }}
                                    addonAfter="小時"
                                    placeholder="輸入小時數"
                                    onChange={val => updateRegion(activeRegion, { calcIntervalHours: val ?? 1 })}
                                  />
                                  <span style={{ fontSize: 11, color: 'var(--text-3)' }}>（如 0.5 = 30 分鐘）</span>
                                </div>
                                {/* 梯度配置 */}
                                <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-1)', marginBottom: 8 }}>梯度配置</div>
                                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                                  {(regionData.tiers || []).map((tier: ScoreTier, idx: number) => (
                                    <div key={idx} className="organic-score-edit-tier">
                                      <span style={{ fontSize: 12, color: 'var(--text-3)', minWidth: 20 }}>#{idx + 1}</span>
                                      <span style={{ fontSize: 12, color: 'var(--text-2)', whiteSpace: 'nowrap' }}>訂單量</span>
                                      <span style={{ fontSize: 13, color: 'var(--text-1)', fontWeight: 500 }}>≥</span>
                                      <InputNumber
                                        value={tier.threshold || undefined}
                                        min={0}
                                        style={{ width: 100 }}
                                        placeholder="輸入閾值"
                                        onChange={val => {
                                          const newTiers = [...(regionData.tiers || [])]
                                          newTiers[idx] = { ...newTiers[idx], threshold: val ?? 0 }
                                          updateRegion(activeRegion, { tiers: newTiers })
                                        }}
                                      />
                                      <span style={{ fontSize: 12, color: 'var(--text-2)', whiteSpace: 'nowrap' }}>單</span>
                                      <span style={{ fontSize: 12, color: 'var(--danger)', whiteSpace: 'nowrap' }}>固定減分</span>
                                      <InputNumber
                                        value={Math.abs(tier.score) || undefined}
                                        min={0}
                                        max={200}
                                        style={{ width: 110 }}
                                        addonAfter="分"
                                        placeholder="輸入分數"
                                        onChange={val => {
                                          const newTiers = [...(regionData.tiers || [])]
                                          newTiers[idx] = { ...newTiers[idx], score: -(val ?? 0) }
                                          updateRegion(activeRegion, { tiers: newTiers })
                                        }}
                                      />
                                      <Button
                                        type="text"
                                        danger
                                        size="small"
                                        icon={<DeleteOutlined />}
                                        onClick={() => {
                                          const newTiers = (regionData.tiers || []).filter((_: ScoreTier, i: number) => i !== idx)
                                          updateRegion(activeRegion, { tiers: newTiers })
                                        }}
                                        style={{ padding: '0 4px', marginLeft: 'auto' }}
                                      />
                                    </div>
                                  ))}
                                  <Button
                                    type="dashed"
                                    icon={<PlusOutlined />}
                                    onClick={() => {
                                      const currentTiers = regionData.tiers || []
                                      const newTiers: ScoreTier[] = [...currentTiers, { threshold: 0, direction: TierDirection.MORE_THAN, score: 0 }]
                                      updateRegion(activeRegion, { tiers: newTiers })
                                    }}
                                    style={{ width: '100%' }}
                                  >
                                    新增梯度
                                  </Button>
                                </div>
                              </div>
                            </div>
                          )
                        })()}
                        {/* STB_05 出餐準時率編輯：只配準時率檔位與分值（率越高分越多，統計窗口由業務系統定時任務負責） */}
                        {rule.id === 'STB_05' && (() => {
                          const bands = readOntimeRateBands((form as any).conditionItems)
                          const list = bands.length ? bands : DEFAULT_ONTIME_RATE_BANDS
                          // 編輯中保持行序不跳（改率值時重排會丟焦點），入庫前再由 handleInlineSave 按率降序收斂
                          const patchBands = (next: OntimeRateBand[]) =>
                            setInlineForm(prev => ({ ...prev, [rule.id!]: {
                              ...prev[rule.id!],
                              conditionItems: next.map(band => ({ condition: ONTIME_RATE_CONDITION, rate: band.rate, score: band.score })),
                            } }) as any)
                          const addBand = () => {
                            const last = list[list.length - 1]
                            patchBands([...list, { rate: last ? Math.max(0, last.rate - 10) : 100, score: last?.score ?? 10 }])
                          }
                          return (
                            <div className="organic-score-panel">
                              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                                <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-1)' }}>計分規則</span>
                                <Button size="small" type="link" icon={<PlusOutlined aria-hidden="true" />} onClick={addBand}
                                  style={{ color: 'var(--brand)' }}>添加檔位</Button>
                              </div>
                              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                                {list.map((band, i) => (
                                  <div key={i} className="organic-score-edit-row" style={{ flexWrap: 'wrap' }}>
                                    <span style={{ fontSize: 13, color: 'var(--text-1)' }}>出餐準時率 ≥</span>
                                    <InputNumber aria-label={`第 ${i + 1} 檔準時率`} value={band.rate} min={0} max={100} precision={1}
                                      onChange={val => patchBands(list.map((item, j) => j === i ? { ...item, rate: val ?? 0 } : item))}
                                      style={{ width: 130 }} addonAfter="%" />
                                    <span style={{ fontSize: 13, color: 'var(--text-2)' }}>→ 得</span>
                                    <InputNumber aria-label={`第 ${i + 1} 檔分值`} value={band.score} min={0} max={1000}
                                      onChange={val => patchBands(list.map((item, j) => j === i ? { ...item, score: val ?? 0 } : item))}
                                      style={{ width: 120 }} addonAfter="分" />
                                    <Button aria-label={`刪除第 ${i + 1} 檔`} size="small" type="text" danger icon={<DeleteOutlined />}
                                      disabled={list.length <= 1} onClick={() => patchBands(list.filter((_, j) => j !== i))} />
                                  </div>
                                ))}
                              </div>
                              <div className="organic-score-note">
                                備注：準時率由業務系統定時任務計算後傳遞，非實時傳數，因此本項不提供統計天數；按準時率從高到低匹配，命中一檔即停、分數不累加，低於最低檔不得分
                              </div>
                            </div>
                          )
                        })()}
                        {/* STB_06 自動接單編輯面板：前提條件固定常開（唯讀展示），唯一可編輯項是固定加分分值 */}
                        {rule.id === 'STB_06' && (
                          <div className="organic-score-panel">
                            <div className="organic-score-edit-tier">
                              <span className="organic-score-edit-tier__label">開啟自動接單</span>
                              <Switch checked disabled checkedChildren="啟用" unCheckedChildren="停用" aria-label="自動接單計分前提條件" />
                              <span style={{ fontSize: 12, color: 'var(--success)', fontWeight: 500 }}>固定加分</span>
                              <InputNumber value={form.score} min={0} max={200} style={{ width: 130 }}
                                addonAfter="分" placeholder="輸入分數"
                                onChange={val => setInlineForm(prev => ({ ...prev, [rule.id]: { ...prev[rule.id], score: val ?? 0 } }) as any)} />
                            </div>
                            <div className="organic-score-note">
                              備注：「開啟自動接單」為固定計分前提（商家在店端設置），此處不需改動；本計分項的啟停使用卡片頭部「狀態」開關
                            </div>
                          </div>
                        )}
                        {/* STB_07 出餐時長編輯面板：主檔「開啟自動校正 + 固定加分」（寫 prerequisites/score） + 2026-01 新增「快速出餐固定加分」第二檔（寫 mealTimeQuickBand） */}
                        {rule.id === 'STB_07' && (() => {
                          const quick: MealTimeQuickBand = (form as any).mealTimeQuickBand ?? structuredClone(DEFAULT_MEAL_TIME_QUICK_BAND)
                          const patchQuick = (next: Partial<MealTimeQuickBand>) => setInlineForm(prev => ({
                            ...prev,
                            [rule.id]: { ...prev[rule.id], mealTimeQuickBand: { ...quick, ...next } },
                          }) as any)
                          return (
                            <div className="organic-score-panel">
                              <div className="organic-score-edit-tier">
                                <span className="organic-score-edit-tier__label">{t('organicTrafficScore.mealTimeAutoCorrectLabel')}</span>
                                <Switch checked={isMealTimeAutoCorrectEnabled(form.prerequisites)}
                                  checkedChildren="啟用" unCheckedChildren="停用"
                                  aria-label={t('organicTrafficScore.mealTimeAutoCorrectAria')}
                                  onChange={checked => setInlineForm(prev => ({
                                    ...prev,
                                    [rule.id]: { ...prev[rule.id], prerequisites: checked ? MEAL_TIME_AUTO_CORRECT_ON : MEAL_TIME_AUTO_CORRECT_OFF },
                                  }) as any)} />
                                <span style={{ fontSize: 12, color: 'var(--success)', fontWeight: 500 }}>{t('organicTrafficScore.fixedBonusLabel')}</span>
                                <InputNumber aria-label={t('organicTrafficScore.mealTimeScoreAria')} value={form.score ?? MEAL_TIME_DEFAULT_SCORE} min={1} max={500} style={{ width: 130 }}
                                  addonAfter={t('organicTrafficScore.scoreUnit')} placeholder={t('organicTrafficScore.scorePlaceholder')}
                                  onChange={val => setInlineForm(prev => ({ ...prev, [rule.id]: { ...prev[rule.id], score: val ?? 0 } }) as any)} />
                              </div>
                              {/* 2026-01 新增：出餐時間 ≤ xx 分鐘 → 加 xx 分；留空即不啟用本檔 */}
                              <div className="organic-score-edit-tier">
                                <span className="organic-score-edit-tier__label">{t('organicTrafficScore.mealTimeQuickLabel', { defaultValue: '快速出餐固定加分' })}</span>
                                <span style={{ fontSize: 12, color: 'var(--text-2)', whiteSpace: 'nowrap' }}>{t('organicTrafficScore.mealTimeQuickPrefix', { defaultValue: '出餐時間 ≤' })}</span>
                                <InputNumber aria-label={t('organicTrafficScore.mealTimeQuickMinutesAria', { defaultValue: '快速出餐分鐘上界' })}
                                  value={quick.maxMinutes} min={0} max={MEAL_TIME_QUICK_MAX_MINUTES_LIMIT} precision={0} style={{ width: 120 }}
                                  addonAfter={t('organicTrafficScore.minutesUnit', { defaultValue: '分鐘' })}
                                  placeholder={t('organicTrafficScore.mealTimeQuickMinutesPlaceholder', { defaultValue: '上界分鐘' })}
                                  onChange={val => patchQuick({ maxMinutes: val ?? null })} />
                                <span style={{ fontSize: 12, color: 'var(--success)', fontWeight: 500 }}>{t('organicTrafficScore.fixedBonusLabel')}</span>
                                <InputNumber aria-label={t('organicTrafficScore.mealTimeQuickScoreAria', { defaultValue: '快速出餐加分' })}
                                  value={quick.score} min={0} max={MEAL_TIME_QUICK_SCORE_LIMIT} precision={0} style={{ width: 130 }}
                                  addonAfter={t('organicTrafficScore.scoreUnit')}
                                  placeholder={t('organicTrafficScore.scorePlaceholder')}
                                  onChange={val => patchQuick({ score: val ?? 0 })} />
                                <Button size="small" type="link" style={{ color: 'var(--text-3)' }}
                                  onClick={() => patchQuick({ maxMinutes: null, score: 0 })}>
                                  {t('organicTrafficScore.mealTimeQuickClear', { defaultValue: '停用本檔' })}
                                </Button>
                              </div>
                              <div className="organic-score-note">
                                {t('organicTrafficScore.mealTimeAutoCorrectEditNote')}
                              </div>
                            </div>
                          )
                        })()}
                        {/* 時段推薦（COM_SLOT）編輯面板：只有一個配置項，改固定加分分值 */}
                        {rule.id === 'COM_SLOT' && (
                          <div className="organic-score-panel">
                            <div className="organic-score-edit-tier">
                              <span className="organic-score-edit-tier__label">{TIME_SLOT_AD_PREREQUISITE}</span>
                              <span style={{ fontSize: 12, color: 'var(--success)', fontWeight: 500 }}>固定加分</span>
                              <InputNumber aria-label={t('organicTrafficScore.timeSlotScoreAria')} value={form.score ?? TIME_SLOT_AD_DEFAULT_SCORE} min={0} max={200} style={{ width: 130 }}
                                addonAfter="分" placeholder="輸入分數"
                                onChange={val => setInlineForm(prev => ({ ...prev, [rule.id]: { ...prev[rule.id], score: val ?? 0 } }) as any)} />
                            </div>
                            <div className="organic-score-note">
                              {t('organicTrafficScore.timeSlotEditNote', { label: TIME_SLOT_AD_PREREQUISITE })}
                            </div>
                          </div>
                        )}
                        {/* STB_08 訂單取消率編輯：取消率梯度加分（含統計天數、納入門檻、外賣單口徑） */}
                        {rule.id === 'STB_08' && (() => {
                          const bands = readCancelRateBands((form as any).conditionItems)
                          const list = bands.length ? bands : DEFAULT_CANCEL_RATE_BANDS
                          const minOrders = readCancelMinOrders((form as any).conditionItems) ?? DEFAULT_CANCEL_MIN_ORDERS
                          const days = (form as any).statDays ?? 30
                          // 編輯中保持行序不跳（改上界時重排會丟焦點），入庫前再由 handleInlineSave 按上界升序收斂
                          // 檔位與門檻共用一個寫入器：兩者都重寫 conditionItems，避免只改門檻時丟檔位順序
                          const writeItems = (nextBands: CancelRateBand[], nextMinOrders: number) =>
                            setInlineForm(prev => ({ ...prev, [rule.id!]: {
                              ...prev[rule.id!],
                              conditionItems: [
                                ...nextBands.map(band => ({ condition: CANCEL_RATE_CONDITION, rate: band.maxRate, score: band.score })),
                                { condition: CANCEL_SAMPLE_CONDITION, minOrders: nextMinOrders, score: 0 },
                              ],
                            } }) as any)
                          const patchBand = (idx: number, patch: Partial<CancelRateBand>) =>
                            writeItems(list.map((band, j) => (j === idx ? { ...band, ...patch } : band)), minOrders)
                          const addBand = () => {
                            const last = list[list.length - 1]
                            writeItems([...list, { maxRate: last ? last.maxRate + 2 : 1, score: last ? Math.max(0, last.score - 10) : 10 }], minOrders)
                          }
                          return (
                            <div className="organic-score-panel">
                              <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginBottom: 12, flexWrap: 'wrap' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                  <span style={{ fontSize: 12, color: 'var(--text-2)', whiteSpace: 'nowrap' }}>{t('organicTrafficScore.statDays')}</span>
                                  <InputNumber
                                    aria-label="訂單取消率統計天數"
                                    value={days}
                                    min={1} max={365} style={{ width: 110 }}
                                    addonAfter={t('organicTrafficScore.daysUnit')}
                                    onChange={val => setInlineForm(prev => ({ ...prev, [rule.id!]: { ...prev[rule.id!], statDays: val ?? 30 } }) as any)}
                                  />
                                </div>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                  <span style={{ fontSize: 12, color: 'var(--text-2)', whiteSpace: 'nowrap' }}>{t('organicTrafficScore.orderCountAtLeast')}</span>
                                  <InputNumber
                                    aria-label="納入門檻訂單量" value={minOrders}
                                    min={1} max={100000} precision={0} style={{ width: 120 }}
                                    addonAfter={t('organicTrafficScore.orderUnit')}
                                    onChange={val => writeItems(list, val ?? DEFAULT_CANCEL_MIN_ORDERS)}
                                  />
                                  <span style={{ fontSize: 11, color: 'var(--text-3)' }}>{t('organicTrafficScore.minOrderHint')}</span>
                                </div>
                              </div>
                              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                                <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-1)' }}>{t('organicTrafficScore.scoringRuleHeader')}</span>
                                <Button size="small" type="link" icon={<PlusOutlined aria-hidden="true" />} onClick={addBand}
                                  style={{ color: 'var(--brand)' }}>{t('organicTrafficScore.addTier')}</Button>
                              </div>
                              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                                {list.map((band, i) => (
                                  <div key={i} className="organic-score-edit-row" style={{ flexWrap: 'wrap' }}>
                                    <span style={{ fontSize: 13, color: 'var(--text-1)' }}>{t('organicTrafficScore.cancelRateAtMost')}</span>
                                    <InputNumber aria-label={`第 ${i + 1} 檔取消率上限`} value={band.maxRate} min={0} max={100} precision={1}
                                      onChange={val => patchBand(i, { maxRate: val ?? 0 })}
                                      style={{ width: 140 }} addonAfter="%" />
                                    <span style={{ fontSize: 13, color: 'var(--text-2)' }}>→ {t('organicTrafficScore.fixedBonusLabel')}</span>
                                    <InputNumber aria-label={`第 ${i + 1} 檔分值`} value={band.score} min={0} max={1000}
                                      onChange={val => patchBand(i, { score: val ?? 0 })}
                                      style={{ width: 120 }} addonAfter={t('organicTrafficScore.scoreUnit')} />
                                    <Button aria-label={`刪除第 ${i + 1} 檔`} size="small" type="text" danger icon={<DeleteOutlined />}
                                      disabled={list.length <= 1} onClick={() => writeItems(list.filter((_, j) => j !== i), minOrders)} />
                                  </div>
                                ))}
                              </div>
                              <div className="organic-score-note">
                                備注：只統計外賣單，自取單不納入計算；無論用戶取消還是商家取消，均計入取消率。按取消率從低到高匹配，命中一檔即停、分數不累加，高於最高檔不加分。
                              </div>
                            </div>
                          )
                        })()}
                        {/* PLT_01 已改走 DistanceDecayScorePanel（分時段滿分 + 單一衰減係數），不再需要舊滿分/係數內聯編輯器 */}
                        {/* STB_09 活動加分自定義編輯：下拉選中活動即帶出名與狀態，不需再點查詢（暫對接算法庫） */}
                        {rule.id === 'STB_09' && (() => {
                          const items: ActivityScoreItem[] = ((form as any).activityItems || [])
                          const pickedCodes = new Set(items.map(it => it.activityId?.trim()).filter(Boolean))
                          const activityChoices = algoOptions
                            .filter(a => !!a.algoCode)
                            .map(a => ({ value: a.algoCode as string, label: `${a.algoName ?? a.algoCode}（${a.algoCode}）` }))
                          return (
                            <div className="organic-score-panel">
                              {items.length === 0 ? (
                                <div style={{ fontSize: 12, color: 'var(--text-3)', textAlign: 'center', padding: '10px 0' }}>尚未添加活動，點擊下方「添加活動」，從下拉框選中即自動帶出活動名稱與狀態</div>
                              ) : (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                                  {items.map((item, idx) => {
                                    const code = item.activityId?.trim()
                                    const live = algoOptions.find(a => a.algoCode === code)
                                    return (
                                      <div key={idx} className="organic-score-edit-row" style={{ flexWrap: 'wrap' }}>
                                        <span style={{ fontSize: 12, color: 'var(--text-3)', minWidth: 20 }}>#{idx + 1}</span>
                                        <Select
                                          aria-label={`第 ${idx + 1} 行活動`}
                                          showSearch allowClear
                                          value={code || undefined}
                                          placeholder={t('organicTrafficScore.activitySelectPlaceholder')}
                                          style={{ minWidth: 280, flex: '1 1 280px' }}
                                          // 已被其他行選中的活動置灰，從入口避免同一活動重複加分
                                          options={activityChoices.map(o => ({
                                            ...o,
                                            disabled: o.value !== code && pickedCodes.has(o.value),
                                          }))}
                                          filterOption={(input, option) => {
                                            const kw = input.trim().toLowerCase()
                                            return !kw
                                              || String(option?.label ?? '').toLowerCase().includes(kw)
                                              || String(option?.value ?? '').toLowerCase().includes(kw)
                                          }}
                                          onChange={(val?: string) => {
                                            const picked = algoOptions.find(a => a.algoCode === val)
                                            updateActivityItem(rule.id, idx, {
                                              activityId: val ?? '',
                                              activityName: picked?.algoName ?? val,
                                            })
                                          }}
                                        />
                                        <Tag color={live?.status === 1 ? 'success' : live?.status === 2 ? 'warning' : 'default'} style={{ margin: 0 }}>
                                          {live?.status === 1 ? t('organicTrafficScore.activityStatusActive') : live?.status === 2 ? t('organicTrafficScore.activityStatusExpired') : t('organicTrafficScore.activityStatusUnknown')}
                                        </Tag>
                                        <span style={{ fontSize: 12, color: 'var(--success)', fontWeight: 500, whiteSpace: 'nowrap' }}>{t('organicTrafficScore.fixedBonusLabel')}</span>
                                        <InputNumber aria-label={`第 ${idx + 1} 行加分分值`} value={item.score || undefined} min={1} max={500}
                                          style={{ width: 120 }} addonAfter={t('organicTrafficScore.scoreUnit')} placeholder={t('organicTrafficScore.scorePlaceholder')}
                                          onChange={val => updateActivityItem(rule.id, idx, { score: val ?? 0 })} />
                                        <Button aria-label={`刪除第 ${idx + 1} 行活動`} size="small" type="text" danger icon={<DeleteOutlined aria-hidden="true" />}
                                          style={{ marginLeft: 'auto' }}
                                          onClick={() => {
                                            setInlineForm(prev => {
                                              const r = prev[rule.id] || {}
                                              const next = ((r.activityItems || []) as ActivityScoreItem[]).filter((_, i) => i !== idx)
                                              return { ...prev, [rule.id]: { ...r, activityItems: next } }
                                            })
                                          }} />
                                      </div>
                                    )
                                  })}
                                </div>
                              )}
                              <Button size="small" icon={<PlusOutlined aria-hidden="true" />} style={{ alignSelf: 'flex-start', borderRadius: 4, marginTop: 8 }}
                                onClick={() => {
                                  setInlineForm(prev => {
                                    const r = prev[rule.id] || {}
                                    const next = [...((r.activityItems || []) as ActivityScoreItem[]), { activityId: '', score: 0 }]
                                    return { ...prev, [rule.id]: { ...r, activityItems: next } }
                                  })
                                }}>{t('organicTrafficScore.addActivity')}</Button>
                              <div className="organic-score-note">
                                備注：活動資料由業務系統同步，只統計正常進行中的活動——已過期、已失效或未開始的活動一律不加分；店鋪報名進行中的活動即得該活動固定加分，多個活動獨立計分、可累加。
                              </div>
                            </div>
                          )
                        })()}
                        {/* STB_01 已改走 TimePeriodScorePanel（分時段配分），不再需要固定加分编辑器；
                            原同位置的 STB_04「店鋪標籤-金牌」已下架，该编码现由門店標籤使用 */}
                        {/* 非 STB_02/STB_03/PLT_03/PLT_04/STB_05/STB_06/STB_07/STB_08/PLT_01/STB_01/STB_09/COM_01/PLT_PRICE 顯示標準計分方式 */}
                        {(rule.id !== 'STB_02' && rule.id !== 'STB_03' && rule.id !== 'PLT_03' && rule.id !== 'PLT_04' && rule.id !== 'STB_05' && rule.id !== 'STB_06' && rule.id !== 'STB_07' && rule.id !== 'STB_08' && rule.id !== 'PLT_01' && rule.id !== 'STB_01' && rule.id !== 'STB_09' && rule.id !== 'COM_01' && rule.id !== 'COM_SLOT' && rule.id !== 'PLT_02') && (
                          <div className="organic-score-fields">
                            <div>
                              <div style={{ fontSize: 12, color: 'var(--text-2)', marginBottom: 4 }}>計分方式</div>
                              <Select value={form.mode} style={{ width: '100%' }}
                                options={(rule.id === 'COM_03' || rule.id === 'COM_04' || rule.id === 'COM_05' || rule.id === 'COM_06' || rule.id === 'COM_07' || rule.id === 'COM_10') ? [
                                  { label: '固定加分', value: ScoreMode.RULE_BONUS },
                                  { label: '動態加分', value: ScoreMode.AMOUNT_MULTIPLIER },
                                ] : MODE_OPTIONS}
                                onChange={val => setInlineForm(prev => ({ ...prev, [rule.id]: { ...prev[rule.id], mode: val } }) as any)} />
                            </div>
                            <div>
                              <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, marginBottom: 4 }}>
                                <span style={{ fontSize: 12, color: 'var(--text-2)' }}>
                                  {(rule.id === 'COM_01' || rule.id === 'COM_03' || rule.id === 'COM_04' || rule.id === 'COM_05' || rule.id === 'COM_06' || rule.id === 'COM_07' || rule.id === 'COM_10') && form.mode === ScoreMode.AMOUNT_MULTIPLIER ? '倍率' : '分值'}
                                </span>
                                {(rule.id === 'COM_01' || rule.id === 'COM_03' || rule.id === 'COM_04' || rule.id === 'COM_05' || rule.id === 'COM_06' || rule.id === 'COM_07' || rule.id === 'COM_10') && (
                                  <span style={{ fontSize: 11, color: 'var(--text-3)' }}>
                                    {form.mode === ScoreMode.AMOUNT_MULTIPLIER
                                      ? rule.id === 'COM_01' ? '（立減金額 × 倍率 = 得分）' : rule.id === 'COM_03' ? '（領券金額 × 倍率 = 得分）' : rule.id === 'COM_04' ? '（門店新客券金額 × 倍率 = 得分）' : rule.id === 'COM_05' ? '（贈券金額 × 倍率 = 得分）' : rule.id === 'COM_06' ? '（紅包金額 × 倍率 = 得分）' : rule.id === 'COM_07' ? '（神券金額 × 倍率 = 得分）' : '（廣告金額 × 倍率 = 得分）'
                                      : '（直接加固定分）'}
                                  </span>
                                )}
                              </div>
                              <InputNumber value={form.score} min={(rule.id === 'COM_01' || rule.id === 'COM_03' || rule.id === 'COM_04' || rule.id === 'COM_05' || rule.id === 'COM_06' || rule.id === 'COM_07' || rule.id === 'COM_10') && form.mode === ScoreMode.AMOUNT_MULTIPLIER ? 0.1 : -100} max={100} style={{ width: '100%' }}
                                onChange={val => setInlineForm(prev => ({ ...prev, [rule.id]: { ...prev[rule.id], score: val ?? 0 } }) as any)} />
                            </div>
                          </div>
                        )}
                        <div>
                          <div style={{ fontSize: 12, color: 'var(--text-2)', marginBottom: 4 }}>評分說明</div>
                          <Input.TextArea value={form.description} rows={2} maxLength={120} showCount
                            onChange={e => setInlineForm(prev => ({ ...prev, [rule.id]: { ...prev[rule.id], description: e.target.value } }) as any)} />
                        </div>
                        {/* 最後一排：取消/保存居中（狀態啟停統一由卡片頭部開關負責，底部不再重複） */}
                        <div className="organic-score-toolbar" style={{ paddingTop: 12, borderTop: '1px dashed var(--border-3)', marginBottom: 0, justifyContent: 'center' }}>
                          <div className="organic-score-edit-actions">
                            <Button size="small" onClick={() => handleInlineCancel(rule.id)}>取消</Button>
                            <Button size="small" type="primary" icon={<SaveOutlined />} onClick={() => handleInlineSave(rule.id)}>保存</Button>
                          </div>
                        </div>
                      </div>
                      </AlgorithmSection>
                    )}
                  </div>
                  )
                })()}
              </div>
            )
          })}
        </div>
      </>
    )
  }


  /**
   * 是否顯示維度權重與計算配置區（由「平台支持系統 - 算法配置規則」的開關控制）。
   * <p>口徑：後端 sys_config 為唯一真值 —— 只有明確讀到 'false' 才隱藏；讀不到（key 未落庫 / 後端不可用）
   * 時退回 localStorage 快取，最後才是默認「顯示」。
   * <p>必須用静默讀：這個 key 歸屬 rule-algorithm 菜單，消費者是算法庫用戶，
   * 早期用 getSystemConfig 一旦 403 就會既彈錯又退回默認「顯示」（管理員已關閉、其他人照樣看得到）。
   * 後端已為該版塊登記運行時只讀回退菜單（RuleConfigKeyRegistry.RUNTIME_READER_MENU → promotion-algorithm），
   * 持有算法庫即可讀；這裡再保證讀失敗時不刷屏。
   */
  const [showDimensionWeight, setShowDimensionWeight] = useState(
    () => getSystemRuleValue<boolean>('organic_traffic_show_dimension_weight') !== false,
  )
  useEffect(() => {
    getSystemConfigSilent('organic_traffic_show_dimension_weight')
      .then(value => {
        if (value === 'false') setShowDimensionWeight(false)
        else if (value === 'true') setShowDimensionWeight(true)
      })
  }, [])

  return (
    <Spin spinning={loading}>
    <div className="algorithm-form__organic">
      {/* 維度權重配置（可收起）：占比条直观呈现三个维度的结构，输入卡与条子同色对应 */}
      {showDimensionWeight && (
        <AlgorithmSection title={t('organicTrafficScore.dimensionWeightConfig')} readOnly={readOnly}
          expanded={!weightConfigCollapsed} onExpandedChange={handleToggleWeightCollapsed}
          extra={<span className={`algorithm-weight-sum${weightTotal === DIMENSION_WEIGHT_TOTAL ? ' algorithm-weight-sum--ok' : ' algorithm-weight-sum--warn'}`}>
            {t('organicTrafficScore.currentTotal', { total: weightTotal })}
            {weightTotal !== DIMENSION_WEIGHT_TOTAL && ` · ${t('organicTrafficScore.needEqual', { total: DIMENSION_WEIGHT_TOTAL })}`}
          </span>}>
          {/* 占比条：改任一维度即实时重排，未分配部分留斜纹灰底，避免“看起来已经凑齐” */}
          <div className="algorithm-weight-bar" role="img" aria-label={t('organicTrafficScore.currentTotal', { total: weightTotal })}>
            {DIMENSION_ORDER.map(dimension => {
              const weight = dimensionWeight[dimension] || 0
              return (
                <div key={dimension} className="algorithm-weight-bar__seg"
                  style={{ width: `${weight / weightBarScale * 100}%`, background: SCORE_DIMENSION_COLOR[dimension].color }}
                  title={`${DIM_LABEL[dimension]} ${weight}%`}>
                  {weight > 0 && <span className="algorithm-weight-bar__label">{DIM_LABEL[dimension]} {weight}%</span>}
                </div>
              )
            })}
            {weightTotal < DIMENSION_WEIGHT_TOTAL && (
              <div className="algorithm-weight-bar__rest" style={{ width: `${(DIMENSION_WEIGHT_TOTAL - weightTotal) / weightBarScale * 100}%` }} />
            )}
          </div>

          <div className="algorithm-weight-grid">
            {DIMENSION_ORDER.map(dimension => {
              const { color, bg } = SCORE_DIMENSION_COLOR[dimension]
              const dimRules = getRules(dimension)
              const dimEnabled = dimRules.filter(r => r.status === ServiceStatus.ENABLED).length
              return (
                <div key={dimension} className="algorithm-weight-card" style={{ borderColor: `${color}33` }}>
                  <span aria-hidden="true" className="algorithm-weight-card__accent" style={{ background: color }} />
                  <div className="algorithm-weight-card__head">
                    <span aria-hidden="true" className="algorithm-weight-card__icon" style={{ background: bg }}>{SCORE_DIMENSION_ICON[dimension]}</span>
                    <span className="algorithm-weight-card__name">{DIM_LABEL[dimension]}</span>
                  </div>
                  <InputNumber value={dimensionWeight[dimension]} min={0} max={DIMENSION_WEIGHT_TOTAL} step={5}
                    size="large" suffix="%" style={{ width: '100%' }} disabled={readOnly}
                    aria-label={`${DIM_LABEL[dimension]} ${t('organicTrafficScore.weightLabel')}`}
                    onChange={val => setDimensionWeight(prev => ({ ...prev, [dimension]: val ?? 0 }))} />
                  <div className="algorithm-weight-card__meta">
                    {t('organicTrafficScore.statsTotal', { total: dimRules.length, enabled: dimEnabled })}
                  </div>
                </div>
              )
            })}
          </div>

          <div className="algorithm-weight-footer">
            <span className="algorithm-weight-footer__hint">{t('organicTrafficScore.rule4', { total: DIMENSION_WEIGHT_TOTAL })}</span>
            {!readOnly && (
              <Button type="primary" icon={<SaveOutlined />}
                disabled={weightTotal !== DIMENSION_WEIGHT_TOTAL} loading={savingWeights}
                onClick={handleSaveWeights}>
                {t('organicTrafficScore.saveWeight')}
              </Button>
            )}
          </div>
        </AlgorithmSection>
      )}

      {/* 各維度評分項配置：Tabs 切換，頁面高度固定不隨評分項增多而拉長 */}
      <AlgorithmSection title={t('organicTrafficScore.pageTitle')} readOnly={readOnly}
        extra={<Button size="small" disabled={false} icon={<QuestionCircleOutlined />} onClick={() => setRuleModalOpen(true)}>
          {t('organicTrafficScore.rankingRuleDesc')}
        </Button>}>
        <Tabs
          activeKey={String(activeDimension)}
          onChange={handleDimensionChange}
          items={DIMENSION_ORDER.map(dimension => ({
            key: String(dimension),
            label: (
              <span style={{ fontSize: 13 }}>
                {SCORE_DIMENSION_ICON[dimension]} {DIM_LABEL[dimension]}
                <span style={{ color: 'var(--text-3)', marginLeft: 4 }}>
                  ({getRules(dimension).length})
                </span>
              </span>
            ),
            children: renderRulePanel(dimension),
          }))}
        />
      </AlgorithmSection>

      {/* 自然流量排名規則說明彈窗 */}
      <Modal
        title={t('organicTrafficScore.rankingRuleTitle')}
        open={ruleModalOpen}
        width={680}
        onCancel={() => setRuleModalOpen(false)}
        footer={<Button disabled={false} onClick={() => setRuleModalOpen(false)}>{t('organicTrafficScore.close')}</Button>}
      >
        <div style={{ fontSize: 13, lineHeight: 2, color: 'var(--text-2)', marginTop: 12 }}>
          <div dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(t('organicTrafficScore.rule1')) }} />
          <div>{t('organicTrafficScore.rule2')}</div>
          <div>{t('organicTrafficScore.rule3')}</div>
          <div>{t('organicTrafficScore.rule4', { total: DIMENSION_WEIGHT_TOTAL })}</div>
          <div>{t('organicTrafficScore.rule5')}</div>
          <div>{t('organicTrafficScore.rule6')}</div>
        </div>
      </Modal>

      {/* 新增/編輯評分項彈窗 */}
      <Modal
        title={editingRule ? t('organicTrafficScore.editRule') : (selectedTemplate ? `${selectedTemplate.name}（${selectedTemplate.id}）` : t('organicTrafficScore.addRule'))}
        open={modalOpen}
        onOk={handleSaveRule}
        onCancel={() => setModalOpen(false)}
        okText={t('common.save')}
        cancelText={t('common.cancel')}
        okButtonProps={{ icon: <SaveOutlined />, disabled: !editingRule && isTemplateDuplicate }}
        width={640}
        destroyOnClose
      >
        <Form form={ruleForm} layout="vertical" style={{ marginTop: 16 }}>
          {/* ===== 新增模式：模板選擇 + 動態配置 ===== */}
          {!editingRule && (
            <>
              <Form.Item label="評分項模板" required>
                <Select
                  showSearch
                  placeholder="請搜索或選擇評分項（支持名稱 / ID 搜索）"
                  optionFilterProp="label"
                  value={addTemplateId}
                  onChange={handleSelectTemplate}
                  options={availableTemplates.map(tpl => ({
                    value: tpl.id,
                    label: `${tpl.name}（${tpl.id}）`,
                  }))}
                  style={{ width: '100%' }}
                  allowClear
                  onClear={() => { setAddTemplateId(undefined); ruleForm.resetFields() }}
                />
              </Form.Item>
              {isTemplateDuplicate && (
                <Alert type="error" showIcon message="該評分項已在列表中配置，不可重複添加" style={{ marginBottom: 16 }} />
              )}
              {!selectedTemplate && (
                <div style={{ textAlign: 'center', padding: '32px 0', color: 'var(--text-4)', fontSize: 13 }}>
                  請從上方選擇一個評分項模板
                </div>
              )}
              {selectedTemplate && !isTemplateDuplicate && (() => {
                const tpl = selectedTemplate
                return (
                  <>
                    {/* 描述（只讀） */}
                    <div style={{ padding: '10px 14px', background: 'var(--surface-3)', borderRadius: 6, marginBottom: 16, fontSize: 13, color: 'var(--text-2)', lineHeight: 1.6 }}>
                      {tpl.description}
                    </div>

                    {/* RULE_DEDUCTION：統計天數 + 每單扣分 */}
                    {tpl.mode === ScoreMode.RULE_DEDUCTION && (
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 16 }}>
                        <div>
                          <div style={{ fontSize: 12, color: 'var(--text-2)', marginBottom: 4 }}>統計天數</div>
                          <Form.Item name="statDays" noStyle>
                            <InputNumber min={1} max={365} style={{ width: '100%' }} addonAfter="天" placeholder="統計天數" />
                          </Form.Item>
                        </div>
                        <div>
                          <div style={{ fontSize: 12, color: 'var(--text-2)', marginBottom: 4 }}>每單扣分</div>
                          <Form.Item name="deductionPerOrder" noStyle>
                            <InputNumber min={1} max={500} style={{ width: '100%' }} addonAfter="分" placeholder="每單扣分" />
                          </Form.Item>
                        </div>
                      </div>
                    )}

                    {/* DECAY（PLT_01）：分時段滿分 + 衰減係數單一 */}
                    {tpl.id === 'PLT_01' && (
                      <div style={{ marginBottom: 16 }}>
                        <div style={{ fontSize: 12, color: 'var(--text-2)', marginBottom: 4 }}>{t('organicTrafficScore.decayPeriod.modalMaxLabel')}</div>
                        <div style={{ padding: '12px 14px', background: 'var(--surface-3)', borderRadius: 8, marginBottom: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
                          <DecayPeriodRowsEditor items={decayPeriodRows} onChange={setDecayPeriodRows} />
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--text-2)', marginBottom: 4 }}>{t('organicTrafficScore.decayPeriod.modalCoeffLabel')}</div>
                        <Form.Item name="decayCoefficient" noStyle>
                          <InputNumber min={0.1} max={100} step={0.1} style={{ width: '100%' }} placeholder={t('organicTrafficScore.decayPeriod.coeffLabel')} />
                        </Form.Item>
                      </div>
                    )}

                    {/* 通用 RULE_BONUS / AMOUNT_MULTIPLIER：分值 */}
                    {tpl.mode === ScoreMode.RULE_BONUS && (
                      <div style={{ marginBottom: 16 }}>
                        <div style={{ fontSize: 12, color: 'var(--text-2)', marginBottom: 4 }}>分值</div>
                        <Form.Item name="score" noStyle>
                          <InputNumber min={0} max={500} style={{ width: '100%' }} addonAfter="分" placeholder="固定加分分值" />
                        </Form.Item>
                      </div>
                    )}
                    {tpl.mode === ScoreMode.AMOUNT_MULTIPLIER && (
                      <div style={{ marginBottom: 16 }}>
                        <div style={{ fontSize: 12, color: 'var(--text-2)', marginBottom: 4 }}>倍率</div>
                        <Form.Item name="score" noStyle>
                          <InputNumber min={0} max={100} step={0.1} style={{ width: '100%' }} addonAfter="倍" placeholder="金額倍率" />
                        </Form.Item>
                      </div>
                    )}

                    {/* TIERED：梯度檔位配置 */}
                    {tpl.mode === ScoreMode.TIERED && (
                      <div style={{ marginBottom: 16, padding: '14px 16px', background: 'var(--success-soft)', border: '1px solid var(--success-border)', borderRadius: 8 }}>
                        <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-1)', marginBottom: 12 }}>梯度計分配置</div>
                        {tierRows.length === 0 && (
                          <div style={{ fontSize: 12, color: 'var(--text-3)', marginBottom: 8 }}>尚未配置檔位，請點擊下方「新增檔位」</div>
                        )}
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 12 }}>
                          {tierRows.map((tier, idx) => (
                            <div key={idx} style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', padding: '8px 12px', background: 'var(--surface-2)', borderRadius: 6, border: '1px solid var(--border-2)' }}>
                              <span style={{ fontSize: 12, color: 'var(--text-3)', minWidth: 20 }}>#{idx + 1}</span>
                              <span style={{ fontSize: 12, color: 'var(--text-2)' }}>統計</span>
                              <InputNumber value={tier.statDays} min={1} max={365} size="small" style={{ width: 64 }} placeholder="天數"
                                onChange={val => { const n = [...tierRows]; n[idx] = { ...n[idx], statDays: val ?? undefined }; setTierRows(n) }} />
                              <span style={{ fontSize: 12, color: 'var(--text-2)' }}>天，訂單</span>
                              <Select value={tier.direction} style={{ width: 72 }} size="small"
                                onChange={val => { const n = [...tierRows]; n[idx] = { ...n[idx], direction: val }; setTierRows(n) }}
                                options={[{ label: '≤', value: TierDirection.LESS_THAN }, { label: '≥', value: TierDirection.MORE_THAN }]} />
                              <InputNumber value={tier.threshold} min={0} size="small" style={{ width: 72 }} placeholder="閾值"
                                onChange={val => { const n = [...tierRows]; n[idx] = { ...n[idx], threshold: val ?? 0 }; setTierRows(n) }} />
                              <span style={{ fontSize: 12, color: 'var(--text-2)' }}>單，</span>
                              <span style={{ fontSize: 12, color: tier.score >= 0 ? 'var(--success)' : 'var(--danger)' }}>加</span>
                              <InputNumber value={tier.score} size="small" style={{ width: 72 }} placeholder="分值"
                                onChange={val => { const n = [...tierRows]; n[idx] = { ...n[idx], score: val ?? 0 }; setTierRows(n) }} />
                              <span style={{ fontSize: 12, color: 'var(--text-2)' }}>分</span>
                              <Button type="text" size="small" danger icon={<DeleteOutlined />} style={{ marginLeft: 'auto' }}
                                onClick={() => setTierRows(prev => prev.filter((_, i) => i !== idx))} />
                            </div>
                          ))}
                        </div>
                        <Button type="dashed" size="small" icon={<PlusOutlined />} block
                          onClick={() => setTierRows(prev => [...prev, { threshold: 0, direction: TierDirection.LESS_THAN, score: 0, statDays: 30 }])}>
                          新增檔位
                        </Button>
                      </div>
                    )}

                    {/* CONDITIONAL：條件計分配置 */}
                    {tpl.mode === ScoreMode.CONDITIONAL && (
                      <div style={{ marginBottom: 16, padding: '14px 16px', background: 'var(--info-hover-tint)', border: '1px solid #adc6ff', borderRadius: 8 }}>
                        <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-1)', marginBottom: 4 }}>條件計分配置</div>
                        <div style={{ fontSize: 12, color: 'var(--text-3)', marginBottom: 12 }}>每組定義一個條件描述及對應分值</div>
                        {conditionRows.length === 0 && (
                          <div style={{ fontSize: 12, color: 'var(--text-3)', marginBottom: 8 }}>尚未配置條件，請點擊下方「新增條件」</div>
                        )}
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 12 }}>
                          {conditionRows.map((item, idx) => (
                            <div key={idx} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 12px', background: 'var(--surface-2)', borderRadius: 6, border: '1px solid var(--border-2)' }}>
                              <span style={{ fontSize: 12, color: 'var(--text-3)', minWidth: 20 }}>#{idx + 1}</span>
                              <Input value={item.condition} placeholder="條件描述" style={{ flex: 1 }} size="small"
                                onChange={e => { const n = [...conditionRows]; n[idx] = { ...n[idx], condition: e.target.value }; setConditionRows(n) }} />
                              <InputNumber value={item.score} min={-100} max={100} size="small" style={{ width: 80 }} placeholder="分值"
                                onChange={val => { const n = [...conditionRows]; n[idx] = { ...n[idx], score: val ?? 0 }; setConditionRows(n) }} />
                              <span style={{ fontSize: 12, color: 'var(--text-2)' }}>分</span>
                              <Button type="text" size="small" danger icon={<DeleteOutlined />} style={{ marginLeft: 'auto' }}
                                onClick={() => setConditionRows(prev => prev.filter((_, i) => i !== idx))} />
                            </div>
                          ))}
                        </div>
                        <Button type="dashed" size="small" icon={<PlusOutlined />} block
                          onClick={() => setConditionRows(prev => [...prev, { condition: '', score: 10 }])}>
                          新增條件
                        </Button>
                      </div>
                    )}

                    {/* TIERED_MULTIPLIER：倍數梯度計分配置 */}
                    {tpl.mode === ScoreMode.TIERED_MULTIPLIER && (
                      <div style={{ marginBottom: 16, padding: '14px 16px', background: 'var(--warning-soft)', border: '1px solid var(--brand-border)', borderRadius: 8 }}>
                        <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-1)', marginBottom: 4 }}>倍數梯度計分配置</div>
                        <div style={{ fontSize: 12, color: 'var(--text-3)', marginBottom: 12 }}>以門店客單價為基準，滿額立減門檻低於客單價的倍數越多，得分越高</div>
                        {multiplierTierRows.length === 0 && (
                          <div style={{ fontSize: 12, color: 'var(--text-3)', marginBottom: 8 }}>尚未配置檔位，請點擊下方「新增檔位」</div>
                        )}
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 12 }}>
                          {multiplierTierRows.map((tier, idx) => (
                            <div key={idx} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 12px', background: 'var(--surface-2)', borderRadius: 6, border: '1px solid var(--border-2)' }}>
                              <span style={{ fontSize: 12, color: 'var(--text-3)', minWidth: 20 }}>#{idx + 1}</span>
                              <span style={{ fontSize: 12, color: 'var(--text-2)' }}>門檻 {'<'} 客單價 ×</span>
                              <InputNumber value={tier.multiplier || undefined} min={0.1} step={0.5} size="small" style={{ width: 80 }} placeholder="倍數" addonAfter="倍"
                                onChange={val => { const n = [...multiplierTierRows]; n[idx] = { ...n[idx], multiplier: val ?? 1 }; setMultiplierTierRows(n) }} />
                              <span style={{ fontSize: 12, color: 'var(--text-2)' }}>固定加分</span>
                              <InputNumber value={tier.score ?? undefined} min={0} max={200} size="small" style={{ width: 80 }} placeholder="分值" addonAfter="分"
                                onChange={val => { const n = [...multiplierTierRows]; n[idx] = { ...n[idx], score: val ?? 0 }; setMultiplierTierRows(n) }} />
                              <Button type="text" size="small" danger icon={<DeleteOutlined />} style={{ marginLeft: 'auto' }}
                                onClick={() => setMultiplierTierRows(prev => prev.filter((_, i) => i !== idx))} />
                            </div>
                          ))}
                        </div>
                        <Button type="dashed" size="small" icon={<PlusOutlined />} block
                          onClick={() => setMultiplierTierRows(prev => [...prev, { multiplier: undefined as unknown as number, score: 0 }])}>
                          新增檔位
                        </Button>
                      </div>
                    )}

                    {/* 狀態開關 */}
                    <Form.Item
                      label={t('organicTrafficScore.status')}
                      name="status"
                      valuePropName="checked"
                      getValueProps={v => ({ checked: v === ServiceStatus.ENABLED })}
                      normalize={(checked: boolean) => checked ? ServiceStatus.ENABLED : ServiceStatus.DISABLED}
                      initialValue={ServiceStatus.ENABLED}
                      rules={[{ required: true, message: t('organicTrafficScore.statusRequired') }]}
                    >
                      <Switch checkedChildren={t('common.enable')} unCheckedChildren={t('common.disable')} />
                    </Form.Item>
                  </>
                )
              })()}
            </>
          )}

          {/* ===== 編輯模式：原有表單（保持不變） ===== */}
          {editingRule && (
            <>
              <Form.Item label={t('organicTrafficScore.dimension')}>
                <Input disabled value={DIM_LABEL[modalDimension]} />
              </Form.Item>
              <Form.Item label={t('organicTrafficScore.ruleName')} name="name" rules={[{ required: true, message: t('organicTrafficScore.ruleNameRequired') }]}>
                <Input placeholder={t('organicTrafficScore.namePlaceholder')} maxLength={30} showCount />
              </Form.Item>
              <Form.Item label="前提條件" name="prerequisites" extra="填寫此規則生效的前提條件">
                <Input placeholder="例如：商家報名免運費活動" maxLength={60} showCount allowClear />
              </Form.Item>
              <Form.Item label={t('organicTrafficScore.scoringMode')} name="mode" rules={[{ required: true, message: t('organicTrafficScore.scoringModeRequired') }]}>
                <Select options={MODE_OPTIONS} placeholder={t('organicTrafficScore.selectScoringMode')} disabled={editingRule?.mode === ScoreMode.TIERED} />
              </Form.Item>
              {ruleFormMode !== ScoreMode.TIERED && ruleFormMode !== ScoreMode.CONDITIONAL && ruleFormMode !== ScoreMode.TIERED_MULTIPLIER && (
                <Form.Item label={t('organicTrafficScore.score')} name="score"
                  rules={[{ required: true, message: t('organicTrafficScore.scoreRequired') }]}
                  extra={ruleFormMode === ScoreMode.AMOUNT_MULTIPLIER ? t('organicTrafficScore.scoreExtraMultiplier') : t('organicTrafficScore.scoreExtraNormal')}>
                  <InputNumber min={-100} max={100} style={{ width: '100%' }} placeholder={t('organicTrafficScore.scorePlaceholder')} />
                </Form.Item>
              )}
          {/* 梯度計分配置：檔位編輯器（統計天數合併到每檔） */}
          {ruleFormMode === ScoreMode.TIERED && (
            <div style={{ marginBottom: 16, padding: '14px 16px', background: 'var(--success-soft)', border: '1px solid var(--success-border)', borderRadius: 8 }}>
              <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-1)', marginBottom: 12 }}>梯度計分配置</div>
              {tierRows.length === 0 && (
                <div style={{ fontSize: 12, color: 'var(--text-3)', marginBottom: 8 }}>尚未配置檔位，請點擊下方「新增檔位」</div>
              )}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 12 }}>
                {tierRows.map((tier, idx) => (
                  <div key={idx} style={{
                    display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap',
                    padding: '8px 12px', background: 'var(--surface-2)', borderRadius: 6,
                    border: '1px solid var(--border-2)',
                  }}>
                    <span style={{ fontSize: 12, color: 'var(--text-3)', minWidth: 20 }}>#{idx + 1}</span>
                    <span style={{ fontSize: 12, color: 'var(--text-2)' }}>統計</span>
                    <InputNumber
                      value={tier.statDays}
                      min={1}
                      max={365}
                      size="small"
                      style={{ width: 64 }}
                      placeholder="天數"
                      onChange={val => {
                        const next = [...tierRows]
                        next[idx] = { ...next[idx], statDays: val ?? undefined }
                        setTierRows(next)
                      }}
                    />
                    <span style={{ fontSize: 12, color: 'var(--text-2)' }}>天，訂單</span>
                    <Select
                      value={tier.direction}
                      style={{ width: 72 }}
                      size="small"
                      onChange={val => {
                        const next = [...tierRows]
                        next[idx] = { ...next[idx], direction: val }
                        setTierRows(next)
                      }}
                      options={[
                        { label: '≤', value: TierDirection.LESS_THAN },
                        { label: '≥', value: TierDirection.MORE_THAN },
                      ]}
                    />
                    <InputNumber
                      value={tier.threshold}
                      min={0}
                      size="small"
                      style={{ width: 72 }}
                      placeholder="閾值"
                      onChange={val => {
                        const next = [...tierRows]
                        next[idx] = { ...next[idx], threshold: val ?? 0 }
                        setTierRows(next)
                      }}
                    />
                    <span style={{ fontSize: 12, color: 'var(--text-2)' }}>單，</span>
                    <span style={{ fontSize: 12, color: tier.score >= 0 ? 'var(--success)' : 'var(--danger)' }}>加</span>
                    <InputNumber
                      value={tier.score}
                      size="small"
                      style={{ width: 72 }}
                      placeholder="分值"
                      onChange={val => {
                        const next = [...tierRows]
                        next[idx] = { ...next[idx], score: val ?? 0 }
                        setTierRows(next)
                      }}
                    />
                    <span style={{ fontSize: 12, color: 'var(--text-2)' }}>分</span>
                    <Button
                      type="text"
                      size="small"
                      danger
                      icon={<DeleteOutlined />}
                      style={{ marginLeft: 'auto' }}
                      onClick={() => setTierRows(prev => prev.filter((_, i) => i !== idx))}
                    />
                  </div>
                ))}
              </div>
              <Button
                type="dashed"
                size="small"
                icon={<PlusOutlined />}
                block
                onClick={() => setTierRows(prev => [...prev, { threshold: 0, direction: TierDirection.LESS_THAN, score: 0, statDays: 30 }])}
              >
              新增檔位
              </Button>
            </div>
          )}
          {/* 條件計分配置：多組「條件描述 → 分值」 */}
          {ruleFormMode === ScoreMode.CONDITIONAL && (
            <div style={{ marginBottom: 16, padding: '14px 16px', background: 'var(--info-hover-tint)', border: '1px solid #adc6ff', borderRadius: 8 }}>
              <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-1)', marginBottom: 4 }}>條件計分配置</div>
              <div style={{ fontSize: 12, color: 'var(--text-3)', marginBottom: 12 }}>每組定義一個條件描述及對應分值，可新增多組以覆蓋不同場景</div>
              {conditionRows.length === 0 && (
                <div style={{ fontSize: 12, color: 'var(--text-3)', marginBottom: 8 }}>尚未配置條件，請點擊下方「新增條件」</div>
              )}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 12 }}>
                {conditionRows.map((item, idx) => (
                  <div key={idx} style={{
                    display: 'flex', alignItems: 'center', gap: 8,
                    padding: '10px 12px', background: 'var(--surface-2)', borderRadius: 6,
                    border: '1px solid var(--border-2)',
                  }}>
                    <span style={{ fontSize: 12, color: 'var(--text-3)', minWidth: 20 }}>#{idx + 1}</span>
                    <Input
                      value={item.condition}
                      placeholder="條件描述，如：報名免運費活動"
                      style={{ flex: 1 }}
                      size="small"
                      onChange={e => {
                        const next = [...conditionRows]
                        next[idx] = { ...next[idx], condition: e.target.value }
                        setConditionRows(next)
                      }}
                    />
                    <InputNumber
                      value={item.score}
                      min={-100}
                      max={100}
                      size="small"
                      style={{ width: 80 }}
                      placeholder="分值"
                      onChange={val => {
                        const next = [...conditionRows]
                        next[idx] = { ...next[idx], score: val ?? 0 }
                        setConditionRows(next)
                      }}
                    />
                    <span style={{ fontSize: 12, color: 'var(--text-2)' }}>分</span>
                    <Button
                      type="text"
                      size="small"
                      danger
                      icon={<DeleteOutlined />}
                      style={{ marginLeft: 'auto' }}
                      onClick={() => setConditionRows(prev => prev.filter((_, i) => i !== idx))}
                    />
                  </div>
                ))}
              </div>
              <Button
                type="dashed"
                size="small"
                icon={<PlusOutlined />}
                block
                onClick={() => setConditionRows(prev => [...prev, { condition: '', score: 10 }])}
              >
                新增條件
              </Button>
            </div>
          )}
          {/* 倍數梯度計分配置：以門店客單價為基準，按倍數閾值分檔 */}
          {ruleFormMode === ScoreMode.TIERED_MULTIPLIER && (
            <div style={{ marginBottom: 16, padding: '14px 16px', background: 'var(--warning-soft)', border: '1px solid var(--brand-border)', borderRadius: 8 }}>
              <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-1)', marginBottom: 4 }}>倍數梯度計分配置</div>
              <div style={{ fontSize: 12, color: 'var(--text-3)', marginBottom: 12 }}>以門店客單價為基準，滿額立減門檻低於客單價的倍數越多，得分越高</div>
              {multiplierTierRows.length === 0 && (
                <div style={{ fontSize: 12, color: 'var(--text-3)', marginBottom: 8 }}>尚未配置檔位，請點擊下方「新增檔位」</div>
              )}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 12 }}>
                {multiplierTierRows.map((tier, idx) => (
                  <div key={idx} style={{
                    display: 'flex', alignItems: 'center', gap: 8,
                    padding: '8px 12px', background: 'var(--surface-2)', borderRadius: 6,
                    border: '1px solid var(--border-2)',
                  }}>
                    <span style={{ fontSize: 12, color: 'var(--text-3)', minWidth: 20 }}>#{idx + 1}</span>
                    <span style={{ fontSize: 12, color: 'var(--text-2)', whiteSpace: 'nowrap' }}>門檻 {'<'} 客單價 ×</span>
                    <InputNumber
                      value={tier.multiplier || undefined}
                      min={0.1}
                      step={0.5}
                      size="small"
                      style={{ width: 80 }}
                      placeholder="倍數"
                      addonAfter="倍"
                      onChange={val => {
                        const next = [...multiplierTierRows]
                        next[idx] = { ...next[idx], multiplier: val ?? 1 }
                        setMultiplierTierRows(next)
                      }}
                    />
                    <span style={{ fontSize: 12, color: 'var(--text-2)', whiteSpace: 'nowrap' }}>固定加分</span>
                    <InputNumber
                      value={tier.score ?? undefined}
                      min={0}
                      max={200}
                      size="small"
                      style={{ width: 80 }}
                      placeholder="分值"
                      addonAfter="分"
                      onChange={val => {
                        const next = [...multiplierTierRows]
                        next[idx] = { ...next[idx], score: val ?? 0 }
                        setMultiplierTierRows(next)
                      }}
                    />
                    <Button
                      type="text"
                      size="small"
                      danger
                      icon={<DeleteOutlined />}
                      style={{ marginLeft: 'auto' }}
                      onClick={() => setMultiplierTierRows(prev => prev.filter((_, i) => i !== idx))}
                    />
                  </div>
                ))}
              </div>
              <Button
                type="dashed"
                size="small"
                icon={<PlusOutlined />}
                block
                onClick={() => setMultiplierTierRows(prev => [...prev, { multiplier: undefined as unknown as number, score: 0 }])}
              >
                新增檔位
              </Button>
            </div>
          )}
          <Form.Item label={t('organicTrafficScore.scoringDesc')} name="description" rules={[{ required: true, message: t('organicTrafficScore.scoringDescRequired') }]}>
            <Input.TextArea placeholder={t('organicTrafficScore.descPlaceholder')} rows={3} maxLength={120} showCount />
          </Form.Item>
          {editingRule && needsStatDays(editingRule.mode, editingRule.id) && editingRule.mode !== ScoreMode.TIERED && (
            <Form.Item
              label={t('organicTrafficScore.statDays')}
              name="statDays"
              extra={t('organicTrafficScore.statDaysExtra')}
            >
              <InputNumber min={1} max={365} style={{ width: '100%' }} placeholder={t('organicTrafficScore.statDaysPlaceholder')} addonAfter={t('organicTrafficScore.daysUnit')} />
            </Form.Item>
          )}
          <Form.Item
            label={t('organicTrafficScore.status')}
            name="status"
            valuePropName="checked"
            getValueProps={v => ({ checked: v === ServiceStatus.ENABLED })}
            normalize={(checked: boolean) => checked ? ServiceStatus.ENABLED : ServiceStatus.DISABLED}
            rules={[{ required: true, message: t('organicTrafficScore.statusRequired') }]}
          >
            <Switch checkedChildren={t('common.enable')} unCheckedChildren={t('common.disable')} />
          </Form.Item>
            </>
          )}
        </Form>
      </Modal>
    </div>

    {/* PLT_03 門店選擇彈窗（屏蔽商家） */}
    <Modal
      title={
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <div style={{ width: 24, height: 24, borderRadius: 6, background: 'var(--danger-callout)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <ShopOutlined style={{ fontSize: 12, color: 'var(--danger)' }} />
          </div>
          <span style={{ fontSize: 16, fontWeight: 600, color: 'var(--danger)' }}>{storeModalReadOnly ? '屏蔽商家列表' : '選擇屏蔽商家'}</span>
        </div>
      }
      open={storeModalVisible}
      onCancel={() => setStoreModalVisible(false)}
      width={800}
      {...(storeModalReadOnly ? {
        footer: <Button onClick={() => setStoreModalVisible(false)}>關閉</Button>,
      } : {
        onOk: () => {
          const codes = tempBlockedStores.map(s => s.storeCode)
          setInlineForm(prev => ({ ...prev, PLT_03: { ...prev.PLT_03, blockedMerchants: codes } }) as any)
          setStoreModalVisible(false)
          message.success(`已選擇 ${codes.length} 家屏蔽商家`)
        },
        okText: '確認選擇',
        cancelText: '取消',
      })}
      destroyOnClose
    >
      {/* 搜索條件 */}
      <div className="search-section" style={{ marginBottom: 12 }}>
        <Form form={storeSearchForm} layout="inline" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
          <Form.Item label="集團" name="groupKeyword">
            <Select
              showSearch
              allowClear
              placeholder="搜索集團ID/名稱"
              options={storeGroupOptions}
              filterOption={(input, option) =>
                (option?.label ?? '').toLowerCase().includes(input.toLowerCase())
              }
            />
          </Form.Item>
          <Form.Item label="門店" name="storeKeyword">
            <Select
              showSearch
              allowClear
              placeholder="搜索門店ID/名稱"
              options={storeNameOptions}
              filterOption={(input, option) =>
                (option?.label ?? '').toLowerCase().includes(input.toLowerCase())
              }
            />
          </Form.Item>
          <Form.Item>
            <Space>
              <Button type="primary" icon={<SearchOutlined />} onClick={() => {
                const vals = storeSearchForm.getFieldsValue()
                setStoreSearchValues(vals)
              }}>搜索</Button>
              <Button onClick={() => {
                storeSearchForm.resetFields()
                setStoreSearchValues({})
              }}>重置</Button>
            </Space>
          </Form.Item>
        </Form>
      </div>

      {/* 已選提示（編輯模式可關閉，只讀模式純展示） */}
      {tempBlockedStores.length > 0 && (
        <div style={{ marginBottom: 12, padding: '6px 12px', background: 'var(--danger-callout)', borderRadius: 6, border: '1px solid var(--danger-border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
          <span style={{ fontSize: 12, color: 'var(--danger)', fontWeight: 500 }}>共 {tempBlockedStores.length} 家商家</span>
          <Space size={4} wrap>
            {tempBlockedStores.slice(0, 8).map(s => (
              <Tag
                key={s.storeCode}
                color="error"
                closable={!storeModalReadOnly}
                onClose={(e) => { e.preventDefault(); setTempBlockedStores(tempBlockedStores.filter(m => m.storeCode !== s.storeCode)) }}
                style={{ fontSize: 11, margin: 0 }}
              >
                {s.storeName}
              </Tag>
            ))}
            {tempBlockedStores.length > 8 && (
              <Tag color="error" style={{ fontSize: 11, margin: 0 }}>+{tempBlockedStores.length - 8} 家</Tag>
            )}
          </Space>
        </div>
      )}

      {/* 門店列表 */}
      <Table
        rowKey="storeCode"
        dataSource={filteredStores}
        pagination={{ pageSize: 10, showSizeChanger: true, pageSizeOptions: ['10', '20', '50'], showTotal: (total) => `共 ${total} 家`, size: 'small' }}
        size="small"
        scroll={{ y: 360 }}
        rowSelection={storeModalReadOnly ? undefined : {
          type: 'checkbox',
          selectedRowKeys: tempBlockedStores.map(s => s.storeCode),
          preserveSelectedRowKeys: true,
          onChange: (_keys, rows) => {
            setTempBlockedStores(rows.filter(Boolean))
          },
        }}
        columns={[
          { title: '集團編碼', dataIndex: 'groupCode', key: 'groupCode', width: 100 },
          { title: '集團名稱', dataIndex: 'groupName', key: 'groupName', width: 140 },
          { title: '門店編碼', dataIndex: 'storeCode', key: 'storeCode', width: 100 },
          { title: '門店名稱', dataIndex: 'storeName', key: 'storeName' },
        ]}
      />
    </Modal>
    </Spin>
  )
}
