/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */

/**
 * 商家端 APP · 可用赠送详情
 *
 * 顶部可用额度沿用首页汇总接口，不在前端重新求和；到账与抵扣明细复用现有赠送接口。
 * 两类明细合并为一个可按类型、日期筛选的列表，避免多年记录纵向堆叠。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { PREVIEW_GIFT_CONSUMES, PREVIEW_GIFT_RECORDS, PREVIEW_GIFT_SUMMARY } from './merchantPreviewFixtures'
import type { MerchantPreviewSpec } from './merchantPreview'
import { Spin } from 'antd'
import { CloseOutlined, FilterOutlined, GiftOutlined, RightOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import { useTranslation } from 'react-i18next'
import {
  giftableAdTypesOfBusiness, type GiftBusinessValue,
} from '../_shared/ad-promotion/adPromotionConstants'
import {
  fetchGiftAvailableSummary,
  fetchGiftConsume,
  fetchGiftRecordsByStore,
  type GiftAvailableSummary,
  type GiftConsumeItem,
  type GiftRecordItem,
} from '@/api/gift'
import { getSystemRuleValue } from '@/hooks/useSystemRules'
import { AlgorithmType } from '@mftb/contracts/recommendConstants'
import { adTypeName } from './adCatalog'
import AppSegmentedControl from './AppSegmentedControl'
import MerchantDateRangeSheet from './MerchantDateRangeSheet'
import { getGiftTradeDisplay } from './giftLedgerDisplay'
import './MerchantGiftDetail.css'

/** 与确认订单赠送白名单一致；到账明细按这些类型逐笔读取，不在前端聚合余额。 */
const GIFT_AD_TYPES = ['new_store', 'revival', 'popular_merchant', 'golden_signboard', 'traffic_ad'] as const
type GiftAdType = typeof GIFT_AD_TYPES[number]
type GiftFilter = 'all' | GiftAdType
type TradeFilter = 'all' | 'incoming' | 'consume' | 'deduct' | 'expire' | 'refund'
type RangeDays = 7 | 30 | 'custom'

const GIFT_AD_TYPE_TO_ALGO: Record<GiftAdType, AlgorithmType> = {
  new_store: AlgorithmType.NEW_STORE_AD,
  revival: AlgorithmType.HOT_REVIVE_AD,
  popular_merchant: AlgorithmType.POPULAR_MERCHANT_KA,
  golden_signboard: AlgorithmType.GOLDEN_SIGNBOARD,
  traffic_ad: AlgorithmType.TRAFFIC_AD,
}

const RANGE_VALUES: RangeDays[] = [7, 30, 'custom']
const TRADE_VALUES: TradeFilter[] = ['all', 'incoming', 'consume', 'deduct', 'expire', 'refund']
const PAGE_SIZE = 20

type LedgerEntry =
  | { kind: 'incoming'; date?: string; record: GiftRecordItem }
  | { kind: 'consume'; date?: string; record: GiftConsumeItem }

function giftUnit(adType: string): 'day' | 'exposure' {
  return adType === 'traffic_ad' ? 'exposure' : 'day'
}

function giftTypeName(adType: string): string {
  const algoType = GIFT_AD_TYPE_TO_ALGO[adType as GiftAdType]
  return algoType == null ? adType : adTypeName(algoType)
}

function formatCount(value: number | null | undefined): string {
  return Number(value ?? 0).toLocaleString('en-US')
}

function formatDate(value?: string | number | null): string {
  if (value == null || value === '') return '--'
  const date = dayjs(value)
  return date.isValid() ? date.format('YYYY/MM/DD') : '--'
}

function dateTimestamp(value?: string | number | null): number {
  if (value == null || value === '') return 0
  const timestamp = dayjs(value).valueOf()
  return Number.isFinite(timestamp) ? timestamp : 0
}

function resolveDateRange(range: RangeDays, customFrom: string, customTo: string) {
  if (range === 'custom') {
    if (!customFrom || !customTo) return null
    return { from: customFrom, to: customTo }
  }
  const to = dayjs().startOf('day')
  return {
    from: to.subtract(range - 1, 'day').format('YYYY-MM-DD'),
    to: to.format('YYYY-MM-DD'),
  }
}

