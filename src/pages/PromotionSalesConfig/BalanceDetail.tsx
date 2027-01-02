/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Button, DatePicker, Empty, Form, message, Select, Space, Spin, Table, Tag } from 'antd'
import type { ColumnsType } from 'antd/es/table'
import { ExportOutlined, ReloadOutlined, SearchOutlined } from '@ant-design/icons'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import dayjs, { type Dayjs } from 'dayjs'
import DetailPageHeader from '@/components/DetailPageHeader'
import BrandTag from '@/components/BrandTag'
import HelpPopover from '@/components/HelpPopover'
import { useColumnConfig } from '@/hooks/useColumnConfig'
import { getBrandLabel } from '@/constants/brand'
import { BIZ_CHANNEL_LABEL_MAP, BIZ_CHANNEL_OPTIONS } from '@/constants/bizChannel'
import { fetchFinAccountBalance, fetchMerchantFinDetails, splitActualGift, splitWalletBalance, type FinAccountBalance, type FinDetail, type FinMerchantDetailSummary } from '@/api/finance'
import { useMerchantSession } from '@/pages/MerchantSession/MerchantSessionContext'
import { getFinTradeTone } from '../AppPreview/finDetailDisplay'
import { isMerchantAccount, ledgerBrandOptions, ledgerGroupOptions, resolveLedgerGroup } from './ledgerScope'
import { buildCsv, downloadCsv } from './csvExport'
import './BalanceDetail.css'
import './LedgerStats.css'

const { RangePicker } = DatePicker

/** 交易類型展示鍵：後端存量值為繁中，界面文案复用「賬戶餘額」菜單 accountBalance 同一套譯名（六语齐备、缺键回退英文），不另造譯名；未知值回落原文不猜譯。 */
const TRADE_LABEL_KEYS: Record<string, string> = {
  '充值': 'tradeTypeRecharge',
  '消費': 'tradeTypeConsume',
  '扣款': 'tradeTypeDeduct',
  '退款': 'tradeTypeRefund',
  '轉入': 'tradeDirectionIn',
  '轉出': 'tradeDirectionOut',
}
const TRADE_VALUES = Object.keys(TRADE_LABEL_KEYS)
/** 與 APP finDetailDisplay 的 tone 同源：入賬綠／消費橙／扣款紅／退款藍／其餘中性 */
const TONE_TAG_COLOR = { in: 'success', consume: 'warning', deduct: 'error', refund: 'processing', neutral: 'default' } as const

