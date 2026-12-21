/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属专有软件组成部分，完整许可见仓库根目录 LICENSE。
 */
import { useContext } from 'react'
import { BillingCurrencyContext } from './BillingCurrencyContext'
export function useBillingCurrency() {
  const context = useContext(BillingCurrencyContext)
  if (!context) throw new Error('BillingCurrencyProvider is required')
  return context
}
