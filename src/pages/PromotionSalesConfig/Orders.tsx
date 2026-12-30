/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Button, DatePicker, Empty, Select, Space, Table, Tabs, Tag } from 'antd'
import type { ColumnsType } from 'antd/es/table'
import { ReloadOutlined, SearchOutlined } from '@ant-design/icons'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import dayjs, { type Dayjs } from 'dayjs'
import { useColumnConfig } from '@/hooks/useColumnConfig'
import { fetchAdOrders, fetchAdOrderProductOptions, type AdOrder } from '@/api/adPromotion'
import { useMerchantSession } from '@/pages/MerchantSession/MerchantSessionContext'
import { buildMerchantOrderDetailUrl, MERCHANT_BUSINESS } from '@/pages/_shared/ad-promotion/merchantPromotionContext'
import { RECOMMEND_TYPE_CONFIGS } from '../_shared/ad-promotion/types'
import './Orders.css'

const { RangePicker } = DatePicker
type OrderTab = 'active' | 'all' | 'pending' | 'promoting' | 'completed' | 'refunded'
const TAB_STATUS: Partial<Record<OrderTab, number>> = { pending: 1, promoting: 2, completed: 3, refunded: 4 }

function statusMeta(status: number, t: (key: string) => string): { label: string; color: string } {
  return {
    1: { label: t('statusPending'), color: 'blue' },
    2: { label: t('statusPromoting'), color: 'green' },
    3: { label: t('statusCompleted'), color: 'purple' },
    4: { label: t('statusRefunded'), color: 'red' },
    5: { label: t('statusCancelled'), color: 'default' },
  }[status] ?? { label: String(status), color: 'default' }
}

