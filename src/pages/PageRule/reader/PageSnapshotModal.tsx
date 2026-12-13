/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 页面快照弹窗：为需求文档截取「其他业务系统的真实菜单页面」作为配图。
 *
 * 流程：选系统/菜单（或自定义路径）→ 同源 iframe 加载真实页面（登录态、权限、
 * 数据与主站完全一致，可在预览内自由导航定位）→ 截取画面 → 矩形/箭头/文字标注
 * → 设置图注（正文附图另可设插入宽度）→ 设为章节配图或嵌入当前章节正文。
 *
 * 关键约束：
 * - 菜单目录以服务端裁剪树为准（权限内可见），后端不可用时回退离线菜单清单；
 * - iframe 内导航会写主站同源的 localStorage（页签历史 / 当前系统），
 *   打开时快照、关闭时恢复，主站上下文不被截图动作污染；
 * - 标注颜色走主题令牌解析，深浅色主题下均清晰可读。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Alert, Button, Empty, Input, Modal, Segmented, Select, Slider, Spin, Switch, Tag, message } from 'antd'
import {
  ArrowRightOutlined, BorderOutlined, CameraOutlined, ClearOutlined, DownloadOutlined,
  FontSizeOutlined, LinkOutlined, PlusOutlined, RedoOutlined, ReloadOutlined,
  SearchOutlined, UndoOutlined,
} from '@ant-design/icons'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import { useMenu } from '@/contexts/MenuContext'
import { fetchPortalContext } from '@/api/portal'
import { getSystemDisplayName } from '@/constants/portalSystems'
import { keyToPath, resolveMenuPath } from '@/constants/menuDataSource'
import { OFFLINE_MENUS, type OfflineMenuNode } from '@/constants/offlineMenus'
import type { MenuVO } from '@/api/menu'
import { readCurrentSystemCode, writeCurrentSystemCode } from '@/utils/currentSystemStorage'
import {
  captureFramePage, compressSnapshotToBudget, dataUrlToBlob, flattenSnapshot, resolveSnapColor,
  type FrameCapture, type FrameScope, type SnapShape, type SnapShapeColor,
} from './pageSnapshot'
import { persistImage } from './api'

/** 插入结果：父组件据此写入章节配图或正文附图块 */
export interface PageSnapshotResult {
  /** 图片引用：后端可用时为 `asset:{id}`，不可用时退化为 dataURL */
  ref: string
  caption: string
  /** 展示宽度百分比（相对右页正文宽） */
  width: number
}

interface PageSnapshotModalProps {
  open: boolean
  /** 目标章节标题（弹窗标题旁提示插入位置） */
  sectionTitle: string
  /** figure=设为章节左页配图；block=作为附图插入当前章节正文末尾 */
  target: 'figure' | 'block'
  onClose: () => void
  onInsert: (result: PageSnapshotResult) => void
}

/* ── 菜单目录：服务端裁剪树 → 系统分组；离线回退 OFFLINE_MENUS ── */

interface SnapMenuEntry { key: string; label: string; path: string; group: string }
interface SnapSystemGroup { code: string; name: string; entries: SnapMenuEntry[] }

function systemDisplayName(code: string, names: Record<string, string>, t: TFunction, language: string): string {
  if (code === 'portal') return '個人工作台'
  if (code === 'other') return '其他'
  return getSystemDisplayName(t, { code, name: names[code] ?? code }, language)
}

