/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分，完整许可见仓库根目录 LICENSE。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 */
import { useTranslation } from 'react-i18next'
import AdPromotionDescription from '../_shared/ad-promotion/AdPromotionDescription'
import { useAdDisplayImageUrl } from '../_shared/ad-promotion/adDisplayAssets'
import { AlgorithmType } from '@mftb/contracts/recommendConstants'
import { adTypeGradient, adTypeName } from './adCatalog'

interface MerchantAdCardProps {
  type: number
  coverImg?: string | null
  slogan?: string | null
  variant?: 'normal' | 'compact'
  pending?: boolean
  soldOut?: boolean
  disabled?: boolean
  onPurchase: () => void
}

/** 广告封面：objectKey 经受控接口转成可渲染地址，未配置时由卡片渐变兜底 */
function MerchantAdCover({ objectKey, alt }: { objectKey?: string | null; alt: string }) {
  const url = useAdDisplayImageUrl(objectKey)
  return url ? <img className="ap-adcard-cover" src={url} alt={alt} /> : null
}

/** 首页与成功页共用同一广告卡片，只允许通过语义化形态切换布局。 */
export default function MerchantAdCard({ type, coverImg, slogan, variant = 'normal', pending = false, soldOut = false, disabled = false, onPurchase }: MerchantAdCardProps) {
  const { t } = useTranslation()
  const name = adTypeName(type)
  return <div className={`ap-adcard${variant === 'compact' ? ' ap-adcard--compact' : ''}${pending ? ' is-pending' : ''}${soldOut ? ' is-sold-out' : ''}`}>
    {/* 广告封面图 + 底部宣传语浮层；无图时使用后台同款渐变兜底 */}
    <div className="ap-adcard-cover-wrap" style={{ background: adTypeGradient(type) ?? 'var(--brand)' }}>
      <MerchantAdCover objectKey={coverImg} alt={t('merchantApp.purchaseCoverAlt', { name })} />
      <span className="ap-adcard-cover-type">{name}</span>
      {soldOut && <span className="ap-adcard-off-badge">已停售</span>}
      <div className="ap-adcard-cover-slogan">{slogan || <AdPromotionDescription type={type as AlgorithmType} />}</div>
    </div>
    <div className="ap-adcard-body">
      <div className="ap-adcard-head">
        <div className="ap-adcard-title-row">
          <span className="ap-adcard-title" title={name}>{name}</span>
          {pending && <span className="ap-adcard-pending-tag">{t('merchantApp.purchasePendingBackend')}</span>}
          {soldOut && <span className="ap-adcard-off-tag">已停售</span>}
        </div>
        <button type="button" className="ap-adcard-btn is-primary ap-adcard-buy" disabled={disabled || pending || soldOut}
          onClick={onPurchase}>{t(variant === 'compact' ? 'merchantApp.purchaseShop' : 'adSales.buyAd')}</button>
      </div>
    </div>
  </div>
}
