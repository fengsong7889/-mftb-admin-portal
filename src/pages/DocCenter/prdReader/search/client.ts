/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { PrdSearchIndex } from './engine'
import {
  emptySearchResponse, MAX_SEARCH_MATCHES, PrdSearchError, REGEX_TIMEOUT_MS, SEARCH_KINDS,
  type SearchOptions, type SearchProjection, type SearchResponse, type SearchWorkerRequest, type SearchWorkerResponse,
} from './types'

export interface SearchWorkerPort {
  onmessage: ((event: MessageEvent<SearchWorkerResponse>) => void) | null
  onerror: ((event: ErrorEvent) => void) | null
  postMessage: (message: SearchWorkerRequest) => void
  terminate: () => void
}
interface Pending {
  sequence: number
  resolve: (response: SearchResponse) => void
  reject: (error: PrdSearchError) => void
  timer: ReturnType<typeof setTimeout>
}
interface Slot {
  worker: SearchWorkerPort
  ready: Promise<void>
  resolveReady: () => void
  rejectReady: (error: PrdSearchError) => void
  pending: Pending | null
  timer: ReturnType<typeof setTimeout>
}
export interface ClientSearchResult { response: SearchResponse; fallback: boolean }
const defaultWorkerFactory = (): SearchWorkerPort => new Worker(new URL('./prdSearch.worker.ts', import.meta.url), { type: 'module' })

/** 每个阅读会话拥有自己的 Worker；注销或切换权限作用域时直接 dispose，不共享正文缓存。 */
export class PrdSearchClient {
  private projection: SearchProjection = { revision: '', entries: [], failedFormulaIds: [] }
  private normal: Slot | null = null
  private regex: Slot | null = null
  private sequence = 0
  private disposed = false
  private normalUnavailable = false
  constructor(private readonly createWorker = defaultWorkerFactory) {}

