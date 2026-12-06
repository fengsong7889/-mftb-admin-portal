/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PrdSearchClient, type SearchWorkerPort } from './client'
import { DEFAULT_SEARCH_OPTIONS, emptySearchResponse, type SearchProjection, type SearchWorkerRequest, type SearchWorkerResponse } from './types'

class FakeWorker implements SearchWorkerPort {
  onmessage: SearchWorkerPort['onmessage'] = null
  onerror: SearchWorkerPort['onerror'] = null
  messages: SearchWorkerRequest[] = []
  terminated = false
  constructor(private readonly readyImmediately = true) {}
  postMessage(message: SearchWorkerRequest) {
    this.messages.push(message)
    if (message.type === 'index' && this.readyImmediately) this.deliver({ type: 'ready', revision: message.revision })
  }
  terminate() { this.terminated = true }
  deliver(data: SearchWorkerResponse) { this.onmessage?.(new MessageEvent('message', { data })) }
  answer() {
    const request = [...this.messages].reverse().find(message => message.type === 'search')
    if (request?.type === 'search') this.deliver({ type: 'result', revision: request.revision, sequence: request.sequence, response: emptySearchResponse() })
  }
}
const projection: SearchProjection = { revision: 'r1', failedFormulaIds: [], entries: [{ id: 'e1', groupId: 'g1', text: '需求管理', kind: 'body', field: 'text', title: '正文', path: [], sectionIndex: 0, order: 0,
  anchor: { versionId: 'v1', revision: 'r1', sectionId: 's1', targetKind: 'block', blockId: 'p1' } }] }
const clients: PrdSearchClient[] = []
function client(factory: () => SearchWorkerPort) { const instance = new PrdSearchClient(factory); clients.push(instance); instance.setProjection(projection); return instance }
afterEach(() => { clients.splice(0).forEach(instance => instance.dispose()); vi.useRealTimers() })

describe('搜索Worker生命周期', () => {
  it('普通查询复用已建立的索引', async () => {
    const workers: FakeWorker[] = []
    const instance = client(() => { const worker = new FakeWorker(); workers.push(worker); return worker })
    const first = instance.search({ ...DEFAULT_SEARCH_OPTIONS, query: '需求' })
    await Promise.resolve()
    workers[0].answer()
    await first
    const second = instance.search({ ...DEFAULT_SEARCH_OPTIONS, query: '管理' })
    await Promise.resolve()
    workers[0].answer()
    await second
    expect(workers).toHaveLength(1)
    expect(workers[0].messages.filter(message => message.type === 'index')).toHaveLength(1)
  })
  it('正则另建Worker，500ms后终止而非在主线程执行', async () => {
    vi.useFakeTimers()
    const workers: FakeWorker[] = []
    const instance = client(() => { const worker = new FakeWorker(); workers.push(worker); return worker })
    const result = instance.search({ ...DEFAULT_SEARCH_OPTIONS, mode: 'regex', query: '(a+)+$' }).catch(error => error)
    await Promise.resolve()
    expect(workers).toHaveLength(2)
    await vi.advanceTimersByTimeAsync(499)
    expect(workers[1].terminated).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect((await result).code).toBe('timeout')
    expect(workers[1].terminated).toBe(true)
    expect(workers[0].terminated).toBe(false)
  })
  it('新输入取消正在执行的旧查询，旧结果不能完成新请求', async () => {
    const workers: FakeWorker[] = []
    const instance = client(() => { const worker = new FakeWorker(); workers.push(worker); return worker })
    const first = instance.search({ ...DEFAULT_SEARCH_OPTIONS, query: '旧查询' }).catch(error => error)
    await Promise.resolve()
    const staleHandler = workers[0].onmessage
    const staleRequest = workers[0].messages.find(message => message.type === 'search')!
    const second = instance.search({ ...DEFAULT_SEARCH_OPTIONS, query: '新查询' })
    await Promise.resolve()
    expect((await first).code).toBe('cancelled')
    expect(workers[0].terminated).toBe(true)
    if (staleRequest.type === 'search') staleHandler?.(new MessageEvent('message', { data: { type: 'result', revision: 'r1', sequence: staleRequest.sequence, response: emptySearchResponse() } }))
    workers[1].answer()
    expect((await second).fallback).toBe(false)
  })
  it('切换修订或退出立即释放索引与两个Worker', async () => {
    const workers: FakeWorker[] = []
    const instance = client(() => { const worker = new FakeWorker(); workers.push(worker); return worker })
    const pending = instance.search({ ...DEFAULT_SEARCH_OPTIONS, query: '需求' }).catch(error => error)
    await Promise.resolve()
    instance.setProjection({ ...projection, revision: 'r2' })
    expect((await pending).code).toBe('cancelled')
    expect(workers[0].terminated).toBe(true)
    instance.dispose()
    expect(workers[1].terminated).toBe(true)
    await expect(instance.search({ ...DEFAULT_SEARCH_OPTIONS, query: '需求' })).rejects.toThrow('cancelled')
  })
  it('Worker不可用时基础搜索分片降级，并显式标记能力降级', async () => {
    const instance = client(() => { throw new Error('worker unavailable') })
    const result = await instance.search({ ...DEFAULT_SEARCH_OPTIONS, query: '需求' })
    expect(result.fallback).toBe(true)
    expect(result.response.occurrenceTotal).toBe(1)
    await expect(instance.search({ ...DEFAULT_SEARCH_OPTIONS, query: '需求', mode: 'regex' })).rejects.toThrow('regexUnavailable')
  })
  it('启动不回应会释放Worker而不是永久挂起', async () => {
    vi.useFakeTimers()
    const workers: FakeWorker[] = []
    const instance = client(() => { const worker = new FakeWorker(false); workers.push(worker); return worker })
    const pending = instance.search({ ...DEFAULT_SEARCH_OPTIONS, query: '需求' })
    await vi.advanceTimersByTimeAsync(5100)
    expect((await pending).fallback).toBe(true)
    expect(workers[0].terminated).toBe(true)
  })
})
