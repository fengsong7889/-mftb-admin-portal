/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import GiftDetailPage from './GiftDetailPage'

const session = vi.hoisted(() => ({
  store: { storeCode: 'S1', bizChannel: '1,3' } as { storeCode: string; bizChannel: string } | null,
  business: 'delivery' as 'delivery' | 'groupBuy',
  setBusiness: vi.fn(),
  stores: [{ storeCode: 'S1', bizChannel: '1,3' }] as Record<string, unknown>[],
  loading: false,
  error: null as string | null,
  retry: vi.fn(),
}))

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('@/pages/MerchantSession/MerchantSessionContext', () => ({ useMerchantSession: () => session }))
vi.mock('./GiftDetail', () => ({
  default: ({ embedded }: { embedded?: boolean }) => <div data-testid="gift-ledger">{embedded ? 'embedded' : 'standalone'}</div>,
}))

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/promotion-sales-config/gift-ledger']}>
      <GiftDetailPage />
    </MemoryRouter>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  session.store = { storeCode: 'S1', bizChannel: '1,3' }
  session.business = 'delivery'
  session.stores = [{ storeCode: 'S1', bizChannel: '1,3' }]
  session.loading = false
  session.error = null
})

describe('赠送明细页（门店维度，业务频道 Tab，无横幅）', () => {
  it('不渲染页头横幅，业务 Tab 紧贴账本上方，文案复用赠送管理同款（waterfall 命名空间）', () => {
    const { container } = renderPage()
    expect(screen.getByTestId('gift-detail-page')).toBeInTheDocument()
    expect(screen.getByTestId('gift-ledger').textContent).toBe('embedded')
    expect(screen.queryByText('giftDetail')).not.toBeInTheDocument()
    expect(screen.queryByText('giftDetailSubtitle')).not.toBeInTheDocument()
    expect(screen.queryByText('backToPurchase')).not.toBeInTheDocument()
    expect(container.querySelector('.merchant-promotion-page-header')).toBeNull()
    expect(screen.getByRole('tab', { name: 'bizDelivery' })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'bizGroupBuy' })).toBeInTheDocument()
  })

  it('Tab 跟随会话业务频道，切换写回会话（URL ?biz 由会话同步）', async () => {
    renderPage()
    expect(screen.getByRole('tab', { name: 'bizDelivery' }).getAttribute('aria-selected')).toBe('true')
    await userEvent.click(screen.getByRole('tab', { name: 'bizGroupBuy' }))
    expect(session.setBusiness).toHaveBeenCalledWith('groupBuy')
  })

  it('门店无团购资格时团购 Tab 禁用（与上下文条同口径），外卖仍可选', () => {
    session.store = { storeCode: 'S1', bizChannel: '1' }
    renderPage()
    // antd 的 disabled 類掛在 .ant-tabs-tab 父節點，role=tab 是其內層 btn
    const groupBuyTab = screen.getByRole('tab', { name: 'bizGroupBuy' }).closest('.ant-tabs-tab') as HTMLElement
    expect(groupBuyTab.classList.contains('ant-tabs-tab-disabled')).toBe(true)
    const deliveryTab = screen.getByRole('tab', { name: 'bizDelivery' }).closest('.ant-tabs-tab') as HTMLElement
    expect(deliveryTab.classList.contains('ant-tabs-tab-disabled')).toBe(false)
  })
})