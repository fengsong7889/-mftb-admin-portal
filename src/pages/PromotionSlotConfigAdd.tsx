import { useState, useMemo, useCallback, useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Form, Input, Select, Space, message, Table, Tag, Switch, Popover, Modal, Radio, Alert, Upload } from 'antd'
import type { ColumnsType } from 'antd/es/table'
import { useNavigate, useSearchParams, useLocation } from 'react-router-dom'
import { ArrowLeftOutlined, SaveOutlined, PlusOutlined, QuestionCircleOutlined, AppstoreOutlined, UploadOutlined, DownloadOutlined } from '@ant-design/icons'
import DetailPageHeader from '@/components/DetailPageHeader'
import { AdBusinessType, StarTarget } from '@mftb/contracts/starAlgorithm'
import { AlgorithmType } from '@mftb/contracts/recommendConstants'
import {
  fetchAdAlgorithms, fetchWaterfallDetail, createWaterfall, updateWaterfall,
} from '@/api/adPromotion'
import { isBackendUnavailable } from '@/api/request'
import type { WaterfallStrategyRequest } from '@/api/adPromotion'
import { fetchWaterfallCategories, fetchCategoryCandidates, fetchCatalogByIds } from '@/api/waterfallCatalog'
import { parseWaterfallExcel, resolveWaterfallImport, createWaterfallImportTemplate, type WaterfallImportIssue } from './waterfallConfig/waterfallImport'
import type { WaterfallCategory } from '@/api/waterfallCatalog'
import {
  type WaterfallBusinessType, type WaterfallContentType, type WaterfallLayoutColumns,
  type AlgoSlotDraft, type FixedContentSlot, type WaterfallDraft, type WaterfallBizChannel, type WaterfallDisplayCategoryMode, type WaterfallSortMode,
  ALGO_TYPE_LABEL, ALGO_TYPE_COLOR,
  CONTENT_TYPE_OPTIONS, LAYOUT_OPTIONS, BUSINESS_TYPE_LABEL_KEY, BIZ_CHANNEL_OPTIONS,
  serverKey, localKey, getDisplayCategoryMode, NATURAL_ALGORITHM_TYPE, DEFAULT_WATERFALL_SORT,
  BUSINESS_TYPE_CODE, CONTENT_TYPE_CODE,
} from '@mftb/contracts/waterfallTypes'
import {
  getExtension, setExtension, getLocalStrategy, upsertLocalStrategy,
  buildDraftFromServer, newLocalId, removeExtension, removeLocalStrategy,
} from './waterfallConfig/waterfallExtStore'
import { writeDraft, readDraft, clearDraft, newSessionKey, setCustomNaturalFlag, getCustomNaturalFlag, setPendingRuleChoice, getPendingRuleChoice } from './waterfallConfig/waterfallDraft'
import { buildGroupBuyPreview, type PreviewCard } from './waterfallConfig/previewLayout'
import WaterfallPreview from './waterfallConfig/WaterfallPreview'
import WaterfallRuleReference from './waterfallRules/WaterfallRuleReference'
import { saveBinding, removeBinding, getFormalBinding, getRule, channelOfDraft, instanceTypesOf, ruleReferenceIssue, validateExistingBinding } from './waterfallRules/ruleTemplates'
import WaterfallBinding from './Recommend/SimilarRecommendationConfig/WaterfallBinding'

/** 品牌选项（与后端 brand 枚举对齐） */
const APP_OPTIONS = [
  { labelKey: 'common:flashBee', value: 'flashBee' },
  { labelKey: 'recommend:appMfood', value: 'mFood' },
]
const APP_LABEL: Record<string, string> = { flashBee: 'common:flashBee', mFood: 'recommend:appMfood' }

/** 可选算法条目 */
interface AlgorithmOption { label: string; value: string; type: number; brand?: string }

/** 团购候选资源条目（预览补位用） */
interface CandidateLite { id: string; name: string; image?: string; rating?: number; monthlySales?: number; price?: number; originPrice?: number; distance?: string; deliveryTime?: string }

export default function PromotionSlotConfigAdd() {
  const [params] = useSearchParams()
  const identity = params.get('localId') ? `local_${params.get('localId')}` : params.get('id') ? `server_${params.get('id')}` : `new_${params.get('biz') || 'delivery'}_${params.get('draftKey') || 'initial'}`
  return <PromotionSlotConfigForm key={identity} />
}

