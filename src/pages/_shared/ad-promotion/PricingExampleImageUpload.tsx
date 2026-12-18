/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */

import { PlusOutlined } from '@ant-design/icons'
import { Upload } from 'antd'
import type { UploadProps } from 'antd'
import { useTranslation } from 'react-i18next'
import { uploadAdDisplayImage } from '@/api/adPromotion'
import { useAdDisplayImageUrl } from './adDisplayAssets'

interface PricingExampleImageUploadProps {
  value?: string | null
  onChange?: (value: string | null) => void
  disabled?: boolean
}

/** 定价活动示例图上传：与广告展示素材共用鉴权对象存储，业务表只存 object_key */
export default function PricingExampleImageUpload({
  value,
  onChange,
  disabled = false,
}: PricingExampleImageUploadProps) {
  const { t } = useTranslation()
  const previewUrl = useAdDisplayImageUrl(value)

  const handleUpload: UploadProps['customRequest'] = async options => {
    const file = options.file as File
    try {
      const { objectKey } = await uploadAdDisplayImage(file)
      onChange?.(objectKey)
      options.onSuccess?.({})
    } catch (error) {
      options.onError?.(error as Error)
    }
  }

  return (
    <Upload
      listType="picture-card"
      maxCount={1}
      accept="image/png,image/jpeg,image/webp,image/gif"
      disabled={disabled}
      customRequest={handleUpload}
      fileList={value
        ? [{ uid: 'pricing-example', name: t('recommend.adDisplay.exampleImgLabel'), status: 'done', url: previewUrl }]
        : []}
      onRemove={() => {
        onChange?.(null)
        return true
      }}
    >
      {!value && (
        <div>
          <PlusOutlined />
          <div style={{ marginTop: 8 }}>{t('recommend.adDisplay.upload')}</div>
        </div>
      )}
    </Upload>
  )
}
