/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 商品列表（外賣到家系統）—— 门店级 SKU
 * 列照搬源系統「商品列表」：商品ID/名稱/類型/平台分類/門店/售價/餐盒費/庫存/狀態/上下架方式/審核狀態/
 * 售罄狀態/銷售時間/可售狀態；行操作 編輯/上架下架/審核/刪除。
 */
import { useCallback, useEffect, useState } from 'react'
import { Button, Form, Input, Select, Space, Table, Tag, Modal, message } from 'antd'
import type { TableColumnsType } from 'antd'
import { SearchOutlined, ReloadOutlined, PlusOutlined, ExportOutlined, TagsOutlined } from '@ant-design/icons'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useColumnConfig } from '@/hooks/useColumnConfig'
import { exportToCSV } from '@/utils/exportCSV'
import { sumColumnWidths } from './components/sumColumnWidths'
// 售卖标签配置抽屉：三业务线共用，channel 决定取词频道（外賣=1 / 超市=2）
import SaleTagConfigDrawer from '@/pages/_shared/sale-tag/SaleTagConfigDrawer'
import type { DeliveryProductItem } from '@/api/delivery'
import {
  AUDIT_STATUS,
  DELIVERY_CHANNEL,
  SHELF_STATUS,
  deleteDeliveryProduct,
  fetchDeliveryProducts,
  setDeliveryProductShelf,
  auditDeliveryProduct,
} from '@/api/delivery'

interface ProductFilters {
  keyword?: string
  storeKeyword?: string
  specName?: string
  attributeName?: string
  shelfStatus?: number
  auditStatus?: number
}

const SHELF_OPTIONS = [SHELF_STATUS.ON, SHELF_STATUS.OFF]
const AUDIT_OPTIONS = [AUDIT_STATUS.PENDING, AUDIT_STATUS.PASSED, AUDIT_STATUS.REJECTED]

/**
 * 到家域商品列表（频道共用）
 * <p>channel=1 外賣、channel=2 超市：同一张表、两套菜单锚点（api 层按频道选 /delivery 或 /supermarket）。
 * 共用一份页面而不是复制：商品列表的筛选/列配置/上下架逻辑抄两遍必然漂移。
 */
