/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */

/**
 * 商家端 APP · 自然流量权重分详情页。
 *
 * 使用真实门店与计分目录，只虚拟展示分数和派生排名；不使用配置分值、样例门店
 * 或虚构活动冒充业务资料，接口不可用时得分与排名仍显示 --。
 * 页面结构：
 *   1. 顶部总览卡：综合权重分 + 排名 + 排名变化趋势
 *   2. 计分项明细列表：按入口频道平铺对应自然流量目录，只展示名称、得分与商家说明
 */
import { useMemo } from 'react'
import { Spin } from 'antd'
import { useTranslation } from 'react-i18next'
import { ArrowDownOutlined, ArrowUpOutlined, DownOutlined, ShopOutlined } from '@ant-design/icons'
import { AppType } from '@mftb/contracts/recommendConstants'
import { merchantRankTrendText, useMerchantRankTrend } from '../TrafficSandbox/organic/display'
import {
  DEFAULT_ORGANIC_SCORE_RULES, isOrganicRuleVisible, normalizeOrganicRuleId,
  type OrganicScoreRule,
} from '../Recommend/organicTrafficConfig'
import { GROUP_BUY_ORGANIC_RULES } from '../Recommend/GroupBuyOrganicScoreConfig/catalog'
import { UI_TO_BACKEND_BRAND } from '../_shared/ad-promotion/gridConstants'
import { useMerchant } from './merchantContext'
import { readCurrentStore } from './MerchantStorePicker'
import { useMerchantAppScoreData } from './useMerchantAppScoreData'

/** 距离分依赖用户位置，只在商家详情隐藏，不改变算法计分目录 */
const USER_LOCATION_RULE_IDS = new Set(['PLT_01', 'GB_PLT_01'])
const LEGACY_HIDDEN_RULE_IDS = new Set(['COM_08', 'COM_11', 'PLT_02B', 'PLT_02C', 'PLT_02D', 'PLT_02E'])
const isActivityScoreRule = (id: string): boolean => id === 'STB_09' || id === 'GB_STB_05'

