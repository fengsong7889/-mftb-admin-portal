/**
 * 商家端 APP 根组件
 *
 * 2026-12-16 起底部改为门店经营五 tab（外賣訂單 / 外賣管理 / 團購核銷 / 團購管理 / 我的），
 * 门店选择确认后落在「外賣訂單」。推广业务（推廣中心首页 + 广告购买闭环 + 广告订单）
 * 本轮先隐藏：组件与样式都保留在仓库里，等找到入口位置再接线。
 *
 * ⚠️ 例外登记（对 .qoder/rules/frontend-ui-design-spec.md §B.3「提交类必须 Modal.confirm」）：
 *   原因：antd Modal.confirm / Drawer 走 body 传送门，会盖住整个浏览器视口（2026-12-15 用户实测反馈），
 *         而退出登录的二次确认必须收在手机屏内；因此在壳内用普通节点自绘居中确认弹窗。
 *         确认内容与执行顺序不变。
 *   风险：仅 /app-preview 原型页的确认交互形态与桌面端不同，后台业务页不受影响。
 *   补偿：范围限定 .ap-dialog-mask / .ap-dialog-panel；正式立项时随设计稿统一为移动端确认组件。
 *   负责人：产品/前端（本原型发起人）。到期：随 APP 正式立项、原型下线即移除。
 */
import { useEffect, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useBillingCurrency } from '@/contexts/useBillingCurrency'
import { MerchantProvider } from './merchantContext'
import MerchantLogin from './MerchantLogin'
import MerchantStorePicker, { clearCurrentStore, readCurrentStore } from './MerchantStorePicker'
import MerchantGroupPicker from './MerchantGroupPicker'
import MerchantApply from './MerchantApply'
import DeliveryOrders from './DeliveryOrders'
import DeliveryManage from './DeliveryManage'
import GroupbuyVerify from './GroupbuyVerify'
import MerchantProfile from './MerchantProfile'
import StoreBasicInfo from './StoreBasicInfo'
import MerchantHome from './MerchantHome'
import MerchantIntro from './MerchantIntro'
import MerchantBuy from './MerchantBuy'
import MerchantBalanceDetail from './MerchantBalanceDetail'
import MerchantGiftDetail from './MerchantGiftDetail'
import { MerchantPromotionPaths } from './MerchantPromoData'
import MerchantWeightScore from './MerchantWeightScore'
import MerchantAccountInfo from './MerchantAccountInfo'
import MerchantChangePassword from './MerchantChangePassword'
import MerchantMarketingTools from './MerchantMarketingTools'
import MerchantPlatformActivities, { MerchantPlatformActivityDetail } from './MerchantPlatformActivities'
import MerchantBottomSheet from './MerchantBottomSheet'
import { OrdersScreen, OrderDetailScreen } from './MerchantOrders'
import { StoreStep, AlgoStep, CellsStep, CartStep, SuccessStep } from './MerchantPurchase'
import { useMerchant } from './merchantContext'
import { AlgorithmType } from '@mftb/contracts/recommendConstants'
import type { MerchantChannel } from './adCatalog'
import { useMerchantPurchaseText } from './useMerchantPurchaseText'
import type { MerchantGroupItem } from '@/api/merchantGroup'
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
import { changePassword } from '@/api/auth'
import { clearAppSessionAfterPasswordChange, merchantChangePassword } from '@/api/merchantAuth'
import { APP_SESSION_UNAUTHORIZED_EVENT } from '@/api/request'
import { useMobileNav, MERCHANT_ROOT, merchantPurchaseResultType, type MerchantScreen } from './nav'
import {
  FileTextOutlined,
  AppstoreOutlined,
  ScanOutlined,
  ShopOutlined,
  UserOutlined,
  LeftOutlined,
} from '@ant-design/icons'

/** 底部五 tab（根屏）；图标用线条风格与参考图一致 */
const TABS: { key: MerchantScreen['key']; label: string; icon: ReactNode }[] = [
  { key: 'deliveryOrders', label: '外賣訂單', icon: <FileTextOutlined /> },
  { key: 'deliveryManage', label: '外賣管理', icon: <AppstoreOutlined /> },
  { key: 'groupbuyVerify', label: '團購核銷', icon: <ScanOutlined /> },
  { key: 'groupbuyManage', label: '堂食取號', icon: <ShopOutlined /> },
  { key: 'profile', label: '我的', icon: <UserOutlined /> },
]

