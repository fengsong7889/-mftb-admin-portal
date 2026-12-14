/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 訂單列表（外賣到家系統）—— 只读台账
 * 筛选与列照搬源系統「訂單列表」；行操作 詳情/查看退款；源系統的「發起退款」属商家端与客服域，
 * 本批按台账口径不提供写操作（见设计文档第十二节）。
 */
import { useCallback, useEffect, useState } from 'react'
import { Button, DatePicker, Form, Input, Select, Space, Table, Tag, message } from 'antd'
import type { TableColumnsType } from 'antd'
import { SearchOutlined, ReloadOutlined, ExportOutlined, EyeOutlined } from '@ant-design/icons'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import type { Dayjs } from 'dayjs'
import { useColumnConfig } from '@/hooks/useColumnConfig'
import { exportToCSV } from '@/utils/exportCSV'
import BrandTag from '@/components/BrandTag'
import RemoteSearchSelect from '@/components/RemoteSearchSelect'
import { fetchMerchantGroupOptions } from '@/api/merchantGroup'
import { fetchStoreOptions } from '@/api/store'
import { sumColumnWidths } from './components/sumColumnWidths'
import type { DeliveryOrderItem } from '@/api/delivery'
import { AFTER_SALE_STATUS, DELIVERY_CHANNEL, ORDER_STATUS, fetchDeliveryOrders } from '@/api/delivery'

const { RangePicker } = DatePicker

interface OrderFilters {
  channel?: number
  orderNo?: string
  orderSeq?: string
  userPhone?: string
  groupKeyword?: string
  storeKeyword?: string
  orderStatus?: number
  afterSaleStatus?: number
  orderedFrom?: string
  orderedTo?: string
}

/**
 * 到家域訂單台账（频道共用）：channel=1 外賣、channel=2 超市，接口根据频道选权限锚点。
 */
