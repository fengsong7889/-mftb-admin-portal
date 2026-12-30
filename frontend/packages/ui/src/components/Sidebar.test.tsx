import { act, render, screen, waitFor, fireEvent } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { cleanup } from '@testing-library/react'
import type { MenuVO } from '@/api/menu'
import type { MenuConnectionIssue, MenuConnectionStatus } from '@/contexts/MenuContext'
import { BACKEND_CONNECTED_KEYS, keyToPath, pathToKey } from '@/constants/menuDataSource'
import { CONTROLLED_MENU_KEYS, MENU_ACTIONS_MAP, ROUTE_MENU_KEY_MAP } from '@mftb/contracts/menuPermission'
import { renderMenuIcon } from './MenuIcon'
import MenuPermissionGuard from './MenuPermissionGuard'
import { fetchPortalContext } from '@/api/portal'
import { readCurrentSystemCode, writeCurrentSystemCode } from '@/hooks/useCurrentSystem'
import i18n from '@/i18n'
import zh from '@/i18n/locales/zh-TW.json'

/**
 * 侧边栏菜单真值来源回归测试。
 *
 * 业务规则：后端停服时只展示尚未对接后端业务接口的菜单。
 * - 菜单名称/层级唯一真值源是后端 /api/menus/tree；
 * - 前端只保留「完全未接入后端 API 的离线菜单」(src/constants/offlineMenus.ts)，
 *   后端树可用时它只能补挂 DB 完全缺失的项，且绝不覆盖 DB 名称；
 * - 后端不可用时只渲染离线菜单并显示提示条。
 *
 * 注：菜单获取已统一由 MenuContext 管理，测试通过 mock useMenu 控制状态。
 */

/** 可控的菜单 Context mock */
let mockMenuTree: MenuVO[] | null = null
let mockMenuStatus: MenuConnectionStatus = 'online'
let mockMenuIssue: MenuConnectionIssue | null = null
const mockRefreshMenu = vi.fn(async () => {})
let mockSystemNavigation: { tree: MenuVO[]; loaded: boolean } = { tree: [], loaded: false }
const mockDeniedMenuKeys = new Set<string>()
const hasMockMenuPermission = (key: string) => !CONTROLLED_MENU_KEYS.includes(key) || !mockDeniedMenuKeys.has(key)

vi.mock('@/contexts/MenuContext', () => ({
  useMenu: () => ({ menuTree: mockMenuTree, status: mockMenuStatus, issue: mockMenuIssue, refreshing: false, refresh: mockRefreshMenu }),
}))

vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({
    hasMenuPermission: hasMockMenuPermission,
    user: { role: 'guest' },
  }),
}))

// 语言映射依赖 i18next 实例，测试里固定为「原样返回 DB 名称」
vi.mock('@/i18n/menuNameEn', () => ({
  translateMenuName: (_menuKey: string, zhName: string) => zhName,
}))

vi.mock('@/api/portal', () => ({ fetchPortalContext: vi.fn() }))
vi.mock('@/hooks/useSystemNavigation', () => ({
  useSystemNavigation: () => mockSystemNavigation,
}))

import Sidebar from './Sidebar'
import SystemSwitcher from './SystemSwitcher'
import Portal from '@/pages/Portal'

beforeEach(async () => {
  localStorage.clear()
  await i18n.changeLanguage('zh-TW')
  vi.mocked(fetchPortalContext).mockResolvedValue({ systems: [], superAdmin: false })
})

const setMenuState = (tree: MenuVO[] | null, status: MenuConnectionStatus) => {
  mockMenuTree = tree
  mockMenuStatus = status
}

function LocationProbe() {
  const location = useLocation()
  return <output data-testid="current-path">{location.pathname}</output>
}

const renderSidebar = (path = '/') => render(
  <MemoryRouter initialEntries={[path]}>
    <Sidebar collapsed={false} />
    <LocationProbe />
  </MemoryRouter>,
)

const consumableMenus: MenuVO[] = [
  { id: 2, parentId: 1, menuKey: 'consumable-inbound', name: '耗材入庫', path: '/consumable-inbound', icon: 'ImportOutlined', type: 2, status: 1, sort: 3 },
  { id: 3, parentId: 1, menuKey: 'consumable-report', name: '消耗統計', path: '/consumable-report', icon: 'FundOutlined', type: 2, status: 1, sort: 8 },
]

function setConsumableMenus(withIcons = true) {
  setMenuState([{
    id: 1, parentId: null, menuKey: 'consumable-ops', name: '耗材管理', type: 1, status: 1, sort: 2,
    children: consumableMenus.map((menu) => ({ ...menu, icon: withIcons ? menu.icon : undefined })),
  }], 'online')
}

afterEach(() => {
  cleanup()
  mockMenuTree = null
  mockMenuStatus = 'online'
  mockMenuIssue = null
  mockRefreshMenu.mockClear()
  mockSystemNavigation = { tree: [], loaded: false }
  mockDeniedMenuKeys.clear()
})

describe('菜单连接提示', () => {
  it('短暂超时保留已有菜单并提供重试，不提示后端停服', async () => {
    setMenuState(consumableMenus, 'degraded')
    mockMenuIssue = 'timeout'
    renderSidebar()
    expect(await screen.findByText('耗材入庫')).toBeInTheDocument()
    expect(screen.getByRole('status', { name: /菜單請求逾時/ })).toHaveTextContent('菜單請求逾時')
    expect(screen.getByRole('status', { name: /菜單請求逾時/ })).toHaveTextContent('已保留目前菜單')
    expect(screen.queryByText(zh.sidebar.offlineMenuTip)).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '重新載入菜單' }))
    expect(mockRefreshMenu).toHaveBeenCalledTimes(1)
  })

  it('鉴权失败不展示另一份系统导航缓存，也不冒充网络断开', async () => {
    writeCurrentSystemCode('eam')
    setMenuState(null, 'error')
    mockSystemNavigation = { tree: consumableMenus, loaded: true }
    renderSidebar()
    expect(await screen.findByRole('status', { name: /菜單驗證失敗/ })).toHaveTextContent('菜單驗證失敗')
    expect(screen.queryByText('耗材入庫')).not.toBeInTheDocument()
    expect(screen.getAllByRole('menuitem')).toHaveLength(1)
  })

  it('本机断网显示独立原因，恢复后移除提示', async () => {
    setMenuState(consumableMenus, 'degraded')
    mockMenuIssue = 'network'
    const { rerender } = renderSidebar()
    expect(await screen.findByRole('status', { name: /本機網路已中斷/ })).toHaveTextContent('本機網路已中斷')
    setMenuState(consumableMenus, 'online')
    mockMenuIssue = null
    rerender(<MemoryRouter><Sidebar collapsed={false} /></MemoryRouter>)
    expect(screen.queryByRole('status', { name: /本機網路已中斷/ })).not.toBeInTheDocument()
    expect(screen.getByText('耗材入庫')).toBeInTheDocument()
  })
})

