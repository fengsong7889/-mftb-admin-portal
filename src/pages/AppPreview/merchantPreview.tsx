/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */

/**
 * 商家端界面交付预览 · 运行时脚手架
 *
 * 交付总览画廊要把每个界面单独塞进一台手机壳里平铺展示，但这些屏本来由 `MerchantShell`
 * 统一挂导航栏 + 底部 Tab、靠 `useMobileNav` 真实栈驱动。画廊里逐屏独立渲染时不能复用那套
 * 会相互干扰的单栈，故本文件提供三块最小外壳能力：
 * - `PreviewScreenShell`：复刻 `MerchantShell` 的 `ap-navbar`（标题走各界面既有 i18n 口径），
 *   让每张瓦片看起来与真机一致，只承载「当前这一屏」。
 * - `createPreviewNav`：桩 `MobileNavApi`（push/back/reset 均空实现），供被平铺的子屏独立渲染。
 * - `MerchantPreviewSpec` / `MerchantPreviewState`：受控注入契约，各界面 `preview` 存在时按 state
 *   短路取数、渲染对应状态；正式调用（`MerchantShell`）不传，行为与现状完全一致。
 */
/* eslint-disable react-refresh/only-export-components -- 预览脚手架：外壳组件与导航桩同文件，避免两套真源 */
import type { ReactNode } from 'react'
import { LeftOutlined } from '@ant-design/icons'
import type { MerchantScreen, MobileNavApi } from './nav'
import type { MerchantPreviewStoreVariant } from './merchantPreviewFixtures'

/**
 * 画廊可复现的界面状态集合（全阶段超集）。
 * 每个界面只解释自己支持的那部分；未命中的 state 由该界面按 `normal` 兜底渲染，不报错。
 */
export type MerchantPreviewState =
  /* 通用 */
  | 'normal' | 'loading' | 'empty' | 'error'
  /* 首页 MerchantHome */
  | 'noBrand' | 'noActivation' | 'hiddenBalance' | 'filterSheet' | 'metricsEmpty' | 'soldOut'
  | 'giftZero' | 'filteredEmpty' | 'brandToast' | 'productTarget' | 'metricsLoading'
  /* 购买动线 */
  | 'noStore' | 'paused' | 'noPlans' | 'noSlots' | 'chooseSheet' | 'confirmSheet'
  | 'detailSheet' | 'batchSheet' | 'regionSheet' | 'productSheet' | 'noGift' | 'noRegion' | 'noQualifiedLabels' | 'scheduleInvalid' | 'channelClosed' | 'inventoryError'
  | 'notAllowed' | 'insufficientBalance' | 'submitting' | 'expired' | 'switchSheet' | 'scheduleSheet' | 'customQty' | 'noExample' | 'success'
  | 'skinLarge' | 'skinPreview' | 'noSkins' | 'showUnqualified' | 'qualificationSheet' | 'dateSyncSheet'
  | 'locking' | 'purchasedLoading' | 'purchasedError' | 'invalidDates'
  | 'scheduledStart' | 'allDayTraffic' | 'detailLoading' | 'detailError' | 'noTiers' | 'noProducts' | 'mainPeriodMissing' | 'customQtyInvalid'
  | 'deliveryOnly'
  /* 账户与明细 */
  | 'noGroup' | 'notEnabled' | 'activityPending' | 'activityExpanded'
  | 'dateRangeSheet' | 'filterError' | 'detailsOpen' | 'loadMoreFailed' | 'partialError' | 'summaryLoading'
  | 'incomingOnly' | 'consumeOnly' | 'deductOnly' | 'expireOnly' | 'refundOnly'
  /* 推广记录 */
  | 'refundSheet' | 'emptyAll' | 'emptyPending' | 'emptyActive' | 'emptyCompleted' | 'emptyRefunded' | 'loadingMore'
  | 'promotionChart' | 'promotionList' | 'promotionPending' | 'promotionEmpty'
  | 'refundLoading' | 'refundError' | 'refundNotAllowed' | 'refundSubmitting' | 'refundNewStore' | 'refundProduct' | 'renew'

/** 受控注入契约：一个画廊瓦片 = 一屏 + 一频道 + 一状态 + 可选门店样例 */
export interface MerchantPreviewSpec {
  channel: 1 | 2
  state?: MerchantPreviewState
  /** 购买动线广告类型；缺省为无敌星星 */
  adType?: number
  /** 同一状态内的展示变体，如订单页签、详情页签、退款形态 */
  variant?: string
  /** 门店样例选择结果，缺省用双品牌正常门店 */
  store?: MerchantPreviewStoreVariant
}

/** 画廊瓦片的手机导航桩：只渲染传入的这一屏，导航动作留空（真实跳转在「实时原型」里演示） */
export function createPreviewNav(initial: MerchantScreen): MobileNavApi<MerchantScreen> {
  const noop = () => {}
  return {
    current: initial,
    stack: [initial],
    canGoBack: false,
    push: noop,
    back: noop,
    reset: noop,
    replace: noop,
    replaceAll: noop,
    updateCurrent: noop,
  }
}

/**
 * 预览用屏幕外壳：还原 `MerchantShell` 的导航栏形态。
 * @param title 导航标题（各界面沿用自身既有文案口径）
 * @param borderless 首页（home）导航无下边框，与真机一致
 * @param navbarAction 导航右侧操作位（如「查看訂單」「諮詢」）
 */
export function PreviewScreenShell({
  title,
  borderless = false,
  navbarAction,
  navbarClassName,
  children,
}: {
  title: string
  borderless?: boolean
  navbarAction?: ReactNode
  navbarClassName?: string
  children: ReactNode
}) {
  return (
    <div className="ap-screen ap-screen--dialog-host">
      <div className={`ap-navbar${borderless ? ' ap-navbar--borderless' : ''}${navbarClassName ? ` ${navbarClassName}` : ''}`}>
        <button type="button" className="ap-navbar-back ap-back-icon" aria-label="返回">
          <LeftOutlined />
        </button>
        <span className="ap-navbar-title">{title}</span>
        {navBarActionOrSpacer(navbarAction)}
      </div>
      {children}
    </div>
  )
}

/** 右侧无操作时补一个占位宽度，保持标题居中（与 MerchantShell 尾部 `<span style={{width:8}}/>` 对齐） */
function navBarActionOrSpacer(action: ReactNode) {
  return action ? <span className="ap-navbar-action-slot">{action}</span> : <span style={{ width: 8 }} />
}
