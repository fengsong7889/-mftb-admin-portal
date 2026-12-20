/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
import { useState, type ReactNode } from 'react'
import { CheckCircleFilled, CheckOutlined } from '@ant-design/icons'
import { useTranslation } from 'react-i18next'
import { useAdDisplayImageUrl } from '../_shared/ad-promotion/adDisplayAssets'
import { useAdDisplay } from './adDisplay'
import { adIdSuffix, adTypeName } from './adCatalog'

/**
 * 购买界面顶部的「活动示例图」（图5）。
 * 仅在后台已配置时展示；未配置时不渲染占位。
 */
export default function AdExampleBanner({
  channel,
  algoType,
  brand,
  exampleImg,
}: {
  channel: number
  algoType: number
  brand?: string | null
  exampleImg?: string | null
}) {
  const display = useAdDisplay(channel, algoType, brand)
  const exampleUrl = useAdDisplayImageUrl(exampleImg || display?.exampleImg)
  return exampleUrl
    ? <img className="ap-example-img" src={exampleUrl} alt="活動示例圖" />
    : null
}

export interface MerchantAdPreviewProps {
  channel: number
  algoType: number
  brand?: string | null
  exampleImg?: string | null
  name: string
  /** 商家端仅展示定价编号末四位，不回显完整编号。 */
  pricingNo?: string | null
  /** 无独立定价的新店广告不显示定价编号占位，其他类型保持原样。 */
  showPricingNo?: boolean
  businessChannel?: string
  onOpenPlans?: () => void
}

/** 示例图与当前方案共用一张卡片；无图或图片失败时直接展示方案，不保留空图占位。 */
export function MerchantAdPreview({
  channel, algoType, brand, exampleImg, name, pricingNo, showPricingNo = true, businessChannel, onOpenPlans,
}: MerchantAdPreviewProps) {
  const display = useAdDisplay(channel, algoType, brand)
  const imageKey = exampleImg || display?.exampleImg
  const imageUrl = useAdDisplayImageUrl(imageKey)
  const [failedKey, setFailedKey] = useState<string | null>(null)
  const showImage = !!imageUrl && failedKey !== imageKey

  return (
    <section className="ap-traffic-hero ap-ad-preview" aria-label="廣告預覽與方案">
      {showImage && (
        <div className="ap-traffic-hero-media">
          <img
            className="ap-example-img"
            src={imageUrl}
            alt={`${name} 廣告示例`}
            onError={() => setFailedKey(imageKey ?? null)}
          />
          <span className="ap-traffic-hero-badge">廣告示例</span>
        </div>
      )}
      <div className="ap-traffic-hero-copy">
        <div className="ap-traffic-hero-label ap-ad-preview-heading">
          <span className="ap-ad-preview-type">{adTypeName(algoType)}</span>
          <span className="ap-ad-preview-current">當前廣告</span>
          <small className="ap-ad-preview-channel">{businessChannel || '頻道待同步'}</small>
        </div>
        <div className="ap-traffic-hero-name is-readonly">
          <div className="ap-ad-preview-title"><b>{name}</b>{showPricingNo && <small className="ap-ad-choice-id">（{adIdSuffix({ pricingNo })}）</small>}</div>
          {onOpenPlans && (
            <button type="button" className="ap-ad-preview-switch" onClick={onOpenPlans} aria-label="選擇推廣">
              選擇推廣 ›
            </button>
          )}
        </div>
      </div>
    </section>
  )
}

/** 商家购买页共用订单结果：只展示服务端返回的订单和业务页面传入的成交摘要。 */
export function MerchantAdResult({ description, children, onView, onContinue, onDone }: {
  description: string
  children: ReactNode
  onView: () => void
  onContinue: () => void
  onDone: () => void
}) {
  const { t } = useTranslation('merchantApp')
  return <div className="ap-newstore-result">
    <div className="ap-newstore-result-icon"><CheckCircleFilled aria-hidden="true" /></div>
    <div className="ap-newstore-result-title" role="status">{t('purchaseOrderSuccess')}</div>
    <div className="ap-newstore-result-sub">{description}</div>
    <div className="ap-newstore-result-details">{children}</div>
    <div className="ap-newstore-result-actions">
      <button type="button" className="ap-adcard-btn is-primary" onClick={onView}>{t('purchaseViewOrders')}</button>
      <button type="button" className="ap-adcard-btn" onClick={onContinue}>{t('purchaseContinue')}</button>
      <button type="button" className="ap-adcard-btn" onClick={onDone}>{t('purchaseDone')}</button>
    </div>
  </div>
}

/** 推广选择行：名称与编号末四位同排，频道与勾选提示分层，不展示完整编号。 */
export function MerchantAdChoice({ name, idSuffix, businessChannel, selected, showId = true }: {
  name: string
  /** 仅用于展示末四位，即使调用方传入完整编号也不回显。 */
  idSuffix: string
  businessChannel: string
  selected: boolean
  /** 无独立定价的新店广告仅显示方案名称，不生成虚构编号。 */
  showId?: boolean
}) {
  return (
    <div className="ap-ad-choice-content">
      <div className="ap-revive-option-main ap-ad-choice-name">
        <b>{name}</b>{showId && <small className="ap-ad-choice-id">（{idSuffix.slice(-4)}）</small>}
      </div>
      <div className="ap-ad-choice-meta">
        <small className="ap-ad-preview-channel">{businessChannel}</small>
        {selected && <small className="ap-ad-choice-selected"><CheckOutlined />已選</small>}
      </div>
    </div>
  )
}
