/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { useCallback, useMemo, useState } from 'react'
import { Button, Form, Popover, Select, Space, Table, Tabs, Tag } from 'antd'
import type { TableColumnsType } from 'antd'
import { ExportOutlined, ReloadOutlined, SearchOutlined } from '@ant-design/icons'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import HelpPopover from '@/components/HelpPopover'
import RemoteSearchSelect from '@/components/RemoteSearchSelect'
import type { OptionItem } from '@/api/types'
import { renderBrandColumn, renderGroupInfoColumn, renderStoreInfoColumn } from './components/shared'
import { useColumnConfig } from '@/hooks/useColumnConfig'
import { exportToCSV, type ExportColumn } from '@/utils/exportCSV'
import {
  ALGO_TYPE_LABEL_KEY,
  BRAND_LABEL,
  DEMO_ALGORITHMS,
  DEMO_GROUPS,
  DEMO_ROWS,
  DEMO_STORES,
  STATUS_META,
  STORE_LEVELS,
  buildActiveRefs,
  grantStatus,
  remainingQuota,
  rowCtr,
  usedPercent,
  type BenefitUnit,
  type ExclusiveAlgoType,
  type ExclusiveRow,
  type GrantStatus,
} from './exclusiveGiftDemo'

interface Filters {
  groupCode?: string
  storeCode?: string
  algoCode?: string
  brand?: string
  level?: string
  status: 'all' | GrantStatus
}

const DEFAULT_FILTERS: Filters = {
  groupCode: undefined,
  storeCode: undefined,
  algoCode: undefined,
  brand: undefined,
  level: undefined,
  status: 'all',
}

const BRAND_OPTION_VALUES = Object.keys(BRAND_LABEL)
const STATUS_OPTIONS: { value: 'all' | GrantStatus; labelKey: string }[] = [
  { value: 'all', labelKey: 'giftExclusive:search.all' },
  { value: 'promoting', labelKey: STATUS_META.promoting.labelKey },
  { value: 'completed', labelKey: STATUS_META.completed.labelKey },
  { value: 'disabled', labelKey: STATUS_META.disabled.labelKey },
]

/** 导出固定列：不跟随列显隐配置，末列标注数据性质；联盟商家的订单口径只在详情页看，列表与导出不带 */
function buildExportColumns(t: TFunction, unit: BenefitUnit): ExportColumn[] {
  const quotaColumns: ExportColumn[] = [
    { title: t('giftExclusive:col.quotaTotal'), dataIndex: 'quotaTotal' },
    { title: t('giftExclusive:col.quotaUsed'), dataIndex: 'quotaUsed' },
    { title: t('giftExclusive:col.remaining'), dataIndex: 'key', render: (_: unknown, record: ExclusiveRow) => String(remainingQuota(record)) },
  ]
  return [
    { title: t('giftExclusive:col.group'), dataIndex: 'groupCode', render: (_: unknown, record: ExclusiveRow) => `${record.groupCode} - ${record.groupName}` },
    { title: t('giftExclusive:col.store'), dataIndex: 'storeCode', render: (_: unknown, record: ExclusiveRow) => `${record.storeCode} - ${record.storeName}` },
    { title: t('giftExclusive:col.algo'), dataIndex: 'algoCode', render: (_: unknown, record: ExclusiveRow) => `${record.algoCode} - ${record.algoName}` },
    { title: t('giftExclusive:col.brand'), dataIndex: 'brand', render: (value: string) => BRAND_LABEL[value] ?? value },
    { title: t('giftExclusive:col.level'), dataIndex: 'level' },
    ...(unit === 'order' ? [] : quotaColumns),
    { title: t('giftExclusive:col.progress'), dataIndex: 'key', render: (_: unknown, record: ExclusiveRow) => `${usedPercent(record)}%` },
    { title: t('giftExclusive:col.impressions'), dataIndex: 'impressions' },
    { title: t('giftExclusive:col.clicks'), dataIndex: 'clicks' },
    { title: t('giftExclusive:col.ctr'), dataIndex: 'key', render: (_: unknown, record: ExclusiveRow) => rowCtr(record) },
    { title: t('giftExclusive:col.status'), dataIndex: 'key', render: (_: unknown, record: ExclusiveRow) => t(STATUS_META[grantStatus(record)].labelKey) },
    { title: t('giftExclusive:col.activeRef'), dataIndex: 'activeRefCount' },
    { title: t('giftExclusive:export.dataNature'), dataIndex: 'key', render: () => t('giftExclusive:export.dataNature') },
  ]
}

