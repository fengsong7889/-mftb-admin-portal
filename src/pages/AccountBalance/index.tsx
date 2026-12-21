import { useState, useMemo, useEffect, useCallback, useRef } from 'react'
import { Alert, Button, Space, Input, Select, Table, Tag, Form, message, Modal } from 'antd'
import type { TableColumnsType } from 'antd'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import {
  SearchOutlined,
  ReloadOutlined,
  MergeCellsOutlined,
  ExportOutlined,
} from '@ant-design/icons'
import { useColumnConfig } from '@/hooks/useColumnConfig'
import BrandTag from '@/components/BrandTag'
import { useAuth } from '@/contexts/AuthContext'
import { useBillingCurrency } from '@/contexts/useBillingCurrency'
import MoneyAmount from '@/components/MoneyAmount'
import { LEGACY_BILLING_CURRENCY_CODE } from '@mftb/contracts/money'
import { BRAND_OPTIONS_WITH_ALL as brandOptions } from '@/constants/brand'
import {
  fetchFinAccounts,
  freezeFinAccount,
  unfreezeFinAccount,
} from '@/api/finance'
import type { FinAccount, FinAccountQuery } from '@/api/finance'

/** 账户状态选项（label 为 i18n key，组件内按语言取词） */
const STATUS_OPTION_KEYS = [
  { key: 'common.all', value: 'all' },
  { key: 'accountBalance.statusNormal', value: 'normal' },
  { key: 'accountBalance.statusFrozen', value: 'frozen' },
  { key: 'accountBalance.statusMergeFrozen', value: 'mergeFrozen' },
]

/** 状态显示映射（text 为 i18n key） */
const STATUS_MAP_KEYS: Record<string, { key: string; color: string }> = {
  normal: { key: 'accountBalance.statusNormal', color: 'green' },
  frozen: { key: 'accountBalance.statusFrozen', color: 'red' },
  mergeFrozen: { key: 'accountBalance.statusMergeFrozen', color: 'orange' },
}

/** 账户记录（后端 FinAccountVO，Mock 降级时结构一致） */
type AccountRecord = FinAccount & { key?: string }

/** 搜索筛选条件 */
interface AccountFilters {
  groupId?: string
  groupName?: string
  brand?: string
  status?: string
}

