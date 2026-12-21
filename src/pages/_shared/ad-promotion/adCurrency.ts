/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属作者个人所有的专有软件，完整许可见仓库根目录 LICENSE。
 */

/** 广告与推广金默认币种：不随语言或地区切换，不进行汇率换算。 */
export const AD_CURRENCY = 'MOP' as const

/** 仅格式化展示；未取得或无效的金额不得伪装成零余额。 */
export function formatAdAmount(value: number | string | null | undefined): string {
  if (value == null || value === '') return '--'
  const amount = Number(value)
  if (!Number.isFinite(amount)) return '--'
  return `${AD_CURRENCY} ${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}
