/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分，属专有代码。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Alert, Button, Checkbox, ConfigProvider, Form, InputNumber, Modal, Select, Spin, Tabs, Tag, message } from 'antd'
import { SettingOutlined, SaveOutlined, TagsOutlined, ShopOutlined, UserOutlined, EditOutlined, ReloadOutlined, CalculatorOutlined } from '@ant-design/icons'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Trans, useTranslation } from 'react-i18next'
import { useAuth } from '@/contexts/AuthContext'
import HelpPopover from '@/components/HelpPopover'
import AlgorithmSection from '../AlgorithmForm/AlgorithmSection'
import { PrototypeHeader } from '../SimilarRecommendationConfig/PrototypeParts'
import { DecayTrial } from '../TrafficAlgorithmConfig/trialCalc'
import {
  TAG_DECAY_CHANNELS, TAG_DECAY_FIELDS, TAG_DECAY_FIELD_NAMES, decayFieldError, decayFieldKey, decayUnitKey,
  decayScopeLabel, isDecayScope, resolveTagDecayValues, resolveTagScoringValues, saveTagDecayScope, useTagDecayPolicy,
  TAG_SCORING_FIELDS, TAG_SCORING_FIELD_NAMES, scoringFieldError, scoringFieldKey,
  type DecayField, type DecayScope, type TagDecayOverrides, type TagDecayPolicy, type TagDecayValues,
  type ScoringField, type TagScoringValues, type TagScoringOverrides,
} from './store'
import './index.css'

// 第一阶段统一入口和页面展示名；待界面确认后同步 i18n，保留现有路由与权限标识。
const TAG_SCORING_TITLE = '標籤計分策略'

/** 表单允许暂时清空输入，提交时按共享元数据重验；服务端仍独立重验。 */
type ScoringDraft = Record<ScoringField, number | null>
const scoringText = (value: number | null, count = 1) => value !== null && Number.isInteger(value) && value >= 1 && value <= 100 ? `+${value * count}` : '—'

