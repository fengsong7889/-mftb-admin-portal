/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
import { useState } from 'react'
import { CheckCircleFilled, CheckOutlined } from '@ant-design/icons'
import { useTranslation } from 'react-i18next'
import { useAdDisplayImageUrl } from '../_shared/ad-promotion/adDisplayAssets'
import { useAdDisplay } from './adDisplay'
import { adIdSuffix, adTypeName, formatMerchantBusinessId } from './adCatalog'
import { useMerchantPurchaseText } from './useMerchantPurchaseText'
import { AlgorithmType } from '@mftb/contracts/recommendConstants'
import { formatAdAmount } from '../_shared/ad-promotion/adCurrency'
import { merchantPurchaseResultType, type MerchantPurchaseResult } from './nav'

/**
 * 购买界面顶部的「活动示例图」（图5）。
 * 仅在后台已配置时展示；未配置时不渲染占位。
 */
export default function AdExampleBanner({
  channel,
  algoType,
  brand,
  exampleImg,
  enabled = true,
}: {
  channel: number
  algoType: number
  brand?: string | null
  exampleImg?: string | null
  /** 交付预览置 false：不拉展示配置（示例图） */
  enabled?: boolean
}) {
  const { t } = useTranslation()
  const display = useAdDisplay(channel, algoType, brand, enabled)
  const exampleUrl = useAdDisplayImageUrl(exampleImg || display?.exampleImg)
  return exampleUrl
    ? <img className="ap-example-img" src={exampleUrl} alt={t('merchantApp.purchaseExampleImage', { defaultValue: '活動示例圖' })} />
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
  /** 新店使用算法库业务编号 algoCode；null 表示未取得编号，不以数据库 id 冒充。 */
  algorithmNo?: string | null
  /** 新店无销售定价及业务频道，不显示频道，也不显示“频道待同步”占位。 */
  showBusinessChannel?: boolean
  businessChannel?: string
  onOpenPlans?: () => void
  /** 交付预览置 false：不拉展示配置 */
  enabled?: boolean
}

/** 算法编号明确标注来源，保留真实业务前缀和数字末四位；不回显中间数字。 */
export function MerchantAlgorithmId({ algorithmNo }: { algorithmNo?: string | null }) {
  const { t } = useTranslation()
  const text = formatMerchantBusinessId(algorithmNo)
  return <small className="ap-ad-choice-id" aria-label={`${t('orderDetail.colAlgorithmId')} ${text}`}>
    （{text}）
  </small>
}

/** 示例图与当前方案共用一张卡片；无图或图片失败时直接展示方案，不保留空图占位。 */
export function MerchantAdPreview({
  channel, algoType, brand, exampleImg, name, pricingNo, showPricingNo = true, algorithmNo,
  showBusinessChannel = true, businessChannel, onOpenPlans, enabled = true,
}: MerchantAdPreviewProps) {
  const { t } = useTranslation()
  const display = useAdDisplay(channel, algoType, brand, enabled)
  const imageKey = exampleImg || display?.exampleImg
  const imageUrl = useAdDisplayImageUrl(imageKey)
  const [failedKey, setFailedKey] = useState<string | null>(null)
  const showImage = !!imageUrl && failedKey !== imageKey

  return (
    <section className="ap-traffic-hero ap-ad-preview" aria-label={t('merchantApp.purchasePreviewLabel')}>
      {showImage && (
        <div className="ap-traffic-hero-media">
          <img
            className="ap-example-img"
            src={imageUrl}
            alt={t('merchantApp.purchaseExampleAlt', { name })}
            onError={() => setFailedKey(imageKey ?? null)}
          />
          <span className="ap-traffic-hero-badge">{t('merchantApp.purchaseExample')}</span>
        </div>
      )}
      <div className="ap-traffic-hero-copy">
        <div className="ap-traffic-hero-label ap-ad-preview-heading">
          <span className="ap-ad-preview-type">{adTypeName(algoType)}</span>
          <span className="ap-ad-preview-current">{t(algorithmNo !== undefined ? 'merchantApp.purchaseCurrentAlgorithm' : 'merchantApp.purchaseCurrentAd')}</span>
          {showBusinessChannel && <small className="ap-ad-preview-channel">{businessChannel || t('merchantApp.purchaseChannelPending')}</small>}
        </div>
        <div className="ap-traffic-hero-name is-readonly">
          <div className={`ap-ad-preview-title${algorithmNo !== undefined ? ' ap-ad-preview-title--algorithm' : ''}`}><b>{name}</b>
            {algorithmNo !== undefined ? <MerchantAlgorithmId algorithmNo={algorithmNo} />
              : showPricingNo && <small className="ap-ad-choice-id">（{adIdSuffix({ pricingNo })}）</small>}
          </div>
          {onOpenPlans && (
            <button type="button" className="ap-ad-preview-switch" onClick={onOpenPlans} aria-label={t('merchantApp.purchaseSelectPromotion')}>
              {t('merchantApp.purchaseSelectPromotion')} ›
            </button>
          )}
        </div>
      </div>
    </section>
  )
}