/** ID 在上、名称在下：与赠送管理等列表页的集团/门店列同口径（全系统统一） */
function IdNameCell({ id, name }: { id: string; name: string }) {
  return (
    <Space direction="vertical" size={0}>
      <span style={{ fontSize: 12, color: 'var(--text-3)' }}>{id}</span>
      <span>{name}</span>
    </Space>
  )
}

/** 当前有效引用：点击数字弹出瀑布流 ID / 名称；0 条不可点（已无有效引用） */
function ActiveRefCell({ row }: { row: ExclusiveRow }) {
  const { t } = useTranslation('giftExclusive')
  const refs = buildActiveRefs(row)
  if (refs.length === 0) {
    return <span style={{ color: 'var(--text-3)' }}>0 {t('giftExclusive:unit.refs')}</span>
  }
  return (
    <Popover
      trigger="click"
      placement="left"
      title={t('giftExclusive:activeRefs.popoverTitle')}
      content={(
        <div style={{ display: 'grid', gap: 8, minWidth: 320 }}>
          {refs.map(ref => (
            <div key={ref.waterfallId}>
              <div style={{ fontSize: 13, color: 'var(--text-1)' }}>{ref.strategyName}</div>
              <div style={{ fontSize: 12, color: 'var(--text-3)' }}>
                ID {ref.waterfallId} · {ref.strategyCode}
              </div>
            </div>
          ))}
        </div>
      )}
    >
      <Button type="link" size="small">{refs.length} {t('giftExclusive:unit.refs')}</Button>
    </Popover>
  )
}

/** 达标进度：进度条 + 百分比，颜色跟随状态（推广中/已完成/已停用） */
function ProgressCell({ row }: { row: ExclusiveRow }) {
  const percent = usedPercent(row)
  return (
    <div>
      <div style={{ height: 6, borderRadius: 3, background: 'var(--surface-3)', border: '1px solid var(--border-2)' }}>
        <div style={{
          width: `${percent}%`,
          height: '100%',
          borderRadius: 3,
          background: STATUS_META[grantStatus(row)].barColor,
        }} />
      </div>
      <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 2 }}>{percent}%</div>
    </div>
  )
}

