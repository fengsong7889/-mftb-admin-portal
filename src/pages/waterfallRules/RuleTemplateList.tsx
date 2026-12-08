/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 去重与排序规则 · 扁平列表页（一期）。
 *
 * 一条规则一行、全部平等可编辑；无版本、无标准/自定义之分、无查看与复制。
 * 业务频道由入口 Tab 限定：外卖到家列美食外卖/超市百货，团购到店只列团购到店。
 * 阶段1：数据在浏览器本地，引用数 N 仅代表当前账号当前浏览器的显式绑定。
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Alert, Button, Space, Table, Tag, Input, Form, Select, message, Modal, Tooltip } from 'antd'
import type { ColumnsType } from 'antd/es/table'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { SearchOutlined, ReloadOutlined, PlusOutlined, ArrowLeftOutlined, InfoCircleOutlined } from '@ant-design/icons'
import { useColumnConfig } from '@/hooks/useColumnConfig'
import HelpPopover from '@/components/HelpPopover'
import type { WaterfallBusinessType } from '@mftb/contracts/waterfallTypes'
import {
  listRules, removeRule, ruleReferenceCount, positionPriorityLabel, refillPolicyLabel, ruleOrderSummary,
  allowedChannelsForTab, CHANNEL_LABEL, BUSINESS_LABEL,
  type RuleBusinessChannel, type WaterfallRule,
} from './ruleTemplates'

