/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { GROUP_BUY_ORGANIC_RULES, GROUP_BUY_PRODUCT_RULES, type GroupBuyOrganicTarget } from '../../Recommend/GroupBuyOrganicScoreConfig/catalog'
import { ScoreDimension } from '../../Recommend/organicTrafficConfig'

/** 第一阶段仅提供固定界面样本；不读取接口、不计算业务分、不回写任何配置。 */
export interface GroupBuyScorePreviewRow {
  id: string
  name: string
  group: string
  region: string
  rank: number | null
  commercial: number | null
  quality: number | null
  platform: number | null
  total: number | null
  stores: string[]
  ruleScores: Record<string, number>
}

export interface GroupBuyMetricPreview {
  key: string
  name: string
  definition: string
  weight: number
}

export const GROUP_BUY_PREVIEW_NOTICE = '界面原型：以下門店、商品、算法、分數與排名均為固定示例，未接入真實團購榜單，不代表實際推薦結果。'
export const GROUP_BUY_TARGET_LABELS: Record<GroupBuyOrganicTarget, string> = { store: '門店計分', product: '商品計分' }
export const GROUP_BUY_PREVIEW_ALGORITHMS: Record<GroupBuyOrganicTarget, string> = { store: 'DEMO-GB-STORE', product: 'DEMO-GB-PRODUCT' }
export const GROUP_BUY_PREVIEW_CATALOGS = { store: GROUP_BUY_ORGANIC_RULES, product: GROUP_BUY_PRODUCT_RULES }
export const GROUP_BUY_PREVIEW_DIMENSIONS = [
  { key: 'commercial', value: ScoreDimension.COMMERCIAL, label: '商業維度', color: 'var(--warning)' },
  { key: 'quality', value: ScoreDimension.STORE, label: '店鋪維度', color: 'var(--info)' },
  { key: 'platform', value: ScoreDimension.PLATFORM, label: '平台維度', color: 'var(--purple)' },
] as const

export const GROUP_BUY_PREVIEW_ROWS: Record<GroupBuyOrganicTarget, GroupBuyScorePreviewRow[]> = {
  store: [
    { id: 'DEMO-S001', name: '示例門店 A', group: '示例集團', region: '澳門', rank: 1,
      commercial: 100, quality: 75, platform: 125, total: 300, stores: [],
      ruleScores: { GB_COM_01: 50, GB_COM_03: 20, GB_COM_04: 30, GB_STB_03: 40, GB_STB_04: 15, GB_STB_05: 20, GB_PLT_01: 45, GB_PLT_02: 20, GB_PLT_03: 60 } },
    { id: 'DEMO-S002', name: '示例門店 B', group: '示例集團', region: '氹仔', rank: 2,
      commercial: 50, quality: 60, platform: 135, total: 245, stores: [],
      ruleScores: { GB_COM_01: 30, GB_COM_03: 0, GB_COM_04: 20, GB_STB_03: 35, GB_STB_04: 15, GB_STB_05: 10, GB_PLT_01: 40, GB_PLT_02: 15, GB_PLT_03: 80 } },
    { id: 'DEMO-S003', name: '示例門店 C（資料不足）', group: '示例集團', region: '澳門', rank: null,
      commercial: null, quality: null, platform: null, total: null, stores: [], ruleScores: {} },
  ],
  product: [
    { id: 'DEMO-P001', name: '示例雙人套餐 A', group: '示例集團', region: '澳門', rank: 1,
      commercial: 30, quality: 20, platform: 100, total: 150, stores: ['示例門店 A', '示例門店 B'],
      ruleScores: { GB_P_COM_01: 30, GB_P_PRD_01: 20, GB_P_PLT_01: 45, GB_P_PLT_02: 40, GB_P_PLT_03: 15 } },
    { id: 'DEMO-P002', name: '示例單人套餐 B', group: '示例集團', region: '氹仔', rank: 2,
      commercial: 20, quality: 10, platform: 60, total: 90, stores: ['示例門店 B'],
      ruleScores: { GB_P_COM_01: 20, GB_P_PRD_01: 10, GB_P_PLT_01: 40, GB_P_PLT_02: 20, GB_P_PLT_03: 0 } },
    { id: 'DEMO-P003', name: '示例套餐 C（資料不足）', group: '示例集團', region: '澳門', rank: null,
      commercial: null, quality: null, platform: null, total: null, stores: [], ruleScores: {} },
  ],
}

