/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
import { useState } from 'react'
import { Empty } from 'antd'
import { useTranslation } from 'react-i18next'
import { readCurrentStore } from './MerchantStorePicker'

import type { MerchantScreen, MobileNavApi } from './nav'

/** 系统活动目录没有品牌、商户报名或审批信息，不能套用为商家端真实平台活动。 */
type ActivityBrand = 'mFood' | 'flashBee' | 'other'
const BRAND_TABS: { key: ActivityBrand; label: string }[] = [
  { key: 'mFood', label: 'mFood' }, { key: 'flashBee', label: '閃蜂' }, { key: 'other', label: '其他' },
]

export default function MerchantPlatformActivities(_props: { nav: MobileNavApi<MerchantScreen> }) {
  const { t } = useTranslation()
  const codes = (readCurrentStore()?.brand ?? '').split(',').map(value => value.trim()).filter(Boolean)
  const allowed = BRAND_TABS.filter(tab => tab.key === 'other'
    ? codes.some(code => code !== 'mFood' && code !== 'flashBee') : codes.includes(tab.key))
  const [brand, setBrand] = useState<ActivityBrand>(allowed[0]?.key ?? 'other')
  const activeBrand = allowed.some(tab => tab.key === brand) ? brand : allowed[0]?.key ?? 'other'

  return (
    <div className="ap-screen ap-platform-screen ap-screen--dialog-host">
      <div className="ap-platform-tabs-wrap">
        <div className="ap-brandbar ap-platform-tabs" role="tablist" aria-label={t('merchantApp.activityBrand')}>
          {BRAND_TABS.map(tab => {
            const available = allowed.some(option => option.key === tab.key)
            return <button type="button" key={tab.key} role="tab" aria-selected={activeBrand === tab.key && available}
              disabled={!available} className={`ap-brandbar-item${activeBrand === tab.key && available ? ' is-active' : ''}${!available ? ' is-disabled' : ''}`}
              onClick={() => setBrand(tab.key)}>{tab.key === 'other' ? t('merchantApp.otherBrand') : tab.label}</button>
          })}
        </div>
      </div>
      <div className="ap-body ap-platform-body">
        <div className="ap-platform-summary">
          <div className="ap-platform-summary-label">{t('merchantApp.participatingActivities')}</div>
          <div className="ap-platform-summary-line">
            <span>{t('merchantApp.registeredCount', { countText: '--' })}</span>
            <button type="button" disabled>{t('merchantApp.viewActivities')}</button>
          </div>
        </div>
        <div className="ap-ws-data-note" role="status">{t('merchantApp.activitiesUnavailable')}</div>
        <div className="ap-platform-empty"><Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('merchantApp.activityRecordsPending')} /></div>
      </div>
    </div>
  )
}

/** 活动详情及报名确认：独立屏，不用弹窗承载新增、编辑或详情页。 */
export function MerchantPlatformActivityDetail(_props: { activityId: string; enroll?: boolean }) {
  const { t } = useTranslation()
  return (
    <div className="ap-screen ap-platform-screen">
      <div className="ap-body ap-platform-body">
        <div className="ap-ws-data-note" role="status">{t('merchantApp.activitiesUnavailable')}</div>
        <div className="ap-platform-empty"><Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('merchantApp.activityRecordsPending')} /></div>
      </div>
      <div className="ap-account-footer"><button type="button" className="ap-account-primary" disabled>{t('merchantApp.enrollmentUnavailable')}</button></div>
    </div>
  )
}