describe('Sidebar 系统品牌', () => {
  it.each(Object.entries(zh.portal.systems))('%s 显示系统图标和 MFTB 名称，不保留搜广推副标题', async (code, copy) => {
    writeCurrentSystemCode(code)
    vi.mocked(fetchPortalContext).mockResolvedValue({ systems: [{ code, name: copy.name, icon: 'AccountBookOutlined' }], superAdmin: false })
    const { container } = renderSidebar()
    await waitFor(() => expect(container.querySelector('.sidebar-system-icon .anticon-account-book')).toBeInTheDocument())
    expect(container.querySelector('.sidebar-logo')).toHaveTextContent(`MFTB${copy.name}`)
    expect(container.querySelector('.logo-text-sub')).not.toBeInTheDocument()
    expect(screen.queryByText('MFTB Search · Ads · Recommendation')).not.toBeInTheDocument()
  })

  it('切换系统和折叠时图标跟随当前系统；语言切换同步更新名称', async () => {
    writeCurrentSystemCode('finance')
    vi.mocked(fetchPortalContext).mockResolvedValue({ systems: [
      { code: 'finance', name: '財務結算系統', icon: 'AccountBookOutlined' },
      { code: 'hr', name: '人力資源系統', icon: 'TeamOutlined' },
    ], superAdmin: false })
    const { container, rerender } = renderSidebar()
    await waitFor(() => expect(container.querySelector('.sidebar-logo')).toHaveTextContent('MFTB財務結算系統'))
    act(() => writeCurrentSystemCode('hr'))
    await waitFor(() => expect(container.querySelector('.sidebar-system-icon .anticon-team')).toBeInTheDocument())
    expect(container.querySelector('.sidebar-logo')).toHaveTextContent(`MFTB${zh.portal.systems.hr.name}`)
    await act(async () => { await i18n.changeLanguage('en') })
    expect(container.querySelector('.sidebar-logo')).toHaveTextContent(`MFTB ${i18n.t('portal.systems.hr.name')}`)
    rerender(<MemoryRouter><Sidebar collapsed /></MemoryRouter>)
    expect(container.querySelector('.logo-text-main')).not.toBeInTheDocument()
    expect(container.querySelector('.sidebar-system-icon .anticon-team')).toBeInTheDocument()
    expect(container.querySelector('.sidebar-logo')).toHaveAttribute('title', `MFTB ${i18n.t('portal.systems.hr.name')}`)
  })

  it('刷新直达页面时根据菜单归属恢复系统品牌，缺失图标使用对应系统兜底', async () => {
    setMenuState([{
      id: 1, parentId: null, menuKey: 'account-balance', name: '賬戶餘額', path: '/account-balance',
      type: 2, status: 1, sort: 1, systemCode: 'finance',
    }], 'online')
    vi.mocked(fetchPortalContext).mockRejectedValueOnce(new Error('网络错误'))
    const { container } = renderSidebar('/account-balance')
    await waitFor(() => expect(container.querySelector('.sidebar-logo')).toHaveTextContent('MFTB財務結算系統'))
    expect(container.querySelector('.sidebar-system-icon .anticon-account-book')).toBeInTheDocument()
  })

  it('系统图标完全由 sys_system.icon 驱动：配置 BrandLogo 时渲染品牌搜索镜', async () => {
    // 搜索運營系統的品牌搜索鏡不再由代碼強制，而是種子把 sys_system.icon 配置為 'BrandLogo'
    writeCurrentSystemCode('search')
    vi.mocked(fetchPortalContext).mockResolvedValue({ systems: [{ code: 'search', name: zh.portal.systems.search.name, icon: 'BrandLogo' }], superAdmin: false })
    const { container } = renderSidebar()
    await waitFor(() => expect(container.querySelector('.sidebar-system-icon svg')).toBeInTheDocument())
    expect(container.querySelector('.sidebar-system-icon .anticon-account-book')).not.toBeInTheDocument()
  })

  it('自定义系统使用后端名称，避免重复 MFTB 前缀，非法图标使用通用图标', async () => {
    writeCurrentSystemCode('custom')
    vi.mocked(fetchPortalContext).mockResolvedValue({ systems: [{ code: 'custom', name: 'MFTB測試系統', icon: 'UnknownIcon' }], superAdmin: false })
    const { container } = renderSidebar()
    await waitFor(() => expect(container.querySelector('.sidebar-logo')).toHaveTextContent('MFTB測試系統'))
    expect(container.querySelector('.sidebar-system-icon .anticon-appstore')).toBeInTheDocument()
  })
})

