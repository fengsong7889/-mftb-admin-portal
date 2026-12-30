/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 商品列表 — 團購到店系統
 * <p>列照搬采集档案「到店業務(團購)/商品列表」：商品信息/類型/類目/上架狀態/銷售時間/規格標識/
 * 總庫存+剩餘/每日庫存+剩餘/用户側可售/銷售狀態/原價/成本價/銷售價/積分抵扣/佣金/所屬集團。
 * <p>「周维度库存列」（近 7 天每日库存与销量）需订单台账做分母，与批次3 第三段一并交付。
 */
import { useCallback, useEffect, useState } from 'react'
import { Button, DatePicker, Form, Input, Select, Space, Table, Tag, Modal, message } from 'antd'
import type { TableColumnsType } from 'antd'
import { SearchOutlined, ReloadOutlined, PlusOutlined, ExportOutlined, ShopOutlined, TagsOutlined } from '@ant-design/icons'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useColumnConfig } from '@/hooks/useColumnConfig'
import { exportToCSV } from '@/utils/exportCSV'
import { handleTableChangeFactory, createPagination } from '@/pages/MerchantGroup/components/shared'
import { sumColumnWidths } from './components/sumColumnWidths'
// 适用门店选择弹窗与廣告推薦系統共用同一份实现：复制它等于养两套门店筛选/分页/排序口径
import StorePickerModal from '@/pages/GroupPurchase/FlashSaleRegister/StorePickerModal'
// 售卖标签配置抽屉：三条业务线共用一份，channel 决定取词频道（团购=3）
import SaleTagConfigDrawer from '@/pages/_shared/sale-tag/SaleTagConfigDrawer'
import { SALE_TAG_CHANNEL } from '@/api/productSaleTag'
import {
  GB_LISTED, GB_PRODUCT_TYPES, GB_SALE_STATUSES,
  groupbuyProductApi, groupbuyProductCategoryApi,
} from '@/api/groupbuyProduct'
import type { GroupbuyProductCategoryNode, GroupbuyProductRow } from '@/api/groupbuyProduct'
import type { ProductQuery } from '@/api/productAdmin'

const { RangePicker } = DatePicker

/** 分类树 → Select 选项（只允许选到末级以外任意层，源系统按子树命中） */
function toCategoryOptions(nodes: GroupbuyProductCategoryNode[], depth = 0): Array<{ value: string; label: string }> {
  return nodes.flatMap(node => [
    { value: node.categoryCode, label: `${'　'.repeat(depth)}${node.categoryName}` },
    ...(node.children ? toCategoryOptions(node.children, depth + 1) : []),
  ])
}

const TYPE_LABEL_KEY: Record<string, string> = Object.fromEntries(
  GB_PRODUCT_TYPES.map(item => [item.value, item.labelKey]),
)
const SALE_STATUS_LABEL_KEY: Record<string, string> = Object.fromEntries(
  GB_SALE_STATUSES.map(item => [item.value, item.labelKey]),
)

