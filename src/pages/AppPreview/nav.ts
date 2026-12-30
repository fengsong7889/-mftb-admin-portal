/**
 * 移动 APP 原型 · 轻量导航栈
 *
 * 原型刻意不复用后台 react-router（后台路由守卫按业务菜单 key 鉴权，原型页不属于任何业务系统），
 * 而是在手机外壳内部维护一个自管的屏幕栈，贴近真实 APP 的「压栈/出栈」转场语义，
 * 返回按钮统一由栈出栈，转场动画交给 CSS。
 *
 * 屏幕栈同时桥接浏览器 history：push 时压入一条「同 URL」的 history 条目，popstate 时按
 * history.state.navDepth 退栈。真机上 Android 返回键 / iOS 浏览器后退因此与机身内「‹ 返回」
 * 等价；不桥接时系统返回会直接跳出 APP 页，这是与原生体感差距最大的一处。
 * 用同 URL 压栈是因为宿主是 HashRouter：pushState 不改 hash、不触发 hashchange，
 * 后退时 react-router 读到的仍是同一路由，不会误判成业务菜单跳转。
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import type { AdAlgorithm, AdOrder } from '@/api/adPromotion'
import { AlgorithmType } from '@mftb/contracts/recommendConstants'
import type { GiftBusinessValue } from '../_shared/ad-promotion/adPromotionConstants'

export type MerchantOrderSection = 'order' | 'promotion'
export type MerchantPromotionView = 'chart' | 'list'
export type MerchantPromotionRange = 7 | 30 | 'all' | 'custom'

export interface MerchantPromotionPeriod {
  range: MerchantPromotionRange
  from?: string
  to?: string
}

/** 返回同类型选购时只恢复方案，不恢复已成交的日期、格子和抵扣输入。 */
export type MerchantPurchaseReturn =
  | { key: 'cells' }
  | { key: 'buy'; algoType: number; algoId: number; algoName: string; channel: number; algorithms?: AdAlgorithm[]; pricingId?: number; target?: 'store' | 'product' }

/** 兼容旧客户端只声明订单号的响应；原样保留返回对象，缺少财务字段时由界面显示 --。 */
export type MerchantPurchaseOrder = Pick<AdOrder, 'orderNo'> & Partial<AdOrder>

/** 服务端成交快照与少量只用于展示、继续购买的会话上下文；不进入持久化草稿。 */
export interface MerchantPurchaseResult {
  order: MerchantPurchaseOrder
  returnTo: MerchantPurchaseReturn
  storeName?: string
  planName?: string
  identifier?: string
  catalogScope?: string
}

/** 类型缺失时只用已确认的选购上下文选择展示形态，不补造金额、额度或业务编号。 */
export function merchantPurchaseResultType(result?: MerchantPurchaseResult): number | undefined {
  if (result?.order.algoType != null) return result.order.algoType
  if (!result) return undefined
  return result.returnTo.key === 'buy' ? result.returnTo.algoType : AlgorithmType.INVINCIBLE_STAR
}

/** 商家端屏幕（buy 系列为购买闭环的连续步骤） */
export type MerchantScreen =
  | { key: 'home' }
  /** 选门店（无敌星星购买闭环第一步）；channel 用于取该频道的活动示例图（图5） */
  | { key: 'store'; channel?: number }
  | { key: 'algo' }
  | { key: 'cells' }
  /** 仅传递当前定价的频道展示，不参与订单请求或权限判定。 */
  | { key: 'cart'; businessChannel?: string }
  | { key: 'success'; orderNo: string; amount?: number | null; result?: MerchantPurchaseResult }
  | { key: 'orders'; algoType?: number }
  | { key: 'orderDetail'; orderNo: string; section?: MerchantOrderSection; promotionView?: MerchantPromotionView; promotionDate?: string; promotionPeriod?: MerchantPromotionPeriod }
  | { key: 'promotionPaths'; orderNo: string; recordKeys?: string[]; date?: string; dateFrom?: string; dateTo?: string }
  /** 推广金明细：集团由首页解析后传入，避免详情页重复取数 */
  | { key: 'balanceDetail'; groupCode: string | null }
  /** 可用赠送明细：门店由首页当前门店传入，所有查询收敛到同一门店；
   *  businessType 由入口决定（到家商户通=外賣到家、到店商户通=團購到店），两侧额度互不相通 */
  | { key: 'giftDetail'; storeId: number; businessType?: GiftBusinessValue }
  /** 活动介绍页（图2 纯图）：卡片「購買廣告」进入，再点「購買廣告」进购买动线 */
  | { key: 'intro'; algoType: number; algoId: number; algoName: string; channel: number; algorithms?: AdAlgorithm[]; pricingId?: number; target?: 'store' | 'product' }
  /** 非无敌星星类型的选购动线（第 3 批）：组件内部自管步骤，不占用导航栈 */
  | { key: 'buy'; algoType: number; algoId: number; algoName: string; channel: number; algorithms?: AdAlgorithm[]; pricingId?: number; target?: 'store' | 'product' }
  /** 兼容旧推广数据入口：实际渲染统一订单详情的推广页签。 */
  | { key: 'promoData'; orderNo: string; algoType: number }
  /* ── 2026-12-16 新增：门店经营五 tab（推广业务本轮先隐藏，类型保留）── */
  | { key: 'deliveryOrders' }
  | { key: 'deliveryManage' }
  | { key: 'groupbuyVerify' }
  | { key: 'groupbuyManage' }
  | { key: 'profile' }
  /** 门店基础信息（外賣門店 / 團購門店 两个页签） */
  | { key: 'storeInfo' }
  /** 自然流量权重分详情：展示商家各计分项得分明细 */
  | { key: 'weightScore' }
  /** 我的账户信息与独立改密屏：不将密码放入导航参数 */
  | { key: 'accountInfo' }
  | { key: 'changePassword' }
  /** 外卖管理的营销工具、平台活动及活动详情 */
  | { key: 'marketingTools' }
  | { key: 'platformActivities' }
  | { key: 'platformActivityDetail'; activityId: string; enroll?: boolean }

