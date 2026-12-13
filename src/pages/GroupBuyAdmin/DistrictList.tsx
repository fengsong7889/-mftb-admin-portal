/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 自定義商圈 — 團購到店系統
 * <p>列照搬源系統「自定義商圈」：商圈ID/城市名稱/中英名/排序值/創建更新時間 + 樓層/地圖 行操作。
 * 源系统的「樓層」「地圖」是弹窗编辑（非整页表单），这里把樓層并入表单页、地圖範圍仅只读展示，
 * 門店推薦配置（按商圈配推荐门店）留待订单中心批次。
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
import { GB_DICT_STATUS, groupbuyDistrictApi } from '@/api/groupbuyStore'
import type { GroupbuyDistrictItem } from '@/api/groupbuyStore'

export default function DistrictList() {
  const { t } = useTranslation('groupbuyAdmin')
  const navigate = useNavigate()
  const [form] = Form.useForm()
  const [loading, setLoading] = useState(false)
  const [dataSource, setDataSource] = useState<GroupbuyDistrictItem[]>([])
  const [keyword, setKeyword] = useState('')

  const loadData = useCallback(async () => {
    setLoading(true)
    try {
      setDataSource(await groupbuyDistrictApi.list({ keyword: keyword || undefined }))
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

  const handleToggle = async (record: GroupbuyDistrictItem) => {
    const next = record.status === GB_DICT_STATUS.ENABLED ? GB_DICT_STATUS.DISABLED : GB_DICT_STATUS.ENABLED
    try {
      await groupbuyDistrictApi.toggle(record.id, next)
      message.success(next === GB_DICT_STATUS.ENABLED ? t('districtEnabled') : t('districtDisabled'))
      void loadData()
    } catch (error) {
      message.error(error instanceof Error ? error.message : t('common:operationFailed'))
    }
  }

  const handleDelete = (record: GroupbuyDistrictItem) => {
    Modal.confirm({
      className: 'custom-confirm-modal',
      icon: <div className="confirm-icon-wrapper confirm-icon-wrapper--danger"><span className="confirm-icon-text">!</span></div>,
      title: t('confirmDelete'),
      content: t('confirmDeleteDistrict', { name: record.nameZh, count: record.storeCount ?? 0 }),
      okText: t('common:confirm'),
      cancelText: t('common:cancel'),
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          await groupbuyDistrictApi.remove(record.id)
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
    exportToCSV(`${t('districtTitle')}_${new Date().toISOString().slice(0, 10)}`, [
      { title: t('colSeq'), dataIndex: 'seq' },
      { title: t('colDistrictId'), dataIndex: 'id' },
      { title: t('colCity'), dataIndex: 'city' },
      { title: t('colNameZh'), dataIndex: 'nameZh' },
      { title: t('colNameEn'), dataIndex: 'nameEn' },
      { title: t('colFloors'), dataIndex: 'floors' },
      { title: t('colStoreCount'), dataIndex: 'storeCount' },
      { title: t('colSortOrder'), dataIndex: 'sortOrder' },
      { title: t('colCreatedAt'), dataIndex: 'createdAt' },
      { title: t('colUpdatedAt'), dataIndex: 'updatedAt' },
    ], rows)
    message.success(t('common:exportSuccess'))
  }

  const columns: TableColumnsType<GroupbuyDistrictItem & { seq: number }> = [
    { title: t('colSeq'), dataIndex: 'seq', key: 'seq', width: 70, fixed: 'left' },
    { title: t('colDistrictId'), dataIndex: 'id', key: 'id', width: 110 },
    { title: t('colCity'), dataIndex: 'city', key: 'city', width: 120 },
    { title: t('colNameZh'), dataIndex: 'nameZh', key: 'nameZh', width: 180 },
    { title: t('colNameEn'), dataIndex: 'nameEn', key: 'nameEn', width: 180, render: (v: string) => v || '-' },
    {
      title: t('colFloors'), dataIndex: 'floors', key: 'floors', width: 180,
      render: (val: string | null | undefined) => val
        ? <Space size={4} wrap>{val.split(',').map(floor => <Tag key={floor}>{floor}</Tag>)}</Space>
        : '-',
    },
    { title: t('colStoreCount'), dataIndex: 'storeCount', key: 'storeCount', width: 120, align: 'center', render: (v?: number) => v ?? 0 },
    { title: t('colSortOrder'), dataIndex: 'sortOrder', key: 'sortOrder', width: 100, align: 'center' },
    {
      title: t('colStatus'), dataIndex: 'status', key: 'status', width: 100,
      render: (val: number) => (
        <Tag color={val === GB_DICT_STATUS.ENABLED ? 'green' : 'default'}>
          {val === GB_DICT_STATUS.ENABLED ? t('statusEnabled') : t('statusDisabled')}
        </Tag>
      ),
    },
    { title: t('colCreatedAt'), dataIndex: 'createdAt', key: 'createdAt', width: 180, render: (v: string) => v || '-' },
    { title: t('colUpdatedAt'), dataIndex: 'updatedAt', key: 'updatedAt', width: 180, render: (v: string) => v || '-' },
    {
      title: t('common:action'), key: 'action', width: 210, fixed: 'right',
      render: (_, record) => (
        <Space size={0} split={<span className="action-split">|</span>}>
          <Button type="link" size="small" onClick={() => navigate(`/groupbuy-store-district-form?id=${record.id}`)}>{t('common:edit')}</Button>
          <Button type="link" size="small" onClick={() => void handleToggle(record)}>
            {record.status === GB_DICT_STATUS.ENABLED ? t('disable') : t('enable')}
          </Button>
          <Button type="link" size="small" danger onClick={() => handleDelete(record)}>{t('common:delete')}</Button>
        </Space>
      ),
    },
  ]

  const columnMeta = columns.map(col => ({ key: col.key as string, title: col.title as string }))
  const { configComponent, applyConfig } = useColumnConfig('groupbuy-store-district', columnMeta, [
    { key: 'seq', visible: true, locked: 'head' as const },
    { key: 'action', visible: true, locked: 'tail' as const },
  ])
  const appliedColumns = applyConfig(columns) as TableColumnsType<GroupbuyDistrictItem & { seq: number }>

  return (
    <div className="content-area">
      <div className="search-section">
        <Form form={form} layout="inline">
          <Form.Item label={t('colNameZh')} name="keyword">
            <Input placeholder={t('districtNamePlaceholder')} allowClear />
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
          <Button type="primary" icon={<PlusOutlined />} onClick={() => navigate('/groupbuy-store-district-form')}>{t('addDistrict')}</Button>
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
      <div style={{ marginTop: 8, fontSize: 12, color: 'var(--text-3)' }}>{t('districtNote')}</div>
    </div>
  )
}
