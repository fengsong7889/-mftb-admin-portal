/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 退款原因 — 團購到店系統
 * <p>列与页操作照搬源系統「退款原因」：中英名/一級品類/創建時間 + 批量刪除/下載模板/導入/新增。
 * 「下載模板 + 導入」属批量导入链路（需文件解析与错误行回执），与订单中心同批交付，本批先给
 * 新增/编辑/删除/批量删除，避免只留两个灰按钮。
 */
import { useCallback, useEffect, useState } from 'react'
import { Button, Form, Input, Space, Table, Modal, message } from 'antd'
import type { TableColumnsType } from 'antd'
import { SearchOutlined, ReloadOutlined, PlusOutlined, ExportOutlined, DeleteOutlined } from '@ant-design/icons'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useColumnConfig } from '@/hooks/useColumnConfig'
import { exportToCSV } from '@/utils/exportCSV'
import { sumColumnWidths } from './components/sumColumnWidths'
import { groupbuyRefundReasonApi } from '@/api/groupbuyStore'
import type { GroupbuyRefundReasonItem } from '@/api/groupbuyStore'

export default function RefundReasonList() {
  const { t } = useTranslation('groupbuyAdmin')
  const navigate = useNavigate()
  const [form] = Form.useForm()
  const [loading, setLoading] = useState(false)
  const [dataSource, setDataSource] = useState<GroupbuyRefundReasonItem[]>([])
  const [keyword, setKeyword] = useState('')
  const [selectedRowKeys, setSelectedRowKeys] = useState<number[]>([])

  const loadData = useCallback(async () => {
    setLoading(true)
    try {
      setDataSource(await groupbuyRefundReasonApi.list(keyword || undefined))
    } catch {
      message.error(t('common:queryFailed'))
    } finally {
      setLoading(false)
    }
  }, [keyword, t])

  useEffect(() => { void loadData() }, [loadData])

  const rows = dataSource.map((item, index) => ({ ...item, seq: index + 1 }))

  const handleSearch = () => setKeyword((form.getFieldValue('keyword') ?? '').trim())
  const handleReset = () => { form.resetFields(); setKeyword('') }

  const removeAndReload = async (ids: number[]) => {
    try {
      if (ids.length === 1) {
        await groupbuyRefundReasonApi.remove(ids[0])
      } else {
        await groupbuyRefundReasonApi.batchRemove(ids)
      }
      message.success(t('deleted'))
      setSelectedRowKeys([])
      void loadData()
    } catch (error) {
      message.error(error instanceof Error ? error.message : t('common:operationFailed'))
    }
  }

  const confirmDelete = (ids: number[], singleName?: string) => {
    Modal.confirm({
      className: 'custom-confirm-modal',
      icon: <div className="confirm-icon-wrapper confirm-icon-wrapper--danger"><span className="confirm-icon-text">!</span></div>,
      title: t('confirmDelete'),
      // 单条报出名称，批量只报数量：把十几个名字塞进确认框反而没人看
      content: singleName
        ? t('confirmDeleteReasons', { label: `「${singleName}」`, count: 1 })
        : t('confirmBatchDeleteReasons', { count: ids.length }),
      okText: t('common:confirm'),
      cancelText: t('common:cancel'),
      okButtonProps: { danger: true },
      onOk: () => removeAndReload(ids),
    })
  }

  const handleExport = () => {
    if (!rows.length) {
      message.warning(t('common:noDataToExport'))
      return
    }
    exportToCSV(`${t('refundReasonTitle')}_${new Date().toISOString().slice(0, 10)}`, [
      { title: t('colSeq'), dataIndex: 'seq' },
      { title: t('colReasonZh'), dataIndex: 'nameZh' },
      { title: t('colReasonEn'), dataIndex: 'nameEn' },
      { title: t('colCategory'), dataIndex: 'category' },
      { title: t('colSortOrder'), dataIndex: 'sortOrder' },
      { title: t('colCreatedAt'), dataIndex: 'createdAt' },
    ], rows)
    message.success(t('common:exportSuccess'))
  }

  const columns: TableColumnsType<GroupbuyRefundReasonItem & { seq: number }> = [
    { title: t('colSeq'), dataIndex: 'seq', key: 'seq', width: 70, fixed: 'left' },
    { title: t('colReasonZh'), dataIndex: 'nameZh', key: 'nameZh', width: 240 },
    { title: t('colReasonEn'), dataIndex: 'nameEn', key: 'nameEn', width: 240, render: (v: string) => v || '-' },
    { title: t('colCategory'), dataIndex: 'category', key: 'category', width: 180, render: (v: string) => v || t('allCategories') },
    { title: t('colSortOrder'), dataIndex: 'sortOrder', key: 'sortOrder', width: 100, align: 'center' },
    { title: t('colCreatedAt'), dataIndex: 'createdAt', key: 'createdAt', width: 180, render: (v: string) => v || '-' },
    {
      title: t('common:action'), key: 'action', width: 150, fixed: 'right',
      render: (_, record) => (
        <Space size={0} split={<span className="action-split">|</span>}>
          <Button type="link" size="small" onClick={() => navigate(`/groupbuy-refund-reason-form?id=${record.id}`)}>{t('common:edit')}</Button>
          <Button type="link" size="small" danger onClick={() => confirmDelete([record.id], record.nameZh)}>{t('common:delete')}</Button>
        </Space>
      ),
    },
  ]

  const columnMeta = columns.map(col => ({ key: col.key as string, title: col.title as string }))
  const { configComponent, applyConfig } = useColumnConfig('groupbuy-refund-reason', columnMeta, [
    { key: 'seq', visible: true, locked: 'head' as const },
    { key: 'action', visible: true, locked: 'tail' as const },
  ])
  const appliedColumns = applyConfig(columns) as TableColumnsType<GroupbuyRefundReasonItem & { seq: number }>

  return (
    <div className="content-area">
      <div className="search-section">
        <Form form={form} layout="inline">
          <Form.Item label={t('colReasonZh')} name="keyword">
            <Input placeholder={t('reasonPlaceholder')} allowClear />
          </Form.Item>
          <Form.Item>
            <div className="search-actions">
              <Button type="primary" icon={<SearchOutlined />} onClick={handleSearch}>{t('common:search')}</Button>
              <Button icon={<ReloadOutlined />} onClick={handleReset}>{t('common:reset')}</Button>
            </div>
          </Form.Item>
        </Form>
      </div>

      <div className="action-section">
        <div className="action-section-left">
          <Button className="btn-export" icon={<ExportOutlined />} onClick={handleExport}>{t('common:export')}</Button>
          <Button
            danger
            icon={<DeleteOutlined />}
            disabled={selectedRowKeys.length === 0}
            onClick={() => confirmDelete(selectedRowKeys)}
          >
            {t('batchDelete')}
          </Button>
        </div>
        <div className="action-section-right">
          <Button type="primary" icon={<PlusOutlined />} onClick={() => navigate('/groupbuy-refund-reason-form')}>{t('addReason')}</Button>
          {configComponent}
        </div>
      </div>

      <Table
        columns={appliedColumns}
        dataSource={rows}
        rowKey="id"
        loading={loading}
        rowSelection={{
          selectedRowKeys,
          onChange: keys => setSelectedRowKeys(keys as number[]),
        }}
        pagination={{ pageSize: 10, showSizeChanger: true, showTotal: (total) => t('common:total', { count: total }) }}
        scroll={{ x: sumColumnWidths(appliedColumns, 44) }}
      />
      <div style={{ marginTop: 8, fontSize: 12, color: 'var(--text-3)' }}>{t('refundReasonNote')}</div>
    </div>
  )
}
