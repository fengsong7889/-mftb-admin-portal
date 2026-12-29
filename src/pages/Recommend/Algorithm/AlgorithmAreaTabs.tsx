/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import type { ReactNode } from 'react'
import { Tabs } from 'antd'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'

/** 算法库顶层领域导航：业务能力与通用能力是两个并列维度，通用能力不是第三种业务。 */
export default function AlgorithmAreaTabs({ children }: { children?: ReactNode }) {
  const navigate = useNavigate()
  const { t } = useTranslation()
  const [params] = useSearchParams()
  const area = params.get('area') === 'general' || params.get('area') === 'similar' ? 'general' : 'business'
  const tab = params.get('tab') === 'groupBuy' ? 'groupBuy' : 'delivery'
  const onChange = (key: string) => {
    if (key === 'general') navigate('/promotion-algorithm?area=general')
    else navigate(`/promotion-algorithm?area=business&tab=${tab}`)
  }
  return <Tabs className="algorithm-area-tabs" activeKey={area} onChange={onChange}
    onTabClick={key => { if (key === area) onChange(key) }} items={[
    { key: 'business', label: t('algorithm.businessGroup', { defaultValue: '业务能力' }), children },
    { key: 'general', label: t('algorithm.capabilityGroup', { defaultValue: '通用能力' }) },
  ]} />
}
