/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { useEffect, useMemo, useState, type Key } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Alert, Button, Empty, InputNumber, message, Select, Table, Tabs } from 'antd'
import type { TableColumnsType } from 'antd'
import { ExportOutlined, ReloadOutlined, SearchOutlined } from '@ant-design/icons'
import type { GroupBuyScoreAlgorithm, GroupBuyScoreStoreRef } from '@/api/groupBuyMerchantScore'
import { useAuth } from '@/contexts/AuthContext'
import BrandTag from '@/components/BrandTag'
import HelpPopover from '@/components/HelpPopover'
import { useColumnConfig } from '@/hooks/useColumnConfig'
import { exportToCSV } from '@/utils/exportCSV'
import type { GroupBuyOrganicTarget } from '../../Recommend/GroupBuyOrganicScoreConfig/catalog'
import GroupBuyScoreDetail from './GroupBuyScoreDetail'
import { scoreText } from './display'
import {
  GROUP_BUY_SCORE_NOTICE, dimensionName, groupText, rankGroupBuyObjects, scoreBrandName, scoreDimensions,
  scoreWaterfallName, storeRegionKey, storeRegionName, storeText, uniqueText, useGroupBuyScoreObjects,
  useGroupBuyScoreSources, type RankedGroupBuyObject,
} from './groupBuyScoreData'

interface Filters { algo: string; wf: string; group: string; object: string; region: string; rankMin: number | null; rankMax: number | null }
const PAGE_SIZES = [10, 20, 50, 100]
const EMPTY_FILTERS: Filters = { algo: '', wf: '', group: '', object: '', region: '', rankMin: null, rankMax: null }
const EMPTY_ROWS: RankedGroupBuyObject[] = []
const algorithmName = (row: GroupBuyScoreAlgorithm) => `${row.name}（${row.code}／${scoreBrandName(row.brand)}）`
const targetLabelKey = (target: GroupBuyOrganicTarget) => target === 'product' ? 'algorithm.organicScoringProduct' : 'algorithm.organicScoringStore'
const targetAlgoParam = (target: GroupBuyOrganicTarget) => target === 'product' ? 'gbProductAlgo' : 'gbStoreAlgo'
const dimensionColumnKeys = ['commercial', 'quality', 'platform'] as const
const MEDALS = ['gold', 'silver', 'bronze'] as const
const rankBadge = (rank: number) => rank <= 3
  ? <span className={`organic__rank-medal organic__rank-medal--${MEDALS[rank - 1]}`}>{rank}</span>
  : rank <= 10 ? <span className="organic__rank-pill">{rank}</span> : <span className="organic__rank-number">{rank}</span>

/** 避免业务名称被电子表格当作公式执行。 */
const csvText = (value: string) => /^[\s\uFEFF]*[=+@-]|^[\t\r\n]/u.test(value) ? `'${value}` : value

function lookupOptions(rows: RankedGroupBuyObject[], getKey: (store: GroupBuyScoreStoreRef) => string | null,
  getLabel: (store: GroupBuyScoreStoreRef) => string) {
  const options = new Map<string, string>()
  for (const row of rows) for (const store of row.stores) {
    const key = getKey(store)
    if (key) options.set(key, getLabel(store))
  }
  return [...options].map(([value, label]) => ({ value, label }))
}

