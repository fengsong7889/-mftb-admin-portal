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
import { useEffect, useMemo, useState } from 'react'
import dayjs from 'dayjs'
import { Spin } from 'antd'
import { AimOutlined, BarChartOutlined, ClockCircleOutlined, EyeOutlined, FireOutlined, HourglassOutlined } from '@ant-design/icons'
import AnimatedNumber from '@/components/AnimatedNumber'
import type { AdPromotionRecord, AdPromotionPathData } from '@/api/adPromotion'
import AppSegmentedControl from './AppSegmentedControl'
import MerchantDateRangeSheet from './MerchantDateRangeSheet'
import type { MerchantPromotionView, MerchantScreen, MobileNavApi, MerchantPromotionPeriod, MerchantPromotionRange } from './nav'
import { useTranslation } from 'react-i18next'
import { AlgorithmType } from '@mftb/contracts/recommendConstants'
import { useAdPromotionReport } from '@/utils/useAdPromotionReport'
import { aggregatePromotionPaths, promotionMetrics, promotionRecordsForDisplay } from '@/utils/adPromotionReport'
import { adTypeName } from './adCatalog'

interface DailyPromotionPoint {
  date: string
  impressions: number
  clicks: number
  costCents: number
  costKnown: boolean
}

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
    const point = grouped.get(record.date) ?? { date: record.date, impressions: 0, clicks: 0, costCents: 0, costKnown: true }
    point.impressions += record.impressions
    point.clicks += record.clicks
    if (record.consumedAmount == null) point.costKnown = false
    else point.costCents += Math.round(record.consumedAmount * 100)
    grouped.set(record.date, point)
  }
  return [...grouped.values()].sort((a, b) => a.date.localeCompare(b.date))
}

