/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 商家端左侧菜单目录（商家經營）。
 * <p>数据源只有一个：后端 /menus/my-tree。商家令牌下它走
 * {@code MenuServiceImpl.filterMerchantNavigation}，只返回该商家角色被授了「查看」的
 * 商家經營菜单——授权中心一改，商家侧导航同步收敛。前端不自持菜单清单，
 * 否则会出现「授权已撤、入口还在」的越权面。裁剪规则见 merchantNav.ts。
 * <p>视觉与平台侧栏同一套（深色 Sider + .sidebar / .sidebar-logo / .sidebar-menu），
 * 但不复用 Sidebar 组件：它绑死平台 useAuth / useMenu / 系统切换器，
 * 商家会话既没有 sys_user 主体，也不允许在系统之间跳。
 */
import { useEffect, useMemo, useState } from 'react'
import { Button, Layout, Menu } from 'antd'
import type { MenuProps } from 'antd'
import { ShopOutlined } from '@ant-design/icons'
import { useLocation, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { renderMenuIcon } from '@/components/MenuIcon'
import { getSystemDisplayName } from '@/constants/portalSystems'
import { pathToKey } from '@/constants/menuDataSource'
import { ROUTE_MENU_KEY_MAP } from '@mftb/contracts/menuPermission'
import type { MenuVO } from '@/api/menu'
import { buildMerchantMenu, MERCHANT_SYSTEM_SOURCE, type MerchantMenuNode } from './merchantNav'

const { Sider } = Layout

type MenuItem = Required<MenuProps>['items'][number]

/** 组件无关的菜单节点 → antd Menu 数据；图标名解析不到时用门店图标兜底，不留空洞 */
function toMenuItems(nodes: MerchantMenuNode[]): MenuItem[] {
  return nodes.map(node => ({
    key: node.key,
    icon: renderMenuIcon(node.iconName) ?? <ShopOutlined />,
    label: node.label,
    ...(node.children?.length ? { children: toMenuItems(node.children) } : {}),
  })) as MenuItem[]
}

interface Props {
  collapsed: boolean
  /** 后端返回的商家导航树（已按角色实授裁剪） */
  menus: MenuVO[]
  /** 导航树拉取状态：loading 不提示，error 给重试入口，ready 且空才是真没授权 */
  status: 'loading' | 'ready' | 'error'
  /** 手动重试 */
  onRetry?: () => void
}

export default function MerchantSidebar({ collapsed, menus, status, onRetry }: Props) {
  const { t, i18n } = useTranslation()
  const navigate = useNavigate()
  const location = useLocation()
  const [openKeys, setOpenKeys] = useState<string[]>([])

  const built = useMemo(() => buildMerchantMenu(menus), [menus])
  const items = useMemo(() => toMenuItems(built.items), [built])

  /** 当前路由对应的菜单 key：先按本页可见菜单的路径反查，再查子页归属表（订单详情/列表
   *  这类不单独建菜单的路径靠它高亮回父菜单），最后退回全局反查表 */
  const selectedKey = useMemo(() => {
    const hit = Array.from(built.pathByKey.entries()).find(([, path]) => path === location.pathname)
    if (hit) return hit[0]
    // 店铺随心推的购买与数据任务页分别归到两个二级菜单；订单详情按来源归到推广经营。
    if (location.pathname === '/order-detail' && new URLSearchParams(location.search).get('from') === 'merchant-promotion'
      && built.pathByKey.has('promotion-sales-insights')) {
      return 'promotion-sales-insights'
    }
    if (location.pathname.startsWith('/promotion-sales-config/')) {
      const byGlobalKey = pathToKey[location.pathname]
      if (byGlobalKey && built.pathByKey.has(byGlobalKey)) return byGlobalKey
      if (built.pathByKey.has('promotion-sales-insights')) return 'promotion-sales-insights'
      if (built.pathByKey.has('promotion-sales-config')) return 'promotion-sales-config'
    }
    const byRouteMap = ROUTE_MENU_KEY_MAP[location.pathname]
    if (byRouteMap && built.pathByKey.has(byRouteMap)) return byRouteMap
    const byGlobalKey = pathToKey[location.pathname]
    return byGlobalKey && built.pathByKey.has(byGlobalKey) ? byGlobalKey : ''
  }, [built, location.pathname, location.search])

  // 选中项的祖先自动展开：否则「報表分析」这类目录下的菜单进入页面后一直是收起状态
  useEffect(() => {
    if (!selectedKey) return
    const chain: string[] = []
    let cursor = built.parentByKey.get(selectedKey) ?? null
    while (cursor) {
      chain.push(cursor)
      cursor = built.parentByKey.get(cursor) ?? null
    }
    if (chain.length) setOpenKeys(prev => Array.from(new Set([...prev, ...chain])))
  }, [built, selectedKey])

  const systemName = getSystemDisplayName(t, MERCHANT_SYSTEM_SOURCE, i18n.language)

  return (
    <Sider
      trigger={null}
      collapsible
      collapsed={collapsed}
      width={220}
      collapsedWidth={64}
      className="sidebar"
      theme="dark"
    >
      <div className="sidebar-logo" title={systemName} aria-label={systemName}>
        <span className="sidebar-system-icon" aria-hidden="true">
          <ShopOutlined />
        </span>
        {!collapsed && <span className="logo-text-main">{systemName}</span>}
      </div>
      {/* 拉取失败与「真的没授权」必须分开说：两者都留白，用户只能猜。
          复用平台侧栏的 .sidebar-offline-tip，不再新写一套样式 */}
      {status === 'error' && (
        <div className="sidebar-offline-tip" role="alert">
          {!collapsed && <div>{t('merchantGroup:merchantNav.loadFailed')}</div>}
          <Button size="small" aria-label={t('merchantGroup:merchantNav.reloadAria')}
            style={{ marginTop: collapsed ? 0 : 8 }} onClick={() => onRetry?.()}>
            {collapsed ? '!' : t('common:retry')}
          </Button>
        </div>
      )}
      {status === 'ready' && !collapsed && items.length === 0 && (
        <div className="sidebar-offline-tip">
          <div>{t('merchantGroup:merchantNav.noMenuGranted')}</div>
        </div>
      )}
      <Menu
        mode="inline"
        theme="dark"
        items={items}
        selectedKeys={selectedKey ? [selectedKey] : []}
        openKeys={collapsed ? undefined : openKeys}
        onOpenChange={keys => setOpenKeys(Array.isArray(keys) ? keys.map(String) : [String(keys)])}
        onClick={({ key }) => {
          const path = built.pathByKey.get(String(key))
          if (path) navigate(path)
        }}
        className="sidebar-menu"
      />
    </Sider>
  )
}
