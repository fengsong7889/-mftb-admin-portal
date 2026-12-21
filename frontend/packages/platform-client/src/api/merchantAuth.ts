/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
import request, {
  MERCHANT_PROFILE_KEY,
  MERCHANT_STAFF_PROFILE_KEY,
  MERCHANT_STAFF_TOKEN_KEY,
  MERCHANT_TOKEN_KEY,
  SESSION_TYPE_KEY,
  SILENT_HEADER,
  TOKEN_KEY,
  resetUnauthorizedGuard,
} from './request'
import type { LoginResult } from './auth'

/**
 * 商家侧会话。
 *
 * 与平台会话并存、互不覆盖：
 * - 令牌放 localStorage（刷新后仍在）；
 * - 会话类型放 sessionStorage（按标签页隔离），请求拦截器据此决定带哪个令牌。
 *   这样同一浏览器里平台页面与商家端预览可以各自保持会话，退出商家端后切回平台令牌即可。
 *
 * `merchant-staff` 是商家端 APP 里的「平台员工」会话：账号走平台体系（/auth/login），
 * 但令牌存在自己的槽里，不覆盖门户的平台令牌（TOKEN_KEY）。
 */
export type SessionType = 'platform' | 'merchant' | 'merchant-staff'

/** 当前登录的商家员工（/merchant-auth/me） */
export interface MerchantProfile {
  accountId: number
  loginAccount: string
  name: string
  groupId: number | null
  groupCode?: string | null
  roleId: number | null
  storeIds: number[]
  storeCodes?: string[]
  brands?: string[]
}

/** 登录返回（/merchant-auth/login） */
export interface MerchantLoginResult {
  token: string
  accountId: number
  name: string
  loginAccount: string
  groupId: number | null
  roleId: number | null
  storeIds: number[]
}

/** 商家端 APP 内登录的平台员工主体（仅用于界面展示身份，权限一律由后端裁决） */
export interface StaffProfile {
  userId: number
  username: string
  name: string
  empId?: string
  department?: string
  /** true=继承门户会话进入（令牌就是门户令牌），APP 退出时不得调服务端撤销，否则会把门户一起登出 */
  inherited?: boolean
}

/** 商家端 APP 主动退出标记（按标签页）：本次进入不再自动继承门户会话，否则用户回不到登录页 */
const APP_LOGGED_OUT_KEY = 'mftb_app_logged_out'

/** 本标签页是否已在 APP 内主动退出过 */
export function isAppLoggedOut(): boolean {
  return sessionStorage.getItem(APP_LOGGED_OUT_KEY) === '1'
}

/** 标记「已在 APP 内主动退出」：直到离开 APP 页或重新登录成功前，不再自动继承门户会话 */
export function markAppLoggedOut(): void {
  sessionStorage.setItem(APP_LOGGED_OUT_KEY, '1')
}

/** 清除主动退出标记（重新登录成功 / 离开 APP 页时） */
export function clearAppLoggedOut(): void {
  sessionStorage.removeItem(APP_LOGGED_OUT_KEY)
}

/** 当前标签页的会话类型（缺省按平台处理，保持既有行为不变） */
export function getSessionType(): SessionType {
  const raw = sessionStorage.getItem(SESSION_TYPE_KEY)
  return raw === 'merchant' || raw === 'merchant-staff' ? raw : 'platform'
}

/** 同标签页身份变化通知；不携带令牌，交易 Context 据此失效旧主体请求。 */
export const APP_SESSION_CHANGED_EVENT = 'merchant:session-changed'
/** 切换当前标签页的会话类型（不删任何令牌，只决定后续请求带哪个） */
export function setSessionType(type: SessionType): void {
  sessionStorage.setItem(SESSION_TYPE_KEY, type)
  window.dispatchEvent(new Event(APP_SESSION_CHANGED_EVENT))
}
function clearSessionType(): void {
  sessionStorage.removeItem(SESSION_TYPE_KEY)
  window.dispatchEvent(new Event(APP_SESSION_CHANGED_EVENT))
}

/** 本标签页是否处于「已登录的商家会话」（网页端店鋪經營与路由分支按这个判定） */
export function isMerchantSession(): boolean {
  return getSessionType() === 'merchant' && !!localStorage.getItem(MERCHANT_TOKEN_KEY)
}

/** 商家端 APP 是否已有可用会话（商家员工或 APP 内平台员工任一） */
export function isAppSession(): boolean {
  const type = getSessionType()
  if (type === 'merchant') return !!localStorage.getItem(MERCHANT_TOKEN_KEY)
  if (type === 'merchant-staff') return !!localStorage.getItem(MERCHANT_STAFF_TOKEN_KEY)
  return false
}

