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
 */
import { useState } from 'react'
import { MerchantProvider } from './merchantContext'
import MerchantLogin from './MerchantLogin'
import { isMerchantSession, merchantLogout } from '@/api/merchantAuth'
import { useMobileNav, MERCHANT_ROOT, type MerchantScreen } from './nav'
import MerchantHome from './MerchantHome'
import MerchantBalanceDetail from './MerchantBalanceDetail'
import MerchantBuy from './MerchantBuy'
import MerchantPromoData from './MerchantPromoData'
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
  buy: '選購廣告',
  promoData: '推廣數據',
}

/* ───────────────── 根：导航栏 + 屏幕 + Tab ───────────────── */
function MerchantShell({ onLogout }: { onLogout: () => void }) {
  const nav = useMobileNav<MerchantScreen>(MERCHANT_ROOT.home)
  const { current, canGoBack } = nav
  const isRoot = current.key === 'home' || current.key === 'orders'

  const renderScreen = () => {
    switch (current.key) {
      case 'home': return <MerchantHome nav={nav} />
      case 'store': return <StoreStep nav={nav} />
      case 'algo': return <AlgoStep nav={nav} />
      case 'cells': return <CellsStep nav={nav} />
      case 'cart': return <CartStep nav={nav} />
      case 'success': return <SuccessStep nav={nav} orderNo={current.orderNo} amount={current.amount} />
      case 'orders': return <OrdersScreen nav={nav} algoType={current.algoType} />
      case 'orderDetail': return <OrderDetailScreen orderNo={current.orderNo} nav={nav} />
      case 'balanceDetail': return <MerchantBalanceDetail groupCode={current.groupCode} />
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
    <div className="ap-screen">
      <div className="ap-navbar">
        {canGoBack && !isRoot ? (
          <button type="button" className="ap-navbar-back" onClick={nav.back}>‹ 返回</button>
        ) : <span style={{ width: 8 }} />}
        <span className="ap-navbar-title">{NAV_TITLE[current.key]}</span>
        {isRoot && (
          <button
            type="button"
            className="ap-navbar-back"
            style={{ marginLeft: 'auto' }}
            onClick={onLogout}
          >
            退出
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
    </div>
  )
}

export default function MerchantApp() {
  // 商家端必须先登录：未登录（或本标签页不是商家会话）先展示登录屏
  const [authed, setAuthed] = useState(() => isMerchantSession())

  if (!authed) {
    return <MerchantLogin onSuccess={() => setAuthed(true)} />
  }

  return (
    <MerchantProvider>
      <MerchantShell
        onLogout={() => {
          merchantLogout()
          setAuthed(false)
        }}
      />
    </MerchantProvider>
  )
}