/** 仅配置既有三项加分，固定计数口径不提供开关。 */
function TagScoringRules({ scope, values, globalValues, overridden, disabled, changed, canTrial, renderLimit, onChange, onOverride, onReset }: {
  scope: DecayScope; values: ScoringDraft; globalValues: Readonly<TagScoringValues>; overridden: ScoringField[]; disabled: boolean; changed: boolean; canTrial: boolean
  renderLimit: (side: 'merchant' | 'user') => ReactNode
  onChange: (name: ScoringField, value: number | null) => void
  onOverride: (name: ScoringField, checked: boolean) => void
  onReset: () => void
}) {
  const { t } = useTranslation()
  const [trialOpen, setTrialOpen] = useState(false)
  const trialValid = TAG_SCORING_FIELD_NAMES.every(name => !scoringFieldError(name, values[name]))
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
        { label: t('recommend.tagDecay.scoring.valuesTitle'), body: t('recommend.tagDecay.scoring.valuesBody'), tone: 'info' },
        { label: t('recommend.tagDecay.scoring.limitsTitle'), body: t('recommend.tagDecay.scoring.limitsBody'), tone: 'neutral' },
        { label: t('recommend.tagDecay.scoring.boundaryTitle'), body: t('recommend.tagDecay.scoring.boundaryBody'), tone: 'warn' },
        { label: t('recommend.tagDecay.scoring.commonTitle'), body: t('recommend.tagDecay.scoring.commonBody'), tone: 'neutral' },
      ]} />
    </span>} icon={<TagsOutlined />} tone="strategy" extra={<div className="tag-scoring-toolbar">
      <Tag color={changed ? 'orange' : 'blue'}>{changed ? t('recommend.tagDecay.unsaved') : t('recommend.tagDecay.savedConfig')}</Tag>
      {!disabled && <Button size="small" disabled={!changed && (scope === 'global' || !overridden.length)} onClick={onReset}>{scope === 'global' ? t('recommend.tagDecay.scoring.restoreGlobal') : t('recommend.tagDecay.scoring.restoreChannel')}</Button>}
      <Button type="link" size="small" disabled={!canTrial || !trialValid} icon={<CalculatorOutlined />} onClick={() => setTrialOpen(true)}>{t('recommend.tagDecay.scoring.trialButton')}</Button>
    </div>}>
      {sides.map(side => <div key={side.key} className="tag-decay-side">
        <h4 className="tag-decay-side__title">{side.icon}<span>{side.title}</span>
          <HelpPopover title={side.title} ariaLabel={t('recommend.tagDecay.scoring.sideHelpAria', { name: side.title })} placement="bottom" width={420} maxHeight={440} content={[
            { label: side.badge, body: side.sub, tone: 'info' },
            ...side.steps.map(([label, body]) => ({ label, body, tone: 'neutral' as const })),
          ]} />
        </h4>
        <div className="tag-decay-fields">
          {TAG_SCORING_FIELD_NAMES.filter(name => TAG_SCORING_FIELDS[name].side === side.key).map(name => {
            const field = { name, ...TAG_SCORING_FIELDS[name] }
            const label = t(scoringFieldKey(name))
            const own = overridden.includes(name)
            const error = scoringFieldError(name, values[name])
            const inputId = `tag-scoring-${name}`
            return <div key={field.name} className={`tag-decay-param tag-scoring-param${scope !== 'global' && own ? ' tag-decay-param--override' : ''}`}>
              <div className="tag-decay-param__input">
                <Form.Item label={label} htmlFor={inputId} layout="horizontal" validateStatus={error ? 'error' : undefined} help={error}>
                  <InputNumber<number> id={inputId} aria-label={label} aria-invalid={!!error}
                    value={values[field.name]} min={field.min} max={field.max} precision={0} step={1}
                    disabled={disabled || (scope !== 'global' && !own)} onChange={value => onChange(field.name, value)}
                    suffix={<span className="tag-decay-unit">{t(decayUnitKey(field.unit))}</span>} />
                </Form.Item>
                {scope !== 'global' && <Checkbox disabled={disabled} checked={own} aria-label={t('recommend.tagDecay.overrideAria', { label })}
                  onChange={event => onOverride(field.name, event.target.checked)}>{t('recommend.tagDecay.override')}</Checkbox>}
              </div>
              <div className="tag-decay-param__source">
                <span>{scope === 'global' ? t('recommend.tagDecay.sourceGlobal') : own ? t('recommend.tagDecay.sourceChannel', { name: decayScopeLabel(scope) }) : t('recommend.tagDecay.sourceInherited')}</span>
                {scope !== 'global' && <span>{t('recommend.tagDecay.defaultValue', { value: `${globalValues[name]} ${t(decayUnitKey(field.unit))}` })}</span>}
              </div>
            </div>
          })}
          {renderLimit(side.key)}
        </div>
      </div>)}
    </AlgorithmSection>
    <Modal open={trialOpen} onCancel={() => setTrialOpen(false)} title={t('recommend.tagDecay.scoring.trialTitle', { name: decayScopeLabel(scope) })} centered width={720}
      styles={{ body: { maxHeight: '70vh', overflowY: 'auto' } }}
      footer={<Button disabled={false} onClick={() => setTrialOpen(false)}>{t('recommend.tagDecay.trial.close')}</Button>}>
      <div className="tag-scoring-trial">
        <Tag color="blue">{t('recommend.tagDecay.scoring.trialSource')}</Tag>
        <div className="tag-scoring-example">
          <h4>{t('recommend.tagDecay.scoring.orderTitle')}</h4>
          <p>{t('recommend.tagDecay.scoring.orderExample')}</p>
          <div className="tag-scoring-example__result"><span>{t('recommend.tagDecay.scoring.merchantFormula', { count: 4, points: values.merchantOrderItemPoints ?? '—' })}</span><strong>{scoringText(values.merchantOrderItemPoints, 4)} {t('recommend.scoreUnit')}</strong></div>
          <div className="tag-scoring-example__result"><span>{t('recommend.tagDecay.scoring.userFormula', { count: 2, points: values.userOrderProductPoints ?? '—' })}</span><strong>{scoringText(values.userOrderProductPoints, 2)} {t('recommend.scoreUnit')}</strong></div>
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

