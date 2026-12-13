/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 商家意見（商家中台系统 · 商戶集團管理）
 * 筛选项与列照搬源系统「商家意見」：6 项筛选、16 列 + 查看詳情/標記已處理行操作。
 * 数据来自 /api/merchant-feedbacks（biz_merchant_feedback），筛选与分页均在服务端完成。
 */
import { useCallback, useEffect, useState } from 'react'
import { Button, Space, Form, Input, Select, DatePicker, Table, Tag, Modal, message } from 'antd'
import type { TableColumnsType } from 'antd'
import { SearchOutlined, ReloadOutlined, ExportOutlined } from '@ant-design/icons'
import { useNavigate } from 'react-router-dom'
import type { Dayjs } from 'dayjs'
import { useTranslation } from 'react-i18next'
import BrandTag from '@/components/BrandTag'
import { useColumnConfig } from '@/hooks/useColumnConfig'
import { exportToCSV } from '@/utils/exportCSV'
import { formatBizChannel } from '@/constants/bizChannel'
import { sumColumnWidths } from './components/shared'
import type { MerchantFeedbackItem } from '@/api/merchantFeedback'
import {
  FEEDBACK_LOGIN_PORT_LABEL_KEY,
  FEEDBACK_LOGIN_PORT,
  FEEDBACK_STATUS,
  FEEDBACK_STATUS_LABEL_KEY,
  fetchMerchantFeedbacks,
  markMerchantFeedbackHandled,
} from '@/api/merchantFeedback'

const { RangePicker } = DatePicker

interface FeedbackFilters {
  feedbackFrom?: string
  feedbackTo?: string
  storeCode?: string
  storeName?: string
  groupKeyword?: string
  keyword?: string
  loginPort?: number
}

const LOGIN_PORT_OPTIONS = [FEEDBACK_LOGIN_PORT.APP, FEEDBACK_LOGIN_PORT.WEB]
  .map(value => ({ value, labelKey: FEEDBACK_LOGIN_PORT_LABEL_KEY[value] }))

