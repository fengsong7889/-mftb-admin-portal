/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Button, DatePicker, Form, Input, Modal, Select, Space, Switch, Table, Tabs, Tag, message } from 'antd'
import type { ColumnsType } from 'antd/es/table'
import { PlusOutlined, ReloadOutlined, SearchOutlined, SettingOutlined } from '@ant-design/icons'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import dayjs from 'dayjs'
import { useAuth } from '@/contexts/AuthContext'
import { useColumnConfig } from '@/hooks/useColumnConfig'
import BrandTag from '@/components/BrandTag'
import {
  brandToAppType, deleteAdAlgorithm, fetchAdAlgorithms, fetchAlgorithmWaterfallReferences,
  updateAdAlgorithmStatus, type AdAlgorithm,
} from '@/api/adPromotion'
import { PrototypeHeader, SimilarEngineIcon } from './PrototypeParts'
import { SIMILAR_ALGO_NAME, SIMILAR_HERO_GRADIENT, SIMILAR_PREVIEW_TYPE, type BusinessChannel } from './prototype'
import { CREATABLE_SCENES, sceneByCode } from './scenes'

interface SearchValues { code?: string; name?: string; brand?: string; status?: number; updatedBy?: string; updatedAt?: [dayjs.Dayjs, dayjs.Dayjs] }
type BusinessFilter = BusinessChannel | null

/** 跨业务能力域默认进入能力中枢；旧 type17+tab 链接仍直接进入场景列表。 */
export default function SimilarAlgorithmLibrary() {
  const [params] = useSearchParams()
  const area = params.get('area')
  const isCapabilityHub = (area === 'general' || area === 'similar') && !params.get('scene')
  return isCapabilityHub ? <SimilarCapabilityContent /> : <SimilarAlgorithmList />
}

/** 通用能力卡片内容：不含公共页头与顶层 Tab，供算法库主容器内原地切换。 */
export function SimilarCapabilityContent() {
  const navigate = useNavigate()
  const { t } = useTranslation()
  const [params] = useSearchParams()
  const openScene = (scene: number) => {
    const next = new URLSearchParams({ area: 'general', type: String(SIMILAR_PREVIEW_TYPE), scene: String(scene), generalTab: 'recommendation' })
    navigate(`/promotion-algorithm?${next.toString()}`)
  }
  const openTagDecay = () => {
    const next = new URLSearchParams(params)
    next.set('area', 'general')
    next.set('settings', 'tag-decay')
    navigate(`/promotion-algorithm?${next.toString()}`)
  }
  const generalTab = params.get('generalTab') === 'global' ? 'global' : 'recommendation'
  const changeGeneralTab = (key: string) => {
    const next = new URLSearchParams(params)
    next.set('generalTab', key)
    navigate(`/promotion-algorithm?${next.toString()}`, { replace: true })
  }
  return <Tabs className="algorithm-general-tabs" activeKey={generalTab} onChange={changeGeneralTab} items={[
    {
      key: 'recommendation',
      label: t('recommend.general.recommendationTab', { defaultValue: '推薦能力' }),
      children: <div className="algo-card-stage">
        {CREATABLE_SCENES.map(item => {
          // 交互式推薦（scene 1）可绑定；探索填充與用戶協同推薦（從投流／交互式推薦移出的獨立能力）可點開配置預覽（綁定待後端場景協議）。
          const enabled = item.code === 1 || item.key === 'exploration_fill' || item.key === 'user_collaborative'
          const name = t(`recommend.similar.scene.nameOpt.${item.code}`, { defaultValue: item.name })
          return <div key={item.code} className={`algo-card-wrapper algo-card-hero algo-card-hero--similar${enabled ? '' : ' disabled'}`}
            onClick={() => enabled && openScene(item.code)}>
            <div className="algo-card-inner" style={{ background: SIMILAR_HERO_GRADIENT }}>
              <div className="algo-card-icon"><SimilarEngineIcon size={30} /></div>
              <h3 className="algo-card-title">{name}</h3>
              <p className="algo-card-desc">{t('recommend.similar.capabilityCardDesc', { defaultValue: '按場景獨立配置策略、排序與展示' })}</p>
              <div className="algo-card-tag">
                <Tag color={enabled ? 'blue' : 'default'}>{enabled ? t('algorithm.viewAdjustAlgorithm') : t('recommend.similar.library.pendingSuffix', { defaultValue: '（待開發）' })}</Tag>
              </div>
            </div>
          </div>
        })}
      </div>,
    },
    {
      key: 'global',
      label: t('recommend.general.globalTab', { defaultValue: '全局配置' }),
      children: <div className="algo-card-stage">
        <div className="algo-card-wrapper algo-card-hero algo-card-hero--similar" onClick={openTagDecay}>
          <div className="algo-card-inner" style={{ background: 'radial-gradient(120% 150% at 86% 0%, rgba(45, 212, 191, 0.55) 0%, rgba(45, 212, 191, 0) 55%), linear-gradient(135deg, #0F172A 0%, #115E59 100%)' }}>
            <div className="algo-card-icon"><SettingOutlined style={{ fontSize: 30 }} /></div>
            <h3 className="algo-card-title">{t('recommend.tagDecay.title', { defaultValue: '標籤計分策略' })}</h3>
            <p className="algo-card-desc">{t('recommend.tagDecay.capabilityDesc', { defaultValue: '管理商家與用戶標籤積分、衰變及全局計分規則' })}</p>
            <div className="algo-card-tag"><Tag color="blue">{t('recommend.tagDecay.capabilityTag', { defaultValue: '全局配置' })}</Tag></div>
          </div>
        </div>
      </div>,
    },
  ]} />
}

