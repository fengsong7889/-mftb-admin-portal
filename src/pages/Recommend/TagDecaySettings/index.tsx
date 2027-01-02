/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分，属专有代码。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Alert, Button, ConfigProvider, Form, InputNumber, Modal, Spin, Switch, Tabs, Tag, message } from 'antd'
import { SettingOutlined, SaveOutlined, TagsOutlined, ShopOutlined, UserOutlined, EditOutlined, CalculatorOutlined } from '@ant-design/icons'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Trans, useTranslation } from 'react-i18next'
import { useAuth } from '@/contexts/AuthContext'
import HelpPopover from '@/components/HelpPopover'
import AlgorithmSection from '../AlgorithmForm/AlgorithmSection'
import { PrototypeHeader } from '../SimilarRecommendationConfig/PrototypeParts'
import { DecayTrial } from '../TrafficAlgorithmConfig/trialCalc'
import ProductTagPolicyPanel from './ProductTagPolicyPanel'
import { validScoringValues, type TagScoringValues } from '@/api/tagDecay'
import {
  TAG_DECAY_CHANNELS, TAG_DECAY_FIELDS, TAG_DECAY_FIELD_NAMES, TAG_DECAY_SYSTEM_DEFAULTS, TAG_SCORING_SYSTEM_DEFAULTS,
  ORDER_TAG_CAP_DEFAULT, ORDER_TAG_CAP_FIELD, ORDER_TAG_CAP_LIMITS,
  decayFieldError, decayFieldKey, decayUnitKey, orderTagCapError,
  decayScopeLabel, isDecayScope, resolveTagDecayValues, resolveTagScoringValues, saveTagDecayScope, scoringFieldKey, useTagDecayPolicy,
  TAG_SCORING_FIELDS, TAG_SCORING_FIELD_NAMES, scoringFieldError,
  type DecayChannel, type DecayField, type DecayScope, type ScoringDraftField, type TagDecayPolicy, type TagDecayValues,
} from './store'
import './index.css'

// 第一阶段统一入口和页面展示名；待界面确认后同步 i18n，保留现有路由与权限标识。
const TAG_SCORING_TITLE = '標籤計分策略'
/** 引用面标题：语义是「引用哪一条全局策略」，不展示版本号（业务侧不关心 Vx）。 */
const TAG_SCORING_REFERENCE_TITLE = '標籤計分策略引用'

/** 表单允许暂时清空输入，提交时按共享元数据重验；服务端仍独立重验。 */
type ScoringDraft = { [K in keyof TagScoringValues]: number | null }
const scoringText = (value: number | null, count = 1) => value !== null && Number.isInteger(value) && value >= 1 && value <= 100 ? `+${value * count}` : '—'
/** 试算里的商品种类数算例：固定样本才能让人对比开/关差异，不是可配参数。 */
const TRIAL_ORDER_KINDS = 2
const TRIAL_BULK_KINDS = 30

