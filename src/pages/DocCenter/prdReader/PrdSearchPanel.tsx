/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Button, Empty, Input, Select, Spin, Switch, Tooltip, type InputRef } from 'antd'
import {
  ArrowDownOutlined, ArrowUpOutlined, CheckOutlined, CloseOutlined, CommentOutlined,
  DownOutlined, EyeOutlined, FileImageOutlined, FileTextOutlined, FilterOutlined, FontSizeOutlined,
  FunctionOutlined, HistoryOutlined, InfoCircleOutlined, OrderedListOutlined,
  QuestionCircleOutlined, RightOutlined, SearchOutlined, TableOutlined,
} from '@ant-design/icons'
import HelpPopover from '@/components/HelpPopover'
import type { PrdSection } from './data'
import type { PrdSearchSession } from './search/usePrdSearch'
import { SEARCH_KINDS, type SearchErrorCode, type SearchField, type SearchFieldMatch, type SearchKind, type SearchOccurrence, type SearchResult, type SearchSort } from './search/types'
import { PrdSearchHighlightedText } from './search/PrdSearchHighlight'
import { searchSnippet } from './search/matching'
import type { HistoryMode } from './search/history'

type SearchScope = 'all' | 'current' | 'range'
const KIND_META: Record<SearchKind, { label: string; icon: ReactNode; tone: string }> = {
  title: { label: '標題', icon: <FontSizeOutlined />, tone: 'info' },
  body: { label: '段落', icon: <FileTextOutlined />, tone: 'neutral' },
  list: { label: '列表', icon: <OrderedListOutlined />, tone: 'info' },
  quote: { label: '引用', icon: <RightOutlined />, tone: 'warning' },
  table: { label: '表格', icon: <TableOutlined />, tone: 'success' },
  formula: { label: '公式', icon: <FunctionOutlined />, tone: 'purple' },
  image: { label: '圖片', icon: <FileImageOutlined />, tone: 'warning' },
  annotation: { label: '批注', icon: <CommentOutlined />, tone: 'purple' },
}
const FIELD_LABELS: Record<SearchField, string> = {
  documentTitle: '文檔標題', sectionTitle: '章節標題', text: '原文', cell: '表格單元格', caption: '圖片說明', alt: '替代文字',
  figureCaption: '章節配圖說明', figureAlt: '配圖替代文字', latex: 'LaTeX 源碼', mathText: '公式顯示文字', comment: '批注', reply: '回覆',
}
const ERRORS: Record<SearchErrorCode, string> = {
  syntax: '請檢查引號、括號及搜尋語法是否完整。', queryTooLong: '搜尋內容不能超過512個字元。', tooComplex: '搜尋條件過於複雜，請減少分組或關鍵詞。',
  wildcardOnly: '請在通配符之外至少輸入一個文字。', positiveTermRequired: '每個 OR 分支都需要至少一個正向搜尋詞。',
  timeout: '搜尋時間過長，請縮小範圍或簡化表達式。', regexUnavailable: '此瀏覽器無法啟用隔離的正則搜尋，請使用普通模式。',
  workerUnavailable: '搜尋索引暫時無法使用，請重試。', cancelled: '搜尋已取消。',
}
function ResultSnippet({ field, activeId }: { field: SearchFieldMatch; activeId?: string }) {
  const ranges = useMemo(() => field.ranges.map(range => ({ ...range, hitId: `${field.entry.id}:${range.start}:${range.end}`, current: `${field.entry.id}:${range.start}:${range.end}` === activeId })), [field, activeId])
  const range = ranges.find(item => item.current) ?? ranges[0]
  const snippet = useMemo(() => searchSnippet(field.entry.text, range), [field.entry.text, range])
  const method = range.method === 'fuzzyPinyin' ? '近似拼音' : range.method === 'pinyin' ? '拼音首字母' : range.method === 'tokens' ? '分詞匹配' : null
  return <span className="prdr-search__field">
    <span className="prdr-search__field-label">{FIELD_LABELS[field.entry.field]} · {ranges.length} 處{method ? ` · ${method}` : ''}</span>
    <span className="prdr-search__snippet">{snippet.prefix ? '…' : ''}<PrdSearchHighlightedText text={snippet.text} offset={snippet.offset} ranges={ranges} />{snippet.suffix ? '…' : ''}</span>
  </span>
}

