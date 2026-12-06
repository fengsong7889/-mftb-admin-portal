/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分，属专有代码。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Alert, Button, Checkbox, Form, InputNumber, Modal, Select, Spin, Tabs, Tag, message } from 'antd'
import { SettingOutlined, SaveOutlined, TagsOutlined, ShopOutlined, UserOutlined, EditOutlined } from '@ant-design/icons'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Trans, useTranslation } from 'react-i18next'
import { useAuth } from '@/contexts/AuthContext'
import HelpPopover from '@/components/HelpPopover'
import AlgorithmSection from '../AlgorithmForm/AlgorithmSection'
import { PrototypeHeader } from '../SimilarRecommendationConfig/PrototypeParts'
import { DecayTrial } from '../TrafficAlgorithmConfig/trialCalc'
import {
  TAG_DECAY_CHANNELS, TAG_DECAY_FIELDS, TAG_DECAY_FIELD_NAMES, decayFieldError, decayFieldKey, decayUnitKey,
  decayScopeLabel, isDecayScope, resolveTagDecayValues, saveTagDecayScope, useTagDecayPolicy,
  type DecayField, type DecayScope, type TagDecayOverrides, type TagDecayPolicy, type TagDecayValues,
} from './store'
import './index.css'

/**
 * 加分规则展示：商家／用户分栏、编号步骤、关键数字凸显；纯说明不产生表单字段。
 * 步骤正文含句中高亮，必须整句可译，因此走 <Trans> 组件插值（<c> 映射品牌色数字徽标），
 * 而不是把句子拆成碎段拼接——碎段在英文里会语序错乱。
 */
