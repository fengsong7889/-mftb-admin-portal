/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
import { AlgorithmType } from '@mftb/contracts/recommendConstants'
import type { AdAlgorithm } from '@/api/adPromotion'
import { message } from 'antd'
import { useAdDisplayImageUrl } from '../_shared/ad-promotion/adDisplayAssets'
import { useAdDisplay } from './adDisplay'
import { PREVIEW_INTRO_IMG } from './merchantPreviewFixtures'
import type { MerchantPreviewSpec } from './merchantPreview'
import { useMerchant } from './merchantContext'
import { readCurrentStore } from './MerchantStorePicker'
import type { MobileNavApi } from './nav'
import type { MerchantScreen } from './nav'

/**
 * 活动介绍页（图2，纯图）。
 *
 * 动线：广告卡片点「購買廣告」→ 有介绍图才进本页 → 再点「購買廣告」进购买动线；无图由首页直接进购买页。
 * 纯图口径（2026-12-15 用户定版）：页面不放文字块，活动内容全部做进介绍图里。
 */
export default function MerchantIntro({
  nav,
  algoType,
  algoId,
  algoName,
  channel,
  algorithms,
  pricingId,
  target,
  preview,
}: {
  nav: MobileNavApi<MerchantScreen>
  algoType: number
  algoId: number
  algoName: string
  channel: number
  algorithms?: AdAlgorithm[]
  pricingId?: number
  /** 首页推广对象开关下传：团购频道下门店/商品保持同步，介绍页进 buy 不会默默回到门店。 */
  target?: 'store' | 'product'
  /** 交付预览：只展示已配置介绍图的有效页面，不触网 */
  preview?: MerchantPreviewSpec
}) {
  const { store, brand, setStore, setBrand } = useMerchant()
  const pv = preview ?? null
  const display = useAdDisplay(channel, algoType, brand === 'shanfeng' ? 'flashBee' : brand === 'mfood' ? 'mFood' : undefined, !pv)
  const liveIntroUrl = useAdDisplayImageUrl(display?.introImg)
  const introUrl = pv ? PREVIEW_INTRO_IMG : liveIntroUrl
  // 介绍图是进入本页的前置条件；无图由首页跳过本页，不存在独立占位页。
  if (!introUrl) return null

  /** 进入购买动线：复用登录时已选择的门店，不再展示选店页 */
  const apply = () => {
    const currentStore = readCurrentStore() ?? store
    if (!currentStore) {
      message.warning('未找到當前門店，請重新登入並選擇門店')
      return
    }
    setStore(currentStore)
    const storeBrands = (currentStore.brand ?? '').split(',').map(value => value.trim()).filter(Boolean)
    const backendBrand = brand === 'shanfeng' ? 'flashBee' : brand === 'mfood' ? 'mFood' : ''
    if (!backendBrand || !storeBrands.includes(backendBrand)) {
      if (storeBrands.includes('flashBee')) setBrand('shanfeng')
      else if (storeBrands.includes('mFood')) setBrand('mfood')
    }
    if (algoType === AlgorithmType.INVINCIBLE_STAR) {
      nav.push({ key: 'algo' })
      return
    }
    // MerchantBuy 吃的是后端展示频道（RecommendChannel：外卖到家=2 / 团购到店=4），
    // 本页拿到的是业务频道（1/2）；不换算的话团购会按外卖口径取数与查库存。
    nav.push({ key: 'buy', algoType, algoId, algoName, channel: channel === 2 ? 4 : 2, algorithms, pricingId, target })
  }

  return (
    <div className={`ap-body ap-intro${pv ? ' ap-atlas-intro' : ''}`}>
      <img className="ap-intro-img" src={introUrl} alt={`${algoName} 活動介紹`} />
      <div className="ap-intro-bar">
        <button type="button" className="ap-btn is-block" onClick={apply}>購買廣告</button>
      </div>
    </div>
  )
}