/** 上下双层小图：次数与金额分开量纲，共享日期和选中态；不补造缺失日期。 */
function DailyPromotionChart({ points, selectedDate, showConsumed, onSelectDate }: {
  points: DailyPromotionPoint[]; selectedDate: string; showConsumed: boolean; onSelectDate: (date: string) => void
}) {
  const { t } = useTranslation()
  const [showValues, setShowValues] = useState(true)
  const maxCount = Math.max(4, Math.ceil(Math.max(0, ...points.map(point => Math.max(point.impressions, point.clicks))) / 4) * 4)
  const maxCost = Math.max(1, Math.ceil(Math.max(0, ...points.filter(point => point.costKnown).map(point => point.costCents / 100))))
  const firstTime = Date.parse(`${points[0]?.date}T00:00:00Z`)
  const lastTime = Date.parse(`${points[points.length - 1]?.date}T00:00:00Z`)
  const x = (index: number) => {
    if (points.length <= 1) return 160
    const time = Date.parse(`${points[index].date}T00:00:00Z`)
    const ratio = lastTime > firstTime && Number.isFinite(time) ? (time - firstTime) / (lastTime - firstTime) : index / (points.length - 1)
    return 44 + ratio * 232
  }
  const countTop = 28
  const countBottom = 132
  const costTop = 190
  const costBottom = 246
  const countY = (value: number) => countBottom - value / maxCount * (countBottom - countTop)
  const costY = (value: number) => costBottom - value / maxCost * (costBottom - costTop)
  const countSeries: { key: 'exposure' | 'click'; label: string; value: (point: DailyPromotionPoint) => number; y: (value: number) => number }[] = [
    { key: 'exposure', label: t('appAdReport.exposure'), value: point => point.impressions, y: countY },
    { key: 'click', label: t('appAdReport.click'), value: point => point.clicks, y: countY },
  ]
  const costSeries: { key: 'cost'; label: string; value: (point: DailyPromotionPoint) => number | null; y: (value: number) => number }[] = showConsumed
    ? [{ key: 'cost', label: t('appAdReport.costMop'), value: point => point.costKnown ? point.costCents / 100 : null, y: costY }]
    : []
  const series = [...countSeries, ...costSeries]
  const pathFor = (line: typeof series[number]) => {
    let started = false
    return points.map((point, index) => {
      const value = line.value(point)
      if (value == null) { started = false; return '' }
      const command = started ? 'L' : 'M'
      started = true
      return `${command}${x(index).toFixed(2)},${line.y(value).toFixed(2)}`
    }).join(' ')
  }
  const tick = (value: number) => new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 }).format(value)
  const selectedIndex = points.findIndex(point => point.date === selectedDate)
  const hitWidth = Math.max(6, Math.min(24, 232 / Math.max(1, points.length - 1)))
  const xLabelY = showConsumed ? 282 : 164
  const renderPoint = (line: typeof series[number], point: DailyPromotionPoint, index: number) => {
    const value = line.value(point)
    if (value == null) return null
    const px = x(index)
    const py = line.y(value)
    const selected = point.date === selectedDate
    const pointClass = `ap-pd-chart-point${selected ? ' is-selected' : ''}`
    const shape = line.key === 'exposure'
      ? <circle cx={px} cy={py} r={selected ? 4 : 2.8} className={pointClass} />
      : line.key === 'click'
        ? <rect x={px - (selected ? 3.8 : 2.6)} y={py - (selected ? 3.8 : 2.6)} width={selected ? 7.6 : 5.2} height={selected ? 7.6 : 5.2} transform={`rotate(45 ${px} ${py})`} className={pointClass} />
        : <rect x={px - (selected ? 3.6 : 2.5)} y={py - (selected ? 3.6 : 2.5)} width={selected ? 7.2 : 5} height={selected ? 7.2 : 5} rx="1.2" className={pointClass} />
    const labelX = px + (line.key === 'exposure' ? -7 : line.key === 'cost' ? 7 : 0)
    const labelY = line.key === 'click' ? Math.min(countBottom + 15, py + 16) : Math.max(line.key === 'cost' ? costTop - 7 : 18, py - 8)
    const anchor = line.key === 'exposure' ? 'end' : line.key === 'cost' ? 'start' : 'middle'
    return <g key={point.date}>{shape}{showValues && <text x={labelX} y={labelY} textAnchor={anchor} className="ap-pd-chart-value">{tick(value)}</text>}</g>
  }
  return <div className="ap-pd-chart">
    <div className="ap-pd-chart-head">
      <div className="ap-pd-chart-legend">{series.map(line => <span key={line.key} className={`ap-pd-series-${line.key}`}><i className={`ap-pd-legend-shape ap-pd-legend-shape--${line.key}`} />{line.label}</span>)}</div>
      <button type="button" role="switch" aria-checked={showValues} aria-label={t('appAdReport.valueToggleAria')} className={`ap-pd-value-toggle${showValues ? ' is-active' : ''}`} onClick={() => setShowValues(value => !value)}>
        <i /><span>{t('appAdReport.valueToggle')}</span>
      </button>
    </div>
    <svg viewBox={`0 0 320 ${showConsumed ? 292 : 176}`} className="ap-pd-chart-svg" role="group" aria-label={t('appAdReport.chartAria')}>
      <text x="44" y="12" className="ap-pd-chart-axis">{t('appAdReport.countUnit')}</text>
      {[0, 1, 2, 3, 4].map(index => <g key={index}>
        <line x1="44" x2="276" y1={countY(maxCount * index / 4)} y2={countY(maxCount * index / 4)} className="ap-pd-chart-grid" />
        <text x="36" y={countY(maxCount * index / 4) + 3} textAnchor="end" className="ap-pd-chart-axis">{tick(maxCount * index / 4)}</text>
      </g>)}
      {showConsumed && <>
        <text x="44" y="176" className="ap-pd-chart-axis">{t('appAdReport.costMop')}</text>
        {[0, 1, 2].map(index => <g key={index}>
          <line x1="44" x2="276" y1={costY(maxCost * index / 2)} y2={costY(maxCost * index / 2)} className="ap-pd-chart-grid" />
          <text x="36" y={costY(maxCost * index / 2) + 3} textAnchor="end" className="ap-pd-chart-axis">{tick(maxCost * index / 2)}</text>
        </g>)}
      </>}
      {selectedIndex >= 0 && <line x1={x(selectedIndex)} x2={x(selectedIndex)} y1="18" y2={showConsumed ? costBottom : countBottom} className="ap-pd-chart-guide" />}
      {countSeries.map(line => <g key={line.key} className={`ap-pd-series-${line.key}`}>
        <path d={pathFor(line)} className="ap-pd-chart-line" />
        {points.map((point, index) => renderPoint(line, point, index))}
      </g>)}
      {costSeries.map(line => <g key={line.key} className="ap-pd-series-cost">
        <path d={pathFor(line)} className="ap-pd-chart-line" />
        {points.map((point, index) => renderPoint(line, point, index))}
      </g>)}
      {points.map((point, index) => <g key={point.date} role="button" tabIndex={0} className="ap-pd-chart-hit" aria-label={t('appAdReport.pointAria', { date: point.date })}
        onClick={() => onSelectDate(point.date)} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onSelectDate(point.date) } }}>
        <title>{t('appAdReport.pointTitle', { date: point.date, exposure: point.impressions, click: point.clicks })}{showConsumed ? t('appAdReport.pointCost', { amount: point.costKnown ? `MOP ${(point.costCents / 100).toFixed(2)}` : '--' }) : ''}</title>
        <rect x={x(index) - hitWidth / 2} y="18" width={hitWidth} height={(showConsumed ? costBottom : countBottom) - 18} className="ap-pd-chart-target" />
      </g>)}
      {points.map((point, index) => index === 0 || index === points.length - 1 || index === Math.floor((points.length - 1) / 2)
        ? <text key={point.date} x={x(index)} y={xLabelY} textAnchor="middle" className="ap-pd-chart-axis">{point.date.slice(5)}</text> : null)}
    </svg>
  </div>
}