/** 相似推荐场景列表：业务范围与场景均在服务端分页前过滤。 */
function SimilarAlgorithmList() {
  const navigate = useNavigate()
  const { t } = useTranslation()
  const [params, setParams] = useSearchParams()
  const capabilityArea = params.get('area') === 'general' || params.get('area') === 'similar'
  const tab = params.get('tab') === 'groupBuy' ? 'groupBuy' : 'delivery'
  const requestedBusiness = params.get('business')
  const businessFilter: BusinessFilter = requestedBusiness === 'food' || requestedBusiness === 'supermarket' || requestedBusiness === 'groupBuy'
    ? requestedBusiness
    : requestedBusiness === 'delivery' ? null : capabilityArea ? null : tab === 'groupBuy' ? 'groupBuy' : null
  const scene = Number(params.get('scene')) || 1
  const { hasPermission } = useAuth()
  const [form] = Form.useForm<SearchValues>()
  const [filter, setFilter] = useState<SearchValues>({})
  const [rows, setRows] = useState<AdAlgorithm[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(false)
  const [pagination, setPagination] = useState({ current: 1, pageSize: 10 })

  const load = useCallback(async (page: number, size: number, values: SearchValues) => {
    setLoading(true)
    try {
      const res = await fetchAdAlgorithms({
        page, size, algoType: SIMILAR_PREVIEW_TYPE, usage: 'library', scene,
        businessType: businessFilter === 'groupBuy' ? 2 : businessFilter ? 1 : undefined,
        bizChannel: businessFilter === 'food' || businessFilter === 'supermarket' ? businessFilter : undefined,
        code: values.code || undefined, name: values.name || undefined,
        brand: values.brand || undefined, status: values.status, updatedBy: values.updatedBy || undefined,
        updatedFrom: values.updatedAt?.[0]?.startOf('day').toISOString(),
        updatedTo: values.updatedAt?.[1]?.endOf('day').toISOString(),
      })
      setRows(res.records ?? [])
      setTotal(res.total)
    } catch (error) {
      message.error(error instanceof Error ? error.message : t('recommend.similar.library.loadFailed', { defaultValue: '加載失敗，請重試' }))
      setRows([])
      setTotal(0)
    } finally {
      setLoading(false)
    }
  }, [scene, businessFilter, t])
  const { current, pageSize } = pagination
  useEffect(() => { void load(current, pageSize, filter) }, [load, current, pageSize, filter])

  const columnMeta = useMemo(() => [
    { key: 'code', title: t('algorithm.colAlgorithmId') }, { key: 'name', title: t('algorithm.colAlgorithmName') },
    { key: 'brand', title: t('common.colBrand') }, { key: 'businessChannel', title: t('recommend.similar.form.businessChannel', { defaultValue: '業務頻道' }) }, { key: 'status', title: t('common.colStatus') },
    { key: 'updatedBy', title: t('algorithm.colLastUpdater') }, { key: 'updatedAt', title: t('algorithm.colLastUpdateTime') },
    { key: 'action', title: t('common.colAction') },
  ], [t])
  const { configComponent, applyConfig } = useColumnConfig('similar-recommendation-list', columnMeta, [{ key: 'action', visible: true, locked: 'tail' }])
  const goForm = (id?: number, detail = false) => {
    const query = new URLSearchParams({ type: String(SIMILAR_PREVIEW_TYPE), scene: String(scene) })
    if (capabilityArea) {
      query.set('area', 'general')
      query.set('generalTab', params.get('generalTab') === 'global' ? 'global' : 'recommendation')
      if (businessFilter) query.set('business', businessFilter)
    } else query.set('tab', tab)
    if (id != null) query.set('id', String(id))
    if (detail) query.set('mode', 'detail')
    navigate(`/promotion-algorithm-add?${query.toString()}`)
  }
  const canCreate = hasPermission('promotion-algorithm:create')
  const canEdit = hasPermission('promotion-algorithm:edit')
  const sceneName = t(`recommend.similar.scene.nameOpt.${scene}`, { defaultValue: sceneByCode(scene)?.name ?? SIMILAR_ALGO_NAME })
  const backPath = capabilityArea ? `/promotion-algorithm?area=general&generalTab=recommendation` : `/promotion-algorithm?tab=${tab}`
  const updateBusiness = (value: string | undefined) => {
    const next = new URLSearchParams(params)
    if (value === 'food' || value === 'supermarket' || value === 'groupBuy') next.set('business', value)
    else next.delete('business')
    setParams(next)
    setPagination(p => ({ ...p, current: 1 }))
  }

  const handleToggleStatus = (record: AdAlgorithm) => {
    const next = record.status === 1 ? 2 : 1
    const run = async () => {
      try {
        await updateAdAlgorithmStatus(record.id as number, next)
        message.success(next === 1
          ? t('recommend.similar.library.enabled', { defaultValue: '已啟用' })
          : t('recommend.similar.library.disabled', { defaultValue: '已停用；綁定該算法的場景將停止新決策' }))
        void load(pagination.current, pagination.pageSize, filter)
      } catch (error) { message.error(error instanceof Error ? error.message : t('recommend.similar.library.opFailed', { defaultValue: '操作失敗' })) }
    }
    if (next === 2) {
      Modal.confirm({ className: 'custom-confirm-modal', icon: <div className="confirm-icon-wrapper confirm-icon-wrapper--danger"><span className="confirm-icon-text">!</span></div>,
        title: t('recommend.similar.library.disableTitle', { defaultValue: '停用算法？' }),
        content: t('recommend.similar.library.disableContent', { defaultValue: '停用後綁定該算法的瀑布流場景不會產生新推薦；基礎坑位與投流訂單不受影響。' }),
        okText: t('recommend.similar.library.disableOk', { defaultValue: '停用' }), cancelText: t('common.cancel'), okButtonProps: { danger: true }, onOk: run })
      return
    }
    void run()
  }
  const handleDelete = async (record: AdAlgorithm) => {
    let refs: Awaited<ReturnType<typeof fetchAlgorithmWaterfallReferences>> = []
    try { refs = await fetchAlgorithmWaterfallReferences(record.id as number) } catch { /* 查询失败不阻断确认流程 */ }
    Modal.confirm({ className: 'custom-confirm-modal', icon: <div className="confirm-icon-wrapper confirm-icon-wrapper--danger"><span className="confirm-icon-text">!</span></div>,
      title: t('common.confirmDelete'),
      content: <div><p>{t('recommend.similar.library.deleteContent', { defaultValue: '刪除後不可恢復；仍被瀑布流場景綁定引用時後端會拒絕。' })}</p>
        {refs.length > 0 && <ul style={{ margin: '8px 0 0', paddingLeft: 20 }}>{refs.map((ref, i) => <li key={i}>{ref.strategyName}（{ref.refType ?? 'slot'}）</li>)}</ul>}</div>,
      okText: t('common.delete'), cancelText: t('common.cancel'), okButtonProps: { danger: true },
      onOk: async () => {
        try {
          await deleteAdAlgorithm(record.id as number)
          message.success(t('common.deleteSuccess'))
          void load(pagination.current, pagination.pageSize, filter)
        } catch (error) { message.error(error instanceof Error ? error.message : t('recommend.similar.library.deleteFailed', { defaultValue: '刪除失敗' })) }
      } })
  }

  const businessChannelInfo = (record: AdAlgorithm): { label: string; product: boolean } => {
    try {
      const params = JSON.parse(record.params || '{}') as { applicableBusinessTypes?: number[]; businessConfigs?: Record<string, { targetType?: number; bizChannel?: string }>; targetType?: number }
      const business = params.applicableBusinessTypes?.[0] ?? (record.channel === 4 ? 2 : 1)
      const config = params.businessConfigs?.[String(business)]
      const target = config?.targetType ?? params.targetType ?? 1
      if (business === 2) {
        return target === 2
          ? { label: t('recommend.similar.library.channelGroupBuyProduct', { defaultValue: '團購到店 · 商品推廣' }), product: true }
          : { label: t('recommend.similar.library.channelGroupBuyStore', { defaultValue: '團購到店 · 門店推廣' }), product: false }
      }
      return config?.bizChannel === 'supermarket'
        ? { label: t('recommend.similar.library.channelSupermarketStore', { defaultValue: '超市百貨 · 門店推廣' }), product: false }
        : { label: t('recommend.similar.library.channelFoodStore', { defaultValue: '美食外賣 · 門店推廣' }), product: false }
    } catch { return { label: '-', product: false } }
  }

  const columns: ColumnsType<AdAlgorithm> = [
    { key: 'code', dataIndex: 'algoCode', title: t('algorithm.colAlgorithmId'), width: 120, render: (v: string) => <Tag color="blue">{v}</Tag> },
    { key: 'name', dataIndex: 'algoName', title: t('algorithm.colAlgorithmName'), width: 200 },
    { key: 'brand', dataIndex: 'brand', title: t('common.colBrand'), width: 100, render: (v: string) => { const app = brandToAppType(v); return app ? <BrandTag value={app} /> : '-' } },
    { key: 'businessChannel', title: t('recommend.similar.form.businessChannel', { defaultValue: '業務頻道' }), width: 180, render: (_: unknown, record) => { const info = businessChannelInfo(record); return <Tag color={info.product ? 'purple' : 'blue'}>{info.label}</Tag> } },
    { key: 'status', dataIndex: 'status', title: t('common.colStatus'), width: 100, render: (_: unknown, r) => <Switch checked={r.status === 1} disabled={!canEdit}
      checkedChildren={t('common.enable')} unCheckedChildren={t('common.disable')} onChange={() => handleToggleStatus(r)} /> },
    { key: 'updatedBy', dataIndex: 'updatedBy', title: t('algorithm.colLastUpdater'), width: 120, render: (v: string) => <span style={{ whiteSpace: 'nowrap' }}>{v || '-'}</span> },
    { key: 'updatedAt', dataIndex: 'updatedAt', title: t('algorithm.colLastUpdateTime'), width: 180, render: (v: string) => <span style={{ whiteSpace: 'nowrap' }}>{v ? dayjs(v).format('YYYY-MM-DD HH:mm:ss') : '-'}</span> },
    { key: 'action', title: t('common.colAction'), width: 260, render: (_, r) => <Space size={0} split={<span className="action-split">|</span>}>
      <Button type="link" size="small" onClick={() => goForm(r.id, true)}>{t('common.detail')}</Button>
      {canEdit && <Button type="link" size="small" onClick={() => goForm(r.id)}>{t('common.edit')}</Button>}
      {hasPermission('promotion-algorithm:delete') && <Button type="link" size="small" danger onClick={() => handleDelete(r)}>{t('common.delete')}</Button>}
    </Space> },
  ]
  return <div className="content-area similar-prototype">
    <PrototypeHeader title={t('algorithm.algorithmList')} subtitle={<><SimilarEngineIcon /> {t('recommend.similar.algoName', { defaultValue: SIMILAR_ALGO_NAME })} · {sceneName}</>}
      onBack={() => navigate(backPath)} />
    <div className="search-section"><Form form={form} layout="inline" onFinish={next => { setFilter(next); setPagination(p => ({ ...p, current: 1 })) }}>
      <Form.Item name="code" label={t('algorithm.colAlgorithmId')}><Input placeholder={t('waterfall.placeholderSearch')} allowClear /></Form.Item>
      <Form.Item name="name" label={t('algorithm.colAlgorithmName')}><Input placeholder={t('waterfall.placeholderSearch')} allowClear /></Form.Item>
      <Form.Item name="brand" label={t('common.colBrand')}><Select placeholder={t('common.all')} allowClear
        options={[{ value: 'flashBee', label: t('common.flashBee') }, { value: 'mFood', label: t('recommend.appMfood') }]} /></Form.Item>
      <Form.Item name="status" label={t('common.colStatus')}><Select placeholder={t('common.all')} allowClear
        options={[{ value: 1, label: t('common.enable') }, { value: 2, label: t('common.disable') }]} /></Form.Item>
      <Form.Item label={t('recommend.similar.form.businessChannel', { defaultValue: '業務頻道' })}>
        <Select aria-label={t('recommend.similar.form.businessChannel', { defaultValue: '業務頻道' })} value={businessFilter ?? undefined} allowClear onChange={updateBusiness}
          placeholder={t('common.all')}
          options={[
            { value: 'food', label: t('recommend.similar.form.bizFood', { defaultValue: '美食外賣' }) },
            { value: 'supermarket', label: t('recommend.similar.form.bizSupermarket', { defaultValue: '超市百貨' }) },
            { value: 'groupBuy', label: t('algorithm.bizGroupBuy', { defaultValue: '團購到店' }) },
          ]} />
      </Form.Item>
      <Form.Item name="updatedBy" label={t('algorithm.colLastUpdater')}><Input placeholder={t('waterfall.placeholderSearch')} allowClear /></Form.Item>
      <Form.Item name="updatedAt" label={t('algorithm.colLastUpdateTime')}><DatePicker.RangePicker placeholder={[t('common.startDate'), t('common.endDate')]} allowClear /></Form.Item>
      <Form.Item><div className="search-actions">
        <Button type="primary" htmlType="submit" icon={<SearchOutlined />}>{t('common.search')}</Button>
        <Button icon={<ReloadOutlined />} onClick={() => { form.resetFields(); setFilter({}); updateBusiness(undefined); setPagination(p => ({ ...p, current: 1 })) }}>{t('common.reset')}</Button>
      </div></Form.Item>
    </Form></div>
    <div className="action-section"><Space>
      {canCreate && <Button type="primary" icon={<PlusOutlined />} onClick={() => goForm()}>{t('algorithm.addAlgorithm')}</Button>}
    </Space>{configComponent}</div>
    <Table<AdAlgorithm> rowKey="id" loading={loading} columns={applyConfig(columns)} dataSource={rows} scroll={{ x: 'max-content' }}
      pagination={{ ...pagination, total, showSizeChanger: true, showQuickJumper: true, showTotal: count => t('common.total', { count }),
        onChange: (current, pageSize) => setPagination({ current: pagination.pageSize === pageSize ? current : 1, pageSize }) }} />
  </div>
}
