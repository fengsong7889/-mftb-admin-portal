/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Button, DatePicker, Empty, Form, message, Select, Space, Table, Tag, Tooltip } from 'antd'
import type { ColumnsType } from 'antd/es/table'
import { ExportOutlined, ReloadOutlined, SearchOutlined } from '@ant-design/icons'
import { useTranslation } from 'react-i18next'
import dayjs, { type Dayjs } from 'dayjs'
import DetailPageHeader from '@/components/DetailPageHeader'
import BrandTag from '@/components/BrandTag'
import { useColumnConfig } from '@/hooks/useColumnConfig'
import { getBrandLabel } from '@/constants/brand'
import { fetchGiftAvailableSummary, fetchGiftBrandSummary, fetchMerchantGiftLedger, type GiftAvailableSummary, type MerchantGiftLedgerItem, type MerchantGiftLedgerSummary } from '@/api/gift'
import { useMerchantSession } from '@/pages/MerchantSession/MerchantSessionContext'
import { getGiftTradeDisplay } from '../AppPreview/giftLedgerDisplay'
import { isMerchantAccount, ledgerGroupOptions } from './ledgerScope'
import { buildCsv, downloadCsv } from './csvExport'
import './LedgerStats.css'

const { RangePicker } = DatePicker

const AD_TYPE_VALUES = ['new_store', 'revival', 'popular_merchant', 'golden_signboard', 'traffic_ad']
const TRADE_VALUES = ['incoming', 'consume', 'deduct', 'expire', 'refund']
/** 導出上限：與推廣金明細同口径，單次 capped 取數 */
const EXPORT_MAX_ROWS = 5000

/** 查詢區默認口徑：近 30 天（含今日） */
const defaultRange = (): [Dayjs, Dayjs] => [dayjs().subtract(29, 'day'), dayjs()]
const dateText = (value: Dayjs | null | undefined) => value?.format('YYYY-MM-DD')

/** 已提交的篩選快照：額度格快捷篩選與「查詢」/「重置」都只換這一份，表格與統計卡片共用 */
interface AppliedFilters {
  from?: string
  to?: string
  adType?: string
  tradeType?: string
}

