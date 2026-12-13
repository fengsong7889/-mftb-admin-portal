/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 預約單管理 — 團購到店系統（商家中台批次 3C）
 * <p>只读台账：预约的确认/改期由门店端发生，本入口只呈现结果与联系人。
 * <p>支持从核销码列表带 ?verifyCode= 进来：一码一预约，不带条件跳过来会让人误以为
 * 整张列表都是这张券的记录。
 */
import { useCallback, useEffect, useState } from 'react'
import { Button, DatePicker, Form, Input, Select, Table, Tag, message } from 'antd'
import type { TableColumnsType } from 'antd'
import {
  SearchOutlined, ReloadOutlined, ExportOutlined,
  CalendarOutlined, ClockCircleOutlined, CheckCircleOutlined, CloseCircleOutlined,
} from '@ant-design/icons'
import { useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import type { Dayjs } from 'dayjs'
import { useColumnConfig } from '@/hooks/useColumnConfig'
import { exportToCSV } from '@/utils/exportCSV'
import BrandTag from '@/components/BrandTag'
import StatCards from './components/StatCards'
import type { GroupbuyStatItem } from './components/StatCards'
import { sumColumnWidths } from './components/sumColumnWidths'
import { GB_APPOINT_STATUS, fetchGroupbuyAppointments } from '@/api/groupbuyOrder'
import type { GroupbuyAppointmentQuery, GroupbuyAppointmentRecord } from '@/api/groupbuyOrder'

const { RangePicker } = DatePicker

export default function GroupbuyAppointmentList() {
  const { t } = useTranslation('groupbuyAdmin')
  const [searchParams] = useSearchParams()
  const [form] = Form.useForm()
  const [loading, setLoading] = useState(false)
  const [rows, setRows] = useState<GroupbuyAppointmentRecord[]>([])
  const [total, setTotal] = useState(0)
  const [stats, setStats] = useState<Record<string, number>>({})
  const [page, setPage] = useState(1)
  const [size, setSize] = useState(10)
  // 入口带来的核销码先落进 filters，同时回填表单，否则用户看到的是「筛过了却没显示筛选值」
  const [filters, setFilters] = useState<GroupbuyAppointmentQuery>(() => {
    const code = searchParams.get('verifyCode')?.trim()
    return code ? { verifyCode: code } : {}
  })

  useEffect(() => {
    const code = filters.verifyCode
    if (code && form.getFieldValue('verifyCode') !== code) {
      form.setFieldValue('verifyCode', code)
    }
  }, [filters.verifyCode, form])

  const loadData = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetchGroupbuyAppointments({ ...filters, page, pageSize: size })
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
    const range = values.appointRange as [Dayjs | null, Dayjs | null] | undefined
    setFilters({
      orderNo: values.orderNo?.trim() || undefined,
      verifyCode: values.verifyCode?.trim() || undefined,
      appointName: values.appointName?.trim() || undefined,
      appointPhone: values.appointPhone?.trim() || undefined,
      storeName: values.storeName?.trim() || undefined,
      appointmentStatus: values.appointmentStatus,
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

  const statusHit = (value?: number) => GB_APPOINT_STATUS.find(item => item.value === value)
  const statusColor = (value?: number) => {
    if (value === 2) return 'blue'
    if (value === 3) return 'green'
    if (value === 4) return 'default'
    return 'orange'
  }
  const money = (val?: number) => Number(val ?? 0).toFixed(2)

  const statItems: GroupbuyStatItem[] = [
    { icon: <CalendarOutlined />, tone: 'brand', value: Number(stats.appointCount ?? 0), label: t('statAppointCount'), hint: t('statAppointCountHint') },
    { icon: <ClockCircleOutlined />, tone: 'warning', value: Number(stats.pendingCount ?? 0), label: t('statPendingCount'), hint: t('statPendingHint') },
    { icon: <CheckCircleOutlined />, tone: 'success', value: Number(stats.confirmedCount ?? 0), label: t('statConfirmedCount'), hint: t('statConfirmedHint') },
    { icon: <CloseCircleOutlined />, tone: 'danger', value: Number(stats.cancelledCount ?? 0), label: t('statCancelledCount'), hint: t('statCancelledHint') },
  ]

  const columns: TableColumnsType<GroupbuyAppointmentRecord & { seq: number }> = [
    { title: t('colSeq'), dataIndex: 'seq', key: 'seq', width: 70, fixed: 'left' },
    { title: t('colOrderNo'), dataIndex: 'orderNo', key: 'orderNo', width: 190, fixed: 'left', render: (v: string) => v || '-' },
    { title: t('colVerifyCode'), dataIndex: 'verifyCode', key: 'verifyCode', width: 190, render: (v: string) => v || '-' },
    {
      title: t('colAppointStatus'), dataIndex: 'appointmentStatus', key: 'appointmentStatus', width: 120,
      render: (val: number) => { const hit = statusHit(val); return hit ? <Tag color={statusColor(val)}>{t(hit.labelKey)}</Tag> : '-' },
    },
    { title: t('colStoreName'), dataIndex: 'storeName', key: 'storeName', width: 190, render: (v: string) => v || '-' },
    { title: t('colProductName'), dataIndex: 'productName', key: 'productName', width: 200, render: (v: string) => v || '-' },
    { title: t('colSpecLabel'), dataIndex: 'specLabel', key: 'specLabel', width: 150, render: (v: string) => v || '-' },
    { title: t('colProductCategory'), dataIndex: 'categoryName', key: 'categoryName', width: 130, render: (v: string) => v || '-' },
    { title: t('colGroups'), dataIndex: 'groupName', key: 'groupName', width: 170, render: (v: string) => v || '-' },
    {
      title: t('colBrand'), dataIndex: 'brand', key: 'brand', width: 110,
      render: (val?: string) => (val ? <BrandTag value={val} /> : '-'),
    },
    { title: t('colAppointName'), dataIndex: 'appointName', key: 'appointName', width: 130, render: (v: string) => v || '-' },
    { title: t('colAppointPhone'), dataIndex: 'appointPhone', key: 'appointPhone', width: 140, render: (v: string) => v || '-' },
    { title: t('colAppointEmail'), dataIndex: 'appointEmail', key: 'appointEmail', width: 190, render: (v: string) => v || '-' },
    { title: t('colNotifyMethod'), dataIndex: 'notifyMethod', key: 'notifyMethod', width: 150, render: (v: string) => v || '-' },
    { title: t('colOrderAmount'), dataIndex: 'orderAmount', key: 'orderAmount', width: 120, align: 'right', render: (v?: number) => money(v) },
    { title: t('colUserPaid'), dataIndex: 'userPaid', key: 'userPaid', width: 120, align: 'right', render: (v?: number) => money(v) },
    { title: t('colPlatformRemark'), dataIndex: 'platformRemark', key: 'platformRemark', width: 200, ellipsis: true, render: (v: string) => v || '-' },
    { title: t('colUserRemark'), dataIndex: 'userRemark', key: 'userRemark', width: 200, ellipsis: true, render: (v: string) => v || '-' },
    { title: t('colAppointAt'), dataIndex: 'appointAt', key: 'appointAt', width: 175, render: (v: string) => v || '-' },
  ]

  const columnMeta = columns.map(col => ({ key: col.key as string, title: col.title as string }))
  const { configComponent, applyConfig } = useColumnConfig('groupbuy-appointment', columnMeta, [
    { key: 'seq', visible: true, locked: 'head' as const },
    { key: 'orderNo', visible: true, locked: 'head' as const },
  ])
  const appliedColumns = applyConfig(columns) as TableColumnsType<GroupbuyAppointmentRecord & { seq: number }>

  const handleExport = async () => {
    try {
      const res = await fetchGroupbuyAppointments({ ...filters, page: 1, pageSize: 200 })
      const data = res.records || []
      if (!data.length) {
        message.warning(t('common:noDataToExport'))
        return
      }
      exportToCSV(`${t('appointmentTitle')}_${new Date().toISOString().slice(0, 10)}`, [
        { title: t('colOrderNo'), dataIndex: 'orderNo' },
        { title: t('colVerifyCode'), dataIndex: 'verifyCode' },
        { title: t('colAppointStatus'), dataIndex: 'appointmentStatus', render: (v: number) => { const hit = statusHit(v); return hit ? t(hit.labelKey) : '-' } },
        { title: t('colStoreName'), dataIndex: 'storeName' },
        { title: t('colProductName'), dataIndex: 'productName' },
        { title: t('colSpecLabel'), dataIndex: 'specLabel' },
        { title: t('colGroups'), dataIndex: 'groupName' },
        { title: t('colAppointName'), dataIndex: 'appointName' },
        { title: t('colAppointPhone'), dataIndex: 'appointPhone' },
        { title: t('colAppointEmail'), dataIndex: 'appointEmail' },
        { title: t('colNotifyMethod'), dataIndex: 'notifyMethod' },
        { title: t('colOrderAmount'), dataIndex: 'orderAmount' },
        { title: t('colUserPaid'), dataIndex: 'userPaid' },
        { title: t('colAppointAt'), dataIndex: 'appointAt' },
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
          <Form.Item label={t('colVerifyCode')} name="verifyCode">
            <Input placeholder={t('verifyCodePlaceholder')} allowClear />
          </Form.Item>
          <Form.Item label={t('colAppointName')} name="appointName">
            <Input placeholder={t('appointNamePlaceholder')} allowClear />
          </Form.Item>
          <Form.Item label={t('colAppointPhone')} name="appointPhone">
            <Input placeholder={t('appointPhonePlaceholder')} allowClear />
          </Form.Item>
          <Form.Item label={t('colStoreName')} name="storeName">
            <Input placeholder={t('storeNamePlaceholder')} allowClear />
          </Form.Item>
          <Form.Item label={t('colAppointStatus')} name="appointmentStatus">
            <Select allowClear placeholder={t('statusPlaceholder')} style={{ width: 130 }}
              options={GB_APPOINT_STATUS.map(item => ({ value: item.value, label: t(item.labelKey) }))} />
          </Form.Item>
          <Form.Item label={t('colAppointAt')} name="appointRange">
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
      <div style={{ marginTop: 8, fontSize: 12, color: 'var(--text-3)' }}>{t('appointmentNote')}</div>
    </div>
  )
}
