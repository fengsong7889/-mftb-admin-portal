/**
 * 到店業務(團購) - 商品管理
 * <p>
 * 团购商品主数据真源（biz_groupbuy_product）：商品ID由服务端发号（TG+日期+流水），
 * 集团/品牌归属由「適用門店」绑定在服务端反推；商品推广（无敌星星-商品推广）读同一张表。
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Button, Cascader, DatePicker, Form, Input, InputNumber, Modal, Select, Space, Table, Tag, Typography, message } from 'antd'
import type { TableColumnsType, TableProps } from 'antd'
import { ExportOutlined, ImportOutlined, PlusOutlined, ReloadOutlined, SearchOutlined, ShoppingOutlined } from '@ant-design/icons'
import { useTranslation } from 'react-i18next'
import dayjs from 'dayjs'
import { useColumnConfig } from '@/hooks/useColumnConfig'
import {
  createProduct,
  fetchProductCategories,
  fetchProducts,
  updateProduct,
  updateProductStores,
  type GroupbuyCategoryVO,
  type ProductAdminRequest,
  type ProductAdminVO,
} from '@/api/productAdmin'
import { fetchAllMerchantGroups } from '@/api/merchantGroup'
import { fetchStores } from '@/api/store'
import { FLASH_PRODUCT_TYPE_LABEL, FLASH_PRODUCT_TYPE_OPTIONS } from '@/constants/flashSale'
import StorePickerModal from './StorePickerModal'

const LISTED_STATUS_OPTIONS = [
  { label: '上架', value: 'listed' },
  { label: '下架', value: 'unlisted' },
]

const SALE_STATUS_OPTIONS = [
  { label: '未開售', value: 'not_started' },
  { label: '銷售中', value: 'on' },
  { label: '已停售', value: 'off' },
]

const SALE_STATUS_LABEL: Record<string, string> = {
  not_started: '未開售',
  on: '銷售中',
  off: '已停售',
}

const USER_SELLABLE_OPTIONS = [
  { label: '可購買', value: 'yes' },
  { label: '不可購買', value: 'no' },
]

/** 类目级联选项（真源 biz_groupbuy_category，按 parentId 建树，最多三级） */
interface CategoryOption { value: string; label: string; children?: CategoryOption[] }

const buildCategoryOptions = (flat: GroupbuyCategoryVO[]): CategoryOption[] => {
  const byParent = new Map<number, GroupbuyCategoryVO[]>()
  flat.forEach(c => byParent.set(c.parentId, [...(byParent.get(c.parentId) ?? []), c]))
  const toNodes = (parentId: number): CategoryOption[] => (byParent.get(parentId) ?? []).map(c => {
    const children = c.level < 3 ? toNodes(c.id) : []
    return { value: c.categoryCode, label: c.categoryName, ...(children.length > 0 ? { children } : {}) }
  })
  return toNodes(0)
}

const FORM_SECTION_STYLE = {
  background: 'var(--surface-2)', border: '1px solid var(--border-3)',
  borderRadius: 8, padding: '16px 20px', marginBottom: 16,
}

const FORM_SECTION_TITLE_STYLE = {
  fontSize: 15, fontWeight: 600, color: 'var(--text-1)', marginBottom: 16,
}

const unitSuffix = (unit: string) => <span style={{ color: 'var(--text-3)', fontSize: 12 }}>{unit}</span>

const matchesIdOrName = (input: string, option?: { label?: unknown; value?: unknown }) => {
  const keyword = input.toLowerCase()
  return String(option?.label ?? '').toLowerCase().includes(keyword)
    || String(option?.value ?? '').toLowerCase().includes(keyword)
}

const formatPrice = (value?: number | null) => value == null
  ? '-'
  : Number(value).toLocaleString('en-US', { maximumFractionDigits: 2 })

const storeNamesOf = (record: ProductAdminVO) => (record.stores ?? []).map(s => s.storeName).join('、')

