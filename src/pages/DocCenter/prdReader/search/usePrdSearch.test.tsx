/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PrdAnnotation, PrdDocVersion } from '../data'
import { PrdSearchIndex } from './engine'
import type { ClientSearchResult } from './client'
import type { SearchOptions, SearchProjection } from './types'
import { usePrdSearch } from './usePrdSearch'
import { confirmSearchHistory, readSearchHistory, writeSearchHistory } from './history'

const version: PrdDocVersion = { id: 'v1', title: '文档', version: 'V1', productKey: 'doc', summary: '', author: '作者', status: 'published', changeKind: 'feature', createdAt: '2026-12-06', sections: [
  { id: 's1', title: '第一章', caption: '', blocks: [{ id: 'p1', type: 'p', text: '需求 管理' }] },
] }
const annotations: PrdAnnotation[] = []
class InlineClient {
  index = new PrdSearchIndex([])
  setProjection = vi.fn((projection: SearchProjection) => { this.index = new PrdSearchIndex(projection.entries) })
  search = vi.fn(async (options: SearchOptions): Promise<ClientSearchResult> => ({ response: this.index.search(options), fallback: false }))
  cancel = vi.fn()
  dispose = vi.fn()
}
function harness() {
  const clients: InlineClient[] = []
  const factory = () => { const client = new InlineClient(); clients.push(client); return client }
  const rendered = renderHook<ReturnType<typeof usePrdSearch>, { version: PrdDocVersion | null; annotations: PrdAnnotation[]; scope: string }>(props => usePrdSearch(props.version, props.annotations, props.scope, factory), {
    initialProps: { version, annotations, scope: 'alice' },
  })
  return { ...rendered, clients }
}
beforeEach(() => localStorage.clear())
afterEach(() => vi.useRealTimers())

describe('真实搜索会话', () => {
  it('输入防抖200ms，旧的短输入不会执行', async () => {
    const { result, clients } = harness()
    await waitFor(() => expect(result.current.phase).toBe('idle'))
    vi.useFakeTimers()
    act(() => result.current.updateOptions({ query: '需' }))
    await act(async () => { await vi.advanceTimersByTimeAsync(190) })
    act(() => result.current.updateOptions({ query: '需求' }))
    await act(async () => { await vi.advanceTimersByTimeAsync(199) })
    expect(clients[0].search.mock.calls.filter(([options]) => options.query)).toHaveLength(0)
    await act(async () => { await vi.advanceTimersByTimeAsync(1) })
    expect(result.current.phase).toBe('ready')
    expect(result.current.response.occurrenceTotal).toBe(1)
    expect(clients[0].search.mock.calls.filter(([options]) => options.query).map(([options]) => options.query)).toEqual(['需求'])
  })
  it('IME合成期间不查询，批注索引刷新也不能提前结束IME', async () => {
    const { result, clients, rerender } = harness()
    await waitFor(() => expect(result.current.phase).toBe('idle'))
    vi.useFakeTimers()
    act(() => { result.current.setComposing(true); result.current.updateOptions({ query: 'xu' }) })
    rerender({ version, annotations: [...annotations], scope: 'alice' })
    await act(async () => { await vi.advanceTimersByTimeAsync(500) })
    expect(result.current.composing).toBe(true)
    expect(clients.flatMap(client => client.search.mock.calls).filter(([options]) => options.query)).toHaveLength(0)
    act(() => { result.current.updateOptions({ query: '需求' }); result.current.setComposing(false) })
    await act(async () => { await vi.advanceTimersByTimeAsync(200) })
    expect(result.current.response.occurrenceTotal).toBe(1)
  })
  it('旧结果晚到也不能覆盖新查询', async () => {
    const { result, clients } = harness()
    await waitFor(() => expect(result.current.phase).toBe('idle'))
    vi.useFakeTimers()
    let resolveOld!: (result: ClientSearchResult) => void
    clients[0].search.mockImplementation(async options => options.query === '需求'
      ? new Promise<ClientSearchResult>(resolve => { resolveOld = resolve })
      : { response: clients[0].index.search(options), fallback: false })
    act(() => result.current.updateOptions({ query: '需求' }))
    await act(async () => { await vi.advanceTimersByTimeAsync(200) })
    const oldOptions = result.current.options
    act(() => result.current.updateOptions({ query: '管理' }))
    await act(async () => { await vi.advanceTimersByTimeAsync(200) })
    expect(result.current.response.occurrences[0].range.start).toBe(3)
    await act(async () => resolveOld({ response: clients[0].index.search(oldOptions), fallback: false }))
    expect(result.current.response.occurrences[0].range.start).toBe(3)
  })
  it('UI重渲染不重建索引；换账号立即清结果、查询和历史', async () => {
    const { result, clients, rerender } = harness()
    await waitFor(() => expect(result.current.phase).toBe('idle'))
    act(() => result.current.updateOptions({ query: '需求' }))
    await waitFor(() => expect(result.current.phase).toBe('ready'))
    expect(result.current.history.terms).toEqual([])
    act(() => result.current.confirmQuery())
    expect(result.current.history.terms).toEqual(['需求'])
    rerender({ version, annotations, scope: 'alice' })
    expect(clients).toHaveLength(1)
    rerender({ version, annotations, scope: 'bob' })
    expect(result.current.options.query).toBe('')
    expect(result.current.history.terms).toEqual([])
    expect(result.current.response.occurrenceTotal).toBe(0)
    expect(clients[0].dispose).toHaveBeenCalled()
  })
  it('失去文档读取资格后清空结果并释放Worker', async () => {
    const { result, clients, rerender } = harness()
    await waitFor(() => expect(result.current.phase).toBe('idle'))
    act(() => result.current.updateOptions({ query: '需求' }))
    await waitFor(() => expect(result.current.phase).toBe('ready'))
    rerender({ version: null, annotations, scope: 'alice' })
    expect(result.current.response.results).toEqual([])
    expect(clients[0].dispose).toHaveBeenCalled()
  })
})

describe('搜索历史', () => {
  it('只保存确认的词、去重、最近在前且最多20条', () => {
    let history = readSearchHistory('alice')
    for (let i = 0; i < 30; i++) history = confirmSearchHistory(history, `需求${i}`)
    history = confirmSearchHistory(history, '需求25')
    writeSearchHistory('alice', history)
    expect(readSearchHistory('alice').terms).toHaveLength(20)
    expect(readSearchHistory('alice').terms[0]).toBe('需求25')
    expect(new Set(readSearchHistory('alice').terms).size).toBe(20)
    expect(readSearchHistory('bob').terms).toEqual([])
  })
  it('仅会话模式和关闭模式不把词写入本机存储', () => {
    writeSearchHistory('alice', { terms: ['敏感查询'], mode: 'session' })
    expect(localStorage.getItem('mftb:prd:search-history:v1:alice')).not.toContain('敏感查询')
    expect(readSearchHistory('alice')).toEqual({ terms: [], mode: 'session' })
    expect(confirmSearchHistory({ terms: [], mode: 'off' }, '需求').terms).toEqual([])
  })
  it('拒绝损坏和超长的历史数据', () => {
    localStorage.setItem('mftb:prd:search-history:v1:alice', JSON.stringify({ terms: [null, 3, '需求', '需求', 'a'.repeat(513)], mode: 'device' }))
    expect(readSearchHistory('alice').terms).toEqual(['需求'])
    localStorage.setItem('mftb:prd:search-history:v1:alice', '{')
    expect(readSearchHistory('alice')).toEqual({ terms: [], mode: 'session' })
  })
})
