/**
 * 金字招牌标签元数据（系统级枚举，集中定义）。
 * 标签的满足条件由算法库「金字招牌」算法配置（可多套、可启停），只有达标的商家才能购买；
 * 售卖侧（定价/订单）与自然流量计分侧共用本清单，禁止在各页面重复内联枚举。
 */

/** 标签分组：对比类（按四个场景配置）与统计类（全量数据门槛，不划分场景） */
export type SignboardLabelGroup = 'comparison' | 'aggregate'

/** 购买与定价契约使用的场景值。 */
export type SignboardScenario = 'all_macau' | 'all_macau_category' | 'district' | 'district_category'

/** 算法 params.signboardItems[].scenarios 使用的配置键。 */
export type SignboardScenarioKey = 'allMacau' | 'allMacauCategory' | 'district' | 'districtCategory'

export interface SignboardScenarioMeta {
  key: SignboardScenarioKey
  apiValue: SignboardScenario
  label: string
  shortLabel: string
  icon: string
  color: string
  bg: string
  border: string
  desc: string
  scope: 'allMerchants' | 'macauCategoryMerchants' | 'districtMerchants' | 'districtCategoryMerchants'
}

/** 四场景唯一真源：算法库、销售定价、广告售卖、APP 购买与订单展示共同引用。 */
export const SIGNBOARD_SCENARIOS: SignboardScenarioMeta[] = [
  { key: 'allMacau', apiValue: 'all_macau', label: '全澳商家對比', shortLabel: '全澳', icon: '🌏', color: '#E8720C', bg: '#FFF7E6', border: '#FFD591', desc: '商家與全澳所有商家對比', scope: 'allMerchants' },
  { key: 'allMacauCategory', apiValue: 'all_macau_category', label: '全澳品類對比', shortLabel: '全澳品類', icon: '🏷️', color: '#D48806', bg: '#FFFBE6', border: '#FFE58F', desc: '商家與全澳同品類商家對比', scope: 'macauCategoryMerchants' },
  { key: 'district', apiValue: 'district', label: '商圈商家對比', shortLabel: '商圈', icon: '🏙️', color: '#1890FF', bg: '#E6F7FF', border: '#91D5FF', desc: '商家與所在商圈內商家對比', scope: 'districtMerchants' },
  { key: 'districtCategory', apiValue: 'district_category', label: '商圈品類對比', shortLabel: '商圈品類', icon: '🏷️', color: '#722ED1', bg: '#F9F0FF', border: '#D3ADF7', desc: '商家與所在商圈內同品類商家對比', scope: 'districtCategoryMerchants' },
]

/** 定价、售卖与订单统一使用的四场景接口值；页面不得再自行拼场景数组。 */
export const SIGNBOARD_SCENARIO_API_VALUES = SIGNBOARD_SCENARIOS.map(item => item.apiValue)

export const signboardScenarioMeta = (value?: string | null): SignboardScenarioMeta | undefined =>
  SIGNBOARD_SCENARIOS.find(item => item.apiValue === value || item.key === value)

export const isDistrictSignboardScenario = (value?: string | null): boolean =>
  value === 'district' || value === 'district_category' || value === 'districtCategory'

export const isCategorySignboardScenario = (value?: string | null): boolean =>
  value === 'all_macau_category' || value === 'district_category' || value === 'allMacauCategory' || value === 'districtCategory'

export const signboardScopeForScenario = (value?: string | null): string | undefined =>
  signboardScenarioMeta(value)?.scope

export interface SignboardLabelMeta {
  /** 后端存储值（biz_ad_order_item_signboard.label_type） */
  value: string
  /** 界面展示名 */
  label: string
  icon: string
  group: SignboardLabelGroup
}

export const SIGNBOARD_LABELS: SignboardLabelMeta[] = [
  { value: 'hot', label: '熱門', icon: '🔥', group: 'comparison' },
  { value: 'popular', label: '人氣', icon: '👑', group: 'comparison' },
  { value: 'sales', label: '銷量', icon: '📈', group: 'comparison' },
  { value: 'rating', label: '好評', icon: '⭐', group: 'comparison' },
  { value: 'repurchase', label: '復購', icon: '🔄', group: 'comparison' },
  { value: 'favorites', label: '收藏', icon: '❤️', group: 'aggregate' },
  { value: 'customers', label: '顧客數', icon: '👥', group: 'aggregate' },
]