export default function ProductList({ channel = DELIVERY_CHANNEL.FOOD }: { channel?: number } = {}) {
  const { t } = useTranslation('foodDelivery')
  const navigate = useNavigate()
  // 超市入口不提供审核动作（审核锁在外賣/到家域治理锚点），也不复用外卖的列配置键
  const isMarket = channel === DELIVERY_CHANNEL.MARKET
  const viewPrefix = isMarket ? 'supermarket' : 'delivery'
  const [form] = Form.useForm()
  const [loading, setLoading] = useState(false)
  const [dataSource, setDataSource] = useState<DeliveryProductItem[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [size, setSize] = useState(10)
  const [filters, setFilters] = useState<ProductFilters>({})
  const [tagProduct, setTagProduct] = useState<DeliveryProductItem | null>(null)

  const loadData = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetchDeliveryProducts({ page, size, channel, ...filters })
      setDataSource(res.records || [])
      setTotal(res.total || 0)
    } catch {
      message.error(t('common:queryFailed'))
    } finally {
      setLoading(false)
    }
  }, [page, size, filters, channel, t])

  useEffect(() => { void loadData() }, [loadData])

  const handleSearch = () => {
    const values = form.getFieldsValue()
    setFilters({
      keyword: values.keyword?.trim() || undefined,
      storeKeyword: values.storeKeyword?.trim() || undefined,
      specName: values.specName?.trim() || undefined,
      attributeName: values.attributeName?.trim() || undefined,
      shelfStatus: values.shelfStatus,
      auditStatus: values.auditStatus,
    })
    setPage(1)
  }

  const handleReset = () => { form.resetFields(); setFilters({}); setPage(1) }
  // 表单页靠 channel 参数选分类/门店范围，两个频道都显式带上，避免默认值隐性飘到外卖
  const handleAdd = () => navigate(`/${viewPrefix}-product-form?channel=${channel}`)
  const handleEdit = (record: DeliveryProductItem) => navigate(`/${viewPrefix}-product-form?id=${record.id}&channel=${channel}`)

  const runAction = async (action: () => Promise<unknown>, successKey: string) => {
    try {
      await action()
      message.success(t(successKey))
      void loadData()
    } catch (error) {
      message.error(error instanceof Error ? error.message : t('common:operationFailed'))
    }
  }

  const handleToggleShelf = (record: DeliveryProductItem) => {
    const off = record.shelfStatus === SHELF_STATUS.ON
    Modal.confirm({
      className: 'custom-confirm-modal',
      icon: <div className={`confirm-icon-wrapper${off ? ' confirm-icon-wrapper--danger' : ''}`}><span className="confirm-icon-text">!</span></div>,
      title: off ? t('confirmOffShelf') : t('confirmOnShelf'),
      content: t('confirmShelfProduct', { name: record.productName }),
      okText: t('common:confirm'),
      cancelText: t('common:cancel'),
      okButtonProps: off ? { danger: true } : undefined,
      onOk: () => runAction(() => setDeliveryProductShelf(record.id, off ? SHELF_STATUS.OFF : SHELF_STATUS.ON, channel), off ? 'productOffShelved' : 'productOnShelved'),
    })
  }

  const handleAudit = (record: DeliveryProductItem, auditStatus: number) => {
    Modal.confirm({
      className: 'custom-confirm-modal',
      icon: <div className={`confirm-icon-wrapper${auditStatus === AUDIT_STATUS.REJECTED ? ' confirm-icon-wrapper--danger' : ''}`}><span className="confirm-icon-text">!</span></div>,
      title: auditStatus === AUDIT_STATUS.PASSED ? t('confirmAuditPass') : t('confirmAuditReject'),
      content: t('confirmAuditProduct', { name: record.productName }),
      okText: t('common:confirm'),
      cancelText: t('common:cancel'),
      okButtonProps: auditStatus === AUDIT_STATUS.REJECTED ? { danger: true } : undefined,
      onOk: () => runAction(() => auditDeliveryProduct(record.id, auditStatus), 'productAudited'),
    })
  }

  const handleDelete = (record: DeliveryProductItem) => {
    Modal.confirm({
      className: 'custom-confirm-modal',
      icon: <div className="confirm-icon-wrapper confirm-icon-wrapper--danger"><span className="confirm-icon-text">!</span></div>,
      title: t('confirmDelete'),
      content: t('confirmDeleteProduct', { name: record.productName }),
      okText: t('common:confirm'),
      cancelText: t('common:cancel'),
      okButtonProps: { danger: true },
      onOk: () => runAction(() => deleteDeliveryProduct(record.id, channel), 'deleted'),
    })
  }

  const handleExport = () => {
    if (!dataSource.length) {
      message.warning(t('common:noDataToExport'))
      return
    }
    const rows = dataSource.map((item, index) => ({ ...item, seq: (page - 1) * size + index + 1 }))
    exportToCSV(`${t('productListTitle')}_${new Date().toISOString().slice(0, 10)}`, [
      { title: t('colSeq'), dataIndex: 'seq' },
      { title: t('colProductId'), dataIndex: 'id' },
      { title: t('colProductName'), dataIndex: 'productName' },
      { title: t('colProductType'), dataIndex: 'productType', render: (v: number) => t(`productType${v}`) },
      { title: t('colPlatformCategory'), dataIndex: 'categoryName' },
      { title: t('colStoreName'), dataIndex: 'storeName' },
      { title: t('colGroupName'), dataIndex: 'groupName' },
      { title: t('colPrice'), dataIndex: 'price' },
      { title: t('colMealFee'), dataIndex: 'mealFee' },
      { title: t('colStock'), dataIndex: 'stock' },
      { title: t('colShelfStatus'), dataIndex: 'shelfStatus', render: (v: number) => (v === SHELF_STATUS.ON ? t('statusOnShelf') : t('statusOffShelf')) },
      { title: t('colAuditStatus'), dataIndex: 'auditStatus', render: (v: number) => t(`auditStatus${v}`) },
      { title: t('colSaleTime'), dataIndex: 'saleStartTime', render: (_: string, r: DeliveryProductItem) => `${r.saleStartTime ?? '-'} ~ ${r.saleEndTime ?? '-'}` },
    ], rows)
    message.success(t('common:exportSuccess'))
  }

  const columns: TableColumnsType<DeliveryProductItem> = [
    { title: t('colSeq'), key: 'seq', width: 70, fixed: 'left', render: (_: unknown, __: DeliveryProductItem, index: number) => (page - 1) * size + index + 1 },
    { title: t('colProductId'), dataIndex: 'id', key: 'id', width: 90 },
    { title: t('colProductName'), dataIndex: 'productName', key: 'productName', width: 200, ellipsis: true },
    { title: t('colProductType'), dataIndex: 'productType', key: 'productType', width: 110, render: (val: number) => t(`productType${val}`) },
    { title: t('colPlatformCategory'), dataIndex: 'categoryName', key: 'categoryName', width: 150, render: (v: string) => v || '-' },
    { title: t('colStoreName'), dataIndex: 'storeName', key: 'storeName', width: 190, ellipsis: true, render: (v: string, r) => v || r.storeCode || '-' },
    { title: t('colGroupName'), dataIndex: 'groupName', key: 'groupName', width: 160, render: (v: string) => v || '-' },
    { title: t('colPrice'), dataIndex: 'price', key: 'price', width: 110, align: 'right', render: (val: number) => Number(val).toFixed(2) },
    { title: t('colMealFee'), dataIndex: 'mealFee', key: 'mealFee', width: 100, align: 'right', render: (val: number) => Number(val ?? 0).toFixed(2) },
    { title: t('colStock'), dataIndex: 'stock', key: 'stock', width: 100, align: 'center' },
    {
      title: t('colShelfStatus'), dataIndex: 'shelfStatus', key: 'shelfStatus', width: 110,
      render: (val: number) => <Tag color={val === SHELF_STATUS.ON ? 'green' : 'default'}>{val === SHELF_STATUS.ON ? t('statusOnShelf') : t('statusOffShelf')}</Tag>,
    },
    { title: t('colShelfMode'), dataIndex: 'shelfMode', key: 'shelfMode', width: 120, render: (val: number) => t(`shelfMode${val ?? 1}`) },
    {
      title: t('colAuditStatus'), dataIndex: 'auditStatus', key: 'auditStatus', width: 120,
      render: (val: number) => <Tag color={val === AUDIT_STATUS.PASSED ? 'green' : val === AUDIT_STATUS.REJECTED ? 'red' : 'orange'}>{t(`auditStatus${val}`)}</Tag>,
    },
    {
      title: t('colSoldOut'), dataIndex: 'soldOut', key: 'soldOut', width: 100,
      render: (val: boolean) => <Tag color={val ? 'red' : 'green'}>{val ? t('statusSoldOut') : t('statusInStock')}</Tag>,
    },
    { title: t('colSaleTime'), key: 'saleTime', width: 180, render: (_, r) => `${r.saleStartTime ?? '-'} ~ ${r.saleEndTime ?? '-'}` },
    {
      title: t('colSellable'), dataIndex: 'sellable', key: 'sellable', width: 110,
      render: (val: boolean) => <Tag color={val ? 'blue' : 'default'}>{val ? t('statusSellable') : t('statusUnsellable')}</Tag>,
    },
    {
      title: t('common:action'), key: 'action', width: 320, fixed: 'right',
      render: (_, record) => (
        <Space size={0} split={<span className="action-split">|</span>}>
          <Button type="link" size="small" onClick={() => handleEdit(record)}>{t('common:edit')}</Button>
          {!isMarket && record.auditStatus === AUDIT_STATUS.PENDING && (
            <>
              <Button type="link" size="small" onClick={() => handleAudit(record, AUDIT_STATUS.PASSED)}>{t('auditPass')}</Button>
              <Button type="link" size="small" danger onClick={() => handleAudit(record, AUDIT_STATUS.REJECTED)}>{t('auditReject')}</Button>
            </>
          )}
          <Button type="link" size="small" onClick={() => handleToggleShelf(record)}>
            {record.shelfStatus === SHELF_STATUS.ON ? t('offShelf') : t('onShelf')}
          </Button>
          <Button type="link" size="small" icon={<TagsOutlined />} onClick={() => setTagProduct(record)}>
            {t('configSaleTags', { defaultValue: '售賣標籤' })}
          </Button>
          <Button type="link" size="small" danger onClick={() => handleDelete(record)}>{t('common:delete')}</Button>
        </Space>
      ),
    },
  ]

  const columnMeta = columns.map(col => ({ key: col.key as string, title: col.title as string }))
  const { configComponent, applyConfig } = useColumnConfig(`${viewPrefix}-product-list`, columnMeta, [
    { key: 'seq', visible: true, locked: 'head' as const },
    { key: 'action', visible: true, locked: 'tail' as const },
  ])
  const appliedColumns = applyConfig(columns) as TableColumnsType<DeliveryProductItem>

  return (
    <div className="content-area">
      <div className="search-section">
        <Form form={form} layout="inline">
          <Form.Item label={t('colProductName')} name="keyword">
            <Input placeholder={t('productNamePlaceholder')} allowClear />
          </Form.Item>
          <Form.Item label={t('colStoreName')} name="storeKeyword">
            <Input placeholder={t('storeKeywordPlaceholder')} allowClear />
          </Form.Item>
          <Form.Item label={t('colSpecName')} name="specName">
            <Input placeholder={t('specNamePlaceholder')} allowClear />
          </Form.Item>
          <Form.Item label={t('colAttributeName')} name="attributeName">
            <Input placeholder={t('attributeNamePlaceholder')} allowClear />
          </Form.Item>
          <Form.Item label={t('colShelfStatus')} name="shelfStatus">
            <Select placeholder={t('common:all')} allowClear options={SHELF_OPTIONS.map(value => ({ value, label: value === SHELF_STATUS.ON ? t('statusOnShelf') : t('statusOffShelf') }))} />
          </Form.Item>
          <Form.Item label={t('colAuditStatus')} name="auditStatus">
            <Select placeholder={t('common:all')} allowClear options={AUDIT_OPTIONS.map(value => ({ value, label: t(`auditStatus${value}`) }))} />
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
          <Button type="primary" icon={<PlusOutlined />} onClick={handleAdd}>{t('addProduct')}</Button>
          {configComponent}
        </div>
      </div>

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
          onChange: (nextPage, nextSize) => { setPage(nextPage); setSize(nextSize) },
        }}
        scroll={{ x: sumColumnWidths(appliedColumns) }}
      />
      <div style={{ marginTop: 8, fontSize: 12, color: 'var(--text-3)' }}>{t('productNote')}</div>

      <SaleTagConfigDrawer
        open={tagProduct !== null}
        channel={channel}
        productId={tagProduct?.id ?? null}
        productName={tagProduct?.productName}
        onClose={() => setTagProduct(null)}
      />
    </div>
  )
}
