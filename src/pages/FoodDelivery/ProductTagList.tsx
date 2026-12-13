/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 商品標籤（外賣到家系統）
 * 列与筛选照搬源系統「商品标签(勿刪組長級)」；「勿刪組長級」是运营备注，不迁为菜单名，
 * 改在页面说明条与问号提示里表达（见 UI 迁移原则第 5 条）。
 */
import { useCallback, useEffect, useState } from 'react'
import { Button, Form, Input, Space, Table, Tag, Modal, message } from 'antd'
import type { TableColumnsType } from 'antd'
import { SearchOutlined, ReloadOutlined, PlusOutlined, ExportOutlined } from '@ant-design/icons'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useColumnConfig } from '@/hooks/useColumnConfig'
import { exportToCSV } from '@/utils/exportCSV'
import { sumColumnWidths } from './components/sumColumnWidths'
import type { DeliveryTagItem } from '@/api/delivery'
import { DICT_STATUS, deleteDeliveryTag, fetchDeliveryTags } from '@/api/delivery'

export default function ProductTagList() {
  const { t } = useTranslation('foodDelivery')
  const navigate = useNavigate()
  const [form] = Form.useForm()
  const [loading, setLoading] = useState(false)
  const [dataSource, setDataSource] = useState<DeliveryTagItem[]>([])
  const [keyword, setKeyword] = useState('')

  const loadData = useCallback(async () => {
    setLoading(true)
    try {
      setDataSource(await fetchDeliveryTags(keyword || undefined))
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
  const handleAdd = () => navigate('/delivery-tag-form')
  const handleEdit = (record: DeliveryTagItem) => navigate(`/delivery-tag-form?id=${record.id}`)

  const handleDelete = (record: DeliveryTagItem) => {
    Modal.confirm({
      className: 'custom-confirm-modal',
      icon: <div className="confirm-icon-wrapper confirm-icon-wrapper--danger"><span className="confirm-icon-text">!</span></div>,
      title: t('confirmDelete'),
      content: t('confirmDeleteTag', { name: record.nameZh, count: record.productCount }),
      okText: t('common:confirm'),
      cancelText: t('common:cancel'),
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          await deleteDeliveryTag(record.id)
          message.success(t('deleted'))
          void loadData()
        } catch (error) {
          message.error(error instanceof Error ? error.message : t('common:operationFailed'))
        }
      },
    })
  }

  const handleExport = () => {
    if (!rows.length) {
      message.warning(t('common:noDataToExport'))
      return
    }
    exportToCSV(`${t('productTagTitle')}_${new Date().toISOString().slice(0, 10)}`, [
      { title: t('colSeq'), dataIndex: 'seq' },
      { title: t('colTagNameZh'), dataIndex: 'nameZh' },
      { title: t('colTagNameEn'), dataIndex: 'nameEn' },
      { title: t('colBorderColor'), dataIndex: 'borderColor' },
      { title: t('colTextColor'), dataIndex: 'textColor' },
      { title: t('colProductCount'), dataIndex: 'productCount' },
      { title: t('colUpdatedAt'), dataIndex: 'updatedAt' },
    ], rows)
    message.success(t('common:exportSuccess'))
  }

  const columns: TableColumnsType<(DeliveryTagItem & { seq: number })> = [
    { title: t('colSeq'), dataIndex: 'seq', key: 'seq', width: 70, fixed: 'left' },
    {
      title: t('colTagNameZh'), dataIndex: 'nameZh', key: 'nameZh', width: 180,
      render: (val: string, record) => (
        <Tag style={{ borderColor: record.borderColor || 'var(--border-3)', color: record.textColor || 'var(--text-1)' }}>{val}</Tag>
      ),
    },
    { title: t('colTagNameEn'), dataIndex: 'nameEn', key: 'nameEn', width: 180, render: (v: string) => v || '-' },
    { title: t('colBorderColor'), dataIndex: 'borderColor', key: 'borderColor', width: 130, render: (v: string) => v || '-' },
    { title: t('colTextColor'), dataIndex: 'textColor', key: 'textColor', width: 130, render: (v: string) => v || '-' },
    { title: t('colProductCount'), dataIndex: 'productCount', key: 'productCount', width: 120, align: 'center' },
    {
      title: t('colStatus'), dataIndex: 'status', key: 'status', width: 100,
      render: (val: number) => <Tag color={val === DICT_STATUS.ENABLED ? 'green' : 'default'}>{val === DICT_STATUS.ENABLED ? t('statusEnabled') : t('statusDisabled')}</Tag>,
    },
    { title: t('colUpdatedAt'), dataIndex: 'updatedAt', key: 'updatedAt', width: 180, render: (v: string) => v || '-' },
    {
      title: t('common:action'), key: 'action', width: 140, fixed: 'right',
      render: (_, record) => (
        <Space size={0} split={<span className="action-split">|</span>}>
          <Button type="link" size="small" onClick={() => handleEdit(record)}>{t('common:edit')}</Button>
          <Button type="link" size="small" danger onClick={() => handleDelete(record)}>{t('common:delete')}</Button>
        </Space>
      ),
    },
  ]

  const columnMeta = columns.map(col => ({ key: col.key as string, title: col.title as string }))
  const { configComponent, applyConfig } = useColumnConfig('delivery-product-tag', columnMeta, [
    { key: 'seq', visible: true, locked: 'head' as const },
    { key: 'action', visible: true, locked: 'tail' as const },
  ])
  const appliedColumns = applyConfig(columns) as TableColumnsType<DeliveryTagItem & { seq: number }>

  return (
    <div className="content-area">
      <div className="search-section">
        <Form form={form} layout="inline">
          <Form.Item label={t('colTagNameZh')} name="keyword">
            <Input placeholder={t('tagNamePlaceholder')} allowClear />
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
        </div>
        <div className="action-section-right">
          <Button type="primary" icon={<PlusOutlined />} onClick={handleAdd}>{t('addTag')}</Button>
          {configComponent}
        </div>
      </div>

      <Table
        columns={appliedColumns}
        dataSource={rows}
        rowKey="id"
        loading={loading}
        pagination={{ pageSize: 10, showSizeChanger: true, showTotal: (total) => t('common:total', { count: total }) }}
        scroll={{ x: sumColumnWidths(appliedColumns) }}
      />
      <div style={{ marginTop: 8, fontSize: 12, color: 'var(--text-3)' }}>{t('tagNote')}</div>
    </div>
  )
}
