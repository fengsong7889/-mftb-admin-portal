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
 * 第二阶段：复用已授权的自然流量配置读取接口；商家评分结果接口尚未建设，
 * 不使用配置分值、样例榜单或虚构活动冒充实际结果，未生成的得分与排名显示 --。
 * 页面结构：
 *   1. 顶部总览卡：综合权重分 + 排名 + 排名变化趋势
 *   2. 计分项明细列表：按入口频道平铺对应自然流量目录，只展示名称、得分与商家说明
 */
import { useEffect, useMemo, useState } from 'react'
import { Spin } from 'antd'
import { useTranslation } from 'react-i18next'
import { DownOutlined } from '@ant-design/icons'
import { AppType, AlgorithmType, ServiceStatus } from '@mftb/contracts/recommendConstants'
import { fetchAdAlgorithms, type AdAlgorithm } from '@/api/adPromotion'
import { fetchOrganicScoreConfig } from '@/api/organicScore'
import { getSessionType } from '@/api/merchantAuth'
import {
  DEFAULT_ORGANIC_SCORE_RULES, isOrganicRuleVisible, normalizeOrganicRuleId,
  ScoreDimension, ScoreMode, type OrganicScoreRule,
} from '../Recommend/organicTrafficConfig'
import { GROUP_BUY_ORGANIC_RULES, mergeGroupBuyOrganicRules } from '../Recommend/GroupBuyOrganicScoreConfig/catalog'
import { UI_TO_BACKEND_BRAND } from '../_shared/ad-promotion/gridConstants'
import { useMerchant } from './merchantContext'
import { readCurrentStore } from './MerchantStorePicker'

type ConfigStatus = 'loading' | 'ready' | 'unavailable'
interface ConfigState { key: string; status: ConfigStatus; rules: OrganicScoreRule[] }

/** 距离分依赖用户位置，只在商家详情隐藏，不改变算法计分目录 */
const USER_LOCATION_RULE_IDS = new Set(['PLT_01', 'GB_PLT_01'])
const LEGACY_HIDDEN_RULE_IDS = new Set(['COM_08', 'COM_11', 'PLT_02B', 'PLT_02C', 'PLT_02D', 'PLT_02E'])
const isActivityScoreRule = (id: string): boolean => id === 'STB_09' || id === 'GB_STB_05'

/** 配置只是展示目录：只接受合法身份字段，不把配置分值作为商家实得分 */
async function loadDeliveryRules(): Promise<OrganicScoreRule[]> {
  const config = await fetchOrganicScoreConfig()
  if (!Array.isArray(config?.rules) || config.rules.length === 0) throw new Error('Unavailable configuration')
  const seen = new Set<string>()
  return config.rules.flatMap(rule => {
    const id = normalizeOrganicRuleId(rule?.ruleCode)
    if (!id || seen.has(id) || typeof rule.name !== 'string' || !rule.name.trim()
      || ![ScoreDimension.COMMERCIAL, ScoreDimension.STORE, ScoreDimension.PLATFORM].includes(rule.dimension)
      || typeof rule.mode !== 'number' || !Object.values(ScoreMode).includes(rule.mode)
      || ![ServiceStatus.ENABLED, ServiceStatus.DISABLED].includes(rule.status)) return []
    seen.add(id)
    return [{ id, name: rule.name, dimension: rule.dimension as ScoreDimension,
      mode: rule.mode as ScoreMode, status: rule.status as ServiceStatus,
      description: '', score: 0, builtin: rule.builtin === 1 }]
  })
}

/** 仅解析团购门店自然流量协议，商品算法与其他业务范围一律不进入此页 */
function groupBuyScoring(algo: AdAlgorithm): Record<string, unknown> | null {
  if (typeof algo.params !== 'string' || algo.params.length > 262144) return null
  try {
    const parsed: unknown = JSON.parse(algo.params)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
    const params = parsed as Record<string, unknown>
    if (params.schemaVersion !== 1 || params.targetType !== 1
      || !Array.isArray(params.applicableBusinessTypes)
      || params.applicableBusinessTypes.length !== 1 || params.applicableBusinessTypes[0] !== 2
      || !params.scoring || typeof params.scoring !== 'object' || Array.isArray(params.scoring)) return null
    return params.scoring as Record<string, unknown>
  } catch {
    return null
  }
}

