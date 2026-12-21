/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { useEffect, useMemo, useState, type Key } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Alert, Button, Empty, InputNumber, message, Select, Table, Tabs, Tag } from 'antd'
import type { TableColumnsType } from 'antd'
import { ExportOutlined, ReloadOutlined, SearchOutlined } from '@ant-design/icons'
import { useAuth } from '@/contexts/AuthContext'
import HelpPopover from '@/components/HelpPopover'
import { useColumnConfig } from '@/hooks/useColumnConfig'
import type { GroupBuyOrganicTarget } from '../../Recommend/GroupBuyOrganicScoreConfig/catalog'
import GroupBuyScoreDetail from './GroupBuyScoreDetail'
import { scoreText } from './display'
import {
  GROUP_BUY_PREVIEW_ALGORITHMS, GROUP_BUY_PREVIEW_NOTICE, GROUP_BUY_PREVIEW_ROWS,
  GROUP_BUY_TARGET_LABELS, type GroupBuyScorePreviewRow,
} from './groupBuyScorePrototype'

interface PreviewFilters { algo: string; group: string; object: string; region: string; rankMin: number | null; rankMax: number | null }
const PREVIEW_PAGE_SIZES = [10, 20, 50, 100]
const previewFilters = (target: GroupBuyOrganicTarget): PreviewFilters => ({ algo: GROUP_BUY_PREVIEW_ALGORITHMS[target], group: '', object: '', region: '', rankMin: null, rankMax: null })

