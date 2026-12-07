/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/** 同版本修订历史：只读回看无阅读副作用，保存与还原只认服务端成功回执。 */
import { useEffect, useRef, useState } from 'react'
import { Alert, Button, Checkbox, DatePicker, Empty, Input, InputNumber, Modal, Pagination, Segmented, Select, Spin, Tag, message } from 'antd'
import { ClockCircleOutlined, DiffOutlined, FileTextOutlined, HistoryOutlined, LockOutlined, ReloadOutlined } from '@ant-design/icons'
import { useLocation, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/contexts/AuthContext'
import DetailPageHeader from '@/components/DetailPageHeader'
import RemarkTextArea from '@/components/RemarkTextArea'
import { acceptPrdVersion } from './book'
import { VERSION_STATUS_META, type PrdDocVersion } from './data'
import {
  compareRevisions, fetchRevision, fetchRevisions, fetchRevisionVersion, newPrdOperationId,
  previewRevisionRestore, restoreRevision, REVISION_ACTION,
  type RevisionComparison, type RevisionDetail, type RevisionMeta, type RevisionPage, type RevisionQuery, type RevisionStats,
} from './revisionApi'
import { RevisionComparisonView, RevisionSnapshotView } from './PrdRevisionContentView'
import './prdRevisionHistory.css'

export default function PrdRevisionHistory() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { search } = useLocation()
  const id = new URLSearchParams(search).get('id') ?? ''
  const { user, hasPermission } = useAuth()
  const canEdit = hasPermission('doc-prd-library:edit')
  const requestKey = `${user?.id ?? 'guest'}:${id}`
  const [result, setResult] = useState<{ key: string; version: PrdDocVersion | null } | null>(null)
  const [retry, setRetry] = useState(0)
  const handleBack = () => navigate(`/doc-prd-library/read?id=${encodeURIComponent(id)}`)
  useEffect(() => {
    if (!canEdit || !id) return
    let active = true
    void fetchRevisionVersion(id).then(version => { if (active) setResult({ key: requestKey, version }) })
      .catch(() => { if (active) setResult({ key: requestKey, version: null }) })
    return () => { active = false }
  }, [canEdit, id, requestKey, retry])
  if (!canEdit) return <div className="content-area"><Alert showIcon type="warning" message={t('prdRevision.noPermission')} action={<Button onClick={handleBack}>{t('prdRevision.backToRead')}</Button>} /></div>
  if (!id || (result?.key === requestKey && !result.version)) return <div className="content-area"><Alert showIcon type="error" message={t('prdRevision.loadFailed')} action={<Button onClick={() => { setResult(null); setRetry(value => value + 1) }} disabled={!id}>{t('prdRevision.retry')}</Button>} /><Button onClick={handleBack}>{t('prdRevision.backToRead')}</Button></div>
  if (result?.key !== requestKey || !result.version) return <div className="prdr-revisions__loading" role="status"><Spin size="large" /><span>{t('prdRevision.loading')}</span></div>
  return <PrdRevisionHistoryView key={requestKey} version={result.version} onBack={handleBack} onRestored={version => setResult({ key: requestKey, version })} />
}

interface HistoryProps {
  version: PrdDocVersion
  onBack: () => void
  onRestored?: (version: PrdDocVersion) => void
  hasUnsavedChanges?: boolean
}
export function PrdRevisionHistoryView(props: HistoryProps) {
  const { hasPermission, user } = useAuth()
  const { t } = useTranslation()
  if (!hasPermission('doc-prd-library:edit')) return <div className="content-area"><Alert showIcon type="warning" message={t('prdRevision.noPermission')} action={<Button onClick={props.onBack}>{t('prdRevision.back')}</Button>} /></div>
  return <RevisionTimeline key={`${user?.id}:${props.version.id}`} {...props} />
}

