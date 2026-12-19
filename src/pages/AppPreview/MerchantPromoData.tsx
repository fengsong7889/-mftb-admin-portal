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
import { Spin } from 'antd'
import type { AdPromotionRecord, AdPromotionPathData } from '@/api/adPromotion'
import AppSegmentedControl from './AppSegmentedControl'
import type { MerchantPromotionView, MerchantScreen, MobileNavApi } from './nav'
import { useTranslation } from 'react-i18next'
import { AlgorithmType } from '@mftb/contracts/recommendConstants'
import { useAdPromotionReport } from '@/utils/useAdPromotionReport'
import { aggregatePromotionPaths, promotionMetrics, promotionRecordsForDisplay } from '@/utils/adPromotionReport'
import { adTypeName } from './adCatalog'
import { mealSlotLabel } from './constants'

interface DailyPromotionPoint {
  date: string
  impressions: number
  clicks: number
  costCents: number
  costKnown: boolean
}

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

/** 已有日数据打点连线，选中日期强调；不补造缺失日期或小时曲线。 */
function DailyPromotionChart({ points, selectedDate, showConsumed, onSelectDate }: {
  points: DailyPromotionPoint[]; selectedDate: string; showConsumed: boolean; onSelectDate: (date: string) => void
}) {
  const { t } = useTranslation()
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
  const y = (value: number, maximum: number) => 166 - value / maximum * 148
  const series: { key: string; label: string; maximum: number; value: (point: DailyPromotionPoint) => number | null }[] = [
    { key: 'exposure', label: t('appAdReport.exposure'), value: point => point.impressions, maximum: maxCount },
    { key: 'click', label: t('appAdReport.click'), value: point => point.clicks, maximum: maxCount },
    ...(showConsumed ? [{ key: 'cost', label: t('appAdReport.costMop'), value: (point: DailyPromotionPoint) => point.costKnown ? point.costCents / 100 : null, maximum: maxCost }] : []),
  ]
  const pathFor = (line: typeof series[number]) => {
    let started = false
    return points.map((point, index) => {
      const value = line.value(point)
      if (value == null) { started = false; return '' }
      const command = started ? 'L' : 'M'
      started = true
      return `${command}${x(index).toFixed(2)},${y(value, line.maximum).toFixed(2)}`
    }).join(' ')
  }
  const tick = (value: number) => new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 }).format(value)
  const selectedIndex = points.findIndex(point => point.date === selectedDate)
  return <div className="ap-pd-chart">
    <div className="ap-pd-chart-legend">{series.map(line => <span key={line.key} className={`ap-pd-series-${line.key}`}><i />{line.label}</span>)}</div>
    <svg viewBox="0 0 320 196" className="ap-pd-chart-svg" role="group" aria-label={t('appAdReport.chartAria')}>
      <text x="44" y="10" className="ap-pd-chart-axis">{t('appAdReport.countUnit')}</text>
      {showConsumed && <text x="276" y="10" textAnchor="end" className="ap-pd-chart-axis">MOP</text>}
      {[0, 1, 2, 3, 4].map(index => <g key={index}>
        <line x1="44" x2="276" y1={y(maxCount * index / 4, maxCount)} y2={y(maxCount * index / 4, maxCount)} className="ap-pd-chart-grid" />
        <text x="36" y={y(maxCount * index / 4, maxCount) + 3} textAnchor="end" className="ap-pd-chart-axis">{tick(maxCount * index / 4)}</text>
        {showConsumed && <text x="284" y={y(maxCount * index / 4, maxCount) + 3} className="ap-pd-chart-axis">{tick(maxCost * index / 4)}</text>}
      </g>)}
      {selectedIndex >= 0 && <line x1={x(selectedIndex)} x2={x(selectedIndex)} y1="18" y2="166" className="ap-pd-chart-guide" />}
      {series.map(line => <g key={line.key} className={`ap-pd-series-${line.key}`}>
        <path d={pathFor(line)} className="ap-pd-chart-line" />
        {points.map((point, index) => {
          const value = line.value(point)
          if (value == null) return null
          const selected = point.date === selectedDate
          return <g key={point.date}>
            <circle cx={x(index)} cy={y(value, line.maximum)} r={selected ? 4 : 2.5} className={`ap-pd-chart-point${selected ? ' is-selected' : ''}`} />
            {selected && <text x={x(index) + (line.key === 'exposure' ? -7 : line.key === 'cost' ? 7 : 0)}
              y={line.key === 'click' ? Math.min(181, y(value, line.maximum) + 16) : Math.max(16, y(value, line.maximum) - 8)}
              textAnchor={line.key === 'exposure' ? 'end' : line.key === 'cost' ? 'start' : 'middle'} className="ap-pd-chart-value">{tick(value)}</text>}
          </g>
        })}
      </g>)}
      {points.map((point, index) => <g key={point.date} role="button" tabIndex={0} className="ap-pd-chart-hit" aria-label={t('appAdReport.pointAria', { date: point.date })}
        onClick={() => onSelectDate(point.date)} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onSelectDate(point.date) } }}>
        <title>{t('appAdReport.pointTitle', { date: point.date, exposure: point.impressions, click: point.clicks })}{showConsumed ? t('appAdReport.pointCost', { amount: point.costKnown ? `MOP ${(point.costCents / 100).toFixed(2)}` : '--' }) : ''}</title>
        <rect x={x(index) - 12} y="18" width="24" height="148" className="ap-pd-chart-target" />
      </g>)}
      {points.map((point, index) => index === 0 || index === points.length - 1 || index === Math.floor((points.length - 1) / 2)
        ? <text key={point.date} x={x(index)} y="192" textAnchor="middle" className="ap-pd-chart-axis">{point.date.slice(5)}</text> : null)}
    </svg>
  </div>
}