export default function RuleTemplateList() {
  const navigate = useNavigate()
  const { t } = useTranslation()
  const [searchParams] = useSearchParams()
  const bizParam = searchParams.get('biz')
  const bizInvalid = bizParam !== 'delivery' && bizParam !== 'groupBuy'
  const biz: WaterfallBusinessType = bizParam === 'groupBuy' ? 'groupBuy' : 'delivery'
  const allowedChannels = useMemo(() => allowedChannelsForTab(biz), [biz])
  const [searchForm] = Form.useForm()
  const [rows, setRows] = useState<WaterfallRule[]>([])
  const [loading, setLoading] = useState(false)
  const [filter, setFilter] = useState<{ name?: string; status?: number; channel?: RuleBusinessChannel }>({})
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(10)

  const load = useCallback(() => {
    if (bizInvalid) { setRows([]); return }
    setLoading(true)
    try { setRows(listRules(biz)) } finally { setLoading(false) }
  }, [biz, bizInvalid])

  useEffect(() => {
    if (!bizInvalid) searchForm.resetFields()
    setFilter({})
    setPage(1)
    load()
  }, [biz, bizInvalid, load, searchForm])

  const filtered = useMemo(() => rows.filter(rule => {
    if (filter.name && !rule.name.toLowerCase().includes(filter.name.toLowerCase())) return false
    if (filter.status && rule.status !== filter.status) return false
    if (filter.channel && rule.businessChannel !== filter.channel) return false
    return true
  }), [rows, filter])

  const handleSearch = () => { setPage(1); setFilter(searchForm.getFieldsValue()) }
  const handleReset = () => { searchForm.resetFields(); setPage(1); setFilter({}) }
  const handleBack = () => navigate(`/promotion-slot-config?biz=${biz}`)
  const handleAdd = () => navigate(`/promotion-slot-config-rules/edit?mode=new&biz=${biz}`)
  const handleEdit = (rule: WaterfallRule) => navigate(`/promotion-slot-config-rules/edit?id=${rule.id}&biz=${biz}`)

  const handleDelete = (rule: WaterfallRule) => {
    Modal.confirm({
      className: 'custom-confirm-modal',
      icon: <div className="confirm-icon-wrapper confirm-icon-wrapper--danger"><span className="confirm-icon-text">!</span></div>,
      title: t('common:confirmDelete'),
      content: `確定刪除規則「${rule.name}」？刪除後不可恢復。`,
      okText: t('common:confirm'), cancelText: t('common:cancel'), okButtonProps: { danger: true },
      onOk: () => {
        const result = removeRule(rule.id)
        if (result.ok) { message.success(t('common:deleteSuccess')); load() }
        else message.warning(result.error ?? '刪除失敗')
      },
    })
  }

  const columnMeta = useMemo(() => [
    { key: 'name', title: '規則名稱' },
    { key: 'channel', title: '適用業務頻道' },
    { key: 'order', title: '廣告優先級摘要' },
    { key: 'position', title: '排位優先級' },
    { key: 'refill', title: '缺位補位' },
    { key: 'status', title: t('common:colStatus') },
    { key: 'action', title: t('common:colAction') },
  ], [t])
  const { configComponent, applyConfig } = useColumnConfig('promotion-waterfall-rules', columnMeta, [
    { key: 'action', visible: true, locked: 'tail' as const },
  ])

  const columns: ColumnsType<WaterfallRule> = [
    {
      title: '規則名稱', dataIndex: 'name', key: 'name', width: 200,
      render: (value: string, rule) => (
        <Space size={6}>
          <strong>{value}</strong>
          {rule.migrationPending && (
            <Space size={4}>
              <Tag color="orange">待確認</Tag>
              <HelpPopover
                title="舊規則待確認"
                ariaLabel="舊規則待確認說明"
                placement="right"
                width={340}
                content="該規則由舊本地數據遷移而來，業務頻道或產品順序尚未確認。請編輯並保存後再引用。"
              />
            </Space>
          )}
        </Space>
      ),
    },
    {
      title: '適用業務頻道', key: 'channel', width: 130, align: 'center',
      render: (_: unknown, rule) => <Tag color={rule.businessChannel === 'groupBuy' ? 'orange' : rule.businessChannel === 'supermarket' ? 'cyan' : 'blue'}>{CHANNEL_LABEL[rule.businessChannel]}</Tag>,
    },
    {
      title: '廣告優先級摘要', key: 'order', width: 320,
      render: (_: unknown, rule) => (
        <Tooltip title={ruleOrderSummary(rule.productOrder)}>
          <span className="wf-rule-summary-ellipsis">{ruleOrderSummary(rule.productOrder)}</span>
        </Tooltip>
      ),
    },
    { title: '排位優先級', key: 'position', width: 150, render: (_: unknown, rule) => positionPriorityLabel(rule.positionPriority) },
    { title: '缺位補位', key: 'refill', width: 190, render: (_: unknown, rule) => refillPolicyLabel(rule.refillPolicy) },
    {
      title: t('common:colStatus'), key: 'status', width: 90, align: 'center',
      render: (_: unknown, rule) => <Tag color={rule.status === 1 ? 'success' : 'default'}>{rule.status === 1 ? '啟用' : '停用'}</Tag>,
    },
    {
      title: t('common:colAction'), key: 'action', width: 150, fixed: 'right',
      render: (_: unknown, rule) => {
        const used = ruleReferenceCount(rule.id)
        return (
          <Space size={0} split={<span className="action-split">|</span>}>
            <Button type="link" size="small" onClick={() => handleEdit(rule)}>編輯</Button>
            {used > 0
              ? <Tooltip title={`該規則正被 ${used} 個瀑布流策略引用，請先解除引用`}>
                  <span><Button type="link" size="small" danger disabled icon={<InfoCircleOutlined />}>刪除</Button></span>
                </Tooltip>
              : <Button type="link" size="small" danger onClick={() => handleDelete(rule)}>刪除</Button>}
          </Space>
        )
      },
    },
  ]

  return (
    <div className="content-area">
      {bizInvalid ? (
        <>
          <Alert type="warning" showIcon message="缺少有效的業務線上下文" description="請從瀑布流策略列表的外賣到家／團購到店 Tab 進入規則管理。" />
          <div style={{ marginTop: 16 }}><Button type="primary" onClick={() => navigate('/promotion-slot-config')}>返回瀑布流策略</Button></div>
        </>
      ) : (
        <>
          <div className="wf-rule-list-header">
            <Button type="primary" className="wf-rule-back-button wf-rule-back-button--compact" icon={<ArrowLeftOutlined />} onClick={handleBack}>返回瀑布流策略</Button>
            <h2 className="wf-rule-list-title">去重與排序規則 · {BUSINESS_LABEL[biz]}</h2>
          </div>

          <div className="wf-rule-note">
            <span>階段1本地配置：規則與引用保存在瀏覽器本地，<strong>未接入後端與線上投放</strong>；規則覆蓋全量產品目錄，瀑布流引用時按實際配置取交集。被引用的規則需先解除引用才能刪除。</span>
          </div>

          <div className="search-section">
            <Form layout="inline" form={searchForm} onFinish={handleSearch}>
              <Form.Item label="規則名稱" name="name"><Input placeholder="請輸入" allowClear /></Form.Item>
              {biz === 'delivery' && (
                <Form.Item label="業務頻道" name="channel">
                  <Select placeholder={t('common:all')} allowClear style={{ width: 140 }} options={allowedChannels.map(channel => ({ value: channel, label: CHANNEL_LABEL[channel] }))} />
                </Form.Item>
              )}
              <Form.Item label={t('common:colStatus')} name="status">
                <Select placeholder={t('common:all')} allowClear style={{ width: 120 }} options={[{ value: 1, label: '啟用' }, { value: 2, label: '停用' }]} />
              </Form.Item>
              <Form.Item>
                <div className="search-actions">
                  <Button type="primary" htmlType="submit" icon={<SearchOutlined />}>{t('common:search')}</Button>
                  <Button onClick={handleReset} icon={<ReloadOutlined />}>{t('common:reset')}</Button>
                </div>
              </Form.Item>
            </Form>
          </div>

          <div className="action-section">
            <div className="action-section-right">
              <Button type="primary" icon={<PlusOutlined />} onClick={handleAdd}>新增規則</Button>
              {configComponent}
            </div>
          </div>

          <div className="table-section">
            <Table<WaterfallRule>
              rowKey="id"
              size="small"
              loading={loading}
              columns={applyConfig(columns)}
              dataSource={filtered}
              scroll={{ x: 1280 }}
              pagination={{
                current: page, pageSize, total: filtered.length,
                showSizeChanger: true, pageSizeOptions: ['10', '20', '50'], showQuickJumper: true,
                showTotal: (total) => t('common:total', { count: total }),
                onChange: (p, s) => { setPage(s !== pageSize ? 1 : p); setPageSize(s) },
              }}
            />
          </div>
        </>
      )}
    </div>
  )
}