function TagScoringRules() {
  const { t } = useTranslation()
  const num = <span className="tag-scoring-num" />
  // 显式标注行类型：t() 返回 string、正文是 JSX，不标注会被推成 (string | Element)[]，
  // 解构出的 title 就不再是合法的 React key。
  const sides: Array<{ key: 'merchant' | 'user'; icon: ReactNode; title: string; badge: string; sub: string; steps: Array<[string, ReactNode]>; metrics: Array<[string, string]> }> = [
    {
      key: 'merchant', icon: <ShopOutlined aria-hidden />,
      title: t('recommend.tagDecay.rules.merchantTitle', { defaultValue: '商家側・供給熱度' }),
      badge: t('recommend.tagDecay.rules.merchantBadge', { defaultValue: '供給畫像' }),
      sub: t('recommend.tagDecay.rules.merchantSub', { defaultValue: '商家標籤熱度來自真實成交供給，以商品標準標籤為唯一畫像來源。' }),
      steps: [
        [t('recommend.tagDecay.rules.m1Title', { defaultValue: '商品帶標・畫像來源' }),
          <span key="m1">{t('recommend.tagDecay.rules.m1Body', { defaultValue: '商品自帶標準標籤，系統據此為商家建立供給側標籤畫像；標籤 ID 與用戶側同一套標準，保證跨側可匹配。' })}</span>],
        [t('recommend.tagDecay.rules.m2Title', { defaultValue: '逐件計分・完成即加' }),
          <Trans key="m2" i18nKey="recommend.tagDecay.rules.m2Body" components={{ c: num }}
            defaults="每賣出 <c>1</c> 件已完成訂單商品，其標準標籤為商家有效分 <c>+1</c>；按<c>走量</c>累加，真實交付越多、該標籤供給熱度越高。" />],
        [t('recommend.tagDecay.rules.m3Title', { defaultValue: '復購沉澱・線性累計' }),
          <Trans key="m3" i18nKey="recommend.tagDecay.rules.m3Body" components={{ c: num }}
            defaults="同標籤隨完成商品件數<c>線性</c>累加，沉澱為原始累計分，刻畫供給熱度與經營穩定度。" />],
        [t('recommend.tagDecay.rules.m4Title', { defaultValue: '有效訂單口徑' }),
          <Trans key="m4" i18nKey="recommend.tagDecay.rules.m4Body" components={{ c: num }}
            defaults="僅<c>已完成</c>訂單計分；取消、全額退款訂單不產生自增。" />],
      ],
      metrics: [
        [t('recommend.tagDecay.rules.mMetric1Value', { defaultValue: '+1' }), t('recommend.tagDecay.rules.mMetric1Label', { defaultValue: '每件完成商品' })],
        [t('recommend.tagDecay.rules.mMetric2Value', { defaultValue: '走量' }), t('recommend.tagDecay.rules.mMetric2Label', { defaultValue: '按交付件數' })],
        [t('recommend.tagDecay.rules.mMetric3Value', { defaultValue: '僅已完成' }), t('recommend.tagDecay.rules.mMetric3Label', { defaultValue: '訂單計分' })],
      ],
    },
    {
      key: 'user', icon: <UserOutlined aria-hidden />,
      title: t('recommend.tagDecay.rules.userTitle', { defaultValue: '用戶側・偏好強度' }),
      badge: t('recommend.tagDecay.rules.userBadge', { defaultValue: '偏好畫像' }),
      sub: t('recommend.tagDecay.rules.userSub', { defaultValue: '用戶偏好來自真實成交，與商家側共用標準標籤 ID；兩側衰變參數分別設定。' }),
      steps: [
        [t('recommend.tagDecay.rules.u1Title', { defaultValue: '行為帶標・偏好畫像' }),
          <span key="u1">{t('recommend.tagDecay.rules.u1Body', { defaultValue: '用戶每完成一筆訂單，商品標準標籤寫入用戶偏好畫像，不依賴點擊或瀏覽等輕行為。' })}</span>],
        [t('recommend.tagDecay.rules.u2Title', { defaultValue: '同類去重・異類累計' }),
          <Trans key="u2" i18nKey="recommend.tagDecay.rules.u2Body" components={{ c: num }}
            defaults="同一訂單中，<c>不同</c>商品命中同一標籤各 <c>+1</c>（珍珠奶茶＋芋圓奶茶＋紅豆奶茶→奶茶<c>+3</c>）；同一商品多件只計 <c>1</c> 次，避免單筆囤貨灌分。" />],
        [t('recommend.tagDecay.rules.u3Title', { defaultValue: '復購強化・強度刻畫' }),
          <Trans key="u3" i18nKey="recommend.tagDecay.rules.u3Body" components={{ c: num }}
            defaults="單內去重、單外累加：跨訂單重複購買同類標籤<c>線性</c>累計，刻畫偏好廣度與強度。" />],
        [t('recommend.tagDecay.rules.u5Title', { defaultValue: '收藏商家・主動偏好' }),
          <Trans key="u5" i18nKey="recommend.tagDecay.rules.u5Body" components={{ c: num }}
            defaults="收藏商家時，該商家的<c>全部</c>標籤映射到用戶畫像：沒有的標籤新增，初始分 <c>+1</c>；已有的標籤有效分 <c>+1</c>，與既有同類標籤疊加。收藏屬主動偏好表達，強度<c>低於</c>實際消費訂單。" />],
        [t('recommend.tagDecay.rules.u4Title', { defaultValue: '有效訂單口徑' }),
          <Trans key="u4" i18nKey="recommend.tagDecay.rules.u4Body" components={{ c: num }} defaults="僅<c>已完成</c>訂單計分；用戶與商家分別使用本頻道對應的衰變參數。" />],
      ],
      metrics: [
        [t('recommend.tagDecay.rules.uMetric1Value', { defaultValue: '+1' }), t('recommend.tagDecay.rules.uMetric1Label', { defaultValue: '每種商品' })],
        [t('recommend.tagDecay.rules.uMetric2Value', { defaultValue: '同類去重' }), t('recommend.tagDecay.rules.uMetric2Label', { defaultValue: '異類累計' })],
        [t('recommend.tagDecay.rules.uMetric3Value', { defaultValue: '僅已完成' }), t('recommend.tagDecay.rules.uMetric3Label', { defaultValue: '訂單計分' })],
      ],
    },
  ]
  return <AlgorithmSection title={t('recommend.tagDecay.rulesSection', { defaultValue: '標籤加分規則' })} icon={<TagsOutlined />} tone="info">
    <div className="tag-scoring-grid">
      {sides.map(side => <div key={side.key} className="tag-scoring-card">
        <div className="tag-scoring-card__head">{side.icon}<span>{side.title}</span><span className="tag-scoring-card__side">{side.badge}</span></div>
        <p className="tag-scoring-card__sub">{side.sub}</p>
        {side.steps.map(([title, body], i) => <div key={title} className="tag-scoring-step">
          <span className="tag-scoring-step__index">{i + 1}</span>
          <div className="tag-scoring-step__body"><span className="tag-scoring-step__title">{title}：</span>{body}</div>
        </div>)}
        <div className="tag-scoring-metrics">
          {side.metrics.map(([n, l]) => <span key={n} className="tag-scoring-metric"><span className="tag-scoring-metric__number">{n}</span><span className="tag-scoring-metric__label">{l}</span></span>)}
        </div>
      </div>)}
    </div>
    <p className="tag-scoring-footnote">{t('recommend.tagDecay.rulesFootnote')}</p>
  </AlgorithmSection>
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
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  return <Button icon={<SettingOutlined />} onClick={() => {
    const next = new URLSearchParams(params)
    next.set('settings', 'tag-decay')
    navigate(`/promotion-algorithm?${next}`)
  }}>{t('recommend.tagDecay.title')}</Button>
}
export default function TagDecaySettings() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const { account, policy, loadState, error, reload } = useTagDecayPolicy()
  if (!policy.updatedAt) return <div className="content-area similar-prototype algorithm-form-page">
    <PrototypeHeader title={t('recommend.tagDecay.title')} onBack={() => { const next = new URLSearchParams(params); next.delete('settings'); navigate(`/promotion-algorithm?${next}`) }} />
    {loadState === 'error' ? <Alert type="error" showIcon message={error} action={<Button onClick={() => void reload()}>{t('recommend.tagDecay.reload')}</Button>} />
      : <div className="tag-decay-loading"><Spin /><span>{t('recommend.tagDecay.loading')}</span></div>}
  </div>
  return <SettingsForm key={account} account={account} policy={policy} available={loadState === 'ready'} error={error} onReload={reload} />
}

