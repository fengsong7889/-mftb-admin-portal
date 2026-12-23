/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { lazy, Suspense } from 'react'
import { Button, Collapse, InputNumber, Select, Spin } from 'antd'
import { ReloadOutlined, SearchOutlined } from '@ant-design/icons'
import { useTranslation } from 'react-i18next'
import type { InsightConfig } from '@mftb/contracts/waterfallInsight'
import HelpPopover from '@/components/HelpPopover'
import { INSIGHT_SAMPLE_POINTS } from './mockDataset'
import type { InsightView } from './snapshotStore'
const LocationPicker = lazy(() => import('./LocationPicker'))

export default function ConfigurationLocationPanel({ configs, selected, view, loading, running, hasResult, updateView, onExecute, onReload }: {
  configs: InsightConfig[]; selected: InsightConfig | null; view: InsightView; loading: boolean; running: boolean; hasResult: boolean;
  updateView: (patch: Partial<InsightView>) => void; onExecute: () => void; onReload: () => void;
}) {
  const { t } = useTranslation()
  const validPoint = view.latitude !== null && view.longitude !== null && Number.isFinite(view.latitude) && Number.isFinite(view.longitude) && Math.abs(view.latitude) <= 90 && Math.abs(view.longitude) <= 180
  const sample = INSIGHT_SAMPLE_POINTS.find(point => point.latitude === view.latitude && point.longitude === view.longitude)
  return <>
    <div className="search-section wf-insight__filters">
      <label className="wf-insight__field">{t('waterfallInsight.configuration')}<Select aria-label={t('waterfallInsight.configuration')} showSearch optionFilterProp="label" value={selected?.key} loading={loading} disabled={running} placeholder={t('waterfallInsight.configuration')} onChange={configKey => updateView({ configKey })} options={(['server', 'local'] as const).map(source => ({ label: t(source === 'server' ? 'waterfallInsight.serverSource' : 'waterfallInsight.localSource'), options: configs.filter(config => config.source === source).map(config => ({ value: config.key, label: `${config.name} (${config.code ?? config.key})` })) }))} /></label>
      <div className="wf-insight__field">{t('waterfallInsight.brandChannel')}<div className="wf-insight__readonly">{selected ? `${selected.brand} / ${selected.channel ?? t('waterfallInsight.notConfigured')}` : '—'}</div></div>
      <div className="wf-insight__field">{t('waterfallInsight.content')}<div className="wf-insight__readonly">{selected ? `${t(selected.content === 'product' ? 'waterfallInsight.product' : 'waterfallInsight.store')} · ${selected.layoutColumns}` : '—'}</div></div>
      <label className="wf-insight__field">{t('waterfallInsight.samplePoint')}<Select aria-label={t('waterfallInsight.samplePoint')} value={sample?.id} placeholder={t('waterfallInsight.customPoint')} disabled={running} options={INSIGHT_SAMPLE_POINTS.map(point => ({ value: point.id, label: point.name }))} onChange={id => { const point = INSIGHT_SAMPLE_POINTS.find(item => item.id === id); if (point) updateView({ latitude: point.latitude, longitude: point.longitude }) }} /></label>
      <label className="wf-insight__field">{t('waterfallInsight.longitude')}<InputNumber aria-label={t('waterfallInsight.longitude')} min={-180} max={180} precision={6} disabled={running} value={view.longitude} onChange={longitude => updateView({ longitude })} /></label>
      <label className="wf-insight__field">{t('waterfallInsight.latitude')}<InputNumber aria-label={t('waterfallInsight.latitude')} min={-90} max={90} precision={6} disabled={running} value={view.latitude} onChange={latitude => updateView({ latitude })} /></label>
      <div className="wf-insight__field">{t('waterfallInsight.evaluation')}<div className="wf-insight__readonly">{t('waterfallInsight.currentTime')}</div></div>
      <div className="wf-insight__field">{t('waterfallInsight.dataSource')}<div className="wf-insight__readonly">Mock</div></div>
      <div className="wf-insight__wide wf-insight__input-actions"><Button type="primary" icon={<SearchOutlined />} disabled={!selected || !validPoint || loading} loading={running} onClick={onExecute}>{t(hasResult ? 'waterfallInsight.rerun' : 'waterfallInsight.execute')}</Button><Button icon={<ReloadOutlined />} disabled={running} onClick={onReload}>{t('waterfallInsight.reload')}</Button><Button disabled={running} onClick={() => updateView({ latitude: INSIGHT_SAMPLE_POINTS[0].latitude, longitude: INSIGHT_SAMPLE_POINTS[0].longitude, keyword: '', source: 'all', positionMin: null, positionMax: null, page: 1 })}>{t('waterfallInsight.reset')}</Button><HelpPopover title={t('waterfallInsight.samplePoint')} ariaLabel={t('waterfallInsight.coordinateHelp')} content={t('waterfallInsight.coordinateHelp')} /><span className="wf-insight__muted">WGS84</span></div>
      {!validPoint && <span className="wf-insight__wide wf-insight__muted">{t('waterfallInsight.invalidPoint')}</span>}
    </div>
    <Collapse ghost items={[{ key: 'map', label: t('waterfallInsight.showMap'), children: validPoint ? <Suspense fallback={<Spin />}><LocationPicker latitude={view.latitude!} longitude={view.longitude!} onPick={updateView} /></Suspense> : null }]} />
  </>
}
