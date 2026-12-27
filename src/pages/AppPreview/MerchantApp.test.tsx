/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createInstance } from 'i18next'
import { I18nextProvider } from 'react-i18next'
import zhTW from '@/i18n/locales/zh-TW.json'
import en from '@/i18n/locales/en.json'
import MerchantApp from './MerchantApp'
import type { MerchantScreen, MobileNavApi } from './nav'

const api = vi.hoisted(() => ({ kind: 'merchant', billingStatus: 'legacy', currencyCode: 'MOP', registerGuard: vi.fn(),
  merchantChangePassword: vi.fn(), changePassword: vi.fn(), clearAppSessionAfterPasswordChange: vi.fn(),
  merchantLogout: vi.fn(), merchantStaffLogout: vi.fn(),
}))
// 本组验收导航闭环；默认复现已受支持的 legacy_mop，会另外校验非 MOP 入口仍拒绝交易。
vi.mock('@/contexts/useBillingCurrency', () => ({ useBillingCurrency: () => ({
  status: api.billingStatus, currencyCode: api.currencyCode, registerGuard: api.registerGuard,
}) }))
vi.mock('@/api/auth', () => ({ changePassword: api.changePassword,
  getUserInfo: vi.fn().mockResolvedValue({ username: 'staff-user', name: '測試員工' }),
}))
vi.mock('@/api/merchantAuth', () => ({
  getSessionType: () => api.kind, isAppSession: () => true,
  isAppLoggedOut: () => false, inheritPlatformSession: () => null,
  clearAppLoggedOut: vi.fn(), markAppLoggedOut: vi.fn(),
  merchantLogout: api.merchantLogout, merchantStaffLogout: api.merchantStaffLogout,
  merchantChangePassword: api.merchantChangePassword, clearAppSessionAfterPasswordChange: api.clearAppSessionAfterPasswordChange,
  readMerchantProfile: () => ({ loginAccount: 'merchant-user', name: '測試商家' }),
  readStaffProfile: () => ({ username: 'staff-user', name: '測試員工' }),
  fetchMerchantProfile: vi.fn().mockResolvedValue({ loginAccount: 'merchant-user', name: '測試商家' }),
}))
vi.mock('./MerchantStorePicker', () => ({
  default: () => null, clearCurrentStore: vi.fn(),
  readCurrentStore: () => ({ storeCode: 'S1', storeName: '測試門店', brand: 'flashBee' }),
}))
vi.mock('./DeliveryOrders', () => ({ default: () => <div>訂單根屏</div> }))
vi.mock('./MerchantLogin', () => ({ default: () => <div>登入入口</div> }))
vi.mock('./MerchantGroupPicker', () => ({ default: () => null }))
vi.mock('./MerchantApply', () => ({ default: () => null }))
vi.mock('./MerchantProfile', () => ({ default: ({ onOpenAccountInfo }: { onOpenAccountInfo: () => void }) =>
  <button type="button" onClick={onOpenAccountInfo}>賬戶入口</button>,
}))
vi.mock('./MerchantChangePassword', () => ({ default: ({ submit, onChanged }: {
  submit: (payload: { oldPassword: string; newPassword: string; confirmPassword: string }) => Promise<void>
  onChanged: () => void
}) => <button type="button" onClick={() => { void submit({ oldPassword: 'Old8!TreeKey', newPassword: 'Z9!RiverTree', confirmPassword: 'Z9!RiverTree' }).then(onChanged) }}>確認修改</button> }))
vi.mock('./StoreBasicInfo', () => ({ default: () => null }))
vi.mock('./MerchantIntro', () => ({ default: () => null }))
vi.mock('./MerchantBuy', () => ({ default: () => null }))
vi.mock('./MerchantBalanceDetail', () => ({ default: () => <div>賬戶正文</div> }))
vi.mock('./MerchantGiftDetail', () => ({ default: ({ storeId }: { storeId: number }) => <div>贈送正文 {storeId}</div> }))
vi.mock('./MerchantPromoData', () => ({ default: () => null,
  MerchantPromotionPaths: ({ orderNo, date }: { orderNo: string; date?: string }) => <div>路徑正文 {orderNo} {date}</div>,
}))
vi.mock('./MerchantWeightScore', () => ({ default: () => <div>計分項正文</div> }))
vi.mock('./MerchantOrders', () => ({ OrdersScreen: () => null,
  OrderDetailScreen: ({ orderNo, initialSection }: { orderNo: string; initialSection?: string }) => <div>詳情正文 {orderNo} {initialSection}</div>,
}))
vi.mock('./MerchantPurchase', () => ({
  StoreStep: () => null, AlgoStep: () => null, CellsStep: () => null,
  CartStep: () => null, SuccessStep: () => null,
}))
vi.mock('./MerchantHome', () => ({ default: ({ nav }: { nav: MobileNavApi<MerchantScreen> }) => <div>
  <button type="button" onClick={() => nav.push({ key: 'weightScore' })}>權重入口</button>
  <button type="button" onClick={() => nav.push({ key: 'balanceDetail', groupCode: 'G1' })}>賬戶入口</button>
  <button type="button" onClick={() => nav.push({ key: 'giftDetail', storeId: 1 })}>贈送入口</button>
  <button type="button" onClick={() => nav.push({ key: 'promotionPaths', orderNo: 'ORDER1', date: '2026-12-19' })}>路徑入口</button>
  <button type="button" onClick={() => nav.push({ key: 'promoData', orderNo: 'ORDER1', algoType: 15 })}>舊數據入口</button>
</div> }))

