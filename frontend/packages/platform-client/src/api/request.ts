import axios from 'axios'
import type { AxiosInstance, AxiosResponse, InternalAxiosRequestConfig } from 'axios'
import { message } from 'antd'
// 说明：本文件的用户提示故意保持繁中字面量而不接 i18n —— request.ts 被全站 import，
// 一旦静态引入 src/i18n，`i18n.use(initReactI18next)` 会在任何 mock react-i18next 的
// 测试里于模块加载期抛错（表现为整个测试文件 0 用例直接红）。要接 i18n 需改成惰性取值。

/** 后端统一响应结构 */
export interface ApiResult<T = unknown> {
  code: number
  message: string
  data: T
}

/** 本地存储的 Token key */
export const TOKEN_KEY = 'mftb_token'

/** 商家侧令牌与会话类型（会话类型放 sessionStorage，按标签页隔离；见 api/merchantAuth.ts） */
export const MERCHANT_TOKEN_KEY = 'mftb_merchant_token'
export const SESSION_TYPE_KEY = 'mftb_session_type'
export const MERCHANT_PROFILE_KEY = 'mftb_merchant_profile'

/**
 * 商家端 APP 内「平台员工」会话的令牌与主体。
 * 与门户平台令牌（TOKEN_KEY）互不覆盖：同一浏览器里门户保持原身份，
 * 商家端 APP 用自己的令牌槽，退出商家端只清这一槽。
 */
export const MERCHANT_STAFF_TOKEN_KEY = 'mftb_merchant_staff_token'
export const MERCHANT_STAFF_PROFILE_KEY = 'mftb_merchant_staff_profile'

/**
 * 自定义请求头：抑制全局错误提示
 * 当请求 config 中携带 { silent: true } 时，响应拦截器不会自动弹出错误 toast，
 * 由调用方自行处理错误提示（如登录接口的 mock 降级场景）。
 */
export const SILENT_HEADER = 'X-Request-Silent'

/** 业务成功状态码 */
const SUCCESS_CODE = 200
/** 未认证状态码 */
const UNAUTHORIZED_CODE = 401
/** 无权限状态码 */
const FORBIDDEN_CODE = 403
/** 接口或资源不存在状态码 */
const NOT_FOUND_CODE = 404
/** 空闲超时状态码（后端检测用户长时间无操作后返回） */
const SESSION_IDLE_TIMEOUT_CODE = 1004

/** 登录失效全局事件: AuthContext 监听后清除 React 登录态, 触发路由守卫跳回登录页 */
export const AUTH_UNAUTHORIZED_EVENT = 'auth:unauthorized'

/** 被顶下线全局事件: 账号在其他设备登录, 携带登录设备信息 */
export const SESSION_CONFLICT_EVENT = 'auth:session-conflict'

/** 被强制下线全局事件: 管理员操作下线, 携带操作人信息 */
export const FORCE_LOGOUT_EVENT = 'auth:force-logout'

/** 账号被停用全局事件: 登录时或在线时被停用 */
export const ACCOUNT_DISABLED_EVENT = 'auth:account-disabled'
/** 首次登录/密码被重置：必须先改密，业务接口一律被后端拒绝 */
export const PASSWORD_CHANGE_REQUIRED_EVENT = 'auth:password-change-required'

/**
 * 商家端 APP 会话失效事件（商家令牌或 APP 内平台员工令牌过期/被冻结）。
 * MerchantApp 监听后回到壳内登录屏，不把用户甩到门户登录页。
 */
export const APP_SESSION_UNAUTHORIZED_EVENT = 'app:session-unauthorized'

/** 被顶下线事件详情 */
export interface SessionConflictDetail {
  loginIp: string
  loginLocation: string
}

/** 被强制下线事件详情 */
export interface ForceLogoutDetail {
  operatorName: string
  operatorEmpId: string
}

/** 并发请求同时返回 401 时只处理一次, 登录成功后通过 resetUnauthorizedGuard 重置 */
let unauthorizedHandled = false

