/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分，完整许可见仓库根目录 LICENSE。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 */
import { AlgorithmType } from '@mftb/contracts/recommendConstants'
import { UI_TO_BACKEND_BRAND } from '../_shared/ad-promotion/gridConstants'
import MerchantAdCard from './MerchantAdCard'
import { adTypeName, isPendingBackend, isTypeInChannel, merchantAdCatalogScope } from './adCatalog'
import { useMerchantPurchaseText } from './useMerchantPurchaseText'
import { useMerchant } from './merchantContext'
import { readCurrentStore } from './MerchantStorePicker'
import type { StoreItem } from '@/api/store'
import type { MerchantAdCatalogItem } from './adCatalog'
import type { MerchantScreen, MobileNavApi } from './nav'

/** 只消费首页已加载的真实目录，不为成功页新增目录请求或伪造可售数据。 */
export default function MerchantAdRecommendations({ currentType, catalogScope, nav, previewStore, previewItems }: {
  currentType?: number
  catalogScope?: string
  nav: MobileNavApi<MerchantScreen>
  /** 交付图集显式传入门店与目录，避免读取真实会话里的上次门店。 */
  previewStore?: StoreItem
  previewItems?: MerchantAdCatalogItem[]
}) {
  const purchaseText = useMerchantPurchaseText()
  const { adCatalog, adTarget, brand, store, channel } = useMerchant()
  const currentStore = previewStore ?? readCurrentStore() ?? store
  const catalogItems = previewItems ?? adCatalog?.items ?? []
  if (!adCatalog || !catalogScope || !brand || !currentStore
    || adCatalog.scope !== catalogScope
    || adCatalog.scope !== merchantAdCatalogScope(currentStore.storeCode, brand, channel, adTarget)
    || !(currentStore.brand ?? '').split(',').map(value => value.trim()).includes(UI_TO_BACKEND_BRAND[brand])) return null
  const seen = new Set<number>()
  const items = catalogItems.filter(item => {
    if (item.type === currentType || seen.has(item.type) || !item.algorithms.some(algorithm => algorithm.id != null)
      || !isTypeInChannel(item.type, adCatalog.channel, adCatalog.target) || isPendingBackend(item.type)) return false
    seen.add(item.type)
    return true
  }).slice(0, 4)
  if (!items.length) return null

  return <section className="ap-ad-recommendations" aria-label={purchaseText.otherPromotions}>
    <h3 className="ap-traffic-section-title">{purchaseText.otherPromotions}</h3>
    <div className="ap-ad-recommendations-grid">{items.map(item => <MerchantAdCard key={item.type}
      type={item.type} coverImg={item.coverImg} slogan={item.slogan} variant="compact"
      onPurchase={() => {
        // 点击只进入选购，不加购或下单；具体资格、库存、赠送及金额仍由购买页与后端重验。
        if (item.type === AlgorithmType.INVINCIBLE_STAR) { nav.push({ key: 'algo' }); return }
        const algorithm = item.algorithms.find(candidate => candidate.id != null)
        if (algorithm?.id == null) return
        nav.push({ key: 'buy', algoType: item.type, algoId: algorithm.id,
          algoName: adTypeName(item.type), channel: adCatalog.channel === 2 ? 4 : 2, algorithms: item.algorithms })
      }} />)}</div>
  </section>
}