const getSortValue = (record: ProductAdminVO, key: string): string | number => {
  switch (key) {
    case 'productType': return FLASH_PRODUCT_TYPE_LABEL[record.productType ?? ''] ?? ''
    case 'category': return record.categoryName ?? ''
    case 'listedStatus': return record.enabled ?? -1
    case 'saleTime': return record.saleStartDate ?? ''
    case 'spec': return record.specCount ?? 0
    case 'stockSummary': return record.totalStock ?? -1
    case 'dailyStockSummary': return record.dailyStock ?? -1
    case 'userSellable': return record.userSellable ?? -1
    case 'saleStatus': return record.saleStatus ?? ''
    case 'originalPrice': return record.originPrice ?? -1
    case 'costPrice': return record.costPrice ?? -1
    case 'salePrice': return record.price ?? -1
    case 'pointsConfig': return record.pointsConfig ?? ''
    case 'commissionConfig': return record.commissionConfig ?? ''
    case 'groupName': return record.groupName ?? ''
    case 'storeNames': return storeNamesOf(record)
    default: return ''
  }
}

/** 查询表单值 → 列表接口参数（销售日期按区间重叠过滤，类目取叶子编码） */
const toQueryParams = (values: Record<string, unknown>, page: number, pageSize: number) => {
  const range = values.saleDateRange as [dayjs.Dayjs, dayjs.Dayjs] | undefined
  const categoryIds = values.categoryIds as string[] | undefined
  return {
    groupCode: (values.groupCode as string) || undefined,
    storeCode: (values.storeCode as string) || undefined,
    keyword: (values.productKeyword as string) || undefined,
    categoryCode: categoryIds?.length ? categoryIds[categoryIds.length - 1] : undefined,
    listed: values.listedStatus === 'listed' ? 1 : values.listedStatus === 'unlisted' ? 0 : undefined,
    saleStatus: (values.saleStatus as string) || undefined,
    saleDateFrom: range?.[0] ? range[0].format('YYYY-MM-DD') : undefined,
    saleDateTo: range?.[1] ? range[1].format('YYYY-MM-DD') : undefined,
    page,
    size: pageSize,
  }
}

