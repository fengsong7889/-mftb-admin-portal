/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
import { Suspense, lazy, useEffect, useState } from 'react'
import { Button, Layout, Space, Spin, Typography, theme } from 'antd'
import { LogoutOutlined, ShopOutlined } from '@ant-design/icons'
import { Navigate, Route, Routes, useNavigate } from 'react-router-dom'
import {
  fetchMerchantProfile,
  merchantLogout,
  readMerchantProfile,
  type MerchantProfile,
} from '@/api/merchantAuth'

/**
 * 商家会话的页面外壳。
 *
 * 商家员工只可进入店鋪經營（店鋪隨心推），不套平台侧栏与菜单守卫：
 * 顶部只放主体信息与退出，其余路径一律回到店鋪隨心推。
 */
const PromotionSalesConfig = lazy(() => import('@/pages/PromotionSalesConfig'))
/** 商家端订单列表：与平台同一份组件，范围由后端按授权门店收敛 */
const PromotionOrderManageStandalone = lazy(() => import('@/pages/PromotionOrderManageStandalone'))

function PageLoading() {
  return (
    <div style={{ display: 'flex', justifyContent: 'center', padding: '80px 0' }}>
      <Spin size="large" />
    </div>
  )
}

export default function MerchantLayout() {
  const { token } = theme.useToken()
  const navigate = useNavigate()
  const [profile, setProfile] = useState<MerchantProfile | null>(() => readMerchantProfile())
  const [checking, setChecking] = useState(true)

  // 登录时缓存的主体只用于首屏秒出名称；这里以服务端为准再确认一次（令牌失效会被 401 拦截器送回登录页）
  useEffect(() => {
    let cancelled = false
    fetchMerchantProfile()
      .then(me => { if (!cancelled) setProfile(me) })
      .catch(() => { /* 401 由请求拦截器统一处理；其它失败保持缓存的主体 */ })
      .finally(() => { if (!cancelled) setChecking(false) })
    return () => { cancelled = true }
  }, [])

  const handleLogout = () => {
    merchantLogout()
    navigate('/login', { replace: true })
  }

  return (
    <Layout className="app-layout">
      <Layout>
        <Layout.Header
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            paddingInline: token.paddingLG,
            background: token.colorBgContainer,
            borderBottom: `1px solid ${token.colorBorderSecondary}`,
          }}
        >
          <Space size={token.marginSM}>
            <ShopOutlined style={{ fontSize: 20, color: token.colorPrimary }} />
            <Typography.Text strong>店鋪經營</Typography.Text>
          </Space>
          <Space size={token.marginMD}>
            <Typography.Text type="secondary">
              {profile?.name ?? (checking ? '載入中…' : '商家員工')}
              {profile?.groupCode ? `（${profile.groupCode}）` : ''}
            </Typography.Text>
            <Button icon={<LogoutOutlined />} onClick={handleLogout}>退出登錄</Button>
          </Space>
        </Layout.Header>
        <Layout.Content className="app-content">
          <Suspense fallback={<PageLoading />}>
            <Routes>
              <Route path="/promotion-sales-config" element={<PromotionSalesConfig />} />
              <Route path="/promotion-order-manage" element={<PromotionOrderManageStandalone />} />
              <Route path="*" element={<Navigate to="/promotion-sales-config" replace />} />
            </Routes>
          </Suspense>
        </Layout.Content>
      </Layout>
    </Layout>
  )
}
