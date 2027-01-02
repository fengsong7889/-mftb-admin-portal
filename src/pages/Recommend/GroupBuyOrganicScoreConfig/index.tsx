/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { useEffect, useMemo, useState } from 'react'
import { Alert, Button, Input, InputNumber, Modal, Rate, Select, Switch, Tabs, Tag, Tooltip, message } from 'antd'
import {
  DeleteOutlined, DownOutlined, EditOutlined, LockOutlined, PlusOutlined, SaveOutlined,
  SearchOutlined, SettingOutlined, UpOutlined,
} from '@ant-design/icons'
import { useTranslation } from 'react-i18next'
import AlgorithmSection from '../AlgorithmForm/AlgorithmSection'
import ScoreRow from '../AlgorithmForm/ScoreRow'
import CouponScorePanel from '../CouponScorePanel'
import PriceLevelScorePanel from '../PriceLevelScorePanel'
import PopularSkinScorePanel from '../PopularSkinScorePanel'
import RedeemBalancePanel from './RedeemBalancePanel'
import { normalizeRedeemBalanceConfig } from './redeemBalanceConfig'
import { ProductSalesBalancePanel, NewProductSupportPanel, ProductAfterSalesPanel } from './ProductScorePanels'
import { normalizeProductSalesBalanceConfig, normalizeNewProductSupportConfig, normalizeProductAfterSalesConfig } from './productScoreConfig'
import { fetchAdAlgorithms, type AdAlgorithm } from '@/api/adPromotion'
import { fetchStores } from '@/api/store'
import { ServiceStatus } from '@mftb/contracts/recommendConstants'
import {
  BUSINESS_STATE_ITEMS,
  DECAY_DEFAULT_COEFFICIENT,
  DECAY_DEFAULT_MAX_SCORE,
  DECAY_MAX_SCORE_LIMIT,
  DEFAULT_STAR_TIER_BANDS,
  DEFAULT_POPULAR_SKIN_SCORE_CONFIG,
  SCORE_DIMENSION_COLOR,
  SCORE_DIMENSION_ICON,
  SCORE_MODE_COLOR,
  STAR_TIER_CONDITION,
  STAR_TIER_MAX,
  STAR_TIER_STEP,
  ScoreDimension,
  ScoreMode,
  readStarTierBands,
  toStarTierConditionItems,
  type ActivityScoreItem,
  type ScoreConditionItem,
  type StarTierBand,
} from '../organicTrafficConfig'
import {
  GROUP_BUY_PANEL_FALLBACKS,
  mergeGroupBuyOrganicRules,
  type GroupBuyOrganicRule,
  type GroupBuyScorePanel,
  type GroupBuyOrganicTarget,
} from './catalog'

/**
 * 團購到店 · 自然流量 · 門店計分編輯器。
 *
 * 與外賣到家的差異只有存儲：本編輯器不讀寫外賣全局計分項接口，全部改動先落頁面草稿，
 * 隨算法保存寫進 biz_ad_algorithm.params.scoring（外賣同名計分項的面板、檔位與文案全部沿用）。
 */
interface Props {
  /** 门店与商品使用独立目录，默认保持原门店计分行为。 */
  target?: GroupBuyOrganicTarget
  /** 詳情模式：只讀，隱藏所有編輯入口 */
  readOnly?: boolean
  /** 頁面草稿：對應 biz_ad_algorithm.params.scoring */
  value: Record<string, unknown>
  /** 草稿變更即上拋，由算法頁面保存時一併落庫 */
  onChange: (next: Record<string, unknown>) => void
}

/** 維度順序（界面展示順序） */
const DIMENSION_ORDER: ScoreDimension[] = [
  ScoreDimension.COMMERCIAL,
  ScoreDimension.STORE,
  ScoreDimension.PLATFORM,
]

/** 展示编号补齐已下线项留下的空号；内部标识保持不变，避免丢失或错配已保存配置。
 * 2026-01 GB_STB_04 營業狀態同步外卖 STB_02 从目录退役后，GB_STB_05 活动加分展示编号从 03 顶位到 02，
 * 保证界面门店维度行号 01–02 连续无空栏（同 OrganicTrafficScoreConfig 外卖侧顶位口径）。 */
const RULE_DISPLAY_CODES: Partial<Record<string, string>> = {
  GB_COM_03: 'GB_COM_02',
  GB_COM_04: 'GB_COM_03',
  GB_STB_03: 'GB_STB_01',
  GB_STB_05: 'GB_STB_02',
}

/** 商品计分展示前缀收紧为 GBP，内部标识不变；列表和编号搜索复用同一口径。 */
const getRuleDisplayCode = (id: string) => RULE_DISPLAY_CODES[id] ?? id.replace(/^GB_P_/, 'GBP_')

