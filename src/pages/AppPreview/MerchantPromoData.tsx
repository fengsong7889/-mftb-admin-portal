/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */

/**
 * 商家端 APP · 推廣數據（第 4 批）
 *
 * 后台与 APP 读取同一服务端持久化报告，来源元数据保留在接口层。
 * 数量、CTR 与消耗金额直接展示快照，不根据导航参数或本地随机数重算。
 */
import { useMemo, useState } from 'react'
import dayjs from 'dayjs'
import { Spin } from 'antd'
import { CalendarOutlined, RightOutlined } from '@ant-design/icons'
import AnimatedNumber from '@/components/AnimatedNumber'
import type { AdPromotionRecord, AdPromotionPathData } from '@/api/adPromotion'
import MerchantDateRangeSheet from './MerchantDateRangeSheet'
import type { MerchantPromotionView, MerchantScreen, MobileNavApi, MerchantPromotionPeriod, MerchantPromotionRange } from './nav'
import { useTranslation } from 'react-i18next'
import { AlgorithmType } from '@mftb/contracts/recommendConstants'
import { useAdPromotionReport } from '@/utils/useAdPromotionReport'
import { previewPromoReport } from './merchantPreviewFixtures'
import type { MerchantPreviewSpec } from './merchantPreview'
import { aggregatePromotionPaths, promotionRecordsForDisplay } from '@/utils/adPromotionReport'
import { adTypeName } from './adCatalog'

interface DailyPromotionPoint {
  date: string
  impressions: number
  clicks: number
  ctr: number | null
  costCents: number
  costKnown: boolean
}

type TrendMetricKey = 'exposure' | 'click' | 'ctr' | 'cost'

const PERIOD_OPTIONS: { value: MerchantPromotionRange; labelKey: string }[] = [
  { value: 7, labelKey: 'appAdOrders.range7' },
  { value: 30, labelKey: 'appAdOrders.range30' },
  { value: 'all', labelKey: 'appAdOrders.all' },
  { value: 'custom', labelKey: 'appAdOrders.customRange' },
]

/** 两种视图使用同一日汇总，金额以分聚合，仅用于展示。 */
function dailyPoints(records: AdPromotionRecord[]): DailyPromotionPoint[] {
  const grouped = new Map<string, DailyPromotionPoint>()
  for (const record of records) {
    const point = grouped.get(record.date) ?? { date: record.date, impressions: 0, clicks: 0, ctr: null, costCents: 0, costKnown: true }
    point.impressions += record.impressions
    point.clicks += record.clicks
    if (record.consumedAmount == null) point.costKnown = false
    else point.costCents += Math.round(record.consumedAmount * 100)
    grouped.set(record.date, point)
  }
  return [...grouped.values()]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map(point => ({
      ...point,
      ctr: point.impressions > 0 ? Number(((point.clicks / point.impressions) * 100).toFixed(1)) : null,
    }))
}

function formatRangeHeader(from?: string, to?: string): string {
  if (!from && !to) return '--'
  if (!to || from === to) return from ?? to ?? '--'
  if (!from) return to
  const sameYear = from.slice(0, 4) === to.slice(0, 4)
  const endText = sameYear ? `${to.slice(5, 7)}/${to.slice(8, 10)}` : to
  return `${from} ~ ${endText}`
}

function formatShortDate(date: string): string {
  return date.length >= 10 ? `${date.slice(5, 7)}/${date.slice(8, 10)}` : date
}

function niceUpperBound(rawMax: number, isPercent: boolean): number {
  if (rawMax <= 0) return isPercent ? 10 : 100
  if (isPercent) {
    if (rawMax <= 10) return Math.ceil(rawMax / 2) * 2
    if (rawMax <= 50) return Math.ceil(rawMax / 10) * 10
    return Math.min(100, Math.ceil(rawMax / 20) * 20)
  }
  const magnitude = Math.pow(10, Math.floor(Math.log10(rawMax)))
  const normalized = rawMax / magnitude
  const step = normalized <= 1.2 ? 1.2 : normalized <= 2 ? 2 : normalized <= 2.5 ? 2.5 : normalized <= 4 ? 4 : normalized <= 5 ? 5 : normalized <= 8 ? 8 : 10
  return Math.ceil(step * magnitude)
}

function formatYAxisTick(value: number, metric: TrendMetricKey): string {
  if (value === 0) return '0'
  if (metric === 'ctr') return `${Number(value.toFixed(1))}%`
  if (metric === 'cost') return value >= 1000 ? value.toLocaleString('en-US', { maximumFractionDigits: 0 }) : Number(value.toFixed(1)).toString()
  return Math.round(value).toLocaleString('en-US')
}

