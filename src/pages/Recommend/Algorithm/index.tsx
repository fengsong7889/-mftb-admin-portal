import { lazy, Suspense, useState, useMemo, useEffect } from 'react'
import { Button, Empty, Result, Space, Table, Tag, Card, Tabs, Modal, message, Switch, Form, Input, Select, DatePicker, Spin } from 'antd'
import type { ColumnsType } from 'antd/es/table'
import { PlusOutlined, ArrowLeftOutlined, AppstoreOutlined, ApartmentOutlined, SearchOutlined, ReloadOutlined } from '@ant-design/icons'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import dayjs from 'dayjs'
import { AlgorithmType, RecommendChannel, PlacementInterface, ServiceStatus, AppType, ALGO_CARD_COLOR_MAP, APP_OPTIONS, SERVICE_STATUS_OPTIONS } from '@mftb/contracts/recommendConstants'
import { fetchAdAlgorithms, updateAdAlgorithmStatus, deleteAdAlgorithm, fetchAlgorithmWaterfallReferences, brandToAppType, type AdAlgorithm, type WaterfallReference } from '@/api/adPromotion'
import { useColumnConfig } from '@/hooks/useColumnConfig'
import { useCardOrder, type CardDragProps } from '@/hooks/useCardOrder'
import { useAuth } from '@/contexts/AuthContext'
import BrandTag from '@/components/BrandTag'
import { HERO_CARD_STYLES, renderHeroMark, AD_TYPE_ICON } from '../../_shared/ad-promotion/heroCardStyles'
import AdPromotionDescription from '../../_shared/ad-promotion/AdPromotionDescription'
import SimilarAlgorithmLibrary from '../SimilarRecommendationConfig/Library'
import { SimilarEngineIcon } from '../SimilarRecommendationConfig/PrototypeParts'
import { SIMILAR_ALGO_DESC, SIMILAR_ALGO_NAME, SIMILAR_HERO_GRADIENT, SIMILAR_PREVIEW_TYPE } from '../SimilarRecommendationConfig/prototype'
import TagDecaySettings, { TagDecayEntry } from '../TagDecaySettings'

const TrafficPanorama = lazy(() => import('../TrafficAlgorithmConfig/TrafficPanorama'))

/** 各业务类型对应的算法类型列表 */
const TAB_ALGORITHM_MAP: Record<string, AlgorithmType[]> = {
  delivery: [
    AlgorithmType.INVINCIBLE_STAR,
    AlgorithmType.HOT_REVIVE_AD,
    AlgorithmType.NEW_STORE_AD,
    AlgorithmType.BRAND_MERCHANT,
    AlgorithmType.EXCLUSIVE_MERCHANT,
    AlgorithmType.GOLDEN_SIGNBOARD,
    AlgorithmType.TRAFFIC_AD,
    AlgorithmType.GUESS_YOU_LIKE,
    AlgorithmType.ORGANIC_TRAFFIC,
  ],
  /** 团购到店已下线盘活复苏入口（勿加回 HOT_REVIVE_AD）；投流/自然流量按 2026-11-18 用户要求加入团购 tab */
  groupBuy: [
    AlgorithmType.INVINCIBLE_STAR,
    AlgorithmType.TRAFFIC_AD,
    AlgorithmType.ORGANIC_TRAFFIC,
  ],
}

export interface AlgorithmRecord {
  id: number
  name: string
  code: string
  type: AlgorithmType
  channel: RecommendChannel
  placementInterface?: PlacementInterface  // 投放界面
  brand?: AppType  // 所属品牌
  status: ServiceStatus
  slotCount: number
  updatedBy?: string
  updatedAt?: string
}

/** 後端算法 VO → 前端列表記錄 */
const toAlgorithmRecord = (vo: AdAlgorithm): AlgorithmRecord => ({
  id: vo.id ?? 0,
  name: vo.algoName,
  code: vo.algoCode,
  type: vo.algoType as AlgorithmType,
  channel: (vo.channel ?? RecommendChannel.DELIVERY) as RecommendChannel,
  placementInterface: vo.placementInterface as PlacementInterface | undefined,
  brand: brandToAppType(vo.brand),
  status: (vo.status ?? ServiceStatus.ENABLED) as ServiceStatus,
  slotCount: vo.slotCount ?? 0,
  updatedBy: vo.updatedBy,
  updatedAt: vo.updatedAt ? dayjs(vo.updatedAt).format('YYYY-MM-DD HH:mm:ss') : undefined,
})

const { RangePicker } = DatePicker

/** 查询条件：字段与列表列一一对应，空值一律不参与过滤 */
interface AlgorithmSearchValues {
  code?: string
  name?: string
  brand?: AppType
  status?: ServiceStatus
  updatedBy?: string
  updatedAt?: [dayjs.Dayjs, dayjs.Dayjs]
}

/**
 * 按「选中类型 + 业务 Tab + 查询条件」过滤全量记录。
 * <p>抽成组件外纯函数：列表接口已一次性取回（size=500），查询只做前端过滤，
 * 过滤口径必须与挂载回调、切类型、重置三处完全一致，散落三份必然漂移。
 */
