/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 需求文档库的图片渲染出口：把正文里的 `asset:{id}` 引用解析成真正可访问的地址。
 *
 * 两条通道按可用性降级，页面不需要关心：
 * 1. 后端签发的短期 HMAC 签名 URL —— 可以直接给 `<img src>`，长图全屏查看与导出都受益；
 * 2. 取原始字节转 objectURL —— 签名通道被网关拦掉或已过期时兜底。
 *
 * 存量本地数据（localStorage 里的 dataURL、http 链接）原样透传，第一阶段的历史草稿继续可读。
 * 图片加载失败时强制重签一次：签名有 TTL，页面开久了不能出现破图。
 */
import { useEffect, useState } from 'react'
import { assetIdOf, fetchAssetBlob, grantAssetUrl } from './api'

const REFRESH_MS = 8 * 60 * 1000
const entries = new Map<number, { url: string; at: number }>()
const pending = new Map<number, Promise<string>>()

async function resolveUrl(id: number, force = false): Promise<string> {
  const hit = entries.get(id)
  if (!force && hit && Date.now() - hit.at < REFRESH_MS) return hit.url
  const inflight = pending.get(id)
  if (inflight && !force) return inflight
  const task = (async () => {
    try {
      const url = await grantAssetUrl(id)
      entries.set(id, { url, at: Date.now() })
      return url
    } catch {
      const blob = await fetchAssetBlob(id)
      const url = URL.createObjectURL(blob)
      entries.set(id, { url, at: Date.now() })
      return url
    } finally {
      pending.delete(id)
    }
  })()
  pending.set(id, task)
  return task
}

/**
 * 只要可访问地址、不要 <img> 元素的场景（全屏查看器、导出）用这个。
 * 非 `asset:` 引用（遗留 dataURL / http 链接）原样返回。
 */
export function usePrdImageSrc(ref: string | null | undefined): string | null {
  const id = assetIdOf(ref)
  const [src, setSrc] = useState<string | null>(() => (id ? entries.get(id)?.url ?? null : ref ?? null))
  useEffect(() => {
    let alive = true
    if (!id) { setSrc(ref ?? null); return }
    const cached = entries.get(id)
    if (cached && Date.now() - cached.at < REFRESH_MS) { setSrc(cached.url); return }
    void resolveUrl(id).then(next => { if (alive) setSrc(next) }).catch(() => { if (alive) setSrc(null) })
    return () => { alive = false }
  }, [id, ref])
  return src
}

interface PrdImageProps {
  /** `asset:{id}` 引用，或历史遗留的 dataURL / 普通链接 */
  src?: string | null
  alt: string
  className?: string
  style?: React.CSSProperties
  onClick?: () => void
  /** 图片真正到位后回调：阅读页分页预算需要在高度确定后重测一次 */
  onLoad?: () => void
}

export default function PrdImage({ src, alt, className, style, onClick, onLoad }: PrdImageProps) {
  const id = assetIdOf(src)
  const [url, setUrl] = useState<string | null>(() => (id ? entries.get(id)?.url ?? null : src ?? null))
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let alive = true
    if (!id) { setUrl(src ?? null); setFailed(false); return }
    const cached = entries.get(id)
    if (cached && Date.now() - cached.at < REFRESH_MS) { setUrl(cached.url); setFailed(false); return }
    void resolveUrl(id).then(next => { if (alive) { setUrl(next); setFailed(false) } }).catch(() => { if (alive) setFailed(true) })
    return () => { alive = false }
  }, [id, src])

  if (!src) return null
  if (failed) return <span className={className} style={{ ...style, color: 'var(--text-3)', fontSize: 12 }}>圖片載入失敗，請重新整理</span>

  const retry = () => {
    if (!id) return
    void resolveUrl(id, true).then(next => setUrl(next)).catch(() => setFailed(true))
  }

  return (
    <img
      className={className}
      style={style}
      src={url ?? undefined}
      alt={alt}
      loading="lazy"
      draggable={false}
      onClick={onClick}
      onLoad={onLoad}
      onError={retry}
    />
  )
}