describe('Sidebar 系统首页与 AI 导航', () => {
  it.each(Object.keys(zh.portal.systems))('%s 系统始终置顶首页，点击后保留系统上下文', async (code) => {
    writeCurrentSystemCode(code)
    mockSystemNavigation = { tree: [], loaded: true }
    renderSidebar('/test-page')

    const home = await screen.findByRole('menuitem', { name: /首頁/ })
    expect(screen.getAllByRole('menuitem')[0]).toBe(home)
    fireEvent.click(home)
    await waitFor(() => expect(screen.getByTestId('current-path').textContent).toBe('/'))
    expect(home).toHaveClass('ant-menu-item-selected')
    expect(readCurrentSystemCode()).toBe(code)
  })

  it.each(['loading', 'online', 'degraded', 'offline', 'error'] as const)('菜单状态为 %s 时仍能返回系统首页', async (status) => {
    writeCurrentSystemCode('ai')
    setMenuState(status === 'online' ? [] : null, status)
    renderSidebar('/ai-model-list')

    fireEvent.click(await screen.findByRole('menuitem', { name: /首頁/ }))
    await waitFor(() => expect(screen.getByTestId('current-path').textContent).toBe('/'))
    expect(readCurrentSystemCode()).toBe('ai')
  })

  it('成功返回空导航时只展示首页，不补出全量 AI 业务菜单', async () => {
    writeCurrentSystemCode('ai')
    setMenuState([{
      id: 1, parentId: null, menuKey: 'ai-model-list', name: '模型接入',
      type: 2, status: 1, sort: 1, systemCode: 'ai',
    }], 'online')
    mockSystemNavigation = { tree: [], loaded: true }
    renderSidebar()

    await screen.findByRole('menuitem', { name: /首頁/ })
    expect(screen.getAllByRole('menuitem')).toHaveLength(1)
    expect(screen.queryByText('模型接入')).not.toBeInTheDocument()
  })

  it('服务端已包含首页时不重复添加', async () => {
    writeCurrentSystemCode('finance')
    mockSystemNavigation = { tree: [{
      id: 1, parentId: null, menuKey: 'home', name: '首頁',
      type: 2, status: 1, sort: 1, systemCode: 'portal',
    }], loaded: true }
    renderSidebar()
    expect(await screen.findAllByRole('menuitem', { name: /首頁/ })).toHaveLength(1)
  })

  it('AI 服务端导航展示模型菜单，未授权项隐藏，业务页面可返回首页', async () => {
    writeCurrentSystemCode('ai')
    mockDeniedMenuKeys.add('ai-conversation-audit')
    // v45: ai-assistant 包装目录已退役，AI 菜单直接以顶级进入导航
    mockSystemNavigation = { tree: [
      { id: 2, parentId: null, menuKey: 'ai-model-list', name: '模型接入', type: 2, status: 1, sort: 1, systemCode: 'ai' },
      { id: 3, parentId: null, menuKey: 'ai-conversation-audit', name: '對話審計', type: 2, status: 1, sort: 2, systemCode: 'ai' },
    ], loaded: true }
    renderSidebar()

    expect(screen.queryByText('智能中心(AI)')).not.toBeInTheDocument()
    expect(screen.queryByText('對話審計')).not.toBeInTheDocument()
    fireEvent.click(await screen.findByRole('menuitem', { name: /模型接入/ }))
    await waitFor(() => expect(screen.getByTestId('current-path').textContent).toBe('/ai-model-list'))
    fireEvent.click(screen.getByRole('menuitem', { name: /首頁/ }))
    await waitFor(() => expect(screen.getByTestId('current-path').textContent).toBe('/'))
    expect(readCurrentSystemCode()).toBe('ai')
  })
})