const filterRecords = (
  list: AlgorithmRecord[],
  type: AlgorithmType | null,
  businessType: 'delivery' | 'groupBuy',
  filters: AlgorithmSearchValues,
): AlgorithmRecord[] => {
  const keyword = (value?: string) => value?.trim().toLowerCase() ?? ''
  const code = keyword(filters.code)
  const name = keyword(filters.name)
  const updater = keyword(filters.updatedBy)
  const [updatedFrom, updatedTo] = filters.updatedAt ?? []
  return list.filter(item => {
    if (businessType === 'groupBuy' ? item.channel !== RecommendChannel.GROUP_BUY : item.channel === RecommendChannel.GROUP_BUY) return false
    if (type != null && item.type !== type) return false
    if (code && !item.code.toLowerCase().includes(code)) return false
    if (name && !item.name.toLowerCase().includes(name)) return false
    if (filters.brand != null && item.brand !== filters.brand) return false
    if (filters.status != null && item.status !== filters.status) return false
    if (updater && !keyword(item.updatedBy).includes(updater)) return false
    if (updatedFrom && updatedTo) {
      if (!item.updatedAt) return false
      const updated = dayjs(item.updatedAt)
      if (updated.isBefore(updatedFrom, 'day') || updated.isAfter(updatedTo, 'day')) return false
    }
    return true
  })
}

/** 商品推广记录独立取数（targetType=2），不依赖历史 channel；查询口径与门店一致，仅去掉频道/类型约束。 */
const filterProductRecords = (list: AlgorithmRecord[], filters: AlgorithmSearchValues): AlgorithmRecord[] => {
  const keyword = (value?: string) => value?.trim().toLowerCase() ?? ''
  const code = keyword(filters.code)
  const name = keyword(filters.name)
  const updater = keyword(filters.updatedBy)
  const [updatedFrom, updatedTo] = filters.updatedAt ?? []
  return list.filter(item => {
    if (code && !item.code.toLowerCase().includes(code)) return false
    if (name && !item.name.toLowerCase().includes(name)) return false
    if (filters.brand != null && item.brand !== filters.brand) return false
    if (filters.status != null && item.status !== filters.status) return false
    if (updater && !keyword(item.updatedBy).includes(updater)) return false
    if (updatedFrom && updatedTo) {
      if (!item.updatedAt) return false
      const updated = dayjs(item.updatedAt)
      if (updated.isBefore(updatedFrom, 'day') || updated.isAfter(updatedTo, 'day')) return false
    }
    return true
  })
}

export default function Algorithm() {
  const [params, setParams] = useSearchParams()
  const { t } = useTranslation()
  if (params.get('settings') === 'tag-decay') return <TagDecaySettings />
  // 复用算法库路由及其权限边界；全景只展示规则，不挂载列表写操作。
  if (Number(params.get('type')) === AlgorithmType.TRAFFIC_AD && params.get('view') === 'traffic-panorama'
    && (!params.has('target') || params.get('target') === 'store')) {
    return <Suspense fallback={<div className="content-area" role="status"><Spin /> {t('recommend.trafficPanorama.ui.loading')}</div>}>
      <TrafficPanorama onBack={() => { const next = new URLSearchParams(params); next.delete('view'); setParams(next) }} />
    </Suspense>
  }
  // 原型单独挂载，不能进入旧算法列表的真实启停、删除和取数流程。
  if (Number(params.get('type')) === SIMILAR_PREVIEW_TYPE && (!params.has('target') || params.get('target') === 'store')) {
    return <SimilarAlgorithmLibrary key={params.get('tab') ?? 'delivery'} />
  }
  return <LegacyAlgorithm />
}

