/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属专有软件组成部分，完整许可见仓库根目录 LICENSE。
 */
import type { CurrencyMetadata } from '@mftb/contracts/money'
import { formatMoney } from '@/utils/money'
import { useTranslation } from 'react-i18next'

/** numberOnly 只用于方案指定的 APP 推广金余额/流水，不改变真实币种。 */
export default function MoneyAmount({ amount, currency, display = 'currency' }: {
  amount: string | null | undefined
  currency: CurrencyMetadata | null | undefined
  display?: 'currency' | 'numberOnly' | 'iso'
}) {
  const { i18n } = useTranslation()
  return <span data-currency-code={currency?.currencyCode}>{formatMoney(amount, currency, i18n.language, display)}</span>
}
