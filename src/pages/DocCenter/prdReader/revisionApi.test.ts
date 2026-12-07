/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属专有软件组成部分，完整许可条款见仓库根目录 LICENSE。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
const mocks = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn(), post: vi.fn(), localSave: vi.fn(), localStatus: vi.fn() }))
vi.mock('@/api/request', () => ({ default: mocks, SILENT_HEADER: 'X-Request-Silent', isBackendUnavailable: () => true, resolveApiBaseUrl: () => '/api' }))
vi.mock('./data', () => ({ updateVersionDraft: mocks.localSave, setVersionStatus: mocks.localStatus }))
import { fetchRevisions, fetchRevision, compareRevisions, restoreRevision, newPrdOperationId } from './revisionApi'
import { saveDraft, setVersionStatus } from './api'

beforeEach(() => vi.resetAllMocks())
describe('修订接口安全边界', () => {
  it('权限或网络错误不降级为空历史或本机保存', async () => {
    mocks.get.mockRejectedValue(new Error('403'))
    mocks.put.mockRejectedValue(new Error('network'))
    mocks.post.mockRejectedValue(new Error('network'))
    await expect(fetchRevisions('p-v1.0.0', { page: 1, pageSize: 20 })).rejects.toThrow('403')
    await expect(saveDraft('p-v1.0.0', { title: 'T', summary: '', sections: [], rowVersion: 1, operationId: 'request-123456789' })).rejects.toThrow('network')
    await expect(setVersionStatus('p-v1.0.0', 'published', 1, 'request-123456789')).rejects.toThrow('network')
    expect(mocks.localSave).not.toHaveBeenCalled()
    expect(mocks.localStatus).not.toHaveBeenCalled()
  })
  it('验证分页与快照响应，畸形响应不得作为真实历史呈现', async () => {
    mocks.get.mockResolvedValue({ records: [], total: 0 })
    await expect(fetchRevisions('p', { page: 1, pageSize: 20 })).rejects.toThrow('PRD_REVISION_INVALID_RESPONSE')
    mocks.get.mockResolvedValue({ meta: { no: 1 }, snapshot: { sections: 'bad' } })
    await expect(fetchRevision('p', 1)).rejects.toThrow('PRD_REVISION_INVALID_RESPONSE')
  })
  it('分页上界、筛选、取消信号和静默头原样传递', async () => {
    mocks.get.mockResolvedValue({ records: [], total: 0, upperRevisionNo: 5, currentNo: 7, rowVersion: 9, status: 'published' })
    const controller = new AbortController()
    const query = { page: 2, pageSize: 20, upperRevisionNo: 5, action: 2, start: '2026-12-01', end: '2026-12-07' }
    await fetchRevisions('p/1', query, controller.signal)
    expect(mocks.get).toHaveBeenCalledWith('/doc/v3/prd/versions/p%2F1/revisions', { params: query, signal: controller.signal, headers: { 'X-Request-Silent': '1' } })
  })
  it('后端 non_null 省略可空键（undefined）仍视为合法，不得误判为格式不符', async () => {
    // 草稿：currentNo 为 null 被省略；基线：previousNo/restoredFromNo 为 null 被省略
    mocks.get.mockResolvedValue({ total: 1, upperRevisionNo: 0, rowVersion: 4, status: 'draft',
      records: [{ id: 1, no: 0, action: 1, author: 'A', employeeNo: '', time: '2026-12-07T00:00:00Z', note: '', stats: { added: 0, removed: 0, modified: 0, moved: 0, formatted: 0 } }] })
    const value = await fetchRevisions('p', { page: 1, pageSize: 20 })
    expect(value.currentNo).toBeUndefined()
    expect(value.records[0].previousNo).toBeUndefined()
    // 新增块：before 为 null 被省略；beforeIndex 为 null 被省略
    const detail = { meta: { id: 1, no: 1, action: 2, author: 'A', employeeNo: '', time: 't', note: '', stats: { added: 1, removed: 0, modified: 0, moved: 0, formatted: 0 } }, snapshot: { title: 'T', summary: '', sections: [] }, contentHash: 'h' }
    mocks.get.mockResolvedValue({ from: detail, to: detail, rowVersion: 5, stats: { added: 1, removed: 0, modified: 0, moved: 0, formatted: 0 },
      changes: [{ key: 'block:n', scope: 'block', sectionId: 's', sectionTitle: 'S', beforeSectionId: '', beforeSectionTitle: '', kinds: ['added'], after: { id: 'n', type: 'p', text: '新' }, afterIndex: 0 }] })
    const comparison = await compareRevisions('p', 0, 1)
    expect(comparison.changes[0].before).toBeUndefined()
    expect(comparison.changes[0].beforeIndex).toBeUndefined()
  })
  it('还原携带预览的并发令牌与稳定幂等键', async () => {
    const version = { id: 'p', productKey: 'p', version: 'V1.0.0', title: 'T', summary: '', author: 'A', status: 'published', rowVersion: 10, sections: [] }
    mocks.post.mockResolvedValue({ version, revisionNo: 3, changed: true })
    const body = { expectedRowVersion: 9, operationId: newPrdOperationId(), reason: '还原' }
    expect(body.operationId).toMatch(/^[a-f0-9]{32}$/)
    const result = await restoreRevision('p', 0, body)
    expect(result.revisionNo).toBe(3)
    expect(mocks.post).toHaveBeenCalledWith('/doc/v3/prd/versions/p/revisions/0/restore', body, { headers: { 'X-Request-Silent': '1' } })
  })
})
