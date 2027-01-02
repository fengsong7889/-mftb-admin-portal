/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Alert, Button, Checkbox, Form, Input, InputNumber, Modal, Radio, Result, Select, Spin, Switch, Tag, message } from 'antd'
import { AimOutlined, ApartmentOutlined, AppstoreOutlined, EnvironmentOutlined, FieldTimeOutlined, LockOutlined, PictureOutlined, SaveOutlined, SendOutlined, ShopOutlined, SortDescendingOutlined } from '@ant-design/icons'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/contexts/AuthContext'
import DetailPageHeader from '@/components/DetailPageHeader'
import HelpPopover, { type HelpSection } from '@/components/HelpPopover'
import {
  appTypeToBrand, brandToAppType, createAdAlgorithm, fetchAdAlgorithmDetail, fetchAdAlgorithmRevisions,
  fetchAlgorithmWaterfallReferences, publishAdAlgorithmRevision, updateAdAlgorithm, updateAdAlgorithmBusinessConfig, type AlgorithmRevision, type WaterfallReference,
} from '@/api/adPromotion'
import AlgorithmSection from '../AlgorithmForm/AlgorithmSection'
import MerchantStatusFields from '../AlgorithmForm/MerchantStatusFields'
import { PrototypeHeader, SimilarEngineIcon } from './PrototypeParts'
import InsertStyleTrial from './InsertStyleTrial'
import SlotAllocationTrial from './SlotAllocationTrial'
import { MerchantGateTrial, UserGateTrial } from './GateTrial'
import { ConfigPanel, MealPeriodLayerPicker } from '../TrafficAlgorithmConfig/sections'
import { FormulaTopicContent, type FormulaTopic } from '../AlgorithmForm/FormulaExamples'
import { RankTrial, SimilarityTrial, ThresholdTrial, RecallPoolTrial, DocOnlyTrial } from '../TrafficAlgorithmConfig/trialCalc'
import { TrafficMath } from '../TrafficAlgorithmConfig/TrafficMath'
import type { TrafficAlgorithmValues } from '../TrafficAlgorithmConfig/config'
import { RANK_FACTOR_OPTIONS, RANK_TIE_BREAK_OPTIONS, RANK_TIE_TO_FACTOR, deadTieBreaks } from '../TrafficAlgorithmConfig/config'
import { TagDecayReference } from '../TagDecaySettings'
import { TAG_DECAY_POLICY, resolveTagDecayValues, useTagDecayPolicy } from '../TagDecaySettings/store'
import '../TrafficAlgorithmConfig/index.css'
import {
  BRAND_OPTIONS, CATEGORY_LEVEL_OPTIONS, GROUP_BUY_REGION_OPTIONS, INSERT_STYLE_OPTIONS, NUMBER_FIELDS, REGION_SCOPE_OPTIONS, SIMILAR_ALGO_NAME, SIMILAR_PREVIEW_TYPE,
  SOURCE_OPTIONS, applyBusinessConfig, businessChannelOf, createPrototypeValues, extractBusinessConfig, numberPrecision, readSimilarParams,
  serializeBusinessConfigForSave, serializeSimilarParamsForBusinesses, sourceLabelFor, updateBusinessConfig, validatePrototype,
  type Business, type BusinessChannel, type BusinessConfigValues, type BizChannel, type Factor, type NumericField, type PrototypeIssue, type PrototypeValues, type Source, type TieBreak,
} from './prototype'
import { sceneByCode, SCENE_STRATEGY, SCENE_OVERRIDES, type OverrideField } from './scenes'

/** 模块分组：与投流配置页六组同构（基础信息 / 基础与可用性 / 召回范围 / 标签与相似 / 来源与准入 / 排序规则 / 频控 / 呈现）。 */
type SectionKey = 'basic' | 'availability' | 'recall' | 'labels' | 'sources' | 'ranking' | 'frequency' | 'insertStyle' | 'scene' | 'refs'

/** 校验项 → 所属模块：供顶部错误汇总定位与模块头错误计数使用。 */
const sectionOfField = (name: keyof PrototypeValues): SectionKey => {
  switch (name) {
    case 'name': case 'brand': case 'businessTypes': return 'basic'
    case 'statusOpen': case 'statusRest': case 'statusOverwhelmed': case 'statusClosedReservation':
    case 'soldOutFilterEnabled': return 'availability'
    case 'regionScope': case 'timeSlotEnabled': case 'timeSlotFill': case 'mealPeriodFallbackLayers': case 'groupBuyRegionAreas': return 'recall'
    case 'merchantMinimum': case 'userMinimum': return 'labels'
    case 'metric': return 'sources'
    case 'targetType': case 'eligibilityPolicy': case 'bizChannel': return 'basic'
    case 'modes': case 'threshold': case 'userThreshold': case 'categoryLevel': case 'categoryAnchor':
    case 'count': case 'slot1': case 'slot2': case 'slotFallbackOrder': case 'triggerMode': case 'dwellSeconds': return 'sources'
    case 'rankPreset': case 'factors': case 'tieBreak': return 'ranking'
    case 'dailyMode': case 'dailyLimit': case 'merchantFreqHours': case 'merchantFreqTimes': return 'frequency'
    case 'insertStyle': case 'insertAnimMs': return 'insertStyle'
    default: return 'basic'
  }
}

/** 合并入口：公式与算例（doc）+ 口径边界（sections）注入试算弹窗，不再并排双按钮。 */
function FormulaRow({ formula, content, topic, metric, rankPreset, renderTrial }: {
  // title 保留在入参类型里以兼容既有调用点（合并后试算弹窗自带标题，本行不再使用）。
  formula: string; title?: string; content: HelpSection[]; topic: FormulaTopic; metric?: string; rankPreset?: string
  renderTrial: (doc: ReactNode, sections: HelpSection[]) => ReactNode
}) {
  const { t } = useTranslation()
  const doc = <>
    <section className="algorithm-formula-examples__section"><h3>{t('recommend.formulaExamples.currentFormula', { defaultValue: '當前配置公式' })}</h3><p>{formula}</p></section>
    <FormulaTopicContent topic={topic} metric={metric} rankPreset={rankPreset} />
  </>
  return <>{renderTrial(doc, content)}</>
}

/** 候补链：已启用来源的勾选与排序（有序多选，可留空）。全部取消＝不回补、缺口保留。
 *  受控于 Form.Item 注入的 value/onChange，因此能正确触发 onValuesChange（不用 setFieldsValue）。 */
function SlotFallbackPicker({ value, onChange, modes, disabled }: { value?: string[]; onChange?: (next: string[]) => void; modes: Source[]; disabled?: boolean }) {
  const { t } = useTranslation()
  const order = value ?? []
  const options = SOURCE_OPTIONS.filter(option => modes.includes(option.value))
  const labelOf = (source: Source) => t(`recommend.similar.form.source.${source}`, { defaultValue: SOURCE_OPTIONS.find(o => o.value === source)?.label ?? source })
  const toggle = (source: Source, checked: boolean) => onChange?.(checked ? [...order, source] : order.filter(item => item !== source))
  const move = (source: Source, delta: number) => {
    const index = order.indexOf(source)
    const target = index + delta
    if (index < 0 || target < 0 || target >= order.length) return
    const next = [...order]
    const [item] = next.splice(index, 1)
    next.splice(target, 0, item)
    onChange?.(next)
  }
  const idle = options.filter(option => !order.includes(option.value))
  return <div className="traffic-period-layers">
    {options.map(option => {
      const checked = order.includes(option.value)
      const index = order.indexOf(option.value)
      return <div className="traffic-period-layers__row" key={option.value}>
        <span className="traffic-period-layers__index">{checked ? index + 1 : '—'}</span>
        <Checkbox checked={checked} disabled={disabled} onChange={event => toggle(option.value, event.target.checked)}>{labelOf(option.value)}</Checkbox>
        <Button size="small" type="text" disabled={disabled || !checked || index <= 0} aria-label={`${labelOf(option.value)}${t('recommend.trafficCfg.field.period.moveUp', { defaultValue: '上移' })}`} onClick={() => move(option.value, -1)}>{t('recommend.trafficCfg.field.period.moveUp', { defaultValue: '上移' })}</Button>
        <Button size="small" type="text" disabled={disabled || !checked || index >= order.length - 1} aria-label={`${labelOf(option.value)}${t('recommend.trafficCfg.field.period.moveDown', { defaultValue: '下移' })}`} onClick={() => move(option.value, 1)}>{t('recommend.trafficCfg.field.period.moveDown', { defaultValue: '下移' })}</Button>
      </div>
    })}
    {order.length === 0 && <p className="traffic-config__warning">{t('recommend.similar.form.fallbackEmptyWarn', { defaultValue: '候補鏈為空：某位優先來源取不到時不回補，缺口直接保留。' })}</p>}
    {idle.length > 0 && order.length > 0 && <p className="traffic-config__hint">{t('recommend.similar.form.fallbackIdleHint', { defaultValue: '已啟用但不在候補鏈：{{names}}（不會作為候補）。', names: idle.map(option => labelOf(option.value)).join('、') })}</p>}
  </div>
}

/** type17 的独立路由分支：真实读写算法库接口，但不进入旧算法表单分支。 */
export default function SimilarRecommendationConfig({ searchParams }: { searchParams: URLSearchParams }) {
  const navigate = useNavigate()
  const tab: Business = searchParams.get('tab') === 'groupBuy' ? 'groupBuy' : 'delivery'
  const capabilityArea = searchParams.get('area') === 'general' || searchParams.get('area') === 'similar'
  const requestedBusiness = searchParams.get('business')
  const initialBusinessTypes: Business[] = requestedBusiness === 'groupBuy' || requestedBusiness === 'delivery' || requestedBusiness === 'food' || requestedBusiness === 'supermarket'
    ? [requestedBusiness === 'groupBuy' ? 'groupBuy' : 'delivery']
    : [tab]
  const initialBizChannel: BizChannel = requestedBusiness === 'supermarket' ? 'supermarket' : 'food'
  const initialScene = Number(searchParams.get('scene')) || 1
  const listQuery = new URLSearchParams({ type: String(SIMILAR_PREVIEW_TYPE), scene: String(initialScene) })
  if (capabilityArea) {
    listQuery.set('area', 'general')
    listQuery.set('generalTab', searchParams.get('generalTab') === 'global' ? 'global' : 'recommendation')
  }
  else listQuery.set('tab', tab)
  if (capabilityArea && (requestedBusiness === 'groupBuy' || requestedBusiness === 'delivery' || requestedBusiness === 'food' || requestedBusiness === 'supermarket')) listQuery.set('business', requestedBusiness)
  const listPath = `/promotion-algorithm?${listQuery.toString()}`
  const idParam = searchParams.get('id')
  const readOnly = searchParams.get('mode') === 'detail'
  const handleEdit = () => { const next = new URLSearchParams(searchParams); next.delete('mode'); navigate(`/promotion-algorithm-add?${next}`) }
  return <ConfigForm key={`${capabilityArea ? 'area' : tab}/${idParam ?? 'new'}/${readOnly}/${initialScene}/${initialBizChannel}`} business={tab} initialBusinessTypes={initialBusinessTypes} initialBizChannel={initialBizChannel} initialScene={initialScene} algorithmId={idParam ? Number(idParam) : null}
    readOnly={readOnly} onEdit={handleEdit} onBack={() => navigate(listPath)} />
}

interface Loaded { values: PrototypeValues; name: string; brand: string; updatedBy?: string; updatedAt?: string }