/** 推广业务子屏的导航栏标题；五个 tab 根屏自带头部，不需要标题 */
const NAV_TITLE: Partial<Record<MerchantScreen['key'], string>> = {
  home: '到家商户通',
  store: '選擇門店',
  algo: '購買廣告',
  cells: '選購時段',
  cart: '確認訂單',
  orders: '推廣記錄',
  orderDetail: '訂單詳情',
  balanceDetail: '虛擬推廣金賬戶',
  giftDetail: '可用贈送',
  intro: '活動介紹',
  buy: '購買廣告',
  promoData: '訂單詳情',
  promotionPaths: '曝光路徑',
  storeInfo: '基礎信息',
  weightScore: '權重分詳情',
  accountInfo: '賬戶信息',
  changePassword: '修改密碼',
  marketingTools: '到家營銷工具',
  platformActivities: '到家平台活動',
  platformActivityDetail: '活動詳情',
}

/** 空屏占位：本轮尚未做界面的 tab（堂食取號） */
function Placeholder({ title }: { title: string }) {
  return (
    <div className="ap-placeholder">
      <div className="ap-placeholder-title">{title}</div>
      <div className="ap-placeholder-desc">功能建設中</div>
    </div>
  )
}

/* ───────────────── 根：屏幕 + 底部 Tab ───────────────── */
function MerchantShell({ onLoggedOut, onSwitchStore }: {
  onLoggedOut: () => void
  onSwitchStore: () => void
}) {
  const { t } = useTranslation()
  const purchaseText = useMerchantPurchaseText()
  const nav = useMobileNav<MerchantScreen>(MERCHANT_ROOT.deliveryOrders)
  const { current, canGoBack } = nav
  const { channel, setChannel, cart } = useMerchant()
  const billing = useBillingCurrency()
  const registerGuard = billing.registerGuard
  useEffect(() => {
    if (billing.status !== 'ready' && billing.status !== 'legacy') return
    return registerGuard({ isBusy: () => current.key !== 'home' || cart.length > 0,
      isDirty: () => false, cleanup: async () => {}, discard: () => {} })
  }, [registerGuard, current.key, cart.length, billing.status])
  const [logoutOpen, setLogoutOpen] = useState(false)
  const [loggingOut, setLoggingOut] = useState(false)
  const [passwordChanged, setPasswordChanged] = useState(false)
  const [activityConsultOpen, setActivityConsultOpen] = useState(false)
  /**
   * 最近一次停留的 tab。推广子屏下单成功后会 reset 到栈底（栈深 1），此时没有可退的上一屏，
   * 返回按钮改回这个 tab，否则用户会被困在推广首页里出不来。
   */
  const [lastTab, setLastTab] = useState<MerchantScreen['key']>('deliveryOrders')

  /** 当前是否停在五个 tab 根屏上（决定是否显示导航栏与底部 tab） */
  const isTabRoot = TABS.some(t => t.key === current.key)

  /** 当前会话通道：决定退出走哪条清理路径（不展示身份信息，2026-12-15 用户定版） */
  const isStaff = getSessionType() === 'merchant-staff'

  /** 进入推广中心：入口已经决定了卖哪一边（外賣/團購），屏内不再提供频道切换 */
  const openAds = (channel: MerchantChannel) => {
    setChannel(channel)
    nav.push({ key: 'home' })
  }

  const handleBack = () => {
    if (passwordChanged || loggingOut) return
    if (canGoBack) { nav.back(); return }
    if (current.key === 'success') { nav.reset({ key: 'home' }); return }
    nav.reset(MERCHANT_ROOT[lastTab as keyof typeof MERCHANT_ROOT])
  }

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
    // 兼容购买组件尚未全部接入 v2：不显示旧 MOP 定价/余额充当新市场数据，历史详情仍按原单读取。
    if (billing.status !== 'legacy' && ['home','store','algo','cells','cart','buy','balanceDetail','giftDetail'].includes(current.key)
      && (billing.status !== 'ready' || billing.currencyCode !== 'MOP')) {
      return <div className="ap-placeholder"><p>{t(billing.status === 'error' ? 'billing.loadFailed' : 'billing.safetyHint')}</p>
        <button type="button" className="ap-btn is-plain" onClick={() => nav.push({ key: 'orders' })}>{t('adSales.viewOrders')}</button>
      </div>
    }
    switch (current.key) {
      case 'deliveryOrders': return <DeliveryOrders />
      case 'deliveryManage': return <DeliveryManage onOpenAds={() => openAds(1)}
        onOpenMarketing={() => nav.push({ key: 'marketingTools' })}
        onOpenActivities={() => nav.push({ key: 'platformActivities' })}
      />
      case 'marketingTools': return <MerchantMarketingTools />
      case 'platformActivities': return <MerchantPlatformActivities nav={nav} />
      case 'platformActivityDetail': return <MerchantPlatformActivityDetail
        key={current.activityId} activityId={current.activityId} enroll={current.enroll}
      />
      case 'groupbuyVerify': return <GroupbuyVerify onOpenAds={() => openAds(2)} />
      case 'groupbuyManage': return <Placeholder title="堂食取號" />
      case 'profile': return (
        <MerchantProfile
          onSwitchStore={onSwitchStore}
          onLogout={() => setLogoutOpen(true)}
          onOpenStoreInfo={() => nav.push({ key: 'storeInfo' })}
          onOpenAccountInfo={() => nav.push({ key: 'accountInfo' })}
        />
      )
      case 'storeInfo': return <StoreBasicInfo />
      case 'accountInfo': return <MerchantAccountInfo
        onChangePassword={() => nav.push({ key: 'changePassword' })}
        onLogout={() => setLogoutOpen(true)}
      />
      case 'changePassword': return <MerchantChangePassword submit={isStaff ? changePassword : merchantChangePassword}
        onChanged={() => { clearAppSessionAfterPasswordChange(); setPasswordChanged(true) }}
      />
      /* ── 推广业务：由两个「商戶通」入口进入，外賣/團購由入口决定 ── */
      case 'home': return <MerchantHome nav={nav} />
      case 'store': return <StoreStep nav={nav} channel={current.channel} />
      case 'algo': return <AlgoStep nav={nav} />
      case 'cells': return <CellsStep nav={nav} />
      case 'cart': return <CartStep nav={nav} businessChannel={current.businessChannel} />
      case 'success': return <SuccessStep nav={nav} orderNo={current.orderNo} amount={current.amount} result={current.result} />
      case 'orders': return <OrdersScreen key={`orders-${current.algoType ?? 'all'}`} nav={nav} initialAlgoType={current.algoType} />
      case 'orderDetail': return <OrderDetailScreen key={`order-${current.orderNo}`} nav={nav} orderNo={current.orderNo}
        initialSection={current.section} initialPromotionView={current.promotionView} initialPromotionDate={current.promotionDate} initialPromotionPeriod={current.promotionPeriod} />
      case 'balanceDetail': return <MerchantBalanceDetail groupCode={current.groupCode} />
      case 'giftDetail': return <MerchantGiftDetail key={`gift-${current.storeId}-${current.businessType ?? 'all'}`} storeId={current.storeId} businessType={current.businessType} />
      case 'intro': return (
        <MerchantIntro
          nav={nav}
          algoType={current.algoType}
          algoId={current.algoId}
          algoName={current.algoName}
          channel={current.channel}
          algorithms={current.algorithms}
          pricingId={current.pricingId}
        />
      )
      case 'buy': return (
        <MerchantBuy
          nav={nav}
          algoType={current.algoType}
          algoId={current.algoId}
          algoName={current.algoName}
          channel={current.channel}
          algorithms={current.algorithms}
          pricingId={current.pricingId}
        />
      )
      case 'promoData': return <OrderDetailScreen key={`order-${current.orderNo}`} nav={nav} orderNo={current.orderNo} initialSection="promotion" />
      case 'promotionPaths': return <MerchantPromotionPaths orderNo={current.orderNo} recordKeys={current.recordKeys} date={current.date} dateFrom={current.dateFrom} dateTo={current.dateTo} />
      case 'weightScore': return <MerchantWeightScore />
      default: return <DeliveryOrders />
    }
  }

  return (
    <div className="ap-screen ap-screen--dialog-host">
      {/* 推广子屏才需要导航栏；tab 根屏各自有头部（状态区/门店卡） */}
      {!isTabRoot && (
        <div className={`ap-navbar${current.key === 'home' ? ' ap-navbar--borderless' : ''}`}>
          <button
            type="button"
            className="ap-navbar-back ap-back-icon"
            aria-label="返回"
            onClick={handleBack}
          >
            <LeftOutlined />
          </button>
          <span className="ap-navbar-title">
            {current.key === 'home' ? t(channel === 2 ? 'merchantApp.groupBuyPortal' : 'merchantApp.deliveryPortal')
              : current.key === 'success' ? purchaseText.success
              : current.key === 'balanceDetail' ? t('merchantApp.virtualAccount')
              : current.key === 'giftDetail' ? t('merchantApp.metricGiftDays')
              : current.key === 'weightScore' ? t('merchantApp.weightDetails')
              : current.key === 'orders' ? t('merchantApp.promotionRecords')
              : current.key === 'orderDetail' || current.key === 'promoData' ? t('orderDetail.detailTitle')
              : current.key === 'promotionPaths' ? t('appAdReport.pathDetail')
              : current.key === 'accountInfo' ? t('merchantApp.accountInfo')
              : current.key === 'changePassword' ? t('header.changePassword')
              : current.key === 'marketingTools' ? t('merchantApp.marketingTools')
              : current.key === 'platformActivities' ? t('merchantApp.platformActivities')
              : current.key === 'platformActivityDetail' ? t('merchantApp.activityDetail') : NAV_TITLE[current.key] ?? ''}
          </span>
          {current.key === 'platformActivities' || current.key === 'platformActivityDetail' ? (
            <button type="button" className="ap-navbar-action" onClick={() => setActivityConsultOpen(true)}>{t('merchantApp.consult')}</button>
          ) : current.key === 'buy' && (current.algoType === AlgorithmType.HOT_REVIVE_AD || current.algoType === AlgorithmType.TRAFFIC_AD || current.algoType === AlgorithmType.TIME_SLOT_AD || current.algoType === AlgorithmType.NEW_STORE_AD || current.algoType === AlgorithmType.GOLDEN_SIGNBOARD || current.algoType === AlgorithmType.POPULAR_MERCHANT_KA) ? (
            <button
              type="button"
              className="ap-navbar-action"
              onClick={() => nav.push({ key: 'orders', algoType: current.algoType })}
            >
              {t('adSales.viewOrders')}
            </button>
          ) : (current.key === 'algo' || current.key === 'cells' || current.key === 'cart') ? (
            <button
              type="button"
              className="ap-navbar-action"
              onClick={() => nav.push({ key: 'orders', algoType: AlgorithmType.INVINCIBLE_STAR })}
            >
              {t('adSales.viewOrders')}
            </button>
          ) : current.key === 'success' ? (
            <button
              type="button"
              className="ap-navbar-action"
              onClick={() => nav.push({ key: 'orders', algoType: merchantPurchaseResultType(current.result) })}
            >
              {t('adSales.viewOrders')}
            </button>
          ) : <span style={{ width: 8 }} />}
        </div>
      )}

      {renderScreen()}

      {isTabRoot && (
        <div className="ap-tabbar">
          {TABS.map(tab => (
            <button
              key={tab.key}
              type="button"
              className={`ap-tab${current.key === tab.key ? ' is-active' : ''}`}
              onClick={() => { setLastTab(tab.key); nav.reset(MERCHANT_ROOT[tab.key as keyof typeof MERCHANT_ROOT]) }}
            >
              <span className="ap-tab-icon">{tab.icon}</span>
              <span>{tab.label}</span>
            </button>
          ))}
        </div>
      )}

      <MerchantBottomSheet open={activityConsultOpen} title={t('merchantApp.activityConsult')} onClose={() => setActivityConsultOpen(false)}
        footer={<button type="button" className="ap-account-primary" onClick={() => setActivityConsultOpen(false)}>{t('merchantApp.acknowledge')}</button>}>
        <div className="ap-platform-rejection">
          <b>{t('merchantApp.enrollmentQuestions')}</b>
          <p>{t('merchantApp.consultNote')}</p>
        </div>
      </MerchantBottomSheet>
      {/* 改密成功后需重新登录，结果弹层覆盖整个手机屏，不能返回继续使用旧会话。 */}
      {passwordChanged && (
        <div className="ap-dialog-mask">
          <div className="ap-dialog-panel ap-account-result" role="dialog" aria-modal="true" aria-label={t('merchantApp.passwordChanged')}>
            <div className="ap-dialog-title">{t('merchantApp.passwordChanged')}</div>
            <div className="ap-dialog-text">{t('header.pwdChangedRelogin')}</div>
            <button type="button" className="ap-account-primary" autoFocus onClick={onLoggedOut}>{t('merchantApp.acknowledge')}</button>
          </div>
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
            aria-label={t('merchantApp.logout')}
            onClick={e => e.stopPropagation()}
          >
            <div className="ap-dialog-title">{t('merchantApp.logoutConfirm')}</div>
            <div className="ap-dialog-text">{t('merchantApp.logoutNote')}</div>
            <div className="ap-dialog-actions">
              <button type="button" className="ap-btn is-plain" disabled={loggingOut} onClick={() => setLogoutOpen(false)}>
                取消
              </button>
              <button type="button" className="ap-btn" disabled={loggingOut} onClick={() => { void confirmLogout() }}>
                {loggingOut ? t('merchantApp.loggingOut') : t('merchantApp.confirmLogout')}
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
    const handleUnauthorized = () => { clearCurrentStore(); setAuthed(false) }
    window.addEventListener(APP_SESSION_UNAUTHORIZED_EVENT, handleUnauthorized)
    return () => window.removeEventListener(APP_SESSION_UNAUTHORIZED_EVENT, handleUnauthorized)
  }, [])

  // 离开 APP 页时清掉「已主动退出」标记：下次再进来仍按默认口径继承门户会话
  useEffect(() => () => { clearAppLoggedOut() }, [])

  /**
   * 集团员工必须先选集团（账号按「集团 + 门店」授权），商家账号本身挂在集团下、直接选门店。
   * 判定只看会话通道，不看界面选择：继承门户会话进来的也是集团员工。
   */
  const isStaff = getSessionType() === 'merchant-staff'

  /** 集团员工已选的集团；商家账号始终为空 */
  const [group, setGroup] = useState<MerchantGroupItem | null>(null)

  // 登录后的选择链：仅本次会话有效，每次登录成功都要重选（刷新页面保留本次已选）
  const [stage, setStage] = useState<'login' | 'apply' | 'group' | 'store' | 'app'>(() => {
    if (!authed) return 'login'
    if (readCurrentStore()) return 'app'
    return isStaff ? 'group' : 'store'
  })
  useEffect(() => {
    if (!authed) { setStage('login'); return }
    if (readCurrentStore()) { setStage('app'); return }
    setStage(isStaff ? 'group' : 'store')
  }, [authed, isStaff])

  if (stage === 'apply') {
    return <MerchantApply onBack={() => setStage('login')} />
  }

  if (stage === 'login') {
    return (
      <MerchantLogin
        onApply={() => setStage('apply')}
        onSuccess={() => { clearCurrentStore(); setGroup(null); setAuthed(true) }}
      />
    )
  }

  if (stage === 'group') {
    return (
      <MerchantGroupPicker
        onBack={() => setAuthed(false)}
        onSelect={picked => { setGroup(picked); setStage('store') }}
      />
    )
  }

  if (stage === 'store') {
    return (
      <MerchantStorePicker
        groupId={group?.id}
        groupName={group?.groupName}
        onBack={() => { if (isStaff) setStage('group'); else setAuthed(false) }}
        onConfirm={() => setStage('app')}
      />
    )
  }

  return (
    <MerchantProvider>
      <MerchantShell
        onLoggedOut={() => setAuthed(false)}
        onSwitchStore={() => { clearCurrentStore(); setStage(isStaff ? 'group' : 'store') }}
      />
    </MerchantProvider>
  )
}
