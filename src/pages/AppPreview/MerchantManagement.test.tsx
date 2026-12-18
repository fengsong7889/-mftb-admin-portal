/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
import { fireEvent, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createInstance } from 'i18next'
import { I18nextProvider } from 'react-i18next'
import zh from '@/i18n/locales/zh-TW.json'
import MerchantAccountInfo from './MerchantAccountInfo'
import MerchantMarketingTools from './MerchantMarketingTools'
import MerchantPlatformActivities, { MerchantPlatformActivityDetail } from './MerchantPlatformActivities'
import type { MobileNavApi, MerchantScreen } from './nav'

const api = vi.hoisted(() => ({
  session: 'merchant', fetchMerchantProfile: vi.fn(), getUserInfo: vi.fn(),
  store: { storeCode: 'S1', brand: 'flashBee,mFood' },
}))
vi.mock('@/api/auth', () => ({ getUserInfo: api.getUserInfo }))
vi.mock('@/api/merchantAuth', () => ({
  getSessionType: () => api.session, fetchMerchantProfile: api.fetchMerchantProfile,
  readMerchantProfile: () => ({ loginAccount: 'cached-merchant', name: '快取姓名' }),
  readStaffProfile: () => ({ username: 'cached-staff', name: '快取員工' }),
}))
vi.mock('./MerchantStorePicker', () => ({ readCurrentStore: () => api.store }))
const i18n = createInstance()
void i18n.init({ lng: 'zh-TW', initAsync: false, resources: { 'zh-TW': { translation: zh } }, interpolation: { escapeValue: false } })
const mount = (element: ReactNode) => render(<I18nextProvider i18n={i18n}>{element}</I18nextProvider>)
const onLogout = vi.fn(), onChange = vi.fn()
beforeEach(() => {
  vi.clearAllMocks(); api.session = 'merchant'; api.store = { storeCode: 'S1', brand: 'flashBee,mFood' }
  api.fetchMerchantProfile.mockResolvedValue({ loginAccount: 'server-merchant', name: '服務端姓名' })
  api.getUserInfo.mockResolvedValue({ username: 'server-staff', name: '服務端員工' })
})

describe('账户信息与经营入口第二阶段', () => {
  it.each(['merchant', 'merchant-staff'])('%s 的账户资料按本人会话取数，只有改密可编辑', async session => {
    api.session = session
    const { container } = mount(<MerchantAccountInfo onLogout={onLogout} onChangePassword={onChange} />)
    await screen.findByText(session === 'merchant' ? 'server-merchant' : 'server-staff')
    expect(container.querySelectorAll('input')).toHaveLength(0)
    expect(container.querySelectorAll('.ap-account-value')[2]).toHaveTextContent('--')
    fireEvent.click(screen.getByRole('button', { name: zh.header.changePassword }))
    expect(onChange).toHaveBeenCalledOnce()
    fireEvent.click(screen.getByRole('button', { name: zh.merchantApp.logout }))
    expect(onLogout).toHaveBeenCalledOnce()
    expect(session === 'merchant' ? api.getUserInfo : api.fetchMerchantProfile).not.toHaveBeenCalled()
  })
  it('资料读取失败清除陈旧快取，可重试', async () => {
    api.fetchMerchantProfile.mockRejectedValueOnce(new Error('403'))
    mount(<MerchantAccountInfo onLogout={onLogout} onChangePassword={onChange} />)
    await screen.findByRole('alert')
    expect(screen.queryByText('cached-merchant')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: zh.merchantApp.retry }))
    await screen.findByText('server-merchant')
  })
  it('14项工具保留说明，未知状态不能冒充使用中，不能保存配置', async () => {
    const { container } = mount(<MerchantMarketingTools />)
    expect(container.querySelectorAll('.ap-marketing-card')).toHaveLength(14)
    expect(container.querySelectorAll('.ap-marketing-card.is-using')).toHaveLength(0)
    for (const node of container.querySelectorAll('.ap-marketing-status')) expect(node.textContent).toBe(zh.merchantApp.toolStatusPending)
    fireEvent.click(screen.getByRole('button', { name: /折扣商品/ }))
    const dialog = await screen.findByRole('dialog', { name: '折扣商品' })
    expect(dialog).toHaveTextContent(zh.merchantApp.marketing.discount.description)
    expect(screen.getByRole('button', { name: zh.merchantApp.settingsUnavailable })).toBeDisabled()
  })
  it('平台活动不展示虚构海报、报名数量与审批结果，品牌切换不越门店品牌', async () => {
    api.store.brand = 'flashBee'
    const { container } = mount(<MerchantPlatformActivities nav={{ push: vi.fn() } as unknown as MobileNavApi<MerchantScreen>} />)
    expect(screen.getByRole('tab', { name: 'mFood' })).toBeDisabled()
    expect(screen.getByRole('tab', { name: '閃蜂' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('button', { name: zh.merchantApp.viewActivities })).toBeDisabled()
    expect(container.querySelectorAll('.ap-platform-cover img')).toHaveLength(0)
    expect(container.querySelectorAll('.ap-platform-card')).toHaveLength(0)
    expect(container.textContent).toContain('--')
    expect(container.textContent).not.toContain('開學狂歡滿減季')
  })
  it('过期原型详情导航不复活虚构活动或允许提交报名', () => {
    mount(<MerchantPlatformActivityDetail activityId="mf-red" enroll />)
    expect(screen.getByRole('button', { name: zh.merchantApp.enrollmentUnavailable })).toBeDisabled()
    expect(screen.queryByText('開學狂歡滿減季')).not.toBeInTheDocument()
  })
})
