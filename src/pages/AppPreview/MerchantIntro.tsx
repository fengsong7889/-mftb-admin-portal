/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
import { AlgorithmType } from '@mftb/contracts/recommendConstants'
import { getAdDisplay } from './adDisplay'
import type { MobileNavApi } from './nav'
import type { MerchantScreen } from './nav'

/**
 * 活动介绍页（图2，纯图）。
 *
 * 动线：广告卡片点「立即報名」→ 本页看活动介绍 → 再点「立即報名」进购买动线。
 * 纯图口径（2026-12-15 用户定版）：页面不放文字块，活动内容全部做进介绍图里。
 */
export default function MerchantIntro({
  nav,
  algoType,
  algoId,
  algoName,
  channel,
}: {
  nav: MobileNavApi<MerchantScreen>
  algoType: number
  algoId: number
  algoName: string
  channel: number
}) {
  const display = getAdDisplay(channel, algoType)

  /** 进入购买动线：无敌星星先选门店，其余类型直接进各自的选购界面 */
  const apply = () => {
    if (algoType === AlgorithmType.INVINCIBLE_STAR) {
      nav.push({ key: 'store', channel })
      return
    }
    // MerchantBuy 吃的是后端展示频道（RecommendChannel：外卖到家=2 / 团购到店=4），
    // 本页拿到的是业务频道（1/2）；不换算的话团购会按外卖口径取数与查库存。
    nav.push({ key: 'buy', algoType, algoId, algoName, channel: channel === 2 ? 4 : 2 })
  }

  return (
    <div className="ap-body ap-intro">
      {display.introImg ? (
        <img className="ap-intro-img" src={display.introImg} alt={`${algoName} 活動介紹`} />
      ) : (
        <div className="ap-img-placeholder is-intro" role="img" aria-label="活動介紹圖（未配置）">
          <span>活動介紹圖</span>
          <em>1920×1080 · 純圖</em>
          <em>在後台「銷售定價」卡片齒輪上傳</em>
        </div>
      )}
      <div className="ap-intro-bar">
        <button type="button" className="ap-btn is-block" onClick={apply}>立即報名</button>
      </div>
    </div>
  )
}
