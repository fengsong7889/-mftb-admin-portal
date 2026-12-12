import { useState, useCallback, useEffect } from 'react'
import { Button, Space, Form, DatePicker, Table, message, Modal, Dropdown } from 'antd'
import { MoreOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import type { TableColumnsType } from 'antd'
import { handleTableChangeFactory, renderTimestamp, renderValOrDash, SearchFormActions, ListActionSection, createPagination, sumColumnWidths } from './components/shared'
import {
} from '@ant-design/icons'
import { useTranslation } from 'react-i18next'
import { exportToCSV } from '@/utils/exportCSV'
import { useNavigate } from 'react-router-dom'
import RemoteSearchSelect from '@/components/RemoteSearchSelect'
import { useColumnConfig } from '@/hooks/useColumnConfig'
import { toDateRangeParams } from '@/utils/dateRange'
import type { DateRangeValue } from '@/utils/dateRange'
import type { MerchantGroupItem, MerchantGroupQueryParams } from '@/api/merchantGroup'
import {
  fetchMerchantGroups,
  fetchMerchantGroupOptions,
  fetchMerchantGroupUpdatedByOptions,
  deleteMerchantGroup,
} from '@/api/merchantGroup'

/** 来源渠道展示映射（第一阶段界面字段，第二阶段随迁移入库） */
const SOURCE_CHANNEL_KEY: Record<string, string> = {
  platform: 'sourceChannelPlatform',
  bd: 'sourceChannelBd',
  invite: 'sourceChannelInvite',
}

const { RangePicker } = DatePicker

/** 搜索表单值 */
interface GroupSearchValues {
  keyword?: string
  updatedBy?: string
  updatedRange?: DateRangeValue
  createdRange?: DateRangeValue
}

/** 列表查询条件（不含分页） */
type GroupFilters = Omit<MerchantGroupQueryParams, 'page' | 'size'>

export default function GroupList() {
  const { t } = useTranslation('merchantGroup')
  const navigate = useNavigate()
  const [loading, setLoading] = useState(false)
  const [dataSource, setDataSource] = useState<MerchantGroupItem[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [size, setSize] = useState(10)
  // 查询条件（点击查询后生效）
  const [filters, setFilters] = useState<GroupFilters>({})
  const [searchForm] = Form.useForm<GroupSearchValues>()

  // 勾选
  const [selectedRowKeys, setSelectedRowKeys] = useState<React.Key[]>([])
  const [_selectedRows, setSelectedRows] = useState<MerchantGroupItem[]>([])

  // 新增/編輯已改為独立表单页（/merchant-group-form），列表页不再持有彈窗状态

  const loadData = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetchMerchantGroups({ page, size, ...filters })
      setDataSource(res.records || [])
      setTotal(res.total || 0)
    } catch {
      message.error(t('common:queryFailed'))
    } finally {
      setLoading(false)
    }
  }, [page, size, filters])

  useEffect(() => {
    loadData()
  }, [loadData])

  const handleSearch = () => {
    const values = searchForm.getFieldsValue()
    const updated = toDateRangeParams(values.updatedRange)
    const created = toDateRangeParams(values.createdRange)
    setFilters({
      keyword: values.keyword || undefined,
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
    navigate('/merchant-group-form')
  }

  const handleEdit = (record: MerchantGroupItem) => {
    navigate(`/merchant-group-form?id=${record.id}`, { state: { record } })
  }

  const handleViewStores = (record: MerchantGroupItem) => {
    const params = new URLSearchParams({
      groupId: String(record.id),
      groupCode: record.groupCode,
      groupName: record.groupName,
    })
    navigate(`/store-list?${params.toString()}`)
  }

  /** 集团角色管理（源系统行操作「角色管理」，落到集團權限(運營主管)页） */
  const handleRoleManage = () => {
    navigate('/merchant-role-list')
  }

  /** 集团员工账号管理（第二阶段接入） */
  const handleStaffManage = () => {
    message.info(t('staffManageLater'))
  }

  const handleDelete = (record: MerchantGroupItem) => {
    if (record.storeCount > 0) {
      message.warning(t('deleteStoreWarning', { count: record.storeCount }))
      return
    }
    Modal.confirm({
      className: 'custom-confirm-modal',
      icon: <div className="confirm-icon-wrapper"><span className="confirm-icon-text">!</span></div>,
      title: t('common:confirmDelete'),
      content: t('confirmDeleteGroup', { name: record.groupName }),
      okText: t('common:confirm'),
      cancelText: t('common:cancel'),
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          await deleteMerchantGroup(record.id)
          message.success(t('groupDeleted'))
          loadData()
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : t('common:deleteFailed')
          message.error(msg)
        }
      },
    })
  }

  const handleExport = () => {
    if (!dataSource.length) {
      message.warning(t('common:noDataToExport'))
      return
    }
    const exportColumns = [
      { title: t('colGroupId'), dataIndex: 'groupCode' },
      { title: t('colGroupName'), dataIndex: 'groupName' },
      { title: t('colStoreCount'), dataIndex: 'storeCount', render: (v: number) => `${v} ${t('storeUnit')}` },
      { title: t('colLoginAccount'), dataIndex: 'loginAccount' },
      { title: t('colUpdatedBy'), dataIndex: 'updatedBy' },
      { title: t('colUpdatedAt'), dataIndex: 'updatedAt' },
      { title: t('colCreatedAt'), dataIndex: 'createdAt' },
    ]
    exportToCSV(`${t('exportFileName')}_${new Date().toISOString().slice(0, 10)}`, exportColumns, dataSource)
    message.success(t('common:exportSuccess'))
  }

  const handleTableChange = handleTableChangeFactory(setPage, setSize)

  const handleSelectChange = (keys: React.Key[], rows: MerchantGroupItem[]) => {
    setSelectedRowKeys(keys)
    setSelectedRows(rows)
  }

  const columns: TableColumnsType<MerchantGroupItem> = [
    {
      title: t('colSeq'),
      key: 'seq',
      width: 70,
      fixed: 'left' as const,
      render: (_: unknown, __: MerchantGroupItem, index: number) => (page - 1) * size + index + 1,
    },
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
      width: 180,
    },
    {
      title: t('sourceChannel'),
      dataIndex: 'sourceChannel',
      key: 'sourceChannel',
      width: 110,
      render: (val: string | undefined) => (val ? t(SOURCE_CHANNEL_KEY[val] ?? val) : '-'),
    },
    {
      title: t('colStoreCount'),
      dataIndex: 'storeCount',
      key: 'storeCount',
      width: 100,
      align: 'center' as const,
      render: (count: number) => (
        <span style={{ color: count > 0 ? '#1890ff' : '#8c8c8c' }}>
          {count} {t('storeUnit')}
        </span>
      ),
    },
    {
      title: t('colLoginAccount'),
      dataIndex: 'loginAccount',
      key: 'loginAccount',
      width: 150,
      render: renderValOrDash,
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
    {
      title: t('common:action'),
      key: 'action',
      width: 280,
      fixed: 'right',
      render: (_, record) => (
        <Space size={0} split={<span className="action-split">|</span>}>
          <Button type="link" size="small" onClick={() => handleViewStores(record)}>
            {t('viewStores')}
          </Button>
          <Button type="link" size="small" onClick={handleRoleManage}>{t('roleManage')}</Button>
          <Button type="link" size="small" onClick={handleStaffManage}>{t('staffManage')}</Button>
          <Dropdown
            menu={{
              items: [
                { key: 'edit', label: t('common:edit') },
                { key: 'delete', label: t('common:delete'), danger: true },
              ],
              onClick: ({ key }) => {
                if (key === 'edit') handleEdit(record)
                if (key === 'delete') handleDelete(record)
              },
            }}
          >
            <Button type="link" size="small" icon={<MoreOutlined />} />
          </Dropdown>
        </Space>
      ),
    },
  ]

  /** 列字段配置 */
  const columnMeta = columns.map(col => ({ key: col.key as string, title: col.title as string }))
  const { configComponent, applyConfig } = useColumnConfig('merchant-group-list', columnMeta, [
    { key: 'seq', visible: true, locked: 'head' as const },
    { key: 'action', visible: true, locked: 'tail' as const },
  ])
  const appliedColumns = applyConfig(columns) as TableColumnsType<MerchantGroupItem>

  return (
    <div className="content-area">
      {/* 搜索區域 */}
      <div className="search-section">
        <Form form={searchForm} layout="inline">
          <Form.Item label={t('searchGroupIdName')} name="keyword">
            <RemoteSearchSelect
              placeholder={t('searchGroupPlaceholder')}
              fetchOptions={fetchMerchantGroupOptions}
            />
          </Form.Item>
          <Form.Item label={t('searchUpdatedBy')} name="updatedBy">
            <RemoteSearchSelect
              placeholder={t('searchUpdatedByPlaceholder')}
              fetchOptions={fetchMerchantGroupUpdatedByOptions}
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
        columns={appliedColumns}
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
        scroll={{ x: sumColumnWidths(appliedColumns, 40) }}
      />
    </div>
  )
}