/**
 * 底部主 Tab（切 tab 时把栈重置到对应根屏）。
 *
 * <p>`home` / `orders` 是推广业务的两个旧根，2026-12-16 起底部改成了门店经营五 tab，
 * 推广业务暂时不接线（组件与类型都保留，等找到入口位置再放出来），因此这里仍保留它们。
 */
export const MERCHANT_ROOT: Record<
  'home' | 'orders' | 'deliveryOrders' | 'deliveryManage' | 'groupbuyVerify' | 'groupbuyManage' | 'profile',
  MerchantScreen
> = {
  home: { key: 'home' },
  orders: { key: 'orders' },
  deliveryOrders: { key: 'deliveryOrders' },
  deliveryManage: { key: 'deliveryManage' },
  groupbuyVerify: { key: 'groupbuyVerify' },
  groupbuyManage: { key: 'groupbuyManage' },
  profile: { key: 'profile' },
}

/** 单栈导航对外 API（供各屏幕组件接收 nav prop） */
export interface MobileNavApi<S> {
  current: S
  /** 当前屏幕栈（search 覆盖层需要渲染其下方的页面作底） */
  stack: S[]
  canGoBack: boolean
  push: (screen: S) => void
  back: () => void
  reset: (screen: S) => void
  replace: (screen: S) => void
  /** 原子替换完整导航栈；支付完成后只保留推广目录和成功屏。 */
  replaceAll?: (screens: S[]) => void
  /** 仅更新当前页的展示状态，不清空导航栈或新增浏览器历史。 */
  updateCurrent?: (screen: S) => void
}

/** 成功入口唯一化，既有 mock 导航仍可用 replace 接收同一成交结果。 */
export function showMerchantPurchaseSuccess(nav: MobileNavApi<MerchantScreen>, result: MerchantPurchaseResult) {
  const screen: MerchantScreen = { key: 'success', orderNo: result.order.orderNo, result }
  if (nav.replaceAll) nav.replaceAll([{ key: 'home' }, screen])
  else nav.replace(screen)
}

/** 本 hook 压入的 history 条目携带的栈深；宿主条目没有该字段 */
interface NavHistoryState {
  navDepth?: number
}

/**
 * 单栈导航 hook（栈深与浏览器 history 一一对应）：
 * - reset 回到某个根屏（清空历史栈），用于底部 Tab 切换；
 * - push 压入子屏（返回时可逐级退栈）；
 * - back 退栈，栈底时不再生效（根屏不显示返回箭头）。
 *
 * 为什么用 ref 而不是在 setState 更新函数里直接 pushState：main.tsx 开了 StrictMode，
 * 更新函数在开发环境会被重复调用，副作用会压出双份 history 条目（表现为要按两次返回）。
 *
 * 为什么 back 以 React 栈为真值、而不是交给 history→popstate 回环（2026-12-19 修复）：
 * 旧实现只调 history.back()，靠 popstate 命中「navDepth 比当前栈浅」的条目才退栈。
 * 一旦栈与历史脱钩（典型：切门店时 MerchantShell 重挂载，新 hook 栈回到 1 层，
 * 但浏览器还留着上一实例压入的 navDepth=3 脏条目），点返回会落到更深的脏条目，
 * `current.length > target` 不成立 → 这一点击被吞掉，用户感知为「返回按钮要点好几次」。
 * 现在 back 就地退一层（点一次必退一层，与 history 是否同步无关），
 * 再用 suppressPop 计数吞掉随之而来的那条 popstate，避免二次退栈。
 */
