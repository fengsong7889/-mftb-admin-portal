/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属专有软件组成部分，完整许可见仓库根目录 LICENSE。
 */
import { StrictMode } from 'react'
import { act, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { BillingMetadata } from '@mftb/contracts/money'
const api = vi.hoisted(() => ({ fetchBillingMetadata: vi.fn() }))
vi.mock('../api/billing', () => api)
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
import { BillingCurrencyProvider } from './BillingCurrencyProvider'
import { useBillingCurrency } from './useBillingCurrency'
const metadata: BillingMetadata = { defaultTerritoryCode: 'MO', moneyMode: 'legacy_mop', contextVersion: '1',
  territories: [{ territoryCode: 'MO', countryCode: 'CN', currencyCode: 'MOP', nameZh: '中國-澳門', nameEn: 'China - Macao', nameKey: 'billing.territories.MO', enabled: true, version: 0 }],
  currencies: [{ currencyCode: 'MOP', nameZh: '澳門幣', nameEn: 'Pataca', symbol: 'MOP', minorUnit: 2, enabled: true, version: 0 }] }
function Probe() {
  const billing = useBillingCurrency()
  return <output data-testid="billing">{billing.principalId}|{billing.status}|{billing.currencyCode}</output>
}
beforeEach(() => { vi.clearAllMocks(); localStorage.clear(); sessionStorage.clear(); api.fetchBillingMetadata.mockResolvedValue(metadata) })
describe('单一交易 Provider 装配', () => {
  it('未认证不请求；认证后只加载一次，普通重渲染不重新请求', async () => {
    const view = render(<BillingCurrencyProvider principalId={null}><Probe /></BillingCurrencyProvider>)
    expect(api.fetchBillingMetadata).not.toHaveBeenCalled()
    view.rerender(<BillingCurrencyProvider principalId="platform:1"><Probe /></BillingCurrencyProvider>)
    await waitFor(() => expect(screen.getByTestId('billing')).toHaveTextContent('platform:1|ready|MOP'))
    view.rerender(<BillingCurrencyProvider principalId="platform:1"><Probe /></BillingCurrencyProvider>)
    expect(api.fetchBillingMetadata).toHaveBeenCalledTimes(1)
  })
  it('APP 商家主体无需门户员工登录态，换主体首屏不暴露旧钱包', async () => {
    const view = render(<BillingCurrencyProvider principalId="merchant:1"><Probe /></BillingCurrencyProvider>)
    await waitFor(() => expect(screen.getByTestId('billing')).toHaveTextContent('merchant:1|ready|MOP'))
    let resolve!: (value: BillingMetadata) => void
    api.fetchBillingMetadata.mockReturnValueOnce(new Promise<BillingMetadata>(r => { resolve = r }))
    view.rerender(<BillingCurrencyProvider principalId="merchant-staff:2"><Probe /></BillingCurrencyProvider>)
    expect(screen.getByTestId('billing')).toHaveTextContent('merchant-staff:2|loading|')
    expect(screen.getByTestId('billing')).not.toHaveTextContent('MOP')
    await act(async () => resolve(metadata))
    await waitFor(() => expect(screen.getByTestId('billing')).toHaveTextContent('merchant-staff:2|ready|MOP'))
    view.rerender(<BillingCurrencyProvider principalId={null}><Probe /></BillingCurrencyProvider>)
    expect(screen.getByTestId('billing')).not.toHaveTextContent('MOP')
  })
  it('StrictMode 清理和重装后正常就绪，首个失效请求 Abort', async () => {
    render(<StrictMode><BillingCurrencyProvider principalId="platform:1"><Probe /></BillingCurrencyProvider></StrictMode>)
    await waitFor(() => expect(screen.getByTestId('billing')).toHaveTextContent('platform:1|ready|MOP'))
    expect(api.fetchBillingMetadata).toHaveBeenCalledTimes(2)
    expect(api.fetchBillingMetadata.mock.calls[0][0].aborted).toBe(true)
  })
})