/** 三项加分与用户侧同订单上限共同构成该业务的计分口径；各业务独立维护，不存在继承关系。 */
function TagScoringRules({ scope, values, disabled, changed, canTrial, renderLimit, onChange }: {
  scope: DecayScope; values: ScoringDraft; disabled: boolean; changed: boolean; canTrial: boolean
  renderLimit: (side: 'merchant' | 'user') => ReactNode
  onChange: (name: ScoringDraftField, value: number | null) => void
}) {
  const { t } = useTranslation()
  const [trialOpen, setTrialOpen] = useState(false)
  // 上限直接取自该业务的草稿：null＝不启用，随参数一起保存，不再是仅试算态。
  const capError = orderTagCapError(values[ORDER_TAG_CAP_FIELD])
  const capLimit = capError ? null : values[ORDER_TAG_CAP_FIELD]
  const capped = (kinds: number) => capLimit === null ? kinds : Math.min(kinds, capLimit)
  const trialValid = TAG_SCORING_FIELD_NAMES.every(name => !scoringFieldError(name, values[name])) && !capError
  const num = <span className="tag-scoring-num" />
  // 显式标注行类型：t() 返回 string、正文是 JSX，不标注会被推成 (string | Element)[]，
  // 解构出的 title 就不再是合法的 React key。
  const sides: Array<{ key: 'merchant' | 'user'; icon: ReactNode; title: string; badge: string; sub: string; steps: Array<[string, ReactNode]> }> = [
    {
      key: 'merchant', icon: <ShopOutlined aria-hidden />,
      title: t('recommend.tagDecay.rules.merchantTitle', { defaultValue: '商家側・供給熱度' }),
      badge: t('recommend.tagDecay.rules.merchantBadge', { defaultValue: '供給畫像' }),
      sub: t('recommend.tagDecay.rules.merchantSub', { defaultValue: '商家標籤熱度來自真實成交供給，以商品標準標籤為唯一畫像來源。' }),
      steps: [
        [t('recommend.tagDecay.rules.m1Title', { defaultValue: '商品帶標・畫像來源' }),
          <span key="m1">{t('recommend.tagDecay.rules.m1Body', { defaultValue: '商品自帶標準標籤，系統據此為商家建立供給側標籤畫像；標籤 ID 與用戶側同一套標準，保證跨側可匹配。' })}</span>],
        [t('recommend.tagDecay.rules.m2Title', { defaultValue: '逐件計分・完成即加' }),
          <Trans key="m2" i18nKey="recommend.tagDecay.rules.m2Body" components={{ c: num }} values={{ points: scoringText(values.merchantOrderItemPoints) }} />],
        [t('recommend.tagDecay.rules.m3Title', { defaultValue: '復購沉澱・線性累計' }),
          <Trans key="m3" i18nKey="recommend.tagDecay.rules.m3Body" components={{ c: num }}
            defaults="同標籤隨完成商品件數<c>線性</c>累加，沉澱為原始累計分，刻畫供給熱度與經營穩定度。" />],
        [t('recommend.tagDecay.rules.m4Title', { defaultValue: '有效訂單口徑' }),
          <Trans key="m4" i18nKey="recommend.tagDecay.rules.m4Body" components={{ c: num }}
            defaults="僅<c>已完成</c>訂單計分；取消、全額退款訂單不產生自增。" />],
      ],

    },
    {
      key: 'user', icon: <UserOutlined aria-hidden />,
      title: t('recommend.tagDecay.rules.userTitle', { defaultValue: '用戶側・偏好強度' }),
      badge: t('recommend.tagDecay.rules.userBadge', { defaultValue: '偏好畫像' }),
      sub: t('recommend.tagDecay.rules.userSub'),
      steps: [
        [t('recommend.tagDecay.rules.u1Title', { defaultValue: '行為帶標・偏好畫像' }),
          <span key="u1">{t('recommend.tagDecay.rules.u1Body', { defaultValue: '用戶每完成一筆訂單，商品標準標籤寫入用戶偏好畫像，不依賴點擊或瀏覽等輕行為。' })}</span>],
        [t('recommend.tagDecay.rules.u2Title', { defaultValue: '同類去重・異類累計' }),
          <Trans key="u2" i18nKey="recommend.tagDecay.rules.u2Body" components={{ c: num }} values={{ points: scoringText(values.userOrderProductPoints), total: scoringText(values.userOrderProductPoints, 3) }} />],
        [t('recommend.tagDecay.rules.u3Title', { defaultValue: '復購強化・強度刻畫' }),
          <Trans key="u3" i18nKey="recommend.tagDecay.rules.u3Body" components={{ c: num }}
            defaults="單內去重、單外累加：跨訂單重複購買同類標籤<c>線性</c>累計，刻畫偏好廣度與強度。" />],
        [t('recommend.tagDecay.rules.u5Title', { defaultValue: '收藏商家・主動偏好' }),
          <Trans key="u5" i18nKey="recommend.tagDecay.rules.u5Body" components={{ c: num }} values={{ points: scoringText(values.userFavoriteMerchantTagPoints) }} />],
        [t('recommend.tagDecay.rules.u4Title', { defaultValue: '有效訂單口徑' }),
          <Trans key="u4" i18nKey="recommend.tagDecay.rules.u4Body" components={{ c: num }} defaults="僅<c>已完成</c>訂單計分；用戶與商家分別使用本頻道對應的衰變參數。" />],
      ],

    },
  ]
  return <>
    <AlgorithmSection title={<span className="tag-decay-title-with-help">
      {t('recommend.tagDecay.rulesSection', { defaultValue: '標籤加分規則' })}
      <HelpPopover title={t('recommend.tagDecay.scoring.helpTitle')} ariaLabel={t('recommend.tagDecay.scoring.helpAria')} placement="bottom" width={420} maxHeight={440} content={[
        { body: t('recommend.tagDecay.scoring.valuesBody'), tone: 'info' },
      ]} />
    </span>} icon={<TagsOutlined />} tone="strategy" extra={<div className="tag-scoring-toolbar">
      <Tag color={changed ? 'orange' : 'blue'}>{changed ? t('recommend.tagDecay.unsaved') : t('recommend.tagDecay.savedConfig')}</Tag>
      <Button type="link" size="small" disabled={!canTrial || !trialValid} icon={<CalculatorOutlined />} onClick={() => setTrialOpen(true)}>{t('recommend.tagDecay.scoring.trialButton')}</Button>
    </div>}>
      {sides.map(side => <div key={side.key} className="tag-decay-side">
        <h4 className="tag-decay-side__title">{side.icon}<span>{side.title}</span>
          {/* 商家侧问号只保留第 3~5 点（逐件计分 / 复购沉淀 / 有效订单口径）；用户侧保持完整说明。 */}
          <HelpPopover title={side.title} ariaLabel={t('recommend.tagDecay.scoring.sideHelpAria', { name: side.title })} placement="bottom" width={420} maxHeight={440} content={side.key === 'merchant'
            ? side.steps.slice(1).map(([label, body]) => ({ label, body, tone: 'neutral' as const }))
            : [{ label: side.badge, body: side.sub, tone: 'info' as const }, ...side.steps.map(([label, body]) => ({ label, body, tone: 'neutral' as const }))]} />
        </h4>
        <div className="tag-decay-fields">
          {TAG_SCORING_FIELD_NAMES.filter(name => TAG_SCORING_FIELDS[name].side === side.key).map(name => {
            const field = { name, ...TAG_SCORING_FIELDS[name] }
            const label = t(scoringFieldKey(name), { defaultValue: TAG_SCORING_FIELDS[name].label })
            const error = scoringFieldError(name, values[name])
            const inputId = `tag-scoring-${name}`
            return <div key={field.name} className="tag-decay-param tag-scoring-param">
              <div className="tag-decay-param__input">
                <Form.Item label={label} htmlFor={inputId} layout="horizontal" validateStatus={error ? 'error' : undefined} help={error}>
                  <InputNumber<number> id={inputId} aria-label={label} aria-invalid={!!error}
                    value={values[field.name]} min={field.min} max={field.max} precision={0} step={1}
                    disabled={disabled} onChange={value => onChange(field.name, value)}
                    suffix={<span className="tag-decay-unit">{t(decayUnitKey(field.unit))}</span>} />
                </Form.Item>
              </div>
            </div>
          })}
          {renderLimit(side.key)}
          {side.key === 'user' && <div className="tag-decay-param tag-scoring-cap">
            <div className="tag-scoring-cap__row">
              <span className="tag-scoring-cap__label" id="tag-scoring-cap-label">{t('recommend.tagDecay.cap.title')}</span>
              <Switch size="small" checkedChildren="啟用" unCheckedChildren="停用" checked={values[ORDER_TAG_CAP_FIELD] !== null} disabled={disabled}
                aria-labelledby="tag-scoring-cap-label"
                onChange={checked => onChange(ORDER_TAG_CAP_FIELD, checked ? ORDER_TAG_CAP_DEFAULT : null)} />
              {values[ORDER_TAG_CAP_FIELD] !== null && <InputNumber<number> aria-label={t('recommend.tagDecay.cap.limitAria')} value={values[ORDER_TAG_CAP_FIELD]}
                min={ORDER_TAG_CAP_LIMITS.min} max={ORDER_TAG_CAP_LIMITS.max} precision={0} step={1}
                disabled={disabled} status={capError ? 'error' : undefined} onChange={value => onChange(ORDER_TAG_CAP_FIELD, value)}
                suffix={<span className="tag-decay-unit">{t('recommend.tagDecay.cap.unit')}</span>} />}
            </div>
            <p className="tag-scoring-cap__hint">{t('recommend.tagDecay.cap.hint')}</p>
            {capError && <p className="tag-scoring-cap__hint">{capError}</p>}
            <p className="tag-scoring-cap__note">{t('recommend.tagDecay.cap.note')}</p>
          </div>}
        </div>
      </div>)}
    </AlgorithmSection>
    <Modal open={trialOpen} onCancel={() => setTrialOpen(false)} title={t('recommend.tagDecay.scoring.trialTitle', { name: decayScopeLabel(scope) })} centered width={720}
      styles={{ body: { maxHeight: '70vh', overflowY: 'auto' } }}
      footer={<Button disabled={false} onClick={() => setTrialOpen(false)}>{t('recommend.tagDecay.trial.close')}</Button>}>
      <div className="tag-scoring-trial">
        <Tag color="blue">{t('recommend.tagDecay.scoring.trialSource')}</Tag>
        <Tag color={capLimit === null ? 'default' : 'orange'}>{capLimit === null ? t('recommend.tagDecay.cap.trialTagOff') : t('recommend.tagDecay.cap.trialTagOn', { limit: capLimit })}</Tag>
        <div className="tag-scoring-example">
          <h4>{t('recommend.tagDecay.scoring.orderTitle')}</h4>
          <p>{t('recommend.tagDecay.scoring.orderExample')}</p>
          <div className="tag-scoring-example__result"><span>{t('recommend.tagDecay.scoring.merchantFormula', { count: 4, points: values.merchantOrderItemPoints ?? '—' })}</span><strong>{scoringText(values.merchantOrderItemPoints, 4)} {t('recommend.scoreUnit')}</strong></div>
          <div className="tag-scoring-example__result"><span>{t('recommend.tagDecay.scoring.userFormula', { count: capped(TRIAL_ORDER_KINDS), points: values.userOrderProductPoints ?? '—' })}</span><strong>{scoringText(values.userOrderProductPoints, capped(TRIAL_ORDER_KINDS))} {t('recommend.scoreUnit')}</strong></div>
        </div>
        <div className="tag-scoring-example">
          <h4>{t('recommend.tagDecay.cap.trialTitle')}</h4>
          <p>{t('recommend.tagDecay.cap.trialBody', { kinds: TRIAL_BULK_KINDS })}</p>
          <div className="tag-scoring-example__result"><span>{t('recommend.tagDecay.cap.trialMerchant', { kinds: TRIAL_BULK_KINDS, points: values.merchantOrderItemPoints ?? '—' })}</span><strong>{scoringText(values.merchantOrderItemPoints, TRIAL_BULK_KINDS)} {t('recommend.scoreUnit')}</strong></div>
          <div className="tag-scoring-example__result"><span>{t('recommend.tagDecay.cap.trialUser', { kinds: capped(TRIAL_BULK_KINDS), points: values.userOrderProductPoints ?? '—', note: capLimit === null ? t('recommend.tagDecay.cap.trialNoCap') : t('recommend.tagDecay.cap.trialCapped', { limit: capLimit }) })}</span><strong>{scoringText(values.userOrderProductPoints, capped(TRIAL_BULK_KINDS))} {t('recommend.scoreUnit')}</strong></div>
        </div>
        <div className="tag-scoring-example">
          <h4>{t('recommend.tagDecay.scoring.favoriteTitle')}</h4>
          <p>{t('recommend.tagDecay.scoring.favoriteBody')}</p>
          <div className="tag-scoring-example__result"><span>{t('recommend.tagDecay.scoring.favoriteFormula', { points: values.userFavoriteMerchantTagPoints ?? '—' })}</span><strong>{scoringText(values.userFavoriteMerchantTagPoints)} {t('recommend.scoreUnit')}</strong></div>
        </div>
        <p className="tag-scoring-trial__note">{t('recommend.tagDecay.scoring.trialNote')}</p>
      </div>
    </Modal>
  </>
}

