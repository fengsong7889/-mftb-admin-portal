/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属专有软件组成部分，完整许可条款见仓库根目录 LICENSE。
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { Modal, message } from 'antd'
import type { PrdDocVersion } from './data'
import type { RevisionDetail, RevisionPage } from './revisionApi'
const mocks = vi.hoisted(() => ({ page: vi.fn(), detail: vi.fn(), compare: vi.fn(), preview: vi.fn(), restore: vi.fn(), accept: vi.fn(), canEdit: true }))
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 1 }, hasPermission: () => mocks.canEdit }) }))
vi.mock('@/components/DetailPageHeader', () => ({ default: ({ title, onBack }: { title: string; onBack: () => void }) => <header><h1>{title}</h1><button onClick={onBack}>返回</button></header> }))
vi.mock('./book', () => ({ acceptPrdVersion: mocks.accept }))
vi.mock('./revisionApi', async importOriginal => ({ ...await importOriginal<typeof import('./revisionApi')>(), fetchRevisions: mocks.page, fetchRevision: mocks.detail, compareRevisions: mocks.compare, previewRevisionRestore: mocks.preview, restoreRevision: mocks.restore }))
import { PrdRevisionHistoryView } from './PrdRevisionHistory'
import i18n from '@/i18n'

const stats = { added: 0, removed: 0, modified: 1, moved: 0, formatted: 0 }
const sections = [{ id: 's', title: '真实章', caption: '', blocks: [{ id: 'b', type: 'p' as const, text: '真实内容' }] }]
const version: PrdDocVersion = { id: 'p-v1.0.0', productKey: 'p', version: 'V1.0.0', title: '真实文档', summary: '', author: '作者', changeKind: 'feature', createdAt: '', status: 'published', rowVersion: 8, sections }
const revision = (no: number): RevisionDetail => ({ meta: { id: no + 1, no, previousNo: no === 0 ? null : no - 1, action: no === 0 ? 1 : 2, restoredFromNo: null, author: '成員', employeeNo: 'MF01', time: '2026-12-07T09:00:00Z', stats, note: '' }, snapshot: { title: `快照${no}`, summary: '', sections }, contentHash: `hash-${no}` })
const page = (records = [revision(2).meta, revision(1).meta, revision(0).meta]): RevisionPage => ({ total: records.length, currentNo: 2, upperRevisionNo: 2, rowVersion: 8, status: 'published', records })
const comparison = (from = 1, to = 2) => ({ from: revision(from), to: revision(to), rowVersion: 8, stats, changes: [{ key: 'document', scope: 'document', sectionId: '', beforeSectionId: '', sectionTitle: '', beforeSectionTitle: '', beforeIndex: 0, afterIndex: 0, kinds: ['modified'], before: { title: `快照${from}`, summary: '' }, after: { title: `快照${to}`, summary: '' } }] })
const mount = (props: Partial<React.ComponentProps<typeof PrdRevisionHistoryView>> = {}) => render(<MemoryRouter><PrdRevisionHistoryView version={version} onBack={vi.fn()} {...props} /></MemoryRouter>)
beforeEach(async () => {
  Object.values(mocks).forEach(value => { if (vi.isMockFunction(value)) value.mockReset() }); mocks.canEdit = true
  await i18n.changeLanguage('zh-TW')
  mocks.page.mockResolvedValue(page())
  mocks.detail.mockImplementation(async (_key, no) => revision(no))
  mocks.compare.mockImplementation(async (_key, from, to) => comparison(from, to))
  mocks.preview.mockResolvedValue(comparison(2, 0))
})
afterEach(() => {
  act(() => { Modal.destroyAll(); message.destroy() })
  // jsdom 不会真跑 CSS 动画，leave-active 会一直卡在 DOM 里；弹层残留会让下一个用例的 getByRole 多命中
  document.querySelectorAll('.ant-modal-root').forEach(node => node.remove())
  cleanup()
})

