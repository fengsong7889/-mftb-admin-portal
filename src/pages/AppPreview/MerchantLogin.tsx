/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
import { useState } from 'react'
import { Input, message } from 'antd'
import { LockOutlined, UserOutlined } from '@ant-design/icons'
import GroupLogo from '@/components/GroupLogo'
import { merchantLogin } from '@/api/merchantAuth'

/**
 * 商家端 APP 登录屏（手机外壳内）。
 *
 * 商家员工必须先登录才能进入推广中心购买广告；账号与网页端同一套（/merchant-auth/login），
 * 登录成功后本标签页切成商家会话，退出登录或返回企业门户时再切回平台会话。
 *
 * 视觉：浅暖色背景 + 顶部柔光 + 居中品牌区（复用网页登录页同一枚 GroupLogo 徽章）+
 * 悬浮白卡表单。橙色只出现在按钮、聚焦环与投影上，避免整块色块压屏。
 *
 * 输入框沿用 antd Input（保留密码可见切换与回车提交），只做壳内样式覆盖，
 * 不自造输入组件，避免丢失 autoComplete / 无障碍等既有能力。
 */
export default function MerchantLogin({ onSuccess }: { onSuccess: () => void }) {
  const [account, setAccount] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)

  const canSubmit = !!account.trim() && !!password.trim()

  const submit = async () => {
    if (!canSubmit || loading) return
    setLoading(true)
    try {
      await merchantLogin(account.trim(), password)
      message.success('登入成功')
      onSuccess()
    } catch (err) {
      const serverMessage = (err as { response?: { data?: { message?: string } } })?.response?.data?.message
      message.error(serverMessage || '登入失敗，請檢查帳號或密碼')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="ap-screen ap-login">
      {/* 顶部柔光装饰：纯视觉，不参与交互 */}
      <div className="ap-login-glow" aria-hidden="true" />

      {/* 品牌区：与网页登录页同一枚徽章 */}
      <div className="ap-login-head">
        <GroupLogo size={56} style={{ margin: '0 auto' }} />
        <div className="ap-login-brand">MFTB 商家中心</div>
        <div className="ap-login-tagline">推廣中心 · 讓好店被看見</div>
      </div>

      <div className="ap-login-body">
        <div className="ap-login-card">
          <div className="ap-login-title">商家登入</div>
          <div className="ap-login-sub">使用商家員工帳號登入，即可購買推廣廣告</div>

          <label className="ap-login-field" htmlFor="ap-login-account">
            <span className="ap-login-label">登入帳號</span>
            <Input
              id="ap-login-account"
              size="large"
              placeholder="請輸入登入帳號"
              autoComplete="username"
              prefix={<UserOutlined />}
              value={account}
              onChange={e => setAccount(e.target.value)}
              onPressEnter={() => { void submit() }}
            />
          </label>

          <label className="ap-login-field" htmlFor="ap-login-password">
            <span className="ap-login-label">密碼</span>
            <Input.Password
              id="ap-login-password"
              size="large"
              placeholder="請輸入密碼"
              autoComplete="current-password"
              prefix={<LockOutlined />}
              value={password}
              onChange={e => setPassword(e.target.value)}
              onPressEnter={() => { void submit() }}
            />
          </label>

          <button
            type="button"
            className="ap-login-submit"
            disabled={!canSubmit || loading}
            onClick={() => { void submit() }}
          >
            {loading ? '登入中…' : '登入'}
          </button>

          <div className="ap-login-help">忘記密碼？請聯繫您的集團管理員</div>
        </div>

        <div className="ap-login-foot">登入即表示您同意遵守平台服務條款與隱私政策</div>
      </div>
    </div>
  )
}