/** 本浏览器是否还留着平台令牌（商家端预览退出时据此决定能否切回平台） */
export function hasPlatformToken(): boolean {
  return !!localStorage.getItem(TOKEN_KEY)
}

/**
 * 继承门户会话：门户已登录时，商家端 APP 直接以当前平台员工身份进入，不再输入口令。
 *
 * <p>做法：把门户令牌复制到 APP 自己的令牌槽并切会话类型。服务端仍按平台令牌校验
 * （比对 sys_user.active_token），因此不会产生第二次登录、不会顶掉任何会话；
 * APP 退出时只清这个槽，门户的 mftb_token 原样保留。
 *
 * <p>不继承的情况：没有门户令牌；门户账号处于「必须先改密」（后端对业务接口一律 403，壳内无改密入口）。
 */
export function inheritPlatformSession(): StaffProfile | null {
  const token = localStorage.getItem(TOKEN_KEY)
  if (!token) return null
  let profile: StaffProfile = { userId: 0, username: '', name: '', inherited: true }
  try {
    const raw = localStorage.getItem('user_info')
    if (raw) {
      const info = JSON.parse(raw) as {
        id?: number
        username?: string
        name?: string
        empId?: string
        department?: string
        mustChangePassword?: boolean
      }
      if (info?.mustChangePassword) return null
      profile = {
        userId: Number(info?.id ?? 0),
        username: info?.username ?? '',
        name: info?.name ?? '',
        empId: info?.empId,
        department: info?.department,
        inherited: true,
      }
    }
  } catch {
    // 门户缓存结构异常：仍按「有令牌」继承，主体信息留空（只影响界面展示名）
  }
  localStorage.setItem(MERCHANT_STAFF_TOKEN_KEY, token)
  sessionStorage.setItem(MERCHANT_STAFF_PROFILE_KEY, JSON.stringify(profile))
  setSessionType('merchant-staff')
  resetUnauthorizedGuard()
  return profile
}

/** 读取登录时缓存的主体，用于首屏秒出名称，随后由 /me 刷新 */
export function readMerchantProfile(): MerchantProfile | null {
  const raw = sessionStorage.getItem(MERCHANT_PROFILE_KEY)
  if (!raw) return null
  try {
    return JSON.parse(raw) as MerchantProfile
  } catch {
    return null
  }
}

function writeMerchantProfile(result: MerchantLoginResult): void {
  const profile: MerchantProfile = {
    accountId: result.accountId,
    loginAccount: result.loginAccount,
    name: result.name,
    groupId: result.groupId,
    roleId: result.roleId,
    storeIds: result.storeIds ?? [],
  }
  sessionStorage.setItem(MERCHANT_PROFILE_KEY, JSON.stringify(profile))
}

/**
 * 商家账号口令登录：成功后把本标签页切成商家会话。
 *
 * @param options.silent 静默标记：壳内登录屏自己弹提示，避免与全局拦截器重复弹两次。
 *                       网页登录页不传，保持既有行为。
 */
export async function merchantLogin(
  loginAccount: string,
  password: string,
  options?: { silent?: boolean },
): Promise<MerchantLoginResult> {
  const result = await request.post<unknown, MerchantLoginResult>('/merchant-auth/login', {
    loginAccount,
    password,
  }, options?.silent ? { headers: { [SILENT_HEADER]: '1' } } : undefined)
  localStorage.setItem(MERCHANT_TOKEN_KEY, result.token)
  writeMerchantProfile(result)
  setSessionType('merchant')
  resetUnauthorizedGuard()
  return result
}

/** 读取 APP 内平台员工主体（登录时缓存，仅展示用） */
export function readStaffProfile(): StaffProfile | null {
  const raw = sessionStorage.getItem(MERCHANT_STAFF_PROFILE_KEY)
  if (!raw) return null
  try {
    return JSON.parse(raw) as StaffProfile
  } catch {
    return null
  }
}

/**
 * 平台员工登录商家端 APP：走商家端专用端点 /auth/app-login，令牌存独立槽（不覆盖门户平台令牌）。
 *
 * 为什么不用 /auth/login：平台登录是单设备会话（sys_user.active_token），
 * 商家端再登一次会把后台已登录的会话顶下线；/auth/app-login 写的是 active_app_token，
 * 后台与 APP 可以同时在线（2026-12-15 用户定版）。
 *
 * 安全口径：
 * - 账号、口令、账号状态、失败次数与滑块门槛全部由后端裁决（与后台登录同一套校验），前端不参与；
 * - 必须改密的账号不放行：后端会对业务接口一律 403，壳内没有改密入口，放进去只会看到一片报错；
 * - 请求带静默标记，错误提示由登录屏统一给出（全局拦截器不重复弹）。
 *
 * @throws Error 携带后端文案；业务码 1005（需安全验证）时 error.code === 1005
 */
