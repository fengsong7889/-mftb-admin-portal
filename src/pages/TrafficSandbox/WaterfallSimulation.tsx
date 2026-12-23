/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Alert, Button, Empty, InputNumber, Popover, Result, Select, Table, Tabs, Tag } from 'antd'
import type { TableColumnsType } from 'antd'
import { EnvironmentOutlined, ExportOutlined, NodeIndexOutlined, ReloadOutlined, SearchOutlined, WarningOutlined } from '@ant-design/icons'
import { useAuth } from '@/contexts/AuthContext'
import HelpPopover from '@/components/HelpPopover'
import { useColumnConfig } from '@/hooks/useColumnConfig'
import { exportToCSV } from '@/utils/exportCSV'
import type { WaterfallBusinessType } from '@mftb/contracts/waterfallTypes'
import { POINTS, PREVIEW_NOTICE, PREVIEW_STRATEGIES, activePurchases, emptyResultFilter, getPreviewSession, type PreviewView, type PurchasePreview, type SlotPreview } from './waterfall/preview'
import './waterfall/index.css'

const LocationPickerModal = lazy(() => import('./waterfall/LocationPickerModal'))
const COLUMN_META = [
  { key: 'position', title: '展示位' }, { key: 'entity', title: '商品 / 商家' },
  { key: 'planned', title: '綁定算法' }, { key: 'actual', title: '實際展示算法' },
  { key: 'distance', title: '距離' }, { key: 'purchases', title: '商業行為' },
  { key: 'organicScore', title: '商家權重分' }, { key: 'action', title: '操作' },
]
const DEFAULT_COLUMNS = [{ key: 'position', locked: 'head' as const }, { key: 'action', locked: 'tail' as const }]

/** 全局列表标识规范：ID 在上、名称在下，ID 用次要色。 */
function IdNameCell({ id, name }: { id?: string | null; name?: string | null }) {
  if (!id && !name) return <span className="wf-insight__muted">—</span>
  return <div className="wf-insight__id-name"><code>{id ?? '—'}</code><strong>{name ?? '—'}</strong></div>
}

/** 商业行为：只展示当前仍投放中的广告；默认前 3 条，超出用全局 +N Popover 模式展开全部。 */
function PurchaseSummary({ purchases }: { purchases: PurchasePreview[] }) {
  const active = activePurchases(purchases)
  if (!active.length) return null
  return <div className="wf-insight__purchases">
    {active.slice(0, 3).map(purchase => <div className="wf-insight__purchase" key={purchase.orderNo}>
      <span>{purchase.adType}</span><code>{purchase.orderNo}</code>
    </div>)}
    {active.length > 3 && <Popover trigger="click" placement="left" title={`進行中的廣告（${active.length}）`} content={
      <div className="wf-insight__purchase-panel">
        {active.map(purchase => <div className="wf-insight__purchase-row" key={purchase.orderNo}>
          <div><strong>{purchase.adType}</strong><Tag>{purchase.status}</Tag></div>
          <code>{purchase.orderNo}</code><span>{purchase.purchasedAt}</span>
        </div>)}
      </div>
    }><Button type="link" size="small" className="wf-insight__more">+{active.length - 3}</Button></Popover>}
  </div>
}

export default function WaterfallSimulation() {
  const { user, hasMenuPermission } = useAuth()
  if (!hasMenuPermission('waterfall-simulation')) return <Result status="403" title="沒有瀑布流推演查看權限" />
  return <WaterfallPreviewPage key={`${user?.id}:${user?.username}`} owner={`${user?.id}:${user?.username}`} />
}

