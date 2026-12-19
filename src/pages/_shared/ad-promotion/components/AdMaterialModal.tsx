/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
import { useState } from 'react'
import { Empty, Image, Modal, Segmented } from 'antd'
import { useTranslation } from 'react-i18next'
import type { AdDisplayConfig } from '@/api/adPromotion'
import { useAdDisplayImageUrl } from '../adDisplayAssets'
import { AlgorithmType } from '@mftb/contracts/recommendConstants'

/**
 * 广告素材弹窗：非新店广告展示「介绍图」，新店广告展示「介绍图 / 示例图」。
 * 仅展示已配置的图片，未配置的图片不生成页签或空白区域。
 */
export default function AdMaterialModal({ config, onClose }: { config: AdDisplayConfig | null; onClose: () => void }) {
  const { t } = useTranslation()
  const introUrl = useAdDisplayImageUrl(config?.introImg)
  const exampleUrl = useAdDisplayImageUrl(config?.algoType === AlgorithmType.NEW_STORE_AD ? config?.exampleImg : undefined)
  const [selection, setSelection] = useState<{ config: AdDisplayConfig; kind: 'intro' | 'example' } | null>(null)
  const [imageSize, setImageSize] = useState<{ url: string; width: number; height: number } | null>(null)
  const [failedUrl, setFailedUrl] = useState<string | null>(null)
  const hasIntro = !!config?.introImg
  const hasExample = config?.algoType === AlgorithmType.NEW_STORE_AD && !!config.exampleImg
  const activeKind = selection && selection.config === config ? selection.kind : hasIntro ? 'intro' : 'example'
  const imageUrl = activeKind === 'intro' ? introUrl : exampleUrl
  const label = t(activeKind === 'intro' ? 'recommend.adDisplay.introImgLabel' : 'recommend.adDisplay.exampleImgLabel')
  const size = imageSize?.url === imageUrl ? imageSize : null
  // 按真实图片比例收拢弹窗：竖图窄而居中，横图展开；浏览器视口通过 max-width/max-height 兜底。
  const width = size ? Math.max(360, Math.min(940, Math.round(Math.min(size.width, 540 * size.width / size.height) + 72))) : 520

  return (
    <Modal
      open={!!config}
      title={label}
      footer={null}
      onCancel={onClose}
      width={width}
      style={{ maxWidth: 'calc(100vw - 32px)' }}
      className="ad-material-viewer"
      centered
      destroyOnClose
    >
      {hasIntro && hasExample && <Segmented block className="ad-material-viewer__tabs" value={activeKind}
        options={[
          { value: 'intro', label: t('recommend.adDisplay.introImgLabel') },
          { value: 'example', label: t('recommend.adDisplay.exampleImgLabel') },
        ]} onChange={kind => { if (config) setSelection({ config, kind: kind === 'intro' ? 'intro' : 'example' }) }} />}
      {size && <div className="ad-material-viewer__caption">
        <span>{size.width} × {size.height}</span>
      </div>}
      {imageUrl && failedUrl !== imageUrl ? <div className="ad-material-viewer__frame">
        <Image key={imageUrl} src={imageUrl} alt={label} preview={{ mask: t('recommend.adDisplay.zoom') }}
          onLoad={event => {
            // antd Image 将此回调挂在外层容器，实际图片必须从事件来源读取。
            const image = event.target
            if (image instanceof HTMLImageElement && image.naturalWidth && image.naturalHeight) {
              setImageSize({ url: imageUrl, width: image.naturalWidth, height: image.naturalHeight })
            }
          }} onError={() => setFailedUrl(imageUrl)} />
      </div> : <div className="ad-material-viewer__empty">
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE}
          description={hasIntro || hasExample ? t('recommend.adDisplay.imageUnavailable') : t('recommend.adDisplay.materialEmpty')} />
      </div>}
      {imageUrl && failedUrl !== imageUrl && <div className="ad-material-viewer__hint">{t('recommend.adDisplay.zoomHint')}</div>}
    </Modal>
  )
}
