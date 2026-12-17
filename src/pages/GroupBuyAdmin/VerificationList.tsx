/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 核銷碼管理 — 團購到店系統（商家中台批次 3C）
 * <p>只读：核销动作发生在门店端或第三方回传，本入口提供核销/撤销按钮等于允许平台人工造履约记录。
 * <p>日期筛的是核销时间：未核销的券没有该字段，会被条件自然排除——这是采集档案的口径，
 * 不是缺陷，说明放在页面下方避免被当成"筛选坏了"。
 */
import { useCallback, useEffect, useState } from 'react'
import { Button, DatePicker, Form, Input, Select, Table, Tag, message } from 'antd'
import type { TableColumnsType } from 'antd'
import {
  SearchOutlined, ReloadOutlined, ExportOutlined,
  BarcodeOutlined, CheckCircleOutlined, ClockCircleOutlined, ExclamationCircleOutlined,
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
import {
  GB_APPOINT_STATUS, GB_CODE_STATUS, GB_CODE_TYPES, GB_YES_NO, fetchGroupbuyVerifications,
} from '@/api/groupbuyOrder'
import type { GroupbuyVerificationQuery, GroupbuyVerificationRecord } from '@/api/groupbuyOrder'

const { RangePicker } = DatePicker

export default function GroupbuyVerificationList() {
  const { t } = useTranslation('groupbuyAdmin')
  const navigate = useNavigate()
  const [form] = Form.useForm()
  const [loading, setLoading] = useState(false)
  const [rows, setRows] = useState<GroupbuyVerificationRecord[]>([])
  const [total, setTotal] = useState(0)
  const [stats, setStats] = useState<Record<string, number>>({})
  const [page, setPage] = useState(1)
  const [size, setSize] = useState(10)
  const [filters, setFilters] = useState<GroupbuyVerificationQuery>({})

  const loadData = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetchGroupbuyVerifications({ ...filters, page, pageSize: size })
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
    const range = values.verifiedRange as [Dayjs | null, Dayjs | null] | undefined
    setFilters({
      verifyCode: values.verifyCode?.trim() || undefined,
      orderNo: values.orderNo?.trim() || undefined,
      product: values.product?.trim() || undefined,
      codeStatus: values.codeStatus,
      codeType: values.codeType,
      thirdParty: values.thirdParty,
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

  const codeStatus = (value?: number) => GB_CODE_STATUS.find(item => item.value === value)
  const codeType = (value?: number) => GB_CODE_TYPES.find(item => item.value === value)
  const appointStatus = (value?: number | null) => GB_APPOINT_STATUS.find(item => item.value === value)
  const codeStatusColor = (value?: number) => {
    if (value === 2) return 'green'
    if (value === 3) return 'orange'
    if (value === 4) return 'red'
    return 'blue'
  }
  const money = (val?: number) => Number(val ?? 0).toFixed(2)
  /** 有效期合并成一列：源列表就是「開始 至 結束」一格，拆两列会把表格推宽 300px 却没多给信息 */
  const period = (record: GroupbuyVerificationRecord) => {
    if (!record.validStart && !record.validEnd) return '-'
    return `${record.validStart?.slice(0, 10) || '-'} ~ ${record.validEnd?.slice(0, 10) || '-'}`
  }

  const statItems: GroupbuyStatItem[] = [
    { icon: <BarcodeOutlined />, tone: 'brand', value: Number(stats.codeCount ?? 0), label: t('statCodeCount'), hint: t('statCodeCountHint') },
    { icon: <ClockCircleOutlined />, tone: 'info', value: Number(stats.unusedCount ?? 0), label: t('statUnusedCount'), hint: t('statUnusedHint') },
    { icon: <CheckCircleOutlined />, tone: 'success', value: Number(stats.usedCount ?? 0), label: t('statUsedCount'), hint: t('statUsedHint') },
    { icon: <ExclamationCircleOutlined />, tone: 'warning', value: Number(stats.expiredCount ?? 0), label: t('statExpiredCount'), hint: t('statExpiredHint') },
  ]

  const columns: TableColumnsType<GroupbuyVerificationRecord & { seq: number }> = [
    { title: t('colSeq'), dataIndex: 'seq', key: 'seq', width: 70, fixed: 'left' },
    { title: t('colVerifyCode'), dataIndex: 'verifyCode', key: 'verifyCode', width: 190, fixed: 'left' },
    {
      title: t('colCodeStatus'), dataIndex: 'codeStatus', key: 'codeStatus', width: 110,
      render: (val: number) => { const hit = codeStatus(val); return hit ? <Tag color={codeStatusColor(val)}>{t(hit.labelKey)}</Tag> : '-' },
    },
    {
      title: t('colCodeType'), dataIndex: 'codeType', key: 'codeType', width: 110,
      render: (val: number) => { const hit = codeType(val); return hit ? t(hit.labelKey) : '-' },
    },
    { title: t('colOrderNo'), dataIndex: 'orderNo', key: 'orderNo', width: 190, render: (v: string) => v || '-' },
    {
      // 核銷門店由業務系統回傳；未歸屬的核銷不計入門店級核銷梯度，必須看得出來而不是顯示成空白
      title: t('colStoreName'), dataIndex: 'storeName', key: 'storeName', width: 170,
      render: (v?: string) => (v ? v : <Tag>未歸屬</Tag>),
    },
    { title: t('colProductName'), dataIndex: 'productName', key: 'productName', width: 200, render: (v: string) => v || '-' },
    { title: t('colProductCode'), dataIndex: 'productCode', key: 'productCode', width: 150, render: (v: string) => v || '-' },
    { title: t('colProductCategory'), dataIndex: 'categoryName', key: 'categoryName', width: 130, render: (v: string) => v || '-' },
    { title: t('colGroups'), dataIndex: 'groupName', key: 'groupName', width: 170, render: (v: string) => v || '-' },
    {
      title: t('colBrand'), dataIndex: 'brand', key: 'brand', width: 110,
      render: (val?: string) => (val ? <BrandTag value={val} /> : '-'),
    },
    { title: t('colUserNickname'), dataIndex: 'userNickname', key: 'userNickname', width: 130, render: (v: string) => v || '-' },
    { title: t('colUserPhone'), dataIndex: 'userPhone', key: 'userPhone', width: 140, render: (v: string) => v || '-' },
    { title: t('colOrderAmount'), dataIndex: 'orderAmount', key: 'orderAmount', width: 120, align: 'right', render: (v?: number) => money(v) },
    { title: t('colUserPaid'), dataIndex: 'userPaid', key: 'userPaid', width: 120, align: 'right', render: (v?: number) => money(v) },
    { title: t('colValidPeriod'), dataIndex: 'validPeriod', key: 'validPeriod', width: 210, render: (_, record) => period(record) },
    { title: t('colVerifyCount'), dataIndex: 'verifyCount', key: 'verifyCount', width: 110, align: 'center', render: (v?: number) => v ?? 0 },
    {
      title: t('colThirdParty'), dataIndex: 'thirdParty', key: 'thirdParty', width: 120,
      render: (val?: number) => (val === GB_YES_NO.YES ? t('yes') : t('no')),
    },
    {
      title: t('colRevoked'), dataIndex: 'revoked', key: 'revoked', width: 110,
      render: (val?: number) => (val === GB_YES_NO.YES ? <Tag color="red">{t('yes')}</Tag> : t('no')),
    },
    { title: t('colRecordNo'), dataIndex: 'recordNo', key: 'recordNo', width: 190, render: (v: string) => v || '-' },
    {
      title: t('colAppointStatus'), dataIndex: 'appointmentStatus', key: 'appointmentStatus', width: 120,
      render: (val?: number | null, record?: GroupbuyVerificationRecord) => {
        const hit = appointStatus(val)
        if (!hit || !record?.verifyCode) return '-'
        // 带上本行核销码跳预约页：预约与券码一一对应，不带上就会把整张预约列表当成该码的结果
        return (
          <Button
            type="link"
            size="small"
            style={{ padding: 0 }}
            onClick={() => navigate(`/groupbuy-appointment?verifyCode=${encodeURIComponent(record.verifyCode)}`)}
          >
            {t(hit.labelKey)}
          </Button>
        )
      },
    },
    { title: t('colVerifiedAt'), dataIndex: 'verifiedAt', key: 'verifiedAt', width: 175, render: (v: string) => v || '-' },
    { title: t('colOrderedAt'), dataIndex: 'orderedAt', key: 'orderedAt', width: 175, render: (v: string) => v || '-' },
  ]

  const columnMeta = columns.map(col => ({ key: col.key as string, title: col.title as string }))
  const { configComponent, applyConfig } = useColumnConfig('groupbuy-verification', columnMeta, [
    { key: 'seq', visible: true, locked: 'head' as const },
    { key: 'verifyCode', visible: true, locked: 'head' as const },
  ])
  const appliedColumns = applyConfig(columns) as TableColumnsType<GroupbuyVerificationRecord & { seq: number }>

  const handleExport = async () => {
    try {
      const res = await fetchGroupbuyVerifications({ ...filters, page: 1, pageSize: 200 })
      const data = res.records || []
      if (!data.length) {
        message.warning(t('common:noDataToExport'))
        return
      }
      exportToCSV(`${t('verificationTitle')}_${new Date().toISOString().slice(0, 10)}`, [
        { title: t('colVerifyCode'), dataIndex: 'verifyCode' },
        { title: t('colCodeStatus'), dataIndex: 'codeStatus', render: (v: number) => { const hit = codeStatus(v); return hit ? t(hit.labelKey) : '-' } },
        { title: t('colCodeType'), dataIndex: 'codeType', render: (v: number) => { const hit = codeType(v); return hit ? t(hit.labelKey) : '-' } },
        { title: t('colOrderNo'), dataIndex: 'orderNo' },
        { title: t('colStoreName'), dataIndex: 'storeName' },
        { title: t('colProductName'), dataIndex: 'productName' },
        { title: t('colGroups'), dataIndex: 'groupName' },
        { title: t('colBrand'), dataIndex: 'brand' },
        { title: t('colUserPhone'), dataIndex: 'userPhone' },
        { title: t('colOrderAmount'), dataIndex: 'orderAmount' },
        { title: t('colUserPaid'), dataIndex: 'userPaid' },
        { title: t('colValidPeriod'), dataIndex: 'validPeriod', render: (_: unknown, record: GroupbuyVerificationRecord) => period(record) },
        { title: t('colVerifyCount'), dataIndex: 'verifyCount' },
        { title: t('colRecordNo'), dataIndex: 'recordNo' },
        { title: t('colVerifiedAt'), dataIndex: 'verifiedAt' },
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
          <Form.Item label={t('colVerifyCode')} name="verifyCode">
            <Input placeholder={t('verifyCodePlaceholder')} allowClear />
          </Form.Item>
          <Form.Item label={t('colOrderNo')} name="orderNo">
            <Input placeholder={t('orderNoPlaceholder')} allowClear />
          </Form.Item>
          <Form.Item label={t('colProductName')} name="product">
            <Input placeholder={t('orderProductPlaceholder')} allowClear />
          </Form.Item>
          <Form.Item label={t('colCodeStatus')} name="codeStatus">
            <Select allowClear placeholder={t('statusPlaceholder')} style={{ width: 130 }}
              options={GB_CODE_STATUS.map(item => ({ value: item.value, label: t(item.labelKey) }))} />
          </Form.Item>
          <Form.Item label={t('colCodeType')} name="codeType">
            <Select allowClear placeholder={t('statusPlaceholder')} style={{ width: 130 }}
              options={GB_CODE_TYPES.map(item => ({ value: item.value, label: t(item.labelKey) }))} />
          </Form.Item>
          <Form.Item label={t('colVerifiedAt')} name="verifiedRange">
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
      <div style={{ marginTop: 8, fontSize: 12, color: 'var(--text-3)' }}>{t('verificationNote')}</div>
    </div>
  )
}
