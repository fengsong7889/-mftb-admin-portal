/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 业务页面快照：在同源 iframe 中加载真实菜单页（完整应用壳，登录态/权限/数据与主站一致），
 * 由用户导航定位后，用 html-to-image 把目标节点栅格化为 PNG dataURL。
 *
 * 口径与共享层 documentExport 对齐：动态 import 不进首包、pixelRatio=2、
 * 克隆 margin 归零（原节点 margin 已解析成像素，内联进克隆会二次生效导致右移裁切）、
 * 显式传测量尺寸避免「量的是 A、画的是 B」。
 * iframe 与主站同源：localStorage 登录态共享，contentDocument 可直接测量与克隆；
 * html-to-image 的 isInstanceOfElement 按构造器名判定，跨 realm 节点同样可克隆。
 */

/** 标注颜色语义键：渲染与压平时解析为当前主题令牌值，不写死色值 */
export type SnapShapeColor = 'danger' | 'brand' | 'info' | 'success'

/** 标注图形（坐标单位为捕获画面的 CSS px，与 SVG overlay 的 viewBox 一致） */
export type SnapShape =
  | { id: string; kind: 'rect'; x: number; y: number; w: number; h: number; color: SnapShapeColor; stroke: number }
  | { id: string; kind: 'arrow'; x1: number; y1: number; x2: number; y2: number; color: SnapShapeColor; stroke: number }
  | { id: string; kind: 'text'; x: number; y: number; text: string; color: SnapShapeColor; size: number }

export interface FrameCapture {
  dataUrl: string
  /** 画面 CSS 像素宽（标注坐标系）；PNG 实际像素宽 = width × pixelRatio */
  width: number
  height: number
}

export type FrameScope = 'content' | 'window'

/** 解析标注颜色为当前主题下的具体色值（canvas/SVG 序列化不依赖外部 CSS） */
export function resolveSnapColor(key: SnapShapeColor): string {
  const v = getComputedStyle(document.documentElement).getPropertyValue(`--${key}`).trim()
  // 令牌缺失时退回正文色（恒存在），避免序列化出空色值导致图形不可见
  return v || getComputedStyle(document.body).color
}

/** 沿祖先链找第一个不透明背景色；透明节点截出来会叠到默认黑底上 */
function resolveBackgroundColor(el: Element): string {
  let node: Element | null = el
  while (node) {
    const bg = getComputedStyle(node).backgroundColor
    if (bg && bg !== 'transparent' && !bg.startsWith('rgba(0, 0, 0, 0)')) return bg
    node = node.parentElement
  }
  return getComputedStyle(el.ownerDocument.documentElement).backgroundColor || '#ffffff'
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('快照渲染失敗'))
    img.src = src
  })
}

/** 本地截图/上传图 → dataURL：超过 1600px 等比缩到 1600（localStorage 覆盖层容量有限）；
 *  PNG 优先保文字锐利，压完仍超 2.5MB 才退 JPEG（避免 base64 撞存储配额） */
export async function imageFileToDataUrl(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('僅支持圖片文件')
  const raw = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error('圖片讀取失敗'))
    reader.readAsDataURL(file)
  })
  const img = await loadImage(raw)
  const MAX_DIM = 1600
  const scale = Math.min(1, MAX_DIM / Math.max(img.naturalWidth, img.naturalHeight))
  if (scale >= 1 && raw.length <= 2_500_000) return raw
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(img.naturalWidth * scale))
  canvas.height = Math.max(1, Math.round(img.naturalHeight * scale))
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('canvas 不可用')
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
  const png = canvas.toDataURL('image/png')
  return png.length <= 2_500_000 ? png : canvas.toDataURL('image/jpeg', 0.88)
}

/**
 * 压缩后的图片字节：上传用。与 imageFileToDataUrl 共用同一套 1600px / 体积收敛口径，
 * 避开拿原图（动辄 4K 屏幕截图）直接顶到服务端 5MB 上限。
 * base64 手工解码而不走 fetch(data:)：后者受页面 CSP connect-src 影响，不确定能不能用。
 */
export async function imageFileToBlob(file: File): Promise<Blob> {
  const dataUrl = await imageFileToDataUrl(file)
  const [head, body] = dataUrl.split(',')
  const mime = /:(.*?);/.exec(head)?.[1] ?? 'image/png'
  const bin = atob(body)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return new Blob([bytes], { type: mime })
}

/** dataURL → Blob：快照栅格化结果是 dataURL，上传前要还原成字节体 */
export function dataUrlToBlob(dataUrl: string): Blob {
  const [head, body] = dataUrl.split(',')
  const mime = /:(.*?);/.exec(head)?.[1] ?? 'image/png'
  const bin = atob(body)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return new Blob([bytes], { type: mime })
}

/**
 * 截取 iframe 内当前页面。
 * - scope=content：只截 .app-content 内容区（文档配图默认，不含侧栏/页签）；
 * - scope=window：截整个应用视窗（含导航，用于说明入口位置）；
 * - fullPage：内容区纵向 expands 到 scrollHeight 截整页长图（仅 content 有意义）。
 * 截图期间冻结 iframe 内动画/过渡（pageFadeIn 半程截取会得到半透明页面），
 * 并排除宠物吉祥物与版本更新浮层——它们不属于业务页面内容。
 */