/** 建议指标只展示定义及质量子分内占比，不参与上面的样例分数或既有算法。 */
export const GROUP_BUY_METRIC_PREVIEWS: Record<GroupBuyOrganicTarget, GroupBuyMetricPreview[]> = {
  store: [
    { key: 'activeDayRate', name: '門店活躍度', definition: '近30天有有效核銷或已確認履約的天數 ÷ 30；不使用後台登入次數。', weight: 15 },
    { key: 'redemptionRate', name: '核銷率', definition: '明確歸屬本店的成熟購券批次中，有效核銷份數 ÷ 支付券份數；多店通用券不能分攤商品銷量作為分母。', weight: 25 },
    { key: 'positiveReviewRate', name: '好評率', definition: '有效好評數 ÷ 有效評價數；評價需關聯真實消費。', weight: 25 },
    { key: 'organicCtr', name: '自然流量點擊率', definition: '自然流量中發生有效點擊的曝光數 ÷ 有效曝光數。', weight: 10 },
    { key: 'organicCvr', name: '自然流量轉化率', definition: '產生有效支付的自然點擊會話數 ÷ 有效自然點擊會話數。', weight: 25 },
  ],
  product: [
    { key: 'heatIndex', name: '商品熱度', definition: '近7天自然流量有效點擊UV，按同品牌、品類與區域標準化；不是低銷量扶持分。', weight: 20 },
    { key: 'redemptionRate', name: '核銷率', definition: '同一成熟購券批次中，有效核銷券份 ÷ 支付券份；跨適用門店彙總並按券碼去重。', weight: 25 },
    { key: 'refundRate', name: '退款率（負向）', definition: '同一購券批次退款券份 ÷ 支付券份；計分使用1－修正退款率，並非商品退款政策。', weight: 25 },
    { key: 'organicCtr', name: '自然流量點擊率', definition: '自然流量中發生有效點擊的曝光數 ÷ 有效曝光數。', weight: 10 },
    { key: 'organicCvr', name: '自然流量轉化率', definition: '產生有效支付的自然點擊會話數 ÷ 有效自然點擊會話數。', weight: 20 },
  ],
}

export const GROUP_BUY_PREVIEW_COMPARISON = [
  { key: 'target', item: '計分對象', delivery: '門店', store: '門店', product: '商品／套餐；多店適用仍只計一行' },
  { key: 'dimensions', item: '總分結構', delivery: '商業＋店鋪＋平台，直接相加', store: '沿用三維直接相加', product: '商業＋商品＋平台，直接相加' },
  { key: 'distance', item: '距離衰減', delivery: '沿用既有餐段配置', store: '單一滿分與係數，不分餐段', product: '取最近有效核銷門店，不累加多店距離分' },
  { key: 'balance', item: '流量均衡', delivery: '門店訂單量', store: '門店有效核銷份數', product: '商品有效銷量；獨立門檻' },
  { key: 'activity', item: '活動計分', delivery: '門店活動', store: '門店有效活動', product: '商品有效活動，不繼承門店活動' },
  { key: 'quality', item: '質量指標', delivery: '保留既有店鋪綜合分檔位', store: '建議新版質量子分，與舊星級檔位二選一', product: '建議新增商品表現；不混用退款政策與退款率' },
  { key: 'config', item: '配置來源', delivery: '保留既有全局計分鏈路', store: '門店型算法獨立scoring', product: '商品型算法獨立scoring' },
]
