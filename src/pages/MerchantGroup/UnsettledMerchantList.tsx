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
 * 第一阶段使用 Mock 数据。
 */
import { useState, useMemo } from 'react'
import { Button, Space, Form, Input, Table, Modal, message } from 'antd'
import type { TableColumnsType } from 'antd'
import { SearchOutlined, ReloadOutlined, ExportOutlined } from '@ant-design/icons'
import { useColumnConfig } from '@/hooks/useColumnConfig'
import { exportToCSV } from '@/utils/exportCSV'
import { sumColumnWidths } from './components/shared'
import type { UnsettledMockItem } from './mockData'
import { MOCK_UNSETTLED } from './mockData'
import { useTranslation } from 'react-i18next'

interface UnsettledFilters {
  groupName?: string
  storeName?: string
  storeCode?: string
}

type UnsettledRow = UnsettledMockItem & { seq: number }

export default function UnsettledMerchantList() {
  const { t } = useTranslation('merchantGroup')
  const [form] = Form.useForm()
  const [filters, setFilters] = useState<UnsettledFilters>({})
  const [dataSource, setDataSource] = useState<UnsettledMockItem[]>(MOCK_UNSETTLED)

  const rows = useMemo<UnsettledRow[]>(() => {
    return dataSource
      .filter((item) => {
        if (filters.groupName && !item.groupName.includes(filters.groupName)) return false
        if (filters.storeName && !item.storeName.includes(filters.storeName)) return false
        if (filters.storeCode && !item.storeCode.includes(filters.storeCode)) return false
        return true
      })
      .map((item, index) => ({ ...item, seq: index + 1 }))
  }, [dataSource, filters])

  const handleSearch = () => {
    const values = form.getFieldsValue()
    setFilters({
      groupName: values.groupName?.trim() || undefined,
      storeName: values.storeName?.trim() || undefined,
      storeCode: values.storeCode?.trim() || undefined,
    })
  }

  const handleReset = () => {
    form.resetFields()
    setFilters({})
  }

  /** 編輯（源系统行操作「編輯」；門店表單第二階段接入未入駐記錄） */
  const handleEdit = (record: UnsettledRow) => {
    message.info(t('unsettledEditLater', { name: record.storeName }))
  }

  const handleDelete = (record: UnsettledRow) => {
    Modal.confirm({
      className: 'custom-confirm-modal',
      icon: <div className="confirm-icon-wrapper confirm-icon-wrapper--danger"><span className="confirm-icon-text">!</span></div>,
      title: t('common:confirmDelete'),
      content: t('confirmDeleteUnsettled', { name: record.storeName }),
      okText: t('common:confirm'),
      cancelText: t('common:cancel'),
      okButtonProps: { danger: true },
      onOk: () => {
        setDataSource(prev => prev.filter(item => item.id !== record.id))
        message.success(t('deleteSuccessMock'))
      },
    })
  }

  const handleExport = () => {
    if (!rows.length) {
      message.warning(t('common:noDataToExport'))
      return
    }
    exportToCSV(`未入駐商家_${new Date().toISOString().slice(0, 10)}`, [
      { title: t('colSeq'), dataIndex: 'seq' },
      { title: t('colGroupId'), dataIndex: 'groupCode' },
      { title: t('colGroupName'), dataIndex: 'groupName' },
      { title: t('colStoreId'), dataIndex: 'storeCode' },
      { title: t('colStoreName'), dataIndex: 'storeName' },
      { title: t('colBelongBrand'), dataIndex: 'brand' },
    ], rows)
    message.success(t('common:exportSuccess'))
  }

  const columns: TableColumnsType<UnsettledRow> = [
    { title: t('colSeq'), dataIndex: 'seq', key: 'seq', width: 70, fixed: 'left' },
    { title: t('colGroupId'), dataIndex: 'groupCode', key: 'groupCode', width: 130 },
    { title: t('colGroupName'), dataIndex: 'groupName', key: 'groupName', width: 170 },
    { title: t('colStoreId'), dataIndex: 'storeCode', key: 'storeCode', width: 130 },
    { title: t('colStoreName'), dataIndex: 'storeName', key: 'storeName', width: 200, ellipsis: true },
    { title: t('colBelongBrand'), dataIndex: 'brand', key: 'brand', width: 120 },
    {
      title: t('common:action'),
      key: 'action',
      width: 130,
      fixed: 'right',
      render: (_, record) => (
        <Space size={0} split={<span className="action-split">|</span>}>
          <Button type="link" size="small" onClick={() => handleEdit(record)}>{t('common:edit')}</Button>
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
  const appliedColumns = applyConfig(columns) as TableColumnsType<UnsettledRow>

  return (
    <div className="content-area">
      {/* 搜索區 */}
      <div className="search-section">
        <Form form={form} layout="inline">
          <Form.Item label={t('searchGroupNameFull')} name="groupName">
            <Input placeholder={t('groupNamePlaceholder')} allowClear />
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
        dataSource={rows}
        rowKey="id"
        pagination={{ pageSize: 10, showSizeChanger: true, showTotal: (total) => t('common:total', { count: total }) }}
        scroll={{ x: sumColumnWidths(appliedColumns) }}
      />
      <div style={{ marginTop: 8, fontSize: 12, color: 'var(--text-3)' }}>{t('demoNoteUnsettled')}</div>
    </div>
  )
}
