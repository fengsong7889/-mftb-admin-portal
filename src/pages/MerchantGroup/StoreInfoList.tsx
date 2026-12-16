/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 门店基础信息管理（商家中台系统 · 批次1）
 * 全量门店主数据视图（不分业务线），对应目标系统「商戶集團管理 → 门店基础信息管理」。
 * 与按业务类型筛选的门店视图同源（biz_store）：那两个视图菜单已下线，改由本页的「業務類型」筛选承担。
 */
import { useState, useCallback, useEffect } from 'react'
import { Button, Space, Form, Input, Select, Table, message, Modal, Tag } from 'antd'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  handleTableChangeFactory, renderTimestamp, renderValOrDash,
  SearchFormActions, ListActionSection, createPagination, sumColumnWidths,
} from './components/shared'
import BrandTag from '@/components/BrandTag'
import RemoteSearchSelect from '@/components/RemoteSearchSelect'
import { useColumnConfig } from '@/hooks/useColumnConfig'
import type { StoreItem, StoreQueryParams } from '@/api/store'
import { fetchStores, fetchStoreOptions, deleteStore } from '@/api/store'
import type { BrandItem } from '@/api/brand'
import { fetchBrands } from '@/api/brand'
import { SETTLE_STATUS, SETTLE_STATUS_TEXT } from '@/api/merchantSettlement'
import { fetchMerchantGroupOptions } from '@/api/merchantGroup'
import StoreBindBdModal from './StoreBindBdModal'
import { formatBizChannel } from '@/constants/bizChannel'
import { exportToCSV } from '@/utils/exportCSV'
import { useTranslation } from 'react-i18next'

/** 门店分组（目标系统 A~F 六档，第一阶段界面字段，第二阶段随迁移入库） */
const STORE_GROUP_TEXT: Record<string, string> = {
  A: 'A', B: 'B', C: 'C', D: 'D', E: 'E', F: 'F',
}

/** 搜索表单值 */
interface StoreInfoSearchValues {
  groupKeyword?: string
  keyword?: string
  brand?: string
  loginAccount?: string
}

type StoreInfoFilters = Omit<StoreQueryParams, 'page' | 'size'>