/**
 * 会话续期（滑动过期）。
 *
 * <p>后端令牌有固定有效期（jwt.expiration，默认 24h），以前到点就失效——持续在用的员工也会被踢回登录页
 * （2026-12-19 实测：前一天 16:56 登录，次日 16:56 起每个请求都是 JWT expired）。现在令牌过了一半寿命、
 * 且用户近期有真实操作时，向 /auth/renew 换发同一会话的新令牌：
 * <ul>
 *   <li>只认真实操作（点击 / 按键 / 滚轮 / 触摸），后台轮询不算：开着页面没人用的标签页不续期，照常到期退出；</li>
 *   <li>新令牌只替换「仍是这枚旧令牌」的槽（门户槽 / APP 内平台员工槽，继承门户会话时两槽同值），
 *       期间重新登录换了令牌的槽不会被覆盖；商家账号令牌没有服务端会话可续，不参与；</li>
 *   <li>走裸 fetch 而不是 axios：续期失败只能静默放弃，不能借响应拦截器的 401 分支把人登出。</li>
 * </ul>
 * 是否续期只是体验优化，安全边界仍在后端：会话校验全部通过才换发，登出 / 新登录 / 强制下线立即连续期令牌一起失效，
 * 空闲超时照旧由服务端裁决。
 */
const RENEWABLE_TOKEN_KEYS = [TOKEN_KEY, MERCHANT_STAFF_TOKEN_KEY]
/** 最近一次真实操作距今多久以内才续期 */
const RENEW_ACTIVITY_WINDOW_MS = 30 * 60 * 1000
/** 续期请求失败后的冷却，避免之后每个请求都重试一遍 */
const RENEW_RETRY_COOLDOWN_MS = 60 * 1000

let lastUserActivityAt = Date.now()
let renewingToken: string | null = null
let renewRetryAt = 0

if (typeof window !== 'undefined') {
  const markUserActivity = () => { lastUserActivityAt = Date.now() }
  for (const type of ['pointerdown', 'keydown', 'wheel', 'touchstart']) {
    window.addEventListener(type, markUserActivity, { capture: true, passive: true })
  }
}

/** 读令牌的签发 / 到期时间（秒）：只用来判断该不该续期，不做任何信任判断（签名由后端校验） */
function readTokenLifetime(token: string): { iat: number; exp: number } | null {
  const payload = token.split('.')[1]
  if (!payload) return null
  try {
    const base64 = payload.replace(/-/g, '+').replace(/_/g, '/')
    const claims = JSON.parse(atob(base64 + '='.repeat((4 - (base64.length % 4)) % 4))) as { iat?: unknown; exp?: unknown }
    return typeof claims.iat === 'number' && typeof claims.exp === 'number' && claims.exp > claims.iat
      ? { iat: claims.iat, exp: claims.exp }
      : null
  } catch {
    return null
  }
}

/**
 * 令牌已过半寿命、且近期有真实操作时，为同一会话换发新令牌（同一枚令牌同时只续一次）。
 * axios 成功响应与门户会话轮询（AuthContext）都会调它，不该续期时是纯本地判断，没有请求开销。
 */
export function renewSessionTokenIfDue(token: string | null | undefined): void {
  if (!token || renewingToken === token || Date.now() < renewRetryAt) return
  if (!RENEWABLE_TOKEN_KEYS.some(key => localStorage.getItem(key) === token)) return
  const lifetime = readTokenLifetime(token)
  if (!lifetime) return
  const nowSec = Date.now() / 1000
  if (nowSec >= lifetime.exp || lifetime.exp - nowSec > (lifetime.exp - lifetime.iat) / 2) return
  if (Date.now() - lastUserActivityAt > RENEW_ACTIVITY_WINDOW_MS) return
  renewingToken = token
  void requestTokenRenewal(token).finally(() => { renewingToken = null })
}