describe('Sidebar 分系统目录提升', () => {
  // v45: finance 包装目录已退役，三个业务分组直接是 finance 顶级菜单，各自带叶子
  const financeTree: MenuVO[] = [
    { id: 2, parentId: null, menuKey: 'promotion', name: '推廣金管理', type: 1, status: 1, sort: 1, systemCode: 'finance', children: [
      { id: 3, parentId: 2, menuKey: 'account-balance', name: '賬戶餘額', type: 2, status: 1, sort: 1 },
    ] },
    { id: 4, parentId: null, menuKey: 'merchant-reconcile', name: '商戶通對賬', type: 1, status: 1, sort: 2, systemCode: 'finance', children: [
      { id: 5, parentId: 4, menuKey: 'writeoff-reconcile', name: '核銷對賬', type: 2, status: 1, sort: 1 },
    ] },
    { id: 6, parentId: null, menuKey: 'approval', name: '審批管理', type: 1, status: 1, sort: 3, systemCode: 'finance', children: [
      { id: 7, parentId: 6, menuKey: 'approval-center', name: '審批中心', type: 2, status: 1, sort: 1 },
    ] },
  ]

  it.each([true, false])('财务导航 loaded=%s 时顶级分组保持顺序与路由高亮，不再出现已退役的財務管理', async (loaded) => {
    writeCurrentSystemCode('finance')
    setMenuState(financeTree, 'online')
    mockSystemNavigation = { tree: financeTree, loaded }
    const { container } = renderSidebar('/account-balance')
    expect(screen.queryByText('財務管理')).not.toBeInTheDocument()
    const roots = container.querySelectorAll('.sidebar-menu > li')
    expect(roots).toHaveLength(4)
    expect(roots[0]).toHaveTextContent('首頁')
    expect(roots[1]).toHaveTextContent('推廣金管理')
    expect(roots[2]).toHaveTextContent('商戶通對賬')
    expect(roots[3]).toHaveTextContent('審批管理')
    const account = await screen.findByRole('menuitem', { name: /賬戶餘額/ })
    expect(account).toHaveClass('ant-menu-item-selected')
    fireEvent.click(account)
    expect(screen.getByTestId('current-path')).toHaveTextContent('/account-balance')
  })

  // v45: 包装目录已在后端退役，前端不再做任何展平；这里锁定「业务菜单就是顶级」。
  // 同时保留 scopeMenusToSystem 的真实职责：父级属于其他系统时，用子节点顶替父级。
  it.each([
    ['merchant', 'store-list'], ['seller', 'promotion-sales-config'],
    ['search', 'word-segmentation'], ['ai', 'ai-model-list'],
    ['hr', 'employee-management'], ['eam', 'asset-list'],
    ['oa', 'process-center'], ['iam', 'role-management'],
    ['platform', 'rule-config'], ['i18n', 'i18n-language'],
  ])('%s 的业务菜单以顶级直接可点击', async (systemCode, key) => {
    writeCurrentSystemCode(systemCode)
    const tree: MenuVO[] = [{
      id: 2, parentId: null, menuKey: key, name: '业务入口', systemCode, type: 2, status: 1, sort: 1,
    }]
    setMenuState(tree, 'online')
    mockSystemNavigation = { tree, loaded: true }
    const { container } = renderSidebar()
    expect(container.querySelectorAll('.sidebar-menu > li')).toHaveLength(2)
    fireEvent.click(await screen.findByRole('menuitem', { name: /业务入口/ }))
    expect(screen.getByTestId('current-path').textContent).toBe(keyToPath[key])
  })

  it('父级属于其他系统时，本系统子菜单顶替父级展示（跨系统归属不被壳吞掉）', async () => {
    // 菜单配置归 iam，但历史上物理挂在 platform 的树下；退役 system-config 壳后
    // 仍要能在 iam 视图看到它，同时 iam 视图不能漏出 platform 自己的菜单。
    writeCurrentSystemCode('iam')
    const tree: MenuVO[] = [{
      id: 1, parentId: null, menuKey: 'platform-root', name: '平台配置父级', systemCode: 'platform', type: 1, status: 1, sort: 1,
      children: [
        { id: 2, parentId: 1, menuKey: 'menu-config', name: '菜單配置', type: 2, status: 1, sort: 1, systemCode: 'iam' },
        { id: 3, parentId: 1, menuKey: 'rule-config', name: '規則總覽', type: 2, status: 1, sort: 2, systemCode: 'platform' },
      ],
    }]
    setMenuState(tree, 'online')
    mockSystemNavigation = { tree, loaded: true }
    renderSidebar()
    expect(await screen.findByRole('menuitem', { name: /菜單配置/ })).toBeInTheDocument()
    expect(screen.queryByText('平台配置父级')).not.toBeInTheDocument()
    expect(screen.queryByText('規則總覽')).not.toBeInTheDocument()
  })

  it('授权后仅剩一个分组时仍保留分组，停用的包装目录不展示子项', () => {
    writeCurrentSystemCode('finance')
    mockDeniedMenuKeys.add('writeoff-reconcile')
    mockDeniedMenuKeys.add('approval-center')
    mockSystemNavigation = { tree: financeTree, loaded: true }
    const { container, rerender } = renderSidebar()
    expect(container.querySelectorAll('.sidebar-menu > li')).toHaveLength(2)
    expect(screen.getByText('推廣金管理')).toBeInTheDocument()
    expect(screen.queryByText('商戶通對賬')).not.toBeInTheDocument()
    // 停用的顶级分组不得漏出其叶子
    mockSystemNavigation = { tree: [{ ...financeTree[0], status: 0 }], loaded: true }
    rerender(<MemoryRouter><Sidebar collapsed={false} /></MemoryRouter>)
    expect(screen.getAllByRole('menuitem')).toHaveLength(1)
  })

  it('广告系统保留原有目录层级，不提升业务菜单', async () => {
    writeCurrentSystemCode('ads')
    mockSystemNavigation = { tree: [{
      id: 1, parentId: null, menuKey: 'merchant_promotion', name: '商家推廣工具', type: 1, status: 1, sort: 1, systemCode: 'ads',
      children: [{ id: 2, parentId: 1, menuKey: 'ad-sales', name: '廣告投放', type: 2, status: 1, sort: 1 }],
    }], loaded: true }
    const { container } = renderSidebar()
    expect(container.querySelectorAll('.sidebar-menu > li')).toHaveLength(2)
    fireEvent.click(screen.getByText('商家推廣工具'))
    expect(await screen.findByRole('menuitem', { name: /廣告投放/ })).toBeInTheDocument()
  })

  it('商家經營系統同时展示门店推广、推广经营和报表分组，直达报表保持 seller 归属', async () => {
    const tree: MenuVO[] = [
      { id: 1, parentId: null, menuKey: 'promotion-sales-group', name: '店鋪隨心推', type: 1, status: 1, sort: 1, systemCode: 'seller', children: [
        { id: 2, parentId: 1, menuKey: 'promotion-sales-config', name: '門店推廣', type: 2, status: 1, sort: 1 },
        { id: 7, parentId: 1, menuKey: 'promotion-sales-insights', name: '推廣經營', type: 2, status: 1, sort: 2 },
      ] },
      { id: 3, parentId: null, menuKey: 'promotion-report-group', name: '報表分析', type: 1, status: 1, sort: 2, systemCode: 'seller', children: [
        { id: 4, parentId: 3, menuKey: 'promotion-report-overview', name: '數據概覽', type: 2, status: 1, sort: 1 },
        { id: 5, parentId: 3, menuKey: 'promotion-report-order', name: '訂單效果報表', type: 2, status: 1, sort: 2 },
        { id: 6, parentId: 3, menuKey: 'promotion-report-compare', name: '推薦類型對比', type: 2, status: 1, sort: 3 },
      ] },
    ]
    setMenuState(tree, 'online')
    mockSystemNavigation = { tree, loaded: true }
    const { container } = renderSidebar('/promotion-report-order')
    await waitFor(() => expect(readCurrentSystemCode()).toBe('seller'))
    expect(container.querySelectorAll('.sidebar-menu > li')).toHaveLength(3)
    expect(screen.getByText('店鋪隨心推')).toBeInTheDocument()
    expect(screen.getByText('報表分析')).toBeInTheDocument()
    fireEvent.click(screen.getByText('店鋪隨心推'))
    expect(await screen.findByRole('menuitem', { name: /門店推廣/ })).toBeInTheDocument()
    expect(await screen.findByRole('menuitem', { name: /推廣經營/ })).toBeInTheDocument()
    expect(screen.getByRole('menuitem', { name: /訂單效果報表/ })).toHaveClass('ant-menu-item-selected')
    expect(screen.queryByText('工作台包装')).not.toBeInTheDocument()
  })

  it('推广经营子路由高亮推广经营并自动展开店铺随心推', async () => {
    const tree: MenuVO[] = [{
      id: 1, parentId: null, menuKey: 'promotion-sales-group', name: '店鋪隨心推', type: 1, status: 1, sort: 1, systemCode: 'seller', children: [
        { id: 2, parentId: 1, menuKey: 'promotion-sales-config', name: '門店推廣', type: 2, status: 1, sort: 1 },
        { id: 7, parentId: 1, menuKey: 'promotion-sales-insights', name: '推廣經營', type: 2, status: 1, sort: 2 },
      ],
    }]
    setMenuState(tree, 'online')
    mockSystemNavigation = { tree, loaded: true }
    renderSidebar('/promotion-sales-config/insights')
    await waitFor(() => expect(readCurrentSystemCode()).toBe('seller'))
    expect(await screen.findByRole('menuitem', { name: /推廣經營/ })).toHaveClass('ant-menu-item-selected')
  })

  it.each([true, false])('导航 loaded=%s 时排除跨系统子项，按真实归属显示', async (loaded) => {
    // v45: system-config 壳已退役，規則配置(platform) 與菜單配置(iam) 本就是各自系统的顶级菜单
    const tree: MenuVO[] = [
      { id: 2, parentId: null, menuKey: 'rule-config', name: '規則配置', type: 2, status: 1, sort: 1, systemCode: 'platform' },
      { id: 3, parentId: null, menuKey: 'menu-config', name: '菜單配置', type: 2, status: 1, sort: 2, systemCode: 'iam' },
    ]
    writeCurrentSystemCode('platform')
    setMenuState(tree, 'online')
    mockSystemNavigation = { tree, loaded }
    renderSidebar()
    expect(screen.getByText('規則配置')).toBeInTheDocument()
    expect(screen.queryByText('菜單配置')).not.toBeInTheDocument()
    act(() => writeCurrentSystemCode('iam'))
    expect(await screen.findByText('菜單配置')).toBeInTheDocument()
    expect(screen.queryByText('規則配置')).not.toBeInTheDocument()
  })

  it('离线报表只归属商家經營系統，不在广告或财务系统复活', async () => {
    setMenuState(null, 'offline')
    writeCurrentSystemCode('ads')
    renderSidebar()
    expect(screen.queryByText('推廣報表')).not.toBeInTheDocument()
    expect(screen.queryByText('搜索管理')).not.toBeInTheDocument()
    act(() => writeCurrentSystemCode('seller'))
    expect(await screen.findByText('推廣報表')).toBeInTheDocument()
    act(() => writeCurrentSystemCode('finance'))
    expect(screen.getAllByRole('menuitem')).toHaveLength(1)
  })
})