interface PrdSearchPanelProps {
  active: boolean
  focusRequest: number
  session: PrdSearchSession
  sections: Pick<PrdSection, 'id' | 'title'>[]
  currentSectionId: string
  annotationsStatus: 'loading' | 'ready' | 'error'
  offline: boolean
  previewAllowed: boolean
  onClose: () => void
  onFinish: () => void
  onCommit: (occurrence: SearchOccurrence) => void
  onPreview: (occurrence: SearchOccurrence | null) => void
  onMoveOccurrence: (delta: number) => void
  onNativeFind: () => void
}
export default function PrdSearchPanel({ active, focusRequest, session, sections, currentSectionId, annotationsStatus, offline, previewAllowed, onClose, onFinish, onCommit, onPreview, onMoveOccurrence, onNativeFind }: PrdSearchPanelProps) {
  const { options, updateOptions, phase, response, queryKey, composing, setComposing, setSuspended, history, confirmQuery, setActiveOccurrence, activeOccurrence } = session
  const inputRef = useRef<InputRef>(null)
  const resultsRef = useRef<HTMLDivElement>(null)
  const moveFocusRef = useRef(false)
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pendingConfirm = useRef<{ key: string; previous: boolean } | null>(null)
  const previewAction = useRef(onPreview)
  const canPreview = useRef(previewAllowed)
  const listId = useId()
  const [advanced, setAdvanced] = useState(false)
  const [hoverEnabled, setHoverEnabled] = useState(true)
  const [docScope, setDocScope] = useState<'current' | 'cross'>('current')
  const [crossResults, setCrossResults] = useState<{ items: Array<{ versionKey: string; productName: string; version: string; sectionTitle: string; type: string; snippet: string; anchorJson: string; revision: string }>; hasMore: boolean; indexState: string } | null>(null)
  const [crossLoading, setCrossLoading] = useState(false)
  const [scope, setScope] = useState<SearchScope>('all')
  const [lockedSection, setLockedSection] = useState(currentSectionId)
  const [rangeStart, setRangeStart] = useState(sections[0]?.id ?? '')
  const [rangeEnd, setRangeEnd] = useState(sections[sections.length - 1]?.id ?? '')
  const [historyOpen, setHistoryOpen] = useState(false)
  const [visibleCount, setVisibleCount] = useState(50)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [previewId, setPreviewId] = useState<string | null>(null)
  const from = sections.findIndex(section => section.id === rangeStart)
  const to = sections.findIndex(section => section.id === rangeEnd)
  const invalidRange = scope === 'range' && (from < 0 || to < from)
  const sectionIds = useMemo(() => scope === 'all' ? [] : scope === 'current' ? [lockedSection] : invalidRange ? [] : sections.slice(from, to + 1).map(section => section.id), [scope, lockedSection, invalidRange, from, to, sections])
  const chapterOptions = useMemo(() => sections.map((section, index) => ({ value: section.id, label: `${index + 1}. ${section.title}` })), [sections])
  const lockedTitle = sections.find(section => section.id === lockedSection)?.title ?? ''
  const regexMode = options.mode === 'regex'
  const results = response.results
  const showResults = phase === 'ready' && !invalidRange
  const activeIndex = Math.max(0, results.findIndex(item => item.id === selectedId))
  const activeResult = results[activeIndex]
  const matchingHistory = history.terms.filter(term => !options.query || term.toLowerCase().includes(options.query.toLowerCase()))
  const clearPreview = useCallback(() => {
    if (hoverTimer.current) clearTimeout(hoverTimer.current)
    setPreviewId(null)
    previewAction.current(null)
  }, [])
  useLayoutEffect(() => { previewAction.current = onPreview; canPreview.current = previewAllowed }, [onPreview, previewAllowed])
  useEffect(() => { if (active) inputRef.current?.focus({ preventScroll: true }) }, [active, focusRequest])
  useEffect(() => {
    setSuspended(invalidRange)
    if (JSON.stringify(options.sectionIds) !== JSON.stringify(sectionIds)) updateOptions({ sectionIds })
  }, [invalidRange, sectionIds, options.sectionIds, updateOptions, setSuspended])
  useEffect(() => { setVisibleCount(50); setSelectedId(null); clearPreview() }, [queryKey, clearPreview])
  useEffect(() => {
    if (!active) { setHistoryOpen(false); clearPreview() }
    return clearPreview
  }, [active, clearPreview])
  useEffect(() => {
    if (!previewAllowed) clearPreview()
  }, [previewAllowed, clearPreview])
  useEffect(() => {
    if (!activeOccurrence) return
    setSelectedId(activeOccurrence.resultId)
    const index = results.findIndex(item => item.id === activeOccurrence.resultId)
    if (index >= 0) setVisibleCount(count => Math.max(count, Math.ceil((index + 1) / 50) * 50))
  }, [activeOccurrence, results])

  const firstOccurrence = useCallback((item?: SearchResult) => item ? response.occurrences.find(occurrence => occurrence.resultId === item.id) : undefined, [response.occurrences])
  const handleConfirm = useCallback((item?: SearchResult) => {
    const occurrence = firstOccurrence(item)
    if (!occurrence || phase !== 'ready') return
    clearPreview()
    setSelectedId(item!.id)
    setActiveOccurrence(occurrence)
    confirmQuery()
    setHistoryOpen(false)
    onCommit(occurrence)
  }, [firstOccurrence, phase, clearPreview, setActiveOccurrence, confirmQuery, onCommit])
  useEffect(() => {
    const pending = pendingConfirm.current
    if (!pending) return
    if (pending.key !== queryKey || phase === 'error') { pendingConfirm.current = null; return }
    if (phase !== 'ready') return
    pendingConfirm.current = null
    if (pending.previous) { confirmQuery(); onMoveOccurrence(-1) }
    else handleConfirm(activeResult)
  }, [queryKey, phase, handleConfirm, activeResult, confirmQuery, onMoveOccurrence])
  const handleMove = (delta: number, moveFocus = false) => {
    if (!showResults || !results.length) return
    moveFocusRef.current = moveFocus
    const index = (activeIndex + delta + results.length) % results.length
    setSelectedId(results[index].id)
    setVisibleCount(count => Math.max(count, Math.ceil((index + 1) / 50) * 50))
    setHistoryOpen(false)
  }
  useEffect(() => {
    if (!active || !selectedId) return
    const row = resultsRef.current?.querySelector<HTMLElement>('[data-selected="true"]')
    if (moveFocusRef.current) { row?.querySelector<HTMLButtonElement>('[data-search-result]')?.focus({ preventScroll: true }); moveFocusRef.current = false }
    row?.scrollIntoView({ block: 'nearest', behavior: 'auto' })
  }, [active, selectedId, visibleCount])
  const handlePreview = (item: SearchResult | null, immediate = false) => {
    if (hoverTimer.current) clearTimeout(hoverTimer.current)
    if (!item) { hoverTimer.current = setTimeout(clearPreview, immediate ? 0 : 120); return }
    if (!hoverEnabled && !immediate) return
    const occurrence = firstOccurrence(item)
    if (!occurrence) return
    hoverTimer.current = setTimeout(() => {
      if (!canPreview.current || !window.getSelection()?.isCollapsed) return
      setPreviewId(item.id)
      previewAction.current(occurrence)
    }, immediate ? 0 : 300)
  }
  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.nativeEvent.isComposing || composing || event.defaultPrevented) return
    const target = event.target as HTMLElement
    if (event.key === 'Escape') {
      event.preventDefault(); event.stopPropagation()
      if (historyOpen && matchingHistory.length) setHistoryOpen(false)
      else if (advanced) setAdvanced(false)
      else if (previewId) clearPreview()
      else onFinish()
      return
    }
    if (target !== inputRef.current?.input && !target.closest('[data-search-result]')) return
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault(); event.stopPropagation()
      handleMove(event.key === 'ArrowDown' ? 1 : -1, target !== inputRef.current?.input)
    } else if (event.key === 'Enter' && target === inputRef.current?.input) {
      event.preventDefault(); event.stopPropagation()
      if (phase === 'indexing' || phase === 'searching') pendingConfirm.current = { key: queryKey, previous: event.shiftKey }
      else if (event.shiftKey) { confirmQuery(); onMoveOccurrence(-1) }
      else handleConfirm(activeResult)
    }
  }
  const clearFilters = () => { setScope('all'); updateOptions({ kinds: [], sectionIds: [] }) }
  const matchIndex = response.occurrences.findIndex(item => item.id === activeOccurrence?.id)

  return <section className="prdr-search" hidden={!active} aria-label="文檔全文搜尋" onKeyDown={handleKeyDown}>
    <div className="prdr-search__controls">
      <div className="prdr-search__input-wrap" onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setHistoryOpen(false) }}>
        <Input ref={inputRef} size="large" value={options.query} maxLength={512} allowClear prefix={<SearchOutlined />} placeholder='搜尋全文，或輸入 "精確短語"'
          aria-label="搜尋文檔內容" aria-controls={listId} onChange={event => { updateOptions({ query: event.target.value }); setHistoryOpen(true) }} onFocus={() => setHistoryOpen(true)}
          onCompositionStart={() => setComposing(true)} onCompositionEnd={() => setComposing(false)} />
        {historyOpen && matchingHistory.length > 0 && <div className="prdr-search__history" aria-label="最近搜尋歷史">
          <div className="prdr-tools__row"><span><HistoryOutlined /> 最近搜尋</span><Button type="text" size="small" onClick={() => session.removeHistory()}>清空</Button></div>
          {matchingHistory.map(term => <div className="prdr-search__history-row" key={term}>
            <button type="button" onClick={() => { updateOptions({ query: term }); confirmQuery(term); inputRef.current?.focus({ preventScroll: true }); setHistoryOpen(false) }}>{term}</button>
            <button type="button" aria-label={`刪除搜尋記錄：${term}`} onClick={() => session.removeHistory(term)}><CloseOutlined /></button>
          </div>)}
        </div>}
      </div>
      <div className="prdr-tools__row">
        <div className="prdr-tools__segments" aria-label="搜尋模式"><button type="button" aria-pressed={!regexMode} onClick={() => updateOptions({ mode: 'plain' })}>普通</button><button type="button" aria-pressed={regexMode} onClick={() => updateOptions({ mode: 'regex' })}><span className="prdr-search__regex">.*</span> 正則</button></div>
        <div className="prdr-tools__inline"><Button size="small" type="text" icon={<FilterOutlined />} aria-expanded={advanced} onClick={() => setAdvanced(value => !value)}>進階 <DownOutlined className={advanced ? 'prdr-tools__rotate' : ''} /></Button>
          <HelpPopover title="搜尋語法" ariaLabel="查看搜尋語法說明" placement="bottomRight" width={260} content={<div className="prdr-search__syntax"><p><code>"需求管理"</code> 精確短語，保留空格與標點。</p><p><code>需求 權限 -廢棄</code> 同一內容單元內同時包含並排除。</p><p><code>需求 OR 權限</code> 任一詞命中，括號可分組。</p><p><code>需求*管理</code> 通配符；? 代表一個字元。</p><p><code>xqgl</code> 拼音首字母；至少4個字母可容錯一次。</p><p>正則單獨解析。捕獲組不增加次數，零長度匹配不導航；500ms逾時自動終止。</p></div>}><button className="prdr-tools__icon-button" type="button" aria-label="查看搜尋語法說明"><QuestionCircleOutlined /></button></HelpPopover>
        </div>
      </div>
      <div className="prdr-search__scope"><span className="prdr-tools__label">章節範圍</span><Select<SearchScope> aria-label="搜尋章節範圍" value={scope} onChange={value => { setScope(value); if (value === 'current') setLockedSection(currentSectionId) }} options={[{ value: 'all', label: '全文' }, { value: 'current', label: '目前章節' }, { value: 'range', label: '指定章節區間' }]} /></div>
      {scope === 'current' && <div className="prdr-search__locked-scope"><span>{lockedTitle}</span><Button type="text" size="small" onClick={() => setLockedSection(currentSectionId)}>改為目前章節</Button></div>}
      {scope === 'range' && <div className="prdr-search__range"><Select aria-label="起始章節" value={rangeStart} onChange={setRangeStart} options={chapterOptions} /><span>至</span><Select aria-label="結束章節" value={rangeEnd} onChange={setRangeEnd} options={chapterOptions} /></div>}
      {invalidRange && <div className="prdr-tools__notice prdr-tools__notice--error" role="alert">起始章節不能晚於結束章節。</div>}
      <div className="prdr-search__types" aria-label="搜尋內容類型"><button type="button" aria-pressed={!options.kinds.length} onClick={() => updateOptions({ kinds: [] })}>全部</button>{SEARCH_KINDS.map(kind => <button key={kind} type="button" aria-pressed={options.kinds.includes(kind)} onClick={() => updateOptions({ kinds: options.kinds.includes(kind) ? options.kinds.filter(item => item !== kind) : [...options.kinds, kind] })}>{KIND_META[kind].icon}{KIND_META[kind].label}</button>)}</div>
      {(scope !== 'all' || options.kinds.length > 0) && <Button type="text" size="small" icon={<CloseOutlined />} onClick={clearFilters}>清除章節與類型篩選</Button>}
      {advanced && <div className="prdr-search__advanced">
        <div className="prdr-tools__row"><span>搜尋範圍</span><div className="prdr-tools__segments" aria-label="搜尋文档范围"><button type="button" aria-pressed={docScope === 'current'} onClick={() => setDocScope('current')}>目前文檔</button><button type="button" aria-pressed={docScope === 'cross'} onClick={() => setDocScope('cross')}>跨文檔</button></div></div>
        <label className="prdr-tools__row"><span>區分大小寫 <small>Aa</small></span><Switch size="small" checkedChildren="開啟" unCheckedChildren="關閉" checked={options.caseSensitive} onChange={value => updateOptions({ caseSensitive: value })} /></label>
        <label className="prdr-tools__row"><span>中文分詞與拼音容錯</span><Switch size="small" checkedChildren="開啟" unCheckedChildren="關閉" disabled={regexMode} checked={!regexMode && options.fuzzy} onChange={value => updateOptions({ fuzzy: value })} /></label>
        <label className="prdr-tools__row"><span>懸停預覽</span><Switch size="small" checkedChildren="開啟" unCheckedChildren="關閉" checked={hoverEnabled} onChange={value => { setHoverEnabled(value); clearPreview() }} /></label>
        <div className="prdr-tools__row"><span>搜尋記憶</span><Select<HistoryMode> aria-label="搜尋歷史儲存方式" value={history.mode} onChange={session.setHistoryMode} options={[{ value: 'device', label: '記住最近20條' }, { value: 'session', label: '僅本次工作階段' }, { value: 'off', label: '不記錄' }]} /></div>
        <p>歷史按帳號隔離；敏感查詢請選擇僅本次工作階段。只記錄已確認的搜尋，不儲存正文與結果片段。</p>
        <Button type="text" size="small" onClick={onNativeFind}>使用瀏覽器原生查找（僅目前呈現內容）</Button>
      </div>}
    </div>
    <div className="prdr-search__content" ref={resultsRef}>
      {docScope === 'cross' && <div className="prdr-search__cross-mode">
        {crossLoading && <div className="prdr-search__state" role="status"><Spin /><h3>正在搜尋跨文檔索引</h3></div>}
        {!crossLoading && !crossResults && <div className="prdr-search__state"><p>輸入關鍵詞後按 Enter 搜尋所有已授權文檔的生效版本。</p></div>}
        {!crossLoading && crossResults && <>
          <div className="prdr-search__summary"><div aria-live="polite"><strong>{crossResults.items.length}</strong> 項結果 · 索引狀態：{crossResults.indexState}</div></div>
          <div className="prdr-search__result-list">
            {crossResults.items.map((item, idx) => <div key={`${item.versionKey}:${idx}`} className="prdr-search__result">
              <button type="button" data-search-result="" onClick={() => { try { const anchor = JSON.parse(item.anchorJson); window.location.hash = `/doc-prd-library/read?id=${encodeURIComponent(item.versionKey)}&section=${encodeURIComponent(anchor.sectionId ?? '')}&block=${encodeURIComponent(anchor.blockId ?? '')}` } catch { /* 索引过期时不跳转 */ } }}>
                <span className="prdr-search__result-top"><span className="prdr-search__kind prdr-search__kind--info">{item.type}</span><span className="prdr-search__count">{item.productName} · {item.version}</span></span>
                <span className="prdr-search__path">{item.sectionTitle}</span>
                <span className="prdr-search__snippet">{item.snippet}</span>
              </button>
            </div>)}
            {!crossResults.items.length && <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="跨文檔搜尋沒有結果" />}
            {crossResults.hasMore && <Button block>還有更多結果</Button>}
          </div>
        </>}
      </div>}
      {docScope === 'current' && <>
      {offline && <div className="prdr-tools__notice" role="status">目前為離線內容，結果不代表文檔庫最新版本。</div>}
      {annotationsStatus !== 'ready' && <div className="prdr-tools__notice" role="status">{annotationsStatus === 'loading' ? '批注仍在載入；正文可先搜尋。' : '批注載入失敗；目前僅包含已載入的正文，結果不完整。'}</div>}
      {session.fallback && <div className="prdr-tools__notice" role="status">搜尋已降級為基礎文字匹配；中文分詞、拼音與正則暫不可用。</div>}
      {session.failedFormulaIds.length > 0 && <div className="prdr-tools__notice" role="status">{session.failedFormulaIds.length} 個公式無法解析顯示文字，仍可搜尋 LaTeX 源碼。</div>}
      {phase === 'idle' && !options.query.trim() && <div className="prdr-search__welcome"><span className="prdr-search__welcome-icon"><SearchOutlined /></span><h3>在文檔中，快速找到答案</h3><p>標題、正文、表格、公式、圖片說明與批注，一處查找。</p><div className="prdr-search__tips"><span><kbd>⌘ / Ctrl</kbd> + <kbd>F</kbd> 開啟搜尋</span><span><kbd>↑</kbd><kbd>↓</kbd> 選擇 · <kbd>Enter</kbd> 跳轉</span></div></div>}
      {(phase === 'indexing' || phase === 'searching') && <div className="prdr-search__state" role="status"><Spin /><h3>{phase === 'indexing' ? '正在建立全文索引' : '正在搜尋'}</h3><p>可繼續輸入；只呈現最新查詢的結果。</p></div>}
      {phase === 'error' && <div className="prdr-search__state" role="alert"><InfoCircleOutlined className="prdr-search__state-icon" /><h3>搜尋未完成</h3><p>{ERRORS[session.error ?? 'workerUnavailable']}</p><Button onClick={session.retry}>重試搜尋</Button></div>}
      {showResults && <>
        {response.truncated && <div className="prdr-tools__notice" role="status">結果已截斷，最多導航10000處；顯示數量為下限，請縮小範圍。</div>}
        {response.zeroWidthSkipped > 0 && <div className="prdr-tools__notice">已略過 {response.zeroWidthSkipped} 個零長度匹配。</div>}
        <div className="prdr-search__summary"><div aria-live="polite"><strong>{response.groupTotal}</strong> 項 · <strong>{response.occurrenceTotal}</strong> 處</div><Select<SearchSort> size="small" aria-label="搜尋結果排序" value={options.sort} onChange={value => updateOptions({ sort: value })} options={[{ value: 'chapter', label: '章節順序' }, { value: 'relevance', label: '匹配度' }, { value: 'type', label: '類型分組' }, { value: 'count', label: '出現次數' }]} /></div>
        <div className="prdr-search__result-list" id={listId} aria-label="全文搜尋結果">
          {!results.length && <div className="prdr-search__state"><Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="找不到符合條件的內容" /><p>試試較短的關鍵詞，或放寬搜尋範圍。</p><Button onClick={clearFilters}>清除篩選</Button></div>}
          {results.slice(0, visibleCount).map((item, index) => {
            const meta = KIND_META[item.kind]
            const occurrence = firstOccurrence(item)
            return <div key={item.id} className={`prdr-search__result${item.id === activeResult?.id ? ' is-selected' : ''}${previewId === item.id ? ' is-preview' : ''}`} data-selected={item.id === activeResult?.id} onMouseEnter={() => handlePreview(item)} onMouseLeave={() => handlePreview(null)}>
              {options.sort === 'type' && (index === 0 || results[index - 1].kind !== item.kind) && <div className="prdr-search__group">{meta.label}</div>}
              <button type="button" data-search-result="" aria-pressed={activeOccurrence?.resultId === item.id} onFocus={() => setSelectedId(item.id)} onClick={() => handleConfirm(item)}>
                <span className="prdr-search__result-top"><span className={`prdr-search__kind prdr-search__kind--${meta.tone}`}>{meta.icon}{meta.label}</span><span className="prdr-search__count">本項 {item.count} / 全文 {response.truncated ? '≥' : ''}{response.fullTextTotal}</span></span>
                <span className="prdr-search__path">{item.path.join(' › ')}</span><span className="prdr-search__result-title">{item.title}</span>
                {item.fields.map(field => <ResultSnippet key={field.entry.id} field={field} activeId={activeOccurrence?.id} />)}
                <span className="prdr-search__result-foot"><span>{item.kind === 'table' ? `第 ${(occurrence?.anchor.row ?? 0) + 1} 列 · 第 ${(occurrence?.anchor.col ?? 0) + 1} 欄` : FIELD_LABELS[occurrence?.field ?? 'text']}</span>{activeOccurrence?.resultId === item.id ? <span><CheckOutlined /> 目前位置</span> : <RightOutlined />}</span>
              </button>
              <Button className="prdr-search__preview-button" type="text" size="small" icon={<EyeOutlined />} disabled={!previewAllowed} onClick={() => previewId === item.id ? clearPreview() : handlePreview(item, true)}>{previewId === item.id ? '結束預覽' : '預覽'}</Button>
            </div>
          })}
        </div>
        {results.length > visibleCount && <Button block className="prdr-search__more" onClick={() => setVisibleCount(count => count + 50)}>還有 {results.length - visibleCount} 項 · 再顯示50項 <DownOutlined /></Button>}
        {visibleCount > 50 && <Button block type="text" onClick={() => { setVisibleCount(50); setSelectedId(results[0]?.id ?? null) }}>收起至前50項</Button>}
      </>}
      </>}
    </div>
    {docScope === 'current' && !!options.query.trim() && <div className="prdr-search__footer"><div className="prdr-tools__row"><span>{matchIndex + 1} / {response.occurrenceTotal} <small>處命中</small></span><div className="prdr-tools__inline"><Tooltip title="上一處命中"><Button size="small" disabled={!showResults || !response.occurrenceTotal} aria-label="上一處命中" icon={<ArrowUpOutlined />} onClick={() => { confirmQuery(); onMoveOccurrence(-1) }} /></Tooltip><Tooltip title="下一處命中"><Button size="small" disabled={!showResults || !response.occurrenceTotal} aria-label="下一處命中" icon={<ArrowDownOutlined />} onClick={() => { confirmQuery(); onMoveOccurrence(1) }} /></Tooltip></div></div><div className="prdr-search__feedback" aria-live="polite">{previewId ? '預覽中 · 不儲存閱讀位置，點擊結果才正式跳轉。' : '上下命中按正文順序導航，不受結果排序影響。'}</div><div className="prdr-tools__row"><Button size="small" type="text" onClick={onClose}>收起面板，保留高亮</Button><Button size="small" type="text" onClick={onFinish}>結束搜尋</Button></div></div>}
  </section>
}