function GroupBuyScoreBoard({ target, active }: { target: GroupBuyOrganicTarget; active: boolean }) {
  const { t } = useTranslation()
  const { hasPermission } = useAuth()
  const isProduct = target === 'product'
  const objectLabel = isProduct ? '商品／套餐' : '門店'
  const [params, setParams] = useSearchParams()
  const algoCode = params.get(targetAlgoParam(target)) ?? ''
  const [draft, setDraft] = useState<Filters>(() => ({ ...EMPTY_FILTERS, algo: algoCode }))
  const [filters, setFilters] = useState<Filters>(() => ({ ...EMPTY_FILTERS, algo: algoCode }))
  const [selectedKeys, setSelectedKeys] = useState<Key[]>([])
  const [page, setPage] = useState(1)
  const [size, setSize] = useState(20)
  const [generation, setGeneration] = useState(0)
  const [view, setView] = useState<'list' | 'detail'>('list')
  const [detailCode, setDetailCode] = useState('')
  useEffect(() => {
    if (filters.algo === algoCode) return
    const next = { ...EMPTY_FILTERS, algo: algoCode }
    setFilters(next); setDraft(next); setPage(1); setSelectedKeys([]); setView('list')
  }, [algoCode, filters.algo])
  const sources = useGroupBuyScoreSources(target, active, generation)
  const algorithm = sources.algorithms.rows?.find(row => row.code === algoCode)
  const objects = useGroupBuyScoreObjects(target, active, generation, algorithm?.brand)
  const allRows = useMemo(() => algorithm && objects.rows ? rankGroupBuyObjects(objects.rows, algorithm, target) : EMPTY_ROWS,
    [algorithm, objects.rows, target])
  const rows = allRows.filter(row => (!filters.object || row.code === filters.object)
    && ((!filters.group && !filters.region) || row.stores.some(store =>
      (!filters.group || store.groupCode === filters.group) && (!filters.region || storeRegionKey(store) === filters.region)))
    && (filters.rankMin == null || (row.rank != null && row.rank >= filters.rankMin))
    && (filters.rankMax == null || (row.rank != null && row.rank <= filters.rankMax)))
  const relationPending = sources.waterfalls.failed || sources.waterfalls.loading
  const boundWaterfalls = algorithm ? sources.waterfalls.rows?.filter(row => row.brand === algorithm.brand && row.algorithmCode === algorithm.code) : undefined
  const bindingText = !algorithm ? '—' : relationPending ? '未能確認' : boundWaterfalls?.map(scoreWaterfallName).join('、') || '無'
  const objectLabelKey = targetLabelKey(target)
  const loading = sources.algorithms.loading || objects.loading
  const canExport = hasPermission('merchant-score-insight:export')
  useEffect(() => { if (!active) setSelectedKeys([]) }, [active])
  const columnMeta = useMemo(() => [
    { key: 'rank', title: '排名' }, { key: 'algo', title: '算法ID/名稱' },
    { key: 'group', title: '集團ID/名稱' }, { key: 'object', title: `${objectLabel}ID/名稱` },
    ...(isProduct ? [{ key: 'stores', title: '適用核銷門店' }] : []),
    { key: 'brand', title: '所屬品牌' }, { key: 'channel', title: '業務頻道' }, { key: 'region', title: '運營商圈' },
    ...scoreDimensions.map((dimension, index) => ({ key: dimensionColumnKeys[index], title: `${dimensionName(dimension, target)}分` })),
    { key: 'total', title: '綜合得分' }, { key: 'wf', title: '綁定瀑布流' }, { key: 'action', title: '操作' },
  ], [isProduct, objectLabel, target])
  const { configComponent, applyConfig } = useColumnConfig(`merchant-score-insight-group-buy-${target}`, columnMeta, [
    { key: 'rank', visible: true, locked: 'head' }, { key: 'action', visible: true, locked: 'tail' },
  ])

  const groupNames = (row: RankedGroupBuyObject) => uniqueText(row.stores.map(groupText))
  const regionNames = (row: RankedGroupBuyObject) => uniqueText(row.stores.map(store => storeRegionName(store, t)))
  const storeNames = (row: RankedGroupBuyObject) => uniqueText(row.stores.map(storeText))
  const handleAlgoChange = (algo: string) => setDraft(current => ({ ...current, algo, wf: '', group: '', object: '', region: '' }))
  const handleWaterfallChange = (wf: string) => {
    if (!wf) { setDraft(current => ({ ...current, wf: '' })); return }
    const strategy = sources.waterfalls.rows?.find(row => row.code === wf)
    const linked = strategy && sources.algorithms.rows?.find(row => row.code === strategy.algorithmCode && row.brand === strategy.brand)
    setDraft(current => ({ ...current, wf, algo: linked?.code ?? '', group: '', object: '', region: '' }))
  }
  const handleSearch = () => {
    if (!sources.algorithms.rows?.some(row => row.code === draft.algo)) {
      message.warning(draft.wf ? '該瀑布流未綁定本榜可用算法，請改選算法' : '請先選擇自然流量算法')
      return
    }
    if (draft.rankMin != null && draft.rankMax != null && draft.rankMin > draft.rankMax) { message.warning('排名下限不能大於上限'); return }
    setFilters(draft); setPage(1); setSelectedKeys([])
    if (draft.algo !== algoCode) applyAlgorithmParam(draft.algo)
  }
  const applyAlgorithmParam = (code: string) => {
    const query = new URLSearchParams(params)
    if (code) query.set(targetAlgoParam(target), code)
    else query.delete(targetAlgoParam(target))
    setParams(query)
  }
  const handleReset = () => {
    setDraft(EMPTY_FILTERS); setFilters(EMPTY_FILTERS); setPage(1); setSelectedKeys([])
    if (algoCode) applyAlgorithmParam('')
  }
  const handleRefresh = () => { setGeneration(value => value + 1); setSelectedKeys([]); setPage(1) }
  const handleExport = () => {
    if (!canExport || !algorithm || loading || !rows.length) return
    const selected = new Set(selectedKeys)
    const exported = rows.filter(row => !selected.size || selected.has(row.code))
    if (!exported.length) return
    exportToCSV(`團購${t(objectLabelKey)}_${algorithm.code}`, [
      { dataIndex: 'rank', title: '排名' }, { dataIndex: 'algo', title: '算法ID/名稱' },
      { dataIndex: 'group', title: '集團ID/名稱' }, { dataIndex: 'object', title: `${objectLabel}ID/名稱` },
      ...(isProduct ? [{ dataIndex: 'stores', title: '適用核銷門店（授權範圍）' }] : []),
      { dataIndex: 'brand', title: '所屬品牌' }, { dataIndex: 'channel', title: '業務頻道' }, { dataIndex: 'region', title: '運營商圈' },
      ...scoreDimensions.map(dimension => ({ dataIndex: String(dimension), title: `${dimensionName(dimension, target)}虛擬分` })),
      { dataIndex: 'total', title: '虛擬綜合得分' }, { dataIndex: 'wf', title: '綁定瀑布流' }, { dataIndex: 'nature', title: '資料性質' },
    ], exported.map(row => ({ rank: row.rank ?? '', algo: csvText(algorithmName(algorithm)), group: csvText(groupNames(row)),
      object: csvText(`${row.code}／${row.name}`), stores: csvText(storeNames(row)), brand: scoreBrandName(algorithm.brand),
      channel: '團購到店', region: csvText(regionNames(row)), ...Object.fromEntries(scoreDimensions.map(dimension => [dimension, row.dimensions[dimension] ?? ''])),
      total: row.total ?? '', wf: csvText(bindingText), nature: GROUP_BUY_SCORE_NOTICE })))
  }
  const columns: TableColumnsType<RankedGroupBuyObject> = [
    { key: 'rank', title: <span className="organic__th">排名<HelpPopover title="團購排名口徑" ariaLabel="團購排名口徑說明" content={[
      { tone: 'info', label: '獨立榜單', body: '按品牌、算法及計分對象分開排名；篩選不重新編排名次。' },
      { tone: 'warn', label: '虛擬展示', body: '只對已保存且啟用的計分項生成虛擬分，不代表推薦結果。沒有可用規則時不補零或給名次。' },
    ]} /></span>, width: 92, render: (_, row) => row.rank == null ? '—' : rankBadge(row.rank) },
    { key: 'algo', title: '算法ID/名稱', width: 190, render: () => <div className="organic__id-name"><b>{algorithm?.code}</b><span>{algorithm?.name}</span></div> },
    { key: 'group', title: '集團ID/名稱', width: 180, render: (_, row) => groupNames(row) || '—' },
    { key: 'object', title: `${objectLabel}ID/名稱`, width: 210, render: (_, row) => <div className="organic__id-name"><b>{row.code}</b><span>{row.name}</span></div> },
    ...(isProduct ? [{ key: 'stores', title: '適用核銷門店', width: 220, ellipsis: true, render: (_: unknown, row: RankedGroupBuyObject) => storeNames(row) || '—' }] : []),
    { key: 'brand', title: '所屬品牌', width: 110, render: () => algorithm ? <BrandTag value={algorithm.brand} /> : '—' },
    { key: 'channel', title: '業務頻道', width: 140, render: () => '團購到店' },
    { key: 'region', title: '運營商圈', width: 120, render: (_, row) => regionNames(row) || '—' },
    ...scoreDimensions.map((dimension, index): TableColumnsType<RankedGroupBuyObject>[number] => ({
      key: dimensionColumnKeys[index], title: `${dimensionName(dimension, target)}分`, align: 'right', width: 130,
      render: (_, row) => scoreText(row.dimensions[dimension]),
    })),
    { key: 'total', title: '綜合得分', align: 'right', width: 130, render: (_, row) => <b className="organic__total-score">{scoreText(row.total)}</b> },
    { key: 'wf', title: '綁定瀑布流', width: 200, ellipsis: true, render: () => bindingText },
    { key: 'action', title: '操作', width: 96, fixed: 'right', render: (_, row) => <Button type="link" size="small" onClick={() => { setDetailCode(row.code); setView('detail') }}>詳情</Button> },
  ]
  const detail = view === 'detail' ? allRows.find(row => row.code === detailCode) : undefined
  if (view === 'detail' && detail && algorithm) {
    return <GroupBuyScoreDetail target={target} row={detail} algorithm={algorithm} bindingText={bindingText} onBack={() => setView('list')} />
  }
  const lookupRows = sources.algorithms.rows?.find(row => row.code === draft.algo)?.brand === algorithm?.brand ? allRows : EMPTY_ROWS
  const failed = sources.algorithms.failed || objects.failed || sources.waterfalls.failed
  const emptyMessage = sources.algorithms.failed || objects.failed ? '真實資料載入失敗，請重新載入'
    : algorithm ? '沒有符合條件的對象' : algoCode ? '所選算法不存在、已停用或不在可查看範圍'
      : sources.algorithms.rows?.length ? '請選擇自然流量算法後查詢' : '沒有可查看的團購自然流量算法'
  return <>
    {failed && <Alert className="organic__notice" type="error" showIcon
      message={sources.algorithms.failed || objects.failed ? '真實資料載入失敗，未使用示例替代' : '瀑布流綁定載入失敗，未確認關係不視為沒有綁定'}
      action={<Button size="small" onClick={handleRefresh}>{t('common.refresh')}</Button>} />}
    <div className="search-section organic__search"><div className="organic__filter-grid">
      <label><span className="organic__label--required">自然流量算法</span><Select aria-label={`團購${objectLabel}自然流量算法`} allowClear showSearch optionFilterProp="label"
        loading={sources.algorithms.loading} value={draft.algo || undefined} placeholder="必選，請選擇算法"
        options={sources.algorithms.rows?.map(row => ({ value: row.code, label: algorithmName(row) }))} onChange={value => handleAlgoChange(value ?? '')} /></label>
      <label>瀑布流<Select aria-label="團購瀑布流" allowClear showSearch optionFilterProp="label" disabled={sources.waterfalls.failed}
        loading={sources.waterfalls.loading} value={draft.wf || undefined} placeholder="可選，選後帶出其算法"
        options={sources.waterfalls.rows?.map(row => ({ value: row.code, label: scoreWaterfallName(row) }))} onChange={value => handleWaterfallChange(value ?? '')} /></label>
      <label>排名<div className="organic__rank-range"><InputNumber aria-label="團購排名下限" min={1} precision={0} placeholder="最低名次" value={draft.rankMin} onChange={value => setDraft({ ...draft, rankMin: value })} /><span>–</span><InputNumber aria-label="團購排名上限" min={1} precision={0} placeholder="最高名次" value={draft.rankMax} onChange={value => setDraft({ ...draft, rankMax: value })} /></div></label>
      <label>集團ID/名稱<Select aria-label="團購集團ID/名稱" allowClear showSearch optionFilterProp="label" value={draft.group || undefined} placeholder="全部"
        options={lookupOptions(lookupRows, store => store.groupCode, groupText)} onChange={value => setDraft({ ...draft, group: value ?? '' })} /></label>
      <label>{objectLabel}ID/名稱<Select aria-label={`團購${objectLabel}ID/名稱`} showSearch optionFilterProp="label" allowClear value={draft.object || undefined} placeholder="全部"
        options={lookupRows.map(row => ({ value: row.code, label: `${row.code}／${row.name}` }))} onChange={value => setDraft({ ...draft, object: value ?? '' })} /></label>
      <label>運營商圈<Select aria-label="團購運營商圈" allowClear showSearch optionFilterProp="label" placeholder="全部" value={draft.region || undefined}
        options={lookupOptions(lookupRows, storeRegionKey, store => storeRegionName(store, t))} onChange={value => setDraft({ ...draft, region: value ?? '' })} /></label>
      <div className="search-actions"><Button type="primary" icon={<SearchOutlined />} onClick={handleSearch}>{t('common.search')}</Button><Button icon={<ReloadOutlined />} onClick={handleReset}>{t('common.reset')}</Button></div>
    </div></div>
    <div className="action-section"><div className="action-section-left">
      {canExport && <Button className="btn-export" icon={<ExportOutlined />} disabled={loading || !rows.length} onClick={handleExport}>導出{selectedKeys.length ? `（${selectedKeys.length}）` : ''}</Button>}
      {selectedKeys.length > 0 && <><span className="organic__muted">已選 {selectedKeys.length} 筆；導出僅含所選</span><Button type="link" size="small" onClick={() => setSelectedKeys([])}>清空選擇</Button></>}
    </div><div className="action-section-right">{configComponent}</div></div>
    <Table<RankedGroupBuyObject> rowKey="code" size="small" columns={applyConfig(columns)} dataSource={rows} loading={loading} scroll={{ x: 'max-content' }}
      rowSelection={canExport ? { selectedRowKeys: selectedKeys, onChange: setSelectedKeys, columnWidth: 44 } : undefined}
      pagination={{ current: Math.min(page, Math.max(1, Math.ceil(rows.length / size))), pageSize: size, showSizeChanger: true, showQuickJumper: true, pageSizeOptions: PAGE_SIZES,
        showTotal: count => `共 ${count} ${isProduct ? '個參排名商品' : '家參排名門店'}`, onChange: (next, nextSize) => { setPage(nextSize !== size ? 1 : next); setSize(nextSize) } }}
      locale={{ emptyText: <Empty description={emptyMessage} /> }} />
    {isProduct && <p className="organic__muted organic__gb-footnote">商品只列一筆；核銷門店、集團及商圈按榜單品牌和當前帳號授權範圍顯示。</p>}
  </>
}

export default function GroupBuyScoreInsight({ active }: { active: boolean }) {
  const { t } = useTranslation()
  const [params, setParams] = useSearchParams()
  const target: GroupBuyOrganicTarget = params.get('target') === 'product' ? 'product' : 'store'
  const handleTargetChange = (next: string) => {
    const query = new URLSearchParams(params)
    query.set('business', 'groupBuy')
    query.set('target', next === 'product' ? 'product' : 'store')
    setParams(query)
  }
  return <Tabs className="organic__gb-target-tabs algorithm-business-tabs" activeKey={target} onChange={handleTargetChange} items={[
    { key: 'store', label: t(targetLabelKey('store')), children: <GroupBuyScoreBoard target="store" active={active && target === 'store'} /> },
    { key: 'product', label: t(targetLabelKey('product')), children: <GroupBuyScoreBoard target="product" active={active && target === 'product'} /> },
  ]} />
}
