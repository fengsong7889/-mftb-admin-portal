/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 訂單評價管理 — 團購到店系統（商家中台批次 3C）
 * <p>只读：违规处置、置顶、回复都由商家侧发生（批次 6 商家登录后开放），
 * 平台侧本批只提供查看与筛选，避免误当成审核台。
 * <p>「高頻詞」列的命中由后端算好返回：前端再写一遍匹配逻辑必然与高频词配置的命中数漂移。
 */
import { useCallback, useEffect, useState } from 'react'
import { Button, DatePicker, Form, Input, InputNumber, Select, Space, Table, Tag, Typography, message } from 'antd'
import type { TableColumnsType } from 'antd'
import {
  SearchOutlined, ReloadOutlined, ExportOutlined, EyeOutlined,
  StarOutlined, DislikeOutlined, MessageOutlined, SmileOutlined,
} from '@ant-design/icons'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import type { Dayjs } from 'dayjs'
import { useColumnConfig } from '@/hooks/useColumnConfig'
import { exportToCSV } from '@/utils/exportCSV'
import StatCards from './components/StatCards'
import type { GroupbuyStatItem } from './components/StatCards'
import { sumColumnWidths } from './components/sumColumnWidths'
import { GB_REVIEW_SOURCE, GB_YES_NO, fetchGroupbuyReviews } from '@/api/groupbuyOrder'
import type { GroupbuyReviewQuery, GroupbuyReviewRecord } from '@/api/groupbuyOrder'

const { RangePicker } = DatePicker
const { Text } = Typography

/** 综合分配色：低分直接标红，省去数星星 */
function scoreColor(value?: number) {
  if (!value) return 'default'
  if (value >= 4) return 'green'
  if (value >= 3) return 'gold'
  return 'red'
}

