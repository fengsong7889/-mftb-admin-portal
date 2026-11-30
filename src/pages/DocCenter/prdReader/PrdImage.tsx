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
 *
 * 「文件已丢」（后端 410）与「暂时取不到」必须分开：前者重签、重拉都没用，
 * 只说「请重新整理」会把一个无法自愈的故障说成用户操作问题，
 * 阅读者也永远不知道图上原本是什么界面。
 */
import { useEffect, useState } from 'react'
import { assetIdOf, fetchAssetBlob, grantAssetUrl } from './api'

const REFRESH_MS = 8 * 60 * 1000
/** 不可恢复错误的识别串：与 DocPrdAssetService 的 410 / 404 文案同源 */
const GONE_HINT = /已遺失|不存在|已失效/
const entries = new Map<number, { url: string; at: number; gone?: string }>()
const pending = new Map<number, Promise<string>>()

function isGone(message: string) {
  return GONE_HINT.test(message)
}

function messageOf(err: unknown): string {
  return err instanceof Error && err.message ? err.message : ''
}

/** 不可恢复时把原因定到缓存：后续重开、重签都不会再白跑一轮网络 */
function markGone(id: number, message: string): never {
  entries.set(id, { url: '', at: Date.now(), gone: message })
  throw new Error(message)
}

async function resolveUrl(id: number, force = false): Promise<string> {
  const hit = entries.get(id)
  if (hit?.gone) throw new Error(hit.gone)
  if (!force && hit && Date.now() - hit.at < REFRESH_MS) return hit.url
  const inflight = pending.get(id)
  if (inflight && !force) return inflight
  const task = (async () => {
    try {
      let grantError = ''
      try {
        const url = await grantAssetUrl(id)
        entries.set(id, { url, at: Date.now() })
        return url
      } catch (err) {
        grantError = messageOf(err)
        // 文件已丢 / 资产不存在：blob 走的是同一张表同一个目录，不可能成功，
        // 再拉一次只会多一个失败请求，直接把原因定下来交给上层显示
        if (isGone(grantError)) markGone(id, grantError)
      }
      try {
        const blob = await fetchAssetBlob(id)
        const url = URL.createObjectURL(blob)
        entries.set(id, { url, at: Date.now() })
        return url
      } catch (err) {
        const blobError = messageOf(err)
        if (isGone(blobError)) markGone(id, blobError)
        // grantError 一并带上：签名通道为什么先挂过一次，对排障有用
        throw new Error(blobError || grantError || '圖片暫時讀取失敗', { cause: err })
      }
    } finally {
      // 必须罩住整段：grant 判定「已丢」时是从第一个 catch 里直接抛出去的，
      // 只放在 blob 的 finally 会让 pending 里的废 Promise 永远不被回收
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
    if (cached?.gone) { setSrc(null); return }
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
  /** 不可恢复时的真实原因（后端文案）；为空则只是「暂时取不到」 */
  const [gone, setGone] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    if (!id) { setUrl(src ?? null); setFailed(false); setGone(null); return }
    const cached = entries.get(id)
    if (cached?.gone) { if (alive) { setUrl(null); setFailed(true); setGone(cached.gone) } return }
    if (cached && Date.now() - cached.at < REFRESH_MS) { setUrl(cached.url); setFailed(false); setGone(null); return }
    void resolveUrl(id)
      .then(next => { if (alive) { setUrl(next); setFailed(false); setGone(null) } })
      .catch(err => { if (alive) { setFailed(true); setGone(err instanceof Error ? err.message : null) } })
    return () => { alive = false }
  }, [id, src])

  if (!src) return null
  if (failed) {
    return (
      <span className={className} style={{ ...style, color: 'var(--text-3)', fontSize: 12 }}>
        {gone || '圖片載入失敗，請重新整理'}
      </span>
    )
  }

  const retry = () => {
    if (!id) return
    void resolveUrl(id, true)
      .then(next => { setUrl(next); setGone(null) })
      .catch(err => { setFailed(true); setGone(err instanceof Error ? err.message : null) })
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
