/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 評價高頻詞 — 團購到店系統（商家中台批次 3C）
 * <p>本批订单域唯一可写的菜单：它是分析口径的配置，不是交易事实。
 * <p>「失效」与「删除」分两个动作：失效保留历史命中数供追溯，删除是彻底撤掉这条口径。
 */
import { useCallback, useEffect, useState } from 'react'
import { Button, Form, Input, Select, Space, Table, Tag, Modal, message } from 'antd'
import type { TableColumnsType } from 'antd'
import { SearchOutlined, ReloadOutlined, PlusOutlined, ExportOutlined, DeleteOutlined, EditOutlined, StopOutlined, PlayCircleOutlined } from '@ant-design/icons'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useColumnConfig } from '@/hooks/useColumnConfig'
import { exportToCSV } from '@/utils/exportCSV'
import { sumColumnWidths } from './components/sumColumnWidths'
import { GB_KEYWORD_STATUS, deleteGroupbuyKeyword, fetchGroupbuyKeywords, setGroupbuyKeywordStatus } from '@/api/groupbuyOrder'
import type { GroupbuyKeywordRecord } from '@/api/groupbuyOrder'

export default function GroupbuyReviewKeywordList() {
  const { t } = useTranslation('groupbuyAdmin')
  const navigate = useNavigate()
  const [form] = Form.useForm()
  const [loading, setLoading] = useState(false)
  const [rows, setRows] = useState<GroupbuyKeywordRecord[]>([])
  const [keyword, setKeyword] = useState('')
  const [status, setStatus] = useState<number | undefined>()

  const loadData = useCallback(async () => {
    setLoading(true)
    try {
      setRows(await fetchGroupbuyKeywords(keyword || undefined, status))
    } catch {
      message.error(t('common:queryFailed'))
    } finally {
      setLoading(false)
    }
  }, [keyword, status, t])

  useEffect(() => { void loadData() }, [loadData])

  const handleSearch = () => {
    setKeyword((form.getFieldValue('keyword') ?? '').trim())
    setStatus(form.getFieldValue('status'))
  }
  const handleReset = () => {
    form.resetFields()
    setKeyword('')
    setStatus(undefined)
  }

  /** 失效/启用：中性确认图标（不是破坏性动作，用红叉会让人以为数据要没了） */
  const handleToggle = (record: GroupbuyKeywordRecord) => {
    const toDisable = record.status === GB_KEYWORD_STATUS.ENABLED
    Modal.confirm({
      className: 'custom-confirm-modal',
      icon: <div className="confirm-icon-wrapper"><span className="confirm-icon-text">!</span></div>,
      title: toDisable ? t('confirmInvalidate') : t('confirmActivate'),
      content: toDisable
        ? t('confirmInvalidateContent', { name: record.keyword })
        : t('confirmActivateContent', { name: record.keyword }),
      okText: t('common:confirm'),
      cancelText: t('common:cancel'),
      onOk: async () => {
        try {
          await setGroupbuyKeywordStatus(record.id, toDisable ? GB_KEYWORD_STATUS.DISABLED : GB_KEYWORD_STATUS.ENABLED)
          message.success(toDisable ? t('invalidated') : t('activated'))
          void loadData()
        } catch (error) {
          message.error(error instanceof Error ? error.message : t('common:operationFailed'))
        }
      },
    })
  }

  const handleDelete = (record: GroupbuyKeywordRecord) => {
    Modal.confirm({
      className: 'custom-confirm-modal',
      icon: <div className="confirm-icon-wrapper confirm-icon-wrapper--danger"><span className="confirm-icon-text">!</span></div>,
      title: t('confirmDelete'),
      content: t('confirmDeleteKeyword', { name: record.keyword, count: record.hitCount ?? 0 }),
      okText: t('common:confirm'),
      cancelText: t('common:cancel'),
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          await deleteGroupbuyKeyword(record.id)
          message.success(t('deleted'))
          void loadData()
        } catch (error) {
          message.error(error instanceof Error ? error.message : t('common:operationFailed'))
        }
      },
    })
  }

  const columns: TableColumnsType<GroupbuyKeywordRecord & { seq: number }> = [
    { title: t('colSeq'), dataIndex: 'seq', key: 'seq', width: 70, fixed: 'left' },
    { title: t('colKeyword'), dataIndex: 'keyword', key: 'keyword', width: 220, fixed: 'left' },
    {
      title: t('colHitCount'), dataIndex: 'hitCount', key: 'hitCount', width: 130, align: 'center',
      render: (val?: number) => <Tag color={val ? 'purple' : 'default'}>{val ?? 0}</Tag>,
    },
    {
      title: t('colStatus'), dataIndex: 'status', key: 'status', width: 110,
      render: (val: number) => (
        <Tag color={val === GB_KEYWORD_STATUS.ENABLED ? 'green' : 'default'}>
          {val === GB_KEYWORD_STATUS.ENABLED ? t('statusEnabled') : t('statusDisabled')}
        </Tag>
      ),
    },
    { title: t('colUpdatedBy'), dataIndex: 'updatedBy', key: 'updatedBy', width: 140, render: (v: string) => v || '-' },
    { title: t('colUpdatedAt'), dataIndex: 'updatedAt', key: 'updatedAt', width: 180, render: (v: string) => v || '-' },
    {
      title: t('common:action'), key: 'action', width: 230, fixed: 'right',
      render: (_, record) => (
        <Space size={0} split={<span className="action-split">|</span>}>
          <Button type="link" size="small" icon={<EditOutlined />} onClick={() => navigate(`/groupbuy-review-keyword-form?id=${record.id}`)}>
            {t('common:edit')}
          </Button>
          <Button
            type="link"
            size="small"
            icon={record.status === GB_KEYWORD_STATUS.ENABLED ? <StopOutlined /> : <PlayCircleOutlined />}
            onClick={() => handleToggle(record)}
          >
            {record.status === GB_KEYWORD_STATUS.ENABLED ? t('invalidate') : t('activate')}
          </Button>
          <Button type="link" size="small" danger icon={<DeleteOutlined />} onClick={() => handleDelete(record)}>
            {t('common:delete')}
          </Button>
        </Space>
      ),
    },
  ]

  const columnMeta = columns.map(col => ({ key: col.key as string, title: col.title as string }))
  const { configComponent, applyConfig } = useColumnConfig('groupbuy-review-keyword', columnMeta, [
    { key: 'seq', visible: true, locked: 'head' as const },
    { key: 'keyword', visible: true, locked: 'head' as const },
    { key: 'action', visible: true, locked: 'tail' as const },
  ])
  const appliedColumns = applyConfig(columns) as TableColumnsType<GroupbuyKeywordRecord & { seq: number }>

  const handleExport = () => {
    if (!rows.length) {
      message.warning(t('common:noDataToExport'))
      return
    }
    exportToCSV(`${t('keywordTitle')}_${new Date().toISOString().slice(0, 10)}`, [
      { title: t('colKeyword'), dataIndex: 'keyword' },
      { title: t('colHitCount'), dataIndex: 'hitCount' },
      { title: t('colStatus'), dataIndex: 'status', render: (v: number) => (v === GB_KEYWORD_STATUS.ENABLED ? t('statusEnabled') : t('statusDisabled')) },
      { title: t('colUpdatedBy'), dataIndex: 'updatedBy' },
      { title: t('colUpdatedAt'), dataIndex: 'updatedAt' },
    ], rows)
    message.success(t('common:exportSuccess'))
  }

  return (
    <div className="content-area">
      <div className="search-section">
        <Form form={form} layout="inline">
          <Form.Item label={t('colKeyword')} name="keyword">
            <Input placeholder={t('keywordPlaceholder')} allowClear />
          </Form.Item>
          <Form.Item label={t('colStatus')} name="status">
            <Select allowClear placeholder={t('statusPlaceholder')} style={{ width: 130 }}
              options={[
                { value: GB_KEYWORD_STATUS.ENABLED, label: t('statusEnabled') },
                { value: GB_KEYWORD_STATUS.DISABLED, label: t('statusDisabled') },
              ]} />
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
          <Button type="primary" icon={<PlusOutlined />} onClick={() => navigate('/groupbuy-review-keyword-form')}>{t('addKeyword')}</Button>
          {configComponent}
        </div>
      </div>

      <Table
        columns={appliedColumns}
        dataSource={rows.map((item, index) => ({ ...item, seq: index + 1 }))}
        rowKey="id"
        loading={loading}
        pagination={{ pageSize: 10, showSizeChanger: true, showTotal: (count) => t('common:total', { count }) }}
        scroll={{ x: sumColumnWidths(appliedColumns) }}
      />
      <div style={{ marginTop: 8, fontSize: 12, color: 'var(--text-3)' }}>{t('keywordNote')}</div>
    </div>
  )
}