export default function GroupbuyProductList() {
  const { t } = useTranslation('groupbuyAdmin')
  const navigate = useNavigate()
  const [form] = Form.useForm()
  const [loading, setLoading] = useState(false)
  const [rows, setRows] = useState<GroupbuyProductRow[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [size, setSize] = useState(10)
  const [filters, setFilters] = useState<ProductQuery>({})
  const [categoryOptions, setCategoryOptions] = useState<Array<{ value: string; label: string }>>([])
  const [pickerProduct, setPickerProduct] = useState<GroupbuyProductRow['product'] | null>(null)
  const [tagProduct, setTagProduct] = useState<GroupbuyProductRow['product'] | null>(null)

  const loadData = useCallback(async () => {
    setLoading(true)
    try {
      const result = await groupbuyProductApi.list({ ...filters, page, size })
      setRows(result.records)
      setTotal(result.total)
    } catch {
      message.error(t('common:queryFailed'))
    } finally {
      setLoading(false)
    }
  }, [filters, page, size, t])

  useEffect(() => { void loadData() }, [loadData])

  useEffect(() => {
    void (async () => {
      try {
        setCategoryOptions(toCategoryOptions(await groupbuyProductCategoryApi.list({ includeDisabled: false })))
      } catch {
        // 分类下拉取不到不拦列表加载，筛选项留空即可
      }
    })()
  }, [])

  const handleSearch = () => {
    const values = form.getFieldsValue()
    const [from, to] = values.saleDate ?? []
    setFilters({
      keyword: values.keyword?.trim() || undefined,
      categoryCode: values.categoryCode || undefined,
      listed: values.listed ?? undefined,
      saleStatus: values.saleStatus || undefined,
      saleDateFrom: from ? from.format('YYYY-MM-DD') : undefined,
      saleDateTo: to ? to.format('YYYY-MM-DD') : undefined,
    })
    setPage(1)
  }

  const handleReset = () => {
    form.resetFields()
    setFilters({})
    setPage(1)
  }

  const handleTableChange = handleTableChangeFactory(setPage, setSize)

  const handleToggleListed = async (record: GroupbuyProductRow) => {
    const next = record.product.enabled === GB_LISTED.ON ? GB_LISTED.OFF : GB_LISTED.ON
    const listing = next === GB_LISTED.ON
    try {
      await groupbuyProductApi.setListed(record.product.id, next)
      message.success(listing ? t('productListed') : t('productUnlisted'))
      void loadData()
    } catch (error) {
      message.error(error instanceof Error ? error.message : t('common:operationFailed'))
    }
  }

  const handleCopy = (record: GroupbuyProductRow) => {
    Modal.confirm({
      className: 'custom-confirm-modal',
      // 中性确认（不是破坏性操作）：用无 --danger 的规范图标，保持与删除弹窗同一视觉体系
      icon: <div className="confirm-icon-wrapper"><span className="confirm-icon-text">!</span></div>,
      title: t('confirmCopy'),
      content: t('confirmCopyProduct', { name: record.product.productName }),
      okText: t('common:confirm'),
      cancelText: t('common:cancel'),
      onOk: async () => {
        try {
          await groupbuyProductApi.copy(record.product.id)
          message.success(t('productCopied'))
          void loadData()
        } catch (error) {
          message.error(error instanceof Error ? error.message : t('common:operationFailed'))
        }
      },
    })
  }

  const handleDelete = (record: GroupbuyProductRow) => {
    Modal.confirm({
      className: 'custom-confirm-modal',
      icon: <div className="confirm-icon-wrapper confirm-icon-wrapper--danger"><span className="confirm-icon-text">!</span></div>,
      title: t('confirmDelete'),
      content: t('confirmDeleteProduct', { name: record.product.productName }),
      okText: t('common:confirm'),
      cancelText: t('common:cancel'),
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          await groupbuyProductApi.remove(record.product.id)
          message.success(t('deleted'))
          void loadData()
        } catch (error) {
          message.error(error instanceof Error ? error.message : t('common:operationFailed'))
        }
      },
    })
  }

  const handleBindStores = async (storeIds: number[]) => {
    if (!pickerProduct) return
    try {
      await groupbuyProductApi.bindStores(pickerProduct.id, storeIds)
      message.success(t('storesBound'))
      setPickerProduct(null)
      void loadData()
    } catch (error) {
      message.error(error instanceof Error ? error.message : t('common:operationFailed'))
    }
  }

  const money = (value?: number | null) => (value == null ? '-' : Number(value).toFixed(2))

  const handleExport = () => {
    if (!rows.length) {
      message.warning(t('common:noDataToExport'))
      return
    }
    exportToCSV(`${t('productTitle')}_${new Date().toISOString().slice(0, 10)}`, [
      { title: t('colProductCode'), dataIndex: ['product', 'productCode'] },
      { title: t('colProductName'), dataIndex: ['product', 'productName'] },
      { title: t('colProductType'), dataIndex: ['product', 'productType'] },
      { title: t('colProductCategory'), dataIndex: ['product', 'categoryName'] },
      { title: t('colListed'), dataIndex: ['product', 'enabled'] },
      { title: t('colSalePeriod'), dataIndex: ['product', 'saleStartDate'] },
      { title: t('colSpecCount'), dataIndex: ['product', 'specCount'] },
      { title: t('colTotalStock'), dataIndex: ['product', 'totalStock'] },
      { title: t('colRemainingStock'), dataIndex: ['product', 'remainingStock'] },
      { title: t('colDailyStock'), dataIndex: ['product', 'dailyStock'] },
      { title: t('colOriginPrice'), dataIndex: ['product', 'originPrice'] },
      { title: t('colCostPrice'), dataIndex: ['product', 'costPrice'] },
      { title: t('colPrice'), dataIndex: ['product', 'price'] },
      { title: t('colPointsDeduction'), dataIndex: ['pointsTemplateName'] },
      { title: t('colCommission'), dataIndex: ['product', 'commissionConfig'] },
      { title: t('colTags'), dataIndex: 'tagNames', render: (v: unknown) => (Array.isArray(v) ? v.join('、') : '') },
      { title: t('colGroups'), dataIndex: ['product', 'groupName'] },
    ], rows)
    message.success(t('common:exportSuccess'))
  }

  const columns: TableColumnsType<GroupbuyProductRow> = [
    {
      title: t('colProductInfo'), key: 'product', width: 260, fixed: 'left',
      render: (_, record) => (
        <div>
          <div style={{ fontWeight: 600 }}>{record.product.productName}</div>
          <div style={{ fontSize: 12, color: 'var(--text-3)' }}>{record.product.productCode}</div>
        </div>
      ),
    },
    {
      title: t('colProductType'), key: 'productType', width: 120,
      render: (_, record) => {
        const key = TYPE_LABEL_KEY[record.product.productType ?? '']
        return key ? t(key) : (record.product.productType ?? '-')
      },
    },
    { title: t('colProductCategory'), key: 'category', width: 140, render: (_, r) => r.product.categoryName || '-' },
    {
      title: t('colListed'), key: 'enabled', width: 100,
      render: (_, record) => (
        <Tag color={record.product.enabled === GB_LISTED.ON ? 'green' : 'default'}>
          {record.product.enabled === GB_LISTED.ON ? t('listedOn') : t('listedOff')}
        </Tag>
      ),
    },
    {
      title: t('colSalePeriod'), key: 'salePeriod', width: 200,
      render: (_, record) => (record.product.saleStartDate || record.product.saleEndDate)
        ? `${record.product.saleStartDate ?? '-'} ~ ${record.product.saleEndDate ?? '-'}`
        : '-',
    },
    { title: t('colSpecCount'), key: 'specCount', width: 100, align: 'center', render: (_, r) => r.product.specCount ?? '-' },
    {
      title: t('colTotalStock'), key: 'totalStock', width: 150, align: 'right',
      render: (_, r) => `${r.product.totalStock ?? '-'} / ${r.product.remainingStock ?? '-'}`,
    },
    {
      title: t('colDailyStock'), key: 'dailyStock', width: 150, align: 'right',
      render: (_, r) => `${r.product.dailyStock ?? '-'} / ${r.product.remainingDailyStock ?? '-'}`,
    },
    {
      title: t('colUserSellable'), key: 'userSellable', width: 130,
      render: (_, r) => (r.product.userSellable === 1 ? t('sellableYes') : t('sellableNo')),
    },
    {
      title: t('colSaleStatus'), key: 'saleStatus', width: 120,
      render: (_, record) => {
        const key = SALE_STATUS_LABEL_KEY[record.product.saleStatus ?? '']
        return key ? t(key) : (record.product.saleStatus ?? '-')
      },
    },
    { title: t('colOriginPrice'), key: 'originPrice', width: 110, align: 'right', render: (_, r) => money(r.product.originPrice) },
    { title: t('colCostPrice'), key: 'costPrice', width: 120, align: 'right', render: (_, r) => money(r.product.costPrice) },
    { title: t('colPrice'), key: 'price', width: 110, align: 'right', render: (_, r) => money(r.product.price) },
    {
      title: t('colPointsDeduction'), key: 'points', width: 200,
      render: (_, r) => r.pointsTemplateName || r.product.pointsConfig || '-',
    },
    { title: t('colCommission'), key: 'commission', width: 160, render: (_, r) => r.product.commissionConfig || '-' },
    {
      title: t('colTags'), key: 'tags', width: 200,
      render: (_, record) => record.tagNames.length
        ? <Space size={4} wrap>{record.tagNames.map(name => <Tag key={name}>{name}</Tag>)}</Space>
        : '-',
    },
    {
      title: t('colGroups'), key: 'groups', width: 200,
      render: (_, r) => r.product.groupName || '-',
    },
    {
      title: t('colStores'), key: 'stores', width: 120, align: 'center',
      render: (_, r) => r.product.stores?.length ?? 0,
    },
    { title: t('colUpdatedAt'), key: 'updatedAt', width: 180, render: (_, r) => r.product.updatedAt || '-' },
    {
      title: t('common:action'), key: 'action', width: 380, fixed: 'right',
      render: (_, record) => (
        <Space size={0} split={<span className="action-split">|</span>}>
          <Button type="link" size="small" onClick={() => navigate(`/groupbuy-product-form?id=${record.product.id}`)}>
            {t('common:edit')}
          </Button>
          <Button type="link" size="small" onClick={() => void handleToggleListed(record)}>
            {record.product.enabled === GB_LISTED.ON ? t('unlist') : t('list')}
          </Button>
          <Button type="link" size="small" icon={<ShopOutlined />} onClick={() => setPickerProduct(record.product)}>
            {t('bindStores')}
          </Button>
          <Button type="link" size="small" onClick={() => handleCopy(record)}>{t('copy')}</Button>
          <Button type="link" size="small" icon={<TagsOutlined />} onClick={() => setTagProduct(record.product)}>
            {t('configSaleTags', { defaultValue: '售賣標籤' })}
          </Button>
          <Button type="link" size="small" danger onClick={() => handleDelete(record)}>{t('common:delete')}</Button>
        </Space>
      ),
    },
  ]

  const columnMeta = columns.map(col => ({ key: col.key as string, title: col.title as string }))
  const { configComponent, applyConfig } = useColumnConfig('groupbuy-product-list', columnMeta, [
    { key: 'product', visible: true, locked: 'head' as const },
    { key: 'action', visible: true, locked: 'tail' as const },
  ])
  const appliedColumns = applyConfig(columns) as TableColumnsType<GroupbuyProductRow>

  return (
    <div className="content-area">
      <div className="search-section">
        <Form form={form} layout="inline">
          <Form.Item label={t('colSalePeriod')} name="saleDate">
            <RangePicker />
          </Form.Item>
          <Form.Item label={t('colProductName')} name="keyword">
            <Input placeholder={t('productKeywordPlaceholder')} allowClear />
          </Form.Item>
          <Form.Item label={t('colProductCategory')} name="categoryCode">
            <Select placeholder={t('categoryFilterPlaceholder')} allowClear showSearch optionFilterProp="label"
              style={{ width: 200 }} options={categoryOptions} />
          </Form.Item>
          <Form.Item label={t('colListed')} name="listed">
            <Select placeholder={t('listedFilterPlaceholder')} allowClear style={{ width: 140 }} options={[
              { value: GB_LISTED.ON, label: t('listedOn') },
              { value: GB_LISTED.OFF, label: t('listedOff') },
            ]} />
          </Form.Item>
          <Form.Item label={t('colSaleStatus')} name="saleStatus">
            <Select placeholder={t('saleStatusFilterPlaceholder')} allowClear style={{ width: 150 }} options={
              GB_SALE_STATUSES.map(item => ({ value: item.value, label: t(item.labelKey) }))
            } />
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
          <Button type="primary" icon={<PlusOutlined />} onClick={() => navigate('/groupbuy-product-form')}>{t('addProduct')}</Button>
          {configComponent}
        </div>
      </div>

      <Table
        columns={appliedColumns}
        dataSource={rows}
        rowKey={row => row.product.id}
        loading={loading}
        pagination={createPagination(t, page, size, total)}
        onChange={handleTableChange}
        scroll={{ x: sumColumnWidths(appliedColumns) }}
      />
      <div style={{ marginTop: 8, fontSize: 12, color: 'var(--text-3)' }}>{t('productNote')}</div>

      <StorePickerModal
        open={pickerProduct !== null}
        product={pickerProduct}
        onCancel={() => setPickerProduct(null)}
        onConfirm={handleBindStores}
      />

      <SaleTagConfigDrawer
        open={tagProduct !== null}
        channel={SALE_TAG_CHANNEL.GROUPBUY}
        productId={tagProduct?.id ?? null}
        productName={tagProduct?.productName}
        onClose={() => setTagProduct(null)}
      />
    </div>
  )
}