export default function MerchantPromoData({ orderNo, algoType, nav, embedded = false, view, selectedDate, onViewChange }: {
  orderNo: string; algoType: number; nav?: MobileNavApi<MerchantScreen>; embedded?: boolean
  view?: MerchantPromotionView; selectedDate?: string
  onViewChange?: (view: MerchantPromotionView, date?: string) => void
}) {
  const { t } = useTranslation()
  const { data: report, loading, error, reload } = useAdPromotionReport(orderNo)
  const metrics = promotionMetrics(report, report?.algoType ?? algoType)
  const records = promotionRecordsForDisplay(report, key => t(key))
  const daily = useMemo(() => dailyPoints(records), [records])
  const [localView, setLocalView] = useState<MerchantPromotionView>('chart')
  const [localDate, setLocalDate] = useState<string | undefined>()
  const mode = view ?? localView
  const point = daily.find(item => item.date === (selectedDate ?? localDate)) ?? daily[0]
  const dayRecords = records.filter(record => record.date === point?.date)
  const isTraffic = (report?.algoType ?? algoType) === AlgorithmType.TRAFFIC_AD
  const changeView = (next: MerchantPromotionView, date = point?.date) => {
    setLocalView(next); setLocalDate(date); onViewChange?.(next, date)
  }
  const openPaths = (recordKeys: string[]) => {
    if (!nav) return
    // 压入路径页前把当前选择写回原详情栈项，返回时不用重新选择日期或视图。
    nav.updateCurrent?.({ key: 'orderDetail', orderNo, section: 'promotion', promotionView: mode, promotionDate: point?.date })
    nav.push({ key: 'promotionPaths', orderNo, recordKeys, date: point?.date })
  }
  const bodyClass = embedded ? 'ap-pd-content' : 'ap-body'
  if (loading || (!report && !error)) return <div className={bodyClass}><div className="ap-empty-tip"><Spin /></div></div>
  if (error || !report) return <div className={bodyClass}><div className="ap-empty">
    <div className="ap-empty-title">{t('orderDetail.promoLoadFailed')}</div>
    <button type="button" className="ap-retry" onClick={reload}>{t('common.retry')}</button>
  </div></div>
  return <div className={bodyClass}>
    {!embedded && <div className="ap-pd-head"><div className="ap-pd-name">{report.adName?.trim() || t('orderDetail.adNameNotRecorded')}</div>
      <div className="ap-pd-order">{t('orderDetail.pathExportOrderNo')} {report.orderNo}</div><div className="ap-ord-meta">{adTypeName(report.algoType)}</div></div>}
    <div className="ap-pd-metrics">{metrics.map(metric => <div key={metric.key} className="ap-pd-metric" role="group" aria-label={t(metric.labelKey)}>
      <div className="ap-pd-metric-value">{metric.value == null ? '--' : `${metric.value.toLocaleString('en-US', { minimumFractionDigits: metric.suffix === '%' ? 1 : 0, maximumFractionDigits: metric.suffix === '%' ? 1 : 0 })}${metric.suffix ?? ''}`}</div>
      <div className="ap-pd-metric-label">{t(metric.labelKey)}</div>
    </div>)}</div>
    <div className="ap-card ap-pd-performance">
      <div className="ap-ord-head"><b className="ap-ord-name">{t('appAdReport.dailyTitle')}</b>
        <button type="button" className="ap-pd-path-button" disabled={!nav || dayRecords.length === 0} onClick={() => openPaths(dayRecords.map(record => record.recordKey))}>{t('appAdReport.path')}</button>
      </div>
      <AppSegmentedControl<MerchantPromotionView> ariaLabel={t('appAdReport.viewAria')} className="ap-pd-view-switch" size="small" value={mode}
        items={[{ value: 'chart', label: t('appAdReport.chartView') }, { value: 'list', label: t('appAdReport.listView') }]} onChange={next => changeView(next)} />
      <div className="ap-pd-chart-dates" aria-label={t('appAdReport.dateAria')}>{daily.map(item => <button key={item.date} type="button"
        aria-pressed={item === point} className={`ap-pd-chart-date${item === point ? ' is-active' : ''}`} onClick={() => changeView(mode, item.date)}>{item.date}</button>)}</div>
      {!point ? <div className="ap-empty-tip">{t('orderDetail.noPromoData')}</div> : <>
        <div className="ap-pd-day-title">{point.date}<span>{t('appAdReport.dayTotal')}</span></div>
        {mode === 'chart' && <DailyPromotionChart points={daily} selectedDate={point.date} showConsumed={isTraffic} onSelectDate={date => changeView(mode, date)} />}
        <div className="ap-pd-chart-readout"><span>{t('appAdReport.exposure')} <b>{point.impressions.toLocaleString('en-US')}</b></span><span>{t('appAdReport.click')} <b>{point.clicks.toLocaleString('en-US')}</b></span>
          {isTraffic && <span>{t('appAdReport.cost')} <b>{point.costKnown ? `MOP ${(point.costCents / 100).toFixed(2)}` : '--'}</b></span>}</div>
        {mode === 'list' && <div className="ap-pd-day-details">{dayRecords.map(record => <div key={record.recordKey} className="ap-pd-day-record">
          <div className="ap-ord-head"><span className="ap-pd-day-record-date">{record.date}</span>
            <button type="button" className="ap-pd-path-button" disabled={!nav} onClick={() => openPaths([record.recordKey])}>{t('appAdReport.pathDetail')}</button></div>
          <div className="ap-ord-meta ap-ord-tags">
            {record.regionCode != null && <span className="ap-ord-tag">{record.region}</span>}
            {record.slot && <span className="ap-ord-tag">{mealSlotLabel(record.slot)}</span>}
            {record.productName && <span className="ap-ord-tag">{record.productName}</span>}
            {record.skinName && <span className="ap-ord-tag">{record.skinName}</span>}
            {record.labelName && <span className="ap-ord-tag">{record.labelName}</span>}
          </div>
          <div className="ap-pd-record-metrics"><span>{t('orderDetail.colImpressions')} <b>{record.impressions.toLocaleString('en-US')}</b></span>
            <span>{t('orderDetail.colClicks')} <b>{record.clicks.toLocaleString('en-US')}</b></span><span>{t('orderDetail.colCtr')} <b>{record.clickRate.toFixed(1)}%</b></span>
            {isTraffic && <span>{t('orderDetail.promoConsumedAmount')} <b>{record.consumedAmount == null ? '--' : `MOP ${record.consumedAmount.toFixed(2)}`}</b></span>}</div>
        </div>)}</div>}
      </>}
    </div>
  </div>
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
        <div className="ap-ord-meta">{t('appAdReport.waterfallId')} {path.strategyCode}</div>
        <div className="ap-pd-path-values"><span>{t('appAdReport.exposure')} <b>{path.impressions.toLocaleString('en-US')}</b></span><span>{t('appAdReport.click')} <b>{path.clicks.toLocaleString('en-US')}</b></span>
          <span>{t('appAdReport.ctr')} <b>{path.impressions > 0 ? `${(path.clicks / path.impressions * 100).toFixed(2)}%` : '--'}</b></span></div>
        <div className="ap-pd-path-bar"><i style={{ width: `${Math.min(100, Math.max(0, ratio))}%` }} /></div>
      </div>
    })}
    {(paths.unattributedImpressions > 0 || paths.unattributedClicks > 0) && <div className="ap-pd-path-unattributed">{t('appAdReport.unattributed', { exposure: paths.unattributedImpressions.toLocaleString('en-US'), click: paths.unattributedClicks.toLocaleString('en-US') })}</div>}
  </>
}