export default function GiftDetail({ embedded = false }: { embedded?: boolean }) {
  const { t } = useTranslation('merchantPromotion')
  // 消費流水標籤复用商家 APP 同一套 merchantApp.giftTag* 譯名（六语齐备、缺键回退英文），與 APP 明細屏口徑一致
  const { t: tapp } = useTranslation('merchantApp')
  const { t: tc } = useTranslation('common')
  const { storeId, storeCode, brand, businessType, stores, store, brands, groupCode, setStore } = useMerchantSession()
  // 品牌筛选支持「全部」（默认）：全部走門店级跨品牌汇总/账本，指定品牌走品牌级接口；本地筛选不写会话上下文
  const [brandPick, setBrandPick] = useState<string>('all')
  const effectiveBrand = brandPick !== 'all' && brands.includes(brandPick) ? brandPick : 'all'
  // 集團選擇入查詢區（原全局上下文條已撤）：商家帳號單集團禁用，平台會話可選授權集團；
  // 切集團即落到該集團首個門店（贈送是門店維度，必須有門店才有賬本）
  const groupOptions = useMemo(() => ledgerGroupOptions(stores), [stores])
  const [pickGroup, setPickGroup] = useState<string>()
  const effectiveGroup = pickGroup && groupOptions.some(option => option.value === pickGroup)
    ? pickGroup
    : groupCode && groupOptions.some(option => option.value === groupCode)
      ? groupCode
      : groupOptions[0]?.value ?? ''
  const groupStores = useMemo(() => stores.filter(item => item.groupCode === effectiveGroup), [effectiveGroup, stores])
  const merchantAccount = isMerchantAccount()
  const handleGroupChange = (value: string) => {
    setPickGroup(value)
    const first = stores.find(item => item.groupCode === value)
    if (first) setStore(first.storeCode)
  }
  const [summary, setSummary] = useState<GiftAvailableSummary | null>(null)
  const [ledgerSummary, setLedgerSummary] = useState<MerchantGiftLedgerSummary | null>(null)
  const [rows, setRows] = useState<MerchantGiftLedgerItem[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [page, setPage] = useState(1)
  const [size, setSize] = useState(20)
  const [range, setRange] = useState<[Dayjs | null, Dayjs | null] | null>(defaultRange())
  const [adType, setAdType] = useState<string>()
  const [tradeType, setTradeType] = useState<string>()
  const [applied, setApplied] = useState<AppliedFilters>(() => ({ from: dateText(defaultRange()[0]), to: dateText(defaultRange()[1]) }))
  const [revision, setRevision] = useState(0)

  const queryParams = useCallback(() => ({
    storeId: storeId as number, businessType,
    brand: effectiveBrand === 'all' ? undefined : effectiveBrand,
    adType: applied.adType, tradeType: applied.tradeType,
    startDate: applied.from, endDate: applied.to,
  }), [applied, businessType, effectiveBrand, storeId])

  const load = useCallback(async () => {
    if (storeId == null) return
    setLoading(true)
    setFailed(false)
    try {
      const result = await fetchMerchantGiftLedger({ ...queryParams(), page, size })
      setRows(result.records ?? [])
      setTotal(result.total ?? 0)
      setLedgerSummary(result.summary ?? null)
    } catch {
      setRows([])
      setTotal(0)
      setLedgerSummary(null)
      setFailed(true)
    } finally {
      setLoading(false)
    }
  }, [page, queryParams, size, storeId])

  useEffect(() => { void load() }, [load, revision])
  useEffect(() => {
    let active = true
    if (storeId == null) return
    // 可用額度與賬本同口徑：指定品牌走集團+品牌+門店收斂；「全部」走門店級跨品牌匯總（既有接口，不前端拼數）
    const request = effectiveBrand === 'all'
      ? fetchGiftAvailableSummary(storeId, businessType)
      : groupCode ? fetchGiftBrandSummary(groupCode, effectiveBrand, businessType, storeId) : Promise.resolve(null)
    void request.then(result => { if (active) setSummary(result) }).catch(() => { if (active) setSummary(null) })
    return () => { active = false }
  }, [businessType, effectiveBrand, groupCode, revision, storeId])

  /** 天數與曝光分列，不跨單位相加；兩項都為 0 時顯示 0，與 APP 贈送額度同规则 */
  const dualText = useCallback((days: number, exposures: number) => {
    if (days <= 0 && exposures <= 0) return '0'
    const parts: string[] = []
    if (days > 0) parts.push(`${days}${t('dayUnit')}`)
    if (exposures > 0) parts.push(`${exposures}${t('exposureUnit')}`)
    return parts.join(' · ')
  }, [t])

  /** 交易類型展示：到賬保留本頁「到賬」口徑；消費流水的後端原始值（ad_purchase/manual_deduct/auto_expire/ad_refund*）
   *  走 APP 同一個 getGiftTradeDisplay 映射成 giftTag* 標籤，未知類型回落「變動」，不露原始枚举值。 */
  const tradeLabel = useCallback((row: MerchantGiftLedgerItem) => row.kind === 'incoming'
    ? t('giftIncoming')
    : tapp(getGiftTradeDisplay(row.tradeType ?? '', row.change).tagKey), [t, tapp])

  const handleSearch = () => {
    setApplied({ from: dateText(range?.[0]), to: dateText(range?.[1]), adType, tradeType })
    setPage(1)
  }
  const handleReset = () => {
    const next = defaultRange()
    setRange(next)
    setAdType(undefined)
    setTradeType(undefined)
    setApplied({ from: dateText(next[0]), to: dateText(next[1]) })
    setPage(1)
  }

  const columnMeta = useMemo(() => [
    { key: 'date', title: t('colDate') },
    { key: 'tradeType', title: t('colTradeType') },
    { key: 'adType', title: t('colAdType') },
    { key: 'change', title: t('colChange') },
    { key: 'remaining', title: t('colRemaining') },
    { key: 'group', title: t('colGroup') },
    { key: 'store', title: t('colStoreIdName') },
    { key: 'brand', title: t('brand') },
    { key: 'giftId', title: t('colGiftId') },
    { key: 'orderNo', title: t('colOrderNo') },
    { key: 'remark', title: t('colRemark') },
  ], [t])
  // 交易類型 Tag 色：與推廣金明細同一套語義色（到賬綠/消費橙/扣除紅/退還藍/過期灰）
  const tradeTagColor = (row: MerchantGiftLedgerItem) => row.kind === 'incoming' ? 'success'
    : ({ ad_purchase: 'warning', manual_deduct: 'error', ad_refund_restore: 'processing', ad_refund: 'processing' }[row.tradeType ?? ''] ?? 'default')
  const { configComponent, applyConfig } = useColumnConfig('merchant-promotion-gift-detail', columnMeta, [
    { key: 'date', visible: true, locked: 'head' as const },
  ])
  const columns: ColumnsType<MerchantGiftLedgerItem> = [
    { key: 'date', dataIndex: 'date', title: t('colDate'), width: 130 },
    { key: 'tradeType', title: t('colTradeType'), width: 120, render: (_, row) => <Tag color={tradeTagColor(row)}>{tradeLabel(row)}</Tag> },
    { key: 'adType', dataIndex: 'adType', title: t('colAdType'), width: 150, render: value => t(`giftType.${value}`, { defaultValue: value }) },
    {
      key: 'change', dataIndex: 'change', title: t('colChange'), width: 110, align: 'right',
      render: (value: number, row) => <span className={value > 0 ? 'merchant-fin-amount--in' : 'merchant-fin-amount--deduct'}>{`${value > 0 ? '+' : ''}${value} ${row.unit === 'day' ? t('dayUnit') : t('exposureUnit')}`}</span>,
    },
    { key: 'remaining', dataIndex: 'remaining', title: t('colRemaining'), width: 120, align: 'right', render: (value, row) => value == null ? '--' : `${value} ${row.unit === 'day' ? t('dayUnit') : t('exposureUnit')}` },
    {
      // 集團雙行：ID 在上（灰色小字）、名稱在下，與推廣金明細同款
      key: 'group', title: t('colGroup'), width: 170,
      render: (_, row) => (
        <Space direction="vertical" size={0}>
          <span className="merchant-fin-cell__sub">{row.groupCode || '--'}</span>
          <span>{row.groupName || '--'}</span>
        </Space>
      ),
    },
    {
      key: 'store', title: t('colStoreIdName'), width: 170,
      render: (_, row) => (
        <Space direction="vertical" size={0}>
          <span className="merchant-fin-cell__sub">{row.storeCode || '--'}</span>
          <span>{row.storeName || '--'}</span>
        </Space>
      ),
    },
    { key: 'brand', dataIndex: 'brand', title: t('brand'), width: 110, render: (value: string | null) => value ? <BrandTag value={value} /> : '--' },
    { key: 'giftId', dataIndex: 'giftId', title: t('colGiftId'), width: 150 },
    { key: 'orderNo', dataIndex: 'orderNo', title: t('colOrderNo'), width: 180 },
    {
      // 備註只展示消費流水的備註（到賬行不展示）；超寬省略號，懸浮 Tooltip 看全文
      key: 'remark', title: t('colRemark'), width: 220,
      render: (_, row) => row.kind !== 'consume' || !row.remark ? '--' : (
        <Tooltip title={row.remark}>
          <span className="merchant-gift-remark-ellipsis">{row.remark}</span>
        </Tooltip>
      ),
    },
  ]

  /** 導出當前篩選下的贈送賬本（到賬＋消費合併口徑，與表格一致） */
  const handleExport = async () => {
    if (storeId == null) return
    if (total <= 0) { message.info(t('exportEmpty')); return }
    setExporting(true)
    try {
      const result = await fetchMerchantGiftLedger({ ...queryParams(), page: 1, size: Math.min(total, EXPORT_MAX_ROWS) })
      const records = result.records ?? []
      const csv = buildCsv(columnMeta.map(meta => meta.title), records.map(row => [
        row.date,
        tradeLabel(row),
        t(`giftType.${row.adType}`, { defaultValue: row.adType }),
        `${row.change > 0 ? '+' : ''}${row.change} ${row.unit === 'day' ? t('dayUnit') : t('exposureUnit')}`,
        row.remaining == null ? '--' : `${row.remaining} ${row.unit === 'day' ? t('dayUnit') : t('exposureUnit')}`,
        row.groupCode || '--', row.storeCode || '--', row.brand || '--',
        row.giftId, row.orderNo, row.kind === 'consume' ? row.remark : '--',
      ]))
      downloadCsv(`${t('giftDetail')}_${dayjs().format('YYYYMMDD-HHmm')}.csv`, csv)
      message.success(t('exportDone', { count: records.length }))
    } catch {
      message.error(t('exportFailed'))
    } finally {
      setExporting(false)
    }
  }

  /** 額度格點擊即篩選：與 APP 贈送明細的按廣告類型額度格同交互，再點一次取消篩選 */
  const pickAdType = (value: string) => {
    const next = adType === value ? undefined : value
    setAdType(next)
    setApplied(current => ({ ...current, adType: next }))
    setPage(1)
  }

  return (
    <div>
      {!embedded && <DetailPageHeader title={t('giftDetail')} meta={`${storeCode} · ${getBrandLabel(brand)}`} onBack={() => history.back()} />}
      {/* 查詢區標準样式（對齊算法庫列表）：集團/品牌/門店選擇入查詢區（原全局上下文條已撤），
          集團與門店切換即重查（贈送是門店維度），品牌切換即換品牌口徑；日期/類型按「查詢」生效 */}
      <div className="search-section">
        <Form layout="inline" onFinish={handleSearch}>
          <Form.Item label={t('colGroup')}>
            <Select aria-label={t('colGroup')} placeholder={t('selectGroup')} value={effectiveGroup || undefined} onChange={handleGroupChange}
              disabled={merchantAccount || groupOptions.length <= 1} showSearch optionFilterProp="label" style={{ minWidth: 220 }} options={groupOptions} />
          </Form.Item>
          <Form.Item label={t('brand')}>
            <Select aria-label={t('brand')} placeholder={t('brand')} value={effectiveBrand} onChange={setBrandPick}
              disabled={!store} style={{ minWidth: 130 }}
              options={[{ value: 'all', label: tc('all') }, ...brands.map(value => ({ value, label: getBrandLabel(value) }))]} />
          </Form.Item>
          <Form.Item label={t('colStoreIdName')}>
            <Select aria-label={t('colStoreIdName')} placeholder={t('selectStore')} value={storeCode || undefined} onChange={setStore}
              showSearch optionFilterProp="label" style={{ minWidth: 200 }}
              options={groupStores.map(item => ({ value: item.storeCode, label: `${item.storeName}（${item.storeCode}）` }))} />
          </Form.Item>
          <Form.Item label={t('colDate')}>
            <RangePicker value={range} onChange={setRange} />
          </Form.Item>
          <Form.Item label={t('colAdType')}>
            <Select aria-label={t('colAdType')} placeholder={t('colAdType')} value={adType} onChange={setAdType} allowClear style={{ minWidth: 160 }}
              options={AD_TYPE_VALUES.map(value => ({ value, label: t(`giftType.${value}`, { defaultValue: value }) }))} />
          </Form.Item>
          <Form.Item label={t('colTradeType')}>
            <Select aria-label={t('colTradeType')} placeholder={t('colTradeType')} value={tradeType} onChange={setTradeType} allowClear style={{ minWidth: 140 }}
              options={TRADE_VALUES.map(value => ({ value, label: t(`giftTrade.${value}`) }))} />
          </Form.Item>
          <Form.Item>
            <div className="search-actions">
              <Button type="primary" htmlType="submit" icon={<SearchOutlined />}>{t('search')}</Button>
              <Button icon={<ReloadOutlined />} onClick={handleReset}>{t('reset')}</Button>
            </div>
          </Form.Item>
        </Form>
      </div>
      {storeId == null ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('selectStoreHint')} />
      ) : (<>
      {/* 統計卡片在查詢區之後、操作區之前：可用額度為門店+品牌+業務口径，到賬/消耗由服務端按同一組篩選聚合 */}
      <div className="merchant-ledger-stats" key={`stats:${storeCode}:${effectiveBrand}:${applied.from}:${applied.to}:${applied.adType}:${applied.tradeType}:${revision}`}>
        <div className="merchant-ledger-stat merchant-ledger-stat--success">
          <span>{t('availableDays')}</span>
          <b>{summary?.totalDays ?? '--'}</b>
          <em>{t('giftAccountHint')}</em>
        </div>
        <div className="merchant-ledger-stat merchant-ledger-stat--success">
          <span>{t('availableExposures')}</span>
          <b>{summary?.totalExposures ?? '--'}</b>
          <em>{t('giftAccountHint')}</em>
        </div>
        <div className="merchant-ledger-stat">
          <span>{t('statGiftIn')}</span>
          <b>{failed ? '--' : dualText(ledgerSummary?.dayIn ?? 0, ledgerSummary?.exposureIn ?? 0)}</b>
          <em>{t('statFilterHint')}</em>
        </div>
        <div className="merchant-ledger-stat merchant-ledger-stat--danger">
          <span>{t('statGiftOut')}</span>
          <b>{failed ? '--' : dualText(ledgerSummary?.dayOut ?? 0, ledgerSummary?.exposureOut ?? 0)}</b>
          <em>{t('statFilterHint')} · {t('statGiftCount', { count: failed ? 0 : total })}</em>
        </div>
      </div>
      {summary != null && summary.items.length > 0 && (
        <div className="merchant-gift-accounts">
          <span className="merchant-gift-accounts__hint">{t('giftAccountTitle')} · {t('giftAccountHint')}</span>
          {summary.items.map(item => (
            <button
              key={item.adType}
              type="button"
              className={`merchant-gift-account${adType === item.adType ? ' is-active' : ''}${item.available <= 0 ? ' is-zero' : ''}`}
              onClick={() => pickAdType(item.adType)}
            >
              <span>{t(`giftType.${item.adType}`, { defaultValue: item.adType })}</span>
              <b>{item.available}{item.unit === 'day' ? t('dayUnit') : t('exposureUnit')}</b>
            </button>
          ))}
        </div>
      )}
      <div className="action-section">
        <div className="action-section-left">
          <Button className="btn-export" icon={<ExportOutlined />} loading={exporting} onClick={() => void handleExport()}>{tc('export')}</Button>
        </div>
        <div className="action-section-right">{configComponent}</div>
      </div>
      {/* 到账与消费合并分页：两表主键同数值空间会撞 key，必须用 kind+id 复合键，否则切换筛选时 React 复用旧行 */}
      {failed ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('loadFailed')}><Button type="primary" onClick={() => setRevision(value => value + 1)}>{t('retry')}</Button></Empty> : (
        <Table rowKey={row => `${row.kind}-${row.id}`} loading={loading} columns={applyConfig(columns)} dataSource={rows} scroll={{ x: 1650 }}
          pagination={{ current: page, pageSize: size, total, showSizeChanger: true, showQuickJumper: true, pageSizeOptions: ['10', '20', '50', '100'], showTotal: count => t('total', { count }), onChange: (nextPage, nextSize) => { setPage(nextSize !== size ? 1 : nextPage); setSize(nextSize) } }} />
      )}
      </>)}
    </div>
  )
}