export default function MerchantWeightScore() {
  const { t } = useTranslation()
  const { channel, brand, store } = useMerchant()
  const currentStore = readCurrentStore() ?? store
  const storeCode = currentStore?.storeCode
  const storeBrand = currentStore?.brand
  const backendBrand = brand ? UI_TO_BACKEND_BRAND[brand] : undefined
  const storeReady = !!storeCode && !!backendBrand && (storeBrand ?? '').split(',').map(value => value.trim()).includes(backendBrand)
  const { snapshot, catalog, loading, failed, businessEnabled, message, retry } = useMerchantAppScoreData({
    channel, brand: backendBrand, storeCode, enabled: storeReady,
  })
  const score = snapshot.stores.find(item => item.storeCode === storeCode)
  const rankTrend = useMerchantRankTrend(`${backendBrand ?? ''}:${channel}:${storeCode ?? ''}:${score?.regionId ?? ''}`, score?.regionRank)
  const rules = useMemo(() => {
    const fallback = channel === 1 ? DEFAULT_ORGANIC_SCORE_RULES : GROUP_BUY_ORGANIC_RULES
    const currentCatalog = catalog.length > 0 ? catalog : fallback
    const appType = brand === 'mfood' ? AppType.MFOOD : brand === 'shanfeng' ? AppType.SHANFENG : undefined
    const items = currentCatalog.filter(rule => !USER_LOCATION_RULE_IDS.has(rule.id)
      && !LEGACY_HIDDEN_RULE_IDS.has(rule.id)
      && (channel !== 1 || isOrganicRuleVisible(rule.id, appType)))
    return [...items.filter(rule => !isActivityScoreRule(rule.id)),
      ...items.filter(rule => isActivityScoreRule(rule.id))]
  }, [channel, brand, catalog])
  const storeName = score?.storeName || currentStore?.storeName || t('merchantApp.noStore')

  if (!loading && !failed && !businessEnabled) {
    const businessName = channel === 2 ? '團購到店' : '外賣到家'
    return <div className="ap-body ap-ws-body">
      <div className="ap-ws-unavailable" role="status" aria-live="polite">
        <span className="ap-ws-unavailable-icon"><ShopOutlined /></span>
        <b>暫未開通{businessName}業務</b>
        <p>{message || `當前門店尚未開通${businessName}業務，因此暫無${businessName}權重分。開通後即可查看綜合得分、區域排名及計分項。`}</p>
      </div>
    </div>
  }

  return (
    <div className="ap-body ap-ws-body" aria-busy={loading}>
      {/* ── 顶部指标卡 ── */}
      <div className="ap-promo-account ap-promo-hero ap-ws-header-card">
        <div className="ap-ws-header-main">
          <div className="ap-ws-header-label" title={storeName}>
            {t('merchantApp.scoreForStore', { name: storeName })}
          </div>
          <div className={`ap-ws-header-score${score?.totalScore == null ? ' is-empty' : ''}`}>{score?.totalScore?.toFixed(2) ?? '--'}</div>
          <div className="ap-ws-header-tip">{t('merchantApp.exposureHint')}</div>
        </div>
        <div className="ap-ws-header-rank">
          <div className="ap-ws-header-rank-label">{t('merchantApp.regionRank')}</div>
          <div className={`ap-ws-header-rank-value${score?.regionRank == null ? ' is-empty' : ''}`}>{score?.regionRank ?? '--'}</div>
          {rankTrend != null && <div className={`ap-ws-header-trend${rankTrend < 0 ? ' is-down' : ''}`}>
            {rankTrend > 0 ? <ArrowUpOutlined /> : rankTrend < 0 ? <ArrowDownOutlined /> : null}
            {merchantRankTrendText(rankTrend)}
          </div>}
        </div>
      </div>

      {failed && <div className="ap-ws-config-note">
        <span>門店資料載入失敗，請重新載入。</span>
        <button type="button" className="ap-ws-reload" onClick={retry}>{t('merchantApp.retry')}</button>
      </div>}
      {loading && <div className="ap-ws-config-note"><Spin size="small" /> {t('merchantApp.loadingConfig')}</div>}
      {/* ── 计分项明细（平铺） ── */}
      <div className="ap-ws-rule-list">
        {rules.map(rule => <RuleRow key={rule.id} rule={rule} score={score?.rules.find(item => item.ruleCode === normalizeOrganicRuleId(rule.id))?.rawScore} />)}
      </div>
    </div>
  )
}

/** 单条计分项展示行：活动配置不等于商家已参与活动 */
function RuleRow({ rule, score }: { rule: OrganicScoreRule; score?: number | null }) {
  const { t } = useTranslation()
  const name = t(`merchantApp.rules.${rule.id}.name`, { defaultValue: rule.name })
  const description = t(`merchantApp.rules.${rule.id}.description`, { defaultValue: t('merchantApp.ruleDescription') })
  if (isActivityScoreRule(rule.id)) {
    return (
      <details className="ap-ws-rule-item ap-ws-activity-item">
        <summary className="ap-ws-activity-toggle">
          <span className="ap-ws-rule-name">{name}</span>
          <span className="ap-ws-activity-summary-right">
            <span className="ap-ws-activity-hint">{t('merchantApp.activityDetails')}</span>
            <span className={`ap-ws-rule-score${score == null ? ' ap-ws-rule-score--pending' : ''}`}><b>{score?.toFixed(2) ?? '--'}</b></span>
            <DownOutlined className="ap-ws-activity-caret" aria-hidden="true" />
          </span>
        </summary>
        <div className="ap-ws-rule-desc">{description}</div>
        <div className="ap-ws-activity-details">
          <div className="ap-ws-activity-list-head"><span>{t('merchantApp.participatingActivities')}</span><span>{t('merchantApp.activityScore')}</span></div>
          <div className="ap-ws-activity-empty">{t('merchantApp.activityRecordsPending')}</div>
        </div>
      </details>
    )
  }
  return (
    <div className="ap-ws-rule-item">
      <div className="ap-ws-rule-name-row">
        <span className="ap-ws-rule-name">{name}</span>
        <span className={`ap-ws-rule-score${score == null ? ' ap-ws-rule-score--pending' : ''}`}><b>{score?.toFixed(2) ?? '--'}</b></span>
      </div>
      <div className="ap-ws-rule-desc">{description}</div>
    </div>
  )
}
