/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import Orders from './Orders'

const api = vi.hoisted(() => ({ fetchAdOrders: vi.fn(), fetchAdOrderProductOptions: vi.fn() }))
const session = vi.hoisted(() => ({
  storeCode: 'S1', groupCode: 'G1', brand: 'flashBee', business: 'groupBuy' as const,
  orderChannels: '4', currencyCode: 'MOP', ready: true,
}))

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('@/api/adPromotion', () => api)
vi.mock('@/pages/MerchantSession/MerchantSessionContext', () => ({ useMerchantSession: () => session }))
vi.mock('@/hooks/useColumnConfig', () => ({
  useColumnConfig: () => ({ configComponent: null, applyConfig: (columns: unknown[]) => columns }),
}))

beforeEach(() => {
  vi.clearAllMocks()
  api.fetchAdOrders.mockResolvedValue({ records: [{ id: 1, orderNo: 'AD1', algoType: 15, algoName: '投流广告', actualAmount: 100, status: 2, brand: 'flashBee', channel: 4 }], total: 1 })
  api.fetchAdOrderProductOptions.mockResolvedValue({ records: [], total: 0 })
})

describe('商家推广订单', () => {
  it('默认进行中查询携带门店、品牌、团购频道和服务端分页', async () => {
    render(<MemoryRouter initialEntries={['/promotion-sales-config/orders']}><Orders /></MemoryRouter>)
    await waitFor(() => expect(api.fetchAdOrders).toHaveBeenCalled())
    expect(api.fetchAdOrders).toHaveBeenCalledWith(expect.objectContaining({
      page: 1, size: 20, groupCode: 'G1', storeCode: 'S1', brand: 'flashBee', channels: '4', promotionPhase: 'active',
    }))
    expect(await screen.findByText('AD1')).toBeInTheDocument()
  })

  it('订单详情链接使用商家来源并保留业务上下文', async () => {
    render(<MemoryRouter initialEntries={['/promotion-sales-config/orders']}><Orders /></MemoryRouter>)
    fireEvent.click(await screen.findByText('viewDetail'))
    expect(window.location.hash).toContain('from=merchant-promotion')
    expect(window.location.hash).toContain('biz=groupBuy')
    expect(window.location.hash).toContain('storeCode=S1')
  })
})