function isWithinDateRange(value: string | number | null | undefined, from: string, to: string): boolean {
  if (value == null || value === '') return false
  const date = dayjs(value)
  return date.isValid() && !date.isBefore(dayjs(from).startOf('day')) && !date.isAfter(dayjs(to).endOf('day'))
}

/** 到期提醒标签复用后台赠送详情规则：gift_expire_remind_days，默认 15 天。 */
function expiryTag(record: GiftRecordItem, remindDays: number): { labelKey: string; tone: 'soon' | 'urgent' } | null {
  if (!record.expireDate) return null
  const expiry = dayjs(record.expireDate).startOf('day')
  if (!expiry.isValid()) return null
  const days = expiry.diff(dayjs().startOf('day'), 'day')
  // 已过账的到账记录不挂「已過期」：过期是独立的 auto_expire 流水，两者叠加会误导商家
  if (days < 0) return null
  if ((record.remainingDays ?? 0) <= 0 || days > remindDays) return null
  if (days === 0) return { labelKey: 'giftExpiresToday', tone: 'urgent' }
  return { labelKey: 'giftExpiringSoon', tone: days <= 3 ? 'urgent' : 'soon' }
}

function LoadingRows({ label }: { label: string }) {
  return (
    <div className="ap-skel-list" aria-label={label}>
      {[0, 1, 2].map((item) => (
        <div key={item} className="ap-skel-card">
          <div className="ap-skel-main">
            <span className="ap-skel-line is-lg" />
            <span className="ap-skel-line is-sm" />
          </div>
          <span className="ap-skel-pill" />
        </div>
      ))}
    </div>
  )
}

function EmptyRows({ title, description }: { title: string; description: string }) {
  return (
    <div className="ap-empty ap-gd-empty">
      <div className="ap-empty-icon" aria-hidden="true">🎁</div>
      <div className="ap-empty-title">{title}</div>
      <div className="ap-empty-sub">{description}</div>
    </div>
  )
}

