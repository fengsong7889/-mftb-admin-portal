/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import CreditsDetail from './CreditsDetail'

const session = vi.hoisted(() => ({
  stores: [{ storeCode: 'S1', storeName: '澳門總店', groupCode: 'G1', brand: 'mFood,flashBee' }] as Record<string, unknown>[],
  loading: false,
  error: null as string | null,
  retry: vi.fn(),
}))

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('@/pages/MerchantSession/MerchantSessionContext', () => ({ useMerchantSession: () => session }))
vi.mock('./BalanceDetail', () => ({
  default: ({ embedded }: { embedded?: boolean }) => <div data-testid="balance-ledger">{embedded ? 'embedded' : 'standalone'}</div>,
}))

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/promotion-sales-config/credits']}>
      <CreditsDetail />
    </MemoryRouter>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  session.stores = [{ storeCode: 'S1', storeName: '澳門總店', groupCode: 'G1', brand: 'mFood,flashBee' }]
  session.loading = false
  session.error = null
})

describe('推广金明细页（标准列表页，无页头标题）', () => {
  it('直接嵌入推广金账本，不渲染页头标题/副标题/返回按钮与 meta 行', () => {
    const { container } = renderPage()
    expect(screen.getByTestId('credits-detail-page')).toBeInTheDocument()
    expect(screen.getByTestId('balance-ledger').textContent).toBe('embedded')
    expect(screen.queryByText('creditsDetailTitle')).not.toBeInTheDocument()
    expect(screen.queryByText('creditsDetailSubtitle')).not.toBeInTheDocument()
    expect(screen.queryByText('backToPurchase')).not.toBeInTheDocument()
    expect(container.querySelector('.merchant-credits-detail__meta')).toBeNull()
    expect(container.querySelector('.merchant-promotion-page-header')).toBeNull()
    expect(screen.queryByRole('tab')).not.toBeInTheDocument()
  })

  it('会话加载中/失败/无门店各有兜底，不让账本空转', () => {
    session.loading = true
    const { unmount } = renderPage()
    expect(screen.getByText('loadingStores')).toBeInTheDocument()
    expect(screen.queryByTestId('balance-ledger')).not.toBeInTheDocument()
    unmount()
    session.loading = false
    session.error = 'network down'
    const failed = renderPage()
    expect(screen.getByText('network down')).toBeInTheDocument()
    expect(screen.getByText('retry')).toBeInTheDocument()
    failed.unmount()
    session.error = null
    session.stores = []
    renderPage()
    expect(screen.getByText('noStores')).toBeInTheDocument()
    expect(screen.queryByTestId('balance-ledger')).not.toBeInTheDocument()
  })
})