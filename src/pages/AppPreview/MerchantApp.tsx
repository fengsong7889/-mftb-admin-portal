/**
 * 商家端 APP 根组件
 *
 * 承载底部 Tab（首頁 / 我的訂單）与购买闭环的屏幕栈，并在最外层套 MerchantProvider
 * 共享下单状态。各屏幕按职责拆分：
 * - 首页（推廣中心）→ MerchantHome
 * - 无敌星星购买闭环（store/algo/cells/cart/success）→ MerchantPurchase
 * - 其它类型选购 → MerchantBuy
 * - 订单列表 / 订单详情 → MerchantOrders
 * - 推广金明细 / 推广数据 → MerchantBalanceDetail / MerchantPromoData
 * 本文件只保留外壳（导航栏、屏幕分发、底部 Tab），不承载业务实现。
 *
 * ⚠️ 例外登记（对 .qoder/rules/frontend-ui-design-spec.md §B.3「提交类必须 Modal.confirm」）：
 *   原因：antd Modal.confirm / Drawer 走 body 传送门，会盖住整个浏览器视口（2026-12-15 用户实测反馈），
 *         而退出登录的二次确认必须收在手机屏内；因此在壳内用普通节点自绘居中确认弹窗。
 *         确认内容与执行顺序不变。
 *   风险：仅 /app-preview 原型页的确认交互形态与桌面端不同，后台业务页不受影响。
 *   补偿：范围限定 .ap-dialog-mask / .ap-dialog-panel；正式立项时随设计稿统一为移动端确认组件。
 *   负责人：产品/前端（本原型发起人）。到期：随 APP 正式立项、原型下线即移除。
 */
import { useEffect, useState } from 'react'
import { MerchantProvider } from './merchantContext'
import MerchantLogin from './MerchantLogin'
import {
  clearAppLoggedOut,
  getSessionType,
  inheritPlatformSession,
  isAppLoggedOut,
  isAppSession,
  markAppLoggedOut,
  merchantLogout,
  merchantStaffLogout,
} from '@/api/merchantAuth'
import { APP_SESSION_UNAUTHORIZED_EVENT } from '@/api/request'
import { useMobileNav, MERCHANT_ROOT, type MerchantScreen } from './nav'
import MerchantHome from './MerchantHome'
import MerchantBalanceDetail from './MerchantBalanceDetail'
import MerchantBuy from './MerchantBuy'
import MerchantPromoData from './MerchantPromoData'
import MerchantIntro from './MerchantIntro'
import { OrdersScreen, OrderDetailScreen } from './MerchantOrders'
import { StoreStep, AlgoStep, CellsStep, CartStep, SuccessStep } from './MerchantPurchase'

/** 各屏幕的导航栏标题 */
const NAV_TITLE: Record<MerchantScreen['key'], string> = {
  home: '推廣中心',
  store: '選擇門店',
  algo: '選擇方案',
  cells: '選購時段',
  cart: '確認訂單',
  success: '下單成功',
  orders: '我的訂單',
  orderDetail: '訂單詳情',
  balanceDetail: '推廣金明細',
  intro: '活動介紹',
  buy: '選購廣告',
  promoData: '推廣數據',
}

