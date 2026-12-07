/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 需求文档 · 三级双页阅读器（微信读书横屏双页式）。
 * 左页图（原型 / 流程 / 封面）右页文，按节翻页；右侧圆形工具栏：
 * 目录树 / 深浅色（记忆偏好）/ 同版本修订历史 / 划线评价（选区批注 + 点赞 + 作者回复）。
 * 顶栏复用全局详情页头；已发布版本可原地编辑并留痕，归档版本只读。
 * 面板推挤布局不遮正文；阅读进度按版本持久化，书架「繼續閱讀」回流。
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Alert, Badge, Button, Empty, Input, Modal, Select, Spin, Tag, Tooltip, message } from 'antd'
import { isAxiosError } from 'axios'
import {
  CheckOutlined, CloseOutlined, CommentOutlined, CopyOutlined, DeleteOutlined, EyeOutlined, FileTextOutlined,
  HighlightOutlined, HistoryOutlined, LeftOutlined, LikeOutlined, MenuOutlined,
  MoonOutlined, ReadOutlined, RightOutlined, SearchOutlined, SettingOutlined, SunOutlined, ZoomInOutlined,
} from '@ant-design/icons'
import { useNavigate, useLocation } from 'react-router-dom'
import { useAuth } from '@/contexts/AuthContext'
import { useTranslation } from 'react-i18next'
import { useTheme } from '@/theme/ThemeContext'
import DetailPageHeader from '@/components/DetailPageHeader'
import {
  diffVersions, loadVersions,
  splitDiff, suggestNextVersion,
  CHANGE_KIND_META, CHANGE_KIND_ORDER, VERSION_STATUS_META,
  type PrdAnnotation, type PrdChangeKind,
} from './data'
import {
  addAnnotationReply, createAnnotation, createVersion, deleteAnnotation, getViewMode,
  listAnnotations, setViewMode as persistViewMode, toggleAnnotationLike,
  fetchVersionViews, recordVersionView,
} from './api'
import { ensurePrdVersion, hydratePrdBook, usePrdBook, usePrdVersion } from './book'
import PrdFigure, { PrdCover } from './PrdFigure'
import PrdImage, { usePrdImageSrc } from './PrdImage'
import PrdImageLightbox from './PrdImageLightbox'
import PrdSearchPanel from './PrdSearchPanel'
import PrdReadingSettings from './PrdReadingSettings'
import PrdOutlineTree from './PrdOutlineTree'
import PrdPrintView from './PrdPrintView'
import PrdViewHistoryModal from './PrdViewHistoryModal'
import PrdRevisionHistory from './PrdRevisionHistory'
import { renderBlockNode, renderMarkedText, renderTableRows } from './PrdBlockRenderer'
import { usePrdSearch } from './search/usePrdSearch'
import { useReaderNavigation } from './useReaderNavigation'
import { readerAnchorPath } from './readerAnchor'
import { PrdSearchHighlightedText } from './search/PrdSearchHighlight'
import { buildSearchDecorations, decorationKey } from './search/decorations'
import type { SearchOccurrence } from './search/types'
import { consumesReaderWheel, findReaderTarget, readerSelectionOffset } from './readerDom'
import { resolveReaderLayout } from './readerLayout'
import { useReadingTime } from './useReadingTime'
import { buildPages, type ReaderPage, type RowGeom, type SectionMeasure } from './prdPaginate'
import './prdReader.css'
import './prdReaderTools.css'

type PanelKind = 'toc' | 'search' | 'settings' | 'diff' | 'ann' | null
type ViewMode = 'single' | 'spread'

/** 表格逐行几何（表头行 + 数据行，top 相对表格顶边），供超长表格续排时切片估高；
 *  不足「表头 + 2 行数据」的表切不出两片，返回 undefined 走整块逻辑 */
function measureRowGeom(el: HTMLElement, rect: DOMRect): RowGeom[] | undefined {
  if (el.tagName !== 'TABLE') return undefined
  const trs = [...el.querySelectorAll<HTMLElement>('thead > tr, tbody > tr')]
  if (trs.length < 3) return undefined
  return trs.map(tr => {
    const r = tr.getBoundingClientRect()
    return { top: r.top - rect.top, height: r.height }
  })
}

interface SelectPop {
  x: number
  y: number
  segments: { blockId: string; start: number; end: number }[]
  quote: string
}

export default function PrdReader() {
  const { search } = useLocation()
  // 修订历史是独立宽幅视图，不挂载阅读器，避免历史回看写入当前阅读状态。
  return new URLSearchParams(search).get('panel') === 'history' ? <PrdRevisionHistory /> : <PrdReaderContent />
}

