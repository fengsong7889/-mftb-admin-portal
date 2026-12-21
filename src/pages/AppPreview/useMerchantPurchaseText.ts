/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { useTranslation } from 'react-i18next'
import { MERCHANT_PURCHASE_KEYS, MERCHANT_PURCHASE_TEXT } from './adCatalog'

/** 使用默认命名空间的完整键，避免购买页自身的 namespace 改变闭环文案。 */
export function useMerchantPurchaseText(): Record<keyof typeof MERCHANT_PURCHASE_TEXT, string> {
  const { t } = useTranslation()
  const text = (key: keyof typeof MERCHANT_PURCHASE_TEXT) =>
    t(MERCHANT_PURCHASE_KEYS[key], { defaultValue: MERCHANT_PURCHASE_TEXT[key] })
  return {
    confirmOrder: text('confirmOrder'), confirmPurchase: text('confirmPurchase'),
    preparing: text('preparing'), submitting: text('submitting'), success: text('success'),
    viewOrder: text('viewOrder'), continuePurchase: text('continuePurchase'),
    otherPromotions: text('otherPromotions'),
  }
}