/** 營業狀態的系統口徑：與外賣同一句，避免舊「按檔降權」文案與墊底排序衝突 */
const STB02_RULE_NOTE = '營業中得滿分；休息一會、爆單暫停不參與加減分，由系統墊底排序（排在所有正常參與排序的商家之後）；休息打烊由系統直接過濾，不加載到瀑布流也不計分'

/** 規則類型標籤：與外賣同名計分項同一套文案 */
const PANEL_TYPE_TAG: Partial<Record<GroupBuyScorePanel, { color: string; label: string }>> = {
  businessState: { color: 'purple', label: '四檔狀態計分' },
  starTier: { color: 'purple', label: '分數梯度加分' },
  activity: { color: SCORE_MODE_COLOR[ScoreMode.RULE_BONUS], label: '固定加分' },
  distance: { color: 'blue', label: '距離衰減' },
  popularSkin: { color: SCORE_MODE_COLOR[ScoreMode.RULE_BONUS], label: '皮膚等級計分' },
  newStore: { color: SCORE_MODE_COLOR[ScoreMode.RULE_BONUS], label: '固定加分' },
  redeemBalance: { color: 'purple', label: '核銷梯度加分' },
}

/** 計分項取數口徑提示：沿用外賣既有 i18n 鍵，不新增鍵 */
const RULE_DATA_SOURCE_HINT: Record<string, string> = {
  GB_STB_03: 'organicTrafficScore.dataSourceStb03',
  GB_STB_05: 'organicTrafficScore.dataSourceStbAct',
}

/** 距離衰減是瀑布流排序的基礎因子：與外賣一致，鎖定啟用、不可停用 */
const PROTECTED_RULE_IDS = ['GB_PLT_01', 'GB_P_PLT_01']

/** 店鋪綜合分檔位的星星視覺（與外賣同一實現）：1 星 = 1 分且支持半星 */
function StarTierValue({ star, fontSize = 14 }: { star: number; fontSize?: number }) {
  const { t } = useTranslation()
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap' }}>
      <Rate disabled allowHalf value={star} count={STAR_TIER_MAX} style={{ fontSize, lineHeight: 1 }} />
      <span style={{ fontSize: 12, color: 'var(--text-2)', fontWeight: 600 }}>{star.toFixed(1)} {t('organicTrafficScore.scoreUnit')}</span>
    </span>
  )
}