function PrdReaderContent() {
  const navigate = useNavigate()
  const { search } = useLocation()
  const params = new URLSearchParams(search)
  const id = params.get('id') ?? ''
  const { user, hasPermission } = useAuth()
  const canViewHistory = hasPermission('doc-prd-library:edit')
  const { t } = useTranslation()
  const userName = user?.name || user?.username || '訪客'
  const { theme, setPreference, switchEnabled } = useTheme()

  const readerScope = `${user?.id ?? 'guest'}:doc-prd-library`
  const accessKey = `${readerScope}:${id}`
  const cachedVersion = usePrdVersion(id).version
  const [readAccess, setReadAccess] = useState<{ key: string; error: boolean } | null>(null)
  const version = readAccess?.key === accessKey && !readAccess.error ? cachedVersion : null
  const book = usePrdBook()
  const product = useMemo(() => book.products.find(p => p.key === version?.productKey), [version, book.products])
  const siblings = useMemo(() => version ? (book.versions[version.productKey] ?? loadVersions(version.productKey)) : [], [version, book.versions])

  /** 单页流式翻页：页模型 = 每节「配图页（可选）+ 若干正文页」，正文页按测量高度切块 */
  const [pageIndex, setPageIndex] = useState(0)
  const [dir, setDir] = useState<'next' | 'prev'>('next')
  const [panel, setPanel] = useState<PanelKind>(() => params.get('panel') === 'diff' ? 'diff' : null)
  const [searchFocusRequest, setSearchFocusRequest] = useState(0)
  const [layout, setLayout] = useState(() => resolveReaderLayout(0, 0, 'single', false))
  const effectiveViewMode = layout.viewMode
  const readerBodyRef = useRef<HTMLDivElement>(null)
  const searchToolRef = useRef<HTMLButtonElement>(null)
  const settingsToolRef = useRef<HTMLButtonElement>(null)
  const [storedAnns, setAnns] = useState<PrdAnnotation[]>([])
  const anns = useMemo(() => storedAnns.filter(annotation => annotation.versionId === id), [storedAnns, id])
  const [annotationsStatus, setAnnotationsStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [previewOccurrence, setPreviewOccurrence] = useState<SearchOccurrence | null>(null)
  const nativeFindOnce = useRef(false)
  const searchSession = usePrdSearch(version, anns, readerScope)
  const { moveOccurrence } = searchSession
  const decorations = useMemo(() => buildSearchDecorations(searchSession.response, previewOccurrence?.id ?? searchSession.activeOccurrence?.id), [searchSession.response, searchSession.activeOccurrence?.id, previewOccurrence?.id])
  const [pop, setPop] = useState<SelectPop | null>(null)
  const [composing, setComposing] = useState(false)
  const [comment, setComment] = useState('')
  const [flashAnn, setFlashAnn] = useState<string | null>(null)
  const [flashMark, setFlashMark] = useState<string | null>(null)
  const [diffTarget, setDiffTarget] = useState<string>('')
  const [openChanges, setOpenChanges] = useState<string[]>([])
  const [replyDraft, setReplyDraft] = useState<Record<string, string>>({})
  const [annFilter, setAnnFilter] = useState<'open' | 'resolved' | null>(null)
  /** 快照大图全屏查看（仅 figureImage 启用；遗留 SVG 插图不弹窗） */
  const [lightbox, setLightbox] = useState<string | null>(null)
  const [printOpen, setPrintOpen] = useState(false)
  /** 浏览计数与浏览记录弹窗（第一阶段以本地演示数据驱动，第二阶段接后端 /view、/views） */
  const [viewOpen, setViewOpen] = useState(false)
  const [viewTotal, setViewTotal] = useState(0)
  /** 全屏器需要真正可访问地址：asset 引用在这里解成签名 URL/objectURL */
  const lightboxSrc = usePrdImageSrc(lightbox)
  /** 阅读视图模式：后端持久化（无后端时 api 层自动落本地） */
  const [viewMode, setViewMode] = useState<ViewMode>('single')
  /** 排版偏好：字号/行距实时影响正文，变化后触发重测与锚点重投影 */
  const [typo, setTypo] = useState({ fontSize: 14.5, lineHeight: 2.05 })
  /** 分页测量结果：每节标题占用高 + 各块占用高（含折叠外边距）+ 表格逐行几何 */
  const [measure, setMeasure] = useState<{ per: SectionMeasure[] } | null>(null)
  const [measureNonce, setMeasureNonce] = useState(0)
  /** 正文内容区可用高度（分页预算） */
  const [budget, setBudget] = useState(0)
  const spreadRef = useRef<HTMLDivElement>(null)
  const measureRef = useRef<HTMLDivElement>(null)
  const wheelLockRef = useRef(0)
  const wheelAccRef = useRef(0)
  const chapterJumpMode = useRef(false)
  /**
   * 正文内容区可用高度（分页预算）。
   * 必须观察始终唯一的外层容器、每次重查内部卡片：之前用 callback ref 直接观察卡片，
   * 而双页模式同时挂两张卡（单页下也会因fallback卡→真卡替换），
   * 卸载顺序竞态会把刚挂上的 ResizeObserver 断掉，budget 永远停在 0 → 一页也分不出来。
   */
  const measureBudget = useCallback(() => {
    const wrap = spreadRef.current
    if (!wrap) return
    const card = wrap.querySelector<HTMLElement>('.prdr-single-content')
    const h = card?.clientHeight ?? 0
    if (h > 0) setBudget(prev => (Math.abs(prev - h) < 1 ? prev : h))
  }, [])
  useEffect(() => {
    const wrap = spreadRef.current
    if (!wrap) return
    measureBudget()
    const ro = new ResizeObserver(measureBudget)
    ro.observe(wrap)
    return () => ro.disconnect()
  }, [measureBudget])
  // 正文/模式/测量结果变化都会改变内容区高度，主动重量一次，不依赖 observer 的挂载时机
  useEffect(() => { measureBudget() }, [version, viewMode, measure, measureNonce, budget, measureBudget])

  const sections = useMemo(() => version?.sections ?? [], [version])
  const sourceBlocks = useMemo(() => new Map(sections.flatMap(section => section.blocks.map(block => [block.id, block] as const))), [sections])
  const isAuthor = !!version && userName === version.author

  /** 取数：正文与书架级数据已在顶部订阅，这里只补批注与视图偏好 */
  useEffect(() => {
    let alive = true
    // 每次进入/切换账号先重新确认版本读取权限，不直接展示上一会话缓存。
    void ensurePrdVersion(id, true).then(value => { if (alive) setReadAccess({ key: accessKey, error: !value }) })
      .catch(() => { if (alive) { setReadAccess({ key: accessKey, error: true }); setAnns([]) } })
    void hydratePrdBook()
    return () => { alive = false }
  }, [id, accessKey])
  useEffect(() => {
    let alive = true
    setAnnotationsStatus('loading')
    if (!version) { setAnns([]); return }
    void listAnnotations(id).then(rows => {
      if (alive) { setAnns(rows); setAnnotationsStatus('ready') }
    }).catch(error => {
      if (!alive) return
      setAnns([])
      setAnnotationsStatus('error')
      const code = isAxiosError(error) ? error.response?.status : error instanceof Error && 'code' in error ? error.code : undefined
      if (code === 401 || code === 403) setReadAccess({ key: accessKey, error: true })
    })
    return () => { alive = false }
  }, [id, accessKey, book.detailCount, version])
  useEffect(() => { void getViewMode().then(setViewMode) }, [])

  /** 切换版本（URL id 变化）时重置阅读状态 */
  useEffect(() => {
    setPanel(new URLSearchParams(search).get('panel') === 'diff' ? 'diff' : null)
    setPop(null)
    setComposing(false)
    setDiffTarget('')
    setSearchFocusRequest(0)
    setPreviewOccurrence(null)
    setPageIndex(0)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  /** 页表：每节 = 配图页（有图时）+ 按测量高度切分的正文页（整页装不下的表格按行续排） */
  const pages = useMemo<ReaderPage[]>(() => {
    if (!version || !measure || budget <= 0) return []
    return buildPages(version.sections, measure.per, budget)
  }, [version, measure, budget])
  const navigation = useReaderNavigation({ version, pages, scope: readerScope, search, ready: book.ready, setPageIndex })

  /**
   * 浏览计数：进入阅读页向服务端记一次（服务端 5 分钟窗口去重），ref 守卫再挡一层 StrictMode 双调用。
   * 预览态（分享链接）只读累计、不上报，避免把「点开看看」计入真实阅读量。
   */
  const viewRecordedRef = useRef('')
  useEffect(() => {
    if (!id) { setViewTotal(0); return }
    let alive = true
    if (!navigation.isPreview && viewRecordedRef.current !== id) {
      viewRecordedRef.current = id
      void recordVersionView(id, { name: userName, empId: user?.empId })
        .then(count => { if (alive && count != null) setViewTotal(count) })
        .catch(() => { /* 计数失败不打断阅读 */ })
    } else {
      void fetchVersionViews(id, 1, 1)
        .then(page => { if (alive) setViewTotal(page.total) })
        .catch(() => { /* 无后端时静默 */ })
    }
    return () => { alive = false }
  }, [id, navigation.isPreview, userName, user?.empId])
  const viewLoader = useCallback(
    (page: number, pageSize: number) => fetchVersionViews(id, page, pageSize), [id])
  const { commitAnchor, commitPage, previewAnchor, endSearchSession } = navigation

  const clampedPage = Math.max(0, Math.min(pageIndex, Math.max(0, pages.length - 1)))
  /** 双页模式：当前对组的左页页码（偶数对齐） */
  const spreadBase = effectiveViewMode === 'spread' ? 2 * Math.floor(clampedPage / 2) : clampedPage
  const page = pages[clampedPage]
  const sectionIdx = page?.sectionIdx ?? 0
  const section = sections[sectionIdx]
  /** 每节首页页码（目录跳转 / 进度恢复用） */
  const sectionFirstPage = useMemo(() => {
    const map: number[] = []
    pages.forEach((p, i) => { if (map[p.sectionIdx] === undefined) map[p.sectionIdx] = i })
    return map
  }, [pages])

  /** 分页测量：隐藏测量器与页面同宽同排版，读标题/各块占用高/表格逐行几何；图片加载完补测 */
  useLayoutEffect(() => {
    const m = measureRef.current
    if (!m) return
    const compute = () => {
      const per: SectionMeasure[] = sections.map((sec, si) => {
        const wrapEl = m.querySelector<HTMLElement>(`[data-measure-sec="${si}"]`)
        const titleEl = wrapEl?.querySelector<HTMLElement>('[data-measure-title]')
        const blocksEl = wrapEl?.querySelector<HTMLElement>('[data-measure-blocks]')
        if (!wrapEl || !titleEl) return { titleH: 0, blocks: [] }
        const kids = blocksEl ? [...blocksEl.children] as HTMLElement[] : []
        const titleRect = titleEl.getBoundingClientRect()
        let titleH: number
        if (blocksEl && kids.length > 0) titleH = blocksEl.getBoundingClientRect().top - titleRect.top
        else titleH = titleRect.height + 14
        const rects = kids.map(k => k.getBoundingClientRect())
        const blocks = kids.map((k, i) => {
          const cost = i + 1 < kids.length
            ? rects[i + 1].top - rects[i].top
            : rects[i].height + (parseFloat(getComputedStyle(k).marginBottom) || 0)
          const rows = measureRowGeom(k, rects[i])
          return rows ? { cost, rows } : { cost }
        })
        return { titleH, blocks }
      })
      setMeasure(prev => {
        const next = { per }
        const same = prev && JSON.stringify(prev.per) === JSON.stringify(per)
        return same ? prev : next
      })
    }
    compute()
    const ro = new ResizeObserver(compute)
    ro.observe(m)
    return () => ro.disconnect()
  }, [sections, theme, measureNonce])

  const gotoPage = useCallback((next: number) => {
    if (pages.length === 0) return
    // 双页模式对齐到对组左页，保证翻一次进退一整组
    const aligned = effectiveViewMode === 'spread' ? 2 * Math.floor(next / 2) : next
    const clamped = Math.max(0, Math.min(aligned, pages.length - 1))
    if (clamped === pageIndex) return
    setDir(clamped > pageIndex ? 'next' : 'prev')
    commitPage(clamped)
    setPop(null)
    setComposing(false)
  }, [pages.length, pageIndex, effectiveViewMode, commitPage])

  /** 翻页步进：单页 1 页 / 双页 2 页（一整组对页） */
  const gotoStep = useCallback((delta: number) => {
    gotoPage(spreadBase + delta * (effectiveViewMode === 'spread' ? 2 : 1))
  }, [gotoPage, spreadBase, effectiveViewMode])

  /** 切换单/双页：后端持久化 + 双页下对齐到对组左页 */
  const toggleViewMode = useCallback(() => {
    setViewMode(m => {
      const next: ViewMode = m === 'single' ? 'spread' : 'single'
      void persistViewMode(next)
      return next
    })
  }, [])

  const gotoSection = useCallback((si: number) => {
    const target = sectionFirstPage[si]
    if (target !== undefined) gotoPage(target)
  }, [sectionFirstPage, gotoPage])

  /** J/K 逐块导航：在当前页内前进/后退，跨页时自动翻页 */
  const gotoBlockNav = useCallback((delta: number) => {
    if (!version || !pages.length) return
    const currentPage = pages[clampedPage]
    if (!currentPage || currentPage.kind !== 'text') { gotoStep(delta); return }
    const currentBlockIdx = currentPage.items.findIndex(it => it.bi === (navigation.committed?.blockId ? version.sections[currentPage.sectionIdx]?.blocks.findIndex(b => b.id === navigation.committed?.blockId) : -1))
    const nextIdx = currentBlockIdx + delta
    if (nextIdx >= 0 && nextIdx < currentPage.items.length) {
      const item = currentPage.items[nextIdx]
      const block = version.sections[currentPage.sectionIdx]?.blocks[item.bi]
      if (block) commitAnchor({ versionId: version.id, revision: navigation.revision, sectionId: version.sections[currentPage.sectionIdx].id, targetKind: 'block', blockId: block.id, start: 0 })
    } else {
      gotoStep(delta)
    }
  }, [version, pages, clampedPage, navigation, commitAnchor, gotoStep])

  /** [ ] 切换同产品线的上/下一个版本（不跳版本序，跳文档序） */
  const navigateSibling = useCallback((delta: number) => {
    if (!version || siblings.length <= 1) return
    const idx = siblings.findIndex(v => v.id === id)
    const next = siblings[Math.max(0, Math.min(idx + delta, siblings.length - 1))]
    if (next && next.id !== id) {
      if (pop) { message.warning('有未提交的批注，已取消切换'); return }
      navigate(`/doc-prd-library/read?id=${next.id}`)
    }
  }, [version, siblings, id, pop, navigate])

  const handleSearchCommit = useCallback((occurrence: SearchOccurrence) => {
    setPreviewOccurrence(null)
    if (!commitAnchor(occurrence.anchor, 'search')) return
    if (occurrence.anchor.annotationId) { setPanel('ann'); setFlashAnn(occurrence.anchor.annotationId) }
  }, [commitAnchor])
  const handleSearchPreview = useCallback((occurrence: SearchOccurrence | null) => {
    if (occurrence && (composing || pop || window.getSelection()?.isCollapsed === false)) return
    setPreviewOccurrence(occurrence)
    previewAnchor(occurrence?.anchor ?? null)
  }, [previewAnchor, composing, pop])
  const handleSearchMove = useCallback((delta: number) => {
    const next = moveOccurrence(delta)
    if (next) {
      handleSearchCommit(next.occurrence)
      if (next.wrapped) message.info(delta > 0 ? '已回到第一處命中' : '已回到最後一處命中')
    }
  }, [moveOccurrence, handleSearchCommit])
  useEffect(() => {
    if (!searchSession.options.query.trim()) endSearchSession()
  }, [searchSession.options.query, endSearchSession])
  useEffect(() => {
    const location = navigation.location
    if (!location || !spreadRef.current) return
    let frame = 0
    let timer: ReturnType<typeof setTimeout> | undefined
    let node: HTMLElement | null = null
    frame = requestAnimationFrame(() => { frame = requestAnimationFrame(() => {
      const root = spreadRef.current
      if (!root) return
      const occurrence = previewOccurrence ?? searchSession.activeOccurrence
      const hitId = occurrence && readerAnchorPath(occurrence.anchor) === readerAnchorPath(location.value.anchor) ? occurrence.id : undefined
      node = findReaderTarget(root, location.value.anchor, location.value.pageIndex, hitId)
      node?.scrollIntoView({ behavior: 'auto', block: 'center', inline: 'nearest' })
      node?.classList.add('is-reader-located')
      timer = setTimeout(() => node?.classList.remove('is-reader-located'), 1200)
      if (panel === 'ann' && location.value.anchor.annotationId) {
        const card = document.getElementById(`prdr-ann-${location.value.anchor.annotationId}`)
        const reply = [...card?.querySelectorAll<HTMLElement>('[data-reader-reply]') ?? []].find(item => item.dataset.readerReply === location.value.anchor.replyId)
        ;(reply ?? card)?.scrollIntoView({ behavior: 'auto', block: 'nearest' })
      }
    }) })
    return () => { cancelAnimationFrame(frame); if (timer) clearTimeout(timer); node?.classList.remove('is-reader-located') }
  }, [navigation.location, clampedPage, panel, previewOccurrence, searchSession.activeOccurrence])

  const handleOpenSearch = useCallback(() => {
    setPanel('search')
    setSearchFocusRequest(value => value + 1)
  }, [])
  const handleClosePanel = useCallback(() => {
    setPanel(null)
    if (panel === 'search') searchToolRef.current?.focus({ preventScroll: true })
    if (panel === 'settings') settingsToolRef.current?.focus({ preventScroll: true })
  }, [panel])
  const handleFinishSearch = () => {
    searchSession.finish()
    endSearchSession()
    setPreviewOccurrence(null)
    handleClosePanel()
  }

  // 按扣除壳层后的真实容器宽度决定覆盖态与临时单页；不改用户偏好及正文分页规则。
  useEffect(() => {
    const container = readerBodyRef.current
    if (!container) return
    const update = () => setLayout(resolveReaderLayout(container.clientWidth, container.clientHeight, viewMode, !!panel))
    update()
    const observer = new ResizeObserver(update)
    observer.observe(container)
    return () => observer.disconnect()
  }, [version?.id, viewMode, panel])

  // 排版变化触发重新测量（字号/行距改变块高，分页结果随之更新）
  useEffect(() => { setMeasureNonce(n => n + 1) }, [typo])

  /** 键盘翻页与逐块导航（输入框聚焦时不劫持） */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || lightbox) return
      const t = e.target as HTMLElement
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'f') {
        if (nativeFindOnce.current) { nativeFindOnce.current = false; return }
        // 只接管阅读器上下文；编辑输入、弹窗与壳层菜单保留各自的查找行为。
        if (t.closest('.ant-modal, .ant-select-dropdown, [role="dialog"]')) return
        if (t !== document.body && !t.closest('.prdr-reader')) return
        if ((t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable) && !t.closest('.prdr-search')) return
        e.preventDefault()
        handleOpenSearch()
        return
      }
      if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable) return
      if (t.closest('.prdr-panel')) {
        if (e.key === 'Escape') { e.preventDefault(); handleClosePanel() }
        return
      }
      if (e.key === 'ArrowRight' || e.key === 'PageDown') gotoStep(1)
      else if (e.key === 'ArrowLeft' || e.key === 'PageUp') gotoStep(-1)
      else if (e.key === 'j' || e.key === 'J') { e.preventDefault(); gotoBlockNav(1) }
      else if (e.key === 'k' || e.key === 'K') { e.preventDefault(); gotoBlockNav(-1) }
      else if (e.key === '[') { e.preventDefault(); navigateSibling(-1) }
      else if (e.key === ']') { e.preventDefault(); navigateSibling(1) }
      else if (e.key === 'g' || e.key === 'G') { e.preventDefault(); chapterJumpMode.current = true; message.info('請輸入章號（1-' + sections.length + '）') }
      else if (chapterJumpMode.current && /^[1-9]$/.test(e.key)) { chapterJumpMode.current = false; gotoSection(Math.min(parseInt(e.key, 10) - 1, sections.length - 1)) }
      else if (chapterJumpMode.current) { chapterJumpMode.current = false }
      else if (e.key === 'Escape') { setPop(null); setComposing(false); handleClosePanel(); setLightbox(null) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [gotoStep, handleOpenSearch, handleClosePanel, lightbox, sections, pages, commitAnchor, navigation.revision, gotoSection, siblings, id])

  /** 滚轮整页切换：累积阈值触发 + 动画锁；面板/浮层内滚动不劫持 */
  useEffect(() => {
    const wrap = spreadRef.current
    if (!wrap) return
    const onWheel = (e: WheelEvent) => {
      if (lightbox) return
      if ((e.target as HTMLElement).closest?.('.prdr-panel, .prdr-select-pop')) return
      if (consumesReaderWheel(e.target, wrap, e.deltaX, e.deltaY)) { wheelAccRef.current = 0; return }
      if (Date.now() < wheelLockRef.current) return
      wheelAccRef.current += e.deltaY
      if (Math.abs(wheelAccRef.current) < 120) return
      const delta = wheelAccRef.current > 0 ? 1 : -1
      wheelAccRef.current = 0
      wheelLockRef.current = Date.now() + 520
      gotoStep(delta)
    }
    wrap.addEventListener('wheel', onWheel, { passive: true })
    return () => wrap.removeEventListener('wheel', onWheel)
  }, [gotoStep, lightbox])

  /** 点击面板外 / 工具条外时收起划选浮层 */
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if ((e.target as HTMLElement).closest?.('.prdr-select-pop')) return
      setPop(null)
      setComposing(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [])

  const refreshAnns = () => { void listAnnotations(id).then(setAnns).catch(() => { /* 保留当前列表 */ }) }

  /** 复制引用：纯文本 + 文档名/版本/章节/时间戳，不复制 HTML 标记。 */
  const copyCitation = async (selection: SelectPop) => {
    const timestamp = new Date().toISOString()
    const citation = `「${selection.quote}」\n— ${version?.title ?? ''} · ${version?.version ?? ''} · ${section?.title ?? ''}\n引用時間：${timestamp}\n來源：${window.location.href}`
    try {
      await navigator.clipboard.writeText(citation)
      message.success('引用已複製到剪貼板')
    } catch {
      message.error('複製失敗，請手動選取複製')
    }
    setPop(null)
  }

  /** 选区 → 批注锚点：逐块计算字符偏移（mark 内文本也计入，偏移天然对齐）；
   *  容器取事件当前目标页卡，单页/双页任一页划选均可 */
  const handleMouseUp = (e: React.MouseEvent<HTMLElement>) => {
    // currentTarget 仅在派发期间有效：同步捕获页卡容器，供异步选区计算使用
    const container = e.currentTarget
    window.setTimeout(() => {
      const sel = window.getSelection()
      const wrap = spreadRef.current
      if (!sel || sel.isCollapsed || sel.rangeCount === 0 || !container || !wrap || !section) return
      const range = sel.getRangeAt(0)
      if (!container.contains(range.commonAncestorContainer)) return
      const blocks = [...container.querySelectorAll<HTMLElement>('[data-block-id]')]
      const segments: SelectPop['segments'] = []
      for (const el of blocks) {
        let intersects: boolean
        try { intersects = range.intersectsNode(el) } catch { intersects = false }
        if (!intersects) continue
        const len = sourceBlocks.get(el.dataset.blockId ?? '')?.text.length ?? 0
        const start = Math.max(0, Math.min(len, readerSelectionOffset(el, range.startContainer, range.startOffset, 0)))
        const end = Math.max(start, Math.min(len, readerSelectionOffset(el, range.endContainer, range.endOffset, len)))
        if (end > start && el.dataset.blockId) segments.push({ blockId: el.dataset.blockId, start, end })
      }
      if (segments.length === 0) return
      const quote = segments.map(s => {
        const owner = sections.find(sec => sec.blocks.some(b => b.id === s.blockId))
        const b = owner?.blocks.find(x => x.id === s.blockId)
        return b ? b.text.slice(s.start, s.end) : ''
      }).join('')
      const rect = range.getBoundingClientRect()
      const wrapRect = wrap.getBoundingClientRect()
      setPop({
        x: rect.left + rect.width / 2 - wrapRect.left,
        y: rect.top - wrapRect.top,
        segments, quote,
      })
      setComposing(false)
      setComment('')
    }, 0)
  }

  const saveAnnotation = async () => {
    if (!pop || !version) return
    const text = comment.trim()
    if (!text) {
      message.warning('請寫下你的批注')
      return
    }
    const created = await createAnnotation({
      versionId: version.id, segments: pop.segments, quote: pop.quote, comment: text, author: userName,
    })
    window.getSelection()?.removeAllRanges()
    setPop(null)
    setComposing(false)
    setComment('')
    if (created) setAnns(prev => [...prev, created])
    setPanel('ann')
    if (created) setFlashAnn(created.id)
    message.success('批注已發布')
  }

  /** 点击正文高亮 → 打开批注面板并定位卡片 */
  const focusAnnotation = (annId: string) => {
    setPanel('ann')
    setFlashAnn(annId)
    window.setTimeout(() => {
      document.getElementById(`prdr-ann-${annId}`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    }, 60)
  }

  /** 点击面板批注引文 → 跳到对应块所在页并闪烁高亮 */
  const jumpToAnnotation = (ann: PrdAnnotation) => {
    const blockId = ann.segments[0]?.blockId
    const idx = sections.findIndex(s => s.blocks.some(b => b.id === blockId))
    if (idx >= 0) {
      const bi = sections[idx].blocks.findIndex(b => b.id === blockId)
      const target = pages.findIndex(p => p.sectionIdx === idx && p.kind === 'text' && bi >= p.from && bi < p.to)
      if (target >= 0) gotoPage(target)
      else gotoSection(idx)
    }
    setFlashMark(ann.id)
    window.setTimeout(() => {
      document.querySelector(`[data-ann="${ann.id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }, 80)
    window.setTimeout(() => setFlashMark(null), 1700)
  }

  const handleDelete = (ann: PrdAnnotation) => {
    Modal.confirm({
      title: '確認刪除該批注？',
      className: 'custom-confirm-modal',
      icon: <div className="confirm-icon-wrapper confirm-icon-wrapper--danger"><span className="confirm-icon-text">!</span></div>,
      content: (
        <div className="confirm-info-card">
          <div className="confirm-info-row"><span>劃線：</span><b>{ann.quote.slice(0, 40)}{ann.quote.length > 40 ? '…' : ''}</b></div>
          <p style={{ margin: '8px 0 0', color: 'var(--text-2)' }}>刪除後劃線高亮與回覆一併移除，不可恢復。</p>
        </div>
      ),
      okText: '刪除',
      cancelText: '取消',
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          await deleteAnnotation(ann.id)
        } catch (err) {
          message.error(err instanceof Error && err.message ? err.message : '刪除失敗')
          return
        }
        refreshAnns()
        message.success('批注已刪除')
      },
    })
  }

  const submitReply = (ann: PrdAnnotation) => {
    const text = (replyDraft[ann.id] ?? '').trim()
    if (!text) return
    void addAnnotationReply(ann.id, text).then(refreshAnns).catch(err =>
      message.error(err instanceof Error && err.message ? err.message : '回覆失敗'))
    setReplyDraft(prev => ({ ...prev, [ann.id]: '' }))
  }

  /* ── 草稿与已发布版本直接编辑；归档版可显式创建新草稿 ── */

  const openEdit = () => {
    if (!version) return
    if (version.status !== 'archived') {
      navigate(`/doc-prd-library/edit-doc?id=${version.id}`)
      return
    }
    let kind: PrdChangeKind = 'patch'
    const renderContent = () => (
      <div className="confirm-info-card">
        <p style={{ margin: '0 0 10px', color: 'var(--text-2)' }}>
          {t('prdRevision.archivedNewDraft', { version: version.version, next: suggestNextVersion(version.version, kind) })}
        </p>
        <Select
          style={{ width: '100%' }} value={kind}
          onChange={v => { kind = v; modal.update({ content: renderContent() }) }}
          options={CHANGE_KIND_ORDER.map(k => ({ value: k, label: `${CHANGE_KIND_META[k].label} → ${suggestNextVersion(version.version, k)}` }))}
        />
      </div>
    )
    const modal = Modal.confirm({
      title: '編輯將創建新草稿',
      className: 'custom-confirm-modal',
      icon: <div className="confirm-icon-wrapper"><span className="confirm-icon-text">!</span></div>,
      content: renderContent(),
      okText: '創建草稿並編輯',
      cancelText: '取消',
      onOk: async () => {
        try {
          const created = await createVersion({
            productKey: version.productKey, version: suggestNextVersion(version.version, kind),
            title: version.title, summary: `基於 ${version.version} 的編輯草稿`,
            changeKind: kind, author: userName, baseId: version.id,
          })
          if (!created) { message.error('草稿創建失敗，請稍後重試'); return }
          await hydratePrdBook(true)
          navigate(`/doc-prd-library/edit-doc?id=${created.id}`)
        } catch (error) {
          message.error(error instanceof Error ? error.message : '創建失敗')
        }
      },
    })
  }

  /** 跨版本对比仅保留在“更多”内，必须手选基线，不再冒充同版本修订记录。 */
  const olderVersions = useMemo(() => siblings.filter(v => v.id !== id), [siblings, id])
  const diffBase = useMemo(() => siblings.find(v => v.id === diffTarget) ?? null, [diffTarget, siblings])
  const openHistory = () => navigate(`/doc-prd-library/read?id=${encodeURIComponent(id)}&panel=history`)
  const changes = useMemo(() => {
    if (!version || !diffBase) return []
    return diffVersions(diffBase, version)
  }, [version, diffBase])
  const diffStats = useMemo(() => ({
    added: changes.filter(c => c.kind === 'added').length,
    removed: changes.filter(c => c.kind === 'removed').length,
    modified: changes.filter(c => c.kind === 'modified').length,
  }), [changes])

  /** 全文字数（不计空白；表格按单元格文本计）与预估阅读时长（400 字/分钟） */
  const wordStats = useMemo(() => {
    const count = (version?.sections ?? []).reduce((total, sec) => total + sec.blocks.reduce((n, b) => {
      const raw = b.type === 'table'
        ? (b.rows ?? []).flat().join('')
        : b.text
      return n + raw.replace(/\s/g, '').length
    }, 0), 0)
    return { count, minutes: Math.max(1, Math.round(count / 400)) }
  }, [version])

  const readingTime = useReadingTime(version?.id ?? '', navigation.isPreview, true)

  if (!version || !product || !section) {
    if (readAccess?.key !== accessKey || (!readAccess.error && !book.ready)) return <div className="prdr-reader prdr-reader--loading" role="status"><Spin size="large" /><span>正在載入文檔</span></div>
    return (
      <div className="prdr-reader">
        <div style={{ padding: 24 }}>
          <Alert type="error" showIcon message="文檔版本不存在或链接無效"
            action={<Button size="small" onClick={() => navigate('/doc-prd-library')}>返回書架</Button>} />
        </div>
      </div>
    )
  }

  const panelTitle = panel === 'toc' ? '目錄' : panel === 'diff' ? t('prdRevision.crossCompare') : panel === 'search' ? '搜尋文檔' : panel === 'settings' ? '閱讀設定' : '劃線評價'
  const isToolsPanel = panel === 'search' || panel === 'settings'

  /** 单个逻辑页卡片（单页模式与双页模式共用；划选批注容器取事件目标页卡）。
   *  页表未就绪（首帧尚未测量）时兜底渲染当前节全文，保证高度探针挂载、预算可算 */
  const renderPageCard = (pi: number): ReactNode => {
    let p = pages[pi]
    if (!p && sections.length > 0) {
      const n = sections[0].blocks.length
      p = {
        sectionIdx: 0, kind: 'text', from: 0, to: n, first: true,
        items: Array.from({ length: n }, (_, bi) => ({ bi })),
      }
    }
    const sec = p ? sections[p.sectionIdx] : undefined
    if (!p || !sec || !version) return null
    const foot = (
      <div className="prdr-page-foot">
        <span>{product.name} · {version.version}</span>
        <span>{pi + 1} / {pages.length}</span>
      </div>
    )
    if (p.kind === 'figure') {
      return (
        <div className="prdr-page prdr-single-page" data-reader-page-index={pi}>
          <div className="prdr-single-content" tabIndex={0} aria-label={`${sec.title} · 配圖頁`}>
            <span className="prdr-page-kicker">第 {p.sectionIdx + 1} 節 · 圖示</span>
            <div className={`prdr-page-fig prdr-page-fig-fill${decorations.has(decorationKey('figureAlt', { sectionId: sec.id })) ? ' prdr-search-object' : ''}`} data-reader-figure-id={sec.id}
              data-search-hit={decorations.get(decorationKey('figureAlt', { sectionId: sec.id }))?.[0]?.hitId}>
              {sec.figureImage ? (
                <button
                  type="button"
                  className="prdr-page-fig-zoomable"
                  aria-label="點擊放大查看配圖"
                  title="點擊放大查看（滾輪縮放 / 長圖滾動）"
                  onClick={() => setLightbox(sec.figureImage ?? null)}
                >
                  <PrdImage
                    className="prdr-page-fig-img"
                    src={sec.figureImage}
                    alt={sec.figureAlt || sec.caption || '章節配圖'}
                    onLoad={() => setMeasureNonce(n => n + 1)}
                  />
                  <span className="prdr-page-fig-badge"><ZoomInOutlined /> 放大</span>
                </button>
              ) : sec.figure ? (
                <PrdFigure kind={sec.figure} product={product} />
              ) : (
                <div className="prdr-page-fig-empty">尚無配圖 · 可在編輯頁以快照或上傳補充</div>
              )}
            </div>
            <div className="prdr-fig-caption"><PrdSearchHighlightedText text={sec.caption} ranges={decorations.get(decorationKey('figureCaption', { sectionId: sec.id }))} /></div>
          </div>
          {foot}
        </div>
      )
    }
    return (
      <div className="prdr-page prdr-single-page" data-reader-page-index={pi} onMouseUp={handleMouseUp}
        onPointerDown={() => { if (!navigation.isPreview && pi !== clampedPage) commitPage(pi) }}>
        <div className="prdr-single-content" tabIndex={0} aria-label={`${sec.title} · 第 ${pi + 1} 頁`}>
          {p.first ? (
            <>
              <span className="prdr-page-secno">SECTION {String(p.sectionIdx + 1).padStart(2, '0')}</span>
              <h2 className="prdr-page-title" data-reader-section-id={sec.id}><PrdSearchHighlightedText text={sec.title} ranges={decorations.get(decorationKey('sectionTitle', { sectionId: sec.id }))} /></h2>
            </>
          ) : (
            <span className="prdr-single-cont">
              SECTION {String(p.sectionIdx + 1).padStart(2, '0')} · {sec.title}（續）
            </span>
          )}
          <div className="prdr-blocks">
            {p.items.map(it => {
              const block = sec.blocks[it.bi]
              if (!block) return null
              // 表格续排片段：同一个块会出现在多页，key 带上行起点避免 React 复用错位
              if (it.rowTo !== undefined) return renderTableRows(block, it.rowFrom ?? 1, it.rowTo, `${block.id}~${it.rowFrom}`, decorations)
              return renderBlockNode(block, renderMarkedText(block, anns, flashMark, focusAnnotation, decorations.get(decorationKey('text', { blockId: block.id }))), block.id, undefined, decorations)
            })}
          </div>
        </div>
        {foot}
      </div>
    )
  }

  /** 翻页条进度口径：双页显示对组页码区间 */
  const isLastGroup = effectiveViewMode === 'spread' ? spreadBase + 2 >= pages.length : clampedPage >= pages.length - 1
  const progressLabel = effectiveViewMode === 'spread'
    ? `${spreadBase + 1}–${Math.min(spreadBase + 2, pages.length)} / ${pages.length || '–'}`
    : `${clampedPage + 1} / ${pages.length || '–'}`
  const progressPct = pages.length
    ? ((effectiveViewMode === 'spread' ? Math.min(spreadBase + 2, pages.length) : clampedPage + 1) / pages.length) * 100
    : 0

  return (
    <div className={`prdr-reader${searchSession.options.query.trim() ? ' prdr-reader--searching' : ''}`}>
      {/* 顶部横幅：复用全局详情页头（紫色渐变条 + 橙色返回 + 蓝色标题 + 紫色编辑，权限门控） */}
      <div className="prdr-topbar-wrap">
        <DetailPageHeader
          title={<span data-reader-document-title={version.id}><PrdSearchHighlightedText text={version.title} ranges={decorations.get(decorationKey('documentTitle', { versionId: version.id }))} /></span>}
          tags={
            <>
              <Tag color="blue">{version.version}</Tag>
              <Tag color={VERSION_STATUS_META[version.status].color}>{VERSION_STATUS_META[version.status].label}</Tag>
              <Tooltip title="点击查看浏览记录">
                <Tag className="prdr-view-count" icon={<EyeOutlined />} onClick={() => setViewOpen(true)}>
                  {viewTotal.toLocaleString('zh-Hant')} 次浏览
                </Tag>
              </Tooltip>
            </>
          }
          meta={`${product.name} · ${version.author}`}
          onBack={() => navigate(`/doc-prd-library/versions?product=${product.key}`)}
          onEdit={openEdit}
          menuKey="doc-prd-library"
        />
      </div>

      <div className="prdr-body prdr-body--with-tools" ref={readerBodyRef} style={{ '--prdr-font-size': `${typo.fontSize}px`, '--prdr-line-height': String(typo.lineHeight) } as React.CSSProperties}>
        {/* 阅读视图：单页翻页 / 双页对开（模式持久化，工具栏切换） */}
        <div className={`prdr-spread-wrap${effectiveViewMode === 'spread' ? ' is-spread' : ''}`} ref={spreadRef} style={{ position: 'relative' }}>
          {layout.temporarySingle && <div className="prdr-reader__layout-notice">雙頁空間不足，已臨時單頁顯示</div>}
          {navigation.isPreview && <div className="prdr-reader__preview-badge" role="status">預覽中 · 不更新閱讀進度</div>}
          {effectiveViewMode === 'single' ? (
            <div className={`prdr-single${dir === 'prev' ? ' is-prev' : ''}`} key={`${version.id}-s-${clampedPage}`}>
              {renderPageCard(clampedPage)}
            </div>
          ) : (
            <div className={`prdr-spread${dir === 'prev' ? ' is-prev' : ''}`} key={`${version.id}-d-${spreadBase}`}>
              {renderPageCard(spreadBase)}
              {spreadBase + 1 < pages.length
                ? renderPageCard(spreadBase + 1)
                : <div className="prdr-page prdr-single-page prdr-page-blank"><span>· 本組僅一頁 ·</span></div>}
            </div>
          )}

          {/* 隐藏测量器：与页面同宽同排版，供分页预算切块；图片加载完补测 */}
          <div className="prdr-measure" ref={measureRef} aria-hidden="true">
            {sections.map((sec, si) => (
              <div key={sec.id} data-measure-sec={si}>
                <h2 className="prdr-page-title" data-measure-title="">{sec.title}</h2>
                <div className="prdr-blocks" data-measure-blocks="">
                  {sec.blocks.map(b => renderBlockNode(
                    b, renderMarkedText(b, [], null, focusAnnotation), `m-${b.id}`,
                    () => setMeasureNonce(n => n + 1),
                  ))}
                </div>
              </div>
            ))}
          </div>

          {/* 翻页条：双页模式一次进退一整组对页 */}
          <div className="prdr-pager">
            <Button icon={<LeftOutlined />} disabled={spreadBase === 0} onClick={() => gotoStep(-1)}>上一頁</Button>
            <span className="prdr-progress-text">
              {progressLabel} · {section?.title ?? ''}
            </span>
            <span className="prdr-progress-track">
              <i style={{ width: `${progressPct}%` }} />
            </span>
            {!isLastGroup ? (
              <Button type="primary" onClick={() => gotoStep(1)}>下一頁 <RightOutlined /></Button>
            ) : (
              <Button type="primary" icon={<CheckOutlined />}
                onClick={() => navigate(`/doc-prd-library/versions?product=${product.key}`)}>
                讀完了 · 返回版本列表
              </Button>
            )}
            <span className="prdr-wordcount" title="全文字數與預估閱讀時長（400 字/分鐘）">
              全文 {wordStats.count} 字 · 約 {wordStats.minutes} 分鐘
            </span>
            {readingTime.seconds > 10 && <span className="prdr-wordcount" title="實際閱讀時長（僅前台有交互時累計，不作签收依据）">
              已讀 {readingTime.display}
            </span>}
            <span className="prdr-pager-hint">← → 方向鍵 / 滾輪翻頁 · 選中文字可劃線批注</span>
          </div>

          {(searchSession.options.query.trim() || navigation.origin) && <div className="prdr-reader__search-status">
            {!!searchSession.options.query.trim() && <>
              <Button size="small" type="text" icon={<SearchOutlined />} onClick={handleOpenSearch}>搜尋</Button>
              <span>{Math.max(0, searchSession.response.occurrences.findIndex(item => item.id === searchSession.activeOccurrence?.id) + 1)} / {searchSession.response.occurrenceTotal}</span>
              <Button size="small" aria-label="上一處正文命中" disabled={!searchSession.response.occurrenceTotal} onClick={() => handleSearchMove(-1)}>↑</Button>
              <Button size="small" aria-label="下一處正文命中" disabled={!searchSession.response.occurrenceTotal} onClick={() => handleSearchMove(1)}>↓</Button>
              <Button size="small" type="text" aria-label="結束全文搜尋" icon={<CloseOutlined />} onClick={handleFinishSearch} />
            </>}
            {navigation.origin && <Button size="small" type="text" onClick={() => { navigation.returnToOrigin(); searchSession.setActiveOccurrence(null); setPreviewOccurrence(null) }}>返回搜尋前位置</Button>}
          </div>}
          {navigation.location?.value.fallback !== undefined && navigation.location.value.fallback !== 'none' && <div className="prdr-reader__location-notice" role="status">原位置已變更，已回到仍可定位的內容。</div>}
          {navigation.saveFailed && <div className="prdr-reader__location-notice" role="status">閱讀進度暫未同步，請檢查網路或權限。</div>}
          {/* 划选浮动工具条 / 批注编辑器 */}
          {pop && (
            <div className={`prdr-select-pop${composing ? ' prdr-composer' : ''}`} style={{ left: pop.x, top: pop.y }}>
              {composing ? (
                <>
                  <div className="prdr-composer-quote">{pop.quote}</div>
                  <Input.TextArea
                    autoFocus rows={3} maxLength={300} showCount placeholder="寫下你的評價或疑問…"
                    value={comment} onChange={e => setComment(e.target.value)}
                  />
                  <div className="prdr-composer-foot">
                    <Button size="small" onClick={() => { setPop(null); setComposing(false) }}>取消</Button>
                    <Button size="small" type="primary" onClick={saveAnnotation}>發布批注</Button>
                  </div>
                </>
              ) : (
                <div className="prdr-select-actions">
                  <button type="button" className="prdr-select-btn" onClick={() => setComposing(true)}>
                    <HighlightOutlined /> 劃線批註
                  </button>
                  <button type="button" className="prdr-select-btn" onClick={() => { void copyCitation(pop) }}>
                    <CopyOutlined /> 複製引用
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* 侧栏面板槽位（推挤布局，不遮挡正文） */}
        {/* 工具原型保留挂载以记住本次搜索；窄容器仅新工具面板覆盖，关闭即可继续阅读。 */}
          <div id="prdr-reader-tools" hidden={!panel} role="complementary" aria-label={panelTitle}
            className={`prdr-panel${isToolsPanel ? ' prdr-panel--tools' : ''}${isToolsPanel && layout.overlay ? ' prdr-panel--overlay' : ''}`}>
            <div className="prdr-panel-head">
              <span className="prdr-panel-head__title">
                {panel === 'search' ? <SearchOutlined /> : panel === 'settings' ? <SettingOutlined /> : null}
                {panelTitle}{panel === 'ann' ? `（${anns.length}）` : ''}
              </span>
              <div className="prdr-panel-head__actions">
                {panel === 'search' && <span className="prdr-panel-head__shortcut">⌘ / Ctrl F</span>}
                {searchFocusRequest > 0 && panel !== 'search' && <Tooltip title="返回搜尋" placement="bottom">
                  <button type="button" className="prdr-panel-close" aria-label="返回搜尋" onClick={handleOpenSearch}><SearchOutlined /></button>
                </Tooltip>}
                <button type="button" className="prdr-panel-close" aria-label="關閉面板" onClick={handleClosePanel}>
                  <CloseOutlined />
                </button>
              </div>
            </div>
            <div className="prdr-panel-body">
              <PrdSearchPanel key={`search-${user?.id ?? 'guest'}-${id}`} active={panel === 'search'} focusRequest={searchFocusRequest}
                session={searchSession} sections={sections} currentSectionId={section.id} annotationsStatus={annotationsStatus} offline={book.offline}
                previewAllowed={!composing && !pop} onClose={handleClosePanel} onFinish={handleFinishSearch}
                onCommit={handleSearchCommit} onPreview={handleSearchPreview} onMoveOccurrence={handleSearchMove}
                onNativeFind={() => { nativeFindOnce.current = true; handleClosePanel(); message.info('請再按 ⌘F / Ctrl+F 使用瀏覽器查找；僅查找目前呈現的內容。') }} />
              <PrdReadingSettings key={`settings-${user?.id ?? 'guest'}-${id}`} active={panel === 'settings'} viewMode={viewMode}
                onViewModeChange={mode => { if (mode !== viewMode) toggleViewMode() }} onShowDiff={() => setPanel('diff')}
                onShowHistory={openHistory} canViewHistory={canViewHistory}
                typo={typo} onTypoChange={setTypo} onPrint={() => setPrintOpen(true)}
                onFavorite={() => { void import('./api').then(m => m.toggleFavorite(version.productKey)).then(() => message.success('收藏已更新')).catch(() => message.error('收藏操作失敗')) }}
                onBookmark={() => { const anchor = navigation.committed; if (!anchor) return; void import('./api').then(m => m.addBookmark(id, JSON.stringify(anchor), section?.title ?? '')).then(() => message.success('書籤已新增')).catch(() => message.error('書籤操作失敗')) }} />
              {panel === 'toc' && (
                <PrdOutlineTree sections={sections} activeSectionIdx={sectionIdx} gotoSection={gotoSection} gotoPage={gotoPage} pages={pages} />
              )}

              {panel === 'diff' && (
                <>
                  <div className="prdr-diff-pair">
                    <Select
                      size="small" style={{ flex: 1 }} value={diffBase?.id}
                      placeholder="選擇對比版本"
                      onChange={v => { setDiffTarget(v); setOpenChanges([]) }}
                      options={olderVersions.map(v => ({ value: v.id, label: `${v.version} · ${v.author}` }))}
                    />
                    <span>→</span>
                    <Tag color="blue" style={{ margin: 0 }}>{version.version}</Tag>
                  </div>
                  {!diffBase ? (
                    <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('prdRevision.crossCompareHint')} style={{ padding: '32px 0' }} />
                  ) : (
                    <>
                      <div className="prdr-diff-stats">
                        <span className="prdr-diff-chip is-added">+ 新增 {diffStats.added}</span>
                        <span className="prdr-diff-chip is-removed">− 刪除 {diffStats.removed}</span>
                        <span className="prdr-diff-chip is-modified">~ 修改 {diffStats.modified}</span>
                      </div>
                      {changes.length === 0 && (
                        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="兩個版本正文一致" style={{ padding: '24px 0' }} />
                      )}
                      {changes.map(c => {
                        const key = `${c.kind}-${c.blockId}`
                        const open = openChanges.includes(key)
                        const parts = c.kind === 'modified' ? splitDiff(c.before ?? '', c.after ?? '') : null
                        return (
                          <div key={key} className={`prdr-diff-item${open ? ' is-open' : ''}`}>
                            <button type="button" className="prdr-diff-head"
                              onClick={() => setOpenChanges(prev => open ? prev.filter(k => k !== key) : [...prev, key])}>
                              <span className={`prdr-diff-kind is-${c.kind}`}>
                                {c.kind === 'added' ? '新增' : c.kind === 'removed' ? '刪除' : '修改'}
                              </span>
                              <span className="prdr-diff-sec">{c.sectionTitle}</span>
                              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {c.type === 'image' ? '快照附圖' : `${(c.after ?? c.before ?? '').slice(0, 18)}…`}
                              </span>
                              <RightOutlined className="prdr-diff-caret" style={{ fontSize: 10 }} />
                            </button>
                            {open && (
                              <div className="prdr-diff-body">
                                {c.kind !== 'added' && (
                                  <div className="prdr-diff-old">
                                    <span className="prdr-diff-label">{diffBase.version}（舊）</span>
                                    {c.type === 'image' ? <img className="prdr-diff-img" src={c.before} alt="舊快照" /> : parts ? <>{parts.prefix}<del>{parts.midB}</del>{parts.suffix}</> : c.before}
                                  </div>
                                )}
                                {c.kind !== 'removed' && (
                                  <div className="prdr-diff-new">
                                    <span className="prdr-diff-label">{version.version}（新）</span>
                                    {c.type === 'image' ? <img className="prdr-diff-img" src={c.after} alt="新快照" /> : parts ? <>{parts.prefix}<ins>{parts.midA}</ins>{parts.suffix}</> : c.after}
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        )
                      })}
                    </>
                  )}
                </>
              )}

              {panel === 'ann' && (
                <>
                  {anns.length > 0 && <div className="prdr-ann-filter">
                    <button type="button" aria-pressed={!annFilter} onClick={() => setAnnFilter(null)}>全部（{anns.length}）</button>
                    <button type="button" aria-pressed={annFilter === 'open'} onClick={() => setAnnFilter('open')}>未解决（{anns.filter(a => !a.resolved).length}）</button>
                    <button type="button" aria-pressed={annFilter === 'resolved'} onClick={() => setAnnFilter('resolved')}>已解决（{anns.filter(a => a.resolved).length}）</button>
                  </div>}
                  {anns.length === 0 && (
                    <Empty image={Empty.PRESENTED_IMAGE_SIMPLE}
                      description="還沒有批注，選中右頁文字即可劃線" style={{ padding: '32px 0' }} />
                  )}
                  {(annFilter === null ? anns : annFilter === 'resolved' ? anns.filter(a => a.resolved) : anns.filter(a => !a.resolved)).map(ann => (
                    <div key={ann.id} id={`prdr-ann-${ann.id}`}
                      className={`prdr-ann-card${flashAnn === ann.id ? ' is-flash' : ''}${ann.resolved ? ' is-resolved' : ''}`}>
                      <div className="prdr-ann-quote" onClick={() => jumpToAnnotation(ann)} title="跳轉到原文">
                        「{ann.quote}」
                      </div>
                      <div className="prdr-ann-comment"><PrdSearchHighlightedText text={ann.comment} ranges={decorations.get(decorationKey('comment', { annotationId: ann.id }))} /></div>
                      <div className="prdr-ann-meta">
                        <span className="prdr-avatar">{ann.author.slice(0, 1)}</span>
                        <span>{ann.author}</span>
                        <span>· {ann.createdAt}</span>
                      </div>
                      <div className="prdr-ann-actions">
                        <button
                          type="button"
                          className={`prdr-like${(ann.liked ?? ann.likes.includes(userName)) ? ' is-liked' : ''}`}
                          onClick={() => { void toggleAnnotationLike(ann.id).then(refreshAnns).catch(() => { /* 点赞失败保留现状 */ }) }}
                        >
                          <LikeOutlined /> 評價 {ann.likes.length > 0 ? ann.likes.length : ''}
                        </button>
                        {ann.author === userName && (
                          <button type="button" className="prdr-ann-del" onClick={() => handleDelete(ann)}>
                            <DeleteOutlined /> 刪除
                          </button>
                        )}
                      </div>
                      {ann.replies.length > 0 && (
                        <div className="prdr-replies">
                          {ann.replies.map(r => (
                            <div key={r.id} className="prdr-reply-item" data-reader-reply={r.id}>
                              <span className="prdr-reply-meta">
                                {r.author}{r.isAuthor && <span className="prdr-author-tag">作者</span>} · {r.createdAt}
                              </span>
                              <div><PrdSearchHighlightedText text={r.text} ranges={decorations.get(decorationKey('reply', { annotationId: ann.id, replyId: r.id }))} /></div>
                            </div>
                          ))}
                        </div>
                      )}
                      {isAuthor ? (
                        <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
                          <Input
                            size="small" placeholder="以作者身份回覆…" maxLength={200}
                            value={replyDraft[ann.id] ?? ''}
                            onChange={e => setReplyDraft(prev => ({ ...prev, [ann.id]: e.target.value }))}
                            onPressEnter={() => submitReply(ann)}
                          />
                          <Button size="small" type="primary" onClick={() => submitReply(ann)}>回覆</Button>
                        </div>
                      ) : (
                        <div className="prdr-reply-hint">僅文檔作者（{version.author}）可回覆批注</div>
                      )}
                      {isAuthor && (
                        <Button size="small" type="text" className="prdr-ann-resolve"
                          onClick={() => { void import('./api').then(m => m.resolveAnnotation(ann.id, !ann.resolved, ann.stateVersion ?? 0)).then(refreshAnns).catch(err => message.error(err instanceof Error ? err.message : '狀態更新失敗')) }}>
                          {ann.resolved ? '重新開啟' : '標記已解決'}
                        </Button>
                      )}
                    </div>
                  ))}
                </>
              )}
            </div>
          </div>

        {/* 右侧圆形工具栏 */}
        <div className="prdr-toolbar prdr-toolbar--enhanced">
          <Tooltip title="目錄" placement="left">
            <button type="button" aria-label="目錄"
              className={`prdr-tool${panel === 'toc' ? ' is-active' : ''}`}
              onClick={() => setPanel(panel === 'toc' ? null : 'toc')}>
              <MenuOutlined />
            </button>
          </Tooltip>
          <Tooltip title="搜尋文檔（⌘ / Ctrl + F）" placement="left">
            <button type="button" ref={searchToolRef} aria-label="搜尋文檔" aria-expanded={panel === 'search'} aria-controls="prdr-reader-tools"
              className={`prdr-tool${panel === 'search' ? ' is-active' : ''}`}
              onClick={() => panel === 'search' ? handleClosePanel() : handleOpenSearch()}>
              <SearchOutlined />
            </button>
          </Tooltip>
          {switchEnabled && (
            <Tooltip title={theme === 'dark' ? '切換淺色閱讀' : '切換深色閱讀'} placement="left">
              <button type="button" aria-label="深淺色切換" className="prdr-tool"
                onClick={() => setPreference(theme === 'dark' ? 'light' : 'dark')}>
                {theme === 'dark' ? <SunOutlined /> : <MoonOutlined />}
              </button>
            </Tooltip>
          )}
          <Tooltip title={viewMode === 'single' ? '切換為雙頁閱讀' : '切換為單頁閱讀'} placement="left">
            <button type="button" aria-label="切換單頁/雙頁閱讀"
              className={`prdr-tool${viewMode === 'spread' ? ' is-active' : ''}`}
              onClick={toggleViewMode}>
              {viewMode === 'single' ? <ReadOutlined /> : <FileTextOutlined />}
            </button>
          </Tooltip>
          {canViewHistory && <Tooltip title={t('prdRevision.title')} placement="left">
            <button type="button" aria-label={t('prdRevision.title')} className="prdr-tool" onClick={openHistory}>
              <HistoryOutlined />
            </button>
          </Tooltip>}
          <Tooltip title="劃線評價" placement="left">
            <Badge count={anns.length} size="small" offset={[-2, 4]}>
              <button type="button" aria-label="劃線評價"
                className={`prdr-tool${panel === 'ann' ? ' is-active' : ''}`}
                onClick={() => setPanel(panel === 'ann' ? null : 'ann')}>
                <CommentOutlined />
              </button>
            </Badge>
          </Tooltip>
          <span className="prdr-toolbar__separator" aria-hidden="true" />
          <Tooltip title="更多與閱讀設定" placement="left">
            <button type="button" ref={settingsToolRef} aria-label="更多與閱讀設定" aria-expanded={panel === 'settings'} aria-controls="prdr-reader-tools"
              className={`prdr-tool${panel === 'settings' ? ' is-active' : ''}`}
              onClick={() => panel === 'settings' ? handleClosePanel() : setPanel('settings')}>
              <SettingOutlined />
            </button>
          </Tooltip>
        </div>
      </div>

      {/* 快照大图全屏查看（仅 figureImage） */}
      {lightbox && lightboxSrc && (
        <PrdImageLightbox src={lightboxSrc} caption={section?.caption} onClose={() => setLightbox(null)} />
      )}
      {/* 全文列印视图 */}
      <PrdPrintView open={printOpen} version={version} product={product} onClose={() => setPrintOpen(false)} />
      {/* 浏览记录弹窗（姓名/工号/浏览时间，倒序分页） */}
      <PrdViewHistoryModal
        open={viewOpen}
        versionLabel={`${product.name} · ${version.version}`}
        total={viewTotal}
        loader={viewLoader}
        onClose={() => setViewOpen(false)}
      />
    </div>
  )
}