async function requestTokenRenewal(token: string): Promise<void> {
  try {
    const res = await fetch(`${resolveApiBaseUrl()}/auth/renew`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    })
    const body = res.ok ? await res.json() as ApiResult<{ token?: unknown } | null> : null
    const renewed = body?.code === SUCCESS_CODE ? body.data?.token : undefined
    if (typeof renewed !== 'string' || renewed.split('.').length !== 3) {
      renewRetryAt = Date.now() + RENEW_RETRY_COOLDOWN_MS
      return
    }
    for (const key of RENEWABLE_TOKEN_KEYS) {
      if (localStorage.getItem(key) === token) localStorage.setItem(key, renewed)
    }
  } catch {
    renewRetryAt = Date.now() + RENEW_RETRY_COOLDOWN_MS
  }
}

/** 这次请求实际携带的令牌（请求拦截器按会话类型选槽写入） */
function sentToken(config: InternalAxiosRequestConfig | undefined): string | null {
  const header = config?.headers?.Authorization
  return typeof header === 'string' && header.startsWith('Bearer ') ? header.slice('Bearer '.length) : null
}

/**
 * 计算 API 基础地址: 统一保证以 /api 结尾
 * 开发环境通过 Vite proxy 代理到后端 (见 vite.config.ts)
 * 生产环境通过 VITE_API_BASE_URL 环境变量指定后端地址（可不带 /api 前缀, 此处自动补全）
 *
 * <p>必须 export：生产前端与后端不同源（GitHub Pages 静态托管 + Sealos 后端），
 * 任何绕过 axios 的 fetch 直连都必须用它拼地址，否则请求会落到前端静态服务器并返回 405/404。
 */
export function resolveApiBaseUrl(): string {
  const raw = import.meta.env.VITE_API_BASE_URL as string | undefined
  if (!raw) return '/api'
  const trimmed = raw.replace(/\/+$/, '')
  return trimmed.endsWith('/api') ? trimmed : `${trimmed}/api`
}

/** 创建 axios 实例 */
const request: AxiosInstance = axios.create({
  baseURL: resolveApiBaseUrl(),
  timeout: 15000,
})

/** 请求拦截器: 自动携带 JWT Token（按当前标签页的会话类型选平台 / 商家 / APP 内平台员工令牌） */
request.interceptors.request.use(
  (config: InternalAxiosRequestConfig) => {
    const sessionType = sessionStorage.getItem(SESSION_TYPE_KEY)
    const tokenKey = sessionType === 'merchant'
      ? MERCHANT_TOKEN_KEY
      : sessionType === 'merchant-staff' ? MERCHANT_STAFF_TOKEN_KEY : TOKEN_KEY
    const token = localStorage.getItem(tokenKey)
    if (token) {
      config.headers.Authorization = `Bearer ${token}`
    }
    return config
  },
  (error) => Promise.reject(error),
)

/**
 * 登录类端点：账号口令错误、账号被冻结等会以业务码 401（甚至 HTTP 401）返回，
 * 这类响应**不是**「当前会话过期」，不能触发全局登出——否则在商家端 APP 里输错一次口令，
 * 就会把本浏览器里门户的平台令牌一起清掉（2026-12 商家端登录接入时实测的隐患）。
 *
 * <p>必须把 {@code /merchant-auth/login} 一并算进来：商家端 APP 登录屏先用商户账号体系试一次，
 * 再回退到平台员工体系（{@code /auth/app-login}）。用平台账号（如 admin）登录时第一步必然 401，
 * 若不认作登录端点，这里就会走 handleUnauthorized → 清掉门户的 mftb_token 并把整个浏览器
 * 弹回总后台登录页，用户看到的是「在 APP 里登了一次，门户被登出了」。
 */
