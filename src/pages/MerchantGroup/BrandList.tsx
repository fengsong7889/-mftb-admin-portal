/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 集團門店品牌庫管理（商家中台系统 · 商戶集團管理）
 * 集团与门店共用的品牌主数据（对应源系统「集團門店品牌库管理」），已接入后端 /api/brands。
 */
import { useState, useCallback, useEffect } from 'react'
import { Button, Space, Form, Input, Select, Table, message, Tag, Modal } from 'antd'
import type { TableColumnsType } from 'antd'
import { SearchOutlined, ReloadOutlined, PlusOutlined } from '@ant-design/icons'
import { useNavigate } from 'react-router-dom'
import { useColumnConfig } from '@/hooks/useColumnConfig'
import { sumColumnWidths } from './components/shared'
import type { BrandItem } from '@/api/brand'
import { BRAND_STATUS, BRAND_STATUS_TEXT, fetchBrands, deleteBrand } from '@/api/brand'
import { useTranslation } from 'react-i18next'

interface BrandFilters {
  keyword?: string
  status?: number
}

export default function BrandList() {
  const { t } = useTranslation('merchantGroup')
  const navigate = useNavigate()
  const [form] = Form.useForm()
  const [loading, setLoading] = useState(false)
  const [dataSource, setDataSource] = useState<BrandItem[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [size, setSize] = useState(10)
  const [filters, setFilters] = useState<BrandFilters>({})

  const loadData = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetchBrands({ page, size, ...filters })
      setDataSource(res.records || [])
      setTotal(res.total || 0)
    } catch {
      message.error(t('common:queryFailed'))
    } finally {
      setLoading(false)
    }
  }, [page, size, filters])

  useEffect(() => {
    void loadData()
  }, [loadData])

  const handleSearch = () => {
    const values = form.getFieldsValue()
    setFilters({
      keyword: values.keyword?.trim() || undefined,
      status: values.status,
    })
    setPage(1)
  }

  const handleReset = () => {
    form.resetFields()
    setFilters({})
    setPage(1)
  }

  const handleAdd = () => {
    navigate('/brand-form')
  }

  const handleEdit = (record: BrandItem) => {
    navigate(`/brand-form?id=${record.id}`, { state: { record } })
  }

  /** 查看：跳到門店基礎信息管理並按品牌碼值篩選（后端门店列表支持 brand 条件） */
  const handleViewStores = (record: BrandItem) => {
    navigate(`/store-info-list?brand=${encodeURIComponent(record.brandCode)}`)
  }

  const handleDelete = (record: BrandItem) => {
    Modal.confirm({
      className: 'custom-confirm-modal',
      icon: <div className="confirm-icon-wrapper confirm-icon-wrapper--danger"><span className="confirm-icon-text">!</span></div>,
      title: t('common:confirmDelete'),
      content: t('confirmDeleteBrand', { name: record.brandName, count: record.storeCount }),
      okText: t('common:confirm'),
      cancelText: t('common:cancel'),
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          await deleteBrand(record.id)
          message.success(t('deleteSuccess'))
          void loadData()
        } catch (err: unknown) {
          message.error(err instanceof Error ? err.message : t('common:deleteFailed'))
        }
      },
    })
  }

  const columns: TableColumnsType<BrandItem> = [
    {
      title: t('colSeq'),
      key: 'seq',
      width: 70,
      fixed: 'left',
      render: (_: unknown, __: BrandItem, index: number) => (page - 1) * size + index + 1,
    },
    { title: t('colBrand'), dataIndex: 'brandName', key: 'brandName', width: 160 },
    { title: t('colBrandCode'), dataIndex: 'brandCode', key: 'brandCode', width: 140 },
    { title: t('colNameEn'), dataIndex: 'brandNameEn', key: 'brandNameEn', width: 160, render: (v: string | null) => v || '-' },
    {
      title: t('colRelatedStores'),
      dataIndex: 'storeCount',
      key: 'storeCount',
      width: 100,
      align: 'center',
      render: (v: number) => <span style={{ color: v > 0 ? 'var(--info)' : 'var(--text-3)' }}>{v} {t('storeUnit')}</span>,
    },
    {
      title: t('colStatus'),
      dataIndex: 'status',
      key: 'status',
      width: 90,
      render: (v: number) => (
        <Tag color={v === BRAND_STATUS.ENABLED ? 'green' : undefined}>{BRAND_STATUS_TEXT[v] ?? '-'}</Tag>
      ),
    },
    { title: t('colCreatedAt'), dataIndex: 'createdAt', key: 'createdAt', width: 180, render: (v: string) => v || '-' },
    {
      title: t('common:action'),
      key: 'action',
      width: 180,
      fixed: 'right',
      render: (_, record) => (
        <Space size={0} split={<span className="action-split">|</span>}>
          <Button type="link" size="small" onClick={() => handleViewStores(record)}>{t('common:view')}</Button>
          <Button type="link" size="small" onClick={() => handleEdit(record)}>{t('common:edit')}</Button>
          <Button type="link" size="small" danger onClick={() => handleDelete(record)}>{t('common:delete')}</Button>
        </Space>
      ),
    },
  ]

  const columnMeta = columns.map(col => ({ key: col.key as string, title: col.title as string }))
  const { configComponent, applyConfig } = useColumnConfig('brand-list', columnMeta, [
    { key: 'seq', visible: true, locked: 'head' as const },
    { key: 'action', visible: true, locked: 'tail' as const },
  ])
  const appliedColumns = applyConfig(columns) as TableColumnsType<BrandItem>

  return (
    <div className="content-area">
      {/* 搜索區 */}
      <div className="search-section">
        <Form form={form} layout="inline">
          <Form.Item label={t('colBrandName')} name="keyword">
            <Input placeholder={t('searchBrandPlaceholder')} allowClear />
          </Form.Item>
          <Form.Item label={t('colStatus')} name="status">
            <Select placeholder={t('common:all')} allowClear options={[
              { label: t('statusEnabled'), value: BRAND_STATUS.ENABLED },
              { label: t('statusDisabled'), value: BRAND_STATUS.DISABLED },
            ]} />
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
        <div className="action-section-left" />
        <div className="action-section-right">
          <Button type="primary" icon={<PlusOutlined />} onClick={handleAdd}>{t('common:add')}</Button>
          {configComponent}
        </div>
      </div>

      {/* 表格 */}
      <Table
        columns={appliedColumns}
        dataSource={dataSource}
        rowKey="id"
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
    </div>
  )
}