/** 金額展示：商家端不展示幣種單位（口徑由查詢條件與頁頭說明承擔），千分位 + 兩位小數 */
function amount(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(Number(value))) return '--'
  return Number(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

/** 導出上限：服務端分頁接口單次最大取數，避免一次拉全庫拖垮瀏覽器 */
const EXPORT_MAX_ROWS = 5000

/** 查詢區默認口徑：近 30 天（含今日），與 APP 帳戶明細默認區間一致 */
const defaultRange = (): [Dayjs, Dayjs] => [dayjs().subtract(29, 'day'), dayjs()]
const dateText = (value: Dayjs | null | undefined) => value?.format('YYYY-MM-DD')

/** 已提交的篩選快照：只有按「查詢」/「重置」才換口徑，統計卡片與表格共用這一份 */
interface AppliedFilters {
  from?: string
  to?: string
  tradeType?: string
  deductMethod?: string
  /** 門店篩選：biz_fin_detail.store_code（集團維度流水為 --，不歸任何門店） */
  storeId?: string
  /** 業務頻道篩選：biz_channel 字典碼值（1/2/3），服務端按字典標籤分頁前過濾 */
  channel?: string
}

/** 單品牌錢包快照：總額卡隨集團+品牌取數，失敗 '--'＋重試，不偽造 0 */
interface BrandBalance {
  balance: FinAccountBalance | null
  loading: boolean
  failed: boolean
}

/** 文案內 **包裹** 的片段渲染成加強樣式；「优先/再」等顺序词单独高亮，让商家快速识别消耗顺序。 */
function renderEmphasis(text: string) {
  return text.split(/(\*\*[^*]+\*\*)/g).map((segment, segmentIndex) => {
    if (segment.startsWith('**') && segment.endsWith('**')) {
      return <strong key={`emphasis-${segmentIndex}`} className="merchant-ledger-stat__emphasis">{segment.slice(2, -2)}</strong>
    }
    return segment.split(/(优先|優先|再|first|then)/gi).map((part, partIndex) => (
      /^(优先|優先|再|first|then)$/i.test(part)
        ? <strong key={`order-${segmentIndex}-${partIndex}`} className={`merchant-ledger-stat__order-keyword${/^(再|then)$/i.test(part) ? ' merchant-ledger-stat__order-keyword--then' : ''}`}>{part}</strong>
        : part
    ))
  })
}

/** 門店列：FinDetailVO.storeId 存的是 biz_fin_detail.store_code（集團維度為 --），不是數值主鍵 */
const storeText = (row: FinDetail) => `${row.storeName || '--'}${row.storeId && row.storeId !== '--' ? `（${row.storeId}）` : ''}`

export default function BalanceDetail({ embedded = false }: { embedded?: boolean }) {
  const { t } = useTranslation('merchantPromotion')
  const { t: ta } = useTranslation('accountBalance')
  const { t: tc } = useTranslation('common')
  const { groupCode: sessionGroupCode, currencyCode, stores } = useMerchantSession()
  const [searchParams, setSearchParams] = useSearchParams()
  // 集團維度：商家帳號固定單集團（禁用選擇）；平台會話（含多集團數據權限的員工）可在授權範圍內切換集團
  const groupOptions = useMemo(() => ledgerGroupOptions(stores), [stores])
  const groupCode = resolveLedgerGroup(searchParams, stores, sessionGroupCode)
  const groupStores = useMemo(() => stores.filter(store => store.groupCode === groupCode), [groupCode, stores])
  const groupLabel = groupOptions.find(option => option.value === groupCode)?.label ?? ''
  const brandOptions = useMemo(() => ledgerBrandOptions(groupStores), [groupStores])
  // 品牌默認「全部」：合併當前集團下所有授權品牌流水（服務端過濾）；URL ?walletBrand 指定單品牌時只查該品牌。
  // 不用 session 同步的 brand 參數：會話會把當前門店品牌自動寫回 URL，會蓋掉「全部」默認值
  const brandParam = searchParams.get('walletBrand') ?? ''
  const brand = brandParam && brandOptions.includes(brandParam) ? brandParam : 'all'
  const cardBrands = brand === 'all' ? brandOptions : [brand]
  const cardBrandsKey = cardBrands.join(',')
  const merchantAccount = isMerchantAccount()
  const [brandBalances, setBrandBalances] = useState<Record<string, BrandBalance>>({})
  const [rows, setRows] = useState<FinDetail[]>([])
  const [total, setTotal] = useState(0)
  const [summary, setSummary] = useState<FinMerchantDetailSummary | null>(null)
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [page, setPage] = useState(1)
  const [size, setSize] = useState(20)
  const [range, setRange] = useState<[Dayjs | null, Dayjs | null] | null>(defaultRange())
  const [tradeType, setTradeType] = useState<string>()
  const [deductMethod, setDeductMethod] = useState<string>()
  const [storePick, setStorePick] = useState<string>()
  const [channelPick, setChannelPick] = useState<string>()
  const [applied, setApplied] = useState<AppliedFilters>(() => ({ from: dateText(defaultRange()[0]), to: dateText(defaultRange()[1]) }))
  const [revision, setRevision] = useState(0)

  const tradeLabel = useCallback((value: string) => TRADE_LABEL_KEYS[value] ? ta(TRADE_LABEL_KEYS[value]) : value, [ta])
  const queryParams = useCallback(() => ({
    groupId: groupCode,
    brand: brand === 'all' ? undefined : brand,
    currencyCode,
    storeId: applied.storeId,
    channel: applied.channel ? BIZ_CHANNEL_LABEL_MAP[applied.channel] : undefined,
    tradeType: applied.tradeType,
    deductMethod: applied.deductMethod as 'consume' | 'batch' | 'account' | undefined,
    tradeFrom: applied.from,
    tradeTo: applied.to,
  }), [applied, brand, currencyCode, groupCode])

  const load = useCallback(async () => {
    if (!groupCode) return
    setLoading(true)
    setFailed(false)
    try {
      const result = await fetchMerchantFinDetails({ ...queryParams(), page, size })
      setRows(result.records ?? [])
      setTotal(result.total ?? 0)
      setSummary(result.summary ?? null)
    } catch {
      setRows([])
      setTotal(0)
      setSummary(null)
      setFailed(true)
    } finally {
      setLoading(false)
    }
  }, [groupCode, page, queryParams, size])

  useEffect(() => { void load() }, [load, revision])
  // 品牌總額卡：每個展示品牌各取一次錢包餘額（集團+品牌口徑，與頂部指標模塊同源）
  useEffect(() => {
    let active = true
    if (!groupCode || cardBrands.length === 0) { setBrandBalances({}); return }
    setBrandBalances(Object.fromEntries(cardBrands.map(b => [b, { balance: null, loading: true, failed: false }])))
    cardBrands.forEach(b => {
      void fetchFinAccountBalance(groupCode, b).then(result => {
        if (!active) return
        setBrandBalances(prev => ({ ...prev, [b]: { balance: result, loading: false, failed: result == null } }))
      }).catch(() => {
        if (active) setBrandBalances(prev => ({ ...prev, [b]: { balance: null, loading: false, failed: true } }))
      })
    })
    return () => { active = false }
    // cardBrandsKey 是展示品牌集合的穩定快照，避免 stores 引用變化引發重複取數
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cardBrandsKey, groupCode, revision])

  /** 集團切換即換錢包歸屬：寫回 URL（與頂部指標模塊深鏈同源），清掉舊集團的門店篩選與品牌，歸頁 1 重查 */
  const handleGroupChange = (value: string) => {
    const next = new URLSearchParams(searchParams)
    next.set('groupCode', value)
    next.delete('brand')
    setSearchParams(next, { replace: true })
    setStorePick(undefined)
    setApplied(current => ({ ...current, storeId: undefined }))
    setPage(1)
  }

  /** 品牌切換即換錢包口徑：寫回 URL（頂部指標模塊深鏈同源），「全部」刪參數，歸頁 1 重查 */
  const handleBrandChange = (value: string) => {
    const next = new URLSearchParams(searchParams)
    if (value === 'all') next.delete('walletBrand')
    else next.set('walletBrand', value)
    setSearchParams(next, { replace: true })
    setPage(1)
  }

  /** 提交當前查詢條件：表格與統計卡片同時換口徑，並回到第一頁 */
  const handleSearch = () => {
    setApplied({ from: dateText(range?.[0]), to: dateText(range?.[1]), tradeType, deductMethod, storeId: storePick, channel: channelPick })
    setPage(1)
  }
  /** 重置回默認近 30 天、清空類型/扣款方式/門店/頻道篩選，並立即重查（品牌是錢包維度，不隨重置清空） */
  const handleReset = () => {
    const next = defaultRange()
    setRange(next)
    setTradeType(undefined)
    setDeductMethod(undefined)
    setStorePick(undefined)
    setChannelPick(undefined)
    setApplied({ from: dateText(next[0]), to: dateText(next[1]) })
    setPage(1)
  }

  /** 導出當前篩選條件下的全部流水（ capped ）：與表格同口径，不另發不帶條件的請求；內部字段不對商家導出 */
  const handleExport = async () => {
    if (!groupCode) return
    if (total <= 0) { message.info(t('exportEmpty')); return }
    setExporting(true)
    try {
      const result = await fetchMerchantFinDetails({ ...queryParams(), page: 1, size: Math.min(total, EXPORT_MAX_ROWS) })
      const records = result.records ?? []
      const csv = buildCsv(columnMeta.map(meta => meta.title), records.map(row => [
        row.detailId, row.tradeTime, tradeLabel(row.tradeType), row.changeType,
        row.groupId || '--', storeText(row), row.channel || '--', row.brand || '--',
        row.virtualChange, row.remark,
      ]))
      downloadCsv(`${t('balanceDetail')}_${dayjs().format('YYYYMMDD-HHmm')}.csv`, csv)
      message.success(t('exportDone', { count: records.length }))
    } catch {
      message.error(t('exportFailed'))
    } finally {
      setExporting(false)
    }
  }

  // 可選字段清單與列定義同步：虛擬/實收/批次號/流程號為內部字段，不對商家展示也不給勾選
  const columnMeta = useMemo(() => [
    { key: 'detailId', title: t('colDetailId') },
    { key: 'tradeTime', title: t('colTradeTime') },
    { key: 'tradeType', title: t('colTradeType') },
    { key: 'changeType', title: t('colChangeType') },
    { key: 'group', title: t('colGroup') },
    { key: 'store', title: t('colStoreIdName') },
    { key: 'channel', title: t('colChannel') },
    { key: 'brand', title: t('brand') },
    { key: 'change', title: t('colChangeAmount') },
    { key: 'remark', title: t('colRemark') },
  ], [t])
  const { configComponent, applyConfig } = useColumnConfig('merchant-promotion-balance-detail', columnMeta, [
    { key: 'detailId', visible: true, locked: 'head' as const },
  ])
  const columns: ColumnsType<FinDetail> = [
    { key: 'detailId', dataIndex: 'detailId', title: t('colDetailId'), width: 220, ellipsis: false, className: 'merchant-fin-nowrap' },
    { key: 'tradeTime', dataIndex: 'tradeTime', title: t('colTradeTime'), width: 180 },
    {
      key: 'tradeType', dataIndex: 'tradeType', title: t('colTradeType'), width: 110,
      render: (value: string, row) => <Tag color={TONE_TAG_COLOR[getFinTradeTone(value, Number(row.virtualChange ?? 0))]}>{tradeLabel(value)}</Tag>,
    },
    { key: 'changeType', dataIndex: 'changeType', title: t('colChangeType'), width: 160 },
    {
      // 集團雙行：FinDetailVO.groupId 存的就是集團業務編碼（JTxxxxxx）
      key: 'group', title: t('colGroup'), width: 180,
      render: (_, row) => (
        <Space direction="vertical" size={0}>
          <span className="merchant-fin-cell__sub">{row.groupId || '--'}</span>
          <span>{row.groupName || '--'}</span>
        </Space>
      ),
    },
    {
      // 門店雙行单元格：ID 在上（灰色小字）、名稱在下，與倉庫既有雙行門店列同款
      key: 'store', title: t('colStoreIdName'), width: 180,
      render: (_, row) => (
        <Space direction="vertical" size={0}>
          <span className="merchant-fin-cell__sub">{row.storeId && row.storeId !== '--' ? row.storeId : '--'}</span>
          <span>{row.storeName || '--'}</span>
        </Space>
      ),
    },
    { key: 'channel', dataIndex: 'channel', title: t('colChannel'), width: 120, render: (value: string) => value || '--' },
    { key: 'brand', dataIndex: 'brand', title: t('brand'), width: 110, render: (value: string) => value ? <BrandTag value={value} /> : '--' },
    {
      // 變動明細單列：本次變動總額（與商家 APP 明細同口径，不再拆虛擬/實收）
      key: 'change', dataIndex: 'virtualChange', title: t('colChangeAmount'), width: 140, align: 'right',
      render: (value: number, row) => <span className={`merchant-fin-amount--${getFinTradeTone(row.tradeType, Number(value ?? 0))}`}>{amount(value)}</span>,
    },
    { key: 'remark', dataIndex: 'remark', title: t('colRemark'), width: 220, ellipsis: true },
  ]
  /**
   * 分品牌拆分行（閃蜂 / mFood 各一行）：服务端一条 GROUP BY brand 聚合出四个金额，
   * 赠送 = 总额 − 实收。旧后端未回 byBrand 时整行按 -- 呈现（不把「取不到」当成 0）；
   * 流水里出现但不在已选品牌清单内的历史值补一行，避免分品牌相加对不上总额。
   */
  const brandRows = summary?.byBrand
  const splitBrands = [...cardBrands, ...(brandRows ?? []).map(row => row.brand).filter(value => value && !cardBrands.includes(value))]
  const brandSplit = (value: string, mode: 'in' | 'out') => {
    if (brandRows == null) return null
    const row = brandRows.find(item => item.brand === value)
    return mode === 'in' ? splitActualGift(row?.virtualIn ?? 0, row?.actualIn ?? 0)
      : splitActualGift(row?.virtualOut ?? 0, row?.actualOut ?? 0)
  }
  /**
   * 入账/支出两张卡共用的拆分行：列头只写一次「实收/赠送」标签，品牌行只放两个数字。
   * 标签不在每行重复，数据行才能从 ~253px 收到 ~176px，14 寸笔记本上四张卡排得下一排。
   */
  const renderBrandSplit = (mode: 'in' | 'out', actualLabel: string, giftLabel: string) => (
    <>
      <span className="merchant-ledger-stat__legend">
        <i>{actualLabel}</i><i>{giftLabel}</i>
      </span>
      <span className="merchant-ledger-stat__brands">
        {splitBrands.map(value => {
          const split = brandSplit(value, mode)
          return (
            <span className="merchant-ledger-stat__brand-line" key={value || 'brand-unknown'}>
              <span className="merchant-ledger-stat__brand-name">{getBrandLabel(value) || '--'}</span>
              <span className="merchant-ledger-stat__pair">
                <b>{split == null ? '--' : amount(split.actual)}</b>
                <b>{split == null ? '--' : amount(split.gift)}</b>
              </span>
            </span>
          )
        })}
      </span>
    </>
  )

  return (
    <div>
      {!embedded && <DetailPageHeader title={t('balanceDetail')} meta={`${groupLabel} · ${brand === 'all' ? tc('all') : getBrandLabel(brand)}`} onBack={() => history.back()} />}
      {/* 查詢區標準样式（對齊算法庫列表）：Form inline 帶標籤 + search-actions；
          集團→品牌→門店：集團與品牌是錢包維度（切換即重查），門店只是流水篩選（按「查詢」才生效）；
          商家帳號單集團禁用選擇，平台會話可在數據權限內切換集團 */}
      <div className="search-section">
        <Form layout="inline" onFinish={handleSearch}>
          <Form.Item label={t('colGroup')}>
            <Select aria-label={t('colGroup')} placeholder={t('selectGroup')} value={groupCode || undefined} onChange={handleGroupChange}
              disabled={merchantAccount || groupOptions.length <= 1} showSearch optionFilterProp="label" style={{ minWidth: 220 }} options={groupOptions} />
          </Form.Item>
          <Form.Item label={t('brand')}>
            <Select aria-label={t('brand')} placeholder={t('brand')} value={brand} onChange={handleBrandChange} style={{ minWidth: 130 }}
              options={[{ value: 'all', label: tc('all') }, ...brandOptions.map(value => ({ value, label: getBrandLabel(value) }))]} />
          </Form.Item>
          <Form.Item label={t('colStoreIdName')}>
            <Select aria-label={t('colStoreIdName')} placeholder={t('selectStore')} value={storePick} onChange={setStorePick} allowClear showSearch optionFilterProp="label" style={{ minWidth: 200 }}
              options={groupStores.map(store => ({ value: store.storeCode, label: `${store.storeName}（${store.storeCode}）` }))} />
          </Form.Item>
          <Form.Item label={t('colChannel')}>
            <Select aria-label={t('colChannel')} placeholder={t('colChannel')} value={channelPick} onChange={setChannelPick} allowClear style={{ minWidth: 140 }}
              options={BIZ_CHANNEL_OPTIONS} />
          </Form.Item>
          <Form.Item label={t('colTradeTime')}>
            <RangePicker value={range} onChange={setRange} />
          </Form.Item>
          <Form.Item label={t('colTradeType')}>
            <Select aria-label={t('colTradeType')} placeholder={t('colTradeType')} value={tradeType} onChange={setTradeType} allowClear style={{ minWidth: 140 }}
              options={TRADE_VALUES.map(value => ({ value, label: tradeLabel(value) }))} />
          </Form.Item>
          <Form.Item label={t('deductMethod')}>
            <Select aria-label={t('deductMethod')} placeholder={t('deductMethod')} value={deductMethod} onChange={setDeductMethod} allowClear style={{ minWidth: 160 }}
              options={[{ value: 'consume', label: t('deductConsume') }, { value: 'batch', label: t('deductBatch') }, { value: 'account', label: t('deductAccount') }]} />
          </Form.Item>
          <Form.Item>
            <div className="search-actions">
              <Button type="primary" htmlType="submit" icon={<SearchOutlined />}>{t('search')}</Button>
              <Button icon={<ReloadOutlined />} onClick={handleReset}>{t('reset')}</Button>
            </div>
          </Form.Item>
        </Form>
      </div>
      {/* 統計卡片在查詢區之後、操作區之前：品牌總額按集團+品牌錢包口径（mFood 在前），
          入賬/支出由服務端按同一組篩選條件聚合；口徑快照 key 變化重新觸發計數動畫 */}
      <div className="merchant-ledger-stats merchant-ledger-stats--wallet" key={`stats:${groupCode}:${cardBrandsKey}:${applied.storeId}:${applied.channel}:${applied.from}:${applied.to}:${applied.tradeType}:${applied.deductMethod}:${revision}`}>
        {cardBrands.map(b => {
          const state = brandBalances[b] ?? { balance: null, loading: true, failed: false }
          const split = splitWalletBalance(state.balance)
          return (
            <div className="merchant-ledger-stat merchant-ledger-stat--brand" key={b}>
              <span className="merchant-ledger-stat__head merchant-ledger-stat__title">
                <BrandTag value={b} />
                <span>{t('virtualPromo')}<span className="merchant-ledger-stat__gift-flag">({t('giftIncluded')})</span></span>
              </span>
              <b aria-busy={state.loading}>
                {state.loading ? <Spin size="small" /> : state.failed || state.balance == null ? '--' : amount(state.balance.virtualBalance)}
              </b>
              {/* 实收／赠送剩余：与「财务结算系统 > 账户余额」两列同源 —— 实收剩余即实收余额，
                  赠送剩余＝虚拟总额 − 实收（充值时「虚拟账户充值 − 实收账户充值」落进钱包的部分）。
                  加载中／失败不渲染本行，避免一张卡三个转圈；取到钱包但旧后端缺实收字段时如实显示 -- */}
              {!state.loading && !state.failed && state.balance != null && (
                <span className="merchant-ledger-stat__split">
                  <span className="merchant-ledger-stat__split-item">
                    <i>{ta('actualRemaining')}</i>
                    <b>{split == null ? '--' : amount(split.actual)}</b>
                  </span>
                  <span className="merchant-ledger-stat__split-item">
                    <i>{ta('giftRemaining')}</i>
                    <b>{split == null ? '--' : amount(split.gift)}</b>
                  </span>
                  <HelpPopover placement="topLeft" title={ta('remainingSplitHelpTitle')} content={ta('remainingSplitHelp')} ariaLabel={ta('remainingSplitHelpTitle')} />
                </span>
              )}
              {/* 底部描述已按用户口径去除；只在失败时保留重試入口，不偽造 0 */}
              {state.failed && <em><Button type="link" size="small" onClick={() => setRevision(value => value + 1)}>{t('retry')}</Button></em>}
            </div>
          )
        })}
        <div className="merchant-ledger-stat merchant-ledger-stat--success">
          <span className="merchant-ledger-stat__title">{t('statVirtualIn')}<span className="merchant-ledger-stat__gift-flag">({t('giftIncluded')})</span></span>
          <b>{failed ? '--' : amount(summary?.virtualIn)}</b>
          {/* 入账按品牌各拆一行实收／赠送（转入与纯赠送充值无实收，自然落赠送侧）；
              旧后端未回 byBrand 时每行如实显示 --，不影响入账总额 */}
          {!failed && summary != null && renderBrandSplit('in', ta('actualInflow'), ta('giftInflow'))}
        </div>
        <div className="merchant-ledger-stat merchant-ledger-stat--danger">
          {/* 消耗顺序口径收进标题括号内（用户定版）：括号连同内部文字一起走 __hint 小字，
              与入賬/品牌卡的「(含贈送)」同一层次；目标是单行放下，实在挤不下才回退换行 */}
          <span className="merchant-ledger-stat__title is-hinted">{t('statVirtualOut')}<span className="merchant-ledger-stat__hint">({renderEmphasis(t('statOutOrderHint'))})</span></span>
          <b>{failed ? '--' : amount(summary?.virtualOut)}</b>
          {/* 支出同样按品牌拆实收／赠送扣减：与入账一行一套口径，两数相加回到支出总额 */}
          {!failed && summary != null && renderBrandSplit('out', ta('actualDeduct'), ta('giftDeduct'))}
        </div>
      </div>
      <div className="action-section">
        <div className="action-section-left">
          <Button className="btn-export" icon={<ExportOutlined />} loading={exporting} onClick={() => void handleExport()}>{tc('export')}</Button>
        </div>
        <div className="action-section-right">{configComponent}</div>
      </div>
      {failed ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('loadFailed')}><Button type="primary" onClick={() => setRevision(value => value + 1)}>{t('retry')}</Button></Empty> : (
        <Table rowKey="id" loading={loading} columns={applyConfig(columns)} dataSource={rows} scroll={{ x: 1400 }}
          pagination={{ current: page, pageSize: size, total, showSizeChanger: true, showQuickJumper: true, pageSizeOptions: ['10', '20', '50', '100'], showTotal: count => t('total', { count }), onChange: (nextPage, nextSize) => { setPage(nextSize !== size ? 1 : nextPage); setSize(nextSize) } }} />
      )}
    </div>
  )
}