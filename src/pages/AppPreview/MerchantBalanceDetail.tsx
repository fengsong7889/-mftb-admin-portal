/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */

/**
 * 商家端 APP · 推广金明细页（第 2 批）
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
import dayjs from 'dayjs'
import { fetchFinAccountBalance, fetchFinDetails, type FinDetail } from '@/api/finance'
import { UI_TO_BACKEND_BRAND } from '../_shared/ad-promotion/gridConstants'
import { useMerchant } from './merchantContext'

/** 时间范围：近 7 天 / 近 30 天 / 全部（0 表示不限） */
type RangeDays = 7 | 30 | 0

const RANGE_OPTIONS: { value: RangeDays; label: string }[] = [
  { value: 7, label: '近 7 天' },
  { value: 30, label: '近 30 天' },
  { value: 0, label: '全部' },
]

/** 单页条数：与后台明细列表默认分页保持同一量级 */
const PAGE_SIZE = 20

/** 交易类型展示（后端取值：充值 / 扣款 / 消費 / 轉入 / 轉出） */
function tradeTypeLabel(type: string): string {
  return type || '交易'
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
  const [rows, setRows] = useState<FinDetail[]>([])
  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(false)
  const [loading, setLoading] = useState(false)
  const [initialLoading, setInitialLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [balance, setBalance] = useState<number | null>(null)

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
    setLoading(true)
    try {
      const res = await fetchFinDetails({
        groupId: groupCode,
        brand: backendBrand,
        page: nextPage,
        size: PAGE_SIZE,
        ...(range
          ? {
              tradeFrom: dayjs().subtract(range, 'day').format('YYYY-MM-DD'),
              tradeTo: dayjs().format('YYYY-MM-DD'),
            }
          : {}),
      })
      if (seq !== requestSeq.current) return
      const records = res.records ?? []
      setRows((prev) => (nextPage === 1 ? records : [...prev, ...records]))
      setHasMore(records.length >= PAGE_SIZE)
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
  }, [groupCode, backendBrand, range])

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

  return (
    <div className="ap-body" onScroll={handleScroll}>
      {/* 余额摘要：与首页同一取数口径 */}
      <div className="ap-bd-summary">
        <div className="ap-bd-summary-label">推廣金餘額</div>
        <div className="ap-bd-summary-amount">
          {balance === null ? (
            <span className="ap-bd-summary-empty">--</span>
          ) : (
            <>
              <em className="ap-bd-summary-currency">MOP</em>
              {balance.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </>
          )}
        </div>
      </div>

      {/* 时间范围 */}
      <div className="ap-bd-ranges" role="tablist" aria-label="時間範圍">
        {RANGE_OPTIONS.map((r) => (
          <button
            key={r.value}
            type="button"
            role="tab"
            aria-selected={range === r.value}
            className={`ap-bd-range${range === r.value ? ' is-active' : ''}`}
            onClick={() => setRange(r.value)}
          >
            {r.label}
          </button>
        ))}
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
          <div className="ap-empty-title">該時間範圍內暫無明細</div>
          <div className="ap-empty-sub">可切換時間範圍後再查看</div>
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
                    <div className="ap-bd-remark">{row.remark || '—'}</div>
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
  )
}
