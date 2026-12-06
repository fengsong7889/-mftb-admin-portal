/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { isAxiosError } from 'axios'
import { loadProgress, type PrdDocVersion } from './data'
import { saveProgress } from './api'
import type { ReaderPage } from './prdPaginate'
import type { ReaderAnchor } from './search/types'
import { documentRevision } from './search/projection'
import { anchorForPage, anchorFromQuery, readerAnchorPath, resolveReaderAnchor, type ResolvedReaderAnchor } from './readerAnchor'

const positionKey = (scope: string, id: string) => `mftb:prd:position:v1:${encodeURIComponent(scope)}:${encodeURIComponent(id)}`
function readPosition(scope: string, version: PrdDocVersion, revision: string): ReaderAnchor | null {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(positionKey(scope, version.id)) ?? 'null')
    if (!value || typeof value !== 'object') return null
    const anchor = value as ReaderAnchor
    if (anchor.versionId !== version.id || typeof anchor.sectionId !== 'string' || typeof anchor.targetKind !== 'string') return null
    // 与 URL 同一白名单解析口径，旧存储、手工修改和越界字段均不能绕过验证。
    return anchorFromQuery(readerAnchorPath(anchor).split('?')[1], version.id, revision)
  } catch { return null }
}
interface SaveJob { owner: string; scope: string; anchor: ReaderAnchor; pageIndex: number; total: number }
interface NavigationOptions {
  version: PrdDocVersion | null | undefined
  pages: ReaderPage[]
  scope: string
  search: string
  ready: boolean
  setPageIndex: Dispatch<SetStateAction<number>>
}

/** 只有 commit 入口持久化；预览、恢复和重排禁止借 pageIndex effect 自动写库。 */
export function useReaderNavigation({ version, pages, scope, search, ready, setPageIndex }: NavigationOptions) {
  const owner = `${scope}:${version?.id ?? ''}`
  const revision = useMemo(() => version ? documentRevision(version) : '', [version])
  const ownerRef = useRef(owner)
  const initialized = useRef(false)
  const committed = useRef<ReaderAnchor | null>(null)
  const preview = useRef<ReaderAnchor | null>(null)
  const origin = useRef<ReaderAnchor | null>(null)
  const searchSession = useRef(false)
  const previousUrl = useRef(search)
  const previousPages = useRef(pages)
  const layoutEpoch = useRef(0)
  const pendingSave = useRef<SaveJob | null>(null)
  const saving = useRef(false)
  const alive = useRef(true)
  const [epoch, setEpoch] = useState(0)
  const [location, setLocation] = useState<{ owner: string; key: string; value: ResolvedReaderAnchor } | null>(null)
  const [saveFailed, setSaveFailed] = useState(false)

  useLayoutEffect(() => {
    if (ownerRef.current !== owner) {
      ownerRef.current = owner
      initialized.current = false
      committed.current = null
      preview.current = null
      origin.current = null
      searchSession.current = false
      pendingSave.current = null
      setLocation(null)
      setSaveFailed(false)
    }
  }, [owner])
  useEffect(() => { alive.current = true; return () => { alive.current = false; pendingSave.current = null } }, [])

  const persist = useCallback((anchor: ReaderAnchor, pageIndex: number) => {
    if (!version) return
    try { localStorage.setItem(positionKey(scope, version.id), JSON.stringify(anchor)) } catch { /* 配额不足不阻断阅读。 */ }
    pendingSave.current = { owner, scope, anchor, pageIndex, total: pages.length }
    if (saving.current) return
    saving.current = true
    void (async () => {
      try {
        while (alive.current && pendingSave.current) {
          const job = pendingSave.current
          pendingSave.current = null
          if (job.owner !== ownerRef.current) continue
          try {
            await saveProgress(job.anchor.versionId, job.pageIndex, job.total, JSON.stringify(job.anchor), job.anchor.revision)
            if (alive.current && job.owner === ownerRef.current) setSaveFailed(false)
          } catch (error) {
            if (isAxiosError(error) && [401, 403].includes(error.response?.status ?? 0)) {
              try { localStorage.removeItem(positionKey(job.scope, job.anchor.versionId)) } catch { /* 本机存储不可用。 */ }
            }
            if (alive.current && job.owner === ownerRef.current) setSaveFailed(true)
          }
        }
      } finally { saving.current = false }
    })()
  }, [version, owner, scope, pages.length])

  useLayoutEffect(() => {
    if (!version || !ready || !pages.length) return
    if (!initialized.current) {
      initialized.current = true
      const lastPage = Math.max(0, Math.min(loadProgress(version.id), pages.length - 1))
      committed.current = anchorFromQuery(search, version.id, revision) ?? readPosition(scope, version, revision) ?? anchorForPage(version, pages[lastPage], revision)
      previousUrl.current = search
    } else if (previousUrl.current !== search) {
      previousUrl.current = search
      const explicit = anchorFromQuery(search, version.id, revision)
      if (explicit) { committed.current = explicit; preview.current = null }
    }
    if (previousPages.current !== pages) { previousPages.current = pages; layoutEpoch.current++ }
    const wanted = preview.current ?? committed.current
    if (!wanted) return
    const resolved = resolveReaderAnchor(wanted, version, pages, revision)
    if (!resolved) return
    if (!preview.current) committed.current = resolved.anchor
    setPageIndex(resolved.pageIndex)
    const key = JSON.stringify([owner, resolved.anchor, resolved.pageIndex, epoch, layoutEpoch.current])
    setLocation(previous => previous?.key === key ? previous : { owner, key, value: resolved })
  }, [version, pages, scope, owner, revision, search, ready, epoch, setPageIndex])

  const commitAnchor = useCallback((anchor: ReaderAnchor, source: 'reader' | 'search' = 'reader') => {
    if (!version) return false
    const resolved = resolveReaderAnchor(anchor, version, pages, revision)
    if (!resolved) return false
    if (source === 'search' && !searchSession.current) {
      origin.current = committed.current
      searchSession.current = true
    }
    committed.current = resolved.anchor
    preview.current = null
    setPageIndex(resolved.pageIndex)
    setEpoch(value => value + 1)
    persist(resolved.anchor, resolved.pageIndex)
    return true
  }, [version, pages, revision, persist, setPageIndex])
  const commitPage = useCallback((index: number) => {
    if (!version || !pages.length) return
    const page = pages[Math.max(0, Math.min(index, pages.length - 1))]
    commitAnchor(anchorForPage(version, page, revision))
  }, [version, pages, revision, commitAnchor])
  const previewAnchor = useCallback((anchor: ReaderAnchor | null) => {
    if (anchor && (!version || !resolveReaderAnchor(anchor, version, pages, revision))) return
    if (!anchor && !preview.current) return
    preview.current = anchor
    setEpoch(value => value + 1)
  }, [version, pages, revision])
  const returnToOrigin = useCallback(() => {
    const target = origin.current
    origin.current = null
    searchSession.current = false
    if (target) commitAnchor(target)
  }, [commitAnchor])
  const endSearchSession = useCallback(() => {
    searchSession.current = false
    previewAnchor(null)
  }, [previewAnchor])

  return { revision, location: location?.owner === owner ? location : null, commitAnchor, commitPage, previewAnchor, returnToOrigin, endSearchSession,
    isPreview: !!preview.current && ownerRef.current === owner,
    origin: ownerRef.current === owner ? origin.current : null,
    committed: ownerRef.current === owner ? committed.current : null, saveFailed }
}
