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
import { EyeOutlined, EyeInvisibleOutlined, FilterOutlined, CloseOutlined, LeftOutlined, RightOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import { useTranslation } from 'react-i18next'
import { fetchFinAccountBalance, fetchFinDetails, splitWalletBalance, type FinAccountBalance, type FinDetail } from '@/api/finance'
import { PREVIEW_FIN_DETAILS, PREVIEW_WALLET } from './merchantPreviewFixtures'
import type { MerchantPreviewSpec } from './merchantPreview'
import { UI_TO_BACKEND_BRAND } from '../_shared/ad-promotion/gridConstants'
import { AlgorithmType } from '@mftb/contracts/recommendConstants'
import { PURCHASABLE_TYPES, adTypeName } from './adCatalog'
import { useMerchant } from './merchantContext'
import AppSegmentedControl from './AppSegmentedControl'
import MerchantDateRangeSheet from './MerchantDateRangeSheet'
import { useAppToast } from './useAppToast'
import { getFinDetailDisplay, getFinTradeTone, detailText, CONSUME_DEDUCT_TYPES, CONSUME_DEDUCT_LABEL_KEYS } from './finDetailDisplay'

/** 时间范围：近 7 天 / 近 30 天 / 自定义 */
type RangeDays = 7 | 30 | 'custom'

const RANGE_OPTIONS: { value: RangeDays; labelKey: string }[] = [
  { value: 7, labelKey: 'accountBalance.tradeRange7' },
  { value: 30, labelKey: 'accountBalance.tradeRange30' },
  { value: 'custom', labelKey: 'accountBalance.tradeRangeCustom' },
]

/** 交易类型：转入/转出合并为转帐，方向在二级筛选中选择 */
type TradeFilter = 'all' | '充值' | '消費' | '退款' | '轉帳' | '扣款'
type TransferDirection = 'all' | '轉入' | '轉出'
type DeductMethodFilter = 'all' | 'consume' | 'batch' | 'account'

const DEDUCT_METHOD_OPTIONS: { value: DeductMethodFilter; labelKey: string }[] = [
  { value: 'all', labelKey: 'common.all' },
  { value: 'consume', labelKey: 'accountBalance.deductMethodConsume' },
  { value: 'batch', labelKey: 'accountBalance.deductMethodBatch' },
  { value: 'account', labelKey: 'accountBalance.deductMethodAccount' },
]

const FINANCE_AD_TYPES = PURCHASABLE_TYPES.filter((type) => type !== AlgorithmType.NEW_STORE_AD)

const TRADE_OPTIONS: { value: TradeFilter; labelKey: string }[] = [
  { value: 'all', labelKey: 'accountBalance.tradeTypeAll' },
  { value: '充值', labelKey: 'accountBalance.tradeTypeRecharge' },
  { value: '消費', labelKey: 'accountBalance.tradeTypeConsume' },
  { value: '退款', labelKey: 'accountBalance.tradeTypeRefund' },
  { value: '轉帳', labelKey: 'accountBalance.tradeTypeTransfer' },
  { value: '扣款', labelKey: 'accountBalance.tradeTypeDeduct' },
]

const TRANSFER_OPTIONS: { value: TransferDirection; labelKey: string }[] = [
  { value: 'all', labelKey: 'accountBalance.tradeDirectionAll' },
  { value: '轉入', labelKey: 'accountBalance.tradeDirectionIn' },
  { value: '轉出', labelKey: 'accountBalance.tradeDirectionOut' },
]

/** 单页条数：与后台明细列表默认分页保持同一量级 */
const PAGE_SIZE = 20

/** 金额展示：带符号 + 千分位；0 显示为 0.00 不带符号 */
function formatAmount(value: number): string {
  const abs = Math.abs(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  if (value > 0) return `+${abs}`
  if (value < 0) return `-${abs}`
  return abs
}

/** 钱包余额展示：千分位 + 两位小数不带符号（总额与实收/赠送拆分同一套格式） */
function formatWallet(value: number): string {
  return value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

/** 推广金卡片右侧钱包金币插画（明亮暖橙金风格，固定壳内色板不跟随平台主题） */
export function PromoWalletArt() {
  return (
    <svg
      className="ap-promo-hero-art"
      viewBox="0 0 116 92"
      fill="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="apWalletBody" x1="16" y1="28" x2="94" y2="82" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFE8C2" stopOpacity="0.92" />
          <stop offset="100%" stopColor="#FFCB80" stopOpacity="0.96" />
        </linearGradient>
        <linearGradient id="apWalletCard" x1="28" y1="16" x2="78" y2="54" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.95" />
          <stop offset="100%" stopColor="#FFE2B3" stopOpacity="0.9" />
        </linearGradient>
        <linearGradient id="apWalletCoin" x1="66" y1="10" x2="98" y2="42" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFE58F" />
          <stop offset="55%" stopColor="#FFA940" />
          <stop offset="100%" stopColor="#E8720C" />
        </linearGradient>
        <linearGradient id="apWalletClasp" x1="72" y1="48" x2="99" y2="62" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FA8C16" />
          <stop offset="100%" stopColor="#E8720C" />
        </linearGradient>
      </defs>
      {/* 柔和底光晕 */}
      <ellipse cx="60" cy="54" rx="44" ry="30" fill="#FFFFFF" fillOpacity="0.45" />
      {/* 内插卡 */}
      <rect x="27" y="21" width="54" height="34" rx="7" transform="rotate(-11 27 21)" fill="url(#apWalletCard)" stroke="#E8720C" strokeOpacity="0.55" strokeWidth="1.5" />
      <line x1="34" y1="27" x2="54" y2="23" stroke="#E8720C" strokeOpacity="0.35" strokeWidth="2.2" strokeLinecap="round" />
      {/* 钱包外轮廓 */}
      <rect x="19" y="33" width="76" height="47" rx="11" transform="rotate(-7 19 33)" fill="url(#apWalletBody)" stroke="#E8720C" strokeOpacity="0.72" strokeWidth="1.6" />
      {/* 钱包内压线与虚线缝线 */}
      <rect x="23" y="37" width="68" height="39" rx="8" transform="rotate(-7 23 37)" stroke="#FFFFFF" strokeOpacity="0.75" strokeWidth="1.2" />
      <line x1="29" y1="45" x2="82" y2="38.5" stroke="#E8720C" strokeOpacity="0.45" strokeWidth="1.4" strokeDasharray="3.5 3.5" strokeLinecap="round" />
      {/* 钱包扣带 */}
      <rect x="73" y="49" width="25" height="14" rx="7" transform="rotate(-7 73 49)" fill="url(#apWalletClasp)" />
      <circle cx="80.5" cy="56.5" r="2.6" fill="#FFF7E6" />
      {/* 右上金币 */}
      <circle cx="82" cy="26" r="14.5" fill="url(#apWalletCoin)" stroke="#FFFFFF" strokeWidth="1.8" />
      <circle cx="82" cy="26" r="10.5" stroke="#FFF7E6" strokeOpacity="0.75" strokeWidth="1.2" />
      <path d="M82 19.5L83.8 24.2L88.5 26L83.8 27.8L82 32.5L80.2 27.8L75.5 26L80.2 24.2L82 19.5Z" fill="#FFFFFF" />
      {/* 装饰星芒 */}
      <path d="M12 24L13.5 27.5L17 29L13.5 30.5L12 34L10.5 30.5L7 29L10.5 27.5L12 24Z" fill="#FA8C16" />
      <path d="M103 69L104.3 72L107.3 73.3L104.3 74.6L103 77.6L101.7 74.6L98.7 73.3L101.7 72L103 69Z" fill="#E8720C" />
      <circle cx="22" cy="18" r="2" fill="#FFA940" />
      <circle cx="105" cy="40" r="1.8" fill="#FA8C16" fillOpacity="0.75" />
    </svg>
  )
}

export default function MerchantBalanceDetail({ groupCode: groupCodeProp, preview }: { groupCode: string | null; preview?: MerchantPreviewSpec }) {
  const { brand } = useMerchant()
  const { i18n, t } = useTranslation()
  // 交付预览：注入集团/品牌并按 state 铺设明细，取数 effect 早返回、不触网；正式调用不传 preview，行为不变
  const pv = preview ?? null
  const pvState = preview?.state
  const { showToast, toastNode } = useAppToast(undefined, pvState === 'filterError')
  const groupCode = pv ? (pvState === 'noGroup' ? null : (groupCodeProp ?? 'G001')) : groupCodeProp
  const backendBrand = pv ? 'flashBee' : UI_TO_BACKEND_BRAND[brand ?? 'mfood']
  const consumeTypes = new Set(CONSUME_DEDUCT_TYPES)
  const loadedLanguages = new Set([...Object.keys(i18n.options.resources ?? {}), ...i18n.languages])
  for (const language of loadedLanguages) {
    for (const key of CONSUME_DEDUCT_LABEL_KEYS) {
      const label: unknown = i18n.getResource(language, 'translation', `accountBalance.${key}`)
      if (typeof label === 'string' && label.trim()) consumeTypes.add(label.trim())
    }
  }

  const [range, setRange] = useState<RangeDays>(30)
  const [tradeFilter, setTradeFilter] = useState<TradeFilter>(preview?.variant === 'transfer' ? '轉帳' : 'all')
  const [transferDirection, setTransferDirection] = useState<TransferDirection>(preview?.variant === 'transfer' ? '轉入' : 'all')
  const [adTypeFilter, setAdTypeFilter] = useState<number | 0>(0)
  const [deductMethod, setDeductMethod] = useState<DeductMethodFilter>('all')
  const [customFrom, setCustomFrom] = useState('')
  const [customTo, setCustomTo] = useState('')
  const [rows, setRows] = useState<FinDetail[]>([])
  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(false)
  const [loading, setLoading] = useState(pvState === 'loading' || pvState === 'loadMoreFailed')
  const [initialLoading, setInitialLoading] = useState(pvState !== 'loading')
  const [failed, setFailed] = useState(false)
  /** 钱包快照：总额取虚拟余额，下方拆分取实收/赠送（与「账户余额」两列同源） */
  const [wallet, setWallet] = useState<FinAccountBalance | null>(null)
  const walletSplit = splitWalletBalance(wallet)
  const [hideBalance, setHideBalance] = useState(pvState === 'hiddenBalance')
  const [filterOpen, setFilterOpen] = useState(['chooseSheet', 'filterError', 'dateRangeSheet'].includes(pvState ?? ''))
  const [dateRangeOpen, setDateRangeOpen] = useState(pvState === 'dateRangeSheet')
  const [draftTradeFilter, setDraftTradeFilter] = useState<TradeFilter>('all')
  const [draftTransferDirection, setDraftTransferDirection] = useState<TransferDirection>('all')
  const [draftAdTypeFilter, setDraftAdTypeFilter] = useState<number | 0>(0)
  const [draftDeductMethod, setDraftDeductMethod] = useState<DeductMethodFilter>('all')
  const [draftRange, setDraftRange] = useState<RangeDays>(pvState === 'dateRangeSheet' || pvState === 'filterError' ? 'custom' : 30)
  const [draftCustomFrom, setDraftCustomFrom] = useState(pvState === 'dateRangeSheet' ? '2026-12-01' : '')
  const [draftCustomTo, setDraftCustomTo] = useState(pvState === 'dateRangeSheet' ? '2026-12-30' : '')
  const tradeScrollRef = useRef<HTMLDivElement>(null)
  const [tradeScrollEdges, setTradeScrollEdges] = useState({ left: false, right: false })

  /** 仅在还有隐藏选项的方向提示滑动；尺寸变化时同步，避免假箭头。 */
  const handleTradeScroll = useCallback(() => {
    const el = tradeScrollRef.current
    if (!el) return
    const left = el.scrollLeft > 1
    const right = el.scrollWidth - el.clientWidth - el.scrollLeft > 1
    setTradeScrollEdges((prev) => prev.left === left && prev.right === right ? prev : { left, right })
  }, [])

  useEffect(() => {
    const el = tradeScrollRef.current
    if (!el) return
    handleTradeScroll()
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(handleTradeScroll)
    observer?.observe(el)
    window.addEventListener('resize', handleTradeScroll)
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', handleTradeScroll)
    }
  }, [handleTradeScroll])

  useEffect(() => {
    if (pvState === 'filterError') showToast('請選擇完整的自定義日期區間', 'fail')
  }, [pvState, showToast])

  const handleScrollTrades = (direction: -1 | 1) => {
    const el = tradeScrollRef.current
    if (!el) return
    el.scrollBy({ left: direction * el.clientWidth * 0.75, behavior: 'smooth' })
  }

  /** 请求序号：切换时间范围时丢弃迟到的旧响应，避免新旧列表串在一起 */
  const requestSeq = useRef(0)

  useEffect(() => {
    if (pv) { setWallet(pvState === 'metricsEmpty' ? null : PREVIEW_WALLET); return }
    if (!groupCode || !backendBrand) { setWallet(null); return }
    let alive = true
    fetchFinAccountBalance(groupCode, backendBrand)
      .then((bal) => { if (alive) setWallet(bal) })
      .catch(() => { if (alive) setWallet(null) })
    return () => { alive = false }
  }, [groupCode, backendBrand, pv, pvState])

  const loadPage = useCallback(async (nextPage: number) => {
    // 预览：不触网，按注入 state 直接铺设「正常流水 / 空 / 失败」态
    if (pv) {
      setRows(pvState === 'empty' || pvState === 'error' ? [] : PREVIEW_FIN_DETAILS)
      setFailed(pvState === 'error')
      setHasMore(false)
      setPage(1)
      setLoading(false)
      setInitialLoading(pvState === 'loading')
      if (pvState === 'loadMoreFailed') setHasMore(true)
      return
    }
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
      // 集团级流水也必须可见：不传门店/频道条件，不按当前门店二次过滤返回记录。
      const baseParams = {
        groupId: groupCode,
        brand: backendBrand,
        ...dateParams,
        changeType: deductMethod === 'all' && adTypeFilter ? adTypeName(adTypeFilter) : undefined,
        deductMethod: deductMethod === 'all' ? undefined : deductMethod,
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
          tradeType: deductMethod !== 'all'
            ? '扣款'
            : tradeFilter === 'all'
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
  }, [groupCode, backendBrand, range, tradeFilter, transferDirection, customFrom, customTo, adTypeFilter, deductMethod, pv, pvState])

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
  const rangeOption = RANGE_OPTIONS.find((option) => option.value === range)
  const rangeLabel = rangeOption ? t(rangeOption.labelKey) : ''
  const tradeOption = TRADE_OPTIONS.find((option) => option.value === tradeFilter)
  const transferOption = TRANSFER_OPTIONS.find((option) => option.value === transferDirection)
  const deductOption = DEDUCT_METHOD_OPTIONS.find((option) => option.value === deductMethod)
  const hasFilter = (tradeFilter === '轉帳' && transferDirection !== 'all') || tradeFilter !== 'all' || range !== 30 || adTypeFilter !== 0 || deductMethod !== 'all'
  const tradeLabel = tradeOption
    ? (tradeFilter === '轉帳' && transferOption && transferOption.value !== 'all' ? t(transferOption.labelKey) : t(tradeOption.labelKey))
    : ''
  const deductLabel = deductOption ? t(deductOption.labelKey) : ''
  const filterSummary = [tradeLabel, adTypeFilter ? adTypeName(adTypeFilter) : '', deductLabel].filter(Boolean).join(' · ')

  const openFilter = () => {
    setDraftTradeFilter(tradeFilter)
    setDraftTransferDirection(transferDirection)
    setDraftAdTypeFilter(adTypeFilter)
    setDraftDeductMethod(deductMethod)
    setDraftRange(range)
    setDraftCustomFrom(customFrom)
    setDraftCustomTo(customTo)
    setFilterOpen(true)
  }

  const resetDraft = () => {
    setDraftTradeFilter('all')
    setDraftTransferDirection('all')
    setDraftAdTypeFilter(0)
    setDraftDeductMethod('all')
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
    setTradeFilter(draftDeductMethod !== 'all' ? '扣款' : draftTradeFilter)
    setTransferDirection(draftTransferDirection)
    setAdTypeFilter(draftDeductMethod !== 'all' ? 0 : draftAdTypeFilter)
    setDeductMethod(draftDeductMethod)
    setRange(draftRange)
    setCustomFrom(draftCustomFrom)
    setCustomTo(draftCustomTo)
    setFilterOpen(false)
  }

  return (
    <>
    <div className="ap-body" onScroll={handleScroll}>
      {/* 复用首页账户卡的结构、色板和插画；总额下不展示门店或品牌。 */}
      <div className="ap-promo-account">
        <div className="ap-promo-hero ap-promo-hero--with-note">
          <div className="ap-promo-hero-main">
            <div className="ap-promo-hero-head">
              <span className="ap-promo-hero-title">虛擬推廣金</span>
              <span className="ap-promo-hero-tag">含贈送</span>
              <button
                type="button"
                className="ap-promo-hero-eye"
                aria-label={hideBalance ? '顯示餘額' : '隱藏餘額'}
                onClick={() => setHideBalance((prev) => !prev)}
              >
                {hideBalance ? <EyeInvisibleOutlined /> : <EyeOutlined />}
              </button>
            </div>
            <div className="ap-promo-account-amount">
              {wallet === null ? (
                <span className="ap-promo-account-empty">--</span>
              ) : hideBalance ? (
                '******'
              ) : (
                wallet.virtualBalance == null ? '--' : formatWallet(Number(wallet.virtualBalance))
              )}
            </div>
            {/* 实收／赠送剩余：与「财务结算系统 > 账户余额」两列同源（虚拟 − 实收 = 赠送）。
                脱敏一并盖住：两项相加就是总额，不盖住等于从拆分反推真实额度 */}
            {wallet != null && (
              <div className="ap-promo-hero-split">
                <span className="ap-promo-hero-split-item">
                  <i>{t('accountBalance.actualRemaining')}</i>
                  <b>{hideBalance ? '******' : walletSplit == null ? '--' : formatWallet(walletSplit.actual)}</b>
                </span>
                <span className="ap-promo-hero-split-item">
                  <i>{t('accountBalance.giftRemaining')}</i>
                  <b>{hideBalance ? '******' : walletSplit == null ? '--' : formatWallet(walletSplit.gift)}</b>
                </span>
              </div>
            )}
          </div>
          <PromoWalletArt />
          <div className="ap-fin-wallet-note">充值請聯繫合作業務員；充值完成後不支持退還，不可提現。</div>
        </div>
      </div>

      {/* 顶部快捷筛选：类型横滑，日期摘要与筛选按钮收在右侧 */}
      <div className="ap-fin-quickbar">
        <div className="ap-fin-scroll-wrap">
          <div
            ref={tradeScrollRef}
            className="ap-fin-quick-scroll ap-fin-quick-scroll--hinted"
            role="tablist"
            aria-label="交易類型，可左右滑動"
            onScroll={handleTradeScroll}
          >
            {TRADE_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                role="tab"
                aria-selected={tradeFilter === option.value}
                className={`ap-fin-chip${tradeFilter === option.value ? ' is-active' : ''}`}
                onClick={() => {
                  setTradeFilter(option.value)
                  if (option.value !== '扣款') setDeductMethod('all')
                  if (!['all', '消費', '退款'].includes(option.value)) setAdTypeFilter(0)
                }}
              >
                {t(option.labelKey)}
              </button>
            ))}
          </div>
          {tradeScrollEdges.left && (
            <button type="button" className="ap-fin-scroll-cue is-left" aria-label="向左滑動交易類型" onClick={() => handleScrollTrades(-1)}>
              <LeftOutlined />
            </button>
          )}
          {tradeScrollEdges.right && (
            <button type="button" className="ap-fin-scroll-cue is-right" aria-label="向右滑動交易類型" onClick={() => handleScrollTrades(1)}>
              <RightOutlined />
            </button>
          )}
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
          <span>{t('accountBalance.tradeDirectionLabel')}</span>
          <AppSegmentedControl
            ariaLabel={t('accountBalance.tradeDirectionLabel')}
            className="ap-fin-transfer-options"
            size="small"
            value={transferDirection}
            onChange={setTransferDirection}
            items={TRANSFER_OPTIONS.map((option) => ({ value: option.value, label: t(option.labelKey) }))}
          />
        </div>
      )}

      <div className="ap-fin-list-head">
        <b>交易明細</b>
        <span>{filterSummary}</span>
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
              const display = getFinDetailDisplay(row, consumeTypes)
              return (
                <details key={row.id ?? row.detailId ?? `${row.flowNo}-${row.batchNo}`} className="ap-bd-row" open={pvState === 'detailsOpen'}>
                  <summary className="ap-bd-summary">
                    <span className="ap-bd-summary-top">
                      <span className="ap-bd-row-head">
                        {display.title && <span className="ap-bd-title">{display.title}</span>}
                        <span className={`ap-ledger-tag is-${getFinTradeTone(row.tradeType, amount)}`}>{display.tag}</span>
                      </span>
                      <span className={`ap-bd-amount${positive ? ' is-in' : ' is-out'}`}>{formatAmount(amount)}</span>
                    </span>
                    <span className="ap-bd-summary-bottom">
                      <span className="ap-bd-toggle">明細 <RightOutlined /></span>
                      <span className="ap-bd-time">{display.timeLabel}：{detailText(row.tradeTime)}</span>
                    </span>
                  </summary>
                  {/* 各类型只显示规定字段；明细ID只取 detailId，不用流程号、批次号或主键替代。 */}
                  <dl className="ap-bd-detail">
                    {display.fields.map((field) => (
                      <div key={field.label}><dt>{field.label}</dt><dd>{field.value}</dd></div>
                    ))}
                  </dl>
                </details>
              )
            })}
          </div>
          <div className="ap-bd-foot">
            {pvState === 'loadMoreFailed' ? (
              <button type="button" className="ap-bd-more" onClick={() => loadPage(page + 1)}>載入更多失敗，點擊重試</button>
            ) : loading ? (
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
            <b>{t('accountBalance.tradeFilterTitle')}</b>
            <button type="button" aria-label="關閉" onClick={() => setFilterOpen(false)}>
              <CloseOutlined />
            </button>
          </div>
          <div className="ap-fin-filter-content">
            <div className="ap-fin-panel-section">
              <div className="ap-fin-panel-label">{t('accountBalance.tradeTypeLabel')}</div>
              <div className="ap-fin-panel-grid">
                {TRADE_OPTIONS.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    className={`ap-fin-panel-option${draftTradeFilter === option.value ? ' is-active' : ''}`}
                    onClick={() => {
                      setDraftTradeFilter(option.value)
                      if (option.value !== '扣款') setDraftDeductMethod('all')
                      if (!['all', '消費', '退款'].includes(option.value)) setDraftAdTypeFilter(0)
                    }}
                  >
                    {t(option.labelKey)}
                  </button>
                ))}
              </div>
              {draftTradeFilter === '轉帳' && (
                <div className="ap-fin-transfer-filter is-panel">
                  <span>{t('accountBalance.tradeDirectionLabel')}</span>
                  <AppSegmentedControl
                    ariaLabel={t('accountBalance.tradeDirectionLabel')}
                    className="ap-fin-transfer-options"
                    size="small"
                    value={draftTransferDirection}
                    onChange={setDraftTransferDirection}
                    items={TRANSFER_OPTIONS.map((option) => ({ value: option.value, label: t(option.labelKey) }))}
                  />
                </div>
              )}
            </div>
            <div className="ap-fin-panel-section">
              <div className="ap-fin-panel-label">{t('accountBalance.tradeAdTypeLabel')}</div>
              <div className="ap-fin-panel-grid">
                <button type="button" className={`ap-fin-panel-option${draftAdTypeFilter === 0 ? ' is-active' : ''}`} onClick={() => {
                  setDraftAdTypeFilter(0)
                  setDraftDeductMethod('all')
                }}>全部</button>
                {FINANCE_AD_TYPES.map((type) => (
                  <button key={type} type="button" className={`ap-fin-panel-option${draftAdTypeFilter === type ? ' is-active' : ''}`} onClick={() => {
                    setDraftAdTypeFilter(type)
                    setDraftDeductMethod('all')
                    if (!['all', '消費', '退款'].includes(draftTradeFilter)) setDraftTradeFilter('消費')
                  }}>
                    {adTypeName(type)}
                  </button>
                ))}
              </div>
            </div>
            <div className="ap-fin-panel-section">
              <div className="ap-fin-panel-label">{t('accountBalance.deductMethodLabel')}</div>
              <div className="ap-fin-panel-grid">
                {DEDUCT_METHOD_OPTIONS.map((option) => (
                  <button key={option.value} type="button" className={`ap-fin-panel-option${draftDeductMethod === option.value ? ' is-active' : ''}`} onClick={() => {
                    setDraftDeductMethod(option.value)
                    setDraftAdTypeFilter(0)
                    if (option.value !== 'all') setDraftTradeFilter('扣款')
                  }}>
                    {t(option.labelKey)}
                  </button>
                ))}
              </div>
            </div>
            <div className="ap-fin-panel-section">
              <div className="ap-fin-panel-label">{t('accountBalance.tradeDateLabel')}</div>
              <AppSegmentedControl
                ariaLabel={t('accountBalance.tradeDateLabel')}
                className="ap-fin-range"
                value={draftRange}
                onChange={setDraftRange}
                items={RANGE_OPTIONS.map((option) => ({ value: option.value, label: t(option.labelKey) }))}
              />
              {draftRange === 'custom' && (
                <button type="button" className="ap-fin-custom-date-trigger" onClick={() => setDateRangeOpen(true)}>
                  <span>{draftCustomFrom ? dayjs(draftCustomFrom).format(t('appAdReport.monthDayFormat')) : t('appAdReport.rangeUnselected')}</span>
                  <i>{t('appAdOrders.until')}</i>
                  <span>{draftCustomTo ? dayjs(draftCustomTo).format(t('appAdReport.monthDayFormat')) : t('appAdReport.rangeUnselected')}</span>
                </button>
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
    {dateRangeOpen && (
      <MerchantDateRangeSheet
        mode="paged"
        maxDate={dayjs().format('YYYY-MM-DD')}
        initialFrom={draftCustomFrom || undefined}
        initialTo={draftCustomTo || undefined}
        title={t('appAdOrders.customRange')}
        confirmText={t('common.confirm')}
        onClose={() => setDateRangeOpen(false)}
        onConfirm={(from, to) => {
          setDraftCustomFrom(from)
          setDraftCustomTo(to)
          setDateRangeOpen(false)
        }}
      />
    )}
    {toastNode}
    </>
  )
}