/** 只操作界面样本的筛选、分页与详情状态，不接入或转换后端业务数据。 */
function GroupBuyScoreBoard({ target, active }: { target: GroupBuyOrganicTarget; active: boolean }) {
  const { hasPermission } = useAuth()
  const isProduct = target === 'product'
  const objectLabel = isProduct ? '商品／套餐' : '門店'
  const qualityLabel = isProduct ? '商品維度分' : '店鋪維度分'
  const [draft, setDraft] = useState(() => previewFilters(target))
  const [filters, setFilters] = useState(() => previewFilters(target))
  const [selectedKeys, setSelectedKeys] = useState<Key[]>([])
  const [page, setPage] = useState(1)
  const [size, setSize] = useState(20)
  const [view, setView] = useState<'list' | 'rules' | 'detail'>('list')
  const [detail, setDetail] = useState<GroupBuyScorePreviewRow | null>(null)
  useEffect(() => { if (!active) setSelectedKeys([]) }, [active])
  const samples = GROUP_BUY_PREVIEW_ROWS[target]
  const rows = samples.filter(row => filters.algo === GROUP_BUY_PREVIEW_ALGORITHMS[target]
    && (!filters.group || row.group === filters.group) && (!filters.object || row.id === filters.object)
    && (!filters.region || row.region === filters.region)
    && (filters.rankMin == null || (row.rank != null && row.rank >= filters.rankMin))
    && (filters.rankMax == null || (row.rank != null && row.rank <= filters.rankMax)))
  const columnMeta = useMemo(() => [
    { key: 'rank', title: '示例排名' }, { key: 'algo', title: '算法ID／名稱' },
    { key: 'group', title: '所屬集團' }, { key: 'object', title: `${objectLabel}ID／名稱` },
    ...(isProduct ? [{ key: 'stores', title: '適用核銷門店' }] : []),
    { key: 'brand', title: '所屬品牌' }, { key: 'region', title: '運營商圈' },
    { key: 'commercial', title: '商業維度分' }, { key: 'quality', title: qualityLabel },
    { key: 'platform', title: '平台維度分' }, { key: 'total', title: '綜合得分' },
    { key: 'status', title: '資料狀態' }, { key: 'wf', title: '綁定瀑布流' }, { key: 'action', title: '操作' },
  ], [isProduct, objectLabel, qualityLabel])
  const { configComponent, applyConfig } = useColumnConfig(`merchant-score-insight-group-buy-${target}`, columnMeta, [
    { key: 'rank', visible: true, locked: 'head' }, { key: 'action', visible: true, locked: 'tail' },
  ])
  const handleSearch = () => {
    if (!draft.algo) { message.warning('請先選擇自然流量算法示例'); return }
    if (draft.rankMin != null && draft.rankMax != null && draft.rankMin > draft.rankMax) { message.warning('排名下限不能大於上限'); return }
    setFilters({ ...draft }); setPage(1); setSelectedKeys([])
  }
  const handleReset = () => { setDraft(previewFilters(target)); setFilters(previewFilters(target)); setPage(1); setSelectedKeys([]) }
  const handleDetail = (row: GroupBuyScorePreviewRow) => { setDetail(row); setView('detail') }
  const columns: TableColumnsType<GroupBuyScorePreviewRow> = [
    { key: 'rank', title: <span className="organic__th">示例排名<HelpPopover title="團購排名口徑" ariaLabel="團購排名口徑說明" content={[
      { tone: 'info', label: '獨立榜單', body: '門店與商品各自排名，不混排、不合成一個商家分；正式名次需由同一算法版本與快照生成。' },
      { tone: 'warn', label: '固定界面示例', body: '目前保留樣本固定名次，篩選只演示界面交互，不執行真實計分。資料不足樣本不補0、不給排名。' },
    ]} /></span>, width: 110, render: (_, row) => row.rank == null ? '—' : <span className="organic__rank-pill">{row.rank}</span> },
    { key: 'algo', title: '算法ID／名稱', width: 220, render: () => <div className="organic__id-name"><b>{GROUP_BUY_PREVIEW_ALGORITHMS[target]}</b><span>團購{GROUP_BUY_TARGET_LABELS[target]}（示例）</span></div> },
    { key: 'group', title: '所屬集團', dataIndex: 'group', width: 150 },
    { key: 'object', title: `${objectLabel}ID／名稱`, width: 230, render: (_, row) => <div className="organic__id-name"><b>{row.id}</b><span>{row.name}</span></div> },
    ...(isProduct ? [{ key: 'stores', title: '適用核銷門店', width: 190, render: (_: unknown, row: GroupBuyScorePreviewRow) => row.stores.length ? row.stores.join('、') : '未提供（示例）' }] : []),
    { key: 'brand', title: '所屬品牌', width: 130, render: () => <span className="organic__muted">示例品牌，待接入</span> },
    { key: 'region', title: '運營商圈', dataIndex: 'region', width: 110 },
    { key: 'commercial', title: '商業維度分', dataIndex: 'commercial', align: 'right', width: 130, render: scoreText },
    { key: 'quality', title: qualityLabel, dataIndex: 'quality', align: 'right', width: 130, render: scoreText },
    { key: 'platform', title: '平台維度分', dataIndex: 'platform', align: 'right', width: 130, render: scoreText },
    { key: 'total', title: '綜合得分', align: 'right', width: 130, render: (_, row) => <b className="organic__total-score">{scoreText(row.total)}</b> },
    { key: 'status', title: '資料狀態', width: 150, render: (_, row) => <Tag color={row.total == null ? 'default' : 'orange'}>{row.total == null ? '資料不足示例' : '固定示例分'}</Tag> },
    { key: 'wf', title: '綁定瀑布流', width: 140, render: () => <span className="organic__muted">未接入，不按「無」展示</span> },
    { key: 'action', title: '操作', width: 90, render: (_, row) => <Button type="link" size="small" onClick={() => handleDetail(row)}>詳情</Button> },
  ]
  if (view !== 'list') return <GroupBuyScoreDetail target={target} row={view === 'detail' ? detail : null} onBack={() => setView('list')} />
  return <div className="content-area organic">
    <Alert className="organic__notice" type="info" showIcon message={GROUP_BUY_PREVIEW_NOTICE} />
    <div className="organic__context"><span>團購到店 · {GROUP_BUY_TARGET_LABELS[target]}</span><span>規則：三維直接相加</span><span>算法版本／統計窗口／快照時間：待接入</span></div>
    <div className="search-section organic__search"><div className="organic__filter-grid">
      <label><span className="organic__label--required">自然流量算法</span><Select aria-label={`團購${objectLabel}自然流量算法`} allowClear value={draft.algo || undefined} placeholder="請選擇算法示例"
        options={[{ value: GROUP_BUY_PREVIEW_ALGORITHMS[target], label: `團購${GROUP_BUY_TARGET_LABELS[target]}（界面示例，非算法庫記錄）` }]} onChange={value => setDraft({ ...draft, algo: value ?? '' })} /></label>
      <label>瀑布流<Select disabled placeholder="綁定入口待接入" aria-label="團購瀑布流" /></label>
      <label>排名範圍<div className="organic__rank-range"><InputNumber aria-label="團購排名下限" min={1} precision={0} placeholder="最低名次" value={draft.rankMin} onChange={value => setDraft({ ...draft, rankMin: value })} /><span>–</span><InputNumber aria-label="團購排名上限" min={1} precision={0} placeholder="最高名次" value={draft.rankMax} onChange={value => setDraft({ ...draft, rankMax: value })} /></div></label>
      <label>所屬集團<Select aria-label="團購所屬集團" allowClear value={draft.group || undefined} placeholder="全部示例" options={[{ value: '示例集團', label: '示例集團' }]} onChange={value => setDraft({ ...draft, group: value ?? '' })} /></label>
      <label>{objectLabel}ID／名稱<Select aria-label={`團購${objectLabel}ID／名稱`} showSearch optionFilterProp="label" allowClear value={draft.object || undefined} placeholder="全部示例"
        options={samples.map(row => ({ value: row.id, label: `${row.id}／${row.name}` }))} onChange={value => setDraft({ ...draft, object: value ?? '' })} /></label>
      <label>運營商圈<Select aria-label="團購運營商圈" allowClear placeholder="全部示例" value={draft.region || undefined} options={[{ value: '澳門', label: '澳門' }, { value: '氹仔', label: '氹仔' }]} onChange={value => setDraft({ ...draft, region: value ?? '' })} /></label>
      <label>榜單參考位置<Select aria-label="團購榜單參考位置" disabled placeholder="待接入，不將缺失坐標當作0公里" /></label>
      <div className="search-actions"><Button type="primary" icon={<SearchOutlined />} onClick={handleSearch}>查詢</Button><Button icon={<ReloadOutlined />} onClick={handleReset}>重置</Button></div>
    </div></div>
    <div className="organic__gb-summary" key={JSON.stringify(filters)}>
      <div><span>示例對象數</span><b>{rows.length}</b><small>僅統計當前篩選示例</small></div>
      <div><span>有示例分數</span><b>{rows.filter(row => row.total != null).length}</b><small>不代表真實已計分數</small></div>
      <div><span>資料不足示例</span><b>{rows.filter(row => row.total == null).length}</b><small>缺失不補0、不排名</small></div>
    </div>
    <div className="action-section"><div className="action-section-left">
      <Button icon={<ReloadOutlined />} onClick={() => { setSelectedKeys([]); message.info('目前為固定界面示例；真實榜單刷新將在第二階段接入') }}>刷新示例</Button>
      {hasPermission('merchant-score-insight:export') && <Button className="btn-export" icon={<ExportOutlined />} disabled title="界面示例不導出">導出（待接入）</Button>}
      <Button onClick={() => { setDetail(null); setView('rules') }}>規則說明</Button>
      {selectedKeys.length > 0 && <><span className="organic__muted">已選 {selectedKeys.length} 個示例；不作正式導出</span><Button type="link" size="small" onClick={() => setSelectedKeys([])}>清空選擇</Button></>}
    </div><div className="action-section-right">{configComponent}</div></div>
    <Table<GroupBuyScorePreviewRow> rowKey="id" size="small" columns={applyConfig(columns)} dataSource={rows} scroll={{ x: 'max-content' }}
      rowSelection={{ selectedRowKeys: selectedKeys, preserveSelectedRowKeys: true, onChange: setSelectedKeys, columnWidth: 44 }}
      pagination={{ current: page, pageSize: size, showSizeChanger: true, showQuickJumper: true, pageSizeOptions: PREVIEW_PAGE_SIZES, showTotal: count => `共 ${count} 個界面示例`,
        onChange: (next, nextSize) => { setPage(nextSize !== size ? 1 : next); setSize(nextSize) } }}
      locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="沒有符合條件的界面示例，請調整查詢條件" /> }} />
    <p className="organic__muted organic__gb-footnote">門店與商品分別保存篩選、分頁及字段配置。真實榜單將依據同一品牌、算法版本、參考位置和計分快照生成，不跨業務線比較總分。</p>
  </div>
}

export default function GroupBuyScoreInsight({ active }: { active: boolean }) {
  const [params, setParams] = useSearchParams()
  const target: GroupBuyOrganicTarget = params.get('target') === 'product' ? 'product' : 'store'
  const handleTargetChange = (next: string) => {
    const query = new URLSearchParams(params)
    query.set('business', 'groupBuy')
    query.set('target', next === 'product' ? 'product' : 'store')
    setParams(query)
  }
  return <Tabs className="organic__gb-target-tabs" activeKey={target} onChange={handleTargetChange} items={[
    { key: 'store', label: '門店計分', children: <GroupBuyScoreBoard target="store" active={active && target === 'store'} /> },
    { key: 'product', label: '商品計分', children: <GroupBuyScoreBoard target="product" active={active && target === 'product'} /> },
  ]} />
}