function buildCatalog(
  tree: MenuVO[] | null,
  names: Record<string, string>,
  t: TFunction,
  language: string,
): SnapSystemGroup[] {
  const map = new Map<string, SnapSystemGroup>()
  const ensure = (code: string): SnapSystemGroup => {
    let g = map.get(code)
    if (!g) {
      g = { code, name: systemDisplayName(code, names, t, language), entries: [] }
      map.set(code, g)
    }
    return g
  }
  const walkVO = (nodes: MenuVO[], inheritedSys: string | null, parentLabel: string): void => {
    for (const n of nodes) {
      if (n.status !== 1) continue
      const sys = n.systemCode ?? inheritedSys
      const path = resolveMenuPath(n)
      if (n.type === 2 && path) {
        ensure(sys ?? 'other').entries.push({ key: n.menuKey, label: n.name, path, group: parentLabel || '直屬菜單' })
      }
      if (n.children?.length) walkVO(n.children, sys, n.type === 1 ? n.name : parentLabel)
    }
  }
  const walkOffline = (nodes: OfflineMenuNode[], inheritedSys: string | null, parentLabel: string): void => {
    for (const n of nodes) {
      const sys = n.systemCode ?? inheritedSys
      const path = keyToPath[n.key]
      if (path && !n.children?.length) {
        ensure(sys ?? 'other').entries.push({ key: n.key, label: n.label, path, group: parentLabel || '直屬菜單' })
      }
      if (n.children?.length) walkOffline(n.children, sys, n.label)
    }
  }
  if (tree?.length) walkVO(tree, null, '')
  else walkOffline(OFFLINE_MENUS, null, '')
  return [...map.values()].filter(g => g.entries.length > 0)
}

/* ── 标注 ── */

const SHAPE_COLORS: { key: SnapShapeColor; label: string }[] = [
  { key: 'danger', label: '紅' },
  { key: 'brand', label: '橙' },
  { key: 'info', label: '藍' },
  { key: 'success', label: '綠' },
]

const VIEWPORT_OPTIONS = [1440, 1280, 1024, 768, 390].map(w => ({ value: w, label: `${w}px` }))
const WIDTH_OPTIONS = [100, 75, 50].map(w => ({ value: w, label: `${w}%` }))

/**
 * 打开快照弹窗时默认选中的业务系统：廣告推薦系統（`sys_menu.system_code='ads'`）。
 * 需求文档绝大多数写在广告域，默认落到本域可省掉一次系统切换；
 * 当前账号没有 ads 菜单权限时（目录里没有该分组）自动回落到分组列表的第一项。
 */
const DEFAULT_SYSTEM_CODE = 'ads'

let shapeSeq = 0
const nextShapeId = () => `sh-${Date.now().toString(36)}-${++shapeSeq}`

/** 箭头头部三角形顶点（随线宽缩放，序列化后不依赖 marker 定义） */
function arrowHeadPoints(x1: number, y1: number, x2: number, y2: number, stroke: number): string {
  const ang = Math.atan2(y2 - y1, x2 - x1)
  const len = stroke * 3.2 + 5
  const a1 = ang + Math.PI * 0.82
  const a2 = ang - Math.PI * 0.82
  return `${x2},${y2} ${x2 + len * Math.cos(a1)},${y2 + len * Math.sin(a1)} ${x2 + len * Math.cos(a2)},${y2 + len * Math.sin(a2)}`
}

function makeDragShape(tool: 'rect' | 'arrow', a: { x: number; y: number }, b: { x: number; y: number }, color: SnapShapeColor, stroke: number): SnapShape {
  if (tool === 'rect') {
    return { id: 'draft', kind: 'rect', x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y), color, stroke }
  }
  return { id: 'draft', kind: 'arrow', x1: a.x, y1: a.y, x2: b.x, y2: b.y, color, stroke }
}

function isBigEnough(s: SnapShape): boolean {
  if (s.kind === 'rect') return s.w > 4 && s.h > 4
  if (s.kind === 'arrow') return Math.hypot(s.x2 - s.x1, s.y2 - s.y1) > 6
  return true
}

/** 主题令牌解析（文字光晕等需要 surface 类令牌） */
function tokenValue(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim()
}

