/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { CalendarOutlined, ClockCircleOutlined } from '@ant-design/icons'
import { useTranslation } from 'react-i18next'
import { formatDiscountDateRange } from './adCatalog'

interface MerchantDiscountBadgeProps {
  discount: number
  limited?: boolean
}

/** APP 购买卡统一折扣徽标：普通折扣与限时折扣共用同一套字号、间距和图标尺寸。 */
export default function MerchantDiscountBadge({ discount, limited = false }: MerchantDiscountBadgeProps) {
  const { t } = useTranslation('merchantApp')
  return (
    <span className={`ap-purchase-discount-badge${limited ? ' is-limited' : ''}`}>
      {limited && <ClockCircleOutlined aria-hidden="true" />}
      {limited && <span className="ap-purchase-discount-badge-label">{t('purchaseLimited')}</span>}
      <b className="ap-purchase-discount-badge-value">{t('purchaseDiscountValue', { discount })}</b>
    </span>
  )
}

interface MerchantDiscountDateProps {
  startDate?: string
  endDate?: string
}

/** 限时折扣必须带语义标签，避免把无法解释的裸日期直接丢在卡片上。 */
export function MerchantDiscountDate({ startDate, endDate }: MerchantDiscountDateProps) {
  const { t } = useTranslation('merchantApp')
  const range = formatDiscountDateRange(startDate, endDate)
  if (!range) return null
  return (
    <span className="ap-purchase-discount-date">
      <CalendarOutlined aria-hidden="true" />
      <span className="ap-purchase-discount-date-label">{t('purchaseOfferPeriod')}</span>
      <span className="ap-purchase-discount-date-value">{range}</span>
    </span>
  )
}
