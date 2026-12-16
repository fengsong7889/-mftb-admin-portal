/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 商家入駐（商家中台系统 · 商戶集團管理）
 * 筛选项与列照搬源系统「商家入駐」：店鋪名稱/聯繫人筛选，12 列 + 複製/跟进行操作。
 * 数据由门店派生（settle_status=1 已入駐 + 3 申請中），接口 /api/merchant-settlements。
 */
import { useState, useCallback, useEffect } from 'react'
import { Button, Space, Form, Input, Table, message, Tag } from 'antd'
import type { TableColumnsType } from 'antd'
import { SearchOutlined, ReloadOutlined, ExportOutlined } from '@ant-design/icons'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import BrandTag from '@/components/BrandTag'
import { useColumnConfig } from '@/hooks/useColumnConfig'
import { exportToCSV } from '@/utils/exportCSV'
import { formatBizChannel } from '@/constants/bizChannel'
import { sumColumnWidths } from './components/shared'
import type { MerchantSettlementItem } from '@/api/merchantSettlement'
import { SETTLE_STATUS, SETTLE_STATUS_TEXT, fetchSettledStores } from '@/api/merchantSettlement'

interface SettleFilters {
  keyword?: string
  contact?: string
}

export default function MerchantSettleList() {
  const { t } = useTranslation('merchantGroup')
  const navigate = useNavigate()
  const [form] = Form.useForm()
  const [loading, setLoading] = useState(false)
  const [dataSource, setDataSource] = useState<MerchantSettlementItem[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [size, setSize] = useState(10)
  const [filters, setFilters] = useState<SettleFilters>({})

  const loadData = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetchSettledStores({ page, size, ...filters })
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
    setFilters({
      keyword: values.keyword?.trim() || undefined,
      contact: values.contact?.trim() || undefined,
    })
    setPage(1)
  }

  const handleReset = () => {
    form.resetFields()
    setFilters({})
    setPage(1)
  }

  /** 複製門店信息（源系统行操作「複製」） */
  const handleCopy = async (record: MerchantSettlementItem) => {
    const text = `${record.storeName ?? ''}｜${record.contact ?? ''}｜${record.contactPhone ?? ''}｜${record.address ?? ''}`
    try {
      await navigator.clipboard.writeText(text)
      message.success(t('copiedStoreInfo'))
    } catch {
      message.info(t('copyContent', { text }))
    }
  }

  /** 跟進：独立表单页（禁 Modal 编辑） */
  const handleFollow = (record: MerchantSettlementItem) => {
    navigate(`/merchant-settle-follow?storeId=${record.storeId}`, { state: { record } })
  }

  const handleExport = () => {
    if (!dataSource.length) {
      message.warning(t('common:noDataToExport'))
      return
    }
    // 序號是屏面行号，导出时按当前分页真实展开（不能拿门店编码顶替）
    const exportRows = dataSource.map((record, index) => ({ ...record, seq: (page - 1) * size + index + 1 }))
    exportToCSV(`${t('settleTitle')}_${new Date().toISOString().slice(0, 10)}`, [
      { title: t('colSeq'), dataIndex: 'seq' },
      { title: t('colBelongBrand'), dataIndex: 'brand' },
      { title: t('colBizChannel'), dataIndex: 'bizChannel', render: (v: string) => formatBizChannel(v) },
      { title: t('colContact'), dataIndex: 'contact' },
      { title: t('colContactPhone'), dataIndex: 'contactPhone' },
      { title: t('colStoreNameShort'), dataIndex: 'storeName' },
      { title: t('colStoreAddress'), dataIndex: 'address' },
      { title: t('colStatus'), dataIndex: 'settleStatus', render: (v: number) => SETTLE_STATUS_TEXT[v] ?? '-' },
      { title: t('colRemark'), dataIndex: 'remark' },
      { title: t('colOperator'), dataIndex: 'operator' },
      { title: t('colOperatedAt'), dataIndex: 'operatedAt' },
    ], exportRows)
    message.success(t('common:exportSuccess'))
  }

  const columns: TableColumnsType<MerchantSettlementItem> = [
    {
      title: t('colSeq'),
      key: 'seq',
      width: 70,
      fixed: 'left',
      render: (_: unknown, __: MerchantSettlementItem, index: number) => (page - 1) * size + index + 1,
    },
    {
      title: t('colBelongBrand'),
      dataIndex: 'brand',
      key: 'brand',
      width: 130,
      render: (val: string | undefined) => {
        if (!val) return '-'
        const brands = val.split(',').map(s => s.trim()).filter(Boolean)
        return <Space size={4} wrap>{brands.map(b => <BrandTag key={b} value={b} />)}</Space>
      },
    },
    {
      title: t('colBizChannel'),
      dataIndex: 'bizChannel',
      key: 'bizChannel',
      width: 160,
      render: (val: string) => formatBizChannel(val),
    },
    { title: t('colContact'), dataIndex: 'contact', key: 'contact', width: 110, render: (v: string) => v || '-' },
    { title: t('colContactPhone'), dataIndex: 'contactPhone', key: 'contactPhone', width: 140, render: (v: string) => v || '-' },
    { title: t('colStoreNameShort'), dataIndex: 'storeName', key: 'storeName', width: 190, ellipsis: true, render: (v: string) => v || '-' },
    { title: t('colStoreAddress'), dataIndex: 'address', key: 'address', width: 240, ellipsis: true, render: (v: string) => v || '-' },
    {
      title: t('colStatus'),
      dataIndex: 'settleStatus',
      key: 'settleStatus',
      width: 100,
      render: (val: number) => (
        <Tag color={val === SETTLE_STATUS.SETTLED ? 'green' : val === SETTLE_STATUS.APPLYING ? 'blue' : 'orange'}>
          {SETTLE_STATUS_TEXT[val] ?? '-'}
        </Tag>
      ),
    },
    { title: t('colRemark'), dataIndex: 'remark', key: 'remark', width: 200, ellipsis: true, render: (v: string) => v || '-' },
    { title: t('colOperator'), dataIndex: 'operator', key: 'operator', width: 110, render: (v: string) => v || '-' },
    { title: t('colOperatedAt'), dataIndex: 'operatedAt', key: 'operatedAt', width: 180, render: (v: string) => v || '-' },
    {
      title: t('common:action'),
      key: 'action',
      width: 130,
      fixed: 'right',
      render: (_, record) => (
        <Space size={0} split={<span className="action-split">|</span>}>
          <Button type="link" size="small" onClick={() => { void handleCopy(record) }}>{t('copy')}</Button>
          <Button type="link" size="small" onClick={() => handleFollow(record)}>{t('followUp')}</Button>
        </Space>
      ),
    },
  ]

  const columnMeta = columns.map(col => ({ key: col.key as string, title: col.title as string }))
  const { configComponent, applyConfig } = useColumnConfig('merchant-settle-list', columnMeta, [
    { key: 'seq', visible: true, locked: 'head' as const },
    { key: 'action', visible: true, locked: 'tail' as const },
  ])
  const appliedColumns = applyConfig(columns) as TableColumnsType<MerchantSettlementItem>

  return (
    <div className="content-area">
      {/* 搜索區 */}
      <div className="search-section">
        <Form form={form} layout="inline">
          <Form.Item label={t('searchShopName')} name="keyword">
            <Input placeholder={t('storeKeywordPlaceholder')} allowClear />
          </Form.Item>
          <Form.Item label={t('colContact')} name="contact">
            <Input placeholder={t('contactPlaceholder')} allowClear />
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
        rowKey="storeId"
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
      <div style={{ marginTop: 8, fontSize: 12, color: 'var(--text-3)' }}>
        {t('settleDerivedNote')}
      </div>
    </div>
  )
}
