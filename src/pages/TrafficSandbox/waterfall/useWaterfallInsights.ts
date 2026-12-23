/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { useEffect, useMemo, useReducer, useRef, useState } from 'react'
import type { WaterfallBusinessType } from '@mftb/contracts/waterfallTypes'
import { AlgorithmType } from '@mftb/contracts/recommendConstants'
import type { InsightAlgorithm, InsightConfig, InsightRun } from '@mftb/contracts/waterfallInsight'
import { fetchInsightConfigs, fetchInsightConfig, fetchInsightAlgorithm, fetchInsightNaturalRules, waterfallContentHash } from '@/api/waterfallInsights'
import { listLocalInsightConfigs, attachLocalRule } from './configurationAdapter'
import { insightSession, readInsightRun, saveInsightRun, type InsightView } from './snapshotStore'
import { createMockDataset } from './mockDataset'
import { createInsightRun, executeInsightBatch } from './mockEngine'
import { validateInsightPoint } from './insightMath'

interface State { configs: InsightConfig[]; view: InsightView; run: InsightRun | null; loading: boolean; running: boolean; error: string | null; configError: boolean }
type Action = { type: 'view'; patch: Partial<InsightView> } | { type: 'loading' } | { type: 'catalog'; configs: InsightConfig[]; failed: boolean }
  | { type: 'running' } | { type: 'run'; run: InsightRun; view: Partial<InsightView> } | { type: 'error'; error: string }