const DECORATIVE_BARS = [26, 44, 72, 60, 86, 100, 48] as const

/** 主高亮卡右侧装饰性曝光柱图：固定饱满形态，避免单日推广时仅剩单根柱子。 */
function ExposureSparkBars({ empty }: { empty: boolean }) {
  return (
    <div className={`ap-pd-hero-bars${empty ? ' is-empty' : ''}`} aria-hidden="true">
      {DECORATIVE_BARS.map((pct, idx) => (
        <span
          key={idx}
          className={`ap-pd-hero-bar${!empty && idx === 5 ? ' is-peak' : ''}`}
          style={{ height: `${pct}%` }}
        />
      ))}
    </div>
  )
}

function formatPointValue(value: number, metric: TrendMetricKey): string {
  if (metric === 'ctr') return `${Number(value.toFixed(1))}%`
  if (metric === 'cost') return value >= 1000
    ? new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(value)
    : Number(value.toFixed(2)).toString()
  if (value >= 10000) return new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(value)
  return Math.round(value).toLocaleString('en-US')
}

/** 暖金棕单指标折线面积图：支持点击“數值”开关显隐节点具体数据。 */
function DailyPromotionChart({
  points,
  metric,
  showValues,
}: {
  points: DailyPromotionPoint[]
  metric: TrendMetricKey
  showValues: boolean
}) {
  const { t } = useTranslation()
  const valueOf = (point: DailyPromotionPoint): number | null => {
    if (metric === 'exposure') return point.impressions
    if (metric === 'click') return point.clicks
    if (metric === 'ctr') return point.ctr
    return point.costKnown ? point.costCents / 100 : null
  }

  const validValues = points.map(valueOf).filter((v): v is number => v != null)
  const rawMax = validValues.length > 0 ? Math.max(...validValues) : 0
  const maxVal = niceUpperBound(rawMax, metric === 'ctr')

  const svgWidth = 312
  const svgHeight = 172
  const padLeft = 36
  const padRight = 10
  const padTop = 22
  const padBottom = 18
  const plotLeft = padLeft
  const plotRight = svgWidth - padRight
  const plotTop = padTop
  const plotBottom = svgHeight - padBottom
  const plotW = plotRight - plotLeft
  const plotH = plotBottom - plotTop

  const x = (index: number) => {
    if (points.length <= 1) return plotLeft + plotW / 2
    return plotLeft + (index / (points.length - 1)) * plotW
  }
  const y = (value: number) => plotBottom - (Math.min(maxVal, Math.max(0, value)) / maxVal) * plotH

  // 构建折线与面积路径（跳过缺失值段落）
  const segments: { line: string; area: string }[] = []
  let currentPts: { px: number; py: number }[] = []
  const flushSegment = () => {
    if (currentPts.length === 0) return
    const line = currentPts.map((pt, i) => `${i === 0 ? 'M' : 'L'}${pt.px.toFixed(1)},${pt.py.toFixed(1)}`).join(' ')
    const area = currentPts.length >= 2
      ? `${line} L${currentPts[currentPts.length - 1].px.toFixed(1)},${plotBottom} L${currentPts[0].px.toFixed(1)},${plotBottom} Z`
      : ''
    segments.push({ line, area })
    currentPts = []
  }
  points.forEach((pt, idx) => {
    const val = valueOf(pt)
    if (val == null) {
      flushSegment()
    } else {
      currentPts.push({ px: x(idx), py: y(val) })
    }
  })
  flushSegment()

  // 纵向网格线数量（最多 13 根，贴合参考图视觉密度）
  const vGridCount = points.length <= 1 ? 1 : Math.min(13, points.length - 1)
  const vGridXs = points.length <= 1
    ? [plotLeft + plotW / 2]
    : Array.from({ length: vGridCount + 1 }, (_, i) => plotLeft + (i / vGridCount) * plotW)

  const midIndex = Math.floor((points.length - 1) / 2)
  // 点数过多时自动按步长抽稀数据标签，同时保证首、尾和峰值点显示
  const labelStep = points.length <= 10 ? 1 : Math.ceil(points.length / 8)
  let peakIndex = -1
  let peakVal = -1
  points.forEach((pt, idx) => {
    const v = valueOf(pt)
    if (v != null && v > peakVal) { peakVal = v; peakIndex = idx }
  })

  return (
    <div className="ap-pd-trend-wrap">
      <svg viewBox={`0 0 ${svgWidth} ${svgHeight}`} className="ap-pd-trend-svg" role="group" aria-label={t('appAdReport.chartAria')}>
        <defs>
          <linearGradient id="apPdAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#B87A2A" stopOpacity="0.18" />
            <stop offset="100%" stopColor="#B87A2A" stopOpacity="0.03" />
          </linearGradient>
        </defs>
        {/* 图表暖底与外边框 */}
        <rect x={plotLeft} y={plotTop} width={plotW} height={plotH} className="ap-pd-trend-box" />
        {/* 纵向网格线 */}
        {vGridXs.map((gx, i) => (
          <line key={`v-${i}`} x1={gx} x2={gx} y1={plotTop} y2={plotBottom} className="ap-pd-trend-vgrid" />
        ))}
        {/* 横向中线 */}
        <line x1={plotLeft} x2={plotRight} y1={plotTop + plotH / 2} y2={plotTop + plotH / 2} className="ap-pd-trend-hgrid" />
        {/* Y 轴刻度（顶部、中部、底部 0） */}
        <text x={plotLeft - 6} y={plotTop + 9} textAnchor="end" className="ap-pd-trend-axis">{formatYAxisTick(maxVal, metric)}</text>
        <text x={plotLeft - 6} y={plotTop + plotH / 2 + 3} textAnchor="end" className="ap-pd-trend-axis">{formatYAxisTick(maxVal / 2, metric)}</text>
        <text x={plotLeft - 6} y={plotBottom - 2} textAnchor="end" className="ap-pd-trend-axis">0</text>
        {/* 面积与折线 */}
        {segments.map((seg, i) => (
          <g key={`seg-${i}`}>
            {seg.area && <path d={seg.area} fill="url(#apPdAreaGrad)" />}
            <path d={seg.line} className="ap-pd-trend-line" />
          </g>
        ))}
        {/* 数据节点与可选数值标签 */}
        {points.map((pt, idx) => {
          const val = valueOf(pt)
          if (val == null) return null
          const px = x(idx)
          const py = y(val)
          const showLabel = showValues && (
            labelStep === 1
            || idx === 0
            || idx === points.length - 1
            || idx === peakIndex
            || idx % labelStep === 0
          )
          const anchor = points.length <= 1 ? 'middle' : idx === 0 ? 'start' : idx === points.length - 1 ? 'end' : 'middle'
          const labelX = idx === 0 && points.length > 1 ? px + 2 : idx === points.length - 1 && points.length > 1 ? px - 2 : px
          const labelY = Math.max(12, py - 8)
          return (
            <g key={`pt-${pt.date}`}>
              <circle cx={px} cy={py} r={3} className="ap-pd-trend-dot">
                <title>{`${pt.date} · ${formatPointValue(val, metric)}`}</title>
              </circle>
              {showLabel && (
                <text x={labelX} y={labelY} textAnchor={anchor} className="ap-pd-trend-value">
                  {formatPointValue(val, metric)}
                </text>
              )}
            </g>
          )
        })}
        {/* X 轴首、中、尾日期 */}
        {points.length === 1 ? (
          <text x={x(0)} y={svgHeight - 3} textAnchor="middle" className="ap-pd-trend-axis">{formatShortDate(points[0].date)}</text>
        ) : (
          <>
            <text x={plotLeft + 2} y={svgHeight - 3} textAnchor="start" className="ap-pd-trend-axis">{formatShortDate(points[0].date)}</text>
            {points.length >= 3 && (
              <text x={x(midIndex)} y={svgHeight - 3} textAnchor="middle" className="ap-pd-trend-axis">{formatShortDate(points[midIndex].date)}</text>
            )}
            <text x={plotRight - 2} y={svgHeight - 3} textAnchor="end" className="ap-pd-trend-axis">{formatShortDate(points[points.length - 1].date)}</text>
          </>
        )}
      </svg>
    </div>
  )
}