/** 第一阶段只切换展示快照；真实配置读取、规则执行与统一验证在界面确认后接入。 */
function WaterfallPreviewPage({ owner }: { owner: string }) {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const [locationOpen, setLocationOpen] = useState(false)
  const { hasPermission } = useAuth()
  const session = useMemo(() => getPreviewSession(owner), [owner])
  const business: WaterfallBusinessType = params.get('biz') === 'groupBuy' ? 'groupBuy' : 'delivery'
  const [evaluationTime, setEvaluationTime] = useState(() => new Date().toLocaleString('zh-TW', { hour12: false }))
  const [views, setViews] = useState(() => ({ ...session.views }))
  const view = views[business]
  const strategies = PREVIEW_STRATEGIES.filter(strategy => strategy.business === business)
  const strategy = strategies.find(item => item.id === view.configId) ?? strategies[0]
  const point = POINTS[strategy.point]
  const run = view.runId ? session.runs.get(view.runId) : undefined
  const resultStrategy = run?.strategy ?? strategy
  const validCoordinate = view.latitude != null && view.longitude != null && Number.isFinite(view.latitude) && Number.isFinite(view.longitude) && Math.abs(view.latitude) <= 90 && Math.abs(view.longitude) <= 180
  const samplePoint = validCoordinate && view.latitude === point.lat && view.longitude === point.lng
  const dirty = !!run && (run.strategy.id !== view.configId || view.latitude !== run.point.lat || view.longitude !== run.point.lng)
  const { configComponent, applyConfig } = useColumnConfig(`waterfall-insight-${business}`, COLUMN_META, DEFAULT_COLUMNS)
  useEffect(() => { session.views = views }, [session, views])
  useEffect(() => { setEvaluationTime(new Date().toLocaleString('zh-TW', { hour12: false })) }, [business])
  const updateView = (patch: Partial<PreviewView>) => setViews(previous => ({ ...previous, [business]: { ...previous[business], ...patch } }))
  const handleConfig = (id: string) => {
    const next = strategies.find(item => item.id === id)
    if (next) updateView({ configId: id, latitude: POINTS[next.point].lat, longitude: POINTS[next.point].lng, entityId: null, adType: 'all', positionMin: null, positionMax: null, applied: emptyResultFilter(), page: 1 })
  }
  const handlePreview = () => {
    if (!validCoordinate) return
    const id = `UI-${crypto.randomUUID()}`
    const now = new Date().toLocaleString('zh-TW', { hour12: false })
    setEvaluationTime(now)
    session.runs.set(id, { id, strategy, point: { lat: view.latitude!, lng: view.longitude! }, evaluationTime: now, createdAt: new Date().toLocaleString('zh-TW', { hour12: false }) })
    if (session.runs.size > 12) {
      const oldest = [...session.runs.keys()].find(key => key !== id && !Object.values(views).some(item => item.runId === key))
      if (oldest) session.runs.delete(oldest)
    }
    updateView({ runId: id, entityId: null, adType: 'all', positionMin: null, positionMax: null, applied: emptyResultFilter(), page: 1 })
  }
  const handleReset = () => updateView({ configId: strategies[0].id, latitude: POINTS[strategies[0].point].lat, longitude: POINTS[strategies[0].point].lng, runId: null, entityId: null, adType: 'all', positionMin: null, positionMax: null, applied: emptyResultFilter(), page: 1 })
  const handleFilterQuery = () => updateView({ applied: { entityId: view.entityId, adType: view.adType, positionMin: view.positionMin, positionMax: view.positionMax }, page: 1 })
  const handleFilterReset = () => updateView({ entityId: null, adType: 'all', positionMin: null, positionMax: null, applied: emptyResultFilter(), page: 1 })
  const rows = useMemo(() => (run?.strategy.slots ?? []).filter(slot => {
    const entityId = run?.strategy.content === 'product' ? slot.productId : slot.merchantId
    return (!view.applied.entityId || entityId === view.applied.entityId)
      && (view.applied.adType === 'all' || slot.plannedName === view.applied.adType)
      && (view.applied.positionMin === null || slot.position >= view.applied.positionMin)
      && (view.applied.positionMax === null || slot.position <= view.applied.positionMax)
  }), [run, view.applied])
  const entityOptions = useMemo(() => {
    const options = new Map<string, string>()
    for (const slot of resultStrategy.slots) {
      const id = resultStrategy.content === 'product' ? slot.productId : slot.merchantId
      const name = resultStrategy.content === 'product' ? slot.productName : slot.merchantName
      if (id && name && !options.has(id)) options.set(id, `${name}（${id}）`)
    }
    return [...options.entries()].map(([value, label]) => ({ value, label }))
  }, [resultStrategy])
  const adOptions = useMemo(() => [{ value: 'all', label: '全部廣告' }, ...resultStrategy.configuredAlgorithms.filter(algorithm => algorithm.id !== 'UI-ORGANIC').map(algorithm => ({ value: algorithm.name, label: `${algorithm.name}（${algorithm.id}）` }))], [resultStrategy])
  const purchasesFor = (slot: SlotPreview) => {
    const configuredCodes = new Set(resultStrategy.configuredAlgorithms.map(algorithm => algorithm.id))
    const candidate = [...resultStrategy.candidates, ...resultStrategy.naturalCandidates].find(item => item.id === slot.merchantId)
    return activePurchases(candidate?.purchases ?? []).filter(purchase => configuredCodes.has(purchase.algorithmCode))
  }
  const handleExport = () => {
    if (!run || !hasPermission('waterfall-simulation:export')) return
    exportToCSV('瀑布流推演_固定演示_非投放憑證', [
      { dataIndex: 'nature', title: '資料性質' }, { dataIndex: 'run', title: '批次' },
      { dataIndex: 'config', title: '配置樣例' }, { dataIndex: 'evaluation', title: '評估時刻' },
      ...COLUMN_META.filter(column => column.key !== 'action').map(column => ({ dataIndex: column.key, title: column.title })),
    ], rows.map(slot => ({ nature: PREVIEW_NOTICE, run: run.id, config: run.strategy.id, evaluation: run.evaluationTime ?? run.createdAt,
      position: slot.position,
      entity: `${(run.strategy.content === 'product' ? slot.productId : slot.merchantId) ?? '—'} / ${(run.strategy.content === 'product' ? slot.productName : slot.merchantName) ?? '—'}`,
      planned: `${slot.plannedId} / ${slot.plannedName}`, actual: slot.actualId ? `${slot.actualId} / ${slot.actualName}` : '—',
      distance: slot.distance, purchases: purchasesFor(slot).map(purchase => `${purchase.adType}：${purchase.orderNo}`).join('；') || '—',
      organicScore: slot.organicScore ?? '—' })))
  }
  const columns: TableColumnsType<SlotPreview> = [
    { key: 'position', title: '展示位', width: 90, render: (_, slot) => <span className="wf-insight__slot">{slot.position}</span> },
    { key: 'entity', title: resultStrategy.content === 'product' ? '商品' : '商家', width: 210, render: (_, slot) => <IdNameCell id={resultStrategy.content === 'product' ? slot.productId : slot.merchantId} name={resultStrategy.content === 'product' ? slot.productName : slot.merchantName} /> },
    { key: 'planned', title: '綁定算法', width: 180, render: (_, slot) => <IdNameCell id={slot.plannedId} name={slot.plannedName} /> },
    { key: 'actual', title: '實際展示算法', width: 180, render: (_, slot) => <IdNameCell id={slot.actualId} name={slot.actualName} /> },
    { key: 'distance', title: '距離', width: 110, dataIndex: 'distance' },
    { key: 'purchases', title: '商業行為', width: 260, render: (_, slot) => <PurchaseSummary purchases={purchasesFor(slot)} /> },
    { key: 'organicScore', title: '商家權重分', width: 120, render: (_, slot) => slot.organicScore == null ? <span className="wf-insight__muted">—</span> : <strong>{slot.organicScore.toFixed(2)}</strong> },
    { key: 'action', title: '操作', width: 100, render: (_, slot) => <Button type="link" size="small" onClick={() => run && navigate(`/waterfall-simulation/runs/${encodeURIComponent(run.id)}/slots/${slot.position}`)}>查看詳情</Button> },
  ]
  return <div className="content-area wf-insight">
    {/* 页面头部：与销售定价 / 广告销售同一套（白色卡片 + 3px 橙色渐变动画条 + 蓝色标题 + 标题下灰色说明） */}
    <div className="wf-insight__head">
      <div className="wf-insight__head-bar" />
      <div className="wf-insight__head-main">
        <h2><NodeIndexOutlined style={{ marginRight: 8 }} />瀑布流推演</h2>
        <p className="wf-insight__head-desc">按策略配置查看商家排序原因 · 界面確認階段</p>
      </div>
    </div>
    {/* 业务线切换：跟在标题下方，外卖与团购两套配置互不影响 */}
    <div className="wf-insight__biz-tabs"><Tabs activeKey={business} onChange={value => setParams({ biz: value })} items={[{ key: 'delivery', label: '外賣到家' }, { key: 'groupBuy', label: '團購到店' }]} /></div>
    <div className="search-section wf-insight__filters">
      <label className="wf-insight__field">瀑布流选择<Select aria-label="瀑布流选择" showSearch optionFilterProp="label" value={strategy.id} onChange={handleConfig} options={strategies.map(item => ({ value: item.id, label: `${item.name}（${item.id}）` }))} /></label>
      <div className="wf-insight__field">所屬品牌 / 頻道<div className="wf-insight__readonly">閃蜂 · {strategy.channel}</div></div>
      <div className="wf-insight__field">展示維度<div className="wf-insight__readonly">{strategy.content === 'product' ? '商品' : '門店'} · 單列（示例）</div></div>
      <div className="wf-insight__field">用戶位置
        <button type="button" className="wf-insight__location-trigger" aria-label="選擇用戶位置" onClick={() => setLocationOpen(true)}>
          <EnvironmentOutlined />
          <span>{validCoordinate ? (samplePoint ? point.name : '自訂位置') : '請選擇用戶位置'}</span>
          <span className="wf-insight__location-action">地圖選擇</span>
        </button>
      </div>
      <div className="wf-insight__field">經度<div className="wf-insight__readonly">{validCoordinate ? view.longitude!.toFixed(6) : '—'}</div></div>
      <div className="wf-insight__field">緯度<div className="wf-insight__readonly">{validCoordinate ? view.latitude!.toFixed(6) : '—'}</div></div>
      <div className="wf-insight__field">評估時刻<div className="wf-insight__readonly">{evaluationTime}</div></div>
      <div className="wf-insight__field wf-insight__query-actions">
        <Button type="primary" icon={<SearchOutlined />} disabled={!validCoordinate} onClick={handlePreview}>計算</Button>
        <Button icon={<ReloadOutlined />} onClick={handleReset}>重置</Button>
        <HelpPopover title="本階段展示邊界" ariaLabel="瀑布流展示邊界說明" content="目前只切換固定界面快照，不讀取正式配置、不重抽商家。地圖選點只更新查詢條件；任意定位計算、真實配置及規則驅動 Mock 將於界面確認後接入。" />
      </div>
      {!validCoordinate && <Alert className="wf-insight__wide" type="warning" showIcon message="請先選擇有效的用戶位置" description="點擊「用戶位置」打開地圖搜索或點選，也可在彈窗內手動輸入經緯度。" />}
    </div>
    <Suspense fallback={null}><LocationPickerModal open={locationOpen} latitude={view.latitude ?? point.lat} longitude={view.longitude ?? point.lng} onCancel={() => setLocationOpen(false)} onConfirm={coordinate => { updateView({ latitude: coordinate.latitude, longitude: coordinate.longitude }); setLocationOpen(false) }} /></Suspense>
    {run ? <>
      {dirty && <div className="wf-insight__dirty" role="status"><WarningOutlined /><span>條件已變更，仍顯示上一次結果</span><Button type="link" size="small" onClick={handlePreview}>重新計算</Button></div>}
      <div className="search-section wf-insight__filters">
        <label className="wf-insight__field">{resultStrategy.content === 'product' ? '商品ID/名稱' : '門店ID/名稱'}<Select aria-label="結果內查找" showSearch optionFilterProp="label" allowClear placeholder="全部" value={view.entityId} onChange={value => updateView({ entityId: value ?? null })} options={entityOptions} /></label>
        <label className="wf-insight__field">展示廣告<Select aria-label="展示廣告" value={view.adType} onChange={value => updateView({ adType: value })} options={adOptions} /></label>
        <label className="wf-insight__field">坑位區間<div className="wf-insight__range"><InputNumber aria-label="起始坑位" min={1} max={500} placeholder="起始" value={view.positionMin} onChange={value => updateView({ positionMin: value ?? null })} /><span>至</span><InputNumber aria-label="結束坑位" min={1} max={500} placeholder="結束" value={view.positionMax} onChange={value => updateView({ positionMax: value ?? null })} /></div></label>
        <div className="wf-insight__field wf-insight__query-actions">
          <Button type="primary" icon={<SearchOutlined />} onClick={handleFilterQuery}>查詢</Button>
          <Button icon={<ReloadOutlined />} onClick={handleFilterReset}>重置</Button>
          <HelpPopover title="查詢說明" ariaLabel="結果查詢說明" content="結果已是一次計算的完整快照；這裡的查詢只在瀏覽器內篩選，不重新請求後端，不影響計算效率。" />
        </div>
      </div>
      <div className="action-section"><div className="action-section-left">{hasPermission('waterfall-simulation:export') && <Button className="btn-export" icon={<ExportOutlined />} disabled={!rows.length} onClick={handleExport}>導出演示結果</Button>}<Button disabled>繼續下一批（待接入）</Button><HelpPopover title="繼續下一批" ariaLabel="繼續下一批說明" content="本階段只切換固定界面快照，不推進批次。接入規則計算後會沿用同一批次的历史去重繼續下一批，不會重複占用商家。" /><span className="wf-insight__muted">翻頁與詳情共用同一快照</span></div><div className="action-section-right">{configComponent}</div></div>
      <Table<SlotPreview> rowKey="position" size="small" columns={applyConfig(columns)} dataSource={rows} scroll={{ x: 1300 }} pagination={{ current: view.page, pageSize: view.size, total: rows.length, showSizeChanger: true, showQuickJumper: true, pageSizeOptions: ['10', '20', '50', '100'], showTotal: count => `共 ${count} 條記錄`, onChange: (page, size) => updateView({ page: size !== view.size ? 1 : page, size }) }} locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="沒有符合篩選條件的記錄" /> }} />
    </> : <div className="wf-insight__empty"><Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="選擇瀑布流及用戶位置，點擊計算查看結果" /></div>}
  </div>
}