export default function MerchantPromoData({ orderNo, algoType, nav, embedded = false, view, selectedDate, period: controlledPeriod, onViewChange, onPeriodChange }: {
  orderNo: string; algoType: number; nav?: MobileNavApi<MerchantScreen>; embedded?: boolean
  view?: MerchantPromotionView; selectedDate?: string; period?: MerchantPromotionPeriod
  onViewChange?: (view: MerchantPromotionView, date?: string) => void
  onPeriodChange?: (period: MerchantPromotionPeriod) => void
}) {
  const { t } = useTranslation()
  const { data: report, loading, error, reload } = useAdPromotionReport(orderNo)
  const metrics = promotionMetrics(report, report?.algoType ?? algoType)
  const records = promotionRecordsForDisplay(report, key => t(key))
  const daily = useMemo(() => dailyPoints(records), [records])
  const [localView, setLocalView] = useState<MerchantPromotionView>('chart')
  const [localDate, setLocalDate] = useState<string | undefined>()
  const [localPeriod, setLocalPeriod] = useState<MerchantPromotionPeriod>({ range: 'all' })
  const [rangeSheetOpen, setRangeSheetOpen] = useState(false)
  const mode = view ?? localView
  const period = controlledPeriod ?? localPeriod
  const bounds = useMemo(() => {
    if (period.range === 'all') return { from: undefined, to: undefined }
    if (period.range === 'custom') return { from: period.from || undefined, to: period.to || undefined }
    return {
      from: dayjs().subtract(period.range - 1, 'day').format('YYYY-MM-DD'),
      to: dayjs().format('YYYY-MM-DD'),
    }
  }, [period])
  const visibleDaily = daily.filter(day => (!bounds.from || day.date >= bounds.from) && (!bounds.to || day.date <= bounds.to))
  const visibleRecords = records.filter(record => (!bounds.from || record.date >= bounds.from) && (!bounds.to || record.date <= bounds.to))
  const point = visibleDaily.find(item => item.date === (selectedDate ?? localDate)) ?? visibleDaily[visibleDaily.length - 1]
  const isTraffic = (report?.algoType ?? algoType) === AlgorithmType.TRAFFIC_AD
  const metricIcons = isTraffic
    ? [EyeOutlined, FireOutlined, HourglassOutlined, BarChartOutlined]
    : [EyeOutlined, AimOutlined, ClockCircleOutlined, BarChartOutlined]
  const metricTones = ['info', 'brand', 'success', 'purple']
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
  return <><div className={bodyClass}>
    {!embedded && <div className="ap-pd-head"><div className="ap-pd-name">{report.adName?.trim() || t('orderDetail.adNameNotRecorded')}</div>
      <div className="ap-pd-order">{t('orderDetail.pathExportOrderNo')} {report.orderNo}</div><div className="ap-ord-meta">{adTypeName(report.algoType)}</div></div>}
    <div className="ap-pd-metrics" key={`${orderNo}-${report?.dataVersion ?? 0}`}>{metrics.map((metric, index) => {
      const Icon = metricIcons[index]
      return <div key={metric.key} className={`ap-pd-metric ap-pd-metric--${metricTones[index]}`} role="group" aria-label={t(metric.labelKey)}>
        <div className="ap-pd-metric-icon"><Icon /></div>
        <div className="ap-pd-metric-value">{metric.value == null ? '--' : <AnimatedNumber value={metric.value} suffix={metric.suffix} decimals={metric.suffix === '%' ? 1 : 0} />}</div>
        <div className="ap-pd-metric-label">{t(metric.labelKey)}</div>
      </div>
    })}</div>
    <div className="ap-card ap-pd-performance">
      <div className="ap-ord-head"><b className="ap-ord-name">{t('appAdReport.dailyTitle')}</b>
        <button type="button" className="ap-pd-path-button" disabled={!nav || visibleRecords.length === 0} onClick={() => openPaths(visibleRecords.map(record => record.recordKey))}>{t('appAdReport.path')}</button>
      </div>
      <AppSegmentedControl<MerchantPromotionView> ariaLabel={t('appAdReport.viewAria')} className="ap-pd-view-switch" size="small" value={mode}
        items={[{ value: 'chart', label: t('appAdReport.chartView') }, { value: 'list', label: t('appAdReport.listView') }]} onChange={next => changeView(next)} />
      <div className="ap-pd-range-filter" role="group" aria-label={t('appAdReport.rangeAria')}>
        {PERIOD_OPTIONS.map(option => <button key={option.value} type="button" aria-pressed={period.range === option.value}
          className={`ap-pd-range-option${period.range === option.value ? ' is-active' : ''}`}
          disabled={option.value === 'custom' && daily.length === 0}
          onClick={() => option.value === 'custom' ? openCustomRange() : changePeriod({ range: option.value })}>{t(option.labelKey)}</button>)}
      </div>
      {visibleDaily.length === 0 ? <div className="ap-empty-tip">{t('orderDetail.noPromoData')}</div> : mode === 'chart' ? <>
        <div className="ap-pd-chart-range"><b>{visibleDaily[0].date} ~ {visibleDaily[visibleDaily.length - 1].date}</b><span>{t('appAdReport.chartRangeCount', { count: visibleDaily.length })}</span></div>
        <DailyPromotionChart points={visibleDaily} selectedDate={point.date} showConsumed={isTraffic} onSelectDate={date => changeView(mode, date)} />
        <div className="ap-pd-chart-readout"><span className="ap-pd-readout-date">{point.date}</span><span>{t('appAdReport.exposure')} <b>{point.impressions.toLocaleString('en-US')}</b></span><span>{t('appAdReport.click')} <b>{point.clicks.toLocaleString('en-US')}</b></span>
          {isTraffic && <span>{t('appAdReport.cost')} <b>{point.costKnown ? `MOP ${(point.costCents / 100).toFixed(2)}` : '--'}</b></span>}</div>
      </> : <div className="ap-pd-day-details">{visibleDaily.map(day => {
        const dayRecordKeys = visibleRecords.filter(record => record.date === day.date).map(record => record.recordKey)
        return <div key={day.date} className="ap-pd-day-record">
          <div className="ap-ord-head"><span className="ap-pd-day-record-date">{day.date}</span>
            <button type="button" className="ap-pd-path-button" disabled={!nav || dayRecordKeys.length === 0} onClick={() => openPaths(dayRecordKeys, day.date)}>{t('appAdReport.pathDetail')}</button></div>
          <div className="ap-pd-record-metrics"><span>{t('orderDetail.colImpressions')} <b>{day.impressions.toLocaleString('en-US')}</b></span>
            <span>{t('orderDetail.colClicks')} <b>{day.clicks.toLocaleString('en-US')}</b></span><span>{t('orderDetail.colCtr')} <b>{day.impressions > 0 ? `${(day.clicks / day.impressions * 100).toFixed(1)}%` : '--'}</b></span>
            {isTraffic && <span>{t('orderDetail.promoConsumedAmount')} <b>{day.costKnown ? `MOP ${(day.costCents / 100).toFixed(2)}` : '--'}</b></span>}</div>
        </div>
      })}</div>}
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
export function MerchantPromotionPaths({ orderNo, recordKeys, date, dateFrom, dateTo }: { orderNo: string; recordKeys?: string[]; date?: string; dateFrom?: string; dateTo?: string }) {
  const { t } = useTranslation()
  const { data: report, loading, error, reload } = useAdPromotionReport(orderNo)
  if (loading || (!report && !error)) return <div className="ap-body"><div className="ap-empty-tip"><Spin /></div></div>
  if (error || !report) return <div className="ap-body"><div className="ap-empty-title">{t('orderDetail.promoLoadFailed')}</div><button type="button" className="ap-retry" onClick={reload}>{t('common.retry')}</button></div>
  const wanted = new Set(recordKeys)
  const records = report.records.filter(record => {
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