function isLoginRequest(url: unknown): boolean {
  if (typeof url !== 'string') return false
  const path = url.split(/[?#]/)[0]
  return path.endsWith('/auth/login')
    || path.endsWith('/auth/app-login')
    || path.endsWith('/merchant-auth/login')
}

/** 响应拦截器: 统一处理业务错误与鉴权失效 */
request.interceptors.response.use(
  (response: AxiosResponse<ApiResult>) => {
    const res = response.data
    // 二进制下载（如 Markdown 导出）不包装 Result，直接返回文件，不能按业务 JSON 解析
    if (response.config.responseType === 'blob') {
      return res as never
    }
    // 业务成功: 直接返回 data（顺带判断本次携带的令牌是否该续期；登录类端点携带的是登录前的旧令牌，跳过）
    if (res.code === SUCCESS_CODE) {
      if (!isLoginRequest(response.config?.url)) renewSessionTokenIfDue(sentToken(response.config))
      return res.data as never
    }
    const silent = response.config?.headers?.[SILENT_HEADER] === '1'
    // 未认证: 区分「被顶下线」与「普通 Token 过期」
    if (res.code === UNAUTHORIZED_CODE) {
      // 登录端点的 401 是「账号或口令错误」，交由登录界面自己提示，不当会话过期处理
      if (isLoginRequest(response.config?.url)) {
        return Promise.reject(new Error(res.message || '帳號或口令錯誤'))
      }
      const data = res.data as { reason?: string; loginIp?: string; loginLocation?: string; operatorName?: string; operatorEmpId?: string } | null
      if (data?.reason === 'SESSION_CONFLICT') {
        // 被顶下线: 发送带设备信息的事件, 由 AuthContext 弹窗展示
        window.dispatchEvent(
          new CustomEvent(SESSION_CONFLICT_EVENT, {
            detail: { loginIp: data.loginIp || '', loginLocation: data.loginLocation || '' } as SessionConflictDetail,
          })
        )
      } else if (data?.reason === 'FORCE_LOGOUT') {
        // 被管理员强制下线: 发送带操作人信息的事件, 由 AuthContext 弹窗展示
        window.dispatchEvent(
          new CustomEvent(FORCE_LOGOUT_EVENT, {
            detail: { operatorName: data.operatorName || '', operatorEmpId: data.operatorEmpId || '' } as ForceLogoutDetail,
          })
        )
      } else if (data?.reason === 'ACCOUNT_DISABLED') {
        // 账号被停用: 发送事件, 由 AuthContext 或登录页弹窗展示
        window.dispatchEvent(new CustomEvent(ACCOUNT_DISABLED_EVENT))
        handleUnauthorized()
      } else {
        handleUnauthorized()
      }
      return Promise.reject(new Error(res.message || '登錄校驗已過期，請重新登錄'))
    }
    // 空闲超时: 后端检测到用户长时间无操作，强制登出并提示
    if (res.code === SESSION_IDLE_TIMEOUT_CODE) {
      handleUnauthorized(res.message || '您已长时间未操作，会话已过期')
      return Promise.reject(new Error(res.message))
    }
    // 业务层无权限: 后端权限模块以业务码 403 返回（如菜单/数据未授权）
    if (res.code === FORBIDDEN_CODE) {
      // 强制改密门禁：不是「缺授权」，而是账号尚未完成首次改密。
      // 不弹 toast（并发请求会刷屏），改由全局事件弹出不可跳过的改密窗口。
      if ((res.data as { reason?: string } | null)?.reason === 'PASSWORD_CHANGE_REQUIRED') {
        window.dispatchEvent(new CustomEvent(PASSWORD_CHANGE_REQUIRED_EVENT, {
          detail: { message: res.message || '' },
        }))
        return Promise.reject(new Error(res.message || '需先修改密碼'))
      }
      if (!silent) message.error(res.message || '您沒有權限執行此操作，請聯繫管理員授權')
      return Promise.reject(new Error(res.message || '无权限'))
    }
    // 其它业务错误: 弹出提示（除非调用方声明静默）
    if (!silent) {
      message.error(res.message || '請求失敗')
    }
    // 携带业务码抛出，便于调用方按 code 做精细化处理（如登录滑块验证 1005）
    const bizError = new Error(res.message || '請求失敗') as Error & { code?: number }
    bizError.code = res.code
    return Promise.reject(bizError)
  },
  async (error) => {
    // HTTP 层错误
    const status = error?.response?.status
    const silent = error?.config?.headers?.[SILENT_HEADER] === '1'
    if (status === UNAUTHORIZED_CODE) {
      // 登录端点的 401 同上：不是会话过期，不做全局登出
      if (isLoginRequest(error?.config?.url)) {
        const backendMsg = error?.response?.data?.message
        return Promise.reject(new Error(backendMsg || '帳號或口令錯誤'))
      }
      // 登录失效一律强制登出（handleUnauthorized 内部已做去重）
      handleUnauthorized()
    } else if (status === FORBIDDEN_CODE) {
      // HTTP 403: 优先展示后端返回的提示信息（Spring Security 拦截时可能无 body）
      const backendMsg = error?.response?.data?.message
      if (!silent) message.error(backendMsg || '您沒有權限執行此操作，請聯繫管理員授權')
    } else if (status === NOT_FOUND_CODE) {
      // HTTP 404 也可能是业务资源不存在；只展示路径，避免暴露查询参数。
      const url = typeof error?.config?.url === 'string' ? error.config.url : ''
      const baseURL = typeof error?.config?.baseURL === 'string' ? error.config.baseURL : ''
      const fullUrl = /^(?:https?:)?\/\//i.test(url)
        ? url
        : `${baseURL.replace(/\/+$/, '')}/${url.replace(/^\/+/, '')}`
      const path = fullUrl.split(/[?#]/)[0]
      if (!silent) message.error(`接口或資源不存在（404）：${path}，請檢查請求地址、資源是否存在及後端版本是否已更新`)
    } else if (status >= 500) {
      if (!silent) message.error('服務器異常，請稍後重試')
    } else {
      // 超时/断线必须给业务可读文案：axios 原文「timeout of 15000ms exceeded」「Network Error」
      // 是英文技术黑话，与界面语言不一致，用户也不知道能不能重试（超时那一路是评审 P0-7 改的，
      // 断线那一路当时漏了：2026-11-06 E2E 实测 4/5 个会议页面直接把 Network Error 抛给用户，
      // 而同一个系统的 #/meeting-room 已经写了人话——同一件事两套样貌）。
      //
      // 不仅要弹 toast，还要把 error.message 就地改写：页面级 Alert 读的就是 e.message，
      // 只修 toast 会修一半。但不能换成普通 Error——isBackendUnavailable 靠
      // axios.isAxiosError 判定「后端不可用」并降级到本地 Mock 数据，换掉就打断离线演示链路。
      const friendly = await friendlyNetworkMessage(error)
      if (friendly && typeof error?.message === 'string') error.message = friendly
      if (!silent && friendly) message.error(friendly)
    }
    return Promise.reject(error)
  },
)

/**
 * 断线/超时的人话文案（带 i18n）。
 * <p>返回 null 表示这不是「连接层」错误（比如 4xx 带响应体），沿用 axios 原信息。
 * <p>i18n 不在文件顶部静态 import，原因见文件头：会在 mock react-i18next 的测试里
 * 于模块加载期抛错；这里用动态 import 惰性取值，取不到就回落到繁中字面量。
 */
async function friendlyNetworkMessage(error: unknown): Promise<string | null> {
  const code = (error as { code?: string } | undefined)?.code
  const raw = typeof (error as Error | undefined)?.message === 'string' ? (error as Error).message : ''
  const timedOut = code === 'ECONNABORTED' || code === 'ETIMEDOUT' || /timeout/i.test(raw)
  const disconnected = code === 'ERR_NETWORK' || /network|failed to fetch|networkerror/i.test(raw)
  if (!timedOut && !disconnected) return null
  const key = timedOut ? 'common.requestTimeout' : 'common.networkError'
  const fallback = timedOut ? '網路回應逾時，請稍後重試' : '網路連線異常，請檢查網路後重試'
  try {
    const { default: i18n } = await import('@/i18n')
    const text = i18n.t(key, { defaultValue: fallback })
    return typeof text === 'string' && text.trim() ? text : fallback
  } catch {
    return fallback
  }
}

/**
 * 处理登录失效（Token 过期 / 被清除 / 无效）：
 * 清除本地登录信息, 提示用户, 并通知 AuthContext 同步清除 React 登录态,
 * 由路由守卫将用户带回登录页。并发 401 只处理一次。
 *
 * <p>这里**不再直接改 `window.location.hash`**：回跳目标是路由守卫（src/App.tsx 的
 * RedirectToLogin）的职责，它拿的是 react-router 的 location，本来就是准确值。
 * 旧实现在这里再拼一次 hash，与守卫形成两条并存实现：谁先跑完全取决于 401 落在
 * 哪一刻，而 `unauthorizedHandled` 去重只会让第一个 401 生效——并发首屏那批 401 里
 * 第一个发生时路由还没落地，拼出来的就是 `redirect=%2F`，用户重新登录后被送回门户，
 * 刚才那一页丢了（2026-11-06 E2E 两轮实测）。收归单一归属比再加一层兼容更可靠。
 */
function handleUnauthorized(customMessage?: string) {
  if (unauthorizedHandled) return
  unauthorizedHandled = true
  // 商家端 APP 会话（商家员工 / APP 内平台员工）：只清自己的令牌槽，门户平台令牌原样保留
  const sessionType = sessionStorage.getItem(SESSION_TYPE_KEY)
  if (sessionType === 'merchant' || sessionType === 'merchant-staff') {
    if (sessionType === 'merchant-staff') {
      localStorage.removeItem(MERCHANT_STAFF_TOKEN_KEY)
      sessionStorage.removeItem(MERCHANT_STAFF_PROFILE_KEY)
    } else {
      localStorage.removeItem(MERCHANT_TOKEN_KEY)
      sessionStorage.removeItem(MERCHANT_PROFILE_KEY)
    }
    sessionStorage.removeItem(SESSION_TYPE_KEY)
    message.error(customMessage || '登錄校驗已過期，請重新登錄')
    // 手机壳内由 MerchantApp 接管回登录屏；壳外（如网页端店鋪經營）仍回登录页
    window.dispatchEvent(new Event(APP_SESSION_UNAUTHORIZED_EVENT))
    if (!window.location.hash.startsWith('#/app-preview')) {
      window.location.hash = '#/login'
    }
    return
  }
  localStorage.removeItem(TOKEN_KEY)
  localStorage.removeItem('is_authenticated')
  localStorage.removeItem('user_info')
  message.error(customMessage || '登錄校驗已過期，請重新登錄')
  // 通知 AuthContext 清除 React 状态（isAuthenticated）；AppRoutes 会切到
  // `/login` + `*` → RedirectToLogin 分支，由它带上准确的 redirect 回登录页。
  // 公开页（#/m/…、#/asset-claim-sign、#/meeting-checkin 等）在 AppRoutes 里走独立分支，
  // 不被这个跳转影响，所以这里无需再列一份公开路径名单。
  window.dispatchEvent(new Event(AUTH_UNAUTHORIZED_EVENT))
}

/** 重新登录成功后重置登录失效标记, 保证同一 SPA 会话内再次过期仍可正常登出 */
export function resetUnauthorizedGuard() {
  unauthorizedHandled = false
}

/**
 * 判断错误是否为「后端不可用」类错误（网络异常 / 404 / 5xx）
 * 用于 API 层降级到本地 Mock 数据：本地未启动后端或静态部署时自动使用虚拟数据，
 * 后端可用时的业务错误（如参数校验失败）不会触发降级。
 */
export function isBackendUnavailable(error: unknown): boolean {
  if (!axios.isAxiosError(error)) return false
  const status = error.response?.status
  // 无响应（连接被拒/超时）、代理 404、服务端 5xx 均视为后端不可用
  return !status || status === 404 || status >= 500
}

export default request
