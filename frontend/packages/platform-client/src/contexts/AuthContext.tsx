import { createContext, useContext, useState, useCallback, useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { Modal, message } from 'antd'
import i18n from 'i18next'
import { useNavigate } from 'react-router-dom'
import type { Role, MenuPermission } from '@mftb/contracts/menuPermission'
import { STORAGE_KEYS, CONTROLLED_MENU_KEYS, resolveFirstAccessiblePath } from '@mftb/contracts/menuPermission'
import { login as loginApi, logout as logoutApi, getUserInfo, TOKEN_KEY, AUTH_UNAUTHORIZED_EVENT, SESSION_CONFLICT_EVENT, FORCE_LOGOUT_EVENT, ACCOUNT_DISABLED_EVENT, resetUnauthorizedGuard } from '@/api'
import { updateAvatarApi } from '@/api/auth'
import { isBackendUnavailable, renewSessionTokenIfDue } from '@/api/request'
import { clearSessionCaches } from '@/utils/sessionCaches'
import { writeCurrentSystemCode } from '@/utils/currentSystemStorage'
import type { SessionConflictDetail, ForceLogoutDetail } from '@/api'

export interface UserInfo {
  /** sys_user 主键（后端登录/会话接口下发）：按登录人裁决的业务字段（任务负责人等）依赖它 */
  id?: number
  username: string
  name: string
  /** 员工工号。内置系统管理员账号（admin）不是员工、没有工号，后端不下发该字段 */
  empId?: string
  avatar: string
  role: 'admin' | 'guest' // 用户角色
  department?: string // 所在部门
  departmentEn?: string // 所在部门英文名称
  position?: string // 职位
  positionEn?: string // 职位英文名称
  jobLevel?: string // 职级 (如 M10/T5)
  functionRoles?: string[] // 绑定的功能角色ID数组
  functionRoleCodes?: string[] // 绑定的功能角色编码（如 FIN_BIZ_APPROVER）
  permissions?: MenuPermission[] // 后端登录时下发的合并菜单权限
  /** 当前用户可进入的业务系统编码列表（后端下发，前端仅展示，不作为安全边界）*/
  accessibleSystems?: string[]
  /** 是否必须先修改密码才能使用系统（初始密码/被管理员重置时后端置 true，前端据此弹强制改密门禁） */
  mustChangePassword?: boolean
  dataPermissions?: {
    locations?: string[] // 有权限的地点
    merchants?: string[] // 有权限的商家
  }
}

/**
 * 权限条目的动作列表（与后端 PermissionServiceImpl.merge 同一口径）。
 * <p>历史本地角色数据/降级返回可能不带 actions（后端 non_null 序列化会直接省略 null 字段），
 * 直接读 `p.actions.length` 会在每个页面的权限守卫里抛 TypeError，造成“全部页面都渲染异常”；
 * 后端语义是 actions 为空视为仅 view，前端必须一致地兼容，不能靠它报错。
 */
function permissionActions(p: MenuPermission): string[] {
  return Array.isArray(p.actions) && p.actions.length > 0 ? p.actions : ['view']
}

interface AuthContextType {
  isAuthenticated: boolean
  user: UserInfo | null
  login: (username: string, password: string, captchaToken?: string) => Promise<{ success: boolean; message?: string; redirectPath?: string; accountDisabled?: boolean; captchaRequired?: boolean; code?: number }>
  /**
   * 退出登录。
   * @param options.skipApi 服务端已主动撤销会话时（如修改密码后）跳过登出接口，
   *                        避免拿旧 Token 再请求一次直接命中 401 弹「登录失效」。
   */
  logout: (options?: { skipApi?: boolean }) => Promise<void>
  updateAvatar: (avatar: string) => void
  hasPermission: (permission: string) => boolean // 权限检查方法（支持 'action' 或 'menuKey:action'）
  hasMenuPermission: (menuKey: string) => boolean // 菜单访问权限检查（仅受控菜单校验）
  hasDataPermission: (type: 'location' | 'merchant', key: string) => boolean // 数据权限检查方法
}

const AuthContext = createContext<AuthContextType | null>(null)

/**
 * 跨标签页会话同步（Round 5）。
 * <p>BroadcastChannel 在新浏览器上即时传递；旧浏览器无 BroadcastChannel 时，
 * 依赖 localStorage 的 storage 事件作为降级（在 AuthProvider 内部实现）。
 * <p>目前只处理 logout；后续如需“新 tab 登录 → 其他 tab 自动顶下线”可拓展 type。
 */
const AUTH_CHANNEL_NAME = 'mftb-auth'
/**
 * 登录相关事件：
 * - `logout`：当前 tab 已登出，其他 tab 直接清登录态。
 * - `login`：新 tab 刚完成登录，旧 tab 收到后 → 主动触发一次会话重验，
 *   命中后端单设备 SESSION_CONFLICT 时弹“被顶下线”弹窗，不用等 10s 心跳。
 */
type AuthBroadcastEvent = { type: 'logout' } | { type: 'login' }

function openAuthChannel(): BroadcastChannel | null {
  if (typeof BroadcastChannel === 'undefined') return null
  try {
    return new BroadcastChannel(AUTH_CHANNEL_NAME)
  } catch {
    return null
  }
}

function broadcastAuthEvent(event: AuthBroadcastEvent): void {
  const channel = openAuthChannel()
  if (!channel) return
  try {
    channel.postMessage(event)
  } finally {
    channel.close()
  }
}

/** 英文地名 → 中文映射（覆盖港澳台 + 大陆主要省市） */
const LOCATION_ZH_MAP: Record<string, string> = {
  // 特别行政区
  'Macau': '澳门', 'Hong Kong': '香港',
  // 大陆省份
  'Guangdong': '广东', 'Beijing': '北京', 'Shanghai': '上海', 'Tianjin': '天津',
  'Chongqing': '重庆', 'Zhejiang': '浙江', 'Jiangsu': '江苏', 'Fujian': '福建',
  'Shandong': '山东', 'Hebei': '河北', 'Henan': '河南', 'Hubei': '湖北',
  'Hunan': '湖南', 'Anhui': '安徽', 'Jiangxi': '江西', 'Sichuan': '四川',
  'Shaanxi': '陕西', 'Liaoning': '辽宁', 'Jilin': '吉林', 'Heilongjiang': '黑龙江',
  'Yunnan': '云南', 'Guizhou': '贵州', 'Guangxi': '广西', 'Hainan': '海南',
  'Gansu': '甘肃', 'Shanxi': '山西', 'Inner Mongolia': '内蒙古', 'Xinjiang': '新疆',
  'Xizang': '西藏', 'Ningxia': '宁夏', 'Qinghai': '青海',
  // 主要城市
  'Shenzhen': '深圳', 'Guangzhou': '广州', 'Dongguan': '东莞', 'Foshan': '佛山',
  'Zhuhai': '珠海', 'Huizhou': '惠州', 'Nanjing': '南京', 'Suzhou': '苏州',
  'Wuxi': '无锡', 'Hangzhou': '杭州', 'Ningbo': '宁波', 'Wenzhou': '温州',
  'Xiamen': '厦门', 'Fuzhou': '福州', 'Quanzhou': '泉州', 'Wuhan': '武汉',
  'Chengdu': '成都', 'Changsha': '长沙', 'Hefei': '合肥', 'Nanchang': '南昌',
  'Kunming': '昆明', 'Guiyang': '贵阳', 'Nanning': '南宁', 'Haikou': '海口',
  'Shenyang': '沈阳', 'Dalian': '大连', 'Qingdao': '青岛', 'Jinan': '济南',
  'Zhengzhou': '郑州', 'Taiyuan': '太原', 'Xian': '西安', 'Lanzhou': '兰州',
}

/**
 * 解析 IP 地理位置（省市，中文）
 * 使用 ipapi.co HTTPS API，配合英文→中文地名映射
 */
async function resolveIpLocation(ip: string): Promise<string> {
  try {
    const res = await fetch(`https://ipapi.co/${ip}/json/`)
    if (!res.ok) return ''
    const data = await res.json()
    if (data.error) return ''
    const region = LOCATION_ZH_MAP[data.region] || data.region || ''
    const city = LOCATION_ZH_MAP[data.city] || data.city || ''
    const parts: string[] = []
    if (region) parts.push(region)
    if (city && city !== region) parts.push(city)
    return parts.join(' ')
  } catch {
    return ''
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const navigate = useNavigate()
  // 三个会话失效弹窗的文案走 i18n：平台默认语言是繁中，硬编码简体属于文案违规
  const { t } = useTranslation()
  // 从 localStorage 初始化登录状态
  const [isAuthenticated, setIsAuthenticated] = useState(() => {
    const saved = localStorage.getItem('is_authenticated')
    return saved === 'true'
  })
  const [user, setUser] = useState<UserInfo | null>(() => {
    const saved = localStorage.getItem('user_info')
    return saved ? JSON.parse(saved) : null
  })

  /** 被顶下线弹窗状态 */
  const [conflictInfo, setConflictInfo] = useState<SessionConflictDetail | null>(null)

  /** 被强制下线弹窗状态 */
  const [forceLogoutInfo, setForceLogoutInfo] = useState<ForceLogoutDetail | null>(null)

  /** 账号被停用弹窗状态 */
  const [accountDisabled, setAccountDisabled] = useState(false)

  /** 標記是否正在處理被頂下線/強制下線彈窗，防止路由守衛提前跳轉 */
  const pendingLogoutRef = useRef(false)

  /**
   * 监听登录失效事件（Token 过期 / 被清除 / 无效，由请求拦截器 401 触发）：
   * 同步清除 React 登录态，路由守卫自动将用户带回登录页。
   * 仅清 localStorage 不清 React 状态会导致用户停留在系统内反复查询失败。
   */
  useEffect(() => {
    const handleUnauthorized = () => {
      setIsAuthenticated(false)
      setUser(null)
      localStorage.removeItem(TOKEN_KEY)
      localStorage.removeItem('is_authenticated')
      localStorage.removeItem('user_info')
      // 登录态失效后不能把上一账号的列表条件/未保存草稿留给下一个登录者
      clearSessionCaches()
    }
    window.addEventListener(AUTH_UNAUTHORIZED_EVENT, handleUnauthorized)
    return () => window.removeEventListener(AUTH_UNAUTHORIZED_EVENT, handleUnauthorized)
  }, [])

  /**
   * Round 5 · 跨标签页会话一致性：
   * - BroadcastChannel 收到 logout → 本标签同步清登录态（后端 active_token 已失效，无需再调接口）
   * - storage 事件作为降级（旧浏览器无 BroadcastChannel 时，TOKEN_KEY 变化仍会广播）
   * 两者都仅在“其他”标签触发，本标签自己的 logout 不受影响。
   */
  useEffect(() => {
    const channel = openAuthChannel()
    const onBroadcast = (ev: MessageEvent<AuthBroadcastEvent>) => {
      if (ev.data?.type === 'logout') {
        setIsAuthenticated(false)
        setUser(null)
      } else if (ev.data?.type === 'login') {
        // 其他 tab 完成登录 → 本 tab 的 active_token 已在后端被顶替，
        // 主动派发重验事件，让会话轮询立刻命中 SESSION_CONFLICT 弹窗，不用等 10s。
        window.dispatchEvent(new CustomEvent('auth:revalidate'))
      }
    }
    if (channel) channel.addEventListener('message', onBroadcast)
    const onStorage = (ev: StorageEvent) => {
      // 仅关心 TOKEN_KEY 变 null（其他标签 logout）或账号切换（新 token写入）
      if (ev.key === TOKEN_KEY && ev.newValue === null) {
        setIsAuthenticated(false)
        setUser(null)
      }
    }
    window.addEventListener('storage', onStorage)
    return () => {
      if (channel) {
        channel.removeEventListener('message', onBroadcast)
        channel.close()
      }
      window.removeEventListener('storage', onStorage)
    }
  }, [])

  /**
   * 清除登錄態的公共邏輯
   */
  const clearAuthState = useCallback(() => {
    setIsAuthenticated(false)
    setUser(null)
    localStorage.removeItem(TOKEN_KEY)
    localStorage.removeItem('is_authenticated')
    localStorage.removeItem('user_info')
    // 主动登出/账号切换：本机列表条件与未保存草稿一并清理，避免留给下一个登录者
    clearSessionCaches()
  }, [])

  /**
   * 監聽被頂下線事件：賬號在其他設備登錄，先解析 IP 地點，
   * 等數據就緒後再彈窗提醒，避免彈窗時地點為空。
   * 注意：此處不能立即 setIsAuthenticated(false)，否則路由守衛會
   * 瞬間切換到 /login，導致 Modal 被 Login 頁面遮擋。
   */
  useEffect(() => {
    const handleSessionConflict = (e: Event) => {
      // 已有鉴权终止弹窗在展示时忽略重复/异类事件，杜绝同屏叠加（缺陷 D2）
      if (pendingLogoutRef.current) return
      const detail = (e as CustomEvent<SessionConflictDetail>).detail
      pendingLogoutRef.current = true
      // 先清除 localStorage 中的 token，防止後續請求繼續攜帶失效 token
      localStorage.removeItem(TOKEN_KEY)
      localStorage.removeItem('is_authenticated')
      localStorage.removeItem('user_info')
      writeCurrentSystemCode(null)

      // 先解析 IP 地點，完成後再彈窗（確保地點數據不為空）
      if (detail.loginIp) {
        resolveIpLocation(detail.loginIp).then((location) => {
          setConflictInfo({ ...detail, loginLocation: location || detail.loginLocation || '-' })
        })
      } else {
        // 無 IP 信息，直接彈窗
        setConflictInfo({ ...detail, loginLocation: '-' })
      }
    }
    window.addEventListener(SESSION_CONFLICT_EVENT, handleSessionConflict)
    return () => window.removeEventListener(SESSION_CONFLICT_EVENT, handleSessionConflict)
  }, [])

  /**
   * 監聽被強制下線事件：管理員操作下線，先彈窗顯示操作人信息，
   * 等用戶點擊「我知道了」後再清除登錄態並跳轉登錄頁。
   */
  useEffect(() => {
    const handleForceLogout = (e: Event) => {
      if (pendingLogoutRef.current) return
      const detail = (e as CustomEvent<ForceLogoutDetail>).detail
      pendingLogoutRef.current = true
      setForceLogoutInfo(detail)
      // 先清除 localStorage 中的 token
      localStorage.removeItem(TOKEN_KEY)
      localStorage.removeItem('is_authenticated')
      localStorage.removeItem('user_info')
      writeCurrentSystemCode(null)
    }
    window.addEventListener(FORCE_LOGOUT_EVENT, handleForceLogout)
    return () => window.removeEventListener(FORCE_LOGOUT_EVENT, handleForceLogout)
  }, [])

  /**
   * 監聽账号被停用事件：在线时被管理员停用，先彈窗提醒，
   * 等用戶點擊「我知道了」後再清除登錄態並跳轉登錄頁。
   */
  useEffect(() => {
    const handleAccountDisabled = () => {
      if (pendingLogoutRef.current) return
      pendingLogoutRef.current = true
      setAccountDisabled(true)
      localStorage.removeItem(TOKEN_KEY)
      localStorage.removeItem('is_authenticated')
      localStorage.removeItem('user_info')
      writeCurrentSystemCode(null)
    }
    window.addEventListener(ACCOUNT_DISABLED_EVENT, handleAccountDisabled)
    return () => window.removeEventListener(ACCOUNT_DISABLED_EVENT, handleAccountDisabled)
  }, [])

  /**
   * 启动时后台静默刷新当前登录人信息：
   * 人事资料（部门/职位/职级等）变更后，无需重新登录即可展示最新数据。
   */
  useEffect(() => {
    const token = localStorage.getItem(TOKEN_KEY)
    if (!token) return
    getUserInfo()
      .then((info) => {
        setUser((prev) => {
          const refreshed: UserInfo = {
            id: info.id,
            username: info.username,
            name: info.name,
            empId: info.empId,
            // 头像优先使用后端数据（已持久化），回退默认值
            avatar: info.avatar || prev?.avatar || 'pikachu-default',
            role: info.role === 'admin' ? 'admin' : 'guest',
            department: info.department,
            departmentEn: info.departmentEn,
            position: info.position,
            positionEn: info.positionEn,
            jobLevel: info.jobLevel,
            functionRoles: info.functionRoleIds?.map(String),
            functionRoleCodes: info.functionRoleCodes,
            permissions: info.permissions,
            accessibleSystems: info.accessibleSystems,
            mustChangePassword: info.mustChangePassword,
          }
          localStorage.setItem('user_info', JSON.stringify(refreshed))
          return refreshed
        })
      })
      .catch((err) => {
        // 后端不可用时不再静默保留旧登录态：给出一次性明确提示，
        // 避免“幽灵会话”（旧 token 进得系统但菜单/数据全部失效）被误认为正常状态
        if (isBackendUnavailable(err)) {
          message.warning(i18n.t('login.backendUnavailable'), 6)
        }
      })
  }, [])

  /**
   * 定时轮询会话状态：主动检测被管理员强制下线 / 被其他设备顶下线 / 账号停用。
   * 每 10 秒调用一次 /api/auth/check，发现异常立即派发全局事件触发弹窗提醒。
   */
  useEffect(() => {
    if (!isAuthenticated) return

    // 复用 request.ts 中的 base URL 计算逻辑
    const raw = import.meta.env.VITE_API_BASE_URL as string | undefined
    const base = raw
      ? (raw.replace(/\/+$/, '').endsWith('/api') ? raw.replace(/\/+$/, '') : `${raw.replace(/\/+$/, '')}/api`)
      : '/api'
    const checkUrl = `${base}/auth/check`

    let stopped = false

    const poll = async () => {
      if (stopped) return
      const token = localStorage.getItem(TOKEN_KEY)
      if (!token) return

      try {
        const res = await fetch(checkUrl, {
          method: 'GET',
          headers: { Authorization: `Bearer ${token}` },
        })
        if (!res.ok || stopped) return

        const result = await res.json() as { code: number; message: string; data?: { loginIp?: string; operatorName?: string; operatorEmpId?: string } }
        if (stopped) return

        if (result.code === 200) {
          // 会话正常：顺带判断是否该续期（只在近期有真实操作时才换发，轮询本身不算操作，见 request.ts）
          renewSessionTokenIfDue(token)
          return
        }

        // 账号被停用
        if (result.code === 1002) {
          window.dispatchEvent(new CustomEvent(ACCOUNT_DISABLED_EVENT))
          return
        }

        // code === 401: 根据消息区分原因
        if (result.code === 401) {
          const msg = result.message || ''
          if (msg.includes('管理员')) {
            // 被管理员强制下线：从响应中提取操作人信息
            const operatorName = result.data?.operatorName || ''
            const operatorEmpId = result.data?.operatorEmpId || ''
            window.dispatchEvent(
              new CustomEvent<ForceLogoutDetail>(FORCE_LOGOUT_EVENT, {
                detail: { operatorName, operatorEmpId },
              })
            )
          } else if (msg.includes('其他设备')) {
            // 被其他设备顶下线：从响应中提取新登录设备的 IP
            const loginIp = result.data?.loginIp || ''
            window.dispatchEvent(
              new CustomEvent<SessionConflictDetail>(SESSION_CONFLICT_EVENT, {
                detail: { loginIp, loginLocation: '' },
              })
            )
          }
          // Token 过期等其它情况不做处理，等待下次业务请求触发常规 401 流程
        }
      } catch {
        // 网络异常静默忽略，下次轮询重试
      }
    }

    const timer = setInterval(poll, 10_000)
    // Round 6：其他 tab 登录 / 登出时主动触发一次重验，不必等 10s 心跳
    const onRevalidate = () => { void poll() }
    window.addEventListener('auth:revalidate', onRevalidate)
    return () => {
      stopped = true
      clearInterval(timer)
      window.removeEventListener('auth:revalidate', onRevalidate)
    }
  }, [isAuthenticated])

  const login = useCallback(async (username: string, password: string, captchaToken?: string) => {
    try {
      // 调用后端登录接口，所有认证必须经过后端数据库验证
      const result = await loginApi({ username, password, captchaToken })
      
      // 后端返回异常时直接报错，不降级 mock 登录（安全边界：禁止前端自授 admin 权限）
      if (!result || !result.userInfo) {
        return { success: false, message: '服務端返回異常，請稍後重試' }
      }
      
      const backendUser = result.userInfo
      const mappedUser: UserInfo = {
        // id 是下游按登录人裁决的根基（如甘特图 mine/canAdjust 展示），丢失会退化成「永不命中」
        id: backendUser.id,
        username: backendUser.username,
        name: backendUser.name,
        empId: backendUser.empId,
        avatar: backendUser.avatar || 'pikachu-default',
        role: backendUser.role === 'admin' ? 'admin' : 'guest',
        department: backendUser.department,
        departmentEn: backendUser.departmentEn,
        position: backendUser.position,
        positionEn: backendUser.positionEn,
        jobLevel: backendUser.jobLevel,
        functionRoles: backendUser.functionRoleIds?.map(String),
        functionRoleCodes: backendUser.functionRoleCodes,
        permissions: backendUser.permissions,
        accessibleSystems: backendUser.accessibleSystems,
        mustChangePassword: backendUser.mustChangePassword,
      }
      setIsAuthenticated(true)
      setUser(mappedUser)
      // 重置登录失效标记，保证本次会话内 Token 再次过期时仍可正常登出
      resetUnauthorizedGuard()
      // 保存 Token 与登录状态
      localStorage.setItem(TOKEN_KEY, result.token)
      localStorage.setItem('is_authenticated', 'true')
      localStorage.setItem('user_info', JSON.stringify(mappedUser))
      // Round 6：同域其他 tab 中旧会话的 Sidebar 不会主动刷新，广播 login 事件触发它们重验，
      // 命中后端 SESSION_CONFLICT 时弹“被顶下线”提醒，而非继续展示旧菜单。
      broadcastAuthEvent({ type: 'login' })
      // 计算登录后默认跳转：
      // 1. 有可访问系统 → 统一门户 `/portal`（本轮新默认）
      // 2. 无系统但超管（旧行为） → `/portal`（门户会显示全部系统，避免黑屏）
      // 3. 无任何入口时回退到旧的首个有权限菜单，仍无则首页
      const hasAccessibleSystems = (mappedUser.accessibleSystems?.length ?? 0) > 0
      const fallbackPath = resolveFirstAccessiblePath(
        mappedUser.role === 'admin',
        (key) => mappedUser.permissions?.some(p => p.menuKey === key && permissionActions(p).length > 0) ?? false,
      )
      const redirectPath = hasAccessibleSystems || mappedUser.role === 'admin' ? '/portal' : fallbackPath
      return { success: true, redirectPath }
    } catch (err) {
      const msg = err instanceof Error && err.message ? err.message : '登錄失敗'
      // 账号被停用时返回特定标记，由登录页弹窗展示
      // 注意：这里比对的是**后端返回的原始文案**（不是界面展示串），所以不能跟着 i18n 改；
      // 长期应改成后端返回业务码。详见 forceOffline/停用判定依赖文案的脆弱性
      const isAccountDisabled = msg.includes('账号已被停用') || msg.includes('已被禁用')
      // 后端业务码（1005 = 需先完成滑块安全验证）
      const code = (err as { code?: number }).code
      return { success: false, message: msg, accountDisabled: isAccountDisabled, captchaRequired: code === 1005, code }
    }
  }, [])

  const logout = useCallback(async (options?: { skipApi?: boolean }) => {
    // 退出前：将首页当前的国家/语言同步到登录页独立键，确保登录页记住首页的语言
    const currentCountry = localStorage.getItem('selected_country') || 'usa'
    const currentLang = localStorage.getItem('app_language') || 'en'
    localStorage.setItem('login_country', currentCountry)
    localStorage.setItem('login_language', currentLang)

    // 通知后端登出，等待完成後再清理本地狀態，確保 logoutTime 被記錄
    // skipApi=true 用于改密等后端已撤销会话的场景，本地仍需完整清理
    if (!options?.skipApi) {
      try {
        await logoutApi()
      } catch {
        // 失敗不阻斷本地清理
      }
    }
    setIsAuthenticated(false)
    setUser(null)
    // 清除本地登錄信息
    localStorage.removeItem(TOKEN_KEY)
    localStorage.removeItem('is_authenticated')
    localStorage.removeItem('user_info')
    // 统一门户 Round 2：同步清除 currentSystemCode，避免下一个登录账号沿用上一个系统的 Sidebar 锁释状态
    writeCurrentSystemCode(null)
    // Round 5：广播多标签页同步登出（BroadcastChannel 不会回声到发送页，避免自己重复处理）
    broadcastAuthEvent({ type: 'logout' })
  }, [])

  const updateAvatar = useCallback((avatar: string) => {
    setUser((prev) => {
      if (!prev) return null
      const updated = { ...prev, avatar }
      // 更新 localStorage
      localStorage.setItem('user_info', JSON.stringify(updated))
      return updated
    })
    // 持久化到后端（异步，不阻塞 UI）
    updateAvatarApi(avatar).catch(() => {
      // 后端持久化失败不回滚本地状态
    })
  }, [])

  /** 获取角色权限 */
  const getRolePermissions = useCallback((roleId: string): MenuPermission[] => {
    const rolesStr = localStorage.getItem(STORAGE_KEYS.ROLES)
    if (!rolesStr) return []
    
    const roles: Role[] = JSON.parse(rolesStr)
    const role = roles.find(r => r.id === roleId)
    return role ? role.permissions : []
  }, [])

  /** 归集当前用户的全部菜单权限（后端下发优先，兼容旧 localStorage 角色数据） */
  const getUserMenuPermissions = useCallback((): MenuPermission[] => {
    if (!user) return []
    if (user.permissions && user.permissions.length > 0) return user.permissions
    if (user.functionRoles && user.functionRoles.length > 0) {
      return user.functionRoles.map(roleId => getRolePermissions(roleId)).flat()
    }
    return []
  }, [user, getRolePermissions])

  /** 权限检查方法：支持 'menuKey:action'（按菜单精确校验）与 'action'（任意菜单含该操作即可，兼容旧调用） */
  const hasPermission = useCallback((permission: string) => {
    if (!user) return false
    // admin 拥有所有权限
    if (user.role === 'admin') return true

    const menuPermissions = getUserMenuPermissions()

    // 'menuKey:action' 格式：校验指定菜单的指定操作
    if (permission.includes(':')) {
      const [menuKey, action] = permission.split(':')
      return menuPermissions.some(p => p.menuKey === menuKey && permissionActions(p).includes(action))
    }

    if (menuPermissions.length > 0) {
      return menuPermissions.some(p => permissionActions(p).includes(permission))
    }

    // guest 只有查看权限，没有编辑权限
    if (user.role === 'guest') {
      return permission !== 'edit' && permission !== 'delete' && permission !== 'create'
    }
    return false
  }, [user, getUserMenuPermissions])

  /** 菜单访问权限：受控菜单需持有该菜单任一 action 授权；非受控菜单默认放行 */
  const hasMenuPermission = useCallback((menuKey: string) => {
    if (!user) return false
    if (user.role === 'admin') return true
    // 未接入权限校验的原型菜单：所有登录用户可访问
    if (!CONTROLLED_MENU_KEYS.includes(menuKey)) return true
    return getUserMenuPermissions().some(p => p.menuKey === menuKey && permissionActions(p).length > 0)
  }, [user, getUserMenuPermissions])

  /** 数据权限检查方法 */
  const hasDataPermission = useCallback((type: 'location' | 'merchant', key: string) => {
    if (!user) return false
    // admin 拥有所有数据权限
    if (user.role === 'admin') return true
    
    if (type === 'location') {
      return user.dataPermissions?.locations?.includes(key) ?? true // 默认有所有地点权限
    }
    if (type === 'merchant') {
      return user.dataPermissions?.merchants?.includes(key) ?? true // 默认有所有商家权限
    }
    
    return false
  }, [user])

  return (
    <AuthContext.Provider value={{ isAuthenticated, user, login, logout, updateAvatar, hasPermission, hasMenuPermission, hasDataPermission }}>
      {children}
      {/* 被顶下线提醒弹窗 */}
      <Modal
        title={null}
        open={conflictInfo !== null}
        centered
        closable={false}
        maskClosable={false}
        cancelButtonProps={{ style: { display: 'none' } }}
        okText={t('auth.iKnow')}
        onOk={() => {
          pendingLogoutRef.current = false
          setConflictInfo(null)
          clearAuthState()
          navigate('/login', { replace: true })
        }}
        styles={{
          header: { display: 'none' },
          body: { padding: '28px 24px 20px' },
        }}
      >
        <div style={{ textAlign: 'center' }}>
          <div style={{ fontSize: 48, marginBottom: 16 }}>⚠️</div>
          <h3 style={{ fontSize: 17, fontWeight: 600, color: '#262626', marginBottom: 12 }}>
            {t('auth.kickedTitle')}
          </h3>
          <p style={{ fontSize: 14, color: '#595959', marginBottom: 16 }}>
            {t('auth.kickedDesc')}
          </p>
          {conflictInfo && (
            <div style={{
              background: '#F5F5F5',
              borderRadius: 8,
              padding: '12px 16px',
              textAlign: 'left',
              fontSize: 13,
              color: '#595959',
            }}>
              <div style={{ marginBottom: 6 }}>
                <span style={{ color: '#8C8C8C' }}>{t('auth.kickedIp')}</span>
                <span style={{ color: '#262626', fontWeight: 500 }}>{conflictInfo.loginIp || '-'}</span>
              </div>
              <div>
                <span style={{ color: '#8C8C8C' }}>{t('auth.kickedLocation')}</span>
                <span style={{ color: '#262626', fontWeight: 500 }}>{conflictInfo.loginLocation || '-'}</span>
              </div>
            </div>
          )}
          <p style={{ fontSize: 12, color: '#8C8C8C', marginTop: 16, marginBottom: 0 }}>
            {t('auth.kickedAdvice')}
          </p>
        </div>
      </Modal>
      {/* 被强制下线提醒弹窗 */}
      <Modal
        title={null}
        open={forceLogoutInfo !== null}
        centered
        closable={false}
        maskClosable={false}
        cancelButtonProps={{ style: { display: 'none' } }}
        okText={t('auth.iKnow')}
        onOk={() => {
          pendingLogoutRef.current = false
          setForceLogoutInfo(null)
          clearAuthState()
          navigate('/login', { replace: true })
        }}
        styles={{
          header: { display: 'none' },
          body: { padding: '28px 24px 20px' },
        }}
      >
        <div style={{ textAlign: 'center' }}>
          <div style={{ fontSize: 48, marginBottom: 16 }}>🚫</div>
          <h3 style={{ fontSize: 17, fontWeight: 600, color: '#262626', marginBottom: 12 }}>
            {t('auth.forceOfflineTitle')}
          </h3>
          <p style={{ fontSize: 14, color: '#595959', marginBottom: 16 }}>
            {t('auth.forceOfflineDesc')}
          </p>
          {forceLogoutInfo && (
            <div style={{
              background: '#FFF7E6',
              borderRadius: 8,
              padding: '12px 16px',
              textAlign: 'left',
              fontSize: 13,
              color: '#595959',
              border: '1px solid #FFD591',
            }}>
              <div style={{ marginBottom: 6 }}>
                <span style={{ color: '#8C8C8C' }}>{t('auth.operator')}</span>
                <span style={{ color: '#262626', fontWeight: 500 }}>{forceLogoutInfo.operatorName || '-'}</span>
              </div>
              <div>
                <span style={{ color: '#8C8C8C' }}>{t('auth.empNo')}</span>
                <span style={{ color: '#262626', fontWeight: 500 }}>{forceLogoutInfo.operatorEmpId || '-'}</span>
              </div>
            </div>
          )}
        </div>
      </Modal>
      {/* 账号被停用提醒弹窗 */}
      <Modal
        title={null}
        open={accountDisabled}
        centered
        closable={false}
        maskClosable={false}
        cancelButtonProps={{ style: { display: 'none' } }}
        okText={t('auth.iKnow')}
        onOk={() => {
          pendingLogoutRef.current = false
          setAccountDisabled(false)
          clearAuthState()
          navigate('/login', { replace: true })
        }}
        styles={{
          header: { display: 'none' },
          body: { padding: '28px 24px 20px' },
        }}
      >
        <div style={{ textAlign: 'center' }}>
          <div style={{ fontSize: 48, marginBottom: 16 }}>🚫</div>
          <h3 style={{ fontSize: 17, fontWeight: 600, color: '#262626', marginBottom: 12 }}>
            {t('auth.disabledTitle')}
          </h3>
          <p style={{ fontSize: 14, color: '#595959', marginBottom: 0 }}>
            {t('auth.disabledDesc')}
          </p>
        </div>
      </Modal>
    </AuthContext.Provider>
  )
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within AuthProvider')
  return ctx
}
