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
 * 目录树 / 深浅色（记忆偏好）/ 修改记录（块级 diff）/ 划线评价（选区批注 + 点赞 + 作者回复）。
 * 顶栏复用全局详情页头；编辑入口跳独立编辑页（草稿直达，发布快照经确认创新草稿）。
 * 面板推挤布局不遮正文；阅读进度按版本持久化，书架「繼續閱讀」回流。
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Alert, Badge, Button, Empty, Input, Modal, Select, Tag, Tooltip, message } from 'antd'
import {
  CheckOutlined, CloseOutlined, CommentOutlined, DeleteOutlined, FileTextOutlined,
  HighlightOutlined, HistoryOutlined, LeftOutlined, LikeOutlined, MenuOutlined,
  MoonOutlined, ReadOutlined, RightOutlined, SunOutlined, ZoomInOutlined,
} from '@ant-design/icons'
import { useNavigate, useLocation } from 'react-router-dom'
import { useAuth } from '@/contexts/AuthContext'
import { useTheme } from '@/theme/ThemeContext'
import DetailPageHeader from '@/components/DetailPageHeader'
import {
  diffVersions, loadProgress, loadVersions,
  splitDiff, suggestNextVersion, compareVersions,
  CHANGE_KIND_META, CHANGE_KIND_ORDER, VERSION_STATUS_META,
  type PrdAnnotation, type PrdBlock, type PrdChangeKind,
} from './data'
import {
  addAnnotationReply, createAnnotation, createVersion, deleteAnnotation, getViewMode,
  listAnnotations, saveProgress, setViewMode as persistViewMode, toggleAnnotationLike,
} from './api'
import { ensurePrdVersion, hydratePrdBook, usePrdBook, usePrdVersion } from './book'
import PrdFigure, { PrdCover } from './PrdFigure'
import PrdFormula from './PrdFormula'
import PrdImage, { usePrdImageSrc } from './PrdImage'
import PrdImageLightbox from './PrdImageLightbox'
import { boundaryPoints, formatsCovering, listKindAt, mergeStyle, normalizeFormats, normalizeLists } from './inlineFormat'
import { buildPages, type ReaderPage, type RowGeom, type SectionMeasure } from './prdPaginate'
import './prdReader.css'

type PanelKind = 'toc' | 'diff' | 'ann' | null
type ViewMode = 'single' | 'spread'

/**
 * 表格渲染：整块 = 数据行 [1, rows.length)；跨页续排片段自带表头行（Word 式每页重复列标题）。
 * 只切片不复制数据——服务端表格上限（50 行 / 20 列 / 单元格 500 字）仍是唯一可信边界，
 * 分页层不靠改数据绕开它。
 */
