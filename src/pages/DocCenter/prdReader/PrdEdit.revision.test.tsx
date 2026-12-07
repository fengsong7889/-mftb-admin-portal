/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属专有软件组成部分，完整许可条款见仓库根目录 LICENSE。
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { message, Modal } from 'antd'
const mocks = vi.hoisted(() => ({ load: vi.fn(), save: vi.fn(), draft: vi.fn(), accept: vi.fn() }))
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 1 }, hasPermission: () => true }) }))
vi.mock('./book', () => ({ usePrdBook: () => ({ ready: true, products: [{ key: 'p', name: '产品' }] }), hydratePrdBook: vi.fn(), acceptPrdVersion: mocks.accept }))
vi.mock('./api', () => ({ saveDraft: mocks.draft, persistImage: vi.fn() }))
vi.mock('./revisionApi', async importOriginal => ({ ...await importOriginal<typeof import('./revisionApi')>(), fetchRevisionVersion: mocks.load, savePublishedContent: mocks.save }))
vi.mock('./editor/PrdSectionEditor', () => ({ default: () => <div data-testid="editor">编辑器</div> }))
vi.mock('./PrdRevisionHistory', () => ({ PrdRevisionHistoryView: ({ onBack }: { onBack: () => void }) => <button onClick={onBack}>返回编辑</button> }))
vi.mock('./PageSnapshotModal', () => ({ default: () => null }))
vi.mock('./PrdFigure', () => ({ default: () => null }))
import PrdEdit from './PrdEdit'
import i18n from '@/i18n'
const version = { id: 'p-v1.0.0', productKey: 'p', version: 'V1.0.0', title: '文档标题', summary: '简介', author: 'A', status: 'published', rowVersion: 4, sections: [{ id: 's', title: '章', caption: '', blocks: [{ id: 'b', type: 'p', text: '正文' }] }] }
beforeEach(async () => {
  Object.values(mocks).forEach(mock => mock.mockReset())
  mocks.load.mockResolvedValue(version)
  await i18n.changeLanguage('zh-TW')
})
afterEach(() => { act(() => { message.destroy(); Modal.destroyAll() }); cleanup() })
const mount = () => render(<MemoryRouter initialEntries={['/doc-prd-library/edit-doc?id=p-v1.0.0']}><PrdEdit /></MemoryRouter>)
it('发布后原地保存走修订接口，不调用草稿接口并使用编辑起点令牌', async () => {
  mocks.save.mockResolvedValue({ version: { ...version, rowVersion: 5, title: '新标题' }, revisionNo: 1, changed: true })
  mount()
  fireEvent.change(await screen.findByDisplayValue('文档标题'), { target: { value: '新标题' } })
  fireEvent.click(screen.getByRole('button', { name: /保存並記錄修訂/ }))
  await waitFor(() => expect(mocks.save).toHaveBeenCalledWith(version.id, expect.objectContaining({ title: '新标题', expectedRowVersion: 4, operationId: expect.any(String) })))
  expect(mocks.draft).not.toHaveBeenCalled()
  await waitFor(() => expect(mocks.accept).toHaveBeenCalled())
})
it('失败后原内容保留，同请求重试复用幂等键', async () => {
  mocks.save.mockRejectedValue(new Error('network'))
  mount()
  fireEvent.change(await screen.findByDisplayValue('文档标题'), { target: { value: '未保存标题' } })
  const button = screen.getByRole('button', { name: /保存並記錄修訂/ })
  fireEvent.click(button)
  await screen.findByText('network')
  await waitFor(() => expect(button).not.toHaveClass('ant-btn-loading'))
  fireEvent.click(button)
  await waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(2))
  expect(mocks.save.mock.calls[0][1].operationId).toBe(mocks.save.mock.calls[1][1].operationId)
  expect(screen.getByDisplayValue('未保存标题')).toBeInTheDocument()
})
it('打开和返回历史不卸载编辑器，不丢未保存内容', async () => {
  mount()
  fireEvent.change(await screen.findByDisplayValue('文档标题'), { target: { value: '尚未保存' } })
  const editor = screen.getByTestId('editor')
  fireEvent.click(screen.getByRole('button', { name: /修訂歷史/ }))
  expect(editor).toBeInTheDocument()
  expect(editor).not.toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: /返回编辑/ }))
  expect(screen.getByTestId('editor')).toBe(editor)
  expect(screen.getByDisplayValue('尚未保存')).toBeInTheDocument()
  expect(mocks.save).not.toHaveBeenCalled()
})
