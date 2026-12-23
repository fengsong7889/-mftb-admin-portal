/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属专有软件组成部分，完整许可见仓库根目录 LICENSE。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, cleanup } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
const mocks = vi.hoisted(() => ({ load: vi.fn(), edit: true, save: vi.fn() }))
vi.mock('@/api/billing', () => ({ fetchBillingMetadata: mocks.load, saveBillingCurrency: mocks.save, saveBillingTerritory: mocks.save, saveBillingDefault: mocks.save }))
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ hasPermission: () => mocks.edit }) }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('@/hooks/useColumnConfig', () => ({ useColumnConfig: () => ({ configComponent: null, applyConfig: (columns: unknown[]) => columns }) }))
vi.mock('@/components/HelpPopover', () => ({ default: () => <span>help</span> }))
import TerritoryCurrencyConfig from './index'
const metadata = { defaultTerritoryCode: 'MO', moneyMode: 'legacy_mop', contextVersion: '1',
  territories: [{ territoryCode: 'MO', countryCode: 'CN', currencyCode: 'MOP', nameZh: '中國-澳門', nameEn: 'China - Macao', nameKey: 'billing.territories.MO', enabled: true, version: 0 }],
  currencies: [{ currencyCode: 'MOP', nameZh: '澳門幣', nameEn: 'Macanese Pataca', symbol: 'MOP', minorUnit: 2, enabled: true, version: 0 }],
}
const show = (path = '/territory-currency-config') => render(<MemoryRouter initialEntries={[path]}><TerritoryCurrencyConfig /></MemoryRouter>)
beforeEach(() => { cleanup(); mocks.load.mockReset().mockResolvedValue(metadata); mocks.save.mockReset(); mocks.edit = true })
describe('地区币种配置入口', () => {
  it('展示真实元数据，不伪造已开通的多币种账本', async () => {
    show()
    expect(await screen.findByText('中國-澳門')).toBeInTheDocument()
    expect(screen.getByText('billing.mode: legacy_mop')).toBeInTheDocument()
    expect(mocks.save).not.toHaveBeenCalled()
  })
  it('view 权限不提供编辑与新增入口', async () => {
    mocks.edit = false
    show()
    await screen.findByText('中國-澳門')
    expect(screen.queryByRole('button', { name: 'billing.add' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'billing.edit' })).not.toBeInTheDocument()
  })
  it('读取失败可重试且不展示旧金额或虚构配置', async () => {
    mocks.load.mockRejectedValue(new Error('offline'))
    show()
    expect(await screen.findByText('billing.loadFailed')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'billing.retry' })).toBeInTheDocument()
    expect(screen.queryByText('中國-澳門')).not.toBeInTheDocument()
  })
  it('编辑币种不能修改代码与精度，未知记录禁用保存', async () => {
    show('/territory-currency-config?tab=currencies&edit=MOP')
    await waitFor(() => expect(screen.getByLabelText('billing.code')).toHaveValue('MOP'))
    expect(screen.getByLabelText('billing.code')).toBeDisabled()
    expect(screen.getByLabelText('billing.minorUnit')).toBeDisabled()
    cleanup()
    show('/territory-currency-config?tab=currencies&edit=USD')
    expect(await screen.findByText('billing.notFound')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'billing.save' })).toBeDisabled()
  })
  it('查询与重置作为搜索网格最后一格，与输入框同排而非另起一行右浮动', async () => {
    show()
    await screen.findByText('中國-澳門')
    expect(document.querySelector('.search-grid > .search-item')).toBeInTheDocument()
    expect(document.querySelector('.search-grid > .search-actions')).toBeInTheDocument()
    expect(document.querySelector('.search-section > .search-actions')).toBeNull()
  })
})
