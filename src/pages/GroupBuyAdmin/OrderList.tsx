/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 團購訂單 — 團購到店系統（商家中台批次 3C）
 * <p>只读台账：列照搬采集档案，状态与金额一律来自交易侧，本页面不提供任何改单入口。
 * <p>统计卡片取数与列表共用一份 filters（后端同一条件构造函数），改条件后卡片与表格同时变——
 * 单独发一次不带条件的统计请求就是 §E.8 禁止的那种「先看到全量数字」的假象。
 */
import { useCallback, useEffect, useState } from 'react'
import { Button, DatePicker, Form, Input, Select, Space, Table, Tag, Typography, message } from 'antd'
import type { TableColumnsType } from 'antd'
import {
  SearchOutlined, ReloadOutlined, ExportOutlined, EyeOutlined,
  PayCircleOutlined, WalletOutlined, GiftOutlined, ProfileOutlined,
} from '@ant-design/icons'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import type { Dayjs } from 'dayjs'
import { useColumnConfig } from '@/hooks/useColumnConfig'
import { exportToCSV } from '@/utils/exportCSV'
import BrandTag from '@/components/BrandTag'
import StatCards from './components/StatCards'
import type { GroupbuyStatItem } from './components/StatCards'
import { sumColumnWidths } from './components/sumColumnWidths'
import { GB_ACTIVITY_TYPES, GB_ORDER_STATUS, fetchGroupbuyOrders } from '@/api/groupbuyOrder'
import type { GroupbuyLedgerPage, GroupbuyOrderQuery, GroupbuyOrderRecord } from '@/api/groupbuyOrder'

const { RangePicker } = DatePicker
const { Text } = Typography

/** 状态下拉选项：labelKey 走 groupbuyAdmin 命名空间 */
const STATUS_OPTIONS = GB_ORDER_STATUS.map(item => ({ value: item.value, labelKey: item.labelKey }))
const ACTIVITY_OPTIONS = GB_ACTIVITY_TYPES.map(item => ({ value: item.value, labelKey: item.labelKey }))