/** 额度三列只在品牌商家(KA) 展示；联盟商家的订单口径按要求只在详情页查看，列表只给曝光指标 */
function buildColumns(t: TFunction, unit: BenefitUnit, onDetail: (row: ExclusiveRow) => void): TableColumnsType<ExclusiveRow> {
  const isOrder = unit === 'order'
  const exposureColumn: TableColumnsType<ExclusiveRow>[number] = {
    title: t('giftExclusive:col.impressions'),
    key: 'impressions',
    width: 110,
    align: 'right',
    render: (_, record) => record.impressions.toLocaleString(),
  }
  const quotaColumns: TableColumnsType<ExclusiveRow> = [
    { title: t('giftExclusive:col.quotaTotal'), key: 'quotaTotal', width: 120, align: 'right', render: (_, record) => record.quotaTotal.toLocaleString() },
    { title: t('giftExclusive:col.quotaUsed'), key: 'quotaUsed', width: 120, align: 'right', render: (_, record) => record.quotaUsed.toLocaleString() },
    { title: t('giftExclusive:col.remaining'), key: 'remaining', width: 130, align: 'right', render: (_, record) => remainingQuota(record).toLocaleString() },
  ]
  return [
    { title: t('giftExclusive:col.group'), key: 'group', width: 180, render: (_, record) => renderGroupInfoColumn(record.groupCode, record.groupId, record.groupName) },
    { title: t('giftExclusive:col.store'), key: 'store', width: 180, render: (_, record) => renderStoreInfoColumn(record.storeCode, record.storeId, record.storeName) },
    { title: t('giftExclusive:col.algo'), key: 'algo', width: 220, render: (_, record) => <IdNameCell id={record.algoCode} name={record.algoName} /> },
    { title: t('giftExclusive:col.brand'), key: 'brand', width: 110, render: (_, record) => renderBrandColumn(record.brand) },
    { title: t('giftExclusive:col.level'), key: 'level', width: 90 },
    ...(isOrder ? [] : quotaColumns),
    { title: t('giftExclusive:col.progress'), key: 'progress', width: 170, render: (_, record) => <ProgressCell row={record} /> },
    ...(isOrder ? [exposureColumn] : []),
    { title: t('giftExclusive:col.clicks'), key: 'clicks', width: 100, align: 'right', render: (_, record) => record.clicks.toLocaleString() },
    { title: t('giftExclusive:col.ctr'), key: 'ctr', width: 90, align: 'right', render: (_, record) => rowCtr(record) },
    {
      title: t('giftExclusive:col.status'),
      key: 'status',
      width: 110,
      render: (_, record) => (
        <Tag color={STATUS_META[grantStatus(record)].tagColor}>{t(STATUS_META[grantStatus(record)].labelKey)}</Tag>
      ),
    },
    {
      title: (
        <span>
          {t('giftExclusive:col.activeRef')}
          <HelpPopover
            title={t('giftExclusive:help.refTitle')}
            ariaLabel={t('giftExclusive:help.refTitle')}
            content={[
              { label: t('giftExclusive:help.refDefineLabel'), body: t('giftExclusive:help.refDefineBody'), tone: 'info' },
              { label: t('giftExclusive:help.refExcludeLabel'), body: t('giftExclusive:help.refExcludeBody'), tone: 'warn' },
              { label: t('giftExclusive:help.refBoundaryLabel'), body: t('giftExclusive:help.refBoundaryBody'), tone: 'neutral' },
            ]}
          />
        </span>
      ),
      key: 'activeRefCount',
      width: 150,
      align: 'right',
      render: (_, record) => <ActiveRefCell row={record} />,
    },
    {
      title: t('giftExclusive:col.action'),
      key: 'action',
      width: 90,
      fixed: 'right',
      render: (_, record) => (
        <Button type="link" size="small" onClick={() => onDetail(record)}>{t('giftExclusive:col.detail')}</Button>
      ),
    },
  ]
}

/**
 * 专属赠送列表：一行 = 门店 × 算法。
 * 品牌商家(KA) 与联盟商家的额度单位不同（曝光 / 订单），用 Tab 分口径展示，
 * 避免同一列表里出现大量「—」；Tab 属于筛选的一部分，紧贴搜索区。
 */