/** 算法只展示同一引用，不再提供私有衰减编辑器。 */
export function TagDecayReference() {
  const { t } = useTranslation()
  const { policy, loadState, error, reload } = useTagDecayPolicy()
  const [scope, setScope] = useState<DecayScope>('global')
  if (loadState !== 'ready') return <div className="traffic-config__formula-row" role="status">
    <span>{loadState === 'error' ? error : t('recommend.tagDecay.loading')}</span>
    {loadState === 'error' && <Button type="link" disabled={false} onClick={() => void reload()}>{t('recommend.tagDecay.reload')}</Button>}
  </div>
  const v = resolveTagDecayValues(policy, scope)
  // 闲置清理可关：拆成两个 key 而不是 i18next select，避免嵌套花括号在简中生成与工作台链路上出错。
  // key 一律写字面量：动态拼接的 key 不在 check:i18n 的引用解析射程内，会变成无人看守的缺口。
  const sideBody = (side: 'merchant' | 'user') => {
    const days = side === 'merchant' ? v.merchantDecayDays : v.userDecayDays
    const points = side === 'merchant' ? v.merchantDecayPoints : v.userDecayPoints
    const clearDays = side === 'merchant' ? v.merchantTagIdleClearDays : v.userTagIdleClearDays
    if (clearDays === null) {
      return side === 'merchant'
        ? t('recommend.tagDecay.refMerchantOff', { days, points, defaultValue: `每 ${days} 天減 ${points} 分；不按閒置天數清理。` })
        : t('recommend.tagDecay.refUserOff', { days, points, defaultValue: `每 ${days} 天減 ${points} 分；不按閒置天數清理。` })
    }
    return side === 'merchant'
      ? t('recommend.tagDecay.refMerchant', { days, points, clearDays, defaultValue: `每 ${days} 天減 ${points} 分；${clearDays} 天無新增清理。` })
      : t('recommend.tagDecay.refUser', { days, points, clearDays, defaultValue: `每 ${days} 天減 ${points} 分；${clearDays} 天無新增清理。` })
  }
  return <div className="traffic-config__formula-row" role="note" aria-label={t('recommend.tagDecay.referenceAria', { defaultValue: '全局標籤衰變規則引用' })}>
    {/* 只切换策略说明，不改变当前算法配置、绑定频道或已有试算的输入。 */}
    <span>{t('recommend.tagDecay.referenceLabel', { revision: policy.revision })}</span>
    <Select<DecayScope> className="tag-decay-reference__scope" aria-label={t('recommend.tagDecay.previewScopeAria')} disabled={false} value={scope}
      options={[{ value: 'global', label: decayScopeLabel('global') }, ...TAG_DECAY_CHANNELS.map(channel => ({ value: channel.value, label: decayScopeLabel(channel.value) }))]} onChange={setScope} />
    <HelpPopover title={t('recommend.tagDecay.referenceScopeTitle', { name: decayScopeLabel(scope) })} ariaLabel={t('recommend.tagDecay.referenceHelpAria')} content={[
      { label: t('recommend.tagDecay.refSingleSourceTitle'), body: t('recommend.tagDecay.refSingleSource'), tone: 'info' },
      { label: t('recommend.tagDecay.sideMerchant', { defaultValue: '商家' }), body: sideBody('merchant'), tone: 'neutral' },
      { label: t('recommend.tagDecay.sideUser', { defaultValue: '用戶' }), body: sideBody('user'), tone: 'neutral' },
      { label: t('recommend.tagDecay.refBoundaryTitle', { defaultValue: '接入邊界' }), body: t('recommend.tagDecay.refBoundary', { defaultValue: '本輪只統一前端配置來源，尚未發布到真實標籤計算服務。既有後端參數待第二階段遷移，原始訂單計數不變。' }), tone: 'warn' },
    ]} />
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
  const { account, policy, loadState, error, refreshing, lastCheckedAt, reload } = useTagDecayPolicy()
  if (!policy.updatedAt) return <div className="content-area similar-prototype algorithm-form-page">
    <PrototypeHeader title={TAG_SCORING_TITLE} onBack={() => { const next = new URLSearchParams(params); next.delete('settings'); navigate(`/promotion-algorithm?${next}`) }} />
    {loadState === 'error' ? <Alert type="error" showIcon message={error} action={<Button onClick={() => void reload()}>{t('recommend.tagDecay.reload')}</Button>} />
      : <div className="tag-decay-loading"><Spin /><span>{t('recommend.tagDecay.loading')}</span></div>}
  </div>
  return <SettingsForm key={account} account={account} policy={policy} available={loadState === 'ready'} error={error}
    refreshing={refreshing} lastCheckedAt={lastCheckedAt} onReload={reload} />
}