export default function MerchantPromoData({ orderNo, algoType, orderStatus, nav, embedded = false, view, selectedDate, period: controlledPeriod, onViewChange, onPeriodChange, preview }: {
  orderNo: string; algoType: number; orderStatus?: number; nav?: MobileNavApi<MerchantScreen>; embedded?: boolean
  view?: MerchantPromotionView; selectedDate?: string; period?: MerchantPromotionPeriod
  onViewChange?: (view: MerchantPromotionView, date?: string) => void
  onPeriodChange?: (period: MerchantPromotionPeriod) => void
  /** 交付预览：注入固定推广报表，不触网 */
  preview?: MerchantPreviewSpec
}) {
  const { t } = useTranslation()
  const previewReport = useMemo(() => preview ? previewPromoReport(preview.state) : null, [preview])
  const { data: report, loading: liveLoading, error: liveError, reload } = useAdPromotionReport(orderNo, { enabled: !preview, previewReport })
  const loading = preview?.state === 'loading' || liveLoading
  const error = preview?.state === 'error' || liveError
  const records = promotionRecordsForDisplay(report, key => t(key))
  const daily = useMemo(() => dailyPoints(records), [records])
  const [localView, setLocalView] = useState<MerchantPromotionView>('chart')
  const [localDate, setLocalDate] = useState<string | undefined>()
  const [localPeriod, setLocalPeriod] = useState<MerchantPromotionPeriod>({ range: 'all' })
  const [trendMetric, setTrendMetric] = useState<TrendMetricKey>('exposure')
  const [showValues, setShowValues] = useState(true)
  const [rangeSheetOpen, setRangeSheetOpen] = useState(false)

  const mode = view ?? localView
  const period = controlledPeriod ?? localPeriod
  const effectiveAlgoType = report?.algoType ?? algoType
  const isTraffic = effectiveAlgoType === AlgorithmType.TRAFFIC_AD
  const isStar = effectiveAlgoType === AlgorithmType.INVINCIBLE_STAR
  const activeTrendMetric: TrendMetricKey = !isTraffic && trendMetric === 'cost' ? 'exposure' : trendMetric

  const bounds = useMemo(() => {
    if (period.range === 'all') return { from: undefined, to: undefined }
    if (period.range === 'custom') return { from: period.from || undefined, to: period.to || undefined }
    return {
      from: dayjs().subtract(period.range - 1, 'day').format('YYYY-MM-DD'),
      to: dayjs().format('YYYY-MM-DD'),
    }
  }, [period])

  const visibleDaily = useMemo(
    () => daily.filter(day => (!bounds.from || day.date >= bounds.from) && (!bounds.to || day.date <= bounds.to)),
    [daily, bounds.from, bounds.to],
  )
  const visibleRecords = useMemo(
    () => records.filter(record => (!bounds.from || record.date >= bounds.from) && (!bounds.to || record.date <= bounds.to)),
    [records, bounds.from, bounds.to],
  )
  const visibleDailyDesc = useMemo(() => [...visibleDaily].reverse(), [visibleDaily])
  const point = visibleDaily.find(item => item.date === (selectedDate ?? localDate)) ?? visibleDaily[visibleDaily.length - 1]

  // 随周期筛选同步计算的成效汇总（“全部”时与整单口径一致）
  const effectiveness = useMemo(() => {
    const visible = report != null && report.source !== 'EMPTY' && visibleDaily.length > 0
    const totalImpressions = visible ? visibleDaily.reduce((acc, d) => acc + d.impressions, 0) : null
    const totalClicks = visible ? visibleDaily.reduce((acc, d) => acc + d.clicks, 0) : null
    const ctr = totalImpressions != null && totalImpressions > 0 && totalClicks != null
      ? Number(((totalClicks / totalImpressions) * 100).toFixed(1))
      : null
    const promoDays = visible ? visibleDaily.length : 0
    const promoSlots = visible
      ? new Set(visibleRecords.filter(r => r.slot && r.slot.trim()).map(r => `${r.date}:${r.slot}`)).size
      : 0
    const hasAnyCost = visible && visibleDaily.some(d => d.costKnown)
    const totalCostCents = hasAnyCost ? visibleDaily.reduce((acc, d) => acc + (d.costKnown ? d.costCents : 0), 0) : null
    const purchased = report?.summary.purchasedImpressions ?? null
    const consumedAll = report?.summary.consumedImpressions ?? report?.summary.totalImpressions ?? 0
    const remaining = report?.summary.remainingImpressions ?? (purchased != null ? Math.max(0, purchased - consumedAll) : null)
    const progressPct = purchased != null && purchased > 0 ? Math.min(100, Number(((consumedAll / purchased) * 100).toFixed(1))) : null
    const dailyAvg = totalImpressions != null && promoDays > 0 ? Math.round(totalImpressions / promoDays) : null
    const slotAvg = totalImpressions != null && promoSlots > 0 ? Math.round(totalImpressions / promoSlots) : null
    return {
      visible,
      totalImpressions,
      totalClicks,
      ctr,
      promoDays,
      promoSlots,
      totalCostCents,
      purchased,
      remaining,
      progressPct,
      dailyAvg,
      slotAvg,
    }
  }, [report, visibleDaily, visibleRecords])

  const changeView = (next: MerchantPromotionView, date = point?.date) => {
    setLocalView(next); setLocalDate(date); onViewChange?.(next, date)
  }
  const changePeriod = (next: MerchantPromotionPeriod) => {
    setLocalPeriod(next); setLocalDate(undefined); onPeriodChange?.(next)
  }
  const openCustomRange = () => {
    if (daily.length === 0) return
    setRangeSheetOpen(true)
  }
  const confirmCustomRange = (from: string, to: string) => {
    changePeriod({ range: 'custom', from, to })
    setRangeSheetOpen(false)
  }
  const openPaths = (recordKeys: string[], date?: string) => {
    if (!nav) return
    // 压入路径页前把当前选择写回原详情栈项，返回时不用重新选择日期、视图或周期。
    nav.updateCurrent?.({ key: 'orderDetail', orderNo, section: 'promotion', promotionView: mode, promotionDate: point?.date, promotionPeriod: period })
    nav.push({ key: 'promotionPaths', orderNo, recordKeys, date, dateFrom: date ? undefined : bounds.from, dateTo: date ? undefined : bounds.to })
  }

  const bodyClass = embedded ? 'ap-pd-content' : 'ap-body'
  if (loading || (!report && !error)) return <div className={bodyClass}><div className="ap-empty-tip"><Spin /></div></div>
  if (error || !report) return <div className={bodyClass}><div className="ap-empty">
    <div className="ap-empty-title">{t('orderDetail.promoLoadFailed')}</div>
    <button type="button" className="ap-retry" onClick={reload}>{t('common.retry')}</button>
  </div></div>

  const rangeMinDate = daily[0]?.date ?? ''
  const rangeMaxDate = daily[daily.length - 1]?.date ?? ''
  const fallbackFrom = daily[Math.max(0, daily.length - 7)]?.date ?? ''
  const customInitialFrom = period.range === 'custom' && period.from && period.from >= rangeMinDate && period.from <= rangeMaxDate ? period.from : fallbackFrom
  const customInitialTo = period.range === 'custom' && period.to && period.to >= customInitialFrom && period.to <= rangeMaxDate ? period.to : rangeMaxDate

  const isPendingPromo = orderStatus === 1 && daily.length === 0
  const headerFrom = visibleDaily[0]?.date ?? bounds.from
  const headerTo = visibleDaily[visibleDaily.length - 1]?.date ?? bounds.to
  const heroSubtitle = isTraffic
    ? effectiveness.purchased != null
      ? period.range === 'all'
        ? t('appAdReport.purchasedRemaining', { purchased: effectiveness.purchased.toLocaleString('en-US'), remaining: (effectiveness.remaining ?? 0).toLocaleString('en-US') })
        : t('appAdReport.totalPurchasedRemaining', { purchased: effectiveness.purchased.toLocaleString('en-US'), remaining: (effectiveness.remaining ?? 0).toLocaleString('en-US') })
      : effectiveness.dailyAvg != null
        ? t('appAdReport.dailyAvgExposure', { count: effectiveness.dailyAvg.toLocaleString('en-US') })
        : isPendingPromo
          ? t('appAdReport.pendingHeroSub')
          : t('appAdReport.noExposureRecord')
    : isStar && effectiveness.slotAvg != null
      ? t('appAdReport.slotAvgExposure', { count: effectiveness.slotAvg.toLocaleString('en-US') })
      : effectiveness.dailyAvg != null
        ? t('appAdReport.dailyAvgExposure', { count: effectiveness.dailyAvg.toLocaleString('en-US') })
        : isPendingPromo
          ? t('appAdReport.pendingHeroSub')
          : t('appAdReport.noExposureRecord')

  const trendTabs: { key: TrendMetricKey; label: string }[] = isTraffic
    ? [
      { key: 'exposure', label: t('orderDetail.colImpressions') },
      { key: 'click', label: t('orderDetail.colClicks') },
      { key: 'ctr', label: t('appAdReport.ctr') },
      { key: 'cost', label: t('appAdReport.costMopShort') },
    ]
    : [
      { key: 'exposure', label: t('orderDetail.colImpressions') },
      { key: 'click', label: t('orderDetail.colClicks') },
      { key: 'ctr', label: t('appAdReport.ctr') },
    ]

  return <><div className={bodyClass}>
    {!embedded && <div className="ap-pd-head"><div className="ap-pd-name">{report.adName?.trim() || t('orderDetail.adNameNotRecorded')}</div>
      <div className="ap-pd-order">{t('orderDetail.pathExportOrderNo')} {report.orderNo}</div><div className="ap-ord-meta">{adTypeName(report.algoType)}</div></div>}

    {/* 卡片 1：推廣成效（时间筛选 + 總曝光量主卡 + 3 列次级指标 + 区间曝光路径入口） */}
    <div className="ap-card ap-pd-eff-card" key={`${orderNo}-${report.dataVersion}-${period.range}-${bounds.from ?? ''}-${bounds.to ?? ''}`}>
      <div className="ap-pd-eff-head">
        <b className="ap-pd-section-title">{t('appAdReport.effectTitle')}</b>
        <span className="ap-pd-eff-range">
          <CalendarOutlined className="ap-pd-eff-range-icon" />
          <span>{formatRangeHeader(headerFrom, headerTo)}</span>
        </span>
      </div>

      <div className="ap-pd-period-bar" role="group" aria-label={t('appAdReport.rangeAria')}>
        {PERIOD_OPTIONS.map(option => (
          <button
            key={option.value}
            type="button"
            aria-pressed={period.range === option.value}
            className={`ap-pd-period-btn${period.range === option.value ? ' is-active' : ''}`}
            disabled={option.value === 'custom' && daily.length === 0}
            onClick={() => option.value === 'custom' ? openCustomRange() : changePeriod({ range: option.value })}
          >
            {t(option.labelKey)}
          </button>
        ))}
      </div>

      <div className="ap-pd-hero" role="group" aria-label={t('orderDetail.statTotalImpressions')}>
        <div className="ap-pd-hero-top">
          <div className="ap-pd-hero-main">
            <div className="ap-pd-hero-label">{t('orderDetail.statTotalImpressions')}</div>
            <div className="ap-pd-hero-value">
              {effectiveness.totalImpressions == null ? '--' : <AnimatedNumber value={effectiveness.totalImpressions} decimals={0} />}
            </div>
          </div>
          <ExposureSparkBars empty={!effectiveness.visible} />
        </div>
        <div className="ap-pd-hero-sub">{heroSubtitle}</div>
        {isTraffic && period.range === 'all' && effectiveness.progressPct != null && (
          <div className="ap-pd-hero-progress">
            <div className="ap-pd-hero-progress-track">
              <i style={{ width: `${effectiveness.progressPct}%` }} />
            </div>
            <span>{t('appAdReport.achievedPercent', { percent: effectiveness.progressPct.toFixed(1) })}</span>
          </div>
        )}
      </div>

      <div className="ap-pd-sub-metrics">
        <div className="ap-pd-sub-metric" role="group" aria-label={t('orderDetail.statTotalClicks')}>
          <div className="ap-pd-sub-label">{t('orderDetail.statTotalClicks')}</div>
          <div className="ap-pd-sub-value">
            {effectiveness.totalClicks == null ? '--' : <AnimatedNumber value={effectiveness.totalClicks} decimals={0} />}
          </div>
        </div>

        <div className="ap-pd-sub-metric" role="group" aria-label={t('appAdReport.overallCtr')}>
          <div className="ap-pd-sub-label">{t('appAdReport.overallCtr')}</div>
          <div className="ap-pd-sub-value">
            {effectiveness.ctr == null ? '--' : <><AnimatedNumber value={effectiveness.ctr} decimals={1} /><small>%</small></>}
          </div>
        </div>

        {isTraffic ? (
          <div className="ap-pd-sub-metric" role="group" aria-label={t('appAdReport.cumulativeCost')}>
            <div className="ap-pd-sub-label">{t('appAdReport.cumulativeCost')}</div>
            <div className="ap-pd-sub-value">
              {effectiveness.totalCostCents == null
                ? '--'
                : (effectiveness.totalCostCents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </div>
          </div>
        ) : (
          <div className="ap-pd-sub-metric" role="group" aria-label={isStar ? t('orderDetail.statPromoSlots') : t('orderDetail.statPromoDays')}>
            <div className="ap-pd-sub-label">{isStar ? t('orderDetail.statPromoSlots') : t('orderDetail.statPromoDays')}</div>
            <div className="ap-pd-sub-value">
              {!effectiveness.visible
                ? '--'
                : isStar
                  ? <><AnimatedNumber value={effectiveness.promoSlots} decimals={0} /><small>{t('appAdReport.slotUnit')}</small></>
                  : <><AnimatedNumber value={effectiveness.promoDays} decimals={0} /><small>{t('appAdReport.dayUnit')}</small></>}
            </div>
          </div>
        )}
      </div>

      {nav && visibleRecords.length > 0 && (
        <button
          type="button"
          className="ap-pd-eff-path-bar"
          aria-label={period.range === 'all' ? t('appAdReport.path') : t('appAdReport.pathRange')}
          onClick={() => openPaths(visibleRecords.map(record => record.recordKey))}
        >
          <span>{period.range === 'all' ? t('appAdReport.path') : t('appAdReport.pathRange')}</span>
          <RightOutlined />
        </button>
      )}
    </div>

    {/* 卡片 2：每日推廣表現（趨勢 / 明細） */}
    <div className="ap-card ap-pd-performance">
      <div className="ap-pd-daily-head">
        <b className="ap-pd-section-title">{t('appAdReport.dailyTitle')}</b>
        <div className="ap-pd-mode-switch" role="tablist" aria-label={t('appAdReport.viewAria')}>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'chart'}
            className={`ap-pd-mode-btn${mode === 'chart' ? ' is-active' : ''}`}
            onClick={() => changeView('chart')}
          >
            {t('appAdReport.trendView')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'list'}
            className={`ap-pd-mode-btn${mode === 'list' ? ' is-active' : ''}`}
            onClick={() => changeView('list')}
          >
            {t('appAdReport.detailView')}
          </button>
        </div>
      </div>

      {visibleDaily.length === 0 ? (
        isPendingPromo ? (
          <div className="ap-pd-pending-tip">
            <div className="ap-pd-pending-title">{t('appAdReport.pendingDailyTitle')}</div>
            <div className="ap-pd-pending-desc">{t('appAdReport.pendingDailyDesc')}</div>
          </div>
        ) : (
          <div className="ap-empty-tip">{t('orderDetail.noPromoData')}</div>
        )
      ) : mode === 'chart' ? (
        <>
          <div className="ap-pd-trend-bar">
            <div className="ap-pd-metric-tabs" role="tablist">
              {trendTabs.map(tab => (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={activeTrendMetric === tab.key}
                  className={`ap-pd-metric-tab${activeTrendMetric === tab.key ? ' is-active' : ''}`}
                  onClick={() => setTrendMetric(tab.key)}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={showValues}
              aria-label={t('appAdReport.valueToggleAria')}
              className={`ap-pd-trend-toggle${showValues ? ' is-active' : ''}`}
              onClick={() => setShowValues(value => !value)}
            >
              <i />
              <span>{t('appAdReport.valueToggle')}</span>
            </button>
          </div>

          <DailyPromotionChart
            points={visibleDaily}
            metric={activeTrendMetric}
            showValues={showValues}
          />
        </>
      ) : (
        <div className={`ap-pd-table${isTraffic ? ' is-traffic' : ''}`} role="table">
          <div className="ap-pd-table-head" role="row">
            <span role="columnheader">{t('orderDetail.colDate')}</span>
            <span role="columnheader" className="is-num">{t('orderDetail.colImpressions')}</span>
            <span role="columnheader" className="is-num">{t('orderDetail.colClicks')}</span>
            <span role="columnheader" className="is-num">{t('appAdReport.ctr')}</span>
            {isTraffic && <span role="columnheader" className="is-num">{t('appAdReport.costMopShort')}</span>}
            <span className="ap-pd-table-arrow-col" aria-hidden="true" />
          </div>
          <div className="ap-pd-table-body">
            {visibleDailyDesc.map(day => {
              const dayRecordKeys = visibleRecords.filter(record => record.date === day.date).map(record => record.recordKey)
              const clickable = Boolean(nav && dayRecordKeys.length > 0)
              return (
                <button
                  key={day.date}
                  type="button"
                  role="row"
                  className="ap-pd-table-row"
                  disabled={!clickable}
                  onClick={() => openPaths(dayRecordKeys, day.date)}
                >
                  <span role="cell" className="ap-pd-table-date">{formatShortDate(day.date)}</span>
                  <span role="cell" className="is-num">{day.impressions.toLocaleString('en-US')}</span>
                  <span role="cell" className="is-num">{day.clicks.toLocaleString('en-US')}</span>
                  <span role="cell" className="is-num">{day.ctr != null ? `${day.ctr.toFixed(1)}%` : '--'}</span>
                  {isTraffic && (
                    <span role="cell" className="is-num">
                      {day.costKnown ? (day.costCents / 100).toFixed(2) : '--'}
                    </span>
                  )}
                  <span className="ap-pd-table-arrow" aria-hidden="true">
                    <RightOutlined />
                  </span>
                </button>
              )
            })}
          </div>
        </div>
      )}
    </div>
  </div>
  {rangeSheetOpen && rangeMinDate && rangeMaxDate && <MerchantDateRangeSheet minDate={rangeMinDate} maxDate={rangeMaxDate}
    initialFrom={customInitialFrom} initialTo={customInitialTo} title={t('appAdReport.dateAria')}
    onClose={() => setRangeSheetOpen(false)} onConfirm={confirmCustomRange} />}
  </>
}

function PromotionPathsContent({ paths }: { paths: AdPromotionPathData }) {
  const { t } = useTranslation()
  return <>
    <div className="ap-pd-path-summary"><span>{t('appAdReport.exposure')} <b>{paths.totalImpressions.toLocaleString('en-US')}</b></span><span>{t('appAdReport.click')} <b>{paths.totalClicks.toLocaleString('en-US')}</b></span>
      <span>{t('appAdReport.ctr')} <b>{paths.totalImpressions > 0 ? `${(paths.totalClicks / paths.totalImpressions * 100).toFixed(2)}%` : '--'}</b></span></div>
    {paths.rows.length === 0 ? <div className="ap-empty-tip">{t('appAdReport.emptyPaths')}</div> : [...paths.rows].sort((a, b) => b.impressions - a.impressions || a.strategyCode.localeCompare(b.strategyCode)).map(path => {
      const ratio = paths.totalImpressions > 0 ? path.impressions / paths.totalImpressions * 100 : 0
      return <div key={path.waterfallId} className="ap-pd-path-row">
        <div className="ap-ord-head"><b className="ap-pd-path-name">{path.strategyName}</b><span className="ap-pd-path-share">{paths.totalImpressions > 0 ? `${ratio.toFixed(2)}%` : '--'}</span></div>
        <div className="ap-pd-path-values"><span>{t('appAdReport.exposure')} <b>{path.impressions.toLocaleString('en-US')}</b></span><span>{t('appAdReport.click')} <b>{path.clicks.toLocaleString('en-US')}</b></span>
          <span>{t('appAdReport.ctr')} <b>{path.impressions > 0 ? `${(path.clicks / path.impressions * 100).toFixed(2)}%` : '--'}</b></span></div>
        <div className="ap-pd-path-bar"><i style={{ width: `${Math.min(100, Math.max(0, ratio))}%` }} /></div>
      </div>
    })}
    {(paths.unattributedImpressions > 0 || paths.unattributedClicks > 0) && <div className="ap-pd-path-unattributed">{t('appAdReport.unattributed', { exposure: paths.unattributedImpressions.toLocaleString('en-US'), click: paths.unattributedClicks.toLocaleString('en-US') })}</div>}
  </>
}

/** 独立屏内路径页：纵向查看全部路径，不把长列表塞进底部弹层。 */
export function MerchantPromotionPaths({ orderNo, recordKeys, date, dateFrom, dateTo, preview }: { orderNo: string; recordKeys?: string[]; date?: string; dateFrom?: string; dateTo?: string; preview?: MerchantPreviewSpec }) {
  const { t } = useTranslation()
  const previewReport = useMemo(() => preview ? previewPromoReport(preview.state) : null, [preview])
  const { data: report, loading: liveLoading, error: liveError, reload } = useAdPromotionReport(orderNo, { enabled: !preview, previewReport })
  const loading = preview?.state === 'loading' || liveLoading
  const error = preview?.state === 'error' || liveError
  if (loading || (!report && !error)) return <div className="ap-body"><div className="ap-empty-tip"><Spin /></div></div>
  if (error || !report) return <div className="ap-body"><div className="ap-empty-title">{t('orderDetail.promoLoadFailed')}</div><button type="button" className="ap-retry" onClick={reload}>{t('common.retry')}</button></div>
  const wanted = new Set(recordKeys)
  const records = preview?.state === 'empty' ? [] : report.records.filter(record => {
    if (wanted.size > 0) return wanted.has(record.recordKey)
    if (date) return record.date === date
    return (!dateFrom || record.date >= dateFrom) && (!dateTo || record.date <= dateTo)
  })
  const paths = aggregatePromotionPaths(records)
  const rangeLabel = dateFrom || dateTo ? t('appAdReport.dateRange', { from: dateFrom ?? t('appAdReport.rangeFromPlaceholder'), to: dateTo ?? t('appAdReport.rangeToPlaceholder') }) : t('appAdReport.wholeOrder')
  const scopeDate = date ?? rangeLabel
  return <div className="ap-body ap-pd-path-page">
    <div className="ap-pd-head"><div className="ap-pd-name">{report.adName?.trim() || t('orderDetail.adNameNotRecorded')}</div>
      <div className="ap-pd-order">{t('appAdOrders.orderNo')} {orderNo}</div><div className="ap-ord-meta">{t('appAdReport.scope', { date: scopeDate, count: records.length })}</div></div>
    <div className="ap-card"><PromotionPathsContent paths={paths} /></div>
  </div>
}