describe('广告系统与商家經營系統切换隔离', () => {
  const tree: MenuVO[] = [
    { id: 1, parentId: null, menuKey: 'merchant_promotion', name: '商家推廣工具', type: 1, status: 1, sort: 1, systemCode: 'ads', children: [
      { id: 2, parentId: 1, menuKey: 'ad-sales', name: '廣告投放', type: 2, status: 1, sort: 1 },
    ] },
    // v45: seller-center 壳已退役，商家报表直接是 seller 顶级菜单
    { id: 4, parentId: null, menuKey: 'promotion-report-order', name: '訂單效果報表', type: 2, status: 1, sort: 2, systemCode: 'seller' },
  ]

  beforeEach(() => {
    setMenuState(tree, 'online')
    vi.mocked(fetchPortalContext).mockResolvedValue({ systems: [
      { code: 'ads', name: '廣告推薦系統', icon: 'AimOutlined' },
      { code: 'seller', name: '商家經營系統', icon: 'ShoppingOutlined' },
    ], superAdmin: false })
  })

  function renderSwitchFlow(path: string) {
    return render(<MemoryRouter initialEntries={[path]}><Routes>
      <Route path="/portal" element={<Portal />} />
      <Route path="*" element={<><Sidebar collapsed={false} /><SystemSwitcher /><LocationProbe /></>} />
    </Routes></MemoryRouter>)
  }

  it('显式切到广告系统时，尚未完成跳转的商家报表路径不能反写系统选择', async () => {
    const { container } = renderSidebar('/promotion-report-order')
    await waitFor(() => expect(readCurrentSystemCode()).toBe('seller'))
    act(() => writeCurrentSystemCode('ads'))
    expect(readCurrentSystemCode()).toBe('ads')
    expect(container.querySelector('.sidebar-logo')).toHaveTextContent('廣告推薦系統')
  })

  it('从商家报表经顶部选择广告系统，首页和侧栏同步，刷新后仍是广告系统', async () => {
    const view = renderSwitchFlow('/promotion-report-order')
    await waitFor(() => expect(view.container.querySelector('.system-switcher-trigger-label')).toHaveTextContent('商家經營系統'))
    fireEvent.click(view.container.querySelector('.system-switcher-trigger')!)
    fireEvent.click(await screen.findByRole('menuitem', { name: /廣告推薦系統/ }))
    await waitFor(() => expect(screen.getByTestId('current-path').textContent).toBe('/'))
    expect(readCurrentSystemCode()).toBe('ads')
    expect(view.container.querySelector('.sidebar-logo')).toHaveTextContent('廣告推薦系統')
    expect(screen.getByText('商家推廣工具')).toBeInTheDocument()
    view.unmount()
    const refreshed = renderSwitchFlow('/')
    await waitFor(() => expect(refreshed.container.querySelector('.system-switcher-trigger-label')).toHaveTextContent('廣告推薦系統'))
    expect(readCurrentSystemCode()).toBe('ads')
  })

  it('保留商家經營系統历史选择时，门户广告卡片仍进入广告系统', async () => {
    writeCurrentSystemCode('seller')
    const { container } = renderSwitchFlow('/portal')
    fireEvent.click(await screen.findByRole('button', { name: /廣告推薦系統.*進入系統/ }))
    await waitFor(() => expect(screen.getByTestId('current-path').textContent).toBe('/'))
    expect(readCurrentSystemCode()).toBe('ads')
    expect(container.querySelector('.sidebar-logo')).toHaveTextContent('廣告推薦系統')
    expect(screen.getByText('商家推廣工具')).toBeInTheDocument()
  })

  it.each([
    ['ShoppingOutlined', '.anticon-shopping'],
    ['', '.anticon-shop'],
    ['UnregisteredIcon', '.anticon-shop'],
  ])('商家經營系統图标 %s 正常渲染或兜底，选中项无右箭头', async (icon, selector) => {
    writeCurrentSystemCode('seller')
    vi.mocked(fetchPortalContext).mockResolvedValue({ systems: [
      { code: 'seller', name: '商家經營系統', icon },
      { code: 'custom', name: '自定义系统', icon: 'UnregisteredIcon' },
    ], superAdmin: false })
    const { container } = renderSwitchFlow('/')
    await waitFor(() => expect(container.querySelector('.system-switcher-trigger-label')).toHaveTextContent('商家經營系統'))
    fireEvent.click(container.querySelector('.system-switcher-trigger')!)
    const seller = await screen.findByRole('menuitem', { name: /商家經營系統/ })
    expect(seller.querySelector(selector)).toBeInTheDocument()
    expect(seller).toHaveClass('ant-dropdown-menu-item-selected')
    expect(seller.querySelector('.anticon-right')).not.toBeInTheDocument()
    const custom = screen.getByRole('menuitem', { name: /自定义系统/ })
    expect(custom.querySelector('.anticon-appstore')).toBeInTheDocument()
    expect(custom.querySelector('.anticon-right')).not.toBeInTheDocument()
  })
})