export default function Orders() {
  const { t } = useTranslation('merchantPromotion')
  const [searchParams] = useSearchParams()
  const { storeCode, groupCode, brand, business, orderChannels, currencyCode, ready } = useMerchantSession()
  const initialType = RECOMMEND_TYPE_CONFIGS.find(item => item.name === searchParams.get('type'))?.type
  const [tab, setTab] = useState<OrderTab>('active')
  const [algoType, setAlgoType] = useState<number | undefined>(initialType)
  const [targetType, setTargetType] = useState<number>()
  const [productId, setProductId] = useState<string>()
  const [productOptions, setProductOptions] = useState<{ value: string; label: string }[]>([])
  const [range, setRange] = useState<[Dayjs | null, Dayjs | null] | null>([dayjs().subtract(29, 'day'), dayjs()])
  const [rows, setRows] = useState<AdOrder[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)
  const [page, setPage] = useState(1)
  const [size, setSize] = useState(20)
  const [revision, setRevision] = useState(0)

  const load = useCallback(async () => {
    if (!ready || !storeCode || !groupCode || !brand) return
    setLoading(true)
    setFailed(false)
    try {
      const result = await fetchAdOrders({
        page, size, groupCode, storeCode, brand, channels: orderChannels, algoType,
        status: TAB_STATUS[tab], promotionPhase: tab === 'active' ? 'active' : undefined,
        targetType: business === MERCHANT_BUSINESS.GROUP_BUY ? targetType : undefined,
        productId: business === MERCHANT_BUSINESS.GROUP_BUY ? productId : undefined,
        startDate: range?.[0]?.format('YYYY-MM-DD'), endDate: range?.[1]?.format('YYYY-MM-DD'),
      })
      setRows(result.records ?? [])
      setTotal(result.total ?? 0)
    } catch {
      setRows([])
      setTotal(0)
      setFailed(true)
    } finally {
      setLoading(false)
    }
  }, [algoType, brand, business, groupCode, orderChannels, page, range, ready, size, storeCode, tab, targetType, productId])

  useEffect(() => { void load() }, [load, revision])

  const searchProducts = useCallback(async (keyword: string) => {
    if (!ready || business !== MERCHANT_BUSINESS.GROUP_BUY) return
    try {
      const result = await fetchAdOrderProductOptions({ keyword: keyword || undefined, page: 1, size: 30, groupCode, storeCode, channels: orderChannels })
      setProductOptions((result.records ?? []).map(item => ({ value: item.productId, label: `${item.productId} - ${item.productName || ''}` })))
    } catch {
      setProductOptions([])
    }
  }, [business, groupCode, orderChannels, ready, storeCode])

  useEffect(() => { if (business === MERCHANT_BUSINESS.GROUP_BUY) void searchProducts('') }, [business, searchProducts])

  const columnMeta = useMemo(() => [
    { key: 'orderNo', title: t('colOrderNo') },
    { key: 'adName', title: t('colAdName') },
    { key: 'target', title: t('colTarget') },
    { key: 'store', title: t('colStore') },
    { key: 'brand', title: t('colBrand') },
    { key: 'channel', title: t('colChannel') },
    { key: 'amount', title: t('colAmount') },
    { key: 'gift', title: t('colGift') },
    { key: 'status', title: t('colStatus') },
    { key: 'orderTime', title: t('colOrderTime') },
    { key: 'action', title: t('colAction') },
  ], [t])
  const { configComponent, applyConfig } = useColumnConfig('merchant-promotion-orders', columnMeta, [
    { key: 'orderNo', visible: true, locked: 'head' as const },
    { key: 'action', visible: true, locked: 'tail' as const },
  ])
  const columns: ColumnsType<AdOrder> = [
    { key: 'orderNo', dataIndex: 'orderNo', title: t('colOrderNo'), width: 180 },
    { key: 'adName', title: t('colAdName'), width: 200, render: (_, row) => <div><b>{row.adName || row.algoName || '--'}</b><div>{t(`adType.${row.algoType}`, { defaultValue: RECOMMEND_TYPE_CONFIGS.find(item => item.type === row.algoType)?.name ?? String(row.algoType) })}</div></div> },
    { key: 'target', title: t('colTarget'), width: 160, render: (_, row) => row.targetType === 2 ? `${t('targetProduct')}${row.productName ? ` · ${row.productName}` : ''}` : t('targetStore') },
    { key: 'store', title: t('colStore'), width: 180, render: (_, row) => `${row.storeName || '--'}${row.storeCode ? `（${row.storeCode}）` : ''}` },
    { key: 'brand', dataIndex: 'brand', title: t('colBrand'), width: 100 },
    { key: 'channel', dataIndex: 'channel', title: t('colChannel'), width: 120, render: value => t(`channel.${value}`, { defaultValue: String(value) }) },
    { key: 'amount', title: t('colAmount'), width: 130, align: 'right', render: (_, row) => `${currencyCode} ${Number(row.actualAmount).toFixed(2)}` },
    { key: 'gift', title: t('colGift'), width: 100, align: 'right', render: (_, row) => row.giftDays ? `${row.giftDays} ${t('dayUnit')}` : '--' },
    { key: 'status', dataIndex: 'status', title: t('colStatus'), width: 110, render: value => { const meta = statusMeta(value, t); return <Tag color={meta.color}>{meta.label}</Tag> } },
    { key: 'orderTime', title: t('colOrderTime'), width: 180, render: (_, row) => row.orderTime ? dayjs(row.orderTime).format('YYYY-MM-DD HH:mm') : '--' },
    { key: 'action', title: t('colAction'), width: 100, render: (_, row) => <Button type="link" size="small" onClick={() => { window.location.hash = buildMerchantOrderDetailUrl({ business, storeCode, brand, orderNo: row.orderNo, type: RECOMMEND_TYPE_CONFIGS.find(item => item.type === row.algoType)?.name }) }}>{t('viewDetail')}</Button> },
  ]

  return (
    <div>
      <Tabs activeKey={tab} onChange={key => { setTab(key as OrderTab); setPage(1) }} items={[
        { key: 'active', label: t('tabActive') }, { key: 'all', label: t('tabAll') }, { key: 'pending', label: t('tabPending') },
        { key: 'promoting', label: t('tabPromoting') }, { key: 'completed', label: t('tabCompleted') }, { key: 'refunded', label: t('tabRefunded') },
      ]} />
      <div className="search-section">
        <Space wrap>
          <Select aria-label={t('colAdName')} placeholder={t('colAdName')} value={algoType} onChange={setAlgoType} allowClear style={{ width: 180 }}
            options={RECOMMEND_TYPE_CONFIGS.filter(item => item.enabled).map(item => ({ value: item.type, label: item.name }))} />
          <RangePicker value={range} onChange={setRange} />
          {business === MERCHANT_BUSINESS.GROUP_BUY && <>
            <Select aria-label={t('colTarget')} placeholder={t('colTarget')} value={targetType} onChange={setTargetType} allowClear style={{ width: 140 }}
              options={[{ value: 1, label: t('targetStore') }, { value: 2, label: t('targetProduct') }]} />
            <Select aria-label={t('colProduct')} placeholder={t('colProduct')} value={productId} onChange={setProductId} allowClear showSearch filterOption={false} onSearch={searchProducts} options={productOptions} style={{ width: 240 }} />
          </>}
          <Button type="primary" icon={<SearchOutlined />} onClick={() => { setPage(1); setRevision(value => value + 1) }}>{t('search')}</Button>
          <Button icon={<ReloadOutlined />} onClick={() => setRevision(value => value + 1)}>{t('reset')}</Button>
        </Space>
      </div>
      <div className="action-section"><div className="action-section-right">{configComponent}</div></div>
      {failed ? <Empty description={t('loadFailed')}><Button type="primary" onClick={() => setRevision(value => value + 1)}>{t('retry')}</Button></Empty> : (
        <Table rowKey="id" loading={loading} columns={applyConfig(columns)} dataSource={rows} scroll={{ x: 1500 }}
          pagination={{ current: page, pageSize: size, total, showSizeChanger: true, showQuickJumper: true, pageSizeOptions: ['10', '20', '50', '100'], showTotal: count => t('total', { count }), onChange: (nextPage, nextSize) => { setPage(nextSize !== size ? 1 : nextPage); setSize(nextSize) } }} />
      )}
    </div>
  )
}