function PromotionSlotConfigForm() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const location = useLocation()
  const [searchParams, setSearchParams] = useSearchParams()
  const editIdParam = searchParams.get('id') || ''
  const localIdParam = searchParams.get('localId') || ''
  const bizParam = (searchParams.get('biz') as WaterfallBusinessType | null) || 'delivery'
  const modeParam = searchParams.get('mode') || ''
  const isDetailMode = modeParam === 'detail'

  const isLocal = !!localIdParam
  const isServer = !isLocal && !!editIdParam
  const isEdit = isLocal || isServer
  const isNew = !isEdit

  const [form] = Form.useForm<{ promotionName: string; app: string }>()
  const brand: string | undefined = Form.useWatch('app', form)
  /** 业务线：新增来自 Tab 参数；编辑来自记录 */
  const [businessType, setBusinessType] = useState<WaterfallBusinessType>(isNew ? bizParam : 'delivery')
  const [contentType, setContentType] = useState<WaterfallContentType>('store')
  const [displayCategoryMode, setDisplayCategoryMode] = useState<WaterfallDisplayCategoryMode>(bizParam === 'groupBuy' ? 'category' : 'algorithm')
  const [strategyStatus, setStrategyStatus] = useState<1 | 2>(1)
  const [sortMode, setSortMode] = useState<WaterfallSortMode>(DEFAULT_WATERFALL_SORT)
  const [importing, setImporting] = useState(false)
  const [importIssues, setImportIssues] = useState<WaterfallImportIssue[]>([])
  const importBusyRef = useRef(false)
  const [layoutColumns, setLayoutColumns] = useState<WaterfallLayoutColumns>(1)
  /** 外卖到家业务频道（美食外卖/超市百货） */
  const [bizChannel, setBizChannel] = useState<WaterfallBizChannel>('food')
  const [filterDislike, setFilterDislike] = useState(false)
  const [naturalAlgoId, setNaturalAlgoId] = useState<string | undefined>(undefined)
  const [naturalAlgoName, setNaturalAlgoName] = useState<string | undefined>(undefined)
  const [algoSlots, setAlgoSlots] = useState<AlgoSlotDraft[]>([])
  const [fallbackCategoryIds, setFallbackCategoryIds] = useState<string[]>([])
  const [fixedSlots, setFixedSlots] = useState<FixedContentSlot[]>([])
  /** 团购自定义模式：是否启用自然流量算法（关=按导入/新增顺序，开=按自然流量算法排序） */
  const [customNaturalOn, setCustomNaturalOn] = useState(false)
  /** 草稿归属 key（表单页 <-> 坑位页传递用） */
  const [draftKey, setDraftKey] = useState<string>(() => {
    if (localIdParam) return localKey(localIdParam)
    if (editIdParam) return serverKey(Number(editIdParam))
    const sessionKey = searchParams.get('draftKey')
    return sessionKey?.startsWith(`new_${bizParam}_`) ? sessionKey : newSessionKey(bizParam)
  })
  const [algorithmOptions, setAlgorithmOptions] = useState<AlgorithmOption[]>([])
  const [categories, setCategories] = useState<WaterfallCategory[]>([])
  const [candidates, setCandidates] = useState<CandidateLite[]>([])
  const [saving, setSaving] = useState(false)
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false)
  const [phoneTime, setPhoneTime] = useState(() => {
    const now = new Date()
    return `${now.getHours().toString().padStart(2, '0')}:${now.getMinutes().toString().padStart(2, '0')}`
  })

  const isGroupBuy = businessType === 'groupBuy'
  const isSupermarket = !isGroupBuy && bizChannel === 'supermarket'
  const supportsContentConfig = isGroupBuy || isSupermarket
  const catalogChannel = isSupermarket ? 'supermarket' : 'groupBuy'
  const useAlgorithmSlots = !supportsContentConfig || displayCategoryMode === 'algorithm'
  /**
   * 是否携带广告坑位。不能等同于 useAlgorithmSlots：内容型频道的「类目模式」同样要配广告坑位
   * （坑位与排序解耦），而 useAlgorithmSlots 还承担着「模式=算法提供」这一语义，
   * 直接放宽会让 displayCategoryMode 被写成 algorithm、类目与固定内容被清空。
   */
  const hasAdSlots = useAlgorithmSlots || (supportsContentConfig && displayCategoryMode === 'category')
  /** 商品维度（团购到店 / 超市百货）：坑位只能绑商品型星星，兜底用对应业务线的商品计分自然算法。 */
  const isProductDimension = supportsContentConfig && contentType === 'product'
  /** 内容型频道对应的业务线编码：算法候选必须按业务线隔离，否则超市能选到团购算法。 */
  const contentBusinessType = isGroupBuy ? AdBusinessType.GROUP_BUY : AdBusinessType.DELIVERY
  /** 内容型频道（团购/超市百货）且非算法模式（分类/自定义）：走本地扩展保存 */
  const contentCategoryMode = supportsContentConfig && displayCategoryMode !== 'algorithm'
  /** 固定展示内容仅「自定义」模式可用；「门店类目/商品类目」只允许选择分类 */
  const showFixedContentCard = supportsContentConfig && displayCategoryMode === 'custom'
  /** 左列是否有内容卡片 */
  const leftHasCard = showFixedContentCard || useAlgorithmSlots
  /** 手机模型预览已按用户口径整体取消（团购/超市/美食外卖均不展示） */
  const showMobilePreview = false

  const applyDraft = useCallback((d: WaterfallDraft) => {
    const mode = getDisplayCategoryMode(d)
    form.setFieldsValue({ promotionName: d.strategyName, app: d.brand })
    setBusinessType(d.businessType)
    setContentType(d.contentType)
    setDisplayCategoryMode(mode)
    setSortMode(d.sortMode ?? DEFAULT_WATERFALL_SORT)
    setStrategyStatus(d.status ?? 1)
    setLayoutColumns(d.layoutColumns)
    setBizChannel(d.bizChannel ?? 'food')
    setFilterDislike(d.filterDislike === 1)
    setNaturalAlgoId(d.naturalAlgoId ?? undefined)
    setNaturalAlgoName(d.naturalAlgoName)
    // 「算法提供」与「门店类目/商品类目」配的都是算法坑位；仅「自定义」用固定展示内容
    setAlgoSlots(mode === 'algorithm' || mode === 'category' ? d.algoSlots : [])
    // 各展示类目只保留自身允许的内容来源，避免历史数据残留串入预览与保存
    setFallbackCategoryIds(mode === 'category' ? d.fallbackCategoryIds : [])
    setFixedSlots(mode === 'custom' ? d.fixedSlots : [])
    setDraftKey(d.key)
    const savedCustomNatural = getCustomNaturalFlag(d.key)
    if (savedCustomNatural !== undefined) setCustomNaturalOn(savedCustomNatural)
    else if (d.source === 'server') setCustomNaturalOn(!!d.naturalAlgoId)
  }, [form])

  useEffect(() => {
    if (isNew && searchParams.get('draftKey') !== draftKey) {
      const params = new URLSearchParams(searchParams)
      params.set('draftKey', draftKey)
      setSearchParams(params, { replace: true })
    }
  }, [isNew, searchParams, draftKey, setSearchParams])

  useEffect(() => {
    const tick = () => {
      const now = new Date()
      setPhoneTime(`${now.getHours().toString().padStart(2, '0')}:${now.getMinutes().toString().padStart(2, '0')}`)
    }
    const id = setInterval(tick, 30_000)
    return () => clearInterval(id)
  }, [])

  /** 加载算法库（外卖兜底/坑位；团购按展示维度过滤）
   * 候选只按品牌匹配，不按算法自身的 channel 字段过滤：業務頻道是「本條瀑布流」的属性，
   * 算法库不收录頻道（其他广告类型也没有该字段），同一條算法可以被不同频道的瀑布流复用。
   * 商品维度显式传 targetType=2 才能命中商品星星；不传 target 的旧口径后端默认不返回商品。
   * 批次 5：团购到店内容型频道下同时拉取同 target 的投流（type15）候选，与后端
   * AdStarAlgorithmParams.requireWaterfallDimension 同口径；外卖侧不拉，保持旧行为。 */
  useEffect(() => {
    let active = true
    setAlgorithmOptions([])
    const query: Parameters<typeof fetchAdAlgorithms>[0] = { page: 1, size: 200, status: 1 }
    if (supportsContentConfig && brand) query.brand = brand
    if (supportsContentConfig) {
      // 内容型频道（团购到店/超市百货）的坑位只挂同目标的星星与投流（批次 5）：
      // 门店维度只列门店算法、商品维度只列商品算法；业务线显式带上避免跨频道混进。
      query.algoType = AlgorithmType.INVINCIBLE_STAR
      query.businessType = contentBusinessType
      query.targetType = isProductDimension ? StarTarget.PRODUCT : StarTarget.STORE
    }
    const starPromise = fetchAdAlgorithms(query)
    const trafficPromise = supportsContentConfig && contentBusinessType === AdBusinessType.GROUP_BUY
      ? fetchAdAlgorithms({ ...query, algoType: AlgorithmType.TRAFFIC_AD })
      : Promise.resolve({ records: [], total: 0 } as Awaited<ReturnType<typeof fetchAdAlgorithms>>)
    Promise.allSettled([starPromise, trafficPromise]).then(([starSettled, trafficSettled]) => {
      if (starSettled.status !== 'fulfilled') return /* 保留降级空选项 */
      const records = [
        ...(starSettled.value.records ?? []),
        ...(trafficSettled.status === 'fulfilled' ? trafficSettled.value.records ?? [] : []),
      ]
      // 两路查询按 algoType 分流，真后端不重叠；此处仍按 algoCode 去重，
      // 防止防御性合并时同一算法出现两份重复选项（Select 会因重复 value 产生 key 冲突）。
      const seen = new Set<string>()
      const deduped = records.filter(a => { if (!a.algoCode || seen.has(a.algoCode)) return false; seen.add(a.algoCode); return true })
      const filtered = deduped.filter(a => !a.algoCode.startsWith('SFJZ') && (!supportsContentConfig || a.brand === brand))
      if (active) setAlgorithmOptions(filtered.map(a => ({ label: a.algoName, value: a.algoCode, type: a.algoType, brand: a.brand })))
    })
    return () => { active = false }
  }, [supportsContentConfig, brand, isProductDimension, contentBusinessType])

  /** 团购分类：类目/自定义模式用分类兜底；商品维度算法模式也以商品类目兜底，同样需要类目候选 */
  useEffect(() => {
    setCategories([])
    if (!supportsContentConfig || (!isProductDimension && useAlgorithmSlots) || !brand) return
    let active = true
    fetchWaterfallCategories(contentType, brand, catalogChannel).then(list => { if (active) setCategories(list) }).catch(() => { if (active) setCategories([]) })
    return () => { active = false }
  }, [supportsContentConfig, isProductDimension, useAlgorithmSlots, contentType, brand, catalogChannel])

  /** 团购候选（预览补位） */
  useEffect(() => {
    setCandidates([])
    if (!supportsContentConfig || useAlgorithmSlots || !brand || fallbackCategoryIds.length === 0) return
    let active = true
    const exclude = fixedSlots.filter(s => s.status === 1).map(s => s.itemId)
    fetchCategoryCandidates({ contentType, brand, categoryIds: fallbackCategoryIds, excludeItemIds: exclude, sortMode, channel: catalogChannel, limit: 20 })
      .then(list => { if (active) setCandidates(list) })
      .catch(() => { if (active) setCandidates([]) })
    return () => { active = false }
  }, [supportsContentConfig, useAlgorithmSlots, contentType, fallbackCategoryIds, fixedSlots, brand, sortMode, catalogChannel])

  /** 内容型频道自然兜底候选：算法库 → 对应业务线 → 自然流量 → 门店/商品计分，按维度精确取数（门店只列门店、商品只列商品） */
  const [contentNaturalOptions, setContentNaturalOptions] = useState<AlgorithmOption[]>([])
  useEffect(() => {
    if (!supportsContentConfig || !brand) { setContentNaturalOptions([]); return }
    let active = true
    fetchAdAlgorithms({
      page: 1, size: 200, status: 1, brand,
      algoType: AlgorithmType.ORGANIC_TRAFFIC,
      businessType: contentBusinessType,
      targetType: contentType === 'product' ? StarTarget.PRODUCT : StarTarget.STORE,
    })
      .then(res => {
        if (active) setContentNaturalOptions((res.records ?? [])
          .filter(a => a.algoCode)
          .map(a => ({ label: a.algoName, value: a.algoCode as string, type: a.algoType, brand: a.brand as string | undefined })))
      })
      .catch(() => { if (active) setContentNaturalOptions([]) })
    return () => { active = false }
  }, [supportsContentConfig, contentBusinessType, brand, contentType])

  /** 自然流量兜底算法选项：内容型频道（团购/超市）取维度化候选，美食外卖取通用列表中的 type7 */
  const naturalAlgoOptions = useMemo(
    () => supportsContentConfig ? contentNaturalOptions : algorithmOptions.filter(a => a.type === NATURAL_ALGORITHM_TYPE),
    [supportsContentConfig, contentNaturalOptions, algorithmOptions])

  /** 自然流量兜底算法下拉选项：名称后展示算法ID */
  const naturalAlgoDisplayOptions = useMemo(() => naturalAlgoOptions.map(a => ({ label: `${a.label}（${a.value}）`, value: a.value })), [naturalAlgoOptions])

  /** 编辑/详情：加载数据 */
  useEffect(() => {
    const key = isLocal ? localKey(localIdParam) : isServer ? serverKey(Number(editIdParam)) : draftKey
    const returned = readDraft(key)
    if (returned && !isDetailMode && (!isNew || returned.businessType === bizParam)) {
      applyDraft(returned)
      setHasUnsavedChanges(true)
      return
    }
    if (isNew) return
    if (isLocal) {
      const d = getLocalStrategy(localIdParam)
      if (d) applyDraft(d)
      else message.error(t('promotionSlotConfig:recordNotFound'))
      return
    }
    let active = true
    const id = Number(editIdParam)
    fetchWaterfallDetail(id)
      .then(detail => { if (active) applyDraft(buildDraftFromServer(detail, getExtension(id))) })
      .catch(err => {
        if (!active) return
        if (isBackendUnavailable(err)) message.warning(t('promotionSlotConfig:backendUnavailable'))
        else message.error(t('promotionSlotConfig:loadDetailFailed'))
      })
    return () => { active = false }
  }, [editIdParam, localIdParam, location.key, isNew, isLocal, isServer, isDetailMode, draftKey, bizParam, applyDraft, t])

  /** 组装当前草稿：团购已服务端化，source 不再整体走 local；超市新记录非算法模式仍存本地。 */
  const buildDraft = (): WaterfallDraft => {
    const values = form.getFieldsValue()
    return {
      key: draftKey,
      source: isLocal || (!isGroupBuy && !isServer && !useAlgorithmSlots) ? 'local' : 'server',
      id: isServer ? Number(editIdParam) : undefined,
      localId: isLocal ? localIdParam : (isNew && !isGroupBuy && !useAlgorithmSlots ? draftKey.replace(/^new_/, '') : undefined),
      strategyName: values.promotionName || '',
      brand: values.app,
      businessType,
      contentType,
      displayCategoryMode: useAlgorithmSlots ? 'algorithm' : displayCategoryMode,
      sortMode,
      layoutColumns,
      bizChannel,
      filterDislike: filterDislike ? 1 : 2,
      status: strategyStatus,
      // 自然兜底在草稿里无条件保留：类目/自定义模式同样要进坑位页再返回，
      // 若按 useAlgorithmSlots 置空，返回后必填的自然流量兜底算法会被清掉（保存被拦）。
      // 是否随请求下发仍由 handleSave 的 naturalActive 裁决。
      naturalAlgoId: naturalAlgoId ?? null,
      naturalAlgoName,
      algoSlots: hasAdSlots ? algoSlots : [],
      fallbackCategoryIds: useAlgorithmSlots ? [] : fallbackCategoryIds,
      fixedSlots: useAlgorithmSlots ? [] : fixedSlots,
      businessConfirmed: true,
    }
  }

  /** 进入坑位配置页：仅校验所属品牌（不校验瀑布流名称） */
  const handleGoSlots = async () => {
    if (importBusyRef.current) return
    try { await form.validateFields(['app']) } catch { return }
    if (!writeDraft(buildDraft())) { message.error(t('promotionSlotConfig:localSaveFailed')); return }
    setCustomNaturalFlag(draftKey, customNaturalOn)
    const q = new URLSearchParams({ key: draftKey })
    if (isDetailMode) q.set('mode', 'detail')
    navigate(`/promotion-slot-config-slots?${q.toString()}`)
  }

  /**
   * 打开规则引用页：先写完整草稿（含自定义自然开关），引用页才能读到真实来源类型；
   * 引用选择只落到草稿待保存项，瀑布流底部保存成功后才写正式绑定。
   */
  const handleOpenRuleBinding = async () => {
    if (importBusyRef.current) return
    try { await form.validateFields(['app']) } catch { return }
    const draft = buildDraft()
    if (!writeDraft(draft)) { message.error(t('promotionSlotConfig:localSaveFailed')); return }
    setCustomNaturalFlag(draftKey, customNaturalOn)
    const q = new URLSearchParams({ wfKey: draftKey, wfName: form.getFieldValue('promotionName') || '未命名瀑布流', biz: businessType, channel: channelOfDraft(draft) })
    if (isDetailMode) q.set('mode', 'detail')
    if (isServer) q.set('retId', editIdParam)
    if (isLocal) q.set('retLocalId', localIdParam)
    if (isNew) { q.set('retBiz', businessType); q.set('retDraftKey', draftKey) }
    navigate(`/promotion-slot-config-rules/binding?${q.toString()}`)
  }

  /** 把引用页写入草稿的待保存选择落到正式绑定（阶段1仅本地演示存储，不动后端请求） */
  const applyPendingRuleBinding = (formalKey: string, draft: WaterfallDraft): { ok: boolean; error?: string } => {
    const choice = getPendingRuleChoice(draftKey)
    const context = {
      channel: channelOfDraft(draft),
      types: instanceTypesOf(draft, customNaturalOn),
    }
    if (choice === undefined) {
      return validateExistingBinding(formalKey, context)
    }
    if (choice === 'none') {
      if (!removeBinding(formalKey)) return { ok: false, error: '解除引用失敗：本地存儲不可寫' }
    } else {
      const res = saveBinding(formalKey, choice, context)
      if (!res.ok) return { ok: false, error: res.error ?? '規則引用綁定失敗' }
    }
    setPendingRuleChoice(draftKey, null)
    return { ok: true }
  }

  /** 内容类型切换（团购）：坑位/兜底绑定展示维度，切换即全量清空重配 */
  const handleChangeContentType = (next: WaterfallContentType) => {
    if (next === contentType || importBusyRef.current) return
    setImportIssues([])
    const apply = () => {
      setContentType(next)
      setFallbackCategoryIds([])
      setFixedSlots([])
      setAlgoSlots([])
      setNaturalAlgoId(undefined)
      setNaturalAlgoName(undefined)
      setHasUnsavedChanges(true)
    }
    const hasConfig = fallbackCategoryIds.length > 0 || fixedSlots.length > 0 || algoSlots.length > 0 || !!naturalAlgoId
    if (!hasConfig) { apply(); return }
    Modal.confirm({
      icon: <div className="confirm-icon-wrapper"><span className="confirm-icon-text">!</span></div>,
      title: t('promotionSlotConfig:switchContentTypeTitle'),
      className: 'custom-confirm-modal',
      content: t('promotionSlotConfig:switchContentTypeContent'),
      okText: t('common:confirm'),
      cancelText: t('common:cancel'),
      onOk: apply,
    })
  }

  /** 展示类目切换：只保留新模式允许的内容来源，避免分类与固定内容混用 */
  const handleChangeDisplayCategoryMode = (next: WaterfallDisplayCategoryMode) => {
    if (next === displayCategoryMode || importBusyRef.current) return
    const apply = () => {
      setDisplayCategoryMode(next)
      setImportIssues([])
      // 门店类目/商品类目只用分类，自定义只用固定内容，算法提供两者都不用
      if (next !== 'category') setFallbackCategoryIds([])
      if (next !== 'custom') setFixedSlots([])
      // 自定义模式不允许算法坑位（后端 validateConfiguration 会拒）；算法提供↔类目互切时坑位语义不变，予以保留
      if (next === 'custom') setAlgoSlots([])
      setHasUnsavedChanges(true)
    }
    const hasConfig = fallbackCategoryIds.length > 0 || fixedSlots.length > 0 || algoSlots.length > 0
    if (!hasConfig) { apply(); return }
    Modal.confirm({
      icon: <div className="confirm-icon-wrapper"><span className="confirm-icon-text">!</span></div>,
      title: t('promotionSlotConfig:switchDisplayCategoryTitle'),
      className: 'custom-confirm-modal',
      content: t('promotionSlotConfig:switchDisplayCategoryContent'),
      okText: t('common:confirm'),
      cancelText: t('common:cancel'),
      onOk: apply,
    })
  }

  /** 品牌切换（团购）：清理不兼容配置 */
  const handleChangeBrand = () => {
    if (!supportsContentConfig) return
    setImportIssues([])
    setFallbackCategoryIds([])
    setFixedSlots([])
    setAlgoSlots([])
    setNaturalAlgoId(undefined)
    setNaturalAlgoName(undefined)
    setCandidates([])
  }

  const handleChangeBizChannel = (next: WaterfallBizChannel) => {
    if (next === bizChannel) return
    const apply = () => {
      // 业务频道切换后，原规则引用只在新频道仍兼容时保留；否则写为待保存解绑。
      const pendingChoice = getPendingRuleChoice(draftKey)
      const formalRuleId = getFormalBinding(draftKey)?.ruleId
      const activeRuleId = pendingChoice === undefined ? formalRuleId : (pendingChoice === 'none' ? '' : pendingChoice)
      const activeRule = activeRuleId ? getRule(activeRuleId) : undefined
      if (activeRule && activeRule.businessChannel !== next) {
        // 既有服務端策略可能尚未寫會話草稿；先落當前草稿，才能持久化「待解綁」。
        if (!writeDraft(buildDraft()) || !setPendingRuleChoice(draftKey, 'none')) {
          message.error(t('promotionSlotConfig:localSaveFailed'))
          return
        }
        message.warning('業務頻道已切換，原規則引用已解除，請重新設置')
      }
      setBizChannel(next)
      setContentType('store')
      setDisplayCategoryMode(next === 'supermarket' ? 'category' : 'algorithm')
      setFallbackCategoryIds([])
      setFixedSlots([])
      setAlgoSlots([])
      setNaturalAlgoId(undefined)
      setNaturalAlgoName(undefined)
      setImportIssues([])
      setHasUnsavedChanges(true)
    }
    if (fixedSlots.length || algoSlots.length || fallbackCategoryIds.length || naturalAlgoId) {
      Modal.confirm({ icon: <div className="confirm-icon-wrapper"><span className="confirm-icon-text">!</span></div>,
        title: t('promotionSlotConfig:switchChannelTitle'), content: t('promotionSlotConfig:switchChannelHint'), className: 'custom-confirm-modal', okText: t('common:confirm'), cancelText: t('common:cancel'), onOk: apply })
    } else apply()
  }

  const toggleSlotStatus = (position: number) => {
    if (!hasAdSlots) setFixedSlots(prev => prev.map(s => s.position === position ? { ...s, status: s.status === 1 ? 2 : 1 } : s))
    else setAlgoSlots(prev => prev.map(s => s.position === position ? { ...s, status: s.status === 1 ? 2 : 1 } : s))
    setHasUnsavedChanges(true)
  }

  const deleteSlot = (position: number) => {
    Modal.confirm({
      icon: <div className="confirm-icon-wrapper"><span className="confirm-icon-text">!</span></div>,
      title: t('common:confirmDelete'),
      className: 'custom-confirm-modal',
      content: t(hasAdSlots ? 'promotionSlotConfig:deleteSlotConfirm' : 'promotionSlotConfig:deleteFixedSlotConfirm', { pos: position }),
      okText: t('common:confirm'), cancelText: t('common:cancel'), okButtonProps: { danger: true },
      onOk: () => {
        if (!hasAdSlots) setFixedSlots(prev => prev.filter(s => s.position !== position))
        else setAlgoSlots(prev => prev.filter(s => s.position !== position))
        setHasUnsavedChanges(true)
      },
    })
  }

  const handleReturnToList = () => {
    clearDraft()
    navigate(`/promotion-slot-config?biz=${businessType}`)
  }

  const handleBack = () => {
    if (importBusyRef.current) return
    if (hasUnsavedChanges && !isDetailMode) {
      Modal.confirm({
        icon: <div className="confirm-icon-wrapper"><span className="confirm-icon-text">!</span></div>,
        title: t('promotionSlotConfig:discardConfirmTitle'),
        content: t('promotionSlotConfig:discardConfirmContent'),
        okText: t('promotionSlotConfig:discardConfirmOk'), cancelText: t('promotionSlotConfig:discardConfirmCancel'),
        okButtonProps: { danger: true },
        className: 'custom-confirm-modal',
        onOk: handleReturnToList,
      })
    } else handleReturnToList()
  }

  const handleSave = async () => {
    if (importBusyRef.current) return
    try {
      const values = await form.validateFields()
      // 自然兜底是否必填：内容型频道(团购/超市)=算法提供/类目恒需、自定义仅在启用自然时需；美食外卖=算法模式需
      const naturalActive = supportsContentConfig ? (displayCategoryMode !== 'custom' || customNaturalOn) : useAlgorithmSlots
      if (naturalActive && !naturalAlgoId) { message.warning(t('promotionSlotConfig:fallbackAlgoRequired')); return }
      if (contentCategoryMode && displayCategoryMode === 'category' && fallbackCategoryIds.length === 0) { message.warning(t('promotionSlotConfig:categoryFallbackRequired')); return }
      // 自定义模式不提供分类兜底，必须至少配置一个启用的固定展示内容
      if (contentCategoryMode && displayCategoryMode === 'custom' && !fixedSlots.some(s => s.status === 1)) { message.warning(t('promotionSlotConfig:fixedSlotRequired')); return }

      // 规则引用必须在瀑布流落库前校验：待选规则或原引用不可用时直接阻止保存。
      const draftForRuleCheck = buildDraft()
      const ruleContext = {
        channel: channelOfDraft(draftForRuleCheck),
        types: instanceTypesOf(draftForRuleCheck, customNaturalOn),
      }
      const pendingRuleChoice = getPendingRuleChoice(draftKey)
      if (pendingRuleChoice && pendingRuleChoice !== 'none') {
        const issue = ruleReferenceIssue(pendingRuleChoice, ruleContext)
        if (issue) { message.warning(`規則引用不可用：${issue}`); return }
      } else if (pendingRuleChoice === undefined) {
        const existingFormalKey = isServer ? serverKey(Number(editIdParam)) : isLocal ? localKey(localIdParam) : null
        if (existingFormalKey) {
          const result = validateExistingBinding(existingFormalKey, ruleContext)
          if (!result.ok) { message.warning(result.error ?? '原規則引用不可用，請重新設置'); return }
        }
      }

      setSaving(true)

      if (isGroupBuy || isSupermarket) {
        // 团购/超市百货：全量走后端——业务线/展示维度/内容来源/类目兜底/固定内容落 biz_ad_waterfall，
        // 前端校验不是安全边界，维度匹配与模式一致性由后端 validateSlots 再裁决。
        const request: WaterfallStrategyRequest = {
          strategyName: values.promotionName,
          brand: values.app,
          businessType: isGroupBuy ? BUSINESS_TYPE_CODE.groupBuy : BUSINESS_TYPE_CODE.delivery,
          contentType: CONTENT_TYPE_CODE[contentType],
          displayCategoryMode,
          layoutColumns,
          bizChannel: isGroupBuy ? 'groupBuy' : 'supermarket',
          sortMode,
          filterDislike: filterDislike ? 1 : 2,
          status: isServer ? undefined : 1,
          naturalAlgoId: naturalActive ? naturalAlgoId ?? null : null,
          slots: hasAdSlots ? algoSlots.map(item => ({ slotPosition: item.position, algoId: item.algorithmId, status: item.status })) : [],
          fallbackCategoryIds: displayCategoryMode === 'category' ? fallbackCategoryIds : [],
          fixedSlots: displayCategoryMode === 'custom'
            ? fixedSlots.map(s => ({ slotPosition: s.position, itemId: s.itemId, itemName: s.itemName, categoryId: s.categoryId, categoryName: s.categoryName, stock: s.stock, status: s.status }))
            : [],
        }
        let serverId = isServer ? Number(editIdParam) : undefined
        try {
          if (isServer) { const res = await updateWaterfall(serverId as number, request); serverId = res.id ?? serverId }
          else { const res = await createWaterfall(request); serverId = res.id }
        } catch { message.error(t('promotionSlotConfig:saveFailed')); setSaving(false); return }
        // 配置真值已进后端：清理同一记录的历史本地痕迹与升级前本地草稿，防止扩展/草稿盖掉服务端回显
        if (serverId != null) removeExtension(serverId)
        if (isLocal && localIdParam) removeLocalStrategy(localIdParam)
        const bindingResult: { ok: boolean; error?: string } = serverId != null ? applyPendingRuleBinding(serverKey(serverId), buildDraft()) : { ok: true }
        if (bindingResult.ok) message.success(t('promotionSlotConfig:saveSuccessMsg'))
        else message.warning(`瀑布流已保存，但規則引用未通過校驗或保存：${bindingResult.error ?? '本地存儲不可寫'}`)
        handleReturnToList()
        return
      }

      if (isServer && contentCategoryMode) {
        const draft = buildDraft()
        const ok = setExtension(Number(editIdParam), { businessType, bizChannel, contentType, displayCategoryMode, sortMode, layoutColumns, fallbackCategoryIds, fixedSlots, confirmed: true, localDraft: draft })
        if (!ok) { message.error(t('promotionSlotConfig:localSaveFailed')); return }
        const bindingResult = applyPendingRuleBinding(serverKey(Number(editIdParam)), draft)
        if (bindingResult.ok) message.success(t('promotionSlotConfig:localSaveSuccess'))
        else message.warning(`瀑布流已保存，但規則引用未通過校驗或保存：${bindingResult.error ?? '本地存儲不可寫'}`)
        handleReturnToList()
        return
      }

      if (!isGroupBuy && !isLocal && useAlgorithmSlots) {
        // 外卖：基础字段走后端接口，扩展字段走本地
        const request: WaterfallStrategyRequest = {
          strategyName: values.promotionName,
          brand: values.app,
          naturalAlgoId: naturalAlgoId ?? null,
          filterDislike: filterDislike ? 1 : 2,
          status: isServer ? undefined : 1,
          slots: algoSlots.map(item => ({ slotPosition: item.position, algoId: item.algorithmId, status: item.status })),
        }
        let serverId = isServer ? Number(editIdParam) : undefined
        try {
          if (isServer) { const res = await updateWaterfall(serverId as number, request); serverId = res.id ?? serverId }
          else { const res = await createWaterfall(request); serverId = res.id }
        } catch { message.error(t('promotionSlotConfig:saveFailed')); setSaving(false); return }
        const extOk = serverId != null && setExtension(serverId, { businessType: 'delivery', contentType, displayCategoryMode: displayCategoryMode === 'algorithm' ? 'algorithm' : (isSupermarket ? 'category' : 'algorithm'), sortMode, layoutColumns, bizChannel, fallbackCategoryIds: [], fixedSlots: [], confirmed: true })
        const bindingResult: { ok: boolean; error?: string } = serverId != null ? applyPendingRuleBinding(serverKey(serverId), buildDraft()) : { ok: true }
        if (bindingResult.ok) message.success(t('promotionSlotConfig:saveSuccessMsg'))
        else message.warning(`瀑布流已保存，但規則引用未通過校驗或保存：${bindingResult.error ?? '本地存儲不可寫'}`)
        if (!extOk) message.warning(t('promotionSlotConfig:extSaveFailed'))
        handleReturnToList()
        return
      }

      // 超市百货新记录非算法模式：整体存本地（团购已服务端化），不向算法坑位接口塞门店/商品
      const draft = buildDraft()
      const localId = isLocal ? localIdParam : newLocalId()
      const saved: WaterfallDraft = { ...draft, source: 'local', localId, key: localKey(localId) }
      const ok = upsertLocalStrategy(saved)
      if (!ok) { message.error(t('promotionSlotConfig:localSaveFailed')); setSaving(false); return }
      const bindingResult = applyPendingRuleBinding(saved.key, saved)
      if (bindingResult.ok) message.success(t('promotionSlotConfig:localSaveSuccess'))
      else message.warning(`瀑布流已保存，但規則引用未通過校驗或保存：${bindingResult.error ?? '本地存儲不可寫'}`)
      handleReturnToList()
    } catch {
      /* validateFields 失败由表单提示 */
    } finally {
      setSaving(false)
    }
  }

  const handleDownloadTemplate = async () => {
    try {
      const blob = await createWaterfallImportTemplate()
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `${contentType}-waterfall-template.xlsx`
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch { message.error(t('promotionSlotConfig:templateFailed')) }
  }

  const handleImport = async (file: File) => {
    if (isDetailMode || useAlgorithmSlots || importBusyRef.current) return
    if (!brand) { message.warning(t('common:selectBrand')); return }
    if (!file.name.toLowerCase().endsWith('.xlsx') || file.size > 2 * 1024 * 1024) { message.warning(t('promotionSlotConfig:importFileInvalid')); return }
    importBusyRef.current = true
    setImporting(true)
    setImportIssues([])
    try {
      const parsed = await parseWaterfallExcel(await file.arrayBuffer())
      if (parsed.issues.length) { setImportIssues(parsed.issues); return }
      const items = await fetchCatalogByIds(contentType, parsed.rows.map(row => row.itemId), catalogChannel)
      const result = resolveWaterfallImport(parsed.rows, items, fixedSlots, contentType, brand)
      if (result.issues.length) { setImportIssues(result.issues); return }
      setFixedSlots(result.slots)
      setHasUnsavedChanges(true)
      message.success(t('promotionSlotConfig:importSuccess', { count: parsed.rows.length }))
    } catch { message.error(t('promotionSlotConfig:importFailed')) }
    finally { importBusyRef.current = false; setImporting(false) }
  }

  const tAppOptions = useMemo(() => APP_OPTIONS.map(o => ({ label: t(o.labelKey), value: o.value })), [t])
  const tAlgoTypeLabel = useCallback((v: number) => (ALGO_TYPE_LABEL[v] ? t(ALGO_TYPE_LABEL[v]) : t('promotionSlotConfig:algoTypeFallback', { type: v })), [t])

  /** 展示维度文案（类目模式说明的插值参数，与卡片标题的维度标签同源） */
  const contentTypeLabel = t(contentType === 'store' ? 'promotionSlotConfig:contentTypeStore' : 'promotionSlotConfig:contentTypeProduct')

  /** 展示类目说明：门店类目/商品类目只选分类，自定义只配固定内容 */
  const displayCategoryHint = displayCategoryMode === 'category'
    ? (contentType === 'store'
      ? t('promotionSlotConfig:storeCategoryModeHint')
      : t('promotionSlotConfig:productCategoryModeHint'))
    : displayCategoryMode === 'custom'
      ? t('promotionSlotConfig:customModeHint')
      : isProductDimension
        ? t('promotionSlotConfig:productAlgorithmModeHint')
        : t('promotionSlotConfig:sourceHint_algorithm')

  const phoneTitle = t('promotionSlotConfig:waterfallPreview', { appName: t(APP_LABEL[brand ?? 'flashBee'] || 'common:flashBee') })

  /** 团购预览卡片序列：分类模式铺满 8 坑位，自定义模式只到最后一个已配置坑位 */
  const previewCards = useMemo<PreviewCard[]>(() => {
    if (!supportsContentConfig || useAlgorithmSlots) return []
    const maxPos = displayCategoryMode === 'custom'
      ? Math.max(0, ...fixedSlots.filter(s => s.status === 1).map(s => s.position))
      : Math.max(8, ...fixedSlots.map(s => s.position), 0)
    if (maxPos === 0) return []
    return buildGroupBuyPreview(fixedSlots, candidates, maxPos)
  }, [supportsContentConfig, useAlgorithmSlots, displayCategoryMode, fixedSlots, candidates])

  const cardShellStyle: React.CSSProperties = {
    border: '1px solid #e8eaed', borderRadius: 8, background: '#fff',
    padding: '20px 24px', marginBottom: 16, boxShadow: '0 2px 8px rgba(0,0,0,0.04)',
  }
  const cardTitle = (icon: React.ReactNode, iconBg: string, title: string, extra?: React.ReactNode) => (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 20 }}>
      <div style={{ width: 28, height: 28, borderRadius: 6, background: iconBg, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{icon}</div>
      <span style={{ fontSize: 15, fontWeight: 600, color: '#262626' }}>{title}</span>
      {extra}
      <div style={{ flex: 1, height: 1, background: '#f0f0f0', marginLeft: 8 }} />
    </div>
  )

  /** 算法坑位表格列（美食外卖/内容型频道算法模式）：展示位置、算法ID、算法名称、算法类型、状态、操作 */
  const algoColumns: ColumnsType<AlgoSlotDraft> = [
    { title: t('promotionSlotConfig:colPosition'), dataIndex: 'position', key: 'position', width: 90, align: 'center', render: (v: number) => <Tag color="green">{t('promotionSlotConfig:posNum', { pos: v })}</Tag> },
    { title: t('promotionSlotConfig:colAlgoId'), dataIndex: 'algorithmId', key: 'algorithmId', width: 170, render: (v: string) => <code style={{ background: '#f5f5f5', padding: '2px 6px', borderRadius: 4 }}>{v}</code> },
    { title: t('promotionSlotConfig:colAlgoName'), dataIndex: 'algorithmName', key: 'algorithmName', width: 220, ellipsis: true, render: (text: string) => <strong>{text}</strong> },
    { title: t('promotionSlotConfig:colAlgoType'), dataIndex: 'algorithmType', key: 'algorithmType', width: 120, render: (v: number) => <Tag color={ALGO_TYPE_COLOR[v] ?? 'default'}>{tAlgoTypeLabel(v)}</Tag> },
    { title: t('promotionSlotConfig:colStatus'), dataIndex: 'status', key: 'status', width: 90, align: 'center', render: (_: unknown, r) => <Switch size="small" checked={r.status === 1} disabled={isDetailMode || importing} onChange={() => toggleSlotStatus(r.position)} /> },
    ...(!isDetailMode ? [{ title: t('common:colAction'), key: 'action', width: 90, align: 'center' as const, render: (_: unknown, r: AlgoSlotDraft) => <Button type="link" size="small" danger disabled={importing} onClick={() => deleteSlot(r.position)}>{t('common:delete')}</Button> }] : []),
  ]
  /** 固定展示内容列（团购/超市百货）：展示位置、ID、名称、[商品]剩余库存、状态、操作 */
  const fixedColumns: ColumnsType<FixedContentSlot> = [
    { title: t('promotionSlotConfig:colPosition'), dataIndex: 'position', key: 'position', width: 90, align: 'center', render: (v: number) => <Tag color="green">{t('promotionSlotConfig:posNum', { pos: v })}</Tag> },
    { title: t(contentType === 'store' ? 'promotionSlotConfig:colStoreId' : 'promotionSlotConfig:colProductId'), dataIndex: 'itemId', key: 'itemId', width: 170, render: (v: string) => <code style={{ background: '#f5f5f5', padding: '2px 6px', borderRadius: 4 }}>{v}</code> },
    { title: contentType === 'store' ? t('promotionSlotConfig:colStore') : t('promotionSlotConfig:colProduct'), dataIndex: 'itemName', key: 'itemName', width: 220, ellipsis: true, render: (text: string) => <strong>{text}</strong> },
    ...(contentType === 'product' ? [{ title: t('promotionSlotConfig:colStock'), dataIndex: 'stock', key: 'stock', width: 110, align: 'center' as const, render: (v: number | undefined) => v == null ? <span style={{ color: '#8C8C8C' }}>{t('promotionSlotConfig:stockUnlimited')}</span> : <span style={{ fontWeight: 600, color: v === 0 ? '#FF4D4F' : '#52C41A' }}>{v}</span> }] : []),
    { title: t('promotionSlotConfig:colStatus'), dataIndex: 'status', key: 'status', width: 90, align: 'center', render: (_: unknown, r) => <Switch size="small" checked={r.status === 1} disabled={isDetailMode || importing} onChange={() => toggleSlotStatus(r.position)} /> },
    ...(!isDetailMode ? [{ title: t('common:colAction'), key: 'action', width: 90, align: 'center' as const, render: (_: unknown, r: FixedContentSlot) => <Button type="link" size="small" danger disabled={importing} onClick={() => deleteSlot(r.position)}>{t('common:delete')}</Button> }] : []),
  ]

  return (
    <div className="content-area">
      {isDetailMode ? (
        <DetailPageHeader title={t('promotionSlotConfig:slotConfigDetail')} onBack={handleBack} onEdit={() => { const p = new URLSearchParams(searchParams); p.delete('mode'); navigate(`/promotion-slot-config-add?${p.toString()}`) }} menuKey="promotion-slot-config" />
      ) : (
        <div style={{ position: 'relative', background: '#fff', marginBottom: 16, borderRadius: 12, boxShadow: '0 2px 12px rgba(0,0,0,0.06)', overflow: 'hidden' }}>
          <div style={{ height: 3, background: 'linear-gradient(90deg, #E8720C, #F59432, #FFB347, #F59432, #E8720C)', backgroundSize: '200% 100%', animation: 'headerGradientShift 4s ease infinite' }} />
          <div style={{ padding: '16px 24px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', animation: 'headerFadeSlideIn 0.5s ease' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
              <Button type="primary" icon={<ArrowLeftOutlined />} onClick={handleBack} style={{ backgroundColor: '#E8720C', borderColor: '#E8720C', borderRadius: 8, height: 36, padding: '0 16px', display: 'flex', alignItems: 'center', gap: 6 }}>
                {t('common:back')}
              </Button>
              <div style={{ width: 1, height: 20, background: '#E8E8E8' }} />
              <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: '#1890ff' }}>
                {isNew ? t('promotionSlotConfig:addSlotConfig') : t('promotionSlotConfig:editSlotConfig')}
                <Tag color={isGroupBuy ? 'orange' : 'blue'} style={{ marginLeft: 10, verticalAlign: 'middle' }}>{t(BUSINESS_TYPE_LABEL_KEY[businessType])}</Tag>
              </h2>
            </div>
          </div>
        </div>
      )}

      {isSupermarket && (
        <Alert type="warning" showIcon style={{ marginBottom: 16 }} message={t('promotionSlotConfig:supermarketLocalBanner')} />
      )}

      {/* 基础信息 */}
      <div style={cardShellStyle}>
        {cardTitle(<AppstoreOutlined style={{ fontSize: 14, color: '#1890ff' }} />, '#e6f7ff', t('promotionSlotConfig:basicInfo'))}
        <Form form={form} layout="vertical" disabled={isDetailMode || importing} onValuesChange={() => setHasUnsavedChanges(true)}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 16 }}>
            <Form.Item label={t('promotionSlotConfig:waterfallNameLabel')} name="promotionName" rules={[{ required: true, message: t('promotionSlotConfig:enterWaterfallName') }]} style={{ marginBottom: 0 }}>
              <Input placeholder={t('promotionSlotConfig:enterWaterfallName')} allowClear />
            </Form.Item>
            <Form.Item label={t('common:brand')} name="app" rules={[{ required: true, message: t('common:selectBrand') }]} style={{ marginBottom: 0 }}>
              <Select placeholder={t('common:selectBrand')} options={tAppOptions} onChange={handleChangeBrand} />
            </Form.Item>
            {isGroupBuy ? (
              <Form.Item label={t('promotionSlotConfig:colBizChannel')} style={{ marginBottom: 0 }}>
                <Select value="groupBuy" disabled options={[{ label: t('promotionSlotConfig:bizGroupBuy'), value: 'groupBuy' }]} />
              </Form.Item>
            ) : (
              <Form.Item label={t('promotionSlotConfig:colBizChannel')} style={{ marginBottom: 0 }}>
                <Select
                  value={bizChannel}
                  disabled={isDetailMode || importing}
                  onChange={handleChangeBizChannel}
                  options={BIZ_CHANNEL_OPTIONS.map(o => ({ label: t(o.labelKey), value: o.value }))}
                />
              </Form.Item>
            )}
          </div>
        </Form>
      </div>

      {/* 展示与过滤设置 */}
      <div style={cardShellStyle}>
        {cardTitle(<AppstoreOutlined style={{ fontSize: 14, color: '#722ed1' }} />, '#f9f0ff', t('promotionSlotConfig:displayFilterSection'))}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 24, alignItems: 'start' }}>
          {supportsContentConfig && (
            <div>
              <div style={{ fontSize: 13, color: '#595959', marginBottom: 8 }}>{t('promotionSlotConfig:displayDimension')}</div>
              <Radio.Group name="waterfall-dimension" aria-label={t('promotionSlotConfig:displayDimension')} value={contentType} disabled={isDetailMode || importing} onChange={e => handleChangeContentType(e.target.value as WaterfallContentType)}>
                {CONTENT_TYPE_OPTIONS.filter(o => supportsContentConfig || o.value === 'store').map(o => <Radio.Button key={o.value} value={o.value}>{t(o.labelKey)}</Radio.Button>)}
              </Radio.Group>
            </div>
          )}
          {!isGroupBuy && bizChannel === 'food' && (
            <div>
              <div style={{ fontSize: 13, color: '#595959', marginBottom: 8 }}>{t('promotionSlotConfig:colLayout')}</div>
              <Radio.Group name="waterfall-layout" aria-label={t('promotionSlotConfig:colLayout')} value={layoutColumns} disabled={isDetailMode || importing} onChange={e => { setLayoutColumns(e.target.value as WaterfallLayoutColumns); setHasUnsavedChanges(true) }}>
                {LAYOUT_OPTIONS.map(o => <Radio key={o.value} value={o.value}>{t(o.labelKey)}</Radio>)}
              </Radio.Group>
            </div>
          )}
          {/* 内容型频道商品维度不提供「过滤用户不喜欢」（2026-11-28 用户口径） */}
          {!(supportsContentConfig && contentType === 'product') && (
            <div>
              <div style={{ fontSize: 13, color: 'var(--text-2)', marginBottom: 8 }}>
                {t('promotionSlotConfig:filterDislike')}
                <Popover content={<div style={{ maxWidth: 300, fontSize: 12, lineHeight: '20px', color: 'var(--text-2)' }}>{t('promotionSlotConfig:filterDislikePopover')}</div>} trigger="hover">
                  <QuestionCircleOutlined style={{ color: 'var(--text-3)', fontSize: 13, cursor: 'pointer', marginLeft: 6 }} />
                </Popover>
              </div>
              <Switch aria-label={t('promotionSlotConfig:filterDislike')} checked={filterDislike} disabled={isDetailMode || importing} checkedChildren={t('promotionSlotConfig:enabled')} unCheckedChildren={t('promotionSlotConfig:disabled')} onChange={c => { setFilterDislike(c); setHasUnsavedChanges(true) }} />
            </div>
          )}
          {/* 自然流量兜底算法提前到绑定区之前：与展示佈局／過濾不喜歡／交互式推薦算法同排四配置（2026-11-25 用户口径）。 */}
          {!supportsContentConfig && (
            <div>
              <div style={{ fontSize: 13, color: 'var(--text-2)', marginBottom: 8 }}>
                <span style={{ color: 'var(--danger)', marginRight: 4 }}>*</span>
                {t('promotionSlotConfig:naturalFallback')}
                <Popover content={<div style={{ maxWidth: 320, fontSize: 12, lineHeight: '20px', color: 'var(--text-2)' }}>{t('promotionSlotConfig:naturalFallbackPopover')}</div>} trigger="hover">
                  <QuestionCircleOutlined style={{ color: 'var(--text-3)', fontSize: 13, cursor: 'pointer', marginLeft: 6 }} />
                </Popover>
              </div>
              <Select
                value={naturalAlgoId}
                onChange={(val) => { setNaturalAlgoId(val); setNaturalAlgoName(algorithmOptions.find(a => a.value === val)?.label); setHasUnsavedChanges(true) }}
                placeholder={t('promotionSlotConfig:selectFallbackAlgo')} allowClear showSearch optionFilterProp="label"
                style={{ width: '100%', maxWidth: 320 }} disabled={isDetailMode || importing}
                options={naturalAlgoDisplayOptions}
              />
              <div style={{ fontSize: 12, color: '#8c8c8c', marginTop: 6 }}>{t('promotionSlotConfig:naturalFallbackHint')}</div>
            </div>
          )}
          {/* 相似推荐场景绑定：内容型频道（团购/超市）改造页不展示交互式推荐算法（2026-11-28 用户口径）。 */}
          {!supportsContentConfig && (
            <WaterfallBinding waterfallId={isServer ? Number(editIdParam) : undefined} brand={brand}
              businessType={1} bizChannel={bizChannel === 'supermarket' ? 2 : 1}
              contentType={contentType} columns={layoutColumns} readOnly={isDetailMode || importing} />
          )}
          {supportsContentConfig && (
            <div>
              <label htmlFor="waterfall-display-category" style={{ display: 'block', fontSize: 13, color: '#595959', marginBottom: 8 }}>{t('promotionSlotConfig:displayCategory')}</label>
              <Select<WaterfallDisplayCategoryMode>
                id="waterfall-display-category"
                value={displayCategoryMode}
                disabled={isDetailMode || importing}
                style={{ width: '100%' }}
                onChange={handleChangeDisplayCategoryMode}
                options={[
                  { value: 'algorithm', label: t('promotionSlotConfig:sourceAlgorithm') },
                  { value: 'category', label: t(contentType === 'store' ? 'promotionSlotConfig:storeCategories' : 'promotionSlotConfig:productCategories') },
                  { value: 'custom', label: t('promotionSlotConfig:sourceCustom') },
                ]}
              />
              <div style={{ fontSize: 12, color: '#8C8C8C', marginTop: 8 }}>{displayCategoryHint}</div>
            </div>
          )}
          {/* 内容型频道自定义：启用自然流量算法开关（关=按导入/新增顺序，开=按自然流量算法排序） */}
          {supportsContentConfig && displayCategoryMode === 'custom' && (
            <div>
              <div style={{ fontSize: 13, color: 'var(--text-2)', marginBottom: 8 }}>
                {t('promotionSlotConfig:enableNaturalAlgo')}
                <Popover content={<div style={{ maxWidth: 320, fontSize: 12, lineHeight: '20px', color: 'var(--text-2)' }}>{t('promotionSlotConfig:enableNaturalAlgoPopover')}</div>} trigger="hover">
                  <QuestionCircleOutlined style={{ color: 'var(--text-3)', fontSize: 13, cursor: 'pointer', marginLeft: 6 }} />
                </Popover>
              </div>
              <Switch aria-label={t('promotionSlotConfig:enableNaturalAlgo')} checked={customNaturalOn} disabled={isDetailMode || importing} checkedChildren={t('promotionSlotConfig:enabled')} unCheckedChildren={t('promotionSlotConfig:disabled')} onChange={c => { setCustomNaturalOn(c); setHasUnsavedChanges(true) }} />
            </div>
          )}
          {/* 内容型频道：自然流量兜底算法（算法提供/类目恒显；自定义仅启用时显示） */}
          {supportsContentConfig && (displayCategoryMode !== 'custom' || customNaturalOn) && (
            <div>
              <div style={{ fontSize: 13, color: '#595959', marginBottom: 8 }}>
                <span style={{ color: '#FF4D4F', marginRight: 4 }}>*</span>
                {t('promotionSlotConfig:naturalFallback')}
                <Popover content={<div style={{ maxWidth: 320, fontSize: 12, lineHeight: '20px', color: '#595959' }}>{t('promotionSlotConfig:naturalFallbackPopover')}</div>} trigger="hover">
                  <QuestionCircleOutlined style={{ color: 'var(--text-3)', fontSize: 13, cursor: 'pointer', marginLeft: 6 }} />
                </Popover>
              </div>
              <Select
                aria-label={t('promotionSlotConfig:naturalFallback')}
                value={naturalAlgoId}
                onChange={(val) => { setNaturalAlgoId(val); setNaturalAlgoName(algorithmOptions.find(a => a.value === val)?.label); setHasUnsavedChanges(true) }}
                placeholder={t('promotionSlotConfig:selectFallbackAlgo')} allowClear showSearch optionFilterProp="label"
                style={{ width: '100%' }} disabled={isDetailMode || importing || !brand}
                options={naturalAlgoDisplayOptions}
              />
              <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 6 }}>{t('promotionSlotConfig:naturalFallbackHint')}</div>
            </div>
          )}
        </div>
        {/* 分类兜底：仅「门店类目 / 商品类目」模式，分类即唯一内容来源（无固定展示内容） */}
        {supportsContentConfig && displayCategoryMode === 'category' && (
          <div style={{ marginTop: 20, paddingTop: 16, borderTop: '1px solid #f0f0f0' }}>
            <div style={{ maxWidth: 520 }}>
              <div style={{ fontSize: 13, color: '#595959', marginBottom: 8 }}>
                {t('promotionSlotConfig:displayCategoryFilter')}
                <Tag color="orange" style={{ margin: '0 0 0 8px' }}>{t('promotionSlotConfig:requiredFallback')}</Tag>
              </div>
              <Select
                mode="multiple"
                allowClear
                disabled={isDetailMode || importing || !brand}
                aria-label={t('promotionSlotConfig:displayCategoryFilter')}
                style={{ width: '100%' }}
                placeholder={t(contentType === 'store' ? 'promotionSlotConfig:selectStoreCategories' : 'promotionSlotConfig:selectProductCategories')}
                value={fallbackCategoryIds}
                optionFilterProp="label"
                onChange={(vals: string[]) => { setFallbackCategoryIds(vals); setHasUnsavedChanges(true) }}
                options={categories.map(c => ({ label: c.name, value: c.id }))}
                maxTagCount="responsive"
              />
              <div style={{ fontSize: 12, color: '#8C8C8C', marginTop: 8 }}>
                {t('promotionSlotConfig:categoryFallbackHint')}
                {fallbackCategoryIds.length > 0 && (
                  <span style={{ marginLeft: 8, color: '#E8720C' }}>{t('promotionSlotConfig:matchedCount', { count: candidates.length })}</span>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 规则引用一行：完整配置在独立页，本页不再内嵌大段说明与试算 */}
      {/* 新增界面暂时隐藏本模块，编辑与详情保留原有显示及引用逻辑。 */}
      <div style={{ ...cardShellStyle, display: isNew ? 'none' : undefined }}>
        {cardTitle(<AppstoreOutlined style={{ fontSize: 14, color: 'var(--info)' }} />, 'var(--info-soft)', '去重與排序規則')}
        <WaterfallRuleReference
          wfKey={draftKey}
          channel={businessType === 'groupBuy' ? 'groupBuy' : bizChannel}
          onOpen={() => void handleOpenRuleBinding()}
          readOnly={isDetailMode}
        />
      </div>

      {/* 内容型频道：展示位算法列表（算法提供 / 门店类目 / 商品类目） */}
      {supportsContentConfig && (displayCategoryMode === 'algorithm' || displayCategoryMode === 'category') && (
        <div style={cardShellStyle}>
          {cardTitle(<AppstoreOutlined style={{ fontSize: 14, color: 'var(--warning)' }} />, 'var(--warning-soft)', t('promotionSlotConfig:slotAlgoList'))}
          {/* 类目模式说明：配的是算法本身，候选池已由外层展示分类预过滤 */}
          {displayCategoryMode === 'category' && !isDetailMode && (
            <div style={{ fontSize: 12, color: 'var(--text-3)', lineHeight: '20px', marginBottom: 12 }}>
              {t('promotionSlotConfig:categorySlotListHint', { type: contentTypeLabel })}
            </div>
          )}
          {!isDetailMode && (
            <div className="action-section">
              <div className="action-section-right">
                <Button type="primary" icon={<PlusOutlined />} disabled={importing} onClick={handleGoSlots}>{t('promotionSlotConfig:addEditBtn')}</Button>
              </div>
            </div>
          )}
          <Table<AlgoSlotDraft> columns={algoColumns} dataSource={algoSlots} rowKey="position" size="small" pagination={false} scroll={{ y: 360 }} locale={{ emptyText: t('promotionSlotConfig:noConfiguredSlot') }} />
        </div>
      )}

      {/* 内容型频道：固定展示内容配置（自定义，保留导入） */}
      {supportsContentConfig && displayCategoryMode === 'custom' && (
        <div style={cardShellStyle}>
          {cardTitle(<AppstoreOutlined style={{ fontSize: 14, color: 'var(--warning)' }} />, 'var(--warning-soft)', t('promotionSlotConfig:fixedDisplayContent'), <Tag color="orange" style={{ margin: 0 }}>{t(contentType === 'store' ? 'promotionSlotConfig:contentTypeStore' : 'promotionSlotConfig:contentTypeProduct')}</Tag>)}
          {!isDetailMode && (
            <div className="action-section">
              <div className="action-section-left">
                <Space wrap>
                  <Upload accept=".xlsx" maxCount={1} showUploadList={false} disabled={importing || !brand} beforeUpload={file => { void handleImport(file); return false }}>
                    <Button className="btn-import" icon={<UploadOutlined />} loading={importing} disabled={!brand}>{t('promotionSlotConfig:batchImport')}</Button>
                  </Upload>
                  <Button icon={<DownloadOutlined />} onClick={handleDownloadTemplate}>{t('promotionSlotConfig:downloadImportTemplate')}</Button>
                </Space>
              </div>
              <div className="action-section-right">
                <Button type="primary" icon={<PlusOutlined />} disabled={importing} onClick={handleGoSlots}>{t('promotionSlotConfig:addEditBtn')}</Button>
              </div>
            </div>
          )}
          {!isDetailMode && <div style={{ fontSize: 12, color: 'var(--text-3)', lineHeight: '20px', marginBottom: 12 }}>{t('promotionSlotConfig:importHint')}</div>}
          {importIssues.length > 0 && !isDetailMode && (
            <Alert type="error" showIcon style={{ marginBottom: 12 }} message={t('promotionSlotConfig:importRejected', { count: importIssues.length })}
              description={<ul style={{ margin: 0, paddingLeft: 20, maxHeight: 160, overflowY: 'auto' }}>{importIssues.map((issue, index) => (
                <li key={`${issue.row}-${issue.code}-${index}`}>{issue.row > 0 ? t('promotionSlotConfig:importRow', { row: issue.row }) : ''}{issue.itemId ? ` ${issue.itemId}：` : ''}{t(`promotionSlotConfig:importIssue_${issue.code}`)}</li>
              ))}</ul>}
            />
          )}
          <Table<FixedContentSlot> columns={fixedColumns} dataSource={fixedSlots} rowKey="position" size="small" pagination={false} scroll={{ y: 360 }} locale={{ emptyText: t('promotionSlotConfig:noFixedSlot') }} />
        </div>
      )}

      {/* 美食外卖：保留原有坑位列表（手机预览已全局取消） */}
      {!supportsContentConfig && (leftHasCard || showMobilePreview) && (
      <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap', alignItems: 'flex-start', justifyContent: leftHasCard ? 'flex-start' : 'center' }}>
        {leftHasCard && (
        <div style={{ flex: '1 1 480px', minWidth: 0 }}>
          {/* 兜底区域（仅团购门店/超市百货算法模式；商品维度不支持门店型自然流量） */}
          {supportsContentConfig && !isProductDimension && useAlgorithmSlots && (
            <div style={cardShellStyle}>
              {cardTitle(<AppstoreOutlined style={{ fontSize: 14, color: '#FA8C16' }} />, '#FFF7F0', t('promotionSlotConfig:naturalFallback'))}
              <Select
                aria-label={t('promotionSlotConfig:naturalFallback')}
                value={naturalAlgoId}
                disabled={isDetailMode || importing || !brand}
                showSearch allowClear optionFilterProp="label"
                style={{ width: '100%' }}
                placeholder={t('promotionSlotConfig:selectFallbackAlgo')}
                options={naturalAlgoDisplayOptions}
                onChange={value => { setNaturalAlgoId(value); setNaturalAlgoName(naturalAlgoOptions.find(a => a.value === value)?.label); setHasUnsavedChanges(true) }}
              />
              <div style={{ fontSize: 12, color: '#8C8C8C', marginTop: 8 }}>{t('promotionSlotConfig:channelAlgorithmHint')}</div>
            </div>
          )}

          {/* 商品维度算法模式：商品类目兜底（门店型自然流量不可用） */}
          {isProductDimension && useAlgorithmSlots && (
            <div style={cardShellStyle}>
              {cardTitle(<AppstoreOutlined style={{ fontSize: 14, color: 'var(--warning)' }} />, 'var(--warning-soft)', t('promotionSlotConfig:productCategoryFallback'))}
              <Select
                mode="multiple"
                aria-label={t('promotionSlotConfig:productCategoryFallback')}
                value={fallbackCategoryIds}
                disabled={isDetailMode || importing || !brand}
                allowClear
                optionFilterProp="label"
                style={{ width: '100%' }}
                placeholder={t('promotionSlotConfig:selectProductCategories')}
                options={categories.map(c => ({ label: c.name, value: c.id }))}
                maxTagCount="responsive"
                onChange={(vals: string[]) => { setFallbackCategoryIds(vals); setHasUnsavedChanges(true) }}
              />
              <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 8 }}>{t('promotionSlotConfig:productCategoryFallbackHint')}</div>
            </div>
          )}

          {/* 坑位列表：算法提供 = 算法坑位；自定义 = 固定展示内容（门店/商品） */}
          <div style={cardShellStyle}>
            {cardTitle(
              <AppstoreOutlined style={{ fontSize: 14, color: '#fa8c16' }} />, '#fff7e6',
              useAlgorithmSlots ? t('promotionSlotConfig:slotAlgoList') : t('promotionSlotConfig:fixedDisplayContent'),
              useAlgorithmSlots ? undefined : (
                <Tag color="orange" style={{ margin: 0 }}>{t(contentType === 'store' ? 'promotionSlotConfig:contentTypeStore' : 'promotionSlotConfig:contentTypeProduct')}</Tag>
              ),
            )}
            {!isDetailMode && (
              <div className="action-section">
                {!useAlgorithmSlots && <div className="action-section-left">
                  <Space wrap>
                    <Upload accept=".xlsx" maxCount={1} showUploadList={false} disabled={importing || !brand} beforeUpload={file => { void handleImport(file); return false }}>
                      <Button className="btn-import" icon={<UploadOutlined />} loading={importing} disabled={!brand}>{t('promotionSlotConfig:batchImport')}</Button>
                    </Upload>
                    <Button icon={<DownloadOutlined />} onClick={handleDownloadTemplate}>{t('promotionSlotConfig:downloadImportTemplate')}</Button>
                  </Space>
                </div>}
                <div className="action-section-right">
                  <Button type="primary" icon={<PlusOutlined />} disabled={importing} onClick={handleGoSlots}>{t('promotionSlotConfig:addEditBtn')}</Button>
                </div>
              </div>
            )}
            {!useAlgorithmSlots && !isDetailMode && <div style={{ fontSize: 12, color: '#8C8C8C', lineHeight: '20px', marginBottom: 12 }}>{t('promotionSlotConfig:importHint')}</div>}
            {!useAlgorithmSlots && importIssues.length > 0 && !isDetailMode && (
              <Alert type="error" showIcon style={{ marginBottom: 12 }} message={t('promotionSlotConfig:importRejected', { count: importIssues.length })}
                description={<ul style={{ margin: 0, paddingLeft: 20, maxHeight: 160, overflowY: 'auto' }}>{importIssues.map((issue, index) => (
                  <li key={`${issue.row}-${issue.code}-${index}`}>{issue.row > 0 ? t('promotionSlotConfig:importRow', { row: issue.row }) : ''}{issue.itemId ? ` ${issue.itemId}：` : ''}{t(`promotionSlotConfig:importIssue_${issue.code}`)}</li>
                ))}</ul>}
              />
            )}
            {!useAlgorithmSlots ? (
              <Table<FixedContentSlot> columns={fixedColumns} dataSource={fixedSlots} rowKey="position" size="small" pagination={false} scroll={{ y: 360 }} locale={{ emptyText: t('promotionSlotConfig:noFixedSlot') }} />
            ) : (
              <Table<AlgoSlotDraft> columns={algoColumns} dataSource={algoSlots} rowKey="position" size="small" pagination={false} scroll={{ y: 360 }} locale={{ emptyText: t('promotionSlotConfig:noConfiguredSlot') }} />
            )}
          </div>
        </div>
        )}

        {/* 右侧：手机预览（门店类目/商品类目模式隐藏） */}
        {showMobilePreview && (
        <div>
        <WaterfallPreview
          businessType={businessType}
          bizChannel={bizChannel}
          displayCategoryMode={displayCategoryMode}
          contentType={contentType}
          layoutColumns={layoutColumns}
          phoneTitle={phoneTitle}
          algoSlots={algoSlots.filter(s => s.status === 1).map(s => ({ position: s.position, algorithmName: s.algorithmName, algorithmType: s.algorithmType }))}
          previewCards={previewCards}
          naturalFallbackName={naturalAlgoName ?? naturalAlgoOptions.find(a => a.value === naturalAlgoId)?.label}
          phoneTime={phoneTime}
        />
        </div>
        )}
      </div>
      )}

      {!isDetailMode && (
        <div className="form-footer">
          <Space>
            <Button disabled={importing} onClick={handleBack}>{t('common:cancel')}</Button>
            <Button type="primary" icon={<SaveOutlined />} disabled={importing} onClick={handleSave} loading={saving}>{t('common:save')}</Button>
          </Space>
        </div>
      )}
    </div>
  )
}