export default function GroupBuyOrganicScoreConfig({ readOnly = false, target = 'store', value, onChange }: Props) {
  const { t } = useTranslation()
  const rules = useMemo(() => mergeGroupBuyOrganicRules(value, target), [value, target])
  const [activeDimension, setActiveDimension] = useState<ScoreDimension>(ScoreDimension.COMMERCIAL)
  const [keyword, setKeyword] = useState('')
  const [statusFilter, setStatusFilter] = useState<ServiceStatus | undefined>(undefined)
  /** 展開的計分項 ID 集合 */
  const [expandedRules, setExpandedRules] = useState<Record<string, boolean>>({})
  /** 內聯編輯中的計分項 ID 集合 */
  const [inlineEditing, setInlineEditing] = useState<Record<string, boolean>>({})
  /** 內聯編輯臨時值 */
  const [inlineForm, setInlineForm] = useState<Record<string, GroupBuyOrganicRule>>({})
  /** 算法庫列表（活動加分下拉框候選與名稱/狀態的資料源，與外賣同一接口） */
  const [algoOptions, setAlgoOptions] = useState<AdAlgorithm[]>([])

  useEffect(() => {
    fetchAdAlgorithms({ page: 1, size: 200 })
      .then(res => setAlgoOptions(res?.records ?? []))
      .catch(() => { /* 靜默請求：候選拿不到只影響活動下拉，不阻斷頁面 */ })
  }, [])

  /** 流量均衡的「屏蔽商家」候選：與外賣同一接口；失敗只影響該下拉，不阻斷頁面 */
  const [dbStores, setDbStores] = useState<{ storeCode: string; storeName: string }[]>([])
  useEffect(() => {
    fetchStores({ page: 1, size: 500 })
      .then(res => setDbStores(res.records.map(s => ({ storeCode: s.storeCode, storeName: s.storeName }))))
      .catch(() => { /* 靜默請求：候選拿不到只影響屏蔽商家下拉 */ })
  }, [])

  /** 維度標籤（依賴 t，定義在組件內以便響應語言切換） */
  const DIM_LABEL: Record<ScoreDimension, string> = {
    [ScoreDimension.COMMERCIAL]: t('organicTrafficScore.dimCommercial'),
    [ScoreDimension.STORE]: target === 'product' ? '商品維度' : t('organicTrafficScore.dimStore'),
    [ScoreDimension.PLATFORM]: t('organicTrafficScore.dimPlatform'),
  }

  /** 草稿整份上拋：計分項目錄固定，運營只能改可編輯字段 */
  const commit = (next: GroupBuyOrganicRule[]) => onChange({ ...value, rules: next })
  const patchRule = (id: string, patch: Partial<GroupBuyOrganicRule>) =>
    commit(rules.map(rule => rule.id === id ? { ...rule, ...patch } : rule))

  const getRules = (dimension: ScoreDimension): GroupBuyOrganicRule[] =>
    rules.filter(rule => rule.dimension === dimension)

  const getFilteredRules = (dimension: ScoreDimension) => {
    const kw = keyword.trim().toLowerCase()
    return getRules(dimension).filter(rule => {
      const matchStatus = statusFilter === undefined || rule.status === statusFilter
      const matchKeyword = kw === ''
        || rule.name.toLowerCase().includes(kw)
        || getRuleDisplayCode(rule.id).toLowerCase().includes(kw)
        || rule.description.toLowerCase().includes(kw)
      return matchStatus && matchKeyword
    })
  }

  /** 切換維度時重置篩選條件 */
  const handleDimensionChange = (key: string) => {
    setActiveDimension(Number(key) as ScoreDimension)
    setKeyword('')
    setStatusFilter(undefined)
  }

  /** 啟用/停用計分項（只改草稿，隨頁面保存落庫） */
  const handleToggleStatus = (rule: GroupBuyOrganicRule) => {
    if (PROTECTED_RULE_IDS.includes(rule.id)) return
    const nextStatus = rule.status === ServiceStatus.ENABLED ? ServiceStatus.DISABLED : ServiceStatus.ENABLED
    const actionText = nextStatus === ServiceStatus.ENABLED ? t('common.enable') : t('common.disable')
    Modal.confirm({
      className: 'custom-confirm-modal',
      icon: <div className="confirm-icon-wrapper"><span className="confirm-icon-text">!</span></div>,
      title: t('organicTrafficScore.confirmToggle', { action: actionText }),
      content: t('organicTrafficScore.confirmToggleContent', { action: actionText, name: rule.name }),
      okText: t('common.confirm'),
      cancelText: t('common.cancel'),
      onOk: () => {
        patchRule(rule.id, { status: nextStatus })
        message.success(t('organicTrafficScore.toggleSuccess', { action: actionText, name: rule.name }))
      },
    })
  }

  /** 面板保存：只寫頁面草稿，提示運營還要點頁面底部保存 */
  const savePanel = (id: string, patch: Partial<GroupBuyOrganicRule>) => {
    patchRule(id, patch)
    message.success('已保存到當前頁面草稿，點擊頁面底部「保存」後生效')
  }

  /** 進入內聯編輯模式 */
  const handleInlineEdit = (rule: GroupBuyOrganicRule) => {
    setInlineEditing(prev => ({ ...prev, [rule.id]: true }))
    // 營業狀態「營業中」鎖定固定加分：進編輯時先歸一，避免歷史減分數據雖顯示鎖定卻原樣寫回
    const editable = rule.panel === 'businessState' && rule.conditionItems?.length
      ? { ...rule, conditionItems: rule.conditionItems.map((item, i) => i === 0 ? { ...item, condition: 'bonus' } : item) }
      : rule
    setInlineForm(prev => ({ ...prev, [rule.id]: editable }))
    setExpandedRules(prev => ({ ...prev, [rule.id]: true }))
  }

  const handleInlineCancel = (ruleId: string) => {
    setInlineEditing(prev => { const next = { ...prev }; delete next[ruleId]; return next })
    setInlineForm(prev => { const next = { ...prev }; delete next[ruleId]; return next })
  }

  /** 保存內聯編輯：校驗口徑與外賣同名計分項一致 */
  const handleInlineSave = (ruleId: string) => {
    const form = inlineForm[ruleId]
    if (!form) return
    let conditionItems: ScoreConditionItem[] | undefined = form.conditionItems
    if (form.panel === 'starTier') {
      const bands = readStarTierBands(form.conditionItems)
      if (!bands.length) { message.warning('請至少配置一個梯度檔位'); return }
      if (bands.some(band => band.star < STAR_TIER_STEP || band.star > STAR_TIER_MAX)) {
        message.warning(`店鋪綜合分需在 ${STAR_TIER_STEP}～${STAR_TIER_MAX} 分之間`); return
      }
      if (bands.some(band => Math.round(band.star * 10) % Math.round(STAR_TIER_STEP * 10) !== 0)) {
        message.warning('店鋪綜合分僅支持半星（0.5 分）步長'); return
      }
      if (new Set(bands.map(band => band.star)).size !== bands.length) { message.warning('同一檔位不可重複配置'); return }
      if (bands.some(band => band.score < 0)) { message.warning('固定加分不得為負'); return }
      // 已按分數降序：分數越高分值不得越低，擋住「分數越高反而少加分」的配置
      if (bands.some((band, i) => i > 0 && band.score > bands[i - 1].score)) { message.warning('店鋪綜合分越高，加分不得越低'); return }
      conditionItems = toStarTierConditionItems(bands)
    }
    if (form.panel === 'distance') {
      if (!(form.score > 0)) { message.warning('請配置滿分'); return }
      if (!(form.decayCoefficient && form.decayCoefficient > 0)) { message.warning('請配置衰減係數'); return }
    }
    if (form.panel === 'newStore') {
      if (!Number.isInteger(form.score) || form.score < 0 || form.score > 1000) {
        message.warning('店标-新店加分需為 0～1000 的整數'); return
      }
    }
    if (form.panel === 'activity') {
      const items: ActivityScoreItem[] = form.activityItems || []
      if (items.length === 0) { message.warning('請至少配置一個活動'); return }
      const codes = items.map(item => item.activityId?.trim() ?? '')
      if (codes.some(code => !code)) { message.warning(`第 ${codes.findIndex(code => !code) + 1} 行請選擇活動`); return }
      if (new Set(codes).size !== codes.length) { message.warning('同一活動不可重複添加，請刪除多餘行'); return }
      for (let i = 0; i < items.length; i++) {
        if (!items[i].score || items[i].score <= 0) { message.warning(`第 ${i + 1} 行請配置活動加分分值`); return }
      }
    }
    // 目錄自帶字段（編碼 / 維度 / 名稱 / 面板）由 merge 重新蓋回，這裡只需把可編輯字段整份上拋
    patchRule(ruleId, { ...form, conditionItems })
    message.success(t('organicTrafficScore.updateSuccess', { name: form.name }))
    handleInlineCancel(ruleId)
  }

  /** 更新活動加分配置的某一行（內聯編輯態） */
  const updateActivityItem = (ruleId: string, index: number, patch: Partial<ActivityScoreItem>) => {
    setInlineForm(prev => {
      const rule = prev[ruleId]
      if (!rule) return prev
      const items = [...(rule.activityItems || [])]
      items[index] = { ...items[index], ...patch }
      return { ...prev, [ruleId]: { ...rule, activityItems: items } }
    })
  }

  /** 展開區：新增項只佔位，複製項按外賣同名計分項的面板渲染 */
  const renderRuleBody = (rule: GroupBuyOrganicRule) => {
    if (rule.pending || !rule.panel) {
      return (
        <div className="algorithm-form__rule-body">
          <Alert type="info" showIcon
            message="計分口徑與配置項待確認後接入"
            description="本項為團購到店新增計分項，本輪僅佔位展示；口徑確認後再補配置與編輯入口。" />
          <div className="organic-score-note" style={{ marginTop: 12 }}>{rule.description}</div>
        </div>
      )
    }
    if (rule.panel === 'coupon') {
      return (
        <div className="algorithm-form__rule-body">
          <CouponScorePanel
            ruleName={rule.name}
            config={rule.couponConfig ?? GROUP_BUY_PANEL_FALLBACKS.coupon}
            hasDraft={!!rule.couponConfig}
            description={rule.description}
            amountLabel="券面金額"
            readOnly={readOnly}
            onSave={(next, desc) => savePanel(rule.id, { couponConfig: next, description: desc })} />
        </div>
      )
    }
    if (rule.panel === 'priceLevel') {
      return (
        <div className="algorithm-form__rule-body">
          <PriceLevelScorePanel
            ruleName={rule.name}
            config={rule.priceLevelConfig ?? GROUP_BUY_PANEL_FALLBACKS.priceLevel}
            hasSavedConfig={!!rule.priceLevelConfig?.items?.length}
            description={rule.description}
            readOnly={readOnly}
            onSave={(next, desc) => savePanel(rule.id, { priceLevelConfig: next, description: desc })} />
        </div>
      )
    }

    if (rule.panel === 'popularSkin') {
      return (
        <div className="algorithm-form__rule-body">
          <PopularSkinScorePanel
            ruleName={rule.name}
            config={rule.popularSkinConfig ?? DEFAULT_POPULAR_SKIN_SCORE_CONFIG}
            hasSavedConfig={!!rule.popularSkinConfig?.items?.length}
            description={rule.description}
            readOnly={readOnly}
            onSave={(next, desc) => savePanel(rule.id, { popularSkinConfig: next, description: desc })} />
        </div>
      )
    }

    if (rule.panel === 'redeemBalance') {
      return (
        <div className="algorithm-form__rule-body">
          <RedeemBalancePanel
            config={normalizeRedeemBalanceConfig(rule.redeemBalanceConfig ?? null)}
            readOnly={readOnly}
            stores={dbStores}
            onSave={next => savePanel(rule.id, { redeemBalanceConfig: next })} />
        </div>
      )
    }

    if (rule.panel === 'salesBalance') {
      return <div className="algorithm-form__rule-body">
        <ProductSalesBalancePanel config={normalizeProductSalesBalanceConfig(rule.salesBalanceConfig)} readOnly={readOnly}
          onSave={next => savePanel(rule.id, { salesBalanceConfig: next })} />
      </div>
    }
    if (rule.panel === 'newProduct') {
      return <div className="algorithm-form__rule-body">
        <NewProductSupportPanel config={normalizeNewProductSupportConfig(rule.newProductSupportConfig)} readOnly={readOnly}
          onSave={next => savePanel(rule.id, { newProductSupportConfig: next })} />
      </div>
    }
    if (rule.panel === 'afterSales') {
      return <div className="algorithm-form__rule-body">
        <ProductAfterSalesPanel config={normalizeProductAfterSalesConfig(rule.afterSalesConfig)} readOnly={readOnly}
          onSave={next => savePanel(rule.id, { afterSalesConfig: next })} />
      </div>
    }

    const isEditingInline = !!inlineEditing[rule.id]
    const form = inlineForm[rule.id] ?? rule
    const tone = rule.dimension === ScoreDimension.COMMERCIAL ? 'strategy' : rule.dimension === ScoreDimension.PLATFORM ? 'advanced' : 'info'
    return (
      <div className="algorithm-form__rule-body">
        {/* ─ 元信息行：規則類型標籤 + 取數口徑 + 編輯按鈕 ─ */}
        <div className="organic-score-toolbar">
          {!isEditingInline && (
            <>
              {rule.panel && PANEL_TYPE_TAG[rule.panel] && (
                <Tag color={PANEL_TYPE_TAG[rule.panel]!.color} style={{ fontSize: 11, margin: 0 }}>{PANEL_TYPE_TAG[rule.panel]!.label}</Tag>
              )}
              {RULE_DATA_SOURCE_HINT[rule.id] && (
                <span className="algorithm-form__hint" style={{ margin: 0 }}>{t(RULE_DATA_SOURCE_HINT[rule.id])}</span>
              )}
              <span style={{ marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', gap: 12, flexShrink: 0 }}>
                {!readOnly && (
                  <Button size="small" icon={<EditOutlined aria-hidden="true" />} onClick={() => handleInlineEdit(rule)}
                    style={{ borderRadius: 6, borderColor: 'var(--brand)', color: 'var(--brand)', fontSize: 12, height: 28 }}>
                    編輯
                  </Button>
                )}
              </span>
            </>
          )}
        </div>

        {!isEditingInline ? (
          /* 顯示模式 */
          <AlgorithmSection title="計分明細" icon={<SettingOutlined />} tone={tone}>
            {rule.panel === 'distance' && (
              <>
                <div className="organic-score-panel organic-score-list">
                  <ScoreRow label="滿分" score={rule.score || DECAY_DEFAULT_MAX_SCORE} kind="base" />
                  <ScoreRow label="衰減係數" score={rule.decayCoefficient ?? DECAY_DEFAULT_COEFFICIENT} kind="decay" />
                </div>
                <div style={{
                  display: 'flex', alignItems: 'center', gap: 12,
                  padding: '10px 12px', background: 'var(--info-soft)', borderRadius: 6,
                }}>
                  <span style={{ fontSize: 13, color: 'var(--text-2)' }}>計算公式：得分 = 滿分 - 衰減係數 × 距離</span>
                </div>
              </>
            )}
            {rule.panel === 'businessState' && (() => {
              // 只展示「營業中」加分：其餘狀態不參與本項加減分，界面不再展示
              const items = rule.conditionItems?.length ? rule.conditionItems : []
              const operatingIndex = BUSINESS_STATE_ITEMS.findIndex(item => item.key === 'operating')
              const operating = BUSINESS_STATE_ITEMS[operatingIndex]
              const condItem = items[operatingIndex] || { condition: 'bonus', score: 0 }
              return (
                <div className="organic-score-panel">
                  <div className="organic-score-list">
                    <ScoreRow label={operating.label} hint={operating.desc} score={condItem.score} kind="bonus" />
                  </div>
                  <div className="organic-score-note">本項只對「營業中」狀態計固定加分。</div>
                </div>
              )
            })()}
            {rule.panel === 'newStore' && (
              <div className="organic-score-panel">
                <div className="organic-score-list">
                  <ScoreRow label="店标-新店加分" score={rule.score} hint="門店帶新店店標時的固定加分" />
                </div>
              </div>
            )}
            {rule.panel === 'starTier' && (() => {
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
            {rule.panel === 'activity' && (() => {
              const items = rule.activityItems || []
              return (
                <div className="organic-score-panel">
                  {items.length === 0 ? (
                    <div style={{ fontSize: 12, color: 'var(--text-3)' }}>尚未配置活動，點擊右上角「編輯」後從下拉框選擇活動並設置固定加分</div>
                  ) : (
                    <div className="organic-score-list">
                      {items.map((item, idx) => {
                        const live = algoOptions.find(algo => algo.algoCode === item.activityId)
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
                    {target === 'product'
                      ? '備注：活動資料由業務系統同步，商品實際參加正常進行中的活動即得該活動固定加分；已過期、已失效或未開始的活動不加分，多個活動獨立計分、可累加，不自動繼承門店活動。'
                      : '備注：活動資料由業務系統同步，只統計正常進行中的活動——已過期、已失效或未開始的活動一律不加分；店鋪報名進行中的活動即得該活動固定加分，多個活動獨立計分、可累加。'}
                  </div>
                </div>
              )
            })()}
            {/* 備註（描述）放最下面；營業狀態固定展示系統口徑 */}
            {rule.panel !== 'distance' && <div className="organic-score-note">{rule.panel === 'businessState' ? STB02_RULE_NOTE : rule.description}</div>}
          </AlgorithmSection>
        ) : (
          /* 編輯模式 */
          <AlgorithmSection title="計分配置" icon={<SettingOutlined />} tone={tone}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {rule.panel === 'distance' && (
                <div className="organic-score-panel">
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <div className="organic-score-edit-tier">
                      <span className="organic-score-edit-tier__label">滿分</span>
                      <InputNumber aria-label="距離衰減滿分" value={form.score ?? DECAY_DEFAULT_MAX_SCORE}
                        min={1} max={DECAY_MAX_SCORE_LIMIT} precision={0} style={{ width: 130 }}
                        addonAfter="分" placeholder="輸入滿分"
                        onChange={val => setInlineForm(prev => ({ ...prev, [rule.id]: { ...prev[rule.id], score: val ?? 0 } }))} />
                    </div>
                    <div className="organic-score-edit-tier">
                      <span className="organic-score-edit-tier__label">衰減係數</span>
                      <InputNumber aria-label="距離衰減係數" value={form.decayCoefficient ?? DECAY_DEFAULT_COEFFICIENT}
                        min={0.1} max={100} step={0.1} style={{ width: 130 }}
                        placeholder="輸入係數"
                        onChange={val => setInlineForm(prev => ({ ...prev, [rule.id]: { ...prev[rule.id], decayCoefficient: val ?? 0 } }))} />
                    </div>
                  </div>
                </div>
              )}
              {rule.panel === 'businessState' && (() => {
                // 只保留「營業中」一檔：其餘狀態不參與本項加減分，編輯態也不再提供入口
                const items = form.conditionItems || []
                const operatingIndex = BUSINESS_STATE_ITEMS.findIndex(item => item.key === 'operating')
                const operating = BUSINESS_STATE_ITEMS[operatingIndex]
                const currentItem = items[operatingIndex] || { condition: 'bonus', score: 0 }
                return (
                  <div className="organic-score-panel">
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                      <div className="organic-score-edit-tier">
                        <div>
                          <div style={{ fontSize: 12, color: 'var(--text-1)', fontWeight: 500 }}>{operating.label}</div>
                          <div style={{ fontSize: 11, color: 'var(--text-3)' }}>{operating.desc}</div>
                        </div>
                        <span style={{ fontSize: 12, color: 'var(--success)', fontWeight: 500 }}>固定加分</span>
                        <InputNumber
                          aria-label="營業中狀態加分"
                          value={currentItem.score}
                          min={0}
                          max={100}
                          style={{ width: 130 }}
                          addonAfter="分"
                          placeholder="輸入分數"
                          onChange={val => {
                            const nextItems = [...items]
                            nextItems[operatingIndex] = { ...currentItem, condition: 'bonus', score: val ?? 0 }
                            setInlineForm(prev => ({ ...prev, [rule.id]: { ...prev[rule.id], conditionItems: nextItems } }))
                          }}
                        />
                      </div>
                    </div>
                  </div>
                )
              })()}
              {rule.panel === 'newStore' && (
                <div className="organic-score-panel">
                  <div className="organic-score-edit-tier">
                    <span className="organic-score-edit-tier__label">店标-新店加分</span>
                    <InputNumber
                      aria-label="店标-新店加分"
                      value={form.score}
                      min={0}
                      max={1000}
                      precision={0}
                      style={{ width: 130 }}
                      addonAfter="分"
                      placeholder="輸入分數"
                      onChange={val => setInlineForm(prev => ({ ...prev, [rule.id]: { ...prev[rule.id], score: val ?? 0 } }))}
                    />
                  </div>
                </div>
              )}
              {rule.panel === 'starTier' && (() => {
                const bands = readStarTierBands(form.conditionItems)
                const list = bands.length ? bands : DEFAULT_STAR_TIER_BANDS
                // 編輯中保持行序不跳（改分數時重排會丟焦點），保存前再由 handleInlineSave 按分數降序收斂
                const patchBands = (next: StarTierBand[]) => setInlineForm(prev => ({
                  ...prev,
                  [rule.id]: {
                    ...prev[rule.id],
                    conditionItems: next.map(band => ({ condition: STAR_TIER_CONDITION, star: band.star, score: band.score })),
                  },
                }))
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
              {rule.panel === 'activity' && (() => {
                const items: ActivityScoreItem[] = form.activityItems || []
                const pickedCodes = new Set(items.map(item => item.activityId?.trim()).filter(Boolean))
                const activityChoices = algoOptions
                  .filter(algo => !!algo.algoCode)
                  .map(algo => ({ value: algo.algoCode as string, label: `${algo.algoName ?? algo.algoCode}（${algo.algoCode}）` }))
                return (
                  <div className="organic-score-panel">
                    {items.length === 0 ? (
                      <div style={{ fontSize: 12, color: 'var(--text-3)', textAlign: 'center', padding: '10px 0' }}>尚未添加活動，點擊下方「添加活動」，從下拉框選中即自動帶出活動名稱與狀態</div>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                        {items.map((item, idx) => {
                          const code = item.activityId?.trim()
                          const live = algoOptions.find(algo => algo.algoCode === code)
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
                                options={activityChoices.map(option => ({
                                  ...option,
                                  disabled: option.value !== code && pickedCodes.has(option.value),
                                }))}
                                filterOption={(input, option) => {
                                  const kw = input.trim().toLowerCase()
                                  return !kw
                                    || String(option?.label ?? '').toLowerCase().includes(kw)
                                    || String(option?.value ?? '').toLowerCase().includes(kw)
                                }}
                                onChange={(val?: string) => {
                                  const picked = algoOptions.find(algo => algo.algoCode === val)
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
                                    const current = prev[rule.id]
                                    if (!current) return prev
                                    return { ...prev, [rule.id]: { ...current, activityItems: (current.activityItems || []).filter((_, i) => i !== idx) } }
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
                          const current = prev[rule.id]
                          if (!current) return prev
                          return { ...prev, [rule.id]: { ...current, activityItems: [...(current.activityItems || []), { activityId: '', score: 0 }] } }
                        })
                      }}>{t('organicTrafficScore.addActivity')}</Button>
                    <div className="organic-score-note">
                      {target === 'product'
                        ? '備注：活動資料由業務系統同步，商品實際參加正常進行中的活動即得該活動固定加分；已過期、已失效或未開始的活動不加分，多個活動獨立計分、可累加，不自動繼承門店活動。'
                        : '備注：活動資料由業務系統同步，只統計正常進行中的活動——已過期、已失效或未開始的活動一律不加分；店鋪報名進行中的活動即得該活動固定加分，多個活動獨立計分、可累加。'}
                    </div>
                  </div>
                )
              })()}
              <div>
                <div style={{ fontSize: 12, color: 'var(--text-2)', marginBottom: 4 }}>評分說明</div>
                <Input.TextArea value={form.description} rows={2} maxLength={120} showCount
                  onChange={e => setInlineForm(prev => ({ ...prev, [rule.id]: { ...prev[rule.id], description: e.target.value } }))} />
              </div>
              {/* 最後一排：取消/保存居中（狀態啟停統一由卡片頭部開關負責，底部不再重複） */}
              <div className="organic-score-toolbar" style={{ paddingTop: 12, borderTop: '1px dashed var(--border-3)', marginBottom: 0, justifyContent: 'center' }}>
                <div className="organic-score-edit-actions">
                  <Button size="small" onClick={() => handleInlineCancel(rule.id)}>取消</Button>
                  <Button size="small" type="primary" icon={<SaveOutlined aria-hidden="true" />} onClick={() => handleInlineSave(rule.id)}>保存</Button>
                </div>
              </div>
            </div>
          </AlgorithmSection>
        )}
      </div>
    )
  }

  /** 渲染一個維度的計分項：篩選工具條 + 可展開列表（外觀與外賣一致） */
  const renderRulePanel = (dimension: ScoreDimension) => {
    const total = getRules(dimension)
    const data = getFilteredRules(dimension)
    const enabledCount = total.filter(rule => rule.status === ServiceStatus.ENABLED).length
    return (
      <>
        <div className="algorithm-form__row">
          <Input
            allowClear
            value={keyword}
            prefix={<SearchOutlined style={{ color: 'var(--text-4)' }} />}
            placeholder={t('organicTrafficScore.searchPlaceholder')}
            style={{ width: 260 }}
            onChange={e => setKeyword(e.target.value)}
          />
          <Select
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
        </div>

        <div style={{ border: '1px solid var(--border-2)', borderRadius: 8, overflow: 'hidden' }}>
          {data.length === 0 && (
            <div style={{ padding: 40, textAlign: 'center', color: 'var(--text-4)', fontSize: 13 }}>暫無評分項配置</div>
          )}
          {data.map((rule, idx) => {
            const isExpanded = !!expandedRules[rule.id]
            const { color: dimColor } = SCORE_DIMENSION_COLOR[dimension]
            return (
              <div key={rule.id} style={{
                borderTop: idx > 0 ? '1px solid var(--border-2)' : 'none',
                transition: 'background 0.2s',
              }}>
                {/* ── 主行（點擊展開/折疊） ── */}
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
                  {/* 展開/折疊箭頭 */}
                  <span style={{
                    display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                    width: 20, height: 20, borderRadius: 4, marginRight: 10, flexShrink: 0,
                    background: isExpanded ? dimColor : 'var(--border-2)',
                    transition: 'all 0.2s',
                  }}>
                    {isExpanded
                      ? <UpOutlined style={{ fontSize: 10, color: 'var(--on-brand)' }} />
                      : <DownOutlined style={{ fontSize: 10, color: 'var(--text-3)' }} />
                    }
                  </span>
                  {/* 計分項編碼 */}
                  <Tag color="blue" style={{ fontSize: 11, margin: 0 }}>{getRuleDisplayCode(rule.id)}</Tag>
                  <span style={{ width: 14, flexShrink: 0 }} />
                  {/* 計分項名稱 */}
                  <span style={{ fontWeight: 500, color: 'var(--text-1)', fontSize: 14 }}>{rule.name}</span>
                  {/* 右側：狀態 + 操作 */}
                  <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }}>
                    {rule.pending ? (
                      /* 新增項：口徑未定，本輪不提供啟停與編輯入口 */
                      <Tag style={{ fontSize: 11, margin: 0 }}>配置待接入</Tag>
                    ) : PROTECTED_RULE_IDS.includes(rule.id) ? (
                      <Tooltip title={t('organicTrafficScore.protectedHint')}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                          <LockOutlined style={{ fontSize: 12, color: 'var(--text-3)' }} aria-hidden="true" />
                          <Switch checked disabled checkedChildren={t('common.enable')} unCheckedChildren={t('common.disable')} />
                        </span>
                      </Tooltip>
                    ) : (
                      <Switch
                        checked={rule.status === ServiceStatus.ENABLED}
                        checkedChildren={t('common.enable')}
                        unCheckedChildren={t('common.disable')}
                        disabled={readOnly}
                        onChange={() => handleToggleStatus(rule)}
                      />
                    )}
                  </div>
                </div>

                {/* ── 展開詳情區 ── */}
                {isExpanded && renderRuleBody(rule)}
              </div>
            )
          })}
        </div>
      </>
    )
  }

  return (
    <Tabs
      activeKey={String(activeDimension)}
      onChange={handleDimensionChange}
      items={DIMENSION_ORDER.map(dimension => ({
        key: String(dimension),
        label: (
          <span style={{ fontSize: 13 }}>
            {target === 'product' && dimension === ScoreDimension.STORE ? '📦' : SCORE_DIMENSION_ICON[dimension]} {DIM_LABEL[dimension]}
            <span style={{ color: 'var(--text-3)', marginLeft: 4 }}>
              ({getRules(dimension).length})
            </span>
          </span>
        ),
        children: renderRulePanel(dimension),
      }))}
    />
  )
}
