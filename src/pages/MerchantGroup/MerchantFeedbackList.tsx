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
 * 第一阶段使用 Mock 数据。
 */
import { useState, useMemo } from 'react'
import { Button, Space, Form, Input, Select, DatePicker, Table, Tag, Modal, message } from 'antd'
import type { TableColumnsType } from 'antd'
import { SearchOutlined, ReloadOutlined, ExportOutlined } from '@ant-design/icons'
import { useNavigate } from 'react-router-dom'
import dayjs from 'dayjs'
import type { Dayjs } from 'dayjs'
import { useColumnConfig } from '@/hooks/useColumnConfig'
import { exportToCSV } from '@/utils/exportCSV'
import { sumColumnWidths } from './components/shared'
import type { FeedbackMockItem } from './mockData'
import { MOCK_FEEDBACKS, FEEDBACK_STATUS_TEXT } from './mockData'
import { useTranslation } from 'react-i18next'

const { RangePicker } = DatePicker

/** 登錄端口選項（源系统筛选项） */
const LOGIN_PORT_OPTIONS = [
  { labelKey: 'loginPortApp', value: '商家端 App' },
  { labelKey: 'loginPortWeb', value: '商家端 Web' },
]

interface FeedbackFilters {
  feedbackFrom?: string
  feedbackTo?: string
  storeCode?: string
  storeName?: string
  groupName?: string
  keyword?: string
  loginPort?: string
}

type FeedbackRow = FeedbackMockItem & { seq: number }

