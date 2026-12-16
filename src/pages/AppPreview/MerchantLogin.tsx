/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
import { useState } from 'react'
import { Input, Modal, message } from 'antd'
import { LockOutlined, UserOutlined } from '@ant-design/icons'
import GroupLogo from '@/components/GroupLogo'
import SliderCaptcha from '@/components/SliderCaptcha'
import { fetchCaptchaToken } from '@/api/auth'
import { merchantLogin, merchantStaffLogin, clearAppLoggedOut } from '@/api/merchantAuth'

/**
 * 商家端 APP 登录屏（手机外壳内）。
 *
 * 两种身份（2026-12-15 用户定版）：
 * - 商戶登錄：账号与网页端同一套（/merchant-auth/login），令牌走商家域，数据范围按门店/集团；
 * - 集團員工：走商家端专用端点 /auth/app-login，令牌存商家端自己的槽（不覆盖门户平台令牌），
 *   权限由平台菜单权限裁决；服务端写的是 active_app_token，后台已登录的会话不会被顶下线。
 *
 * 登录成功后本标签页切成对应会话，退出登录或返回企业门户时再切回平台会话。
 *
 * 视觉：浅暖色背景 + 顶部柔光 + 居中品牌区（复用网页登录页同一枚 GroupLogo 徽章）+
 * 悬浮白卡表单。橙色只出现在按钮、聚焦环与投影上，避免整块色块压屏。
 *
 * 输入框沿用 antd Input（保留密码可见切换与回车提交），只做壳内样式覆盖，
 * 不自造输入组件，避免丢失 autoComplete / 无障碍等既有能力。
 */

/** 登录身份：商户登录（默认）/ 集团员工 */
type Identity = 'merchant' | 'staff'

/** 后端业务码：连续失败达阈值后必须先完成滑块安全验证（与网页登录页同一口径） */
const CAPTCHA_REQUIRED_CODE = 1005

/** 统一取后端文案：HTTP 层错误读 response.data.message，业务码错误读 Error.message */
function readErrorMessage(err: unknown, fallback: string): string {
  const serverMessage = (err as { response?: { data?: { message?: string } } })?.response?.data?.message
  if (serverMessage) return serverMessage
  const message = err instanceof Error ? err.message : ''
  return message || fallback
}

export default function MerchantLogin({ onSuccess }: { onSuccess: () => void }) {
  const [identity, setIdentity] = useState<Identity>('merchant')
  const [account, setAccount] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [captchaOpen, setCaptchaOpen] = useState(false)

  const canSubmit = !!account.trim() && !!password.trim()

  /** 切换身份清空输入：两套账号体系不同，残留的账号会被送到另一个端点，白白触发失败计数 */
  const switchIdentity = (next: Identity) => {
    if (next === identity) return
    setIdentity(next)
    setAccount('')
    setPassword('')
  }

  const submit = async (captchaToken?: string) => {
    if (!canSubmit || loading) return
    setLoading(true)
    try {
      if (identity === 'merchant') {
        // 静默请求：错误提示由本屏统一给出，避免与全局拦截器重复弹
        await merchantLogin(account.trim(), password, { silent: true })
      } else {
        await merchantStaffLogin(account.trim(), password, captchaToken)
      }
      message.success('登入成功')
      // 重新登录成功：清掉「已主动退出」标记，恢复默认的门户会话继承口径
      clearAppLoggedOut()
      onSuccess()
    } catch (err) {
      // 平台登录连续失败达阈值：后端要求一次性安全验证令牌，弹滑块后带令牌重试
      if (identity === 'staff' && (err as { code?: number })?.code === CAPTCHA_REQUIRED_CODE) {
        setCaptchaOpen(true)
        return
      }
      message.error(readErrorMessage(err, '登入失敗，請檢查帳號或密碼'))
    } finally {
      setLoading(false)
    }
  }

  /** 滑块验证通过 → 取后端一次性 captchaToken 并重试登录 */
  const handleCaptchaSuccess = async () => {
    try {
      const { token } = await fetchCaptchaToken()
      setCaptchaOpen(false)
      await submit(token)
    } catch {
      setCaptchaOpen(false)
      message.error('驗證服務暫時不可用，請稍後重試')
    }
  }

  const isStaff = identity === 'staff'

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
          {/* 登录身份切换：商户登录 / 集团员工（两套账号体系，同一入口） */}
          <div className="ap-login-tabs" role="tablist" aria-label="登錄身份">
            <button
              type="button"
              role="tab"
              aria-selected={!isStaff}
              className={`ap-login-tab${!isStaff ? ' is-active' : ''}`}
              onClick={() => switchIdentity('merchant')}
            >
              商戶登錄
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={isStaff}
              className={`ap-login-tab${isStaff ? ' is-active' : ''}`}
              onClick={() => switchIdentity('staff')}
            >
              集團員工
            </button>
          </div>

          <div className="ap-login-title">{isStaff ? '集團員工登錄' : '商戶登錄'}</div>
          <div className="ap-login-sub">
            {isStaff
              ? '使用集團員工帳號登入，可查看與代客購買推廣廣告'
              : '使用商戶帳號登入，即可購買推廣廣告'}
          </div>

          <label className="ap-login-field" htmlFor="ap-login-account">
            <span className="ap-login-label">{isStaff ? '集團員工帳號' : '登入帳號'}</span>
            <Input
              id="ap-login-account"
              size="large"
              placeholder={isStaff ? '請輸入集團員工帳號' : '請輸入登入帳號'}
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

          <div className="ap-login-help">
            {isStaff ? '忘記密碼？請聯繫系統管理員' : '忘記密碼？請聯繫您的集團管理員'}
          </div>
        </div>

        <div className="ap-login-foot">登入即表示您同意遵守平台服務條款與隱私政策</div>
      </div>

      {/* 滑块安全验证：与网页登录页同一组件，仅集团员工连续失败达阈值时出现 */}
      <Modal
        open={captchaOpen}
        centered
        closable={false}
        maskClosable={false}
        footer={null}
        width={360}
        className="slider-captcha-modal"
        destroyOnClose
      >
        <SliderCaptcha onSuccess={() => { void handleCaptchaSuccess() }} onClose={() => setCaptchaOpen(false)} />
      </Modal>
    </div>
  )
}
