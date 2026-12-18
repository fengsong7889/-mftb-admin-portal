/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { clearAppSessionAfterPasswordChange, isAppLoggedOut, merchantChangePassword, setSessionType } from './merchantAuth'
import { MERCHANT_TOKEN_KEY, MERCHANT_STAFF_TOKEN_KEY, MERCHANT_PROFILE_KEY, MERCHANT_STAFF_PROFILE_KEY, SESSION_TYPE_KEY, TOKEN_KEY } from './request'

const api = vi.hoisted(() => ({ post: vi.fn(), get: vi.fn() }))
vi.mock('./request', () => ({
  default: api, SILENT_HEADER: 'X-Silent-Request', resetUnauthorizedGuard: vi.fn(),
  TOKEN_KEY: 'mftb_token', MERCHANT_TOKEN_KEY: 'mftb_merchant_token',
  MERCHANT_PROFILE_KEY: 'mftb_merchant_profile', SESSION_TYPE_KEY: 'mftb_session_type',
  MERCHANT_STAFF_TOKEN_KEY: 'mftb_merchant_staff_token', MERCHANT_STAFF_PROFILE_KEY: 'mftb_merchant_staff_profile',
}))
beforeEach(() => { vi.clearAllMocks(); localStorage.clear(); sessionStorage.clear() })

describe('商家 APP 改密接口与本地清理', () => {
  it.each(['merchant', 'merchant-staff'] as const)('%s 改密后仅清自己的槽，不调用登出、不清门户或另一域', type => {
    localStorage.setItem(TOKEN_KEY, 'opaque-portal-session')
    localStorage.setItem(MERCHANT_TOKEN_KEY, 'opaque-merchant-session')
    localStorage.setItem(MERCHANT_STAFF_TOKEN_KEY, 'opaque-app-session')
    sessionStorage.setItem(MERCHANT_PROFILE_KEY, '{}')
    sessionStorage.setItem(MERCHANT_STAFF_PROFILE_KEY, '{}')
    setSessionType(type)
    clearAppSessionAfterPasswordChange()
    expect(localStorage.getItem(TOKEN_KEY)).toBe('opaque-portal-session')
    const removed = type === 'merchant' ? MERCHANT_TOKEN_KEY : MERCHANT_STAFF_TOKEN_KEY
    const retained = type === 'merchant' ? MERCHANT_STAFF_TOKEN_KEY : MERCHANT_TOKEN_KEY
    expect(localStorage.getItem(removed)).toBeNull()
    expect(localStorage.getItem(retained)).not.toBeNull()
    expect(sessionStorage.getItem(SESSION_TYPE_KEY)).toBeNull()
    expect(isAppLoggedOut()).toBe(true)
    expect(api.post).not.toHaveBeenCalled()
  })
  it('商家改密只发送口令字段，不接受目标账号身份', async () => {
    api.post.mockResolvedValue(undefined)
    const payload = { oldPassword: 'Old8!TreeKey', newPassword: 'Z9!RiverTree', confirmPassword: 'Z9!RiverTree' }
    await merchantChangePassword(payload)
    expect(api.post).toHaveBeenCalledWith('/merchant-auth/change-password', payload, expect.objectContaining({ headers: expect.any(Object) }))
  })
})
