/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
import { useState } from 'react'
import { Checkbox, Input, Modal } from 'antd'
import { LockOutlined, UserOutlined } from '@ant-design/icons'
import GroupLogo from '@/components/GroupLogo'
import SliderCaptcha from '@/components/SliderCaptcha'
import { fetchCaptchaToken } from '@/api/auth'
import { merchantLogin, merchantStaffLogin, clearAppLoggedOut } from '@/api/merchantAuth'

/**
 * 商家端 APP 登录屏（手机外壳内）。
 *
 * 2026-12-16 用户定版：
 * - 右上角加「我要开店」入口，进入商家入驻申请；
 * - 登录失败统一弹「帳號密碼錯誤」提示（冻结逻辑本轮不做）；
 * - LOGO / 名称 / 配色保持现状，不照搬参考图。
 *
 * 身份切换（2026-12-16 用户加回）：
 * - 「商戶 / 集團員工」两套账号体系重新可切换，但不做成两个大按钮——
 *   卡片顶部只放一枚小号胶囊开关，避免与下方「登入」主按钮抢视觉；
 * - 选中哪个就只打哪个端点，不再「先商户后员工」连试两次
 *   （连试会让失败次数被重复计数，也曾因此把门户会话误判为过期）。
 */

/** 后端业务码：连续失败达阈值后必须先完成滑块安全验证 */
const CAPTCHA_REQUIRED_CODE = 1005

/** 登录身份：商戶走商户账号体系，集團員工走平台员工体系 */
type Identity = 'merchant' | 'staff'

export default function MerchantLogin({ onSuccess, onApply }: { onSuccess: () => void; onApply: () => void }) {
  const [account, setAccount] = useState('')
  const [password, setPassword] = useState('')
  const [agreed, setAgreed] = useState(false)
  const [loading, setLoading] = useState(false)
  const [errorOpen, setErrorOpen] = useState(false)
  const [captchaOpen, setCaptchaOpen] = useState(false)
  const [identity, setIdentity] = useState<Identity>('merchant')

  const canSubmit = !!account.trim() && !!password.trim() && agreed

  const submit = async (captchaToken?: string) => {
    if (!canSubmit || loading) return
    setLoading(true)
    try {
      // 选中哪个身份就只打哪个端点：两套账号体系连试会让失败次数被重复计数，
      // 也让「输错一次口令」变成两个 401。第二阶段换统一端点后这里只改调用处。
      if (identity === 'merchant') {
        await merchantLogin(account.trim(), password, { silent: true })
      } else {
        await merchantStaffLogin(account.trim(), password, captchaToken)
      }
      clearAppLoggedOut()
      onSuccess()
    } catch (err) {
      if ((err as { code?: number })?.code === CAPTCHA_REQUIRED_CODE) {
        setCaptchaOpen(true)
        return
      }
      setErrorOpen(true)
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
      setErrorOpen(true)
    }
  }

  return (
    <div className="ap-screen ap-login">
      <div className="ap-login-glow" aria-hidden="true" />

      {/* 我要开店：进入商家入驻申请 */}
      <button type="button" className="ap-login-apply" onClick={onApply}>我要开店</button>

      {/* 品牌区：与网页登录页同一枚徽章（LOGO / 名称保持现状） */}
      <div className="ap-login-head">
        <GroupLogo size={56} style={{ margin: '0 auto' }} />
        <div className="ap-login-brand">MFTB 商家中心</div>
        <div className="ap-login-tagline">推廣中心 · 讓好店被看見</div>
      </div>

      <div className="ap-login-body">
        <div className="ap-login-card">
          {/* 身份切换：小号胶囊开关，不做成两个大按钮 */}
          <div className="ap-login-identity" role="tablist" aria-label="登入身份">
            <button
              type="button"
              role="tab"
              aria-selected={identity === 'merchant'}
              className={`ap-login-identity-item${identity === 'merchant' ? ' is-active' : ''}`}
              onClick={() => setIdentity('merchant')}
            >
              商戶
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={identity === 'staff'}
              className={`ap-login-identity-item${identity === 'staff' ? ' is-active' : ''}`}
              onClick={() => setIdentity('staff')}
            >
              集團員工
            </button>
          </div>

          <label className="ap-login-field" htmlFor="ap-login-account">
            <span className="ap-login-label">帳戶</span>
            <Input
              id="ap-login-account"
              size="large"
              placeholder="請輸入帳戶"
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

          <label className="ap-login-agree">
            <Checkbox checked={agreed} onChange={e => setAgreed(e.target.checked)} />
            <span>
              我已閱讀並同意 <span className="ap-login-agree-link">《用戶協議》</span> 和 <span className="ap-login-agree-link">《隱私政策》</span>
            </span>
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
      </div>

      {/* 登录失败提示：本轮只做错误提醒，冻结逻辑后续再定 */}
      <Modal
        open={errorOpen}
        centered
        closable={false}
        maskClosable={false}
        footer={null}
        width={300}
        className="ap-login-alert"
        destroyOnClose
      >
        <div className="ap-login-alert-title">帳號密碼錯誤</div>
        <div className="ap-login-alert-desc">請在企業微信聯繫商服或相對BD</div>
        <button type="button" className="ap-login-alert-btn" onClick={() => setErrorOpen(false)}>我知道了</button>
      </Modal>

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
