/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { PrdAnnotation, PrdDocVersion } from '../data'
import { PrdSearchClient } from './client'
import { buildSearchProjection } from './projection'
import { confirmSearchHistory, readSearchHistory, writeSearchHistory, type HistoryMode, type SearchHistory } from './history'
import { DEFAULT_SEARCH_OPTIONS, emptySearchResponse, PrdSearchError, type SearchErrorCode, type SearchOccurrence, type SearchOptions, type SearchProjection, type SearchResponse } from './types'

type SearchClient = Pick<PrdSearchClient, 'setProjection' | 'search' | 'cancel' | 'dispose'>
const createDefaultClient = (): SearchClient => new PrdSearchClient()
interface IndexState { owner: string; document: PrdDocVersion; annotations: PrdAnnotation[]; projection: SearchProjection; client: SearchClient }
interface Execution { source: IndexState; key: string; response: SearchResponse; fallback: boolean; error?: SearchErrorCode }
const EMPTY_RESPONSE = emptySearchResponse()

/** 会话归属参与每个异步结果校验；旧版本、旧账号结果连一帧都不能回显。 */
export function usePrdSearch(version: PrdDocVersion | null | undefined, annotations: PrdAnnotation[], scope: string, createClient: () => SearchClient = createDefaultClient) {
  const owner = `${scope}:${version?.id ?? ''}`
  const [storedOptions, setStoredOptions] = useState({ owner, value: DEFAULT_SEARCH_OPTIONS })
  const options = storedOptions.owner === owner ? storedOptions.value : DEFAULT_SEARCH_OPTIONS
  const [composing, setComposing] = useState(false)
  const [suspended, setSuspended] = useState(false)
  const [index, setIndex] = useState<IndexState | null>(null)
  const [indexError, setIndexError] = useState<{ owner: string; document: PrdDocVersion; code: SearchErrorCode } | null>(null)
  const [execution, setExecution] = useState<Execution | null>(null)
  const [rebuild, setRebuild] = useState(0)
  const [active, setActive] = useState<{ key: string; revision: string; id: string } | null>(null)
  const lastSubmitted = useRef('')
  const formulaCache = useMemo(() => ({ owner, values: new Map<string, string | null>() }), [owner])
  const historySeed = useMemo(() => readSearchHistory(scope), [scope])
  const [storedHistory, setStoredHistory] = useState({ scope, value: historySeed })
  const history = storedHistory.scope === scope ? storedHistory.value : historySeed
  const queryKey = JSON.stringify([owner, options])
  const readyIndex = index?.owner === owner && index.document === version && index.annotations === annotations ? index : null

  useEffect(() => { setComposing(false) }, [owner])
  useEffect(() => () => formulaCache.values.clear(), [formulaCache])
  useEffect(() => { setStoredHistory(previous => previous.scope === scope ? previous : { scope, value: historySeed }) }, [scope, historySeed])
  useEffect(() => {
    setIndex(null)
    setExecution(null)
    setActive(null)
    setIndexError(null)
    if (!version) return
    const controller = new AbortController()
    const client = createClient()
    void buildSearchProjection(version, annotations, controller.signal, formulaCache.values).then(projection => {
      if (controller.signal.aborted) return
      client.setProjection(projection)
      setIndex({ owner, document: version, annotations, projection, client })
    }).catch(error => {
      if (controller.signal.aborted) return
      setIndexError({ owner, document: version, code: error instanceof PrdSearchError ? error.code : 'workerUnavailable' })
    })
    return () => { controller.abort(); client.dispose() }
  }, [owner, version, annotations, formulaCache, rebuild, createClient])

  useEffect(() => {
    if (!readyIndex || composing || suspended) return
    let current = true
    const delay = options.query !== lastSubmitted.current ? 200 : 0
    const timer = setTimeout(() => {
      lastSubmitted.current = options.query
      void readyIndex.client.search(options).then(result => {
        if (current) setExecution({ source: readyIndex, key: queryKey, ...result })
      }).catch(error => {
        if (!current || (error instanceof PrdSearchError && error.code === 'cancelled')) return
        setExecution({ source: readyIndex, key: queryKey, response: emptySearchResponse(), fallback: false,
          error: error instanceof PrdSearchError ? error.code : 'workerUnavailable' })
      })
    }, delay)
    return () => { current = false; clearTimeout(timer); readyIndex.client.cancel() }
  }, [readyIndex, options, queryKey, composing, suspended])

  const currentExecution = execution?.source === readyIndex && execution?.key === queryKey ? execution : null
  const failure = indexError?.owner === owner && indexError.document === version ? indexError.code : currentExecution?.error
  const phase = !version || suspended ? 'idle' : failure ? 'error' : !readyIndex ? 'indexing' : !options.query.trim() ? 'idle' : composing || !currentExecution ? 'searching' : 'ready'
  const response = phase === 'ready' ? currentExecution?.response ?? EMPTY_RESPONSE : EMPTY_RESPONSE
  const activeOccurrence = active?.key === queryKey && active.revision === readyIndex?.projection.revision
    ? response.occurrences.find(item => item.id === active.id) ?? null : null
  const updateOptions = useCallback((patch: Partial<SearchOptions>) => {
    setStoredOptions(previous => ({ owner, value: { ...(previous.owner === owner ? previous.value : DEFAULT_SEARCH_OPTIONS), ...patch } }))
  }, [owner])
  const setActiveOccurrence = useCallback((occurrence: SearchOccurrence | null) => {
    setActive(occurrence ? { key: queryKey, revision: readyIndex?.projection.revision ?? '', id: occurrence.id } : null)
  }, [queryKey, readyIndex])
  const moveOccurrence = useCallback((delta: number) => {
    const all = response.occurrences
    if (!all.length) return null
    const current = activeOccurrence ? all.findIndex(item => item.id === activeOccurrence.id) : delta > 0 ? -1 : 0
    const next = all[(current + delta + all.length) % all.length]
    setActiveOccurrence(next)
    return { occurrence: next, wrapped: current >= 0 && (current + delta < 0 || current + delta >= all.length) }
  }, [response, activeOccurrence, setActiveOccurrence])
  const saveHistory = useCallback((value: SearchHistory) => {
    setStoredHistory({ scope, value })
    writeSearchHistory(scope, value)
  }, [scope])
  const confirmQuery = useCallback((query = options.query) => saveHistory(confirmSearchHistory(history, query)), [history, options.query, saveHistory])
  const setHistoryMode = (mode: HistoryMode) => saveHistory({ mode, terms: mode === 'off' ? [] : history.terms })
  const removeHistory = (term?: string) => saveHistory({ ...history, terms: term === undefined ? [] : history.terms.filter(item => item !== term) })
  const finish = () => { updateOptions({ query: '' }); setActive(null) }

  return { options, updateOptions, queryKey, phase, error: failure, response, composing, setComposing, setSuspended,
    fallback: currentExecution?.fallback ?? false, failedFormulaIds: readyIndex?.projection.failedFormulaIds ?? [],
    activeOccurrence, setActiveOccurrence, moveOccurrence, finish, history, confirmQuery, setHistoryMode, removeHistory,
    retry: () => setRebuild(value => value + 1) }
}
export type PrdSearchSession = ReturnType<typeof usePrdSearch>
