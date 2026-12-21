/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属专有软件组成部分，完整许可见仓库根目录 LICENSE。
 */
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { BillingCurrencyContext, type BillingCurrencyValue } from '@/contexts/BillingCurrencyContext'
import BillingTerritorySelect from './BillingTerritorySelect'
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key === 'billing.territories.MO' ? '中國-澳門' : key }) }))
const context = (status: BillingCurrencyValue['status']): BillingCurrencyValue => ({
  principalId: 'platform:1', status, epoch: 1, metadata: null, activeTerritory: null, currencyMetadata: null,
  currencyCode: null, contextVersion: null, refresh: vi.fn(async () => false), switchTerritory: vi.fn(async () => false),
  registerGuard: vi.fn(() => () => {}), captureRequest: vi.fn(() => { throw new Error('BILLING_CONTEXT_REQUIRED') }),
})
describe('国家地区版本兼容显示', () => {
  it('旧版显示既有中国-澳门，不能切到未配置地区，不重复请求 404', () => {
    const value = context('legacy')
    render(<BillingCurrencyContext.Provider value={value}><BillingTerritorySelect /></BillingCurrencyContext.Provider>)
    expect(screen.getByText('中國-澳門')).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'billing.territory' })).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'billing.retry' })).not.toBeInTheDocument()
    fireEvent.mouseDown(screen.getByRole('combobox'))
    expect(value.switchTerritory).not.toHaveBeenCalled()
    expect(value.refresh).not.toHaveBeenCalled()
    expect(value.metadata).toBeNull()
  })
  it('权限拒绝/故障错误仍显示重试，不伪造中国-澳门数据', () => {
    const value = context('error')
    render(<BillingCurrencyContext.Provider value={value}><BillingTerritorySelect /></BillingCurrencyContext.Provider>)
    expect(screen.queryByText('中國-澳門')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'billing.retry' }))
    expect(value.refresh).toHaveBeenCalledOnce()
  })
  it('未认证/加载中没有可交易地区，不生成默认 MOP 元数据', () => {
    const value = context('loading')
    render(<BillingCurrencyContext.Provider value={value}><BillingTerritorySelect /></BillingCurrencyContext.Provider>)
    expect(screen.getByRole('combobox')).toBeDisabled()
    expect(screen.queryByText('中國-澳門')).not.toBeInTheDocument()
  })
})