export default function AccountBalance() {
  const navigate = useNavigate()
  const { t, i18n } = useTranslation()
  const { hasPermission } = useAuth()
  const { epoch, status: billingStatus, currencyCode, metadata, captureRequest, registerGuard } = useBillingCurrency()
  const mutationBusy = useRef(false)
  const mutationSubmitted = useRef(false)
  useEffect(() => registerGuard({ isBusy: () => mutationBusy.current, isDirty: () => false,
    cleanup: async () => {}, discard: () => {} }), [registerGuard, billingStatus])
  const requestTicket = useRef(0)
  const [loadedEpoch, setLoadedEpoch] = useState(-1)
  const [loadError, setLoadError] = useState(false)
  const statusOptions = STATUS_OPTION_KEYS.map(o => ({ label: t(o.key), value: o.value }))
  const [form] = Form.useForm<AccountFilters>()
  const [selectedRowKeys, setSelectedRowKeys] = useState<React.Key[]>([])
  const [data, setData] = useState<AccountRecord[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(false)
  const [filters, setFilters] = useState<AccountFilters>({})
  const [pagination, setPagination] = useState({ page: 1, size: 10 })

  /** 加載賬戶列表 */
  const loadAccounts = useCallback(async () => {
    const ticket = ++requestTicket.current
    if (billingStatus !== 'legacy' && (billingStatus !== 'ready' || !currencyCode)) return
    const scope = billingStatus === 'legacy' ? null : captureRequest()
    const query: FinAccountQuery = { ...filters, ...(scope ? { currencyCode: scope.expectedCurrencyCode } : {}), page: pagination.page, size: pagination.size }
    setLoading(true)
    setLoadError(false)
    try {
      const res = await fetchFinAccounts(query, scope?.signal)
      if (ticket !== requestTicket.current || (scope && !scope.isCurrent())) return
      if (!scope && res.records?.some(record => record.currencyCode && record.currencyCode !== LEGACY_BILLING_CURRENCY_CODE)) throw new Error('FIN_ACCOUNTS_INVALID')
      setData(res.records ?? [])
      setTotal(res.total ?? 0)
      setLoadedEpoch(epoch)
    } catch {
      if (ticket !== requestTicket.current || (scope && !scope.isCurrent())) return
      setData([]); setTotal(0); setLoadError(true)
    } finally {
      scope?.release()
      if (ticket === requestTicket.current) setLoading(false)
    }
  }, [filters, pagination, billingStatus, currencyCode, captureRequest, epoch])

  const cancelRequest = useCallback(() => { ++requestTicket.current }, [])
  useEffect(() => {
    void loadAccounts()
    return cancelRequest
  }, [loadAccounts, cancelRequest])
  useEffect(() => { setSelectedRowKeys([]); setPagination(previous => ({ ...previous, page: 1 })) }, [epoch])

  /** 查詢 */
  const handleSearch = () => {
    setFilters(form.getFieldsValue())
    setPagination(prev => ({ ...prev, page: 1 }))
  }

  /** 重置 */
  const handleReset = () => {
    form.resetFields()
    setFilters({})
    setPagination(prev => ({ ...prev, page: 1 }))
  }

  /** 凍結賬戶 */
  const handleFreeze = (record: AccountRecord) => {
    if ((billingStatus !== 'legacy' && !record.currencyCode) || mutationBusy.current) return
    mutationBusy.current = true
    Modal.confirm({
      className: 'custom-confirm-modal',
      icon: <div className="confirm-icon-wrapper"><span className="confirm-icon-text">!</span></div>,
      title: t('accountBalance.freezeTitle'),
      content: t('accountBalance.freezeContent', { name: record.groupName }),
      okText: t('accountBalance.freezeOk'),
      cancelText: t('common.cancel'),
      okButtonProps: { danger: true },
      onCancel: () => { if (!mutationSubmitted.current) mutationBusy.current = false },
      onOk: async () => {
        if (mutationSubmitted.current) throw new Error(t('billing.switchNotApplied'))
        mutationSubmitted.current = true
        await freezeFinAccount(record.groupId, record.brand, billingStatus === 'legacy' ? undefined : record.currencyCode)
        message.success(t('accountBalance.freezeSuccess', { name: record.groupName }))
        await loadAccounts()
        mutationSubmitted.current = false
        mutationBusy.current = false
      },
    })
  }

  /** 解凍賬戶 */
  const handleUnfreeze = (record: AccountRecord) => {
    if ((billingStatus !== 'legacy' && !record.currencyCode) || mutationBusy.current) return
    mutationBusy.current = true
    Modal.confirm({
      className: 'custom-confirm-modal',
      icon: <div className="confirm-icon-wrapper"><span className="confirm-icon-text">!</span></div>,
      title: t('accountBalance.unfreezeTitle'),
      content: t('accountBalance.unfreezeContent', { name: record.groupName }),
      okText: t('accountBalance.unfreezeOk'),
      cancelText: t('common.cancel'),
      onCancel: () => { if (!mutationSubmitted.current) mutationBusy.current = false },
      onOk: async () => {
        if (mutationSubmitted.current) throw new Error(t('billing.switchNotApplied'))
        mutationSubmitted.current = true
        await unfreezeFinAccount(record.groupId, record.brand, billingStatus === 'legacy' ? undefined : record.currencyCode)
        message.success(t('accountBalance.unfreezeSuccess', { name: record.groupName }))
        await loadAccounts()
        mutationSubmitted.current = false
        mutationBusy.current = false
      },
    })
  }

  /** 跳轉充值頁面 */
  const openRecharge = (record: AccountRecord) => {
    navigate(`/recharge-add?groupId=${record.groupId}&groupName=${encodeURIComponent(record.groupName)}&brand=${record.brand}`)
  }

  /** 跳轉轉賬頁面 */
  const openTransfer = (record: AccountRecord) => {
    navigate(`/transfer-add?groupId=${record.groupId}&groupName=${encodeURIComponent(record.groupName)}&brand=${record.brand}`)
  }

  /** 跳轉扣款頁面 */
  const openDeduct = (record: AccountRecord) => {
    navigate(`/deduct-add?groupId=${record.groupId}&groupName=${encodeURIComponent(record.groupName)}&brand=${record.brand}`)
  }

  /** 操作按钮 - 正常状态 */
  const NormalActions = ({ record }: { record: AccountRecord }) => (
    <Space size={0} split={<span className="action-split">|</span>}>
      {hasPermission('account-balance:edit') && (
        <>
          <Button type="link" size="small" onClick={() => openRecharge(record)}>{t('accountBalance.recharge')}</Button>
          <Button type="link" size="small" onClick={() => openTransfer(record)}>{t('accountBalance.transfer')}</Button>
          <Button type="link" size="small" onClick={() => openDeduct(record)}>{t('accountBalance.deduct')}</Button>
          <Button type="link" size="small" danger onClick={() => handleFreeze(record)}>{t('accountBalance.freeze')}</Button>
        </>
      )}
      <Button type="link" size="small" onClick={() => navigate('/detail-query')}>{t('accountBalance.detail')}</Button>
      <Button type="link" size="small" onClick={() => navigate('/batch-query')}>{t('accountBalance.batchQuery')}</Button>
    </Space>
  )

  /** 操作按钮 - 冻结状态 */
  const FrozenActions = ({ record }: { record: AccountRecord }) => (
    <Space size={0} split={<span className="action-split">|</span>}>
      {hasPermission('account-balance:edit') && (
        <Button type="link" size="small" onClick={() => handleUnfreeze(record)}>{t('accountBalance.unfreeze')}</Button>
      )}
      <Button type="link" size="small" onClick={() => navigate('/detail-query')}>{t('accountBalance.detail')}</Button>
      <Button type="link" size="small" onClick={() => navigate('/batch-query')}>{t('accountBalance.batchQuery')}</Button>
    </Space>
  )

  /** 操作按钮 - 合并冻结状态 */
  const MergeFrozenActions = ({ record: _record }: { record: AccountRecord }) => (
    <Space size={0} split={<span className="action-split">|</span>}>
      <Button type="link" size="small" onClick={() => navigate('/detail-query')}>{t('accountBalance.detail')}</Button>
      <Button type="link" size="small" onClick={() => navigate('/batch-query')}>{t('accountBalance.batchQuery')}</Button>
    </Space>
  )

  /** 列配置元数据 */
  const columnMeta = useMemo(() => [
    { key: 'groupId', title: t('accountBalance.colGroupId') },
    { key: 'groupName', title: t('accountBalance.colGroupName') },
    { key: 'brand', title: t('accountBalance.colBrand') },
    { key: 'virtualBalance', title: t('accountBalance.colVirtualBalance') },
    { key: 'actualBalance', title: t('accountBalance.colActualBalance') },
    { key: 'status', title: t('accountBalance.colStatus') },
    { key: 'action', title: t('accountBalance.colAction') },
  ], [t])

  const { configComponent, applyConfig } = useColumnConfig('account-balance', columnMeta, [
    { key: 'action', visible: true, locked: 'tail' },
  ])

  // 仅确认旧接口缺失时沿用原 MOP 数值字段；不生成假 money 或数据库币种快照。
  const legacyAmount = (amount: number) => Number.isFinite(amount)
    ? `${LEGACY_BILLING_CURRENCY_CODE} ${amount.toLocaleString(i18n.language, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '--'
  const columns: TableColumnsType<AccountRecord> = [
    {
      title: t('accountBalance.colGroupId'),
      dataIndex: 'groupId',
      key: 'groupId',
      width: 120,
    },
    {
      title: t('accountBalance.colGroupName'),
      dataIndex: 'groupName',
      key: 'groupName',
      width: 200,
    },
    {
      title: t('accountBalance.colBrand'),
      dataIndex: 'brand',
      key: 'brand',
      width: 100,
      render: (val: string) => (
        <BrandTag value={val} />
      ),
    },
    {
      title: t('accountBalance.colVirtualBalance'),
      dataIndex: 'virtualBalance',
      key: 'virtualBalance',
      width: 160,
      align: 'right',
      render: (_: number, record) => billingStatus === 'legacy' ? legacyAmount(record.virtualBalance) : <MoneyAmount amount={record.money?.amounts.virtualBalance}
        currency={metadata?.currencies.find(currency => currency.currencyCode === record.currencyCode)} display="iso" />,
    },
    {
      title: t('accountBalance.colActualBalance'),
      dataIndex: 'actualBalance',
      key: 'actualBalance',
      width: 160,
      align: 'right',
      render: (_: number, record) => billingStatus === 'legacy' ? legacyAmount(record.actualBalance) : <MoneyAmount amount={record.money?.amounts.actualBalance}
        currency={metadata?.currencies.find(currency => currency.currencyCode === record.currencyCode)} display="iso" />,
    },
    {
      title: t('accountBalance.colStatus'),
      dataIndex: 'status',
      key: 'status',
      width: 110,
      render: (status: string) => {
        const info = STATUS_MAP_KEYS[status]
        return info ? <Tag color={info.color}>{t(info.key)}</Tag> : status
      },
    },
    {
      title: t('accountBalance.colAction'),
      key: 'action',
      width: 280,
      render: (_, record) => {
        if (record.status === 'normal') {
          return <NormalActions record={record} />
        }
        if (record.status === 'frozen') {
          return <FrozenActions record={record} />
        }
        if (record.status === 'mergeFrozen') {
          return <MergeFrozenActions record={record} />
        }
        return null
      },
    },
  ]

  return (
    <div className="content-area">
      {(loadError || billingStatus === 'error') && <Alert type="error" showIcon message={t('billing.loadFailed')} />}
      {/* 查询区域 */}
      <div className="search-section">
        <Form layout="inline" form={form}>
          <Form.Item label={t('accountBalance.colGroupId')} name="groupId">
            <Input placeholder={t('accountBalance.groupIdPlaceholder')} allowClear />
          </Form.Item>
          <Form.Item label={t('accountBalance.colGroupName')} name="groupName">
            <Input placeholder={t('accountBalance.groupNamePlaceholder')} allowClear />
          </Form.Item>
          <Form.Item label={t('accountBalance.colBrand')} name="brand">
            <Select placeholder={t('common.all')} options={brandOptions} allowClear />
          </Form.Item>
          <Form.Item label={t('accountBalance.colStatus')} name="status">
            <Select placeholder={t('common.all')} options={statusOptions} allowClear />
          </Form.Item>
          <Form.Item>
            <div className="search-actions">
              <Button type="primary" icon={<SearchOutlined />} onClick={handleSearch}>{t('common.search')}</Button>
              <Button icon={<ReloadOutlined />} onClick={handleReset}>{t('common.reset')}</Button>
            </div>
          </Form.Item>
        </Form>
      </div>

      {/* 功能区域 */}
      <div className="action-section">
        <div className="action-section-left">
          {hasPermission('account-balance:edit') && (
            <Button icon={<MergeCellsOutlined />} onClick={() => navigate('/merge-add')}>
              {t('accountBalance.merge')}
            </Button>
          )}
          {hasPermission('account-balance:export') && (
            <Button className="btn-export" icon={<ExportOutlined />}>
              {t('common.export')}
            </Button>
          )}
        </div>
        <div className="action-section-right">
          {configComponent}
        </div>
      </div>

      {/* 数据列表区域 */}
      <div className="table-section">
        <Table<AccountRecord>
          rowKey={record => `${record.groupId}:${record.brand}:${record.currencyCode}`}
          loading={loading || billingStatus === 'loading'}
          rowSelection={{
            selectedRowKeys,
            onChange: setSelectedRowKeys,
          }}
          columns={applyConfig(columns)}
          dataSource={(billingStatus === 'ready' || billingStatus === 'legacy') && loadedEpoch === epoch ? data : []}
          pagination={{
            current: pagination.page,
            pageSize: pagination.size,
            total: loadedEpoch === epoch ? total : 0,
            showTotal: (total) => t('common.total', { count: total }),
            showSizeChanger: true,
            pageSizeOptions: ['10', '20', '50', '100'],
            showQuickJumper: true,
            onChange: (page, size) => setPagination(previous => ({ page: previous.size !== size ? 1 : page, size })),
          }}
          size="middle"
          bordered={false}
          scroll={{ x: 1200 }}
        />
      </div>
    </div>
  )
}