/** 引用面只读说明 + 跳转入口：标签计分口径由引用本算法的瀑布流业务频道决定，算法侧不配置、不选频道。
 *  channels 入参暂留占位（第二阶段随 businessTab → channels 链路一并清理），本轮不再用于渲染。 */
export function TagDecayReference(_props: { channels?: readonly DecayChannel[] }) {
  const { t } = useTranslation()
  return <div className="traffic-config__formula-row" role="note" aria-label={t('recommend.tagDecay.referenceAria')}>
    <span>{TAG_SCORING_REFERENCE_TITLE}</span>
    <span className="traffic-config__formula-hint">标签计分口径由引用本算法的瀑布流业务频道决定（美食外卖／超市百货／团购到店各自独立一套），本算法不配置。</span>
    <HelpPopover title="标签计分策略引用口径" ariaLabel={t('recommend.tagDecay.referenceHelpAria')} width={520} maxHeight={360} content={[
      { label: '口径来源', body: '同一算法可被不同频道的瀑布流引用，标签计分口径随引用频道而定，算法侧不再选择频道。', tone: 'info' },
      { label: '各频道独立', body: '美食外卖／超市百货／团购到店各自维护完整一套计分与衰变参数，不存在全局继承。', tone: 'neutral' },
      { label: t('recommend.tagDecay.reference.window', { defaultValue: '計分窗口' }), body: t('recommend.tagDecay.reference.windowBody', { defaultValue: '頻道開啟計分窗口後，有效分只算近 W 天已完成訂單加分之和（按單標籤上限截斷），線性衰減與無新增清理被旁路；留空＝現行口徑。歷史爆品出窗即歸零，新品憑近期真實銷售起量。' }), tone: 'info' },
      { label: '接入边界', body: '推荐执行端尚未接入标签计分；当前仅统一配置来源，原始订单计数不变。', tone: 'warn' },
    ]} />
    {/* HashRouter 深链：不依赖 Router 上下文，无 Router 的独立渲染（配置组件单测）不会崩。 */}
    <Button type="link" size="small" href="#/promotion-algorithm?settings=tag-decay">查看标签计分策略</Button>
  </div>
}
export function TagDecayEntry() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  return <Button icon={<SettingOutlined />} onClick={() => {
    const next = new URLSearchParams(params)
    next.set('settings', 'tag-decay')
    navigate(`/promotion-algorithm?${next}`)
  }}>{TAG_SCORING_TITLE}</Button>
}
export default function TagDecaySettings() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const { account, policy, loadState, error, refreshing, reload } = useTagDecayPolicy()
  if (!policy.updatedAt) return <div className="content-area similar-prototype algorithm-form-page">
    <PrototypeHeader title={TAG_SCORING_TITLE} onBack={() => { const next = new URLSearchParams(params); next.delete('settings'); navigate(`/promotion-algorithm?${next}`) }} />
    {loadState === 'error' ? <Alert type="error" showIcon message={error} action={<Button onClick={() => void reload()}>{t('recommend.tagDecay.reload')}</Button>} />
      : <div className="tag-decay-loading"><Spin /><span>{t('recommend.tagDecay.loading')}</span></div>}
  </div>
  return <SettingsForm key={account} account={account} policy={policy} available={loadState === 'ready'} error={error}
    refreshing={refreshing} onReload={reload} />
}

