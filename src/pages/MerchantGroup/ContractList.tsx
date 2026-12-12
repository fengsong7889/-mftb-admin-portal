/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 合同管理 · 台账列表（商家中台系统 · 商戶集團管理）
 * 列与行操作照搬源系统「合同管理」：15 列 + 查看/歷史活動/審核記錄/終止，页操作 平台官方模板/新增合同。
 * 已接入后端 /api/merchant-contracts；统计卡片口径跟随关键字条件（§E.8，§B.7 动效统计卡）。
 */
import { useState, useCallback, useEffect } from 'react'
import { Button, Space, Form, Input, Select, Table, message, Tag, Modal } from 'antd'
import type { TableColumnsType } from 'antd'
import {
  SearchOutlined, ReloadOutlined, PlusOutlined, FileTextOutlined,
  CheckCircleOutlined, ClockCircleOutlined, StopOutlined,
} from '@ant-design/icons'
import { useNavigate } from 'react-router-dom'
import { useColumnConfig } from '@/hooks/useColumnConfig'
import AnimatedNumber from '@/components/AnimatedNumber'
import { sumColumnWidths } from './components/shared'
import type { MerchantContractItem } from '@/api/merchantContract'
import {
  CONTRACT_STATUS, CONTRACT_STATUS_TEXT,
  fetchMerchantContracts, fetchMerchantContractStats, terminateMerchantContract,
} from '@/api/merchantContract'
import { useTranslation } from 'react-i18next'

/** 合同状态 → 标签颜色 */
const STATUS_TAG_COLOR: Record<number, string> = {
  [CONTRACT_STATUS.ACTIVE]: 'green',
  [CONTRACT_STATUS.EXPIRED]: 'default',
  [CONTRACT_STATUS.TERMINATED]: 'red',
}

interface ContractFilters {
  keyword?: string
  status?: number
}

