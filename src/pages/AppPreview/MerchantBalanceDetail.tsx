/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */

/**
 * 商家端 APP · 推广金账户页（余额 + 交易明细）
 *
 * 数据源：GET /fin/details（fetchFinDetails），按「集团 + 品牌」过滤，支持日期区间与分页。
 * 集团编码由首页解析后经导航参数传入（与余额卡同源），本页不再重复推导，
 * 避免两页各自取数导致余额与明细对不上。
 *
 * 不伪造原则：
 * - 明细为空就显示空态，不填充演示流水；
 * - 接口失败（含商家侧无后台财务菜单权限导致的 403）显示失败态 + 重试，
 *   不把"没权限"渲染成"没有交易"。
 */
import { useCallback, useEffect, useRef, useState, type UIEvent } from 'react'
import { Spin, message } from 'antd'
import { EyeOutlined, EyeInvisibleOutlined, FilterOutlined, CloseOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import { fetchFinAccountBalance, fetchFinDetails, type FinDetail } from '@/api/finance'
import { UI_TO_BACKEND_BRAND } from '../_shared/ad-promotion/gridConstants'
import { useMerchant } from './merchantContext'

/** 时间范围：近 7 天 / 近 30 天 / 自定义 */
type RangeDays = 7 | 30 | 'custom'

const RANGE_OPTIONS: { value: RangeDays; label: string }[] = [
  { value: 7, label: '近 7 天' },
  { value: 30, label: '近 30 天' },
  { value: 'custom', label: '自定義' },
]

/** 交易类型：转入/转出合并为转帐，方向在二级筛选中选择 */
type TradeFilter = 'all' | '充值' | '消費' | '退款' | '轉帳' | '扣款'
type TransferDirection = 'all' | '轉入' | '轉出'

const TRADE_OPTIONS: { value: TradeFilter; label: string }[] = [
  { value: 'all', label: '全部' },
  { value: '充值', label: '充值' },
  { value: '消費', label: '消費' },
  { value: '退款', label: '退款' },
  { value: '轉帳', label: '轉帳' },
  { value: '扣款', label: '扣款' },
]

const TRANSFER_OPTIONS: { value: TransferDirection; label: string }[] = [
  { value: 'all', label: '全部' },
  { value: '轉入', label: '轉入' },
  { value: '轉出', label: '轉出' },
]

/** 单页条数：与后台明细列表默认分页保持同一量级 */
const PAGE_SIZE = 20

/** 交易类型展示（后端取值：充值 / 扣款 / 消費 / 退款 / 轉入 / 轉出） */
function tradeTypeLabel(type: string): string {
  return type || '交易'
}

function brandLabel(brand: string): string {
  if (brand === 'flashBee') return '閃蜂'
  if (brand === 'mFood') return 'MFOOD'
  return ''
}

/** 金额展示：带符号 + 千分位；0 显示为 0.00 不带符号 */
function formatAmount(value: number): string {
  const abs = Math.abs(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  if (value > 0) return `+${abs}`
  if (value < 0) return `-${abs}`
  return abs
}

export default function MerchantBalanceDetail({ groupCode }: { groupCode: string | null }) {
  const { brand } = useMerchant()
  const backendBrand = UI_TO_BACKEND_BRAND[brand ?? 'mfood']

  const [range, setRange] = useState<RangeDays>(30)
  const [tradeFilter, setTradeFilter] = useState<TradeFilter>('all')
  const [transferDirection, setTransferDirection] = useState<TransferDirection>('all')
  const [customFrom, setCustomFrom] = useState('')
  const [customTo, setCustomTo] = useState('')
  const [rows, setRows] = useState<FinDetail[]>([])
  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(false)
  const [loading, setLoading] = useState(false)
  const [initialLoading, setInitialLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [balance, setBalance] = useState<number | null>(null)
  const [hideBalance, setHideBalance] = useState(false)
  const [filterOpen, setFilterOpen] = useState(false)
  const [draftTradeFilter, setDraftTradeFilter] = useState<TradeFilter>('all')
  const [draftTransferDirection, setDraftTransferDirection] = useState<TransferDirection>('all')
  const [draftRange, setDraftRange] = useState<RangeDays>(30)
  const [draftCustomFrom, setDraftCustomFrom] = useState('')
  const [draftCustomTo, setDraftCustomTo] = useState('')

  /** 请求序号：切换时间范围时丢弃迟到的旧响应，避免新旧列表串在一起 */
  const requestSeq = useRef(0)

  useEffect(() => {
    if (!groupCode || !backendBrand) { setBalance(null); return }
    let alive = true
    fetchFinAccountBalance(groupCode, backendBrand)
      .then((bal) => { if (alive) setBalance(bal ? Number(bal.virtualBalance) : null) })
      .catch(() => { if (alive) setBalance(null) })
    return () => { alive = false }
  }, [groupCode, backendBrand])

  const loadPage = useCallback(async (nextPage: number) => {
    if (!groupCode || !backendBrand) {
      setInitialLoading(false)
      return
    }
    const seq = ++requestSeq.current
    if (range === 'custom' && (!customFrom || !customTo)) {
      message.warning('請選擇完整的自定義日期區間')
      setRows([])
      setHasMore(false)
      setFailed(false)
      setInitialLoading(false)
      setLoading(false)
      return
    }
    if (range === 'custom' && dayjs(customFrom).isAfter(dayjs(customTo), 'day')) {
      message.warning('開始日期不能晚於結束日期')
      setRows([])
      setHasMore(false)
      setFailed(false)
      setInitialLoading(false)
      setLoading(false)
      return
    }
    setLoading(true)
    try {
      const dateParams = range === 'custom'
        ? { tradeFrom: customFrom, tradeTo: customTo }
        : {
            tradeFrom: dayjs().subtract(range, 'day').format('YYYY-MM-DD'),
            tradeTo: dayjs().format('YYYY-MM-DD'),
          }
      const baseParams = {
        groupId: groupCode,
        brand: backendBrand,
        ...dateParams,
      }
      let records: FinDetail[]
      let total: number
      if (tradeFilter === '轉帳' && transferDirection === 'all') {
        const [inRes, outRes] = await Promise.all([
          fetchFinDetails({ ...baseParams, page: 1, size: PAGE_SIZE * nextPage, tradeType: '轉入' }),
          fetchFinDetails({ ...baseParams, page: 1, size: PAGE_SIZE * nextPage, tradeType: '轉出' }),
        ])
        const merged = [...(inRes.records ?? []), ...(outRes.records ?? [])]
          .sort((a, b) => String(b.tradeTime).localeCompare(String(a.tradeTime)))
        records = merged.slice((nextPage - 1) * PAGE_SIZE, nextPage * PAGE_SIZE)
        total = inRes.total + outRes.total
      } else {
        const res = await fetchFinDetails({
          ...baseParams,
          page: nextPage,
          size: PAGE_SIZE,
          tradeType: tradeFilter === 'all'
            ? undefined
            : tradeFilter === '轉帳'
              ? (transferDirection === 'all' ? undefined : transferDirection)
              : tradeFilter,
        })
        records = res.records ?? []
        total = res.total
      }
      if (seq !== requestSeq.current) return
      setRows((prev) => (nextPage === 1 ? records : [...prev, ...records]))
      setHasMore(total > nextPage * PAGE_SIZE)
      setPage(nextPage)
      setFailed(false)
    } catch {
      if (seq !== requestSeq.current) return
      if (nextPage === 1) { setRows([]); setFailed(true) }
      else message.error('載入更多失敗，請重試')
    } finally {
      if (seq === requestSeq.current) {
        setLoading(false)
        setInitialLoading(false)
      }
    }
  }, [groupCode, backendBrand, range, tradeFilter, transferDirection, customFrom, customTo])

  useEffect(() => {
    setInitialLoading(true)
    loadPage(1)
  }, [loadPage])

  /** 滚动到底部自动加载下一页（容器是本屏根节点） */
  const handleScroll = (event: UIEvent<HTMLDivElement>) => {
    const el = event.currentTarget
    if (loading || !hasMore || failed) return
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - 40) {
      loadPage(page + 1)
    }
  }

  const noGroup = !groupCode
  const rangeLabel = range === 7 ? '近 7 天' : range === 30 ? '近 30 天' : '自定義'
  const hasFilter = (tradeFilter === '轉帳' && transferDirection !== 'all') || tradeFilter !== 'all' || range !== 30
  const tradeLabel = tradeFilter === 'all'
    ? '全部類型'
    : tradeFilter === '轉帳'
      ? (transferDirection === 'all' ? '轉帳' : transferDirection)
      : tradeFilter

  const openFilter = () => {
    setDraftTradeFilter(tradeFilter)
    setDraftTransferDirection(transferDirection)
    setDraftRange(range)
    setDraftCustomFrom(customFrom)
    setDraftCustomTo(customTo)
    setFilterOpen(true)
  }

  const resetDraft = () => {
    setDraftTradeFilter('all')
    setDraftTransferDirection('all')
    setDraftRange(30)
    setDraftCustomFrom('')
    setDraftCustomTo('')
  }

  const confirmFilter = () => {
    if (draftRange === 'custom' && (!draftCustomFrom || !draftCustomTo)) {
      message.warning('請選擇完整的自定義日期區間')
      return
    }
    if (draftRange === 'custom' && dayjs(draftCustomFrom).isAfter(dayjs(draftCustomTo), 'day')) {
      message.warning('開始日期不能晚於結束日期')
      return
    }
    setTradeFilter(draftTradeFilter)
    setTransferDirection(draftTransferDirection)
    setRange(draftRange)
    setCustomFrom(draftCustomFrom)
    setCustomTo(draftCustomTo)
    setFilterOpen(false)
  }

  return (
    <>
    <div className="ap-body" onScroll={handleScroll}>
      {/* 钱包式账户余额卡 */}
      <div className="ap-wallet-card">
        <div className="ap-wallet-top">
          <span className="ap-wallet-label">
            虛擬推廣金總額
            <span className="ap-wallet-label-em">(含贈送)</span>
          </span>
          {brandLabel(backendBrand) && <span className="ap-wallet-brand">{brandLabel(backendBrand)}</span>}
        </div>
        <div className="ap-wallet-amount-row">
          <span className="ap-wallet-amount">
            {balance === null ? (
              <span className="ap-wallet-empty">--</span>
            ) : hideBalance ? (
              '******'
            ) : (
              <>
                {balance.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </>
            )}
          </span>
          <button
            type="button"
            className="ap-wallet-eye"
            aria-label={hideBalance ? '顯示餘額' : '隱藏餘額'}
            onClick={() => setHideBalance((prev) => !prev)}
          >
            {hideBalance ? <EyeOutlined /> : <EyeInvisibleOutlined />}
          </button>
        </div>
        <div className="ap-wallet-foot">充值請聯繫合作業務員；充值完成後不支持退還，不可提現。</div>
      </div>

      {/* 顶部快捷筛选：类型横滑，日期摘要与筛选按钮收在右侧 */}
      <div className="ap-fin-quickbar">
        <div className="ap-fin-quick-scroll" role="tablist" aria-label="交易類型">
          {TRADE_OPTIONS.map((option) => (
            <button
              key={option.value}
              type="button"
              role="tab"
              aria-selected={tradeFilter === option.value}
              className={`ap-fin-chip${tradeFilter === option.value ? ' is-active' : ''}`}
              onClick={() => setTradeFilter(option.value)}
            >
              {option.label}
            </button>
          ))}
        </div>
        <button type="button" className="ap-fin-date-chip" onClick={openFilter}>
          {rangeLabel}<span aria-hidden="true">▾</span>
        </button>
        <button
          type="button"
          className={`ap-fin-filter-button${hasFilter ? ' has-filter' : ''}`}
          onClick={openFilter}
        >
          <FilterOutlined />
          <span>篩選</span>
        </button>
      </div>

      {tradeFilter === '轉帳' && (
        <div className="ap-fin-transfer-filter">
          <span>轉帳方向</span>
          <div className="ap-fin-transfer-options" role="tablist" aria-label="轉帳方向">
            {TRANSFER_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                role="tab"
                aria-selected={transferDirection === option.value}
                className={transferDirection === option.value ? 'is-active' : ''}
                onClick={() => setTransferDirection(option.value)}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="ap-fin-list-head">
        <b>交易明細</b>
        <span>{tradeLabel}</span>
      </div>

      {noGroup ? (
        <div className="ap-empty">
          <div className="ap-empty-icon" aria-hidden="true">💳</div>
          <div className="ap-empty-title">未識別集團，暫無法查詢明細</div>
          <div className="ap-empty-sub">請聯繫管理員核對門店所屬集團</div>
        </div>
      ) : initialLoading ? (
        <div className="ap-skel-list" aria-label="載入中">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="ap-skel-card">
              <div className="ap-skel-main">
                <span className="ap-skel-line is-lg" />
                <span className="ap-skel-line is-sm" />
              </div>
              <span className="ap-skel-pill" />
            </div>
          ))}
        </div>
      ) : failed ? (
        <div className="ap-empty">
          <div className="ap-empty-icon" aria-hidden="true">⚠️</div>
          <div className="ap-empty-title">明細加載失敗</div>
          <div className="ap-empty-sub">可能是網絡或權限問題，請稍後重試</div>
          <button type="button" className="ap-retry" onClick={() => loadPage(1)}>重新載入</button>
        </div>
      ) : rows.length === 0 ? (
        <div className="ap-empty">
          <div className="ap-empty-icon" aria-hidden="true">🧾</div>
          <div className="ap-empty-title">當前篩選條件下暫無明細</div>
          <div className="ap-empty-sub">可切換交易類型或日期區間後再查看</div>
        </div>
      ) : (
        <>
          <div className="ap-bd-list">
            {rows.map((row) => {
              const amount = Number(row.virtualChange ?? 0)
              const positive = amount > 0
              return (
                <div key={row.id ?? row.detailId ?? `${row.flowNo}-${row.batchNo}`} className="ap-bd-row">
                  <div className="ap-bd-row-main">
                    <div className="ap-bd-row-head">
                      <span className={`ap-bd-tag${positive ? ' is-in' : ' is-out'}`}>
                        {tradeTypeLabel(row.tradeType)}
                      </span>
                      <span className="ap-bd-store">{row.storeName || row.groupName || '-'}</span>
                    </div>
                    {!['充值', '轉入', '轉出', '轉帳'].includes(row.tradeType) && (
                      <div className="ap-bd-remark">{row.remark || '—'}</div>
                    )}
                    <div className="ap-bd-time">{row.tradeTime || '-'}</div>
                  </div>
                  <span className={`ap-bd-amount${positive ? ' is-in' : ' is-out'}`}>
                    {formatAmount(amount)}
                  </span>
                </div>
              )
            })}
          </div>
          <div className="ap-bd-foot">
            {loading ? (
              <Spin size="small" />
            ) : hasMore ? (
              <button type="button" className="ap-bd-more" onClick={() => loadPage(page + 1)}>
                載入更多
              </button>
            ) : (
              <span>已經到底了</span>
            )}
          </div>
        </>
      )}
    </div>

    {filterOpen && (
      <div className="ap-fin-filter-mask" onClick={() => setFilterOpen(false)}>
        <div
          className="ap-fin-filter-panel"
          role="dialog"
          aria-modal="true"
          aria-label="篩選交易記錄"
          onClick={(event) => event.stopPropagation()}
        >
          <div className="ap-fin-filter-header">
            <b>篩選交易記錄</b>
            <button type="button" aria-label="關閉" onClick={() => setFilterOpen(false)}>
              <CloseOutlined />
            </button>
          </div>
          <div className="ap-fin-filter-content">
            <div className="ap-fin-panel-section">
              <div className="ap-fin-panel-label">交易類型</div>
              <div className="ap-fin-panel-grid">
                {TRADE_OPTIONS.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    className={`ap-fin-panel-option${draftTradeFilter === option.value ? ' is-active' : ''}`}
                    onClick={() => setDraftTradeFilter(option.value)}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
              {draftTradeFilter === '轉帳' && (
                <div className="ap-fin-transfer-filter is-panel">
                  <span>轉帳方向</span>
                  <div className="ap-fin-transfer-options" role="tablist" aria-label="轉帳方向">
                    {TRANSFER_OPTIONS.map((option) => (
                      <button
                        key={option.value}
                        type="button"
                        role="tab"
                        aria-selected={draftTransferDirection === option.value}
                        className={draftTransferDirection === option.value ? 'is-active' : ''}
                        onClick={() => setDraftTransferDirection(option.value)}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
            <div className="ap-fin-panel-section">
              <div className="ap-fin-panel-label">交易日期</div>
              <div className="ap-fin-range" role="tablist" aria-label="交易日期">
                {RANGE_OPTIONS.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    role="tab"
                    aria-selected={draftRange === option.value}
                    className={`ap-fin-range-item${draftRange === option.value ? ' is-active' : ''}`}
                    onClick={() => setDraftRange(option.value)}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
              {draftRange === 'custom' && (
                <div className="ap-fin-custom-date">
                  <input type="date" value={draftCustomFrom} onChange={(event) => setDraftCustomFrom(event.target.value)} />
                  <span>至</span>
                  <input type="date" value={draftCustomTo} onChange={(event) => setDraftCustomTo(event.target.value)} />
                </div>
              )}
            </div>
          </div>
          <div className="ap-fin-panel-footer">
            <button type="button" className="is-plain" onClick={resetDraft}>重置</button>
            <button type="button" className="is-primary" onClick={confirmFilter}>確定</button>
          </div>
        </div>
      </div>
    )}
    </>
  )
}
