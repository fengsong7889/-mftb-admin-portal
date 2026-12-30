/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
/**
 * 商家会话的页面外壳（商家經營）。
 * <p>结构与平台侧后台完全对齐：左侧菜单目录 + 顶栏（折叠 / 语言 / 国家 / 头像下拉）+ 内容区。
 * 之前只有一条顶栏和两个硬编码路由，商家进去只能靠 URL 跳页，与平台两套观感。
 * <p>菜单不写在前端：走 /menus/my-tree，商家令牌下由后端按角色实授裁剪，
 * 授权中心改完商家侧导航同步收敛（详见 MerchantSidebar 文件头）。
 * <p>刻意不复用平台 Sidebar / HeaderBar / UserMenu：那三个组件整条链路绑在平台
 * useAuth（sys_user 主体、我的資產、頭像上传、平台改密）上，商家账号在
 * biz_merchant_account，直接套会拿错主体、也会把平台系统切换器暴露给商家。
 */
import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react'
import { Layout, Spin, Typography } from 'antd'
import { MenuFoldOutlined, MenuUnfoldOutlined } from '@ant-design/icons'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { PortalLocaleControls } from '@/components/PortalTopBar'
import { getBrandTitle } from '@/constants/portalSystems'
import { fetchMyMenuTree, type MenuVO } from '@/api/menu'
import {
  fetchMerchantProfile,
  readMerchantProfile,
  type MerchantProfile,
} from '@/api/merchantAuth'
import MerchantSidebar from './MerchantSidebar'
import MerchantUserMenu from './MerchantUserMenu'
import { MerchantSessionProvider } from './MerchantSessionContext'
import { MERCHANT_SYSTEM_SOURCE, resolveFirstMenuPath } from './merchantNav'

/** 店鋪隨心推：商家侧推广概览、购买与明细业务入口 */
const PromotionSalesConfig = lazy(() => import('@/pages/PromotionSalesConfig'))
/** 订单详情：从订单列表/廣告投放页进入，不单独建菜单 */
const OrderDetail = lazy(() => import('@/pages/OrderDetail'))
/** 報表分析三张：菜单实授后才出现在侧栏，路由先接齐，否则点了菜单只会落回默认页 */
const PromotionReportOverview = lazy(() => import('@/pages/PromotionReport/Overview'))
const PromotionReportOrder = lazy(() => import('@/pages/PromotionReport/OrderReport'))
const PromotionReportCompare = lazy(() => import('@/pages/PromotionReport/Compare'))

function PageLoading() {
  return (
    <div style={{ display: 'flex', justifyContent: 'center', padding: '80px 0' }}>
      <Spin size="large" />
    </div>
  )
}

function LegacyMerchantOrderRedirect() {
  const location = useLocation()
  return <Navigate to={`/promotion-sales-config/orders${location.search}`} replace />
}

export default function MerchantLayout() {
  const { t, i18n } = useTranslation()
  const [collapsed, setCollapsed] = useState(false)
  const [profile, setProfile] = useState<MerchantProfile | null>(() => readMerchantProfile())
  const [checking, setChecking] = useState(true)
  const [menus, setMenus] = useState<MenuVO[]>([])
  /** 导航树拉取状态：loading 不能当成「没授权」，否则首屏会闪一句错提示 */
  const [menuStatus, setMenuStatus] = useState<'loading' | 'ready' | 'error'>('loading')

  /** 系统名：门户目录里 seller 编码对应「商家經營系統」，跟随当前语言 */
  const systemName = getBrandTitle(t, i18n.language, MERCHANT_SYSTEM_SOURCE)

  // 登录时缓存的主体只用于首屏秒出名称；这里以服务端为准再确认一次（令牌失效会被 401 拦截器送回登录页）
  useEffect(() => {
    let cancelled = false
    fetchMerchantProfile()
      .then(me => { if (!cancelled) setProfile(me) })
      .catch(() => { /* 401 由请求拦截器统一处理；其它失败保持缓存的主体 */ })
      .finally(() => { if (!cancelled) setChecking(false) })
    return () => { cancelled = true }
  }, [])

  // 商家导航树：外壳挂载时拉一次，失败做有界重试。
  // 后端启动期（迁移 + 结构契约校验）会拖慢首个菜单请求，一次失败就留白等于没菜单；
  // 重试上限 3 次、间隔 4s，仍失败则侧栏给「重試」入口。不接平台 MenuContext 的 30s 轮询，
  // 那套轮询绑在平台主体上，商家会话拿不到。
  const loadMenus = useCallback(() => {
    let cancelled = false
    let timer = 0
    const attempt = async (left: number) => {
      try {
        const tree = await fetchMyMenuTree()
        if (cancelled) return
        setMenus(tree ?? [])
        setMenuStatus('ready')
      } catch {
        if (cancelled) return
        // 还有重试额度就继续算 loading，不提前报错
        if (left > 0) timer = window.setTimeout(() => { void attempt(left - 1) }, 4000)
        else setMenuStatus('error')
      }
    }
    setMenuStatus('loading')
    void attempt(2)
    return () => { cancelled = true; window.clearTimeout(timer) }
  }, [])

  useEffect(() => loadMenus(), [loadMenus])

  // 失败后切回本页自动补一次：避免用户改完授权回来仍对着空侧栏
  useEffect(() => {
    if (menuStatus !== 'error') return
    const refetch = () => { if (document.visibilityState === 'visible') loadMenus() }
    window.addEventListener('focus', refetch)
    document.addEventListener('visibilitychange', refetch)
    return () => {
      window.removeEventListener('focus', refetch)
      document.removeEventListener('visibilitychange', refetch)
    }
  }, [menuStatus, loadMenus])

  // 浏览器标签页标题与平台同一入口，避免商家端整页停在默认标题
  useEffect(() => {
    document.title = systemName
  }, [systemName])

  /** 默认落地页：优先角色实授的第一个菜单，没授任何菜单时回落到店鋪隨心推 */
  const homePath = useMemo(() => resolveFirstMenuPath(menus), [menus])

  return (
    <MerchantSessionProvider>
    <Layout className="app-layout">
      <MerchantSidebar collapsed={collapsed} menus={menus} status={menuStatus} onRetry={loadMenus} />
      <Layout>
        <Layout.Header className="header-bar">
          <div className="header-left">
            <span className="trigger-icon" onClick={() => setCollapsed(value => !value)}>
              {collapsed ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />}
            </span>
            <Typography.Text strong style={{ fontSize: 15 }}>{systemName.replace(/^MFTB\s*/, '')}</Typography.Text>
          </div>
          <div className="header-right">
            <PortalLocaleControls />
            <MerchantUserMenu profile={profile} checking={checking} />
          </div>
        </Layout.Header>
        <Layout.Content className="app-content">
          <Suspense fallback={<PageLoading />}>
            <Routes>
              <Route path="/promotion-sales-config/*" element={<PromotionSalesConfig />} />
              <Route path="/promotion-order-manage" element={<LegacyMerchantOrderRedirect />} />
              <Route path="/order-detail" element={<OrderDetail />} />
              <Route path="/promotion-report-overview" element={<PromotionReportOverview />} />
              <Route path="/promotion-report-order" element={<PromotionReportOrder />} />
              <Route path="/promotion-report-compare" element={<PromotionReportCompare />} />
              <Route path="*" element={<Navigate to={homePath} replace />} />
            </Routes>
          </Suspense>
        </Layout.Content>
      </Layout>
    </Layout>
    </MerchantSessionProvider>
  )
}
