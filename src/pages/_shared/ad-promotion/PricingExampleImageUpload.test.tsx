/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
import { fireEvent, render, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import PricingExampleImageUpload from './PricingExampleImageUpload'

const api = vi.hoisted(() => ({ uploadAdDisplayImage: vi.fn() }))

vi.mock('@/api/adPromotion', () => api)
vi.mock('./adDisplayAssets', () => ({
  useAdDisplayImageUrl: () => undefined,
}))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

describe('PricingExampleImageUpload', () => {
  it('上传成功后只把 object_key 回传给表单', async () => {
    api.uploadAdDisplayImage.mockResolvedValue({ objectKey: 'ad-display/example.png' })
    const onChange = vi.fn()
    const { container } = render(<PricingExampleImageUpload onChange={onChange} />)
    const input = container.querySelector('input[type="file"]')
    expect(input).not.toBeNull()

    fireEvent.change(input as HTMLInputElement, {
      target: { files: [new File(['image'], 'example.png', { type: 'image/png' })] },
    })

    await waitFor(() => expect(onChange).toHaveBeenCalledWith('ad-display/example.png'))
    expect(api.uploadAdDisplayImage).toHaveBeenCalledTimes(1)
  })
})
