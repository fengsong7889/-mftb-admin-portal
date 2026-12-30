/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属「MFTB 企业一体化管理平台软件」专有代码，完整许可见根目录 LICENSE。
 */
import { useEffect, useState } from 'react'
import { fetchAdDisplayAsset } from '@/api/adPromotion'

/**
 * 广告展示图（封面/介绍/示例）的可渲染地址缓存。
 *
 * 后端资产接口需要登录鉴权，`<img src>` 带不了 Authorization 头，因此统一在这里
 * 拉 blob → objectURL；模块级缓存让同一张图在多个菜单/多张卡片之间只请求一次。
 * objectURL 不主动回收（营销素材数量有限，换取跨菜单复用不闪烁）。
 */

/** objectKey → 已解析的 objectURL */
const urlCache = new Map<string, string>()

/** objectKey → 进行中的请求（并发去重，避免同图重复下载） */
const inflight = new Map<string, Promise<string | null>>()

function load(objectKey: string): Promise<string | null> {
  const cached = urlCache.get(objectKey)
  if (cached) return Promise.resolve(cached)
  const pending = inflight.get(objectKey)
  if (pending) return pending
  const task = fetchAdDisplayAsset(objectKey)
    .then(blob => {
      const url = URL.createObjectURL(blob)
      urlCache.set(objectKey, url)
      return url
    })
    .catch(() => null)
    .finally(() => { inflight.delete(objectKey) })
  inflight.set(objectKey, task)
  return task
}

/** 取展示图的可渲染地址；未配置或加载失败返回 undefined（调用方回落渐变底/不渲染入口） */
export function useAdDisplayImageUrl(objectKey?: string | null): string | undefined {
  const initialKey = objectKey ?? null
  const inlineUrl = objectKey?.startsWith('data:image/') ? objectKey : undefined
  const [resolved, setResolved] = useState<{ key: string | null; url?: string }>(() => ({
    key: initialKey,
    url: inlineUrl ?? (initialKey ? urlCache.get(initialKey) : undefined),
  }))

  useEffect(() => {
    let cancelled = false
    if (!objectKey) {
      setResolved({ key: null, url: undefined })
      return () => { cancelled = true }
    }
    // 交付图集使用内联 SVG，直接作为图片地址，不能误走后端资产接口。
    if (inlineUrl) {
      setResolved({ key: objectKey, url: inlineUrl })
      return () => { cancelled = true }
    }
    const cached = urlCache.get(objectKey)
    if (cached) {
      setResolved({ key: objectKey, url: cached })
      return () => { cancelled = true }
    }
    load(objectKey).then(next => {
      if (!cancelled) setResolved({ key: objectKey, url: next ?? undefined })
    })
    return () => { cancelled = true }
  }, [objectKey, inlineUrl])

  // objectKey 已切换但新图尚未解析完成时返回空，避免短暂展示上一套方案的旧图
  return objectKey && resolved.key === objectKey ? resolved.url : undefined
}
