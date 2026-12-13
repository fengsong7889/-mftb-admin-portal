/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 商品參數（外賣到家系統）—— 平台侧参数字典
 * 列与筛选照搬源系統「商品参数」：參數名稱、候選值、排序、輸入控制、搜索控制。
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
import type { DeliveryParamItem } from '@/api/delivery'
import { DICT_STATUS, deleteDeliveryParam, fetchDeliveryParams } from '@/api/delivery'

type ParamRow = DeliveryParamItem & { seq: number }

export default function ProductParamList() {
  const { t } = useTranslation('foodDelivery')
  const navigate = useNavigate()
  const [form] = Form.useForm()
  const [loading, setLoading] = useState(false)
  const [dataSource, setDataSource] = useState<DeliveryParamItem[]>([])
  const [filters, setFilters] = useState<{ keyword?: string, optionKeyword?: string }>({})

  const loadData = useCallback(async () => {
    setLoading(true)
    try {
      setDataSource(await fetchDeliveryParams(filters.keyword))
    } catch {
      message.error(t('common:queryFailed'))
    } finally {
      setLoading(false)
    }
  }, [filters.keyword, t])

  useEffect(() => { void loadData() }, [loadData])

  // 候选值过滤在前端做：列表本身是字典全集，服务端不需要为此再加一次查询
  const rows: ParamRow[] = dataSource
    .filter(item => !filters.optionKeyword
      || (item.options ?? []).some(option => option.includes(filters.optionKeyword!)))
    .map((item, index) => ({ ...item, seq: index + 1 }))

  const handleSearch = () => {
    const values = form.getFieldsValue()
    setFilters({ keyword: values.keyword?.trim() || undefined, optionKeyword: values.optionKeyword?.trim() || undefined })
  }
  const handleReset = () => { form.resetFields(); setFilters({}) }
  const handleAdd = () => navigate('/delivery-param-form')
  const handleEdit = (record: DeliveryParamItem) => navigate(`/delivery-param-form?id=${record.id}`)

  const handleDelete = (record: DeliveryParamItem) => {
    Modal.confirm({
      className: 'custom-confirm-modal',
      icon: <div className="confirm-icon-wrapper confirm-icon-wrapper--danger"><span className="confirm-icon-text">!</span></div>,
      title: t('confirmDelete'),
      content: t('confirmDeleteParam', { name: record.name }),
      okText: t('common:confirm'),
      cancelText: t('common:cancel'),
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          await deleteDeliveryParam(record.id)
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
    exportToCSV(`${t('productParamTitle')}_${new Date().toISOString().slice(0, 10)}`, [
      { title: t('colSeq'), dataIndex: 'seq' },
      { title: t('colParamName'), dataIndex: 'name' },
      { title: t('colOptions'), dataIndex: 'options', render: (v: string[]) => (v ?? []).join(' / ') },
      { title: t('colSortOrder'), dataIndex: 'sortOrder' },
      { title: t('colRequired'), dataIndex: 'required', render: (v: number) => (v === 1 ? t('yes') : t('no')) },
      { title: t('colSearchable'), dataIndex: 'searchable', render: (v: number) => (v === 1 ? t('yes') : t('no')) },
      { title: t('colUpdatedAt'), dataIndex: 'updatedAt' },
    ], rows)
    message.success(t('common:exportSuccess'))
  }

  const columns: TableColumnsType<ParamRow> = [
    { title: t('colSeq'), dataIndex: 'seq', key: 'seq', width: 70, fixed: 'left' },
    { title: t('colParamName'), dataIndex: 'name', key: 'name', width: 180 },
    {
      title: t('colOptions'), dataIndex: 'options', key: 'options', width: 300,
      render: (vals: string[] | undefined) => (vals && vals.length
        ? <Space size={4} wrap>{vals.map(value => <Tag key={value}>{value}</Tag>)}</Space>
        : '-'),
    },
    { title: t('colSortOrder'), dataIndex: 'sortOrder', key: 'sortOrder', width: 90, align: 'center' },
    {
      title: t('colRequired'), dataIndex: 'required', key: 'required', width: 120,
      render: (val: number) => <Tag color={val === 1 ? 'orange' : 'default'}>{val === 1 ? t('yes') : t('no')}</Tag>,
    },
    {
      title: t('colSearchable'), dataIndex: 'searchable', key: 'searchable', width: 130,
      render: (val: number) => <Tag color={val === 1 ? 'blue' : 'default'}>{val === 1 ? t('yes') : t('no')}</Tag>,
    },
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
  const { configComponent, applyConfig } = useColumnConfig('delivery-product-param', columnMeta, [
    { key: 'seq', visible: true, locked: 'head' as const },
    { key: 'action', visible: true, locked: 'tail' as const },
  ])
  const appliedColumns = applyConfig(columns) as TableColumnsType<ParamRow>

  return (
    <div className="content-area">
      <div className="search-section">
        <Form form={form} layout="inline">
          <Form.Item label={t('colParamName')} name="keyword">
            <Input placeholder={t('paramNamePlaceholder')} allowClear />
          </Form.Item>
          <Form.Item label={t('colOptions')} name="optionKeyword">
            <Input placeholder={t('optionKeywordPlaceholder')} allowClear />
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
          <Button type="primary" icon={<PlusOutlined />} onClick={handleAdd}>{t('addParam')}</Button>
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
      <div style={{ marginTop: 8, fontSize: 12, color: 'var(--text-3)' }}>{t('paramNote')}</div>
    </div>
  )
}
