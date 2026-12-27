/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属作者个人所有的专有软件，完整许可见仓库根目录 LICENSE。
 */
import { useTranslation } from 'react-i18next'
import { formatAdAmount, formatAdNumber } from './adCurrency'

interface AdOrderDiscountRowProps {
  /** 优惠维度名称，如「梯度折扣」「時段優惠」 */
  label: string
  /** 折数，8 表示 8 折、9.5 表示 9.5 折；多组折扣无法归一时传 null */
  discount?: number | null
  /** 服务端报价对应的减免金额 */
  amount: number
  /** 未达到下一档时的加量引导文案 */
  guide?: string | null
}

/** APP 广告确认订单统一优惠行：折扣比例与减免金额同行，未达标时右侧展示加量引导。 */
export default function AdOrderDiscountRow({ label, discount, amount, guide }: AdOrderDiscountRowProps) {
  const { t } = useTranslation('merchantApp')
  const hasRate = discount != null && discount > 0 && discount < 10
  const text = hasRate
    ? t('discountRowWithRate', { label, discount: formatAdNumber(discount, 0) })
    : label
  return (
    <div className="ap-buy-sheet-row ap-order-discount-row">
      <span>{text}</span>
      {guide ? <b className="ap-order-discount-guide">{guide}</b> : <b>- {formatAdAmount(amount)}</b>}
    </div>
  )
}