export default function FlashSaleRegister() {
  const { t } = useTranslation()
  const [form] = Form.useForm()
  const [editForm] = Form.useForm()
  const [loading, setLoading] = useState(false)
  const [dataSource, setDataSource] = useState<ProductAdminVO[]>([])
  const [sortState, setSortState] = useState<{ columnKey?: string; order?: 'ascend' | 'descend' | null }>({})
  const [pagination, setPagination] = useState({ current: 1, pageSize: 10, total: 0 })
  const [editVisible, setEditVisible] = useState(false)
  const [editing, setEditing] = useState<ProductAdminVO | null>(null)
  const [saving, setSaving] = useState(false)
  const [groupOptions, setGroupOptions] = useState<Array<{ label: string; value: string }>>([])
  const [storeOptions, setStoreOptions] = useState<Array<{ label: string; value: string }>>([])
  const [categoryOptions, setCategoryOptions] = useState<CategoryOption[]>([])
  const [pickerOpen, setPickerOpen] = useState(false)
  const [pickerProduct, setPickerProduct] = useState<ProductAdminVO | null>(null)

  /** 加载列表 */
  const fetchList = useCallback(async (page = 1, pageSize = 10) => {
    setLoading(true)
    try {
      const res = await fetchProducts(toQueryParams(form.getFieldsValue(), page, pageSize))
      setDataSource(res.records ?? [])
      setPagination({ current: page, pageSize, total: res.total ?? 0 })
    } catch (err) {
      message.error(err instanceof Error && err.message ? err.message : t('common.loadFailed'))
    } finally {
      setLoading(false)
    }
  }, [form, t])

  // 集团/门店/类目候选接真实主数据（与商品推广、门店管理同口径）
  useEffect(() => {
    fetchList(1, pagination.pageSize)
    fetchAllMerchantGroups()
      .then(list => setGroupOptions((list ?? []).map(g => ({ label: `${g.groupName}（${g.groupCode}）`, value: g.groupCode }))))
      .catch(() => setGroupOptions([]))
    fetchStores({ page: 1, size: 500 })
      .then(res => setStoreOptions((res.records ?? []).map(s => ({ label: `${s.storeName}（${s.storeCode}）`, value: s.storeCode }))))
      .catch(() => setStoreOptions([]))
    fetchProductCategories()
      .then(list => setCategoryOptions(buildCategoryOptions(list)))
      .catch(() => setCategoryOptions([]))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /** 表格分頁 / 當前頁排序變化 */
  const onTableChange: TableProps<ProductAdminVO>['onChange'] = (pag, _filters, sorter) => {
    const nextSorter = Array.isArray(sorter) ? sorter[0] : sorter
    setSortState({
      columnKey: nextSorter?.columnKey == null ? undefined : String(nextSorter.columnKey),
      order: nextSorter?.order,
    })
    if (pag.current !== pagination.current || pag.pageSize !== pagination.pageSize) {
      fetchList(pag.current ?? 1, pag.pageSize ?? 10)
    }
  }

  const sortedData = useMemo(() => {
    const { columnKey, order } = sortState
    if (!columnKey || !order) return dataSource
    const sorted = [...dataSource].sort((a, b) => {
      const av = getSortValue(a, columnKey)
      const bv = getSortValue(b, columnKey)
      if (typeof av === 'number' && typeof bv === 'number') return av - bv
      return String(av).localeCompare(String(bv), 'zh-Hant')
    })
    return order === 'descend' ? sorted.reverse() : sorted
  }, [dataSource, sortState])

  /** 查询 */
  const handleSearch = () => {
    fetchList(1, pagination.pageSize)
  }

  /** 打开新增弹窗：商品ID由服务端发号，表单只留占位 */
  const handleOpenCreate = () => {
    setEditing(null)
    editForm.resetFields()
    setEditVisible(true)
  }

  /** 打开编辑弹窗：回显全部主数据字段，商品ID只读 */
  const handleOpenEdit = (record: ProductAdminVO) => {
    setEditing(record)
    editForm.setFieldsValue({
      productCode: record.productCode,
      productName: record.productName,
      image: record.image ?? undefined,
      productType: record.productType ?? undefined,
      listedStatus: record.enabled === 1 ? 'listed' : 'unlisted',
      saleStatus: record.saleStatus ?? undefined,
      userSellable: record.userSellable === 0 ? 'no' : 'yes',
      saleDateRange: record.saleStartDate && record.saleEndDate
        ? [dayjs(record.saleStartDate), dayjs(record.saleEndDate)] : undefined,
      specCount: record.specCount ?? undefined,
      totalStock: record.totalStock ?? undefined,
      remainingStock: record.remainingStock ?? undefined,
      dailyStock: record.dailyStock ?? undefined,
      remainingDailyStock: record.remainingDailyStock ?? undefined,
      originPrice: record.originPrice ?? undefined,
      costPrice: record.costPrice ?? undefined,
      price: record.price ?? undefined,
      pointsConfig: record.pointsConfig ?? undefined,
      commissionConfig: record.commissionConfig ?? undefined,
    })
    setEditVisible(true)
  }

  /** 保存：请求体不带 productCode/集团/品牌，归属由服务端裁决 */
  const handleSave = async () => {
    let values: Record<string, unknown>
    try {
      values = await editForm.validateFields()
    } catch {
      return
    }
    const range = values.saleDateRange as [dayjs.Dayjs, dayjs.Dayjs] | undefined
    const categoryIds = values.categoryIds as string[] | undefined
    const req: ProductAdminRequest = {
      productName: values.productName as string,
      image: (values.image as string) || null,
      productType: (values.productType as string) || null,
      categoryCode: categoryIds?.length ? categoryIds[categoryIds.length - 1] : (editing?.categoryCode ?? null),
      categoryName: categoryIds?.length ? ((editForm.getFieldValue('categoryName') as string) ?? null) : (editing?.categoryName ?? null),
      enabled: values.listedStatus === 'unlisted' ? 0 : 1,
      saleStartDate: range?.[0] ? range[0].format('YYYY-MM-DD') : null,
      saleEndDate: range?.[1] ? range[1].format('YYYY-MM-DD') : null,
      specCount: (values.specCount as number) ?? 1,
      totalStock: (values.totalStock as number) ?? null,
      remainingStock: (values.remainingStock as number) ?? null,
      dailyStock: (values.dailyStock as number) ?? null,
      remainingDailyStock: (values.remainingDailyStock as number) ?? null,
      userSellable: values.userSellable === 'no' ? 0 : 1,
      saleStatus: (values.saleStatus as string) || 'on',
      originPrice: (values.originPrice as number) ?? null,
      costPrice: (values.costPrice as number) ?? null,
      price: values.price as number,
      pointsConfig: (values.pointsConfig as string) || null,
      commissionConfig: (values.commissionConfig as string) || null,
    }
    setSaving(true)
    try {
      if (editing) {
        await updateProduct(editing.id, req)
        message.success('已更新')
      } else {
        const created = await createProduct(req)
        message.success(`新增成功，商品ID：${created.productCode}`)
      }
      setEditVisible(false)
      fetchList(pagination.current, pagination.pageSize)
    } catch (err) {
      message.error(err instanceof Error && err.message ? err.message : '保存失敗')
    } finally {
      setSaving(false)
    }
  }

  /** 适用门店确认：整批替换绑定，集团/品牌由服务端反推 */
  const handlePickerConfirm = async (storeIds: number[]) => {
    if (!pickerProduct) return
    try {
      await updateProductStores(pickerProduct.id, storeIds)
      message.success(storeIds.length > 0 ? `可售門店已更新（${storeIds.length} 家）` : '可售門店已清空')
      setPickerOpen(false)
      fetchList(pagination.current, pagination.pageSize)
    } catch (err) {
      message.error(err instanceof Error && err.message ? err.message : '可售門店更新失敗')
    }
  }

  /** 列配置元数据 */
  const columnMeta = useMemo(() => [
    { key: 'rank', title: '序號' },
    { key: 'productInfo', title: '商品信息' },
    { key: 'productType', title: '商品類型' },
    { key: 'category', title: '商品類目' },
    { key: 'listedStatus', title: '上架狀態' },
    { key: 'saleTime', title: '銷售時間' },
    { key: 'spec', title: '規格標籤' },
    { key: 'stockSummary', title: '總庫存/剩餘庫存(份)' },
    { key: 'dailyStockSummary', title: '每日庫存/剩餘每日庫存(份)' },
    { key: 'userSellable', title: '用戶側可售狀態' },
    { key: 'saleStatus', title: '銷售狀態' },
    { key: 'originalPrice', title: '原價($)' },
    { key: 'costPrice', title: '供貨成本價($)' },
    { key: 'salePrice', title: '銷售價($)' },
    { key: 'pointsConfig', title: '積分抵扣配置' },
    { key: 'commissionConfig', title: '商品佣金配置' },
    { key: 'groupName', title: '可售集團' },
    { key: 'storeNames', title: '適用門店' },
    { key: 'action', title: '操作' },
  ], [])

  const { configComponent, applyConfig } = useColumnConfig('flash-sale-register', columnMeta, [
    { key: 'rank', visible: true, locked: 'head' as const },
    { key: 'productInfo', visible: true, locked: 'head' as const },
    { key: 'action', visible: true, locked: 'tail' as const },
  ])

  /** 表格列定义 */
  const columns: TableColumnsType<ProductAdminVO> = [
    {
      title: '序號',
      key: 'rank',
      width: 60,
      fixed: 'left',
      render: (_: unknown, __: ProductAdminVO, index: number) =>
        ((pagination.current ?? 1) - 1) * pagination.pageSize + index + 1,
    },
    {
      title: '商品信息',
      dataIndex: 'productName',
      key: 'productInfo',
      width: 280,
      fixed: 'left',
      render: (_: unknown, record: ProductAdminVO) => (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          {record.image ? (
            <img src={record.image} alt={record.productName ?? ''}
              style={{ width: 48, height: 48, objectFit: 'cover', borderRadius: 6, flexShrink: 0 }} />
          ) : (
            <div style={{ width: 48, height: 48, borderRadius: 6, flexShrink: 0, display: 'flex',
              alignItems: 'center', justifyContent: 'center', background: 'var(--surface-2)', color: 'var(--text-3)' }}>
              <ShoppingOutlined />
            </div>
          )}
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 500, color: 'var(--text-1)', marginBottom: 2,
              overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {record.productName || '-'}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 4, color: 'var(--text-3)', fontSize: 12 }}>
              <span>ID: {record.productCode}</span>
              <Typography.Text copyable={{ text: record.productCode, tooltips: ['複製', '已複製'] }} style={{ fontSize: 12 }} />
            </div>
          </div>
        </div>
      ),
    },
    {
      title: '商品類型', dataIndex: 'productType', key: 'productType', width: 110, sorter: true,
      render: (val?: string | null) => val ? (FLASH_PRODUCT_TYPE_LABEL[val] ?? val) : '-',
    },
    {
      title: '商品類目', dataIndex: 'categoryName', key: 'category', width: 180, sorter: true, ellipsis: true,
      render: (val?: string | null) => val || '-',
    },
    {
      title: '上架狀態', dataIndex: 'enabled', key: 'listedStatus', width: 100, sorter: true,
      render: (val?: number | null) => val === 1
        ? <Tag color="green">已上架</Tag>
        : val === 0 ? <Tag>已下架</Tag> : '-',
    },
    {
      title: '銷售時間', dataIndex: 'saleStartDate', key: 'saleTime', width: 180, sorter: true,
      render: (_: unknown, record: ProductAdminVO) => {
        if (!record.saleStartDate && !record.saleEndDate) return '-'
        return `${record.saleStartDate ?? ''}~${record.saleEndDate || '長期有效'}`
      },
    },
    {
      title: '規格標籤', dataIndex: 'specCount', key: 'spec', width: 150, sorter: true,
      render: (val?: number | null) => {
        if (val == null) return '-'
        if (val <= 1) return <Tag>【單規格】</Tag>
        return <Tag color="orange">【多規格（{val}個）】</Tag>
      },
    },
    {
      title: '總庫存/剩餘庫存(份)', key: 'stockSummary', width: 150, sorter: true, align: 'right',
      render: (_: unknown, record: ProductAdminVO) => {
        if (record.totalStock == null && record.remainingStock == null) return '-'
        return (
          <div>
            <div>{record.totalStock ?? '-'}/{record.remainingStock ?? '-'}</div>
            {(record.specCount ?? 0) > 1 && <div style={{ fontSize: 12, color: 'var(--text-3)' }}>所有規格合計</div>}
          </div>
        )
      },
    },
    {
      title: '每日庫存/剩餘每日庫存(份)', key: 'dailyStockSummary', width: 170, sorter: true, align: 'right',
      render: (_: unknown, record: ProductAdminVO) => {
        if (record.dailyStock == null && record.remainingDailyStock == null) return '-'
        return (
          <div>
            <div>{record.dailyStock ?? '-'}/{record.remainingDailyStock ?? '-'}</div>
            {(record.specCount ?? 0) > 1 && <div style={{ fontSize: 12, color: 'var(--text-3)' }}>所有規格合計</div>}
          </div>
        )
      },
    },
    {
      title: '用戶側可售狀態', dataIndex: 'userSellable', key: 'userSellable', width: 130, sorter: true,
      render: (val?: number | null) => val == null ? '-' : val === 1 ? <Tag color="green">可購買</Tag> : <Tag>不可購買</Tag>,
    },
    {
      title: '銷售狀態', dataIndex: 'saleStatus', key: 'saleStatus', width: 100, sorter: true,
      render: (val?: string | null) => {
        if (!val) return '-'
        const color = val === 'on' ? 'green' : val === 'not_started' ? 'blue' : 'default'
        return <Tag color={color}>{SALE_STATUS_LABEL[val] ?? val}</Tag>
      },
    },
    {
      title: '原價($)', dataIndex: 'originPrice', key: 'originalPrice', width: 100, sorter: true, align: 'right',
      render: (val?: number | null) => formatPrice(val),
    },
    {
      title: '供貨成本價($)', dataIndex: 'costPrice', key: 'costPrice', width: 130, sorter: true, align: 'right',
      render: (val?: number | null) => formatPrice(val),
    },
    {
      title: '銷售價($)', dataIndex: 'price', key: 'salePrice', width: 120, sorter: true, align: 'right',
      render: (val?: number | null) => <span style={{ color: 'var(--brand)', fontWeight: 600 }}>{formatPrice(val)}</span>,
    },
    {
      title: '積分抵扣配置', dataIndex: 'pointsConfig', key: 'pointsConfig', width: 140, sorter: true,
      render: (val?: string | null) => val || '-',
    },
    {
      title: '商品佣金配置', dataIndex: 'commissionConfig', key: 'commissionConfig', width: 140, sorter: true,
      render: (val?: string | null) => val || '-',
    },
    {
      title: '可售集團', dataIndex: 'groupName', key: 'groupName', width: 180, sorter: true, ellipsis: true,
      render: (val?: string | null) => val || '-',
    },
    {
      title: '適用門店', key: 'storeNames', width: 220, sorter: true, ellipsis: true,
      render: (_: unknown, record: ProductAdminVO) => {
        const names = storeNamesOf(record)
        return (
          <span style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={names}>
            {names || '-'}
          </span>
        )
      },
    },
    {
      title: '操作', key: 'action', width: 170, fixed: 'right',
      render: (_: unknown, record: ProductAdminVO) => (
        <Space size={0} split={<span className="action-split">|</span>}>
          <Button type="link" size="small" onClick={() => handleOpenEdit(record)}>編輯</Button>
          <Button type="link" size="small" onClick={() => { setPickerProduct(record); setPickerOpen(true) }}>
            適用門店{record.stores?.length ? `（${record.stores.length}）` : ''}
          </Button>
        </Space>
      ),
    },
  ]

  return (
    <div className="content-area">
      {/* 查询区域 */}
      <div className="search-section">
        <Form form={form} layout="vertical" onFinish={handleSearch}
          style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '16px 12px' }}>
          <Form.Item name="groupCode" label="適用集團ID/名稱" style={{ width: '100%' }}>
            <Select placeholder="請選擇集團ID/名稱" allowClear showSearch
              filterOption={(input, option) => matchesIdOrName(input, option)}
              options={groupOptions} style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item name="storeCode" label="適用門店ID/名稱" style={{ width: '100%' }}>
            <Select placeholder="請選擇門店ID/名稱" allowClear showSearch
              filterOption={(input, option) => matchesIdOrName(input, option)}
              options={storeOptions} style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item name="productKeyword" label="商品ID/名稱" style={{ width: '100%' }}>
            <Input placeholder="請輸入商品ID或名稱" allowClear />
          </Form.Item>
          <Form.Item name="categoryIds" label="商品類目" style={{ width: '100%' }}>
            <Cascader placeholder="請選擇類目" allowClear changeOnSelect
              options={categoryOptions} style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item name="listedStatus" label="上架狀態" style={{ width: '100%' }}>
            <Select placeholder="請選擇狀態" allowClear options={LISTED_STATUS_OPTIONS} style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item name="saleStatus" label="銷售狀態" style={{ width: '100%' }}>
            <Select placeholder="請選擇狀態" allowClear options={SALE_STATUS_OPTIONS} style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item name="saleDateRange" label="銷售日期" style={{ width: '100%' }}>
            <DatePicker.RangePicker style={{ width: '100%' }} placeholder={['開始日期', '結束日期']} />
          </Form.Item>
          <Form.Item className="search-actions" style={{ width: '100%' }}>
            <Space>
              <Button type="primary" icon={<SearchOutlined />} htmlType="submit">{t('common.search')}</Button>
              <Button icon={<ReloadOutlined />} onClick={() => { form.resetFields(); fetchList(1, pagination.pageSize) }}>重置</Button>
            </Space>
          </Form.Item>
        </Form>
      </div>

      {/* 操作按钮区域 */}
      <div className="action-section">
        <div className="action-section-left">
          <Button className="btn-import" icon={<ImportOutlined />}
            onClick={() => message.info('商品批量導入模板與發號對接待下一批開放')}>
            批量導入
          </Button>
          <Button className="btn-export" icon={<ExportOutlined />}
            onClick={() => message.info('導出功能開發中...')}>
            導出
          </Button>
        </div>
        <div className="action-section-right">
          <Button type="primary" icon={<PlusOutlined />} onClick={handleOpenCreate}>新增</Button>
          {configComponent}
        </div>
      </div>

      {/* 表格区域 */}
      <Table
        columns={applyConfig(columns)}
        dataSource={sortedData}
        rowKey="id"
        rowSelection={{ fixed: true, onChange: () => undefined }}
        loading={loading}
        pagination={{
          ...pagination,
          showSizeChanger: true,
          showQuickJumper: true,
          showTotal: (count: number) => `共 ${count} 條`,
        }}
        onChange={onTableChange}
        scroll={{ x: 3000 }}
        size="middle"
      />

      {/* 适用门店选择弹窗（整批替换绑定） */}
      <StorePickerModal
        open={pickerOpen}
        product={pickerProduct}
        onCancel={() => setPickerOpen(false)}
        onConfirm={handlePickerConfirm}
      />

      {/* 新增/编辑弹窗 */}
      <Modal
        title={editing ? '編輯商品' : '新增商品'}
        open={editVisible}
        onOk={handleSave}
        confirmLoading={saving}
        onCancel={() => setEditVisible(false)}
        okText="保存"
        cancelText="取消"
        width={960}
        destroyOnClose
      >
        <Form form={editForm} layout="vertical">
          <div style={{ maxHeight: '70vh', overflowY: 'auto', paddingRight: 4 }}>
            {/* 基础信息 */}
            <div style={FORM_SECTION_STYLE}>
              <div style={FORM_SECTION_TITLE_STYLE}>基础信息</div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '0 16px' }}>
                <Form.Item name="productCode" label="商品ID" extra="系統自動生成，不可修改">
                  <Input placeholder="系統自動生成" disabled />
                </Form.Item>
                <Form.Item name="productName" label="商品名稱" rules={[{ required: true, message: '請輸入商品名稱' }]}>
                  <Input placeholder="請輸入商品名稱" allowClear />
                </Form.Item>
                <Form.Item name="image" label="商品圖片">
                  <Input placeholder="請輸入商品圖片地址" allowClear />
                </Form.Item>
                <Form.Item name="productType" label="商品類型">
                  <Select placeholder="請選擇" allowClear options={FLASH_PRODUCT_TYPE_OPTIONS} style={{ width: '100%' }} />
                </Form.Item>
                <Form.Item name="categoryIds" label="商品類目" extra="可選擇任一級類目">
                  <Cascader placeholder="請選擇類目" allowClear changeOnSelect
                    options={categoryOptions} style={{ width: '100%' }}
                    onChange={(_value, opts) => editForm.setFieldValue('categoryName',
                      (opts as Array<{ label?: unknown }>).map(o => o?.label).filter(Boolean).join('/'))} />
                </Form.Item>
                <Form.Item name="listedStatus" label="上架狀態">
                  <Select placeholder="請選擇狀態" allowClear options={LISTED_STATUS_OPTIONS} style={{ width: '100%' }} />
                </Form.Item>
                <Form.Item name="saleStatus" label="銷售狀態">
                  <Select placeholder="請選擇狀態" allowClear options={SALE_STATUS_OPTIONS} style={{ width: '100%' }} />
                </Form.Item>
                <Form.Item name="userSellable" label="用戶側可售狀態">
                  <Select placeholder="請選擇狀態" allowClear options={USER_SELLABLE_OPTIONS} style={{ width: '100%' }} />
                </Form.Item>
              </div>
            </div>

            {/* 销售与库存 */}
            <div style={FORM_SECTION_STYLE}>
              <div style={FORM_SECTION_TITLE_STYLE}>销售与库存</div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '0 16px' }}>
                <Form.Item name="saleDateRange" label="銷售日期" style={{ gridColumn: 'span 2' }}>
                  <DatePicker.RangePicker style={{ width: '100%' }} placeholder={['開始日期', '結束日期']} />
                </Form.Item>
                <Form.Item label="規格標籤" style={{ gridColumn: 'span 2' }}>
                  <Space>
                    <Form.Item name="specCount" noStyle>
                      <InputNumber min={1} precision={0} placeholder="規格數量" style={{ width: 120 }} />
                    </Form.Item>
                    <Form.Item noStyle shouldUpdate>
                      {({ getFieldValue }) => {
                        const count = Number(getFieldValue('specCount') || 1)
                        return count > 1
                          ? <Tag color="orange">【多規格（{count}個）】</Tag>
                          : <Tag>【單規格】</Tag>
                      }}
                    </Form.Item>
                  </Space>
                </Form.Item>
                <Form.Item name="totalStock" label="總庫存">
                  <InputNumber min={0} precision={0} style={{ width: '100%' }} placeholder="總庫存" suffix={unitSuffix('份')} />
                </Form.Item>
                <Form.Item name="remainingStock" label="剩餘庫存">
                  <InputNumber min={0} precision={0} style={{ width: '100%' }} placeholder="剩餘庫存" suffix={unitSuffix('份')} />
                </Form.Item>
                <Form.Item name="dailyStock" label="每日庫存">
                  <InputNumber min={0} precision={0} style={{ width: '100%' }} placeholder="每日庫存" suffix={unitSuffix('份')} />
                </Form.Item>
                <Form.Item name="remainingDailyStock" label="剩餘每日庫存">
                  <InputNumber min={0} precision={0} style={{ width: '100%' }} placeholder="剩餘每日庫存" suffix={unitSuffix('份')} />
                </Form.Item>
              </div>
            </div>

            {/* 价格与配置 */}
            <div style={FORM_SECTION_STYLE}>
              <div style={FORM_SECTION_TITLE_STYLE}>价格与配置</div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '0 16px' }}>
                <Form.Item name="originPrice" label="原價">
                  <InputNumber min={0} style={{ width: '100%' }} placeholder="原價" suffix={unitSuffix('MOP')} />
                </Form.Item>
                <Form.Item name="costPrice" label="供貨成本價">
                  <InputNumber min={0} style={{ width: '100%' }} placeholder="供貨成本價" suffix={unitSuffix('MOP')} />
                </Form.Item>
                <Form.Item name="price" label="銷售價" rules={[{ required: true, message: '請輸入銷售價' }]}>
                  <InputNumber min={0} style={{ width: '100%' }} placeholder="銷售價" suffix={unitSuffix('MOP')} />
                </Form.Item>
                <Form.Item name="pointsConfig" label="積分抵扣配置" style={{ gridColumn: 'span 2' }}>
                  <Input placeholder="請輸入積分抵扣配置" allowClear />
                </Form.Item>
                <Form.Item name="commissionConfig" label="商品佣金配置">
                  <Input placeholder="請輸入商品佣金配置" allowClear />
                </Form.Item>
              </div>
            </div>
          </div>
        </Form>
      </Modal>
    </div>
  )
}
