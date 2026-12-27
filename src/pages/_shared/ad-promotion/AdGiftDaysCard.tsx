/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属作者个人所有的专有软件，完整许可见仓库根目录 LICENSE。
 */
import { useTranslation } from 'react-i18next'
import './AdGiftDaysCard.css'

interface AdGiftDaysCardProps {
  /** 账户可用赠送额度 */
  available: number
  /** 本次使用额度 */
  value: number
  /** 本次订单最多可用额度 */
  max: number
  onChange?: (value: number) => void
  unit?: 'day' | 'exposure'
  /** 仅人气商家配置：每份赠送的现金价值（MOP/天） */
  cashValue?: number
  /** 新店等按所选日期自动使用的场景 */
  readOnly?: boolean
}

/** APP 广告确认订单统一赠送抵扣卡片：可用 → 本次使用 → 用后剩余。 */
export default function AdGiftDaysCard({
  available,
  value,
  max,
  onChange,
  unit = 'day',
  cashValue = 0,
  readOnly = false,
}: AdGiftDaysCardProps) {
  const { t } = useTranslation('merchantApp')
  const title = unit === 'exposure' ? t('giftExposureTitle') : t('purchaseGiftDeduction')
  const unitText = unit === 'exposure' ? t('giftExposureUnit') : t('giftDayUnit')
  const availableText = unit === 'exposure'
    ? t('giftStockExposure', { count: available })
    : t('giftStockDays', { count: available })
  const remaining = Math.max(0, available - value)
  const remainingText = unit === 'exposure'
    ? t('giftRemainingExposure', { count: remaining })
    : t('giftRemainingDays', { count: remaining })

  if (available <= 0) {
    return (
      <div className="ap-sheet-empty-row">
        <span>{title}</span>
        <b className="ap-sheet-empty-value">{t('emptyValue')}</b>
      </div>
    )
  }

  return (
    <div className="ap-gift-days-card">
      <div className="ap-gift-days-title">
        <span>{title}</span>
        <span className="ap-gift-days-stock">{availableText}</span>
      </div>
      <div className="ap-gift-days-main">
        <div className="ap-gift-days-stat">
          <span>{t('purchaseGiftUse')}</span>
          {readOnly ? (
            <b>{value}<small> {unitText}</small></b>
          ) : (
            <div className="ap-gift-days-input">
              <input
                type="number"
                inputMode="numeric"
                min={0}
                max={max}
                step={1}
                aria-label={title}
                value={value}
                onChange={(event) => {
                  const next = Math.trunc(Number(event.target.value) || 0)
                  onChange?.(Math.min(max, Math.max(0, next)))
                }}
              />
              <span>{unitText}</span>
            </div>
          )}
        </div>
        {!readOnly && max > 0 && (
          <button type="button" className="ap-gift-days-use-all" onClick={() => onChange?.(max)}>
            {t('giftUseAll')}
          </button>
        )}
      </div>
      <div className="ap-gift-days-meta">{remainingText}</div>
      {cashValue > 0 && (
        <div className="ap-gift-days-cash">
          <div>{t('giftCashValueNote', { value: cashValue })}</div>
          <div>{t('giftCashCapNote')}</div>
        </div>
      )}
    </div>
  )
}
