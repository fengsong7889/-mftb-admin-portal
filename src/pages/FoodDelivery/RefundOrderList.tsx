/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 退款訂單（外賣到家系統）—— 只读台账
 * 列与筛选照搬源系統「退款訂單」；行操作 查看主訂單 / 查看處理經過（同页详情展开）。
 */
import { useCallback, useEffect, useState } from 'react'
import { Button, DatePicker, Form, Input, Space, Table, Tag, message } from 'antd'
import type { TableColumnsType } from 'antd'
import { SearchOutlined, ReloadOutlined, ExportOutlined } from '@ant-design/icons'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import type { Dayjs } from 'dayjs'
import { useColumnConfig } from '@/hooks/useColumnConfig'
import { exportToCSV } from '@/utils/exportCSV'
import { sumColumnWidths } from './components/sumColumnWidths'
import type { DeliveryRefundItem } from '@/api/delivery'
import { DELIVERY_CHANNEL, REFUND_ARRIVAL, REFUND_TYPE, fetchDeliveryRefunds } from '@/api/delivery'

const { RangePicker } = DatePicker

interface RefundFilters {
  channel?: number
  keyword?: string
  appliedFrom?: string
  appliedTo?: string
}

/**
 * 到家域退款單台账（频道共用）：与訂單列表同一套取数，只多一个频道锚点。
 */
