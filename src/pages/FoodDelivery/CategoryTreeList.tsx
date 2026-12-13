/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 分类树列表页（商品平台分類 / 門店營業品類 共用一套，靠 scope 分流）
 * 两个菜单各自传 menuKey/标题/接口，权限锚点与列配置互不影响。
 */
import { useCallback, useEffect, useState } from 'react'
import { Button, Form, Input, Select, Space, Table, Tag, Modal, message } from 'antd'
import type { TableColumnsType } from 'antd'
import { SearchOutlined, ReloadOutlined, PlusOutlined, ExportOutlined, FolderOpenOutlined } from '@ant-design/icons'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useColumnConfig } from '@/hooks/useColumnConfig'
import { exportToCSV } from '@/utils/exportCSV'
import { sumColumnWidths } from './components/sumColumnWidths'
import type { DeliveryCategoryItem } from '@/api/delivery'
import { CATEGORY_SCOPE, DELIVERY_CHANNEL, DICT_STATUS, productCategoryApi, storeCategoryApi } from '@/api/delivery'

interface CategoryPageProps {
  /** 分类域：1=商品平台分類 2=門店營業品類 */
  scope: number
  /** 权限锚点菜单 key（同时作为列配置 key） */
  menuKey: string
  /** 标题与列名的 i18n key（命名空间 foodDelivery） */
  titleKey: string
  /** 表单页路径 */
  formPath: string
  /** 业务频道：1=美食外送 2=超市百货（同两张树同一张表，靠频道分流） */
  channel?: number
}

const LEVEL_OPTIONS = [1, 2, 3].map(value => ({ value, labelKey: `level${value}` }))

export default function CategoryTreeList({ scope, menuKey, titleKey, formPath, channel = DELIVERY_CHANNEL.FOOD }: CategoryPageProps) {
  const { t } = useTranslation('foodDelivery')
  const navigate = useNavigate()
  const [form] = Form.useForm()
  const api = scope === CATEGORY_SCOPE.PRODUCT ? productCategoryApi : storeCategoryApi
  const [loading, setLoading] = useState(false)
  const [dataSource, setDataSource] = useState<DeliveryCategoryItem[]>([])
  const [filters, setFilters] = useState<{ keyword?: string, level?: number }>({})

  const loadData = useCallback(async () => {
    setLoading(true)
    try {
      setDataSource(await api.list({ keyword: filters.keyword, channel }))
    } catch {
      message.error(t('common:queryFailed'))
    } finally {
      setLoading(false)
    }
  }, [api, filters.keyword, channel, t])

  useEffect(() => { void loadData() }, [loadData])

  const rows = filters.level
    ? dataSource.filter(item => item.level === filters.level)
    : dataSource

  const handleSearch = () => {
    const values = form.getFieldsValue()
    setFilters({ keyword: values.keyword?.trim() || undefined, level: values.level })
  }

  const handleReset = () => {
    form.resetFields()
    setFilters({})
  }

  const handleAdd = () => navigate(`${formPath}?scope=${scope}&channel=${channel}`)

  const handleEdit = (record: DeliveryCategoryItem) => navigate(`${formPath}?scope=${scope}&id=${record.id}&channel=${channel}`)

  const handleDelete = (record: DeliveryCategoryItem) => {
    Modal.confirm({
      className: 'custom-confirm-modal',
      icon: <div className="confirm-icon-wrapper confirm-icon-wrapper--danger"><span className="confirm-icon-text">!</span></div>,
      title: t('confirmDelete'),
      content: t('confirmDeleteCategory', { name: record.name, count: record.childCount }),
      okText: t('common:confirm'),
      cancelText: t('common:cancel'),
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          await api.remove(record.id, channel)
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
    const exportRows = rows.map((item, index) => ({ ...item, seq: index + 1 }))
    exportToCSV(`${t(titleKey)}_${new Date().toISOString().slice(0, 10)}`, [
      { title: t('colSeq'), dataIndex: 'seq' },
      { title: t('colCategoryId'), dataIndex: 'id' },
      { title: t('colLevel'), dataIndex: 'level', render: (v: number) => t(`level${v}`) },
      { title: t('colParent'), dataIndex: 'parentName' },
      { title: t('colCategoryName'), dataIndex: 'name' },
      { title: t('colCategoryNameEn'), dataIndex: 'nameEn' },
      { title: t('colChildCount'), dataIndex: 'childCount' },
      { title: t('colStatus'), dataIndex: 'status', render: (v: number) => (v === DICT_STATUS.ENABLED ? t('statusVisible') : t('statusHidden')) },
      { title: t('colUpdatedAt'), dataIndex: 'updatedAt' },
    ], exportRows)
    message.success(t('common:exportSuccess'))
  }

  const columns: TableColumnsType<DeliveryCategoryItem> = [
    { title: t('colSeq'), key: 'seq', width: 70, fixed: 'left', render: (_: unknown, __: DeliveryCategoryItem, index: number) => index + 1 },
    { title: t('colCategoryId'), dataIndex: 'id', key: 'id', width: 100 },
    {
      title: t('colLevel'), dataIndex: 'level', key: 'level', width: 100,
      render: (val: number) => <Tag color={val === 1 ? 'blue' : val === 2 ? 'green' : 'purple'}>{t(`level${val}`)}</Tag>,
    },
    {
      title: t('colCategoryName'), dataIndex: 'name', key: 'name', width: 220,
      render: (val: string, record) => (
        <Space size={6}>
          {record.parentId ? <span style={{ color: 'var(--text-3)' }}>└</span> : <FolderOpenOutlined style={{ color: 'var(--brand)' }} />}
          <span>{val}</span>
        </Space>
      ),
    },
    { title: t('colCategoryNameEn'), dataIndex: 'nameEn', key: 'nameEn', width: 180, render: (v: string) => v || '-' },
    { title: t('colChildCount'), dataIndex: 'childCount', key: 'childCount', width: 110, align: 'center' },
    ...(scope === CATEGORY_SCOPE.PRODUCT
      ? [{ title: t('colProductCount'), dataIndex: 'productCount', key: 'productCount', width: 110, align: 'center' as const }]
      : []),
    {
      title: t('colStatus'), dataIndex: 'status', key: 'status', width: 100,
      render: (val: number) => <Tag color={val === DICT_STATUS.ENABLED ? 'green' : 'default'}>{val === DICT_STATUS.ENABLED ? t('statusVisible') : t('statusHidden')}</Tag>,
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
  const { configComponent, applyConfig } = useColumnConfig(menuKey, columnMeta, [
    { key: 'seq', visible: true, locked: 'head' as const },
    { key: 'action', visible: true, locked: 'tail' as const },
  ])
  const appliedColumns = applyConfig(columns) as TableColumnsType<DeliveryCategoryItem>

  return (
    <div className="content-area">
      <div className="search-section">
        <Form form={form} layout="inline">
          <Form.Item label={t('colCategoryName')} name="keyword">
            <Input placeholder={t('categoryNamePlaceholder')} allowClear />
          </Form.Item>
          <Form.Item label={t('colLevel')} name="level">
            <Select placeholder={t('common:all')} allowClear options={LEVEL_OPTIONS.map(o => ({ value: o.value, label: t(o.labelKey) }))} />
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
          <Button type="primary" icon={<PlusOutlined />} onClick={handleAdd}>{t('addTopCategory')}</Button>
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
      <div style={{ marginTop: 8, fontSize: 12, color: 'var(--text-3)' }}>{t('categoryTreeNote')}</div>
    </div>
  )
}