export function useMobileNav<S>(root: S): MobileNavApi<S> {
  const [stack, setStack] = useState<S[]>([root])
  /** 栈的权威副本，供事件回调读取最新深度而不依赖闭包里的旧 state */
  const stackRef = useRef<S[]>([root])
  /** 本 hook 已压入的 history 条数，reset/replace 据此回退等量条目 */
  const pushedRef = useRef(0)
  /** 本 hook 主动改 history 待消化的 popstate 数：命中即吞掉，不再据此退栈（栈已就地更新） */
  const suppressPopRef = useRef(0)
  const replacingHistoryRef = useRef(false)

  const rebuildHistory = useCallback(() => {
    const screens = stackRef.current
    history.replaceState({ ...history.state, navDepth: 1 } satisfies NavHistoryState, '')
    for (let index = 1; index < screens.length; index += 1) {
      history.pushState({ navDepth: index + 1 } satisfies NavHistoryState, '')
    }
    pushedRef.current = screens.length - 1
    replacingHistoryRef.current = false
  }, [])

  const apply = useCallback((next: S[]) => {
    stackRef.current = next
    setStack(next)
  }, [])

  useEffect(() => {
    const handlePopState = (event: PopStateEvent) => {
      const depth = (event.state as NavHistoryState | null)?.navDepth
      // app 主动 back/reset/replace 引发的 popstate：栈已就地更新，只校正 pushed 记账，绝不再退一层
      if (suppressPopRef.current > 0) {
        suppressPopRef.current -= 1
        if (replacingHistoryRef.current && suppressPopRef.current === 0) rebuildHistory()
        else pushedRef.current = typeof depth === 'number' ? Math.max(0, depth - 1) : 0
        return
      }
      const current = stackRef.current
      if (typeof depth === 'number') {
        // 系统/浏览器返回键：以栈为真值退一层（不依赖脏历史条目的绝对深度，重挂载遗留也不会吞点击）
        pushedRef.current = Math.max(0, Math.min(depth - 1, pushedRef.current))
        if (current.length > 1) apply(current.slice(0, -1))
      } else {
        // 落回宿主条目（无 navDepth）退到根屏；再往前的后退交还浏览器（离开 APP 页），与「返回企業門戶」预期一致
        pushedRef.current = 0
        if (current.length > 1) apply(current.slice(0, 1))
      }
    }
    window.addEventListener('popstate', handlePopState)
    return () => window.removeEventListener('popstate', handlePopState)
  }, [apply, rebuildHistory])

  /** 回退本 hook 压入的全部条目，让「栈深 1」始终对应「宿主条目」；一次 go(-extra) 只触发一条 popstate */
  const trimToRoot = useCallback(() => {
    const extra = pushedRef.current
    pushedRef.current = 0
    if (extra > 0) {
      suppressPopRef.current += 1
      history.go(-extra)
    }
  }, [])

  const push = useCallback((screen: S) => {
    const next = [...stackRef.current, screen]
    apply(next)
    if (replacingHistoryRef.current) return
    // 第二个参数 title 在多数浏览器被忽略，传空串保持当前 URL 不变
    history.pushState({ navDepth: next.length } satisfies NavHistoryState, '')
    pushedRef.current = next.length - 1
  }, [apply])

  /** 退栈：先就地退一层保证「点一次必退一层」，再丢弃对应历史条目（其 popstate 由 suppressPop 吞掉） */
  const back = useCallback(() => {
    const current = stackRef.current
    if (current.length <= 1) return
    apply(current.slice(0, -1))
    if (replacingHistoryRef.current) return
    suppressPopRef.current += 1
    history.back()
  }, [apply])

  const reset = useCallback((screen: S) => {
    apply([screen])
    trimToRoot()
  }, [apply, trimToRoot])

  const updateCurrent = useCallback((screen: S) => {
    const next = [...stackRef.current]
    next[next.length - 1] = screen
    apply(next)
  }, [apply])

  /** 成功后清空历史栈并停留在结果页，避免用户返回到已提交的购物车 */
  const replace = useCallback((screen: S) => {
    apply([screen])
    trimToRoot()
  }, [apply, trimToRoot])

  // 等旧 history 回退结束后再重建新条目，避免 reset 后立刻 push 被异步 popstate 吞掉。
  const replaceAll = useCallback((screens: S[]) => {
    if (!screens.length) return
    apply([...screens])
    if (replacingHistoryRef.current) return
    const extra = pushedRef.current
    pushedRef.current = 0
    if (extra > 0) {
      replacingHistoryRef.current = true
      suppressPopRef.current += 1
      history.go(-extra)
    } else rebuildHistory()
  }, [apply, rebuildHistory])

  const current = stack[stack.length - 1]
  const canGoBack = stack.length > 1

  return { current, stack, canGoBack, push, back, reset, replace, replaceAll, updateCurrent }
}