describe('真实修订历史', () => {
  it('草稿无修订，不生成示例或把保存次数当修订', async () => {
    mocks.page.mockResolvedValue({ ...page([]), currentNo: null, upperRevisionNo: -1, status: 'draft' })
    mount({ version: { ...version, status: 'draft' } })
    expect(await screen.findByText('草稿任意修改與保存均不產生修訂；首次發布建立基線，發布後的有效變更才逐次留痕。')).toBeInTheDocument()
    expect(mocks.detail).not.toHaveBeenCalled()
    expect(mocks.compare).not.toHaveBeenCalled()
    expect(screen.queryByText(/示例成員/)).not.toBeInTheDocument()
  })
  it('筛选只剩r2时仍与真实前一条r1比较，基线不标全篇新增', async () => {
    mocks.page.mockResolvedValue(page([revision(2).meta]))
    mount()
    await waitFor(() => expect(mocks.compare).toHaveBeenCalledWith(version.id, 1, 2, expect.any(AbortSignal)))
    expect(await screen.findByText('與真實前一修訂 r1 對比，不受時間線篩選影響。')).toBeInTheDocument()
  })
  it('失败显示错误，不伪装空历史；无权限不发请求', async () => {
    mocks.page.mockRejectedValue(new Error('访问失败'))
    const view = mount()
    expect(await screen.findByText('访问失败')).toBeInTheDocument()
    expect(screen.queryByText('尚無可讀取的修訂歷史')).not.toBeInTheDocument()
    view.unmount(); mocks.page.mockClear(); mocks.canEdit = false
    mount()
    expect(screen.getByText('無修訂歷史查看權限')).toBeInTheDocument()
    expect(mocks.page).not.toHaveBeenCalled()
  })
  it('归档可看不可还原', async () => {
    mocks.page.mockResolvedValue({ ...page(), status: 'archived' })
    mount({ version: { ...version, status: 'archived' } })
    expect(await screen.findByText('歸檔期間只讀，可查看歷史，不可原地修改或還原。')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /預覽還原/ })).toBeDisabled()
  })
  it('還原使用当前→目标预览且携带预览时的令牌', async () => {
    mocks.restore.mockResolvedValue({ version: { ...version, rowVersion: 9 }, revisionNo: 3, changed: true })
    mount()
    fireEvent.click(await screen.findByRole('button', { name: /r0.*發布基線/ }))
    await screen.findByText('完整快照 · r0')
    fireEvent.click(screen.getByRole('button', { name: /預覽還原/ }))
    expect(await screen.findByText('預覽還原 · r2 → r0')).toBeInTheDocument()
    expect(mocks.preview).toHaveBeenCalledWith(version.id, 0)
    // 页面行内与 Modal 底按钮同叫「確認還原並留痕」；先拿未处于弹层的那一个，开弹层
    const inlineConfirm = screen.getAllByRole('button', { name: /確認還原並留痕/ })
        .find(button => !button.closest('.ant-modal-root'))!
    fireEvent.click(inlineConfirm)
    // antd Modal.confirm 同时渲染 ant-modal-title + ant-modal-confirm-title，断言只能看数量
    await waitFor(() => expect(screen.getAllByText('確認還原至 r0？').length).toBeGreaterThan(0))
    const modals = Array.from(document.querySelectorAll<HTMLElement>('.ant-modal-confirm'))
    const confirm = modals[modals.length - 1]
    fireEvent.click(confirm.querySelector<HTMLButtonElement>('.ant-btn-primary')!)
    await waitFor(() => expect(mocks.restore).toHaveBeenCalledWith(version.id, 0, expect.objectContaining({ expectedRowVersion: 8, operationId: expect.any(String), reason: '' })))
    await waitFor(() => expect(mocks.accept).toHaveBeenCalled())
  })
  it('未保存内容先明确选择，不直接提交或丢弃', async () => {
    mount({ hasUnsavedChanges: true })
    fireEvent.click(await screen.findByRole('button', { name: /r0.*發布基線/ }))
    await screen.findByText('完整快照 · r0')
    fireEvent.click(screen.getByRole('button', { name: /預覽還原/ }))
    await waitFor(() => expect(screen.getAllByText('存在未保存內容').length).toBeGreaterThan(0))
    expect(mocks.preview).not.toHaveBeenCalled()
    expect(mocks.restore).not.toHaveBeenCalled()
    const modals = Array.from(document.querySelectorAll<HTMLElement>('.ant-modal-confirm'))
    const confirm = modals[modals.length - 1]
    const buttons = Array.from(confirm.querySelectorAll<HTMLButtonElement>('.ant-btn'))
    expect(buttons.some(button => button.textContent?.includes('返回編輯並先保存'))).toBe(true)
  })
})
