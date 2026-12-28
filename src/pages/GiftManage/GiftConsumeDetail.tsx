import { useState, useCallback, useEffect } from 'react'
import { Button, Space, Input, Select, Table, Form, message, DatePicker, Tooltip } from 'antd'
import type { TableColumnsType } from 'antd'
import { useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import {
  SearchOutlined,
  ReloadOutlined,
  ExportOutlined,
} from '@ant-design/icons'
import { useColumnConfig } from '@/hooks/useColumnConfig'
import RemoteSearchSelect from '@/components/RemoteSearchSelect'
import type { OptionItem } from '@/api/types'
import { fetchAdAlgorithms } from '@/api/adPromotion'
import { useAuth } from '@/contexts/AuthContext'
import type { GiftConsumeItem } from '@/api/gift'
import { fetchGiftConsume } from '@/api/gift'
import dayjs from 'dayjs'
import {
  createAdTypeMap,
  createTradeTypeOptions, createTradeTypeMap,
  brandOptions,
  useGroupStoreSearch,
  createHandleTableChange, createHandleExport,
  renderGroupInfoColumn, renderStoreInfoColumn, renderBrandColumn,
  renderAdTypeColumn, renderTradeTypeColumn, renderRemainingDaysColumn,
  GiftBusinessTabs, createAdTypeOptionsByBusiness,
  GIFT_BUSINESS_VALUE, parseGiftBusinessTab,
} from './components/shared'
import GiftSearchFields from './components/GiftSearchFields'

const { RangePicker } = DatePicker

export default function GiftConsumeDetail() {
  // 菜单权限：gift-consume-detail
  const { hasPermission } = useAuth()
  const { t } = useTranslation('giftConsumeDetail')
  const [form] = Form.useForm()

  /** 业务分类（外賣到家 / 團購到店）：与推廣贈送同一份 URL 口径，流水只能在本业务内看 */
  const [searchParams, setSearchParams] = useSearchParams()
  const bizTab = parseGiftBusinessTab(searchParams.get('biz'))
  const businessType = GIFT_BUSINESS_VALUE[bizTab]

  /** 廣告類型：候选随业务收窄 */
  const adTypeOptions = createAdTypeOptionsByBusiness(t, bizTab)
  const adTypeMap = createAdTypeMap(t)

  /** 交易類型 */
  const tradeTypeOptions = createTradeTypeOptions(t)
  const tradeTypeMap = createTradeTypeMap(t)
  const [loading, setLoading] = useState(false)
  const [dataSource, setDataSource] = useState<GiftConsumeItem[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [size, setSize] = useState(10)

  // 勾选
  const [selectedRowKeys, setSelectedRowKeys] = useState<React.Key[]>([])
  const [_selectedRows, setSelectedRows] = useState<GiftConsumeItem[]>([])

  // 搜索条件（已生效）
  const [filters, setFilters] = useState<{
    groupId?: number; storeId?: number; brand?: string; adType?: string
    tradeType?: string; giftId?: string; orderNo?: string
    algorithmId?: string; startDate?: string; endDate?: string
  }>({})

  // 搜索条件（表单暂存）
  const [searchBrand, setSearchBrand] = useState('')
  const [searchAdType, setSearchAdType] = useState('')
  const [searchTradeType, setSearchTradeType] = useState('')
  const [searchGiftId, setSearchGiftId] = useState('')
  const [searchOrderNo, setSearchOrderNo] = useState('')
  const [searchAlgorithmId, setSearchAlgorithmId] = useState('')
  const [searchDateRange, setSearchDateRange] = useState<[string, string] | null>(null)

  // 集团/门店级联搜索
  const {
    searchGroupId, setSearchGroupId,
    searchStoreId, setSearchStoreId,
    groups, stores,
  } = useGroupStoreSearch()

  /** 算法下拉搜索：走后端 keyword 模糊搜索，选项展示「编码 - 名称」（全系统统一口径） */
  const fetchAlgorithmOptions = useCallback(async (keyword: string): Promise<OptionItem[]> => {
    const res = await fetchAdAlgorithms({ page: 1, size: 50, keyword: keyword.trim() || undefined })
    return (res.records ?? []).map(algo => ({ value: algo.algoCode, label: `${algo.algoCode} - ${algo.algoName}` }))
  }, [])

  /** 从贈送明細頁點擊「查看明細」進入時，自動帶入贈送ID */
  useEffect(() => {
    const giftId = searchParams.get('giftId')
    if (giftId) {
      setSearchGiftId(giftId)
      setFilters(prev => ({ ...prev, giftId }))
    }
  }, [searchParams])

  const loadData = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetchGiftConsume({
        page, size,
        ...filters,
        businessType,
      })
      // 流水按业务在 SQL 层切片（分页口径一致），前端不再二次过滤
      setDataSource(res.records || [])
      setTotal(res.total || 0)
    } catch {
      message.error(t('common:queryFailed'))
    } finally {
      setLoading(false)
    }
  }, [page, size, filters, businessType])

  useEffect(() => {
    loadData()
  }, [loadData])

  const handleSearch = () => {
    setFilters({
      groupId: searchGroupId,
      storeId: searchStoreId,
      brand: searchBrand || undefined,
      adType: searchAdType || undefined,
      tradeType: searchTradeType || undefined,
      giftId: searchGiftId || undefined,
      orderNo: searchOrderNo || undefined,
      algorithmId: searchAlgorithmId || undefined,
      startDate: searchDateRange?.[0],
      endDate: searchDateRange?.[1],
    })
    setPage(1)
  }

  const handleReset = () => {
    form.resetFields()
    setSearchGroupId(undefined)
    setSearchStoreId(undefined)
    setSearchBrand('')
    setSearchAdType('')
    setSearchTradeType('')
    setSearchGiftId('')
    setSearchOrderNo('')
    setSearchAlgorithmId('')
    setSearchDateRange(null)
    setFilters({})
    setPage(1)
  }

  const handleExport = createHandleExport(t)
  const handleTableChange = createHandleTableChange(setPage, setSize)

  /** 切换业务 Tab：不适用于新业务的广告类型筛选一并清除，分页回到第一页 */
  const handleBizChange = (next: typeof bizTab) => {
    const allowed = createAdTypeOptionsByBusiness(t, next).map(option => option.value)
    if (searchAdType && !allowed.includes(searchAdType)) {
      setSearchAdType('')
      form.setFieldsValue({ adType: undefined })
    }
    setFilters(prev => ({ ...prev, adType: undefined }))
    setPage(1)
    setSearchParams(next === 'delivery' ? {} : { biz: next })
  }

  const handleSelectChange = (keys: React.Key[], rows: GiftConsumeItem[]) => {
    setSelectedRowKeys(keys)
    setSelectedRows(rows)
  }

  const columns: TableColumnsType<GiftConsumeItem> = [
    {
      title: t('colGroupInfo'),
      key: 'groupInfo',
      width: 160,
      render: (_, record) => renderGroupInfoColumn(record.groupCode, record.groupId, record.groupName),
    },
    {
      title: t('colStoreInfo'),
      key: 'storeInfo',
      width: 160,
      render: (_, record) => renderStoreInfoColumn(record.storeCode, record.storeId, record.storeName),
    },
    {
      title: t('common:brand'),
      dataIndex: 'brand',
      key: 'brand',
      width: 100,
      render: (brand: string) => renderBrandColumn(brand),
    },
    {
      title: t('colAdType'),
      dataIndex: 'adType',
      key: 'adType',
      width: 110,
      render: (adType: string) => renderAdTypeColumn(adType, adTypeMap),
    },
    {
      title: t('colTradeType'),
      dataIndex: 'tradeType',
      key: 'tradeType',
      width: 120,
      render: (type: string) => renderTradeTypeColumn(type, tradeTypeMap),
    },
    {
      title: t('colBalanceChange'),
      dataIndex: 'balanceChange',
      key: 'balanceChange',
      width: 110,
      render: (val: number) => (
        <span style={{
          color: val > 0 ? '#52C41A' : '#FF4D4F',
          fontWeight: 600,
          fontSize: 14,
        }}>
          {val > 0 ? '+' : ''}{val} {t('dayUnit')}
        </span>
      ),
    },
    {
      title: t('colChangeDate'),
      dataIndex: 'changeDate',
      key: 'changeDate',
      width: 180,
      render: (date: string) => (date ? <span style={{ whiteSpace: 'nowrap' }}>{dayjs(date).format('YYYY-MM-DD HH:mm:ss')}</span> : '-'),
    },
    {
      title: t('colAlgorithmInfo'),
      key: 'algorithmInfo',
      width: 200,
      render: (_, record) => (
        <Space direction="vertical" size={0}>
          <span style={{ fontSize: 12, color: '#8C8C8C' }}>{record.algorithmId}</span>
          <span style={{ fontWeight: 500 }}>{record.algorithmName}</span>
        </Space>
      ),
    },
    {
      title: t('colGiftId'),
      dataIndex: 'giftId',
      key: 'giftId',
      width: 160,
      render: (id: string) => (
        <span style={{ color: '#722ED1', fontFamily: 'Menlo, Monaco, Consolas, monospace', fontSize: 12 }}>
          {id}
        </span>
      ),
    },
    {
      title: t('colOrderNo'),
      dataIndex: 'orderNo',
      key: 'orderNo',
      width: 150,
      render: (no: string) => (
        <span style={{ color: '#595959', fontFamily: 'Menlo, Monaco, Consolas, monospace', fontSize: 12 }}>
          {no}
        </span>
      ),
    },
    {
      title: t('colRemainingDays'),
      dataIndex: 'remainingDays',
      key: 'remainingDays',
      width: 100,
      render: (days: number) => renderRemainingDaysColumn(days, t),
    },
    {
      title: t('colRemark'),
      dataIndex: 'remark',
      key: 'remark',
      width: 220,
      render: (remark: string) =>
        remark ? (
          <Tooltip title={remark} placement="topLeft">
            <span
              style={{
                display: 'inline-block',
                maxWidth: 200,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
                verticalAlign: 'bottom',
                color: '#595959',
                fontSize: 13,
              }}
            >
              {remark}
            </span>
          </Tooltip>
        ) : (
          <span style={{ color: '#BFBFBF' }}>—</span>
        ),
    },
  ]

  /** 列字段配置 */
  const columnMeta = columns.map(col => ({ key: col.key as string, title: col.title as string }))
  const { configComponent, applyConfig } = useColumnConfig('gift-consume-detail', columnMeta, [])
  const configuredColumns = applyConfig(columns)

  return (
    <div className="content-area">
      {/* 業務分類：赠送天数与投流次数分业务入账，流水也必须分业务看 */}
      <GiftBusinessTabs tab={bizTab} onChange={handleBizChange} />

      {/* 搜索區域 */}
      <div className="search-section">
        <Form form={form} layout="inline" style={{ width: '100%' }}>
          <GiftSearchFields
            t={t}
            searchGroupId={searchGroupId} setSearchGroupId={setSearchGroupId}
            searchStoreId={searchStoreId} setSearchStoreId={setSearchStoreId}
            groups={groups} stores={stores}
            searchBrand={searchBrand} setSearchBrand={setSearchBrand}
            brandOptions={brandOptions}
            searchAdType={searchAdType} setSearchAdType={setSearchAdType}
            adTypeOptions={adTypeOptions}
          />
          <Form.Item name="tradeType" label={t('colTradeType')}>
            <Select
              placeholder={t('common:all')}
              allowClear
              options={tradeTypeOptions}
              value={searchTradeType || undefined}
              onChange={(v) => setSearchTradeType(v || '')}
              style={{ width: '100%' }}
            />
          </Form.Item>
          <Form.Item name="algorithmInfo" label={t('searchAlgorithmInfo')}>
            <RemoteSearchSelect
              placeholder={t('searchAlgorithmPlaceholder')}
              value={searchAlgorithmId || undefined}
              onChange={value => setSearchAlgorithmId(value || '')}
              fetchOptions={fetchAlgorithmOptions}
              style={{ width: '100%' }}
            />
          </Form.Item>
          <Form.Item name="giftId" label={t('searchGiftId')}>
            <Input
              placeholder={t('searchGiftIdPlaceholder')}
              allowClear
              value={searchGiftId}
              onChange={(e) => setSearchGiftId(e.target.value)}
              style={{ width: '100%' }}
            />
          </Form.Item>
          <Form.Item name="orderNo" label={t('colOrderNo')}>
            <Input
              placeholder={t('searchOrderNoPlaceholder')}
              allowClear
              value={searchOrderNo}
              onChange={(e) => setSearchOrderNo(e.target.value)}
              style={{ width: '100%' }}
            />
          </Form.Item>
          <Form.Item name="changeDate" label={t('searchChangeDate')}>
            <RangePicker
              style={{ width: '100%' }}
              value={searchDateRange ? [dayjs(searchDateRange[0]), dayjs(searchDateRange[1])] : null}
              onChange={(_, strings) => {
                if (strings && strings[0] && strings[1]) {
                  setSearchDateRange([strings[0], strings[1]])
                } else {
                  setSearchDateRange(null)
                }
              }}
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

      {/* 操作按鈕 */}
      <div className="action-section">
        <div className="action-section-left">
          {hasPermission('gift-consume-detail:export') && (
            <Button className="btn-export" icon={<ExportOutlined />} onClick={handleExport}>
              {t('common:export')}
            </Button>
          )}
        </div>
        <div className="action-section-right">
          {configComponent}
        </div>
      </div>

      {/* 表格 */}
      <Table
        columns={configuredColumns}
        dataSource={dataSource}
        rowKey="id"
        loading={loading}
        onChange={handleTableChange}
        rowSelection={{
          selectedRowKeys,
          onChange: handleSelectChange,
          columnWidth: 40,
          fixed: true,
        }}
        pagination={{
          current: page,
          pageSize: size,
          total,
          showSizeChanger: true,
          showQuickJumper: true,
          showTotal: (total) => t('common:total', { count: total }),
        }}
        scroll={{ x: 1550 }}
      />
    </div>
  )
}