/** 保存与预览分开：草稿不改远端，服务端返回成功后才更新共享版本。 */
function SettingsForm({ account, policy, available, error, onReload }: {
  account: string; policy: TagDecayPolicy; available: boolean; error: string; onReload: () => Promise<void>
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
  const changedFields = TAG_DECAY_FIELD_NAMES.filter(name => scope === 'global'
    ? !Object.is(values[name], basePolicy.values[name])
    : Object.hasOwn(originalOverrides, name) !== overridden.includes(name)
      || (overridden.includes(name) && !Object.is(values[name], originalOverrides[name])))
  const dirty = changedFields.length > 0
  const patch = Object.fromEntries(overridden.map(name => [name, values[name]])) as TagDecayOverrides
  const draftPolicy: TagDecayPolicy = scope === 'global' ? { ...basePolicy, values }
    : { ...basePolicy, channelOverrides: { ...basePolicy.channelOverrides, [scope]: patch } }
  const affectedChannels = TAG_DECAY_CHANNELS.map(channel => ({ ...channel, fields: scope === 'global'
    ? changedFields.filter(name => !Object.hasOwn(basePolicy.channelOverrides[channel.value] ?? {}, name))
    : channel.value === scope ? changedFields : [] })).filter(channel => channel.fields.length > 0)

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
    form.setFields(TAG_DECAY_FIELD_NAMES.map(name => ({ name, value: next[name], errors: [] })))
  }, [policy, scope, editing, form])

  const handleDiscard = (action: () => void) => {
    if (submitting.current) return
    if (!dirty) { action(); return }
    confirmDialog.current = Modal.confirm({ className: 'custom-confirm-modal', icon: <div className="confirm-icon-wrapper confirm-icon-wrapper--danger"><span className="confirm-icon-text">!</span></div>,
      title: t('recommend.tagDecay.discardTitle', { defaultValue: '放棄尚未保存的變更？' }),
      content: t('recommend.tagDecay.discardScopeBody', { name: scopeLabel, count: changedFields.length }),
      okText: t('recommend.tagDecay.discardOk', { defaultValue: '放棄變更' }), cancelText: t('recommend.tagDecay.keepEditing', { defaultValue: '繼續編輯' }),
      okButtonProps: { danger: true }, onOk: () => { if (active.current) action() } })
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
    if (disabled || scope === 'global' || !overridden.length) return
    confirmDialog.current = Modal.confirm({ className: 'custom-confirm-modal', icon: <div className="confirm-icon-wrapper confirm-icon-wrapper--danger"><span className="confirm-icon-text">!</span></div>,
      title: t('recommend.tagDecay.restoreTitle', { name: scopeLabel }), content: t('recommend.tagDecay.restoreBody'),
      okText: t('recommend.tagDecay.restoreAll'), cancelText: t('recommend.tagDecay.saveConfirmCancel'), okButtonProps: { danger: true }, onOk: () => {
        if (!active.current || !canEditRef.current) return
        setOverridden([]); setValues({ ...basePolicy.values })
        form.setFields(TAG_DECAY_FIELD_NAMES.map(name => ({ name, value: basePolicy.values[name], errors: [] })))
      } })
  }
  const handleSave = async () => {
    if (disabled || !dirty || submitting.current) return
    submitting.current = true
    setConfirming(true)
    const release = () => { submitting.current = false; if (active.current) setConfirming(false) }
    try { await form.validateFields() } catch {
      if (active.current) message.warning(form.getFieldsError().find(field => field.errors.length)?.errors[0] ?? t('recommend.tagDecay.invalidFields'))
      release(); return
    }
    if (!active.current) { release(); return }
    const payload = scope === 'global' ? { ...values } : { ...patch }
    confirmDialog.current = Modal.confirm({ className: 'custom-confirm-modal', icon: <div className="confirm-icon-wrapper"><span className="confirm-icon-text">!</span></div>,
      title: t('recommend.tagDecay.saveConfirmTitle', { name: scopeLabel }),
      content: <div className="confirm-info-card">
        <div className="confirm-info-row"><span>{t('recommend.tagDecay.scopeTitle')}</span><b>{scopeLabel}</b></div>
        <div className="confirm-info-row"><span>{t('recommend.tagDecay.changedItems')}</span><b>{t('recommend.tagDecay.changedCount', { count: changedFields.length })}</b></div>
        <div className="tag-decay-confirm__changes">{changedFields.map(name => t(decayFieldKey(name), { defaultValue: TAG_DECAY_FIELDS[name].label })).join('、')}</div>
        <div className="confirm-info-row"><span>{t('recommend.tagDecay.affectedChannels')}</span><b>{affectedChannels.map(channel => t('recommend.tagDecay.impactItem', { name: decayScopeLabel(channel.value), count: channel.fields.length })).join(' / ') || t('recommend.tagDecay.defaultOnly')}</b></div>
        <p>{t('recommend.tagDecay.saveConfirmBody')}</p>
      </div>,
      okText: t('recommend.tagDecay.saveConfirmOk'), cancelText: t('recommend.tagDecay.saveConfirmCancel'), onCancel: release, onOk: async () => {
        if (!active.current) { release(); return }
        try {
          if (!canEditRef.current) throw new Error(t('recommend.tagDecay.noPermission'))
          await saveTagDecayScope(account, scope, payload, basePolicy.revision)
          if (!active.current) return
          setEditing(false)
          message.success(t('recommend.tagDecay.saved', { name: scopeLabel }))
        } catch (error) {
          if (active.current) message.error(error instanceof Error ? error.message : t('recommend.tagDecay.saveFailed'))
        } finally { release() }
      } })
  }
  const formatValue = (name: DecayField, value: number | null) => value === null
    ? name.endsWith('IdleClearDays') ? t('recommend.tagDecay.noCleanup') : t('recommend.tagDecay.pendingValue')
    : `${value} ${t(decayUnitKey(TAG_DECAY_FIELDS[name].unit), { defaultValue: TAG_DECAY_FIELDS[name].unit })}`

  return <div className="content-area similar-prototype algorithm-form-page tag-decay-settings">
    <PrototypeHeader title={t('recommend.tagDecay.title')} onBack={handleBack}>
      <Button disabled={confirming} onClick={() => handleDiscard(() => { setEditing(false); void onReload() })}>{t('recommend.tagDecay.reload')}</Button>
      {!editing && canEdit && <Button type="primary" disabled={!available} icon={<EditOutlined />} onClick={() => setEditing(true)}>{t('recommend.tagDecay.editScope', { name: scopeLabel })}</Button>}
    </PrototypeHeader>
    <Alert className="similar-prototype__notice" type="info" showIcon message={t('recommend.tagDecay.notice')} />
    {!available && <Alert className="similar-prototype__notice" type={error ? 'error' : 'info'} showIcon message={error || t('recommend.tagDecay.loading')} />}
    <AlgorithmSection title={t('recommend.tagDecay.scopeTitle')} tone="info" extra={<Tag>{t('recommend.tagDecay.version', { revision: basePolicy.revision })}</Tag>}>
      <Tabs className="tag-decay-scopes" activeKey={String(scope)} onChange={handleScopeChange} items={[
        { key: 'global', label: decayScopeLabel('global'), disabled: confirming },
        ...TAG_DECAY_CHANNELS.map(channel => ({ key: String(channel.value), disabled: confirming, label: <span>{decayScopeLabel(channel.value)}<span className="tag-decay-scopes__badge">{Object.keys(policy.channelOverrides[channel.value] ?? {}).length ? t('recommend.tagDecay.overridden') : t('recommend.tagDecay.inherited')}</span></span> })),
      ]} />
      <div className="tag-decay-scope-summary">
        <div><strong>{scopeLabel}</strong><p>{scope === 'global' ? t('recommend.tagDecay.defaultScopeHint') : t('recommend.tagDecay.channelScopeHint')}</p></div>
        {scope !== 'global' && <div className="tag-decay-scope-summary__actions">
          <Tag color={overridden.length ? 'orange' : 'blue'}>{overridden.length ? t('recommend.tagDecay.inheritanceCount', { count: overridden.length, inherited: TAG_DECAY_FIELD_NAMES.length - overridden.length }) : t('recommend.tagDecay.allInherited')}</Tag>
          {editing && canEdit && <Button disabled={disabled || !overridden.length} onClick={handleRestore}>{t('recommend.tagDecay.restoreAll')}</Button>}
        </div>}
      </div>
    </AlgorithmSection>
    {editing && policy.revision !== basePolicy.revision && <Alert className="similar-prototype__notice" type="warning" showIcon
      message={t('recommend.tagDecay.staleWarning')} />}
    <Form form={form} layout="vertical" disabled={disabled} initialValues={policy.values} onValuesChange={(_, next: TagDecayValues) => setValues(next)}>
      <AlgorithmSection title={t('recommend.tagDecay.paramsTitle', { name: scopeLabel })} extra={<HelpPopover title={t('recommend.tagDecay.helpTitle')} ariaLabel={t('recommend.tagDecay.helpAria')} content={[
        { label: t('recommend.tagDecay.linearTitle'), body: t('recommend.tagDecay.baselineHelp'), tone: 'info' },
        { label: t('recommend.tagDecay.inherited'), body: t('recommend.tagDecay.inheritanceHelp'), tone: 'neutral' },
        { label: t('recommend.tagDecay.idleTitle'), body: t('recommend.tagDecay.cleanupHelp'), tone: 'warn' },
        { label: t('recommend.tagDecay.sharedTitle'), body: t('recommend.tagDecay.sharedHelp'), tone: 'neutral' },
      ]} />}>
        {(['merchant', 'user'] as const).map(side => <div className="tag-decay-side" key={side}>
          <h4 className="tag-decay-side__title">{side === 'merchant' ? <ShopOutlined /> : <UserOutlined />}{side === 'merchant' ? t('recommend.tagDecay.rules.merchantTitle') : t('recommend.tagDecay.rules.userTitle')}</h4>
          <div className="tag-decay-fields">
            {TAG_DECAY_FIELD_NAMES.filter(name => name.startsWith(side)).map(name => {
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
                  {scope !== 'global' && <span>{t('recommend.tagDecay.defaultValue', { value: formatValue(name, basePolicy.values[name]) })}</span>}
                </div>
              </div>
            })}
          </div>
        </div>)}
        <p className="tag-scoring-footnote">{t('recommend.tagDecay.saturationHint')}</p>
      </AlgorithmSection>
    </Form>
    <AlgorithmSection title={t('recommend.tagDecay.previewTitle')} tone="info" extra={<Tag color={dirty ? 'orange' : 'blue'}>{dirty ? t('recommend.tagDecay.unsaved') : t('recommend.tagDecay.savedConfig')}</Tag>}>
      <p className="tag-decay-preview__hint">{t('recommend.tagDecay.previewHint')}</p>
      <div className="tag-decay-previews">
        {TAG_DECAY_CHANNELS.filter(channel => scope === 'global' || channel.value === scope).map(channel => {
          const effective = resolveTagDecayValues(draftPolicy, channel.value)
          const count = Object.keys(draftPolicy.channelOverrides[channel.value] ?? {}).length
          const valid = TAG_DECAY_FIELD_NAMES.every(name => !decayFieldError(name, effective[name]))
          return <div className="tag-decay-preview" key={channel.value}>
            <div className="tag-decay-preview__head"><strong>{decayScopeLabel(channel.value)}</strong><Tag>{count ? t('recommend.tagDecay.overrideCount', { count }) : t('recommend.tagDecay.allInherited')}</Tag>
              {valid && available ? <DecayTrial values={effective} scopeLabel={decayScopeLabel(channel.value)} showQualification={false} /> : <span className="tag-decay-preview__invalid">{available ? t('recommend.tagDecay.fixParams') : t('recommend.tagDecay.loadRequired')}</span>}
            </div>
            {(['merchant', 'user'] as const).map(side => <div className="tag-decay-preview__side" key={side}>
              <span>{side === 'merchant' ? t('recommend.tagDecay.sideMerchant') : t('recommend.tagDecay.sideUser')}</span>
              <div><b>{t('recommend.tagDecay.previewDecay', { days: effective[`${side}DecayDays`] ?? '—', points: effective[`${side}DecayPoints`] ?? '—' })}</b>
                <p>{effective[`${side}TagIdleClearDays`] === null ? t('recommend.tagDecay.noCleanup') : t('recommend.tagDecay.previewIdle', { days: effective[`${side}TagIdleClearDays`] })} · {t('recommend.tagDecay.previewCap', { cap: effective[`${side}SaturationCap`] ?? '—' })}</p></div>
            </div>)}
          </div>
        })}
      </div>
      {dirty && <p className="tag-decay-impact">{t('recommend.tagDecay.impact', { channels: affectedChannels.map(channel => t('recommend.tagDecay.impactItem', { name: decayScopeLabel(channel.value), count: channel.fields.length })).join(' / ') || t('recommend.tagDecay.defaultOnly') })}</p>}
    </AlgorithmSection>
    <TagScoringRules />
    <div className="similar-prototype__footer">
      <span>{t('recommend.tagDecay.lastUpdatedBy')}：{policy.updatedBy}</span>
      <span>{t('recommend.tagDecay.lastUpdatedAt')}：{new Date(policy.updatedAt).toLocaleString()}</span>
    </div>
    {editing && canEdit && <div className="form-footer">
      <Button disabled={confirming} onClick={() => handleDiscard(() => setEditing(false))}>{t('recommend.tagDecay.cancel', { defaultValue: '取消' })}</Button>
      <Button type="primary" icon={<SaveOutlined />} disabled={!dirty || !available} loading={confirming} onClick={handleSave}>{t('recommend.tagDecay.saveScope', { name: scopeLabel })}</Button>
    </div>}
  </div>
}
