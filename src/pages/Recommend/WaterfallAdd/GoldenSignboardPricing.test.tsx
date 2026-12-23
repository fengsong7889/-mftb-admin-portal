/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
import { render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '@/i18n'
import GoldenSignboardPricing from './GoldenSignboardPricing'

const api = vi.hoisted(() => ({
  fetchAdAlgorithms: vi.fn(),
  fetchAdSignboardPricingDetail: vi.fn(),
  createAdSignboardPricing: vi.fn(),
  updateAdSignboardPricing: vi.fn(),
  appTypeToBrand: (app: number | undefined) => app === 1 ? 'flashBee' : app === 2 ? 'mFood' : undefined,
  brandToAppType: (brand?: string | null) => brand === 'flashBee' ? 1 : brand === 'mFood' ? 2 : undefined,
}))

vi.mock('@/api/adPromotion', () => api)
vi.mock('react-router-dom', () => ({
  useNavigate: () => vi.fn(),
  useSearchParams: () => [new URLSearchParams('id=11&mode=detail')],
}))
vi.mock('../../_shared/ad-promotion/PricingExampleImageUpload', () => ({
  default: () => <div data-testid="example-upload" />,
}))

describe('GoldenSignboardPricing', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('zh-TW')
    vi.clearAllMocks()
    api.fetchAdAlgorithms.mockResolvedValue({
      records: [{
        id: 10,
        algoName: '金字招牌算法',
        algoCode: 'SFJZ0010',
        algoType: 13,
        brand: 'flashBee',
        status: 1,
        updatedBy: '測試員',
        params: JSON.stringify({
          signboardItems: [{
            labelType: 'hot',
            enabled: true,
            scenarios: {
              allMacau: { enabled: true, conditions: [{ qualificationScope: 'allMerchants' }] },
              district: { enabled: true, conditions: [{ qualificationScope: 'districtMerchants' }] },
            },
          }],
        }),
      }],
      total: 1,
    })
    api.fetchAdSignboardPricingDetail.mockResolvedValue({
      id: 11,
      algoId: 10,
      algoName: '金字招牌算法',
      adName: '舊定價',
      brand: 'flashBee',
      channel: 2,
      presaleDays: 7,
      status: 1,
      signboardItems: [
        { labelType: 'hot', scenario: 'all_macau', enabled: true, price: 100 },
        { labelType: 'hot', scenario: 'district', enabled: true, price: 80 },
      ],
    })
  })

  it('旧两场景定价仍完整展示四个独立场景价格行', async () => {
    render(<GoldenSignboardPricing />)

    await waitFor(() => expect(api.fetchAdSignboardPricingDetail).toHaveBeenCalledWith(11))
    await waitFor(() => expect(screen.getByDisplayValue('舊定價')).toBeInTheDocument())
    expect(await screen.findByText('全澳商家對比')).toBeInTheDocument()
    expect(screen.getByText('全澳品類對比')).toBeInTheDocument()
    expect(screen.getByText('商圈商家對比')).toBeInTheDocument()
    expect(screen.getByText('商圈品類對比')).toBeInTheDocument()
    expect(screen.getAllByText('未定價').length).toBe(2)
  })
})