export default function GroupbuyOrderList() {
  const { t } = useTranslation('groupbuyAdmin')
  const navigate = useNavigate()
  const [form] = Form.useForm()
  const [loading, setLoading] = useState(false)
  const [rows, setRows] = useState<GroupbuyOrderRecord[]>([])
  const [total, setTotal] = useState(0)
  const [stats, setStats] = useState<Record<string, number>>({})
  const [page, setPage] = useState(1)
  const [size, setSize] = useState(10)
  const [filters, setFilters] = useState<GroupbuyOrderQuery>({})

  const loadData = useCallback(async () => {
    setLoading(true)
    try {
      const res: GroupbuyLedgerPage<GroupbuyOrderRecord> = await fetchGroupbuyOrders({ ...filters, page, pageSize: size })
      setRows(res.records || [])
      setTotal(res.total || 0)
      setStats(res.stats || {})
    } catch {
      message.error(t('common:queryFailed'))
    } finally {
      setLoading(false)
    }
  }, [filters, page, size, t])

  useEffect(() => { void loadData() }, [loadData])

  const handleSearch = () => {
    const values = form.getFieldsValue()
    const range = values.orderedRange as [Dayjs | null, Dayjs | null] | undefined
    setFilters({
      orderNo: values.orderNo?.trim() || undefined,
      product: values.product?.trim() || undefined,
      verifyCode: values.verifyCode?.trim() || undefined,
      groupName: values.groupName?.trim() || undefined,
      orderStatus: values.orderStatus,
      activityType: values.activityType,
      payChannel: values.payChannel?.trim() || undefined,
      dateFrom: range?.[0]?.format('YYYY-MM-DD'),
      dateTo: range?.[1]?.format('YYYY-MM-DD'),
    })
    setPage(1)
  }

  const handleReset = () => {
    form.resetFields()
    setFilters({})
    setPage(1)
  }

  const money = (val?: number) => Number(val ?? 0).toFixed(2)
  const statusLabel = (value?: number) =>
    GB_ORDER_STATUS.find(item => item.value === value)?.labelKey ? t(GB_ORDER_STATUS.find(item => item.value === value)!.labelKey) : '-'
  const statusColor = (value?: number) => {
    if (value === 3) return 'green'
    if (value === 4 || value === 5) return 'red'
    if (value === 6) return 'default'
    if (value === 2) return 'blue'
    return 'orange'
  }

  const statItems: GroupbuyStatItem[] = [
    { icon: <ProfileOutlined />, tone: 'brand', value: Number(stats.orderCount ?? 0), label: t('statOrderCount'), hint: t('statOrderCountHint') },
    { icon: <PayCircleOutlined />, tone: 'info', value: money(Number(stats.orderAmount ?? 0)), label: t('statOrderAmount'), hint: t('statOrderAmountHint') },
    { icon: <WalletOutlined />, tone: 'success', value: money(Number(stats.userPaid ?? 0)), label: t('statUserPaid'), hint: t('statUserPaidHint') },
    { icon: <GiftOutlined />, tone: 'warning', value: money(Number(stats.subsidyAmount ?? 0)), label: t('statSubsidy'), hint: t('statSubsidyHint') },
  ]

  const columns: TableColumnsType<GroupbuyOrderRecord & { seq: number }> = [
    { title: t('colSeq'), dataIndex: 'seq', key: 'seq', width: 70, fixed: 'left' },
    {
      title: t('colOrderNo'), dataIndex: 'orderNo', key: 'orderNo', width: 190, fixed: 'left',
      render: (val: string, record) => (
        <Button type="link" size="small" style={{ padding: 0 }} onClick={() => navigate(`/groupbuy-order-detail?id=${record.id}`)}>
          {val}
        </Button>
      ),
    },
    { title: t('colProductName'), dataIndex: 'productName', key: 'productName', width: 200, render: (v: string) => v || '-' },
    { title: t('colProductCode'), dataIndex: 'productCode', key: 'productCode', width: 150, render: (v: string) => v || '-' },
    { title: t('colProductType'), dataIndex: 'productType', key: 'productType', width: 110, render: (v: string) => v || '-' },
    { title: t('colProductCategory'), dataIndex: 'categoryName', key: 'categoryName', width: 130, render: (v: string) => v || '-' },
    { title: t('colGroups'), dataIndex: 'groupName', key: 'groupName', width: 170, render: (v: string) => v || '-' },
    {
      title: t('colBrand'), dataIndex: 'brand', key: 'brand', width: 110,
      render: (val?: string) => (val ? <BrandTag value={val} /> : '-'),
    },
    { title: t('colSalePlatform'), dataIndex: 'salePlatform', key: 'salePlatform', width: 130, render: (v: string) => v || '-' },
    { title: t('colPayChannel'), dataIndex: 'payChannel', key: 'payChannel', width: 130, render: (v: string) => v || '-' },
    { title: t('colUserNickname'), dataIndex: 'userNickname', key: 'userNickname', width: 130, render: (v: string) => v || '-' },
    { title: t('colUserPhone'), dataIndex: 'userPhone', key: 'userPhone', width: 140, render: (v: string) => v || '-' },
    { title: t('colGoodsAmount'), dataIndex: 'goodsAmount', key: 'goodsAmount', width: 130, align: 'right', render: (v?: number) => money(v) },
    { title: t('colOrderAmount'), dataIndex: 'orderAmount', key: 'orderAmount', width: 130, align: 'right', render: (v?: number) => money(v) },
    { title: t('colPointsDeduct'), dataIndex: 'pointsDeduct', key: 'pointsDeduct', width: 120, align: 'right', render: (v?: number) => v ?? 0 },
    { title: t('colPointsAmount'), dataIndex: 'pointsAmount', key: 'pointsAmount', width: 120, align: 'right', render: (v?: number) => money(v) },
    { title: t('colPlatformSubsidy'), dataIndex: 'platformSubsidy', key: 'platformSubsidy', width: 120, align: 'right', render: (v?: number) => money(v) },
    { title: t('colUserPaid'), dataIndex: 'userPaid', key: 'userPaid', width: 120, align: 'right', render: (v?: number) => money(v) },
    {
      title: t('colVerifyCodes'), dataIndex: 'verifyCodes', key: 'verifyCodes', width: 200,
      render: (val?: string[]) => {
        if (!val?.length) return '-'
        const shown = val.slice(0, 2)
        return (
          <Space size={4} wrap>
            {shown.map(code => <Tag key={code}>{code}</Tag>)}
            {val.length > shown.length && <Text type="secondary">+{val.length - shown.length}</Text>}
          </Space>
        )
      },
    },
    {
      title: t('colOrderStatus'), dataIndex: 'orderStatus', key: 'orderStatus', width: 110,
      render: (val: number) => <Tag color={statusColor(val)}>{statusLabel(val)}</Tag>,
    },
    { title: t('colActivityType'), dataIndex: 'activityType', key: 'activityType', width: 110, render: (val?: number) => { const hit = GB_ACTIVITY_TYPES.find(item => item.value === val); return hit ? t(hit.labelKey) : '-' } },
    { title: t('colOrderedAt'), dataIndex: 'orderedAt', key: 'orderedAt', width: 175, render: (v: string) => v || '-' },
    { title: t('colFinishedAt'), dataIndex: 'finishedAt', key: 'finishedAt', width: 175, render: (v: string) => v || '-' },
    {
      title: t('common:action'), key: 'action', width: 110, fixed: 'right',
      render: (_, record) => (
        <Button type="link" size="small" icon={<EyeOutlined />} onClick={() => navigate(`/groupbuy-order-detail?id=${record.id}`)}>
          {t('viewDetail')}
        </Button>
      ),
    },
  ]

  const columnMeta = columns.map(col => ({ key: col.key as string, title: col.title as string }))
  const { configComponent, applyConfig } = useColumnConfig('groupbuy-order-list', columnMeta, [
    { key: 'seq', visible: true, locked: 'head' as const },
    { key: 'orderNo', visible: true, locked: 'head' as const },
    { key: 'action', visible: true, locked: 'tail' as const },
  ])
  const appliedColumns = applyConfig(columns) as TableColumnsType<GroupbuyOrderRecord & { seq: number }>

  /** 导出当前筛选条件下的整表（后端单页上限 200，与页面口径一致，不悄悄拖全库） */
  const handleExport = async () => {
    try {
      const res = await fetchGroupbuyOrders({ ...filters, page: 1, pageSize: 200 })
      const data = res.records || []
      if (!data.length) {
        message.warning(t('common:noDataToExport'))
        return
      }
      exportToCSV(`${t('orderTitle')}_${new Date().toISOString().slice(0, 10)}`, [
        { title: t('colOrderNo'), dataIndex: 'orderNo' },
        { title: t('colProductName'), dataIndex: 'productName' },
        { title: t('colProductCode'), dataIndex: 'productCode' },
        { title: t('colGroups'), dataIndex: 'groupName' },
        { title: t('colBrand'), dataIndex: 'brand' },
        { title: t('colSalePlatform'), dataIndex: 'salePlatform' },
        { title: t('colPayChannel'), dataIndex: 'payChannel' },
        { title: t('colUserNickname'), dataIndex: 'userNickname' },
        { title: t('colUserPhone'), dataIndex: 'userPhone' },
        { title: t('colGoodsAmount'), dataIndex: 'goodsAmount' },
        { title: t('colOrderAmount'), dataIndex: 'orderAmount' },
        { title: t('colPointsAmount'), dataIndex: 'pointsAmount' },
        { title: t('colPlatformSubsidy'), dataIndex: 'platformSubsidy' },
        { title: t('colUserPaid'), dataIndex: 'userPaid' },
        { title: t('colOrderStatus'), dataIndex: 'orderStatus', render: (v: number) => statusLabel(v) },
        { title: t('colOrderedAt'), dataIndex: 'orderedAt' },
        { title: t('colFinishedAt'), dataIndex: 'finishedAt' },
      ], data)
      message.success(t('common:exportSuccess'))
    } catch {
      message.error(t('common:operationFailed'))
    }
  }

  return (
    <div className="content-area">
      <div className="search-section">
        <Form form={form} layout="inline">
          <Form.Item label={t('colOrderNo')} name="orderNo">
            <Input placeholder={t('orderNoPlaceholder')} allowClear />
          </Form.Item>
          <Form.Item label={t('colProductName')} name="product">
            <Input placeholder={t('orderProductPlaceholder')} allowClear />
          </Form.Item>
          <Form.Item label={t('colVerifyCodes')} name="verifyCode">
            <Input placeholder={t('verifyCodePlaceholder')} allowClear />
          </Form.Item>
          <Form.Item label={t('colOrderStatus')} name="orderStatus">
            <Select allowClear placeholder={t('statusPlaceholder')} options={STATUS_OPTIONS.map(o => ({ value: o.value, label: t(o.labelKey) }))} style={{ width: 140 }} />
          </Form.Item>
          <Form.Item label={t('colActivityType')} name="activityType">
            <Select allowClear placeholder={t('statusPlaceholder')} options={ACTIVITY_OPTIONS.map(o => ({ value: o.value, label: t(o.labelKey) }))} style={{ width: 120 }} />
          </Form.Item>
          <Form.Item label={t('colOrderedAt')} name="orderedRange">
            <RangePicker allowClear />
          </Form.Item>
          <Form.Item>
            <div className="search-actions">
              <Button type="primary" icon={<SearchOutlined />} onClick={handleSearch}>{t('common:search')}</Button>
              <Button icon={<ReloadOutlined />} onClick={handleReset}>{t('common:reset')}</Button>
            </div>
          </Form.Item>
        </Form>
      </div>

      <StatCards items={statItems} loading={loading} animKey={JSON.stringify(filters)} />

      <div className="action-section">
        <div className="action-section-left">
          <Button className="btn-export" icon={<ExportOutlined />} onClick={handleExport}>{t('common:export')}</Button>
        </div>
        <div className="action-section-right">{configComponent}</div>
      </div>

      <Table
        columns={appliedColumns}
        dataSource={rows.map((item, index) => ({ ...item, seq: (page - 1) * size + index + 1 }))}
        rowKey="id"
        loading={loading}
        pagination={{
          current: page,
          pageSize: size,
          total,
          showSizeChanger: true,
          showTotal: (count) => t('common:total', { count }),
          onChange: (next, nextSize) => { setPage(next); setSize(nextSize) },
        }}
        scroll={{ x: sumColumnWidths(appliedColumns) }}
      />
      {/* 口径说明留在表格下方（与商品域列表同一位置），不与搜索区、统计卡抢版面 */}
      <div style={{ marginTop: 8, fontSize: 12, color: 'var(--text-3)' }}>{t('orderNote')}</div>
    </div>
  )
}
