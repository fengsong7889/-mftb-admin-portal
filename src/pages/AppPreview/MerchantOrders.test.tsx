/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
import { render, screen, waitFor } from '@testing-library/react'
import dayjs from 'dayjs'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AlgorithmType } from '@mftb/contracts/recommendConstants'
import { OrdersScreen } from './MerchantOrders'

const api = vi.hoisted(() => ({
  fetchAdOrders: vi.fn(),
  fetchAdOrderDetail: vi.fn(),
  fetchAdOrderSummary: vi.fn(),
  refundAdOrder: vi.fn(),
  refundAdOrderProduct: vi.fn(),
}))

vi.mock('@/api/adPromotion', () => api)
vi.mock('./merchantContext', () => ({
  useMerchant: () => ({ brand: 'shanfeng', channel: 1 }),
}))
vi.mock('./MerchantStorePicker', () => ({
  readCurrentStore: () => ({ id: 1, storeCode: 'S1', groupCode: 'G1', brand: 'flashBee' }),
}))

const nav = { push: vi.fn(), back: vi.fn(), reset: vi.fn() }
const reviveOrder = {
  orderNo: 'REVIVE1',
  algoType: AlgorithmType.HOT_REVIVE_AD,
  status: 2,
  orderTime: dayjs().format('YYYY-MM-DD HH:mm:ss'),
  storeName: '復甦門店',
  purchaseDays: ['2026-12-18'],
  actualAmount: 100,
}
const starOrder = {
  orderNo: 'STAR1',
  algoType: AlgorithmType.INVINCIBLE_STAR,
  status: 2,
  orderTime: dayjs().format('YYYY-MM-DD HH:mm:ss'),
  storeName: '星星門店',
  itemCount: 1,
  actualAmount: 200,
}

describe('OrdersScreen 初始筛选', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    api.fetchAdOrders.mockImplementation((params?: { algoType?: number }) => Promise.resolve({
      records: params?.algoType === AlgorithmType.HOT_REVIVE_AD ? [reviveOrder] : [reviveOrder, starOrder],
      total: params?.algoType === AlgorithmType.HOT_REVIVE_AD ? 1 : 2,
    }))
  })

  it('从购买页进入时默认全部页签并只显示盘活复苏订单', async () => {
    const { container } = render(
      <OrdersScreen nav={nav as never} initialAlgoType={AlgorithmType.HOT_REVIVE_AD} />,
    )

    await waitFor(() => expect(container.querySelectorAll('.ap-ord-card')).toHaveLength(1))
    expect(api.fetchAdOrders).toHaveBeenCalledWith(expect.objectContaining({
      algoType: AlgorithmType.HOT_REVIVE_AD,
      brand: 'flashBee',
      channels: '2,3',
      groupCode: 'G1',
      storeCode: 'S1',
    }))
    expect(screen.getByText('復甦門店')).toBeInTheDocument()
    expect(screen.queryByText('星星門店')).not.toBeInTheDocument()
    expect(screen.getByRole('tab', { name: '全部' })).toHaveAttribute('aria-selected', 'true')
  })
})