export async function merchantStaffLogin(
  username: string,
  password: string,
  captchaToken?: string,
): Promise<StaffProfile> {
  const result = await request.post<unknown, LoginResult>('/auth/app-login', {
    username,
    password,
    captchaToken,
  }, { headers: { [SILENT_HEADER]: '1' } })
  if (!result?.token || !result?.userInfo) {
    throw new Error('服務端返回異常，請稍後重試')
  }
  if (result.userInfo.mustChangePassword) {
    throw new Error('首次登入或密碼已被重置，請先在網頁端修改密碼後再登入')
  }
  const profile: StaffProfile = {
    userId: result.userInfo.id,
    username: result.userInfo.username,
    name: result.userInfo.name,
    empId: result.userInfo.empId,
    department: result.userInfo.department,
  }
  localStorage.setItem(MERCHANT_STAFF_TOKEN_KEY, result.token)
  sessionStorage.setItem(MERCHANT_STAFF_PROFILE_KEY, JSON.stringify(profile))
  setSessionType('merchant-staff')
  resetUnauthorizedGuard()
  return profile
}

/** 拉取当前商家主体（商家令牌失效时抛 401） */
export function fetchMerchantProfile(): Promise<MerchantProfile> {
  return request.get<unknown, MerchantProfile>('/merchant-auth/me')
}

/**
 * 商家员工自助改密。
 * <p>服务端会校验旧口令、跑与平台同一套强度策略，并递增 token_version——
 * 改密前签发的令牌在下一个请求就失效，所以调用方**必须**清会话并跳登录页，
 * 不能继续拿着旧令牌访问。
 * <p>带静默标记：失败原因（当前密码不正确/连续输错锁定/不符合策略）由改密表单统一展示，
 * 不跟全局拦截器弹两次。
 * <p>前端校验只是 UX：账号身份由后端从认证主体取，长度/强度后端同样重验。
 */
export function merchantChangePassword(payload: {
  oldPassword: string
  newPassword: string
  confirmPassword: string
}): Promise<void> {
  return request.post<unknown, void>('/merchant-auth/change-password', payload, {
    headers: { [SILENT_HEADER]: '1' },
  })
}

/** 改密已撤销旧会话：只清 APP 本地槽，不再请求登出接口，也不触碰门户令牌。 */
export function clearAppSessionAfterPasswordChange(): void {
  const type = getSessionType()
  if (type === 'merchant-staff') {
    localStorage.removeItem(MERCHANT_STAFF_TOKEN_KEY)
    sessionStorage.removeItem(MERCHANT_STAFF_PROFILE_KEY)
  } else if (type === 'merchant') {
    localStorage.removeItem(MERCHANT_TOKEN_KEY)
    sessionStorage.removeItem(MERCHANT_PROFILE_KEY)
  }
  clearSessionType()
  markAppLoggedOut()
}

/** 退出商家会话：本标签页回到平台会话（平台令牌若还在则继续可用） */
export function merchantLogout(): void {
  localStorage.removeItem(MERCHANT_TOKEN_KEY)
  sessionStorage.removeItem(MERCHANT_PROFILE_KEY)
  clearSessionType()
}

/**
 * 退出 APP 内平台员工会话。
 * <p>自登的 APP 会话：先调服务端 /auth/logout 撤销（该令牌属 APP 通道，不影响门户），再清本地槽；
 * <p>继承门户的会话：令牌就是门户令牌，调服务端撤销会把门户一起登出，故**只清本地**。
 * <p>无论哪种，都不动门户的 mftb_token。
 */
export async function merchantStaffLogout(): Promise<void> {
  if (!readStaffProfile()?.inherited) {
    try {
      await request.post<unknown, void>('/auth/logout', undefined, { headers: { [SILENT_HEADER]: '1' } })
    } catch {
      // 撤销失败只影响服务端会话存活时间，本地必须照常登出
    }
  }
  localStorage.removeItem(MERCHANT_STAFF_TOKEN_KEY)
  sessionStorage.removeItem(MERCHANT_STAFF_PROFILE_KEY)
  clearSessionType()
}