/** 商家购买页共用订单结果：只展示服务端返回的订单和业务页面传入的成交摘要。 */
export function MerchantAdResult({ result, orderNo, amount, onView, onContinue }: {
  result?: MerchantPurchaseResult
  orderNo: string
  amount?: number | null
  onView: () => void
  onContinue: () => void
}) {
  const { t } = useTranslation()
  const purchaseText = useMerchantPurchaseText()
  const order = result?.order
  const algoType = merchantPurchaseResultType(result)
  const isNewStore = algoType === AlgorithmType.NEW_STORE_AD
  const planName = (isNewStore ? order?.algoName : order?.adName) || result?.planName || '--'
  const code = isNewStore ? formatMerchantBusinessId(order?.algoCode) : adIdSuffix(order ?? {})
  const identifier = formatMerchantBusinessId(code === '--' ? result?.identifier : code)
  const giftDays = order?.giftDays != null && Number.isFinite(order.giftDays) ? order.giftDays : null
  const canShowGiftDays = algoType === AlgorithmType.HOT_REVIVE_AD || algoType === AlgorithmType.TIME_SLOT_AD
  return <section className="ap-card ap-purchase-result" data-ad-type={algoType} aria-label={purchaseText.success}>
    <div className="ap-purchase-result-header">
      <CheckCircleFilled className="ap-purchase-result-icon" aria-hidden="true" />
      <div><h2 className="ap-traffic-section-title" role="status">{purchaseText.success}</h2><p className="ap-traffic-section-desc">{t('merchantApp.purchaseSuccessDesc')}</p></div>
    </div>
    <div className="ap-purchase-result-details">
      <div className="ap-buy-sheet-row"><span>{t('appAdOrders.orderNo')}</span><b>{order?.orderNo || orderNo}</b></div>
      <div className="ap-buy-sheet-row"><span>{t('appAdOrders.store')}</span><b>{order?.storeName || result?.storeName || '--'}</b></div>
      <div className="ap-buy-sheet-row"><span>{t('merchantApp.purchaseAdName')}</span><b>{planName}<small className="ap-ad-choice-id">（{identifier}）</small></b></div>
      {isNewStore
        ? <div className="ap-buy-sheet-row"><span>{t('orderDetail.deductDays')}</span><b className="ap-sheet-total">{giftDays == null ? '--' : t('merchantApp.purchaseDays', { count: giftDays })}</b></div>
        : <div className="ap-buy-sheet-row"><span>{t('appAdOrders.actualPaid')}</span><b className="ap-sheet-total">{formatAdAmount(order ? order.actualAmount : amount)}</b></div>}
      {!isNewStore && canShowGiftDays && giftDays != null && giftDays > 0 && <div className="ap-buy-sheet-row">
        <span>{t('merchantApp.timeSlotGiftDiscount')}</span><b>{t(algoType === AlgorithmType.TIME_SLOT_AD ? 'merchantApp.timeSlotCells' : 'merchantApp.purchaseDays', { count: giftDays })}</b>
      </div>}
      {!isNewStore && !canShowGiftDays && order?.giftAmount != null && order.giftAmount > 0 && <div className="ap-buy-sheet-row">
        <span>{t('merchantApp.timeSlotGiftDiscount')}</span><b>{formatAdAmount(order.giftAmount)}</b>
      </div>}
    </div>
    <div className="ap-purchase-result-actions">
      <button type="button" className="ap-adcard-btn is-primary" onClick={onView}>{purchaseText.viewOrder}</button>
      <button type="button" className="ap-adcard-btn" onClick={onContinue}>{purchaseText.continuePurchase}</button>
    </div>
  </section>
}

/** 推广选择行：名称与编号末四位同排，频道与勾选提示分层，不展示完整编号。 */
export function MerchantAdChoice({ name, idSuffix, businessChannel, selected, showId = true, algorithmNo }: {
  name: string
  /** 仅用于展示末四位，即使调用方传入完整编号也不回显。 */
  idSuffix: string
  businessChannel?: string
  selected: boolean
  /** 新店独立展示算法编号，不复用广告/定价编号的占位。 */
  algorithmNo?: string | null
  /** 无独立定价的新店广告仅显示方案名称，不生成虚构编号。 */
  showId?: boolean
}) {
  const { t } = useTranslation()
  return (
    <div className="ap-ad-choice-content">
      <div className={`ap-revive-option-main ap-ad-choice-name${algorithmNo !== undefined ? ' ap-ad-choice-name--algorithm' : ''}`}>
        <b>{name}</b>{algorithmNo !== undefined ? <MerchantAlgorithmId algorithmNo={algorithmNo} />
          : showId && <small className="ap-ad-choice-id">（{formatMerchantBusinessId(idSuffix)}）</small>}
      </div>
      <div className="ap-ad-choice-meta">
        {businessChannel && <small className="ap-ad-preview-channel">{businessChannel}</small>}
        {selected && <small className="ap-ad-choice-selected"><CheckOutlined />{t('merchantApp.purchaseSelected', { defaultValue: '已選' })}</small>}
      </div>
    </div>
  )
}