export default function PageSnapshotModal({ open, sectionTitle, target, onClose, onInsert }: PageSnapshotModalProps) {
  const { t, i18n } = useTranslation()
  const { menuTree } = useMenu()

  /* ── 目录与目标选择 ── */
  const [portalNames, setPortalNames] = useState<Record<string, string>>({})
  const [step, setStep] = useState<'pick' | 'annotate'>('pick')
  const [sysCode, setSysCode] = useState<string>('')
  const [search, setSearch] = useState('')
  const [customPath, setCustomPath] = useState('')

  /* ── iframe 预览 ── */
  const [srcRoute, setSrcRoute] = useState('/')
  const [liveRoute, setLiveRoute] = useState('/')
  const [frameLoaded, setFrameLoaded] = useState(false)
  const [viewport, setViewport] = useState(1440)
  const [scope, setScope] = useState<FrameScope>('content')
  const [fullPage, setFullPage] = useState(false)
  const [capturing, setCapturing] = useState(false)
  const [stageSize, setStageSize] = useState({ w: 0, h: 0 })

  /* ── 捕获结果与标注 ── */
  const [capture, setCapture] = useState<(FrameCapture & { label: string }) | null>(null)
  const [tool, setTool] = useState<'rect' | 'arrow' | 'text'>('rect')
  const [color, setColor] = useState<SnapShapeColor>('danger')
  const [stroke, setStroke] = useState(3)
  const [textSize, setTextSize] = useState(22)
  const [shapes, setShapes] = useState<SnapShape[]>([])
  const [undoStack, setUndoStack] = useState<SnapShape[][]>([])
  const [redoStack, setRedoStack] = useState<SnapShape[][]>([])
  const [draft, setDraft] = useState<SnapShape | null>(null)
  const [pendingText, setPendingText] = useState<{ x: number; y: number } | null>(null)
  const [textDraft, setTextDraft] = useState('')
  const [caption, setCaption] = useState('')
  const [widthPct, setWidthPct] = useState(100)
  const [inserting, setInserting] = useState(false)

  const iframeRef = useRef<HTMLIFrameElement | null>(null)
  const stageRoRef = useRef<ResizeObserver | null>(null)
  const overlayRef = useRef<SVGSVGElement | null>(null)
  const dragStartRef = useRef<{ x: number; y: number } | null>(null)
  const pendingTextRef = useRef<{ x: number; y: number } | null>(null)
  const savedTabsRef = useRef<string | null>(null)
  const savedSystemRef = useRef<string | null>(null)
  const didInitRouteRef = useRef(false)
  const prevRouteRef = useRef('')

  const catalog = useMemo(
    () => buildCatalog(menuTree, portalNames, t, i18n.language),
    [menuTree, portalNames, t, i18n.language],
  )

  /* 打开：快照主站页签/系统上下文（iframe 同源共享 localStorage），并重置流程状态 */
  useEffect(() => {
    if (!open) return
    savedTabsRef.current = localStorage.getItem('menu_tabs_history')
    savedSystemRef.current = readCurrentSystemCode()
    didInitRouteRef.current = false
    prevRouteRef.current = ''
    setStep('pick'); setCapture(null); setShapes([]); setUndoStack([]); setRedoStack([])
    setDraft(null); setPendingText(null); pendingTextRef.current = null
    setCapturing(false); setInserting(false); setSearch(''); setCustomPath('')
    setFrameLoaded(false)
    void fetchPortalContext()
      .then(ctx => setPortalNames(Object.fromEntries(ctx.systems.map(s => [s.code, s.name]))))
      .catch(() => { /* 系统名兜底走语言包，不阻断 */ })
    return () => {
      // 恢复主站上下文：iframe 内导航写入的页签历史与当前系统不留在主站
      try {
        if (savedTabsRef.current == null) localStorage.removeItem('menu_tabs_history')
        else localStorage.setItem('menu_tabs_history', savedTabsRef.current)
      } catch { /* 存储不可用时忽略 */ }
      writeCurrentSystemCode(savedSystemRef.current)
    }
  }, [open])

  /* 目录就绪后默认选中廣告推薦系統的第一张菜单页，iframe 立即有真实内容；
   * 该系统一个菜单都没授权时（目录里没有该分组）回落到第一个有内容的分组 */
  useEffect(() => {
    if (!open || didInitRouteRef.current || catalog.length === 0) return
    didInitRouteRef.current = true
    const group = catalog.find(g => g.code === DEFAULT_SYSTEM_CODE && g.entries.length > 0) ?? catalog[0]
    setSysCode(group.code)
    setSrcRoute(group.entries[0].path)
  }, [open, catalog])

  /* 轮询 iframe 实际路由（用户在预览内自由导航时同步地址标签与菜单高亮）。
   * 同时兼作就绪检测：iframe 的 load 事件可能先于 React 挂上 onLoad（缓存秒载），
   * 只靠 onLoad 会永远停在「載入中」——以 readyState + 根节点有内容为准。 */
  useEffect(() => {
    if (!open || step !== 'pick') return
    const timer = setInterval(() => {
      try {
        const frame = iframeRef.current
        const hash = frame?.contentWindow?.location.hash ?? ''
        const route = hash.replace(/^#/, '') || '/'
        setLiveRoute(prev => (prev === route ? prev : route))
        // 路由变化（预览内导航）→ 重新走就绪门，避免截到新页面的加载态
        if (prevRouteRef.current !== route) {
          prevRouteRef.current = route
          setFrameLoaded(false)
        }
        const doc = frame?.contentDocument
        if (doc?.readyState !== 'complete' || (doc.getElementById('root')?.childElementCount ?? 0) === 0) return
        // 页面级就绪：内容区已渲染且没有整页加载中的 Spin（菜单/数据未就绪时截到的是加载态）
        const content = doc.querySelector('.app-content')
        const pageReady = !content
          || ((content.textContent?.trim().length ?? 0) > 10 && !content.querySelector('.ant-spin-spinning'))
        if (pageReady) setFrameLoaded(prev => prev || true)
      } catch { /* 忽略瞬时不可读 */ }
    }, 700)
    return () => clearInterval(timer)
  }, [open, step])

  /* 舞台尺寸 → iframe 缩放（逻辑宽度不变，等比缩到容器内，截图按逻辑尺寸取）。
   * 必须用 callback ref：Modal 内容经 portal 异步挂载，useEffect 运行时舞台可能还不存在 */
  const stageRef = useCallback((node: HTMLDivElement | null) => {
    stageRoRef.current?.disconnect()
    stageRoRef.current = null
    if (!node) return
    stageRoRef.current = new ResizeObserver(entries => {
      const r = entries[0].contentRect
      if (r.width > 0 && r.height > 0) setStageSize({ w: r.width, h: r.height })
    })
    stageRoRef.current.observe(node)
  }, [])

  const entries = useMemo(() => {
    const q = search.trim().toLowerCase()
    const pool = sysCode === '__all'
      ? catalog.flatMap(g => g.entries)
      : catalog.find(g => g.code === sysCode)?.entries ?? []
    if (!q) return pool
    return pool.filter(e => e.label.toLowerCase().includes(q) || e.path.toLowerCase().includes(q) || e.key.toLowerCase().includes(q))
  }, [catalog, sysCode, search])

  const scale = stageSize.w > 0 ? Math.min(1, stageSize.w / viewport) : 0.5
  const frameHeight = stageSize.h > 0 ? Math.ceil(stageSize.h / scale) : 800
  const frameSrc = `${window.location.origin}${window.location.pathname}#${srcRoute}`

  const currentLabel = useMemo(() => {
    for (const g of catalog) {
      const hit = g.entries.find(e => e.path === liveRoute)
      if (hit) return `${g.name} · ${hit.label}`
    }
    return liveRoute
  }, [catalog, liveRoute])

  /* ── 选择与导航 ── */
  const pickMenu = (entry: SnapMenuEntry) => { setSrcRoute(entry.path) }
  const openCustom = () => {
    const p = customPath.trim()
    if (!p.startsWith('/') || p.startsWith('//')) { message.warning('請輸入站內路徑，以 / 開頭'); return }
    setSrcRoute(p)
  }
  const refreshFrame = () => {
    setFrameLoaded(false)
    iframeRef.current?.contentWindow?.location.reload()
  }

  /* ── 截取 ── */
  const enterAnnotate = (result: FrameCapture & { label: string }) => {
    setCapture(result)
    setCaption(result.label)
    setWidthPct(100)
    setShapes([]); setUndoStack([]); setRedoStack([]); setDraft(null)
    setPendingText(null); pendingTextRef.current = null
    setStep('annotate')
  }
  const capturePage = async () => {
    const frame = iframeRef.current
    if (!frame || capturing) return
    setCapturing(true)
    try {
      const result = await captureFramePage(frame, { scope, fullPage })
      enterAnnotate({ ...result, label: currentLabel })
    } catch {
      message.error('快照失敗，請確認頁面已載入完成後重試')
    } finally {
      setCapturing(false)
    }
  }

  /* ── 标注操作 ── */
  const commitShapes = (next: SnapShape[]) => {
    setUndoStack(prev => [...prev, shapes])
    setRedoStack([])
    setShapes(next)
  }
  const undo = () => {
    setUndoStack(prev => {
      if (prev.length === 0) return prev
      const last = prev[prev.length - 1]
      setRedoStack(r => [...r, shapes])
      setShapes(last)
      return prev.slice(0, -1)
    })
  }
  const redo = () => {
    setRedoStack(prev => {
      if (prev.length === 0) return prev
      const last = prev[prev.length - 1]
      setUndoStack(u => [...u, shapes])
      setShapes(last)
      return prev.slice(0, -1)
    })
  }
  const clearShapes = () => { if (shapes.length > 0) commitShapes([]) }

  const toImageCoords = (e: React.PointerEvent): { x: number; y: number } | null => {
    const el = overlayRef.current
    if (!el || !capture) return null
    const r = el.getBoundingClientRect()
    if (r.width === 0 || r.height === 0) return null
    return {
      x: Math.round(((e.clientX - r.left) / r.width) * capture.width),
      y: Math.round(((e.clientY - r.top) / r.height) * capture.height),
    }
  }
  const onOverlayDown = (e: React.PointerEvent) => {
    if (!capture || pendingTextRef.current) return
    const p = toImageCoords(e)
    if (!p) return
    if (tool === 'text') {
      pendingTextRef.current = p
      setPendingText(p)
      setTextDraft('')
      return
    }
    dragStartRef.current = p
    try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* 合成事件無活躍指針時忽略 */ }
    setDraft(makeDragShape(tool, p, p, color, stroke))
  }
  const onOverlayMove = (e: React.PointerEvent) => {
    const start = dragStartRef.current
    if (!start || tool === 'text') return
    const p = toImageCoords(e)
    if (p) setDraft(makeDragShape(tool, start, p, color, stroke))
  }
  const onOverlayUp = (e: React.PointerEvent) => {
    const start = dragStartRef.current
    if (!start || tool === 'text') return
    dragStartRef.current = null
    const p = toImageCoords(e)
    setDraft(null)
    if (!p) return
    const shape = makeDragShape(tool, start, p, color, stroke)
    if (isBigEnough(shape)) commitShapes([...shapes, { ...shape, id: nextShapeId() }])
  }
  const commitText = () => {
    const p = pendingTextRef.current
    if (!p) return
    pendingTextRef.current = null
    setPendingText(null)
    const text = textDraft.trim()
    if (text) commitShapes([...shapes, { id: nextShapeId(), kind: 'text', x: p.x, y: p.y, text, color, size: textSize }])
    setTextDraft('')
  }
  const cancelText = () => {
    pendingTextRef.current = null
    setPendingText(null)
    setTextDraft('')
  }

  const renderShape = (s: SnapShape) => {
    const c = resolveSnapColor(s.color)
    if (s.kind === 'rect') {
      return <rect key={s.id} x={s.x} y={s.y} width={s.w} height={s.h} fill="none" stroke={c} strokeWidth={s.stroke} rx={2} />
    }
    if (s.kind === 'arrow') {
      return (
        <g key={s.id}>
          <line x1={s.x1} y1={s.y1} x2={s.x2} y2={s.y2} stroke={c} strokeWidth={s.stroke} strokeLinecap="round" />
          <polygon points={arrowHeadPoints(s.x1, s.y1, s.x2, s.y2, s.stroke)} fill={c} />
        </g>
      )
    }
    return (
      <text
        key={s.id} x={s.x} y={s.y} fill={c} fontSize={s.size} fontWeight={600}
        stroke={tokenValue('--surface-2')} strokeWidth={Math.max(2, s.size / 5)}
        strokeLinejoin="round" style={{ paintOrder: 'stroke' }}
      >
        {s.text}
      </text>
    )
  }

  /* ── 插入 / 下载 ── */
  const insert = async () => {
    if (!capture || inserting) return
    setInserting(true)
    try {
      const dataUrl = await flattenSnapshot(capture, overlayRef.current, shapes.length > 0)
      // 先压到 3MB 预算内再上传：快照 pixelRatio=2 无损 PNG 动辄数 MB，不压很快顶满
      // 服务端存储（后端不可达时还会落 localStorage ~5MB 配额）。download 不压，保留原图。
      const capped = await compressSnapshotToBudget(dataUrl)
      // 先上传换本站资产引用：正文里不再塞 base64（后端不可达时 persistImage 自己退回 dataURL）
      const label = capture.label.replace(/[\\/:*?"<>|]/g, '_') || '頁面快照'
      const name = `${label}.${capped.startsWith('data:image/jpeg') ? 'jpg' : 'png'}`
      const ref = await persistImage(dataUrlToBlob(capped), name, 1)
      onInsert({ ref, caption: caption.trim(), width: widthPct })
    } catch (err) {
      message.error(err instanceof Error && err.message ? err.message : '快照處理失敗，請重試')
    } finally {
      setInserting(false)
    }
  }
  const download = async () => {
    if (!capture) return
    try {
      const dataUrl = await flattenSnapshot(capture, overlayRef.current, shapes.length > 0)
      const a = document.createElement('a')
      a.href = dataUrl
      a.download = `${capture.label.replace(/[\\/:*?"<>|]/g, '_') || '頁面快照'}.png`
      a.rel = 'noopener'
      a.click()
    } catch {
      message.error('下載失敗')
    }
  }

  const systemOptions = [
    { value: '__all', label: `全部系統（${catalog.reduce((n, g) => n + g.entries.length, 0)}）` },
    ...catalog.map(g => ({ value: g.code, label: `${g.name}（${g.entries.length}）` })),
  ]

  return (
    <Modal
      open={open}
      onCancel={onClose}
      footer={null}
      width="min(1500px, 96vw)"
      centered
      destroyOnHidden
      className="prdr-snap-modal"
      title={
        <span className="prdr-snap-title">
          <CameraOutlined /> 插入頁面快照
          <Tag color="blue">{target === 'figure' ? '設為章節配圖' : '插入至'}：{sectionTitle || '當前章節'}</Tag>
        </span>
      }
    >
      {/* 选择视图常驻挂载（标注阶段隐藏），保住 iframe 的导航现场，重新截取不丢页面 */}
      <div className="prdr-snap-pick-view" style={{ display: step === 'pick' ? '' : 'none' }}>
        <div className="prdr-snap-toolbar">
          <span className="prdr-snap-hint">選擇目標頁面 → 在預覽中導航定位 → 截取畫面並標註</span>
        </div>

        <div className="prdr-snap-pick">
            <aside className="prdr-snap-picker">
              <Select
                showSearch
                value={sysCode || undefined}
                onChange={setSysCode}
                options={systemOptions}
                placeholder="選擇業務系統"
                optionFilterProp="label"
                style={{ width: '100%' }}
              />
              <Input
                allowClear
                prefix={<SearchOutlined />}
                placeholder="搜索菜單名稱 / 路徑"
                value={search}
                onChange={e => setSearch(e.target.value)}
              />
              <div className="prdr-snap-menu-list">
                {entries.length === 0 && (
                  <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="沒有匹配的菜單" style={{ padding: '24px 0' }} />
                )}
                {entries.map(entry => (
                  <button
                    type="button"
                    key={entry.key}
                    className={`prdr-snap-menu-item${liveRoute === entry.path ? ' is-active' : ''}`}
                    onClick={() => pickMenu(entry)}
                  >
                    <span className="prdr-snap-menu-label">{entry.label}</span>
                    <span className="prdr-snap-menu-group">{entry.group}</span>
                    <span className="prdr-snap-menu-path">{entry.path}</span>
                  </button>
                ))}
              </div>
              <div className="prdr-snap-custom">
                <Input
                  size="small"
                  placeholder="自定義路徑，如 /employee-detail?id=1"
                  value={customPath}
                  onChange={e => setCustomPath(e.target.value)}
                  onPressEnter={openCustom}
                />
                <Button size="small" onClick={openCustom}>打開</Button>
              </div>
            </aside>

            <div className="prdr-snap-stage-col">
              <div className="prdr-snap-stage-bar">
                <Tag icon={<LinkOutlined />} className="prdr-snap-route">{liveRoute}</Tag>
                <Button size="small" icon={<ReloadOutlined />} onClick={refreshFrame} aria-label="重新載入頁面" />
                <Select size="small" value={viewport} onChange={v => { setViewport(v); setFrameLoaded(false) }} options={VIEWPORT_OPTIONS} style={{ width: 96 }} aria-label="預覽視口寬度" />
                <Segmented
                  size="small"
                  value={scope}
                  onChange={v => setScope(v as FrameScope)}
                  options={[{ value: 'content', label: '內容區' }, { value: 'window', label: '完整視窗' }]}
                />
                <span className="prdr-snap-fullpage">
                  整頁長圖
                  <Switch size="small" checked={fullPage} disabled={scope === 'window'} onChange={setFullPage} />
                </span>
                <Button
                  type="primary"
                  size="small"
                  icon={<CameraOutlined />}
                  loading={capturing}
                  disabled={!frameLoaded}
                  onClick={capturePage}
                >
                  截取畫面
                </Button>
              </div>
              {liveRoute.startsWith('/login') && (
                <Alert type="warning" showIcon message="登錄態已失效，請先在主站重新登錄後再截取" className="prdr-snap-alert" />
              )}
              <div className="prdr-snap-stage" ref={stageRef}>
                <div style={{ width: viewport, height: frameHeight, transform: `scale(${scale})`, transformOrigin: '0 0' }}>
                  <iframe
                    ref={iframeRef}
                    src={frameSrc}
                    title="目標頁面預覽"
                    className="prdr-snap-frame"
                    onLoad={() => setFrameLoaded(true)}
                  />
                </div>
                {!frameLoaded && <div className="prdr-snap-stage-loading"><Spin /><span>頁面載入中…</span></div>}
              </div>
              <div className="prdr-snap-stage-tip">
                預覽即真實系統頁面（權限與數據同主站）：可直接點擊側欄菜單、打開詳情頁，定位到目標畫面後再截取。
              </div>
            </div>
        </div>
      </div>

      {/* 标注与插入 */}
      {step === 'annotate' && capture && (
        <div className="prdr-snap-annotate">
          <div className="prdr-snap-annotate-main">
            <div className="prdr-snap-tools">
              <div className="prdr-snap-tool-group">
                <Button size="small" type={tool === 'rect' ? 'primary' : 'default'} icon={<BorderOutlined />} onClick={() => setTool('rect')}>矩形</Button>
                <Button size="small" type={tool === 'arrow' ? 'primary' : 'default'} icon={<ArrowRightOutlined />} onClick={() => setTool('arrow')}>箭頭</Button>
                <Button size="small" type={tool === 'text' ? 'primary' : 'default'} icon={<FontSizeOutlined />} onClick={() => setTool('text')}>文字</Button>
              </div>
              <div className="prdr-snap-colors">
                {SHAPE_COLORS.map(c => (
                  <button
                    type="button"
                    key={c.key}
                    aria-label={`標註顏色：${c.label}`}
                    className={`prdr-snap-color${color === c.key ? ' is-active' : ''}`}
                    style={{ background: resolveSnapColor(c.key) }}
                    onClick={() => setColor(c.key)}
                  />
                ))}
              </div>
              {tool === 'text' ? (
                <span className="prdr-snap-slider">字號 <Slider min={14} max={48} value={textSize} onChange={setTextSize} style={{ width: 90 }} /></span>
              ) : (
                <span className="prdr-snap-slider">線寬 <Slider min={2} max={8} value={stroke} onChange={setStroke} style={{ width: 90 }} /></span>
              )}
              <div className="prdr-snap-tool-group">
                <Button size="small" icon={<UndoOutlined />} disabled={undoStack.length === 0} onClick={undo} aria-label="撤銷標註" />
                <Button size="small" icon={<RedoOutlined />} disabled={redoStack.length === 0} onClick={redo} aria-label="重做標註" />
                <Button size="small" icon={<ClearOutlined />} disabled={shapes.length === 0} onClick={clearShapes}>清空</Button>
              </div>
              <Button size="small" onClick={() => setStep('pick')}>重新截取</Button>
            </div>
            <div className="prdr-snap-canvas-wrap">
              <div className="prdr-snap-canvas" style={{ aspectRatio: `${capture.width} / ${capture.height}` }}>
                <img src={capture.dataUrl} alt="頁面快照預覽" draggable={false} />
                <svg
                  ref={overlayRef}
                  className="prdr-snap-overlay"
                  viewBox={`0 0 ${capture.width} ${capture.height}`}
                  fontFamily="system-ui, -apple-system, 'Segoe UI', Roboto, 'PingFang TC', 'Microsoft JhengHei', sans-serif"
                  style={{ cursor: tool === 'text' ? 'text' : 'crosshair', touchAction: 'none' }}
                  onPointerDown={onOverlayDown}
                  onPointerMove={onOverlayMove}
                  onPointerUp={onOverlayUp}
                >
                  {shapes.map(renderShape)}
                  {draft && renderShape(draft)}
                </svg>
                {pendingText && (
                  <Input
                    className="prdr-snap-text-input"
                    style={{ left: `${(pendingText.x / capture.width) * 100}%`, top: `${(pendingText.y / capture.height) * 100}%` }}
                    value={textDraft}
                    autoFocus
                    placeholder="輸入標註文字，Enter 確認"
                    onChange={e => setTextDraft(e.target.value)}
                    onPressEnter={commitText}
                    onBlur={commitText}
                    onKeyDown={e => { if (e.key === 'Escape') cancelText() }}
                  />
                )}
              </div>
            </div>
          </div>
          <aside className="prdr-snap-insert">
            <div className="prdr-snap-insert-title">插入設置</div>
            <Tag icon={<LinkOutlined />} className="prdr-snap-insert-src">{capture.label}</Tag>
            <div className="prdr-snap-field">
              <span>圖注</span>
              <Input value={caption} maxLength={80} placeholder="圖片來源 / 說明" onChange={e => setCaption(e.target.value)} />
            </div>
            {target === 'block' && (
              <div className="prdr-snap-field">
                <span>插入寬度</span>
                <Select value={widthPct} onChange={setWidthPct} options={WIDTH_OPTIONS} style={{ width: '100%' }} />
              </div>
            )}
            <div className="prdr-snap-insert-tip">
              {target === 'figure'
                ? '將替換本章左頁配圖，圖注同步為章節圖注；標註會壓平進圖片。'
                : '插入後仍可在編輯器中調整寬度與圖注；標註會壓平進圖片。'}
            </div>
            <Button type="primary" block icon={<PlusOutlined />} loading={inserting} onClick={insert}>
              {target === 'figure' ? '設為章節配圖' : '插入文檔'}
            </Button>
            <Button block icon={<DownloadOutlined />} onClick={download}>下載 PNG</Button>
          </aside>
        </div>
      )}
    </Modal>
  )
}