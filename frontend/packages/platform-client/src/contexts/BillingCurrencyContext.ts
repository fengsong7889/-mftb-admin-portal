/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属专有软件组成部分，完整许可见仓库根目录 LICENSE。
 */
import { createContext } from 'react'
import type { BillingSnapshot, BillingCurrencySession } from './billingCurrencySession'
export interface BillingCurrencyValue extends BillingSnapshot {
  currencyCode: string | null
  switchTerritory: (code: string) => Promise<boolean>
  refresh: () => Promise<boolean>
  registerGuard: BillingCurrencySession['registerGuard']
  captureRequest: BillingCurrencySession['captureRequest']
}
export const BillingCurrencyContext = createContext<BillingCurrencyValue | null>(null)
