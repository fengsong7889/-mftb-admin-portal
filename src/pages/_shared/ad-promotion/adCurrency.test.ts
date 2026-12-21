/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属作者个人所有的专有软件，完整许可见仓库根目录 LICENSE。
 */
import { describe, expect, it } from 'vitest'
import ts from 'typescript'
import { AD_CURRENCY, formatAdAmount } from './adCurrency'
import zhTW from '@/i18n/locales/zh-TW.json'
import zhCN from '@/i18n/locales/zh-CN.json'
import en from '@/i18n/locales/en.json'

// 只查可展示的文字节点，不能把模板插值、正则中的 $ 当成币种；自动涵盖以后新增广告页。
const sources = import.meta.glob<string>([
  '/src/pages/{AdSales,PromotionSalesConfig,PromotionOrderManage,PromotionOrderManageStandalone,OrderDetail,AccountBalance}/**/*.{ts,tsx}',
  '/src/pages/_shared/{ad-promotion,promotion-order}/**/*.{ts,tsx}',
  '/src/pages/AppPreview/Merchant*.tsx',
  '/src/pages/Recommend/WaterfallAdd/SkinTemplatePreview.tsx',
  '!/src/pages/**/*.{test,spec}.{ts,tsx}',
], { query: '?raw', import: 'default', eager: true })

function foreignCurrencyTexts(source: string): string[] {
  const tree = ts.createSourceFile('page.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const result: string[] = []
  const visit = (node: ts.Node) => {
    if ((ts.isJsxText(node) || ts.isStringLiteralLike(node) || ts.isTemplateHead(node)
      || ts.isTemplateMiddle(node) || ts.isTemplateTail(node))
      && /[$¥￥€£]|\b(?:USD|HKD|CNY|RMB)\b/.test(node.text)) result.push(node.text.trim())
    ts.forEachChild(node, visit)
  }
  visit(tree)
  return result
}

describe('广告与推广金币种规范', () => {
  it('默认 MOP，保留金额分位及千分位，不依赖系统语言/地区', () => {
    expect(AD_CURRENCY).toBe('MOP')
    expect(formatAdAmount(9998.2)).toBe('MOP 9,998.20')
    expect(formatAdAmount('187.50')).toBe('MOP 187.50')
    expect(formatAdAmount(0)).toBe('MOP 0.00')
    expect(formatAdAmount(-20.25)).toBe('MOP -20.25')
  })
  it.each([null, undefined, '', NaN, Infinity, 'invalid'])('无效金额 %s 显示未知，不伪造余额', value => {
    expect(formatAdAmount(value)).toBe('--')
  })
  it('繁简结算名称统一，时段推荐和商户首页复用相同口径', () => {
    expect(zhTW.adSales.promoBalance).toBe('虛擬推廣金總額(含贈送)')
    expect(zhCN.adSales.promoBalance).toBe('虚拟推广金总额(含赠送)')
    expect(zhTW.merchantApp.timeSlotPromoBalance).toBe(zhTW.adSales.promoBalance)
    expect(zhTW.merchantApp.virtualBalance).toBe(zhTW.adSales.promoBalance)
  })
  it('广告结算与抵扣的翻译文案不残留其它币种', () => {
    for (const locale of [zhTW, zhCN, en]) {
      expect(JSON.stringify(locale.adSales)).not.toMatch(/[$¥￥€£]/)
      expect(locale.recommend.popularSkin.giftCashValueHint).toContain('MOP')
    }
  })
  it('扫描器能检出 JSX 与模板金额，不误报插值和正则', () => {
    expect(foreignCurrencyTexts('const x = <b>$20</b>; const y = `$${balance}`')).toHaveLength(2)
    expect(foreignCurrencyTexts('const x = `MOP ${balance}`; const y = /end$/')).toEqual([])
  })
  it('购买、支付、订单与推广金账户的全部展示文字均无其它币种', () => {
    expect(Object.keys(sources).length).toBeGreaterThan(30)
    const violations = Object.entries(sources).flatMap(([file, source]) =>
      foreignCurrencyTexts(source).map(text => `${file}: ${text}`))
    expect(violations).toEqual([])
  })
})
