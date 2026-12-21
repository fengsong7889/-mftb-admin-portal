/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属专有软件组成部分，完整许可见仓库根目录 LICENSE。
 */
import type { CurrencyMetadata, MoneyView } from '@mftb/contracts/money'

/** 本域显式金额契约校验；跨币种/数值型/指数形式不得进入新页面。 */
export function parseMoneyView(value: unknown, expectedCurrencyCode: string): MoneyView {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('MONEY_VIEW_INVALID')
  const money = value as Record<string, unknown>
  if (!/^[A-Z]{3}$/.test(expectedCurrencyCode) || money.currencyCode !== expectedCurrencyCode || !money.amounts
    || typeof money.amounts !== 'object' || Array.isArray(money.amounts)) throw new Error('MONEY_VIEW_INVALID')
  for (const amount of Object.values(money.amounts)) {
    if (amount !== null && (typeof amount !== 'string' || !/^-?(0|[1-9]\d*)\.\d{2}$/.test(amount))) throw new Error('MONEY_VIEW_INVALID')
  }
  return value as MoneyView
}

/** 定点字符串转最小单位；不舍入、不接受科学计数法和超过精度的金额。 */
export function moneyToMinor(amount: string, minorUnit = 2): bigint {
  if (!Number.isInteger(minorUnit) || minorUnit < 0 || minorUnit > 3) throw new Error('CURRENCY_PRECISION_INVALID')
  const match = /^(-?)(0|[1-9]\d*)(?:\.(\d+))?$/.exec(amount)
  if (!match || (match[3]?.length ?? 0) > minorUnit) throw new Error('AMOUNT_SCALE_INVALID')
  const fraction = (match[3] ?? '').padEnd(minorUnit, '0')
  const value = BigInt(match[2]) * 10n ** BigInt(minorUnit) + BigInt(fraction || '0')
  return match[1] ? -value : value
}
export function minorToMoney(value: bigint, minorUnit = 2): string {
  if (!Number.isInteger(minorUnit) || minorUnit < 0 || minorUnit > 3) throw new Error('CURRENCY_PRECISION_INVALID')
  const scale = 10n ** BigInt(minorUnit)
  const positive = value < 0n ? -value : value
  return `${value < 0n ? '-' : ''}${positive / scale}${minorUnit ? `.${String(positive % scale).padStart(minorUnit, '0')}` : ''}`
}
export function addMoneyAmounts(amounts: readonly string[], minorUnit = 2): string {
  return minorToMoney(amounts.reduce((sum, amount) => sum + moneyToMinor(amount, minorUnit), 0n), minorUnit)
}
/** Intl 只决定分组/数字格式，金额不经过 Number，币种和符号只取真实元数据。 */
export function formatMoney(amount: string | null | undefined, currency: CurrencyMetadata | null | undefined,
  locale = 'en', display: 'currency' | 'numberOnly' | 'iso' = 'currency'): string {
  if (!currency || currency.minorUnit !== 2 || amount == null) return '--'
  try {
    const minor = moneyToMinor(amount, currency.minorUnit)
    const positive = minor < 0n ? -minor : minor
    const scale = 10n ** BigInt(currency.minorUnit)
    const whole = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(positive / scale)
    const parts = new Intl.NumberFormat(locale).formatToParts(-1.1)
    const separator = parts.find(part => part.type === 'decimal')?.value ?? '.'
    const minus = minor < 0n ? (parts.find(part => part.type === 'minusSign')?.value ?? '-') : ''
    const fraction = new Intl.NumberFormat(locale, { useGrouping: false, minimumIntegerDigits: currency.minorUnit })
      .format(positive % scale)
    const number = `${minus}${whole}${separator}${fraction}`
    return display === 'numberOnly' ? number : `${display === 'iso' ? currency.currencyCode : currency.symbol} ${number}`
  } catch { return '--' }
}