export default function GroupbuyReviewList() {
  const { t } = useTranslation('groupbuyAdmin')
  const navigate = useNavigate()
  const [form] = Form.useForm()
  const [loading, setLoading] = useState(false)
  const [rows, setRows] = useState<GroupbuyReviewRecord[]>([])
  const [total, setTotal] = useState(0)
  const [stats, setStats] = useState<Record<string, number>>({})
  const [page, setPage] = useState(1)
  const [size, setSize] = useState(10)
  const [filters, setFilters] = useState<GroupbuyReviewQuery>({})

  const loadData = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetchGroupbuyReviews({ ...filters, page, pageSize: size })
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
    const range = values.reviewedRange as [Dayjs | null, Dayjs | null] | undefined
    setFilters({
      orderNo: values.orderNo?.trim() || undefined,
      storeName: values.storeName?.trim() || undefined,
      userNickname: values.userNickname?.trim() || undefined,
      scoreMin: values.scoreMin,
      scoreMax: values.scoreMax,
      violation: values.violation,
      merchantReplied: values.merchantReplied,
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

  const sourceHit = (value?: number) => GB_REVIEW_SOURCE.find(item => item.value === value)

  const statItems: GroupbuyStatItem[] = [
    { icon: <StarOutlined />, tone: 'brand', value: Number(stats.reviewCount ?? 0), label: t('statReviewCount'), hint: t('statReviewCountHint') },
    { icon: <SmileOutlined />, tone: 'info', value: Number(stats.avgScore ?? 0).toFixed(1), label: t('statAvgScore'), hint: t('statAvgScoreHint') },
    { icon: <DislikeOutlined />, tone: 'danger', value: Number(stats.lowScoreCount ?? 0), label: t('statLowScoreCount'), hint: t('statLowScoreHint') },
    { icon: <MessageOutlined />, tone: 'warning', value: Number(stats.unrepliedCount ?? 0), label: t('statUnrepliedCount'), hint: t('statUnrepliedHint') },
  ]

  const columns: TableColumnsType<GroupbuyReviewRecord & { seq: number }> = [
    { title: t('colSeq'), dataIndex: 'seq', key: 'seq', width: 70, fixed: 'left' },
    { title: t('colOrderNo'), dataIndex: 'orderNo', key: 'orderNo', width: 190, fixed: 'left', render: (v: string) => v || '-' },
    { title: t('colStoreName'), dataIndex: 'storeName', key: 'storeName', width: 190, render: (v: string) => v || '-' },
    { title: t('colGroups'), dataIndex: 'groupName', key: 'groupName', width: 170, render: (v: string) => v || '-' },
    { title: t('colUserNickname'), dataIndex: 'userNickname', key: 'userNickname', width: 130, render: (v: string) => v || '-' },
    { title: t('colUserPhone'), dataIndex: 'userPhone', key: 'userPhone', width: 140, render: (v: string) => v || '-' },
    {
      title: t('colReviewSource'), dataIndex: 'reviewSource', key: 'reviewSource', width: 130,
      render: (val?: number) => { const hit = sourceHit(val); return hit ? t(hit.labelKey) : '-' },
    },
    {
      title: t('colScoreTotal'), dataIndex: 'scoreTotal', key: 'scoreTotal', width: 110, align: 'center',
      render: (val: number) => <Tag color={scoreColor(val)}>{val ?? '-'} / 5</Tag>,
    },
    { title: t('colScoreTaste'), dataIndex: 'scoreTaste', key: 'scoreTaste', width: 100, align: 'center', render: (v?: number) => v ?? '-' },
    { title: t('colScoreService'), dataIndex: 'scoreService', key: 'scoreService', width: 100, align: 'center', render: (v?: number) => v ?? '-' },
    { title: t('colScoreEnv'), dataIndex: 'scoreEnv', key: 'scoreEnv', width: 100, align: 'center', render: (v?: number) => v ?? '-' },
    { title: t('colScorePrice'), dataIndex: 'scorePrice', key: 'scorePrice', width: 100, align: 'center', render: (v?: number) => v ?? '-' },
    {
      title: t('colContent'), dataIndex: 'content', key: 'content', width: 240, ellipsis: true,
      render: (val: string) => val || <Text type="secondary">{t('noContent')}</Text>,
    },
    { title: t('colImageCount'), dataIndex: 'imageCount', key: 'imageCount', width: 110, align: 'center', render: (v?: number) => v ?? 0 },
    {
      title: t('colHitKeywords'), dataIndex: 'hitKeywords', key: 'hitKeywords', width: 200,
      render: (val?: string[]) => val?.length
        ? <Space size={4} wrap>{val.map(word => <Tag color="purple" key={word}>{word}</Tag>)}</Space>
        : '-',
    },
    {
      title: t('colViolation'), dataIndex: 'violation', key: 'violation', width: 110,
      render: (val?: number) => (val === GB_YES_NO.YES ? <Tag color="red">{t('yes')}</Tag> : t('no')),
    },
    {
      title: t('colMerchantReplied'), dataIndex: 'merchantReplied', key: 'merchantReplied', width: 130,
      render: (val?: number) => (val === GB_YES_NO.YES ? <Tag color="green">{t('yes')}</Tag> : <Tag color="orange">{t('no')}</Tag>),
    },
    {
      title: t('colTop'), dataIndex: 'isTop', key: 'isTop', width: 100,
      render: (val?: number) => (val === GB_YES_NO.YES ? t('yes') : t('no')),
    },
    { title: t('colReviewedAt'), dataIndex: 'reviewedAt', key: 'reviewedAt', width: 175, render: (v: string) => v || '-' },
    {
      title: t('common:action'), key: 'action', width: 110, fixed: 'right',
      render: (_, record) => (
        <Button type="link" size="small" icon={<EyeOutlined />} onClick={() => navigate(`/groupbuy-review-detail?id=${record.id}`)}>
          {t('viewDetail')}
        </Button>
      ),
    },
  ]

  const columnMeta = columns.map(col => ({ key: col.key as string, title: col.title as string }))
  const { configComponent, applyConfig } = useColumnConfig('groupbuy-review', columnMeta, [
    { key: 'seq', visible: true, locked: 'head' as const },
    { key: 'orderNo', visible: true, locked: 'head' as const },
    { key: 'action', visible: true, locked: 'tail' as const },
  ])
  const appliedColumns = applyConfig(columns) as TableColumnsType<GroupbuyReviewRecord & { seq: number }>

  const handleExport = async () => {
    try {
      const res = await fetchGroupbuyReviews({ ...filters, page: 1, pageSize: 200 })
      const data = res.records || []
      if (!data.length) {
        message.warning(t('common:noDataToExport'))
        return
      }
      exportToCSV(`${t('reviewTitle')}_${new Date().toISOString().slice(0, 10)}`, [
        { title: t('colOrderNo'), dataIndex: 'orderNo' },
        { title: t('colStoreName'), dataIndex: 'storeName' },
        { title: t('colGroups'), dataIndex: 'groupName' },
        { title: t('colUserNickname'), dataIndex: 'userNickname' },
        { title: t('colScoreTotal'), dataIndex: 'scoreTotal' },
        { title: t('colScoreTaste'), dataIndex: 'scoreTaste' },
        { title: t('colScoreService'), dataIndex: 'scoreService' },
        { title: t('colScoreEnv'), dataIndex: 'scoreEnv' },
        { title: t('colScorePrice'), dataIndex: 'scorePrice' },
        { title: t('colContent'), dataIndex: 'content' },
        { title: t('colHitKeywords'), dataIndex: 'hitKeywords', render: (v?: string[]) => (v || []).join(' / ') },
        { title: t('colViolation'), dataIndex: 'violation', render: (v: number) => (v === GB_YES_NO.YES ? t('yes') : t('no')) },
        { title: t('colReviewedAt'), dataIndex: 'reviewedAt' },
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
          <Form.Item label={t('colStoreName')} name="storeName">
            <Input placeholder={t('storeNamePlaceholder')} allowClear />
          </Form.Item>
          <Form.Item label={t('colUserNickname')} name="userNickname">
            <Input placeholder={t('nicknamePlaceholder')} allowClear />
          </Form.Item>
          <Form.Item label={t('scoreRangeLabel')} name="scoreMin">
            <InputNumber min={1} max={5} placeholder={t('scoreMinPlaceholder')} style={{ width: 96 }} />
          </Form.Item>
          <Form.Item label="~" name="scoreMax">
            <InputNumber min={1} max={5} placeholder={t('scoreMaxPlaceholder')} style={{ width: 96 }} />
          </Form.Item>
          <Form.Item label={t('colViolation')} name="violation">
            <Select allowClear placeholder={t('statusPlaceholder')} style={{ width: 110 }}
              options={[{ value: GB_YES_NO.YES, label: t('yes') }, { value: GB_YES_NO.NO, label: t('no') }]} />
          </Form.Item>
          <Form.Item label={t('colReviewedAt')} name="reviewedRange">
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
        <div className="action-section-right">
          <Button icon={<StarOutlined />} onClick={() => navigate('/groupbuy-review-keyword')}>{t('goKeywords')}</Button>
          {configComponent}
        </div>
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
      <div style={{ marginTop: 8, fontSize: 12, color: 'var(--text-3)' }}>{t('reviewNote')}</div>
    </div>
  )
}
