/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { Button, Space } from 'antd'
import { AppstoreOutlined, ApartmentOutlined } from '@ant-design/icons'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'

/** 算法库公共页头：业务配置与通用能力切换时保持同一视觉与操作入口。 */
export default function AlgorithmLibraryHeader() {
  const navigate = useNavigate()
  const { t } = useTranslation()
  return <div style={{
    position: 'relative', background: 'var(--surface-2)', marginBottom: 16,
    borderRadius: 12, boxShadow: '0 2px 12px rgba(0,0,0,0.06)',
    overflow: 'hidden',
  }}>
    <div style={{
      height: 3, background: 'linear-gradient(90deg, #E8720C, #F59432, #FFB347, #F59432, #E8720C)',
      backgroundSize: '200% 100%', animation: 'headerGradientShift 4s ease infinite',
    }} />
    <div style={{
      padding: '16px 24px', display: 'flex', alignItems: 'center',
      justifyContent: 'space-between', animation: 'headerFadeSlideIn 0.5s ease',
    }}>
      <div>
        <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: 'var(--info)' }}>
          <AppstoreOutlined style={{ marginRight: 8 }} />
          {t('algorithm.algorithmLibrary')}
        </h2>
        <p style={{ margin: '6px 0 0', color: 'var(--text-3)', fontSize: 12 }}>
          {t('algorithm.algorithmLibraryDesc')}
        </p>
      </div>
      <Space>
        <Button icon={<ApartmentOutlined />}
          onClick={() => navigate('/promotion-algorithm-flow?view=flow&from=algorithm')}
        >{t('recommend.panoramaEntry')}</Button></Space>
    </div>
  </div>
}
