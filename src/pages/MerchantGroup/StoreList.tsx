import { useState, useCallback, useEffect } from 'react'
import { Button, DatePicker, Form, Select, Space, Table, Tag, message, Modal } from 'antd'
import dayjs from 'dayjs'
import type { TableColumnsType } from 'antd'
import { handleTableChangeFactory, renderTimestamp, renderValOrDash, SearchFormActions, ListActionSection, createPagination } from './components/shared'
import {
} from '@ant-design/icons'
import { useSearchParams, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import BrandTag from '@/components/BrandTag'
import RemoteSearchSelect from '@/components/RemoteSearchSelect'
import { useColumnConfig } from '@/hooks/useColumnConfig'
import { toDateRangeParams } from '@/utils/dateRange'
import type { DateRangeValue } from '@/utils/dateRange'
import type { StoreBdItem, StoreItem, StoreQueryParams } from '@/api/store'
import { fetchStores, fetchStoreOptions, fetchStoreUpdatedByOptions, deleteStore } from '@/api/store'
import { fetchMerchantGroupOptions } from '@/api/merchantGroup'
import { BIZ_CHANNEL_OPTIONS, formatBizChannel } from '@/constants/bizChannel'
import { formatStoreCategory } from '@/constants/storeCategory'
import { REGION_LABEL_KEY } from '@mftb/contracts/recommendConstants'
import { exportToCSV } from '@/utils/exportCSV'
import StoreEditModal from './StoreEditModal'
import StoreBindBdModal from './StoreBindBdModal'

const { RangePicker } = DatePicker

/** 品牌选项（内部使用，品牌名不翻译，由 BrandTag 组件处理） */
const BRAND_OPTIONS = [
  { label: '闪蜂', value: 'flashBee' },
  { label: 'mFood', value: 'mFood' },
]

/** 搜索表单值 */
interface StoreSearchValues {
  groupKeyword?: string
  keyword?: string
  brand?: string
  bizChannel?: string
  updatedBy?: string
  updatedRange?: DateRangeValue
  createdRange?: DateRangeValue
}

/** 列表查询条件（不含分页） */
type StoreFilters = Omit<StoreQueryParams, 'page' | 'size'>

export default function StoreList({ bizType }: { bizType?: 'delivery' | 'groupBuy' | 'superMarket' } = {}) {
  const { t } = useTranslation('store')
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()

  // /store-list 深链兼容：带 storeCode 时按该门店归属落到对应子菜单，否则默认外卖到家。
  const [resolved, setResolved] = useState<'delivery' | 'groupBuy' | 'superMarket' | null>(bizType ?? null)
  // 到家两条频道（美食外送 / 超市百货）共用一套列与筛选口径：它们本质是同一种门店，
  // 差别只在 biz_channel 取数与列配置键，把列定义再抄一份只会两边漂移。
  const homeView = resolved === 'delivery' || resolved === 'superMarket'
  useEffect(() => {
    if (bizType) {
      setResolved(bizType)
      return
    }
    const storeCode = searchParams.get('storeCode')
    if (!storeCode) {
      setResolved('delivery')
      return
    }
    let active = true
    fetchStores({ keyword: storeCode, page: 1, size: 1 })
      .then(res => {
        if (!active) return
        const record = (res.records ?? []).find(item => item.storeCode === storeCode)
        const channels = (record?.bizChannel ?? '').split(',').map(item => item.trim())
        const hasHome = channels.includes('1') || channels.includes('2')
        setResolved(channels.includes('3') && !hasHome ? 'groupBuy' : 'delivery')
      })
      .catch(() => { if (active) setResolved('delivery') })
    return () => { active = false }
  }, [bizType, searchParams])

  useEffect(() => {
    if (bizType || !resolved) return
    const storeCode = searchParams.get('storeCode')
    navigate(`/store-${resolved}${storeCode ? `?storeCode=${encodeURIComponent(storeCode)}` : ''}`, { replace: true })
  }, [bizType, resolved, searchParams, navigate])

  // 从集团管理跳转过来时带集团信息（groupId 用于新增时预选集团）
  const presetGroupId = searchParams.get('groupId') ? Number(searchParams.get('groupId')) : undefined
  const presetGroupCode = searchParams.get('groupCode') || ''
  const presetGroupName = searchParams.get('groupName') || ''

  const [loading, setLoading] = useState(false)
  const [dataSource, setDataSource] = useState<StoreItem[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [size, setSize] = useState(10)

  // 查询条件（点击查询后生效；从集团列表跳转时默认按该集团过滤）
  const [filters, setFilters] = useState<StoreFilters>(
    presetGroupCode ? { groupKeyword: presetGroupCode } : {},
  )
  const [searchForm] = Form.useForm<StoreSearchValues>()

  // 勾选
  const [selectedRowKeys, setSelectedRowKeys] = useState<React.Key[]>([])
  const [_selectedRows, setSelectedRows] = useState<StoreItem[]>([])

  // 从集团列表跳转带入的集团，用于搜索下拉框回显
  const presetGroupOptions = presetGroupCode
    ? [{
        value: presetGroupCode,
        label: presetGroupName ? `${presetGroupCode} - ${presetGroupName}` : presetGroupCode,
      }]
    : undefined

  // 编辑弹窗
  const [modalOpen, setModalOpen] = useState(false)
  const [editingRecord, setEditingRecord] = useState<StoreItem | null>(null)

  // 绑定BD弹窗
  const [bindBdOpen, setBindBdOpen] = useState(false)
  const [bindBdRecord, setBindBdRecord] = useState<StoreItem | null>(null)

  const loadData = useCallback(async () => {
    if (!resolved) return
    setLoading(true)
    try {
      // 主营业务类型是页面级固定条件：外卖到家页只看到家门店，团购到店页只看到店门店。
      const res = await fetchStores({ page, size, ...filters, bizType: resolved })
      setDataSource(res.records || [])
      setTotal(res.total || 0)
    } catch {
      message.error(t('common:queryFailed'))
    } finally {
      setLoading(false)
    }
  }, [page, size, filters, resolved, t])

  useEffect(() => {
    loadData()
  }, [loadData])

  const handleSearch = () => {
    const values = searchForm.getFieldsValue()
    const updated = toDateRangeParams(values.updatedRange)
    const created = toDateRangeParams(values.createdRange)
    setFilters({
      groupKeyword: values.groupKeyword || undefined,
      keyword: values.keyword || undefined,
      brand: values.brand || undefined,
      bizChannel: values.bizChannel || undefined,
      updatedBy: values.updatedBy || undefined,
      updatedFrom: updated.from,
      updatedTo: updated.to,
      createdFrom: created.from,
      createdTo: created.to,
    })
    setPage(1)
  }

  const handleReset = () => {
    searchForm.resetFields()
    setFilters({})
    setPage(1)
  }

  const handleAdd = () => {
    setEditingRecord(null)
    setModalOpen(true)
  }

  const handleEdit = (record: StoreItem) => {
    setEditingRecord(record)
    setModalOpen(true)
  }

  const handleBindBd = (record: StoreItem) => {
    setBindBdRecord(record)
    setBindBdOpen(true)
  }

  const handleBindBdSuccess = () => {
    setBindBdOpen(false)
    setBindBdRecord(null)
    loadData()
  }

  const handleDataConfig = (record: StoreItem) => {
    navigate(`/store-data-config?storeId=${record.id}&storeCode=${record.storeCode}&storeName=${encodeURIComponent(record.storeName)}`)
  }

  const handleDelete = (record: StoreItem) => {
    Modal.confirm({
      className: 'custom-confirm-modal',
      icon: <div className="confirm-icon-wrapper"><span className="confirm-icon-text">!</span></div>,
      title: t('common:confirmDelete'),
      content: t('confirmDeleteStore', { name: record.storeName }),
      okText: t('common:confirm'),
      cancelText: t('common:cancel'),
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          await deleteStore(record.id)
          message.success(t('storeDeleted'))
          setSelectedRowKeys([])
          setSelectedRows([])
          loadData()
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : t('common:deleteFailed')
          message.error(msg)
        }
      },
    })
  }

  const handleModalSuccess = () => {
    setModalOpen(false)
    setEditingRecord(null)
    loadData()
  }

  const handleExport = () => {
    if (!dataSource.length) {
      message.warning(t('common:noDataToExport'))
      return
    }
    const exportColumns = [
      { title: t('colGroupId'), dataIndex: 'groupCode' },
      { title: t('colGroupName'), dataIndex: 'groupName' },
      { title: t('colStoreId'), dataIndex: 'storeCode' },
      { title: t('colStoreName'), dataIndex: 'storeName' },
      { title: t('common:brand'), dataIndex: 'brand' },
      { title: t('colBizChannel'), dataIndex: 'bizChannel', render: (v: string) => formatBizChannel(v) },
      { title: t('colLoginAccount'), dataIndex: 'loginAccount' },
      { title: homeView ? t('colBusinessDistrict') : t('colRegion'), dataIndex: 'region' },
      { title: t('colCategory'), dataIndex: 'category', render: (v: string | null | undefined) => formatStoreCategory(v) },
      { title: t('colAddress'), dataIndex: 'address' },
      { title: t('colBindBd'), dataIndex: 'bdList', render: (v: unknown) => (Array.isArray(v) ? (v as StoreBdItem[]).map(b => `${b.bdName || b.bdEmpId}(${b.bdEmpId})`).join('、') : '') },
      ...(homeView ? [
        { title: t('colAvgTicket7d'), dataIndex: 'avgTicket7d' },
        { title: t('colSignStatus'), dataIndex: 'signStatus', render: (v: number) => (v === 1 ? t('signStatusSigned') : t('signStatusUnsigned')) },
        { title: t('colStoreStatus'), dataIndex: 'storeStatus', render: (v: number) => (v === 2 ? t('storeStatusClosed') : t('storeStatusNormal')) },
        { title: t('colBusinessStatus'), dataIndex: 'businessStatus', render: (v: number) => (v === 2 ? t('businessStatusResting') : t('businessStatusOpen')) },
        { title: t('colContractNo'), dataIndex: 'contractNo' },
        { title: t('colContractPeriod'), dataIndex: 'contractPeriod' },
      ] : []),
      { title: t('colUpdatedBy'), dataIndex: 'updatedBy' },
      { title: t('colUpdatedAt'), dataIndex: 'updatedAt' },
      { title: t('colCreatedAt'), dataIndex: 'createdAt' },
    ]
    exportToCSV(`${t('exportFileName')}_${new Date().toISOString().slice(0, 10)}`, exportColumns, dataSource)
    message.success(t('common:exportSuccess'))
  }

  const handleTableChange = handleTableChangeFactory(setPage, setSize)

  const handleSelectChange = (keys: React.Key[], rows: StoreItem[]) => {
    setSelectedRowKeys(keys)
    setSelectedRows(rows)
  }

  /**
   * 外賣到家视图的补充列（对齐采集档案「到家業務-門店列表」）。
   * <p>業務商圈就是平台已有的 region 商圈（盘活复苏按商圈售卖同一份真值），
   * 因此只改列标题、不新增字段；再建一份商圈字典会让同一门店在两个页面归属不同商圈。
   */
  const businessColumns: TableColumnsType<StoreItem> = homeView ? [
    {
      title: t('colAvgTicket7d'),
      dataIndex: 'avgTicket7d',
      key: 'avgTicket7d',
      width: 130,
      align: 'right',
      render: (val: number | null | undefined) => (val == null ? '-' : Number(val).toFixed(2)),
    },
    {
      title: t('colSignStatus'),
      dataIndex: 'signStatus',
      key: 'signStatus',
      width: 110,
      render: (val: number | undefined) => (
        <Tag color={val === 1 ? 'green' : 'default'}>{val === 1 ? t('signStatusSigned') : t('signStatusUnsigned')}</Tag>
      ),
    },
    {
      title: t('colStoreStatus'),
      dataIndex: 'storeStatus',
      key: 'storeStatus',
      width: 110,
      render: (val: number | undefined) => (
        <Tag color={val === 2 ? 'red' : 'green'}>{val === 2 ? t('storeStatusClosed') : t('storeStatusNormal')}</Tag>
      ),
    },
    {
      title: t('colBusinessStatus'),
      dataIndex: 'businessStatus',
      key: 'businessStatus',
      width: 110,
      render: (val: number | undefined) => (
        <Tag color={val === 2 ? 'orange' : 'blue'}>{val === 2 ? t('businessStatusResting') : t('businessStatusOpen')}</Tag>
      ),
    },
    {
      title: t('colContractNo'),
      dataIndex: 'contractNo',
      key: 'contractNo',
      width: 190,
      render: (val: string | null | undefined) => val || '-',
    },
    {
      title: t('colContractPeriod'),
      dataIndex: 'contractPeriod',
      key: 'contractPeriod',
      width: 210,
      render: (val: string | null | undefined) => val || '-',
    },
  ] : []

  /**
   * 團購到店视图的补充列（对齐采集档案「到店業務-團購門店列表」）。
   * <p>行政商圈用既有 region，自定義商圈是另一份字典（biz_groupbuy_district），
   * 两列同时展示是源系统口径，不得合并。
   */
  const groupbuyColumns: TableColumnsType<StoreItem> = resolved === 'groupBuy' ? [
    {
      title: t('colCustomDistrict'),
      dataIndex: 'customDistrictName',
      key: 'customDistrictName',
      width: 150,
      render: (val: string | null | undefined) => val || '-',
    },
    {
      title: t('colStoreCategoryGb'),
      dataIndex: 'groupbuyCategoryName',
      key: 'groupbuyCategoryName',
      width: 200,
      render: (val: string | null | undefined) => val || '-',
    },
    {
      title: t('colStoreLevel'),
      dataIndex: 'storeLevel',
      key: 'storeLevel',
      width: 110,
      align: 'center',
      render: (val: number | undefined) => (val ? `Lv.${val}` : '-'),
    },
    {
      title: t('colPackageExpireDays'),
      dataIndex: 'packageExpireDays',
      key: 'packageExpireDays',
      width: 130,
      align: 'right',
      render: (val: number | null | undefined) => (val == null ? '-' : t('daysUnit', { count: val })),
    },
    {
      title: t('colFacilities'),
      dataIndex: 'facilityNames',
      key: 'facilityNames',
      width: 220,
      render: (val: string[] | undefined) =>
        val && val.length > 0
          ? <Space size={4} wrap>{val.map(name => <Tag key={name}>{name}</Tag>)}</Space>
          : '-',
    },
    {
      title: t('colSignStatus'),
      dataIndex: 'signStatus',
      key: 'signStatus',
      width: 110,
      render: (val: number | undefined) => (
        <Tag color={val === 1 ? 'green' : 'default'}>{val === 1 ? t('signStatusSigned') : t('signStatusUnsigned')}</Tag>
      ),
    },
    {
      title: t('colStoreStatus'),
      dataIndex: 'storeStatus',
      key: 'storeStatus',
      width: 110,
      render: (val: number | undefined) => (
        <Tag color={val === 2 ? 'red' : 'green'}>{val === 2 ? t('storeStatusClosed') : t('storeStatusNormal')}</Tag>
      ),
    },
    {
      title: t('colBusinessStatus'),
      dataIndex: 'businessStatus',
      key: 'businessStatus',
      width: 110,
      render: (val: number | undefined) => (
        <Tag color={val === 2 ? 'orange' : 'blue'}>{val === 2 ? t('businessStatusResting') : t('businessStatusOpen')}</Tag>
      ),
    },
    {
      title: t('colContractNo'),
      dataIndex: 'contractNo',
      key: 'contractNo',
      width: 190,
      render: (val: string | null | undefined) => val || '-',
    },
    {
      title: t('colContractPeriod'),
      dataIndex: 'contractPeriod',
      key: 'contractPeriod',
      width: 210,
      render: (val: string | null | undefined) => val || '-',
    },
  ] : []

  const columns: TableColumnsType<StoreItem> = [
    {
      title: t('colGroupId'),
      dataIndex: 'groupCode',
      key: 'groupCode',
      width: 120,
    },
    {
      title: t('colGroupName'),
      dataIndex: 'groupName',
      key: 'groupName',
      width: 160,
    },
    {
      title: t('colStoreId'),
      dataIndex: 'storeCode',
      key: 'storeCode',
      width: 130,
    },
    {
      title: t('colStoreName'),
      dataIndex: 'storeName',
      key: 'storeName',
      width: 160,
    },
    {
      title: t('common:brand'),
      dataIndex: 'brand',
      key: 'brand',
      width: 160,
      render: (val: string) => {
        if (!val) return '-'
        const brands = val.split(',').map(s => s.trim()).filter(Boolean)
        if (brands.length <= 1) return val ? <BrandTag value={val} /> : '-'
        return <Space size={4} wrap>{brands.map(b => <BrandTag key={b} value={b} />)}</Space>
      },
    },
    {
      title: t('colBizChannel'),
      dataIndex: 'bizChannel',
      key: 'bizChannel',
      width: 140,
      render: (val: string) => formatBizChannel(val),
    },
    {
      title: t('colLoginAccount'),
      dataIndex: 'loginAccount',
      key: 'loginAccount',
      width: 140,
      render: (val: string) => val || '-',
    },
    {
      title: homeView ? t('colBusinessDistrict') : resolved === 'groupBuy' ? t('colAdminDistrict') : t('colRegion'),
      dataIndex: 'region',
      key: 'region',
      width: homeView || resolved === 'groupBuy' ? 140 : 120,
      render: (val: number | null | undefined) =>
        val ? (REGION_LABEL_KEY[val] ? t(`translation:${REGION_LABEL_KEY[val]}`) : String(val)) : '-',
    },
    {
      title: t('colCategory'),
      dataIndex: 'category',
      key: 'category',
      width: 110,
      render: (val: string | null | undefined) => formatStoreCategory(val),
    },
    {
      title: t('colAddress'),
      dataIndex: 'address',
      key: 'address',
      width: 240,
      ellipsis: true,
      render: renderValOrDash,
    },
    {
      title: t('colBindBd'),
      dataIndex: 'bdList',
      key: 'bdList',
      width: 160,
      render: (val: StoreBdItem[] | undefined) =>
        val && val.length > 0
          ? val.map(b => <div key={b.id}>{`${b.bdName || b.bdEmpId}(${b.bdEmpId})`}</div>)
          : '-',
    },
    {
      title: t('colUpdatedBy'),
      dataIndex: 'updatedBy',
      key: 'updatedBy',
      width: 120,
      render: renderValOrDash,
    },
    {
      title: t('colUpdatedAt'),
      dataIndex: 'updatedAt',
      key: 'updatedAt',
      width: 180,
      render: renderTimestamp,
    },
    {
      title: t('colCreatedAt'),
      dataIndex: 'createdAt',
      key: 'createdAt',
      width: 180,
      render: renderTimestamp,
    },
    ...businessColumns,
    ...groupbuyColumns,
    {
      title: t('common:action'),
      key: 'action',
      width: 240,
      fixed: 'right',
      render: (_, record) => (
        <Space size={0} split={<span className="action-split">|</span>}>
          <Button type="link" size="small" onClick={() => handleEdit(record)}>
            {t('common:edit')}
          </Button>
          <Button type="link" size="small" onClick={() => handleBindBd(record)}>
            {t('bindBd')}
          </Button>
          <Button type="link" size="small" onClick={() => handleDataConfig(record)}>
            {t('dataConfig')}
          </Button>
          <Button type="link" size="small" danger onClick={() => handleDelete(record)}>
            {t('common:delete')}
          </Button>
        </Space>
      ),
    },
  ]

  /** 列字段配置 */
  const columnMeta = columns.map(col => ({ key: col.key as string, title: col.title as string }))
  const { configComponent, applyConfig } = useColumnConfig(
    resolved === 'delivery' ? 'delivery-store-list' : resolved === 'groupBuy' ? 'groupbuy-store-list'
      : resolved === 'superMarket' ? 'supermarket-store-list' : 'merchant-store-list', columnMeta, [
    { key: 'action', visible: true, locked: 'tail' },
  ])

  return (
    <div className="content-area">
      {/* 搜索區域 */}
      <div className="search-section">
        <Form
          form={searchForm}
          layout="inline"
          initialValues={{ groupKeyword: presetGroupCode || undefined }}
        >
          <Form.Item label={t('searchGroupIdName')} name="groupKeyword">
            <RemoteSearchSelect
              placeholder={t('searchGroupPlaceholder')}
              fetchOptions={fetchMerchantGroupOptions}
              initialOptions={presetGroupOptions}
            />
          </Form.Item>
          <Form.Item label={t('searchStoreIdName')} name="keyword">
            <RemoteSearchSelect
              placeholder={t('searchStorePlaceholder')}
              fetchOptions={fetchStoreOptions}
            />
          </Form.Item>
          <Form.Item label={t('common:brand')} name="brand">
            <Select placeholder={t('common:all')} allowClear options={BRAND_OPTIONS} />
          </Form.Item>
          {homeView && (
            <Form.Item label={t('colBizChannel')} name="bizChannel">
              <Select placeholder={t('common:all')} allowClear options={BIZ_CHANNEL_OPTIONS.filter(option => option.value !== '3')} />
            </Form.Item>
          )}
          <Form.Item label={t('searchUpdatedBy')} name="updatedBy">
            <RemoteSearchSelect
              placeholder={t('searchUpdatedByPlaceholder')}
              fetchOptions={fetchStoreUpdatedByOptions}
            />
          </Form.Item>
          <Form.Item label={t('searchUpdatedTime')} name="updatedRange">
            <RangePicker format="YYYY-MM-DD" placeholder={[t('common:startDate'), t('common:endDate')]} allowClear />
          </Form.Item>
          <Form.Item label={t('searchCreatedTime')} name="createdRange">
            <RangePicker format="YYYY-MM-DD" placeholder={[t('common:startDate'), t('common:endDate')]} allowClear />
          </Form.Item>
          <Form.Item>
            <SearchFormActions onSearch={handleSearch} onReset={handleReset} />
          </Form.Item>
        </Form>
      </div>

      {/* 操作區 */}
      <ListActionSection
        onExport={handleExport}
        onAdd={handleAdd}
        configComponent={configComponent}
      />

      {/* 表格 */}
      <Table
        columns={applyConfig(columns)}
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
        pagination={createPagination(t, page, size, total)}
        scroll={{ x: 1600 }}
      />

      {/* 新增/編輯彈窗 */}
      <StoreEditModal
        open={modalOpen}
        editingRecord={editingRecord}
        presetGroupId={presetGroupId}
        onClose={() => { setModalOpen(false); setEditingRecord(null) }}
        onSuccess={handleModalSuccess}
      />

      {/* 綁定BD彈窗 */}
      <StoreBindBdModal
        open={bindBdOpen}
        record={bindBdRecord}
        onClose={() => { setBindBdOpen(false); setBindBdRecord(null) }}
        onSuccess={handleBindBdSuccess}
      />
    </div>
  )
}
