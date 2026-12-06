/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { useState } from 'react'
import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { PrdDocVersion } from './data'
import type { ReaderPage } from './prdPaginate'
import { useReaderNavigation } from './useReaderNavigation'
const api = vi.hoisted(() => ({ saveProgress: vi.fn() }))
vi.mock('./api', () => api)
vi.mock('./data', () => ({ loadProgress: () => 0 }))
const version: PrdDocVersion = { id: 'v1', title: '文档', version: 'V1', productKey: 'doc', summary: '', author: '作者', status: 'published', changeKind: 'feature', createdAt: '2026-12-06', sections: [
  { id: 's1', title: '第一章', caption: '', blocks: [{ id: 'p1', type: 'p', text: '需求' }] },
  { id: 's2', title: '第二章', caption: '', blocks: [{ id: 'p2', type: 'p', text: '说明' }] },
] }
const pages: ReaderPage[] = [0, 1].map(sectionIdx => ({ sectionIdx, kind: 'text', first: true, from: 0, to: 1, items: [{ bi: 0 }] }))
function useHarness(props: { scope: string; search: string; pages: ReaderPage[] }) {
  const [pageIndex, setPageIndex] = useState(0)
  const navigation = useReaderNavigation({ version, pages: props.pages, scope: props.scope, search: props.search, ready: true, setPageIndex })
  return { ...navigation, pageIndex }
}
const initialProps = { scope: 'user-a', search: '?id=v1', pages }
beforeEach(() => { localStorage.clear(); api.saveProgress.mockReset().mockResolvedValue(undefined) })

describe('正式位置与临时预览隔离', () => {
  it('首次恢复不写进度；预览和取消不写接口、存储或URL', () => {
    const { result } = renderHook(useHarness, { initialProps })
    const url = window.location.href
    expect(api.saveProgress).not.toHaveBeenCalled()
    const writes = vi.spyOn(localStorage, 'setItem')
    writes.mockClear()
    act(() => result.current.previewAnchor({ versionId: 'v1', revision: result.current.revision, sectionId: 's2', targetKind: 'block', blockId: 'p2' }))
    expect(result.current.pageIndex).toBe(1)
    expect(result.current.isPreview).toBe(true)
    expect(result.current.committed?.sectionId).toBe('s1')
    act(() => result.current.previewAnchor(null))
    expect(result.current.pageIndex).toBe(0)
    expect(result.current.isPreview).toBe(false)
    expect(api.saveProgress).not.toHaveBeenCalled()
    expect(writes).not.toHaveBeenCalled()
    expect(window.location.href).toBe(url)
    writes.mockRestore()
  })
  it('点击命中才提交，连续搜索保留第一次出发位置并可以返回', async () => {
    const { result } = renderHook(useHarness, { initialProps })
    act(() => result.current.commitAnchor({ versionId: 'v1', revision: result.current.revision, sectionId: 's2', targetKind: 'block', blockId: 'p2' }, 'search'))
    await waitFor(() => expect(api.saveProgress).toHaveBeenCalledTimes(1))
    expect(result.current.origin?.sectionId).toBe('s1')
    expect(result.current.pageIndex).toBe(1)
    act(() => result.current.endSearchSession())
    expect(result.current.origin?.sectionId).toBe('s1')
    act(() => result.current.returnToOrigin())
    await waitFor(() => expect(api.saveProgress).toHaveBeenCalledTimes(2))
    expect(result.current.pageIndex).toBe(0)
    expect(result.current.origin).toBeNull()
  })
  it('版面重排保留正式内容位置，不写入新的排版页码', async () => {
    const { result, rerender } = renderHook(useHarness, { initialProps })
    act(() => result.current.commitPage(1))
    await waitFor(() => expect(api.saveProgress).toHaveBeenCalledTimes(1))
    api.saveProgress.mockClear()
    const repaginated = [pages[0], { ...pages[0], first: false }, pages[1]]
    rerender({ ...initialProps, pages: repaginated })
    expect(result.current.pageIndex).toBe(2)
    expect(result.current.committed?.sectionId).toBe('s2')
    expect(api.saveProgress).not.toHaveBeenCalled()
  })
  it('预览中重排仍保留预览；取消时按新页表恢复正式位置', () => {
    const { result, rerender } = renderHook(useHarness, { initialProps })
    act(() => result.current.previewAnchor({ versionId: 'v1', revision: result.current.revision, sectionId: 's2', targetKind: 'block', blockId: 'p2' }))
    rerender({ ...initialProps, pages: [pages[0], { ...pages[0], first: false }, pages[1]] })
    expect(result.current.pageIndex).toBe(2)
    expect(result.current.isPreview).toBe(true)
    act(() => result.current.previewAnchor(null))
    expect(result.current.pageIndex).toBe(0)
    expect(api.saveProgress).not.toHaveBeenCalled()
  })
  it('深链优先于本机位置，改变块参数而不换版本也能定位', async () => {
    const first = renderHook(useHarness, { initialProps })
    act(() => first.result.current.commitPage(1))
    await waitFor(() => expect(api.saveProgress).toHaveBeenCalledTimes(1))
    first.unmount()
    const { result, rerender } = renderHook(useHarness, { initialProps: { ...initialProps, search: '?id=v1&section=s1&block=p1' } })
    expect(result.current.pageIndex).toBe(0)
    rerender({ ...initialProps, search: '?id=v1&section=s2&block=p2' })
    expect(result.current.pageIndex).toBe(1)
  })
  it('串行保存期间合并待写位置，不让旧请求覆盖最终位置', async () => {
    let finish!: () => void
    api.saveProgress.mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve }))
    const { result } = renderHook(useHarness, { initialProps })
    act(() => { result.current.commitPage(1); result.current.commitPage(0); result.current.commitPage(1) })
    expect(api.saveProgress).toHaveBeenCalledTimes(1)
    await act(async () => finish())
    await waitFor(() => expect(api.saveProgress).toHaveBeenCalledTimes(2))
    expect(api.saveProgress.mock.calls.map(call => call[1])).toEqual([1, 1])
  })
  it('账号切换取消未发送队列，不复用上个账号的位置', async () => {
    let finish!: () => void
    api.saveProgress.mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve }))
    const { result, rerender } = renderHook(useHarness, { initialProps })
    act(() => { result.current.commitPage(1); result.current.commitPage(0) })
    rerender({ ...initialProps, scope: 'user-b' })
    await act(async () => finish())
    expect(api.saveProgress).toHaveBeenCalledTimes(1)
    expect(result.current.pageIndex).toBe(0)
    expect(result.current.origin).toBeNull()
  })
  it('权限拒绝不能留下本机保存成功的假象', async () => {
    api.saveProgress.mockRejectedValue({ isAxiosError: true, response: { status: 403 } })
    const { result } = renderHook(useHarness, { initialProps })
    act(() => result.current.commitPage(1))
    await waitFor(() => expect(result.current.saveFailed).toBe(true))
    expect(localStorage.getItem('mftb:prd:position:v1:user-a:v1')).toBeNull()
  })
})