describe('廣告投放查看訂單不切換系統', () => {
  /** 訂單列表/詳情是兩套系統共用的路由，歸屬由 from 參數決定 */
  const tree: MenuVO[] = [
    { id: 1, parentId: null, menuKey: 'merchant_promotion', name: '商家推廣工具', type: 1, status: 1, sort: 1, systemCode: 'ads', children: [
      { id: 2, parentId: 1, menuKey: 'ad-sales', name: '廣告投放', type: 2, status: 1, sort: 1 },
    ] },
    { id: 3, parentId: null, menuKey: 'promotion-sales-group', name: '店鋪隨心推', type: 1, status: 1, sort: 2, systemCode: 'seller', children: [
      { id: 8, parentId: 3, menuKey: 'promotion-sales-config', name: '門店推廣', type: 2, status: 1, sort: 1 },
      { id: 9, parentId: 3, menuKey: 'promotion-sales-insights', name: '推廣經營', type: 2, status: 1, sort: 2 },
    ] },
  ]

  beforeEach(() => {
    setMenuState(tree, 'online')
    vi.mocked(fetchPortalContext).mockResolvedValue({ systems: [
      { code: 'ads', name: '廣告推薦系統', icon: 'AimOutlined' },
      { code: 'seller', name: '商家經營系統', icon: 'ShoppingOutlined' },
    ], superAdmin: false })
  })

  it('带 from=ad-sales 进入订单列表时保留广告推荐系统并高亮廣告投放', async () => {
    writeCurrentSystemCode('ads')
    const { container } = renderSidebar('/promotion-order-manage?type=%E7%84%A1%E6%83%B9%E6%98%9F%E6%98%9F&from=ad-sales')
    await waitFor(() => expect(container.querySelector('.sidebar-logo')).toHaveTextContent('廣告推薦系統'))
    expect(readCurrentSystemCode()).toBe('ads')
    expect(await screen.findByRole('menuitem', { name: /廣告投放/ })).toHaveClass('ant-menu-item-selected')
  })

  it('不带 from 时仍归属商家經營系統，共用路由的反查口径与高亮一致', async () => {
    writeCurrentSystemCode('ads')
    const { container } = renderSidebar('/promotion-order-manage?type=%E7%84%A1%E6%83%B9%E6%98%9F%E6%98%9F')
    await waitFor(() => expect(container.querySelector('.sidebar-logo')).toHaveTextContent('商家經營系統'))
    expect(readCurrentSystemCode()).toBe('seller')
    expect(await screen.findByRole('menuitem', { name: /門店推廣/ })).toHaveClass('ant-menu-item-selected')
  })
})

/**
 * 需求詳情頁的侧栏高亮跟随进入菜单。
 * <p>回归背景：/rdm-detail 是「提需求 / 認領分配 / 需求跟進清單」三张列表共用的落地页，
 * 而 pathToKey 一个 path 只能登记一个归属，所以从「提需求」点进详情，左侧却亮【需求跟進清單】，
 * 用户以为跳错了菜单。解法与共用订单路由同法：由 from 参数决定归属（白名单外一律回落默认归属），
 * 高亮纯粹是视觉归属，能不能进详情仍由路由守卫与后端判定。
 */
describe('Sidebar 需求详情来源归属', () => {
  const rdmTree: MenuVO[] = [{
    id: 60, parentId: null, menuKey: 'rdm-pool-group', name: '需求中心', type: 1, status: 1, sort: 1, children: [
      { id: 61, parentId: 60, menuKey: 'rdm-intake-approval', name: '提需求', path: '/rdm-intake-approval', type: 2, status: 1, sort: 1 },
      { id: 62, parentId: 60, menuKey: 'rdm-intake', name: '認領分配', path: '/rdm-intake', type: 2, status: 1, sort: 2 },
      { id: 63, parentId: 60, menuKey: 'rdm-requirement', name: '需求跟進清單', path: '/rdm-requirement', type: 2, status: 1, sort: 3 },
    ],
  }]

  /** 当前高亮的那一项叫什么：只看唯一真值 .ant-menu-item-selected，不去猜 accessible name 的拼接 */
  const selectedMenuText = (container: HTMLElement) =>
    container.querySelector('.ant-menu-item-selected')?.textContent ?? ''

  /** 三张列表共用同一落地页：高亮必须落在用户实际点进来的那张菜单上 */
  it.each([
    ['rdm-intake-approval', '提需求'],
    ['rdm-intake', '認領分配'],
    ['rdm-requirement', '需求跟進清單'],
  ])('带 from=%s 进入详情时高亮「%s」', async (from, name) => {
    setMenuState(rdmTree, 'online')
    const { container } = renderSidebar(`/rdm-detail?id=91&from=${from}`)
    await waitFor(() => expect(selectedMenuText(container)).toContain(name))
  })

  it.each(['', '&tab=activity', '&from=asset-list', '&from='])(
    'query「%s」不带合法来源时回落默认归属需求跟進清單',
    async search => {
      setMenuState(rdmTree, 'online')
      const { container } = renderSidebar(`/rdm-detail?id=91${search}`)
      await waitFor(() => expect(selectedMenuText(container)).toContain('需求跟進清單'))
      expect(selectedMenuText(container)).not.toContain('提需求')
    },
  )
})

/**
 * V3 分批交付三个菜单（后端种子见 RdmMenuInitializer）。
 * <p>回归背景：页面与路由（/rdm-project、/rdm-test、/rdm-release）早已交付，但
 * keyToPath / ROUTE_MENU_KEY_MAP / CONTROLLED_MENU_KEYS / MENU_ACTIONS_MAP 漏登记，
 * 点击落到 Sidebar 的 keyToPath 兜底、误报「該功能模塊開發中」；而当时的菜单一致性
 * 门禁只解析 ensureMenu 形式的域初始化器，数组式种子全在盲区（已在 check-menu-consistency 补齐）。
 */
const v3DeliveryMenus: MenuVO[] = [
  { id: 51, parentId: 50, menuKey: 'rdm-dashboard-project', name: '項目總覽', path: '/rdm-project', icon: 'ProjectOutlined', type: 2, status: 1, sort: 15 },
  // icon 必须与 RdmMenuInitializer 种子真值一致（測試工作台为 BugOutlined）：
  // 固件写别的名字会让 renderMenuIcon 断言假绿，生产缺图标却 CI 全绿。
  { id: 52, parentId: 50, menuKey: 'rdm-delivery-test', name: '測試工作台', path: '/rdm-test', icon: 'BugOutlined', type: 2, status: 1, sort: 24 },
  { id: 53, parentId: 50, menuKey: 'rdm-delivery-release', name: '發布中心', path: '/rdm-release', icon: 'RocketOutlined', type: 2, status: 1, sort: 25 },
]

function setV3DeliveryMenus() {
  setMenuState([{
    id: 50, parentId: null, menuKey: 'rdm-delivery', name: '研發交付', type: 1, status: 1, sort: 23,
    children: v3DeliveryMenus,
  }], 'online')
}