export default function OrderList({ channel = DELIVERY_CHANNEL.FOOD }: { channel?: number } = {}) {
  const { t } = useTranslation('foodDelivery')
  const navigate = useNavigate()
  const viewPrefix = channel === DELIVERY_CHANNEL.MARKET ? 'supermarket' : 'delivery'
  const [form] = Form.useForm()
  const [loading, setLoading] = useState(false)
  const [dataSource, setDataSource] = useState<DeliveryOrderItem[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [size, setSize] = useState(10)
  const [filters, setFilters] = useState<OrderFilters>({ channel })

  const loadData = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetchDeliveryOrders({ page, size, ...filters })
      setDataSource(res.records || [])
      setTotal(res.total || 0)
    } catch {
      message.error(t('common:queryFailed'))
    } finally {
      setLoading(false)
    }
  }, [page, size, filters, t])

  useEffect(() => { void loadData() }, [loadData])

  const handleSearch = () => {
    const values = form.getFieldsValue()
    const range = values.orderedRange as [Dayjs | null, Dayjs | null] | undefined
    setFilters({
      channel,
      orderNo: values.orderNo?.trim() || undefined,
      orderSeq: values.orderSeq?.trim() || undefined,
      userPhone: values.userPhone?.trim() || undefined,
      groupKeyword: values.groupKeyword?.trim() || undefined,
      storeKeyword: values.storeKeyword?.trim() || undefined,
      orderStatus: values.orderStatus,
      afterSaleStatus: values.afterSaleStatus,
      orderedFrom: range?.[0]?.format('YYYY-MM-DD'),
      orderedTo: range?.[1]?.format('YYYY-MM-DD'),
    })
    setPage(1)
  }

  const handleReset = () => {
    form.resetFields()
    setFilters({ channel })
    setPage(1)
  }

  const handleDetail = (record: DeliveryOrderItem) => navigate(`/${viewPrefix}-order-detail?id=${record.id}`)
  const handleViewRefund = (record: DeliveryOrderItem) => navigate(`/${viewPrefix}-refund-order?keyword=${encodeURIComponent(record.orderNo)}`)

  const money = (val: number | undefined) => Number(val ?? 0).toFixed(2)

  const handleExport = () => {
    if (!dataSource.length) {
      message.warning(t('common:noDataToExport'))
      return
    }
    const rows = dataSource.map((item, index) => ({ ...item, seq: (page - 1) * size + index + 1 }))
    exportToCSV(`${t('orderListTitle')}_${new Date().toISOString().slice(0, 10)}`, [
      { title: t('colSeq'), dataIndex: 'seq' },
      { title: t('colGroupCode'), dataIndex: 'groupCode' },
      { title: t('colGroupName'), dataIndex: 'groupName' },
      { title: t('colStoreCode'), dataIndex: 'storeCode' },
      { title: t('colStoreName'), dataIndex: 'storeName' },
      { title: t('colOrderNo'), dataIndex: 'orderNo' },
      { title: t('colOrderSeq'), dataIndex: 'orderSeq' },
      { title: t('colPreOrder'), dataIndex: 'preOrder', render: (v: number) => (v === 1 ? t('yes') : t('no')) },
      { title: t('colBizType'), dataIndex: 'channel', render: (v: number) => t(`channel${v}`) },
      { title: t('colOrderedAt'), dataIndex: 'orderedAt' },
      { title: t('colFinishedAt'), dataIndex: 'finishedAt' },
      { title: t('colAmount'), dataIndex: 'amount' },
      { title: t('colMerchantDiscount'), dataIndex: 'merchantDiscount' },
      { title: t('colPlatformDiscount'), dataIndex: 'platformDiscount' },
      { title: t('colDeliveryFee'), dataIndex: 'deliveryFee' },
      { title: t('colFreeDeliveryFee'), dataIndex: 'freeDeliveryFee' },
      { title: t('colDeliveryMode'), dataIndex: 'deliveryMode', render: (v: number) => (v ? t(`deliveryMode${v}`) : '-') },
      { title: t('colReadyOvertime'), dataIndex: 'readyOvertimeMinutes' },
      { title: t('colFinishOvertime'), dataIndex: 'finishOvertimeMinutes' },
      { title: t('colOrderStatus'), dataIndex: 'orderStatus', render: (v: number) => t(`orderStatus${v}`) },
      { title: t('colAfterSaleStatus'), dataIndex: 'afterSaleStatus', render: (v: number) => t(`afterSale${v}`) },
    ], rows)
    message.success(t('common:exportSuccess'))
  }

  const columns: TableColumnsType<DeliveryOrderItem> = [
    { title: t('colSeq'), key: 'seq', width: 70, fixed: 'left', render: (_: unknown, __: DeliveryOrderItem, index: number) => (page - 1) * size + index + 1 },
    { title: t('colGroupCode'), dataIndex: 'groupCode', key: 'groupCode', width: 130, render: (v: string) => v || '-' },
    { title: t('colGroupName'), dataIndex: 'groupName', key: 'groupName', width: 160, render: (v: string) => v || '-' },
    { title: t('colStoreCode'), dataIndex: 'storeCode', key: 'storeCode', width: 130, render: (v: string) => v || '-' },
    { title: t('colStoreName'), dataIndex: 'storeName', key: 'storeName', width: 190, ellipsis: true, render: (v: string) => v || '-' },
    { title: t('colOrderNo'), dataIndex: 'orderNo', key: 'orderNo', width: 190 },
    { title: t('colOrderSeq'), dataIndex: 'orderSeq', key: 'orderSeq', width: 110, render: (v: string) => v || '-' },
    {
      title: t('colPreOrder'), dataIndex: 'preOrder', key: 'preOrder', width: 110,
      render: (val: number) => <Tag color={val === 1 ? 'gold' : 'default'}>{val === 1 ? t('yes') : t('no')}</Tag>,
    },
    {
      title: t('colBrand'), dataIndex: 'brand', key: 'brand', width: 120,
      render: (val: string | undefined) => (val
        ? <Space size={4} wrap>{val.split(',').map(item => item.trim()).filter(Boolean).map(item => <BrandTag key={item} value={item} />)}</Space>
        : '-'),
    },
    { title: t('colBizType'), dataIndex: 'channel', key: 'channel', width: 120, render: (val: number) => t(`channel${val}`) },
    { title: t('colUserPhone'), dataIndex: 'userPhone', key: 'userPhone', width: 150, render: (v: string) => v || '-' },
    { title: t('colOrderedAt'), dataIndex: 'orderedAt', key: 'orderedAt', width: 180, render: (v: string) => v || '-' },
    { title: t('colFinishedAt'), dataIndex: 'finishedAt', key: 'finishedAt', width: 180, render: (v: string) => v || '-' },
    { title: t('colAmount'), dataIndex: 'amount', key: 'amount', width: 120, align: 'right', render: money },
    { title: t('colMerchantDiscount'), dataIndex: 'merchantDiscount', key: 'merchantDiscount', width: 120, align: 'right', render: money },
    { title: t('colPlatformDiscount'), dataIndex: 'platformDiscount', key: 'platformDiscount', width: 120, align: 'right', render: money },
    { title: t('colDeliveryFee'), dataIndex: 'deliveryFee', key: 'deliveryFee', width: 110, align: 'right', render: money },
    { title: t('colFreeDeliveryFee'), dataIndex: 'freeDeliveryFee', key: 'freeDeliveryFee', width: 130, align: 'right', render: money },
    { title: t('colDeliveryMode'), dataIndex: 'deliveryMode', key: 'deliveryMode', width: 130, render: (val: number | undefined) => (val ? t(`deliveryMode${val}`) : '-') },
    { title: t('colDeliveryType'), dataIndex: 'deliveryType', key: 'deliveryType', width: 120, render: (val: number | undefined) => (val ? t(`deliveryType${val}`) : '-') },
    { title: t('colAcceptedAt'), dataIndex: 'acceptedAt', key: 'acceptedAt', width: 180, render: (v: string) => v || '-' },
    { title: t('colReadyAt'), dataIndex: 'readyAt', key: 'readyAt', width: 180, render: (v: string) => v || '-' },
    {
      title: t('colReadyOvertime'), dataIndex: 'readyOvertimeMinutes', key: 'readyOvertimeMinutes', width: 150, align: 'right',
      render: (val: number | undefined) => (val ? <Tag color="red">{val}</Tag> : '0'),
    },
    {
      title: t('colFinishOvertime'), dataIndex: 'finishOvertimeMinutes', key: 'finishOvertimeMinutes', width: 150, align: 'right',
      render: (val: number | undefined) => (val ? <Tag color="red">{val}</Tag> : '0'),
    },
    {
      title: t('colOrderStatus'), dataIndex: 'orderStatus', key: 'orderStatus', width: 120,
      render: (val: number) => (
        <Tag color={val === ORDER_STATUS.FINISHED ? 'green' : val === ORDER_STATUS.CANCELLED ? 'default' : 'processing'}>{t(`orderStatus${val}`)}</Tag>
      ),
    },
    {
      title: t('colAfterSaleStatus'), dataIndex: 'afterSaleStatus', key: 'afterSaleStatus', width: 130,
      render: (val: number) => (
        <Tag color={val === AFTER_SALE_STATUS.REFUNDED ? 'red' : val === AFTER_SALE_STATUS.REFUNDING ? 'orange' : 'default'}>{t(`afterSale${val}`)}</Tag>
      ),
    },
    {
      title: t('common:action'), key: 'action', width: 190, fixed: 'right',
      render: (_, record) => (
        <Space size={0} split={<span className="action-split">|</span>}>
          <Button type="link" size="small" icon={<EyeOutlined />} onClick={() => handleDetail(record)}>{t('viewDetail')}</Button>
          {record.afterSaleStatus !== AFTER_SALE_STATUS.NONE && (
            <Button type="link" size="small" onClick={() => handleViewRefund(record)}>{t('viewRefund')}</Button>
          )}
        </Space>
      ),
    },
  ]

  const columnMeta = columns.map(col => ({ key: col.key as string, title: col.title as string }))
  const { configComponent, applyConfig } = useColumnConfig(`${viewPrefix}-order-list`, columnMeta, [
    { key: 'seq', visible: true, locked: 'head' as const },
    { key: 'action', visible: true, locked: 'tail' as const },
  ])
  const appliedColumns = applyConfig(columns) as TableColumnsType<DeliveryOrderItem>

  return (
    <div className="content-area">
      <div className="search-section">
        <Form form={form} layout="inline">
          <Form.Item label={t('colOrderNo')} name="orderNo">
            <Input placeholder={t('orderNoPlaceholder')} allowClear />
          </Form.Item>
          <Form.Item label={t('colOrderSeq')} name="orderSeq">
            <Input placeholder={t('orderSeqPlaceholder')} allowClear />
          </Form.Item>
          <Form.Item label={t('colUserPhone')} name="userPhone">
            <Input placeholder={t('userPhonePlaceholder')} allowClear />
          </Form.Item>
          <Form.Item label={t('searchGroupIdName')} name="groupKeyword">
            <RemoteSearchSelect
              placeholder={t('groupKeywordPlaceholder')}
              fetchOptions={fetchMerchantGroupOptions}
              style={{ width: '100%' }}
            />
          </Form.Item>
          <Form.Item label={t('searchStoreIdName')} name="storeKeyword">
            <RemoteSearchSelect
              placeholder={t('storeKeywordPlaceholder')}
              fetchOptions={fetchStoreOptions}
              style={{ width: '100%' }}
            />
          </Form.Item>
          <Form.Item label={t('colOrderedAt')} name="orderedRange">
            <RangePicker format="YYYY-MM-DD" placeholder={[t('common:startDate'), t('common:endDate')]} allowClear />
          </Form.Item>
          <Form.Item label={t('colOrderStatus')} name="orderStatus">
            <Select placeholder={t('common:all')} allowClear options={[1, 2, 3, 4].map(value => ({ value, label: t(`orderStatus${value}`) }))} />
          </Form.Item>
          <Form.Item label={t('colAfterSaleStatus')} name="afterSaleStatus">
            <Select placeholder={t('common:all')} allowClear options={[0, 1, 2, 3].map(value => ({ value, label: t(`afterSale${value}`) }))} />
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
        <div className="action-section-right">{configComponent}</div>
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
      <div style={{ marginTop: 8, fontSize: 12, color: 'var(--text-3)' }}>{t('orderNote')}</div>
    </div>
  )
}
