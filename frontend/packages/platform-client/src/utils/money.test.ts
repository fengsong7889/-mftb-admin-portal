/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属专有软件组成部分，完整许可见仓库根目录 LICENSE。
 */
import { describe, it, expect } from 'vitest'
import type { CurrencyMetadata } from '@mftb/contracts/money'
import { moneyToMinor, minorToMoney, addMoneyAmounts, formatMoney } from './money'
const currency = (code: string, symbol: string): CurrencyMetadata => ({ currencyCode: code, nameZh: code, nameEn: code, symbol, minorUnit: 2, enabled: true, version: 0 })

describe('定点金额契约', () => {
  it('保留超出 Number 安全整数范围的分位并精确合计', () => {
    expect(addMoneyAmounts(['9007199254740993.01', '0.09'])).toBe('9007199254740993.10')
    expect(minorToMoney(moneyToMinor('-0.01'))).toBe('-0.01')
    expect(addMoneyAmounts(['0.10', '0.20'])).toBe('0.30')
  })
  it.each(['1.001', '1e2', 'NaN', 'Infinity', '01.00', '', ' 1.00', '1.'])('拒绝非法金额 %s，不悄悄舍入', value => {
    expect(() => moneyToMinor(value)).toThrow('AMOUNT_SCALE_INVALID')
  })
  it('CN/MO/US 按传入的真实元数据呈现，语言只改数字格式', () => {
    expect(formatMoney('100.00', currency('CNY', '￥'), 'en')).toBe('￥ 100.00')
    expect(formatMoney('100.00', currency('MOP', 'MOP'), 'zh-CN')).toBe('MOP 100.00')
    expect(formatMoney('100.00', currency('USD', '$'), 'zh-TW')).toBe('$ 100.00')
    expect(formatMoney('100.00', currency('USD', '$'), 'en', 'iso')).toBe('USD 100.00')
  })
  it('APP 推广金仅数字，其他金额仍保留币种，未知币种与缺金额显示 --', () => {
    expect(formatMoney('9998.20', currency('MOP', 'MOP'), 'en', 'numberOnly')).toBe('9,998.20')
    expect(formatMoney('9998.20', currency('MOP', 'MOP'), 'en')).toBe('MOP 9,998.20')
    expect(formatMoney('100.00', null)).toBe('--')
    expect(formatMoney(null, currency('MOP', 'MOP'))).toBe('--')
    expect(formatMoney('1.001', currency('MOP', 'MOP'))).toBe('--')
  })
})