describe('Sidebar V3 分批交付菜单（項目總覽/測試工作台/發布中心）', () => {
  it.each(v3DeliveryMenus)('$menuKey：路由与权限真值表登记完整', (menu) => {
    expect(keyToPath[menu.menuKey]).toBe(menu.path)
    expect(pathToKey[menu.path!]).toBe(menu.menuKey)
    expect(CONTROLLED_MENU_KEYS).toContain(menu.menuKey)
    expect(ROUTE_MENU_KEY_MAP[menu.path!]).toBe(menu.menuKey)
    expect(renderMenuIcon(menu.icon)).not.toBeNull()
  })

  it.each(v3DeliveryMenus)('$menuKey：点击后进入真实页面，不再误报「開發中」', async (menu) => {
    setV3DeliveryMenus()
    renderSidebar()
    fireEvent.click(await screen.findByText('研發交付'))
    const item = await screen.findByRole('menuitem', { name: new RegExp(menu.name) })
    fireEvent.click(item)
    await waitFor(() => expect(screen.getByTestId('current-path')).toHaveTextContent(menu.path!))
    expect(screen.queryByText(zh.sidebar.underDevelopment)).not.toBeInTheDocument()
  })

  it.each(v3DeliveryMenus)('$menuKey：登记后受路由守卫保护，未授权直接访问返回 403', async (menu) => {
    mockDeniedMenuKeys.add(menu.menuKey)
    render(
      <MemoryRouter initialEntries={[menu.path!]}>
        <MenuPermissionGuard><div>受保护的 V3 页面</div></MenuPermissionGuard>
      </MemoryRouter>,
    )
    expect(await screen.findByText('403')).toBeInTheDocument()
    expect(screen.queryByText('受保护的 V3 页面')).not.toBeInTheDocument()
  })
})

/**
 * 實驗沙盤四个菜单（后端种子见 DataInitializer「商家推广工具 > 流量沙盘」）。
 * <p>回归现场：页面与 /waterfall-simulation 等四条路由早已在 App.tsx 注册，但 menuDataSource.keyToPath
 * 里这四个映射被整段注释掉，点击落到 Sidebar 的 keyToPath 兜底、误报「該功能模塊開發中」；
 * 而菜单门禁用正则提取 keyToPath 时把注释行也算作已登记，CI 全绿（已在
 * check-menu-consistency.mjs 补 stripLineComments 消除该盲区）。这里把「点击必须进页面」钉成用例，
 * 并锁定它们仍是未接后端的原型菜单（不得被当成已接入而隐藏）。
 */
const sandboxMenus: MenuVO[] = [
  { id: 71, parentId: 70, menuKey: 'waterfall-simulation', name: '瀑布流推演', path: '/waterfall-simulation', icon: 'NodeIndexOutlined', type: 2, status: 1, sort: 1 },
  { id: 72, parentId: 70, menuKey: 'algorithm-simulation', name: '算法推演', path: '/algorithm-simulation', icon: 'DeploymentUnitOutlined', type: 2, status: 1, sort: 2 },
  { id: 73, parentId: 70, menuKey: 'merchant-score-insight', name: '商家權重分', path: '/merchant-score-insight', icon: 'TrophyOutlined', type: 2, status: 1, sort: 3 },
  { id: 74, parentId: 70, menuKey: 'merchant-promotion-diagnose', name: '商家推廣診斷', path: '/merchant-promotion-diagnose', icon: 'MedicineBoxOutlined', type: 2, status: 1, sort: 4 },
]

function setSandboxMenus() {
  setMenuState([{
    id: 70, parentId: null, menuKey: 'traffic-sandbox', name: '實驗沙盤', type: 1, status: 1, sort: 8,
    children: sandboxMenus,
  }], 'online')
}

describe('Sidebar 實驗沙盤菜單（瀑布流推演/算法推演/商家權重分/商家推廣診斷）', () => {
  it.each(sandboxMenus)('$menuKey：路由与权限真值表登记完整', (menu) => {
    expect(keyToPath[menu.menuKey]).toBe(menu.path)
    expect(pathToKey[menu.path!]).toBe(menu.menuKey)
    expect(CONTROLLED_MENU_KEYS).toContain(menu.menuKey)
    expect(ROUTE_MENU_KEY_MAP[menu.path!]).toBe(menu.menuKey)
    expect(MENU_ACTIONS_MAP[menu.menuKey]?.map((action) => action.key)).toContain('view')
    expect(renderMenuIcon(menu.icon)).not.toBeNull()
  })

  it.each(sandboxMenus)('$menuKey：点击后进入真实页面，不再误报「開發中」', async (menu) => {
    setSandboxMenus()
    renderSidebar()
    fireEvent.click(await screen.findByText('實驗沙盤'))
    const item = await screen.findByRole('menuitem', { name: new RegExp(menu.name) })
    fireEvent.click(item)
    await waitFor(() => expect(screen.getByTestId('current-path')).toHaveTextContent(menu.path!))
    expect(screen.queryByText(zh.sidebar.underDevelopment)).not.toBeInTheDocument()
  })

  it.each(sandboxMenus)('$menuKey：直接打开时高亮并展开父菜单', async (menu) => {
    setSandboxMenus()
    renderSidebar(menu.path)
    const item = await screen.findByRole('menuitem', { name: new RegExp(menu.name) })
    expect(item).toHaveClass('ant-menu-item-selected')
    expect(item.querySelector('.anticon')).not.toBeNull()
  })

  it.each(sandboxMenus)('$menuKey：仍是未接后端的原型菜单，不得被当成已接入菜单隐藏', (menu) => {
    expect(BACKEND_CONNECTED_KEYS.has(menu.menuKey)).toBe(false)
  })
})

