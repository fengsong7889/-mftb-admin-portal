import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { AxiosError, type InternalAxiosRequestConfig } from 'axios'
import { message } from 'antd'
import { invalidateSystemNavigation, loadSystemNavigation } from '@/hooks/useSystemNavigation'
import request, { SILENT_HEADER, isBackendUnavailable, TOKEN_KEY, AUTH_UNAUTHORIZED_EVENT, SESSION_CONFLICT_EVENT, FORCE_LOGOUT_EVENT, ACCOUNT_DISABLED_EVENT } from './request'

vi.mock('antd', () => ({ message: { error: vi.fn() } }))

describe('API request 模块', () => {
  describe('常量导出', () => {
    it('TOKEN_KEY 为固定值', () => {
      expect(TOKEN_KEY).toBe('mftb_token')
    })

    it('全局事件名不冲突', () => {
      const events = [AUTH_UNAUTHORIZED_EVENT, SESSION_CONFLICT_EVENT, FORCE_LOGOUT_EVENT, ACCOUNT_DISABLED_EVENT]
      expect(new Set(events).size).toBe(events.length)
    })
  })

  describe('isBackendUnavailable', () => {
    it('非 axios 错误返回 false', () => {
      expect(isBackendUnavailable(new Error('普通错误'))).toBe(false)
      expect(isBackendUnavailable('string error')).toBe(false)
      expect(isBackendUnavailable(null)).toBe(false)
    })

    it('无响应（连接被拒/超时）视为后端不可用', () => {
      // 手动构造一个无 response 的 axios error
      const noResponseErr = Object.assign(new Error('Network Error'), {
        isAxiosError: true,
        response: undefined,
      })
      expect(isBackendUnavailable(noResponseErr)).toBe(true)
    })

    it('404 视为后端不可用', () => {
      const err = Object.assign(new Error('Not Found'), {
        isAxiosError: true,
        response: { status: 404 },
      })
      expect(isBackendUnavailable(err)).toBe(true)
    })

    it('5xx 视为后端不可用', () => {
      const err500 = Object.assign(new Error('Internal Server Error'), {
        isAxiosError: true,
        response: { status: 500 },
      })
      const err503 = Object.assign(new Error('Service Unavailable'), {
        isAxiosError: true,
        response: { status: 503 },
      })
      expect(isBackendUnavailable(err500)).toBe(true)
      expect(isBackendUnavailable(err503)).toBe(true)
    })

    it('400/401/403 等业务错误不视为后端不可用', () => {
      const err400 = Object.assign(new Error('Bad Request'), {
        isAxiosError: true,
        response: { status: 400 },
      })
      const err401 = Object.assign(new Error('Unauthorized'), {
        isAxiosError: true,
        response: { status: 401 },
      })
      const err403 = Object.assign(new Error('Forbidden'), {
        isAxiosError: true,
        response: { status: 403 },
      })
      expect(isBackendUnavailable(err400)).toBe(false)
      expect(isBackendUnavailable(err401)).toBe(false)
      expect(isBackendUnavailable(err403)).toBe(false)
    })
  })

  describe('系统导航请求路径', () => {
    it.each(['iam', 'ai'])('系统 %s 使用门户导航接口', async (systemCode) => {
      const originalAdapter = request.defaults.adapter
      const adapter = vi.fn(async (config: InternalAxiosRequestConfig) => ({
        status: 200,
        statusText: 'OK',
        headers: {},
        config,
        data: { code: 200, message: '操作成功', data: [] },
      }))
      request.defaults.adapter = adapter
      try {
        await expect(loadSystemNavigation(systemCode)).resolves.toEqual([])
        expect(adapter).toHaveBeenCalledTimes(1)
        expect(adapter.mock.calls[0][0]).toMatchObject({
          method: 'get',
          url: `/portal/systems/${systemCode}/navigation`,
        })
      } finally {
        request.defaults.adapter = originalAdapter
        invalidateSystemNavigation(systemCode)
      }
    })
  })

  describe('HTTP 错误提示（响应拦截器）', () => {
    const originalAdapter = request.defaults.adapter

    /** 用固定状态码的适配器驱动拦截器的错误分支 */
    function stubHttpStatus(status: number, data: unknown) {
      request.defaults.adapter = (config: InternalAxiosRequestConfig) => {
        const error = new AxiosError(
          `Request failed with status code ${status}`,
          undefined,
          config,
          undefined,
          { status, statusText: '', headers: {}, config, data },
        )
        return Promise.reject(error)
      }
    }

    afterEach(() => {
      request.defaults.adapter = originalAdapter
      vi.mocked(message.error).mockClear()
    })

    it('404 提示接口路径与排查指引，不再透出 axios 原文', async () => {
      stubHttpStatus(404, { code: 404, message: '請求的資源不存在' })
      await expect(request.get('/mcp/tools', { baseURL: '/api/' })).rejects.toBeInstanceOf(AxiosError)
      const tip = String(vi.mocked(message.error).mock.calls[0]?.[0])
      expect(message.error).toHaveBeenCalledTimes(1)
      expect(tip).toContain('接口或資源不存在（404）')
      expect(tip).toContain('/api/mcp/tools')
      expect(tip).toContain('後端版本是否已更新')
      expect(tip).not.toContain('Request failed with status code')
    })

    it('静默 404 不弹提示，但仍向调用方抛错', async () => {
      stubHttpStatus(404, {})
      await expect(request.get('/mcp/tools', {
        headers: { [SILENT_HEADER]: '1' },
      })).rejects.toBeInstanceOf(AxiosError)
      expect(message.error).not.toHaveBeenCalled()
    })

    it('绝对地址不拼接基础地址，也不展示查询参数或片段', async () => {
      stubHttpStatus(404, {})
      await expect(request.get('https://example.com/api/mcp/tools?token=test-only#fragment', {
        baseURL: '/ignored',
      })).rejects.toBeInstanceOf(AxiosError)
      const tip = String(vi.mocked(message.error).mock.calls[0]?.[0])
      expect(tip).toContain('https://example.com/api/mcp/tools')
      expect(tip).not.toContain('/ignored')
      expect(tip).not.toContain('test-only')
      expect(tip).not.toContain('fragment')
    })

    it('5xx 仍提示服务器异常', async () => {
      stubHttpStatus(503, { code: 503 })
      await expect(request.get('/mcp/tools')).rejects.toBeTruthy()
      expect(message.error).toHaveBeenCalledWith('服務器異常，請稍後重試')
    })
  })

  /*
   * 会话续期（2026-12-19）：令牌固定 24h 到期会把正在操作的人踢下线。
   * 每个用例重新加载模块：续期的单飞标记 / 失败冷却 / 最近操作时间都是模块级状态，不能串用例。
   */
  describe('会话续期（滑动过期）', () => {
    const HOUR = 3600
    const NOW = new Date('2026-12-19T09:00:00Z').getTime()
    const nowSec = NOW / 1000
    const b64url = (value: object) => btoa(JSON.stringify(value)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_')
    /** 只用来读 iat/exp 的假令牌：前端从不校验签名，签名段随意 */
    const fakeJwt = (iat: number, exp: number, tag = 'sig') => `${b64url({ alg: 'HS256' })}.${b64url({ sub: 'admin', iat, exp })}.${tag}`
    /** 已过半寿命（24h 令牌还剩 11h） */
    const dueToken = fakeJwt(nowSec - 13 * HOUR, nowSec + 11 * HOUR, 'due')
    const renewedToken = fakeJwt(nowSec, nowSec + 24 * HOUR, 'renewed')

    function stubRenewFetch(token: unknown = renewedToken) {
      const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => ({
        ok: true,
        json: async () => ({ code: 200, message: '操作成功', data: { token } }),
      }))
      vi.stubGlobal('fetch', fetchMock)
      return fetchMock
    }

    async function loadFresh() {
      vi.resetModules()
      return import('./request')
    }

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(NOW)
      localStorage.clear()
      sessionStorage.clear()
    })

    afterEach(() => {
      vi.useRealTimers()
      vi.unstubAllGlobals()
      localStorage.clear()
      sessionStorage.clear()
    })

    it('过半寿命 + 近期有操作 → 换发新令牌；只替换仍持有旧令牌的槽，商家账号槽不动', async () => {
      const mod = await loadFresh()
      localStorage.setItem(mod.TOKEN_KEY, dueToken)
      // APP 继承门户会话时两槽同值，必须一起换；否则门户槽到点过期，回到后台就被踢
      localStorage.setItem(mod.MERCHANT_STAFF_TOKEN_KEY, dueToken)
      localStorage.setItem(mod.MERCHANT_TOKEN_KEY, 'merchant-account-token')
      const fetchMock = stubRenewFetch()

      mod.renewSessionTokenIfDue(dueToken)

      await vi.waitFor(() => expect(localStorage.getItem(mod.TOKEN_KEY)).toBe(renewedToken))
      expect(localStorage.getItem(mod.MERCHANT_STAFF_TOKEN_KEY)).toBe(renewedToken)
      expect(localStorage.getItem(mod.MERCHANT_TOKEN_KEY)).toBe('merchant-account-token')
      expect(fetchMock).toHaveBeenCalledTimes(1)
      const [url, init] = fetchMock.mock.calls[0]
      expect(url).toMatch(/\/auth\/renew$/)
      expect(init).toMatchObject({ method: 'POST', headers: { Authorization: `Bearer ${dueToken}` } })
    })

    it('令牌还很新（未过半寿命）→ 不发续期请求', async () => {
      const mod = await loadFresh()
      const fresh = fakeJwt(nowSec - HOUR, nowSec + 23 * HOUR)
      localStorage.setItem(mod.TOKEN_KEY, fresh)
      const fetchMock = stubRenewFetch()

      mod.renewSessionTokenIfDue(fresh)

      expect(fetchMock).not.toHaveBeenCalled()
    })

    it('超过 30 分钟没有真实操作不续期（轮询不算操作）；用户一动就恢复续期', async () => {
      const mod = await loadFresh()
      localStorage.setItem(mod.TOKEN_KEY, dueToken)
      const fetchMock = stubRenewFetch()

      vi.setSystemTime(NOW + 31 * 60 * 1000)
      mod.renewSessionTokenIfDue(dueToken)
      expect(fetchMock).not.toHaveBeenCalled()

      window.dispatchEvent(new Event('pointerdown'))
      mod.renewSessionTokenIfDue(dueToken)
      await vi.waitFor(() => expect(localStorage.getItem(mod.TOKEN_KEY)).toBe(renewedToken))
      expect(fetchMock).toHaveBeenCalledTimes(1)
    })

    it('续期期间槽已被新登录换掉 → 不覆盖新令牌', async () => {
      const mod = await loadFresh()
      localStorage.setItem(mod.TOKEN_KEY, dueToken)
      let release: () => void = () => {}
      const gate = new Promise<void>((resolve) => { release = resolve })
      const fetchMock = vi.fn(async () => {
        await gate
        return { ok: true, json: async () => ({ code: 200, message: '', data: { token: renewedToken } }) }
      })
      vi.stubGlobal('fetch', fetchMock)

      mod.renewSessionTokenIfDue(dueToken)
      localStorage.setItem(mod.TOKEN_KEY, 'token-from-a-new-login')
      release()

      await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
      await new Promise((resolve) => setTimeout(resolve, 0))
      expect(localStorage.getItem(mod.TOKEN_KEY)).toBe('token-from-a-new-login')
    })

    it('不在可续期槽里的令牌（商家账号令牌）不续期；同一枚令牌并发只续一次', async () => {
      const mod = await loadFresh()
      localStorage.setItem(mod.MERCHANT_TOKEN_KEY, dueToken)
      const fetchMock = stubRenewFetch()

      mod.renewSessionTokenIfDue(dueToken)
      expect(fetchMock).not.toHaveBeenCalled()

      localStorage.setItem(mod.TOKEN_KEY, dueToken)
      mod.renewSessionTokenIfDue(dueToken)
      mod.renewSessionTokenIfDue(dueToken)
      await vi.waitFor(() => expect(localStorage.getItem(mod.TOKEN_KEY)).toBe(renewedToken))
      expect(fetchMock).toHaveBeenCalledTimes(1)
    })

    it('后端不给新令牌（会话已失效）→ 保留原令牌并冷却，不会每个请求都重试', async () => {
      const mod = await loadFresh()
      localStorage.setItem(mod.TOKEN_KEY, dueToken)
      const fetchMock = vi.fn(async () => ({ ok: true, json: async () => ({ code: 401, message: '未認證', data: null }) }))
      vi.stubGlobal('fetch', fetchMock)

      mod.renewSessionTokenIfDue(dueToken)
      await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
      await new Promise((resolve) => setTimeout(resolve, 0))
      mod.renewSessionTokenIfDue(dueToken)

      expect(fetchMock).toHaveBeenCalledTimes(1)
      expect(localStorage.getItem(mod.TOKEN_KEY)).toBe(dueToken)
    })

    it('axios 业务请求成功后自动判断续期：用的是这次请求实际携带的令牌', async () => {
      const mod = await loadFresh()
      localStorage.setItem(mod.TOKEN_KEY, dueToken)
      const fetchMock = stubRenewFetch()
      mod.default.defaults.adapter = async (config: InternalAxiosRequestConfig) => ({
        status: 200,
        statusText: 'OK',
        headers: {},
        config,
        data: { code: 200, message: '操作成功', data: [] },
      })

      await expect(mod.default.get('/portal/systems')).resolves.toEqual([])

      await vi.waitFor(() => expect(localStorage.getItem(mod.TOKEN_KEY)).toBe(renewedToken))
      expect(fetchMock.mock.calls[0][1]).toMatchObject({ headers: { Authorization: `Bearer ${dueToken}` } })
    })
  })
})
