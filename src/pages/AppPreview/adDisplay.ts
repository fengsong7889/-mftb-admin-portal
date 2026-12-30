/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */

import { useEffect, useState } from 'react'
import {
  fetchAdDisplayConfig,
  fetchAdDisplayConfigList,
  type AdDisplayConfig,
} from '@/api/adPromotion'

export type { AdDisplayConfig } from '@/api/adPromotion'

/** objectKey 由受控资产接口转成 objectURL 后再渲染，这里只保存业务配置 */
const configCache = new Map<string, AdDisplayConfig>()
const listCache = new Map<number, AdDisplayConfig[]>()
const configInflight = new Map<string, Promise<AdDisplayConfig | undefined>>()
const listInflight = new Map<number, Promise<AdDisplayConfig[]>>()

function cacheConfig(config: AdDisplayConfig | undefined) {
  if (!config?.algoType || !config.channel) return
  configCache.set(`${config.channel}:${config.algoType}:${config.brand ?? ''}`, config)
}

function loadConfig(channel: number, algoType: number, brand?: string | null): Promise<AdDisplayConfig | undefined> {
  const key = `${channel}:${algoType}:${brand ?? ''}`
  const cached = configCache.get(key)
  if (cached) return Promise.resolve(cached)
  const pending = configInflight.get(key)
  if (pending) return pending
  const task = fetchAdDisplayConfig(algoType, channel, brand)
    .then((config) => {
      cacheConfig(config)
      return config
    })
    .catch(() => undefined)
    .finally(() => { configInflight.delete(key) })
  configInflight.set(key, task)
  return task
}

function loadConfigList(channel: number, brand?: string | null): Promise<AdDisplayConfig[]> {
  const cached = listCache.get(channel)
  if (cached) return Promise.resolve(cached)
  const pending = listInflight.get(channel)
  if (pending) return pending
  const task = fetchAdDisplayConfigList(channel, brand)
    .then((list) => {
      const next = list ?? []
      listCache.set(channel, next)
      next.forEach(cacheConfig)
      return next
    })
    .catch(() => [])
    .finally(() => { listInflight.delete(channel) })
  listInflight.set(channel, task)
  return task
}

/** 读取单个广告类型的展示配置；未登记或加载失败时返回 undefined；enabled=false 时不触网（交付预览用） */
export function useAdDisplay(channel: number, algoType: number, brand?: string | null, enabled = true): AdDisplayConfig | undefined {
  const key = `${channel}:${algoType}:${brand ?? ''}`
  const [config, setConfig] = useState<AdDisplayConfig | undefined>(() => (enabled ? configCache.get(key) : undefined))

  useEffect(() => {
    if (!enabled) { setConfig(undefined); return }
    let alive = true
    const list = listCache.get(channel)
    setConfig(configCache.get(key) ?? list?.find((item) => item.algoType === algoType && (!brand || item.brand === brand || !item.brand)))
    loadConfig(channel, algoType, brand).then((next) => { if (alive) setConfig(next) })
    return () => { alive = false }
  }, [channel, algoType, brand, key, enabled])

  return config
}

/** 按频道一次拉取展示配置，供首页广告卡片批量消费；enabled=false 时完全不触网（交付预览用固定样例） */
export function useAdDisplayConfigs(channel: number, brand?: string | null, enabled = true): {
  configs: AdDisplayConfig[]
  loading: boolean
} {
  const [configs, setConfigs] = useState<AdDisplayConfig[]>(() => (enabled ? listCache.get(channel) ?? [] : []))
  const [loading, setLoading] = useState(() => enabled && !listCache.has(channel))

  useEffect(() => {
    if (!enabled) { setConfigs([]); setLoading(false); return }
    let alive = true
    const cached = listCache.get(channel)
    setConfigs(cached ?? [])
    setLoading(!cached)
    loadConfigList(channel, brand).then((next) => {
      if (!alive) return
      setConfigs(next)
      setLoading(false)
    })
    return () => { alive = false }
  }, [channel, brand, enabled])

  return { configs, loading }
}