/** 独立屏内路径页：纵向查看全部路径，不把长列表塞进底部弹层。 */
export function MerchantPromotionPaths({ orderNo, recordKeys, date }: { orderNo: string; recordKeys?: string[]; date?: string }) {
  const { t } = useTranslation()
  const { data: report, loading, error, reload } = useAdPromotionReport(orderNo)
  if (loading || (!report && !error)) return <div className="ap-body"><div className="ap-empty-tip"><Spin /></div></div>
  if (error || !report) return <div className="ap-body"><div className="ap-empty-title">{t('orderDetail.promoLoadFailed')}</div><button type="button" className="ap-retry" onClick={reload}>{t('common.retry')}</button></div>
  const wanted = new Set(recordKeys)
  const records = report.records.filter(record => wanted.size > 0 ? wanted.has(record.recordKey) : !date || record.date === date)
  const paths = aggregatePromotionPaths(records)
  return <div className="ap-body ap-pd-path-page">
    <div className="ap-pd-head"><div className="ap-pd-name">{report.adName?.trim() || t('orderDetail.adNameNotRecorded')}</div>
      <div className="ap-pd-order">{t('appAdOrders.orderNo')} {orderNo}</div><div className="ap-ord-meta">{t('appAdReport.scope', { date: date || t('appAdReport.wholeOrder'), count: records.length })}</div></div>
    <div className="ap-card"><PromotionPathsContent paths={paths} /></div>
  </div>
}