/** 保存与预览分开：草稿不改远端，服务端返回成功后才更新共享版本。 */
function SettingsForm({ account, policy, available, error, refreshing, onReload }: {
  account: string; policy: TagDecayPolicy; available: boolean; error: string; refreshing: boolean
  onReload: () => Promise<TagDecayPolicy | null>
}) {
  const { t } = useTranslation()
  const { hasPermission } = useAuth()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const [form] = Form.useForm<TagDecayValues>()
  // 去全局后默认落在第一个业务频道；支持商品策略引用深链 scope=3。
  const requestedScope = Number(params.get('scope'))
  const [scope, setScope] = useState<DecayScope>(isDecayScope(requestedScope) ? requestedScope : TAG_DECAY_CHANNELS[0].value)
  // 团购到店下门店/商品双对象二级 tab：商品策略独立契约独立编辑，不与门店/用户参数融在一屏。
  // 支持 object=product 深链（商品策略引用面「查看商品标签计分策略」直达商品 tab）。
  const [objectTab, setObjectTab] = useState<'store' | 'product'>(params.get('object') === 'product' ? 'product' : 'store')
  const [basePolicy, setBasePolicy] = useState(policy)
  const [values, setValues] = useState<TagDecayValues>(resolveTagDecayValues(policy, TAG_DECAY_CHANNELS[0].value))
  const [scoringValues, setScoringValues] = useState<ScoringDraft>({ ...resolveTagScoringValues(policy, TAG_DECAY_CHANNELS[0].value) })
  const [showDiff, setShowDiff] = useState(false)
  const [editing, setEditing] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const submitting = useRef(false)
  const active = useRef(true)
  const confirmDialog = useRef<ReturnType<typeof Modal.confirm> | null>(null)
  const canEdit = !!account && hasPermission('promotion-algorithm:edit')
  const disabled = !canEdit || !editing || confirming || !available
  const canEditRef = useRef(canEdit)
  canEditRef.current = canEdit
  const scopeLabel = decayScopeLabel(scope)
  // 门店视图：非团购频道恒为门店；团购频道仅在门店 tab。商品视图：仅团购商品 tab。
  const showStore = scope !== 3 || objectTab === 'store'
  const showProduct = scope === 3 && objectTab === 'product'
  const formatValue = (name: DecayField, value: number | null | undefined) => value === null || value === undefined
    ? name.endsWith('IdleClearDays') ? t('recommend.tagDecay.noCleanup')
      : name.endsWith('ScoreWindowDays') ? t('recommend.tagDecay.windowOff', { defaultValue: '未啟用' })
        : t('recommend.tagDecay.pendingValue')
    : `${value} ${t(decayUnitKey(TAG_DECAY_FIELDS[name].unit), { defaultValue: TAG_DECAY_FIELDS[name].unit })}`
  const formatScoringValue = (value: number | null) => value === null ? t('recommend.tagDecay.pendingValue') : `${value} ${t('recommend.scoreUnit')}`
  const scoringLabel = (name: ScoringDraftField) => name === ORDER_TAG_CAP_FIELD ? t('recommend.tagDecay.cap.title')
    : t(scoringFieldKey(name), { defaultValue: TAG_SCORING_FIELDS[name].label })
  // 上限用「不啟用 / N 次」呈现，避免把 null 当成 0 误读为一个很低的上限。
  const scoringDisplay = (name: ScoringDraftField, value: number | null) => name === ORDER_TAG_CAP_FIELD
    ? (value === null ? t('recommend.tagDecay.cap.off') : `${value} ${t('recommend.tagDecay.cap.unit')}`)
    : formatScoringValue(value)
  const savedDecay = resolveTagDecayValues(basePolicy, scope)
  const savedScoring = resolveTagScoringValues(basePolicy, scope)
  const allScoringFields = [...TAG_SCORING_FIELD_NAMES, ORDER_TAG_CAP_FIELD] as ScoringDraftField[]
  const changedFields = TAG_DECAY_FIELD_NAMES.filter(name => !Object.is(values[name], savedDecay[name]))
  const dirty = changedFields.length > 0
  const scoringChanges = allScoringFields.filter(name => !Object.is(scoringValues[name], savedScoring[name]))
    .map(name => ({ name, label: scoringLabel(name), from: scoringDisplay(name, savedScoring[name]), to: scoringDisplay(name, scoringValues[name]) }))
  const scoringDirty = scoringChanges.length > 0
  // 内容化冷启动画像为可选布尔键，不在数值字段表内，单独纳入变更检测。
  const contentProfileChanged = !Object.is(values.merchantContentProfileEnabled ?? false, savedDecay.merchantContentProfileEnabled ?? false)
  const hasChanges = dirty || scoringDirty || contentProfileChanged
  const changedCount = changedFields.length + scoringChanges.length + (contentProfileChanged ? 1 : 0)
  const stale = editing && policy.revision !== basePolicy.revision
  const saveBlocked = !available || refreshing || !!error || stale
  // 试算直接读当前业务草稿：各业务独立维护后，草稿即该业务的完整生效值。
  const trialValues = values
  const trialValid = TAG_DECAY_FIELD_NAMES.every(name => !decayFieldError(name, trialValues[name]))
  // 「恢复默认」只有在当前值与系统默认值不同的时候才有意义。
  const atDefaults = TAG_DECAY_FIELD_NAMES.every(name => Object.is(values[name], TAG_DECAY_SYSTEM_DEFAULTS[name]))
    && allScoringFields.every(name => Object.is(scoringValues[name], TAG_SCORING_SYSTEM_DEFAULTS[name]))

  // 账号切换或离开页面后销毁确认框，防止旧操作者的弹窗继续保存原型状态。
  useEffect(() => {
    active.current = true
    return () => { active.current = false; confirmDialog.current?.destroy() }
  }, [])

  // 查看态跟随原型快照；编辑期间保留基线与版本，避免外部更新覆盖尚未保存的草稿。
  useEffect(() => {
    if (editing) return
    const next = resolveTagDecayValues(policy, scope)
    setBasePolicy(policy)
    setValues(next)
    setScoringValues(resolveTagScoringValues(policy, scope))
    form.setFields(TAG_DECAY_FIELD_NAMES.map(name => ({ name, value: next[name], errors: [] })))
  }, [policy, scope, editing, form])

  const handleDiscard = (action: () => void) => {
    if (submitting.current) return
    if (!hasChanges) { action(); return }
    confirmDialog.current = Modal.confirm({ className: 'custom-confirm-modal', icon: <div className="confirm-icon-wrapper confirm-icon-wrapper--danger"><span className="confirm-icon-text">!</span></div>,
      title: t('recommend.tagDecay.discardTitle', { defaultValue: '放棄尚未保存的變更？' }),
      content: t('recommend.tagDecay.discardScopeBody', { name: scopeLabel, count: changedCount }),
      okText: t('recommend.tagDecay.discardOk', { defaultValue: '放棄變更' }), cancelText: t('recommend.tagDecay.keepEditing', { defaultValue: '繼續編輯' }),
      okButtonProps: { danger: true }, onOk: () => { if (active.current) action() } })
  }
  const handleScoringChange = (name: ScoringDraftField, value: number | null) => {
    if (disabled) return
    setScoringValues(current => ({ ...current, [name]: value }))
  }
  const handleBack = () => handleDiscard(() => {
    const next = new URLSearchParams(params); next.delete('settings'); navigate(`/promotion-algorithm?${next}`)
  })
  const handleScopeChange = (key: string) => {
    const next = Number(key)
    if (!isDecayScope(next) || next === scope) return
    handleDiscard(() => { setEditing(false); setScope(next); setObjectTab('store') })
  }
  // 恢复默认＝写回系统默认值（与后端 AdTagDecayPolicy.DEFAULTS / v3 上限默认对齐），不再有「恢复继承」。
  const handleRestoreDefaults = () => {
    if (disabled || atDefaults) return
    confirmDialog.current = Modal.confirm({ className: 'custom-confirm-modal', icon: <div className="confirm-icon-wrapper confirm-icon-wrapper--danger"><span className="confirm-icon-text">!</span></div>,
      title: t('recommend.tagDecay.restoreDefaultsTitle', { name: scopeLabel }),
      content: t('recommend.tagDecay.restoreDefaultsBody', { total: allScoringFields.length + TAG_DECAY_FIELD_NAMES.length }),
      okText: t('recommend.tagDecay.restoreDefaultsOk'), cancelText: t('recommend.tagDecay.saveConfirmCancel'), okButtonProps: { danger: true }, onOk: () => {
        if (!active.current || !canEditRef.current) return
        setValues({ ...TAG_DECAY_SYSTEM_DEFAULTS })
        setScoringValues({ ...TAG_SCORING_SYSTEM_DEFAULTS })
        form.setFields(TAG_DECAY_FIELD_NAMES.map(name => ({ name, value: TAG_DECAY_SYSTEM_DEFAULTS[name], errors: [] })))
      } })
  }
  const handleApplyLatest = () => {
    if (submitting.current || refreshing) return
    confirmDialog.current = Modal.confirm({ className: 'custom-confirm-modal', keyboard: false,
      icon: <div className="confirm-icon-wrapper confirm-icon-wrapper--danger"><span className="confirm-icon-text">!</span></div>,
      title: t('recommend.tagDecay.sync.applyTitle'), content: t('recommend.tagDecay.sync.applyBody'),
      okText: t('recommend.tagDecay.sync.applyLatest'), cancelText: t('recommend.tagDecay.keepEditing'), okButtonProps: { danger: true },
      onOk: async () => {
        if (!active.current || submitting.current) return
        submitting.current = true; setConfirming(true)
        confirmDialog.current?.update({ cancelButtonProps: { disabled: true } })
        try {
          const latest = await onReload()
          if (!active.current) return
          if (!latest) throw new Error(t('recommend.tagDecay.sync.failedNoDiscard'))
          // 只有成功取得有效快照才退出编辑，由查看态 effect 同步全部字段。
          setShowDiff(false); setEditing(false)
        } catch (failure) {
          if (active.current) message.error(failure instanceof Error ? failure.message : t('recommend.tagDecay.sync.failedNoDiscard'))
          throw failure
        } finally {
          submitting.current = false
          if (active.current) { setConfirming(false); confirmDialog.current?.update({ cancelButtonProps: { disabled: false } }) }
        }
      } })
  }
  const handleSave = async () => {
    if (disabled || !hasChanges || saveBlocked || submitting.current) return
    submitting.current = true
    setConfirming(true)
    const release = () => { submitting.current = false; if (active.current) setConfirming(false) }
    try { await form.validateFields() } catch {
      if (active.current) message.warning(form.getFieldsError().find(field => field.errors.length)?.errors[0] ?? t('recommend.tagDecay.invalidFields'))
      release(); return
    }
    if (!active.current) { release(); return }
    const scoringError = TAG_SCORING_FIELD_NAMES.map(name => scoringFieldError(name, scoringValues[name])).find(Boolean) ?? orderTagCapError(scoringValues[ORDER_TAG_CAP_FIELD])
    if (scoringError) { message.warning(scoringError); release(); return }
    // 每个业务各存一套完整参数：三项加分必填，上限允许 null（不启用）。
    const scoringPayload: Partial<TagScoringValues> = { userOrderTagCapLimit: scoringValues[ORDER_TAG_CAP_FIELD] }
    for (const name of TAG_SCORING_FIELD_NAMES) {
      const points = scoringValues[name]
      if (points === null) { message.warning(t('recommend.tagDecay.invalidFields')); release(); return }
      scoringPayload[name] = points
    }
    if (!validScoringValues(scoringPayload)) { message.warning(t('recommend.tagDecay.invalidFields')); release(); return }
    const payload: TagDecayValues = { ...values }
    // 写入规则：窗口 null＝键缺席，存储文档形状回到改造前，保证代码回退安全。
    if (payload.merchantScoreWindowDays == null) delete payload.merchantScoreWindowDays
    if (payload.userScoreWindowDays == null) delete payload.userScoreWindowDays
    // 内容画像开关：非 true（null/false）一律省略键，存储形状可回退。
    if (payload.merchantContentProfileEnabled !== true) delete payload.merchantContentProfileEnabled
    confirmDialog.current = Modal.confirm({ className: 'custom-confirm-modal', icon: <div className="confirm-icon-wrapper"><span className="confirm-icon-text">!</span></div>,
      title: t('recommend.tagDecay.saveConfirmTitle', { name: scopeLabel }),
      content: <div className="confirm-info-card">
        <div className="confirm-info-row"><span>{t('recommend.tagDecay.scopeTitle')}</span><b>{scopeLabel}</b></div>
        <div className="confirm-info-row"><span>{t('recommend.tagDecay.changedItems')}</span><b>{t('recommend.tagDecay.changedCount', { count: changedCount })}</b></div>
        <div className="tag-decay-confirm__changes">{changedFields.map(name => <div className="tag-decay-change" key={name}>
          <span>{t(decayFieldKey(name), { defaultValue: TAG_DECAY_FIELDS[name].label })}</span>
          <span>{formatValue(name, savedDecay[name])} → <b>{formatValue(name, values[name])}</b></span>
        </div>)}{scoringChanges.map(row => <div className="tag-decay-change" key={row.name}>
          <span>{row.label}</span><span>{row.from} → <b>{row.to}</b></span>
        </div>)}</div>
        <div className="confirm-info-row"><span>{t('recommend.tagDecay.impactLabel')}</span><b>{t('recommend.tagDecay.impactOnlySelf', { name: scopeLabel })}</b></div>
        <p>{t('recommend.tagDecay.saveConfirmBody')}</p>
      </div>,
      okText: t('recommend.tagDecay.saveConfirmOk'), cancelText: t('recommend.tagDecay.saveConfirmCancel'), onCancel: release, onOk: async () => {
        if (!active.current) { release(); return }
        try {
          if (!canEditRef.current) throw new Error(t('recommend.tagDecay.noPermission'))
          await saveTagDecayScope(account, scope, payload, basePolicy.revision, scoringPayload)
          if (!active.current) return
          setEditing(false)
          message.success(t('recommend.tagDecay.saved', { name: scopeLabel }))
        } catch (error) {
          if (active.current) {
            message.error(error instanceof Error ? error.message : t('recommend.tagDecay.saveFailed'))
            void onReload()
          }
        } finally { release() }
      } })
  }
  const differenceRows = [
    ...TAG_DECAY_FIELD_NAMES.map(name => ({ key: name as string, label: t(decayFieldKey(name)),
      base: formatValue(name, savedDecay[name]), remote: formatValue(name, resolveTagDecayValues(policy, scope)[name]), draft: formatValue(name, values[name]) })),
    ...allScoringFields.map(name => ({ key: name, label: scoringLabel(name),
      base: scoringDisplay(name, savedScoring[name]), remote: scoringDisplay(name, resolveTagScoringValues(policy, scope)[name]), draft: scoringDisplay(name, scoringValues[name]) })),
  ].filter(row => row.base !== row.remote || row.base !== row.draft)
  // 字段只移动展示位置；六项衰变和两项上限仍共用原 Form、校验与保存载荷。
  const renderPolicyField = (name: DecayField) => {
    const { label, unit, min, max } = TAG_DECAY_FIELDS[name]
    const labelText = t(decayFieldKey(name), { defaultValue: label })
    // 单标签上限与计分窗口补护栏/口径说明（长文本走 HelpPopover，不用 Tooltip）。
    const help = name.endsWith('SaturationCap')
      ? <HelpPopover title={t('recommend.tagDecay.cap.helpTitle', { defaultValue: '單標籤有效分上限口徑' })} ariaLabel={t('recommend.tagDecay.cap.helpAria', { defaultValue: '單標籤有效分上限說明' })} width={480} maxHeight={320} content={[
        { label: t('recommend.tagDecay.cap.helpPerTag', { defaultValue: '單標籤護欄' }), body: t('recommend.tagDecay.cap.helpPerTagBody', { defaultValue: '每個標籤各自截斷（有效分＝min(計分, 上限)），不是全店共享額度池；歷史爆品不會佔滿其他標籤的加分空間。' }), tone: 'info' },
        { label: t('recommend.tagDecay.cap.helpGuard', { defaultValue: '護欄職責' }), body: t('recommend.tagDecay.cap.helpGuardBody', { defaultValue: '防刷分天花板、防數值失控；投流預算由流量包（剩餘次數）硬約束，與本上限無關，取消上限並不能控制預算。' }), tone: 'warn' },
      ]} />
      : name.endsWith('ScoreWindowDays')
        ? <HelpPopover title={t('recommend.tagDecay.window.helpTitle', { defaultValue: '計分窗口口徑' })} ariaLabel={t('recommend.tagDecay.window.helpAria', { defaultValue: '計分窗口說明' })} width={480} maxHeight={320} content={[
          { label: t('recommend.tagDecay.window.helpRule', { defaultValue: '窗口口径' }), body: t('recommend.tagDecay.window.helpRuleBody', { defaultValue: '開啟後有效分＝近 W 天已完成且未退款訂單加分之和，按單標籤上限截斷；滾動窗口（非整點重置）。線性衰減與無新增清理被旁路，窗口即遺忘機制。' }), tone: 'info' },
          { label: t('recommend.tagDecay.window.helpOff', { defaultValue: '留空＝不啟用' }), body: t('recommend.tagDecay.window.helpOffBody', { defaultValue: '留空或關閉＝現行線性衰減＋闲置清理口径，行為不變；可隨時切換回退。建議商家 30 天、用戶 60 天起步（僅建議，不寫死默認）。' }), tone: 'neutral' },
        ]} />
        : null
    return <div key={name} className="tag-decay-param">
      <div className="tag-decay-param__input">
        <Form.Item name={name} label={help ? <span className="tag-decay-field-label">{labelText}{help}</span> : labelText} layout="horizontal" rules={[{ validator: (_, value: unknown) => {
          const error = decayFieldError(name, value); return error ? Promise.reject(new Error(error)) : Promise.resolve()
        } }]}><InputNumber disabled={disabled} min={min} max={max} precision={0}
          placeholder={name.endsWith('IdleClearDays') ? t('recommend.tagDecay.noCleanup') : name.endsWith('ScoreWindowDays') ? t('recommend.tagDecay.windowPlaceholder', { defaultValue: '留空＝不啟用' }) : undefined}
          suffix={<span className="tag-decay-unit">{t(decayUnitKey(unit), { defaultValue: unit })}</span>} /></Form.Item>
      </div>
    </div>
  }

  return <div className="content-area similar-prototype algorithm-form-page tag-decay-settings">
    <PrototypeHeader title={TAG_SCORING_TITLE} onBack={handleBack}>
      <Tag color="orange">{t('recommend.tagDecay.ui.boundaryTag')}</Tag>
      {!editing && canEdit && showStore && <Button type="primary" disabled={!available} icon={<EditOutlined />} onClick={() => setEditing(true)}>{t('recommend.tagDecay.editScope', { name: scopeLabel })}</Button>}
    </PrototypeHeader>
    {(!available || error) && <Alert className="similar-prototype__notice" type={error ? 'error' : 'info'} showIcon
      message={error ? t('recommend.tagDecay.sync.refreshFailed') : t('recommend.tagDecay.loading')}
      action={error && <Button loading={refreshing} disabled={confirming} onClick={() => void onReload()}>{t('recommend.tagDecay.sync.retry')}</Button>} />}
    <AlgorithmSection title={<span className="tag-decay-title-with-help">{t('recommend.tagDecay.scopeTitle')}
      <HelpPopover title={t('recommend.tagDecay.ui.scopeHelpTitle')} ariaLabel={t('recommend.tagDecay.ui.scopeHelpAria')} placement="bottom" width={420} content={[
        { label: scopeLabel, body: t('recommend.tagDecay.scopeIndependent'), tone: 'info' },
      ]} />
    </span>} tone="info">
      {/* 业务名称与 Tab 重复，已删除；参数项数与「恢复默认」上移到 Tab 行右侧。 */}
      <Tabs className="tag-decay-scopes" activeKey={String(scope)} onChange={handleScopeChange}
        tabBarExtraContent={showStore ? <div className="tag-decay-scope-summary__actions">
          <span className="tag-decay-scope-summary__label">{t('recommend.tagDecay.ui.independentBadge')}</span>
          <Tag color="blue">{t('recommend.tagDecay.paramCount', { total: allScoringFields.length + TAG_DECAY_FIELD_NAMES.length })}</Tag>
          {editing && canEdit && <Button disabled={disabled || atDefaults} onClick={handleRestoreDefaults}>{t('recommend.tagDecay.restoreDefaultsOk')}</Button>}
        </div> : null}
        items={TAG_DECAY_CHANNELS.map(channel => ({ key: String(channel.value), disabled: confirming, label: decayScopeLabel(channel.value) }))} />
    </AlgorithmSection>
    {scope === 3 && <Tabs className="tag-decay-object-tabs" activeKey={objectTab} onChange={key => setObjectTab(key as 'store' | 'product')}
      items={[
        { key: 'store', label: t('recommend.tagDecay.objectStore', { defaultValue: '門店標籤計分' }) },
        { key: 'product', label: t('recommend.tagDecay.objectProduct', { defaultValue: '商品標籤計分' }) },
      ]} />}
    {stale && showStore && <Alert className="similar-prototype__notice" type="warning" showIcon
      message={t('recommend.tagDecay.sync.changed', { revision: policy.revision, baseRevision: basePolicy.revision })}
      action={<div className="tag-decay-module-actions">
        <Button disabled={confirming} onClick={() => setShowDiff(true)}>{t('recommend.tagDecay.sync.diff')}</Button>
        <Button disabled={confirming || refreshing} onClick={handleApplyLatest}>{t('recommend.tagDecay.sync.applyLatest')}</Button>
      </div>} />}
    {/* 门店视图：Form 保持挂载（hidden 而非卸载），切到商品 tab 再切回不丢草稿；页面级编辑/保存仅门店视图。 */}
    <div hidden={!showStore}>
    <Form form={form} layout="vertical" disabled={disabled} initialValues={resolveTagDecayValues(policy, scope)} onValuesChange={(_, next: TagDecayValues) => setValues(next)}>
      <TagScoringRules key={scope} scope={scope} values={scoringValues} disabled={disabled} changed={scoringDirty} canTrial={available && !confirming}
        renderLimit={side => renderPolicyField(side === 'merchant' ? 'merchantSaturationCap' : 'userSaturationCap')}
        onChange={handleScoringChange} />
      <AlgorithmSection title={<span className="tag-decay-title-with-help">{t('recommend.tagDecay.paramsTitle', { name: scopeLabel })}
        <HelpPopover title={t('recommend.tagDecay.helpTitle')} ariaLabel={t('recommend.tagDecay.helpAria')} placement="bottom" width={420} maxHeight={440} content={[
          { label: t('recommend.tagDecay.linearTitle'), body: t('recommend.tagDecay.baselineHelp'), tone: 'info' },
          { label: t('recommend.tagDecay.idleTitle'), body: t('recommend.tagDecay.cleanupHelp'), tone: 'warn' },
          { label: t('recommend.tagDecay.window.helpTitle', { defaultValue: '計分窗口口徑' }), body: t('recommend.tagDecay.window.paramsHelp', { defaultValue: '計分窗口開啟後，有效分只算近 W 天已完成訂單加分之和（按單標籤上限截斷），線性衰減與無新增清理被旁路；留空＝不啟用＝現行口径。歷史爆品出窗即歸零，新品憑近期真實銷售起量。' }), tone: 'info' },
        ]} />
      </span>} extra={<div className="tag-decay-module-actions">
        <Tag color={dirty ? 'orange' : 'blue'}>{dirty ? t('recommend.tagDecay.unsaved') : t('recommend.tagDecay.savedConfig')}</Tag>
        {/* 试算移入只读 Form 后，连弹层底部的重置/关闭按钮也需解除继承禁用。 */}
        {trialValid && available && !confirming
          ? <ConfigProvider componentDisabled={false}><DecayTrial key={scope} values={trialValues} scopeLabel={scopeLabel} showQualification={false} presentation="workbench" /></ConfigProvider>
          : <Button type="link" size="small" icon={<CalculatorOutlined />} disabled>{t('recommend.tagDecay.trial.aria')}</Button>}
      </div>}>
        {(['merchant', 'user'] as const).map(side => <div className="tag-decay-side" key={side}>
          <h4 className="tag-decay-side__title">{side === 'merchant' ? <ShopOutlined /> : <UserOutlined />}{side === 'merchant' ? t('recommend.tagDecay.rules.merchantTitle') : t('recommend.tagDecay.rules.userTitle')}</h4>
          <div className="tag-decay-fields">
            {TAG_DECAY_FIELD_NAMES.filter(name => name.startsWith(side) && !name.endsWith('SaturationCap')).map(renderPolicyField)}
          </div>
        </div>)}
        {/* 商家内容化冷启动画像（可选）：无成交有效标签时用商品目录标准标签 TF×IDF 推导潜在供给；内容/行为分离，不污染成交供给热度。 */}
        <div className="tag-decay-side">
          <h4 className="tag-decay-side__title"><ShopOutlined />{t('recommend.tagDecay.contentProfile.title', { defaultValue: '商家內容化冷啟動畫像' })}
            <HelpPopover title={t('recommend.tagDecay.contentProfile.helpTitle', { defaultValue: '內容化冷啟動畫像口徑' })} ariaLabel={t('recommend.tagDecay.contentProfile.helpAria', { defaultValue: '內容化冷啟動畫像說明' })} width={480} maxHeight={320} content={[
              { label: t('recommend.tagDecay.contentProfile.helpRule', { defaultValue: '推導口徑' }), body: t('recommend.tagDecay.contentProfile.helpRuleBody', { defaultValue: '從商家商品目錄的標準標籤統計各標籤出現商品數，TF（標籤商品數÷商品總數）×IDF（熱度懲罰）歸一，突出有辨識度的標籤，避免通用熱標籤霸榜。' }), tone: 'info' },
              { label: t('recommend.tagDecay.contentProfile.helpSeparation', { defaultValue: '內容/行為分離' }), body: t('recommend.tagDecay.contentProfile.helpSeparationBody', { defaultValue: '僅商家無成交有效標籤時用內容畫像參與匹配（潛在供給）；不污染成交供給熱度/tagHeat。成交積累後過渡到行為畫像。關閉＝不啟用＝現行。' }), tone: 'warn' },
            ]} />
          </h4>
          <div className="tag-decay-fields">
            <div className="tag-decay-param">
              <div className="tag-decay-param__input">
                <Form.Item name="merchantContentProfileEnabled" valuePropName="checked" label={t('recommend.tagDecay.contentProfile.enable', { defaultValue: '啟用內容化畫像' })} layout="horizontal">
                  <Switch disabled={disabled} checkedChildren={t('recommend.tagDecay.contentProfile.on', { defaultValue: '啟用' })} unCheckedChildren={t('recommend.tagDecay.contentProfile.off', { defaultValue: '關閉' })} />
                </Form.Item>
              </div>
            </div>
          </div>
          <p className="traffic-config__hint">{t('recommend.tagDecay.contentProfile.hint', { defaultValue: '預設關閉。開啟後僅對無成交有效標籤的商家生效，用商品目錄標籤推導潛在供給畫像；真實推導在執行端，本頁只定契約。' })}</p>
        </div>
      </AlgorithmSection>
    </Form>
    {hasChanges && <div className="tag-decay-draft-status" role="status">
      <Tag color="orange">{t('recommend.tagDecay.ui.changedConfigCount', { count: changedCount })}</Tag>
      <HelpPopover title={t('recommend.tagDecay.ui.impactHelpTitle')} ariaLabel={t('recommend.tagDecay.ui.impactHelpAria')} content={[
        { label: scopeLabel, body: [...changedFields.map(name => t(decayFieldKey(name), { defaultValue: TAG_DECAY_FIELDS[name].label })), ...scoringChanges.map(row => row.label)].join('、'), tone: 'info' },
        { label: t('recommend.tagDecay.impactLabel'), body: t('recommend.tagDecay.impactOnlySelf', { name: scopeLabel }), tone: 'neutral' },
      ]} />
    </div>}
    <div className="similar-prototype__footer">
      <span>{t('recommend.tagDecay.lastUpdatedBy')}：{policy.updatedBy}</span>
      <span>{t('recommend.tagDecay.lastUpdatedAt')}：{new Date(policy.updatedAt).toLocaleString()}</span>
    </div>
    {editing && canEdit && <div className="form-footer">
      <Button disabled={confirming} onClick={() => handleDiscard(() => setEditing(false))}>{t('recommend.tagDecay.cancel', { defaultValue: '取消' })}</Button>
      <Button type="primary" icon={<SaveOutlined />} disabled={!hasChanges || saveBlocked} loading={confirming} onClick={handleSave}>{t('recommend.tagDecay.ui.saveButton')}</Button>
    </div>}
    </div>
    {showProduct && <ProductTagPolicyPanel />}
    <Modal open={showDiff} onCancel={() => setShowDiff(false)} title={t('recommend.tagDecay.sync.diffTitle', { name: scopeLabel })} centered width={920}
      styles={{ body: { maxHeight: '70vh', overflowY: 'auto' } }}
      footer={<div className="tag-decay-module-actions"><Button onClick={() => setShowDiff(false)}>{t('recommend.tagDecay.keepEditing')}</Button>
        <Button danger disabled={confirming || refreshing} onClick={handleApplyLatest}>{t('recommend.tagDecay.sync.applyLatest')}</Button></div>}>
      <div className="tag-decay-diff-versions"><Tag>{t('recommend.tagDecay.sync.base')} V{basePolicy.revision}</Tag><Tag color="orange">{t('recommend.tagDecay.sync.remote')} V{policy.revision}</Tag></div>
      {differenceRows.length ? <div className="tag-decay-diff"><table>
        <thead><tr><th scope="col">{t('recommend.tagDecay.sync.field')}</th><th scope="col">{t('recommend.tagDecay.sync.base')}</th><th scope="col">{t('recommend.tagDecay.sync.remote')}</th><th scope="col">{t('recommend.tagDecay.sync.draft')}</th></tr></thead>
        <tbody>{differenceRows.map(row => <tr key={row.key}><th scope="row">{row.label}</th>{(['base', 'remote', 'draft'] as const).map(column => <td key={column}>
          {row[column]}
        </td>)}</tr>)}</tbody>
      </table></div> : <Alert type="info" showIcon message={t('recommend.tagDecay.sync.noDifferences')} />}
    </Modal>
  </div>
}
