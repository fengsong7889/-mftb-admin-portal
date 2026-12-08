/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */

import { useEffect, useState } from 'react'
import { Button, Tabs } from 'antd'
import { ApartmentOutlined, ArrowLeftOutlined, DeploymentUnitOutlined } from '@ant-design/icons'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import AlgorithmFlow from '../AlgorithmFlow'
import ProductArchitecture from './ProductArchitecture'
import './index.css'

const PANORAMA_VIEW = {
  ARCHITECTURE: 'architecture',
  FLOW: 'flow',
} as const

type PanoramaView = typeof PANORAMA_VIEW[keyof typeof PANORAMA_VIEW]

/** 架构与流程共用页面壳；流程在首次访问后保持挂载，避免切页签丢失未保存编辑。 */
export default function BusinessPanorama() {
  const navigate = useNavigate()
  const { t } = useTranslation()
  const [searchParams, setSearchParams] = useSearchParams()
  const currentView: PanoramaView = searchParams.get('view') === PANORAMA_VIEW.ARCHITECTURE
    ? PANORAMA_VIEW.ARCHITECTURE
    : PANORAMA_VIEW.FLOW
  const fromDashboard = searchParams.get('from') === 'dashboard'
  const [flowVisited, setFlowVisited] = useState(currentView === PANORAMA_VIEW.FLOW)

  useEffect(() => {
    if (currentView === PANORAMA_VIEW.FLOW) setFlowVisited(true)
  }, [currentView])

  const handleViewChange = (view: string) => {
    const next = new URLSearchParams(searchParams)
    next.set('view', view)
    if (view === PANORAMA_VIEW.FLOW) setFlowVisited(true)
    setSearchParams(next)
  }

  const handleBack = () => {
    navigate(fromDashboard ? '/promotion-dashboard' : '/promotion-algorithm')
  }

  return (
    <div className="content-area business-panorama">
      {/* 头部卡片：独立一层，只放返回按钮与标题（对齐「销售定价」的标题卡） */}
      <header className="business-panorama__header">
        {/* 页面头部规范：橙色渐变动画条 + 橙色返回主按钮 + 分隔线 + 蓝色标题 */}
        <div style={{
          height: 3, background: 'linear-gradient(90deg, #E8720C, #F59432, #FFB347, #F59432, #E8720C)',
          backgroundSize: '200% 100%', animation: 'headerGradientShift 4s ease infinite',
        }} />
        <div className="business-panorama__header-row">
          <Button type="primary" icon={<ArrowLeftOutlined />} onClick={handleBack}
            style={{
              backgroundColor: 'var(--brand)', borderColor: 'var(--brand)',
              borderRadius: 8, height: 36, padding: '0 16px',
              boxShadow: '0 2px 6px rgba(232,114,12,0.25)',
            }}>
            {fromDashboard ? t('recommend.panoramaBackDashboard') : t('recommend.panoramaBackAlgorithm')}
          </Button>
          <div className="business-panorama__divider" />
          <div className="business-panorama__heading">
            <h2>{t('recommend.panoramaTitle')}</h2>
            <p>{t('recommend.panoramaSubtitle')}</p>
          </div>
        </div>
      </header>

      {/* 内容容器：页签与页签内容同属这一层，与头部卡片在视觉上分离 */}
      <section className="business-panorama__body">
        <Tabs
          className="business-panorama__tabs"
          activeKey={currentView}
          onChange={handleViewChange}
          items={[
            { key: PANORAMA_VIEW.ARCHITECTURE, label: <span><DeploymentUnitOutlined /> {t('recommend.panoramaTabArchitecture')}</span> },
            { key: PANORAMA_VIEW.FLOW, label: <span><ApartmentOutlined /> {t('recommend.panoramaTabFlow')}</span> },
          ]}
        />

        <div
          className="business-panorama__view"
          style={{ display: currentView === PANORAMA_VIEW.ARCHITECTURE ? 'block' : 'none' }}
        >
          <ProductArchitecture />
        </div>

        {(flowVisited || currentView === PANORAMA_VIEW.FLOW) && (
          <div
            className="business-panorama__view business-panorama__view--flow"
            style={{ display: currentView === PANORAMA_VIEW.FLOW ? 'block' : 'none' }}
          >
            <AlgorithmFlow embedded />
          </div>
        )}
      </section>
    </div>
  )
}
