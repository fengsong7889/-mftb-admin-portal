/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 商家入駐（商家中台系统 · 商戶集團管理）
 * 筛选项与列照搬源系统「商家入駐」：店鋪名稱/聯繫人筛选，12 列 + 複製/跟進行操作。
 * 第一阶段使用 Mock 数据。
 */
import { useState, useMemo } from 'react'
import { Button, Space, Form, Input, Table, Tag, message } from 'antd'
import type { TableColumnsType } from 'antd'
import { SearchOutlined, ReloadOutlined, ExportOutlined } from '@ant-design/icons'
import { useColumnConfig } from '@/hooks/useColumnConfig'
import { exportToCSV } from '@/utils/exportCSV'
import { sumColumnWidths } from './components/shared'
import type { SettleMockItem } from './mockData'
import { MOCK_SETTLEMENTS } from './mockData'
import { useTranslation } from 'react-i18next'

interface SettleFilters {
  storeName?: string
  contactName?: string
}

type SettleRow = SettleMockItem & { seq: number }

export default function MerchantSettleList() {
  const { t } = useTranslation('merchantGroup')
  const [form] = Form.useForm()
  const [filters, setFilters] = useState<SettleFilters>({})

  const rows = useMemo<SettleRow[]>(() => {
    return MOCK_SETTLEMENTS
      .filter((item) => {
        if (filters.storeName && !item.storeName.includes(filters.storeName)) return false
        if (filters.contactName && !item.contactName.includes(filters.contactName)) return false
        return true
      })
      .map((item, index) => ({ ...item, seq: index + 1 }))
  }, [filters])

  const handleSearch = () => {
    const values = form.getFieldsValue()
    setFilters({
      storeName: values.storeName?.trim() || undefined,
      contactName: values.contactName?.trim() || undefined,
    })
  }

  const handleReset = () => {
    form.resetFields()
    setFilters({})
  }

  /** 複製門店信息（源系统行操作「複製」） */
  const handleCopy = async (record: SettleRow) => {
    const text = `${record.storeName}｜${record.contactName}｜${record.contactPhone}｜${record.storeAddress}`
    try {
      await navigator.clipboard.writeText(text)
      message.success(t('copiedStoreInfo'))
    } catch {
      message.info(t('copyContent', { text }))
    }
  }

  /** 跟進（源系统行操作「跟進」，跟進記錄第二階段接入） */
  const handleFollow = (record: SettleRow) => {
    message.info(t('followUpLater', { name: record.storeName }))
  }

  const handleExport = () => {
    if (!rows.length) {
      message.warning(t('common:noDataToExport'))
      return
    }
    exportToCSV(`商家入駐_${new Date().toISOString().slice(0, 10)}`, [
      { title: t('colSeq'), dataIndex: 'seq' },
      { title: t('colBelongBrand'), dataIndex: 'brand' },
      { title: t('colBizChannel'), dataIndex: 'bizChannel' },
      { title: t('colContact'), dataIndex: 'contactName' },
      { title: t('colContactPhone'), dataIndex: 'contactPhone' },
      { title: t('colStoreNameShort'), dataIndex: 'storeName' },
      { title: t('colStoreAddress'), dataIndex: 'storeAddress' },
      { title: t('colStatus'), dataIndex: 'status' },
      { title: t('colRemark'), dataIndex: 'remark' },
      { title: t('colOperator'), dataIndex: 'operator' },
      { title: t('colOperatedAt'), dataIndex: 'operatedAt' },
    ], rows)
    message.success(t('common:exportSuccess'))
  }

  const columns: TableColumnsType<SettleRow> = [
    { title: t('colSeq'), dataIndex: 'seq', key: 'seq', width: 70, fixed: 'left' },
    { title: t('colBelongBrand'), dataIndex: 'brand', key: 'brand', width: 110 },
    { title: t('colBizChannel'), dataIndex: 'bizChannel', key: 'bizChannel', width: 160 },
    { title: t('colContact'), dataIndex: 'contactName', key: 'contactName', width: 100 },
    { title: t('colContactPhone'), dataIndex: 'contactPhone', key: 'contactPhone', width: 140 },
    { title: t('colStoreNameShort'), dataIndex: 'storeName', key: 'storeName', width: 190, ellipsis: true },
    { title: t('colStoreAddress'), dataIndex: 'storeAddress', key: 'storeAddress', width: 240, ellipsis: true },
    {
      title: t('colStatus'),
      dataIndex: 'status',
      key: 'status',
      width: 100,
      render: (val: string) => <Tag color="green">{val}</Tag>,
    },
    { title: t('colRemark'), dataIndex: 'remark', key: 'remark', width: 200, ellipsis: true },
    { title: t('colOperator'), dataIndex: 'operator', key: 'operator', width: 110 },
    { title: t('colOperatedAt'), dataIndex: 'operatedAt', key: 'operatedAt', width: 170 },
    {
      title: t('common:action'),
      key: 'action',
      width: 130,
      fixed: 'right',
      render: (_, record) => (
        <Space size={0} split={<span className="action-split">|</span>}>
          <Button type="link" size="small" onClick={() => { void handleCopy(record) }}>{t('copy')}</Button>
          <Button type="link" size="small" onClick={() => handleFollow(record)}>{t('followUp')}</Button>
        </Space>
      ),
    },
  ]

  const columnMeta = columns.map(col => ({ key: col.key as string, title: col.title as string }))
  const { configComponent, applyConfig } = useColumnConfig('merchant-settle-list', columnMeta, [
    { key: 'seq', visible: true, locked: 'head' as const },
    { key: 'action', visible: true, locked: 'tail' as const },
  ])
  const appliedColumns = applyConfig(columns) as TableColumnsType<SettleRow>

  return (
    <div className="content-area">
      {/* 搜索區 */}
      <div className="search-section">
        <Form form={form} layout="inline">
          <Form.Item label={t('searchShopName')} name="storeName">
            <Input placeholder={t('storeNameRequired')} allowClear />
          </Form.Item>
          <Form.Item label={t('colContact')} name="contactName">
            <Input placeholder={t('contactPlaceholder')} allowClear />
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
      <div style={{ marginTop: 8, fontSize: 12, color: 'var(--text-3)' }}>{t('demoNoteSettle')}</div>
    </div>
  )
}
