/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { useCallback, useEffect, useState } from 'react'
import type { MerchantStoreScoreSource } from '@mftb/contracts/merchantScore'
import { fetchMerchantStoreScoreSource } from '@/api/merchantScore'
import type { StoreItem } from '@/api/store'
import { DEFAULT_ORGANIC_SCORE_RULES, type OrganicScoreRule } from '@/pages/Recommend/organicTrafficConfig'
import { GROUP_BUY_ORGANIC_RULES, mergeGroupBuyOrganicRules } from '@/pages/Recommend/GroupBuyOrganicScoreConfig/catalog'
import { createMerchantScoreSnapshot, normalizeOrganicScoreConfig } from '@/pages/TrafficSandbox/organic/display'
import type { MerchantScoreSnapshot } from '@/pages/TrafficSandbox/organic/types'
import type { MerchantBusinessType } from './merchantPromotionContext'

interface MerchantPromotionScoreQuery {
  brand?: string
  /** PC 使用 businessType；APP 历史参数名 channel 继续兼容。 */
  businessType?: MerchantBusinessType
  channel?: MerchantBusinessType
  storeCode?: string
  enabled?: boolean
}

interface ScoreState {
  key: string
  loading: boolean
  failed: boolean
  businessEnabled: boolean
  message: string | null
  configAvailable: boolean
  catalog: OrganicScoreRule[]
  snapshot: MerchantScoreSnapshot
}

const emptySnapshot = (): MerchantScoreSnapshot => ({ dataMode: 'real-stores-virtual-score', observedAt: '', stores: [] })

function validateSource(source: MerchantStoreScoreSource, query: MerchantPromotionScoreQuery): StoreItem[] {
  if (!source || source.businessType !== query.businessType || source.brand !== query.brand || source.storeCode !== query.storeCode
    || typeof source.businessEnabled !== 'boolean' || !Array.isArray(source.stores) || source.stores.length > 20000
    || (source.businessEnabled && !source.stores.some(store => store.storeCode === query.storeCode))) {
    throw new Error('Invalid merchant score source')
  }
  const seen = new Set<number>()
  return source.stores.map(store => {
    if (!Number.isInteger(store.id) || store.id <= 0 || seen.has(store.id) || !store.storeCode || !store.storeName) {
      throw new Error('Invalid merchant score store')
    }
    seen.add(store.id)
    return { ...store, groupId: store.groupId ?? 0, groupCode: store.groupCode ?? '', groupName: store.groupName ?? '',
      brand: store.brand ?? '', region: store.region ?? null, businessStatus: store.businessStatus ?? undefined, mainPeriod: store.mainPeriod ?? null }
  })
}

/** APP 与 PC 共用同一权重分数据链路；业务类型由入口上下文写入，不接受页面自行切换。 */
export function useMerchantPromotionScore(query: MerchantPromotionScoreQuery) {
  const { brand, storeCode, enabled = true } = query
  const businessType = query.businessType ?? query.channel ?? 1
  const fallback = businessType === 2 ? GROUP_BUY_ORGANIC_RULES : DEFAULT_ORGANIC_SCORE_RULES
  const key = `${brand ?? ''}:${businessType}:${storeCode ?? ''}:${enabled}`
  const [revision, setRevision] = useState(0)
  const [state, setState] = useState<ScoreState>({ key: '', loading: true, failed: false, businessEnabled: true, message: null,
    configAvailable: false, catalog: [], snapshot: emptySnapshot() })

  useEffect(() => {
    let active = true
    const controller = new AbortController()
    setState({ key, loading: true, failed: false, businessEnabled: true, message: null, configAvailable: false, catalog: fallback, snapshot: emptySnapshot() })
    if (!enabled || !brand || !storeCode) {
      setState({ key, loading: false, failed: false, businessEnabled: true, message: null, configAvailable: false, catalog: fallback, snapshot: emptySnapshot() })
      return () => { active = false; controller.abort() }
    }
    void fetchMerchantStoreScoreSource({ businessType, brand, storeCode }, controller.signal).then(source => {
      if (!active) return
      const stores = validateSource(source, { brand, businessType, storeCode, enabled })
      if (!source.businessEnabled) {
        setState({ key, loading: false, failed: false, businessEnabled: false, message: source.message,
          configAvailable: false, catalog: fallback, snapshot: emptySnapshot() })
        return
      }
      let catalog = fallback
      let configAvailable = false
      if (businessType === 1 && source.config && Array.isArray(source.config.rules)) {
        const normalized = normalizeOrganicScoreConfig({ rules: source.config.rules.map(rule => ({
          ruleCode: rule.id, name: rule.name, dimension: rule.dimension, mode: rule.mode,
          status: rule.status, description: rule.description, builtin: rule.builtin,
        })) })
        if (normalized.length) { catalog = normalized; configAvailable = true }
      } else if (businessType === 2 && source.algorithm?.scoring && typeof source.algorithm.scoring === 'object') {
        catalog = mergeGroupBuyOrganicRules(source.algorithm.scoring)
        configAvailable = true
      }
      setState({ key, loading: false, failed: false, businessEnabled: true, message: null, configAvailable, catalog,
        snapshot: createMerchantScoreSnapshot(stores, catalog, brand, businessType) })
    }).catch(() => {
      if (active) setState({ key, loading: false, failed: true, businessEnabled: true, message: null,
        configAvailable: false, catalog: fallback, snapshot: emptySnapshot() })
    })
    return () => { active = false; controller.abort() }
  }, [brand, businessType, storeCode, enabled, key, revision, fallback])

  const retry = useCallback(() => setRevision(value => value + 1), [])
  const current = state.key === key ? state : { key, loading: true, failed: false, businessEnabled: true, message: null,
    configAvailable: false, catalog: fallback, snapshot: emptySnapshot() }
  return { ...current, retry }
}