export const SIGNBOARD_LABEL_GROUP_LABELS: Record<SignboardLabelGroup, string> = {
  comparison: '對比類標籤',
  aggregate: '統計類標籤',
}

/** 按存储值取标签元数据（找不到时返回 undefined，由调用方决定兜底展示） */
export const signboardLabelMeta = (value?: string): SignboardLabelMeta | undefined =>
  SIGNBOARD_LABELS.find(item => item.value === value)

/** 标签展示文案（含图标）；未知编码时退回原始值，避免界面出现空白 */
export const signboardLabelText = (value?: string): string => {
  const meta = signboardLabelMeta(value)
  return meta ? `${meta.icon} ${meta.label}` : value ?? ''
}

/**
 * 收藏／顾客人数格式化（两类统计标签同一口径）：
 * 1~9 直接显示、10~99 取起始整十、100+ 用中文大数（百/千/萬/十萬/百萬/千萬）。
 * 算法库预览与购买页预览必须共用本函数，禁止各自内联一套写法。
 */
export const formatSignboardPeopleCount = (n: number): string => {
  if (n < 10) return `${n}`
  if (n < 100) return `${Math.floor(n / 10) * 10}`
  if (n < 1000) return '百'
  if (n < 10000) return '千'
  if (n < 100000) return '萬'
  if (n < 1000000) return '十萬'
  if (n < 10000000) return '百萬'
  return '千萬'
}

/** 统计类标签在无真实数据时的通用示例人数（收藏=1000→千人，顾客数=100→百人） */
export const SIGNBOARD_PLACEHOLDER_COUNT: Record<string, number> = {
  favorites: 1000,
  customers: 100,
}

/** 标签文案生成入参 */
export interface SignboardTagTextInput {
  labelType: string
  /** 场景：all_macau / all_macau_category / district / district_category；统计类不传 */
  scenario?: string | null
  /** 商圈名（district 场景用；缺失时退回「商圈」） */
  regionName?: string | null
  /** 门店品类名（仅当对比范围含「品類」时参与文案） */
  categoryName?: string | null
  /** 资格条件对比范围；含 Category 时文案需带品类 */
  qualificationScope?: string | null
  /** 统计类真实人数（缺失时用通用示例值） */
  actualCount?: number | null
  /** 销量排名文案（如「第1名」/「前10%」；购买页无排名数据时用示例值） */
  rankText?: string
}

/**
 * 生成单个标签的展示文案（与算法库预览同源）。
 * - 热门/人气/好评：「{全澳｜商圈}{品類}{标签}店鋪」
 * - 复购：「{全澳｜商圈}{品類}回頭率超高店鋪」
 * - 销量：「{全澳｜商圈}{品類}銷量{排名}」
 * - 收藏：「{人數}人收藏好店」；顾客数：「近期{人數}人下單」
 */
export const signboardTagText = (input: SignboardTagTextInput): string => {
  const { labelType, scenario, regionName, categoryName, qualificationScope, actualCount, rankText } = input
  const meta = signboardLabelMeta(labelType)

  // 统计类：无场景，按人数档位展示
  if (!scenario) {
    const count = actualCount ?? SIGNBOARD_PLACEHOLDER_COUNT[labelType]
    if (labelType === 'favorites') return `${formatSignboardPeopleCount(count ?? 0)}人收藏好店`
    if (labelType === 'customers') return `近期${formatSignboardPeopleCount(count ?? 0)}人下單`
    return `${meta?.label ?? labelType}店鋪`
  }

  const region = isDistrictSignboardScenario(scenario) ? (regionName || '商圈') : '全澳'
  // 场景已明确表达品类范围；兼容旧数据仍按 qualificationScope 判断。
  const withCategory = isCategorySignboardScenario(scenario) || !!qualificationScope && qualificationScope.includes('Category')
  const category = withCategory ? (categoryName ?? '') : ''

  if (labelType === 'sales') return `${region}${category}銷量${rankText ?? '第1名'}`
  if (labelType === 'repurchase') return `${region}${category}回頭率超高店鋪`
  return `${region}${category}${meta?.label ?? labelType}店鋪`
}