export default function ContractList() {
  const { t } = useTranslation('merchantGroup')
  const navigate = useNavigate()
  const [form] = Form.useForm()
  const [loading, setLoading] = useState(false)
  const [dataSource, setDataSource] = useState<MerchantContractItem[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [size, setSize] = useState(10)
  const [filters, setFilters] = useState<ContractFilters>({})
  const [stats, setStats] = useState({ total: 0, active: 0, expired: 0, terminated: 0 })

  const loadData = useCallback(async () => {
    setLoading(true)
    try {
      const [listRes, statsRes] = await Promise.all([
        fetchMerchantContracts({ page, size, ...filters }),
        fetchMerchantContractStats({ keyword: filters.keyword }),
      ])
      setDataSource(listRes.records || [])
      setTotal(listRes.total || 0)
      setStats(statsRes)
    } catch {
      message.error(t('common:queryFailed'))
    } finally {
      setLoading(false)
    }
  }, [page, size, filters])

  useEffect(() => {
    void loadData()
  }, [loadData])

  const handleSearch = () => {
    const values = form.getFieldsValue()
    setFilters({ keyword: values.keyword?.trim() || undefined, status: values.status })
    setPage(1)
  }

  const handleReset = () => {
    form.resetFields()
    setFilters({})
    setPage(1)
  }

  /** 查看 / 歷史活動 / 審核記錄 均落到详情页对应模块 */
  const handleView = (record: MerchantContractItem, section?: 'history' | 'audit') => {
    const query = new URLSearchParams({ id: String(record.id) })
    if (section) query.set('section', section)
    navigate(`/contract-detail?${query.toString()}`)
  }

  const handleAdd = () => {
    navigate('/contract-form')
  }

  const handleTemplate = () => {
    message.info(t('officialTemplateLater'))
  }

  const handleTerminate = (record: MerchantContractItem) => {
    Modal.confirm({
      className: 'custom-confirm-modal',
      icon: <div className="confirm-icon-wrapper confirm-icon-wrapper--danger"><span className="confirm-icon-text">!</span></div>,
      title: t('confirmTerminate'),
      content: t('confirmTerminateContract', { no: record.contractNo }),
      okText: t('common:confirm'),
      cancelText: t('common:cancel'),
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          await terminateMerchantContract(record.id)
          message.success(t('contractTerminated'))
          void loadData()
        } catch (err: unknown) {
          message.error(err instanceof Error ? err.message : t('terminateFailed'))
        }
      },
    })
  }

  const columns: TableColumnsType<MerchantContractItem> = [
    {
      title: t('colSeq'),
      key: 'seq',
      width: 70,
      fixed: 'left',
      render: (_: unknown, __: MerchantContractItem, index: number) => (page - 1) * size + index + 1,
    },
    { title: t('colContractNo'), dataIndex: 'contractNo', key: 'contractNo', width: 150 },
    { title: t('colGroupName'), dataIndex: 'groupName', key: 'groupName', width: 150, render: (v: string) => v || '-' },
    { title: t('colStoreName'), dataIndex: 'storeName', key: 'storeName', width: 180, ellipsis: true, render: (v: string) => v || '-' },
    { title: t('colBelongBrand'), dataIndex: 'brand', key: 'brand', width: 110, render: (v: string) => v || '-' },
    { title: t('colBizType'), dataIndex: 'bizType', key: 'bizType', width: 150, render: (v: string) => v || '-' },
    { title: t('colSettlement'), dataIndex: 'settlement', key: 'settlement', width: 110, render: (v: string) => v || '-' },
    { title: t('colCurrency'), dataIndex: 'currency', key: 'currency', width: 110, render: (v: string) => v || '-' },
    { title: t('colReconcile'), dataIndex: 'reconcileCycle', key: 'reconcileCycle', width: 90, render: (v: string) => v || '-' },
    { title: t('colCommissionPlan'), dataIndex: 'commissionPlan', key: 'commissionPlan', width: 160, ellipsis: true, render: (v: string) => v || '-' },
    {
      title: t('colUseTemplate'),
      dataIndex: 'useTemplate',
      key: 'useTemplate',
      width: 150,
      render: (v: boolean) => (v ? t('yes') : t('no')),
    },
    { title: t('colAuditNode'), dataIndex: 'auditNode', key: 'auditNode', width: 120, render: (v: string) => v || '-' },
    {
      title: t('colContractPeriod'),
      key: 'period',
      width: 210,
      render: (_, record) => `${record.periodStart ?? '-'} ~ ${record.periodEnd ?? '-'}`,
    },
    {
      title: t('colContractStatus'),
      dataIndex: 'status',
      key: 'status',
      width: 100,
      render: (v: number) => <Tag color={STATUS_TAG_COLOR[v]}>{CONTRACT_STATUS_TEXT[v] ?? '-'}</Tag>,
    },
    { title: t('colUpdater'), dataIndex: 'updatedBy', key: 'updatedBy', width: 110, render: (v: string) => v || '-' },
    {
      title: t('common:action'),
      key: 'action',
      width: 280,
      fixed: 'right',
      render: (_, record) => (
        <Space size={0} split={<span className="action-split">|</span>}>
          <Button type="link" size="small" onClick={() => handleView(record)}>{t('common:view')}</Button>
          <Button type="link" size="small" onClick={() => handleView(record, 'history')}>{t('cardHistory')}</Button>
          <Button type="link" size="small" onClick={() => handleView(record, 'audit')}>{t('cardAuditRecords')}</Button>
          {record.status === CONTRACT_STATUS.ACTIVE && (
            <Button type="link" size="small" danger onClick={() => handleTerminate(record)}>{t('terminate')}</Button>
          )}
        </Space>
      ),
    },
  ]

  const columnMeta = columns.map(col => ({ key: col.key as string, title: col.title as string }))
  const { configComponent, applyConfig } = useColumnConfig('contract-list', columnMeta, [
    { key: 'seq', visible: true, locked: 'head' as const },
    { key: 'action', visible: true, locked: 'tail' as const },
  ])
  const appliedColumns = applyConfig(columns) as TableColumnsType<MerchantContractItem>

  return (
    <div className="content-area">
      {/* 搜索區 */}
      <div className="search-section">
        <Form form={form} layout="inline">
          <Form.Item label={t('searchContractKeyword')} name="keyword">
            <Input placeholder={t('keywordPlaceholder')} allowClear />
          </Form.Item>
          <Form.Item label={t('colContractStatus')} name="status">
            <Select placeholder={t('common:all')} allowClear options={[
              { label: t('statusActive'), value: CONTRACT_STATUS.ACTIVE },
              { label: t('statusExpired'), value: CONTRACT_STATUS.EXPIRED },
              { label: t('statusTerminated'), value: CONTRACT_STATUS.TERMINATED },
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

      {/* 統計卡片（§B.7 動效統計卡：圖標 → 數值 → 標籤；搜索區下方，口径跟随关键字条件） */}
      {/* 容器 key 用口徑快照：切換查詢條件時重新觸發計數動畫 */}
      <div
        key={filters.keyword ?? ''}
        style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 16, marginBottom: 16 }}
      >
        {[
          { label: t('statContractTotal'), value: stats.total, icon: <FileTextOutlined />, color: 'var(--info)', bg: '#E6F7FF' },
          { label: t('statusActive'), value: stats.active, icon: <CheckCircleOutlined />, color: 'var(--success)', bg: '#F6FFED' },
          { label: t('statusExpired'), value: stats.expired, icon: <ClockCircleOutlined />, color: 'var(--purple)', bg: '#F9F0FF' },
          { label: t('statusTerminated'), value: stats.terminated, icon: <StopOutlined />, color: 'var(--brand)', bg: '#FFF7E6' },
        ].map(card => (
          <div
            key={card.label}
            style={{
              padding: 16, borderRadius: 12, background: card.bg,
              border: `1px solid ${card.color}22`, textAlign: 'center',
              transition: 'all 0.35s cubic-bezier(0.4, 0, 0.2, 1)', cursor: 'default',
              position: 'relative', overflow: 'hidden',
            }}
            onMouseEnter={e => {
              e.currentTarget.style.transform = 'translateY(-4px)'
              // §B.7 hover 阴影（0 8px 24px 的黑色投影）即令牌 --shadow-3，不写裸色值
              e.currentTarget.style.boxShadow = 'var(--shadow-3)'
            }}
            onMouseLeave={e => {
              e.currentTarget.style.transform = 'translateY(0)'
              e.currentTarget.style.boxShadow = 'none'
            }}
          >
            <div style={{ fontSize: 20, color: card.color, marginBottom: 6 }}>{card.icon}</div>
            <div style={{ fontSize: 22, fontWeight: 700, color: card.color }}>
              <AnimatedNumber value={card.value} />
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 2 }}>{card.label}</div>
          </div>
        ))}
      </div>

      {/* 操作區 */}
      <div className="action-section">
        <div className="action-section-left">
          <Button icon={<FileTextOutlined />} onClick={handleTemplate}>{t('officialTemplate')}</Button>
        </div>
        <div className="action-section-right">
          <Button type="primary" icon={<PlusOutlined />} onClick={handleAdd}>{t('addContract')}</Button>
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
    </div>
  )
}