  setProjection(projection: SearchProjection): void {
    this.cancel()
    this.destroy('plain')
    this.destroy('regex')
    this.projection = projection
    this.disposed = false
    this.normalUnavailable = false
    try { this.getSlot('plain') } catch { this.normalUnavailable = true }
  }
  cancel(): void {
    this.sequence++
    // 正在计算时终止而不是仅丢弃消息，防止旧重查询堵住后续查询。
    if (this.normal?.pending) this.destroy('plain')
    if (this.regex?.pending) this.destroy('regex')
  }
  dispose(): void {
    this.cancel()
    this.destroy('plain')
    this.destroy('regex')
    this.projection = { revision: '', entries: [], failedFormulaIds: [] }
    this.disposed = true
  }
  private destroy(mode: SearchOptions['mode'], error = new PrdSearchError('cancelled')): void {
    const slot = mode === 'plain' ? this.normal : this.regex
    if (!slot) return
    if (mode === 'plain') this.normal = null
    else this.regex = null
    clearTimeout(slot.timer)
    if (slot.pending) { clearTimeout(slot.pending.timer); slot.pending.reject(error); slot.pending = null }
    slot.rejectReady(error)
    slot.worker.onmessage = null
    slot.worker.onerror = null
    slot.worker.terminate()
  }
  private getSlot(mode: SearchOptions['mode']): Slot {
    const existing = mode === 'plain' ? this.normal : this.regex
    if (existing) return existing
    const worker = this.createWorker()
    let resolveReady!: () => void
    let rejectReady!: (error: PrdSearchError) => void
    const ready = new Promise<void>((resolve, reject) => { resolveReady = resolve; rejectReady = reject })
    // 预热尚未被 query 等待时也必须吸收启动失败，后续 await 仍可得到同一拒绝。
    void ready.catch(() => {})
    const slot: Slot = { worker, ready, resolveReady, rejectReady, pending: null,
      timer: setTimeout(() => this.destroy(mode, new PrdSearchError('workerUnavailable')), 5000) }
    if (mode === 'plain') this.normal = slot
    else this.regex = slot
    worker.onmessage = event => {
      const data = event.data
      if (data.revision !== this.projection.revision) return
      if (data.type === 'ready') { clearTimeout(slot.timer); resolveReady(); return }
      const pending = slot.pending
      if (!pending || data.sequence !== pending.sequence || data.sequence !== this.sequence) return
      clearTimeout(pending.timer)
      slot.pending = null
      if (data.type === 'result') pending.resolve(data.response)
      else pending.reject(new PrdSearchError(data.code, data.position))
    }
    worker.onerror = () => this.destroy(mode, new PrdSearchError('workerUnavailable'))
    try { worker.postMessage({ type: 'index', revision: this.projection.revision, entries: this.projection.entries }) }
    catch { this.destroy(mode, new PrdSearchError('workerUnavailable')); throw new PrdSearchError('workerUnavailable') }
    return slot
  }
  async search(options: SearchOptions): Promise<ClientSearchResult> {
    this.cancel()
    const sequence = this.sequence
    if (this.disposed) throw new PrdSearchError('cancelled')
    if (!options.query.trim()) return { response: emptySearchResponse(), fallback: false }
    try {
      if (this.normalUnavailable && options.mode === 'plain') return await this.fallback(options, sequence)
      const slot = this.getSlot(options.mode)
      await slot.ready
      this.assertCurrent(sequence)
      const response = await new Promise<SearchResponse>((resolve, reject) => {
        const timer = setTimeout(() => this.destroy(options.mode, new PrdSearchError('timeout')),
          options.mode === 'regex' ? REGEX_TIMEOUT_MS : 6000)
        slot.pending = { sequence, timer, resolve, reject }
        try { slot.worker.postMessage({ type: 'search', revision: this.projection.revision, sequence, options }) }
        catch { this.destroy(options.mode, new PrdSearchError('workerUnavailable')) }
      })
      this.assertCurrent(sequence)
      return { response, fallback: false }
    } catch (error) {
      this.assertCurrent(sequence)
      if (error instanceof PrdSearchError && error.code !== 'workerUnavailable') throw error
      if (options.mode === 'regex') throw new PrdSearchError('regexUnavailable')
      this.normalUnavailable = true
      return this.fallback(options, sequence)
    }
  }
  private assertCurrent(sequence: number): void {
    if (this.disposed || sequence !== this.sequence) throw new PrdSearchError('cancelled')
  }
  private async fallback(options: SearchOptions, sequence: number): Promise<ClientSearchResult> {
    if (options.mode === 'regex') throw new PrdSearchError('regexUnavailable')
    // 主线程仅执行基础匹配并分片让出事件循环；返回 fallback 标志，界面必须说明拼音暂停。
    const combined = emptySearchResponse()
    const groups = new Map<string, SearchResponse['results'][number]>()
    const entries = this.projection.entries
    for (let start = 0; start < entries.length; start += 8) {
      await new Promise<void>(resolve => setTimeout(resolve, 0))
      this.assertCurrent(sequence)
      const part = new PrdSearchIndex(entries.slice(start, start + 8)).search({ ...options, fuzzy: false }, { timeBudgetMs: 50 })
      combined.fullTextTotal += part.fullTextTotal
      combined.truncated ||= part.truncated || combined.fullTextTotal > MAX_SEARCH_MATCHES
      const available = MAX_SEARCH_MATCHES - combined.occurrences.length
      const occurrences = part.occurrences.slice(0, available)
      const allowed = new Set(occurrences.map(occurrence => occurrence.id))
      combined.occurrences.push(...occurrences)
      combined.truncated ||= part.occurrences.length > available
      for (const result of part.results) {
        const fields = result.fields.map(field => ({ ...field, ranges: field.ranges.filter(range => allowed.has(`${field.entry.id}:${range.start}:${range.end}`)) })).filter(field => field.ranges.length)
        if (!fields.length) continue
        const count = fields.reduce((sum, field) => sum + field.ranges.length, 0)
        const existing = groups.get(result.id)
        if (existing) { existing.fields.push(...fields); existing.count += count; existing.score = Math.max(existing.score, result.score) }
        else groups.set(result.id, { ...result, fields, count })
      }
    }
    combined.fullTextTotal = Math.min(MAX_SEARCH_MATCHES, combined.fullTextTotal)
    combined.results = [...groups.values()].sort((a, b) => {
      if (options.sort === 'count') return b.count - a.count || a.order - b.order
      if (options.sort === 'type') return SEARCH_KINDS.indexOf(a.kind) - SEARCH_KINDS.indexOf(b.kind) || a.order - b.order
      if (options.sort === 'relevance') return b.score - a.score || a.order - b.order
      return a.order - b.order
    })
    combined.groupTotal = combined.results.length
    combined.occurrenceTotal = combined.occurrences.length
    return { response: combined, fallback: true }
  }
}