export default function MerchantFeedbackList() {
  const { t } = useTranslation('merchantGroup')
  const navigate = useNavigate()
  const [form] = Form.useForm()
  const [filters, setFilters] = useState<FeedbackFilters>({})
  const [dataSource, setDataSource] = useState<FeedbackMockItem[]>(MOCK_FEEDBACKS)

  const rows = useMemo<FeedbackRow[]>(() => {
    return dataSource
      .filter((item) => {
        if (filters.storeCode && !item.storeCode.includes(filters.storeCode)) return false
        if (filters.storeName && !item.storeName.includes(filters.storeName)) return false
        if (filters.groupName && !item.groupName.includes(filters.groupName)) return false
        if (filters.loginPort && item.loginPort !== filters.loginPort) return false
        if (filters.keyword) {
          const kw = filters.keyword
          const hit = item.description.includes(kw) || item.issueType.includes(kw) || item.contactName.includes(kw)
          if (!hit) return false
        }
        if (filters.feedbackFrom || filters.feedbackTo) {
          const at = dayjs(item.feedbackAt)
          if (filters.feedbackFrom && at.isBefore(dayjs(filters.feedbackFrom).startOf('day'))) return false
          if (filters.feedbackTo && at.isAfter(dayjs(filters.feedbackTo).endOf('day'))) return false
        }
        return true
      })
      .map((item, index) => ({ ...item, seq: index + 1 }))
  }, [dataSource, filters])

  const handleSearch = () => {
    const values = form.getFieldsValue()
    const range = values.feedbackRange as [Dayjs | null, Dayjs | null] | undefined
    setFilters({
      feedbackFrom: range?.[0]?.format('YYYY-MM-DD'),
      feedbackTo: range?.[1]?.format('YYYY-MM-DD'),
      storeCode: values.storeCode?.trim() || undefined,
      storeName: values.storeName?.trim() || undefined,
      groupName: values.groupName?.trim() || undefined,
      keyword: values.keyword?.trim() || undefined,
      loginPort: values.loginPort || undefined,
    })
  }

  const handleReset = () => {
    form.resetFields()
    setFilters({})
  }

  const handleView = (record: FeedbackRow) => {
    navigate(`/merchant-feedback-detail?id=${record.id}`, { state: { record } })
  }

  const handleMarkHandled = (record: FeedbackRow) => {
    Modal.confirm({
      className: 'custom-confirm-modal',
      icon: <div className="confirm-icon-wrapper"><span className="confirm-icon-text">!</span></div>,
      title: t('confirmMarkHandled'),
      content: t('confirmMarkHandledStore', { name: record.storeName }),
      okText: t('common:confirm'),
      cancelText: t('common:cancel'),
      onOk: () => {
        setDataSource(prev => prev.map(item => item.id === record.id
          ? { ...item, status: 'handled', handledBy: '當前運營', handledAt: dayjs().format('YYYY-MM-DD HH:mm:ss') }
          : item))
        message.success(t('markedHandledMock'))
      },
    })
  }

  const handleExport = () => {
    if (!rows.length) {
      message.warning(t('common:noDataToExport'))
      return
    }
    exportToCSV(`商家意見_${new Date().toISOString().slice(0, 10)}`, [
      { title: t('colSeq'), dataIndex: 'seq' },
      { title: t('colGroupId'), dataIndex: 'groupCode' },
      { title: t('colGroupName'), dataIndex: 'groupName' },
      { title: t('colStoreId'), dataIndex: 'storeCode' },
      { title: t('colStoreName'), dataIndex: 'storeName' },
      { title: t('colBelongBrand'), dataIndex: 'brand' },
      { title: t('colBizType'), dataIndex: 'bizType' },
      { title: t('colIssueType'), dataIndex: 'issueType' },
      { title: t('colIssueDesc'), dataIndex: 'description' },
      { title: t('colLoginPort'), dataIndex: 'loginPort' },
      { title: t('colAppVersion'), dataIndex: 'appVersion' },
      { title: t('colContact'), dataIndex: 'contactName' },
      { title: t('colUserPhone'), dataIndex: 'userPhone' },
      { title: t('colStatus'), dataIndex: 'status', render: (v: FeedbackMockItem['status']) => FEEDBACK_STATUS_TEXT[v] },
      { title: t('colFeedbackAt'), dataIndex: 'feedbackAt' },
    ], rows)
    message.success(t('common:exportSuccess'))
  }

  const columns: TableColumnsType<FeedbackRow> = [
    { title: t('colSeq'), dataIndex: 'seq', key: 'seq', width: 70, fixed: 'left' },
    { title: t('colGroupId'), dataIndex: 'groupCode', key: 'groupCode', width: 130 },
    { title: t('colGroupName'), dataIndex: 'groupName', key: 'groupName', width: 160 },
    { title: t('colStoreId'), dataIndex: 'storeCode', key: 'storeCode', width: 130 },
    { title: t('colStoreName'), dataIndex: 'storeName', key: 'storeName', width: 190, ellipsis: true },
    { title: t('colBelongBrand'), dataIndex: 'brand', key: 'brand', width: 110 },
    { title: t('colBizType'), dataIndex: 'bizType', key: 'bizType', width: 150 },
    { title: t('colIssueType'), dataIndex: 'issueType', key: 'issueType', width: 120 },
    { title: t('colIssueDesc'), dataIndex: 'description', key: 'description', width: 260, ellipsis: true },
    { title: t('colLoginPort'), dataIndex: 'loginPort', key: 'loginPort', width: 120 },
    { title: t('colAppVersion'), dataIndex: 'appVersion', key: 'appVersion', width: 100 },
    { title: t('colContact'), dataIndex: 'contactName', key: 'contactName', width: 100 },
    { title: t('colUserPhone'), dataIndex: 'userPhone', key: 'userPhone', width: 140 },
    {
      title: t('colStatus'),
      dataIndex: 'status',
      key: 'status',
      width: 100,
      render: (val: FeedbackMockItem['status']) => (
        <Tag color={val === 'handled' ? 'green' : 'orange'}>{FEEDBACK_STATUS_TEXT[val]}</Tag>
      ),
    },
    { title: t('colFeedbackAt'), dataIndex: 'feedbackAt', key: 'feedbackAt', width: 170 },
    {
      title: t('common:action'),
      key: 'action',
      width: 190,
      fixed: 'right',
      render: (_, record) => (
        <Space size={0} split={<span className="action-split">|</span>}>
          <Button type="link" size="small" onClick={() => handleView(record)}>{t('viewDetail')}</Button>
          {record.status === 'pending' && (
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
  const appliedColumns = applyConfig(columns) as TableColumnsType<FeedbackRow>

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
          <Form.Item label={t('searchGroupName')} name="groupName">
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
        dataSource={rows}
        rowKey="id"
        pagination={{ pageSize: 10, showSizeChanger: true, showTotal: (total) => t('common:total', { count: total }) }}
        scroll={{ x: sumColumnWidths(appliedColumns) }}
      />
      <div style={{ marginTop: 8, fontSize: 12, color: 'var(--text-3)' }}>{t('demoNoteFeedback')}</div>
    </div>
  )
}