export default function MerchantWeightScore() {
  const { t } = useTranslation()
  const { channel, brand, store } = useMerchant()
  const currentStore = readCurrentStore() ?? store
  const storeCode = currentStore?.storeCode
  const storeBrand = currentStore?.brand
  const backendBrand = brand ? UI_TO_BACKEND_BRAND[brand] : undefined
  const sessionType = getSessionType()
  const configKey = `${channel}:${backendBrand ?? ''}:${storeCode ?? ''}:${sessionType}`
  const [config, setConfig] = useState<ConfigState>({ key: '', status: 'loading', rules: [] })
  const [reload, setReload] = useState(0)

  useEffect(() => {
    let alive = true
    setConfig({ key: configKey, status: 'loading', rules: [] })
    const load = async () => {
      const brands = (storeBrand ?? '').split(',').map(value => value.trim())
      if (!storeCode || !backendBrand || !brands.includes(backendBrand)) throw new Error('Missing store context')
      if (channel === 1) {
        // 商家令牌的路径白名单不开放 /organic-score，不借用门户令牌或放宽权限。
        if (sessionType === 'merchant') throw new Error('Configuration is not available to merchant sessions')
        return loadDeliveryRules()
      }
      const result = await fetchAdAlgorithms({ page: 1, size: 200, algoType: AlgorithmType.ORGANIC_TRAFFIC,
        brand: backendBrand, businessType: 2, targetType: 1, status: ServiceStatus.ENABLED,
        storeCode, usage: 'sales' })
      if (!Array.isArray(result?.records) || result.total > result.records.length) throw new Error('Incomplete configuration')
      const candidates = result.records.filter(algo => algo.algoType === AlgorithmType.ORGANIC_TRAFFIC
        && algo.brand === backendBrand && algo.status === ServiceStatus.ENABLED)
        .map(groupBuyScoring).filter((value): value is Record<string, unknown> => value !== null)
      // 同一品牌存在多条算法时，未指定榜单口径不能随意挑第一条。
      if (candidates.length !== 1) throw new Error('Ambiguous or missing configuration')
      return mergeGroupBuyOrganicRules(candidates[0])
    }
    load().then(rules => {
      if (alive) setConfig({ key: configKey, status: 'ready', rules })
    }).catch(() => {
      if (alive) setConfig({ key: configKey, status: 'unavailable', rules: [] })
    })
    return () => { alive = false }
  }, [configKey, channel, backendBrand, storeCode, storeBrand, sessionType, reload])

  const loading = config.key !== configKey || config.status === 'loading'
  const rules = useMemo(() => {
    const fallback = channel === 1 ? DEFAULT_ORGANIC_SCORE_RULES : GROUP_BUY_ORGANIC_RULES
    const catalog = config.key === configKey && config.status === 'ready' ? config.rules : fallback
    const appType = brand === 'mfood' ? AppType.MFOOD : brand === 'shanfeng' ? AppType.SHANFENG : undefined
    const items = catalog.filter(rule => !USER_LOCATION_RULE_IDS.has(rule.id)
      && !LEGACY_HIDDEN_RULE_IDS.has(rule.id)
      && (channel !== 1 || isOrganicRuleVisible(rule.id, appType)))
    return [...items.filter(rule => !isActivityScoreRule(rule.id)),
      ...items.filter(rule => isActivityScoreRule(rule.id))]
  }, [channel, brand, config, configKey])
  const storeName = currentStore?.storeName || t('merchantApp.noStore')

  return (
    <div className="ap-body ap-ws-body" aria-busy={loading}>
      {/* ── 顶部指标卡 ── */}
      <div className="ap-ws-header-card">
        <div className="ap-ws-header-main">
          <div className="ap-ws-header-label" title={storeName}>
            {t('merchantApp.scoreForStore', { name: storeName })}
          </div>
          <div className="ap-ws-header-score">--</div>
          <div className="ap-ws-header-tip">{t('merchantApp.exposureHint')}</div>
        </div>
        <div className="ap-ws-header-rank">
          <div className="ap-ws-header-rank-label">{t('merchantApp.regionRank')}</div>
          <div className="ap-ws-header-rank-value">--</div>
          <div className="ap-ws-header-trend">{t('merchantApp.rankingPending')}</div>
        </div>
      </div>

      <div className="ap-ws-data-note" role="status">{t('merchantApp.resultsPending')}</div>
      {loading ? <div className="ap-ws-config-note"><Spin size="small" /> {t('merchantApp.loadingConfig')}</div>
        : config.status === 'unavailable' && (
          <div className="ap-ws-config-note">
            <span>{t('merchantApp.configUnavailable')}</span>
            <button type="button" className="ap-ws-reload" onClick={() => setReload(value => value + 1)}>{t('merchantApp.retry')}</button>
          </div>
        )}
      {/* ── 计分项明细（平铺） ── */}
      <div className="ap-ws-rule-list">
        {rules.map(rule => <RuleRow key={rule.id} rule={rule} />)}
      </div>

      {/* ── 底部说明 ── */}
      <div className="ap-ws-footer-note">
        {t('merchantApp.scoreNote')}
      </div>
    </div>
  )
}

/** 单条计分项展示行：活动配置不等于商家已参与活动 */
function RuleRow({ rule }: { rule: OrganicScoreRule }) {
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
            <span className="ap-ws-rule-score ap-ws-rule-score--pending"><b>--</b></span>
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
        <span className="ap-ws-rule-score ap-ws-rule-score--pending"><b>--</b></span>
      </div>
      <div className="ap-ws-rule-desc">{description}</div>
    </div>
  )
}
