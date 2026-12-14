/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ConfigProvider } from 'antd'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import AlgorithmAdd from './AlgorithmAdd'
import { AlgorithmType } from '@mftb/contracts/recommendConstants'

const api = vi.hoisted(() => ({
  fetch: vi.fn(), create: vi.fn(), update: vi.fn(),
  t: (key: string) => key, i18n: { language: 'zh-TW' },
}))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: api.t, i18n: api.i18n }), initReactI18next: { type: '3rdParty', init: () => {} } }))
vi.mock('@/contexts/MenuContext', () => ({ useMenu: () => ({ menuTree: null, status: 'online' }) }))
vi.mock('@/components/Sidebar', () => ({ pathToKey: {} }))
vi.mock('antd', async importOriginal => ({
  ...await importOriginal<typeof import('antd')>(), message: { success: vi.fn(), error: vi.fn() },
}))
vi.mock('@/api/adPromotion', async importOriginal => ({
  ...await importOriginal<typeof import('@/api/adPromotion')>(),
  fetchAdAlgorithmDetail: api.fetch, createAdAlgorithm: api.create, updateAdAlgorithm: api.update,
}))
vi.mock('./OrganicTrafficScoreConfig', () => ({ default: () => <section aria-label="自然流量评分配置" /> }))
vi.mock('@/components/PopularLayoutPreviewModal', () => ({ default: () => null }))
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ hasPermission: () => true, hasMenuPermission: () => true }) }))

/** 与 STORE_LEVEL_BLOCK_OPTIONS 的 initialValue 对应：未落库时按默认值提交 */
const LEVEL_DEFAULTS = { KA: 30, RECHARGE: 25, A: 20, B: 15, C: 10, D: 8, E: 5 }
/** 星星协议键：KA/联盟 params 一旦带上其中任一键，后端 AdStarAlgorithmParams 会抛 422 */
const PROTOCOL_KEYS = ['schemaVersion', 'applicableBusinessTypes', 'targetType', 'revision', 'productRules', 'storeRules', 'legacyParams']

function mountPage(query: string) {
  return render(<ConfigProvider theme={{ token: { motion: false } }}>
    <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }} initialEntries={[`/promotion-algorithm-add?${query}`]}>
      <AlgorithmAdd />
    </MemoryRouter>
  </ConfigProvider>)
}

beforeEach(() => {
  vi.clearAllMocks()
  api.update.mockResolvedValue({ id: 7 })
})

describe('KA/聯盟商家保障閾值落庫', () => {
  it('聯盟商家保存時帶上店鋪等級保障單量，且不混入星星協議鍵', async () => {
    api.fetch.mockResolvedValueOnce({
      id: 7, algoCode: 'SFLM0007', algoName: '聯盟保障', algoType: AlgorithmType.EXCLUSIVE_MERCHANT, brand: 'flashBee',
      params: JSON.stringify({ consistencyCheckInterval: 11 }),
    })
    await act(async () => { mountPage(`type=${AlgorithmType.EXCLUSIVE_MERCHANT}&id=7`) })
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'recommend.algoName' })).toHaveValue('聯盟保障'))
    fireEvent.click(screen.getByRole('button', { name: /common:save/ }))
    await waitFor(() => expect(api.update).toHaveBeenCalledTimes(1))
    const params = api.update.mock.calls[0][1].params
    expect(params.levelBlockOrders).toEqual(LEVEL_DEFAULTS)
    expect(params).not.toHaveProperty('brandLevelTraffic')
    PROTOCOL_KEYS.forEach(key => expect(params).not.toHaveProperty(key))
  })

  it('品牌商家(KA)回填已落庫的保障流量，保存時原樣帶回', async () => {
    const persisted = { KA: 8800, RECHARGE: 2500, A: 2000, B: 1500, C: 1000, D: 800, E: 500 }
    api.fetch.mockResolvedValueOnce({
      id: 9, algoCode: 'SFKA0009', algoName: 'KA保障', algoType: AlgorithmType.BRAND_MERCHANT, brand: 'mFood',
      params: JSON.stringify({ brandLevelTraffic: persisted, consistencyCheckInterval: 11 }),
    })
    await act(async () => { mountPage(`type=${AlgorithmType.BRAND_MERCHANT}&id=9`) })
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'recommend.algoName' })).toHaveValue('KA保障'))
    expect(screen.getAllByRole('spinbutton').map(el => (el as HTMLInputElement).value)).toContain('8800')
    fireEvent.click(screen.getByRole('button', { name: /common:save/ }))
    await waitFor(() => expect(api.update).toHaveBeenCalledTimes(1))
    expect(api.update.mock.calls[0][1].params.brandLevelTraffic).toEqual(persisted)
  })

  it('髒數據被清洗：未知等級鍵與非正整數不落庫，缺項回退默認值', async () => {
    api.fetch.mockResolvedValueOnce({
      id: 11, algoCode: 'SFLM0011', algoName: '髒數據', algoType: AlgorithmType.EXCLUSIVE_MERCHANT, brand: 'flashBee',
      params: JSON.stringify({ levelBlockOrders: { KA: 0, A: 'abc', B: 12.7, X: 5 }, consistencyCheckInterval: 11 }),
    })
    await act(async () => { mountPage(`type=${AlgorithmType.EXCLUSIVE_MERCHANT}&id=11`) })
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'recommend.algoName' })).toHaveValue('髒數據'))
    fireEvent.click(screen.getByRole('button', { name: /common:save/ }))
    await waitFor(() => expect(api.update).toHaveBeenCalledTimes(1))
    const orders = api.update.mock.calls[0][1].params.levelBlockOrders
    expect(orders.B).toBe(12)
    expect(orders.A).toBe(LEVEL_DEFAULTS.A)
    expect(orders.KA).toBe(LEVEL_DEFAULTS.KA)
    expect(orders).not.toHaveProperty('X')
  })
})