export default function MerchantFeedbackList() {
  const { t } = useTranslation('merchantGroup')
  const navigate = useNavigate()
  const [form] = Form.useForm()
  const [loading, setLoading] = useState(false)
  const [dataSource, setDataSource] = useState<MerchantFeedbackItem[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [size, setSize] = useState(10)
  const [filters, setFilters] = useState<FeedbackFilters>({})

  const loadData = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetchMerchantFeedbacks({ page, size, ...filters })
      setDataSource(res.records || [])
      setTotal(res.total || 0)
    } catch {
      message.error(t('common:queryFailed'))
    } finally {
      setLoading(false)
    }
  }, [page, size, filters, t])

  useEffect(() => {
    void loadData()
  }, [loadData])

  const handleSearch = () => {
    const values = form.getFieldsValue()
    const range = values.feedbackRange as [Dayjs | null, Dayjs | null] | undefined
    setFilters({
      feedbackFrom: range?.[0]?.format('YYYY-MM-DD'),
      feedbackTo: range?.[1]?.format('YYYY-MM-DD'),
      storeCode: values.storeCode?.trim() || undefined,
      storeName: values.storeName?.trim() || undefined,
      groupKeyword: values.groupKeyword?.trim() || undefined,
      keyword: values.keyword?.trim() || undefined,
      loginPort: values.loginPort ?? undefined,
    })
    setPage(1)
  }

  const handleReset = () => {
    form.resetFields()
    setFilters({})
    setPage(1)
  }

  const handleView = (record: MerchantFeedbackItem) => {
    navigate(`/merchant-feedback-detail?id=${record.id}`)
  }

  const handleMarkHandled = (record: MerchantFeedbackItem) => {
    Modal.confirm({
      className: 'custom-confirm-modal',
      icon: <div className="confirm-icon-wrapper"><span className="confirm-icon-text">!</span></div>,
      title: t('confirmMarkHandled'),
      content: t('confirmMarkHandledStore', { name: record.storeName || record.groupName || record.description }),
      okText: t('common:confirm'),
      cancelText: t('common:cancel'),
      onOk: async () => {
        try {
          await markMerchantFeedbackHandled(record.id)
          message.success(t('markedHandled'))
          // 处理人/处理时间由服务端写入，重新取数而不是本地拼一份，避免两端口径分叉
          void loadData()
        } catch (error) {
          message.error(error instanceof Error ? error.message : t('common:operationFailed'))
        }
      },
    })
  }

  const handleExport = () => {
    if (!dataSource.length) {
      message.warning(t('common:noDataToExport'))
      return
    }
    // 序號是屏面行号，导出时按当前分页真实展开（不能拿门店编码顶替）
    const exportRows = dataSource.map((record, index) => ({ ...record, seq: (page - 1) * size + index + 1 }))
    exportToCSV(`${t('feedbackTitle')}_${new Date().toISOString().slice(0, 10)}`, [
      { title: t('colSeq'), dataIndex: 'seq' },
      { title: t('colGroupId'), dataIndex: 'groupCode' },
      { title: t('colGroupName'), dataIndex: 'groupName' },
      { title: t('colStoreId'), dataIndex: 'storeCode' },
      { title: t('colStoreName'), dataIndex: 'storeName' },
      { title: t('colBelongBrand'), dataIndex: 'brand' },
      { title: t('colBizType'), dataIndex: 'bizType', render: (v: string) => formatBizChannel(v) },
      { title: t('colIssueType'), dataIndex: 'issueType' },
      { title: t('colIssueDesc'), dataIndex: 'description' },
      { title: t('colLoginPort'), dataIndex: 'loginPort', render: (v: number) => t(FEEDBACK_LOGIN_PORT_LABEL_KEY[v] ?? '') || '-' },
      { title: t('colAppVersion'), dataIndex: 'appVersion' },
      { title: t('colContact'), dataIndex: 'contactName' },
      { title: t('colUserPhone'), dataIndex: 'userPhone' },
      { title: t('colStatus'), dataIndex: 'status', render: (v: number) => t(FEEDBACK_STATUS_LABEL_KEY[v] ?? '') || '-' },
      { title: t('colFeedbackAt'), dataIndex: 'feedbackAt' },
    ], exportRows)
    message.success(t('common:exportSuccess'))
  }

  const columns: TableColumnsType<MerchantFeedbackItem> = [
    {
      title: t('colSeq'),
      key: 'seq',
      width: 70,
      fixed: 'left',
      render: (_: unknown, __: MerchantFeedbackItem, index: number) => (page - 1) * size + index + 1,
    },
    { title: t('colGroupId'), dataIndex: 'groupCode', key: 'groupCode', width: 130, render: (v: string) => v || '-' },
    { title: t('colGroupName'), dataIndex: 'groupName', key: 'groupName', width: 160, render: (v: string) => v || '-' },
    { title: t('colStoreId'), dataIndex: 'storeCode', key: 'storeCode', width: 130, render: (v: string) => v || '-' },
    { title: t('colStoreName'), dataIndex: 'storeName', key: 'storeName', width: 190, ellipsis: true, render: (v: string) => v || '-' },
    {
      title: t('colBelongBrand'),
      dataIndex: 'brand',
      key: 'brand',
      width: 120,
      render: (val: string | undefined) => {
        if (!val) return '-'
        const brands = val.split(',').map(s => s.trim()).filter(Boolean)
        return <Space size={4} wrap>{brands.map(b => <BrandTag key={b} value={b} />)}</Space>
      },
    },
    { title: t('colBizType'), dataIndex: 'bizType', key: 'bizType', width: 150, render: (v: string) => v ? formatBizChannel(v) : '-' },
    { title: t('colIssueType'), dataIndex: 'issueType', key: 'issueType', width: 120, render: (v: string) => v || '-' },
    { title: t('colIssueDesc'), dataIndex: 'description', key: 'description', width: 260, ellipsis: true, render: (v: string) => v || '-' },
    {
      title: t('colLoginPort'),
      dataIndex: 'loginPort',
      key: 'loginPort',
      width: 120,
      render: (val: number) => (val ? t(FEEDBACK_LOGIN_PORT_LABEL_KEY[val] ?? '') || '-' : '-'),
    },
    { title: t('colAppVersion'), dataIndex: 'appVersion', key: 'appVersion', width: 100, render: (v: string) => v || '-' },
    { title: t('colContact'), dataIndex: 'contactName', key: 'contactName', width: 100, render: (v: string) => v || '-' },
    { title: t('colUserPhone'), dataIndex: 'userPhone', key: 'userPhone', width: 140, render: (v: string) => v || '-' },
    {
      title: t('colStatus'),
      dataIndex: 'status',
      key: 'status',
      width: 100,
      render: (val: number) => (
        <Tag color={val === FEEDBACK_STATUS.HANDLED ? 'green' : 'orange'}>{t(FEEDBACK_STATUS_LABEL_KEY[val] ?? '') || '-'}</Tag>
      ),
    },
    { title: t('colFeedbackAt'), dataIndex: 'feedbackAt', key: 'feedbackAt', width: 170, render: (v: string) => v || '-' },
    {
      title: t('common:action'),
      key: 'action',
      width: 190,
      fixed: 'right',
      render: (_, record) => (
        <Space size={0} split={<span className="action-split">|</span>}>
          <Button type="link" size="small" onClick={() => handleView(record)}>{t('viewDetail')}</Button>
          {record.status === FEEDBACK_STATUS.PENDING && (
            <Button type="link" size="small" onClick={() => handleMarkHandled(record)}>{t('markHandled')}</Button>
          )}
        </Space>
      ),
    },
  ]

  const columnMeta = columns.map(col => ({ key: col.key as string, title: col.title as string }))
  const { configComponent, applyConfig } = useColumnConfig('merchant-feedback-list', columnMeta, [
    { key: 'seq', visible: true, locked: 'head' as const },
    { key: 'action', visible: true, locked: 'tail' as const },
  ])
  const appliedColumns = applyConfig(columns) as TableColumnsType<MerchantFeedbackItem>

  return (
    <div className="content-area">
      {/* 搜索區 */}
      <div className="search-section">
        <Form form={form} layout="inline">
          <Form.Item label={t('colFeedbackAt')} name="feedbackRange">
            <RangePicker format="YYYY-MM-DD" placeholder={[t('common:startDate'), t('common:endDate')]} allowClear />
          </Form.Item>
          <Form.Item label={t('colStoreId')} name="storeCode">
            <Input placeholder={t('storeCodePlaceholder')} allowClear />
          </Form.Item>
          <Form.Item label={t('colStoreName')} name="storeName">
            <Input placeholder={t('storeNameRequired')} allowClear />
          </Form.Item>
          <Form.Item label={t('searchGroupName')} name="groupKeyword">
            <Input placeholder={t('groupNamePlaceholder')} allowClear />
          </Form.Item>
          <Form.Item label={t('searchKeyword')} name="keyword">
            <Input placeholder={t('searchFeedbackPlaceholder')} allowClear />
          </Form.Item>
          <Form.Item label={t('colLoginPort')} name="loginPort">
            <Select placeholder={t('common:all')} allowClear options={LOGIN_PORT_OPTIONS.map(o => ({ ...o, label: t(o.labelKey) }))} />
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
        <div className="action-section-left">
          <Button className="btn-export" icon={<ExportOutlined />} onClick={handleExport}>{t('common:export')}</Button>
        </div>
        <div className="action-section-right">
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
      <div style={{ marginTop: 8, fontSize: 12, color: 'var(--text-3)' }}>{t('feedbackSourceNote')}</div>
    </div>
  )
}
