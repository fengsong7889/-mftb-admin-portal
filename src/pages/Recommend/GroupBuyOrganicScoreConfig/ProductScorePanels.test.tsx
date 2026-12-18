/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ConfigProvider } from 'antd'
import { describe, expect, it, vi } from 'vitest'
import { GROUP_BUY_PRODUCT_RULES, mergeGroupBuyOrganicRules } from './catalog'
import { NewProductSupportPanel, ProductAfterSalesPanel, ProductSalesBalancePanel } from './ProductScorePanels'
import { normalizeNewProductSupportConfig, normalizeProductAfterSalesConfig, normalizeProductSalesBalanceConfig } from './productScoreConfig'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('antd', async original => ({ ...await original<typeof import('antd')>(), message: { warning: vi.fn(), success: vi.fn() } }))
const wrap = (element: React.ReactNode) => render(<ConfigProvider theme={{ token: { motion: false } }}>{element}</ConfigProvider>)

describe('团购商品计分独立目录与输入边界', () => {
  it('商品目录与门店互不串用，草稿只匹配本目录ID', () => {
    expect(GROUP_BUY_PRODUCT_RULES.map(rule => rule.id)).toEqual([
      'GB_P_COM_01', 'GB_P_PRD_01', 'GB_P_PLT_01', 'GB_P_PLT_02', 'GB_P_PLT_03',
    ])
    const rules = mergeGroupBuyOrganicRules({ rules: [{ id: 'GB_STB_05', name: '活動加分', score: 999 }] }, 'product')
    expect(rules).toHaveLength(5)
    expect(rules.every(rule => rule.id.startsWith('GB_P_'))).toBe(true)
    expect(rules.find(rule => rule.panel === 'activity')?.activityItems).toEqual([])
  })
  it('非法配置不造成白屏，也不把未配置分数当作0', () => {
    const config = normalizeProductSalesBalanceConfig({ regions: { MACAU: [{ maxSales: -1, score: '20' }] } })
    expect(config.regions.MACAU).toEqual([{ maxSales: null, score: null }])
    expect(config.regions.TAIPA.length).toBeGreaterThan(0)
    expect(normalizeNewProductSupportConfig({ score: -2 }).score).toBeNull()
    expect(normalizeProductAfterSalesConfig(null)).toEqual({ nonRefundableScore: null, flexibleRefundScore: null })
    wrap(<ProductSalesBalancePanel config={config} readOnly onSave={vi.fn()} />)
    expect(screen.queryByRole('button', { name: /編輯/ })).not.toBeInTheDocument()
    expect(screen.getAllByText(/未配置/).length).toBeGreaterThan(0)
  })
  it('新品扶持只配固定分，不新增天数，0分合法保存', async () => {
    const onSave = vi.fn()
    wrap(<NewProductSupportPanel config={{ score: null }} onSave={onSave} />)
    fireEvent.click(screen.getByRole('button', { name: '編輯新品扶持' }))
    expect(screen.queryByRole('spinbutton', { name: /天數/ })).not.toBeInTheDocument()
    fireEvent.change(screen.getByRole('spinbutton', { name: '新品扶持加分' }), { target: { value: '0' } })
    fireEvent.click(screen.getByRole('button', { name: /保\s*存/ }))
    await waitFor(() => expect(onSave).toHaveBeenCalledWith({ score: 0 }))
  })
  it('售后两种政策独立保存，未配置任一项不允许保存', async () => {
    const onSave = vi.fn()
    wrap(<ProductAfterSalesPanel config={{ nonRefundableScore: null, flexibleRefundScore: null }} onSave={onSave} />)
    fireEvent.click(screen.getByRole('button', { name: '編輯售後保障' }))
    fireEvent.change(screen.getByRole('spinbutton', { name: '不支持退款加分' }), { target: { value: '10' } })
    fireEvent.click(screen.getByRole('button', { name: /保\s*存/ }))
    await screen.findByText(/隨時退過期退加分需為/)
    expect(onSave).not.toHaveBeenCalled()
    fireEvent.change(screen.getByRole('spinbutton', { name: '隨時退過期退加分' }), { target: { value: '20' } })
    fireEvent.click(screen.getByRole('button', { name: /保\s*存/ }))
    await waitFor(() => expect(onSave).toHaveBeenCalledWith({ nonRefundableScore: 10, flexibleRefundScore: 20 }))
  })
  it('销量配置保存必须包含两个区域，隐藏区域缺门槛也被拒绝', async () => {
    const onSave = vi.fn()
    const config = normalizeProductSalesBalanceConfig({ statDays: 30, refreshMinutes: 60,
      regions: { MACAU: [{ maxSales: 10, score: 20 }], TAIPA: [{ maxSales: null, score: 10 }] } })
    wrap(<ProductSalesBalancePanel config={config} onSave={onSave} />)
    fireEvent.click(screen.getByRole('button', { name: '編輯商品流量均衡' }))
    fireEvent.click(screen.getByRole('button', { name: /保\s*存/ }))
    await screen.findByText(/氹仔.*門檻需為/)
    expect(onSave).not.toHaveBeenCalled()
  })
})