const i18n = createInstance()
void i18n.init({ lng: 'zh-TW', fallbackLng: 'en', initAsync: false,
  resources: { 'zh-TW': { translation: zhTW }, en: { translation: en } },
  interpolation: { escapeValue: false } })
const mount = () => render(<I18nextProvider i18n={i18n}><MerchantApp /></I18nextProvider>)

beforeEach(async () => {
  vi.clearAllMocks()
  api.kind = 'merchant'
  api.billingStatus = 'legacy'
  api.currencyCode = 'MOP'
  api.changePassword.mockResolvedValue(undefined)
  api.merchantChangePassword.mockResolvedValue(undefined)
  sessionStorage.clear()
  history.replaceState({}, '')
  await i18n.changeLanguage('zh-TW')
})

describe('商户通入口与导航标题', () => {
  it.each(['merchant', 'merchant-staff'])('%s 改密按会话选择真实接口，成功后清APP槽而不再请求登出', async kind => {
    api.kind = kind
    const { container } = mount()
    fireEvent.click(screen.getByRole('button', { name: /我的$/ }))
    fireEvent.click(screen.getByRole('button', { name: '賬戶入口' }))
    expect(container.querySelector('.ap-navbar-title')).toHaveTextContent(zhTW.merchantApp.accountInfo)
    fireEvent.click(screen.getByRole('button', { name: zhTW.header.changePassword }))
    fireEvent.click(screen.getByRole('button', { name: '確認修改' }))
    const chosen = kind === 'merchant' ? api.merchantChangePassword : api.changePassword
    const excluded = kind === 'merchant' ? api.changePassword : api.merchantChangePassword
    await waitFor(() => expect(chosen).toHaveBeenCalledOnce())
    expect(excluded).not.toHaveBeenCalled()
    await screen.findByRole('dialog', { name: zhTW.merchantApp.passwordChanged })
    expect(api.clearAppSessionAfterPasswordChange).toHaveBeenCalledOnce()
    fireEvent.click(screen.getByRole('button', { name: zhTW.merchantApp.acknowledge }))
    await screen.findByText('登入入口')
    expect(api.merchantLogout).not.toHaveBeenCalled()
    expect(api.merchantStaffLogout).not.toHaveBeenCalled()
  })

  it('团购入口及进入后的首页统一为到店商户通，权重详情标题不变', () => {
    const { container } = mount()
    fireEvent.click(screen.getByRole('button', { name: /團購核銷$/ }))
    expect(screen.queryByText('團購推廣(商戶通)')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /到店商戶通$/ }))
    expect(container.querySelector('.ap-navbar-title')).toHaveTextContent('到店商戶通')
    fireEvent.click(screen.getByRole('button', { name: '權重入口' }))
    expect(container.querySelector('.ap-navbar-title')).toHaveTextContent('權重分詳情')
  })

  it('外卖入口仍是到家商户通，账户导航标题为虚拟推广金账户', () => {
    const { container } = mount()
    fireEvent.click(screen.getByRole('button', { name: /外賣管理$/ }))
    fireEvent.click(screen.getByRole('button', { name: /到家商戶通(?: right)?$/ }))
    expect(container.querySelector('.ap-navbar-title')).toHaveTextContent('到家商戶通')
    fireEvent.click(screen.getByRole('button', { name: '賬戶入口' }))
    expect(container.querySelector('.ap-navbar-title')).toHaveTextContent('虛擬推廣金賬戶')
  })

  it('可用赠送进入独立详情屏并显示统一标题', () => {
    const { container } = mount()
    fireEvent.click(screen.getByRole('button', { name: /外賣管理$/ }))
    fireEvent.click(screen.getByRole('button', { name: /到家商戶通(?: right)?$/ }))
    fireEvent.click(screen.getByRole('button', { name: '贈送入口' }))
    expect(container.querySelector('.ap-navbar-title')).toHaveTextContent(zhTW.merchantApp.metricGiftDays)
    expect(screen.getByText('贈送正文 1')).toBeInTheDocument()
  })

  it('曝光路径使用独立导航标题，旧数据入口进入同一订单详情', () => {
    const { container } = mount()
    fireEvent.click(screen.getByRole('button', { name: /團購核銷$/ }))
    fireEvent.click(screen.getByRole('button', { name: /到店商戶通$/ }))
    fireEvent.click(screen.getByRole('button', { name: '路徑入口' }))
    expect(container.querySelector('.ap-navbar-title')).toHaveTextContent(zhTW.appAdReport.pathDetail)
    expect(screen.getByText('路徑正文 ORDER1 2026-12-19')).toBeInTheDocument()
  })

  it('兼容旧推广数据入口，但不再展示另一套推广页面头部', () => {
    const { container } = mount()
    fireEvent.click(screen.getByRole('button', { name: /團購核銷$/ }))
    fireEvent.click(screen.getByRole('button', { name: /到店商戶通$/ }))
    fireEvent.click(screen.getByRole('button', { name: '舊數據入口' }))
    expect(container.querySelector('.ap-navbar-title')).toHaveTextContent(zhTW.orderDetail.detailTitle)
    expect(screen.getByText('詳情正文 ORDER1 promotion')).toBeInTheDocument()
  })

  it.each(['ready', 'error'])('币种状态 %s 且为 CNY 时只读历史，不开放旧 MOP 新购买', status => {
    api.billingStatus = status
    api.currencyCode = 'CNY'
    const view = mount()
    fireEvent.click(screen.getByRole('button', { name: /外賣管理$/ }))
    fireEvent.click(screen.getByRole('button', { name: /到家商戶通(?: right)?$/ }))
    expect(view.container).toHaveTextContent(status === 'error' ? zhTW.billing.loadFailed : zhTW.billing.safetyHint)
    expect(screen.queryByRole('button', { name: '權重入口' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: zhTW.adSales.viewOrders })).toBeInTheDocument()
  })

  it('到店商户通入口与标题随语言切换', async () => {
    await i18n.changeLanguage('en')
    const { container } = mount()
    fireEvent.click(screen.getByRole('button', { name: /團購核銷$/ }))
    fireEvent.click(screen.getByRole('button', { name: new RegExp(`${en.merchantApp.groupBuyPortal}$`) }))
    expect(container.querySelector('.ap-navbar-title')).toHaveTextContent(en.merchantApp.groupBuyPortal)
  })
})