/** 保存与预览分开：草稿不改远端，服务端返回成功后才更新共享版本。 */
function SettingsForm({ account, policy, available, error, refreshing, lastCheckedAt, onReload }: {
  account: string; policy: TagDecayPolicy; available: boolean; error: string; refreshing: boolean; lastCheckedAt: number | null
  onReload: () => Promise<TagDecayPolicy | null>
}) {
  const { t } = useTranslation()
  const { hasPermission } = useAuth()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const [form] = Form.useForm<TagDecayValues>()
  const [scope, setScope] = useState<DecayScope>('global')
  const [basePolicy, setBasePolicy] = useState(policy)
  const [values, setValues] = useState<TagDecayValues>({ ...policy.values })
  const [overridden, setOverridden] = useState<DecayField[]>([])
  const [scoringValues, setScoringValues] = useState<ScoringDraft>({ ...policy.scoringValues })
  const [scoringOverridden, setScoringOverridden] = useState<ScoringField[]>([])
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
  const originalOverrides: Readonly<TagDecayOverrides> = scope === 'global' ? {} : basePolicy.channelOverrides[scope] ?? {}
  const originalScoringOverrides: Readonly<TagScoringOverrides> = scope === 'global' ? {} : basePolicy.channelScoringOverrides[scope] ?? {}
  const changedFields = TAG_DECAY_FIELD_NAMES.filter(name => scope === 'global'
    ? !Object.is(values[name], basePolicy.values[name])
    : Object.hasOwn(originalOverrides, name) !== overridden.includes(name)
      || (overridden.includes(name) && !Object.is(values[name], originalOverrides[name])))
  const dirty = changedFields.length > 0
  const scoringChangedFields = TAG_SCORING_FIELD_NAMES.filter(name => scope === 'global'
    ? !Object.is(scoringValues[name], basePolicy.scoringValues[name])
    : Object.hasOwn(originalScoringOverrides, name) !== scoringOverridden.includes(name)
      || (scoringOverridden.includes(name) && !Object.is(scoringValues[name], originalScoringOverrides[name])))
  const scoringDirty = scoringChangedFields.length > 0
  const hasChanges = dirty || scoringDirty
  const changedCount = changedFields.length + scoringChangedFields.length
  const overrideCount = overridden.length + scoringOverridden.length
  const stale = editing && policy.revision !== basePolicy.revision
  const saveBlocked = !available || refreshing || !!error || stale
  const patch = Object.fromEntries(overridden.map(name => [name, values[name]])) as TagDecayOverrides
  const draftPolicy: TagDecayPolicy = scope === 'global' ? { ...basePolicy, values }
    : { ...basePolicy, channelOverrides: { ...basePolicy.channelOverrides, [scope]: patch } }
  // 试算跟随当前 Tab，避免全局参数与业务频道的试算来源不一致。
  const trialValues = resolveTagDecayValues(draftPolicy, scope)
  const trialValid = TAG_DECAY_FIELD_NAMES.every(name => !decayFieldError(name, trialValues[name]))
  const affectedChannels = TAG_DECAY_CHANNELS.map(channel => ({ ...channel, fields: scope === 'global'
    ? [...changedFields.filter(name => !Object.hasOwn(basePolicy.channelOverrides[channel.value] ?? {}, name)),
      ...scoringChangedFields.filter(name => !Object.hasOwn(basePolicy.channelScoringOverrides[channel.value] ?? {}, name))]
    : channel.value === scope ? [...changedFields, ...scoringChangedFields] : [] })).filter(channel => channel.fields.length > 0)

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
    setOverridden(scope === 'global' ? [] : TAG_DECAY_FIELD_NAMES.filter(name => Object.hasOwn(policy.channelOverrides[scope] ?? {}, name)))
    setScoringValues(resolveTagScoringValues(policy, scope))
    setScoringOverridden(scope === 'global' ? [] : TAG_SCORING_FIELD_NAMES.filter(name => Object.hasOwn(policy.channelScoringOverrides[scope] ?? {}, name)))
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
  const handleScoringChange = (name: ScoringField, value: number | null) => {
    if (disabled || (scope !== 'global' && !scoringOverridden.includes(name))) return
    setScoringValues(current => ({ ...current, [name]: value }))
  }
  const handleScoringOverride = (name: ScoringField, checked: boolean) => {
    if (disabled || scope === 'global') return
    setScoringOverridden(current => checked ? [...new Set([...current, name])] : current.filter(field => field !== name))
    if (!checked) setScoringValues(current => ({ ...current, [name]: basePolicy.scoringValues[name] }))
  }
  const handleScoringReset = () => {
    if (disabled || (!scoringDirty && (scope === 'global' || !scoringOverridden.length))) return
    confirmDialog.current = Modal.confirm({ className: 'custom-confirm-modal', icon: <div className="confirm-icon-wrapper confirm-icon-wrapper--danger"><span className="confirm-icon-text">!</span></div>,
      title: scope === 'global' ? t('recommend.tagDecay.scoring.restoreGlobalTitle') : t('recommend.tagDecay.scoring.restoreChannelTitle'),
      content: scope === 'global' ? t('recommend.tagDecay.scoring.restoreGlobalBody') : t('recommend.tagDecay.scoring.restoreChannelBody'),
      okText: t('recommend.tagDecay.scoring.restoreOk'), cancelText: t('recommend.tagDecay.keepEditing'), okButtonProps: { danger: true },
      onOk: () => { if (active.current && canEditRef.current) { setScoringValues({ ...basePolicy.scoringValues }); setScoringOverridden([]) } } })
  }
  const handleBack = () => handleDiscard(() => {
    const next = new URLSearchParams(params); next.delete('settings'); navigate(`/promotion-algorithm?${next}`)
  })
  const handleScopeChange = (key: string) => {
    const next = key === 'global' ? 'global' : Number(key)
    if (!isDecayScope(next) || next === scope) return
    handleDiscard(() => { setEditing(false); setScope(next) })
  }
  const handleOverride = (name: DecayField, checked: boolean) => {
    if (disabled || scope === 'global') return
    setOverridden(current => checked ? [...new Set([...current, name])] : current.filter(field => field !== name))
    if (!checked) {
      setValues(current => ({ ...current, [name]: basePolicy.values[name] }))
      form.setFields([{ name, value: basePolicy.values[name], errors: [] }])
    }
  }
  const handleRestore = () => {
    if (disabled || scope === 'global' || !overrideCount) return
    confirmDialog.current = Modal.confirm({ className: 'custom-confirm-modal', icon: <div className="confirm-icon-wrapper confirm-icon-wrapper--danger"><span className="confirm-icon-text">!</span></div>,
      title: t('recommend.tagDecay.restoreTitle', { name: scopeLabel }), content: t('recommend.tagDecay.restoreBody'),
      okText: t('recommend.tagDecay.restoreAll'), cancelText: t('recommend.tagDecay.saveConfirmCancel'), okButtonProps: { danger: true }, onOk: () => {
        if (!active.current || !canEditRef.current) return
        setOverridden([]); setValues({ ...basePolicy.values })
        setScoringOverridden([]); setScoringValues({ ...basePolicy.scoringValues })
        form.setFields(TAG_DECAY_FIELD_NAMES.map(name => ({ name, value: basePolicy.values[name], errors: [] })))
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
    const scoringError = TAG_SCORING_FIELD_NAMES.map(name => scoringFieldError(name, scoringValues[name])).find(Boolean)
    if (scoringError) { message.warning(scoringError); release(); return }
    const scoringPayload: TagScoringOverrides = {}
    for (const name of scope === 'global' ? TAG_SCORING_FIELD_NAMES : scoringOverridden) {
      const points = scoringValues[name]
      if (points === null) { release(); return }
      scoringPayload[name] = points
    }
    const payload = scope === 'global' ? { ...values } : { ...patch }
    confirmDialog.current = Modal.confirm({ className: 'custom-confirm-modal', icon: <div className="confirm-icon-wrapper"><span className="confirm-icon-text">!</span></div>,
      title: t('recommend.tagDecay.saveConfirmTitle', { name: scopeLabel }),
      content: <div className="confirm-info-card">
        <div className="confirm-info-row"><span>{t('recommend.tagDecay.scopeTitle')}</span><b>{scopeLabel}</b></div>
        <div className="confirm-info-row"><span>{t('recommend.tagDecay.changedItems')}</span><b>{t('recommend.tagDecay.changedCount', { count: changedCount })}</b></div>
        <div className="tag-decay-confirm__changes">{changedFields.map(name => <div className="tag-decay-change" key={name}>
          <span>{t(decayFieldKey(name), { defaultValue: TAG_DECAY_FIELDS[name].label })}</span>
          <span>{formatValue(name, resolveTagDecayValues(basePolicy, scope)[name])} → <b>{formatValue(name, values[name])}</b>
            {scope !== 'global' && <small>{Object.hasOwn(originalOverrides, name) ? t('recommend.tagDecay.overridden') : t('recommend.tagDecay.inherited')} → {overridden.includes(name) ? t('recommend.tagDecay.overridden') : t('recommend.tagDecay.inherited')}</small>}</span>
        </div>)}{scoringChangedFields.map(name => <div className="tag-decay-change" key={name}>
          <span>{t(scoringFieldKey(name))}</span><span>{formatScoringValue(resolveTagScoringValues(basePolicy, scope)[name])} → <b>{formatScoringValue(scoringValues[name])}</b>
            {scope !== 'global' && <small>{Object.hasOwn(originalScoringOverrides, name) ? t('recommend.tagDecay.overridden') : t('recommend.tagDecay.inherited')} → {scoringOverridden.includes(name) ? t('recommend.tagDecay.overridden') : t('recommend.tagDecay.inherited')}</small>}</span>
        </div>)}</div>
        <div className="confirm-info-row"><span>{t('recommend.tagDecay.affectedChannels')}</span><b>{affectedChannels.map(channel => t('recommend.tagDecay.impactItem', { name: decayScopeLabel(channel.value), count: channel.fields.length })).join(' / ') || t('recommend.tagDecay.defaultOnly')}</b></div>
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
  const formatValue = (name: DecayField, value: number | null) => value === null
    ? name.endsWith('IdleClearDays') ? t('recommend.tagDecay.noCleanup') : t('recommend.tagDecay.pendingValue')
    : `${value} ${t(decayUnitKey(TAG_DECAY_FIELDS[name].unit), { defaultValue: TAG_DECAY_FIELDS[name].unit })}`
  const formatScoringValue = (value: number | null) => value === null ? t('recommend.tagDecay.pendingValue') : `${value} ${t('recommend.scoreUnit')}`
  const differenceRows = [
    ...TAG_DECAY_FIELD_NAMES.map(name => ({ key: name, label: t(decayFieldKey(name)),
      base: formatValue(name, resolveTagDecayValues(basePolicy, scope)[name]), remote: formatValue(name, resolveTagDecayValues(policy, scope)[name]), draft: formatValue(name, values[name]),
      baseOwn: Object.hasOwn(originalOverrides, name), remoteOwn: scope !== 'global' && Object.hasOwn(policy.channelOverrides[scope] ?? {}, name), draftOwn: overridden.includes(name) })),
    ...TAG_SCORING_FIELD_NAMES.map(name => ({ key: name, label: t(scoringFieldKey(name)),
      base: formatScoringValue(resolveTagScoringValues(basePolicy, scope)[name]), remote: formatScoringValue(resolveTagScoringValues(policy, scope)[name]), draft: formatScoringValue(scoringValues[name]),
      baseOwn: Object.hasOwn(originalScoringOverrides, name), remoteOwn: scope !== 'global' && Object.hasOwn(policy.channelScoringOverrides[scope] ?? {}, name), draftOwn: scoringOverridden.includes(name) })),
  ].filter(row => row.base !== row.remote || row.base !== row.draft || (scope !== 'global' && (row.baseOwn !== row.remoteOwn || row.baseOwn !== row.draftOwn)))
  // 字段只移动展示位置；六项衰变和两项上限仍共用原 Form、校验与保存载荷。
  const renderPolicyField = (name: DecayField) => {
    const { label, unit, min, max } = TAG_DECAY_FIELDS[name]
    const own = overridden.includes(name)
    return <div key={name} className={`tag-decay-param${own ? ' tag-decay-param--override' : ''}`}>
      <div className="tag-decay-param__input">
        <Form.Item name={name} label={t(decayFieldKey(name), { defaultValue: label })} layout="horizontal" rules={[{ validator: (_, value: unknown) => {
          const error = decayFieldError(name, value); return error ? Promise.reject(new Error(error)) : Promise.resolve()
        } }]}><InputNumber disabled={disabled || (scope !== 'global' && !own)} min={min} max={max} precision={0}
          placeholder={name.endsWith('IdleClearDays') ? t('recommend.tagDecay.noCleanup') : undefined}
          suffix={<span className="tag-decay-unit">{t(decayUnitKey(unit), { defaultValue: unit })}</span>} /></Form.Item>
        {scope !== 'global' && <Checkbox disabled={disabled} checked={own} aria-label={t('recommend.tagDecay.overrideAria', { label: t(decayFieldKey(name), { defaultValue: label }) })} onChange={event => handleOverride(name, event.target.checked)}>{t('recommend.tagDecay.override')}</Checkbox>}
      </div>
      <div className="tag-decay-param__source">
        <span>{scope === 'global' ? t('recommend.tagDecay.sourceGlobal') : own ? t('recommend.tagDecay.sourceChannel', { name: scopeLabel }) : t('recommend.tagDecay.sourceInherited')}</span>
        {name.endsWith('SaturationCap') && <span>{t('recommend.tagDecay.ui.limitsStatus')}</span>}
        {scope !== 'global' && <span>{t('recommend.tagDecay.defaultValue', { value: formatValue(name, basePolicy.values[name]) })}</span>}
      </div>
    </div>
  }

  return <div className="content-area similar-prototype algorithm-form-page tag-decay-settings">
    <PrototypeHeader title={TAG_SCORING_TITLE} onBack={handleBack}>
      <Tag color="orange">{t('recommend.tagDecay.ui.boundaryTag')}</Tag>
      {!editing && canEdit && <Button type="primary" disabled={!available} icon={<EditOutlined />} onClick={() => setEditing(true)}>{t('recommend.tagDecay.editScope', { name: scopeLabel })}</Button>}
    </PrototypeHeader>
    {(!available || error) && <Alert className="similar-prototype__notice" type={error ? 'error' : 'info'} showIcon
      message={error ? t('recommend.tagDecay.sync.refreshFailed') : t('recommend.tagDecay.loading')}
      action={error && <Button loading={refreshing} disabled={confirming} onClick={() => void onReload()}>{t('recommend.tagDecay.sync.retry')}</Button>} />}
    <AlgorithmSection title={<span className="tag-decay-title-with-help">{t('recommend.tagDecay.scopeTitle')}
      <HelpPopover title={t('recommend.tagDecay.ui.scopeHelpTitle')} ariaLabel={t('recommend.tagDecay.ui.scopeHelpAria')} placement="bottom" width={420} content={[
        { label: scopeLabel, body: scope === 'global' ? t('recommend.tagDecay.defaultScopeHint') : t('recommend.tagDecay.channelScopeHint'), tone: 'info' },
        { label: t('recommend.tagDecay.ui.configTitle'), body: t('recommend.tagDecay.notice'), tone: 'warn' },
        { label: t('recommend.tagDecay.ui.saveScopeTitle'), body: t('recommend.tagDecay.ui.saveScopeBody'), tone: 'neutral' },
        { label: t('recommend.tagDecay.sync.helpTitle'), body: t('recommend.tagDecay.sync.helpBody'), tone: 'neutral' },
      ]} />
    </span>} tone="info" extra={<div className="tag-decay-version-tools">
      <Tag>{t('recommend.tagDecay.version', { revision: basePolicy.revision })}</Tag>
      <span className="tag-decay-last-checked">{lastCheckedAt === null ? t('recommend.tagDecay.sync.notChecked') : t('recommend.tagDecay.sync.lastChecked', { time: new Date(lastCheckedAt).toLocaleTimeString() })}</span>
      <Button type="link" size="small" icon={<ReloadOutlined spin={refreshing} />} disabled={confirming || refreshing} onClick={() => void onReload()}>{refreshing ? t('recommend.tagDecay.sync.checking') : t('recommend.tagDecay.sync.check')}</Button>
    </div>}>
      <Tabs className="tag-decay-scopes" activeKey={String(scope)} onChange={handleScopeChange} items={[
        { key: 'global', label: decayScopeLabel('global'), disabled: confirming },
        ...TAG_DECAY_CHANNELS.map(channel => ({ key: String(channel.value), disabled: confirming, label: <span>{decayScopeLabel(channel.value)}<span className="tag-decay-scopes__badge">{Object.keys(policy.channelOverrides[channel.value] ?? {}).length ? t('recommend.tagDecay.overridden') : t('recommend.tagDecay.inherited')}</span></span> })),
      ]} />
      <div className="tag-decay-scope-summary">
        <strong>{scopeLabel}</strong>
        {scope !== 'global' && <div className="tag-decay-scope-summary__actions">
          <span className="tag-decay-scope-summary__label">{t('recommend.tagDecay.ui.configuredFields')}</span>
          <Tag color={overrideCount ? 'orange' : 'blue'}>{overrideCount ? t('recommend.tagDecay.inheritanceCount', { count: overrideCount, inherited: TAG_DECAY_FIELD_NAMES.length + TAG_SCORING_FIELD_NAMES.length - overrideCount }) : t('recommend.tagDecay.allInherited')}</Tag>
          {editing && canEdit && <Button disabled={disabled || !overrideCount} onClick={handleRestore}>{t('recommend.tagDecay.restoreAll')}</Button>}
        </div>}
      </div>
    </AlgorithmSection>
    {stale && <Alert className="similar-prototype__notice" type="warning" showIcon
      message={t('recommend.tagDecay.sync.changed', { revision: policy.revision, baseRevision: basePolicy.revision })}
      action={<div className="tag-decay-module-actions">
        <Button disabled={confirming} onClick={() => setShowDiff(true)}>{t('recommend.tagDecay.sync.diff')}</Button>
        <Button disabled={confirming || refreshing} onClick={handleApplyLatest}>{t('recommend.tagDecay.sync.applyLatest')}</Button>
      </div>} />}
    <Form form={form} layout="vertical" disabled={disabled} initialValues={policy.values} onValuesChange={(_, next: TagDecayValues) => setValues(next)}>
      <TagScoringRules key={scope} scope={scope} values={scoringValues} globalValues={basePolicy.scoringValues} overridden={scoringOverridden} disabled={disabled} changed={scoringDirty} canTrial={available && !confirming}
        renderLimit={side => renderPolicyField(side === 'merchant' ? 'merchantSaturationCap' : 'userSaturationCap')}
        onChange={handleScoringChange} onOverride={handleScoringOverride} onReset={handleScoringReset} />
      <AlgorithmSection title={<span className="tag-decay-title-with-help">{t('recommend.tagDecay.paramsTitle', { name: scopeLabel })}
        <HelpPopover title={t('recommend.tagDecay.helpTitle')} ariaLabel={t('recommend.tagDecay.helpAria')} placement="bottom" width={420} maxHeight={440} content={[
          { label: t('recommend.tagDecay.linearTitle'), body: t('recommend.tagDecay.baselineHelp'), tone: 'info' },
          { label: t('recommend.tagDecay.inherited'), body: t('recommend.tagDecay.inheritanceHelp'), tone: 'neutral' },
          { label: t('recommend.tagDecay.idleTitle'), body: t('recommend.tagDecay.cleanupHelp'), tone: 'warn' },
          { label: t('recommend.tagDecay.sharedTitle'), body: t('recommend.tagDecay.sharedHelp'), tone: 'neutral' },
          { label: t('recommend.tagDecay.ui.trialSourceTitle'), body: t('recommend.tagDecay.ui.trialSourceBody'), tone: 'neutral' },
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
      </AlgorithmSection>
    </Form>
    {hasChanges && <div className="tag-decay-draft-status" role="status">
      <Tag color="orange">{t('recommend.tagDecay.ui.changedConfigCount', { count: changedCount })}</Tag>
      <HelpPopover title={t('recommend.tagDecay.ui.impactHelpTitle')} ariaLabel={t('recommend.tagDecay.ui.impactHelpAria')} content={[
        { label: scopeLabel, body: [...changedFields.map(name => t(decayFieldKey(name))), ...scoringChangedFields.map(name => t(scoringFieldKey(name)))].join('、'), tone: 'info' },
        { label: t('recommend.tagDecay.affectedChannels'), body: affectedChannels.map(channel => t('recommend.tagDecay.impactItem', { name: decayScopeLabel(channel.value), count: channel.fields.length })).join(' / ') || t('recommend.tagDecay.defaultOnly'), tone: 'neutral' },
      ]} />
    </div>}
    <div className="similar-prototype__footer">
      <span>{t('recommend.tagDecay.lastUpdatedBy')}：{policy.updatedBy}</span>
      <span>{t('recommend.tagDecay.lastUpdatedAt')}：{new Date(policy.updatedAt).toLocaleString()}</span>
    </div>
    <Modal open={showDiff} onCancel={() => setShowDiff(false)} title={t('recommend.tagDecay.sync.diffTitle', { name: scopeLabel })} centered width={920}
      styles={{ body: { maxHeight: '70vh', overflowY: 'auto' } }}
      footer={<div className="tag-decay-module-actions"><Button onClick={() => setShowDiff(false)}>{t('recommend.tagDecay.keepEditing')}</Button>
        <Button danger disabled={confirming || refreshing} onClick={handleApplyLatest}>{t('recommend.tagDecay.sync.applyLatest')}</Button></div>}>
      <div className="tag-decay-diff-versions"><Tag>{t('recommend.tagDecay.sync.base')} V{basePolicy.revision}</Tag><Tag color="orange">{t('recommend.tagDecay.sync.remote')} V{policy.revision}</Tag></div>
      {differenceRows.length ? <div className="tag-decay-diff"><table>
        <thead><tr><th scope="col">{t('recommend.tagDecay.sync.field')}</th><th scope="col">{t('recommend.tagDecay.sync.base')}</th><th scope="col">{t('recommend.tagDecay.sync.remote')}</th><th scope="col">{t('recommend.tagDecay.sync.draft')}</th></tr></thead>
        <tbody>{differenceRows.map(row => <tr key={row.key}><th scope="row">{row.label}</th>{(['base', 'remote', 'draft'] as const).map(column => <td key={column}>
          {row[column]}{scope !== 'global' && <small>{row[`${column}Own`] ? t('recommend.tagDecay.overridden') : t('recommend.tagDecay.inherited')}</small>}
        </td>)}</tr>)}</tbody>
      </table></div> : <Alert type="info" showIcon message={t('recommend.tagDecay.sync.noDifferences')} />}
    </Modal>
    {editing && canEdit && <>
      <div className="form-footer">
        <Button disabled={confirming} onClick={() => handleDiscard(() => setEditing(false))}>{t('recommend.tagDecay.cancel', { defaultValue: '取消' })}</Button>
        <Button type="primary" icon={<SaveOutlined />} disabled={!hasChanges || saveBlocked} loading={confirming} onClick={handleSave}>{t('recommend.tagDecay.ui.saveButton')}</Button>
      </div>
    </>}
  </div>
}