function RevisionTimeline({ version, onBack, onRestored, hasUnsavedChanges = false }: HistoryProps) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [query, setQuery] = useState<RevisionQuery>({ page: 1, pageSize: 20 })
  const upper = useRef<number>()
  const [page, setPage] = useState<RevisionPage | null>(null)
  const [refresh, setRefresh] = useState(0)
  const [dateKey, setDateKey] = useState(0)
  const [selected, setSelected] = useState<RevisionMeta | null>(null)
  const [target, setTarget] = useState<RevisionDetail | null>(null)
  const [comparison, setComparison] = useState<RevisionComparison | null>(null)
  const [pair, setPair] = useState<{ from: number; to: number } | null>(null)
  const [pairOpen, setPairOpen] = useState(false)
  const [from, setFrom] = useState<number | null>(0)
  const [to, setTo] = useState<number | null>(null)
  const [mode, setMode] = useState<'diff' | 'snapshot'>('diff')
  const [onlyChanges, setOnlyChanges] = useState(true)
  const [chapter, setChapter] = useState('all')
  const [loading, setLoading] = useState(true)
  const [contentLoading, setContentLoading] = useState(false)
  const [error, setError] = useState('')
  const [contentError, setContentError] = useState('')
  const [restore, setRestore] = useState<RevisionComparison | null>(null)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [previewLoading, setPreviewLoading] = useState(false)
  const previewSeq = useRef(0)
  const operation = useRef<{ signature: string; id: string }>()
  const actions: Record<number, string> = {
    [REVISION_ACTION.publish]: t('prdRevision.publish'), [REVISION_ACTION.save]: t('prdRevision.saveAction'),
    [REVISION_ACTION.restore]: t('prdRevision.restoreAction'), [REVISION_ACTION.legacy]: t('prdRevision.legacy'),
  }
  const state = page?.status ?? version.status
  const errorText = (err: unknown) => err instanceof Error && err.message !== 'PRD_REVISION_INVALID_RESPONSE' ? err.message : t('prdRevision.invalidResponse')
  const describeStats = (stats: RevisionStats) => t('prdRevision.stats', { ...stats })
  const time = (raw: string) => raw.replace('T', ' ').replace(/\.\d+/, '').replace(/Z|\+00:00/, '')
  const applyFilter = (patch: Partial<RevisionQuery>) => { upper.current = undefined; setQuery(value => ({ ...value, ...patch, page: 1 })) }
  const reload = () => { upper.current = undefined; setQuery(value => ({ ...value, page: 1 })); setRefresh(value => value + 1) }

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true); setError('')
    void fetchRevisions(version.id, { ...query, upperRevisionNo: upper.current }, controller.signal).then(value => {
      if (controller.signal.aborted) return
      upper.current = value.upperRevisionNo
      setPage(value)
      setSelected(previous => previous ?? value.records[0] ?? null)
    }).catch(err => {
      if (controller.signal.aborted) return
      setPage(null); setTarget(null); setComparison(null)
      setError(err instanceof Error && err.message !== 'PRD_REVISION_INVALID_RESPONSE' ? err.message : t('prdRevision.invalidResponse'))
    }).finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [version.id, query, refresh, t])

  useEffect(() => {
    setTarget(null); setComparison(null); setContentError('')
    if (!selected && !pair) return
    const controller = new AbortController()
    setContentLoading(true)
    const load = async () => {
      if (pair || selected?.previousNo != null) {
        const value = await compareRevisions(version.id, pair?.from ?? selected!.previousNo!, pair?.to ?? selected!.no, controller.signal)
        if (!controller.signal.aborted) { setComparison(value); setTarget(value.to) }
      } else if (selected) {
        const value = await fetchRevision(version.id, selected.no, controller.signal)
        if (!controller.signal.aborted) { setTarget(value); setMode('snapshot') }
      }
    }
    void load().catch(err => { if (!controller.signal.aborted) setContentError(err instanceof Error ? err.message : t('prdRevision.loadFailed')) })
      .finally(() => { if (!controller.signal.aborted) setContentLoading(false) })
    return () => controller.abort()
  }, [version.id, selected, pair, refresh, t])

  useEffect(() => () => { previewSeq.current++ }, [])
  const handleSelect = (meta: RevisionMeta) => {
    previewSeq.current++; setPreviewLoading(false); setRestore(null); setSelected(meta); setPair(null)
    setPairOpen(false); setMode(meta.previousNo === null ? 'snapshot' : 'diff'); setChapter('all')
  }
  const loadRestore = async () => {
    if (!target) return
    const seq = ++previewSeq.current
    setPreviewLoading(true)
    try {
      const value = await previewRevisionRestore(version.id, target.meta.no)
      if (seq !== previewSeq.current) return
      if (!value.changes.length) { message.info(t('prdRevision.noChanges')); return }
      setRestore(value); setReason(''); operation.current = undefined
    } catch (err) { if (seq === previewSeq.current) message.error(errorText(err)) }
    finally { if (seq === previewSeq.current) setPreviewLoading(false) }
  }
  const handlePreviewRestore = () => {
    if (!hasUnsavedChanges) { void loadRestore(); return }
    const modal = Modal.confirm({
      title: t('prdRevision.unsavedTitle'), className: 'custom-confirm-modal',
      icon: <div className="confirm-icon-wrapper"><span className="confirm-icon-text">!</span></div>,
      content: <div className="confirm-info-card"><p>{t('prdRevision.unsavedHint')}</p><Button onClick={() => { modal.destroy(); onBack() }}>{t('prdRevision.backToSave')}</Button></div>,
      okText: t('prdRevision.discardAndPreview'), cancelText: t('prdRevision.cancel'), onOk: loadRestore,
    })
  }
  const handleRestore = () => {
    if (!restore || busy || state !== 'published') return
    const signature = JSON.stringify([restore.to.meta.no, restore.rowVersion, reason])
    if (operation.current?.signature !== signature) operation.current = { signature, id: newPrdOperationId() }
    const operationId = operation.current.id
    Modal.confirm({
      title: t('prdRevision.restoreConfirm', { no: restore.to.meta.no }), className: 'custom-confirm-modal',
      icon: <div className="confirm-icon-wrapper"><span className="confirm-icon-text">!</span></div>,
      content: <div className="confirm-info-card">
        <div className="confirm-info-row"><span>{t('prdRevision.documentInfo')}:</span><b>{version.title} · {version.version}</b></div>
        <div className="confirm-info-row"><span>{t('prdRevision.target')}:</span><b>r{restore.to.meta.no} · {restore.to.meta.author}({restore.to.meta.employeeNo || '—'})</b></div>
        <div className="confirm-info-row"><span>{t('prdRevision.savedAt')}:</span><b>{time(restore.to.meta.time)} UTC</b></div>
        <p>{describeStats(restore.stats)}</p><p>{t('prdRevision.restoreEffect', { no: restore.from.meta.no + 1 })}</p>
        {hasUnsavedChanges && <p>{t('prdRevision.discardWarning')}</p>}
      </div>,
      okText: t('prdRevision.restoreNow'), cancelText: t('prdRevision.cancel'),
      onOk: async () => {
        setBusy(true)
        try {
          const result = await restoreRevision(version.id, restore.to.meta.no, { expectedRowVersion: restore.rowVersion, operationId, reason })
          acceptPrdVersion(result.version); onRestored?.(result.version)
          setRestore(null); setSelected(null); setPair(null); operation.current = undefined; reload()
          message.success(result.changed ? t('prdRevision.restored', { no: result.revisionNo }) : t('prdRevision.noChanges'))
        } catch (err) { message.error(errorText(err)); throw err }
        finally { setBusy(false) }
      },
    })
  }
  const targetMeta = target?.meta
  const chapters = [...new Map([...(comparison?.from.snapshot.sections ?? []), ...(target?.snapshot.sections ?? [])]
    .map(section => [section.id, { id: section.id, title: section.title }])).values()]

  return <div className="content-area prdr-revisions">
    <DetailPageHeader title={t('prdRevision.title')} onBack={onBack} meta={`${version.title} · ${version.version}`}
      tags={<Tag color={VERSION_STATUS_META[state].color}>{t(`prdRevision.status.${state}`)}</Tag>} />
    <div className="prdr-revisions__policy" aria-label={t('prdRevision.policy')}>
      <div><FileTextOutlined /><span><strong>{t('prdRevision.draftRule')}</strong><small>{t('prdRevision.draftHint')}</small></span></div>
      <div><LockOutlined /><span><strong>{t('prdRevision.publishRule')}</strong><small>{t('prdRevision.publishHint')}</small></span></div>
      <div><HistoryOutlined /><span><strong>{t('prdRevision.afterRule')}</strong><small>{t('prdRevision.afterHint')}</small></span></div>
    </div>
    {error && <Alert type="error" showIcon message={t('prdRevision.loadFailed')} description={error} action={<Button onClick={reload}>{t('prdRevision.retry')}</Button>} />}
    {!error && <>
      <div className="search-section prdr-revisions__filters">
        <label><span>{t('prdRevision.searchLabel')}</span><Input allowClear maxLength={100} value={query.keyword ?? ''} onChange={event => applyFilter({ keyword: event.target.value })} /></label>
        <label><span>{t('prdRevision.action')}</span><Select aria-label={t('prdRevision.action')} value={query.action ?? 0} onChange={action => applyFilter({ action: action || undefined })} options={[{ value: 0, label: t('prdRevision.allActions') }, ...Object.entries(actions).map(([value, label]) => ({ value: Number(value), label }))]} /></label>
        <label><span>{t('prdRevision.dateUtc')}</span><DatePicker.RangePicker key={dateKey} format="YYYY-MM-DD" onChange={(_value, strings) => applyFilter({ start: strings[0] || undefined, end: strings[1] || undefined })} /></label>
        <div className="prdr-revisions__filter-actions"><Button onClick={() => { upper.current = undefined; setQuery({ page: 1, pageSize: query.pageSize }); setDateKey(value => value + 1) }}>{t('prdRevision.reset')}</Button><Button icon={<ReloadOutlined />} onClick={reload}>{t('prdRevision.refresh')}</Button></div>
      </div>
      <div className="prdr-revisions__summary"><span>{page?.currentNo != null ? t('prdRevision.historyCount', { count: page.currentNo }) : t('prdRevision.draftRule')}</span><span>{t('prdRevision.filteredCount', { count: page?.total ?? 0 })} · UTC</span></div>
      <Spin spinning={loading}>
        {page?.currentNo == null ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={state === 'draft' ? t('prdRevision.draftEmpty') : t('prdRevision.noHistory')} /> : <div className="prdr-revisions__workspace">
          <aside className="prdr-revisions__timeline" aria-label={t('prdRevision.timeline')}>
            <h3><HistoryOutlined /> {t('prdRevision.timeline')}</h3>
            <ol>{page.records.map(meta => <li key={meta.id}><button type="button" className={`prdr-revisions__entry${selected?.no === meta.no ? ' is-active' : ''}`} aria-pressed={selected?.no === meta.no} disabled={busy} onClick={() => handleSelect(meta)}>
              <span className="prdr-revisions__entry-head"><strong>r{meta.no}</strong><Tag>{actions[meta.action]}</Tag>{meta.no === page.currentNo && <Tag color="green">{t('prdRevision.current')}</Tag>}</span>
              <span className="prdr-revisions__actor">{meta.author}({meta.employeeNo || '—'})</span><time><ClockCircleOutlined /> {time(meta.time)}</time>
              <span className="prdr-revisions__entry-summary">{meta.no === 0 ? actions[meta.action] : describeStats(meta.stats)}</span>
              {meta.restoredFromNo !== null && <span className="prdr-revisions__source">{t('prdRevision.restoredFrom', { no: meta.restoredFromNo })}</span>}
            </button></li>)}</ol>
            {!page.records.length && <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('prdRevision.noMatches')} />}
            <Pagination size="small" current={query.page} pageSize={query.pageSize} total={page.total} showSizeChanger showQuickJumper pageSizeOptions={[10, 20, 50, 100]} showTotal={count => t('prdRevision.filteredCount', { count })} onChange={(next, size) => setQuery(value => ({ ...value, page: size !== value.pageSize ? 1 : next, pageSize: size }))} />
          </aside>
          <section className="prdr-revisions__detail" aria-label={t('prdRevision.content')}>
            {restore ? <>
              <div className="prdr-revisions__detail-head"><h3>{t('prdRevision.restorePreview')} · r{restore.from.meta.no} → r{restore.to.meta.no}</h3><Button disabled={busy} onClick={() => setRestore(null)}>{t('prdRevision.backToCompare')}</Button></div>
              <Alert type="warning" showIcon message={t('prdRevision.restoreWarning')} description={t('prdRevision.restoreEffect', { no: restore.from.meta.no + 1 })} />
              <div className="prdr-revisions__scroll"><RevisionComparisonView comparison={restore} onlyChanges chapter="all" /></div>
              <label className="prdr-revisions__reason"><span>{t('prdRevision.reason')}</span><RemarkTextArea value={reason} disabled={busy} onChange={event => setReason(event.target.value)} /></label>
              <div className="form-footer"><Button disabled={busy} onClick={() => setRestore(null)}>{t('prdRevision.cancel')}</Button><Button type="primary" loading={busy} onClick={handleRestore}>{t('prdRevision.restoreNow')}</Button></div>
            </> : <>
              {contentError && <Alert type="error" showIcon message={t('prdRevision.loadFailed')} description={contentError} action={<Button onClick={() => setRefresh(value => value + 1)}>{t('prdRevision.retry')}</Button>} />}
              <Spin spinning={contentLoading}>
                {target && targetMeta && <>
                  <div className="prdr-revisions__detail-head"><div><h3><DiffOutlined /> {mode === 'snapshot' ? `${t('prdRevision.snapshot')} · r${targetMeta.no}` : comparison ? `r${comparison.from.meta.no} → r${targetMeta.no}` : t('prdRevision.publish')}</h3><p>{pair ? t('prdRevision.pairHint') : targetMeta.previousNo === null ? t('prdRevision.baselineHint') : t('prdRevision.previousHint', { no: targetMeta.previousNo })}</p></div>
                    <Button icon={<HistoryOutlined />} loading={previewLoading} disabled={state !== 'published' || targetMeta.no === page.currentNo || contentLoading} onClick={handlePreviewRestore}>{t('prdRevision.restorePreview')}</Button>
                  </div>
                  {state === 'archived' && <Alert showIcon type="info" message={t('prdRevision.archivedHint')} />}
                  <div className="prdr-revisions__controls">
                    <Segmented value={mode} onChange={value => setMode(value as 'diff' | 'snapshot')} options={[{ value: 'diff', label: t('prdRevision.diff'), disabled: !comparison }, { value: 'snapshot', label: t('prdRevision.snapshot') }]} />
                    <Button onClick={() => { setPairOpen(value => !value); setFrom(0); setTo(targetMeta.no || page.currentNo) }}>{t('prdRevision.choosePair')}</Button>
                    <Button onClick={() => navigate(`/doc-prd-library/new-version?product=${encodeURIComponent(version.productKey)}&base=${encodeURIComponent(version.id)}&revision=${targetMeta.no}`)}>{t('prdRevision.newDraft')}</Button>
                    {mode === 'diff' && <Checkbox checked={onlyChanges} onChange={event => setOnlyChanges(event.target.checked)}>{t('prdRevision.onlyChanges')}</Checkbox>}
                  </div>
                  {pairOpen && <div className="prdr-revisions__choose-pair"><label><span>{t('prdRevision.revisionA')}</span><InputNumber aria-label={t('prdRevision.revisionA')} min={0} max={page.currentNo} precision={0} value={from} onChange={setFrom} /></label><span>↔</span><label><span>{t('prdRevision.revisionB')}</span><InputNumber aria-label={t('prdRevision.revisionB')} min={0} max={page.currentNo} precision={0} value={to} onChange={setTo} /></label><Button disabled={from === null || to === null || from === to} onClick={() => { if (from !== null && to !== null) { setPair({ from, to }); setMode('diff'); setChapter('all') } }}>{t('prdRevision.compare')}</Button></div>}
                  <div className="prdr-revisions__note"><span>{t('prdRevision.note')}</span>{targetMeta.note || '—'}</div>
                  <nav className="prdr-revisions__chapters" aria-label={t('prdRevision.chapters')}><button type="button" aria-pressed={chapter === 'all'} onClick={() => setChapter('all')}>{t('prdRevision.allChapters')}</button>{chapters.map(section => <button key={section.id} type="button" aria-pressed={chapter === section.id} onClick={() => setChapter(section.id)}>{section.title}</button>)}</nav>
                  <div className="prdr-revisions__scroll">{mode === 'diff' && comparison ? <RevisionComparisonView comparison={comparison} onlyChanges={onlyChanges} chapter={chapter} /> : <RevisionSnapshotView snapshot={target.snapshot} chapter={chapter} />}</div>
                  <footer className="prdr-revisions__footer"><span>{targetMeta.author}({targetMeta.employeeNo || '—'})</span><span>{time(targetMeta.time)} · UTC</span></footer>
                </>}
              </Spin>
            </>}
          </section>
        </div>}
      </Spin>
    </>}
  </div>
}