function reducer(state: State, action: Action): State {
  if (action.type === 'view') return { ...state, view: { ...state.view, ...action.patch } }
  if (action.type === 'loading') return { ...state, loading: true, error: null }
  if (action.type === 'catalog') return { ...state, loading: false, configs: action.configs, configError: action.failed,
    view: { ...state.view, configKey: state.view.configKey || action.configs[0]?.key || '' } }
  if (action.type === 'running') return { ...state, running: true, error: null }
  if (action.type === 'error') return { ...state, running: false, error: action.error }
  return { ...state, run: action.run, running: false, error: null, view: { ...state.view, ...action.view } }
}
export function useWaterfallInsights(owner: string, business: WaterfallBusinessType) {
  const [revision, setRevision] = useState(0)
  const [state, dispatch] = useReducer(reducer, undefined, () => {
    const session = insightSession(owner)
    const view = { ...session.views[business] }
    return { configs: session.configs[business], view, run: view.runId ? readInsightRun(owner, view.runId) : null, loading: true, running: false, error: null, configError: false }
  })
  const controller = useRef<AbortController | null>(null)
  const requestVersion = useRef(0)
  useEffect(() => {
    const version = ++requestVersion.current
    const abort = new AbortController()
    controller.current = abort
    dispatch({ type: 'loading' })
    let local: InsightConfig[] = []
    try { local = listLocalInsightConfigs(business) } catch { dispatch({ type: 'error', error: 'INSIGHT_LOCAL_CONFIG_INVALID' }) }
    fetchInsightConfigs(business, abort.signal).then(server => {
      if (abort.signal.aborted || version !== requestVersion.current) return
      const configs = [...server, ...local]
      insightSession(owner).configs[business] = configs
      dispatch({ type: 'catalog', configs, failed: false })
    }).catch(() => {
      if (!abort.signal.aborted && version === requestVersion.current) dispatch({ type: 'catalog', configs: local, failed: true })
    })
    return () => { abort.abort(); controller.current?.abort() }
  }, [owner, business, revision])
  useEffect(() => { insightSession(owner).views[business] = { ...state.view } }, [owner, business, state.view])
  const selected = state.configs.find(config => config.key === state.view.configKey) ?? null
  const dirty = !!state.run && (state.run.config.key !== state.view.configKey || state.run.point.latitude !== state.view.latitude || state.run.point.longitude !== state.view.longitude)
  const rows = useMemo(() => (state.run?.batches[state.view.batch]?.slots ?? []).filter(slot =>
    (state.view.source === 'all' || state.view.source === slot.source)
    && (state.view.positionMin === null || slot.position >= state.view.positionMin) && (state.view.positionMax === null || slot.position <= state.view.positionMax)
    && `${slot.candidate?.merchantName ?? ''} ${slot.candidate?.merchantId ?? ''} ${slot.candidate?.entity.productName ?? ''} ${slot.candidate?.entity.id ?? ''}`.toLowerCase().includes(state.view.keyword.toLowerCase().trim())), [state.run, state.view])
  const handleExecute = async () => {
    if (!selected || state.running || state.loading) return
    const point = { latitude: state.view.latitude!, longitude: state.view.longitude!, coordinateSystem: 'WGS84' as const }
    try { validateInsightPoint(point) } catch { dispatch({ type: 'error', error: 'INSIGHT_INVALID_POINT' }); return }
    const version = ++requestVersion.current
    controller.current?.abort()
    const abort = new AbortController()
    controller.current = abort
    dispatch({ type: 'running' })
    try {
      const raw = selected.source === 'server' ? await fetchInsightConfig(selected.serverId!, abort.signal) : selected
      if (raw.business !== business || raw.key !== selected.key) throw new Error('INSIGHT_CONFIG_SCOPE')
      const codes = [...new Set([...raw.slots.filter(slot => slot.status === 1).map(slot => slot.algorithmCode), ...(raw.naturalAlgorithmCode ? [raw.naturalAlgorithmCode] : [])])]
      const results = await Promise.allSettled(codes.map(code => fetchInsightAlgorithm(code, abort.signal)))
      const diagnostics: string[] = []
      const algorithms: InsightAlgorithm[] = results.flatMap((result, index) => {
        if (result.status === 'fulfilled') return [result.value]
        diagnostics.push(`ALGORITHM_UNAVAILABLE:${codes[index]}`)
        return []
      })
      if (algorithms.some(algorithm => algorithm.type === AlgorithmType.ORGANIC_TRAFFIC && !algorithm.rules.length && algorithm.business !== 'groupBuy')) {
        try {
          const rules = await fetchInsightNaturalRules(abort.signal)
          for (const algorithm of algorithms) if (algorithm.type === AlgorithmType.ORGANIC_TRAFFIC && !algorithm.rules.length && algorithm.business !== 'groupBuy') {
            algorithm.rules = structuredClone(rules)
            algorithm.business = business
            algorithm.contentHash = waterfallContentHash(algorithm)
          }
        } catch { diagnostics.push('NATURAL_RULES_UNAVAILABLE') }
      }
      const config = attachLocalRule(raw, Object.fromEntries(algorithms.map(algorithm => [algorithm.code, algorithm.type])))
      const evaluationTime = new Date().toISOString()
      const entities = createMockDataset(config, algorithms, evaluationTime)
      const seed = crypto.getRandomValues(new Uint32Array(1))[0]
      const run = executeInsightBatch(createInsightRun({ config, algorithms, entities, point, evaluationTime, seed, id: `MOCK-${crypto.randomUUID()}`, dataSource: 'mock' }))
      run.diagnostics.push(...diagnostics)
      if (diagnostics.length) run.status = 'partial'
      if (abort.signal.aborted || version !== requestVersion.current) return
      saveInsightRun(owner, run)
      dispatch({ type: 'run', run, view: { runId: run.id, page: 1, batch: 0, keyword: '', source: 'all', positionMin: null, positionMax: null } })
    } catch (error) {
      if (!abort.signal.aborted && version === requestVersion.current) dispatch({ type: 'error', error: error instanceof Error ? error.message : 'INSIGHT_EXECUTION_FAILED' })
    }
  }
  const handleNext = () => {
    if (!state.run || state.running || dirty) return
    try {
      const run = executeInsightBatch(state.run)
      saveInsightRun(owner, run)
      dispatch({ type: 'run', run, view: { batch: run.batches.length - 1, page: 1, keyword: '', source: 'all', positionMin: null, positionMax: null } })
    } catch (error) { dispatch({ type: 'error', error: error instanceof Error ? error.message : 'INSIGHT_EXECUTION_FAILED' }) }
  }
  return { ...state, selected, dirty, rows, updateView: (patch: Partial<InsightView>) => dispatch({ type: 'view', patch }), handleExecute, handleNext, handleReload: () => setRevision(value => value + 1) }
}