function renderTableRows(block: PrdBlock, rowFrom: number, rowTo: number, key: string) {
  const rows = block.rows ?? []
  const head = rows[0] ?? []
  const body = rows.slice(Math.max(1, rowFrom), rowTo)
  return (
    <table key={key} className="prdr-table">
      <thead><tr>{head.map((h, i) => <th key={i}>{h}</th>)}</tr></thead>
      <tbody>{body.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody>
    </table>
  )
}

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

/** 块节点渲染（页面与隐藏测量器共用，保证测量与呈现同构） */
function renderBlockNode(block: PrdBlock, inner: ReactNode, key: string, onImgLoad?: () => void) {
  switch (block.type) {
    case 'h3': return <h3 key={key} data-block-id={block.id}>{inner}</h3>
    case 'p': return <p key={key} data-block-id={block.id}>{inner}</p>
    case 'li': {
      // 列表块标记由 block.listKind 决定（新增时可选有序/无序）；缺省 ul 兼容存量。
      // 有序编号用 .prdr-blocks 容器级 counter：连续的 ol 块续号，被其他块打断才重新从 1 起。
      const ordered = block.listKind === 'ol'
      return ordered
        ? <ol key={key} className="prdr-list-ol"><li data-block-id={block.id}>{inner}</li></ol>
        : <ul key={key}><li data-block-id={block.id}>{inner}</li></ul>
    }
    case 'quote': return <div key={key} className="prdr-quote" data-block-id={block.id}>{inner}</div>
    case 'image': return (
      <figure key={key} className="prdr-block-figure" style={{ width: `${block.width ?? 100}%` }}>
        <PrdImage className="prdr-block-image" src={block.text} alt={block.caption || '章節快照附圖'} onLoad={onImgLoad} />
        {block.caption ? <figcaption className="prdr-block-figcap">{block.caption}</figcaption> : null}
      </figure>
    )
    case 'table': return renderTableRows(block, 1, block.rows?.length ?? 1, key)
    // 公式块：不挂 data-block-id（与 table 同口径，v1 不可划线）；测量器同构渲染产出真实高度
    case 'math': return <PrdFormula key={key} latex={block.text} display={block.mathDisplay !== false} />
    default: return null
  }
}

interface SelectPop {
  x: number
  y: number
  segments: { blockId: string; start: number; end: number }[]
  quote: string
}

/** 把文本块按「批注偏移 + 行内格式区间」统一切分，再按换行拆成行：
 *  格式还原样式，批注包 <mark>（支持跨块与重叠），列表行补编号/圆点前缀 */
function renderMarkedText(block: PrdBlock, anns: PrdAnnotation[], flashMark: string | null, onMark: (annId: string) => void) {
  const segs = anns.flatMap(a => a.segments.filter(s => s.blockId === block.id).map(s => ({ ...s, annId: a.id })))
  const fmts = normalizeFormats(block.formats ?? [], block.text.length)
  // li 块的标记是块级（listKind），行内 lists 不再叠加前缀，否则一个列表项会出现双重标记
  const lists = block.type === 'li' ? [] : normalizeLists(block.lists ?? [], block.text.length)
  if (segs.length === 0 && fmts.length === 0 && lists.length === 0) {
    // 无装饰的块过去直接返回整串文本，导致统一编辑器写下的块内软换行 '\n'
    // 在 white-space:normal 下塌成空格（换行视觉丢失）；这里按行拆成块级 span
    const lines = block.text.split('\n')
    return lines.length > 1
      ? lines.map((t, i) => <span className="prdr-rline" key={i}>{t || <br />}</span>)
      : block.text
  }
  const sorted = boundaryPoints(block.text.length, [...segs, ...fmts])
  const lines: { start: number; end: number; nodes: ReactNode[] }[] = []
  let cur: { start: number; end: number; nodes: ReactNode[] } = { start: 0, end: 0, nodes: [] }
  let key = 0
  for (let i = 0; i < sorted.length - 1; i++) {
    const s = sorted[i]
    const e = sorted[i + 1]
    if (e <= s) continue
    const covering = segs.find(x => x.start <= s && x.end >= e)
    const style = mergeStyle(formatsCovering(fmts, s, e))
    const cls = style.size === 'sm' ? 'prdr-fs-sm' : style.size === 'lg' ? 'prdr-fs-lg' : ''
    const css: CSSProperties = {}
    if (style.color) css.color = `var(--${style.color})`
    if (style.bold) css.fontWeight = 600
    if (style.italic) css.fontStyle = 'italic'
    if (style.underline) css.textDecoration = 'underline'
    const wrapStyled = (text: string, k: number): ReactNode => ((cls || Object.keys(css).length > 0)
      ? <span key={k} className={cls || undefined} style={css}>{text}</span>
      : text)
    const text = block.text.slice(s, e)
    const parts = text.split('\n')
    let off = s
    parts.forEach((p, pi) => {
      if (pi > 0) {
        lines.push(cur)
        off += 1
        cur = { start: off, end: off, nodes: [] }
      }
      if (!p) return
      const node = wrapStyled(p, key++)
      cur.nodes.push(covering ? (
        <mark
          key={`m${key++}`} data-ann={covering.annId}
          className={`prdr-mark${flashMark === covering.annId ? ' is-flash' : ''}`}
          onClick={() => onMark(covering.annId)}
        >{node}</mark>
      ) : node)
      cur.end = off + p.length
      off += p.length
    })
  }
  lines.push(cur)
  let olCounter = 0
  return lines.map((ln, li) => {
    const kind = listKindAt(lists, ln.start)
    olCounter = kind === 'ol' ? olCounter + 1 : 0
    const body = ln.nodes.length > 0 ? ln.nodes : <br />
    if (kind === 'ol') {
      return (
        <span className="prdr-rline prdr-rline-ol" key={li}>
          <span className="prdr-rline-no">{olCounter}.</span>
          <span className="prdr-rline-body">{body}</span>
        </span>
      )
    }
    if (kind === 'ul') {
      return (
        <span className="prdr-rline prdr-rline-ul" key={li}>
          <span className="prdr-rline-dot" aria-hidden="true">•</span>
          <span className="prdr-rline-body">{body}</span>
        </span>
      )
    }
    return <span className="prdr-rline" key={li}>{body}</span>
  })
}

export default function PrdReader() {
  const navigate = useNavigate()
  const { search } = useLocation()
  const params = new URLSearchParams(search)
  const id = params.get('id') ?? ''
  const { user } = useAuth()
  const userName = user?.name || user?.username || '訪客'
  const { theme, setPreference, switchEnabled } = useTheme()

  const version = usePrdVersion(id).version
  const book = usePrdBook()
  const product = useMemo(() => book.products.find(p => p.key === version?.productKey), [version, book.products])
  const siblings = useMemo(() => version ? (book.versions[version.productKey] ?? loadVersions(version.productKey)) : [], [version, book.versions])

  /** 单页流式翻页：页模型 = 每节「配图页（可选）+ 若干正文页」，正文页按测量高度切块 */
  const [pageIndex, setPageIndex] = useState(0)
  const [dir, setDir] = useState<'next' | 'prev'>('next')
  const [panel, setPanel] = useState<PanelKind>(() => params.get('panel') === 'diff' ? 'diff' : null)
  const [anns, setAnns] = useState<PrdAnnotation[]>([])
  const [pop, setPop] = useState<SelectPop | null>(null)
  const [composing, setComposing] = useState(false)
  const [comment, setComment] = useState('')
  const [flashAnn, setFlashAnn] = useState<string | null>(null)
  const [flashMark, setFlashMark] = useState<string | null>(null)
  const [diffTarget, setDiffTarget] = useState<string>('')
  const [openChanges, setOpenChanges] = useState<string[]>([])
  const [replyDraft, setReplyDraft] = useState<Record<string, string>>({})
  /** 快照大图全屏查看（仅 figureImage 启用；遗留 SVG 插图不弹窗） */
  const [lightbox, setLightbox] = useState<string | null>(null)
  /** 全屏器需要真正可访问地址：asset 引用在这里解成签名 URL/objectURL */
  const lightboxSrc = usePrdImageSrc(lightbox)
  /** 阅读视图模式：后端持久化（无后端时 api 层自动落本地） */
  const [viewMode, setViewMode] = useState<ViewMode>('single')
  /** 分页测量结果：每节标题占用高 + 各块占用高（含折叠外边距）+ 表格逐行几何 */
  const [measure, setMeasure] = useState<{ per: SectionMeasure[] } | null>(null)
  const [measureNonce, setMeasureNonce] = useState(0)
  /** 正文内容区可用高度（分页预算） */
  const [budget, setBudget] = useState(0)
  const spreadRef = useRef<HTMLDivElement>(null)
  const measureRef = useRef<HTMLDivElement>(null)
  const wheelLockRef = useRef(0)
  const wheelAccRef = useRef(0)
  const initPageRef = useRef<string | null>(null)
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

  const sections = version?.sections ?? []
  const isAuthor = !!version && userName === version.author

  /** 取数：正文与书架级数据已在顶部订阅，这里只补批注与视图偏好 */
  useEffect(() => { void ensurePrdVersion(id); void hydratePrdBook() }, [id])
  useEffect(() => {
    let alive = true
    void listAnnotations(id).then(rows => { if (alive) setAnns(rows) }).catch(() => { /* 批注取数失败不阻断阅读 */ })
    return () => { alive = false }
    // 正文到齐后重取一次：服务端会校验划线偏移，取回真实可用列表
  }, [id, book.detailCount])
  useEffect(() => { void getViewMode().then(setViewMode) }, [])

  /** 切换版本（URL id 变化）时重置阅读状态 */
  useEffect(() => {
    setPanel(new URLSearchParams(search).get('panel') === 'diff' ? 'diff' : null)
    setPop(null)
    setComposing(false)
    setDiffTarget('')
    initPageRef.current = null
    setPageIndex(0)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  /** 页表：每节 = 配图页（有图时）+ 按测量高度切分的正文页（整页装不下的表格按行续排） */
  const pages = useMemo<ReaderPage[]>(() => {
    if (!version || !measure || budget <= 0) return []
    return buildPages(version.sections, measure.per, budget)
  }, [version, measure, budget])

  const clampedPage = Math.max(0, Math.min(pageIndex, Math.max(0, pages.length - 1)))
  /** 双页模式：当前对组的左页页码（偶数对齐） */
  const spreadBase = viewMode === 'spread' ? 2 * Math.floor(clampedPage / 2) : clampedPage
  const page = pages[clampedPage]
  const sectionIdx = page?.sectionIdx ?? 0
  const section = sections[sectionIdx]
  /** 每节首页页码（目录跳转 / 进度恢复用） */
  const sectionFirstPage = useMemo(() => {
    const map: number[] = []
    pages.forEach((p, i) => { if (map[p.sectionIdx] === undefined) map[p.sectionIdx] = i })
    return map
  }, [pages])

  /** 首次拿到页表时恢复到上次的页位（进度按逻辑页序持久化） */
  useEffect(() => {
    if (!version || pages.length === 0 || initPageRef.current === version.id) return
    initPageRef.current = version.id
    setPageIndex(Math.max(0, Math.min(loadProgress(version.id), pages.length - 1)))
     
  }, [version, pages])

  /** 页表变化（编辑后章节增删）时夹紧页码 */
  useEffect(() => {
    setPageIndex(i => Math.max(0, Math.min(i, Math.max(0, pages.length - 1))))
  }, [pages.length])

  /** 阅读进度持久化（按逻辑页；失败不阻断阅读） */
  useEffect(() => {
    if (!version || pages.length === 0) return
    void saveProgress(version.id, Math.min(pageIndex, pages.length - 1), pages.length)
  }, [version, pageIndex, pages.length])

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
    const aligned = viewMode === 'spread' ? 2 * Math.floor(next / 2) : next
    const clamped = Math.max(0, Math.min(aligned, pages.length - 1))
    if (clamped === pageIndex) return
    setDir(clamped > pageIndex ? 'next' : 'prev')
    setPageIndex(clamped)
    setPop(null)
    setComposing(false)
  }, [pages.length, pageIndex, viewMode])

  /** 翻页步进：单页 1 页 / 双页 2 页（一整组对页） */
  const gotoStep = useCallback((delta: number) => {
    gotoPage(spreadBase + delta * (viewMode === 'spread' ? 2 : 1))
  }, [gotoPage, spreadBase, viewMode])

  /** 切换单/双页：后端持久化 + 双页下对齐到对组左页 */
  const toggleViewMode = useCallback(() => {
    setViewMode(m => {
      const next: ViewMode = m === 'single' ? 'spread' : 'single'
      void persistViewMode(next)
      return next
    })
  }, [])

  useEffect(() => {
    if (viewMode === 'spread') setPageIndex(i => 2 * Math.floor(i / 2))
  }, [viewMode])

  const gotoSection = useCallback((si: number) => {
    const target = sectionFirstPage[si]
    if (target !== undefined) gotoPage(target)
  }, [sectionFirstPage, gotoPage])

  /** 键盘翻页（输入框聚焦时不劫持） */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable) return
      if (e.key === 'ArrowRight' || e.key === 'PageDown') gotoStep(1)
      else if (e.key === 'ArrowLeft' || e.key === 'PageUp') gotoStep(-1)
      else if (e.key === 'Escape') { setPop(null); setComposing(false); setPanel(null); setLightbox(null) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [gotoStep])

  /** 滚轮整页切换：累积阈值触发 + 动画锁；面板/浮层内滚动不劫持 */
  useEffect(() => {
    const wrap = spreadRef.current
    if (!wrap) return
    const onWheel = (e: WheelEvent) => {
      if (lightbox) return
      if ((e.target as HTMLElement).closest?.('.prdr-panel, .prdr-select-pop')) return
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
        const len = (el.textContent ?? '').length
        let start = 0
        let end = len
        if (el.contains(range.startContainer)) {
          const r = document.createRange()
          r.selectNodeContents(el)
          r.setEnd(range.startContainer, range.startOffset)
          start = r.toString().length
        }
        if (el.contains(range.endContainer)) {
          const r = document.createRange()
          r.selectNodeContents(el)
          r.setEnd(range.endContainer, range.endOffset)
          end = r.toString().length
        }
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

  /* ── 编辑入口：跳独立编辑页；发布/归档快照不可变 → 按变更类型建议版本号创新草稿 ── */

  const openEdit = () => {
    if (!version) return
    if (version.status === 'draft') {
      navigate(`/doc-prd-library/edit-doc?id=${version.id}`)
      return
    }
    let kind: PrdChangeKind = 'patch'
    const renderContent = () => (
      <div className="confirm-info-card">
        <p style={{ margin: '0 0 10px', color: 'var(--text-2)' }}>
          {version.status === 'published' ? '已發布' : '已歸檔'}快照不可變。編輯將基於 {version.version} 創建新草稿 <b>{suggestNextVersion(version.version, kind)}</b>，正文繼承該版本全部章節。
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

  /** 修改记录：默认对比最近一个更早版本 */
  const olderVersions = useMemo(() => siblings.filter(v => v.id !== id), [siblings, id])
  const diffBase = useMemo(() => {
    if (diffTarget) return siblings.find(v => v.id === diffTarget) ?? null
    if (!version) return null
    return olderVersions.find(v => compareVersions(v.version, version.version) < 0) ?? null
  }, [diffTarget, siblings, olderVersions, version])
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

  if (!version || !product || !section) {
    return (
      <div className="prdr-reader">
        <div style={{ padding: 24 }}>
          <Alert type="error" showIcon message="文檔版本不存在或链接無效"
            action={<Button size="small" onClick={() => navigate('/doc-prd-library')}>返回書架</Button>} />
        </div>
      </div>
    )
  }

  const panelTitle = panel === 'toc' ? '目錄' : panel === 'diff' ? '修改記錄' : '劃線評價'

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
        <div className="prdr-page prdr-single-page">
          <div className="prdr-single-content">
            <span className="prdr-page-kicker">第 {p.sectionIdx + 1} 節 · 圖示</span>
            <div className="prdr-page-fig prdr-page-fig-fill">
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
                    alt={sec.caption || '章節配圖'}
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
            <div className="prdr-fig-caption">{sec.caption}</div>
          </div>
          {foot}
        </div>
      )
    }
    return (
      <div className="prdr-page prdr-single-page" onMouseUp={handleMouseUp}>
        <div className="prdr-single-content">
          {p.first ? (
            <>
              <span className="prdr-page-secno">SECTION {String(p.sectionIdx + 1).padStart(2, '0')}</span>
              <h2 className="prdr-page-title">{sec.title}</h2>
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
              if (it.rowTo !== undefined) return renderTableRows(block, it.rowFrom ?? 1, it.rowTo, `${block.id}~${it.rowFrom}`)
              return renderBlockNode(block, renderMarkedText(block, anns, flashMark, focusAnnotation), block.id)
            })}
          </div>
        </div>
        {foot}
      </div>
    )
  }

  /** 翻页条进度口径：双页显示对组页码区间 */
  const isLastGroup = viewMode === 'spread' ? spreadBase + 2 >= pages.length : clampedPage >= pages.length - 1
  const progressLabel = viewMode === 'spread'
    ? `${spreadBase + 1}–${Math.min(spreadBase + 2, pages.length)} / ${pages.length || '–'}`
    : `${clampedPage + 1} / ${pages.length || '–'}`
  const progressPct = pages.length
    ? ((viewMode === 'spread' ? Math.min(spreadBase + 2, pages.length) : clampedPage + 1) / pages.length) * 100
    : 0

  return (
    <div className="prdr-reader">
      {/* 顶部横幅：复用全局详情页头（紫色渐变条 + 橙色返回 + 蓝色标题 + 紫色编辑，权限门控） */}
      <div className="prdr-topbar-wrap">
        <DetailPageHeader
          title={version.title}
          tags={
            <>
              <Tag color="blue">{version.version}</Tag>
              <Tag color={VERSION_STATUS_META[version.status].color}>{VERSION_STATUS_META[version.status].label}</Tag>
            </>
          }
          meta={`${product.name} · ${version.author}`}
          onBack={() => navigate(`/doc-prd-library/versions?product=${product.key}`)}
          onEdit={openEdit}
          menuKey="doc-prd-library"
        />
      </div>

      <div className="prdr-body">
        {/* 阅读视图：单页翻页 / 双页对开（模式持久化，工具栏切换） */}
        <div className={`prdr-spread-wrap${viewMode === 'spread' ? ' is-spread' : ''}`} ref={spreadRef} style={{ position: 'relative' }}>
          {viewMode === 'single' ? (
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
            <span className="prdr-pager-hint">← → 方向鍵 / 滾輪翻頁 · 選中文字可劃線批注</span>
          </div>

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
                <button type="button" className="prdr-select-btn" onClick={() => setComposing(true)}>
                  <HighlightOutlined /> 劃線批註
                </button>
              )}
            </div>
          )}
        </div>

        {/* 侧栏面板槽位（推挤布局，不遮挡正文） */}
        {panel && (
          <div className="prdr-panel">
            <div className="prdr-panel-head">
              <span>{panelTitle}{panel === 'ann' ? `（${anns.length}）` : ''}</span>
              <button type="button" className="prdr-panel-close" aria-label="關閉面板" onClick={() => setPanel(null)}>
                <CloseOutlined />
              </button>
            </div>
            <div className="prdr-panel-body">
              {panel === 'toc' && (
                <>
                  <div className="prdr-toc-book">
                    <span className="prdr-toc-book-cover"><PrdCover product={product} /></span>
                    <div>
                      <div className="prdr-toc-book-name">{product.name}</div>
                      <div className="prdr-toc-book-sub">{version.version} · {version.author}</div>
                    </div>
                  </div>
                  {sections.map((s, i) => (
                    <button
                      key={s.id} type="button"
                      className={`prdr-toc-row${i === sectionIdx ? ' is-active' : ''}`}
                      onClick={() => gotoSection(i)}
                    >
                      <span className="prdr-toc-no">{String(i + 1).padStart(2, '0')}</span>
                      <span>{s.title}</span>
                    </button>
                  ))}
                </>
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
                    <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="首個版本，無更早版本可對比" style={{ padding: '32px 0' }} />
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
                  {anns.length === 0 && (
                    <Empty image={Empty.PRESENTED_IMAGE_SIMPLE}
                      description="還沒有批注，選中右頁文字即可劃線" style={{ padding: '32px 0' }} />
                  )}
                  {anns.map(ann => (
                    <div key={ann.id} id={`prdr-ann-${ann.id}`}
                      className={`prdr-ann-card${flashAnn === ann.id ? ' is-flash' : ''}`}>
                      <div className="prdr-ann-quote" onClick={() => jumpToAnnotation(ann)} title="跳轉到原文">
                        「{ann.quote}」
                      </div>
                      <div className="prdr-ann-comment">{ann.comment}</div>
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
                            <div key={r.id} className="prdr-reply-item">
                              <span className="prdr-reply-meta">
                                {r.author}{r.isAuthor && <span className="prdr-author-tag">作者</span>} · {r.createdAt}
                              </span>
                              <div>{r.text}</div>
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
                    </div>
                  ))}
                </>
              )}
            </div>
          </div>
        )}

        {/* 右侧圆形工具栏 */}
        <div className="prdr-toolbar">
          <Tooltip title="目錄" placement="left">
            <button type="button" aria-label="目錄"
              className={`prdr-tool${panel === 'toc' ? ' is-active' : ''}`}
              onClick={() => setPanel(panel === 'toc' ? null : 'toc')}>
              <MenuOutlined />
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
          <Tooltip title="修改記錄" placement="left">
            <button type="button" aria-label="修改記錄"
              className={`prdr-tool${panel === 'diff' ? ' is-active' : ''}`}
              onClick={() => setPanel(panel === 'diff' ? null : 'diff')}>
              <HistoryOutlined />
            </button>
          </Tooltip>
          <Tooltip title="劃線評價" placement="left">
            <Badge count={anns.length} size="small" offset={[-2, 4]}>
              <button type="button" aria-label="劃線評價"
                className={`prdr-tool${panel === 'ann' ? ' is-active' : ''}`}
                onClick={() => setPanel(panel === 'ann' ? null : 'ann')}>
                <CommentOutlined />
              </button>
            </Badge>
          </Tooltip>
        </div>
      </div>

      {/* 快照大图全屏查看（仅 figureImage） */}
      {lightbox && lightboxSrc && (
        <PrdImageLightbox src={lightboxSrc} caption={section?.caption} onClose={() => setLightbox(null)} />
      )}
    </div>
  )
}