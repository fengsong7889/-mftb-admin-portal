/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import ProductTagPolicyPanel from './ProductTagPolicyPanel'
import type { ProductTagPolicy } from '@/api/productTagPolicy'

const api = vi.hoisted(() => ({ fetch: vi.fn(), update: vi.fn(), canEdit: true }))
vi.mock('@/api/productTagPolicy', async importOriginal => ({
  ...await importOriginal<typeof import('@/api/productTagPolicy')>(),
  fetchProductTagPolicy: api.fetch,
  updateProductTagPolicy: api.update,
}))
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ hasPermission: () => api.canEdit }) }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key }) }))

const policy = (): ProductTagPolicy => ({
  schemaVersion: 1, revision: 1, updatedBy: 'system', updatedAt: '2026-12-29T00:00:00Z',
  values: { productOrderItemPoints: 1, productDecayDays: 7, productDecayPoints: 1, productTagIdleClearDays: 30, productSaturationCap: 50000 },
})

beforeEach(() => {
  vi.clearAllMocks()
  api.canEdit = true
  api.fetch.mockResolvedValue(policy())
  api.update.mockResolvedValue({ ...policy(), revision: 2, values: { ...policy().values, productOrderItemPoints: 3 } })
})

describe('商品标签计分策略独立面板', () => {
  it('加载独立策略并允许编辑保存，不影响门店/用户策略', async () => {
    render(<ProductTagPolicyPanel />)
    const points = await screen.findByRole('spinbutton', { name: '商品售出加分' })
    expect(points).toHaveValue('1')
    fireEvent.click(screen.getByRole('button', { name: /编辑商品策略/ }))
    fireEvent.change(screen.getByRole('spinbutton', { name: '商品售出加分' }), { target: { value: '3' } })
    fireEvent.click(screen.getByRole('button', { name: /保存商品策略/ }))
    fireEvent.click(await screen.findByRole('button', { name: '确认保存' }))
    await waitFor(() => expect(api.update).toHaveBeenCalledWith({
      expectedRevision: 1,
      values: { ...policy().values, productOrderItemPoints: 3 },
    }))
    expect(api.fetch).toHaveBeenCalledTimes(1)
  })

  it('无编辑权限时不显示编辑入口', async () => {
    api.canEdit = false
    render(<ProductTagPolicyPanel />)
    expect(await screen.findByRole('spinbutton', { name: '商品售出加分' })).toBeDisabled()
    expect(screen.queryByRole('button', { name: /编辑商品策略/ })).not.toBeInTheDocument()
  })

  it('商品计分窗口填值随保存下发，留空则省略键', async () => {
    render(<ProductTagPolicyPanel />)
    await screen.findByRole('spinbutton', { name: '商品售出加分' })
    fireEvent.click(screen.getByRole('button', { name: /编辑商品策略/ }))
    fireEvent.change(screen.getByRole('spinbutton', { name: '商品计分窗口' }), { target: { value: '30' } })
    fireEvent.click(screen.getByRole('button', { name: /保存商品策略/ }))
    fireEvent.click(await screen.findByRole('button', { name: '确认保存' }))
    await waitFor(() => expect(api.update).toHaveBeenCalledWith({
      expectedRevision: 1,
      values: { ...policy().values, productScoreWindowDays: 30 },
    }))
  })
})