function ConfigForm({ business, initialBusinessTypes, initialBizChannel, initialScene, algorithmId, readOnly, onEdit, onBack }: {
  business: Business; initialBusinessTypes: Business[]; initialBizChannel: BizChannel; initialScene: number; algorithmId: number | null; readOnly: boolean; onEdit: () => void; onBack: () => void
}) {
  const { hasPermission } = useAuth()
  const { t } = useTranslation()
  const [form] = Form.useForm<PrototypeValues>()
  const defaultBusinessTypes = initialBusinessTypes.length ? [...initialBusinessTypes] : [business]
  const initialValues = createPrototypeValues(defaultBusinessTypes, initialScene)
  initialValues.brand = defaultBusinessTypes[0] === 'groupBuy' ? 'mFood' : 'flashBee'
  initialValues.bizChannel = initialBizChannel
  initialValues.businessConfigs.delivery.bizChannel = initialBizChannel
  const [loaded, setLoaded] = useState<Loaded | null>(algorithmId ? null : { values: initialValues, name: '', brand: initialValues.brand })
  const [loadError, setLoadError] = useState('')
  const [revisions, setRevisions] = useState<AlgorithmRevision[]>([])
  const [refs, setRefs] = useState<WaterfallReference[]>([])
  const [currentId, setCurrentId] = useState<number | null>(algorithmId)
  const [loadedSchemaVersion, setLoadedSchemaVersion] = useState(2)
  const [values, setValues] = useState<PrototypeValues>(() => initialValues)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  // 校验问题留在顶部汇总（与投流配置页同构）：可点击定位，模块头同步显示待修正数。
  const [issues, setIssues] = useState<PrototypeIssue[]>([])
  const [expanded, setExpanded] = useState<Record<SectionKey, boolean>>({
    basic: true, availability: true, recall: true, labels: true, sources: true, ranking: true, frequency: true, insertStyle: true, scene: true, refs: true,
  })
  // 场景 4/5/6 的专属策略/触发覆盖草稿（schema 驱动）；场景 1 沿用表单富配置。
  const [sceneDraft, setSceneDraft] = useState<Record<string, string | number | boolean | string[]>>({})
  const sceneKey = sceneByCode(values.scene)?.key
  const canCreate = hasPermission('promotion-algorithm:create')
  const canEdit = hasPermission('promotion-algorithm:edit')
  const canModify = currentId ? canEdit : canCreate
  const disabled = readOnly || !canModify || !loaded
  const targetLocked = currentId != null && !!loaded?.values.businessTypes.includes('groupBuy')
  const isGroupBuy = values.business === 'groupBuy'
  const isProduct = isGroupBuy && values.targetType === 2
  const sourceOptions = SOURCE_OPTIONS.filter(option => values.modes.includes(option.value))
  const { policy } = useTagDecayPolicy()
  // v3 已无全局层：原型试算按业务线取对应频道（团购到店→3，其余按美食外卖→1）。
  const decay = resolveTagDecayValues(policy, values.business === 'groupBuy' ? 3 : 1)
  // 恢复原有试算字段映射；只传入配置，不把弹层内调整回写正式表单。
  const trialValues = useMemo<Partial<TrafficAlgorithmValues>>(() => ({
    similarityMetric: values.metric,
    userPreferenceMinScore: values.userMinimum, merchantPreferenceMinScore: values.merchantMinimum,
    rankPreset: values.rankPreset, rankFactors: values.factors, rankTieBreak: values.tieBreak,
    merchantDecayDays: decay.merchantDecayDays, merchantDecayPoints: decay.merchantDecayPoints,
    merchantTagIdleClearDays: decay.merchantTagIdleClearDays,
    userDecayDays: decay.userDecayDays, userDecayPoints: decay.userDecayPoints,
    userTagIdleClearDays: decay.userTagIdleClearDays,
    // 召回范围与可用性：复用投流 RecallPoolTrial 时按投流字段名映射（区域/时段/补齐层/商家门槛/售罄过滤）。
    coldStartRegionScope: values.regionScope,
    mealPeriodPriorityEnabled: values.timeSlotEnabled,
    mealPeriodFallbackLayers: values.mealPeriodFallbackLayers,
    soldOutFilterEnabled: values.soldOutFilterEnabled,
  }), [values.metric, values.userMinimum, values.merchantMinimum, values.rankPreset, values.factors, values.tieBreak, decay,
    values.regionScope, values.timeSlotEnabled, values.mealPeriodFallbackLayers, values.soldOutFilterEnabled])

  useEffect(() => {
    if (!algorithmId) return
    let active = true
    setLoadError('')
    Promise.all([fetchAdAlgorithmDetail(algorithmId), fetchAdAlgorithmRevisions(algorithmId).catch(() => [] as AlgorithmRevision[])])
      .then(([detail, revisionList]) => {
        if (!active) return
        if (detail.algoType !== SIMILAR_PREVIEW_TYPE) throw new Error(t('recommend.similar.form.notSimilarType', { defaultValue: '當前記錄不是全域相似策略算法' }))
        const parsed = detail.params ? JSON.parse(detail.params) : {}
        setLoadedSchemaVersion(parsed.schemaVersion === 1 ? 1 : 2)
        const formValues = { ...readSimilarParams(parsed, business), name: detail.algoName, brand: detail.brand ?? '' }
        setLoaded({ values: formValues, name: detail.algoName, brand: detail.brand ?? '', updatedBy: detail.updatedBy, updatedAt: detail.updatedAt })
        setRevisions(revisionList)
      })
      .catch(error => { if (active) setLoadError(error instanceof Error ? error.message : t('recommend.similar.form.loadFailed', { defaultValue: '加載失敗' })) })
    return () => { active = false }
  }, [algorithmId, business, t])

  useEffect(() => {
    if (!loaded) return
    form.setFieldsValue(loaded.values)
    setValues(loaded.values)
  }, [loaded, form])

  // 详情页展示场景引用：删除保护同源于服务端，此处仅供预览。
  useEffect(() => {
    if (!readOnly || !algorithmId) return
    let active = true
    fetchAlgorithmWaterfallReferences(algorithmId).then(list => { if (active) setRefs(list) }).catch(() => { if (active) setRefs([]) })
    return () => { active = false }
  }, [readOnly, algorithmId])

  // 切换场景时重置专属草稿为注册表预设（场景 1 不使用草稿）。
  useEffect(() => {
    const key = sceneByCode(values.scene)?.key
    const init: Record<string, string | number | boolean | string[]> = {}
    for (const field of [...(SCENE_STRATEGY[key!] ?? []), ...(SCENE_OVERRIDES[key!]?.fields ?? [])]) init[field.key] = field.defaultValue
    setSceneDraft(init)
  }, [values.scene])

  const collectCurrentValues = (): PrototypeValues => {
    const formValues = form.getFieldsValue(true)
    const businessTypes = formValues.businessTypes?.length ? formValues.businessTypes : values.businessTypes
    const activeBusiness = businessTypes.includes(values.business) ? values.business : businessTypes[0]
    const merged: PrototypeValues = {
      ...values, ...formValues, businessConfigs: values.businessConfigs, businessTypes, business: activeBusiness, tagDecayPolicy: TAG_DECAY_POLICY,
    }
    return updateBusinessConfig(merged, activeBusiness, extractBusinessConfig(merged, activeBusiness))
  }

  const handleChange = (changed: Partial<PrototypeValues>, next: PrototypeValues) => {
    const businessTypes = next.businessTypes?.length ? next.businessTypes : values.businessTypes
    const activeBusiness = businessTypes.includes(values.business) ? values.business : businessTypes[0]
    let updated: PrototypeValues = { ...values, ...next, businessConfigs: values.businessConfigs, business: activeBusiness, businessTypes, tagDecayPolicy: TAG_DECAY_POLICY }
    const nextModes = changed.modes
    if (nextModes?.length) {
      if (!nextModes.includes(next.slot1)) updated.slot1 = nextModes[0]
      if (!nextModes.includes(next.slot2)) updated.slot2 = nextModes[0]
      // 候补链只剔除已取消启用的来源，其余顺序保持用户已排好的结果；新增启用不自动追加（界面有提示）。
      updated.slotFallbackOrder = (next.slotFallbackOrder ?? []).filter(source => (nextModes as string[]).includes(source))
      form.setFieldsValue({ slot1: updated.slot1, slot2: updated.slot2, slotFallbackOrder: updated.slotFallbackOrder })
    }
    if (changed.targetType && activeBusiness === 'groupBuy') {
      updated.categoryAnchor = updated.targetType === 2 ? 'product' : 'merchant'
      if (updated.targetType === 2) updated.soldOutFilterEnabled = true
      updated = updateBusinessConfig(updated, 'groupBuy', extractBusinessConfig(updated, 'groupBuy'))
    }
    updated = updateBusinessConfig(updated, activeBusiness, extractBusinessConfig(updated, activeBusiness))
    if (activeBusiness !== values.business) form.setFieldsValue(applyBusinessConfig(updated, activeBusiness, updated.businessConfigs[activeBusiness]))
    setValues(updated)
    setDirty(true)
    setIssues(prev => prev.filter(issue => !(issue.name in changed) || (issue.business && issue.business !== activeBusiness)))
    form.setFields((Object.keys(changed) as (keyof PrototypeValues)[]).map(name => ({ name, errors: [] })))
  }

  const handleTargetTypeChange = (targetType: 1 | 2) => {
    if (targetLocked) return
    const config: BusinessConfigValues = {
      ...values.businessConfigs.groupBuy, targetType,
      categoryAnchor: targetType === 2 ? 'product' : 'merchant',
      soldOutFilterEnabled: targetType === 2 ? true : values.businessConfigs.groupBuy.soldOutFilterEnabled,
    }
    const updated = updateBusinessConfig(values, 'groupBuy', config)
    if (values.business === 'groupBuy') form.setFieldsValue(applyBusinessConfig(updated, 'groupBuy', config))
    setValues(updated)
    setDirty(true)
  }

  const handleBusinessChannelChange = (channel: BusinessChannel) => {
    const current = collectCurrentValues()
    const nextBusiness: Business = channel === 'groupBuy' ? 'groupBuy' : 'delivery'
    const config: BusinessConfigValues = channel === 'groupBuy'
      ? current.businessConfigs.groupBuy
      : { ...current.businessConfigs.delivery, bizChannel: channel }
    const updated = updateBusinessConfig(current, nextBusiness, config)
    const next = applyBusinessConfig(updated, nextBusiness, config)
    next.businessTypes = [nextBusiness]
    setValues(next)
    form.setFieldsValue(next)
    setDirty(true)
  }
  const handleNavigate = (section: SectionKey) => {
    setExpanded(prev => ({ ...prev, [section]: true }))
    requestAnimationFrame(() => {
      const heading = document.getElementById(`similar-heading-${section}`)
      heading?.scrollIntoView?.({ behavior: 'smooth', block: 'start' })
      heading?.focus({ preventScroll: true })
    })
  }
  const handleLocateField = (issue: PrototypeIssue) => {
    setExpanded(prev => ({ ...prev, [sectionOfField(issue.name)]: true }))
    requestAnimationFrame(() => {
      // 业务线/场景/标签策略等由页签或全局策略决定的项无表单控件，定位失败时静默忽略。
      try { form.scrollToField(issue.name, { behavior: 'smooth', block: 'center' }) } catch { /* 无对应控件 */ }
      form.getFieldInstance(issue.name)?.focus?.()
    })
  }
  const handleBack = () => {
    if (!dirty) { onBack(); return }
    Modal.confirm({ className: 'custom-confirm-modal', icon: <div className="confirm-icon-wrapper confirm-icon-wrapper--danger"><span className="confirm-icon-text">!</span></div>,
      title: t('recommend.similar.form.discardTitle', { defaultValue: '放棄尚未保存的變更？' }), content: t('recommend.similar.form.discardContent', { defaultValue: '離開將放棄本頁未保存的調整，已保存的算法與版本不受影響。' }),
      okText: t('recommend.similar.form.discardOk', { defaultValue: '放棄變更' }), cancelText: t('recommend.similar.form.discardCancel', { defaultValue: '繼續編輯' }), okButtonProps: { danger: true }, onOk: onBack })
  }
  const handleSave = async () => {
    if (disabled) return
    const current = collectCurrentValues()
    const issues = validatePrototype(current)
    setIssues(issues)
    form.setFields(issues.filter(issue => !issue.business || issue.business === current.business).map(issue => ({ name: issue.name, errors: [issue.message] })))
    if (issues.length) { message.warning(issues[0].message); handleLocateField(issues[0]); return }
    if (current.scene !== 1) { message.warning(t('recommend.similar.form.scenePendingSave', { defaultValue: '該場景算法的保存待後端場景協議（遷移 340／協議 v2）就緒；當前為配置預覽。' })); return }
    setSaving(true)
    try {
      const payload = {
        algoName: current.name.trim(), algoType: SIMILAR_PREVIEW_TYPE, brand: appTypeToBrand(brandToAppType(current.brand)),
        params: serializeSimilarParamsForBusinesses(current, current.businessTypes),
      }
      const scopeChanged = currentId != null && JSON.stringify(current.businessTypes) !== JSON.stringify(loaded?.values.businessTypes)
      const basicChanged = currentId != null && (current.name !== loaded?.values.name || current.brand !== loaded?.values.brand || current.scene !== loaded?.values.scene)
      const saved = !currentId ? await createAdAlgorithm(payload)
        : loadedSchemaVersion === 1 || scopeChanged || basicChanged ? await updateAdAlgorithm(currentId, payload)
          : await updateAdAlgorithmBusinessConfig(currentId, {
            businessType: current.business === 'groupBuy' ? 2 : 1,
            expectedUpdatedAt: loaded?.updatedAt ?? null,
            config: serializeBusinessConfigForSave(current, current.business),
          })
      if (!saved.id) throw new Error(t('recommend.similar.form.saveFailed', { defaultValue: '保存失敗，請檢查配置' }))
      const savedValues = saved.params ? readSimilarParams(JSON.parse(saved.params), current.business) : current
      savedValues.name = saved.algoName ?? current.name
      savedValues.brand = saved.brand ?? current.brand
      setCurrentId(saved.id)
      setLoadedSchemaVersion(2)
      setValues(savedValues)
      form.setFieldsValue(savedValues)
      setLoaded(prev => prev ? { ...prev, name: savedValues.name, brand: savedValues.brand, values: savedValues, updatedAt: saved.updatedAt } : prev)
      setDirty(false)
      setIssues([])
      message.success(currentId
        ? t('recommend.similar.form.updatedNeedPublish', { defaultValue: '算法已更新；綁定仍引用舊版本，需發布新版本並顯式升級' })
        : t('recommend.similar.form.createdNeedRevision', { defaultValue: '算法已新增；發布版本後才可被瀑布流引用' }))
    } catch (error) {
      message.error(error instanceof Error ? error.message : t('recommend.similar.form.saveFailed', { defaultValue: '保存失敗，請檢查配置' }))
    } finally {
      setSaving(false)
    }
  }
  const handlePublish = async () => {
    if (!currentId || !canEdit) return
    try {
      const published = await publishAdAlgorithmRevision(currentId, { expectedRevision: revisions[0]?.revision ?? 0 })
      setRevisions(prev => [published, ...prev])
      message.success(t('recommend.similar.form.publishedRevision', { revision: published.revision, defaultValue: `已發布版本 V${published.revision}；瀑布流綁定需顯式選擇該版本` }))
    } catch (error) {
      message.error(error instanceof Error ? error.message : t('recommend.similar.form.publishFailed', { defaultValue: '發布失敗' }))
    }
  }
  const number = (name: NumericField, hidden = false) => {
    const { label, unit, min, max } = NUMBER_FIELDS[name]
    const product = values.targetType === 2
    const dynamicLabel = product && name === 'merchantMinimum' ? '商品標籤最低有效分'
      : product && name === 'threshold' ? '商品相似度門檻'
      : product && name === 'count' ? '每次推薦商品數'
      : product && name === 'merchantFreqHours' ? '同商品統計窗口'
      : product && name === 'merchantFreqTimes' ? '同商品最多展示' : label
    // 单位走 suffix 置于输入框后方：标签不再包含（单），避免被固定列宽裁切。
    // 所有数字参数均不得为空（validatePrototype 同步重验），统一标必填星号。
    // 标签/单位走动态键映射（与投流 field.* 同族口径）：locale 缺译文时回落繁中常量，界面不断档。
    return <Form.Item key={name} name={name} label={product ? dynamicLabel : t(`recommend.similar.form.field.${name}`, { defaultValue: label })} hidden={hidden} layout="horizontal" required>
      <InputNumber min={min} max={max} precision={numberPrecision(name)} suffix={unit ? <span className="traffic-config__unit">{t(`recommend.similar.form.unit.${unit}`, { defaultValue: unit })}</span> : undefined} />
    </Form.Item>
  }
  // 页头主标题只保留操作词；场景名移入副题并带磁铁图标（沿用原引擎名副题格式，各场景全局统一）。
  // 场景名与下拉选项一律走 nameOpt/fillOpt/insertStyleOpt 新键：旧键（scene.name.* / form.fill.* / form.insertStyle.*）
  // 在繁中包里缺失但英文包有值，繁中界面会回退成英文（Adjacent time slots / Fade in…）。第二阶段补齐语言包后再回收旧键。
  const sceneName = t(`recommend.similar.scene.nameOpt.${values.scene}`, { defaultValue: sceneByCode(values.scene)?.name ?? SIMILAR_ALGO_NAME })
  const title = readOnly ? t('recommend.similar.form.titleDetail', { defaultValue: '算法詳情' }) : currentId ? t('recommend.similar.form.titleEdit', { defaultValue: '編輯算法' }) : t('recommend.similar.form.titleCreate', { defaultValue: '新增算法' })
  const subtitle = <><SimilarEngineIcon /> {sceneName}</>
  // 同分决胜完全复用投流单一真源词表与联动显示：自定义模式仅可选已勾因子映射＋随机＋热度（同投流口径）；
  // 两模式均剔除与主排序同轴的死选项（匹配优先×匹配分高者优先等，同分后比同轴永远打不平）；
  // 稳定商家 ID 不作选项——决胜仍同分时按商家 ID 确定性兜底（问号内说明）。
  const deadTies = deadTieBreaks(values.rankPreset, values.factors ?? [])
  const insertTieOptions = values.rankPreset === 'custom'
    ? RANK_TIE_BREAK_OPTIONS.filter(o => {
      // RANK_TIE_TO_FACTOR 是投流侧的单一真源（Record<string, string>），在本表单要收到 Factor 才能与已勾因子比对。
      const factor = RANK_TIE_TO_FACTOR[o.value] as Factor | undefined
      return (o.value === 'random' || o.value === 'tagHeat' || (factor !== undefined && (values.factors ?? []).includes(factor))) && !deadTies.includes(o.value)
    })
    : RANK_TIE_BREAK_OPTIONS.filter(o => !deadTies.includes(o.value))
  useEffect(() => {
    if (!insertTieOptions.some(o => o.value === values.tieBreak)) {
      // 选项值来自共享词表（string），回写表单时收到 TieBreak 结合类型，不靠默认值兼容。
      form.setFieldsValue({ tieBreak: ((insertTieOptions.find(o => o.value === 'quality') ?? insertTieOptions[0])?.value ?? 'quality') as TieBreak })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [values.rankPreset, values.tieBreak, values.factors, form])
  // 场景 4/5/6 专属字段渲染器（schema 驱动，与绑定区同口径）。
  const renderSceneField = (field: OverrideField) => {
    const fid = `scene-${field.key}`
    const hidden = field.dependsOn ? sceneDraft[field.dependsOn.key] !== field.dependsOn.equals : false
    const val = sceneDraft[field.key]
    const set = (next: string | number | boolean | string[]) => setSceneDraft(prev => ({ ...prev, [field.key]: next }))
    let control
    if (field.kind === 'select') control = <Select id={fid} disabled={disabled} value={val as string | number} onChange={set} options={field.options} />
    else if (field.kind === 'multi') control = <Select id={fid} mode="multiple" disabled={disabled} value={(val as string[]) ?? []} onChange={set} options={field.options} />
    else if (field.kind === 'number') control = <InputNumber id={fid} disabled={disabled} min={field.min} max={field.max} precision={field.precision ?? 0} value={val as number}
      suffix={field.unit ? <span className="traffic-config__unit">{field.unit}</span> : undefined} onChange={next => { if (next != null) set(next) }} />
    else control = <Switch id={fid} disabled={disabled} checked={val === true} onChange={set} checkedChildren={t('recommend.trafficCfg.on', { defaultValue: '開啟' })} unCheckedChildren={t('recommend.trafficCfg.off', { defaultValue: '關閉' })} />
    return <div key={field.key} className="scene-override-field" hidden={hidden}><label htmlFor={fid}>{t(`recommend.similar.form.sceneField.${field.key}`, { defaultValue: field.label })}</label>{control}</div>
  }

  if (loadError) return <div className="content-area"><Result status="warning" title={t('recommend.similar.form.loadFailed', { defaultValue: '加載失敗' })} subTitle={loadError}
    extra={<Button onClick={onBack}>{t('recommend.similar.form.backToList', { defaultValue: '返回列表' })}</Button>} /></div>
  if (!loaded) return <div className="content-area"><Spin style={{ minHeight: 400, display: 'flex', alignItems: 'center', justifyContent: 'center' }} /></div>

  // ── 顶部概览与导航（与投流配置页同构）：模块顺序、导航按钮与错误汇总共用同一份分组定义 ──
  const amount = (value: number | null | undefined) => value == null ? t('recommend.trafficCfg.pending', { defaultValue: '待配置' }) : String(value)
  const businessLabels = values.businessTypes.map(item => item === 'groupBuy' ? t('algorithm.bizGroupBuy', { defaultValue: '團購到店' }) : t('algorithm.bizDelivery', { defaultValue: '外賣到家' })).join('、')
  const metricLabel = values.metric === 'weightedJaccard' ? t('recommend.similar.form.metricJaccard', { defaultValue: '加權 Jaccard' }) : t('recommend.similar.form.metricCosine', { defaultValue: '余弦相似度' })
  const modeLabels = values.modes.map(mode => sourceLabelFor(mode, values.targetType)).join('、')
  const errorCountOf = (section: SectionKey) => issues.filter(issue => sectionOfField(issue.name) === section && (!issue.business || issue.business === values.business)).length
  // 概覽卡的補齊層摘要：當前時段（固定首位）→ 已勾可配層（按順序）→ 全時段（固定層）。
  const layerLabels = [...values.mealPeriodFallbackLayers, 'any'].map(layer => t(`recommend.trafficCfg.opt.mealPeriodFallback.${layer}`, { defaultValue: layer === 'secondary' ? '輔營時段' : layer === 'adjacent' ? '相鄰時段' : '全時段' })).join(' → ')
  const fallbackLabels = values.slotFallbackOrder.length
    ? values.slotFallbackOrder.map(source => sourceLabelFor(source as Source, values.targetType)).join(' → ')
    : t('recommend.similar.form.fallbackNone', { defaultValue: '不回補（缺口保留）' })
  // 時段與候補：復用投流 MealPeriodLayerPicker（只讀 mealPeriodFallbackLayers，寫回同一表單字段）。
  const periodValues = { mealPeriodFallbackLayers: values.mealPeriodFallbackLayers } as Partial<TrafficAlgorithmValues>
  const sectionList: { key: SectionKey; title: string; icon: ReactNode; tone: 'info' | 'strategy' }[] = [
    { key: 'basic', title: t('recommend.similar.form.basic', { defaultValue: '基礎信息' }), icon: <AppstoreOutlined />, tone: 'info' },
    { key: 'availability', title: t('recommend.similar.form.availabilityTitle', { defaultValue: '基礎與可用性' }), icon: <ShopOutlined />, tone: 'strategy' },
    { key: 'recall', title: t('recommend.similar.form.recall', { defaultValue: '召回範圍' }), icon: <EnvironmentOutlined />, tone: 'strategy' },
    { key: 'labels', title: t('recommend.similar.form.labelsTitleOpt', { defaultValue: '標籤與偏好門檻' }), icon: <AimOutlined />, tone: 'strategy' },
    ...(values.scene === 1 ? [
      { key: 'sources' as const, title: t('recommend.similar.form.sourcesTitleOpt', { defaultValue: '推薦來源與門檻' }), icon: <ApartmentOutlined />, tone: 'strategy' as const },
      { key: 'ranking' as const, title: t('recommend.similar.form.rankingTitle', { defaultValue: '排序規則' }), icon: <SortDescendingOutlined />, tone: 'strategy' as const },
      { key: 'frequency' as const, title: t('recommend.similar.form.frequencyTitle', { defaultValue: '頻控' }), icon: <FieldTimeOutlined />, tone: 'strategy' as const },
      { key: 'insertStyle' as const, title: t('recommend.similar.form.insertStyleTitle', { defaultValue: '插入樣式' }), icon: <PictureOutlined />, tone: 'strategy' as const },
    ] : [{ key: 'scene' as const, title: t('recommend.similar.form.sceneStrategyTitle', { defaultValue: '推薦策略與排序（場景專屬）' }), icon: <ApartmentOutlined />, tone: 'strategy' as const }]),
    ...(readOnly && currentId != null ? [{ key: 'refs' as const, title: t('recommend.similar.form.refsTitle', { defaultValue: '場景引用' }), icon: <AppstoreOutlined />, tone: 'info' as const }] : []),
  ]
  // 模块统一外观：可折叠（不卸载字段）、带图标与锚点；错误计数与投流同款显示在标题行，help 紧随其后。
  const sectionProps = (key: SectionKey, help?: ReactNode) => {
    const section = sectionList.find(item => item.key === key)
    return {
      title: section?.title ?? '', icon: section?.icon, tone: section?.tone ?? 'strategy' as const, readOnly,
      expanded: expanded[key], headingId: `similar-heading-${key}`, bodyId: `similar-body-${key}`,
      onExpandedChange: (open: boolean) => setExpanded(prev => ({ ...prev, [key]: open })),
      extra: <>{errorCountOf(key) > 0 && <span className="traffic-config__error-count">{errorCountOf(key)} 項待修正</span>}{help}</>,
    }
  }
  const businessTitle = (item: Business, config: BusinessConfigValues) => item === 'delivery'
    ? `${t('algorithm.bizDelivery', { defaultValue: '外賣到家' })} · ${config.bizChannel === 'supermarket' ? t('recommend.similar.form.bizSupermarket', { defaultValue: '超市百貨' }) : t('recommend.similar.form.bizFood', { defaultValue: '美食外賣' })}`
    : `${t('algorithm.bizGroupBuy', { defaultValue: '團購到店' })} · ${config.targetType === 2 ? t('algorithm.targetProduct', { defaultValue: '商品' }) : t('algorithm.targetStore', { defaultValue: '門店' })}`

  return <div className={`content-area similar-prototype algorithm-form-page traffic-config${readOnly ? ' algorithm-form-page--detail' : ''}`}>
    {readOnly ? <DetailPageHeader title={title} meta={loaded.name ? `${sceneName} · ${loaded.name}` : sceneName} onBack={handleBack} onEdit={canEdit ? onEdit : undefined} menuKey="promotion-algorithm" />
      : <PrototypeHeader title={title} subtitle={subtitle} onBack={handleBack} />}
    {readOnly && revisions.length > 0 && <Alert className="similar-prototype__notice" type="info" showIcon
      message={t('recommend.similar.form.versionsMessage', { revision: revisions[0].revision, count: revisions.length, createdBy: revisions[0].createdBy ?? '—', defaultValue: `已發布 ${revisions.length} 個不可變版本，最新 V${revisions[0].revision}（${revisions[0].createdBy ?? '—'}）` })}
      description={t('recommend.similar.form.versionsDesc', { defaultValue: '運行側只讀綁定版本；編輯當前參數不會改變已發布版本。' })} />}
    <div className="traffic-config__overview" aria-label={t('recommend.similar.form.overviewAria', { defaultValue: '全域相似配置概覽' })}>
      <div className="traffic-config__overview-title">
        <strong>{t('recommend.similar.form.overview', { defaultValue: '全域相似配置概覽' })}</strong>
        <Tag color="orange">{businessLabels}</Tag>
        <Tag>{sceneName}</Tag>
        <span>{t('recommend.similar.form.overviewNote', { defaultValue: '當前為管理端配置，推薦執行待接入' })}</span>
      </div>
      {values.scene === 1 ? (
        <dl className="traffic-config__summary">
          <div><dt>{t('recommend.similar.form.recall', { defaultValue: '召回範圍' })}</dt><dd>{isProduct ? t('recommend.similar.form.trafficOnlyProduct', { defaultValue: '僅投流商品' }) : t('recommend.similar.form.trafficOnly', { defaultValue: '僅投流商家' })} · {isGroupBuy ? values.groupBuyRegionAreas.map(area => t(`recommend.trafficCfg.groupBuyRegion.${area}`, { defaultValue: GROUP_BUY_REGION_OPTIONS.find(o => o.value === area)?.label ?? area })).join('、') : `${t(`recommend.similar.form.region.${values.regionScope}`, { defaultValue: REGION_SCOPE_OPTIONS.find(o => o.value === values.regionScope)?.label })} · ${values.timeSlotEnabled ? `${t('recommend.similar.form.timeSlot', { defaultValue: '當前時段優先' })}（${layerLabels}）` : t('recommend.similar.form.timeSlotOff', { defaultValue: '時段優先關閉' })}`}</dd></div>
          <div><dt>{t('recommend.similar.form.tagThreshold', { defaultValue: '標籤門檻' })}</dt><dd>{isProduct ? t('recommend.similar.form.fixedStatsProduct', { defaultValue: '商品標籤統計範圍' }) : t('recommend.similar.form.fixedStatsMerchant', { defaultValue: '商家標籤統計範圍' })} {t('recommend.trafficCfg.allHistory', { defaultValue: '全部歷史' })} · {isProduct ? '商品' : '商家'} ≥ {amount(values.merchantMinimum)} 分 / 用戶 ≥ {amount(values.userMinimum)} 分</dd></div>
          {/* 概览与面板同步：两路相似来源都未启用时，相似度算法面板已隐藏，摘要行一并隐藏。 */}
          {(values.modes.includes('merchantSimilar') || values.modes.includes('userSimilar')) && <div><dt>{t('recommend.similar.form.similarityOverviewTitle', { defaultValue: '相似度算法（兩路共用）' })}</dt><dd>{metricLabel}{values.modes.includes('merchantSimilar') && ` · ${isProduct ? '商品' : '商家'}門檻 ${amount(values.threshold)}%`}{values.modes.includes('userSimilar') && ` · 用戶門檻 ${amount(values.userThreshold)}%`}</dd></div>}
          <div><dt>{t('recommend.similar.form.fieldModes', { defaultValue: '推薦模式' })}</dt><dd>{modeLabels} · 每次 {amount(values.count)} {isProduct ? '個' : '家'} · {values.triggerMode === 'dwell' ? `${t('recommend.similar.form.triggerDwell', { defaultValue: '停留達標後，返回時展示' })}（${amount(values.dwellSeconds)} 秒）` : t('recommend.similar.form.triggerInstant', { defaultValue: '無停留門檻，返回時展示' })}</dd></div>
          <div><dt>{t('recommend.similar.form.fallbackTitle', { defaultValue: '候補順序' })}</dt><dd>{fallbackLabels}</dd></div>
          <div><dt>{t('recommend.similar.form.frequencyTitle', { defaultValue: '頻控' })}</dt><dd>{values.dailyMode === 'limited' ? `單用戶每日 ${amount(values.dailyLimit)} 次` : t('recommend.similar.form.dailyUnlimited', { defaultValue: '不限制業務次數' })} · {isProduct ? '同商品' : '同店'} {amount(values.merchantFreqHours)} 小時 / {amount(values.merchantFreqTimes)} 次</dd></div>
          <div><dt>{t('recommend.similar.form.rankAndStyle', { defaultValue: '排序與呈現' })}</dt><dd>{t(`recommend.similar.form.rank${values.rankPreset === 'matchFirst' ? 'MatchFirst' : values.rankPreset === 'consumeFirst' ? 'ConsumeFirst' : 'Custom'}`, { defaultValue: values.rankPreset === 'matchFirst' ? '匹配優先' : values.rankPreset === 'consumeFirst' ? '消耗優先（僅投流模式）' : '自定義因子' })}{values.rankPreset === 'custom' && `（${(values.factors ?? []).length} 因子）`} · {t(`recommend.similar.form.insertStyleOpt.${values.insertStyle}`, { defaultValue: INSERT_STYLE_OPTIONS.find(o => o.value === values.insertStyle)?.label })} {amount(values.insertAnimMs)}ms</dd></div>
        </dl>
      ) : (
        <p className="traffic-config__hint">{t('recommend.similar.form.overviewSceneNote', { name: sceneName, defaultValue: '本場景（{{name}}）使用獨立策略與排序；標籤底座仍引用全局衰變規則。' })}</p>
      )}
      <nav className="traffic-config__navigation" aria-label={t('recommend.similar.form.navAria', { defaultValue: '全域相似配置分組導航' })}>
        {sectionList.map(section => <Button key={section.key} size="small" onClick={() => handleNavigate(section.key)}>{section.title}</Button>)}
      </nav>
    </div>

    {issues.length > 0 && (
      <Alert type="error" showIcon className="traffic-config__errors"
        message={t('recommend.similar.form.issuesMessage', { count: issues.length, defaultValue: `有 ${issues.length} 項配置需要修正，點擊可定位` })}
        description={<ul>{issues.map((issue, index) => <li key={`${issue.business ?? 'common'}-${issue.name}-${index}`}><Button type="link" danger onClick={() => handleLocateField(issue)}>{issue.business ? `[${businessTitle(issue.business, values.businessConfigs[issue.business])}] ` : ''}{issue.message}</Button></li>)}</ul>}
      />
    )}

    <Form<PrototypeValues> form={form} layout="vertical" disabled={disabled} initialValues={loaded.values} onValuesChange={handleChange}>
      <AlgorithmSection {...sectionProps('basic', <HelpPopover title={t('recommend.similar.form.basicHelpTitle', { defaultValue: '基礎信息口徑' })} ariaLabel={t('recommend.similar.form.basicHelpAria', { defaultValue: '基礎信息說明' })} content={[
        { label: t('recommend.similar.form.basicItemScope', { defaultValue: '業務與場景' }), body: t('recommend.similar.form.basicBodyScope', { defaultValue: '一條算法記錄僅選擇一個業務頻道：美食外賣、超市百貨或團購到店；團購到店再互斥選擇門店推廣或商品推廣。歸屬場景由能力卡片決定，不在表單內重複展示。' }), tone: 'info' },
        { label: t('recommend.similar.form.basicItemRole', { defaultValue: '算法定位' }), body: t('recommend.similar.form.basicBodyRole', { defaultValue: '本算法不作為可售廣告或基礎坑位算法；各場景的策略／排序／觸發／展示獨立配置，標籤底座共享。' }), tone: 'neutral' },
      ]} />)}>
        <div className="similar-prototype__grid similar-prototype__grid--basic">
          <Form.Item name="name" label={t('recommend.similar.form.name', { defaultValue: '算法名稱' })} rules={[{ required: true, whitespace: true, message: t('recommend.similar.form.nameRequired', { defaultValue: '請填寫算法名稱' }) }, { max: 100, message: t('recommend.similar.form.nameMax', { defaultValue: '名稱最多 100 字' }) }]}><Input maxLength={100} placeholder={t('recommend.similar.form.namePlaceholder', { defaultValue: '例如：漢堡類商家相似推薦' })} /></Form.Item>
          <Form.Item name="brand" label={t('recommend.similar.form.brand', { defaultValue: '所屬品牌' })} rules={[{ required: true, message: t('recommend.similar.form.brandRequired', { defaultValue: '請選擇品牌' }) }]}><Select options={BRAND_OPTIONS} disabled={disabled || currentId != null} /></Form.Item>
          <Form.Item label={t('recommend.similar.form.businessChannel', { defaultValue: '業務頻道' })} required style={{ gridColumn: '1 / -1' }}>
            <div className="similar-channel-fields">
              <Radio.Group value={businessChannelOf(values)} disabled={disabled} onChange={event => handleBusinessChannelChange(event.target.value as BusinessChannel)}>
                <Radio.Button value="food">{t('recommend.similar.form.bizFood', { defaultValue: '美食外賣' })}</Radio.Button>
                <Radio.Button value="supermarket">{t('recommend.similar.form.bizSupermarket', { defaultValue: '超市百貨' })}</Radio.Button>
                <Radio.Button value="groupBuy">{t('algorithm.bizGroupBuy', { defaultValue: '團購到店' })}</Radio.Button>
              </Radio.Group>
              {values.business === 'groupBuy' && <Radio.Group value={values.targetType} disabled={disabled || targetLocked} onChange={event => handleTargetTypeChange(event.target.value as 1 | 2)}>
                <Radio.Button value={1}>{t('recommend.similar.form.targetStorePromotion', { defaultValue: '門店推廣' })}</Radio.Button><Radio.Button value={2}>{t('recommend.similar.form.targetProductPromotion', { defaultValue: '商品推廣' })}</Radio.Button>
              </Radio.Group>}
              {values.business === 'groupBuy' && targetLocked && <span className="traffic-config__hint">{t('recommend.similar.form.targetLockedHint', { defaultValue: '推廣對象首次保存後鎖定；如需切換，請新建算法。' })}</span>}
            </div>
          </Form.Item>
        </div>
      </AlgorithmSection>
      <>
      {/* 基礎與可用性：商家狀態與資質由本算法自行裁決——候選池不限于投流商家（瀑布流綁定可選自然模式），不能依賴投流算法的資格配置。 */}
      <AlgorithmSection {...sectionProps('availability')}>
        <p className="traffic-config__hint">{isProduct ? t('recommend.similar.form.productAvailabilityHint', { defaultValue: '僅正常銷售商品可進入候選；至少一家適用門店營業中且位於已選區域。' }) : isGroupBuy ? t('recommend.similar.form.groupBuyAvailabilityHint', { defaultValue: '僅營業中門店可進入候選；休息、爆單與打烊狀態由平台統一排除。' }) : t('recommend.similar.form.availabilityHint', { defaultValue: '配送、接單與商品可購買由推薦執行服務校驗。' })}</p>
        <div className="traffic-config__grid">
          <ConfigPanel span={8} caption={isProduct ? t('recommend.similar.form.productQualificationTitle', { defaultValue: '商品與適用門店資格' }) : t('recommend.merchantQualificationTitle', { defaultValue: '商家資格與展示狀態' })}>
            {isGroupBuy ? <div className="merchant-status" data-testid="algorithm-merchant-status">
              <div className="merchant-status__group"><div className="merchant-status__head"><span className="merchant-status__title">{isProduct ? t('recommend.trafficCfg.productNormalSale', { defaultValue: '正常銷售' }) : t('recommend.statusOpen', { defaultValue: '營業中' })}</span><Tag color="green">{t('recommend.similar.form.platformLocked', { defaultValue: '平台統一裁決 · 固定開啟' })}</Tag></div>
                <div className="merchant-status__locked-list">
                  {(isProduct ? [t('recommend.similar.form.productDelisted', { defaultValue: '已下架' }), t('recommend.similar.form.productSoldOut', { defaultValue: '已售罄' }), t('recommend.similar.form.productNotOnSale', { defaultValue: '未在銷售時間窗' })] : [t('recommend.statusPendingSign', { defaultValue: '待簽約' }), t('recommend.statusDelisted', { defaultValue: '已下架' }), t('recommend.statusRest', { defaultValue: '休息中' })]).map(label => <span className="merchant-status__locked-item" key={label}><LockOutlined />{label}</span>)}
                </div>
              </div>
              {isProduct && <p className="traffic-config__hint">{t('recommend.similar.form.productStoreRequirement', { defaultValue: '商品候選必須至少綁定一家營業中且區域合格的適用門店。' })}</p>}
            </div> : <MerchantStatusFields readOnly={readOnly} />}
          </ConfigPanel>
          <ConfigPanel span={4} caption={t('recommend.similar.form.qualificationCaption', { defaultValue: '投放資格與商品檢查' })}>
            <div className="traffic-fields-inline">
              <Form.Item layout="horizontal" name="soldOutFilterEnabled" label={t('recommend.trafficCfg.field.soldOutFilterEnabled', { defaultValue: '售罄與下架過濾' })} valuePropName="checked">
                <Switch checked={isProduct ? true : values.soldOutFilterEnabled} disabled={isProduct} checkedChildren={t('recommend.trafficCfg.on', { defaultValue: '開啟' })} unCheckedChildren={t('recommend.trafficCfg.off', { defaultValue: '關閉' })} />
              </Form.Item>
            </div>
            <p className="traffic-config__hint">{isProduct ? t('recommend.similar.form.productSoldOutLocked', { defaultValue: '商品狀態為硬准入，售罄與下架過濾不允許關閉。' }) : t('recommend.similar.form.qualificationHint', { defaultValue: '本算法獨立裁決候選商家的資格與狀態；不設檢查週期，由執行側即時校驗。' })}</p>
            {!isProduct && !values.soldOutFilterEnabled && <p className="traffic-config__warning">{t('recommend.similar.form.soldOutOffWarning', { defaultValue: '售罄與下架過濾已關閉：可能推薦當前買不到的商家。' })}</p>}
          </ConfigPanel>
        </div>
      </AlgorithmSection>
      {/* 召回范围与投流同构且置首：锚点匹配也得先圈定候选池——先召回、再计分，准入/相似度/排序都只在池内生效。 */}
      <AlgorithmSection {...sectionProps('recall')}>
        <p className="traffic-config__hint">{t('recommend.similar.form.recallIntroShort', { defaultValue: '先召回、再計分：標籤準入、相似度與排序只在候選池內生效。' })}</p>
        <div className="traffic-config__grid">
          {/* 候選池約束鏈：與投流同一公式與試算（复用 recallPool / RecallPoolTrial），五道過濾先於標籤計算。 */}
          <ConfigPanel span={12} caption={t('recommend.similar.form.recallChainCaption', { defaultValue: '候選池約束鏈' })}>
            <p className="traffic-config__hint">{isProduct ? t('recommend.similar.form.productRecallChainHint', { defaultValue: '已購 → 餘量 → 商品可售 → 至少一家適用門店合格 → 澳門／氹仔；被丟棄的商品不進入標籤與相似度計算。' }) : isGroupBuy ? t('recommend.similar.form.groupBuyRecallChainHint', { defaultValue: '已購 → 餘量 → 門店上架／營業 → 商品可售 → 澳門／氹仔；團購不使用外賣餐段。' }) : t('recommend.similar.form.recallChainHint', { defaultValue: '商家資格 → 區域 → 時段分層；被丟棄的商家其標籤完全不參與相似度計算。僅投流候選時另需已購且有余量（由瀑布流綁定的候選範圍決定）。' })}</p>
            {!isGroupBuy && <RecallPoolTrial values={trialValues} />}
          </ConfigPanel>
          <ConfigPanel span={4} caption={isProduct ? t('recommend.similar.form.productScope', { defaultValue: '商品召回範圍' }) : t('recommend.similar.form.merchantScope', { defaultValue: '商家召回範圍' })} help={<HelpPopover title={t('recommend.similar.form.merchantScopeHelpTitle', { defaultValue: '商家召回範圍口徑' })} ariaLabel={t('recommend.similar.form.merchantScopeHelpAria', { defaultValue: '商家召回範圍說明' })} content={[
            { label: t('recommend.similar.form.hCurrent', { defaultValue: '當前口徑' }), body: t('recommend.similar.form.merchantScopeBody1', { defaultValue: '本算法只在「已購投流的商家」池內以錨點商家做相似召回；未購投流商家即使相似度再高也不進入本算法候補，不佔用推薦數量額度。' }), tone: 'info' },
            { label: t('recommend.similar.form.hAnchor', { defaultValue: '錨點約束' }), body: t('recommend.similar.form.merchantScopeBody2', { defaultValue: '召回以被點擊商家為錨點做 I2I／用戶協同擴展；錨點商家自身不作為推薦結果回插，跨位按商家 ID 去重。' }), tone: 'neutral' },
            { label: t('recommend.similar.form.hRoadmap', { defaultValue: '開放路線' }), body: t('recommend.similar.form.merchantScopeBody3', { defaultValue: '人氣商家、銷量前 X 商家等其它召回類型將基於實際需求陸續開放選項；每開放一檔都需先定義其計費與坑位契約。' }), tone: 'warn' },
          ]} />}>
            <div className="traffic-fields-inline">
              <Form.Item layout="horizontal" label={t('recommend.similar.form.merchantScope', { defaultValue: '商家召回範圍' })} required><Select value={t('recommend.similar.form.trafficOnly', { defaultValue: '僅投流商家' })} disabled options={[{ value: '僅投流商家', label: t('recommend.similar.form.trafficOnly', { defaultValue: '僅投流商家' }) }]} /></Form.Item>
            </div>
            <p className="traffic-config__hint">{isProduct ? t('recommend.similar.form.productScopeFixedShort', { defaultValue: '固定口徑：僅召回已購投流的商品。' }) : t('recommend.similar.form.merchantScopeFixedShort', { defaultValue: '固定口徑：僅召回已購投流的商家。' })}</p>
          </ConfigPanel>
          {isGroupBuy ? <ConfigPanel span={8} caption={t('recommend.trafficCfg.field.groupBuyRegionAreas', { defaultValue: '召回區域' })} help={<HelpPopover title={t('recommend.similar.form.groupBuyRegionHelpTitle', { defaultValue: '團購召回區域' })} ariaLabel={t('recommend.similar.form.groupBuyRegionHelpAria', { defaultValue: '團購召回區域說明' })} content={[
            { label: t('recommend.similar.form.groupBuyRegionFixed', { defaultValue: '固定域' }), body: t('recommend.similar.form.groupBuyRegionFixedBody', { defaultValue: '團購召回僅覆蓋澳門與氹仔；可選擇其中一個或兩個，不能留空。' }), tone: 'info' },
            { label: t('recommend.similar.form.groupBuyNoTimeSlot', { defaultValue: '無時段優先' }), body: t('recommend.similar.form.groupBuyNoTimeSlotBody', { defaultValue: '團購到店不使用外賣餐段與當前時段優先，僅按區域與商品／門店資格召回。' }), tone: 'warn' },
          ]} />}>
            <Form.Item name="groupBuyRegionAreas" label={t('recommend.trafficCfg.field.groupBuyRegionAreas', { defaultValue: '召回區域' })} rules={[{ required: true, message: t('recommend.trafficCfg.field.groupBuyRegionRequired', { defaultValue: '至少選擇一個召回區域' }) }]}>
              <Select mode="multiple" options={GROUP_BUY_REGION_OPTIONS} />
            </Form.Item>
            <p className="traffic-config__hint">{t('recommend.similar.form.groupBuyRegionHint', { defaultValue: '僅召回已選區域；距離只參與排序，不作硬邊界。' })}</p>
          </ConfigPanel> : <>
          <ConfigPanel span={4} caption={t('recommend.similar.form.regionScope', { defaultValue: '區域召回範圍' })} help={<HelpPopover title={t('recommend.similar.form.regionScopeHelpTitle', { defaultValue: '區域召回範圍口徑' })} ariaLabel={t('recommend.similar.form.regionScopeHelpAria', { defaultValue: '區域召回範圍說明' })} content={[
            { label: t('recommend.similar.form.hDelivery', { defaultValue: '配送範圍內' }), body: t('recommend.similar.form.regionScopeBody1', { defaultValue: '以調度系統當前配置的配送範圍為召回邊界，I2I 與用戶協同兩路候補池都受其約束；該範圍由調度側維護，商家縮圈（縮小配送範圍）時可召回商家隨之減少，請留意配送範圍變更對候補池量的影響。' }), tone: 'info' },
            { label: t('recommend.similar.form.hTradeArea', { defaultValue: '用戶所在商圈' }), body: t('recommend.similar.form.regionScopeBody2', { defaultValue: '始終取「用戶所在商圈」與「當前可配送範圍」的交集；縮圈時不以求圈方式繞過配送限制，不足交瀑布流兜底。' }), tone: 'neutral' },
            { label: t('recommend.similar.form.hAnchorRel', { defaultValue: '與錨點的關係' }), body: t('recommend.similar.form.regionScopeBody3', { defaultValue: '區域範圍先於相似度生效：錨點商家再相似，候補不在範圍內也不進入本輪名單；範圍內候補再按在售可用性與準入門檻過濾。' }), tone: 'warn' },
            { label: t('recommend.similar.form.hPersist', { defaultValue: '持久化邊界' }), body: t('recommend.similar.form.regionScopeBody4', { defaultValue: '區域／時段召回字段已進入參數協議白名單，隨算法保存下發；執行服務接入前僅作配置真源，實際召回仍按現行邏輯。' }), tone: 'neutral' },
          ]} />}>
            <div className="traffic-fields-inline">
              <Form.Item layout="horizontal" name="regionScope" label={t('recommend.similar.form.regionScope', { defaultValue: '區域召回範圍' })} required><Select options={REGION_SCOPE_OPTIONS.map(o => ({ value: o.value, label: t(`recommend.similar.form.region.${o.value}`, { defaultValue: o.label }) }))} /></Form.Item>
            </div>
            <p className="traffic-config__hint">{t('recommend.similar.form.regionScopeHintShort', { defaultValue: '兩路召回都在該範圍內取候補；不足時不放寬配送限制湊數。' })}</p>
          </ConfigPanel>
          <ConfigPanel span={4} caption={t('recommend.similar.form.timeSlot', { defaultValue: '當前時段優先' })} help={<HelpPopover title={t('recommend.similar.form.timeSlotHelpTitle', { defaultValue: '當前時段優先推薦口徑' })} ariaLabel={t('recommend.similar.form.timeSlotHelpAria', { defaultValue: '當前時段優先說明' })} width={560} maxHeight={420} content={[
            { label: t('recommend.trafficCfg.field.period.helpDefaultTitle', { defaultValue: '默認規則' }), body: t('recommend.trafficCfg.field.period.helpDefaultBody', { defaultValue: '當前時段優先默認開啟：先取當前主營時段的商家，不足才按補齊層順序逐層補。' }), tone: 'info' },
            { label: t('recommend.trafficCfg.field.period.helpLayersTitle', { defaultValue: '補齊層' }), body: t('recommend.trafficCfg.field.period.helpLayersBody', { defaultValue: '輔營時段（商家輔營時段含當前時段）／相鄰時段可勾選並調整順序；全時段包含輔營與相鄰，固定在可配層之後，不可取消、不可移動。' }), tone: 'neutral' },
            { label: t('recommend.trafficCfg.field.period.helpOrderTitle', { defaultValue: '排序與兜底' }), body: t('recommend.trafficCfg.field.period.helpOrderBody', { defaultValue: '各候補層整體排在當前時段層之後，層內才比排序分與同分決勝；各層取完仍不足由瀑布流自然流量兜底算法補位（終態，不可取消、不可前移）。' }), tone: 'warn' },
            { label: t('recommend.trafficCfg.field.period.helpOffTitle', { defaultValue: '關閉時' }), body: t('recommend.trafficCfg.field.period.helpOffBody', { defaultValue: '不做時段分層，全部時段商家同層排序；召回範圍不變，不足由瀑布流兜底。補齊層設置保留，重新開啟後恢復。' }), tone: 'neutral' },
            { label: t('recommend.trafficCfg.field.period.helpScopeTitle', { defaultValue: '適用範圍' }), body: t('recommend.trafficCfg.field.period.helpScopeBody', { defaultValue: '僅對已配置主營時段的商家生效；超市百貨／團購到店商家未配置主營時段，本配置在這些頻道不生效。' }), tone: 'warn' },
          ]} />}>
            <div className="traffic-fields-inline">
              <Form.Item layout="horizontal" name="timeSlotEnabled" label={t('recommend.similar.form.timeSlot', { defaultValue: '當前時段優先' })} valuePropName="checked"><Switch checkedChildren={t('recommend.trafficCfg.on', { defaultValue: '開啟' })} unCheckedChildren={t('recommend.trafficCfg.off', { defaultValue: '關閉' })} /></Form.Item>
            </div>
            {/* 補齊層選擇器與投流同一組件：當前時段固定首位、輔營/相鄰可勾可排序、全時段與瀑布流兜底為固定層。 */}
            <MealPeriodLayerPicker values={periodValues} readOnly={readOnly || values.timeSlotEnabled !== true} form={form} />
            {values.timeSlotEnabled !== true && <p className="traffic-config__hint">{t('recommend.trafficCfg.field.period.offHint', { defaultValue: '已關閉：不做時段分層，全部時段商家同層排序；召回範圍不變，不足由瀑布流自然流量兜底算法補位。補齊層設置已保留，重新開啟後恢復。' })}</p>}
          </ConfigPanel>
          </>}
        </div>
      </AlgorithmSection>
      <AlgorithmSection {...sectionProps('labels', <HelpPopover title={t('recommend.similar.form.labelsBoundaryTitle', { defaultValue: '標籤計分邊界' })} ariaLabel={t('recommend.similar.form.labelsBoundaryAria', { defaultValue: '標籤計分邊界說明' })} content={[
        { label: t('recommend.similar.form.labelsItemExisting', { defaultValue: '既有計分' }), body: t('recommend.similar.form.labelsBodyExisting', { defaultValue: '商家按完成訂單商品走量，每件其標準標籤 +1；用戶按不同商品類型計分，同訂單同類型多件不重複、不同類型同標籤各 +1。僅已完成訂單。' }), tone: 'info' },
        { label: t('recommend.similar.form.labelsItemNoBoost', { defaultValue: '不新增行為加分' }), body: t('recommend.similar.form.labelsBodyNoBoost', { defaultValue: '點擊與返回只選定本次錨點，不增加標籤分。商家與用戶使用不同門檻；原始累計與衰減後有效分分開。開啟計分窗口後有效分只算近 W 天已完成訂單，線性衰減被旁路。' }), tone: 'warn' },
      ]} />)}>
        {/* 子标题分区与投流「標籤與興趣匹配」同构：① 標籤數據口徑 ② 標籤有效分門檻；相似度算法已移入「推薦來源與門檻」。 */}
        <h4 className="traffic-config__subtitle">{t('recommend.similar.form.statsSubtitle', { defaultValue: '① 標籤數據口徑' })}</h4>
        {/* 统计范围固定为全部历史：与投流同款只读口径卡，避免配置人员误以为可选时间窗。 */}
        <div className="traffic-config__fixed-stats" role="note" aria-label={t('recommend.similar.form.fixedStatsAria', { defaultValue: '標籤統計範圍固定口徑' })}>
          <div className="traffic-config__fixed-stats-items">
            <div className="traffic-config__fixed-stats-item"><span>{isProduct ? t('recommend.similar.form.fixedStatsProduct', { defaultValue: '商品標籤統計範圍' }) : t('recommend.similar.form.fixedStatsMerchant', { defaultValue: '商家標籤統計範圍' })}</span><strong>{t('recommend.similar.form.fixedStatsAllHistory', { defaultValue: '全部歷史' })} <LockOutlined aria-hidden /> {t('recommend.similar.form.fixedStatsLocked', { defaultValue: '固定口徑' })}</strong></div>
            <div className="traffic-config__fixed-stats-item"><span>{t('recommend.similar.form.fixedStatsUser', { defaultValue: '用戶標籤統計範圍' })}</span><strong>{t('recommend.similar.form.fixedStatsAllHistory', { defaultValue: '全部歷史' })} <LockOutlined aria-hidden /> {t('recommend.similar.form.fixedStatsLocked', { defaultValue: '固定口徑' })}</strong></div>
          </div>
          <p>{t('recommend.similar.form.fixedStatsNoteShort', { defaultValue: '僅累計全部歷史已完成訂單，不提供自定義窗口；時效性由全局計分策略統一管理（線性衰減或計分窗口）。' })}</p>
        </div>
        <TagDecayReference />
        <h4 className="traffic-config__subtitle">{t('recommend.similar.form.entrySubtitleV3', { defaultValue: '② 標籤有效分門檻' })}</h4>
        <div className="traffic-config__grid">
          <ConfigPanel span={12} caption={t('recommend.similar.form.preferenceGroup', { defaultValue: '偏好門檻' })}>
            <div className="traffic-fields-inline">
              {number('merchantMinimum')}{number('userMinimum')}
            </div>
            <p className="traffic-config__hint">{isProduct ? t('recommend.similar.form.productPreferenceHintShort', { defaultValue: '商品按自身完成訂單累計標籤，用戶僅本人訂單，門檻分別配置。' }) : t('recommend.similar.form.preferenceHintShort', { defaultValue: '商家聚合全體買家訂單，用戶僅本人訂單，門檻需分別配置。' })}</p>
            {/* 两路相似来源都未启用时门槛不参与计算：只提示、不隐藏（标签底座仍需维护）。 */}
            {!values.modes.includes('merchantSimilar') && !values.modes.includes('userSimilar') && <p className="traffic-config__warning">{t('recommend.similar.form.preferenceIdleWarn', { defaultValue: '當前未啟用商家相似／用戶協同：本門檻不參與計算（同類目只比類目碼，不看標籤）。' })}</p>}
            {/* 公式与算例、试算均复用投流「偏好门槛」同一真源：门槛只做准入过滤，本引擎不套覆盖率过滤（coverageThreshold 传 0）。 */}
            <ThresholdTrial values={trialValues} />
          </ConfigPanel>
        </div>
      </AlgorithmSection>
      {values.scene === 1 && <AlgorithmSection {...sectionProps('sources', <HelpPopover title={t('recommend.similar.form.strategySourceTitleOpt', { defaultValue: '來源與門檻' })} ariaLabel={t('recommend.similar.form.strategySourceAriaOpt', { defaultValue: '推薦來源與門檻說明' })} content={[
        { label: t('recommend.similar.form.sourceItemMerchant', { defaultValue: '商家相似' }), body: t('recommend.similar.form.sourceBodyMerchant', { defaultValue: '被點擊商家與候選商家按有效標籤計算相似度。' }), tone: 'info' },
        { label: t('recommend.similar.form.sourceItemUser', { defaultValue: '用戶協同' }), body: t('recommend.similar.form.sourceBodyUser', { defaultValue: '以用戶標籤找前 20 位相似鄰居，再彙總其有效成交商家計算 CF。不是用戶×商家直接匹配；無真實資料時該路為空。' }), tone: 'neutral' },
        { label: t('recommend.similar.form.sourceItemCategory', { defaultValue: '同類目' }), body: t('recommend.similar.form.sourceBodyCategory', { defaultValue: '按商家主營類目碼在所選「類目匹配層級」精確比對，不虛構上級類目、不做模糊歸併；該路不產生相似度（匹配分記 0）。各路分數不直接混排，某位不足僅回補其他已啟用來源。' }), tone: 'neutral' },
      ]} />)}>
        <div className="traffic-config__grid">
          <ConfigPanel span={12} caption={t('recommend.similar.form.modesGroup', { defaultValue: '推薦模式' })} help={<HelpPopover title={t('recommend.similar.form.modesHelpTitle', { defaultValue: '沿用投流相似推薦規則集' })} ariaLabel={t('recommend.similar.form.modesHelpAria', { defaultValue: '場景1規則集說明' })}
            content={t('recommend.similar.form.modesHelpBodyOpt', { defaultValue: '本場景即投流廣告「相似推薦」模块拆出後的獨立算法，沿用其規則集：來源／門檻／觸發／數量均在此配置；排序規則、頻控與插入樣式見各自模組。其它場景各自獨立策略。' })} />}>
            {/* 推荐模式旁恢复原有可交互试算；来源说明与标准算例保留独立入口。 */}
            <div className="similar-inline-row">
              <Form.Item layout="horizontal" name="modes" label={t('recommend.similar.form.fieldModes', { defaultValue: '推薦模式' })} rules={[{ required: true, message: t('recommend.similar.form.modesRequired', { defaultValue: '至少選擇一種來源' }) }]}><Checkbox.Group options={SOURCE_OPTIONS.map(option => ({ ...option, label: sourceLabelFor(option.value, values.targetType) }))} /></Form.Item>
              {/* 公式弹层只讲来源分工与 CF；数量与候补链口径统一在「推薦數量」面板，避免两处公式互相矛盾。 */}
              <DocOnlyTrial title="推薦來源與候補分配" doc={<FormulaTopicContent topic="sourcesOnly" />} />
            </div>
          </ConfigPanel>
          {/* 相似度算法为两路相似来源共用：两路都未启用时整块隐藏，避免「配了用不上」。 */}
          <div className="traffic-config__cell traffic-config__cell--12" hidden={!values.modes.includes('merchantSimilar') && !values.modes.includes('userSimilar')}>
            <ConfigPanel span={12} caption={t('recommend.similar.form.similarityGroupOpt', { defaultValue: '相似度算法（兩路相似來源共用）' })}>
              <div className="traffic-fields-inline">
                <Form.Item layout="horizontal" name="metric" label={t('recommend.similar.form.fieldMetric', { defaultValue: '相似度算法' })} required><Select options={[{ value: 'cosine', label: t('recommend.similar.form.metricCosine', { defaultValue: '余弦相似度' }) }, { value: 'weightedJaccard', label: t('recommend.similar.form.metricJaccard', { defaultValue: '加權 Jaccard' }) }]} /></Form.Item>
              </div>
              <p className="traffic-config__hint">{isProduct ? t('recommend.similar.form.productSimilaritySharedHint', { defaultValue: '商品相似度（被點擊商品 × 候補商品）與用戶協同共用同一算法；同類目商品不使用本項。' }) : t('recommend.similar.form.similaritySharedHint', { defaultValue: '商家相似度（被點擊商家 × 候補商家）與用戶協同（用戶 × 用戶找鄰居）共用同一算法；同類目不產生相似度，不使用本項。' })}</p>
              <FormulaRow formula={values.metric === 'cosine' ? t('recommend.similar.form.simFormulaCosine', { defaultValue: 'sim(A,B) = Σ(aᵢ·bᵢ) ÷ (√Σaᵢ² × √Σbᵢ²)' }) : t('recommend.similar.form.simFormulaJaccard', { defaultValue: 'sim(A,B) = Σ min(aᵢ,bᵢ) ÷ Σ max(aᵢ,bᵢ)' })}
                title={t('recommend.similar.form.similarityTitle', { defaultValue: '相似度算法與口徑' })} topic="similarity" metric={values.metric} renderTrial={(doc, sections) => <SimilarityTrial values={trialValues} doc={doc} sections={sections} />} content={[
                  { label: t('recommend.similar.form.simItemScope', { defaultValue: '計算口徑' }), body: t('recommend.similar.form.simBodyScope', { defaultValue: '兩側獨立篩出有效標籤，統一標籤 ID 按並集對齊，缺失一側補 0；分母使用完整向量，不只保留共同標籤。零向量不產生相似候補。' }), tone: 'info' },
                  { label: t('recommend.similar.form.simItemTargetOpt', { defaultValue: '作用對象' }), body: t('recommend.similar.form.simBodyTargetOpt', { defaultValue: '本引擎的相似度首先用於 被點擊商家 × 候補商家 的 I2I 比較（商家相似度門檻）；同時被復用於 用戶 × 用戶 找鄰居，協同路的商家得分是 CF 投票、不是相似度本身。' }), tone: 'neutral' },
                  { label: t('recommend.similar.form.simItemMetric', { defaultValue: '指標不可混用門檻' }), body: t('recommend.similar.form.simBodyMetric', { defaultValue: '余弦對絕對量級不敏感（只看分布對齊）；加權 Jaccard 對量級敏感。切換指標後商家／用戶門檻需重新校準，不能沿用另一指標的數值。' }), tone: 'warn' },
                ]} />
            </ConfigPanel>
          </div>
          {/* 三个门槛面板按已勾来源条件显示：字段保持挂载（hidden 而非卸载），取消勾选不丢历史值。 */}
          <div className="traffic-config__cell traffic-config__cell--6" hidden={!values.modes.includes('merchantSimilar')}>
            <ConfigPanel span={6} caption={isProduct ? t('recommend.similar.form.productGateGroupOpt', { defaultValue: '商品相似度門檻' }) : t('recommend.similar.form.merchantGateGroupOpt', { defaultValue: '商家相似度門檻' })}>
              <div className="traffic-fields-inline">{number('threshold')}</div>
              <p className="traffic-config__hint">{isProduct ? t('recommend.similar.form.productGateHintShort', { defaultValue: '比較對象固定為：被點擊商品 × 候補商品；兩側都使用商品標籤門檻。' }) : t('recommend.similar.form.merchantGateHintShort', { defaultValue: '比較對象固定為：被點擊商家 × 候補商家；兩側都使用商家標籤門檻。' })}</p>
              <FormulaRow formula={t('recommend.similar.form.merchantGateFormula', { threshold: values.threshold, defaultValue: `入選 = sim(被點擊商家, 候補商家) × 100 ≥ ${values.threshold}%` })}
                title={t('recommend.similar.form.merchantGateTitleOpt', { defaultValue: '商家相似度門檻' })} topic="merchantGate" metric={values.metric} renderTrial={(doc, sections) => <MerchantGateTrial values={values} doc={doc} sections={sections} />} content={[
                  { label: t('recommend.similar.form.gateItemOrder', { defaultValue: '判定順序' }), body: t('recommend.similar.form.gateBodyOrder', { defaultValue: '先按商家標籤門檻篩出兩側有效標籤並計算相似度，再與本門檻比對；未達標候補直接退出，不因名額不足而放寬。' }), tone: 'info' },
                  { label: t('recommend.similar.form.gateItemSplit', { defaultValue: '與用戶門檻分離' }), body: t('recommend.similar.form.gateBodySplit', { defaultValue: '本門檻只約束返回後的商家相似路；用戶協同的鄰居門檻、普通投流的覆蓋比例均獨立設定。' }), tone: 'neutral' },
                  { label: t('recommend.similar.form.gateItemExample', { defaultValue: '算例邊界' }), body: t('recommend.similar.form.gateBodyExample', { defaultValue: '固定教學算例不讀取真實消費者與商家資料、不產生曝光或扣量；實際門檻校準仍需同批候選的分布對照。' }), tone: 'warn' },
                ]} />
            </ConfigPanel>
          </div>
          <div className="traffic-config__cell traffic-config__cell--6" hidden={!values.modes.includes('userSimilar')}>
            <ConfigPanel span={6} caption={t('recommend.similar.form.userGateGroupOpt', { defaultValue: '用戶協同門檻' })}>
              <div className="traffic-fields-inline">{number('userThreshold')}</div>
              <p className="traffic-config__hint">{t('recommend.similar.form.userGateHintShort', { defaultValue: '此門檻僅用於返回後用戶協同；無真實鄰居成交資料時該路為空。' })}</p>
              <FormulaRow formula={t('recommend.similar.form.cfFormula', { defaultValue: 'CF(u,m) = Σ sim(u,v)·I(v 有效成交 m) ÷ Σ sim(u,v)' })}
                title={t('recommend.similar.form.cfTitle', { defaultValue: '用戶協同與 CF 得分' })} topic="collaborative" renderTrial={(doc, sections) => <UserGateTrial values={values} doc={doc} sections={sections} />} content={[
                  { label: t('recommend.similar.form.cfItemNeighbors', { defaultValue: '找鄰居' }), body: t('recommend.similar.form.cfBodyNeighbors', { defaultValue: '當前用戶與其他用戶各取達標標籤，按並集對齊補零算相似度；排除本人、零相似與未達本門檻者，取前 20 位鄰居。' }), tone: 'info' },
                  { label: t('recommend.similar.form.cfItemVote', { defaultValue: '投票得分' }), body: t('recommend.similar.form.cfBodyVote', { defaultValue: '同一鄰居對同一商家只計一次支持；僅統計有效完成、未取消/未全額退款訂單。CF 分不是相似度本身。' }), tone: 'neutral' },
                  { label: t('recommend.similar.form.cfItemOutput', { defaultValue: '輸出邊界' }), body: t('recommend.similar.form.cfBodyOutput', { defaultValue: '鄰居成交過的非投流店可作行為輸入，但不能成為付費輸出；無有效鄰居時返回空候補，不構造隨機推薦。' }), tone: 'warn' },
                ]} />
            </ConfigPanel>
          </div>
          {/* 類目層級仅在同類目來源勾選時可見可配；字段保持挂载，取消勾选不丢历史值。 */}
          <div className="traffic-config__cell traffic-config__cell--6" hidden={!values.modes.includes('sameCategory')}>
            <ConfigPanel span={6} caption={isProduct ? t('recommend.similar.form.productCategoryGroup', { defaultValue: '同類目推薦（同類目商品推薦）' }) : t('recommend.similar.form.categoryGroup', { defaultValue: '同類目推薦（同類目商家推薦）' })} help={<HelpPopover title={t('recommend.similar.form.categoryLevelTitle', { defaultValue: '類目匹配層級' })} ariaLabel={t('recommend.similar.form.categoryLevelAria', { defaultValue: '類目匹配層級說明' })} content={[
            { label: t('recommend.similar.form.categoryItemLevel', { defaultValue: '層級語義' }), body: t('recommend.similar.form.categoryBodyLevel', { defaultValue: '一級＝同大類（覆蓋面最寬、量大但相關性弱）；二級＝同品類（預設，兼顧相關與覆蓋）；三級＝近同細分（最準、候補最少）。' }), tone: 'info' },
            { label: t('recommend.similar.form.categoryItemMatch', { defaultValue: '匹配方式' }), body: isProduct ? t('recommend.similar.form.productCategoryBodyMatch', { defaultValue: '按被點擊商品的 categoryCode 在所選層級展開子樹，候選商品必須同類目且至少一家適用門店合格。' }) : t('recommend.similar.form.categoryBodyMatch', { defaultValue: '按商家主營類目碼在所選層級精確比對，不虛構上級類目、不做模糊歸併；類目缺失的商家不進入該路候補。' }), tone: 'neutral' },
            { label: t('recommend.similar.form.categoryItemTag', { defaultValue: '與標籤路區分' }), body: t('recommend.similar.form.categoryBodyTag', { defaultValue: '同類目不產生相似度（匹配分記 0），只作穩定保量補充；某位來源不足時仍按固定順序回補其他已啟用來源。' }), tone: 'warn' },
            { label: t('recommend.similar.form.categoryItemStore', { defaultValue: '持久化邊界' }), body: t('recommend.similar.form.categoryBodyStore', { defaultValue: '類目層級已進入參數協議（categoryMatchLevel），勾選同類目來源時服務端強校；執行服務接入前僅作配置真源。' }), tone: 'neutral' },
          ]} />}>
            <div className="traffic-fields-inline">
              <Form.Item layout="horizontal" name="categoryLevel" label={t('recommend.similar.form.fieldCategoryLevel', { defaultValue: '類目匹配層級' })} required><Select options={CATEGORY_LEVEL_OPTIONS.map(option => ({ ...option, label: t(`recommend.similar.form.categoryLevel.${option.value}`, { defaultValue: option.label }) }))} /></Form.Item>
            </div>
            <p className="traffic-config__hint">{t('recommend.similar.form.categoryHintShort', { defaultValue: '層級越深候補越少但相關性越強；與標籤兩路不相加分數。' })}</p>
            </ConfigPanel>
          </div>
          <ConfigPanel span={6} caption={t('recommend.similar.form.triggerGroup', { defaultValue: '觸發條件' })}>
            <div className="traffic-fields-inline">
              <Form.Item layout="horizontal" name="triggerMode" label={t('recommend.similar.form.fieldTrigger', { defaultValue: '觸發條件' })} required><Select options={[{ value: 'instant', label: t('recommend.similar.form.triggerInstant', { defaultValue: '無停留門檻，返回時展示' }) }, { value: 'dwell', label: t('recommend.similar.form.triggerDwell', { defaultValue: '停留達標後，返回時展示' }) }]} /></Form.Item>
              {number('dwellSeconds', values.triggerMode !== 'dwell')}
            </div>
          </ConfigPanel>
          <ConfigPanel span={12} caption={t('recommend.similar.form.countGroup', { defaultValue: '推薦數量' })} help={<HelpPopover title={t('recommend.similar.form.countHelpTitle', { defaultValue: '推薦數量' })} ariaLabel={t('recommend.similar.form.countHelpAria', { defaultValue: '推薦數量說明' })} content={[
          { label: t('recommend.similar.form.countItemTarget', { defaultValue: '目標 1–2 家' }), body: t('recommend.similar.form.countBodyTarget', { defaultValue: '候選不足允許 0 或 1 家；不放寬履約、屏蔽、付費資格與頻控來湊數。' }), tone: 'warn' },
          { label: t('recommend.similar.form.countItemSlot', { defaultValue: '按位取來源' }), body: t('recommend.similar.form.countBodySlot', { defaultValue: '第 1/2 位只可選已勾選模式；第 2 位優先來源取不到、或仍有空位時，按下方「候補順序」回補，跨位按商家 ID 去重。' }), tone: 'info' },
          { label: t('recommend.similar.form.countItemFallback', { defaultValue: '候補順序可留空' }), body: t('recommend.similar.form.countBodyFallback', { defaultValue: '候補順序為有序多選，只列已啟用來源；全部取消＝不回補，缺口直接保留（沒有數據就不推薦）。' }), tone: 'info' },
          { label: t('recommend.similar.form.countItemGap', { defaultValue: '缺口邊界' }), body: t('recommend.similar.form.countBodyGap', { defaultValue: '本算法不插入時缺口交回瀑布流，由瀑布流自身的自然流量兜底排布——那不是本算法用自然流插入，本算法本輪不計曝光、不計費。不用自然流湊數 ≠ 候選池不能有自然商家（候選範圍由瀑布流綁定決定）。' }), tone: 'warn' },
          { label: t('recommend.similar.form.countItemHard', { defaultValue: '硬插入' }), body: t('recommend.similar.form.countBodyHard', { defaultValue: '點擊商家返回瀑布流即插入推薦商家，不受瀑布流坑位數約束；因此數量只由配置決定（1 或 2 家）。' }), tone: 'neutral' },
          ]} />}>
            <div className="traffic-fields-inline">
              {number('count')}
              <Form.Item layout="horizontal" name="slot1" label={t('recommend.similar.form.fieldSlot1', { defaultValue: '第 1 位優先來源' })} required><Select options={sourceOptions} /></Form.Item>
              <Form.Item layout="horizontal" name="slot2" label={t('recommend.similar.form.fieldSlot2', { defaultValue: '第 2 位優先來源' })} hidden={values.count !== 2} required><Select options={sourceOptions} /></Form.Item>
            </div>
            <Form.Item layout="horizontal" name="slotFallbackOrder" label={t('recommend.similar.form.fallbackTitle', { defaultValue: '候補順序' })}>
              <SlotFallbackPicker modes={values.modes} disabled={disabled} />
            </Form.Item>
            <p className="traffic-config__hint">{t('recommend.similar.form.fallbackHintShort', { defaultValue: '第 2 位優先來源取不到、或仍有空位時按此順序回補；可留空＝不回補。' })}</p>
            <SlotAllocationTrial values={values} sections={[
              { label: t('recommend.similar.form.countRuleOrder', { defaultValue: '取數順序' }), body: t('recommend.similar.form.countRuleOrderBody', { defaultValue: '① 第 1 位取第 1 位優先來源；② 第 2 位取第 2 位優先來源，取不到按候補順序回補（跳過已試過的來源）；③ 仍有空位按候補順序補位；④ 跨位按商家 ID 去重，被點擊商家自身不重複推薦。' }), tone: 'info' },
              { label: t('recommend.similar.form.countRuleGap', { defaultValue: '缺口與兜底' }), body: t('recommend.similar.form.countRuleGapBody', { defaultValue: '候補順序取不到時保留缺口：不複製商家補滿、不放寬准入、不用自然流湊數。缺口交回瀑布流由其自身自然流量兜底排布，不等於本算法插入自然流。' }), tone: 'warn' },
              { label: t('recommend.similar.form.countRuleSource', { defaultValue: '來源特性' }), body: t('recommend.similar.form.countRuleSourceBody', { defaultValue: '同類目不產生相似度（匹配分記 0），只按類目碼精確比對；它與商家相似度候選重疊度高，真正不可替代的是「標籤側算不出相似度」的商家。類目匹配層級當前僅作配置真源，試算按錨點類目精確匹配。' }), tone: 'neutral' },
            ]} doc={<>
              <section className="algorithm-formula-examples__section">
                <h3>{t('recommend.formulaExamples.currentFormula', { defaultValue: '當前配置公式' })}</h3>
                <TrafficMath latex={'L=\\min\\left(2,\\ N_{\\text{req}}\\right),\\qquad k=\\min\\left(L,\\ \\left|\\bigcup_{s\\in S}\\mathrm{Pool}_{s}\\right|\\right)'} />
                <p>{t('recommend.similar.form.countFormulaNote', { defaultValue: 'L 為本輪可插入上限（硬插入，不受瀑布流坑位約束）；N_req 為配置的每次推薦商家數（1 或 2）；k 為各來源去重後實際可取到的候選數；缺口 L − k 保留。' })}</p>
              </section>
              <section className="algorithm-formula-examples__section">
                <h3>{t('recommend.similar.form.countExampleTitle', { defaultValue: '標準算例' })}</h3>
                <p>{t('recommend.similar.form.countExampleInput', { defaultValue: '配置：N_req = 2；第 1 位優先＝商家相似；第 2 位優先＝用戶協同；候補順序＝用戶協同 → 同類目；商家相似度門檻 60%。候選：商家相似池 X（sim 72%）、Y（sim 55%）；協同池 Z（CF 0.40）；同類目池 W。' })}</p>
                <ol>
                  <li>{t('recommend.similar.form.countExampleStep1', { defaultValue: 'L = min(2, 2) = 2。' })}</li>
                  <li>{t('recommend.similar.form.countExampleStep2', { defaultValue: 'Y 的 55% < 60% 被門檻過濾；第 1 位取商家相似 → X。' })}</li>
                  <li>{t('recommend.similar.form.countExampleStep3', { defaultValue: '第 2 位取用戶協同 → Z。k = 2，無缺口。' })}</li>
                  <li>{t('recommend.similar.form.countExampleStep4', { defaultValue: '變體 A（商家相似池為空）：第 1 位取不到；第 2 位取協同 → Z；仍有空位按候補順序補 → 同類目 W。最終 [Z, W]。' })}</li>
                  <li>{t('recommend.similar.form.countExampleStep5', { defaultValue: '變體 B（候補順序留空且商家相似池為空）：兩位都取不到且不回補 → k = 0，缺口 2，保留原列表。' })}</li>
                </ol>
                <p className="algorithm-formula-examples__result">{t('recommend.similar.form.countExampleResult', { defaultValue: '同一配置下，候補順序決定「不足時補不補、補哪一路」；缺口永遠保留，不複製商家、不放寬准入。' })}</p>
              </section>
            </>} />
          </ConfigPanel>
        </div>
      </AlgorithmSection>}
      {values.scene === 1 && <AlgorithmSection {...sectionProps('ranking')}>
        <p className="traffic-config__hint">{t('recommend.similar.form.rankingIntroShort', { defaultValue: '只決定本次點擊插入候選內誰先占坑，不改變坑位數量與頻控。' })}</p>
        <div className="traffic-config__grid">
          <ConfigPanel span={12} caption={t('recommend.similar.form.insertScoreGroup', { defaultValue: '插入候选打分與填充' })} help={<HelpPopover
            title={t('recommend.similar.form.insertPriorityHelpTitle', { defaultValue: '插入優先級口徑' })}
            ariaLabel={t('recommend.similar.form.insertPriorityHelpAria', { defaultValue: '插入優先級說明' })}
            width={560}
            maxHeight={420}
            content={[
              { label: t('recommend.similar.form.priorityItemScope', { defaultValue: '作用邊界' }), body: t('recommend.similar.form.priorityBodyScope', { defaultValue: '只決定本次點擊插入候选內誰先占坑（合計最多 2 家），不改變瀑布流坑位數量與本廣告其他排序。' }), tone: 'info' },
              { label: t('recommend.similar.form.priorityItemSplit', { defaultValue: '與投流排序分工' }), body: t('recommend.similar.form.priorityBodySplit', { defaultValue: '此處不再繼承某條投流算法的排序。自然模式禁止消耗優先或流量因子，不相容時在瀑布流引用處阻止保存與試算。' }), tone: 'warn' },
              { label: t('recommend.similar.form.priorityItemNorm', { defaultValue: '因子歸一（0~1）' }), body: t('recommend.similar.form.priorityBodyNorm', { defaultValue: '匹配分＝商家相似度；質量＝商家質量分 ÷ 5；距離＝1 − min(直線距離 ÷ 最大直線距離, 1)；剩餘比例＝剩餘曝光 ÷ 總曝光（僅投流）；匹配標籤熱度＝商家在命中交集標籤上有效分之和 ÷ 本輪候选最大值（供給強度軸，與匹配分互補不重複）。' }), tone: 'neutral' },
              { label: t('recommend.similar.form.priorityItemTie', { defaultValue: '同分決勝與坑位填充' }), body: t('recommend.similar.form.priorityBodyTie', { defaultValue: '同分按「同分決勝」打破平局（自定義模式隨已勾因子聯動顯示）；決勝仍同分時按商家 ID 確定性兜底（非選項），保證同一輸入順序可重現；某位來源不足時按固定順序回補其餘已啟用來源，跨位按商家 ID 去重。' }), tone: 'neutral' },
            ]}
          />}>
            <div className="traffic-fields-inline">
              <Form.Item layout="horizontal" name="rankPreset" label={t('recommend.similar.form.fieldRankPreset', { defaultValue: '排序策略' })} required><Select options={[{ value: 'matchFirst', label: t('recommend.similar.form.rankMatchFirst', { defaultValue: '匹配優先' }) }, { value: 'consumeFirst', label: t('recommend.similar.form.rankConsumeFirst', { defaultValue: '消耗優先（僅投流模式）' }) }, { value: 'custom', label: t('recommend.similar.form.rankCustom', { defaultValue: '自定義因子' }) }]} /></Form.Item>
            </div>
            <p className="traffic-config__hint">{values.rankPreset === 'matchFirst' ? t('recommend.similar.form.rankDescMatch', { defaultValue: '按商家相似度得分（sim）從高到低排序；同分走同分決勝。' }) : values.rankPreset === 'consumeFirst' ? t('recommend.similar.form.rankDescConsume', { defaultValue: '在匹配達標的商家中按流量包剩餘量從多到少排序；同分走同分決勝。' }) : t('recommend.similar.form.rankDescCustom', { defaultValue: '所選因子歸一後等權相加，綜合分高者優先；剩餘比例不等於剩餘次數。' })}</p>
            {/* 同类目不产生相似度：非消耗优先时同类目候选彼此同分，先后完全由同分决胜决定，需明示避免误读。 */}
            {values.modes.includes('sameCategory') && values.rankPreset !== 'consumeFirst' && <p className="traffic-config__warning">{t('recommend.similar.form.rankCategoryWarn', { defaultValue: '同類目來源不產生相似度（匹配分記 0）：當前排序策略下同類目候選彼此同分，實際先後完全由「同分決勝」決定。' })}</p>}
            {/* 照搬投流结构：hidden 套外层裸 div——display:flex 的类会压过 [hidden] 的 UA 默认 display:none。 */}
            <div hidden={values.rankPreset !== 'custom'}>
              <div className="traffic-fields-inline">
                <Form.Item layout="horizontal" name="factors" label={t('recommend.similar.form.fieldFactors', { defaultValue: '參與排序因子' })} required={values.rankPreset === 'custom'}><Checkbox.Group options={RANK_FACTOR_OPTIONS} /></Form.Item>
              </div>
            </div>
            <div className="traffic-fields-inline">
              <Form.Item layout="horizontal" name="tieBreak" label={t('recommend.similar.form.fieldTieBreak', { defaultValue: '同分決勝' })} required><Select options={insertTieOptions} /></Form.Item>
            </div>
            <p className="traffic-config__hint">{t('recommend.similar.form.tieHintShort', { defaultValue: '自定義：決勝僅從已勾選因子或隨機探索中選擇；預設：同軸選項已剔除。仍同分則按商家 ID 確定性兜底。' })}</p>
            <FormulaRow formula={values.rankPreset === 'matchFirst' ? t('recommend.similar.form.rankFormulaMatch', { defaultValue: 'score = sim(被點擊商家, 候補商家)（匹配優先・單軸）' })
              : values.rankPreset === 'consumeFirst' ? t('recommend.similar.form.rankFormulaConsume', { defaultValue: 'score = 流量包剩餘量（匹配達標者內）' }) : t('recommend.similar.form.rankFormulaCustom', { defaultValue: 'score = Σ(所選因子歸一分) ÷ 所選因子數' })}
              title={t('recommend.similar.form.rankFormulaTitle', { defaultValue: '插入排序公式' })} topic="ranking" rankPreset={values.rankPreset} renderTrial={(doc, sections) => <RankTrial values={trialValues} prefix="rank" doc={doc} sections={sections} />} content={[
                { label: t('recommend.similar.form.rankItemNorm', { defaultValue: '因子歸一' }), body: t('recommend.similar.form.rankBodyNorm', { defaultValue: '匹配分＝商家相似度；質量＝商家質量分 ÷ 5；距離＝1 − min(直線距離 ÷ 最大距離, 1)；剩餘比例＝剩餘曝光 ÷ 總曝光（僅投流）；匹配標籤熱度＝命中交集標籤有效分之和 ÷ 候选最大值。' }), tone: 'info' },
                { label: t('recommend.similar.form.rankItemPreset', { defaultValue: '預設與自定義' }), body: t('recommend.similar.form.rankBodyPreset', { defaultValue: '匹配優先＝只按相似度降序；自定義＝勾選因子各自歸一後等權相加，比綜合分而非單科最高。' }), tone: 'neutral' },
                { label: t('recommend.similar.form.rankItemTie', { defaultValue: '同分決勝' }), body: t('recommend.similar.form.rankBodyTie', { defaultValue: '僅在主排序同分時啟用，不引入未勾選的維度；與主排序同軸的選項被剔除（死選項）；決勝仍同分時按商家 ID 確定性兜底（非選項），保證同一輸入順序可重現。' }), tone: 'warn' },
                { label: t('recommend.similar.form.rankItemScope', { defaultValue: '作用邊界' }), body: t('recommend.similar.form.rankBodyScope2', { defaultValue: '只決定插入候補內誰先占坑，不改變坑位數量與頻控；各路分數不跨來源混排。' }), tone: 'neutral' },
              ]} />
          </ConfigPanel>
        </div>
      </AlgorithmSection>}
      {values.scene === 1 && <AlgorithmSection {...sectionProps('frequency')}>
        <div className="traffic-config__grid">
          <ConfigPanel span={6} caption={t('recommend.similar.form.dailyGroupV2', { defaultValue: '① 用戶頻控 · 單用戶每日觸發限制' })}>
            <div className="traffic-fields-inline">
              <Form.Item layout="horizontal" name="dailyMode" label={t('recommend.similar.form.fieldDailyMode', { defaultValue: '單用戶每日限制' })} required><Select options={[{ value: 'unlimited', label: t('recommend.similar.form.dailyUnlimited', { defaultValue: '不限制業務次數' }) }, { value: 'limited', label: t('recommend.similar.form.dailyLimited', { defaultValue: '限制次數' }) }]} /></Form.Item>
              {number('dailyLimit', values.dailyMode !== 'limited')}
            </div>
            <p className="traffic-config__hint">{t('recommend.similar.form.dailyHintShort', { defaultValue: '限制「發起推薦」的頻率；與商家曝光次數分開計數。' })}</p>
          </ConfigPanel>
          <ConfigPanel span={6} caption={isProduct ? t('recommend.similar.form.productCapGroupV2', { defaultValue: '② 商品頻控 · 同商品展示頻控' }) : t('recommend.similar.form.merchantCapGroupV2', { defaultValue: '② 商家頻控 · 同商家展示頻控' })} help={<HelpPopover
            title={t('recommend.similar.form.merchantCapHelpTitle', { defaultValue: '同商家展示頻控口徑' })}
            ariaLabel={t('recommend.similar.form.merchantCapHelpAria', { defaultValue: '同商家展示頻控說明' })}
            width={560}
            maxHeight={420}
            content={[
              { label: t('recommend.similar.form.capItemMechanism', { defaultValue: '出現機制（上限非配額）' }), body: t('recommend.similar.form.capBodyMechanism', { defaultValue: '「2 小時內最多 50 次」是允許出現的次數上限，不是保證出現的配額：商家每輪仍須通過召回範圍、通用準入（付費/營業/可購買）、本算法準入與排序（相似度/匹配達標），實際贏得坑位並曝光才計數一次；得分再高也不會跳過排序主動推送，不存在衰減遞減邏輯。' }), tone: 'info' },
              { label: t('recommend.similar.form.capItemWindow', { defaultValue: '窗口口徑' }), body: t('recommend.similar.form.capBodyWindow', { defaultValue: '滾動窗口：以當前請求時刻回看「同商家統計窗口」時長（支持 0.5 小時粒度）累計曝光次數；窗口滑出即恢復資格，不整點重置、不刷新清零。' }), tone: 'neutral' },
              { label: t('recommend.similar.form.capItemLimit', { defaultValue: '達到上限後' }), body: t('recommend.similar.form.capBodyLimit', { defaultValue: '該商家退出本算法本輪候选池，由同來源其餘候选回補；本算法候选不足時交瀑布流自然流兜底，不為湊數放寬上限或強行展示。' }), tone: 'warn' },
              { label: t('recommend.similar.form.capItemScope', { defaultValue: '計數範圍（獨立計數）' }), body: t('recommend.similar.form.capBodyScope', { defaultValue: '本頻控按全域相似策略算法實例獨立計數：同一瀑布流共存無敵星星、新店廣告、投流等多種廣告類型，各類型（及同類型多實例）的頻控語義各自獨立，不跨類型或跨實例共享計數（各自在自己的表單內配置）；同一用戶在本算法內跨會話共用計數，不按坑位、頁面或算法版本清零。與其他廣告類型同屏重複由瀑布流層跨坑位去重承擔，兩層語義不同、不互相替代。' }), tone: 'neutral' },
            ]}
          />}>
            <div className="traffic-fields-inline">
              {number('merchantFreqHours')}{number('merchantFreqTimes')}
            </div>
            <p className="traffic-config__hint">{t('recommend.similar.form.merchantCapHintShort', { defaultValue: '次數是上限不是配額；跨會話共用頻控，不按坑位或算法版本清零。' })}</p>
          </ConfigPanel>
        </div>
      </AlgorithmSection>}
      {values.scene === 1 && <AlgorithmSection {...sectionProps('insertStyle')}>
        <div className="traffic-config__grid">
          <ConfigPanel span={12} caption={t('recommend.similar.form.insertAnimGroup', { defaultValue: '回插動效' })} help={<HelpPopover
            title={t('recommend.similar.form.insertStyleHelpTitle', { defaultValue: '插入樣式口徑' })}
            ariaLabel={t('recommend.similar.form.insertStyleHelpAria', { defaultValue: '插入樣式說明' })}
            width={560}
            maxHeight={420}
            content={[
              { label: t('recommend.similar.form.styleItemScope', { defaultValue: '作用邊界' }), body: t('recommend.similar.form.styleBodyScope', { defaultValue: '只影響推薦卡插入瀑布流瞬間的動效，不改變召回、準入、排序、頻控與計費；關閉動效（直接插入）不影響任何業務口徑。' }), tone: 'info' },
              { label: t('recommend.similar.form.styleItemModes', { defaultValue: '三種風格' }), body: t('recommend.similar.form.styleBodyModes', { defaultValue: '漸變插入＝透明度＋輕縮放淡入，最不打斷瀏覽；右側切入＝商家自右側帶模糊漸隱移入，未插完前模糊透明，落位完成後恢復清晰正常顯示；直接插入＝無動效，適合低動效偏好與無障礙場景。' }), tone: 'neutral' },
              { label: t('recommend.similar.form.styleItemStore', { defaultValue: '持久化邊界' }), body: t('recommend.similar.form.styleBodyStore', { defaultValue: '動效參數已進入參數協議，隨算法保存下發；消費者端渲染待執行服務接入。' }), tone: 'warn' },
            ]}
          />}>
            <div className="traffic-fields-inline">
              <Form.Item layout="horizontal" name="insertStyle" label={t('recommend.similar.form.fieldInsertStyle', { defaultValue: '插入動效' })} required><Select options={INSERT_STYLE_OPTIONS.map(option => ({ ...option, label: t(`recommend.similar.form.insertStyleOpt.${option.value}`, { defaultValue: option.label }) }))} /></Form.Item>
              <Form.Item layout="horizontal" name="insertAnimMs" label={t('recommend.similar.form.fieldInsertAnimMs', { defaultValue: '動效時長' })} required>
                <InputNumber min={120} max={1200} step={60} precision={0} suffix={<span className="traffic-config__unit">ms</span>} />
              </Form.Item>
            </div>
            <div className="similar-inline-row">
              <p className="traffic-config__hint">{values.insertStyle === 'fade' ? t('recommend.similar.form.styleDescFade', { defaultValue: '漸變插入：透明度＋輕縮放淡入。' }) : values.insertStyle === 'slide' ? t('recommend.similar.form.styleDescSlide', { defaultValue: '右側切入：自右側帶模糊漸隱移入，落位後恢復清晰。' }) : t('recommend.similar.form.styleDescNone', { defaultValue: '直接插入：無動效，立即占位。' })} {t('recommend.similar.form.styleHintPreview', { defaultValue: '點右側動效預覽，查看商家卡插入瀑布流的呈現效果。' })}</p>
              <InsertStyleTrial values={values} />
            </div>
          </ConfigPanel>
        </div>
      </AlgorithmSection>}
      {values.scene !== 1 && <AlgorithmSection {...sectionProps('scene', <HelpPopover title={t('recommend.similar.form.sceneStrategyHelpTitle', { defaultValue: '場景獨立策略' })} ariaLabel={t('recommend.similar.form.sceneStrategyHelpAria', { defaultValue: '場景獨立策略說明' })} content={[
        { label: t('recommend.similar.form.sceneItemWhy', { defaultValue: '為何獨立' }), body: t('recommend.similar.form.sceneBodyWhy', { defaultValue: '找相似為 I2I＋供給強度排序；收藏頁為 U2I 偏好強度排序；搜索引導為相關性／距離排序。各場景規則與排序不同，不共享一套 rank 配置。' }), tone: 'info' },
        { label: t('recommend.similar.form.sceneItemBase', { defaultValue: '共享底座' }), body: t('recommend.similar.form.sceneBodyBase', { defaultValue: '標籤計分與全局衰變仍單一真源；場景只獨立策略／排序／觸發／展示，不複製標籤底座。' }), tone: 'neutral' },
      ]} />)}>
        <div className="traffic-config__grid">
          <ConfigPanel span={12} caption={t('recommend.similar.form.sceneStrategyCaption', { defaultValue: '場景專屬策略與排序' })}>
            <p className="traffic-config__hint">{t('recommend.similar.form.sceneStrategyNote', { defaultValue: '本場景（{{name}}）使用獨立策略與排序；標籤底座仍引用全局衰變規則。', name: t(`recommend.similar.scene.nameOpt.${values.scene}`, { defaultValue: sceneByCode(values.scene)?.name ?? '' }) })}</p>
            <div className="scene-override-grid">{(SCENE_STRATEGY[sceneKey!] ?? []).map(renderSceneField)}</div>
            <h5 className="scene-override-block__title" style={{ marginTop: 12 }}>{t('recommend.similar.form.sceneTriggerDisplay', { defaultValue: '觸發與展示' })}</h5>
            <div className="scene-override-grid">{(SCENE_OVERRIDES[sceneKey!]?.fields ?? []).map(renderSceneField)}</div>
            <p className="scene-override-note">{t('recommend.similar.form.scenePendingSave', { defaultValue: '該場景算法的保存待後端場景協議（遷移 340／協議 v2）就緒；當前為配置預覽。' })}</p>
          </ConfigPanel>
        </div>
      </AlgorithmSection>}
      {readOnly && currentId != null && <AlgorithmSection {...sectionProps('refs')}>
        <div className="traffic-config__grid">
          <ConfigPanel span={12} caption={t('recommend.similar.form.refsTitle', { defaultValue: '場景引用' })}>
            {refs.length === 0 ? <p className="traffic-config__hint">{t('recommend.similar.form.refsEmpty', { defaultValue: '尚未被任何場景綁定或坑位引用；此時刪除不會被服務端引用保護阻擋。' })}</p>
              : <ul className="similar-scene-refs">{refs.map((ref, index) => <li key={index}><span>{ref.strategyName}</span>
                <em>{ref.refType === 'similar' ? t('recommend.similar.form.refsSceneBinding', { defaultValue: '場景綁定 · {{name}}', name: t('recommend.similar.scene.name.1', { defaultValue: sceneByCode(1)?.name ?? '' }) }) : t('recommend.similar.form.refsBaseHole', { defaultValue: '基礎坑位引用' })}</em></li>)}</ul>}
          </ConfigPanel>
        </div>
      </AlgorithmSection>}
      </>
    </Form>
    {readOnly ? <div className="similar-prototype__footer"><span>{t('recommend.similar.form.updatedBy', { defaultValue: '最後更新人：{{name}}', name: loaded.updatedBy || '—' })}</span><span>{t('recommend.similar.form.updatedAt', { defaultValue: '最後更新：{{time}}', time: loaded.updatedAt ?? '—' })}</span></div>
      : <div className="form-footer">
        <Button onClick={handleBack}>{t('common.cancel', { defaultValue: '取消' })}</Button>
        {currentId && canEdit && <Button icon={<SendOutlined />} onClick={handlePublish}>{t('recommend.similar.form.publish', { defaultValue: '發布新版本' })}</Button>}
        <Button type="primary" icon={<SaveOutlined />} disabled={!canModify} loading={saving} onClick={handleSave}>{t('recommend.similar.form.saveCurrentBusiness', { defaultValue: '保存{{business}}', business: businessTitle(values.business, values.businessConfigs[values.business]) })}</Button>
      </div>}
  </div>
}
