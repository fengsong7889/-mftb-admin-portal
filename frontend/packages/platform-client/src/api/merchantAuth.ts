/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
import request, {
  MERCHANT_PROFILE_KEY,
  MERCHANT_TOKEN_KEY,
  SESSION_TYPE_KEY,
  TOKEN_KEY,
} from './request'

/**
 * 商家侧会话。
 *
 * 与平台会话并存、互不覆盖：
 * - 令牌放 localStorage（刷新后仍在）；
 * - 会话类型放 sessionStorage（按标签页隔离），请求拦截器据此决定带哪个令牌。
 *   这样同一浏览器里平台页面与商家端预览可以各自保持会话，退出商家端后切回平台令牌即可。
 */
export type SessionType = 'platform' | 'merchant'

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

/** 当前标签页的会话类型（缺省按平台处理，保持既有行为不变） */
export function getSessionType(): SessionType {
  return sessionStorage.getItem(SESSION_TYPE_KEY) === 'merchant' ? 'merchant' : 'platform'
}

/** 切换当前标签页的会话类型（不删任何令牌，只决定后续请求带哪个） */
export function setSessionType(type: SessionType): void {
  sessionStorage.setItem(SESSION_TYPE_KEY, type)
}

/** 本标签页是否处于「已登录的商家会话」 */
export function isMerchantSession(): boolean {
  return getSessionType() === 'merchant' && !!localStorage.getItem(MERCHANT_TOKEN_KEY)
}

/** 本浏览器是否还留着平台令牌（商家端预览退出时据此决定能否切回平台） */
export function hasPlatformToken(): boolean {
  return !!localStorage.getItem(TOKEN_KEY)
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

/** 商家账号口令登录：成功后把本标签页切成商家会话 */
export async function merchantLogin(loginAccount: string, password: string): Promise<MerchantLoginResult> {
  const result = await request.post<unknown, MerchantLoginResult>('/merchant-auth/login', {
    loginAccount,
    password,
  })
  localStorage.setItem(MERCHANT_TOKEN_KEY, result.token)
  writeMerchantProfile(result)
  setSessionType('merchant')
  return result
}

/** 拉取当前商家主体（商家令牌失效时抛 401） */
export function fetchMerchantProfile(): Promise<MerchantProfile> {
  return request.get<unknown, MerchantProfile>('/merchant-auth/me')
}

/** 退出商家会话：本标签页回到平台会话（平台令牌若还在则继续可用） */
export function merchantLogout(): void {
  localStorage.removeItem(MERCHANT_TOKEN_KEY)
  sessionStorage.removeItem(MERCHANT_PROFILE_KEY)
  sessionStorage.removeItem(SESSION_TYPE_KEY)
}