/* ───────────────── 根：导航栏 + 屏幕 + Tab ───────────────── */
function MerchantShell({ onLoggedOut }: { onLoggedOut: () => void }) {
  const nav = useMobileNav<MerchantScreen>(MERCHANT_ROOT.home)
  const { current, canGoBack } = nav
  const isRoot = current.key === 'home' || current.key === 'orders'
  const [logoutOpen, setLogoutOpen] = useState(false)
  const [loggingOut, setLoggingOut] = useState(false)

  /** 当前会话通道：决定退出走哪条清理路径（不展示身份信息，2026-12-15 用户定版） */
  const isStaff = getSessionType() === 'merchant-staff'

  const confirmLogout = async () => {
    if (loggingOut) return
    setLoggingOut(true)
    try {
      // APP 退出只影响 APP 自身：集团员工会话只清 APP 令牌槽（继承门户的会话不调服务端撤销，
      // 否则会把门户一起登出），商家令牌无服务端会话可撤销；两者都不动门户的 mftb_token
      if (isStaff) await merchantStaffLogout()
      else merchantLogout()
      // 打标记：本次进入 APP 不再自动继承门户会话，否则会立刻被弹回首页、用户回不到登录页
      markAppLoggedOut()
    } finally {
      setLoggingOut(false)
      setLogoutOpen(false)
      onLoggedOut()
    }
  }

  const renderScreen = () => {
    switch (current.key) {
      case 'home': return <MerchantHome nav={nav} />
      case 'store': return <StoreStep nav={nav} channel={current.channel} />
      case 'algo': return <AlgoStep nav={nav} />
      case 'cells': return <CellsStep nav={nav} />
      case 'cart': return <CartStep nav={nav} />
      case 'success': return <SuccessStep nav={nav} orderNo={current.orderNo} amount={current.amount} />
      case 'orders': return <OrdersScreen nav={nav} algoType={current.algoType} />
      case 'orderDetail': return <OrderDetailScreen orderNo={current.orderNo} nav={nav} />
      case 'balanceDetail': return <MerchantBalanceDetail groupCode={current.groupCode} />
      case 'intro': return (
        <MerchantIntro
          nav={nav}
          algoType={current.algoType}
          algoId={current.algoId}
          algoName={current.algoName}
          channel={current.channel}
        />
      )
      case 'buy': return (
        <MerchantBuy
          algoType={current.algoType}
          algoId={current.algoId}
          algoName={current.algoName}
          channel={current.channel}
        />
      )
      case 'promoData': return (
        <MerchantPromoData orderNo={current.orderNo} algoType={current.algoType} />
      )
      default: return null
    }
  }

  return (
    <div className="ap-screen ap-screen--dialog-host">
      <div className="ap-navbar">
        {canGoBack && !isRoot ? (
          <button type="button" className="ap-navbar-back" onClick={nav.back}>‹ 返回</button>
        ) : <span style={{ width: 8 }} />}
        <span className="ap-navbar-title">{NAV_TITLE[current.key]}</span>
        {isRoot && (
          <button
            type="button"
            className="ap-navbar-action"
            onClick={() => setLogoutOpen(true)}
          >
            退出登錄
          </button>
        )}
      </div>
      {renderScreen()}
      {isRoot && (
        <div className="ap-tabbar">
          <button
            type="button"
            className={`ap-tab${current.key === 'home' ? ' is-active' : ''}`}
            onClick={() => nav.reset(MERCHANT_ROOT.home)}
          >
            <span className="ap-tab-icon">🏠</span>
            <span>首頁</span>
          </button>
          <button
            type="button"
            className={`ap-tab${current.key === 'orders' ? ' is-active' : ''}`}
            onClick={() => nav.reset(MERCHANT_ROOT.orders)}
          >
            <span className="ap-tab-icon">📋</span>
            <span>我的訂單</span>
          </button>
        </div>
      )}

      {/* 退出登录二次确认：壳内居中弹窗（例外登记见文件头），退出中禁止遮罩关闭避免重复提交 */}
      {logoutOpen && (
        <div
          className="ap-dialog-mask"
          onClick={() => { if (!loggingOut) setLogoutOpen(false) }}
        >
          <div
            className="ap-dialog-panel"
            role="dialog"
            aria-modal="true"
            aria-label="退出登錄"
            onClick={e => e.stopPropagation()}
          >
            <div className="ap-dialog-title">退出登錄？</div>
            <div className="ap-dialog-text">退出後需重新登入才能進入商家端，集團門戶的登入狀態不受影響。</div>
            <div className="ap-dialog-actions">
              <button type="button" className="ap-btn is-plain" disabled={loggingOut} onClick={() => setLogoutOpen(false)}>
                取消
              </button>
              <button type="button" className="ap-btn" disabled={loggingOut} onClick={() => { void confirmLogout() }}>
                {loggingOut ? '退出中…' : '確認退出'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export default function MerchantApp() {
  // 进入 APP 的会话判定（2026-12-15 用户定版）：
  // 1) 本标签页已有 APP 会话 → 直接进；
  // 2) 门户已登录 → 默认继承门户会话（不再输入口令）；
  // 3) 本次进入已主动退出过 → 停在登录页，可重新选择身份。
  // inheritPlatformSession 幂等（StrictMode 下初始化器跑两次也只是重复写同一份值）。
  const [authed, setAuthed] = useState(() => {
    if (isAppSession()) return true
    if (isAppLoggedOut()) return false
    return !!inheritPlatformSession()
  })

  // 会话失效（令牌过期 / 账号被冻结）：拦截器只清 APP 自己的令牌槽并发事件，这里回登录屏
  useEffect(() => {
    const handleUnauthorized = () => setAuthed(false)
    window.addEventListener(APP_SESSION_UNAUTHORIZED_EVENT, handleUnauthorized)
    return () => window.removeEventListener(APP_SESSION_UNAUTHORIZED_EVENT, handleUnauthorized)
  }, [])

  // 离开 APP 页时清掉「已主动退出」标记：下次再进来仍按默认口径继承门户会话
  useEffect(() => () => { clearAppLoggedOut() }, [])

  if (!authed) {
    return <MerchantLogin onSuccess={() => setAuthed(true)} />
  }

  return (
    <MerchantProvider>
      <MerchantShell onLoggedOut={() => setAuthed(false)} />
    </MerchantProvider>
  )
}