function LegacyAlgorithm() {
  const navigate = useNavigate()
  const { t } = useTranslation()
  const { hasMenuPermission } = useAuth()
  // 自然流量算法可直达商家权重分榜单；无榜单查看权限时不渲染该入口，避免点进去吃 403
  const canViewScoreBoard = hasMenuPermission('merchant-score-insight')
  const [searchParams, setSearchParams] = useSearchParams()

  // URL 是界面位置的唯一来源，使同一路由下的前进、后退也能恢复业务与对象。
  const typeParam = searchParams.get('type')
  const selectedType = typeParam ? Number(typeParam) as AlgorithmType : null
  const businessType = searchParams.get('tab') === 'groupBuy' ? 'groupBuy' : 'delivery'
  const targetParam = searchParams.get('target')
  const isGroupBuyStar = businessType === 'groupBuy' && selectedType === AlgorithmType.INVINCIBLE_STAR
  const isGroupBuyOrganic = businessType === 'groupBuy' && selectedType === AlgorithmType.ORGANIC_TRAFFIC
  const hasTargetTabs = isGroupBuyStar || isGroupBuyOrganic
  const isProductPreview = isGroupBuyStar && targetParam === 'product'
  const invalidTarget = (targetParam !== null && targetParam !== 'store' && targetParam !== 'product') || (targetParam === 'product' && !hasTargetTabs)
  const [dataList, setDataList] = useState<AlgorithmRecord[]>([])
  const [productDataList, setProductDataList] = useState<AlgorithmRecord[]>([])
  const [organicDataList, setOrganicDataList] = useState<AlgorithmRecord[]>([])
  const [searchForm] = Form.useForm()
  const [searchFilters, setSearchFilters] = useState<AlgorithmSearchValues>({})
  const [pagination, setPagination] = useState({ current: 1, pageSize: 10 })

  useEffect(() => {
    // 卡片页和非法路由不挂载查询表单，只有列表场景才重置控件。
    if (selectedType !== null && !invalidTarget) searchForm.resetFields()
    setSearchFilters({})
    setPagination(prev => ({ ...prev, current: 1 }))
  }, [selectedType, businessType, targetParam, invalidTarget, searchForm])
  /** 品牌 / 状态查询选项（复用列表列的枚举口径，不另造一份常量） */
  const tAppOptions = useMemo(() => APP_OPTIONS.map(o => ({ label: t(o.labelKey), value: o.value })), [t])
  const tServiceStatusOptions = useMemo(() => SERVICE_STATUS_OPTIONS.map(o => ({ label: t(o.labelKey), value: o.value })), [t])

  // 卡片拖拽排序（順序持久化到數據庫 + localStorage，每個 Tab 獨立保存）
  const deliveryCardOrder = useCardOrder('algorithm-card-order-delivery', TAB_ALGORITHM_MAP.delivery, 'algorithm')
  const groupBuyCardOrder = useCardOrder('algorithm-card-order-groupBuy', TAB_ALGORITHM_MAP.groupBuy, 'algorithm')

  /** 算法类型标签映射（依赖 t，定义在组件内以便响应语言切换） */
  const TYPE_LABEL: Record<AlgorithmType, string> = {
    [AlgorithmType.INVINCIBLE_STAR]: t('algorithm.typeInvincibleStar'),
    [AlgorithmType.NEW_STORE_AD]: t('algorithm.typeNewStore'),
    [AlgorithmType.HOT_REVIVE_AD]: t('algorithm.typeHotRevive'),
    [AlgorithmType.EXCLUSIVE_MERCHANT]: t('algorithm.typeExclusiveMerchant'),
    [AlgorithmType.POPULAR_MERCHANT_KA]: t('algorithm.typePopularMerchant'),
    [AlgorithmType.TRAFFIC_AD]: t('algorithm.typeTraffic'),
    [AlgorithmType.GUESS_YOU_LIKE]: t('algorithm.typeGuessYouLike'),
    [AlgorithmType.ORGANIC_TRAFFIC]: t('algorithm.typeOrganicTraffic'),
    [AlgorithmType.BRAND_MERCHANT]: t('algorithm.typeBrandMerchant'),
    [AlgorithmType.GOLDEN_SIGNBOARD]: t('algorithm.typeGoldenSignboard'),
    [AlgorithmType.TIME_SLOT_AD]: t('algorithm.typeTimeSlotAd'),
  }
  /** 广告类型卡片配置（依赖 t，定义在组件内以便响应语言切换） */
  const ALGORITHM_TYPE_CARDS: { type: AlgorithmType; icon: string }[] = [
    AlgorithmType.INVINCIBLE_STAR, AlgorithmType.HOT_REVIVE_AD, AlgorithmType.NEW_STORE_AD, AlgorithmType.BRAND_MERCHANT,
    AlgorithmType.EXCLUSIVE_MERCHANT, AlgorithmType.GOLDEN_SIGNBOARD, AlgorithmType.TRAFFIC_AD, AlgorithmType.GUESS_YOU_LIKE, AlgorithmType.ORGANIC_TRAFFIC,
  ].map(type => ({ type, icon: AD_TYPE_ICON[type] ?? '' }))

  const filteredData = useMemo(() => filterRecords(dataList, selectedType, businessType, searchFilters),
    [dataList, selectedType, businessType, searchFilters])
  const productFilteredData = useMemo(() => filterProductRecords(productDataList, searchFilters),
    [productDataList, searchFilters])
  const organicFilteredData = useMemo(() => filterProductRecords(organicDataList, searchFilters),
    [organicDataList, searchFilters])

  /** 加載算法列表 */
  useEffect(() => {
    let mounted = true
    fetchAdAlgorithms({ page: 1, size: 500 })
      .then(res => {
        if (!mounted) return
        const list = (res.records ?? []).map(toAlgorithmRecord)
        setDataList(list)
        // 过滤结果由当前 URL 和查询条件派生，延迟响应不会恢复旧 Tab。
      })
      .catch(() => {})
    return () => { mounted = false }
     
  }, [])

  /** 商品推广列表：仅商品 Tab 拉取，后端按 targetType=2 分页前筛选，不借用门店数据。 */
  useEffect(() => {
    if (!isProductPreview) return
    let mounted = true
    fetchAdAlgorithms({ page: 1, size: 500, algoType: AlgorithmType.INVINCIBLE_STAR, businessType: 2, targetType: 2 })
      .then(res => { if (mounted) setProductDataList((res.records ?? []).map(toAlgorithmRecord)) })
      .catch(() => {})
    return () => { mounted = false }
  }, [isProductPreview])

  /** 团购自然流量列表：按 algoType=7 + businessType=2 + targetType 分页前筛选，门店/商品各自独立。 */
  useEffect(() => {
    if (!isGroupBuyOrganic) return
    let mounted = true
    fetchAdAlgorithms({ page: 1, size: 500, algoType: AlgorithmType.ORGANIC_TRAFFIC, businessType: 2, targetType: targetParam === 'product' ? 2 : 1 })
      .then(res => { if (mounted) setOrganicDataList((res.records ?? []).map(toAlgorithmRecord)) })
      .catch(() => {})
    return () => { mounted = false }
  }, [isGroupBuyOrganic, targetParam])

  // 点击卡片 → 进入列表（同步 type/tab 到 URL，使小蜜蜂 PRD 切换到列表界面）
  const handleSelectType = (type: AlgorithmType, tab: 'delivery' | 'groupBuy') => {
    setSearchParams({ type: String(type), tab })
  }

  const handleTargetChange = (target: string) => {
    if (target !== 'store' && target !== 'product') return
    setSearchParams({ type: String(selectedType), tab: businessType, target })
  }

  /** 查询：只过滤已加载的记录，不重新发请求（列表口径与卡片入口由 type/tab 决定） */
  const handleSearch = (values: AlgorithmSearchValues) => {
    setSearchFilters(values)
    setPagination(prev => ({ ...prev, current: 1 }))
  }

  /** 重置：清空条件并回到当前类型 + 业务 Tab 的完整列表 */
  const handleReset = () => {
    searchForm.resetFields()
    setSearchFilters({})
    setPagination(prev => ({ ...prev, current: 1 }))
  }

  // 返回只清除类型与对象，保留业务 Tab，不把团购用户送回外卖。
  const handleBackToCards = () => {
    setSearchParams({ tab: businessType })
  }

  // 启用/停用算法
  const handleToggleStatus = async (record: AlgorithmRecord) => {
    const newStatus = record.status === ServiceStatus.ENABLED ? ServiceStatus.DISABLED : ServiceStatus.ENABLED
    const actionText = newStatus === ServiceStatus.ENABLED ? t('common.enable') : t('common.disable')

    // 停用时先检查瀑布流引用
    let references: WaterfallReference[] = []
    if (newStatus === ServiceStatus.DISABLED) {
      try {
        references = await fetchAlgorithmWaterfallReferences(record.id)
      } catch {
        // 查询失败继续执行，不阻止操作
      }
    }

    const showConfirm = (refs: WaterfallReference[]) => {
      const hasRefs = refs.length > 0
      // 按策略分组显示
      const groupedRefs = refs.reduce((acc, ref) => {
        const key = `${ref.strategyCode}|${ref.strategyName}`
        if (!acc[key]) acc[key] = { strategyCode: ref.strategyCode, strategyName: ref.strategyName, positions: [] as Array<number | null> }
        acc[key].positions.push(ref.slotPosition)
        return acc
      }, {} as Record<string, { strategyCode: string; strategyName: string; positions: Array<number | null> }>)
      const groupedList = Object.values(groupedRefs)

      Modal.confirm({
        className: 'custom-confirm-modal',
        icon: <div className="confirm-icon-wrapper"><span className="confirm-icon-text">!</span></div>,
        title: t('algorithm.confirmToggleTitle', { action: actionText }),
        content: (
          <div>
            <p>{t('algorithm.confirmToggleContent', { action: actionText, name: record.name })}</p>
            {hasRefs && (
              <>
                <p style={{ color: 'var(--warning)', fontWeight: 500, marginTop: 12 }}>
                  {t('algorithm.waterfallRefWarning')}
                </p>
                <div style={{ maxHeight: 200, overflowY: 'auto', background: 'var(--warning-soft)', borderRadius: 6, padding: '8px 12px', marginTop: 8 }}>
                  {groupedList.map((g, i) => (
                    <div key={i} style={{ fontSize: 12, color: 'var(--text-2)', marginBottom: 4 }}>
                      <code style={{ background: 'var(--surface-1)', padding: '1px 4px', borderRadius: 3 }}>{g.strategyCode}</code>
                      {' '}{g.strategyName}（{t('algorithm.affectedSlots', { positions: g.positions.filter(p => p != null).join(', ') || '場景綁定' })}）
                    </div>
                  ))}
                </div>
                <p style={{ color: 'var(--danger)', fontSize: 12, marginTop: 8 }}>
                  {t('algorithm.waterfallRefImpact')}
                </p>
              </>
            )}
          </div>
        ),
        okText: t('common.confirm'),
        cancelText: t('common.cancel'),
        onOk: async () => {
          try {
            await updateAdAlgorithmStatus(record.id, newStatus)
          } catch (err) {
            message.error((err as Error).message || t('algorithm.toggleFailed', { action: actionText }))
            return
          }
          setDataList(prev => prev.map(item => item.id === record.id ? { ...item, status: newStatus } : item))
          setProductDataList(prev => prev.map(item => item.id === record.id ? { ...item, status: newStatus } : item))
          message.success(t('algorithm.toggleSuccess', { action: actionText, name: record.name }))
        },
      })
    }

    showConfirm(references)
  }

  // 删除算法
  const handleDelete = async (record: AlgorithmRecord) => {
    // 先检查瀑布流引用
    let references: WaterfallReference[] = []
    try {
      references = await fetchAlgorithmWaterfallReferences(record.id)
    } catch {
      // 查询失败继续执行，不阻止操作
    }

    // 按策略分组显示
    const groupedRefs = references.reduce((acc, ref) => {
      const key = `${ref.strategyCode}|${ref.strategyName}`
      if (!acc[key]) acc[key] = { strategyCode: ref.strategyCode, strategyName: ref.strategyName, positions: [] as Array<number | null> }
      acc[key].positions.push(ref.slotPosition)
      return acc
    }, {} as Record<string, { strategyCode: string; strategyName: string; positions: Array<number | null> }>)
    const groupedList = Object.values(groupedRefs)
    const hasRefs = references.length > 0

    Modal.confirm({
      className: 'custom-confirm-modal',
      icon: <div className="confirm-icon-wrapper"><span className="confirm-icon-text">!</span></div>,
      title: t('common.confirmDelete'),
      content: (
        <div>
          <p>{t('algorithm.confirmDeleteContent', { name: record.name })}</p>
          {hasRefs && (
            <>
              <p style={{ color: 'var(--warning)', fontWeight: 500, marginTop: 12 }}>
                {t('algorithm.waterfallRefWarning')}
              </p>
              <div style={{ maxHeight: 200, overflowY: 'auto', background: 'var(--warning-soft)', borderRadius: 6, padding: '8px 12px', marginTop: 8 }}>
                {groupedList.map((g, i) => (
                  <div key={i} style={{ fontSize: 12, color: 'var(--text-2)', marginBottom: 4 }}>
                    <code style={{ background: 'var(--surface-1)', padding: '1px 4px', borderRadius: 3 }}>{g.strategyCode}</code>
                    {' '}{g.strategyName}（{t('algorithm.affectedSlots', { positions: g.positions.filter(p => p != null).join(', ') || '場景綁定' })}）
                  </div>
                ))}
              </div>
              <p style={{ color: 'var(--danger)', fontSize: 12, marginTop: 8 }}>
                {t('algorithm.waterfallRefImpact')}
              </p>
            </>
          )}
        </div>
      ),
      okText: t('common.confirm'),
      cancelText: t('common.cancel'),
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          await deleteAdAlgorithm(record.id)
        } catch (err) {
          message.error((err as Error).message || t('algorithm.deleteFailed'))
          return
        }
        setDataList(prev => prev.filter(item => item.id !== record.id))
        setProductDataList(prev => prev.filter(item => item.id !== record.id))
        message.success(t('common.deleteSuccess'))
      },
    })
  }

  // 查看详情（跳转只读详情页）
  const handleViewDetail = (record: AlgorithmRecord) => {
    navigate(`/promotion-algorithm-add?type=${record.type}&id=${record.id}&tab=${businessType}${hasTargetTabs ? `&target=${targetParam === 'product' ? 'product' : 'store'}` : ''}&mode=detail`)
  }

  // 跳转到新增页面（携带当前算法类型和业务类型）
  const handleGoToAdd = () => {
    navigate(`/promotion-algorithm-add?type=${selectedType}&tab=${businessType}${hasTargetTabs ? `&target=${targetParam === 'product' ? 'product' : 'store'}` : ''}`)
  }

  // 当前选中的类型信息
  const selectedTypeCard = ALGORITHM_TYPE_CARDS.find(c => c.type === selectedType)

  /** 列配置元数据 */
  const columnMeta = useMemo(() => [
    { key: 'code', title: t('algorithm.colAlgorithmId') },
    { key: 'name', title: t('algorithm.colAlgorithmName') },
    { key: 'brand', title: t('common.colBrand') },
    { key: 'status', title: t('common.colStatus') },
    { key: 'updatedBy', title: t('algorithm.colLastUpdater') },
    { key: 'updatedAt', title: t('algorithm.colLastUpdateTime') },
    { key: 'action', title: t('common.colAction') },
  ], [t])

  const { configComponent, applyConfig } = useColumnConfig('algorithm', columnMeta, [
    { key: 'action', visible: true, locked: 'tail' as const },
  ])

  const columns: ColumnsType<AlgorithmRecord> = [
    { title: t('algorithm.colAlgorithmId'), dataIndex: 'code', key: 'code', width: 120, render: (v) => <Tag color="blue">{v}</Tag> },
    { title: t('algorithm.colAlgorithmName'), dataIndex: 'name', key: 'name', width: 200 },
    {
      title: t('common.colBrand'), dataIndex: 'brand', key: 'brand', width: 100,
      render: (v: AppType) => v ? <BrandTag value={v} /> : '-',
    },
    {
      title: t('common.colStatus'), dataIndex: 'status', key: 'status', width: 100,
      render: (_: unknown, record: AlgorithmRecord) => (
        <Switch
          checked={record.status === ServiceStatus.ENABLED}
          checkedChildren={t('common.enable')}
          unCheckedChildren={t('common.disable')}
          onChange={() => handleToggleStatus(record)}
        />
      ),
    },
    {
      title: t('algorithm.colLastUpdater'), dataIndex: 'updatedBy', key: 'updatedBy', width: 120,
      render: (v: string) => <span style={{ whiteSpace: 'nowrap' }}>{v || '-'}</span>,
    },
    {
      title: t('algorithm.colLastUpdateTime'), dataIndex: 'updatedAt', key: 'updatedAt', width: 180,
      render: (v: string) => <span style={{ whiteSpace: 'nowrap' }}>{v || '-'}</span>,
    },
    {
      title: t('common.colAction'), key: 'action', width: 260,
      render: (_, record) => (
        <Space size={0} split={<span className="action-split">|</span>}>
          {/* 自然流量算法的计分结果在商家权重分查看：无论是否已绑定瀑布流都可出榜 */}
          {record.type === AlgorithmType.ORGANIC_TRAFFIC && canViewScoreBoard && (
            <Button type="link" size="small" onClick={() => {
              const code = encodeURIComponent(record.code)
              const query = isGroupBuyOrganic
                ? targetParam === 'product' ? `business=groupBuy&target=product&gbProductAlgo=${code}` : `business=groupBuy&target=store&gbStoreAlgo=${code}`
                : `algo=${code}`
              navigate(`/merchant-score-insight?${query}`)
            }}>{t('algorithm.btnScoreResult')}</Button>
          )}
          <Button type="link" size="small" onClick={() => handleViewDetail(record)}>{t('common.detail')}</Button>
          <Button type="link" size="small" onClick={() => navigate(`/promotion-algorithm-add?type=${record.type}&id=${record.id}&tab=${businessType}${hasTargetTabs ? `&target=${targetParam === 'product' ? 'product' : 'store'}` : ''}`)}>{t('common.edit')}</Button>
          <Button type="link" size="small" danger onClick={() => handleDelete(record)}>
            {t('common.delete')}
          </Button>
        </Space>
      ),
    },
  ]

  /** 渲染算法类型卡片（带高级 hover 动效，支持拖拽交换位置） */
  const renderAlgoCard = (card: { type: AlgorithmType; icon: string }, enabled: boolean, tab: 'delivery' | 'groupBuy', dragProps: CardDragProps) => {
    /** 设计师款 hero 卡（美食外卖 tab 全类型）：查 HERO_CARD_STYLES 命中即走新样式。
     *  约束：底部动作沿用算法库自身的 Tag（不得换成广告销售的 查看訂單/購買廣告 按钮）；
     *  渐变底色是品牌装饰面（不随主题翻面），色值按既有先例写在渐变串内联
     *  （同文件页面头部渐变同模式；渐变串内色值不进 cssHex/inlineHex 棘轮口径）。 */
    const hero = HERO_CARD_STYLES[card.type]
    return (
    <div
      key={card.type}
      className={`algo-card-wrapper${hero ? ` algo-card-hero algo-card-hero--${hero.variant}` : ` algo-card-wrapper--${ALGO_CARD_COLOR_MAP[card.type]}`}${!enabled ? ' disabled' : ''}`}
      onClick={() => enabled && handleSelectType(card.type, tab)}
      {...dragProps}
    >
      <div
        className="algo-card-inner"
        style={hero ? { background: hero.gradient } : undefined}
      >
        <div className="algo-card-icon">
          {hero ? (
            renderHeroMark(card.type)
          ) : (
            <>
              {card.icon}
              {card.type === AlgorithmType.NEW_STORE_AD && <span style={{ fontSize: 24, verticalAlign: 'top', marginLeft: 2 }}>✨</span>}
            </>
          )}
        </div>
        <h3 className="algo-card-title">{TYPE_LABEL[card.type]}</h3>
        <AdPromotionDescription type={card.type} />
        <div className="algo-card-tag">
          {enabled ? (
            <Tag color="blue">{t('algorithm.viewAdjustAlgorithm')}</Tag>
          ) : (
            <Tag color="default">{t('algorithm.comingSoon')}</Tag>
          )}
        </div>
      </div>
    </div>
    )
  }

  if (invalidTarget) {
    return <div className="content-area"><Result status="warning" title={t('algorithm.invalidTargetTitle')}
      subTitle={t('algorithm.invalidTargetSub')}
      extra={<Button onClick={() => setSearchParams({ tab: businessType })}>{t('common.back')}</Button>} /></div>
  }

  // ===== Step 1: 卡片选择页 =====
  if (selectedType === null) {
    return (
      <div className="content-area">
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
          <div>
            <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: 'var(--info)' }}>
              <AppstoreOutlined style={{ marginRight: 8 }} />
              {t('algorithm.algorithmLibrary')}
            </h2>
            <p style={{ margin: '6px 0 0', color: 'var(--text-3)', fontSize: 12 }}>
              {t('algorithm.algorithmLibraryDesc')}
            </p>
          </div>
          <Space><TagDecayEntry />
          <Button icon={<ApartmentOutlined />}
            onClick={() => navigate('/promotion-algorithm-flow?view=flow&from=algorithm')}
          >{t('recommend.panoramaEntry')}</Button></Space>
        </div>
      </div>

        <Card style={{ marginBottom: 16 }} bodyStyle={{ padding: '5px 24px' }}>
          <Tabs
            activeKey={businessType}
            onChange={tab => setSearchParams({ tab })}
            items={[
              {
                key: 'delivery',
                label: t('algorithm.bizDelivery'),
                children: (
                  <div className="algo-card-stage" style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))',
                    gap: 16,
                  }}>
                    {deliveryCardOrder.sortCards(
                      ALGORITHM_TYPE_CARDS.filter(card => TAB_ALGORITHM_MAP.delivery.includes(card.type)),
                      card => card.type,
                    ).map(card => {
                        const enabled = card.type === AlgorithmType.INVINCIBLE_STAR || card.type === AlgorithmType.HOT_REVIVE_AD || card.type === AlgorithmType.NEW_STORE_AD || card.type === AlgorithmType.EXCLUSIVE_MERCHANT || card.type === AlgorithmType.BRAND_MERCHANT || card.type === AlgorithmType.ORGANIC_TRAFFIC || card.type === AlgorithmType.GUESS_YOU_LIKE || card.type === AlgorithmType.GOLDEN_SIGNBOARD || card.type === AlgorithmType.TRAFFIC_AD || card.type === AlgorithmType.POPULAR_MERCHANT_KA
                        return renderAlgoCard(card, enabled, 'delivery', deliveryCardOrder.getDragProps(card.type))
                      })}
                    {/* 入口卡与其他广告类型同构：同一套 hero wrapper/inner/玻璃圆图标/标题/描述/Tag 与 hover 动效，仅颜色与文案不同。 */}
                    <div key={SIMILAR_PREVIEW_TYPE} className="algo-card-wrapper algo-card-hero algo-card-hero--similar"
                      onClick={() => setSearchParams({ type: String(SIMILAR_PREVIEW_TYPE), tab: 'delivery' })}>
                      <div className="algo-card-inner" style={{ background: SIMILAR_HERO_GRADIENT }}>
                        <div className="algo-card-icon">
                          <SimilarEngineIcon size={30} />
                        </div>
                        <h3 className="algo-card-title">{SIMILAR_ALGO_NAME}</h3>
                        <p className="algo-card-desc">{SIMILAR_ALGO_DESC}</p>
                        <div className="algo-card-tag"><Tag color="blue">{t('algorithm.viewAdjustAlgorithm')}</Tag></div>
                      </div>
                    </div>
                  </div>
                ),
              },
              {
                key: 'groupBuy',
                label: t('algorithm.bizGroupBuy'),
                children: (
                  <div className="algo-card-stage" style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))',
                    gap: 16,
                  }}>
                    {groupBuyCardOrder.sortCards(
                      ALGORITHM_TYPE_CARDS.filter(card => TAB_ALGORITHM_MAP.groupBuy.includes(card.type)),
                      card => card.type,
                    ).map(card => renderAlgoCard(card, true, 'groupBuy', groupBuyCardOrder.getDragProps(card.type)))}
                    <div key={SIMILAR_PREVIEW_TYPE} className="algo-card-wrapper algo-card-hero algo-card-hero--similar"
                      onClick={() => setSearchParams({ type: String(SIMILAR_PREVIEW_TYPE), tab: 'groupBuy' })}>
                      <div className="algo-card-inner" style={{ background: SIMILAR_HERO_GRADIENT }}>
                        <div className="algo-card-icon">
                          <SimilarEngineIcon size={30} />
                        </div>
                        <h3 className="algo-card-title">{SIMILAR_ALGO_NAME}</h3>
                        <p className="algo-card-desc">{SIMILAR_ALGO_DESC}</p>
                        <div className="algo-card-tag"><Tag color="blue">{t('algorithm.viewAdjustAlgorithm')}</Tag></div>
                      </div>
                    </div>
                  </div>
                ),
              },
            ]}
          />
        </Card>
      </div>
    )
  }

  // ===== Step 2: 列表页 =====
  return (
    <div className="content-area">
      {/* 页面头部 */}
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
          padding: '16px 24px', display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap',
          justifyContent: 'space-between', animation: 'headerFadeSlideIn 0.5s ease',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
            <Button type="primary" icon={<ArrowLeftOutlined />}
              onClick={handleBackToCards}
              style={{
                backgroundColor: 'var(--brand)', borderColor: 'var(--brand)',
                borderRadius: 8, height: 36, padding: '0 16px',
                display: 'flex', alignItems: 'center', gap: 6,
                boxShadow: '0 2px 6px rgba(232,114,12,0.25)',
                transition: 'all 0.25s cubic-bezier(0.4, 0, 0.2, 1)',
              }}
            >{t('common.back')}</Button>
            <div style={{ width: 1, height: 20, background: '#E8E8E8' }} />
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: 'var(--info)' }}>{t('algorithm.algorithmList')}</h2>
              {selectedType != null && (
                <span style={{ fontSize: 14, color: 'var(--text-2)' }}>
                  {selectedTypeCard?.icon} {TYPE_LABEL[selectedType]}
                </span>
              )}
            </div>
          </div>
          {selectedType === AlgorithmType.TRAFFIC_AD && <Button icon={<ApartmentOutlined />}
            style={{ marginLeft: 'auto' }} onClick={() => {
              const next = new URLSearchParams(searchParams)
              next.set('view', 'traffic-panorama')
              setSearchParams(next)
            }}>{t('recommend.trafficPanorama.ui.entryButton')}</Button>}
        </div>
      </div>

      {/* 门店/商品双对象入口：无敌星星=门店/商品算法，自然流量=门店/商品计分。 */}
      {hasTargetTabs && <Tabs activeKey={targetParam === 'product' ? 'product' : 'store'} onChange={handleTargetChange}
        items={isGroupBuyOrganic
          ? [{ key: 'store', label: t('algorithm.organicScoringStore') }, { key: 'product', label: t('algorithm.organicScoringProduct') }]
          : [{ key: 'store', label: t('algorithm.targetStoreAlgo') }, { key: 'product', label: t('algorithm.targetProductAlgo') }]} />}

      {/* 查询区域 */}
      <div className="search-section">
        <Form layout="inline" form={searchForm} onFinish={handleSearch}>
          <Form.Item label={t('algorithm.colAlgorithmId')} name="code">
            <Input placeholder={t('waterfall.placeholderSearch')} allowClear />
          </Form.Item>
          <Form.Item label={t('algorithm.colAlgorithmName')} name="name">
            <Input placeholder={t('waterfall.placeholderSearch')} allowClear />
          </Form.Item>
          <Form.Item label={t('common.colBrand')} name="brand">
            <Select placeholder={t('common.all')} options={tAppOptions} allowClear />
          </Form.Item>
          <Form.Item label={t('common.colStatus')} name="status">
            <Select placeholder={t('common.all')} options={tServiceStatusOptions} allowClear />
          </Form.Item>
          <Form.Item label={t('algorithm.colLastUpdater')} name="updatedBy">
            <Input placeholder={t('waterfall.placeholderSearch')} allowClear />
          </Form.Item>
          <Form.Item label={t('algorithm.colLastUpdateTime')} name="updatedAt">
            <RangePicker placeholder={[t('common.startDate'), t('common.endDate')]} allowClear />
          </Form.Item>
          <Form.Item>
            <div className="search-actions">
              <Button type="primary" htmlType="submit" icon={<SearchOutlined />}>{t('common.search')}</Button>
              <Button icon={<ReloadOutlined />} onClick={handleReset}>{t('common.reset')}</Button>
            </div>
          </Form.Item>
        </Form>
      </div>

      {/* 功能区域 */}
      <div className="action-section">
        <Space>
          <Button type="primary" icon={<PlusOutlined />} onClick={handleGoToAdd}>{isGroupBuyStar ? t(isProductPreview ? 'algorithm.addProductAlgo' : 'algorithm.addStoreAlgo') : t('algorithm.addAlgorithm')}</Button>
        </Space>
        {configComponent}
      </div>

      {/* 列表区域 */}
      <div className="table-section">
        <Table<AlgorithmRecord>
          rowKey="id"
          columns={applyConfig(columns)}
          dataSource={isGroupBuyOrganic ? organicFilteredData : isProductPreview ? productFilteredData : filteredData}
          locale={isGroupBuyStar || isGroupBuyOrganic ? { emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={isGroupBuyStar ? t(isProductPreview ? 'algorithm.productAlgoEmpty' : 'algorithm.storeAlgoEmpty') : t('algorithm.productEmpty')} /> } : undefined}
          scroll={{ x: 'max-content' }}
          pagination={{
            ...pagination,
            onChange: (current, pageSize) => setPagination({ current: pageSize !== pagination.pageSize ? 1 : current, pageSize }),
            showTotal: (total) => t('common.total', { count: total }),
            showSizeChanger: true,
            pageSizeOptions: ['10', '20', '50', '100'],
            showQuickJumper: true,
          }}
        />
      </div>
    </div>
  )
}
