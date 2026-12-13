/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 退款理由（外賣到家系統）—— 配置项，支持新增/编辑/停用/删除
 * 列照搬源系統「退款理由」：中英文、責任歸屬、退款類型、更新人、更新時間、排序編號。
 */
import { useCallback, useEffect, useState } from 'react'
import { Button, Form, Input, Select, Space, Table, Tag, Modal, message } from 'antd'
import type { TableColumnsType } from 'antd'
import { SearchOutlined, ReloadOutlined, PlusOutlined, ExportOutlined } from '@ant-design/icons'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useColumnConfig } from '@/hooks/useColumnConfig'
import { exportToCSV } from '@/utils/exportCSV'
import { sumColumnWidths } from './components/sumColumnWidths'
import type { DeliveryRefundReasonItem } from '@/api/delivery'
import { DICT_STATUS, REFUND_LIABILITY, REFUND_TYPE, deleteDeliveryRefundReason, fetchDeliveryRefundReasons, setDeliveryRefundReasonStatus } from '@/api/delivery'

type ReasonRow = DeliveryRefundReasonItem & { seq: number }

const LIABILITY_OPTIONS = [REFUND_LIABILITY.MERCHANT, REFUND_LIABILITY.PLATFORM, REFUND_LIABILITY.USER]
  .map(value => ({ value, labelKey: `liability${value}` }))
const REFUND_TYPE_OPTIONS = [REFUND_TYPE.FULL, REFUND_TYPE.PARTIAL]
  .map(value => ({ value, labelKey: `refundType${value}` }))

