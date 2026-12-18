/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createInstance } from 'i18next'
import { I18nextProvider } from 'react-i18next'
import zh from '@/i18n/locales/zh-TW.json'
import MerchantChangePassword from './MerchantChangePassword'

vi.mock('@/api/merchantAuth', () => ({
  getSessionType: () => 'merchant',
  readMerchantProfile: () => ({ loginAccount: 'merchant-user', name: '測試人員' }),
  readStaffProfile: () => null,
}))
const i18n = createInstance()
void i18n.init({ lng: 'zh-TW', initAsync: false, resources: { 'zh-TW': { translation: zh } }, interpolation: { escapeValue: false } })
const submit = vi.fn<(_: { oldPassword: string; newPassword: string; confirmPassword: string }) => Promise<void>>()
const changed = vi.fn()
const mount = () => render(<I18nextProvider i18n={i18n}><MerchantChangePassword submit={submit} onChanged={changed} /></I18nextProvider>)
const fill = (newPassword = 'Z9!RiverTree') => {
  fireEvent.change(screen.getByLabelText(zh.header.pwdLabelOld), { target: { value: 'Old8!TreeKey' } })
  fireEvent.change(screen.getByLabelText(zh.header.pwdLabelNew), { target: { value: newPassword } })
  fireEvent.change(screen.getByLabelText(zh.header.pwdLabelConfirm), { target: { value: newPassword } })
}
const confirm = () => fireEvent.click(screen.getByRole('button', { name: zh.merchantApp.confirmPasswordChange }))

beforeEach(() => { vi.clearAllMocks(); submit.mockResolvedValue(undefined) })

describe('移动端真实改密表单', () => {
  it('空字段逐项提示，不发改密请求', async () => {
    mount(); confirm()
    await screen.findByText(zh.header.pwdRequiredOld)
    expect(screen.getByText(zh.header.pwdRequiredNew)).toBeInTheDocument()
    expect(submit).not.toHaveBeenCalled()
  })
  it.each(['abc1', 'abcdefghijkl', 'password123!', 'merchant-user9!'])('弱口令 %s 被共享策略拒绝', async value => {
    mount(); fill(value); confirm()
    await waitFor(() => expect(screen.getByLabelText(zh.header.pwdLabelNew)).toHaveAttribute('aria-invalid', 'true'))
    expect(submit).not.toHaveBeenCalled()
  })
  it('两次不一致及新旧相同均不提交', async () => {
    mount(); fill()
    fireEvent.change(screen.getByLabelText(zh.header.pwdLabelConfirm), { target: { value: 'Another9!Key' } })
    confirm(); await screen.findByText(zh.header.pwdMismatch)
    expect(submit).not.toHaveBeenCalled()
    fireEvent.change(screen.getByLabelText(zh.header.pwdLabelOld), { target: { value: 'Z9!RiverTree' } })
    fireEvent.change(screen.getByLabelText(zh.header.pwdLabelConfirm), { target: { value: 'Z9!RiverTree' } })
    confirm(); await screen.findByText(zh.header.pwdSameAsOld)
    expect(submit).not.toHaveBeenCalled()
  })
  it('仅成功响应通知宿主，并清空全部密码，不把账号传给服务端', async () => {
    mount(); fill(); confirm()
    await waitFor(() => expect(changed).toHaveBeenCalledOnce())
    expect(submit).toHaveBeenCalledWith({ oldPassword: 'Old8!TreeKey', newPassword: 'Z9!RiverTree', confirmPassword: 'Z9!RiverTree' })
    expect(screen.getByLabelText(zh.header.pwdLabelOld)).toHaveValue('')
    expect(screen.getByLabelText(zh.header.pwdLabelNew)).toHaveValue('')
    expect(screen.getByLabelText(zh.header.pwdLabelConfirm)).toHaveValue('')
  })
  it('旧密码错误留在表单并可重新提交，不展示成功', async () => {
    submit.mockRejectedValueOnce(new Error('當前密碼不正確'))
    mount(); fill(); confirm()
    await screen.findByRole('alert')
    expect(screen.getByRole('alert')).toHaveTextContent('當前密碼不正確')
    expect(changed).not.toHaveBeenCalled()
    confirm(); await waitFor(() => expect(changed).toHaveBeenCalledOnce())
  })
  it('防止重复提交；退出页面后晚到的成功不回调', async () => {
    let resolve!: () => void
    submit.mockImplementation(() => new Promise<void>(done => { resolve = done }))
    const view = mount(); fill(); confirm(); confirm()
    await waitFor(() => expect(submit).toHaveBeenCalledOnce())
    expect(screen.getByLabelText(zh.header.pwdLabelOld)).toBeDisabled()
    view.unmount()
    await act(async () => { resolve() })
    expect(changed).not.toHaveBeenCalled()
  })
})