export async function captureFramePage(
  iframe: HTMLIFrameElement,
  opts: { scope: FrameScope; fullPage: boolean },
): Promise<FrameCapture> {
  const doc = iframe.contentDocument
  if (!doc?.body) throw new Error('頁面尚未載入完成')
  const target = (opts.scope === 'content'
    ? doc.querySelector('.app-content') ?? doc.body
    : doc.body) as HTMLElement

  // 冻结动画 + 隐藏非业务浮层（只作用于 iframe 文档，截图结束即恢复）
  const freeze = doc.createElement('style')
  freeze.textContent = [
    '*,*::before,*::after{animation:none!important;transition:none!important}',
    '.pet-mascot-wrapper,.version-update-card{display:none!important}',
  ].join('\n')
  doc.head.appendChild(freeze)

  // 长图：临时把滚动容器撑到内容全高；克隆渲染只认节点自身尺寸，父级 100vh 约束不影响。
  // 必须同时摘 flex：.app-content 是 flex:auto 子项，不摘的话显式高度会被 flex-shrink 压回视口高
  const prev = { height: target.style.height, overflow: target.style.overflow, flex: target.style.flex, scrollTop: target.scrollTop }
  if (opts.fullPage && opts.scope === 'content') {
    target.scrollTop = 0
    target.style.flex = 'none'
    target.style.height = `${target.scrollHeight}px`
    target.style.overflow = 'visible'
  }
  try {
    const rect = target.getBoundingClientRect()
    const width = Math.max(1, Math.round(rect.width))
    const height = Math.max(1, Math.ceil(rect.height))
    const { toPng } = await import('html-to-image')
    const dataUrl = await toPng(target, {
      pixelRatio: 2,
      backgroundColor: resolveBackgroundColor(target),
      width,
      height,
      style: { margin: '0' } as Partial<CSSStyleDeclaration>,
    })
    return { dataUrl, width, height }
  } finally {
    target.style.height = prev.height
    target.style.overflow = prev.overflow
    target.style.flex = prev.flex
    target.scrollTop = prev.scrollTop
    freeze.remove()
  }
}

/**
 * 把标注压平进快照：底图 + SVG overlay 序列化后叠加绘制。
 * overlay 与屏幕上所见是同一棵 SVG 节点（克隆序列化），不存在两套绘制逻辑漂移；
 * 无标注时直接返回原图，避免一次不必要的重编码。
 */
export async function flattenSnapshot(
  capture: FrameCapture,
  overlaySvg: SVGSVGElement | null,
  hasShapes: boolean,
): Promise<string> {
  if (!hasShapes || !overlaySvg) return capture.dataUrl
  const img = await loadImage(capture.dataUrl)
  const canvas = document.createElement('canvas')
  canvas.width = img.naturalWidth
  canvas.height = img.naturalHeight
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('canvas 不可用')
  ctx.drawImage(img, 0, 0)

  const clone = overlaySvg.cloneNode(true) as SVGSVGElement
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  clone.setAttribute('width', String(canvas.width))
  clone.setAttribute('height', String(canvas.height))
  const xml = new XMLSerializer().serializeToString(clone)
  const svgImg = await loadImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(xml)}`)
  ctx.drawImage(svgImg, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/png')
}

/** 快照单张体积上限（3MB）：低于本地上传路径 2.5MB 的收敛口径之上留一档，
 *  既贴住服务端 5MB 硬顶的一半，又给整页长图留出可压缩的空间。 */
export const SNAPSHOT_MAX_BYTES = 3 * 1024 * 1024

/** dataURL base64 主体的精确字节数（标准 base64：len×3/4 再减去 padding 字符数）。 */
function dataUrlByteLength(dataUrl: string): number {
  const comma = dataUrl.indexOf(',')
  if (comma < 0) return dataUrl.length
  const body = dataUrl.slice(comma + 1)
  const pad = body.endsWith('==') ? 2 : body.endsWith('=') ? 1 : 0
  return Math.floor((body.length * 3) / 4) - pad
}

/**
 * 快照产物收敛到预算内。快照默认 pixelRatio=2 无损 PNG，单屏动辄数 MB、整页长图更是顶到
 * 服务端 5MB 上限；后端不可达时 persistImage 又会把 dataURL 落进 localStorage（配额仅 ~5MB），
 * 不压很快就把存储写满——这正是本函数要挡住的场景。
 *
 * 策略：文字/UI 截图退 JPEG 掉体积最快，故先原尺寸试质量梯度，仍超预算再逐级降采样；
 * 取第一个 ≤maxBytes 的结果。全程记录最小的一版作为兜底，保证即便所有档都超也返回比原图更小的结果。
 * JPEG 无 alpha，画前铺白底，避免截图里的透明像素被渲染成黑块。
 */
export async function compressSnapshotToBudget(
  dataUrl: string,
  maxBytes = SNAPSHOT_MAX_BYTES,
): Promise<string> {
  if (dataUrlByteLength(dataUrl) <= maxBytes) return dataUrl
  const img = await loadImage(dataUrl)
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  if (!ctx) return dataUrl
  let best = dataUrl
  let bestLen = dataUrlByteLength(dataUrl)
  const scales = [1, 0.85, 0.7, 0.55, 0.45]
  const qualities = [0.92, 0.85, 0.78, 0.7]
  for (const scale of scales) {
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale))
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale))
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    for (const quality of qualities) {
      const out = canvas.toDataURL('image/jpeg', quality)
      const len = dataUrlByteLength(out)
      if (len < bestLen) {
        best = out
        bestLen = len
      }
      if (len <= maxBytes) return out
    }
  }
  return best
}