export default function RefundReasonList() {
  const { t } = useTranslation('foodDelivery')
  const navigate = useNavigate()
  const [form] = Form.useForm()
  const [loading, setLoading] = useState(false)
  const [dataSource, setDataSource] = useState<DeliveryRefundReasonItem[]>([])
  const [keyword, setKeyword] = useState('')

  const loadData = useCallback(async () => {
    setLoading(true)
    try {
      setDataSource(await fetchDeliveryRefundReasons(keyword || undefined))
    } catch {
      message.error(t('common:queryFailed'))
    } finally {
      setLoading(false)
    }
  }, [keyword, t])

  useEffect(() => { void loadData() }, [loadData])

  const rows: ReasonRow[] = dataSource.map((item, index) => ({ ...item, seq: index + 1 }))

  const handleSearch = () => setKeyword((form.getFieldValue('keyword') ?? '').trim())
  const handleReset = () => { form.resetFields(); setKeyword('') }
  const handleAdd = () => navigate('/delivery-refund-reason-form')
  const handleEdit = (record: DeliveryRefundReasonItem) => navigate(`/delivery-refund-reason-form?id=${record.id}`)

  const handleToggleStatus = (record: DeliveryRefundReasonItem) => {
    const disabling = record.status === DICT_STATUS.ENABLED
    Modal.confirm({
      className: 'custom-confirm-modal',
      icon: <div className={`confirm-icon-wrapper${disabling ? ' confirm-icon-wrapper--danger' : ''}`}><span className="confirm-icon-text">!</span></div>,
      title: disabling ? t('confirmDisable') : t('confirmEnable'),
      content: disabling ? t('confirmDisableReason', { name: record.reasonZh }) : t('confirmEnableReason', { name: record.reasonZh }),
      okText: t('common:confirm'),
      cancelText: t('common:cancel'),
      okButtonProps: disabling ? { danger: true } : undefined,
      onOk: async () => {
        try {
          await setDeliveryRefundReasonStatus(record.id, disabling ? DICT_STATUS.DISABLED : DICT_STATUS.ENABLED)
          message.success(disabling ? t('reasonDisabled') : t('reasonEnabled'))
          void loadData()
        } catch (error) {
          message.error(error instanceof Error ? error.message : t('common:operationFailed'))
        }
      },
    })
  }

  const handleDelete = (record: DeliveryRefundReasonItem) => {
    Modal.confirm({
      className: 'custom-confirm-modal',
      icon: <div className="confirm-icon-wrapper confirm-icon-wrapper--danger"><span className="confirm-icon-text">!</span></div>,
      title: t('confirmDelete'),
      content: t('confirmDeleteReason', { name: record.reasonZh }),
      okText: t('common:confirm'),
      cancelText: t('common:cancel'),
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          await deleteDeliveryRefundReason(record.id)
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
    exportToCSV(`${t('refundReasonTitle')}_${new Date().toISOString().slice(0, 10)}`, [
      { title: t('colSeq'), dataIndex: 'seq' },
      { title: t('colReasonZh'), dataIndex: 'reasonZh' },
      { title: t('colReasonEn'), dataIndex: 'reasonEn' },
      { title: t('colLiability'), dataIndex: 'liability', render: (v: number) => t(`liability${v}`) },
      { title: t('colRefundType'), dataIndex: 'refundType', render: (v: number) => t(`refundType${v}`) },
      { title: t('colSortOrder'), dataIndex: 'sortOrder' },
      { title: t('colUpdatedBy'), dataIndex: 'updatedBy' },
      { title: t('colUpdatedAt'), dataIndex: 'updatedAt' },
    ], rows)
    message.success(t('common:exportSuccess'))
  }

  const columns: TableColumnsType<ReasonRow> = [
    { title: t('colSeq'), dataIndex: 'seq', key: 'seq', width: 70, fixed: 'left' },
    { title: t('colReasonZh'), dataIndex: 'reasonZh', key: 'reasonZh', width: 240, ellipsis: true },
    { title: t('colReasonEn'), dataIndex: 'reasonEn', key: 'reasonEn', width: 240, ellipsis: true, render: (v: string) => v || '-' },
    { title: t('colLiability'), dataIndex: 'liability', key: 'liability', width: 120, render: (val: number) => <Tag color="blue">{t(`liability${val}`)}</Tag> },
    { title: t('colRefundType'), dataIndex: 'refundType', key: 'refundType', width: 130, render: (val: number) => t(`refundType${val}`) },
    { title: t('colSortOrder'), dataIndex: 'sortOrder', key: 'sortOrder', width: 100, align: 'center' },
    {
      title: t('colStatus'), dataIndex: 'status', key: 'status', width: 100,
      render: (val: number) => <Tag color={val === DICT_STATUS.ENABLED ? 'green' : 'default'}>{val === DICT_STATUS.ENABLED ? t('statusEnabled') : t('statusDisabled')}</Tag>,
    },
    { title: t('colUpdatedBy'), dataIndex: 'updatedBy', key: 'updatedBy', width: 120, render: (v: string) => v || '-' },
    { title: t('colUpdatedAt'), dataIndex: 'updatedAt', key: 'updatedAt', width: 180, render: (v: string) => v || '-' },
    {
      title: t('common:action'), key: 'action', width: 200, fixed: 'right',
      render: (_, record) => (
        <Space size={0} split={<span className="action-split">|</span>}>
          <Button type="link" size="small" onClick={() => handleEdit(record)}>{t('common:edit')}</Button>
          <Button type="link" size="small" onClick={() => handleToggleStatus(record)}>
            {record.status === DICT_STATUS.ENABLED ? t('statusDisabled') : t('statusEnabled')}
          </Button>
          <Button type="link" size="small" danger onClick={() => handleDelete(record)}>{t('common:delete')}</Button>
        </Space>
      ),
    },
  ]

  const columnMeta = columns.map(col => ({ key: col.key as string, title: col.title as string }))
  const { configComponent, applyConfig } = useColumnConfig('delivery-refund-reason', columnMeta, [
    { key: 'seq', visible: true, locked: 'head' as const },
    { key: 'action', visible: true, locked: 'tail' as const },
  ])
  const appliedColumns = applyConfig(columns) as TableColumnsType<ReasonRow>

  return (
    <div className="content-area">
      <div className="search-section">
        <Form form={form} layout="inline">
          <Form.Item label={t('colReasonZh')} name="keyword">
            <Input placeholder={t('reasonPlaceholder')} allowClear />
          </Form.Item>
          <Form.Item label={t('colLiability')} name="liability">
            <Select placeholder={t('common:all')} allowClear options={LIABILITY_OPTIONS.map(o => ({ value: o.value, label: t(o.labelKey) }))} />
          </Form.Item>
          <Form.Item label={t('colRefundType')} name="refundType">
            <Select placeholder={t('common:all')} allowClear options={REFUND_TYPE_OPTIONS.map(o => ({ value: o.value, label: t(o.labelKey) }))} />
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
          <Button type="primary" icon={<PlusOutlined />} onClick={handleAdd}>{t('addReason')}</Button>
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
      <div style={{ marginTop: 8, fontSize: 12, color: 'var(--text-3)' }}>{t('refundReasonNote')}</div>
    </div>
  )
}
