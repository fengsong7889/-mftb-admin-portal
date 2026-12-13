/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 未入駐商家（商家中台系统 · 商戶集團管理）
 * 筛选项与列照搬源系统「未入駐商家」：集團名稱/門店名稱/門店ID 筛选，7 列 + 編輯/刪除行操作。
 * 数据由门店派生（settle_status=2），接口 /api/merchant-unsettled。
 */
import { useState, useCallback, useEffect } from 'react'
import { Button, Space, Form, Input, Table, message, Modal } from 'antd'
import type { TableColumnsType } from 'antd'
import { SearchOutlined, ReloadOutlined, ExportOutlined } from '@ant-design/icons'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import BrandTag from '@/components/BrandTag'
import { useColumnConfig } from '@/hooks/useColumnConfig'
import { exportToCSV } from '@/utils/exportCSV'
import { sumColumnWidths } from './components/shared'
import type { MerchantSettlementItem } from '@/api/merchantSettlement'
import { deleteUnsettledStore, fetchUnsettledStores, settleStore } from '@/api/merchantSettlement'

interface UnsettledFilters {
  groupKeyword?: string
  keyword?: string
}

export default function UnsettledMerchantList() {
  const { t } = useTranslation('merchantGroup')
  const navigate = useNavigate()
  const [form] = Form.useForm()
  const [loading, setLoading] = useState(false)
  const [dataSource, setDataSource] = useState<MerchantSettlementItem[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [size, setSize] = useState(10)
  const [filters, setFilters] = useState<UnsettledFilters>({})

  const loadData = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetchUnsettledStores({ page, size, ...filters })
      setDataSource(res.records || [])
      setTotal(res.total || 0)
    } catch {
      message.error(t('common:queryFailed'))
    } finally {
      setLoading(false)
    }
  }, [page, size, filters, t])

  useEffect(() => {
    void loadData()
  }, [loadData])

  const handleSearch = () => {
    const values = form.getFieldsValue()
    setFilters({
      groupKeyword: values.groupKeyword?.trim() || undefined,
      keyword: values.keyword?.trim() || undefined,
    })
    setPage(1)
  }

  const handleReset = () => {
    form.resetFields()
    setFilters({})
    setPage(1)
  }

  /** 編輯：跳门店表单（未入驻门店同样是 biz_store 记录，字段口径一致） */
  const handleEdit = (record: MerchantSettlementItem) => {
    navigate(`/store-form?id=${record.storeId}`, {
      state: {
        record: {
          id: record.storeId,
          groupId: record.groupId,
          storeCode: record.storeCode,
          storeName: record.storeName,
          brand: record.brand,
          bizChannel: record.bizChannel,
          address: record.address,
          bossPhone: record.contactPhone,
          settleContact: record.contact,
          settleStatus: record.settleStatus,
        },
      },
    })
  }

  const handleSettle = (record: MerchantSettlementItem) => {
    Modal.confirm({
      className: 'custom-confirm-modal',
      icon: <div className="confirm-icon-wrapper"><span className="confirm-icon-text">!</span></div>,
      title: t('confirmSettle'),
      content: t('confirmSettleMsg', { name: record.storeName ?? record.storeCode ?? '' }),
      okText: t('common:confirm'),
      cancelText: t('common:cancel'),
      onOk: async () => {
        try {
          await settleStore(record.storeId)
          message.success(t('settledOk'))
          void loadData()
        } catch (err: unknown) {
          message.error(err instanceof Error ? err.message : t('common:operationFailed'))
        }
      },
    })
  }

  const handleDelete = (record: MerchantSettlementItem) => {
    Modal.confirm({
      className: 'custom-confirm-modal',
      icon: <div className="confirm-icon-wrapper confirm-icon-wrapper--danger"><span className="confirm-icon-text">!</span></div>,
      title: t('common:confirmDelete'),
      content: t('confirmDeleteUnsettled', { name: record.storeName ?? '' }),
      okText: t('common:confirm'),
      cancelText: t('common:cancel'),
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          await deleteUnsettledStore(record.storeId)
          message.success(t('deleteSuccess'))
          void loadData()
        } catch (err: unknown) {
          message.error(err instanceof Error ? err.message : t('common:deleteFailed'))
        }
      },
    })
  }

  const handleExport = () => {
    if (!dataSource.length) {
      message.warning(t('common:noDataToExport'))
      return
    }
    exportToCSV(`${t('unsettledTitle')}_${new Date().toISOString().slice(0, 10)}`, [
      { title: t('colGroupId'), dataIndex: 'groupCode' },
      { title: t('colGroupName'), dataIndex: 'groupName' },
      { title: t('colStoreId'), dataIndex: 'storeCode' },
      { title: t('colStoreName'), dataIndex: 'storeName' },
      { title: t('colBelongBrand'), dataIndex: 'brand' },
    ], dataSource)
    message.success(t('common:exportSuccess'))
  }

  const columns: TableColumnsType<MerchantSettlementItem> = [
    {
      title: t('colSeq'),
      key: 'seq',
      width: 70,
      fixed: 'left',
      render: (_: unknown, __: MerchantSettlementItem, index: number) => (page - 1) * size + index + 1,
    },
    { title: t('colGroupId'), dataIndex: 'groupCode', key: 'groupCode', width: 130, render: (v: string) => v || '-' },
    { title: t('colGroupName'), dataIndex: 'groupName', key: 'groupName', width: 170, render: (v: string) => v || '-' },
    { title: t('colStoreId'), dataIndex: 'storeCode', key: 'storeCode', width: 130, render: (v: string) => v || '-' },
    { title: t('colStoreName'), dataIndex: 'storeName', key: 'storeName', width: 200, ellipsis: true, render: (v: string) => v || '-' },
    {
      title: t('colBelongBrand'),
      dataIndex: 'brand',
      key: 'brand',
      width: 130,
      render: (val: string | undefined) => {
        if (!val) return '-'
        const brands = val.split(',').map(s => s.trim()).filter(Boolean)
        return <Space size={4} wrap>{brands.map(b => <BrandTag key={b} value={b} />)}</Space>
      },
    },
    {
      title: t('common:action'),
      key: 'action',
      width: 200,
      fixed: 'right',
      render: (_, record) => (
        <Space size={0} split={<span className="action-split">|</span>}>
          <Button type="link" size="small" onClick={() => handleEdit(record)}>{t('common:edit')}</Button>
          <Button type="link" size="small" onClick={() => handleSettle(record)}>{t('markSettled')}</Button>
          <Button type="link" size="small" danger onClick={() => handleDelete(record)}>{t('common:delete')}</Button>
        </Space>
      ),
    },
  ]

  const columnMeta = columns.map(col => ({ key: col.key as string, title: col.title as string }))
  const { configComponent, applyConfig } = useColumnConfig('merchant-unsettled-list', columnMeta, [
    { key: 'seq', visible: true, locked: 'head' as const },
    { key: 'action', visible: true, locked: 'tail' as const },
  ])
  const appliedColumns = applyConfig(columns) as TableColumnsType<MerchantSettlementItem>

  return (
    <div className="content-area">
      {/* 搜索區 */}
      <div className="search-section">
        <Form form={form} layout="inline">
          <Form.Item label={t('searchGroupNameFull')} name="groupKeyword">
            <Input placeholder={t('groupKeywordPlaceholder')} allowClear />
          </Form.Item>
          <Form.Item label={t('colStoreName')} name="storeName">
            <Input placeholder={t('storeNameRequired')} allowClear />
          </Form.Item>
          <Form.Item label={t('colStoreId')} name="storeCode">
            <Input placeholder={t('storeCodePlaceholder')} allowClear />
          </Form.Item>
          <Form.Item>
            <div className="search-actions">
              <Button type="primary" icon={<SearchOutlined />} onClick={handleSearch}>{t('common:search')}</Button>
              <Button icon={<ReloadOutlined />} onClick={handleReset}>{t('common:reset')}</Button>
            </div>
          </Form.Item>
        </Form>
      </div>

      {/* 操作區 */}
      <div className="action-section">
        <div className="action-section-left">
          <Button className="btn-export" icon={<ExportOutlined />} onClick={handleExport}>{t('common:export')}</Button>
        </div>
        <div className="action-section-right">
          {configComponent}
        </div>
      </div>

      {/* 表格 */}
      <Table
        columns={appliedColumns}
        dataSource={dataSource}
        rowKey="storeId"
        loading={loading}
        pagination={{
          current: page,
          pageSize: size,
          total,
          showSizeChanger: true,
          showQuickJumper: true,
          showTotal: (count) => t('common:total', { count }),
          onChange: (nextPage, nextSize) => {
            setPage(nextPage)
            setSize(nextSize)
          },
        }}
        scroll={{ x: sumColumnWidths(appliedColumns) }}
      />
      <div style={{ marginTop: 8, fontSize: 12, color: 'var(--text-3)' }}>
        {t('unsettledDerivedNote')}
      </div>
    </div>
  )
}
