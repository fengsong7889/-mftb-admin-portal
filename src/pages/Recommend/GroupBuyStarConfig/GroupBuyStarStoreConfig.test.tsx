/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { ConfigProvider } from 'antd'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import AlgorithmAdd from '../AlgorithmAdd'
import { AlgorithmType } from '@mftb/contracts/recommendConstants'
import { StarTarget, STAR_SCHEMA_VERSION } from '@mftb/contracts/starAlgorithm'

const api = vi.hoisted(() => ({ fetch: vi.fn(), create: vi.fn(), update: vi.fn() }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'zh-TW' } }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}))
vi.mock('@/api/adPromotion', async importOriginal => ({
  ...await importOriginal<typeof import('@/api/adPromotion')>(),
  fetchAdAlgorithmDetail: api.fetch, createAdAlgorithm: api.create, updateAdAlgorithm: api.update,
}))
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ hasPermission: () => true, hasMenuPermission: () => true }) }))
vi.mock('../OrganicTrafficScoreConfig', () => ({ default: () => null }))
vi.mock('@/components/PopularLayoutPreviewModal', () => ({ default: () => null }))

const STORE = `type=${AlgorithmType.INVINCIBLE_STAR}&tab=groupBuy&target=store`
const STORE_PARAMS = { schemaVersion: STAR_SCHEMA_VERSION, applicableBusinessTypes: [2], targetType: StarTarget.STORE, revision: 4, storeRules: { consistencyCheckInterval: 9, merchantExposureStrategy: 'random', statusOpen: true, statusRest: true, statusOverwhelmed: false, statusClosed: false } }

function mount(query = STORE) {
  return render(<ConfigProvider theme={{ token: { motion: false } }}>
    <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }} initialEntries={[`/promotion-algorithm-add?${query}`]}>
      <Routes>
        <Route path="/promotion-algorithm-add" element={<AlgorithmAdd />} />
        <Route path="/promotion-algorithm" element={<span>算法列表</span>} />
      </Routes>
    </MemoryRouter>
  </ConfigProvider>)
}

async function click(name: string | RegExp) {
  await act(async () => { fireEvent.click(screen.getByRole('button', { name })) })
}
async function choose(name: string, text: string) {
  fireEvent.mouseDown(screen.getByRole('combobox', { name }))
  const option = await waitFor(() => {
    const dropdown = document.querySelector<HTMLElement>('.ant-select-dropdown:not(.ant-select-dropdown-hidden)')
    expect(dropdown).toBeTruthy()
    return within(dropdown!).getByText(text)
  })
  await act(async () => { fireEvent.click(option) })
}

beforeEach(() => {
  vi.clearAllMocks()
  api.create.mockResolvedValue({ id: 9 })
  api.update.mockResolvedValue({ id: 7 })
})

describe('团购门店算法版本化表单', () => {
  it('新增保存提交版本化 storeRules（targetType=1、无 channel、无 legacyParams）并返回门店列表', async () => {
    await act(async () => { mount() })
    fireEvent.change(screen.getByRole('textbox', { name: 'recommend.algoName' }), { target: { value: '新門店算法' } })
    await choose('common:brand', 'recommend.appShanfeng')
    fireEvent.click(screen.getByRole('switch', { name: 'recommend.starStore.statusRestingLabel' }))
    await click(/common:save/)
    await waitFor(() => expect(api.create).toHaveBeenCalledTimes(1))
    const payload = api.create.mock.calls[0][0]
    expect(payload.brand).toBe('flashBee')
    expect(payload).not.toHaveProperty('channel')
    expect(payload.params).toEqual({
      schemaVersion: STAR_SCHEMA_VERSION, applicableBusinessTypes: [2], targetType: StarTarget.STORE, revision: 0,
      storeRules: { consistencyCheckInterval: 5, merchantExposureStrategy: 'random', statusOpen: true, statusRest: true, statusOverwhelmed: false, statusClosed: false },
    })
    await waitFor(() => expect(screen.getByText('算法列表')).toBeInTheDocument())
  })

  it('版本化记录载入 storeRules，保存沿用 revision 并发保护', async () => {
    api.fetch.mockResolvedValueOnce({ id: 7, algoName: '既有門店算法', algoType: AlgorithmType.INVINCIBLE_STAR, brand: 'flashBee',
      params: JSON.stringify(STORE_PARAMS), updatedBy: '張三', updatedAt: '2026-11-19T10:00:00' })
    await act(async () => { mount(`${STORE}&id=7`) })
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'recommend.algoName' })).toHaveValue('既有門店算法'))
    expect(screen.getByRole('spinbutton', { name: 'recommend.verifyDataConsistency' })).toHaveValue('9')
    const status = within(screen.getByTestId('algorithm-merchant-status'))
    expect(status.getAllByRole('switch')).toHaveLength(2)
    expect(status.getByRole('switch', { name: 'recommend.starStore.statusOpenLabel' })).toBeDisabled()
    expect(status.getByRole('switch', { name: 'recommend.starStore.statusRestingLabel' })).toBeChecked()
    expect(status.getByText('recommend.statusPendingSign')).toBeInTheDocument()
    expect(status.getByText('recommend.statusDelisted')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /common:save/ }))
    await waitFor(() => expect(api.update).toHaveBeenCalledTimes(1))
    expect(api.update.mock.calls[0][1].params.revision).toBe(4)
    expect(api.update.mock.calls[0][1].params).not.toHaveProperty('legacyParams')
  })

  it('并发冲突（409）提示重载且不得用旧 revision 再保存', async () => {
    api.fetch.mockResolvedValueOnce({ id: 7, algoName: '既有門店算法', algoType: AlgorithmType.INVINCIBLE_STAR, brand: 'flashBee',
      params: JSON.stringify(STORE_PARAMS) })
    api.update.mockRejectedValueOnce(Object.assign(new Error('conflict'), { code: 409 }))
    await act(async () => { mount(`${STORE}&id=7`) })
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'recommend.algoName' })).toHaveValue('既有門店算法'))
    fireEvent.click(screen.getByRole('button', { name: /common:save/ }))
    await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument())
    expect(screen.getByRole('alert')).toHaveTextContent('recommend.starProduct.conflict')
    fireEvent.click(screen.getByRole('button', { name: /common:save/ }))
    await new Promise(done => setTimeout(done, 30))
    expect(api.update).toHaveBeenCalledTimes(1)
  })

  it('详情模式只读：不出现保存按钮，返回直达门店列表', async () => {
    api.fetch.mockResolvedValueOnce({ id: 7, algoName: '既有門店算法', algoType: AlgorithmType.INVINCIBLE_STAR, brand: 'flashBee',
      params: JSON.stringify(STORE_PARAMS), updatedBy: '張三', updatedAt: '2026-11-19T10:00:00' })
    await act(async () => { mount(`${STORE}&id=7&mode=detail`) })
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'recommend.algoName' })).toHaveValue('既有門店算法'))
    expect(screen.queryByRole('button', { name: /common:save/ })).not.toBeInTheDocument()
    expect(api.update).not.toHaveBeenCalled()
  })
})