export default function MerchantGiftDetail({
  storeId, businessType, preview,
}: { storeId: number; businessType?: GiftBusinessValue; preview?: MerchantPreviewSpec }) {
  const { t } = useTranslation('merchantApp')
  // 交付预览：注入 summary/记录/流水并按 state 早返回、不触网；正式调用不传 preview 行为不变
  const pv = preview ?? null
  const pvState = preview?.state
  /** 当前入口的业务分类：不传时后端按跨业务合计回落，传了则两侧额度各自独立 */
  const visibleAdTypes = useMemo(
    () => businessType == null
      ? GIFT_AD_TYPES
      : GIFT_AD_TYPES.filter(adType => (giftableAdTypesOfBusiness(businessType) as readonly string[]).includes(adType)),
    [businessType],
  )
  const expiringRemindDays = getSystemRuleValue<number>('gift_expire_remind_days') || 15
  const [summary, setSummary] = useState<GiftAvailableSummary | null>(null)
  const [summaryLoading, setSummaryLoading] = useState(pvState === 'summaryLoading' || pvState === 'loading')
  const [summaryFailed, setSummaryFailed] = useState(false)
  const [summaryReload, setSummaryReload] = useState(0)
  const [incoming, setIncoming] = useState<GiftRecordItem[]>([])
  const [incomingLoading, setIncomingLoading] = useState(pvState === 'loading')
  const [incomingFailed, setIncomingFailed] = useState(false)
  const [incomingReload, setIncomingReload] = useState(0)
  const [consumes, setConsumes] = useState<GiftConsumeItem[]>([])
  const [consumePage, setConsumePage] = useState(1)
  const [consumeHasMore, setConsumeHasMore] = useState(false)
  const [consumeLoading, setConsumeLoading] = useState(pvState === 'loading')
  const [consumeFailed, setConsumeFailed] = useState(false)
  const [consumeMoreFailed, setConsumeMoreFailed] = useState(false)
  const [consumeReload, setConsumeReload] = useState(0)
  const [tradeFilter, setTradeFilter] = useState<TradeFilter>(pvState === 'incomingOnly' ? 'incoming' : pvState === 'consumeOnly' ? 'consume' : pvState === 'deductOnly' ? 'deduct' : pvState === 'expireOnly' ? 'expire' : pvState === 'refundOnly' ? 'refund' : 'all')
  const [selectedAdType, setSelectedAdType] = useState<GiftFilter>('all')
  const [range, setRange] = useState<RangeDays>(30)
  const [customFrom, setCustomFrom] = useState('')
  const [customTo, setCustomTo] = useState('')
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE)
  const [filterOpen, setFilterOpen] = useState(['chooseSheet', 'filterError', 'dateRangeSheet'].includes(pvState ?? ''))
  const [dateRangeOpen, setDateRangeOpen] = useState(pvState === 'dateRangeSheet')
  const [filterError, setFilterError] = useState(pvState === 'filterError' ? '請選擇完整的自定義日期區間' : '')
  const [draftTradeFilter, setDraftTradeFilter] = useState<TradeFilter>('all')
  const [draftAdType, setDraftAdType] = useState<GiftFilter>('all')
  const [draftRange, setDraftRange] = useState<RangeDays>(pvState === 'dateRangeSheet' || pvState === 'filterError' ? 'custom' : 30)
  const [draftCustomFrom, setDraftCustomFrom] = useState(pvState === 'dateRangeSheet' ? '2026-12-01' : '')
  const [draftCustomTo, setDraftCustomTo] = useState(pvState === 'dateRangeSheet' ? '2026-12-30' : '')
  const consumeRequestSeq = useRef(0)

  useEffect(() => {
    if (pv) {
      setSummary(pvState === 'error' || pvState === 'summaryLoading' || pvState === 'loading' ? null : pvState === 'giftZero' ? { totalDays: 0, totalExposures: 0, items: [] } : PREVIEW_GIFT_SUMMARY)
      setSummaryFailed(pvState === 'error')
      setSummaryLoading(pvState === 'summaryLoading' || pvState === 'loading')
      return
    }
    let alive = true
    setSummaryLoading(true)
    setSummaryFailed(false)
    fetchGiftAvailableSummary(storeId, businessType)
      .then((result) => { if (alive) setSummary(result) })
      .catch(() => { if (alive) { setSummary(null); setSummaryFailed(true) } })
      .finally(() => { if (alive) setSummaryLoading(false) })
    return () => { alive = false }
  }, [storeId, businessType, summaryReload, pv, pvState])

  useEffect(() => {
    if (pv) {
      setIncoming(['empty', 'error', 'giftZero', 'summaryLoading', 'loading'].includes(pvState ?? '') ? [] : PREVIEW_GIFT_RECORDS)
      setIncomingFailed(pvState === 'error' || pvState === 'partialError')
      setIncomingLoading(pvState === 'loading')
      return
    }
    let alive = true
    setIncomingLoading(true)
    setIncomingFailed(false)
    // 逐笔到账只读本业务可赠的类型：团购入口不会列出从未发放过的新店广告
    Promise.allSettled(visibleAdTypes.map((adType) => fetchGiftRecordsByStore({ storeId, adType, businessType })))
      .then((results) => {
        if (!alive) return
        const records = results.flatMap((result, index) => result.status === 'fulfilled'
          ? result.value.map((record) => ({ ...record, adType: record.adType || visibleAdTypes[index] }))
          : [])
        setIncoming(records)
        setIncomingFailed(results.every((result) => result.status === 'rejected'))
      })
      .finally(() => { if (alive) setIncomingLoading(false) })
    return () => { alive = false }
  }, [storeId, businessType, visibleAdTypes, incomingReload, pv, pvState])

  const dateRange = useMemo(() => resolveDateRange(range, customFrom, customTo), [range, customFrom, customTo])

  const loadConsumes = useCallback(async (nextPage: number) => {
    if (pv) {
      const emptyStates = ['empty', 'error', 'giftZero', 'summaryLoading', 'loading']
      const seeded = emptyStates.includes(pvState ?? '') ? [] : PREVIEW_GIFT_CONSUMES.map(record => ({ ...record,
        tradeType: pvState === 'refundOnly' ? 'ad_refund' : pvState === 'deductOnly' ? 'manual_deduct' : pvState === 'expireOnly' ? 'auto_expire' : record.tradeType }))
      setConsumes(seeded)
      setConsumeFailed(pvState === 'error')
      setConsumeHasMore(pvState === 'loadMoreFailed')
      setConsumeMoreFailed(pvState === 'loadMoreFailed')
      setConsumeLoading(pvState === 'loading')
      return
    }
    if (!dateRange) return
    const seq = ++consumeRequestSeq.current
    setConsumeLoading(true)
    setConsumeMoreFailed(false)
    try {
      const result = await fetchGiftConsume({
        storeId,
        businessType,
        page: nextPage,
        size: PAGE_SIZE,
        adType: selectedAdType === 'all' ? undefined : selectedAdType,
        tradeType: tradeFilter === 'consume' ? 'ad_purchase'
          : tradeFilter === 'deduct' ? 'manual_deduct'
            : tradeFilter === 'expire' ? 'auto_expire' : undefined,
        tradeTypes: tradeFilter === 'refund' ? 'ad_refund_restore,ad_refund' : undefined,
        startDate: dateRange.from,
        endDate: dateRange.to,
      })
      if (seq !== consumeRequestSeq.current) return
      const records = result.records ?? []
      setConsumes((prev) => nextPage === 1 ? records : [...prev, ...records])
      setConsumePage(nextPage)
      setConsumeHasMore(result.total > nextPage * PAGE_SIZE)
      setConsumeFailed(false)
    } catch {
      if (seq !== consumeRequestSeq.current) return
      if (nextPage === 1) {
        setConsumes([])
        setConsumeFailed(true)
        setConsumeHasMore(false)
      } else {
        setConsumeMoreFailed(true)
      }
    } finally {
      if (seq === consumeRequestSeq.current) setConsumeLoading(false)
    }
  }, [dateRange, selectedAdType, storeId, businessType, tradeFilter, pv, pvState])

  useEffect(() => {
    setVisibleCount(PAGE_SIZE)
  }, [tradeFilter, selectedAdType, range, customFrom, customTo])

  useEffect(() => {
    setConsumes([])
    setConsumePage(1)
    setConsumeHasMore(false)
    setConsumeFailed(false)
    setConsumeMoreFailed(false)
    if (tradeFilter === 'incoming' || !dateRange) {
      setConsumeLoading(false)
      return
    }
    void loadConsumes(1)
    return () => { consumeRequestSeq.current += 1 }
  }, [dateRange, loadConsumes, tradeFilter, consumeReload])

  const ledgerEntries = useMemo(() => {
    if (!dateRange) return []
    const incomingEntries: LedgerEntry[] = incoming
      .filter((record) => selectedAdType === 'all' || record.adType === selectedAdType)
      .filter((record) => isWithinDateRange(record.giftDate || record.createdAt, dateRange.from, dateRange.to))
      .map((record) => ({ kind: 'incoming', date: record.giftDate || record.createdAt, record }))
    const consumeEntries: LedgerEntry[] = consumes
      .filter((record) => selectedAdType === 'all' || record.adType === selectedAdType)
      .filter((record) => isWithinDateRange(record.changeDate || record.createdAt, dateRange.from, dateRange.to))
      .map((record) => ({ kind: 'consume', date: record.changeDate || record.createdAt, record }))
    const entries = tradeFilter === 'incoming'
      ? incomingEntries
      : tradeFilter === 'consume'
        ? consumeEntries
        : [...incomingEntries, ...consumeEntries]
    return entries.sort((a, b) => dateTimestamp(b.date) - dateTimestamp(a.date))
  }, [consumes, dateRange, incoming, selectedAdType, tradeFilter])

  const visibleEntries = ledgerEntries.slice(0, visibleCount)
  const listLoading = tradeFilter === 'incoming'
    ? incomingLoading
    : tradeFilter === 'consume'
      ? consumeLoading && consumePage === 1
      : incomingLoading || (consumeLoading && consumePage === 1)
  const listFailed = tradeFilter === 'incoming'
    ? incomingFailed
    : tradeFilter === 'consume'
      ? consumeFailed
      : incomingFailed && consumeFailed
  const partialFailed = tradeFilter === 'all' && (incomingFailed || consumeFailed) && !listFailed
  const hasMore = visibleCount < ledgerEntries.length || (tradeFilter !== 'incoming' && consumeHasMore)
  const rangeLabels: Record<RangeDays, string> = {
    7: t('giftRange7'),
    30: t('giftRange30'),
    custom: t('giftRangeCustom'),
  }
  const tradeLabels: Record<TradeFilter, string> = {
    all: t('common.all', { ns: 'translation' }),
    incoming: t('giftTagIncoming'),
    consume: t('giftTagConsume'),
    deduct: t('giftTagDeduct'),
    expire: t('giftTagExpire'),
    refund: t('giftTagRefund'),
  }
  const rangeLabel = rangeLabels[range]
  const tradeLabel = tradeLabels[tradeFilter]
  const adTypeLabel = selectedAdType === 'all' ? t('giftAllAdTypes') : giftTypeName(selectedAdType)
  const hasFilter = tradeFilter !== 'all' || selectedAdType !== 'all' || range !== 30
  const unitText = (adType: string) => giftUnit(adType) === 'exposure' ? t('giftExposureUnit') : t('giftDayUnit')
  const accountItems = useMemo(() => {
    const itemByType = new Map(summary?.items.map((item) => [item.adType, item]) ?? [])
    // 额度格只列本业务可赠的类型，团购入口不得展示从未发放过的外卖广告
    return visibleAdTypes.map((adType) => {
      const item = itemByType.get(adType)
      const available = item?.available ?? 0
      const unit = item?.unit ?? giftUnit(adType)
      return {
        key: adType,
        label: giftTypeName(adType),
        value: `${formatCount(available)} ${unit === 'exposure' ? t('giftExposureUnit') : t('giftDayUnit')}`,
        zero: available <= 0,
      }
    })
  }, [summary, visibleAdTypes, t])

  const openFilter = () => {
    setDraftTradeFilter(tradeFilter)
    setDraftAdType(selectedAdType)
    setDraftRange(range)
    setDraftCustomFrom(customFrom)
    setDraftCustomTo(customTo)
    setFilterError('')
    setFilterOpen(true)
  }

  const resetDraft = () => {
    setDraftTradeFilter('all')
    setDraftAdType('all')
    setDraftRange(30)
    setDraftCustomFrom('')
    setDraftCustomTo('')
    setFilterError('')
  }

  const confirmFilter = () => {
    if (draftRange === 'custom' && (!draftCustomFrom || !draftCustomTo)) {
      setFilterError(t('giftDateCompleteError'))
      return
    }
    if (draftRange === 'custom' && dayjs(draftCustomFrom).isAfter(dayjs(draftCustomTo), 'day')) {
      setFilterError(t('giftDateOrderError'))
      return
    }
    setTradeFilter(draftTradeFilter)
    setSelectedAdType(draftAdType)
    setRange(draftRange)
    setCustomFrom(draftCustomFrom)
    setCustomTo(draftCustomTo)
    setFilterOpen(false)
  }

  const retryFailed = () => {
    if (incomingFailed) setIncomingReload((value) => value + 1)
    if (consumeFailed && tradeFilter !== 'incoming') setConsumeReload((value) => value + 1)
  }

  const loadMore = async () => {
    if (visibleCount < ledgerEntries.length) {
      setVisibleCount((value) => value + PAGE_SIZE)
      return
    }
    if (tradeFilter !== 'incoming' && consumeHasMore && !consumeLoading) {
      await loadConsumes(consumePage + 1)
      setVisibleCount((value) => value + PAGE_SIZE)
    }
  }

  return (
    <div className="ap-body ap-gd-body">
      <div className="ap-promo-account">
        <div className="ap-promo-hero ap-promo-hero--with-note ap-gd-hero">
          <div className="ap-promo-hero-main">
            <div className="ap-promo-hero-head">
              <span className="ap-promo-hero-title">{t('giftTotalTitle')}</span>
              <span className="ap-promo-hero-tag">{t('giftTotalByStore')}</span>
            </div>
            {summaryLoading ? (
              <div className="ap-gd-hero-loading"><Spin size="small" /></div>
            ) : summaryFailed || summary == null ? (
              <>
                <div className="ap-promo-account-amount"><span className="ap-promo-account-empty">--</span></div>
                <button type="button" className="ap-promo-hero-link" onClick={() => setSummaryReload((value) => value + 1)}>
                  {t('giftTotalLoadFailed')}
                </button>
              </>
            ) : (
              <div className="ap-gd-totals">
                <div className="ap-gd-total">
                  <span>{t('giftTotalDays')}</span>
                  <b>{formatCount(summary.totalDays)}<small>{t('giftDayUnit')}</small></b>
                </div>
                <div className="ap-gd-total">
                  <span>{t('giftSummaryExposure')}</span>
                  <b>{formatCount(summary.totalExposures)}<small>{t('giftExposureUnit')}</small></b>
                </div>
              </div>
            )}
          </div>
          <div className="ap-gd-hero-art" aria-hidden="true"><GiftOutlined /></div>
          <p className="ap-fin-wallet-note">{t('giftScopeNote')}</p>
        </div>
      </div>

      {!summaryLoading && !summaryFailed && summary != null && (
        <section className="ap-gd-account-section" aria-labelledby="gift-account-title">
          <div className="ap-gd-account-head">
            <span id="gift-account-title">{t('giftAccountTitle')}</span>
            {selectedAdType === 'all' ? (
              <small>{t('giftAccountHint')}</small>
            ) : (
              <button type="button" className="ap-gd-account-reset" onClick={() => setSelectedAdType('all')}>{t('giftAccountViewAll')}</button>
            )}
          </div>
          <div className="ap-gd-accounts" role="tablist" aria-label={t('giftAccountAria')}>
            {accountItems.map((account) => (
              <button
                key={account.key}
                type="button"
                role="tab"
                aria-selected={selectedAdType === account.key}
                className={`ap-gd-account${selectedAdType === account.key ? ' is-active' : ''}${account.zero ? ' is-zero' : ''}`}
                onClick={() => setSelectedAdType((current) => current === account.key ? 'all' : account.key)}
              >
                <span className="ap-gd-account-label">{account.label}</span>
                <b className="ap-gd-account-value">{account.value}</b>
              </button>
            ))}
          </div>
        </section>
      )}

      <div className="ap-fin-quickbar ap-gd-quickbar">
        <div className="ap-fin-quick-scroll" role="tablist" aria-label={t('giftLedgerFilterAria')}>
          {TRADE_VALUES.map((value) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={tradeFilter === value}
              className={`ap-fin-chip${tradeFilter === value ? ' is-active' : ''}`}
              onClick={() => setTradeFilter(value)}
            >
              {tradeLabels[value]}
            </button>
          ))}
        </div>
        <button type="button" className="ap-fin-date-chip" onClick={openFilter}>
          {rangeLabel}<span aria-hidden="true">▾</span>
        </button>
        <button type="button" className={`ap-fin-filter-button${hasFilter ? ' has-filter' : ''}`} onClick={openFilter}>
          <FilterOutlined />
          <span>{t('giftFilter')}</span>
        </button>
      </div>

      <div className="ap-fin-list-head">
        <b>{t('giftLedgerTitle')}</b>
        <span>{tradeLabel} · {adTypeLabel}</span>
      </div>

      {partialFailed && (
        <div className="ap-gd-partial-error">
          <span>{t('giftPartialFailed')}</span>
          <button type="button" onClick={retryFailed}>{t('giftRetry')}</button>
        </div>
      )}

      {listLoading ? <LoadingRows label={t('giftLoadingAria')} /> : listFailed ? (
        <>
          <EmptyRows title={t('giftLoadFailedTitle')} description={t('giftLoadFailedDesc')} />
          <button type="button" className="ap-retry ap-gd-retry" onClick={retryFailed}>{t('giftReload')}</button>
        </>
      ) : visibleEntries.length === 0 ? (
        <EmptyRows title={t('giftEmptyTitle')} description={t('giftEmptyDesc')} />
      ) : (
        <>
          <div className="ap-bd-list ap-gd-list">
            {visibleEntries.map((entry) => {
              if (entry.kind === 'incoming') {
                const record = entry.record
                const tag = expiryTag(record, expiringRemindDays)
                return (
                  <details key={`incoming-${record.id}`} className="ap-bd-row" open={pvState === 'detailsOpen'}>
                    <summary className="ap-bd-summary">
                      <span className="ap-bd-summary-top">
                        <span className="ap-bd-row-head">
                          <span className="ap-bd-title">{giftTypeName(record.adType)}</span>
                          <span className="ap-ledger-tag is-in">{t('giftTagIncoming')}</span>
                          {tag && <span className={`ap-ledger-tag ap-gd-expiry-tag is-${tag.tone}`}>{t(tag.labelKey)}</span>}
                        </span>
                        <span className="ap-bd-amount is-in">+{formatCount(record.totalDays)} {unitText(record.adType)}</span>
                      </span>
                      <span className="ap-bd-summary-bottom">
                        <span className="ap-bd-time">{t('giftExpiresOn', { date: formatDate(record.expireDate) })}</span>
                        <span className="ap-bd-toggle">{t('giftDetailToggle')} <RightOutlined /></span>
                      </span>
                    </summary>
                    <dl className="ap-bd-detail">
                      <div><dt>{t('giftRecordNo')}</dt><dd>{record.giftId || '--'}</dd></div>
                      <div><dt>{t('giftArrivalTime')}</dt><dd>{formatDate(record.giftDate || record.createdAt)}</dd></div>
                      <div><dt>{t('giftExpireTime')}</dt><dd>{formatDate(record.expireDate)}</dd></div>
                    </dl>
                  </details>
                )
              }
              const record = entry.record
              const display = getGiftTradeDisplay(record.tradeType, record.balanceChange)
              const change = Number(record.balanceChange ?? 0)
              const amountTone = change > 0 ? 'is-in' : change < 0 ? 'is-out' : ''
              const amountText = change > 0 ? `+${formatCount(change)}` : change < 0 ? `-${formatCount(Math.abs(change))}` : '0'
              return (
                <details key={`consume-${record.id}`} className="ap-bd-row" open={pvState === 'detailsOpen'}>
                  <summary className="ap-bd-summary">
                    <span className="ap-bd-summary-top">
                      <span className="ap-bd-row-head">
                        <span className="ap-bd-title">{record.algorithmName || giftTypeName(record.adType)}</span>
                        <span className={`ap-ledger-tag is-${display.tone}`}>{t(display.tagKey)}</span>
                      </span>
                      <span className={`ap-bd-amount${amountTone ? ` ${amountTone}` : ''}`}>{amountText} {unitText(record.adType)}</span>
                    </span>
                    <span className="ap-bd-summary-bottom">
                      <span className="ap-bd-time">{t(display.timeOnKey, { date: formatDate(record.changeDate || record.createdAt) })}</span>
                      <span className="ap-bd-toggle">{t('giftDetailToggle')} <RightOutlined /></span>
                    </span>
                  </summary>
                  <dl className="ap-bd-detail">
                    <div><dt>{t('giftRecordNo')}</dt><dd>{record.giftId || '--'}</dd></div>
                    <div><dt>{t('giftAdType')}</dt><dd>{giftTypeName(record.adType)}</dd></div>
                    <div><dt>{t('giftDeductionTime')}</dt><dd>{formatDate(record.changeDate || record.createdAt)}</dd></div>
                  </dl>
                </details>
              )
            })}
          </div>
          <div className="ap-bd-foot">
            {consumeLoading && tradeFilter !== 'incoming' ? (
              <Spin size="small" />
            ) : hasMore ? (
              <button type="button" className="ap-bd-more" onClick={() => void loadMore()}>{t('giftLoadMore')}</button>
            ) : (
              <span>{t('giftListEnd')}</span>
            )}
          </div>
          {consumeMoreFailed && (
            <button type="button" className="ap-retry ap-gd-retry" onClick={() => void loadConsumes(consumePage + 1)}>
              {t('giftLoadMoreFailed')}
            </button>
          )}
        </>
      )}

      {filterOpen && (
        <div className="ap-fin-filter-mask" onClick={() => setFilterOpen(false)}>
          <div
            className="ap-fin-filter-panel"
            role="dialog"
            aria-modal="true"
            aria-label={t('giftFilterTitle')}
            onClick={(event) => event.stopPropagation()}
          >
            <div className="ap-fin-filter-header">
              <b>{t('giftFilterTitle')}</b>
              <button type="button" aria-label={t('giftClose')} onClick={() => setFilterOpen(false)}><CloseOutlined /></button>
            </div>
            <div className="ap-fin-filter-content">
              <div className="ap-fin-panel-section">
                <div className="ap-fin-panel-label">{t('giftDetailTypeLabel')}</div>
                <div className="ap-fin-panel-grid">
                  {TRADE_VALUES.map((value) => (
                    <button
                      key={value}
                      type="button"
                      className={`ap-fin-panel-option${draftTradeFilter === value ? ' is-active' : ''}`}
                      onClick={() => setDraftTradeFilter(value)}
                    >
                      {tradeLabels[value]}
                    </button>
                  ))}
                </div>
              </div>
              <div className="ap-fin-panel-section">
                <div className="ap-fin-panel-label">{t('giftAdType')}</div>
                <div className="ap-fin-panel-grid">
                  <button type="button" className={`ap-fin-panel-option${draftAdType === 'all' ? ' is-active' : ''}`} onClick={() => setDraftAdType('all')}>
                    {t('common.all', { ns: 'translation' })}
                  </button>
                  {visibleAdTypes.map((adType) => (
                    <button
                      key={adType}
                      type="button"
                      className={`ap-fin-panel-option${draftAdType === adType ? ' is-active' : ''}`}
                      onClick={() => setDraftAdType(adType)}
                    >
                      {giftTypeName(adType)}
                    </button>
                  ))}
                </div>
              </div>
              <div className="ap-fin-panel-section">
                <div className="ap-fin-panel-label">{t('giftDateLabel')}</div>
                <AppSegmentedControl
                  ariaLabel={t('giftDateLabel')}
                  className="ap-fin-range"
                  value={draftRange}
                  onChange={setDraftRange}
                  items={RANGE_VALUES.map((value) => ({ value, label: rangeLabels[value] }))}
                />
                {draftRange === 'custom' && (
                  <button type="button" className="ap-fin-custom-date-trigger" onClick={() => setDateRangeOpen(true)}>
                    <span>{draftCustomFrom ? dayjs(draftCustomFrom).format(t('appAdReport.monthDayFormat', { ns: 'translation' })) : t('appAdReport.rangeUnselected', { ns: 'translation' })}</span>
                    <i>{t('appAdOrders.until', { ns: 'translation' })}</i>
                    <span>{draftCustomTo ? dayjs(draftCustomTo).format(t('appAdReport.monthDayFormat', { ns: 'translation' })) : t('appAdReport.rangeUnselected', { ns: 'translation' })}</span>
                  </button>
                )}
                {filterError && <div className="ap-gd-filter-error">{filterError}</div>}
              </div>
            </div>
            <div className="ap-fin-panel-footer">
              <button type="button" className="is-plain" onClick={resetDraft}>{t('common.reset', { ns: 'translation' })}</button>
              <button type="button" className="is-primary" onClick={confirmFilter}>{t('common.confirm', { ns: 'translation' })}</button>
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
          title={t('appAdOrders.customRange', { ns: 'translation' })}
          confirmText={t('common.confirm', { ns: 'translation' })}
          onClose={() => setDateRangeOpen(false)}
          onConfirm={(from, to) => {
            setDraftCustomFrom(from)
            setDraftCustomTo(to)
            setDateRangeOpen(false)
          }}
        />
      )}
    </div>
  )
}