export default function ExclusiveGift() {
  const { t } = useTranslation('giftExclusive')
  const navigate = useNavigate()
  /*
   * 本页暂不分「外賣到家 / 團購到店」：专属赠送的两种算法（品牌商家 KA=11、聯盟商家=4）
   * 目前只存在于算法库的外卖 Tab（见 Recommend/Algorithm 的 TAB_ALGORITHM_MAP 与
   * _shared/ad-promotion/adPromotionConstants 的 GROUP_BUY_CARD_TYPES），团购侧还没有对应算法，
   * 先开团购 Tab 只会留一个恒为空的入口。团购开放这两类算法时，直接沿用
   * components/shared 的 GiftBusinessTabs 接入（URL 参数口径已定为 ?biz=delivery|groupBuy）。
   */
  const [algoType, setAlgoType] = useState<ExclusiveAlgoType>('ka')
  const [draft, setDraft] = useState<Filters>(DEFAULT_FILTERS)
  const [applied, setApplied] = useState<Filters>(DEFAULT_FILTERS)
  const [page, setPage] = useState(1)
  const [size, setSize] = useState(10)

  /** 集团/门店/算法统一用下拉搜索框（全系统一致）；演示数据按关键字过滤，真实接入换远程搜索接口 */
  const fetchGroupOptions = useCallback(async (keyword: string): Promise<OptionItem[]> => {
    const kw = keyword.trim().toLowerCase()
    return DEMO_GROUPS
      .filter(group => !kw || group.code.toLowerCase().includes(kw) || group.name.toLowerCase().includes(kw))
      .map(group => ({ value: group.code, label: `${group.code} - ${group.name}` }))
  }, [])

  const fetchStoreOptions = useCallback(async (keyword: string): Promise<OptionItem[]> => {
    const kw = keyword.trim().toLowerCase()
    return DEMO_STORES
      .filter(store => (!draft.groupCode || store.groupCode === draft.groupCode)
        && (!kw || store.storeCode.toLowerCase().includes(kw) || store.storeName.toLowerCase().includes(kw)))
      .map(store => ({ value: store.storeCode, label: `${store.storeCode} - ${store.storeName}` }))
  }, [draft.groupCode])

  const fetchAlgorithmOptions = useCallback(async (keyword: string): Promise<OptionItem[]> => {
    const kw = keyword.trim().toLowerCase()
    return DEMO_ALGORITHMS
      .filter(algo => algo.algoType === algoType
        && (!kw || algo.algoCode.toLowerCase().includes(kw) || algo.algoName.toLowerCase().includes(kw)))
      .map(algo => ({ value: algo.algoCode, label: `${algo.algoCode} - ${algo.algoName}` }))
  }, [algoType])

  const filtered = useMemo(() => DEMO_ROWS.filter(row => {
    if (row.algoType !== algoType) return false
    if (applied.groupCode && row.groupCode !== applied.groupCode) return false
    if (applied.storeCode && row.storeCode !== applied.storeCode) return false
    if (applied.algoCode && row.algoCode !== applied.algoCode) return false
    if (applied.brand && row.brand !== applied.brand) return false
    if (applied.level && row.level !== applied.level) return false
    if (applied.status !== 'all' && grantStatus(row) !== applied.status) return false
    return true
  }), [algoType, applied])

  const columns = useMemo(() => buildColumns(
    t,
    algoType === 'ka' ? 'exposure' : 'order',
    row => navigate(`/gift-exclusive-detail?key=${encodeURIComponent(row.key)}`),
  ), [t, algoType, navigate])
  // 列配置面板只吃字符串标题：带问号说明的表头在这里回退为纯文本
  const columnMeta = columns.map(col => ({
    key: col.key as string,
    title: typeof col.title === 'string' ? col.title : t('giftExclusive:col.activeRef'),
  }))
  const { configComponent, applyConfig } = useColumnConfig('gift-exclusive-list', columnMeta, [
    { key: 'group', visible: true, locked: 'head' },
    { key: 'action', visible: true, locked: 'tail' },
  ])

  const handleSearch = () => {
    setApplied(draft)
    setPage(1)
  }

  const handleReset = () => {
    setDraft(DEFAULT_FILTERS)
    setApplied(DEFAULT_FILTERS)
    setPage(1)
  }

  const handleExport = () => {
    exportToCSV(
      `${t('giftExclusive:export.name')}_${t(ALGO_TYPE_LABEL_KEY[algoType])}`,
      buildExportColumns(t, algoType === 'ka' ? 'exposure' : 'order'),
      filtered,
    )
  }

  return (
    <div className="content-area">
      <Tabs
        activeKey={algoType}
        onChange={key => {
          setAlgoType(key as ExclusiveAlgoType)
          setDraft(prev => ({ ...prev, algoCode: undefined }))
          setApplied(prev => ({ ...prev, algoCode: undefined }))
          setPage(1)
        }}
        tabBarExtraContent={(
          <Space size={8}>
            <Tag>{t('demoTag')}</Tag>
            <HelpPopover
              title={t('giftExclusive:help.listTitle')}
              ariaLabel={t('giftExclusive:help.listTitle')}
              content={[
                { label: t('giftExclusive:help.rowLabel'), body: t('giftExclusive:help.rowBody'), tone: 'info' },
                { label: t('giftExclusive:help.quotaLabel'), body: t('giftExclusive:help.quotaBody'), tone: 'warn' },
                { label: t('giftExclusive:help.statusLabel'), body: t('giftExclusive:help.statusBody'), tone: 'neutral' },
                { label: t('giftExclusive:help.allianceLabel'), body: t('giftExclusive:help.allianceBody'), tone: 'neutral' },
                { label: t('giftExclusive:help.refLabel'), body: t('giftExclusive:help.refBody'), tone: 'neutral' },
                { label: t('giftExclusive:help.tabsLabel'), body: t('giftExclusive:help.tabsBody'), tone: 'neutral' },
                { label: t('giftExclusive:help.dataLabel'), body: t('giftExclusive:help.dataBody'), tone: 'danger' },
              ]}
            />
          </Space>
        )}
        items={[
          { key: 'ka', label: t(ALGO_TYPE_LABEL_KEY.ka) },
          { key: 'alliance', label: t(ALGO_TYPE_LABEL_KEY.alliance) },
        ]}
      />

      <div className="search-section">
        <Form layout="inline" style={{ width: '100%' }}>
          <Form.Item label={t('giftExclusive:search.group')}>
            <RemoteSearchSelect
              placeholder={t('giftExclusive:search.groupPh')}
              value={draft.groupCode}
              onChange={value => setDraft(prev => ({ ...prev, groupCode: value, storeCode: undefined }))}
              fetchOptions={fetchGroupOptions}
              style={{ width: '100%' }}
            />
          </Form.Item>
          <Form.Item label={t('giftExclusive:search.store')}>
            <RemoteSearchSelect
              placeholder={t('giftExclusive:search.storePh')}
              value={draft.storeCode}
              onChange={value => setDraft(prev => ({ ...prev, storeCode: value }))}
              fetchOptions={fetchStoreOptions}
              style={{ width: '100%' }}
            />
          </Form.Item>
          <Form.Item label={t('giftExclusive:search.algo')}>
            <RemoteSearchSelect
              placeholder={t('giftExclusive:search.algoPh')}
              value={draft.algoCode}
              onChange={value => setDraft(prev => ({ ...prev, algoCode: value }))}
              fetchOptions={fetchAlgorithmOptions}
              style={{ width: '100%' }}
            />
          </Form.Item>
          <Form.Item label={t('giftExclusive:search.brand')}>
            <Select
              allowClear
              placeholder={t('giftExclusive:search.all')}
              value={draft.brand}
              onChange={value => setDraft(prev => ({ ...prev, brand: value }))}
              options={BRAND_OPTION_VALUES.map(value => ({ value, label: BRAND_LABEL[value] }))}
            />
          </Form.Item>
          <Form.Item label={t('giftExclusive:search.level')}>
            <Select
              allowClear
              placeholder={t('giftExclusive:search.all')}
              value={draft.level}
              onChange={value => setDraft(prev => ({ ...prev, level: value }))}
              options={STORE_LEVELS.map(level => ({ value: level, label: level }))}
            />
          </Form.Item>
          <Form.Item label={t('giftExclusive:search.status')}>
            <Select
              value={draft.status}
              onChange={value => setDraft(prev => ({ ...prev, status: value }))}
              options={STATUS_OPTIONS.map(option => ({ value: option.value, label: t(option.labelKey) }))}
            />
          </Form.Item>
          <Form.Item className="search-actions">
            <Space>
              <Button type="primary" icon={<SearchOutlined />} onClick={handleSearch}>
                {t('common:search')}
              </Button>
              <Button icon={<ReloadOutlined />} onClick={handleReset}>
                {t('common:reset')}
              </Button>
            </Space>
          </Form.Item>
        </Form>
      </div>

      <div className="action-section">
        <div className="action-section-left">
          <Button className="btn-export" icon={<ExportOutlined />} onClick={handleExport}>
            {t('common:export')}
          </Button>
        </div>
        <div className="action-section-right">{configComponent}</div>
      </div>

      <Table
        columns={applyConfig(columns)}
        dataSource={filtered.slice((page - 1) * size, page * size)}
        rowKey="key"
        locale={{ emptyText: t('giftExclusive:empty.noRows') }}
        pagination={{
          current: page,
          pageSize: size,
          total: filtered.length,
          showSizeChanger: true,
          showQuickJumper: true,
          pageSizeOptions: ['10', '20', '50', '100'],
          showTotal: total => t('common:total', { count: total }),
          onChange: (nextPage, nextSize) => {
            if (nextSize !== size) {
              setPage(1)
              setSize(nextSize)
            } else {
              setPage(nextPage)
            }
          },
        }}
        scroll={{ x: 'max-content' }}
      />
    </div>
  )
}