export default function RefundOrderList({ channel = DELIVERY_CHANNEL.FOOD }: { channel?: number } = {}) {
  const { t } = useTranslation('foodDelivery')
  const navigate = useNavigate()
  const viewPrefix = channel === DELIVERY_CHANNEL.MARKET ? 'supermarket' : 'delivery'
  const [form] = Form.useForm()
  const [searchParams] = useSearchParams()
  const [loading, setLoading] = useState(false)
  const [dataSource, setDataSource] = useState<DeliveryRefundItem[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [size, setSize] = useState(10)
  // 订单列表「查看退款」跳过来时带上订单编号作为关键字，直接落到该订单的退款记录
  const [filters, setFilters] = useState<RefundFilters>({
    channel,
    keyword: searchParams.get('keyword') ?? undefined,
  })

  useEffect(() => {
    const preset = searchParams.get('keyword')
    if (preset) form.setFieldsValue({ keyword: preset })
  }, [searchParams, form])

  const loadData = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetchDeliveryRefunds({ page, size, ...filters })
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
    const range = values.appliedRange as [Dayjs | null, Dayjs | null] | undefined
    setFilters({
      channel,
      keyword: values.keyword?.trim() || undefined,
      appliedFrom: range?.[0]?.format('YYYY-MM-DD'),
      appliedTo: range?.[1]?.format('YYYY-MM-DD'),
    })
    setPage(1)
  }

  const handleReset = () => {
    form.resetFields()
    setFilters({ channel })
    setPage(1)
  }

  const handleExport = () => {
    if (!dataSource.length) {
      message.warning(t('common:noDataToExport'))
      return
    }
    const rows = dataSource.map((item, index) => ({ ...item, seq: (page - 1) * size + index + 1 }))
    exportToCSV(`${t('refundOrderTitle')}_${new Date().toISOString().slice(0, 10)}`, [
      { title: t('colSeq'), dataIndex: 'seq' },
      { title: t('colGroupCode'), dataIndex: 'groupCode' },
      { title: t('colGroupName'), dataIndex: 'groupName' },
      { title: t('colStoreCode'), dataIndex: 'storeCode' },
      { title: t('colStoreName'), dataIndex: 'storeName' },
      { title: t('colBizType'), dataIndex: 'channel', render: (v: number) => t(`channel${v}`) },
      { title: t('colOrderNo'), dataIndex: 'orderNo' },
      { title: t('colRefundNo'), dataIndex: 'refundNo' },
      { title: t('colRefundType'), dataIndex: 'refundType', render: (v: number) => t(`refundType${v}`) },
      { title: t('colRefundReason'), dataIndex: 'refundReason' },
      { title: t('colRefundAmount'), dataIndex: 'refundAmount' },
      { title: t('colArrivalStatus'), dataIndex: 'arrivalStatus', render: (v: number) => t(`arrival${v}`) },
      { title: t('colAppliedAt'), dataIndex: 'appliedAt' },
      { title: t('colFinishedAt'), dataIndex: 'finishedAt' },
    ], rows)
    message.success(t('common:exportSuccess'))
  }

  const money = (val: number | undefined) => Number(val ?? 0).toFixed(2)

  const columns: TableColumnsType<DeliveryRefundItem> = [
    { title: t('colSeq'), key: 'seq', width: 70, fixed: 'left', render: (_: unknown, __: DeliveryRefundItem, index: number) => (page - 1) * size + index + 1 },
    { title: t('colGroupCode'), dataIndex: 'groupCode', key: 'groupCode', width: 130, render: (v: string) => v || '-' },
    { title: t('colGroupName'), dataIndex: 'groupName', key: 'groupName', width: 160, render: (v: string) => v || '-' },
    { title: t('colStoreCode'), dataIndex: 'storeCode', key: 'storeCode', width: 130, render: (v: string) => v || '-' },
    { title: t('colStoreName'), dataIndex: 'storeName', key: 'storeName', width: 190, ellipsis: true, render: (v: string) => v || '-' },
    { title: t('colBizType'), dataIndex: 'channel', key: 'channel', width: 120, render: (val: number) => t(`channel${val}`) },
    { title: t('colOrderNo'), dataIndex: 'orderNo', key: 'orderNo', width: 190, render: (v: string) => v || '-' },
    { title: t('colRefundNo'), dataIndex: 'refundNo', key: 'refundNo', width: 190 },
    {
      title: t('colRefundType'), dataIndex: 'refundType', key: 'refundType', width: 120,
      render: (val: number) => <Tag color={val === REFUND_TYPE.FULL ? 'red' : 'orange'}>{t(`refundType${val}`)}</Tag>,
    },
    { title: t('colRefundReason'), dataIndex: 'refundReason', key: 'refundReason', width: 240, ellipsis: true, render: (v: string) => v || '-' },
    { title: t('colRefundAmount'), dataIndex: 'refundAmount', key: 'refundAmount', width: 130, align: 'right', render: money },
    {
      title: t('colArrivalStatus'), dataIndex: 'arrivalStatus', key: 'arrivalStatus', width: 140,
      render: (val: number) => (
        <Tag color={val === REFUND_ARRIVAL.ARRIVED ? 'green' : val === REFUND_ARRIVAL.FAILED ? 'red' : 'processing'}>{t(`arrival${val}`)}</Tag>
      ),
    },
    { title: t('colAppliedAt'), dataIndex: 'appliedAt', key: 'appliedAt', width: 180, render: (v: string) => v || '-' },
    { title: t('colFinishedAt'), dataIndex: 'finishedAt', key: 'finishedAt', width: 180, render: (v: string) => v || '-' },
    {
      title: t('common:action'), key: 'action', width: 200, fixed: 'right',
      render: (_, record) => (
        <Space size={0} split={<span className="action-split">|</span>}>
          <Button type="link" size="small" onClick={() => navigate(`/${viewPrefix}-order-detail?orderNo=${record.orderNo}`)}>{t('viewMainOrder')}</Button>
          <Button type="link" size="small" onClick={() => navigate(`/${viewPrefix}-refund-detail?id=${record.id}`)}>{t('viewProcessLog')}</Button>
        </Space>
      ),
    },
  ]

  const columnMeta = columns.map(col => ({ key: col.key as string, title: col.title as string }))
  const { configComponent, applyConfig } = useColumnConfig(`${viewPrefix}-refund-order`, columnMeta, [
    { key: 'seq', visible: true, locked: 'head' as const },
    { key: 'action', visible: true, locked: 'tail' as const },
  ])
  const appliedColumns = applyConfig(columns) as TableColumnsType<DeliveryRefundItem>

  return (
    <div className="content-area">
      <div className="search-section">
        <Form form={form} layout="inline">
          <Form.Item label={t('searchKeyword')} name="keyword">
            <Input placeholder={t('refundKeywordPlaceholder')} allowClear />
          </Form.Item>
          <Form.Item label={t('colAppliedAt')} name="appliedRange">
            <RangePicker format="YYYY-MM-DD" placeholder={[t('common:startDate'), t('common:endDate')]} allowClear />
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
      <div style={{ marginTop: 8, fontSize: 12, color: 'var(--text-3)' }}>{t('refundNote')}</div>
    </div>
  )
}
