/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import MerchantTrafficBuy from './MerchantTrafficBuy'

const api = vi.hoisted(() => ({
  fetchAdTrafficPricingList: vi.fn(),
  fetchAdTrafficPricingDetail: vi.fn(),
  placeAdTrafficOrder: vi.fn(),
  setAdSalesListContext: vi.fn(),
}))
const finance = vi.hoisted(() => ({ fetchFinAccountBalance: vi.fn() }))
const gift = vi.hoisted(() => ({ fetchGiftAvailableDays: vi.fn() }))

vi.mock('@/api/adPromotion', () => api)
vi.mock('@/api/finance', () => finance)
vi.mock('@/api/gift', () => gift)
vi.mock('@/hooks/usePaymentRule', () => ({
  usePaymentRule: () => ({ mode: 'promo_only', switchable: false, mixedPayment: false }),
}))
vi.mock('./AdExampleBanner', () => ({ default: () => null }))
vi.mock('./merchantContext', () => ({
  useMerchant: () => ({
    brand: 'shanfeng',
    store: {
      id: 1,
      storeCode: 'S1',
      storeName: '測試門店',
      groupCode: 'G1',
      bdList: [{ bdEmpId: 'BD1', bdName: '業務員' }],
    },
  }),
}))
vi.mock('./MerchantStorePicker', () => ({ readCurrentStore: () => null }))

const pricing = {
  id: 21,
  pricingNo: 'DJTL0021',
  algoId: 15,
  algoName: '投流算法',
  adName: '外賣流量包',
  brand: 'flashBee',
  bizChannel: 1,
  status: 1,
}

const detail = {
  ...pricing,
  customMinQty: 100,
  customStep: 100,
  refundEnabled: 1,
  refundFeePercent: 10,
  tiers: [{ id: 31, tierName: '成長包', impressions: 5000, price: 900, onSale: 1 }],
  ladder: [{ id: 41, minQty: 100, maxQty: 0, unitPrice: 0.2 }],
}

const nav = { push: vi.fn(), back: vi.fn(), reset: vi.fn() }

describe('MerchantTrafficBuy', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    api.fetchAdTrafficPricingList.mockResolvedValue({ records: [pricing], total: 1 })
    api.fetchAdTrafficPricingDetail.mockResolvedValue(detail)
    api.placeAdTrafficOrder.mockResolvedValue({ orderNo: 'TRAFFIC1' })
    finance.fetchFinAccountBalance.mockResolvedValue({ virtualBalance: 2000 })
    gift.fetchGiftAvailableDays.mockResolvedValue(0)
  })

  it('选择流量包后按定价ID真实下单', async () => {
    render(<MerchantTrafficBuy nav={nav as never} algoType={15} algoId={15} algoName="投流算法" channel={2} />)
    expect(await screen.findByText('外賣流量包')).toBeInTheDocument()
    fireEvent.click(await screen.findByRole('button', { name: /成長包/ }))
    fireEvent.click(screen.getByRole('button', { name: '立即搶購' }))
    fireEvent.click(await screen.findByRole('button', { name: '確認並購買' }))
    await waitFor(() => expect(api.placeAdTrafficOrder).toHaveBeenCalledWith(expect.objectContaining({
      pricingId: 21,
      mode: 'tier',
      tierId: 31,
      entryLine: 'delivery',
      groupCode: 'G1',
      storeCode: 'S1',
      bdEmpId: 'BD1',
    })))
    expect(await screen.findByText('訂單號 TRAFFIC1')).toBeInTheDocument()
  })
})
