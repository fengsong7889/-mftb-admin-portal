/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import AdExampleBanner, { MerchantAdChoice, MerchantAdPreview } from './AdExampleBanner'
import i18n from '@/i18n'

const state = vi.hoisted(() => ({
  display: { exampleImg: 'ad-default.png' as string | null | undefined },
}))

vi.mock('./adDisplay', () => ({
  useAdDisplay: () => state.display,
}))

vi.mock('../_shared/ad-promotion/adDisplayAssets', () => ({
  useAdDisplayImageUrl: (key?: string | null) => key ? `blob:${key}` : undefined,
}))

describe('AdExampleBanner', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('zh-TW')
    state.display = { exampleImg: 'ad-default.png' }
  })

  it('定价示例图优先于广告级示例图', () => {
    render(<AdExampleBanner channel={1} algoType={3} exampleImg="pricing.png" />)
    expect(screen.getByRole('img', { name: '活動示例圖' })).toHaveAttribute('src', 'blob:pricing.png')
  })

  it('定价未配置示例图时回退广告级示例图', () => {
    render(<AdExampleBanner channel={1} algoType={3} exampleImg={null} />)
    expect(screen.getByRole('img', { name: '活動示例圖' })).toHaveAttribute('src', 'blob:ad-default.png')
  })

  it('两级都未配置时不渲染占位', () => {
    state.display = { exampleImg: null }
    const { container } = render(<AdExampleBanner channel={1} algoType={3} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('商家端广告预览保留定价编号末四位，不回显完整编号', () => {
    const { container } = render(<MerchantAdPreview channel={1} algoType={3} name="冬季推廣"
      pricingNo="PRIVATE_PRICING_4321" businessChannel="美食外賣" />)
    expect(screen.getByText('冬季推廣')).toBeInTheDocument()
    expect(screen.getByText('美食外賣')).toBeInTheDocument()
    expect(container).not.toHaveTextContent('PRIVATE_PRICING_4321')
    expect(container).toHaveTextContent('（PR4321）')
    expect(container.querySelector('[title*="PRIVATE"], [aria-label*="PRIVATE"]')).toBeNull()
  })

  it('商家端推广选择保留编号末四位，即使传入完整编号也只展示末四位', () => {
    const { container } = render(<MerchantAdChoice name="冬季推廣" idSuffix="PRIVATE_PRICING_4321" businessChannel="美食外賣" selected />)
    expect(screen.getByText('冬季推廣')).toBeInTheDocument()
    expect(screen.getByText('已選')).toBeInTheDocument()
    expect(container).toHaveTextContent('（PR4321）')
    expect(container).not.toHaveTextContent('PRIVATE_PRICING_4321')
    expect(container.querySelector('[title*="PRIVATE"], [aria-label*="PRIVATE"]')).toBeNull()
  })
})
