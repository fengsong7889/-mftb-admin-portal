/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
import { useState } from 'react'
import { CheckOutlined } from '@ant-design/icons'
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
  pricingNo?: string | null
  businessChannel?: string
  onOpenPlans?: () => void
}

/** 示例图与当前方案共用一张卡片；无图或图片失败时直接展示方案，不保留空图占位。 */
export function MerchantAdPreview({
  channel, algoType, brand, exampleImg, name, pricingNo, businessChannel, onOpenPlans,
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
          <div className="ap-ad-preview-title"><b>{name}</b><small className="ap-ad-choice-id">（{adIdSuffix({ pricingNo })}）</small></div>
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

/** 推广选择行：名称与编号同排，频道与勾选提示分层，窄屏不挤压名称。 */
export function MerchantAdChoice({ name, idSuffix, businessChannel, selected }: {
  name: string
  idSuffix: string
  businessChannel: string
  selected: boolean
}) {
  return (
    <div className="ap-ad-choice-content">
      <div className="ap-revive-option-main ap-ad-choice-name">
        <b>{name}</b><small className="ap-ad-choice-id">（{idSuffix}）</small>
      </div>
      <div className="ap-ad-choice-meta">
        <small className="ap-ad-preview-channel">{businessChannel}</small>
        {selected && <small className="ap-ad-choice-selected"><CheckOutlined />已選</small>}
      </div>
    </div>
  )
}