export default function StoreInfoList() {
  const { t } = useTranslation('merchantGroup')
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const [loading, setLoading] = useState(false)
  const [dataSource, setDataSource] = useState<StoreItem[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [size, setSize] = useState(10)
  // 集团列表「查看门店」带 ?groupId= 进入时锁定该集团；品牌库「查看」带 ?brand= 预置品牌条件
  const lockedGroupId = searchParams.get('groupId')
  const lockedGroupName = searchParams.get('groupName')
  const [filters, setFilters] = useState<StoreInfoFilters>(() => ({
    brand: searchParams.get('brand') || undefined,
    groupId: searchParams.get('groupId') ? Number(searchParams.get('groupId')) : undefined,
  }))
  const [searchForm] = Form.useForm<StoreInfoSearchValues>()
  const [brands, setBrands] = useState<BrandItem[]>([])

  useEffect(() => {
    fetchBrands({ page: 1, size: 200 })
      .then(res => setBrands(res.records || []))
      .catch(() => message.error(t('loadBrandsFailed')))
  }, [])

  // 地址栏参数变化（从集团列表/品牌库跳入、点「查看全部门店」）时同步筛选条件
  useEffect(() => {
    const brand = searchParams.get('brand')
    const groupId = searchParams.get('groupId')
    if (brand) {
      searchForm.setFieldValue('brand', brand)
    }
    setFilters(prev => ({
      ...prev,
      brand: brand || undefined,
      groupId: groupId ? Number(groupId) : undefined,
    }))
    setPage(1)
  }, [searchParams, searchForm])

  // 勾选
  const [selectedRowKeys, setSelectedRowKeys] = useState<React.Key[]>([])
  const [_selectedRows, setSelectedRows] = useState<StoreItem[]>([])

  const loadData = useCallback(async () => {
    setLoading(true)
    try {
      // 不传 bizType：基础信息视图看全量门店（含多业务门店）
      const res = await fetchStores({ page, size, ...filters })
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
    setFilters({
      groupKeyword: values.groupKeyword || undefined,
      keyword: values.keyword || undefined,
      brand: values.brand || undefined,
      // 锁定集团时以地址栏参数为准，不受表单影响
      groupId: lockedGroupId ? Number(lockedGroupId) : undefined,
    })
    setPage(1)
  }

  const handleReset = () => {
    searchForm.resetFields()
    setFilters(lockedGroupId ? { groupId: Number(lockedGroupId) } : {})
    setPage(1)
  }

  const handleAdd = () => {
    navigate('/store-form')
  }

  const handleEdit = (record: StoreItem) => {
    navigate(`/store-form?id=${record.id}`, { state: { record } })
  }

  /** 修改记录（第二阶段接入变更留痕查询） */
  const handleModifyLog = () => {
    message.info(t('modifyLogLater'))
  }

  // 绑定 BD 弹窗（与门店管理页同一套）
  const [bindBdOpen, setBindBdOpen] = useState(false)
  const [bindBdRecord, setBindBdRecord] = useState<StoreItem | null>(null)

  const handleBindBd = (record: StoreItem) => {
    setBindBdRecord(record)
    setBindBdOpen(true)
  }

  const handleBindBdSuccess = () => {
    setBindBdOpen(false)
    setBindBdRecord(null)
    loadData()
  }

  /** 数据配置：沿用门店数据配置页 */
  const handleDataConfig = (record: StoreItem) => {
    navigate(`/store-data-config?storeId=${record.id}&storeCode=${record.storeCode}&storeName=${encodeURIComponent(record.storeName)}`)
  }

  const handleDelete = (record: StoreItem) => {
    Modal.confirm({
      className: 'custom-confirm-modal',
      icon: <div className="confirm-icon-wrapper confirm-icon-wrapper--danger"><span className="confirm-icon-text">!</span></div>,
      title: t('common:confirmDelete'),
      content: t('store:confirmDeleteStore', { name: record.storeName }),
      okText: t('common:confirm'),
      cancelText: t('common:cancel'),
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          await deleteStore(record.id)
          message.success(t('store:storeDeleted'))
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
      { title: t('colBizType'), dataIndex: 'bizChannel', render: (v: string) => formatBizChannel(v) },
      { title: t('colLoginAccount'), dataIndex: 'loginAccount' },
      { title: t('colUpdateTime'), dataIndex: 'updatedAt' },
    ]
    exportToCSV(`門店基礎信息_${new Date().toISOString().slice(0, 10)}`, exportColumns, dataSource)
    message.success(t('common:exportSuccess'))
  }

  const handleTableChange = handleTableChangeFactory(setPage, setSize)

  const columns = [
    {
      title: t('colSeq'),
      key: 'seq',
      width: 70,
      fixed: 'left' as const,
      render: (_: unknown, __: StoreItem, index: number) => (page - 1) * size + index + 1,
    },
    {
      title: t('colGroupId'),
      dataIndex: 'groupCode',
      key: 'groupCode',
      width: 130,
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
      width: 180,
    },
    {
      title: t('colBelongBrand'),
      dataIndex: 'brand',
      key: 'brand',
      width: 150,
      render: (val: string) => {
        if (!val) return '-'
        const brands = val.split(',').map(s => s.trim()).filter(Boolean)
        return <Space size={4} wrap>{brands.map(b => <BrandTag key={b} value={b} />)}</Space>
      },
    },
    {
      title: t('colStoreGroup'),
      dataIndex: 'storeGroup',
      key: 'storeGroup',
      width: 90,
      render: (val: string | undefined) => (val ? (STORE_GROUP_TEXT[val] ?? val) : '-'),
    },
    {
      title: t('colBizType'),
      dataIndex: 'bizChannel',
      key: 'bizChannel',
      width: 150,
      render: (val: string) => formatBizChannel(val),
    },
    {
      title: t('colLoginAccount'),
      dataIndex: 'loginAccount',
      key: 'loginAccount',
      width: 130,
      render: renderValOrDash,
    },
    {
      title: t('settleTitle'),
      dataIndex: 'settleStatus',
      key: 'settleStatus',
      width: 100,
      render: (val: number | undefined) => {
        if (val === SETTLE_STATUS.SETTLED) return <Tag color="green">{SETTLE_STATUS_TEXT[val]}</Tag>
        // 申請中（免登申请落库）不得回退成「未入駐」，否则运营分不清哪些是待跟进的新申请
        if (val === SETTLE_STATUS.APPLYING) return <Tag color="blue">{SETTLE_STATUS_TEXT[val]}</Tag>
        return <Tag>{t('statusUnsettled')}</Tag>
      },
    },
    {
      title: t('colUpdateTime'),
      dataIndex: 'updatedAt',
      key: 'updatedAt',
      width: 180,
      render: renderTimestamp,
    },
    {
      title: t('common:action'),
      key: 'action',
      width: 320,
      fixed: 'right' as const,
      render: (_: unknown, record: StoreItem) => (
        <Space size={0} split={<span className="action-split">|</span>}>
          <Button type="link" size="small" onClick={() => handleEdit(record)}>{t('common:edit')}</Button>
          <Button type="link" size="small" onClick={() => handleBindBd(record)}>{t('store:bindBd')}</Button>
          <Button type="link" size="small" onClick={() => handleDataConfig(record)}>{t('store:dataConfig')}</Button>
          <Button type="link" size="small" danger onClick={() => handleDelete(record)}>{t('common:delete')}</Button>
          <Button type="link" size="small" onClick={handleModifyLog}>{t('modifyLog')}</Button>
        </Space>
      ),
    },
  ]

  const columnMeta = columns.map(col => ({ key: col.key, title: col.title }))
  const { configComponent, applyConfig } = useColumnConfig('store-info-list', columnMeta, [
    { key: 'seq', visible: true, locked: 'head' as const },
    { key: 'action', visible: true, locked: 'tail' as const },
  ])
  const appliedColumns = applyConfig(columns) as typeof columns

  return (
    <div className="content-area">
      {/* 搜索區 */}
      <div className="search-section">
        <Form form={searchForm} layout="inline">
          {lockedGroupId ? (
            /* 从集团列表「查看门店」进来：集团锁定为当前集团，只能看这一家 */
            <Form.Item label={t('searchGroupKeyword')}>
              <Space size={4}>
                <Input value={lockedGroupName ?? ''} disabled style={{ width: 200 }} />
                <Button type="link" size="small" onClick={() => navigate('/store-info-list')}>
                  {t('viewAllStores')}
                </Button>
              </Space>
            </Form.Item>
          ) : (
            <Form.Item label={t('searchGroupKeyword')} name="groupKeyword">
              <RemoteSearchSelect
                placeholder={t('groupKeywordPlaceholder')}
                fetchOptions={fetchMerchantGroupOptions}
              />
            </Form.Item>
          )}
          <Form.Item label={t('searchStoreKeyword')} name="keyword">
            <RemoteSearchSelect
              placeholder={t('storeKeywordPlaceholder')}
              fetchOptions={fetchStoreOptions}
            />
          </Form.Item>
          <Form.Item label={t('colBelongBrand')} name="brand">
            <Select
              placeholder={t('common:all')}
              allowClear
              options={brands.map(b => ({ label: b.brandName, value: b.brandCode }))}
            />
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
          onChange: (keys: React.Key[], rows: StoreItem[]) => {
            setSelectedRowKeys(keys)
            setSelectedRows(rows)
          },
          columnWidth: 40,
          fixed: true,
        }}
        pagination={createPagination(t, page, size, total)}
        scroll={{ x: sumColumnWidths(appliedColumns, 40) }}
      />

      {/* 绑定 BD 弹窗 */}
      <StoreBindBdModal
        open={bindBdOpen}
        record={bindBdRecord}
        onClose={() => { setBindBdOpen(false); setBindBdRecord(null) }}
        onSuccess={handleBindBdSuccess}
      />
    </div>
  )
}