describe('Sidebar 菜单真值来源', () => {
  it.each(consumableMenus)('$menuKey：导航、后端连接、权限与图标登记完整', (menu) => {
    expect(keyToPath[menu.menuKey]).toBe(menu.path)
    expect(pathToKey[menu.path!]).toBe(menu.menuKey)
    expect(BACKEND_CONNECTED_KEYS.has(menu.menuKey)).toBe(true)
    expect(CONTROLLED_MENU_KEYS).toContain(menu.menuKey)
    expect(ROUTE_MENU_KEY_MAP[menu.path!]).toBe(menu.menuKey)
    expect(renderMenuIcon(menu.icon)).not.toBeNull()
  })

  it.each(consumableMenus)('$menuKey：点击后进入页面并高亮，不再提示开发中', async (menu) => {
    setConsumableMenus()
    renderSidebar()
    fireEvent.click(await screen.findByText('耗材管理'))
    const item = await screen.findByRole('menuitem', { name: new RegExp(menu.name) })
    expect(item.querySelector('.anticon')).not.toBeNull()
    fireEvent.click(item)
    await waitFor(() => expect(screen.getByTestId('current-path')).toHaveTextContent(menu.path!))
    expect(item).toHaveClass('ant-menu-item-selected')
    expect(screen.queryByText('sidebar.underDevelopment')).not.toBeInTheDocument()
  })

  it.each(consumableMenus)('$menuKey：直接打开时展开父菜单，缺失数据库图标时有兜底', async (menu) => {
    setConsumableMenus(false)
    renderSidebar(menu.path)
    const item = await screen.findByRole('menuitem', { name: new RegExp(menu.name) })
    expect(item).toHaveClass('ant-menu-item-selected')
    expect(item.querySelector('.anticon')).not.toBeNull()
  })

  it.each(consumableMenus)('$menuKey：未授权时隐藏菜单，直接访问返回 403', async (menu) => {
    setConsumableMenus()
    mockDeniedMenuKeys.add(menu.menuKey)
    renderSidebar()
    fireEvent.click(await screen.findByText('耗材管理'))
    expect(screen.queryByText(menu.name)).not.toBeInTheDocument()
    render(
      <MemoryRouter initialEntries={[menu.path!]}>
        <MenuPermissionGuard><div>受保护的耗材页面</div></MenuPermissionGuard>
      </MemoryRouter>,
    )
    expect(await screen.findByText('403')).toBeInTheDocument()
    expect(screen.queryByText('受保护的耗材页面')).not.toBeInTheDocument()
  })

  it.each(consumableMenus)('$menuKey：后端离线时阻断直接访问', async (menu) => {
    setMenuState(null, 'offline')
    render(
      <MemoryRouter initialEntries={[menu.path!]}>
        <MenuPermissionGuard><div>受保护的耗材页面</div></MenuPermissionGuard>
      </MemoryRouter>,
    )
    expect(await screen.findByText('菜單暫時無法載入')).toBeInTheDocument()
    expect(screen.queryByText('503')).not.toBeInTheDocument()
    expect(screen.queryByText('受保护的耗材页面')).not.toBeInTheDocument()
  })

  it('后端菜单树可用时：名称以 DB 为准，本地离线快照不得覆盖 DB 名称', async () => {
    setMenuState([{
      menuKey: 'search',
      name: '搜索管理（DB名）',
      type: 1,
      status: 1,
      sort: 5,
      children: [{ menuKey: 'word-segmentation', name: '分詞詞庫', type: 2, status: 1, sort: 1 }],
    } as unknown as MenuVO], 'online')

    renderSidebar()

    await waitFor(() => expect(screen.getByText('搜索管理（DB名）')).toBeInTheDocument())
    // 展开子菜单：叶子菜单名同样以 DB 为准
    fireEvent.click(screen.getByText('搜索管理（DB名）'))
    await waitFor(() => expect(screen.getByText('分詞詞庫')).toBeInTheDocument())
  })

  it('后端菜单树可用时：已对接后端的菜单不来自本地副本（DB 缺失的顶级菜单不显示）', async () => {
    setMenuState([{ menuKey: 'search', name: '搜索管理', type: 1, status: 1, sort: 5 } as unknown as MenuVO], 'online')

    renderSidebar()

    await waitFor(() => expect(screen.getByText('搜索管理')).toBeInTheDocument())
    // 「商戶集團管理」「到店業務(團購)」等已对接后端的菜单在 DB 未返回时不得由本地副本冒出
    expect(screen.queryByText('商戶集團管理')).not.toBeInTheDocument()
    expect(screen.queryByText('到店業務(團購)')).not.toBeInTheDocument()
    expect(screen.queryByText('流量沙盤')).not.toBeInTheDocument()
    expect(screen.queryByText('實驗沙盤')).not.toBeInTheDocument()
  })

  it('后端返回实验沙盘时：仍展示目录和四个子菜单，名称使用 DB 值', async () => {
    const children: MenuVO[] = [
      { id: 2, parentId: 1, menuKey: 'waterfall-simulation', name: '瀑布流推演', type: 2, status: 1, sort: 1 },
      { id: 3, parentId: 1, menuKey: 'algorithm-simulation', name: '算法推演', type: 2, status: 1, sort: 2 },
      { id: 4, parentId: 1, menuKey: 'merchant-score-insight', name: '商家權重分', type: 2, status: 1, sort: 3 },
      { id: 5, parentId: 1, menuKey: 'merchant-promotion-diagnose', name: '商家推廣診斷', type: 2, status: 1, sort: 4 },
    ]
    setMenuState([{
      id: 1,
      parentId: null,
      menuKey: 'traffic-sandbox',
      name: '實驗沙盤',
      type: 1,
      status: 1,
      sort: 1,
      children,
    }], 'online')

    const { container } = renderSidebar()

    fireEvent.click(await screen.findByText('實驗沙盤'))
    for (const child of children) {
      expect(await screen.findByText(child.name)).toBeInTheDocument()
    }
    expect(screen.queryByText('流量沙盤')).not.toBeInTheDocument()
    expect(container.querySelector('.sidebar-offline-tip')).not.toBeInTheDocument()
  })

  it('后端菜单树不可用时：只渲染离线菜单，并显示离线提示条', async () => {
    setMenuState(null, 'offline')

    const { container } = renderSidebar()

    // v45: 离线清单已按扁平结构登记——「搜索管理」壳退役后是五个搜索分组直接顶级
    await waitFor(() => expect(screen.getByText('搜索配置')).toBeInTheDocument())
    expect(screen.getByText('搜索引導')).toBeInTheDocument()
    expect(screen.getByText('報表統計')).toBeInTheDocument()
    // 推廣報表仍在离线清单内；实验沙盘已依赖后端，不再离线展示
    expect(screen.getByText('推廣報表')).toBeInTheDocument()
    expect(screen.queryByText('搜索管理')).not.toBeInTheDocument()
    expect(screen.getAllByRole('menuitem')).toHaveLength(6)
    expect(screen.queryByText('流量沙盤')).not.toBeInTheDocument()
    expect(screen.queryByText('實驗沙盤')).not.toBeInTheDocument()
    // 已对接后端的模块不展示
    expect(screen.queryByText('商戶集團管理')).not.toBeInTheDocument()
    expect(screen.queryByText('到店業務(團購)')).not.toBeInTheDocument()
    expect(screen.queryByText('物資管理')).not.toBeInTheDocument()
    expect(screen.queryByText('財務管理')).not.toBeInTheDocument()
    expect(container.querySelector('.sidebar-offline-tip')).toBeInTheDocument()
  })
})

