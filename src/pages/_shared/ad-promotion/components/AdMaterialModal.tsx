/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
import { Image, Modal } from 'antd'
import { useTranslation } from 'react-i18next'
import type { AdDisplayConfig } from '@/api/adPromotion'
import { useAdDisplayImageUrl } from '../adDisplayAssets'
import { AlgorithmType } from '@mftb/contracts/recommendConstants'

/**
 * 广告素材弹窗：非新店广告展示「介绍图」，新店广告展示「介绍图 / 示例图」。
 * 未配置的那一张显示「未配置」，不留空白区域。
 */
export default function AdMaterialModal({ config, onClose }: { config: AdDisplayConfig | null; onClose: () => void }) {
  const { t } = useTranslation()
  const introUrl = useAdDisplayImageUrl(config?.introImg)
  const exampleUrl = useAdDisplayImageUrl(config?.algoType === AlgorithmType.NEW_STORE_AD ? config?.exampleImg : undefined)

  return (
    <Modal
      open={!!config}
      title={t('recommend.adDisplay.materialTitle')}
      footer={null}
      onCancel={onClose}
      width={760}
      destroyOnClose
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
        <MaterialRow
          label={t('recommend.adDisplay.introImgLabel')}
          hint={t('recommend.adDisplay.introImgHint')}
          url={introUrl}
          empty={t('recommend.adDisplay.materialEmpty')}
        />
        {config?.algoType === AlgorithmType.NEW_STORE_AD && (
          <MaterialRow
            label={t('recommend.adDisplay.exampleImgLabel')}
            hint={t('recommend.adDisplay.exampleImgHint')}
            url={exampleUrl}
            empty={t('recommend.adDisplay.materialEmpty')}
          />
        )}
      </div>
    </Modal>
  )
}

function MaterialRow({ label, hint, url, empty }: { label: string; hint: string; url?: string; empty: string }) {
  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, marginBottom: 8 }}>
        <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-1)' }}>{label}</span>
        <span style={{ fontSize: 12, color: 'var(--text-3)' }}>{hint}</span>
      </div>
      {url ? (
        <div style={{ borderRadius: 8, overflow: 'hidden', border: '1px solid var(--border-2)', background: 'var(--surface-1)' }}>
          <Image src={url} alt={label} style={{ width: '100%', maxHeight: 320, objectFit: 'contain' }} />
        </div>
      ) : (
        <div
          style={{
            height: 96,
            borderRadius: 8,
            border: '1px dashed var(--border-2)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: 12,
            color: 'var(--text-4)',
          }}
        >
          {empty}
        </div>
      )}
    </div>
  )
}
