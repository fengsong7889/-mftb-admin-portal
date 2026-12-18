/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import AdExampleBanner from './AdExampleBanner'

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
  beforeEach(() => {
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
})
